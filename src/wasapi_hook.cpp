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
    bool valid = false;
};

struct ClientFormatEntry {
    IAudioClient* client = nullptr;
    StreamFormat fmt;
    uint64_t stamp = 0;
};

struct RenderStreamSlot {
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
constexpr size_t kMaxPatches = 24;
PatchedVtable g_patches[kMaxPatches]{};
size_t g_patchCount = 0;

FnInitialize g_origInitialize = nullptr;
FnInitializeShared g_origInitShared = nullptr;
FnReset g_origReset = nullptr;
FnGetService g_origGetService = nullptr;
FnGetBuffer g_origGetBuffer = nullptr;
FnReleaseBuffer g_origReleaseBuffer = nullptr;

std::atomic<bool> g_hookInstalled{false};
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

StreamFormat ParseWaveFormat(const WAVEFORMATEX* wfx) {
    StreamFormat fmt;
    if (!wfx) return fmt;
    fmt.sampleRate = wfx->nSamplesPerSec;
    fmt.channels = wfx->nChannels;
    fmt.bitsPerSample = wfx->wBitsPerSample;
    fmt.isFloat = false;

    if (wfx->wFormatTag == WAVE_FORMAT_IEEE_FLOAT) {
        fmt.isFloat = (wfx->wBitsPerSample == 32);
        fmt.valid = fmt.isFloat && fmt.channels >= 1 && fmt.sampleRate >= 8000;
    } else if (wfx->wFormatTag == WAVE_FORMAT_PCM) {
        fmt.isFloat = false;
        fmt.valid = (wfx->wBitsPerSample == 16 || wfx->wBitsPerSample == 32)
                    && fmt.channels >= 1 && fmt.sampleRate >= 8000;
    } else if (wfx->wFormatTag == WAVE_FORMAT_EXTENSIBLE && wfx->cbSize >= 22) {
        const auto* ext = reinterpret_cast<const WAVEFORMATEXTENSIBLE*>(wfx);
        if (IsEqualGUID(ext->SubFormat, KSDATAFORMAT_SUBTYPE_IEEE_FLOAT)) {
            fmt.isFloat = (wfx->wBitsPerSample == 32);
            fmt.valid = fmt.isFloat && fmt.channels >= 1 && fmt.sampleRate >= 8000;
        } else if (IsEqualGUID(ext->SubFormat, KSDATAFORMAT_SUBTYPE_PCM)) {
            fmt.isFloat = false;
            fmt.valid = (wfx->wBitsPerSample == 16 || wfx->wBitsPerSample == 32)
                        && fmt.channels >= 1 && fmt.sampleRate >= 8000;
        }
    }
    return fmt;
}

bool PatchVtableSlot(void** vtbl, size_t slot, void* replacement, void** outOriginal) {
    if (!vtbl || !replacement) return false;
    if (vtbl[slot] == replacement) return true;
    DWORD oldProt = 0;
    if (!VirtualProtect(&vtbl[slot], sizeof(void*), PAGE_READWRITE, &oldProt)) {
        LogPrintf("VirtualProtect failed on vtbl=%p slot=%zu err=%lu", vtbl, slot, GetLastError());
        return false;
    }
    void* prev = InterlockedExchangePointer(&vtbl[slot], replacement);
    DWORD dummy = 0;
    VirtualProtect(&vtbl[slot], sizeof(void*), oldProt, &dummy);

    if (outOriginal && !*outOriginal) *outOriginal = prev;
    if (g_patchCount < kMaxPatches) {
        g_patches[g_patchCount++] = {vtbl, slot, prev, replacement};
    }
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

    bool needReconfig = (!slot->dsp) || (slot->render != render) || (slot->fmt.sampleRate != fmt.sampleRate);
    slot->render = render;
    slot->ownerClient = owner;
    slot->fmt = fmt;
    slot->lastBuffer = nullptr;
    slot->lastRequested = 0;
    slot->lastUsedTick = GetTickCount64();
    if (g_cfg) slot->lastResetEpoch = g_cfg->ResetEpoch();

    if (needReconfig) {
        if (!slot->dsp) slot->dsp = std::make_unique<TaurusDspChain>();
        slot->dsp->Configure(static_cast<double>(fmt.sampleRate));
        slot->sourceFrame = 0;
    }

    uint32_t count = 0;
    for (const auto& s : g_renderSlots) { if (s.render) ++count; }
    g_activeStreams.store(count, std::memory_order_relaxed);
    return slot;
}

HRESULT STDMETHODCALLTYPE Hook_GetBuffer(IAudioRenderClient* self, UINT32 numFrames, BYTE** ppData);
HRESULT STDMETHODCALLTYPE Hook_ReleaseBuffer(IAudioRenderClient* self, UINT32 numFrames, DWORD dwFlags);

HRESULT STDMETHODCALLTYPE Hook_Initialize(
    IAudioClient* self, AUDCLNT_SHAREMODE shareMode, DWORD streamFlags,
    REFERENCE_TIME hnsBufferDuration, REFERENCE_TIME hnsPeriodicity,
    const WAVEFORMATEX* pFormat, LPCGUID audioSessionGuid) {
    HRESULT hr = E_FAIL;
    // #24 Optional WASAPI Exclusive Mode (falls back seamlessly to shared if hardware rejects format)
    if (g_cfg && g_cfg->Load().exclusiveMode && shareMode == AUDCLNT_SHAREMODE_SHARED && pFormat) {
        DWORD exclFlags = streamFlags & ~AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM;
        hr = g_origInitialize(self, AUDCLNT_SHAREMODE_EXCLUSIVE, exclFlags, hnsBufferDuration,
                              hnsBufferDuration, pFormat, audioSessionGuid);
        if (SUCCEEDED(hr)) {
            LogPrintf("IAudioClient::Initialize upgraded to WASAPI EXCLUSIVE mode!");
        }
    }
    if (FAILED(hr)) {
        hr = g_origInitialize(self, shareMode, streamFlags, hnsBufferDuration,
                              hnsPeriodicity, pFormat, audioSessionGuid);
    }
    if (SUCCEEDED(hr) && pFormat) {
        StreamFormat fmt = ParseWaveFormat(pFormat);
        if (fmt.valid) {
            RecordClientFormat(self, fmt);
            LogPrintf("IAudioClient::Initialize client=%p rate=%u ch=%u bits=%u float=%d mode=%d",
                      self, fmt.sampleRate, fmt.channels, fmt.bitsPerSample, fmt.isFloat ? 1 : 0, (int)shareMode);
        }
    }
    return hr;
}

HRESULT STDMETHODCALLTYPE Hook_InitializeShared(
    IAudioClient3* self, DWORD streamFlags, UINT32 periodInFrames,
    const WAVEFORMATEX* pFormat, LPCGUID audioSessionGuid) {
    HRESULT hr = g_origInitShared(self, streamFlags, periodInFrames, pFormat, audioSessionGuid);
    if (SUCCEEDED(hr) && pFormat) {
        StreamFormat fmt = ParseWaveFormat(pFormat);
        if (fmt.valid) {
            RecordClientFormat(static_cast<IAudioClient*>(self), fmt);
            LogPrintf("IAudioClient3::InitializeSharedAudioStream client=%p rate=%u ch=%u bits=%u float=%d",
                      self, fmt.sampleRate, fmt.channels, fmt.bitsPerSample, fmt.isFloat ? 1 : 0);
        }
    }
    return hr;
}

HRESULT STDMETHODCALLTYPE Hook_Reset(IAudioClient* self) {
    HRESULT hr = g_origReset(self);
    uint64_t newEpoch = g_sourceEpoch.fetch_add(1, std::memory_order_acq_rel) + 1;
    AcquireSRWLockExclusive(&g_stateLock);
    for (auto& s : g_renderSlots) {
        if (s.ownerClient == self && s.dsp) {
            s.dsp->Reset();
            s.lastBuffer = nullptr;
            s.sourceFrame = 0;
        }
    }
    ReleaseSRWLockExclusive(&g_stateLock);
    NotifyLosslessSourceReset(newEpoch);
    return hr;
}

HRESULT STDMETHODCALLTYPE Hook_GetService(IAudioClient* self, REFIID riid, void** ppv) {
    HRESULT hr = g_origGetService(self, riid, ppv);
    if (SUCCEEDED(hr) && ppv && *ppv && IsEqualIID(riid, __uuidof(IAudioRenderClient))) {
        auto* render = static_cast<IAudioRenderClient*>(*ppv);
        StreamFormat fmt = LookupClientFormat(self);
        if (!fmt.valid) {
            WAVEFORMATEX* mix = nullptr;
            if (SUCCEEDED(self->GetMixFormat(&mix)) && mix) {
                fmt = ParseWaveFormat(mix);
                CoTaskMemFree(mix);
            }
        }
        if (!fmt.valid) fmt = g_defaultMixFmt;

        AcquireSRWLockExclusive(&g_stateLock);
        void** rvtbl = *reinterpret_cast<void***>(render);
        PatchVtableSlot(rvtbl, kSlotGetBuffer, reinterpret_cast<void*>(&Hook_GetBuffer),
                        reinterpret_cast<void**>(&g_origGetBuffer));
        PatchVtableSlot(rvtbl, kSlotReleaseBuffer, reinterpret_cast<void*>(&Hook_ReleaseBuffer),
                        reinterpret_cast<void**>(&g_origReleaseBuffer));
        BindRenderSlotLocked(render, self, fmt);
        ReleaseSRWLockExclusive(&g_stateLock);

        LogPrintf("IAudioClient::GetService(IAudioRenderClient) client=%p render=%p rate=%u ch=%u float=%d",
                  self, render, fmt.sampleRate, fmt.channels, fmt.isFloat ? 1 : 0);
    }
    return hr;
}

HRESULT STDMETHODCALLTYPE Hook_GetBuffer(IAudioRenderClient* self, UINT32 numFrames, BYTE** ppData) {
    HRESULT hr = g_origGetBuffer(self, numFrames, ppData);
    if (SUCCEEDED(hr) && ppData && *ppData && numFrames > 0) {
        AcquireSRWLockExclusive(&g_stateLock);
        RenderStreamSlot* slot = nullptr;
        for (auto& s : g_renderSlots) {
            if (s.render == self) { slot = &s; break; }
        }
        if (!slot && g_defaultMixFmt.valid) {
            slot = BindRenderSlotLocked(self, nullptr, g_defaultMixFmt);
        }
        if (slot) {
            slot->lastBuffer = *ppData;
            slot->lastRequested = numFrames;
            slot->lastUsedTick = GetTickCount64();
        }
        ReleaseSRWLockExclusive(&g_stateLock);
    }
    return hr;
}

HRESULT STDMETHODCALLTYPE Hook_ReleaseBuffer(IAudioRenderClient* self, UINT32 numFrames, DWORD dwFlags) {
    if (g_cfg && numFrames > 0) {
        LARGE_INTEGER t0{}, t1{};
        QueryPerformanceCounter(&t0);

        AcquireSRWLockExclusive(&g_stateLock);
        RenderStreamSlot* slot = nullptr;
        for (auto& s : g_renderSlots) {
            if (s.render == self) { slot = &s; break; }
        }

        if (slot && slot->lastBuffer && slot->dsp && slot->fmt.valid) {
            BYTE* buf = slot->lastBuffer;
            UINT32 safeFrames = std::min(numFrames, slot->lastRequested);
            slot->lastBuffer = nullptr;
            slot->lastRequested = 0;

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

            if (safeFrames > 0 && ch >= 1) {
                SetLosslessSpeed(cfg.losslessSpeed);
                if (slot->fmt.isFloat && slot->fmt.bitsPerSample == 32) {
                    auto* fbuf = reinterpret_cast<float*>(buf);
                    if (isSilent && (slot->dsp->TailActive() || cfg.ambientEnabled)) {
                        std::memset(fbuf, 0, static_cast<size_t>(safeFrames) * ch * sizeof(float));
                    }
                    ProcessLosslessOnAudioThread(fbuf, safeFrames, ch, static_cast<double>(slot->fmt.sampleRate),
                                                 srcEpoch, srcFrame, isSilent);
                    if (!isSilent) RecordAudioTap(fbuf, safeFrames, ch, slot->fmt.sampleRate, false);
                    tailAlive = slot->dsp->ProcessInterleaved(fbuf, safeFrames, ch, cfg, isSilent);
                    if (!isSilent || tailAlive) {
                        RecordAudioTap(fbuf, safeFrames, ch, slot->fmt.sampleRate, true);
                        PublishLanStreamSamples(fbuf, safeFrames, ch, slot->fmt.sampleRate);
                    }
                    if (isSilent && tailAlive) dwFlags &= ~AUDCLNT_BUFFERFLAGS_SILENT;
                } else if (!slot->fmt.isFloat && slot->fmt.bitsPerSample == 16) {
                    const size_t total = static_cast<size_t>(safeFrames) * ch;
                    if (slot->scratchFloat.size() < total) slot->scratchFloat.resize(total);
                    auto* ibuf = reinterpret_cast<int16_t*>(buf);
                    if (!isSilent) {
                        for (size_t i = 0; i < total; ++i) slot->scratchFloat[i] = static_cast<float>(ibuf[i]) * (1.0f / 32768.0f);
                    } else {
                        std::fill_n(slot->scratchFloat.data(), total, 0.0f);
                    }
                    ProcessLosslessOnAudioThread(slot->scratchFloat.data(), safeFrames, ch, static_cast<double>(slot->fmt.sampleRate),
                                                 srcEpoch, srcFrame, isSilent);
                    if (!isSilent) RecordAudioTap(slot->scratchFloat.data(), safeFrames, ch, slot->fmt.sampleRate, false);
                    tailAlive = slot->dsp->ProcessInterleaved(slot->scratchFloat.data(), safeFrames, ch, cfg, isSilent);
                    if (!isSilent || tailAlive) {
                        RecordAudioTap(slot->scratchFloat.data(), safeFrames, ch, slot->fmt.sampleRate, true);
                        PublishLanStreamSamples(slot->scratchFloat.data(), safeFrames, ch, slot->fmt.sampleRate);
                        for (size_t i = 0; i < total; ++i) {
                            float v = std::max(-1.0f, std::min(1.0f, slot->scratchFloat[i]));
                            ibuf[i] = static_cast<int16_t>(std::lround(v * 32767.0f));
                        }
                        if (isSilent && tailAlive) dwFlags &= ~AUDCLNT_BUFFERFLAGS_SILENT;
                    }
                } else if (!slot->fmt.isFloat && slot->fmt.bitsPerSample == 32) {
                    const size_t total = static_cast<size_t>(safeFrames) * ch;
                    if (slot->scratchFloat.size() < total) slot->scratchFloat.resize(total);
                    auto* ibuf = reinterpret_cast<int32_t*>(buf);
                    if (!isSilent) {
                        for (size_t i = 0; i < total; ++i) slot->scratchFloat[i] = static_cast<float>(ibuf[i]) * (1.0f / 2147483648.0f);
                    } else {
                        std::fill_n(slot->scratchFloat.data(), total, 0.0f);
                    }
                    ProcessLosslessOnAudioThread(slot->scratchFloat.data(), safeFrames, ch, static_cast<double>(slot->fmt.sampleRate),
                                                 srcEpoch, srcFrame, isSilent);
                    if (!isSilent) RecordAudioTap(slot->scratchFloat.data(), safeFrames, ch, slot->fmt.sampleRate, false);
                    tailAlive = slot->dsp->ProcessInterleaved(slot->scratchFloat.data(), safeFrames, ch, cfg, isSilent);
                    if (!isSilent || tailAlive) {
                        RecordAudioTap(slot->scratchFloat.data(), safeFrames, ch, slot->fmt.sampleRate, true);
                        PublishLanStreamSamples(slot->scratchFloat.data(), safeFrames, ch, slot->fmt.sampleRate);
                        for (size_t i = 0; i < total; ++i) {
                            float v = std::max(-1.0f, std::min(1.0f, slot->scratchFloat[i]));
                            ibuf[i] = static_cast<int32_t>(std::llround(static_cast<double>(v) * 2147483647.0));
                        }
                        if (isSilent && tailAlive) dwFlags &= ~AUDCLNT_BUFFERFLAGS_SILENT;
                    }
                }

                if (!isSilent) {
                    slot->sourceFrame += safeFrames;
                }

                g_lastSampleRate.store(slot->fmt.sampleRate, std::memory_order_relaxed);
                g_lastChannels.store(ch, std::memory_order_relaxed);
                g_lastBits.store(slot->fmt.bitsPerSample, std::memory_order_relaxed);
                g_lastIsFloat.store(slot->fmt.isFloat, std::memory_order_relaxed);
                g_tailActive.store(tailAlive, std::memory_order_relaxed);
                g_framesProcessed.fetch_add(safeFrames, std::memory_order_relaxed);
                g_callbackCount.fetch_add(1, std::memory_order_relaxed);
            }
        }
        ReleaseSRWLockExclusive(&g_stateLock);

        QueryPerformanceCounter(&t1);
        if (g_qpcFreq.QuadPart > 0) {
            uint32_t us = static_cast<uint32_t>(((t1.QuadPart - t0.QuadPart) * 1000000LL) / g_qpcFreq.QuadPart);
            g_lastProcessUs.store(us, std::memory_order_relaxed);
        }
    }

    return g_origReleaseBuffer(self, numFrames, dwFlags);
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
        g_defaultMixFmt = ParseWaveFormat(mixFmt);

        hr = client->Initialize(AUDCLNT_SHAREMODE_SHARED, 0, 200000, 0, mixFmt, nullptr);
        if (FAILED(hr)) break;
        hr = client->GetService(__uuidof(IAudioRenderClient), reinterpret_cast<void**>(&render));
        if (FAILED(hr) || !render) break;
        client->QueryInterface(__uuidof(IAudioClient3), reinterpret_cast<void**>(&client3));

        AcquireSRWLockExclusive(&g_stateLock);
        void** cVtbl = *reinterpret_cast<void***>(client);
        void** rVtbl = *reinterpret_cast<void***>(render);

        bool p1 = PatchVtableSlot(cVtbl, kSlotInitialize, reinterpret_cast<void*>(&Hook_Initialize),
                                  reinterpret_cast<void**>(&g_origInitialize));
        bool p2 = PatchVtableSlot(cVtbl, kSlotReset, reinterpret_cast<void*>(&Hook_Reset),
                                  reinterpret_cast<void**>(&g_origReset));
        bool p3 = PatchVtableSlot(cVtbl, kSlotGetService, reinterpret_cast<void*>(&Hook_GetService),
                                  reinterpret_cast<void**>(&g_origGetService));
        if (client3) {
            void** c3Vtbl = *reinterpret_cast<void***>(client3);
            PatchVtableSlot(c3Vtbl, kSlotInitShared, reinterpret_cast<void*>(&Hook_InitializeShared),
                            reinterpret_cast<void**>(&g_origInitShared));
        }
        bool p4 = PatchVtableSlot(rVtbl, kSlotGetBuffer, reinterpret_cast<void*>(&Hook_GetBuffer),
                                  reinterpret_cast<void**>(&g_origGetBuffer));
        bool p5 = PatchVtableSlot(rVtbl, kSlotReleaseBuffer, reinterpret_cast<void*>(&Hook_ReleaseBuffer),
                                  reinterpret_cast<void**>(&g_origReleaseBuffer));
        ReleaseSRWLockExclusive(&g_stateLock);

        ok = p1 && p2 && p3 && p4 && p5;
        g_hookInstalled.store(ok, std::memory_order_release);
        LogPrintf("WASAPI Suite hooks installed=%d cVtbl=%p rVtbl=%p defaultRate=%u ch=%u float=%d",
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
}

WasapiTelemetry ReadWasapiTelemetry() {
    WasapiTelemetry t;
    t.hookInstalled   = g_hookInstalled.load(std::memory_order_acquire);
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
