#include "wasapi_hook.h"
#include "audio_dsp.h"
#include "log_util.h"
#include "lossless_engine.h"
#include "system_features.h"
#include "web_jam.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <audioclient.h>
#include <mmdeviceapi.h>
#include <ksmedia.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstring>
#include <memory>
#include <vector>

namespace taurus {

namespace {

using FnInitialize = HRESULT(STDMETHODCALLTYPE*)(
    IAudioClient*, AUDCLNT_SHAREMODE, DWORD, REFERENCE_TIME, REFERENCE_TIME,
    const WAVEFORMATEX*, LPCGUID);
using FnInitializeShared = HRESULT(STDMETHODCALLTYPE*)(
    IAudioClient3*, DWORD, UINT32, const WAVEFORMATEX*, LPCGUID);
using FnReset = HRESULT(STDMETHODCALLTYPE*)(IAudioClient*);
using FnGetService = HRESULT(STDMETHODCALLTYPE*)(IAudioClient*, REFIID, void**);
using FnGetBuffer = HRESULT(STDMETHODCALLTYPE*)(IAudioRenderClient*, UINT32, BYTE**);
using FnReleaseBuffer = HRESULT(STDMETHODCALLTYPE*)(IAudioRenderClient*, UINT32, DWORD);

constexpr size_t kSlotInitialize = 3;
constexpr size_t kSlotReset = 12;
constexpr size_t kSlotGetService = 14;
constexpr size_t kSlotInitShared = 20;
constexpr size_t kSlotGetBuffer = 3;
constexpr size_t kSlotReleaseBuffer = 4;

struct StreamFormat {
    uint32_t sampleRate = 48000;
    uint32_t channels = 2;
    uint32_t bitsPerSample = 32;
    bool isFloat = true;
    bool exclusive = false;
    bool valid = false;
};

struct ClientFormatEntry {
    IAudioClient* client = nullptr;
    StreamFormat fmt;
    uint64_t stamp = 0;
};

struct RenderStreamSlot {
    SRWLOCK slotLock = SRWLOCK_INIT; // Per-slot lock keeps global g_stateLock free during DSP execution
    IAudioRenderClient* render = nullptr;
    IAudioClient* ownerClient = nullptr;
    StreamFormat fmt;
    BYTE* lastBuffer = nullptr;
    UINT32 lastRequested = 0;
    uint32_t lastResetEpoch = 0;
    uint64_t lastUsedTick = 0;
    uint64_t sourceFrame = 0;
    std::unique_ptr<TaurusDspChain> dsp;
    std::vector<float> scratchFloat;
};

constexpr size_t kMaxStreams = 32;

AtomicAudioConfig* g_cfg = nullptr;
SRWLOCK g_stateLock = SRWLOCK_INIT;
ClientFormatEntry g_clientFormats[kMaxStreams]{};
RenderStreamSlot g_renderSlots[kMaxStreams]{};
uint64_t g_stampCounter = 0;
StreamFormat g_defaultMixFmt{};

struct PatchedVtable {
    void** vtbl = nullptr;
    size_t slot = 0;
    void* original = nullptr;
    void* replacement = nullptr;
};
constexpr size_t kMaxPatches = 64;
PatchedVtable g_patches[kMaxPatches]{};
size_t g_patchCount = 0;

// Fallback originals (multi-vtable safe lookup first, fallback to primary)
FnInitialize g_origInitialize = nullptr;
FnInitializeShared g_origInitShared = nullptr;
FnReset g_origReset = nullptr;
FnGetService g_origGetService = nullptr;
FnGetBuffer g_origGetBuffer = nullptr;
FnReleaseBuffer g_origReleaseBuffer = nullptr;

std::atomic<uint32_t> g_inFlightHooks{0};
std::atomic<bool> g_hookInstalled{false};
std::atomic<bool> g_exclusiveActive{false};
std::atomic<uint32_t> g_activeStreams{0};
std::atomic<uint32_t> g_lastSampleRate{0};
std::atomic<uint32_t> g_lastChannels{0};
std::atomic<uint32_t> g_lastBits{0};
std::atomic<bool> g_lastIsFloat{false};
std::atomic<bool> g_tailActive{false};
std::atomic<uint64_t> g_framesProcessed{0};
std::atomic<uint64_t> g_callbackCount{0};
std::atomic<uint32_t> g_lastProcessUs{0};
std::atomic<uint64_t> g_sourceEpoch{1};
LARGE_INTEGER g_qpcFreq{};

struct HookGuard {
    HookGuard() { g_inFlightHooks.fetch_add(1, std::memory_order_acquire); }
    ~HookGuard() { g_inFlightHooks.fetch_sub(1, std::memory_order_release); }
};

template <typename Fn>
Fn ResolveOriginalFor(void* comObj, size_t slot, Fn fallback) {
    if (comObj) {
        void** vtbl = *reinterpret_cast<void***>(comObj);
        AcquireSRWLockShared(&g_stateLock);
        for (size_t i = 0; i < g_patchCount; ++i) {
            if (g_patches[i].vtbl == vtbl && g_patches[i].slot == slot && g_patches[i].original) {
                void* orig = g_patches[i].original;
                ReleaseSRWLockShared(&g_stateLock);
                return reinterpret_cast<Fn>(orig);
            }
        }
        ReleaseSRWLockShared(&g_stateLock);
    }
    return fallback;
}

StreamFormat ParseWaveFormat(const WAVEFORMATEX* wfx, bool exclusive = false) {
    StreamFormat fmt;
    if (!wfx) return fmt;
    fmt.sampleRate = wfx->nSamplesPerSec;
    fmt.channels = wfx->nChannels;
    fmt.bitsPerSample = wfx->wBitsPerSample;
    fmt.exclusive = exclusive;
    fmt.isFloat = false;

    if (wfx->wFormatTag == WAVE_FORMAT_IEEE_FLOAT) {
        fmt.isFloat = (wfx->wBitsPerSample == 32);
        fmt.valid = fmt.isFloat && fmt.channels >= 1 && fmt.channels <= 8 && fmt.sampleRate >= 8000 && fmt.sampleRate <= 384000;
    } else if (wfx->wFormatTag == WAVE_FORMAT_PCM) {
        fmt.isFloat = false;
        fmt.valid = (wfx->wBitsPerSample == 16 || wfx->wBitsPerSample == 24 || wfx->wBitsPerSample == 32)
                    && fmt.channels >= 1 && fmt.channels <= 8 && fmt.sampleRate >= 8000 && fmt.sampleRate <= 384000;
    } else if (wfx->wFormatTag == WAVE_FORMAT_EXTENSIBLE && wfx->cbSize >= 22) {
        const auto* ext = reinterpret_cast<const WAVEFORMATEXTENSIBLE*>(wfx);
        if (IsEqualGUID(ext->SubFormat, KSDATAFORMAT_SUBTYPE_IEEE_FLOAT)) {
            fmt.isFloat = (wfx->wBitsPerSample == 32);
            fmt.valid = fmt.isFloat && fmt.channels >= 1 && fmt.channels <= 8 && fmt.sampleRate >= 8000 && fmt.sampleRate <= 384000;
        } else if (IsEqualGUID(ext->SubFormat, KSDATAFORMAT_SUBTYPE_PCM)) {
            fmt.isFloat = false;
            fmt.valid = (wfx->wBitsPerSample == 16 || wfx->wBitsPerSample == 24 || wfx->wBitsPerSample == 32)
                        && fmt.channels >= 1 && fmt.channels <= 8 && fmt.sampleRate >= 8000 && fmt.sampleRate <= 384000;
        }
    }
    return fmt;
}

bool PatchVtableSlotLocked(void** vtbl, size_t slot, void* replacement, void** outOriginal) {
    if (!vtbl || !replacement) return false;
    if (vtbl[slot] == replacement) return true;
    if (g_patchCount >= kMaxPatches) return false;
    DWORD oldProt = 0;
    if (!VirtualProtect(&vtbl[slot], sizeof(void*), PAGE_READWRITE, &oldProt)) {
        LogPrintf("VirtualProtect failed on vtbl=%p slot=%zu err=%lu", vtbl, slot, GetLastError());
        return false;
    }
    void* prev = InterlockedExchangePointer(&vtbl[slot], replacement);
    DWORD dummy = 0;
    VirtualProtect(&vtbl[slot], sizeof(void*), oldProt, &dummy);

    if (outOriginal && !*outOriginal) *outOriginal = prev;
    g_patches[g_patchCount++] = {vtbl, slot, prev, replacement};
    return true;
}

void RecordClientFormat(IAudioClient* client, const StreamFormat& fmt) {
    if (!client || !fmt.valid) return;
    AcquireSRWLockExclusive(&g_stateLock);
    ClientFormatEntry* target = nullptr;
    ClientFormatEntry* oldest = &g_clientFormats[0];
    for (auto& e : g_clientFormats) {
        if (e.client == client) { target = &e; break; }
        if (!e.client && !target) target = &e;
        if (e.stamp < oldest->stamp) oldest = &e;
    }
    if (!target) target = oldest;
    target->client = client;
    target->fmt = fmt;
    target->stamp = ++g_stampCounter;
    ReleaseSRWLockExclusive(&g_stateLock);
}

StreamFormat LookupClientFormat(IAudioClient* client) {
    StreamFormat fmt;
    AcquireSRWLockShared(&g_stateLock);
    for (const auto& e : g_clientFormats) {
        if (e.client == client && e.fmt.valid) { fmt = e.fmt; break; }
    }
    ReleaseSRWLockShared(&g_stateLock);
    return fmt;
}

RenderStreamSlot* BindRenderSlotLocked(IAudioRenderClient* render, IAudioClient* owner, const StreamFormat& fmt) {
    RenderStreamSlot* slot = nullptr;
    RenderStreamSlot* oldest = &g_renderSlots[0];
    for (auto& s : g_renderSlots) {
        if (s.render == render) { slot = &s; break; }
        if (!s.render && !slot) slot = &s;
        if (s.lastUsedTick < oldest->lastUsedTick) oldest = &s;
    }
    if (!slot) slot = oldest;

    AcquireSRWLockExclusive(&slot->slotLock);
    bool needReconfig = (!slot->dsp) || (slot->render != render) || (slot->ownerClient != owner) ||
                        (slot->fmt.sampleRate != fmt.sampleRate);
    slot->render = render;
    slot->ownerClient = owner;
    slot->fmt = fmt;
    slot->lastBuffer = nullptr;
    slot->lastRequested = 0;
    slot->lastUsedTick = GetTickCount64();
    if (g_cfg) slot->lastResetEpoch = g_cfg->ResetEpoch();

    // Pre-allocate scratch buffer on control thread so audio callbacks never allocate
    if (slot->scratchFloat.size() < 16384) slot->scratchFloat.resize(16384);
    if (needReconfig) {
        if (!slot->dsp) slot->dsp = std::make_unique<TaurusDspChain>();
        slot->dsp->Configure(static_cast<double>(fmt.sampleRate));
        slot->sourceFrame = 0;
    }
    ReleaseSRWLockExclusive(&slot->slotLock);

    uint32_t count = 0;
    uint64_t now = GetTickCount64();
    for (const auto& s : g_renderSlots) {
        if (s.render && (now - s.lastUsedTick) < 30000) ++count;
    }
    g_activeStreams.store(std::max<uint32_t>(1, count), std::memory_order_relaxed);
    return slot;
}

HRESULT STDMETHODCALLTYPE Hook_GetBuffer(IAudioRenderClient* self, UINT32 numFrames, BYTE** ppData);
HRESULT STDMETHODCALLTYPE Hook_ReleaseBuffer(IAudioRenderClient* self, UINT32 numFrames, DWORD dwFlags);

HRESULT STDMETHODCALLTYPE Hook_Initialize(
    IAudioClient* self, AUDCLNT_SHAREMODE shareMode, DWORD streamFlags,
    REFERENCE_TIME hnsBufferDuration, REFERENCE_TIME hnsPeriodicity,
    const WAVEFORMATEX* pFormat, LPCGUID audioSessionGuid) {
    HookGuard guard;
    FnInitialize orig = ResolveOriginalFor(self, kSlotInitialize, g_origInitialize);
    HRESULT hr = E_FAIL;
    bool usedExclusive = (shareMode == AUDCLNT_SHAREMODE_EXCLUSIVE);
    const WAVEFORMATEX* chosenFmt = pFormat;
    WAVEFORMATEXTENSIBLE pcmFallback{};

    // M5: Hardened Bit-Perfect WASAPI Exclusive negotiation (GetDevicePeriod + IsFormatSupported + alignment retry)
    if (g_cfg && g_cfg->Load().exclusiveMode && shareMode == AUDCLNT_SHAREMODE_SHARED && pFormat) {
        DWORD exclFlags = streamFlags & ~(AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY);
        REFERENCE_TIME defPeriod = 0, minPeriod = 0;
        self->GetDevicePeriod(&defPeriod, &minPeriod);
        REFERENCE_TIME exclDur = (defPeriod > 0) ? defPeriod : std::max<REFERENCE_TIME>(hnsBufferDuration, 100000);

        const WAVEFORMATEX* tryFmt = nullptr;
        if (self->IsFormatSupported(AUDCLNT_SHAREMODE_EXCLUSIVE, pFormat, nullptr) == S_OK) {
            tryFmt = pFormat;
        } else if (pFormat->nChannels >= 1 && pFormat->nChannels <= 2 && pFormat->nSamplesPerSec >= 44100) {
            // Many USB DACs require 32-bit or 24-bit integer PCM in Exclusive Mode instead of IEEE Float
            for (WORD bits : {static_cast<WORD>(32), static_cast<WORD>(24), static_cast<WORD>(16)}) {
                std::memset(&pcmFallback, 0, sizeof(pcmFallback));
                pcmFallback.Format.wFormatTag = WAVE_FORMAT_EXTENSIBLE;
                pcmFallback.Format.nChannels = pFormat->nChannels;
                pcmFallback.Format.nSamplesPerSec = pFormat->nSamplesPerSec;
                pcmFallback.Format.wBitsPerSample = bits;
                pcmFallback.Format.nBlockAlign = static_cast<WORD>(pFormat->nChannels * (bits / 8));
                pcmFallback.Format.nAvgBytesPerSec = pcmFallback.Format.nSamplesPerSec * pcmFallback.Format.nBlockAlign;
                pcmFallback.Format.cbSize = 22;
                pcmFallback.Samples.wValidBitsPerSample = (bits == 32) ? 24 : bits;
                pcmFallback.dwChannelMask = (pFormat->nChannels == 2) ? (SPEAKER_FRONT_LEFT | SPEAKER_FRONT_RIGHT) : SPEAKER_FRONT_CENTER;
                pcmFallback.SubFormat = KSDATAFORMAT_SUBTYPE_PCM;
                if (self->IsFormatSupported(AUDCLNT_SHAREMODE_EXCLUSIVE, &pcmFallback.Format, nullptr) == S_OK) {
                    tryFmt = &pcmFallback.Format;
                    break;
                }
            }
        }

        if (tryFmt) {
            hr = orig(self, AUDCLNT_SHAREMODE_EXCLUSIVE, exclFlags, exclDur, exclDur, tryFmt, audioSessionGuid);
            if (hr == AUDCLNT_E_BUFFER_SIZE_NOT_ALIGNED) {
                UINT32 alignedFrames = 0;
                if (SUCCEEDED(self->GetBufferSize(&alignedFrames)) && alignedFrames > 0) {
                    exclDur = static_cast<REFERENCE_TIME>((10000.0 * 1000.0 / tryFmt->nSamplesPerSec * alignedFrames) + 0.5);
                    hr = orig(self, AUDCLNT_SHAREMODE_EXCLUSIVE, exclFlags, exclDur, exclDur, tryFmt, audioSessionGuid);
                }
            }
            if (SUCCEEDED(hr)) {
                usedExclusive = true;
                chosenFmt = tryFmt;
                LogPrintf("M5: IAudioClient::Initialize upgraded to Bit-Perfect WASAPI EXCLUSIVE (%u Hz / %u-bit)",
                          tryFmt->nSamplesPerSec, tryFmt->wBitsPerSample);
            }
        }
    }

    if (FAILED(hr)) {
        usedExclusive = (shareMode == AUDCLNT_SHAREMODE_EXCLUSIVE);
        chosenFmt = pFormat;
        hr = orig(self, shareMode, streamFlags, hnsBufferDuration, hnsPeriodicity, pFormat, audioSessionGuid);
    }
    if (SUCCEEDED(hr) && chosenFmt) {
        StreamFormat fmt = ParseWaveFormat(chosenFmt, usedExclusive);
        if (fmt.valid) {
            RecordClientFormat(self, fmt);
            g_exclusiveActive.store(usedExclusive, std::memory_order_relaxed);
            LogPrintf("IAudioClient::Initialize client=%p rate=%u ch=%u bits=%u float=%d excl=%d",
                      self, fmt.sampleRate, fmt.channels, fmt.bitsPerSample, fmt.isFloat ? 1 : 0, usedExclusive ? 1 : 0);
        }
    }
    return hr;
}

HRESULT STDMETHODCALLTYPE Hook_InitializeShared(
    IAudioClient3* self, DWORD streamFlags, UINT32 periodInFrames,
    const WAVEFORMATEX* pFormat, LPCGUID audioSessionGuid) {
    HookGuard guard;
    FnInitializeShared orig = ResolveOriginalFor(self, kSlotInitShared, g_origInitShared);
    HRESULT hr = orig(self, streamFlags, periodInFrames, pFormat, audioSessionGuid);
    if (SUCCEEDED(hr) && pFormat) {
        StreamFormat fmt = ParseWaveFormat(pFormat, false);
        if (fmt.valid) {
            RecordClientFormat(static_cast<IAudioClient*>(self), fmt);
            g_exclusiveActive.store(false, std::memory_order_relaxed);
            LogPrintf("IAudioClient3::InitializeSharedAudioStream client=%p rate=%u ch=%u bits=%u float=%d",
                      self, fmt.sampleRate, fmt.channels, fmt.bitsPerSample, fmt.isFloat ? 1 : 0);
        }
    }
    return hr;
}

HRESULT STDMETHODCALLTYPE Hook_Reset(IAudioClient* self) {
    HookGuard guard;
    FnReset orig = ResolveOriginalFor(self, kSlotReset, g_origReset);
    HRESULT hr = orig(self);
    uint64_t newEpoch = g_sourceEpoch.fetch_add(1, std::memory_order_acq_rel) + 1;
    AcquireSRWLockShared(&g_stateLock);
    for (auto& s : g_renderSlots) {
        if (s.ownerClient == self) {
            AcquireSRWLockExclusive(&s.slotLock);
            if (s.ownerClient == self && s.dsp) {
                s.dsp->Reset();
                s.lastBuffer = nullptr;
                s.lastRequested = 0;
                s.sourceFrame = 0;
            }
            ReleaseSRWLockExclusive(&s.slotLock);
        }
    }
    ReleaseSRWLockShared(&g_stateLock);
    NotifyLosslessSourceReset(newEpoch);
    ResetIntegratedLoudness();
    return hr;
}

HRESULT STDMETHODCALLTYPE Hook_GetService(IAudioClient* self, REFIID riid, void** ppv) {
    HookGuard guard;
    FnGetService orig = ResolveOriginalFor(self, kSlotGetService, g_origGetService);
    HRESULT hr = orig(self, riid, ppv);
    if (SUCCEEDED(hr) && ppv && *ppv && IsEqualIID(riid, __uuidof(IAudioRenderClient))) {
        auto* render = static_cast<IAudioRenderClient*>(*ppv);
        StreamFormat fmt = LookupClientFormat(self);
        if (!fmt.valid) {
            WAVEFORMATEX* mix = nullptr;
            if (SUCCEEDED(self->GetMixFormat(&mix)) && mix) {
                fmt = ParseWaveFormat(mix, false);
                CoTaskMemFree(mix);
            }
        }
        if (!fmt.valid) fmt = g_defaultMixFmt;

        AcquireSRWLockExclusive(&g_stateLock);
        void** rvtbl = *reinterpret_cast<void***>(render);
        PatchVtableSlotLocked(rvtbl, kSlotGetBuffer, reinterpret_cast<void*>(&Hook_GetBuffer),
                              reinterpret_cast<void**>(&g_origGetBuffer));
        PatchVtableSlotLocked(rvtbl, kSlotReleaseBuffer, reinterpret_cast<void*>(&Hook_ReleaseBuffer),
                              reinterpret_cast<void**>(&g_origReleaseBuffer));
        BindRenderSlotLocked(render, self, fmt);
        ReleaseSRWLockExclusive(&g_stateLock);

        LogPrintf("IAudioClient::GetService(IAudioRenderClient) client=%p render=%p rate=%u ch=%u bits=%u float=%d",
                  self, render, fmt.sampleRate, fmt.channels, fmt.bitsPerSample, fmt.isFloat ? 1 : 0);
    }
    return hr;
}

RenderStreamSlot* FindSlotShared(IAudioRenderClient* self) {
    AcquireSRWLockShared(&g_stateLock);
    RenderStreamSlot* slot = nullptr;
    for (auto& s : g_renderSlots) {
        if (s.render == self) { slot = &s; break; }
    }
    ReleaseSRWLockShared(&g_stateLock);
    return slot;
}

HRESULT STDMETHODCALLTYPE Hook_GetBuffer(IAudioRenderClient* self, UINT32 numFrames, BYTE** ppData) {
    HookGuard guard;
    FnGetBuffer orig = ResolveOriginalFor(self, kSlotGetBuffer, g_origGetBuffer);
    HRESULT hr = orig(self, numFrames, ppData);
    if (SUCCEEDED(hr) && ppData && *ppData && numFrames > 0) {
        RenderStreamSlot* slot = FindSlotShared(self);
        if (!slot && g_defaultMixFmt.valid) {
            AcquireSRWLockExclusive(&g_stateLock);
            slot = BindRenderSlotLocked(self, nullptr, g_defaultMixFmt);
            ReleaseSRWLockExclusive(&g_stateLock);
        }
        if (slot) {
            AcquireSRWLockExclusive(&slot->slotLock);
            slot->lastBuffer = *ppData;
            slot->lastRequested = numFrames;
            slot->lastUsedTick = GetTickCount64();
            ReleaseSRWLockExclusive(&slot->slotLock);
        }
    }
    return hr;
}

HRESULT STDMETHODCALLTYPE Hook_ReleaseBuffer(IAudioRenderClient* self, UINT32 numFrames, DWORD dwFlags) {
    HookGuard guard;
    FnReleaseBuffer orig = ResolveOriginalFor(self, kSlotReleaseBuffer, g_origReleaseBuffer);

    RenderStreamSlot* slot = g_cfg ? FindSlotShared(self) : nullptr;
    if (slot) {
        LARGE_INTEGER t0{}, t1{};
        QueryPerformanceCounter(&t0);

        AcquireSRWLockExclusive(&slot->slotLock);
        BYTE* buf = slot->lastBuffer;
        UINT32 safeFrames = std::min(numFrames, slot->lastRequested);
        // Always clear lastBuffer even on ReleaseBuffer(0, 0) so no dangling pointer persists
        slot->lastBuffer = nullptr;
        slot->lastRequested = 0;

        if (numFrames > 0 && buf && slot->dsp && slot->fmt.valid && safeFrames > 0 && safeFrames <= 65536) {
            uint32_t resetEpoch = g_cfg->ResetEpoch();
            if (slot->lastResetEpoch != resetEpoch) {
                slot->dsp->Reset();
                slot->lastResetEpoch = resetEpoch;
            }

            TaurusAudioConfig cfg = g_cfg->Load();
            const bool isSilent = (dwFlags & AUDCLNT_BUFFERFLAGS_SILENT) != 0;
            const uint32_t ch = slot->fmt.channels;
            const uint64_t srcEpoch = g_sourceEpoch.load(std::memory_order_acquire);
            const uint64_t srcFrame = slot->sourceFrame;
            bool tailAlive = false;

            if (ch >= 1 && ch <= 8) {
                SetLosslessSpeed(cfg.losslessSpeed);
                const size_t total = static_cast<size_t>(safeFrames) * ch;
                const bool canClearSilent = (safeFrames == numFrames);

                if (slot->fmt.isFloat && slot->fmt.bitsPerSample == 32) {
                    auto* fbuf = reinterpret_cast<float*>(buf);
                    if (isSilent && (slot->dsp->TailActive() || cfg.ambientEnabled || cfg.binauralEnabled || cfg.metronomeEnabled)) {
                        std::memset(fbuf, 0, total * sizeof(float));
                    }
                    ProcessLosslessOnAudioThread(fbuf, safeFrames, ch, static_cast<double>(slot->fmt.sampleRate),
                                                 srcEpoch, srcFrame, isSilent);
                    if (!isSilent) RecordAudioTap(fbuf, safeFrames, ch, slot->fmt.sampleRate, false);
                    tailAlive = slot->dsp->ProcessInterleaved(fbuf, safeFrames, ch, cfg, isSilent);
                    if (!isSilent || tailAlive) {
                        RecordAudioTap(fbuf, safeFrames, ch, slot->fmt.sampleRate, true);
                        SampleLoopTap(fbuf, safeFrames, ch, slot->fmt.sampleRate);
                        PublishLanStreamSamples(fbuf, safeFrames, ch, slot->fmt.sampleRate);
                    }
                    if (isSilent && tailAlive && canClearSilent) dwFlags &= ~AUDCLNT_BUFFERFLAGS_SILENT;
                } else {
                    if (slot->scratchFloat.size() < total) slot->scratchFloat.resize(total);
                    if (!isSilent) {
                        if (slot->fmt.bitsPerSample == 16) {
                            auto* ibuf = reinterpret_cast<int16_t*>(buf);
                            for (size_t i = 0; i < total; ++i) slot->scratchFloat[i] = static_cast<float>(ibuf[i]) * (1.0f / 32768.0f);
                        } else if (slot->fmt.bitsPerSample == 24) {
                            const uint8_t* p = buf;
                            for (size_t i = 0; i < total; ++i, p += 3) {
                                int32_t v = p[0] | (p[1] << 8) | (static_cast<int32_t>(static_cast<int8_t>(p[2])) << 16);
                                slot->scratchFloat[i] = static_cast<float>(v) * (1.0f / 8388608.0f);
                            }
                        } else if (slot->fmt.bitsPerSample == 32) {
                            auto* ibuf = reinterpret_cast<int32_t*>(buf);
                            for (size_t i = 0; i < total; ++i) slot->scratchFloat[i] = static_cast<float>(ibuf[i]) * (1.0f / 2147483648.0f);
                        }
                    } else {
                        std::fill_n(slot->scratchFloat.data(), total, 0.0f);
                    }

                    ProcessLosslessOnAudioThread(slot->scratchFloat.data(), safeFrames, ch, static_cast<double>(slot->fmt.sampleRate),
                                                 srcEpoch, srcFrame, isSilent);
                    if (!isSilent) RecordAudioTap(slot->scratchFloat.data(), safeFrames, ch, slot->fmt.sampleRate, false);
                    tailAlive = slot->dsp->ProcessInterleaved(slot->scratchFloat.data(), safeFrames, ch, cfg, isSilent);
                    if (!isSilent || tailAlive) {
                        RecordAudioTap(slot->scratchFloat.data(), safeFrames, ch, slot->fmt.sampleRate, true);
                        SampleLoopTap(slot->scratchFloat.data(), safeFrames, ch, slot->fmt.sampleRate);
                        PublishLanStreamSamples(slot->scratchFloat.data(), safeFrames, ch, slot->fmt.sampleRate);
                        if (slot->fmt.bitsPerSample == 16) {
                            auto* ibuf = reinterpret_cast<int16_t*>(buf);
                            for (size_t i = 0; i < total; ++i) {
                                float v = std::max(-1.0f, std::min(1.0f, slot->scratchFloat[i]));
                                ibuf[i] = static_cast<int16_t>(std::lround(v * 32767.0f));
                            }
                        } else if (slot->fmt.bitsPerSample == 24) {
                            uint8_t* p = buf;
                            for (size_t i = 0; i < total; ++i, p += 3) {
                                float v = std::max(-0.9999f, std::min(0.9999f, slot->scratchFloat[i]));
                                int32_t q = static_cast<int32_t>(std::lround(v * 8388607.0f));
                                p[0] = static_cast<uint8_t>(q & 0xFF);
                                p[1] = static_cast<uint8_t>((q >> 8) & 0xFF);
                                p[2] = static_cast<uint8_t>((q >> 16) & 0xFF);
                            }
                        } else if (slot->fmt.bitsPerSample == 32) {
                            auto* ibuf = reinterpret_cast<int32_t*>(buf);
                            for (size_t i = 0; i < total; ++i) {
                                float v = std::max(-1.0f, std::min(1.0f, slot->scratchFloat[i]));
                                ibuf[i] = static_cast<int32_t>(std::llround(static_cast<double>(v) * 2147483647.0));
                            }
                        }
                        if (isSilent && tailAlive && canClearSilent) dwFlags &= ~AUDCLNT_BUFFERFLAGS_SILENT;
                    }
                }

                if (!isSilent) {
                    slot->sourceFrame += safeFrames;
                }

                g_lastSampleRate.store(slot->fmt.sampleRate, std::memory_order_relaxed);
                g_lastChannels.store(ch, std::memory_order_relaxed);
                g_lastBits.store(slot->fmt.bitsPerSample, std::memory_order_relaxed);
                g_lastIsFloat.store(slot->fmt.isFloat, std::memory_order_relaxed);
                g_exclusiveActive.store(slot->fmt.exclusive, std::memory_order_relaxed);
                g_tailActive.store(tailAlive, std::memory_order_relaxed);
                g_framesProcessed.fetch_add(safeFrames, std::memory_order_relaxed);
                g_callbackCount.fetch_add(1, std::memory_order_relaxed);
            }
        }
        ReleaseSRWLockExclusive(&slot->slotLock);

        QueryPerformanceCounter(&t1);
        if (g_qpcFreq.QuadPart > 0) {
            uint32_t us = static_cast<uint32_t>(((t1.QuadPart - t0.QuadPart) * 1000000LL) / g_qpcFreq.QuadPart);
            g_lastProcessUs.store(us, std::memory_order_relaxed);
        }
    }

    return orig(self, numFrames, dwFlags);
}

} // namespace

bool InstallWasapiHooks(AtomicAudioConfig* cfg) {
    if (!cfg) return false;
    g_cfg = cfg;
    QueryPerformanceFrequency(&g_qpcFreq);

    HRESULT coHr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    bool needUninit = SUCCEEDED(coHr);

    IMMDeviceEnumerator* enumerator = nullptr;
    IMMDevice* device = nullptr;
    IAudioClient* client = nullptr;
    IAudioClient3* client3 = nullptr;
    IAudioRenderClient* render = nullptr;
    WAVEFORMATEX* mixFmt = nullptr;
    bool ok = false;

    do {
        HRESULT hr = CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL,
                                      __uuidof(IMMDeviceEnumerator), reinterpret_cast<void**>(&enumerator));
        if (FAILED(hr) || !enumerator) break;
        hr = enumerator->GetDefaultAudioEndpoint(eRender, eConsole, &device);
        if (FAILED(hr) || !device) break;
        hr = device->Activate(__uuidof(IAudioClient), CLSCTX_ALL, nullptr, reinterpret_cast<void**>(&client));
        if (FAILED(hr) || !client) break;
        hr = client->GetMixFormat(&mixFmt);
        if (FAILED(hr) || !mixFmt) break;
        g_defaultMixFmt = ParseWaveFormat(mixFmt, false);

        hr = client->Initialize(AUDCLNT_SHAREMODE_SHARED, 0, 200000, 0, mixFmt, nullptr);
        if (FAILED(hr)) break;
        hr = client->GetService(__uuidof(IAudioRenderClient), reinterpret_cast<void**>(&render));
        if (FAILED(hr) || !render) break;
        client->QueryInterface(__uuidof(IAudioClient3), reinterpret_cast<void**>(&client3));

        AcquireSRWLockExclusive(&g_stateLock);
        size_t basePatchCount = g_patchCount;
        void** cVtbl = *reinterpret_cast<void***>(client);
        void** rVtbl = *reinterpret_cast<void***>(render);

        bool p1 = PatchVtableSlotLocked(cVtbl, kSlotInitialize, reinterpret_cast<void*>(&Hook_Initialize),
                                        reinterpret_cast<void**>(&g_origInitialize));
        bool p2 = PatchVtableSlotLocked(cVtbl, kSlotReset, reinterpret_cast<void*>(&Hook_Reset),
                                        reinterpret_cast<void**>(&g_origReset));
        bool p3 = PatchVtableSlotLocked(cVtbl, kSlotGetService, reinterpret_cast<void*>(&Hook_GetService),
                                        reinterpret_cast<void**>(&g_origGetService));
        if (client3) {
            void** c3Vtbl = *reinterpret_cast<void***>(client3);
            PatchVtableSlotLocked(c3Vtbl, kSlotInitShared, reinterpret_cast<void*>(&Hook_InitializeShared),
                                  reinterpret_cast<void**>(&g_origInitShared));
        }
        bool p4 = PatchVtableSlotLocked(rVtbl, kSlotGetBuffer, reinterpret_cast<void*>(&Hook_GetBuffer),
                                        reinterpret_cast<void**>(&g_origGetBuffer));
        bool p5 = PatchVtableSlotLocked(rVtbl, kSlotReleaseBuffer, reinterpret_cast<void*>(&Hook_ReleaseBuffer),
                                        reinterpret_cast<void**>(&g_origReleaseBuffer));

        ok = p1 && p2 && p3 && p4 && p5;
        if (!ok) {
            // Rollback partial patches on failure
            for (size_t i = basePatchCount; i < g_patchCount; ++i) {
                auto& p = g_patches[i];
                DWORD oldProt = 0;
                if (p.vtbl && p.original && VirtualProtect(&p.vtbl[p.slot], sizeof(void*), PAGE_READWRITE, &oldProt)) {
                    InterlockedExchangePointer(&p.vtbl[p.slot], p.original);
                    DWORD dummy = 0;
                    VirtualProtect(&p.vtbl[p.slot], sizeof(void*), oldProt, &dummy);
                }
            }
            g_patchCount = basePatchCount;
        }
        ReleaseSRWLockExclusive(&g_stateLock);

        g_hookInstalled.store(ok, std::memory_order_release);
        LogPrintf("WASAPI Suite v4.0 hooks installed=%d cVtbl=%p rVtbl=%p defaultRate=%u ch=%u float=%d",
                  ok ? 1 : 0, cVtbl, rVtbl, g_defaultMixFmt.sampleRate, g_defaultMixFmt.channels,
                  g_defaultMixFmt.isFloat ? 1 : 0);
    } while (false);

    if (mixFmt) CoTaskMemFree(mixFmt);
    if (render) render->Release();
    if (client3) client3->Release();
    if (client) client->Release();
    if (device) device->Release();
    if (enumerator) enumerator->Release();
    if (needUninit) CoUninitialize();
    return ok;
}

void UninstallWasapiHooks() {
    AcquireSRWLockExclusive(&g_stateLock);
    for (size_t i = 0; i < g_patchCount; ++i) {
        auto& p = g_patches[i];
        if (!p.vtbl || !p.original) continue;
        DWORD oldProt = 0;
        if (VirtualProtect(&p.vtbl[p.slot], sizeof(void*), PAGE_READWRITE, &oldProt)) {
            InterlockedExchangePointer(&p.vtbl[p.slot], p.original);
            DWORD dummy = 0;
            VirtualProtect(&p.vtbl[p.slot], sizeof(void*), oldProt, &dummy);
        }
    }
    g_patchCount = 0;
    g_hookInstalled.store(false, std::memory_order_release);
    ReleaseSRWLockExclusive(&g_stateLock);

    // Wait briefly for any in-flight hook callbacks to drain cleanly
    for (int i = 0; i < 50 && g_inFlightHooks.load(std::memory_order_acquire) > 0; ++i) {
        Sleep(5);
    }
}

WasapiTelemetry ReadWasapiTelemetry() {
    WasapiTelemetry t;
    t.hookInstalled   = g_hookInstalled.load(std::memory_order_acquire);
    t.exclusiveActive = g_exclusiveActive.load(std::memory_order_relaxed);
    t.activeStreams   = g_activeStreams.load(std::memory_order_relaxed);
    t.sampleRate      = g_lastSampleRate.load(std::memory_order_relaxed);
    t.channels        = g_lastChannels.load(std::memory_order_relaxed);
    t.bitsPerSample   = g_lastBits.load(std::memory_order_relaxed);
    t.isFloat         = g_lastIsFloat.load(std::memory_order_relaxed);
    t.tailActive      = g_tailActive.load(std::memory_order_relaxed);
    t.framesProcessed = g_framesProcessed.load(std::memory_order_relaxed);
    t.callbackCount   = g_callbackCount.load(std::memory_order_relaxed);
    t.lastProcessUs   = g_lastProcessUs.load(std::memory_order_relaxed);
    return t;
}

} // namespace taurus
