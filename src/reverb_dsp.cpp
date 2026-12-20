#include "reverb_dsp.h"
#include <algorithm>
#include <cmath>
#include <cstring>

namespace taurus {

namespace {

constexpr float kPi = 3.14159265358979323846f;
constexpr float kTwoPi = 6.28318530717958647692f;
// Exact -1.5 dB headroom gain from Taurus SGDSPReverb.m (kReverb2Param_Gain = -1.5f)
constexpr float kWetHeadroomGain = 0.84139514f;
// 1 / sqrt(8) for orthogonal 8x8 Walsh-Hadamard matrix
constexpr float kHadamardScale = 0.35355339059327376f;

// Exact 9 presets from Taurus tweak/Sources/Shared/AudioEffects/SGDSPReverb.m
constexpr ReverbPreset kPresets[kReverbPresetCount] = {
    {"ambience",    "Ambience",    10.0f, 0.002f, 0.010f, 0.28f, 0.16f},
    {"small_room",  "Small Room",  14.0f, 0.003f, 0.016f, 0.42f, 0.24f},
    {"medium_room", "Medium Room", 18.0f, 0.005f, 0.026f, 0.72f, 0.38f},
    {"large_room",  "Large Room",  21.0f, 0.007f, 0.038f, 1.10f, 0.58f},
    {"chamber",     "Chamber",     22.0f, 0.004f, 0.026f, 1.05f, 0.72f},
    {"plate",       "Plate",       19.0f, 0.001f, 0.009f, 1.55f, 1.25f},
    {"small_hall",  "Small Hall",  22.0f, 0.010f, 0.050f, 1.65f, 0.90f},
    {"large_hall",  "Large Hall",  25.0f, 0.016f, 0.080f, 2.45f, 1.35f},
    {"cathedral",   "Cathedral",   27.0f, 0.024f, 0.120f, 4.80f, 2.40f},
};

// Mutually incommensurate base FDN delay times (ms) for dense, coloration-free decay.
constexpr float kFdnBaseMs[8] = {
    29.71f, 34.13f, 39.47f, 45.61f, 52.37f, 59.83f, 67.19f, 75.41f
};

// Subtle independent LFO rates (Hz) to break up metallic standing modes.
constexpr float kFdnLfoHz[8] = {
    0.27f, 0.33f, 0.41f, 0.47f, 0.53f, 0.59f, 0.67f, 0.73f
};

// Input diffuser all-pass base times (ms), distinct for L and R for natural stereo width.
constexpr float kDiffLMs[4] = { 3.17f, 5.23f, 8.77f, 13.03f };
constexpr float kDiffRMs[4] = { 3.53f, 5.71f, 9.29f, 13.81f };
constexpr float kDiffFb[4]  = { 0.58f, 0.54f, 0.50f, 0.46f  };

inline uint32_t NextPow2(uint32_t v) {
    if (v <= 1) return 2;
    if (v >= (1u << 30)) return 1u << 30;
    v--;
    v |= v >> 1;
    v |= v >> 2;
    v |= v >> 4;
    v |= v >> 8;
    v |= v >> 16;
    return v + 1;
}

inline uint32_t FloatToBits(float f) {
    uint32_t u = 0;
    std::memcpy(&u, &f, sizeof(u));
    return u;
}

inline float BitsToFloat(uint32_t u) {
    float f = 0.0f;
    std::memcpy(&f, &u, sizeof(f));
    return f;
}

inline float FlushDenormal(float x) {
    return (std::fabs(x) < 1e-20f) ? 0.0f : x;
}

inline float ClampF(float v, float lo, float hi) {
    if (!std::isfinite(v)) return lo;
    return (v < lo) ? lo : (v > hi ? hi : v);
}

// Fast in-place normalized 8x8 Walsh-Hadamard transform (orthogonal energy-preserving).
inline void Hadamard8(float x[8]) {
    // Stage 1 (stride 1)
    for (int i = 0; i < 8; i += 2) {
        float a = x[i], b = x[i + 1];
        x[i] = a + b;
        x[i + 1] = a - b;
    }
    // Stage 2 (stride 2)
    for (int i = 0; i < 8; i += 4) {
        float a0 = x[i],     b0 = x[i + 2];
        float a1 = x[i + 1], b1 = x[i + 3];
        x[i]     = a0 + b0;  x[i + 2] = a0 - b0;
        x[i + 1] = a1 + b1;  x[i + 3] = a1 - b1;
    }
    // Stage 3 (stride 4) + scale
    for (int i = 0; i < 4; ++i) {
        float a = x[i], b = x[i + 4];
        x[i]     = (a + b) * kHadamardScale;
        x[i + 4] = (a - b) * kHadamardScale;
    }
}

} // namespace

const ReverbPreset& GetReverbPreset(int index) {
    if (index < 0) index = 0;
    if (index >= kReverbPresetCount) index = kReverbPresetCount - 1;
    return kPresets[index];
}

AtomicReverbConfig::AtomicReverbConfig() {
    ReverbConfig def;
    Store(def);
}

ReverbConfig AtomicReverbConfig::Load() const {
    ReverbConfig c;
    c.generation = generation_.load(std::memory_order_acquire);
    c.enabled    = enabled_.load(std::memory_order_relaxed) != 0;
    c.preset     = preset_.load(std::memory_order_relaxed);
    c.amount     = BitsToFloat(amountBits_.load(std::memory_order_relaxed));
    c.decayScale = BitsToFloat(decayScaleBits_.load(std::memory_order_relaxed));
    c.damping    = BitsToFloat(dampingBits_.load(std::memory_order_relaxed));
    c.width      = BitsToFloat(widthBits_.load(std::memory_order_relaxed));
    return c;
}

void AtomicReverbConfig::Store(const ReverbConfig& in) {
    int preset = in.preset;
    if (preset < 0) preset = 0;
    if (preset >= kReverbPresetCount) preset = kReverbPresetCount - 1;

    enabled_.store(in.enabled ? 1u : 0u, std::memory_order_relaxed);
    preset_.store(preset, std::memory_order_relaxed);
    amountBits_.store(FloatToBits(ClampF(in.amount, 0.0f, 200.0f)), std::memory_order_relaxed);
    decayScaleBits_.store(FloatToBits(ClampF(in.decayScale, 0.3f, 2.5f)), std::memory_order_relaxed);
    dampingBits_.store(FloatToBits(ClampF(in.damping, 0.0f, 100.0f)), std::memory_order_relaxed);
    widthBits_.store(FloatToBits(ClampF(in.width, 0.0f, 150.0f)), std::memory_order_relaxed);
    generation_.fetch_add(1, std::memory_order_release);
}

void AtomicReverbConfig::RequestReset() {
    resetEpoch_.fetch_add(1, std::memory_order_release);
}

// --- DelayLine ---
void FdnReverb::DelayLine::Init(uint32_t maxSamples) {
    uint32_t sz = NextPow2(std::max<uint32_t>(maxSamples + 16, 64));
    buf.assign(sz, 0.0f);
    mask = sz - 1;
    writePos = 0;
    lpState = 0.0f;
}

void FdnReverb::DelayLine::Clear() {
    std::fill(buf.begin(), buf.end(), 0.0f);
    writePos = 0;
    lpState = 0.0f;
}

inline float FdnReverb::DelayLine::ReadFrac(float delay) const {
    if (buf.size() < 4 || !std::isfinite(delay)) return 0.0f;
    float maxD = static_cast<float>(mask - 2);
    if (delay < 1.0f) delay = 1.0f;
    if (delay > maxD) delay = maxD;
    uint32_t iDelay = static_cast<uint32_t>(delay);
    float frac = delay - static_cast<float>(iDelay);
    uint32_t idx0 = (writePos - iDelay) & mask;
    uint32_t idx1 = (idx0 - 1) & mask;
    return buf[idx0] + frac * (buf[idx1] - buf[idx0]);
}

inline void FdnReverb::DelayLine::Write(float x) {
    writePos = (writePos + 1) & mask;
    buf[writePos] = x;
}

// --- AllPass ---
void FdnReverb::AllPass::Init(uint32_t delaySamp, float fb) {
    delaySamples = std::max<uint32_t>(delaySamp, 4);
    uint32_t sz = NextPow2(delaySamples + 8);
    buf.assign(sz, 0.0f);
    mask = sz - 1;
    writePos = 0;
    feedback = fb;
}

void FdnReverb::AllPass::Clear() {
    std::fill(buf.begin(), buf.end(), 0.0f);
    writePos = 0;
}

inline float FdnReverb::AllPass::Process(float x) {
    uint32_t readIdx = (writePos - delaySamples) & mask;
    float delayed = buf[readIdx];
    float v = x + feedback * delayed;
    writePos = (writePos + 1) & mask;
    buf[writePos] = FlushDenormal(v);
    return delayed - feedback * v;
}

// --- FdnReverb ---
FdnReverb::FdnReverb() {
    Configure(48000.0);
}

void FdnReverb::Configure(double sampleRate) {
    if (!std::isfinite(sampleRate) || sampleRate < 8000.0 || sampleRate > 384000.0) {
        sampleRate = 48000.0;
    }
    sampleRate_ = sampleRate;
    appliedGen_ = 0;

    // Pre-delay / early reflections buffer up to 250 ms
    uint32_t preMax = static_cast<uint32_t>(std::ceil(sampleRate_ * 0.250)) + 32;
    preDelayL_.Init(preMax);
    preDelayR_.Init(preMax);

    for (int i = 0; i < kNumDiffusers; ++i) {
        uint32_t dL = static_cast<uint32_t>(std::lround(kDiffLMs[i] * 0.001 * sampleRate_));
        uint32_t dR = static_cast<uint32_t>(std::lround(kDiffRMs[i] * 0.001 * sampleRate_));
        diffL_[i].Init(dL, kDiffFb[i]);
        diffR_[i].Init(dR, kDiffFb[i]);
    }

    // FDN lines: allow up to 1.6x size scaling (for Cathedral) + modulation headroom
    for (int i = 0; i < kNumLines; ++i) {
        float maxSec = (kFdnBaseMs[i] * 0.001f) * 1.65f + 0.004f;
        lines_[i].Init(static_cast<uint32_t>(std::ceil(maxSec * sampleRate_)) + 16);
        lines_[i].lfoPhase = static_cast<float>(i) * (kTwoPi / kNumLines);
        lines_[i].lfoInc = kTwoPi * kFdnLfoHz[i] / static_cast<float>(sampleRate_);
        lines_[i].lfoDepth = 0.00035f * static_cast<float>(sampleRate_); // +/- 0.35 ms subtle chorus
    }

    // 30 ms click-free wet ramp
    wetStepPerSample_ = 1.0f / std::max(1.0f, static_cast<float>(sampleRate_ * 0.030));
    // 10 Hz high-pass DC blocker
    dcCoeff_ = static_cast<float>(std::exp(-2.0 * kPi * 10.0 / sampleRate_));
    // 60 ms peak limiter release
    limiterRelease_ = static_cast<float>(std::exp(-1.0 / (0.060 * sampleRate_)));

    Reset();
}

void FdnReverb::Reset() {
    preDelayL_.Clear();
    preDelayR_.Clear();
    for (int i = 0; i < kNumDiffusers; ++i) {
        diffL_[i].Clear();
        diffR_[i].Clear();
    }
    for (int i = 0; i < kNumLines; ++i) {
        lines_[i].Clear();
    }
    dcInL_ = dcOutL_ = dcInR_ = dcOutR_ = 0.0f;
    limiterEnv_ = 1.0f;
    tailEnergy_ = 0.0f;
}

void FdnReverb::UpdateParams(const ReverbConfig& cfg) {
    const ReverbPreset& p = GetReverbPreset(cfg.preset);

    // Dry/wet target: 100% amount == exact Taurus preset mix%
    float amountScale = ClampF(cfg.amount, 0.0f, 200.0f) * 0.01f;
    float wet = cfg.enabled ? ClampF((p.mixPercent * 0.01f) * amountScale, 0.0f, 0.85f) : 0.0f;
    targetWet_ = wet;
    targetWidth_ = ClampF(cfg.width, 0.0f, 150.0f) * 0.01f;

    // Room size scaling factor per preset (small rooms use tighter FDN delays, halls/cathedral wider)
    static constexpr float kRoomScale[kReverbPresetCount] = {
        0.55f, 0.65f, 0.78f, 0.92f, 0.85f, 0.72f, 1.05f, 1.25f, 1.50f
    };
    int idx = (cfg.preset < 0) ? 0 : (cfg.preset >= kReverbPresetCount ? kReverbPresetCount - 1 : cfg.preset);
    float roomScale = kRoomScale[idx];

    // Pre-delay & 6 early reflection taps spread across [minDelaySec, maxDelaySec]
    preDelaySamples_ = std::max(1.0f, p.minDelaySec * static_cast<float>(sampleRate_));
    static constexpr float kTapFracL[kNumEarlyTaps] = { 0.08f, 0.23f, 0.41f, 0.59f, 0.77f, 0.96f };
    static constexpr float kTapFracR[kNumEarlyTaps] = { 0.13f, 0.29f, 0.47f, 0.65f, 0.83f, 1.00f };
    float span = std::max(0.001f, p.maxDelaySec - p.minDelaySec);
    for (int t = 0; t < kNumEarlyTaps; ++t) {
        earlyDelaysL_[t] = (p.minDelaySec + span * kTapFracL[t]) * static_cast<float>(sampleRate_);
        earlyDelaysR_[t] = (p.minDelaySec + span * kTapFracR[t]) * static_cast<float>(sampleRate_);
        float decayTap = std::pow(0.76f, static_cast<float>(t));
        earlyGains_[t] = decayTap * ((t & 1) ? -0.14f : 0.14f);
    }

    // Frequency-dependent decay: exact RT60 at DC and Nyquist, adjusted by decayScale & damping.
    // damping=50% reproduces Taurus's exact decayHigh/decay ratio.
    float decayScale = ClampF(cfg.decayScale, 0.3f, 2.5f);
    float rt60Dc = ClampF(p.decaySec * decayScale, 0.08f, 12.0f);
    float baseRatio = ClampF(p.decayHighSec / std::max(0.05f, p.decaySec), 0.15f, 0.95f);
    // Damping slider: 0 -> brighter (ratio -> 0.96), 50 -> exact baseRatio, 100 -> darker (ratio -> 0.15)
    float dampNorm = ClampF(cfg.damping, 0.0f, 100.0f) * 0.01f;
    float hiRatio = (dampNorm <= 0.5f)
        ? (0.96f + (baseRatio - 0.96f) * (dampNorm * 2.0f))
        : (baseRatio + (0.15f - baseRatio) * ((dampNorm - 0.5f) * 2.0f));
    float rt60Nyq = ClampF(rt60Dc * hiRatio, 0.04f, rt60Dc);

    for (int i = 0; i < kNumLines; ++i) {
        float delaySec = (kFdnBaseMs[i] * 0.001f) * roomScale;
        lines_[i].delaySamples = delaySec * static_cast<float>(sampleRate_);
        // g = 10^(-3 * T / RT60)
        float g0 = std::pow(10.0f, -3.0f * delaySec / rt60Dc);
        float gPi = std::pow(10.0f, -3.0f * delaySec / rt60Nyq);
        g0 = ClampF(g0, 0.05f, 0.992f);
        gPi = ClampF(gPi, 0.01f, g0);
        // 1-pole absorption filter H(z) = g0 * (1 - p) / (1 - p * z^-1)
        // H(1) = g0, H(-1) = g0 * (1 - p)/(1 + p) = gPi => p = (g0 - gPi)/(g0 + gPi)
        float pole = (g0 - gPi) / std::max(1e-6f, g0 + gPi);
        lines_[i].g0 = g0;
        lines_[i].pole = ClampF(pole, 0.0f, 0.92f);
    }

    appliedGen_ = cfg.generation;
}

bool FdnReverb::ProcessStereoInterleaved(float* interleaved, uint32_t frames, uint32_t strideChannels,
                                         const ReverbConfig& cfg, bool inputIsSilent) {
    if (!interleaved || frames == 0 || strideChannels < 1) return false;
    if (cfg.generation != appliedGen_) {
        UpdateParams(cfg);
    }

    // Fast bypass when completely ramped down and disabled with no tail
    if (targetWet_ <= 0.0f && currentWet_ <= 0.0f) {
        if (tailEnergy_ > 0.0f) {
            Reset();
        }
        return false;
    }

    // If input is silent and tail has fully decayed, fast-out
    if (inputIsSilent && tailEnergy_ < 1e-9f && currentWet_ == targetWet_) {
        return false;
    }

    const bool stereo = (strideChannels >= 2);
    float blockEnergy = 0.0f;
    bool fault = false;

    for (uint32_t n = 0; n < frames; ++n) {
        // Smooth wet/dry & width interpolation (click-free toggle & preset changes)
        if (currentWet_ < targetWet_) {
            currentWet_ = std::min(targetWet_, currentWet_ + wetStepPerSample_);
        } else if (currentWet_ > targetWet_) {
            currentWet_ = std::max(targetWet_, currentWet_ - wetStepPerSample_);
        }
        currentWidth_ += (targetWidth_ - currentWidth_) * 0.002f;

        float* framePtr = interleaved + static_cast<size_t>(n) * strideChannels;
        float inL = inputIsSilent ? 0.0f : framePtr[0];
        float inR = inputIsSilent ? 0.0f : (stereo ? framePtr[1] : inL);
        if (!std::isfinite(inL)) inL = 0.0f;
        if (!std::isfinite(inR)) inR = 0.0f;

        // Write into pre-delay & collect early reflections
        preDelayL_.Write(inL);
        preDelayR_.Write(inR);

        float earlyL = 0.0f, earlyR = 0.0f;
        for (int t = 0; t < kNumEarlyTaps; ++t) {
            earlyL += earlyGains_[t] * preDelayL_.ReadFrac(earlyDelaysL_[t]);
            earlyR += earlyGains_[t] * preDelayR_.ReadFrac(earlyDelaysR_[t]);
        }

        // Pre-delayed signal into 4-stage cascaded input diffusion all-passes
        float diffL = preDelayL_.ReadFrac(preDelaySamples_);
        float diffR = preDelayR_.ReadFrac(preDelaySamples_);
        for (int d = 0; d < kNumDiffusers; ++d) {
            diffL = diffL_[d].Process(diffL);
            diffR = diffR_[d].Process(diffR);
        }

        // Read 8 modulated FDN lines + apply per-line frequency-dependent damping
        float tapped[kNumLines];
        for (int i = 0; i < kNumLines; ++i) {
            DelayLine& dl = lines_[i];
            dl.lfoPhase += dl.lfoInc;
            if (dl.lfoPhase >= kTwoPi) dl.lfoPhase -= kTwoPi;
            float modDelay = dl.delaySamples + std::sin(dl.lfoPhase) * dl.lfoDepth;
            float s = dl.ReadFrac(modDelay);
            // 1-pole low-pass absorption filter
            float damped = (1.0f - dl.pole) * s + dl.pole * dl.lpState;
            dl.lpState = FlushDenormal(damped);
            tapped[i] = dl.lpState * dl.g0;
        }

        // Orthogonal 8x8 Hadamard mixing
        float mixed[kNumLines];
        for (int i = 0; i < kNumLines; ++i) mixed[i] = tapped[i];
        Hadamard8(mixed);

        // Inject diffused L/R symmetrically across FDN lines with alternating polarity
        const float injL = diffL * 0.35355339f;
        const float injR = diffR * 0.35355339f;
        lines_[0].Write(FlushDenormal(mixed[0] + injL));
        lines_[1].Write(FlushDenormal(mixed[1] + injR));
        lines_[2].Write(FlushDenormal(mixed[2] - injL));
        lines_[3].Write(FlushDenormal(mixed[3] - injR));
        lines_[4].Write(FlushDenormal(mixed[4] + injL));
        lines_[5].Write(FlushDenormal(mixed[5] - injR));
        lines_[6].Write(FlushDenormal(mixed[6] - injL));
        lines_[7].Write(FlushDenormal(mixed[7] + injR));

        // Decorrelated stereo tap summation from late FDN + early reflections
        float lateL = 0.25f * (tapped[0] - tapped[2] + tapped[4] - tapped[6]
                             + 0.5f * (tapped[1] - tapped[5]));
        float lateR = 0.25f * (tapped[1] - tapped[3] + tapped[5] - tapped[7]
                             + 0.5f * (tapped[2] - tapped[6]));

        float wetL = (earlyL * 0.45f + lateL) * kWetHeadroomGain;
        float wetR = (earlyR * 0.45f + lateR) * kWetHeadroomGain;

        // DC blocker on wet path
        float yL = wetL - dcInL_ + dcCoeff_ * dcOutL_;
        dcInL_ = wetL;
        dcOutL_ = FlushDenormal(yL);
        float yR = wetR - dcInR_ + dcCoeff_ * dcOutR_;
        dcInR_ = wetR;
        dcOutR_ = FlushDenormal(yR);

        // Stereo width shaping on wet output
        float wMid  = 0.5f * (yL + yR);
        float wSide = 0.5f * (yL - yR) * currentWidth_;
        float finalWetL = wMid + wSide;
        float finalWetR = wMid - wSide;

        blockEnergy += finalWetL * finalWetL + finalWetR * finalWetR;

        // Equal-energy-preserving dry/wet blend (slight dry compensation at high wet)
        float dryGain = 1.0f - currentWet_ * 0.55f;
        float outL = inL * dryGain + finalWetL * currentWet_;
        float outR = inR * dryGain + finalWetR * currentWet_;

        // Smooth peak limiter at -0.3 dBFS (0.966)
        float peak = std::max(std::fabs(outL), std::fabs(outR));
        float targetLim = (peak > 0.966f) ? (0.966f / peak) : 1.0f;
        limiterEnv_ = (targetLim < limiterEnv_)
            ? targetLim
            : (targetLim + (limiterEnv_ - targetLim) * limiterRelease_);
        outL *= limiterEnv_;
        outR *= limiterEnv_;

        if (!std::isfinite(outL) || !std::isfinite(outR)) {
            fault = true;
            outL = inL;
            outR = inR;
        }

        framePtr[0] = outL;
        if (stereo) framePtr[1] = outR;
    }

    if (fault) {
        Reset();
        return false;
    }

    float avgEnergy = blockEnergy / static_cast<float>(frames * 2);
    tailEnergy_ = tailEnergy_ * 0.6f + avgEnergy * 0.4f;
    if (tailEnergy_ < 1e-12f) tailEnergy_ = 0.0f;
    return tailEnergy_ > 1e-9f;
}

} // namespace taurus
