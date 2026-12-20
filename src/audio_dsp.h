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
constexpr uint32_t kChromaBins = 12;

struct SpectrumSnapshot {
    float bands[kSpectrumBins]{};
    float waveform[kOscilloscopePoints]{};
    float waveL[kOscilloscopePoints]{};      // B1: Stereo Lissajous Vectorscope X
    float waveR[kOscilloscopePoints]{};      // B1: Stereo Lissajous Vectorscope Y
    float chroma[kChromaBins]{};             // J3: 12-semitone pitch-class chromagram (C..B)
    float rms = 0.0f;
    float peak = 0.0f;
    float vuL = 0.0f;
    float vuR = 0.0f;
    float lufs = -70.0f;                     // B3: Momentary K-weighted LUFS
    float lufsIntegrated = -70.0f;           // B3: Short/Integrated K-weighted LUFS
    float truePeakDb = -90.0f;               // B3: 4x oversampled True Peak dBTP
    float dynamicRangeDb = 0.0f;             // B3: Crest / Dynamic Range (DR)
    float phaseCorr = 1.0f;                  // B1: Stereo phase correlation [-1..+1]
    float subBassEnergy = 0.0f;              // B2: Real sub-bass reactive energy [0..1]
    bool clipping = false;                   // B3: True Peak > -0.1 dBTP indicator
    float bpm = 0.0f;
    float silenceSec = 0.0f;
    float duckGain = 1.0f;
    uint32_t sampleRate = 48000;
};

// Global lock-free audio ring capture shared with /api/spectrum HTTP endpoint.
void PublishSpectrumSamples(const float* interleaved, uint32_t frames, uint32_t stride, uint32_t sampleRate);
SpectrumSnapshot ComputeLiveSpectrum();
void ResetIntegratedLoudness();

// External auto-ducking target gain (0.05..1.0), written by system_features monitor.
void SetExternalDuckGain(float linearGain);
float GetExternalDuckGain();

// Transient AutoMix DJ state (lock-free, no disk write):
// filter in [-1..+1], gain in [0.05..1.0], bassSwap in [-1..0] (-1 = -24 dB bass cut for EQ bass-swap).
void SetAutoMixTransient(float filter, float gain, float bassSwap = 0.0f);
void GetAutoMixTransient(float& outFilter, float& outGain, float& outBassSwap);

// N1: Transient Head-Tracking pose (lock-free, 20 FPS webcam feed without disk write)
void SetHeadTrackPose(float yawDeg, float pitchDeg);
void GetHeadTrackPose(float& outYawDeg, float& outPitchDeg);

// Stereo partitioned overlap-add FFT convolver for HRIR / room .wav files.
class StereoConvolver {
public:
    static constexpr uint32_t kBlock = 512;
    static constexpr uint32_t kFft = 1024;
    static constexpr uint32_t kMaxPartitions = 128;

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

// Complete per-stream Taurus Audio Suite v4.0 DSP chain + Native Ambient/Binaural/Metronome.
class TaurusDspChain {
public:
    TaurusDspChain();
    void Configure(double sampleRate);
    void Reset();

    // Processes interleaved audio in-place. Returns true if output is audible (reverb tail, ambient, binaural, metronome).
    bool ProcessInterleaved(float* interleaved, uint32_t frames, uint32_t strideChannels,
                            const TaurusAudioConfig& cfg, bool inputIsSilent);

    bool TailActive() const { return reverb_.TailActive() || ambientActive_ || binauralActive_ || metronomeActive_; }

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
        static Biquad HighShelf(double rate, double freq, double q, double gainDb);
        static Biquad Peaking(double rate, double freq, double q, double gainDb);
    };

    void ApplyConfig(const TaurusAudioConfig& cfg);
    void MixNativeAmbient(float* left, float* right, uint32_t frames, const TaurusAudioConfig& cfg);
    void MixBinauralAndMetronome(float* left, float* right, uint32_t frames, const TaurusAudioConfig& cfg);
    void ProcessSpectralVocalAndStems(float* left, float* right, uint32_t frames, const TaurusAudioConfig& cfg);
    void ProcessHeadTracking(float* left, float* right, uint32_t frames, float yawDeg, float pitchDeg);

    double sampleRate_ = 48000.0;
    uint32_t appliedGen_ = 0;
    bool ambientActive_ = false;
    bool binauralActive_ = false;
    bool metronomeActive_ = false;

    // Subsonic HPF
    Biquad subsonicL_, subsonicR_;
    float appliedSubsonicHz_ = 0.0f;

    // Vocal Remover / Isolator + A3 4-Stem Spectral Decomposer (512-pt 50% OLA Sqrt-Hann STFT)
    static constexpr uint32_t kVocFft = 512;
    static constexpr uint32_t kVocHop = 256;
    std::array<float, kVocFft> vocInL_{};
    std::array<float, kVocFft> vocInR_{};
    std::array<float, kVocFft> vocOlaL_{};
    std::array<float, kVocFft> vocOlaR_{};
    std::array<float, kVocHop> vocOutL_{};
    std::array<float, kVocHop> vocOutR_{};
    std::array<float, kVocFft> vocWin_{};
    std::array<float, kVocFft / 2 + 1> stemMagEma_{}; // A3: temporal harmonic baseline for percussive drum flux
    uint32_t vocFill_ = 0;

    // J1/J2: WSOLA Real-Time Pitch Shifter (432/444 Hz, ±12 st, pitch-preserved time-stretch)
    static constexpr uint32_t kPitchBufSize = 8192;
    static constexpr uint32_t kPitchMask = kPitchBufSize - 1;
    std::array<float, kPitchBufSize> pitchBufL_{};
    std::array<float, kPitchBufSize> pitchBufR_{};
    uint32_t pitchWrite_ = 0;
    double pitchPhase_ = 0.0;
    double pitchWsolaOff1_ = 0.0;
    double pitchWsolaOff2_ = 0.0;

    // De-Esser
    Biquad deessDetL_, deessDetR_, deessHpL_, deessHpR_;
    float deessEnvL_ = 0.0f, deessEnvR_ = 0.0f;

    // Sub-Bass Synthesizer (A7)
    Biquad subBassInLp_, subBassOutLp_;
    float subPrev_ = 0.0f;
    float subSign_ = 1.0f;
    float subEnv_ = 0.0f;

    // 15-band EQ
    Biquad eqL_[kEqBandCount];
    Biquad eqR_[kEqBandCount];

    // A1/N3: 10-band True Parametric EQ (AutoEQ + REW Room Correction)
    Biquad peqL_[kPeqBandCount];
    Biquad peqR_[kPeqBandCount];

    // Dynamic Bass Boost
    Biquad bassDetector_;
    Biquad bassShelfL_, bassShelfR_;
    double bassLevel_ = 0.0;
    double bassGain_ = 0.0;
    double bassLevelAttack_ = 0.0, bassLevelRelease_ = 0.0;
    double bassGainAttack_ = 0.0, bassGainRelease_ = 0.0;

    // Aural Exciter
    Biquad exciterHpL_, exciterHpR_;
    float excDcInL_ = 0.0f, excDcOutL_ = 0.0f, excDcInR_ = 0.0f, excDcOutR_ = 0.0f;
    float appliedExciterHz_ = 6500.0f;

    // A5: Analog Vinyl / Tape / Radio AM / Car Stereo Vintage FX
    static constexpr uint32_t kLofiBufSize = 512;
    static constexpr uint32_t kLofiMask = kLofiBufSize - 1;
    std::array<float, kLofiBufSize> lofiBufL_{};
    std::array<float, kLofiBufSize> lofiBufR_{};
    uint32_t lofiWrite_ = 0;
    double lofiWowPhase_ = 0.0;
    double lofiFlutPhase_ = 0.0;
    float lofiLpL_ = 0.0f, lofiLpR_ = 0.0f;
    float lofiPopL_ = 0.0f, lofiPopR_ = 0.0f;
    Biquad vintageHpL_, vintageHpR_, vintageLpL_, vintageLpR_, vintageMidL_, vintageMidR_;
    int appliedVintageMode_ = -1;
    uint32_t rngState_ = 0x13579BDFu;

    // Stereo Wide (150 Hz HP on side)
    Biquad wideHighs_;

    // Spatial Audio
    float spatialLpCoeff_ = 0.02f;
    float spatialSideLow_ = 0.0f;
    float spatialApIn_ = 0.0f;
    float spatialApOut_ = 0.0f;

    // N1: Head-Tracking ITD Delay + ILD Head-Shadow + Elevation Filter
    static constexpr uint32_t kHtDelaySize = 128;
    static constexpr uint32_t kHtDelayMask = kHtDelaySize - 1;
    std::array<float, kHtDelaySize> htBufL_{};
    std::array<float, kHtDelaySize> htBufR_{};
    uint32_t htWrite_ = 0;
    float htYawCur_ = 0.0f;
    float htPitchCur_ = 0.0f;
    Biquad htShadowL_, htShadowR_, htElevL_, htElevR_;
    float htAppliedYaw_ = 999.0f;
    float htAppliedPitch_ = 999.0f;

    // Tube warmth DC blocker
    float tubeDcInL_ = 0.0f, tubeDcOutL_ = 0.0f;
    float tubeDcInR_ = 0.0f, tubeDcOutR_ = 0.0f;
    float dcCoeff_ = 0.999f;

    // BS2B Crossfeed
    t_bs2bd bs2b_{};

    // D1: AutoMix DJ Filter + Bass-Swap 220 Hz Low-Shelf
    Biquad djFiltL_, djFiltR_;
    Biquad djBassL_, djBassR_;
    float appliedDjFilter_ = 0.0f;
    float appliedDjBassSwap_ = 0.0f;

    // HRIR Convolver
    StereoConvolver convolver_;
    std::string loadedIrName_;

    // FDN Reverb
    FdnReverb reverb_;

    // 3-Band Multiband Compressor
    Biquad mbLowL_, mbLowR_, mbHighL_, mbHighR_;
    float mbEnvLow_ = 0.0f, mbEnvMid_ = 0.0f, mbEnvHigh_ = 0.0f;

    // A6: ITU-R BS.1770-4 K-Weighting filters for EBU R128 Smart ReplayGain
    Biquad kStage1L_, kStage1R_, kStage2L_, kStage2R_;

    // Late-Night Dynamics & Smart ReplayGain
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

    // Native WASAPI Ambient Sounds Synth State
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

    // A10: Binaural Beats Focus Oscillator
    double binPhaseL_ = 0.0;
    double binPhaseR_ = 0.0;
    float binLevelCur_ = 0.0f;

    // J4: Sample-Accurate Metronome
    double metSampleAcc_ = 0.0;
    uint32_t metBeatIdx_ = 0;
    float metClickEnv_ = 0.0f;
    double metClickPhase_ = 0.0;
    float metClickFreq_ = 1400.0f;

    // A6: Lookahead True Peak Brickwall Limiter (64-sample lookahead ring)
    static constexpr uint32_t kLimDelay = 64;
    static constexpr uint32_t kLimMask = kLimDelay - 1;
    std::array<float, kLimDelay> limBufL_{};
    std::array<float, kLimDelay> limBufR_{};
    uint32_t limWrite_ = 0;
    uint32_t limHold_ = 0;
    float balanceCurrent_ = 0.0f;
    float gainCurrent_ = 1.0f;
    float limiterEnv_ = 1.0f;
    float limiterRelease_ = 0.9995f;

    // Pre-allocated planar scratch buffers (sized in Configure to avoid audio-thread allocations)
    std::vector<float> tmpL_;
    std::vector<float> tmpR_;
    std::vector<float> tmpInterleaved_;
};

} // namespace taurus
