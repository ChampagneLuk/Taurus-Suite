#include "wasapi_hook.h"
#include "audio_dsp.h"
#include "log_util.h"
#include "lossless_engine.h"
#include "mystify_quality_hook.h"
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
#include <emmintrin.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstring>
#include <memory>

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
    uint32_t validBitsPerSample = 32;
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
    SRWLOCK slotLock = SRWLOCK_INIT;
    IAudioRenderClient* render = nullptr;
    IAudioClient* ownerClient = nullptr;
    StreamFormat fmt;
    BYTE* lastBuffer = nullptr;
    UINT32 lastRequested = 0;
    uint32_t lastResetEpoch = 0;
    std::atomic<uint64_t> lastUsedTick{0};
    uint64_t streamEpoch = 0;
    uint64_t sourceFrame = 0;
    uint32_t cachedCfgGen = 0;
    TaurusAudioConfig cachedCfg{};
    std::unique_ptr<TaurusDspChain> dsp;
};

constexpr size_t kMaxStreams = 32;
constexpr uint32_t kPcmChunkFrames = 512; // Stack-allocated chunk -> 0 audio-thread heap allocs!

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
std::atomic<size_t> g_patchCount{0};

// Atomic fallback originals published BEFORE vtable exchange so ResolveOriginalFor is 100% lock-free!
std::atomic<void*> g_origInitialize{nullptr};
std::atomic<void*> g_origInitShared{nullptr};
std::atomic<void*> g_origReset{nullptr};
std::atomic<void*> g_origGetService{nullptr};
std::atomic<void*> g_origGetBuffer{nullptr};
std::atomic<void*> g_origReleaseBuffer{nullptr};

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
std::atomic<uint32_t> g_lastMystifyQualityCode{0};
LARGE_INTEGER g_qpcFreq{};

inline void SyncMystifyQualityBadgeFromLossless() {
    uint32_t bits = GetLosslessActiveBitDepth();
    uint32_t code = (bits >= 24u) ? 22u : (bits > 0u ? 16u : 0u);
    if (g_lastMystifyQualityCode.load(std::memory_order_relaxed) != code) {
        g_lastMystifyQualityCode.store(code, std::memory_order_relaxed);
        SetMystifyQualityOverride(code);
    }
}

struct HookGuard {
    HookGuard() { g_inFlightHooks.fetch_add(1, std::memory_order_acquire); }
    ~HookGuard() { g_inFlightHooks.fetch_sub(1, std::memory_order_release); }
};

struct ScopedCsrFtz {
    unsigned int prev;
    ScopedCsrFtz() { prev = _mm_getcsr(); _mm_setcsr(prev | 0x8040u); }
    ~ScopedCsrFtz() { _mm_setcsr(prev); }
};

// Lock-free vtable original resolution (zero SRWLock acquisitions on the real-time audio thread!)
template <typename Fn>
Fn ResolveOriginalFor(void* comObj, size_t slot, const std::atomic<void*>& fallback) {
    if (comObj) {
        void** vtbl = *reinterpret_cast<void***>(comObj);
        size_t count = g_patchCount.load(std::memory_order_acquire);
        for (size_t i = 0; i < count; ++i) {
            if (g_patches[i].vtbl == vtbl && g_patches[i].slot == slot && g_patches[i].original) {
                return reinterpret_cast<Fn>(g_patches[i].original);
            }
        }
    }
    return reinterpret_cast<Fn>(fallback.load(std::memory_order_acquire));
}

StreamFormat ParseWaveFormat(const WAVEFORMATEX* wfx, bool exclusive = false) {
    StreamFormat fmt;
    if (!wfx) return fmt;
    fmt.sampleRate = wfx->nSamplesPerSec;
    fmt.channels = wfx->nChannels;
    fmt.bitsPerSample = wfx->wBitsPerSample;
    fmt.validBitsPerSample = wfx->wBitsPerSample;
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
        if (ext->Samples.wValidBitsPerSample > 0 && ext->Samples.wValidBitsPerSample <= wfx->wBitsPerSample) {
            fmt.validBitsPerSample = ext->Samples.wValidBitsPerSample;
        }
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

bool PatchVtableSlotLocked(void** vtbl, size_t slot, void* replacement, std::atomic<void*>* outOriginal) {
    if (!vtbl || !replacement) return false;
    if (vtbl[slot] == replacement) return true;
    size_t idx = g_patchCount.load(std::memory_order_relaxed);
    if (idx >= kMaxPatches) return false;

    void* origFn = vtbl[slot];
    // Publish patch table entry & fallback original BEFORE patching vtable so lock-free readers always see valid fn!
    g_patches[idx] = { vtbl, slot, origFn, replacement };
    if (outOriginal && !outOriginal->load(std::memory_order_relaxed)) {
        outOriginal->store(origFn, std::memory_order_release);
    }
    g_patchCount.store(idx + 1, std::memory_order_release);

    DWORD oldProt = 0;
    if (!VirtualProtect(&vtbl[slot], sizeof(void*), PAGE_READWRITE, &oldProt)) {
        g_patchCount.store(idx, std::memory_order_release);
        LogPrintf("VirtualProtect failed on vtbl=%p slot=%zu err=%lu", vtbl, slot, GetLastError());
        return false;
    }
    InterlockedExchangePointer(&vtbl[slot], replacement);
    DWORD dummy = 0;
    VirtualProtect(&vtbl[slot], sizeof(void*), oldProt, &dummy);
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

RenderStreamSlot* BindRenderSlot(IAudioRenderClient* render, IAudioClient* owner, const StreamFormat& fmt) {
    // Construct & configure DSP chain OUTSIDE g_stateLock so active audio threads never stall!
    std::unique_ptr<TaurusDspChain> freshDsp;
    uint64_t now = GetTickCount64();

    AcquireSRWLockExclusive(&g_stateLock);
    RenderStreamSlot* slot = nullptr;
    RenderStreamSlot* oldest = &g_renderSlots[0];
    uint64_t oldestTick = oldest->lastUsedTick.load(std::memory_order_relaxed);
    for (auto& s : g_renderSlots) {
        if (s.render == render) { slot = &s; break; }
        if (!s.render && !slot) slot = &s;
        uint64_t tk = s.lastUsedTick.load(std::memory_order_relaxed);
        if (tk < oldestTick) { oldest = &s; oldestTick = tk; }
    }
    if (!slot) slot = oldest;

    bool needNewDsp = false;
    {
        AcquireSRWLockExclusive(&slot->slotLock);
        bool formatChanged = (slot->fmt.sampleRate != fmt.sampleRate) ||
                             (slot->fmt.channels != fmt.channels) ||
                             (slot->fmt.bitsPerSample != fmt.bitsPerSample) ||
                             (slot->fmt.isFloat != fmt.isFloat);
        bool needReconfig = (!slot->dsp) || (slot->render != render) || (slot->ownerClient != owner) || formatChanged;
        slot->render = render;
        slot->ownerClient = owner;
        slot->fmt = fmt;
        slot->lastBuffer = nullptr;
        slot->lastRequested = 0;
        slot->lastUsedTick.store(now, std::memory_order_relaxed);
        slot->cachedCfgGen = 0;
        if (g_cfg) slot->lastResetEpoch = g_cfg->ResetEpoch();
        if (needReconfig) {
            slot->streamEpoch = g_sourceEpoch.fetch_add(1, std::memory_order_acq_rel) + 1;
            slot->sourceFrame = 0;
            needNewDsp = true;
        }
        ReleaseSRWLockExclusive(&slot->slotLock);
    }

    // Reclaim idle slots (>60s unused) to prevent 25-150 MB long-session DSP accumulation
    uint32_t count = 0;
    for (auto& s : g_renderSlots) {
        if (&s == slot) { ++count; continue; }
        uint64_t tk = s.lastUsedTick.load(std::memory_order_relaxed);
        if (s.render && now > tk && (now - tk) > 60000) {
            if (TryAcquireSRWLockExclusive(&s.slotLock)) {
                if (s.render && now > s.lastUsedTick.load(std::memory_order_relaxed) &&
                    (now - s.lastUsedTick.load(std::memory_order_relaxed)) > 60000) {
                    s.render = nullptr;
                    s.ownerClient = nullptr;
                    s.lastBuffer = nullptr;
                    s.lastRequested = 0;
                    s.dsp.reset();
                }
                ReleaseSRWLockExclusive(&s.slotLock);
            }
        } else if (s.render && (now - tk) < 30000) {
            ++count;
        }
    }
    ReleaseSRWLockExclusive(&g_stateLock);

    if (needNewDsp) {
        freshDsp = std::make_unique<TaurusDspChain>();
        freshDsp->Configure(static_cast<double>(fmt.sampleRate));
        AcquireSRWLockExclusive(&slot->slotLock);
        if (slot->render == render) {
            slot->dsp = std::move(freshDsp);
        }
        ReleaseSRWLockExclusive(&slot->slotLock);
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
    FnInitialize orig = ResolveOriginalFor<FnInitialize>(self, kSlotInitialize, g_origInitialize);
    HRESULT hr = E_FAIL;
    bool usedExclusive = (shareMode == AUDCLNT_SHAREMODE_EXCLUSIVE);
    const WAVEFORMATEX* chosenFmt = pFormat;

    // Safe Bit-Perfect WASAPI Exclusive upgrade: ONLY upgrade when the exact pFormat Spotify writes
    // is supported by the hardware in Exclusive Mode (prevents frame-stride mismatch / buffer overflow!).
    if (g_cfg && g_cfg->Load().exclusiveMode && shareMode == AUDCLNT_SHAREMODE_SHARED && pFormat) {
        if (self->IsFormatSupported(AUDCLNT_SHAREMODE_EXCLUSIVE, pFormat, nullptr) == S_OK) {
            DWORD exclFlags = streamFlags & ~(AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY);
            REFERENCE_TIME defPeriod = 0, minPeriod = 0;
            self->GetDevicePeriod(&defPeriod, &minPeriod);
            REFERENCE_TIME exclDur = (defPeriod > 0) ? defPeriod : std::max<REFERENCE_TIME>(hnsBufferDuration, 100000);
            // MSDN: non-event-driven Exclusive streams must pass hnsPeriodicity = 0
            REFERENCE_TIME exclPeriod = (exclFlags & AUDCLNT_STREAMFLAGS_EVENTCALLBACK) ? exclDur : 0;
            hr = orig(self, AUDCLNT_SHAREMODE_EXCLUSIVE, exclFlags, exclDur, exclPeriod, pFormat, audioSessionGuid);
            if (SUCCEEDED(hr)) {
                usedExclusive = true;
                chosenFmt = pFormat;
                LogPrintf("IAudioClient::Initialize upgraded to Bit-Perfect WASAPI EXCLUSIVE (%u Hz / %u-bit)",
                          pFormat->nSamplesPerSec, pFormat->wBitsPerSample);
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
            LogPrintf("IAudioClient::Initialize client=%p rate=%u ch=%u bits=%u valid=%u float=%d excl=%d",
                      self, fmt.sampleRate, fmt.channels, fmt.bitsPerSample, fmt.validBitsPerSample,
                      fmt.isFloat ? 1 : 0, usedExclusive ? 1 : 0);
        }
    }
    return hr;
}

HRESULT STDMETHODCALLTYPE Hook_InitializeShared(
    IAudioClient3* self, DWORD streamFlags, UINT32 periodInFrames,
    const WAVEFORMATEX* pFormat, LPCGUID audioSessionGuid) {
    HookGuard guard;
    FnInitializeShared orig = ResolveOriginalFor<FnInitializeShared>(self, kSlotInitShared, g_origInitShared);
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
    FnReset orig = ResolveOriginalFor<FnReset>(self, kSlotReset, g_origReset);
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
                s.streamEpoch = newEpoch;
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
    FnGetService orig = ResolveOriginalFor<FnGetService>(self, kSlotGetService, g_origGetService);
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
        PatchVtableSlotLocked(rvtbl, kSlotGetBuffer, reinterpret_cast<void*>(&Hook_GetBuffer), &g_origGetBuffer);
        PatchVtableSlotLocked(rvtbl, kSlotReleaseBuffer, reinterpret_cast<void*>(&Hook_ReleaseBuffer), &g_origReleaseBuffer);
        ReleaseSRWLockExclusive(&g_stateLock);

        BindRenderSlot(render, self, fmt);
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

inline float ClampUnitFinite(float v) {
    if (!std::isfinite(v)) return 0.0f;
    return (v < -1.0f) ? -1.0f : (v > 1.0f ? 1.0f : v);
}

HRESULT STDMETHODCALLTYPE Hook_GetBuffer(IAudioRenderClient* self, UINT32 numFrames, BYTE** ppData) {
    HookGuard guard;
    FnGetBuffer orig = ResolveOriginalFor<FnGetBuffer>(self, kSlotGetBuffer, g_origGetBuffer);
    HRESULT hr = orig(self, numFrames, ppData);
    if (SUCCEEDED(hr) && ppData && *ppData && numFrames > 0) {
        RenderStreamSlot* slot = FindSlotShared(self);
        if (!slot && g_defaultMixFmt.valid) {
            slot = BindRenderSlot(self, nullptr, g_defaultMixFmt);
        }
        if (slot) {
            AcquireSRWLockExclusive(&slot->slotLock);
            if (slot->render == self) {
                slot->lastBuffer = *ppData;
                slot->lastRequested = numFrames;
                slot->lastUsedTick.store(GetTickCount64(), std::memory_order_relaxed);
            }
            ReleaseSRWLockExclusive(&slot->slotLock);
        }
    }
    return hr;
}

HRESULT STDMETHODCALLTYPE Hook_ReleaseBuffer(IAudioRenderClient* self, UINT32 numFrames, DWORD dwFlags) {
    HookGuard guard;
    FnReleaseBuffer orig = ResolveOriginalFor<FnReleaseBuffer>(self, kSlotReleaseBuffer, g_origReleaseBuffer);

    RenderStreamSlot* slot = g_cfg ? FindSlotShared(self) : nullptr;
    if (slot) {
        ScopedCsrFtz ftz;
        LARGE_INTEGER t0{}, t1{};
        QueryPerformanceCounter(&t0);

        AcquireSRWLockExclusive(&slot->slotLock);
        if (slot->render != self) {
            ReleaseSRWLockExclusive(&slot->slotLock);
            return orig(self, numFrames, dwFlags);
        }
        BYTE* buf = slot->lastBuffer;
        UINT32 safeFrames = std::min(numFrames, slot->lastRequested);
        slot->lastBuffer = nullptr;
        slot->lastRequested = 0;

        if (numFrames > 0 && buf && slot->dsp && slot->fmt.valid && safeFrames > 0 && safeFrames <= 65536) {
            uint32_t resetEpoch = g_cfg->ResetEpoch();
            if (slot->lastResetEpoch != resetEpoch) {
                slot->dsp->Reset();
                slot->lastResetEpoch = resetEpoch;
            }

            // Only copy ~700-byte TaurusAudioConfig when generation actually changed!
            uint32_t curGen = g_cfg->Generation();
            if (slot->cachedCfgGen != curGen) {
                slot->cachedCfg = g_cfg->Load();
                slot->cachedCfgGen = curGen;
            }
            const TaurusAudioConfig& cfg = slot->cachedCfg;

            const bool isSilent = (dwFlags & AUDCLNT_BUFFERFLAGS_SILENT) != 0;
            const uint32_t ch = slot->fmt.channels;
            const uint64_t srcEpoch = slot->streamEpoch ? slot->streamEpoch : g_sourceEpoch.load(std::memory_order_acquire);
            const uint64_t srcFrame = slot->sourceFrame;
            bool tailAlive = false;

            if (ch >= 1 && ch <= 8) {
                // Only engage FLAC varispeed when Master DSP and Pitch/Time-Stretch are both enabled.
                SetLosslessSpeed((cfg.masterEnabled && cfg.pitchEnabled) ? cfg.losslessSpeed : 1.0f);
                const bool canClearSilent = (safeFrames == numFrames);

                if (slot->fmt.isFloat && slot->fmt.bitsPerSample == 32) {
                    const size_t total = static_cast<size_t>(safeFrames) * ch;
                    auto* fbuf = reinterpret_cast<float*>(buf);
                    if (isSilent && (slot->dsp->TailActive() || cfg.ambientEnabled || cfg.binauralEnabled || cfg.metronomeEnabled)) {
                        std::memset(fbuf, 0, total * sizeof(float));
                    }
                    ProcessLosslessOnAudioThread(fbuf, safeFrames, ch, static_cast<double>(slot->fmt.sampleRate),
                                                 srcEpoch, srcFrame, isSilent);
                    SetLosslessPlayingForDsp(IsLosslessPlaying());
                    SyncMystifyQualityBadgeFromLossless();
                    if (!isSilent) RecordAudioTap(fbuf, safeFrames, ch, slot->fmt.sampleRate, false);
                    tailAlive = slot->dsp->ProcessInterleaved(fbuf, safeFrames, ch, cfg, isSilent);
                    if (!isSilent || tailAlive) {
                        RecordAudioTap(fbuf, safeFrames, ch, slot->fmt.sampleRate, true);
                        SampleLoopTap(fbuf, safeFrames, ch, slot->fmt.sampleRate);
                        PublishLanStreamSamples(fbuf, safeFrames, ch, slot->fmt.sampleRate);
                    }
                    if (isSilent && tailAlive && canClearSilent) dwFlags &= ~AUDCLNT_BUFFERFLAGS_SILENT;
                } else {
                    // Chunked stack buffer conversion: ZERO heap allocations on audio thread!
                    alignas(16) float chunkF[kPcmChunkFrames * 8];
                    const uint32_t bpsBytes = slot->fmt.bitsPerSample / 8;
                    const uint32_t frameBytes = ch * bpsBytes;
                    uint32_t off = 0;
                    while (off < safeFrames) {
                        const uint32_t n = std::min(kPcmChunkFrames, safeFrames - off);
                        const size_t cnt = static_cast<size_t>(n) * ch;
                        BYTE* pChunk = buf + static_cast<size_t>(off) * frameBytes;

                        if (!isSilent) {
                            if (slot->fmt.bitsPerSample == 16) {
                                auto* ibuf = reinterpret_cast<int16_t*>(pChunk);
                                for (size_t i = 0; i < cnt; ++i) chunkF[i] = static_cast<float>(ibuf[i]) * (1.0f / 32768.0f);
                            } else if (slot->fmt.bitsPerSample == 24) {
                                const uint8_t* p = pChunk;
                                for (size_t i = 0; i < cnt; ++i, p += 3) {
                                    int32_t v = p[0] | (p[1] << 8) | (static_cast<int32_t>(static_cast<int8_t>(p[2])) << 16);
                                    chunkF[i] = static_cast<float>(v) * (1.0f / 8388608.0f);
                                }
                            } else if (slot->fmt.bitsPerSample == 32) {
                                auto* ibuf = reinterpret_cast<int32_t*>(pChunk);
                                for (size_t i = 0; i < cnt; ++i) chunkF[i] = static_cast<float>(ibuf[i]) * (1.0f / 2147483648.0f);
                            }
                        } else {
                            std::memset(chunkF, 0, cnt * sizeof(float));
                        }

                        ProcessLosslessOnAudioThread(chunkF, n, ch, static_cast<double>(slot->fmt.sampleRate),
                                                     srcEpoch, srcFrame + off, isSilent);
                        SetLosslessPlayingForDsp(IsLosslessPlaying());
                        SyncMystifyQualityBadgeFromLossless();
                        if (!isSilent) RecordAudioTap(chunkF, n, ch, slot->fmt.sampleRate, false);
                        bool chunkTail = slot->dsp->ProcessInterleaved(chunkF, n, ch, cfg, isSilent);
                        tailAlive = tailAlive || chunkTail;

                        if (!isSilent || chunkTail) {
                            RecordAudioTap(chunkF, n, ch, slot->fmt.sampleRate, true);
                            SampleLoopTap(chunkF, n, ch, slot->fmt.sampleRate);
                            PublishLanStreamSamples(chunkF, n, ch, slot->fmt.sampleRate);

                            if (slot->fmt.bitsPerSample == 16) {
                                auto* ibuf = reinterpret_cast<int16_t*>(pChunk);
                                for (size_t i = 0; i < cnt; ++i) {
                                    float v = ClampUnitFinite(chunkF[i]);
                                    int32_t q = _mm_cvtss_si32(_mm_set_ss(v * 32767.0f));
                                    ibuf[i] = static_cast<int16_t>(std::max(-32768, std::min(32767, q)));
                                }
                            } else if (slot->fmt.bitsPerSample == 24) {
                                uint8_t* p = pChunk;
                                for (size_t i = 0; i < cnt; ++i, p += 3) {
                                    float v = ClampUnitFinite(chunkF[i]);
                                    int32_t q = _mm_cvtss_si32(_mm_set_ss(v * 8388607.0f));
                                    q = std::max(-8388608, std::min(8388607, q));
                                    p[0] = static_cast<uint8_t>(q & 0xFF);
                                    p[1] = static_cast<uint8_t>((q >> 8) & 0xFF);
                                    p[2] = static_cast<uint8_t>((q >> 16) & 0xFF);
                                }
                            } else if (slot->fmt.bitsPerSample == 32) {
                                auto* ibuf = reinterpret_cast<int32_t*>(pChunk);
                                const bool pad24 = (slot->fmt.validBitsPerSample == 24);
                                for (size_t i = 0; i < cnt; ++i) {
                                    float v = ClampUnitFinite(chunkF[i]);
                                    if (pad24) {
                                        int32_t q = _mm_cvtss_si32(_mm_set_ss(v * 8388607.0f));
                                        q = std::max(-8388608, std::min(8388607, q));
                                        ibuf[i] = q << 8;
                                    } else {
                                        double d = static_cast<double>(v) * 2147483647.0;
                                        ibuf[i] = static_cast<int32_t>(std::max(-2147483648.0, std::min(2147483647.0, d)));
                                    }
                                }
                            }
                        }
                        off += n;
                    }
                    if (isSilent && tailAlive && canClearSilent) dwFlags &= ~AUDCLNT_BUFFERFLAGS_SILENT;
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
        size_t basePatchCount = g_patchCount.load(std::memory_order_relaxed);
        void** cVtbl = *reinterpret_cast<void***>(client);
        void** rVtbl = *reinterpret_cast<void***>(render);

        bool p1 = PatchVtableSlotLocked(cVtbl, kSlotInitialize, reinterpret_cast<void*>(&Hook_Initialize), &g_origInitialize);
        bool p2 = PatchVtableSlotLocked(cVtbl, kSlotReset, reinterpret_cast<void*>(&Hook_Reset), &g_origReset);
        bool p3 = PatchVtableSlotLocked(cVtbl, kSlotGetService, reinterpret_cast<void*>(&Hook_GetService), &g_origGetService);
        if (client3) {
            void** c3Vtbl = *reinterpret_cast<void***>(client3);
            PatchVtableSlotLocked(c3Vtbl, kSlotInitShared, reinterpret_cast<void*>(&Hook_InitializeShared), &g_origInitShared);
        }
        bool p4 = PatchVtableSlotLocked(rVtbl, kSlotGetBuffer, reinterpret_cast<void*>(&Hook_GetBuffer), &g_origGetBuffer);
        bool p5 = PatchVtableSlotLocked(rVtbl, kSlotReleaseBuffer, reinterpret_cast<void*>(&Hook_ReleaseBuffer), &g_origReleaseBuffer);

        ok = p1 && p2 && p3 && p4 && p5;
        if (!ok) {
            size_t curCount = g_patchCount.load(std::memory_order_relaxed);
            for (size_t i = basePatchCount; i < curCount; ++i) {
                auto& p = g_patches[i];
                DWORD oldProt = 0;
                if (p.vtbl && p.original && VirtualProtect(&p.vtbl[p.slot], sizeof(void*), PAGE_READWRITE, &oldProt)) {
                    InterlockedExchangePointer(&p.vtbl[p.slot], p.original);
                    DWORD dummy = 0;
                    VirtualProtect(&p.vtbl[p.slot], sizeof(void*), oldProt, &dummy);
                }
            }
            g_patchCount.store(basePatchCount, std::memory_order_release);
        }
        ReleaseSRWLockExclusive(&g_stateLock);

        g_hookInstalled.store(ok, std::memory_order_release);
        LogPrintf("WASAPI Suite v4.1 hooks installed=%d cVtbl=%p rVtbl=%p defaultRate=%u ch=%u float=%d",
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
    size_t count = g_patchCount.load(std::memory_order_relaxed);
    for (size_t i = 0; i < count; ++i) {
        auto& p = g_patches[i];
        if (!p.vtbl || !p.original) continue;
        DWORD oldProt = 0;
        if (VirtualProtect(&p.vtbl[p.slot], sizeof(void*), PAGE_READWRITE, &oldProt)) {
            InterlockedExchangePointer(&p.vtbl[p.slot], p.original);
            DWORD dummy = 0;
            VirtualProtect(&p.vtbl[p.slot], sizeof(void*), oldProt, &dummy);
        }
    }
    g_hookInstalled.store(false, std::memory_order_release);
    ReleaseSRWLockExclusive(&g_stateLock);

    // Keep g_patches intact until all in-flight hooks have resolved originals and drained!
    for (int i = 0; i < 50 && g_inFlightHooks.load(std::memory_order_acquire) > 0; ++i) {
        Sleep(5);
    }
    g_patchCount.store(0, std::memory_order_release);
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
