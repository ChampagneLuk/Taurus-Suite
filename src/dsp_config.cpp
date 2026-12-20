#include "dsp_config.h"
#include "log_util.h"
#include "reverb_dsp.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>

#include <algorithm>
#include <cmath>
#include <cstring>

namespace taurus {

namespace {

inline float ClampVal(float v, float lo, float hi) {
    if (!std::isfinite(v)) return lo;
    return (v < lo) ? lo : (v > hi ? hi : v);
}

inline int ClampInt(int v, int lo, int hi) {
    return (v < lo) ? lo : (v > hi ? hi : v);
}

void SanitizeFilename(char out[128], const char in[128]) {
    size_t j = 0;
    for (size_t i = 0; i < 127 && in[i] != '\0'; ++i) {
        unsigned char ch = static_cast<unsigned char>(in[i]);
        if (ch == '/' || ch == '\\' || ch == ':' || ch < 32 || ch > 126) continue;
        out[j++] = static_cast<char>(ch);
    }
    out[j] = '\0';
    if (std::strstr(out, "..") != nullptr) {
        out[0] = '\0';
    }
}

} // namespace

AtomicAudioConfig::AtomicAudioConfig() {
    TaurusAudioConfig def;
    Store(def);
}

TaurusAudioConfig AtomicAudioConfig::Sanitize(TaurusAudioConfig c) {
    c.reverbPreset      = ClampInt(c.reverbPreset, 0, kReverbPresetCount - 1);
    c.reverbAmount      = ClampVal(c.reverbAmount, 0.0f, 200.0f);
    c.reverbDecayScale  = ClampVal(c.reverbDecayScale, 0.3f, 2.5f);
    c.reverbDamping     = ClampVal(c.reverbDamping, 0.0f, 100.0f);
    c.reverbWidth       = ClampVal(c.reverbWidth, 0.0f, 150.0f);

    c.spatialWidth      = ClampVal(c.spatialWidth, 0.0f, 100.0f);
    c.spatialDepth      = ClampVal(c.spatialDepth, 0.0f, 100.0f);
    c.spatialVocalFocus = ClampVal(c.spatialVocalFocus, 0.0f, 100.0f);

    c.wideLevel         = ClampVal(c.wideLevel, 0.0f, 200.0f);
    c.crossfeedPreset   = ClampInt(c.crossfeedPreset, 0, 2);
    c.bassGainDb        = ClampVal(c.bassGainDb, 0.0f, 12.0f);

    for (int i = 0; i < kEqBandCount; ++i) {
        c.eqGains[i] = ClampVal(c.eqGains[i], -12.0f, 12.0f);
    }

    c.tubeDriveDb       = ClampVal(c.tubeDriveDb, 0.0f, 12.0f);
    c.pan8DPattern      = ClampInt(c.pan8DPattern, 0, 2);
    c.pan8DSpeedHz      = ClampVal(c.pan8DSpeedHz, 0.05f, 1.5f);
    c.pan8DDepth        = ClampVal(c.pan8DDepth, 0.0f, 100.0f);

    char cleanFile[128]{};
    SanitizeFilename(cleanFile, c.convolverFile);
    std::memcpy(c.convolverFile, cleanFile, sizeof(cleanFile));
    c.convolverMix      = ClampVal(c.convolverMix, 0.0f, 100.0f);

    c.vocalLevel        = ClampVal(c.vocalLevel, 0.0f, 200.0f);
    c.pitchSemitones    = ClampVal(c.pitchSemitones, -12.0f, 12.0f);
    c.losslessSpeed     = ClampVal(c.losslessSpeed, 0.5f, 2.0f);

    c.nightModeAmount   = ClampVal(c.nightModeAmount, 0.0f, 100.0f);
    c.multibandDrive    = ClampVal(c.multibandDrive, 0.0f, 100.0f);
    c.djFilter          = ClampVal(c.djFilter, -1.0f, 1.0f);

    c.exciterDrive      = ClampVal(c.exciterDrive, 0.0f, 100.0f);
    c.exciterFreqHz     = ClampVal(c.exciterFreqHz, 4000.0f, 10000.0f);

    c.lofiWowFlutter    = ClampVal(c.lofiWowFlutter, 0.0f, 100.0f);
    c.lofiCrackle       = ClampVal(c.lofiCrackle, 0.0f, 100.0f);
    c.lofiWarmth        = ClampVal(c.lofiWarmth, 0.0f, 100.0f);

    c.subsonicHz        = (c.subsonicHz < 15.0f) ? 0.0f : ClampVal(c.subsonicHz, 20.0f, 80.0f);
    c.deesserAmount     = ClampVal(c.deesserAmount, 0.0f, 100.0f);
    c.subBassLevel      = ClampVal(c.subBassLevel, 0.0f, 100.0f);

    c.smartGainTargetLufs = ClampVal(c.smartGainTargetLufs, -23.0f, -8.0f);
    c.trackGainDb         = ClampVal(c.trackGainDb, -12.0f, 12.0f);
    c.smoothFadeMs        = ClampVal(c.smoothFadeMs, 40.0f, 400.0f);
    c.trimSilenceDb       = ClampVal(c.trimSilenceDb, -65.0f, -38.0f);
    c.trimSilenceSec      = ClampVal(c.trimSilenceSec, 1.5f, 8.0f);

    c.ambientMaster     = ClampVal(c.ambientMaster, 0.0f, 1.0f);
    c.ambientRain       = ClampVal(c.ambientRain, 0.0f, 1.0f);
    c.ambientFire       = ClampVal(c.ambientFire, 0.0f, 1.0f);
    c.ambientOcean      = ClampVal(c.ambientOcean, 0.0f, 1.0f);
    c.ambientBrown      = ClampVal(c.ambientBrown, 0.0f, 1.0f);
    c.ambientCafe       = ClampVal(c.ambientCafe, 0.0f, 1.0f);

    c.balance           = ClampVal(c.balance, -1.0f, 1.0f);
    c.outputGainDb      = ClampVal(c.outputGainDb, -12.0f, 6.0f);
    c.duckAmountDb      = ClampVal(c.duckAmountDb, -24.0f, -3.0f);
    return c;
}

TaurusAudioConfig AtomicAudioConfig::Load() const {
    TaurusAudioConfig copy;
    for (;;) {
        uint32_t s1 = seq_.load(std::memory_order_acquire);
        if (s1 & 1u) continue;
        std::memcpy(&copy, &data_, sizeof(copy));
        std::atomic_thread_fence(std::memory_order_acquire);
        uint32_t s2 = seq_.load(std::memory_order_relaxed);
        if (s1 == s2) return copy;
    }
}

void AtomicAudioConfig::Store(const TaurusAudioConfig& in) {
    TaurusAudioConfig clean = Sanitize(in);
    clean.generation = gen_.fetch_add(1, std::memory_order_relaxed) + 1;
    uint32_t s = seq_.load(std::memory_order_relaxed);
    seq_.store(s + 1, std::memory_order_relaxed);
    std::atomic_thread_fence(std::memory_order_release);
    std::memcpy(&data_, &clean, sizeof(clean));
    seq_.store(s + 2, std::memory_order_release);
}

void AtomicAudioConfig::RequestReset() {
    resetEpoch_.fetch_add(1, std::memory_order_release);
}

std::wstring GetIrDirectory() {
    std::wstring dir = GetConfigDirectory() + L"\\ir";
    CreateDirectoryW(dir.c_str(), nullptr);
    return dir;
}

std::vector<std::string> ListIrFiles() {
    std::vector<std::string> files;
    std::wstring pattern = GetIrDirectory() + L"\\*.wav";
    WIN32_FIND_DATAW fd{};
    HANDLE h = FindFirstFileW(pattern.c_str(), &fd);
    if (h == INVALID_HANDLE_VALUE) return files;
    do {
        if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) continue;
        char utf8[256]{};
        int n = WideCharToMultiByte(CP_UTF8, 0, fd.cFileName, -1, utf8, sizeof(utf8), nullptr, nullptr);
        if (n > 1 && files.size() < 64) {
            files.emplace_back(utf8);
        }
    } while (FindNextFileW(h, &fd));
    FindClose(h);
    std::sort(files.begin(), files.end());
    return files;
}

} // namespace taurus
