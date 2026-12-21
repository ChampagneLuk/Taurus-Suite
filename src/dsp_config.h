#pragma once
#include <atomic>
#include <cstdint>
#include <mutex>
#include <string>
#include <vector>

namespace taurus {

constexpr int kEqBandCount = 15;
constexpr int kPeqBandCount = 10;

constexpr double kEqFrequencies[kEqBandCount] = {
    25.0, 40.0, 63.0, 100.0, 160.0, 250.0, 400.0, 630.0,
    1000.0, 1600.0, 2500.0, 4000.0, 6300.0, 10000.0, 16000.0
};

// A1/N3: Real biquad parametric EQ band (AutoEQ / Oratory1990 / Room EQ Wizard)
struct PeqBand {
    bool enabled = false;
    int type = 0;         // 0=Peaking (PK), 1=LowShelf (LS), 2=HighShelf (HS)
    float freqHz = 1000.0f;
    float gainDb = 0.0f;  // -18..+18 dB
    float q = 1.414f;     // 0.1..18.0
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

    // 4. BS2B Crossfeed (0=Jan Meier, 1=Chu Moy, 2=Default, 3=Custom)
    bool crossfeedEnabled = false;
    int crossfeedPreset = 0;
    int crossfeedFcut = 700; // 300..2000 Hz (used when preset==3)
    int crossfeedFeed = 45;  // 10..150 (0.1 dB units: 45 = 4.5 dB)

    // 5. Dynamic Bass Boost (Taurus SGDSPBass)
    bool bassEnabled = false;
    float bassGainDb = 4.5f; // 0..12 dB

    // 6. 15-Band Graphic/Peaking EQ
    bool eqEnabled = false;
    float eqGains[kEqBandCount] = {0}; // -12..+12 dB

    // 6b. A1/N3: 10-Band True Parametric EQ (AutoEQ + REW Room Correction)
    bool peqEnabled = false;
    float peqPreampDb = 0.0f; // -15..+6 dB
    PeqBand peqBands[kPeqBandCount]{};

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

    // 9b. N1: Real-time Head-Tracking Spatial Audio (ITD + ILD + Elevation)
    bool headTrackEnabled = false;

    // 10. Karaoke / Vocal Control (#1) & A3 Real-Time 4-Stem Mixer
    bool vocalEnabled = false;
    float vocalLevel = 100.0f; // 0% = Karaoke remove, 100% = normal, 200% = isolate/boost
    bool stemsEnabled = false;
    float stemVocals = 100.0f; // 0..200%
    float stemDrums = 100.0f;  // 0..200%
    float stemBass = 100.0f;   // 0..200%
    float stemOther = 100.0f;  // 0..200%

    // 11. J1/J2: Real-Time WSOLA Pitch Shift (432/444 Hz, ±12st) & Time-Stretch Varispeed
    bool pitchEnabled = false;
    float pitchSemitones = 0.0f;  // -12..+12 (-0.31767 = 432 Hz, +0.15667 = 444 Hz)
    float losslessSpeed = 1.0f;   // 0.5..2.0x true varispeed on Lossless FLAC
    bool timeStretchPreservePitch = false; // J2: auto-compensate pitch when losslessSpeed != 1.0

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

    // 15. A5: Analog Vinyl / Tape / Vintage Mastering FX
    bool lofiEnabled = false;
    int vintageMode = 0;          // 0=Custom/Vinyl, 1=VinylWarm, 2=AnalogTape, 3=RadioAM, 4=CarStereo, 5=LoFiBedroom
    float lofiWowFlutter = 35.0f; // 0..100%
    float lofiCrackle = 30.0f;    // 0..100%
    float lofiWarmth = 50.0f;     // 0..100%

    // 16. A9: Channel Tools, Subsonic HPF & De-Esser, A7: Sub-Bass Synth
    bool monoMode = false;
    bool sideOnlyMode = false; // A9: audition stereo difference (L-R)
    bool swapLR = false;
    bool invertPhaseL = false;
    bool invertPhaseR = false;
    float subsonicHz = 0.0f;       // 0=off, 20..80 Hz
    bool deesserEnabled = false;
    float deesserAmount = 45.0f;   // 0..100%
    bool subBassEnabled = false;
    float subBassLevel = 45.0f;    // 0..100%

    // 17. A6: EBU R128 Smart ReplayGain & True Peak Limiter, Smooth Fade, Trim Silence, M5 Exclusive
    bool smartGainEnabled = false;
    float smartGainTargetLufs = -14.0f; // -23..-8 LUFS
    float trackGainDb = 0.0f;           // -12..+12 dB
    float limiterCeilingDb = -0.3f;     // -3.0..-0.1 dBTP
    bool smoothFadeEnabled = true;
    float smoothFadeMs = 180.0f;        // 40..400 ms
    bool trimSilenceEnabled = false;
    float trimSilenceDb = -52.0f;       // -65..-38 dBFS
    float trimSilenceSec = 3.0f;        // 1.5..8.0 s
    bool exclusiveMode = false;

    // 18. Native WASAPI Ambient Sounds Mixer + A10 Binaural Focus Beats + J4 Metronome
    bool ambientEnabled = false;
    float ambientMaster = 0.50f; // 0..1
    float ambientRain = 0.55f;   // 0..1
    float ambientFire = 0.0f;    // 0..1
    float ambientOcean = 0.0f;   // 0..1
    float ambientBrown = 0.0f;   // 0..1
    float ambientCafe = 0.0f;    // 0..1

    bool binauralEnabled = false;
    float binauralCarrierHz = 200.0f; // 100..400 Hz
    float binauralBeatHz = 10.0f;     // 1..40 Hz (Delta=2, Theta=6, Alpha=10, Beta=16, Gamma=40)
    float binauralLevel = 25.0f;      // 0..100%

    bool metronomeEnabled = false;
    float metronomeBpm = 120.0f;      // 40..240 BPM
    int metronomeSubdiv = 1;          // 1=Quarter, 2=Eighth
    float metronomeLevel = 35.0f;     // 0..100%

    // 19. Output
    float balance = 0.0f;       // -1..+1
    float outputGainDb = 0.0f;  // -12..+6 dB

    // 20. System / Desktop Integrations (F5, G2, G4, L2, L3, L4)
    bool webJamEnabled = false;
    bool lanStreamEnabled = false;
    bool hotkeysEnabled = true;
    bool duckEnabled = false;
    float duckAmountDb = -12.0f; // -24..-3 dB
    bool miniHudEnabled = false;
    bool osdToastEnabled = false;
    bool ramTrimmerEnabled = true;
    bool gamingModeEnabled = false;
    bool wallpaperSyncEnabled = false;
    int windowBackdropMode = 0; // 0=Default, 1=Mica, 2=Acrylic, 3=Tabbed (Win11)
    bool windowAccentBorder = false;
    bool taskbarProgressEnabled = true;

    uint32_t generation = 1;
};

// Wait-free/lock-free tear-free config container for real-time audio threads with serialized writers.
class AtomicAudioConfig {
public:
    AtomicAudioConfig();
    TaurusAudioConfig Load() const;
    void Store(const TaurusAudioConfig& cfg);
    template <typename Fn>
    TaurusAudioConfig Update(Fn&& mutator) {
        std::lock_guard<std::mutex> lk(writeMutex_);
        TaurusAudioConfig cur = data_;
        mutator(cur);
        StoreLocked(cur);
        return data_;
    }
    uint32_t Generation() const { return gen_.load(std::memory_order_acquire); }
    void RequestReset();
    uint32_t ResetEpoch() const { return resetEpoch_.load(std::memory_order_acquire); }

private:
    static TaurusAudioConfig Sanitize(TaurusAudioConfig c);
    void StoreLocked(const TaurusAudioConfig& cfg);

    mutable std::mutex writeMutex_;
    mutable std::atomic<uint32_t> seq_{0};
    TaurusAudioConfig data_{};
    std::atomic<uint32_t> gen_{1};
    std::atomic<uint32_t> resetEpoch_{0};
};

// Returns IR directory (%APPDATA%\TaurusReverb\ir on Windows, ~/Library/Application Support/TaurusReverb/ir on macOS).
std::wstring GetIrDirectory();

// Lists sanitized .wav filenames inside IR directory.
std::vector<std::string> ListIrFiles();

} // namespace taurus
