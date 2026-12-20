#include "dsp_config.h"
#include "log_util.h"
#include "reverb_dsp.h"

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#else
#include <dirent.h>
#include <sys/stat.h>
#endif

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
        if (ch == '/' || ch == '\\' || ch == ':' || ch < 32 || ch == 127) continue;
        out[j++] = static_cast<char>(ch);
    }
    out[j] = '\0';
    if (j == 0 || std::strcmp(out, ".") == 0 || std::strcmp(out, "..") == 0) {
        out[0] = '\0';
        return;
    }
    // Require .wav suffix (case-insensitive) for IR files
    if (j < 4) { out[0] = '\0'; return; }
    auto lo = [](char c) -> char { return (c >= 'A' && c <= 'Z') ? static_cast<char>(c - 'A' + 'a') : c; };
    if (lo(out[j - 4]) != '.' || lo(out[j - 3]) != 'w' || lo(out[j - 2]) != 'a' || lo(out[j - 1]) != 'v') {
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
    c.crossfeedPreset   = ClampInt(c.crossfeedPreset, 0, 3);
    c.crossfeedFcut     = ClampInt(c.crossfeedFcut, 300, 2000);
    c.crossfeedFeed     = ClampInt(c.crossfeedFeed, 10, 150);
    c.bassGainDb        = ClampVal(c.bassGainDb, 0.0f, 12.0f);

    for (int i = 0; i < kEqBandCount; ++i) {
        c.eqGains[i] = ClampVal(c.eqGains[i], -12.0f, 12.0f);
    }

    c.peqPreampDb = ClampVal(c.peqPreampDb, -15.0f, 6.0f);
    for (int i = 0; i < kPeqBandCount; ++i) {
        c.peqBands[i].type   = ClampInt(c.peqBands[i].type, 0, 2);
        c.peqBands[i].freqHz = ClampVal(c.peqBands[i].freqHz, 18.0f, 20000.0f);
        c.peqBands[i].gainDb = ClampVal(c.peqBands[i].gainDb, -18.0f, 18.0f);
        c.peqBands[i].q      = ClampVal(c.peqBands[i].q, 0.1f, 18.0f);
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
    c.stemVocals        = ClampVal(c.stemVocals, 0.0f, 200.0f);
    c.stemDrums         = ClampVal(c.stemDrums, 0.0f, 200.0f);
    c.stemBass          = ClampVal(c.stemBass, 0.0f, 200.0f);
    c.stemOther         = ClampVal(c.stemOther, 0.0f, 200.0f);

    c.pitchSemitones    = ClampVal(c.pitchSemitones, -12.0f, 12.0f);
    c.losslessSpeed     = ClampVal(c.losslessSpeed, 0.5f, 2.0f);

    c.nightModeAmount   = ClampVal(c.nightModeAmount, 0.0f, 100.0f);
    c.multibandDrive    = ClampVal(c.multibandDrive, 0.0f, 100.0f);
    c.djFilter          = ClampVal(c.djFilter, -1.0f, 1.0f);

    c.exciterDrive      = ClampVal(c.exciterDrive, 0.0f, 100.0f);
    c.exciterFreqHz     = ClampVal(c.exciterFreqHz, 4000.0f, 10000.0f);

    c.vintageMode       = ClampInt(c.vintageMode, 0, 5);
    c.lofiWowFlutter    = ClampVal(c.lofiWowFlutter, 0.0f, 100.0f);
    c.lofiCrackle       = ClampVal(c.lofiCrackle, 0.0f, 100.0f);
    c.lofiWarmth        = ClampVal(c.lofiWarmth, 0.0f, 100.0f);

    c.subsonicHz        = (!std::isfinite(c.subsonicHz) || c.subsonicHz < 15.0f) ? 0.0f : ClampVal(c.subsonicHz, 20.0f, 80.0f);
    c.deesserAmount     = ClampVal(c.deesserAmount, 0.0f, 100.0f);
    c.subBassLevel      = ClampVal(c.subBassLevel, 0.0f, 100.0f);

    c.smartGainTargetLufs = ClampVal(c.smartGainTargetLufs, -23.0f, -8.0f);
    c.trackGainDb         = ClampVal(c.trackGainDb, -12.0f, 12.0f);
    c.limiterCeilingDb    = ClampVal(c.limiterCeilingDb, -3.0f, -0.1f);
    c.smoothFadeMs        = ClampVal(c.smoothFadeMs, 40.0f, 400.0f);
    c.trimSilenceDb       = ClampVal(c.trimSilenceDb, -65.0f, -38.0f);
    c.trimSilenceSec      = ClampVal(c.trimSilenceSec, 1.5f, 8.0f);

    c.ambientMaster     = ClampVal(c.ambientMaster, 0.0f, 1.0f);
    c.ambientRain       = ClampVal(c.ambientRain, 0.0f, 1.0f);
    c.ambientFire       = ClampVal(c.ambientFire, 0.0f, 1.0f);
    c.ambientOcean      = ClampVal(c.ambientOcean, 0.0f, 1.0f);
    c.ambientBrown      = ClampVal(c.ambientBrown, 0.0f, 1.0f);
    c.ambientCafe       = ClampVal(c.ambientCafe, 0.0f, 1.0f);

    c.binauralCarrierHz = ClampVal(c.binauralCarrierHz, 100.0f, 400.0f);
    c.binauralBeatHz    = ClampVal(c.binauralBeatHz, 1.0f, 40.0f);
    c.binauralLevel     = ClampVal(c.binauralLevel, 0.0f, 100.0f);

    c.metronomeBpm      = ClampVal(c.metronomeBpm, 40.0f, 240.0f);
    c.metronomeSubdiv   = ClampInt(c.metronomeSubdiv, 1, 2);
    c.metronomeLevel    = ClampVal(c.metronomeLevel, 0.0f, 100.0f);

    c.balance           = ClampVal(c.balance, -1.0f, 1.0f);
    c.outputGainDb      = ClampVal(c.outputGainDb, -12.0f, 6.0f);
    c.duckAmountDb      = ClampVal(c.duckAmountDb, -24.0f, -3.0f);
    c.windowBackdropMode = ClampInt(c.windowBackdropMode, 0, 3);

    // Sanitize Discord Application Client ID (must be 16..22 ASCII digits; fallback to verified Spotify RPC app)
    char cleanCid[32]{};
    size_t cj = 0;
    for (size_t i = 0; i < 31 && c.discordClientId[i] != '\0'; ++i) {
        if (c.discordClientId[i] >= '0' && c.discordClientId[i] <= '9') {
            cleanCid[cj++] = c.discordClientId[i];
        }
    }
    if (cj < 16 || cj > 22) {
        static constexpr char kDefCid[] = "1458014647193047042";
        std::memcpy(c.discordClientId, kDefCid, sizeof(kDefCid));
    } else {
        cleanCid[cj] = '\0';
        std::memcpy(c.discordClientId, cleanCid, sizeof(cleanCid));
    }
    return c;
}

TaurusAudioConfig AtomicAudioConfig::Load() const {
    TaurusAudioConfig copy;
    for (;;) {
        uint32_t s1 = seq_.load(std::memory_order_acquire);
        if (s1 & 1u) {
#ifdef _WIN32
            YieldProcessor();
#endif
            continue;
        }
        std::memcpy(&copy, &data_, sizeof(copy));
        std::atomic_thread_fence(std::memory_order_acquire);
        uint32_t s2 = seq_.load(std::memory_order_relaxed);
        if (s1 == s2) return copy;
    }
}

void AtomicAudioConfig::Store(const TaurusAudioConfig& in) {
    TaurusAudioConfig clean = Sanitize(in);
    clean.generation = gen_.fetch_add(1, std::memory_order_relaxed) + 1;
    // Seqlock write protocol (single writer serialized via control server or atomic CAS for safety)
    uint32_t s = seq_.load(std::memory_order_relaxed);
    while ((s & 1u) || !seq_.compare_exchange_weak(s, s + 1, std::memory_order_acquire, std::memory_order_relaxed)) {
        s = seq_.load(std::memory_order_relaxed);
    }
    std::memcpy(&data_, &clean, sizeof(clean));
    seq_.store(s + 2, std::memory_order_release);
}

void AtomicAudioConfig::RequestReset() {
    resetEpoch_.fetch_add(1, std::memory_order_release);
}

std::wstring GetIrDirectory() {
#ifdef _WIN32
    std::wstring dir = GetConfigDirectory() + L"\\ir";
    CreateDirectoryW(dir.c_str(), nullptr);
    return dir;
#else
    std::wstring dir = GetConfigDirectory() + L"/ir";
    std::string utf8(dir.begin(), dir.end());
    mkdir(utf8.c_str(), 0755);
    return dir;
#endif
}

std::vector<std::string> ListIrFiles() {
    std::vector<std::string> files;
#ifdef _WIN32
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
#else
    std::wstring wdir = GetIrDirectory();
    std::string dir(wdir.begin(), wdir.end());
    if (DIR* d = opendir(dir.c_str())) {
        while (auto* ent = readdir(d)) {
            std::string name(ent->d_name);
            if (name.size() > 4 && name.substr(name.size() - 4) == ".wav" && files.size() < 64) {
                files.push_back(std::move(name));
            }
        }
        closedir(d);
    }
#endif
    std::sort(files.begin(), files.end());
    return files;
}

} // namespace taurus
