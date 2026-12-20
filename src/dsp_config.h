#pragma once
#include <atomic>
#include <cstdint>
#include <string>
#include <vector>

namespace taurus {

constexpr int kEqBandCount = 15;
constexpr double kEqFrequencies[kEqBandCount] = {
    25.0, 40.0, 63.0, 100.0, 160.0, 250.0, 400.0, 630.0,
    1000.0, 1600.0, 2500.0, 4000.0, 6300.0, 10000.0, 16000.0
};

struct TaurusAudioConfig {
    bool masterEnabled = true;

    // 1. Reverb (Taurus 9 presets)
    bool reverbEnabled = true;
    int reverbPreset = 2;          // 0..8 (Medium Room default)
    float reverbAmount = 100.0f;   // 0..200%
    float reverbDecayScale = 1.0f; // 0.3..2.5x
    float reverbDamping = 50.0f;   // 0..100%
    float reverbWidth = 100.0f;    // 0..150%

    // 2. Spatial Audio (Taurus runSpatial)
    bool spatialEnabled = false;
    float spatialWidth = 65.0f;      // 0..100
    float spatialDepth = 45.0f;      // 0..100
    float spatialVocalFocus = 50.0f; // 0..100

    // 3. Stereo Widener (Taurus SGDSPWide)
    bool wideEnabled = false;
    float wideLevel = 75.0f; // 0..200% (50% = neutral)

    // 4. BS2B Crossfeed (Jan Meier / Chu Moy / Default)
    bool crossfeedEnabled = false;
    int crossfeedPreset = 0; // 0=Jan Meier, 1=Chu Moy, 2=Default

    // 5. Dynamic Bass Boost (Taurus SGDSPBass)
    bool bassEnabled = false;
    float bassGainDb = 4.5f; // 0..12 dB

    // 6. 15-Band Parametric EQ
    bool eqEnabled = false;
    float eqGains[kEqBandCount] = {0}; // -12..+12 dB

    // 7. Tube Warmth
    bool tubeEnabled = false;
    float tubeDriveDb = 3.0f; // 0..12 dB

    // 8. 8D Audio
    bool pan8DEnabled = false;
    int pan8DPattern = 0;       // 0=Circular, 1=Pendulum, 2=WideStage
    float pan8DSpeedHz = 0.25f; // 0.05..1.5 Hz
    float pan8DDepth = 75.0f;   // 0..100%

    // 9. HRIR Convolver (.wav in %APPDATA%\TaurusReverb\ir\)
    bool convolverEnabled = false;
    char convolverFile[128] = "";
    float convolverMix = 70.0f; // 0..100%

    // 10. Karaoke / Vocal Control (#1)
    bool vocalEnabled = false;
    float vocalLevel = 100.0f; // 0% = Karaoke remove, 100% = normal, 200% = isolate/boost

    // 11. Real-Time Pitch Shift & Lossless Varispeed (#2)
    bool pitchEnabled = false;
    float pitchSemitones = 0.0f;  // -12..+12 (-0.31767 = 432 Hz)
    float losslessSpeed = 1.0f;   // 0.5..2.0x true varispeed on Lossless FLAC

    // 12. Late-Night Dynamics (#3) & 3-Band Broadcast Compressor (#22)
    bool nightModeEnabled = false;
    float nightModeAmount = 60.0f; // 0..100%
    bool multibandEnabled = false;
    float multibandDrive = 50.0f;  // 0..100%

    // 13. AutoMix DJ Filter (#4)
    float djFilter = 0.0f; // -1.0 (LPF) .. 0.0 (bypass) .. +1.0 (HPF)

    // 14. Aural Exciter (#11)
    bool exciterEnabled = false;
    float exciterDrive = 45.0f;    // 0..100%
    float exciterFreqHz = 6500.0f; // 4000..10000 Hz

    // 15. Analog Vinyl / Tape Lo-Fi (#12)
    bool lofiEnabled = false;
    float lofiWowFlutter = 35.0f; // 0..100%
    float lofiCrackle = 30.0f;    // 0..100%
    float lofiWarmth = 50.0f;     // 0..100%

    // 16. Channel Tools (#19), Subsonic HPF & De-Esser (#20), Sub-Bass Synth (#21)
    bool monoMode = false;
    bool swapLR = false;
    bool invertPhaseL = false;
    bool invertPhaseR = false;
    float subsonicHz = 0.0f;       // 0=off, 20..80 Hz
    bool deesserEnabled = false;
    float deesserAmount = 45.0f;   // 0..100%
    bool subBassEnabled = false;
    float subBassLevel = 45.0f;    // 0..100%

    // 17. Smart ReplayGain (#25), Smooth Fade (#29), Trim Silence (#14), Exclusive (#24)
    bool smartGainEnabled = false;
    float smartGainTargetLufs = -14.0f; // -23..-8 LUFS
    float trackGainDb = 0.0f;           // -12..+12 dB
    bool smoothFadeEnabled = true;
    float smoothFadeMs = 180.0f;        // 40..400 ms
    bool trimSilenceEnabled = false;
    float trimSilenceDb = -52.0f;       // -65..-38 dBFS
    float trimSilenceSec = 3.0f;        // 1.5..8.0 s
    bool exclusiveMode = false;

    // 18. Native WASAPI Ambient Sounds Mixer (FIXED - zero Chromium dependency!)
    bool ambientEnabled = false;
    float ambientMaster = 0.50f; // 0..1
    float ambientRain = 0.55f;   // 0..1
    float ambientFire = 0.0f;    // 0..1
    float ambientOcean = 0.0f;   // 0..1
    float ambientBrown = 0.0f;   // 0..1
    float ambientCafe = 0.0f;    // 0..1

    // 19. Output
    float balance = 0.0f;       // -1..+1
    float outputGainDb = 0.0f;  // -12..+6 dB

    // 20. System / Desktop Integrations (#8, #9, #10, #15, #17, #44, #46, #49)
    bool webJamEnabled = false;
    bool lanStreamEnabled = false;
    bool hotkeysEnabled = true;
    bool duckEnabled = false;
    float duckAmountDb = -12.0f; // -24..-3 dB
    bool miniHudEnabled = false;
    bool osdToastEnabled = false;
    bool discordRpcEnabled = false;
    bool ramTrimmerEnabled = true;

    uint32_t generation = 1;
};

// Seqlock-protected config container: lock-free, tear-free reads on real-time WASAPI thread.
class AtomicAudioConfig {
public:
    AtomicAudioConfig();
    TaurusAudioConfig Load() const;
    void Store(const TaurusAudioConfig& cfg);
    void RequestReset();
    uint32_t ResetEpoch() const { return resetEpoch_.load(std::memory_order_acquire); }

private:
    static TaurusAudioConfig Sanitize(TaurusAudioConfig c);

    mutable std::atomic<uint32_t> seq_{0};
    TaurusAudioConfig data_{};
    std::atomic<uint32_t> gen_{1};
    std::atomic<uint32_t> resetEpoch_{0};
};

// Returns %APPDATA%\TaurusReverb\ir (creates directory if needed).
std::wstring GetIrDirectory();

// Lists sanitized .wav filenames inside %APPDATA%\TaurusReverb\ir.
std::vector<std::string> ListIrFiles();

} // namespace taurus
