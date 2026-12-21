#pragma once
#include "dsp_config.h"
#include "reverb_dsp.h"

#include <array>
#include <atomic>
#include <cstdint>
#include <memory>
#include <string>
#include <vector>

#if defined(_M_X64) || defined(__x86_64__) || defined(_M_IX86) || defined(__i386__)
#include <xmmintrin.h>
#endif

extern "C" {
#include "../vendor/libbs2b/bs2b.h"
}

namespace taurus {

// RAII MXCSR FTZ (Flush-To-Zero) + DAZ (Denormals-Are-Zero) guard: eliminates x86 denormal stalls in all IIRs.
struct ScopedDenormalFlush {
#if defined(_M_X64) || defined(__x86_64__) || defined(_M_IX86) || defined(__i386__)
    unsigned int prevCsr;
    ScopedDenormalFlush() noexcept {
        prevCsr = _mm_getcsr();
        _mm_setcsr(prevCsr | 0x8040u); // FTZ (bit 15) + DAZ (bit 6)
    }
    ~ScopedDenormalFlush() noexcept {
        _mm_setcsr(prevCsr);
    }
#else
    ScopedDenormalFlush() noexcept = default;
    ~ScopedDenormalFlush() noexcept = default;
#endif
};

constexpr uint32_t kSpectrumBins = 32;
constexpr uint32_t kSpectrumFftSize = 512;
constexpr uint32_t kOscilloscopePoints = 64;
constexpr uint32_t kChromaBins = 12;

struct SpectrumSnapshot {
    float bands[kSpectrumBins]{};
    float waveform[kOscilloscopePoints]{};
    float waveL[kOscilloscopePoints]{};      // Stereo Lissajous Vectorscope X
    float waveR[kOscilloscopePoints]{};      // Stereo Lissajous Vectorscope Y
    float chroma[kChromaBins]{};             // 12-semitone pitch-class chromagram (C..B)
    float rms = 0.0f;
    float peak = 0.0f;
    float vuL = 0.0f;
    float vuR = 0.0f;
    float lufs = -70.0f;                     // Momentary loudness (LUFS)
    float lufsIntegrated = -70.0f;           // Short/Integrated loudness (LUFS)
    float truePeakDb = -90.0f;               // 4x oversampled True Peak dBTP
    float dynamicRangeDb = 0.0f;             // Crest / Dynamic Range (DR)
    float phaseCorr = 1.0f;                  // Stereo phase correlation [-1..+1]
    float subBassEnergy = 0.0f;              // Sub-bass reactive energy [0..1]
    bool clipping = false;                   // True Peak > -0.15 dBTP indicator
    float bpm = 0.0f;
    float silenceSec = 0.0f;
    float duckGain = 1.0f;
    uint32_t sampleRate = 48000;
};

// Global lock-free audio ring capture shared with /api/spectrum HTTP endpoint.
void PublishSpectrumSamples(const float* interleaved, uint32_t frames, uint32_t stride, uint32_t sampleRate);
SpectrumSnapshot ComputeLiveSpectrum(bool needChroma = true);
void ResetIntegratedLoudness();

// Signals whether local Lossless FLAC playback is active (gates timeStretchPreservePitch).
void SetLosslessPlayingForDsp(bool playing);
bool IsLosslessPlayingForDsp();

// Pre-decodes and FFT-partitions an IR .wav off the audio thread so ApplyConfig is zero-I/O.
void PreloadConvolverIr(const std::string& filename, double sampleRate);

// External auto-ducking target gain (0.05..1.0), written by system_features monitor.
void SetExternalDuckGain(float linearGain);
float GetExternalDuckGain();

// Transient AutoMix DJ state (lock-free, no disk write):
// filter in [-1..+1], gain in [0.05..1.0], bassSwap in [-1..0] (-1 = -24 dB bass cut for EQ bass-swap).
void SetAutoMixTransient(float filter, float gain, float bassSwap = 0.0f);
void GetAutoMixTransient(float& outFilter, float& outGain, float& outBassSwap);

// Transient Head-Tracking pose (lock-free, 20 FPS webcam feed without disk write)
void SetHeadTrackPose(float yawDeg, float pitchDeg);
void GetHeadTrackPose(float& outYawDeg, float& outPitchDeg);

// Immutable shared pre-partitioned half-spectrum IR data (shared across streams, zero audio-thread I/O).
struct PreparedIr {
    static constexpr uint32_t kBlock = 512;
    static constexpr uint32_t kFft = 1024;
    static constexpr uint32_t kBins = kFft / 2 + 1; // 513 Hermitian bins (2x less RAM & MACs)
    static constexpr uint32_t kMaxPartitions = 128;

    std::string name;
    double sampleRate = 48000.0;
    uint32_t numPartitions = 0;
    // SoA layout: [part * kBins + bin] for vectorizable complex MAC
    std::vector<float> irLRe, irLIm;
    std::vector<float> irRRe, irRIm;
};

// Stereo partitioned overlap-add FFT convolver with half-spectrum SoA storage & dry-path latency alignment.
class StereoConvolver {
public:
    static constexpr uint32_t kBlock = PreparedIr::kBlock;
    static constexpr uint32_t kFft = PreparedIr::kFft;
    static constexpr uint32_t kBins = PreparedIr::kBins;
    static constexpr uint32_t kMaxPartitions = PreparedIr::kMaxPartitions;

    StereoConvolver();
    bool LoadWavFile(const std::wstring& path, double targetSampleRate);
    void SetPreparedIr(std::shared_ptr<const PreparedIr> ir);
    void Unload();
    void Reset();
    bool IsLoaded() const { return ir_ != nullptr && ir_->numPartitions > 0; }
    bool TailActive() const { return IsLoaded() && tailBlocks_ > 0; }
    void Process(float* left, float* right, uint32_t frames, float wetMix, bool inputIsSilent);

private:
    void ProcessBlock(float* outL, float* outR);

    std::shared_ptr<const PreparedIr> ir_;
    uint32_t fdlPos_ = 0;
    uint32_t fill_ = 0;
    uint32_t tailBlocks_ = 0;
    // SoA frequency delay line [part * kBins + bin]
    std::vector<float> fdlLRe_, fdlLIm_;
    std::vector<float> fdlRRe_, fdlRIm_;
    alignas(16) std::array<float, kBlock> inBufL_{};
    alignas(16) std::array<float, kBlock> inBufR_{};
    alignas(16) std::array<float, kBlock> dryDelayL_{};
    alignas(16) std::array<float, kBlock> dryDelayR_{};
    alignas(16) std::array<float, kBlock> overlapL_{};
    alignas(16) std::array<float, kBlock> overlapR_{};
    alignas(16) std::array<float, kBlock> outQueueL_{};
    alignas(16) std::array<float, kBlock> outQueueR_{};
    alignas(16) std::array<float, kFft> workRe_{};
    alignas(16) std::array<float, kFft> workIm_{};
};

// Complete per-stream Taurus Audio Suite v4.0 DSP chain + Native Ambient/Binaural/Metronome.
class TaurusDspChain {
public:
    TaurusDspChain();
    void Configure(double sampleRate);
    void Reset();

    // Processes interleaved audio in-place (allocation-free chunked sub-blocks).
    // Returns true if output is audible (reverb/convolver tail, ambient, binaural, metronome).
    bool ProcessInterleaved(float* interleaved, uint32_t frames, uint32_t strideChannels,
                            const TaurusAudioConfig& cfg, bool inputIsSilent);

    bool TailActive() const {
        return reverb_.TailActive() || convolver_.TailActive() ||
               ambientActive_ || binauralActive_ || metronomeActive_;
    }

private:
    static constexpr uint32_t kSubBlock = 512;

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

    // Paired stereo biquad sharing coefficients for SSE2 2-wide double SIMD execution
    struct StereoBiquad {
        double b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
        alignas(16) double z1[2]{0.0, 0.0};
        alignas(16) double z2[2]{0.0, 0.0};
        void Reset() { z1[0] = z1[1] = z2[0] = z2[1] = 0.0; }
        void SetCoeffs(const Biquad& c, bool keepState = true) {
            b0 = c.b0; b1 = c.b1; b2 = c.b2; a1 = c.a1; a2 = c.a2;
            if (!keepState) Reset();
        }
        inline void ProcessBlock(float* left, float* right, uint32_t frames);
        inline void TickPair(float& l, float& r);
    };

    void ApplyConfig(const TaurusAudioConfig& cfg);
    bool ProcessSubBlock(float* interleaved, uint32_t frames, uint32_t strideChannels,
                         const TaurusAudioConfig& cfg, bool inputIsSilent);
    void MixNativeAmbient(float* left, float* right, uint32_t frames, const TaurusAudioConfig& cfg);
    void MixBinauralAndMetronome(float* left, float* right, uint32_t frames, const TaurusAudioConfig& cfg);
    void ProcessSpectralVocalAndStems(float* left, float* right, uint32_t frames, const TaurusAudioConfig& cfg);
    void ProcessHeadTracking(float* left, float* right, uint32_t frames, float yawDeg, float pitchDeg);

    double sampleRate_ = 48000.0;
    uint32_t appliedGen_ = 0;
    bool ambientActive_ = false;
    bool binauralActive_ = false;
    bool metronomeActive_ = false;

    // Cached per-sampleRate / per-config coefficients (eliminates per-block pow/exp)
    float trimSilenceThresh_ = 0.0025f;
    float baseGainTarget_ = 1.0f;
    float limiterCeiling_ = 0.966f;
    float peqPreampGain_ = 1.0f;
    float tubeDriveLin_ = 1.41f;
    float tubeNorm_ = 1.12f;
    float tubeBias_ = 0.015f;
    float smoothFadeStep_ = 0.0001f;
    float ambBrownAlpha_ = 0.028f;
    float ambRainLpA_ = 0.28f;
    float ambRainHpA_ = 0.06f;
    float ambFireLpA_ = 0.03f;
    float ambCafeLpA_ = 0.13f;
    float ambCafeHpA_ = 0.033f;
    float metClickDecay_ = 0.998f;
    float smFastA_ = 0.005f;
    float smMedA_ = 0.0018f;
    float smSlowA_ = 0.0012f;
    float deessAtkA_ = 0.15f, deessRelA_ = 0.004f;
    float subAtkA_ = 0.04f, subRelA_ = 0.0015f;
    float mbAtkA_ = 0.06f, mbRelA_ = 0.0008f;
    float nightAtkA_ = 0.015f, nightRelA_ = 0.0003f;
    float smartSqA_ = 0.00006f, smartGainA_ = 0.0002f;
    float htSmoothA_ = 0.0025f;
    float ambMasterA_ = 0.0015f;
    float binSmoothA_ = 0.0012f;
    float pan8DSmoothA_ = 0.008f;
    float lofiPopDecay_ = 0.72f;
    float ambCrackleDecay_ = 0.82f;
    // Cached dynamic bass shelf trig at 100 Hz
    double bassShelfCos_ = 0.9999;
    double bassShelfAlpha_ = 0.009;

    // Subsonic HPF
    StereoBiquad subsonic_;
    float appliedSubsonicHz_ = -1.0f;

    // Vocal Remover / Isolator + 4-Stem Spectral Decomposer (512-pt 50% OLA Sqrt-Hann STFT)
    static constexpr uint32_t kVocFft = 512;
    static constexpr uint32_t kVocHop = 256;
    alignas(16) std::array<float, kVocFft> vocInL_{};
    alignas(16) std::array<float, kVocFft> vocInR_{};
    alignas(16) std::array<float, kVocHop> vocOlaL_{};
    alignas(16) std::array<float, kVocHop> vocOlaR_{};
    alignas(16) std::array<float, kVocHop> vocOutL_{};
    alignas(16) std::array<float, kVocHop> vocOutR_{};
    alignas(16) std::array<float, kVocFft> vocWin_{};
    std::array<float, kVocFft / 2 + 1> vocBandW_{};
    std::array<float, kVocFft / 2 + 1> vocBassProb_{};
    std::array<float, kVocFft / 2 + 1> vocDrumScale_{};
    std::array<float, kVocFft / 2 + 1> stemMagEma_{};
    uint32_t vocFill_ = 0;
    bool wasStftActive_ = false;

    // WSOLA Real-Time Pitch Shifter
    static constexpr uint32_t kPitchBufSize = 8192;
    static constexpr uint32_t kPitchMask = kPitchBufSize - 1;
    std::array<float, kPitchBufSize> pitchBufL_{};
    std::array<float, kPitchBufSize> pitchBufR_{};
    uint32_t pitchWrite_ = 0;
    double pitchPhase_ = 0.0;
    double pitchWsolaOff1_ = 0.0;
    double pitchWsolaOff2_ = 0.0;
    bool wasPitchActive_ = false;

    // De-Esser
    StereoBiquad deessDet_, deessHp_;
    float deessEnvL_ = 0.0f, deessEnvR_ = 0.0f;

    // Sub-Bass Synthesizer
    Biquad subBassInLp_, subBassOutLp_;
    float subPrev_ = 0.0f;
    float subSign_ = 1.0f;
    float subEnv_ = 0.0f;

    // 15-band EQ (SSE2 StereoBiquad + dirty-check cache)
    StereoBiquad eq_[kEqBandCount];
    float appliedEqGains_[kEqBandCount]{};
    bool eqDirtyInit_ = false;

    // 10-band True Parametric EQ (AutoEQ + REW)
    StereoBiquad peq_[kPeqBandCount];
    PeqBand appliedPeqBands_[kPeqBandCount]{};
    bool peqDirtyInit_ = false;

    // Dynamic Bass Boost
    Biquad bassDetector_;
    StereoBiquad bassShelf_;
    double bassLevel_ = 0.0;
    double bassGain_ = 0.0;
    double bassLevelAttack_ = 0.0, bassLevelRelease_ = 0.0;
    double bassGainAttack_ = 0.0, bassGainRelease_ = 0.0;

    // Aural Exciter
    StereoBiquad exciterHp_;
    float excDcInL_ = 0.0f, excDcOutL_ = 0.0f, excDcInR_ = 0.0f, excDcOutR_ = 0.0f;
    float appliedExciterHz_ = -1.0f;

    // Vintage / Lo-Fi FX (with quadrature wow/flutter oscillators)
    static constexpr uint32_t kLofiBufSize = 512;
    static constexpr uint32_t kLofiMask = kLofiBufSize - 1;
    std::array<float, kLofiBufSize> lofiBufL_{};
    std::array<float, kLofiBufSize> lofiBufR_{};
    uint32_t lofiWrite_ = 0;
    float lofiWowSin_ = 0.0f, lofiWowCos_ = 1.0f, lofiWowDs_ = 0.0f, lofiWowDc_ = 1.0f;
    float lofiFlutSin_ = 0.0f, lofiFlutCos_ = 1.0f, lofiFlutDs_ = 0.0f, lofiFlutDc_ = 1.0f;
    float lofiLpL_ = 0.0f, lofiLpR_ = 0.0f;
    float lofiPopL_ = 0.0f, lofiPopR_ = 0.0f;
    StereoBiquad vintageHp_, vintageLp_, vintageMid_;
    int appliedVintageMode_ = -1;
    uint32_t rngState_ = 0x13579BDFu;

    // Stereo Wide (150 Hz HP on side)
    Biquad wideHighs_;

    // Spatial Audio
    float spatialLpCoeff_ = 0.02f;
    float spatialSideLow_ = 0.0f;
    float spatialApIn_ = 0.0f;
    float spatialApOut_ = 0.0f;

    // Head-Tracking ITD Delay (512 samples -> safe up to 384 kHz) + ILD Shadow + Elevation
    static constexpr uint32_t kHtDelaySize = 512;
    static constexpr uint32_t kHtDelayMask = kHtDelaySize - 1;
    std::array<float, kHtDelaySize> htBufL_{};
    std::array<float, kHtDelaySize> htBufR_{};
    uint32_t htWrite_ = 0;
    float htYawCur_ = 0.0f;
    float htPitchCur_ = 0.0f;
    Biquad htShadowL_, htShadowR_;
    StereoBiquad htElev_;
    float htAppliedYaw_ = 999.0f;
    float htAppliedPitch_ = 999.0f;

    // Tube warmth DC blocker
    float tubeDcInL_ = 0.0f, tubeDcOutL_ = 0.0f;
    float tubeDcInR_ = 0.0f, tubeDcOutR_ = 0.0f;
    float dcCoeff_ = 0.999f;

    // BS2B Crossfeed (with dirty-check cache)
    t_bs2bd bs2b_{};
    uint32_t appliedBs2bLevel_ = 0;

    // AutoMix DJ Filter + Bass-Swap 220 Hz Low-Shelf
    StereoBiquad djFilt_;
    StereoBiquad djBass_;
    float appliedDjFilter_ = 999.0f;
    float appliedDjBassSwap_ = 999.0f;

    // HRIR Convolver (zero audio-thread retry storms via failedIrName_)
    StereoConvolver convolver_;
    std::string loadedIrName_;
    std::string failedIrName_;

    // FDN Reverb
    FdnReverb reverb_;
    uint32_t reverbGen_ = 1;
    bool prevRevEnabled_ = false;
    int prevRevPreset_ = -1;
    float prevRevAmount_ = -1.0f, prevRevDecay_ = -1.0f, prevRevDamp_ = -1.0f, prevRevWidth_ = -1.0f;

    // 3-Band Multiband Compressor
    StereoBiquad mbLow_, mbHigh_;
    float mbEnvLow_ = 0.0f, mbEnvMid_ = 0.0f, mbEnvHigh_ = 0.0f;

    // ITU-R BS.1770-4 K-Weighting filters for EBU R128 Smart ReplayGain
    StereoBiquad kStage1_, kStage2_;

    // Late-Night Dynamics & Smart ReplayGain
    float nightEnv_ = 0.05f;
    float smartLufsSq_ = 0.02f;
    float smartTargetGain_ = 1.0f;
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

    // Binaural Beats Focus Oscillator (quadrature rotation: 0 sin/sample)
    float binSinL_ = 0.0f, binCosL_ = 1.0f, binDsL_ = 0.0f, binDcL_ = 1.0f;
    float binSinR_ = 0.0f, binCosR_ = 1.0f, binDsR_ = 0.0f, binDcR_ = 1.0f;
    float appliedBinCarrier_ = -1.0f, appliedBinBeat_ = -1.0f;
    float binLevelCur_ = 0.0f;

    // Sample-Accurate Metronome (quadrature click osc: 0 sin/sample)
    double metSampleAcc_ = 0.0;
    uint32_t metBeatIdx_ = 0;
    float metClickEnv_ = 0.0f;
    float metSin_ = 0.0f, metCos_ = 1.0f, metDs_ = 0.0f, metDc_ = 1.0f;

    // Lookahead True Peak Brickwall Limiter (64-sample lookahead ring + smooth gain ramp)
    static constexpr uint32_t kLimDelay = 64;
    static constexpr uint32_t kLimMask = kLimDelay - 1;
    std::array<float, kLimDelay> limBufL_{};
    std::array<float, kLimDelay> limBufR_{};
    std::array<float, kLimDelay> limPeakRing_{};
    uint32_t limWrite_ = 0;
    float balanceCurrent_ = 0.0f;
    float gainCurrent_ = 1.0f;
    float limiterEnv_ = 1.0f;
    float limiterRelease_ = 0.9995f;
    float limAttackRate_ = 0.0f;

    // Fixed inline L1-cache-resident planar sub-block buffers (0 heap allocations, 4 KB total!)
    alignas(16) float bufL_[kSubBlock]{};
    alignas(16) float bufR_[kSubBlock]{};
};

} // namespace taurus
