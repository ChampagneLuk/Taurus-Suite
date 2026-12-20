#pragma once
#include "dsp_config.h"
#include "reverb_dsp.h"

#include <array>
#include <atomic>
#include <complex>
#include <cstdint>
#include <string>
#include <vector>

extern "C" {
#include "../vendor/libbs2b/bs2b.h"
}

namespace taurus {

constexpr uint32_t kSpectrumBins = 32;
constexpr uint32_t kSpectrumFftSize = 512;
constexpr uint32_t kOscilloscopePoints = 64;

struct SpectrumSnapshot {
    float bands[kSpectrumBins]{};
    float waveform[kOscilloscopePoints]{};
    float rms = 0.0f;
    float peak = 0.0f;
    float vuL = 0.0f;
    float vuR = 0.0f;
    float lufs = -70.0f;
    float truePeakDb = -90.0f;
    float bpm = 0.0f;
    float silenceSec = 0.0f;
    float duckGain = 1.0f;
    uint32_t sampleRate = 48000;
};

// Global lock-free audio ring capture shared with /api/spectrum HTTP endpoint.
void PublishSpectrumSamples(const float* interleaved, uint32_t frames, uint32_t stride, uint32_t sampleRate);
SpectrumSnapshot ComputeLiveSpectrum();

// External auto-ducking target gain (0.05..1.0), written by system_features monitor.
void SetExternalDuckGain(float linearGain);
float GetExternalDuckGain();

// Transient AutoMix DJ state (lock-free, no disk write): filter in [-1..+1], gain in [0.05..1.0].
void SetAutoMixTransient(float filter, float gain);
void GetAutoMixTransient(float& outFilter, float& outGain);

// Stereo partitioned overlap-add FFT convolver for HRIR / room .wav files.
class StereoConvolver {
public:
    static constexpr uint32_t kBlock = 512;
    static constexpr uint32_t kFft = 1024;
    static constexpr uint32_t kMaxPartitions = 64;

    StereoConvolver();
    bool LoadWavFile(const std::wstring& path, double targetSampleRate);
    void Unload();
    void Reset();
    bool IsLoaded() const { return loaded_; }
    void Process(float* left, float* right, uint32_t frames, float wetMix);

private:
    void ProcessBlock(float* outL, float* outR);

    bool loaded_ = false;
    uint32_t numPartitions_ = 0;
    uint32_t fdlPos_ = 0;
    uint32_t fill_ = 0;
    std::vector<std::complex<float>> irFreqL_;
    std::vector<std::complex<float>> irFreqR_;
    std::vector<std::complex<float>> fdlL_;
    std::vector<std::complex<float>> fdlR_;
    std::array<float, kBlock> inBufL_{};
    std::array<float, kBlock> inBufR_{};
    std::array<float, kBlock> overlapL_{};
    std::array<float, kBlock> overlapR_{};
    std::array<float, kBlock> outQueueL_{};
    std::array<float, kBlock> outQueueR_{};
    std::array<std::complex<float>, kFft> work_{};
};

// Complete per-stream Taurus Audio Suite v3.0 DSP chain + Native WASAPI Ambient Mixer.
class TaurusDspChain {
public:
    TaurusDspChain();
    void Configure(double sampleRate);
    void Reset();

    // Processes interleaved audio in-place. Returns true if output is audible (reverb tail or native ambient).
    bool ProcessInterleaved(float* interleaved, uint32_t frames, uint32_t strideChannels,
                            const TaurusAudioConfig& cfg, bool inputIsSilent);

    bool TailActive() const { return reverb_.TailActive() || ambientActive_; }

private:
    struct Biquad {
        double b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
        double z1 = 0, z2 = 0;
        void Reset() { z1 = z2 = 0; }
        inline double Tick(double x);
        static Biquad LowPass(double rate, double freq, double q);
        static Biquad HighPass(double rate, double freq, double q);
        static Biquad BandPass(double rate, double freq, double q);
        static Biquad LowShelf(double rate, double freq, double q, double gainDb);
        static Biquad Peaking(double rate, double freq, double q, double gainDb);
    };

    void ApplyConfig(const TaurusAudioConfig& cfg);
    void MixNativeAmbient(float* left, float* right, uint32_t frames, const TaurusAudioConfig& cfg);

    double sampleRate_ = 48000.0;
    uint32_t appliedGen_ = 0;
    bool ambientActive_ = false;

    // Subsonic HPF (#20)
    Biquad subsonicL_, subsonicR_;
    float appliedSubsonicHz_ = 0.0f;

    // Vocal Remover / Isolator (#1): 512-pt 50% OLA STFT Spectral Center-Side Masker
    static constexpr uint32_t kVocFft = 512;
    static constexpr uint32_t kVocHop = 256;
    std::array<float, kVocFft> vocInL_{};
    std::array<float, kVocFft> vocInR_{};
    std::array<float, kVocFft> vocOlaL_{};
    std::array<float, kVocFft> vocOlaR_{};
    std::array<float, kVocHop> vocOutL_{};
    std::array<float, kVocHop> vocOutR_{};
    std::array<float, kVocFft> vocWin_{};
    uint32_t vocFill_ = 0;
    void ProcessVocalStft(float* left, float* right, uint32_t frames, float vocalLevelPct);

    // Real-Time Dual-Head Hann Pitch Shifter (#2)
    static constexpr uint32_t kPitchBufSize = 4096;
    static constexpr uint32_t kPitchMask = kPitchBufSize - 1;
    std::array<float, kPitchBufSize> pitchBufL_{};
    std::array<float, kPitchBufSize> pitchBufR_{};
    uint32_t pitchWrite_ = 0;
    double pitchPhase_ = 0.0;

    // De-Esser (#20)
    Biquad deessDetL_, deessDetR_, deessHpL_, deessHpR_;
    float deessEnvL_ = 0.0f, deessEnvR_ = 0.0f;

    // Sub-Bass Synthesizer (#21)
    Biquad subBassInLp_, subBassOutLp_;
    float subPrev_ = 0.0f;
    float subSign_ = 1.0f;
    float subEnv_ = 0.0f;

    // 15-band EQ
    Biquad eqL_[kEqBandCount];
    Biquad eqR_[kEqBandCount];

    // Dynamic Bass Boost
    Biquad bassDetector_;
    Biquad bassShelfL_, bassShelfR_;
    double bassLevel_ = 0.0;
    double bassGain_ = 0.0;
    double bassLevelAttack_ = 0.0, bassLevelRelease_ = 0.0;
    double bassGainAttack_ = 0.0, bassGainRelease_ = 0.0;

    // Aural Exciter (#11)
    Biquad exciterHpL_, exciterHpR_;
    float excDcInL_ = 0.0f, excDcOutL_ = 0.0f, excDcInR_ = 0.0f, excDcOutR_ = 0.0f;
    float appliedExciterHz_ = 6500.0f;

    // Analog Vinyl / Tape Lo-Fi (#12)
    static constexpr uint32_t kLofiBufSize = 512;
    static constexpr uint32_t kLofiMask = kLofiBufSize - 1;
    std::array<float, kLofiBufSize> lofiBufL_{};
    std::array<float, kLofiBufSize> lofiBufR_{};
    uint32_t lofiWrite_ = 0;
    double lofiWowPhase_ = 0.0;
    double lofiFlutPhase_ = 0.0;
    float lofiLpL_ = 0.0f, lofiLpR_ = 0.0f;
    float lofiPopL_ = 0.0f, lofiPopR_ = 0.0f;
    uint32_t rngState_ = 0x13579BDFu;

    // Stereo Wide (150 Hz HP on side)
    Biquad wideHighs_;

    // Spatial Audio
    float spatialLpCoeff_ = 0.02f;
    float spatialSideLow_ = 0.0f;
    float spatialApIn_ = 0.0f;
    float spatialApOut_ = 0.0f;

    // Tube warmth DC blocker
    float tubeDcInL_ = 0.0f, tubeDcOutL_ = 0.0f;
    float tubeDcInR_ = 0.0f, tubeDcOutR_ = 0.0f;
    float dcCoeff_ = 0.999f;

    // BS2B Crossfeed
    t_bs2bd bs2b_{};

    // AutoMix DJ Filter (#4)
    Biquad djFiltL_, djFiltR_;
    float appliedDjFilter_ = 0.0f;

    // HRIR Convolver
    StereoConvolver convolver_;
    std::string loadedIrName_;

    // FDN Reverb
    FdnReverb reverb_;

    // 3-Band Multiband Compressor (#22)
    Biquad mbLowL_, mbLowR_, mbHighL_, mbHighR_;
    float mbEnvLow_ = 0.0f, mbEnvMid_ = 0.0f, mbEnvHigh_ = 0.0f;

    // Late-Night Dynamics (#3) & Smart ReplayGain (#25)
    float nightEnv_ = 0.05f;
    float smartLufsSq_ = 0.02f;
    float smartGainCur_ = 1.0f;
    float duckGainCur_ = 1.0f;
    float automixGainCur_ = 1.0f;
    float fadeRampCur_ = 1.0f;
    bool prevSilent_ = true;

    // 8D Audio state
    double pan8DPhase_ = 0.0;
    float pan8DCurrent_ = 0.0f;

    // Native WASAPI Ambient Sounds Synth State (FIXED!)
    float ambMasterCur_ = 0.0f;
    float ambPinkL_[7]{};
    float ambPinkR_[7]{};
    float ambBrownL_ = 0.0f, ambBrownR_ = 0.0f;
    float ambOceanLpL_ = 0.0f, ambOceanLpR_ = 0.0f;
    float ambRainLpL_ = 0.0f, ambRainLpR_ = 0.0f, ambRainHpL_ = 0.0f, ambRainHpR_ = 0.0f;
    float ambFireLpL_ = 0.0f, ambFireLpR_ = 0.0f, ambCrackleL_ = 0.0f, ambCrackleR_ = 0.0f;
    float ambCafeLpL_ = 0.0f, ambCafeLpR_ = 0.0f, ambCafeHpL_ = 0.0f, ambCafeHpR_ = 0.0f;
    double ambPhaseRain_ = 0.0, ambPhaseOcean_ = 0.0, ambPhaseCafe_ = 0.0;
    uint32_t ambRng_ = 0x2468ACE1u;

    // Output conditioning
    float balanceCurrent_ = 0.0f;
    float gainCurrent_ = 1.0f;
    float limiterEnv_ = 1.0f;
    float limiterRelease_ = 0.9995f;

    // Planar scratch buffers
    std::vector<float> tmpL_;
    std::vector<float> tmpR_;
    std::vector<float> tmpInterleaved_;
};

} // namespace taurus
