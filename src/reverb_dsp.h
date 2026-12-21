#pragma once
#include <atomic>
#include <cstdint>
#include <vector>

namespace taurus {

struct ReverbPreset {
    const char* id;
    const char* name;
    float mixPercent;   // Taurus SGDSPReverb.m base dry/wet mix (%)
    float minDelaySec;  // Early reflection start delay (s)
    float maxDelaySec;  // Early reflection end delay (s)
    float decaySec;     // RT60 at DC (0 Hz)
    float decayHighSec; // RT60 at Nyquist
};

constexpr int kReverbPresetCount = 9;
const ReverbPreset& GetReverbPreset(int index);

struct ReverbConfig {
    bool enabled = true;
    int preset = 2;          // 0..8 (default: Medium Room)
    float amount = 100.0f;   // 0..200% (100% = exact Taurus preset mix)
    float decayScale = 1.0f; // 0.3..2.5x multiplier on preset decay
    float damping = 50.0f;   // 0..100% (50% = exact Taurus decayHigh ratio)
    float width = 100.0f;    // 0..150% stereo wet width
    uint32_t generation = 1; // Incremented on any parameter update
};

// Lock-free shared parameter store between HTTP/UI thread and WASAPI audio threads.
class AtomicReverbConfig {
public:
    AtomicReverbConfig();
    ReverbConfig Load() const;
    void Store(const ReverbConfig& cfg);
    void RequestReset();
    uint32_t ResetEpoch() const { return resetEpoch_.load(std::memory_order_acquire); }

private:
    std::atomic<uint32_t> enabled_{1};
    std::atomic<int32_t> preset_{2};
    std::atomic<uint32_t> amountBits_{0};
    std::atomic<uint32_t> decayScaleBits_{0};
    std::atomic<uint32_t> dampingBits_{0};
    std::atomic<uint32_t> widthBits_{0};
    std::atomic<uint32_t> generation_{1};
    std::atomic<uint32_t> resetEpoch_{0};
};

// Per-stream 8-channel Hadamard FDN stereo reverb matching Taurus's 9 SGDSPReverb presets.
// All processing runs allocation-free on the real-time audio thread after Configure().
class FdnReverb {
public:
    FdnReverb();
    void Configure(double sampleRate);
    void Reset();

    // Processes interleaved stereo floats in-place.
    // Returns true if the wet tail still carries audible energy (> -90 dBFS).
    bool ProcessStereoInterleaved(float* interleaved, uint32_t frames, uint32_t strideChannels,
                                  const ReverbConfig& cfg, bool inputIsSilent);

    // Zero-copy planar stereo processing (used inside TaurusDspChain; skips redundant interleave & internal limiter).
    bool ProcessPlanar(float* left, float* right, uint32_t frames,
                       const ReverbConfig& cfg, bool inputIsSilent, bool applyInternalLimiter = false);

    double SampleRate() const { return sampleRate_; }
    bool TailActive() const { return tailEnergy_ > 1e-9f; }

private:
    struct DelayLine {
        std::vector<float> buf;
        uint32_t mask = 0;
        uint32_t writePos = 0;
        float delaySamples = 1.0f;
        float lpState = 0.0f;
        float g0 = 0.5f;   // DC feedback gain
        float pole = 0.2f; // 1-pole absorption coefficient
        // Quadrature rotation oscillator state (zero sin() calls per sample)
        float lfoSin = 0.0f;
        float lfoCos = 1.0f;
        float lfoDs = 0.0f;
        float lfoDc = 1.0f;
        float lfoDepth = 0.0f;

        void Init(uint32_t maxSamples);
        void Clear();
        inline float ReadFrac(float delay) const;
        inline float ReadFixed(uint32_t iDelay, float frac) const;
        inline void Write(float x);
    };

    struct FixedTap {
        uint32_t iDelay = 1;
        float frac = 0.0f;
    };

    struct AllPass {
        std::vector<float> buf;
        uint32_t mask = 0;
        uint32_t writePos = 0;
        uint32_t delaySamples = 1;
        float feedback = 0.5f;

        void Init(uint32_t delaySamp, float fb);
        void Clear();
        inline float Process(float x);
    };

    static constexpr int kNumLines = 8;
    static constexpr int kNumDiffusers = 4;
    static constexpr int kNumEarlyTaps = 6;

    void UpdateParams(const ReverbConfig& cfg);
    template <bool IsPlanar>
    bool ProcessImpl(float* leftOrInterleaved, float* rightPlanar, uint32_t frames, uint32_t strideChannels,
                     const ReverbConfig& cfg, bool inputIsSilent, bool applyInternalLimiter);

    double sampleRate_ = 48000.0;
    uint32_t appliedGen_ = 0;

    // Pre-delay + early reflections stereo buffer
    DelayLine preDelayL_;
    DelayLine preDelayR_;
    FixedTap earlyTapsL_[kNumEarlyTaps]{};
    FixedTap earlyTapsR_[kNumEarlyTaps]{};
    float earlyGains_[kNumEarlyTaps]{};
    FixedTap preDelayTap_{};

    // Cascaded input diffusers (4 per channel)
    AllPass diffL_[kNumDiffusers];
    AllPass diffR_[kNumDiffusers];

    // 8-channel Hadamard FDN lines
    DelayLine lines_[kNumLines];

    // Smooth wet/dry ramp and output conditioning
    float currentWet_ = 0.0f;
    float targetWet_ = 0.0f;
    float wetStepPerSample_ = 0.001f;
    float currentWidth_ = 1.0f;
    float targetWidth_ = 1.0f;
    float widthAlpha_ = 0.002f;
    float dcInL_ = 0.0f, dcOutL_ = 0.0f;
    float dcInR_ = 0.0f, dcOutR_ = 0.0f;
    float dcCoeff_ = 0.999f;
    float limiterEnv_ = 1.0f;
    float limiterRelease_ = 0.9995f;
    float tailEnergy_ = 0.0f;
};

} // namespace taurus
