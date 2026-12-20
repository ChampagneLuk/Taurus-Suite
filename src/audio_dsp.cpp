#include "audio_dsp.h"
#include "log_util.h"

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

constexpr double kPiD = 3.14159265358979323846;
constexpr float kPiF = 3.14159265358979323846f;
constexpr float kSqrt1_2F = 0.70710678118654752440f;

// --- In-place Radix-2 Cooley-Tukey FFT ---
void FftInPlace(std::complex<float>* x, uint32_t n, bool inverse) {
    uint32_t j = 0;
    for (uint32_t i = 1; i < n; ++i) {
        uint32_t bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) std::swap(x[i], x[j]);
    }
    const float sign = inverse ? 1.0f : -1.0f;
    for (uint32_t len = 2; len <= n; len <<= 1) {
        float ang = sign * 2.0f * kPiF / static_cast<float>(len);
        std::complex<float> wlen(std::cos(ang), std::sin(ang));
        uint32_t half = len >> 1;
        for (uint32_t i = 0; i < n; i += len) {
            std::complex<float> w(1.0f, 0.0f);
            for (uint32_t k = 0; k < half; ++k) {
                auto u = x[i + k];
                auto v = x[i + k + half] * w;
                x[i + k] = u + v;
                x[i + k + half] = u - v;
                w *= wlen;
            }
        }
    }
    if (inverse) {
        float invN = 1.0f / static_cast<float>(n);
        for (uint32_t i = 0; i < n; ++i) x[i] *= invN;
    }
}

// --- Lock-free spectrum, oscilloscope, VU, LUFS, BPM, and silence telemetry ---
constexpr uint32_t kSpecRingMask = kSpectrumFftSize - 1;
float g_specRingL[kSpectrumFftSize]{};
float g_specRingR[kSpectrumFftSize]{};
std::atomic<uint32_t> g_specWrite{0};
std::atomic<uint32_t> g_specRate{48000};
std::atomic<uint64_t> g_specLastTick{0};
std::atomic<uint32_t> g_duckGainBits{0x3F800000u}; // 1.0f
std::atomic<uint32_t> g_automixFilterBits{0u};     // 0.0f
std::atomic<uint32_t> g_automixGainBits{0x3F800000u}; // 1.0f

// BPM onset energy ring (100 Hz hop = 10 ms per bin, 256 bins = 2.56 s)
constexpr uint32_t kBpmRingSize = 256;
constexpr uint32_t kBpmRingMask = kBpmRingSize - 1;
float g_bpmFlux[kBpmRingSize]{};
std::atomic<uint32_t> g_bpmWrite{0};
float g_bpmLpState = 0.0f;
float g_bpmEnergyAcc = 0.0f;
uint32_t g_bpmSampleAcc = 0;
float g_bpmPrevEnergy = 0.0f;

// Silence timer telemetry (#14)
std::atomic<uint32_t> g_silenceSecBits{0};
float g_silenceAccSec = 0.0f;

inline uint32_t FloatToBits(float f) { uint32_t u = 0; std::memcpy(&u, &f, 4); return u; }
inline float BitsToFloat(uint32_t u) { float f = 0; std::memcpy(&f, &u, 4); return f; }

inline float FastRand(uint32_t& state) {
    state ^= state << 13;
    state ^= state >> 17;
    state ^= state << 5;
    return static_cast<float>(static_cast<int32_t>(state)) * (1.0f / 2147483648.0f);
}

inline float PinkTick(float w, float b[7]) {
    b[0] = 0.99886f * b[0] + w * 0.0555179f;
    b[1] = 0.99332f * b[1] + w * 0.0750759f;
    b[2] = 0.96900f * b[2] + w * 0.1538520f;
    b[3] = 0.86650f * b[3] + w * 0.3104856f;
    b[4] = 0.55000f * b[4] + w * 0.5329522f;
    b[5] = -0.7616f * b[5] - w * 0.0168980f;
    float out = (b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + w * 0.5362f) * 0.14f;
    b[6] = w * 0.115926f;
    return out;
}

inline float FlushDenorm(float x) {
    return (std::fabs(x) < 1e-20f) ? 0.0f : x;
}

inline double FlushDenormD(double x) {
    return (std::fabs(x) < 1e-24) ? 0.0 : x;
}

inline void ApplyStereoPan(float& left, float& right, float pan) {
    float p = std::max(-1.0f, std::min(1.0f, pan)) * 0.72f;
    float mid = (left + right) * 0.5f;
    float side = (left - right) * 0.5f;
    float leftGain = std::sqrt(std::max(0.0f, 1.0f - p));
    float rightGain = std::sqrt(std::max(0.0f, 1.0f + p));
    float sideGain = 1.0f - std::fabs(p) * 0.10f;
    left = mid * leftGain + side * sideGain;
    right = mid * rightGain - side * sideGain;
}

inline float Evaluate8DWave(double phase, float depth, int pattern) {
    float d = std::max(0.0f, std::min(1.0f, depth));
    switch (pattern) {
        case 1:
            return d * std::sin(static_cast<float>(phase * 2.0 * kPiD));
        case 2: {
            float s = std::sin(static_cast<float>(phase * 2.0 * kPiD));
            float shaped = std::copysign(std::pow(std::fabs(s), 0.72f), s);
            return std::max(-1.0f, std::min(1.0f, shaped * (d * 1.15f)));
        }
        case 0:
        default:
            return d * std::cos(static_cast<float>(phase * 2.0 * kPiD));
    }
}

bool ReadWavStereo(const std::wstring& path, std::vector<float>& outL, std::vector<float>& outR, uint32_t& outRate) {
    HANDLE h = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr,
                           OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return false;
    LARGE_INTEGER fsz{};
    if (!GetFileSizeEx(h, &fsz) || fsz.QuadPart < 44 || fsz.QuadPart > 4 * 1024 * 1024) {
        CloseHandle(h);
        return false;
    }
    std::vector<uint8_t> raw(static_cast<size_t>(fsz.QuadPart));
    DWORD read = 0;
    BOOL ok = ReadFile(h, raw.data(), static_cast<DWORD>(raw.size()), &read, nullptr);
    CloseHandle(h);
    if (!ok || read != raw.size()) return false;
    if (std::memcmp(raw.data(), "RIFF", 4) != 0 || std::memcmp(raw.data() + 8, "WAVE", 4) != 0) return false;

    uint16_t fmtTag = 0, channels = 0, bits = 0;
    uint32_t sampleRate = 0;
    const uint8_t* dataPtr = nullptr;
    uint32_t dataBytes = 0;

    size_t pos = 12;
    while (pos + 8 <= raw.size()) {
        uint32_t chunkSz = 0;
        std::memcpy(&chunkSz, raw.data() + pos + 4, 4);
        if (pos + 8 + chunkSz > raw.size()) break;
        if (std::memcmp(raw.data() + pos, "fmt ", 4) == 0 && chunkSz >= 16) {
            std::memcpy(&fmtTag, raw.data() + pos + 8, 2);
            std::memcpy(&channels, raw.data() + pos + 10, 2);
            std::memcpy(&sampleRate, raw.data() + pos + 12, 4);
            std::memcpy(&bits, raw.data() + pos + 22, 2);
            if (fmtTag == 0xFFFE && chunkSz >= 40) std::memcpy(&fmtTag, raw.data() + pos + 32, 2);
        } else if (std::memcmp(raw.data() + pos, "data", 4) == 0) {
            dataPtr = raw.data() + pos + 8;
            dataBytes = chunkSz;
        }
        pos += 8 + chunkSz + (chunkSz & 1u);
    }

    if (!dataPtr || dataBytes == 0 || channels < 1 || channels > 8 || sampleRate < 8000 || sampleRate > 384000) return false;
    uint32_t bytesPerSample = bits / 8;
    if (bytesPerSample == 0) return false;
    uint32_t frameStride = channels * bytesPerSample;
    uint32_t frames = dataBytes / frameStride;
    if (frames == 0) return false;

    outRate = sampleRate;
    outL.resize(frames);
    outR.resize(frames);

    auto readSample = [&](const uint8_t* p) -> float {
        if (fmtTag == 3 && bits == 32) {
            float v = 0; std::memcpy(&v, p, 4); return std::isfinite(v) ? v : 0.0f;
        } else if (fmtTag == 1 && bits == 16) {
            int16_t v = 0; std::memcpy(&v, p, 2); return static_cast<float>(v) * (1.0f / 32768.0f);
        } else if (fmtTag == 1 && bits == 24) {
            int32_t v = (static_cast<int32_t>(p[0])) | (static_cast<int32_t>(p[1]) << 8)
                      | (static_cast<int32_t>(static_cast<int8_t>(p[2])) << 16);
            return static_cast<float>(v) * (1.0f / 8388608.0f);
        } else if (fmtTag == 1 && bits == 32) {
            int32_t v = 0; std::memcpy(&v, p, 4); return static_cast<float>(v) * (1.0f / 2147483648.0f);
        }
        return 0.0f;
    };

    for (uint32_t i = 0; i < frames; ++i) {
        const uint8_t* fp = dataPtr + static_cast<size_t>(i) * frameStride;
        outL[i] = readSample(fp);
        outR[i] = (channels >= 2) ? readSample(fp + bytesPerSample) : outL[i];
    }
    return true;
}

float EstimateBpmFromFlux() {
    uint32_t w = g_bpmWrite.load(std::memory_order_acquire);
    if (w < 140) return 0.0f;
    float flux[kBpmRingSize];
    double mean = 0.0;
    for (uint32_t i = 0; i < kBpmRingSize; ++i) {
        flux[i] = g_bpmFlux[(w - kBpmRingSize + i) & kBpmRingMask];
        mean += flux[i];
    }
    mean /= kBpmRingSize;
    if (mean < 1e-5) return 0.0f;
    for (float& v : flux) v = std::max(0.0f, v - static_cast<float>(mean));

    // Autocorrelation across lags 34..92 (100 Hz hop => 65..176 BPM)
    int bestLag = 0;
    double bestScore = 0.0;
    for (int lag = 34; lag <= 92; ++lag) {
        double corr = 0.0;
        for (int i = lag; i < static_cast<int>(kBpmRingSize); ++i) {
            corr += static_cast<double>(flux[i]) * flux[i - lag];
        }
        // Gentle tempo prior peaking near 118 BPM to avoid octave ambiguity
        double bpm = 6000.0 / static_cast<double>(lag);
        double prior = 1.0 - 0.18 * std::fabs(bpm - 118.0) / 60.0;
        double weighted = corr * std::max(0.6, prior);
        if (weighted > bestScore) { bestScore = weighted; bestLag = lag; }
    }
    if (bestLag <= 0 || bestScore < 1e-7) return 0.0f;
    return static_cast<float>(std::round(6000.0 / static_cast<double>(bestLag)));
}

} // namespace

void SetExternalDuckGain(float linearGain) {
    if (!std::isfinite(linearGain)) linearGain = 1.0f;
    linearGain = std::max(0.05f, std::min(1.0f, linearGain));
    g_duckGainBits.store(FloatToBits(linearGain), std::memory_order_release);
}

float GetExternalDuckGain() {
    return BitsToFloat(g_duckGainBits.load(std::memory_order_acquire));
}

void SetAutoMixTransient(float filter, float gain) {
    if (!std::isfinite(filter)) filter = 0.0f;
    if (!std::isfinite(gain)) gain = 1.0f;
    filter = std::max(-1.0f, std::min(1.0f, filter));
    gain = std::max(0.05f, std::min(1.0f, gain));
    g_automixFilterBits.store(FloatToBits(filter), std::memory_order_release);
    g_automixGainBits.store(FloatToBits(gain), std::memory_order_release);
}

void GetAutoMixTransient(float& outFilter, float& outGain) {
    outFilter = BitsToFloat(g_automixFilterBits.load(std::memory_order_acquire));
    outGain = BitsToFloat(g_automixGainBits.load(std::memory_order_acquire));
}

// --- Live Spectrum / Oscilloscope / VU / LUFS / BPM Capture ---
void PublishSpectrumSamples(const float* interleaved, uint32_t frames, uint32_t stride, uint32_t sampleRate) {
    if (!interleaved || frames == 0 || stride < 1) return;
    uint32_t w = g_specWrite.load(std::memory_order_relaxed);
    const bool stereo = (stride >= 2);
    const uint32_t hopSamples = std::max<uint32_t>(80, sampleRate / 100);
    const float lpAlpha = static_cast<float>(1.0 - std::exp(-2.0 * kPiD * 180.0 / std::max<uint32_t>(8000, sampleRate)));

    for (uint32_t i = 0; i < frames; ++i) {
        const float* p = interleaved + static_cast<size_t>(i) * stride;
        float l = std::isfinite(p[0]) ? p[0] : 0.0f;
        float r = (stereo && std::isfinite(p[1])) ? p[1] : l;
        g_specRingL[w & kSpecRingMask] = l;
        g_specRingR[w & kSpecRingMask] = r;
        ++w;

        float mono = 0.5f * (l + r);
        g_bpmLpState = FlushDenorm(g_bpmLpState + lpAlpha * (mono - g_bpmLpState));
        g_bpmEnergyAcc += g_bpmLpState * g_bpmLpState;
        if (++g_bpmSampleAcc >= hopSamples) {
            float e = std::sqrt(g_bpmEnergyAcc / static_cast<float>(hopSamples));
            float onset = std::max(0.0f, e - g_bpmPrevEnergy);
            g_bpmPrevEnergy = e;
            uint32_t bw = g_bpmWrite.load(std::memory_order_relaxed);
            g_bpmFlux[bw & kBpmRingMask] = onset;
            g_bpmWrite.store(bw + 1, std::memory_order_release);
            g_bpmEnergyAcc = 0.0f;
            g_bpmSampleAcc = 0;
        }
    }
    g_specWrite.store(w, std::memory_order_release);
    g_specRate.store(sampleRate, std::memory_order_relaxed);
    g_specLastTick.store(GetTickCount64(), std::memory_order_relaxed);
}

SpectrumSnapshot ComputeLiveSpectrum() {
    SpectrumSnapshot snap;
    snap.sampleRate = g_specRate.load(std::memory_order_relaxed);
    snap.silenceSec = BitsToFloat(g_silenceSecBits.load(std::memory_order_relaxed));
    snap.duckGain = GetExternalDuckGain();
    uint64_t age = GetTickCount64() - g_specLastTick.load(std::memory_order_relaxed);
    if (age > 450) {
        return snap;
    }

    uint32_t w = g_specWrite.load(std::memory_order_acquire);
    std::array<std::complex<float>, kSpectrumFftSize> fft{};
    double sumSqL = 0.0, sumSqR = 0.0;
    float peak = 0.0f;
    for (uint32_t i = 0; i < kSpectrumFftSize; ++i) {
        uint32_t idx = (w - kSpectrumFftSize + i) & kSpecRingMask;
        float l = g_specRingL[idx];
        float r = g_specRingR[idx];
        float m = 0.5f * (l + r);
        sumSqL += static_cast<double>(l) * l;
        sumSqR += static_cast<double>(r) * r;
        peak = std::max(peak, std::max(std::fabs(l), std::fabs(r)));
        float hann = 0.5f * (1.0f - std::cos(2.0f * kPiF * static_cast<float>(i) / static_cast<float>(kSpectrumFftSize - 1)));
        fft[i] = std::complex<float>(m * hann, 0.0f);
    }

    // 64-point decimated live oscilloscope waveform
    constexpr uint32_t oscStep = kSpectrumFftSize / kOscilloscopePoints;
    for (uint32_t i = 0; i < kOscilloscopePoints; ++i) {
        uint32_t idx = (w - kSpectrumFftSize + i * oscStep) & kSpecRingMask;
        snap.waveform[i] = 0.5f * (g_specRingL[idx] + g_specRingR[idx]);
    }

    double rmsL = std::sqrt(sumSqL / kSpectrumFftSize);
    double rmsR = std::sqrt(sumSqR / kSpectrumFftSize);
    double meanSq = 0.5 * (sumSqL + sumSqR) / kSpectrumFftSize;
    snap.rms = static_cast<float>(std::sqrt(meanSq));
    snap.peak = peak;
    snap.vuL = std::max(0.0f, std::min(1.0f, static_cast<float>((20.0 * std::log10(rmsL + 1e-6) + 50.0) / 50.0)));
    snap.vuR = std::max(0.0f, std::min(1.0f, static_cast<float>((20.0 * std::log10(rmsR + 1e-6) + 50.0) / 50.0)));
    snap.lufs = (meanSq > 1e-10) ? static_cast<float>(-0.691 + 10.0 * std::log10(meanSq)) : -70.0f;
    snap.truePeakDb = (peak > 1e-6f) ? (20.0f * std::log10(peak)) : -90.0f;
    snap.bpm = EstimateBpmFromFlux();

    FftInPlace(fft.data(), kSpectrumFftSize, false);

    double sr = snap.sampleRate > 0 ? static_cast<double>(snap.sampleRate) : 48000.0;
    double binHz = sr / static_cast<double>(kSpectrumFftSize);
    constexpr double fMin = 35.0;
    double fMax = std::min(16000.0, sr * 0.45);
    double ratio = std::pow(fMax / fMin, 1.0 / static_cast<double>(kSpectrumBins));

    for (uint32_t b = 0; b < kSpectrumBins; ++b) {
        double f0 = fMin * std::pow(ratio, static_cast<double>(b));
        double f1 = f0 * ratio;
        uint32_t k0 = std::max<uint32_t>(1, static_cast<uint32_t>(std::floor(f0 / binHz)));
        uint32_t k1 = std::min<uint32_t>(kSpectrumFftSize / 2 - 1, std::max(k0, static_cast<uint32_t>(std::ceil(f1 / binHz))));
        float magSum = 0.0f;
        uint32_t cnt = 0;
        for (uint32_t k = k0; k <= k1; ++k) { magSum += std::abs(fft[k]); ++cnt; }
        float avg = (cnt > 0) ? (magSum / static_cast<float>(cnt)) / (kSpectrumFftSize * 0.25f) : 0.0f;
        float tilt = 1.0f + 0.045f * static_cast<float>(b);
        float db = 20.0f * std::log10(avg * tilt + 1e-6f);
        snap.bands[b] = std::max(0.0f, std::min(1.0f, (db + 54.0f) / 52.0f));
    }
    return snap;
}

// --- StereoConvolver ---
StereoConvolver::StereoConvolver() = default;

bool StereoConvolver::LoadWavFile(const std::wstring& path, double targetSampleRate) {
    std::vector<float> rawL, rawR;
    uint32_t srcRate = 0;
    if (!ReadWavStereo(path, rawL, rawR, srcRate) || rawL.empty()) { Unload(); return false; }

    std::vector<float> resL, resR;
    size_t maxLen = static_cast<size_t>(kBlock) * kMaxPartitions;
    if (std::fabs(static_cast<double>(srcRate) - targetSampleRate) > 1.0) {
        double ratio = targetSampleRate / static_cast<double>(srcRate);
        size_t newLen = std::min(maxLen, std::max<size_t>(1, static_cast<size_t>(std::llround(rawL.size() * ratio))));
        resL.resize(newLen); resR.resize(newLen);
        for (size_t i = 0; i < newLen; ++i) {
            double srcPos = static_cast<double>(i) / ratio;
            size_t i0 = static_cast<size_t>(srcPos);
            double frac = srcPos - static_cast<double>(i0);
            size_t i1 = std::min(i0 + 1, rawL.size() - 1);
            resL[i] = static_cast<float>(rawL[i0] + frac * (rawL[i1] - rawL[i0]));
            resR[i] = static_cast<float>(rawR[i0] + frac * (rawR[i1] - rawR[i0]));
        }
    } else {
        if (rawL.size() > maxLen) { rawL.resize(maxLen); rawR.resize(maxLen); }
        resL = std::move(rawL); resR = std::move(rawR);
    }

    double energyL = 0.0, energyR = 0.0;
    for (size_t i = 0; i < resL.size(); ++i) {
        energyL += static_cast<double>(resL[i]) * resL[i];
        energyR += static_cast<double>(resR[i]) * resR[i];
    }
    double normE = std::sqrt(std::max(1e-9, 0.5 * (energyL + energyR)));
    float gain = std::min(4.0f, (normE > 1e-4) ? static_cast<float>(0.85 / normE) : 1.0f);

    uint32_t parts = std::max<uint32_t>(1, std::min<uint32_t>(static_cast<uint32_t>((resL.size() + kBlock - 1) / kBlock), kMaxPartitions));
    numPartitions_ = parts;
    irFreqL_.assign(static_cast<size_t>(parts) * kFft, {0.0f, 0.0f});
    irFreqR_.assign(static_cast<size_t>(parts) * kFft, {0.0f, 0.0f});
    fdlL_.assign(static_cast<size_t>(parts) * kFft, {0.0f, 0.0f});
    fdlR_.assign(static_cast<size_t>(parts) * kFft, {0.0f, 0.0f});

    for (uint32_t p = 0; p < parts; ++p) {
        std::array<std::complex<float>, kFft> tmpL{}, tmpR{};
        for (uint32_t i = 0; i < kBlock; ++i) {
            size_t idx = static_cast<size_t>(p) * kBlock + i;
            if (idx < resL.size()) { tmpL[i] = {resL[idx] * gain, 0.0f}; tmpR[i] = {resR[idx] * gain, 0.0f}; }
        }
        FftInPlace(tmpL.data(), kFft, false);
        FftInPlace(tmpR.data(), kFft, false);
        std::memcpy(irFreqL_.data() + static_cast<size_t>(p) * kFft, tmpL.data(), kFft * sizeof(std::complex<float>));
        std::memcpy(irFreqR_.data() + static_cast<size_t>(p) * kFft, tmpR.data(), kFft * sizeof(std::complex<float>));
    }
    loaded_ = true;
    Reset();
    return true;
}

void StereoConvolver::Unload() {
    loaded_ = false; numPartitions_ = 0;
    irFreqL_.clear(); irFreqR_.clear(); fdlL_.clear(); fdlR_.clear();
    Reset();
}

void StereoConvolver::Reset() {
    fdlPos_ = 0; fill_ = 0;
    std::fill(fdlL_.begin(), fdlL_.end(), std::complex<float>{0.0f, 0.0f});
    std::fill(fdlR_.begin(), fdlR_.end(), std::complex<float>{0.0f, 0.0f});
    inBufL_.fill(0.0f); inBufR_.fill(0.0f);
    overlapL_.fill(0.0f); overlapR_.fill(0.0f);
    outQueueL_.fill(0.0f); outQueueR_.fill(0.0f);
}

void StereoConvolver::ProcessBlock(float* outL, float* outR) {
    auto* curL = fdlL_.data() + static_cast<size_t>(fdlPos_) * kFft;
    auto* curR = fdlR_.data() + static_cast<size_t>(fdlPos_) * kFft;
    for (uint32_t i = 0; i < kBlock; ++i) { curL[i] = {inBufL_[i], 0.0f}; curR[i] = {inBufR_[i], 0.0f}; }
    for (uint32_t i = kBlock; i < kFft; ++i) { curL[i] = {0.0f, 0.0f}; curR[i] = {0.0f, 0.0f}; }
    FftInPlace(curL, kFft, false);
    FftInPlace(curR, kFft, false);

    work_.fill({0.0f, 0.0f});
    for (uint32_t p = 0; p < numPartitions_; ++p) {
        uint32_t idx = (fdlPos_ + numPartitions_ - p) % numPartitions_;
        const auto* x = fdlL_.data() + static_cast<size_t>(idx) * kFft;
        const auto* h = irFreqL_.data() + static_cast<size_t>(p) * kFft;
        for (uint32_t k = 0; k < kFft; ++k) work_[k] += x[k] * h[k];
    }
    FftInPlace(work_.data(), kFft, true);
    for (uint32_t i = 0; i < kBlock; ++i) { outL[i] = work_[i].real() + overlapL_[i]; overlapL_[i] = work_[i + kBlock].real(); }

    work_.fill({0.0f, 0.0f});
    for (uint32_t p = 0; p < numPartitions_; ++p) {
        uint32_t idx = (fdlPos_ + numPartitions_ - p) % numPartitions_;
        const auto* x = fdlR_.data() + static_cast<size_t>(idx) * kFft;
        const auto* h = irFreqR_.data() + static_cast<size_t>(p) * kFft;
        for (uint32_t k = 0; k < kFft; ++k) work_[k] += x[k] * h[k];
    }
    FftInPlace(work_.data(), kFft, true);
    for (uint32_t i = 0; i < kBlock; ++i) { outR[i] = work_[i].real() + overlapR_[i]; overlapR_[i] = work_[i + kBlock].real(); }
    fdlPos_ = (fdlPos_ + 1) % numPartitions_;
}

void StereoConvolver::Process(float* left, float* right, uint32_t frames, float wetMix) {
    if (!loaded_ || frames == 0 || wetMix <= 0.001f) return;
    float dry = 1.0f - wetMix;
    for (uint32_t i = 0; i < frames; ++i) {
        inBufL_[fill_] = left[i]; inBufR_[fill_] = right[i];
        left[i] = left[i] * dry + outQueueL_[fill_] * wetMix;
        right[i] = right[i] * dry + outQueueR_[fill_] * wetMix;
        if (++fill_ == kBlock) { ProcessBlock(outQueueL_.data(), outQueueR_.data()); fill_ = 0; }
    }
}

// --- Biquad ---
inline double TaurusDspChain::Biquad::Tick(double x) {
    double y = b0 * x + z1;
    z1 = FlushDenormD(b1 * x - a1 * y + z2);
    z2 = FlushDenormD(b2 * x - a2 * y);
    return y;
}

TaurusDspChain::Biquad TaurusDspChain::Biquad::LowPass(double rate, double freq, double q) {
    Biquad b;
    double w0 = 2.0 * kPiD * std::min(freq, rate * 0.45) / rate;
    double c = std::cos(w0), s = std::sin(w0);
    double alpha = s / (2.0 * q);
    double a0 = 1.0 + alpha;
    b.b0 = (1.0 - c) * 0.5 / a0; b.b1 = (1.0 - c) / a0; b.b2 = (1.0 - c) * 0.5 / a0;
    b.a1 = (-2.0 * c) / a0; b.a2 = (1.0 - alpha) / a0;
    return b;
}

TaurusDspChain::Biquad TaurusDspChain::Biquad::HighPass(double rate, double freq, double q) {
    Biquad b;
    double w0 = 2.0 * kPiD * std::min(freq, rate * 0.45) / rate;
    double c = std::cos(w0), s = std::sin(w0);
    double alpha = s / (2.0 * q);
    double a0 = 1.0 + alpha;
    b.b0 = (1.0 + c) * 0.5 / a0; b.b1 = -(1.0 + c) / a0; b.b2 = (1.0 + c) * 0.5 / a0;
    b.a1 = (-2.0 * c) / a0; b.a2 = (1.0 - alpha) / a0;
    return b;
}

TaurusDspChain::Biquad TaurusDspChain::Biquad::BandPass(double rate, double freq, double q) {
    Biquad b;
    double w0 = 2.0 * kPiD * std::min(freq, rate * 0.45) / rate;
    double c = std::cos(w0), s = std::sin(w0);
    double alpha = s / (2.0 * q);
    double a0 = 1.0 + alpha;
    b.b0 = alpha / a0; b.b1 = 0.0; b.b2 = -alpha / a0;
    b.a1 = (-2.0 * c) / a0; b.a2 = (1.0 - alpha) / a0;
    return b;
}

TaurusDspChain::Biquad TaurusDspChain::Biquad::LowShelf(double rate, double freq, double q, double gainDb) {
    Biquad b;
    if (std::fabs(gainDb) < 0.01) return b;
    double A = std::pow(10.0, gainDb / 40.0);
    double w0 = 2.0 * kPiD * std::min(freq, rate * 0.45) / rate;
    double c = std::cos(w0), s = std::sin(w0);
    double alpha = s / (2.0 * q);
    double twoSqrtAAlpha = 2.0 * std::sqrt(A) * alpha;
    double a0 = (A + 1.0) + (A - 1.0) * c + twoSqrtAAlpha;
    b.b0 = A * ((A + 1.0) - (A - 1.0) * c + twoSqrtAAlpha) / a0;
    b.b1 = 2.0 * A * ((A - 1.0) - (A + 1.0) * c) / a0;
    b.b2 = A * ((A + 1.0) - (A - 1.0) * c - twoSqrtAAlpha) / a0;
    b.a1 = -2.0 * ((A - 1.0) + (A + 1.0) * c) / a0;
    b.a2 = ((A + 1.0) + (A - 1.0) * c - twoSqrtAAlpha) / a0;
    return b;
}

TaurusDspChain::Biquad TaurusDspChain::Biquad::Peaking(double rate, double freq, double q, double gainDb) {
    Biquad b;
    if (std::fabs(gainDb) < 0.01 || freq >= rate * 0.48) return b;
    double A = std::pow(10.0, gainDb / 40.0);
    double w0 = 2.0 * kPiD * freq / rate;
    double c = std::cos(w0), s = std::sin(w0);
    double alpha = s / (2.0 * q);
    double a0 = 1.0 + alpha / A;
    b.b0 = (1.0 + alpha * A) / a0; b.b1 = (-2.0 * c) / a0; b.b2 = (1.0 - alpha * A) / a0;
    b.a1 = (-2.0 * c) / a0; b.a2 = (1.0 - alpha / A) / a0;
    return b;
}

// --- TaurusDspChain ---
TaurusDspChain::TaurusDspChain() {
    Configure(48000.0);
}

void TaurusDspChain::Configure(double sampleRate) {
    if (!std::isfinite(sampleRate) || sampleRate < 8000.0 || sampleRate > 384000.0) sampleRate = 48000.0;
    sampleRate_ = sampleRate;
    appliedGen_ = 0;

    for (uint32_t i = 0; i < kVocFft; ++i) {
        // Sqrt-Hann window for perfect 50%-overlap COLA reconstruction
        vocWin_[i] = std::sin(kPiF * (static_cast<float>(i) + 0.5f) / static_cast<float>(kVocFft));
    }

    deessDetL_ = Biquad::BandPass(sampleRate_, 6500.0, 1.6);
    deessDetR_ = Biquad::BandPass(sampleRate_, 6500.0, 1.6);
    deessHpL_  = Biquad::HighPass(sampleRate_, 4500.0, kSqrt1_2F);
    deessHpR_  = Biquad::HighPass(sampleRate_, 4500.0, kSqrt1_2F);

    subBassInLp_  = Biquad::LowPass(sampleRate_, 95.0, kSqrt1_2F);
    subBassOutLp_ = Biquad::LowPass(sampleRate_, 70.0, 0.85);

    exciterHpL_ = Biquad::HighPass(sampleRate_, 6500.0, kSqrt1_2F);
    exciterHpR_ = Biquad::HighPass(sampleRate_, 6500.0, kSqrt1_2F);
    appliedExciterHz_ = 6500.0f;

    mbLowL_  = Biquad::LowPass(sampleRate_, 240.0, kSqrt1_2F);
    mbLowR_  = Biquad::LowPass(sampleRate_, 240.0, kSqrt1_2F);
    mbHighL_ = Biquad::HighPass(sampleRate_, 3400.0, kSqrt1_2F);
    mbHighR_ = Biquad::HighPass(sampleRate_, 3400.0, kSqrt1_2F);

    bassDetector_ = Biquad::LowPass(sampleRate_, 150.0, kSqrt1_2F);
    bassLevelAttack_  = std::exp(-1.0 / (0.005 * sampleRate_));
    bassLevelRelease_ = std::exp(-1.0 / (0.200 * sampleRate_));
    bassGainAttack_   = std::exp(-32.0 / (0.010 * sampleRate_));
    bassGainRelease_  = std::exp(-32.0 / (0.300 * sampleRate_));

    wideHighs_ = Biquad::HighPass(sampleRate_, 150.0, kSqrt1_2F);
    spatialLpCoeff_ = static_cast<float>(1.0 - std::exp(-2.0 * kPiD * 180.0 / sampleRate_));
    dcCoeff_ = static_cast<float>(std::exp(-2.0 * kPiD * 12.0 / sampleRate_));
    limiterRelease_ = static_cast<float>(std::exp(-1.0 / (0.060 * sampleRate_)));

    std::memset(&bs2b_, 0, sizeof(bs2b_));
    bs2b_.level = BS2B_JMEIER_CLEVEL;
    uint32_t bs2bRate = static_cast<uint32_t>(std::max(BS2B_MINSRATE + 0.0, std::min(BS2B_MAXSRATE + 0.0, sampleRate_)));
    bs2b_set_srate(&bs2b_, bs2bRate);

    reverb_.Configure(sampleRate_);

    if (!loadedIrName_.empty()) {
        std::string keep = loadedIrName_;
        loadedIrName_.clear();
        std::wstring wname(keep.begin(), keep.end());
        if (convolver_.LoadWavFile(GetIrDirectory() + L"\\" + wname, sampleRate_)) loadedIrName_ = keep;
    }

    tmpL_.resize(4096);
    tmpR_.resize(4096);
    tmpInterleaved_.resize(8192);
    Reset();
}

void TaurusDspChain::Reset() {
    subsonicL_.Reset(); subsonicR_.Reset();
    vocInL_.fill(0.0f); vocInR_.fill(0.0f);
    vocOlaL_.fill(0.0f); vocOlaR_.fill(0.0f);
    vocOutL_.fill(0.0f); vocOutR_.fill(0.0f);
    vocFill_ = 0;
    pitchBufL_.fill(0.0f); pitchBufR_.fill(0.0f); pitchWrite_ = 0; pitchPhase_ = 0.0;
    deessDetL_.Reset(); deessDetR_.Reset(); deessHpL_.Reset(); deessHpR_.Reset();
    deessEnvL_ = deessEnvR_ = 0.0f;
    subBassInLp_.Reset(); subBassOutLp_.Reset(); subPrev_ = 0.0f; subSign_ = 1.0f; subEnv_ = 0.0f;
    for (int i = 0; i < kEqBandCount; ++i) { eqL_[i].Reset(); eqR_[i].Reset(); }
    bassDetector_.Reset(); bassShelfL_.Reset(); bassShelfR_.Reset();
    bassLevel_ = 0.0; bassGain_ = 0.0;
    exciterHpL_.Reset(); exciterHpR_.Reset();
    excDcInL_ = excDcOutL_ = excDcInR_ = excDcOutR_ = 0.0f;
    lofiBufL_.fill(0.0f); lofiBufR_.fill(0.0f); lofiWrite_ = 0;
    lofiLpL_ = lofiLpR_ = lofiPopL_ = lofiPopR_ = 0.0f;
    wideHighs_.Reset();
    spatialSideLow_ = spatialApIn_ = spatialApOut_ = 0.0f;
    tubeDcInL_ = tubeDcOutL_ = tubeDcInR_ = tubeDcOutR_ = 0.0f;
    bs2b_clear(&bs2b_);
    djFiltL_.Reset(); djFiltR_.Reset();
    convolver_.Reset();
    reverb_.Reset();
    mbLowL_.Reset(); mbLowR_.Reset(); mbHighL_.Reset(); mbHighR_.Reset();
    mbEnvLow_ = mbEnvMid_ = mbEnvHigh_ = 0.0f;
    nightEnv_ = 0.05f;
    fadeRampCur_ = 0.0f;
    prevSilent_ = true;
    pan8DCurrent_ = 0.0f;
    limiterEnv_ = 1.0f;
}

void TaurusDspChain::ApplyConfig(const TaurusAudioConfig& cfg) {
    for (int i = 0; i < kEqBandCount; ++i) {
        Biquad b = Biquad::Peaking(sampleRate_, kEqFrequencies[i], 1.41421356, cfg.eqGains[i]);
        b.z1 = eqL_[i].z1; b.z2 = eqL_[i].z2; eqL_[i] = b;
        b.z1 = eqR_[i].z1; b.z2 = eqR_[i].z2; eqR_[i] = b;
    }

    if (std::fabs(cfg.subsonicHz - appliedSubsonicHz_) > 0.5f) {
        appliedSubsonicHz_ = cfg.subsonicHz;
        if (cfg.subsonicHz >= 15.0f) {
            Biquad h = Biquad::HighPass(sampleRate_, cfg.subsonicHz, kSqrt1_2F);
            h.z1 = subsonicL_.z1; h.z2 = subsonicL_.z2; subsonicL_ = h;
            h.z1 = subsonicR_.z1; h.z2 = subsonicR_.z2; subsonicR_ = h;
        }
    }

    if (std::fabs(cfg.exciterFreqHz - appliedExciterHz_) > 10.0f) {
        appliedExciterHz_ = cfg.exciterFreqHz;
        Biquad h = Biquad::HighPass(sampleRate_, cfg.exciterFreqHz, kSqrt1_2F);
        h.z1 = exciterHpL_.z1; h.z2 = exciterHpL_.z2; exciterHpL_ = h;
        h.z1 = exciterHpR_.z1; h.z2 = exciterHpR_.z2; exciterHpR_ = h;
    }

    if (std::fabs(cfg.djFilter - appliedDjFilter_) > 0.005f) {
        appliedDjFilter_ = cfg.djFilter;
        if (cfg.djFilter < -0.02f) {
            double fc = 18000.0 * std::pow(240.0 / 18000.0, static_cast<double>(-cfg.djFilter));
            Biquad f = Biquad::LowPass(sampleRate_, fc, 0.9);
            f.z1 = djFiltL_.z1; f.z2 = djFiltL_.z2; djFiltL_ = f;
            f.z1 = djFiltR_.z1; f.z2 = djFiltR_.z2; djFiltR_ = f;
        } else if (cfg.djFilter > 0.02f) {
            double fc = 25.0 * std::pow(3200.0 / 25.0, static_cast<double>(cfg.djFilter));
            Biquad f = Biquad::HighPass(sampleRate_, fc, 0.9);
            f.z1 = djFiltL_.z1; f.z2 = djFiltL_.z2; djFiltL_ = f;
            f.z1 = djFiltR_.z1; f.z2 = djFiltR_.z2; djFiltR_ = f;
        }
    }

    static constexpr uint32_t kBs2bLevels[3] = { BS2B_JMEIER_CLEVEL, BS2B_CMOY_CLEVEL, BS2B_DEFAULT_CLEVEL };
    int cp = (cfg.crossfeedPreset < 0) ? 0 : (cfg.crossfeedPreset > 2 ? 2 : cfg.crossfeedPreset);
    bs2b_set_level(&bs2b_, kBs2bLevels[cp]);

    std::string reqIr = cfg.convolverEnabled ? std::string(cfg.convolverFile) : std::string();
    if (reqIr != loadedIrName_) {
        if (reqIr.empty()) {
            convolver_.Unload();
            loadedIrName_.clear();
        } else {
            std::wstring wname(reqIr.begin(), reqIr.end());
            if (convolver_.LoadWavFile(GetIrDirectory() + L"\\" + wname, sampleRate_)) {
                loadedIrName_ = reqIr;
                LogPrintf("Loaded HRIR convolver: %s", reqIr.c_str());
            } else {
                convolver_.Unload();
                loadedIrName_.clear();
                LogPrintf("Failed to load HRIR convolver: %s", reqIr.c_str());
            }
        }
    }
    appliedGen_ = cfg.generation;
}

void TaurusDspChain::ProcessVocalStft(float* left, float* right, uint32_t frames, float vocalLevelPct) {
    const bool karaoke = (vocalLevelPct < 100.0f);
    const float cut = karaoke ? std::max(0.0f, std::min(1.0f, (100.0f - vocalLevelPct) / 100.0f)) : 0.0f;
    const float iso = !karaoke ? std::max(0.0f, std::min(1.0f, (vocalLevelPct - 100.0f) / 100.0f)) : 0.0f;
    const double binHz = sampleRate_ / static_cast<double>(kVocFft);

    auto runHop = [&]() {
        std::array<std::complex<float>, kVocFft> fL{}, fR{};
        for (uint32_t i = 0; i < kVocFft; ++i) {
            fL[i] = {vocInL_[i] * vocWin_[i], 0.0f};
            fR[i] = {vocInR_[i] * vocWin_[i], 0.0f};
        }
        FftInPlace(fL.data(), kVocFft, false);
        FftInPlace(fR.data(), kVocFft, false);

        for (uint32_t k = 0; k <= kVocFft / 2; ++k) {
            double hz = static_cast<double>(k) * binHz;
            // Smooth vocal frequency band weight (140..7800 Hz)
            float bandW = 0.0f;
            if (hz >= 130.0 && hz <= 8500.0) {
                float lo = static_cast<float>(std::min(1.0, (hz - 130.0) / 120.0));
                float hi = static_cast<float>(std::min(1.0, (8500.0 - hz) / 2200.0));
                bandW = std::max(0.0f, std::min(lo, hi));
            }
            auto L = fL[k];
            auto R = fR[k];
            auto M = (L + R) * 0.5f;
            auto S = (L - R) * 0.5f;
            float eM = std::norm(M);
            float eS = std::norm(S);
            float panCenter = eM / (eM + eS + 1e-12f);

            float gM = 1.0f;
            float gS = 1.0f;
            if (karaoke) {
                // Deep spectral center vocal cancellation (up to -38 dB on centered vocals 130..8500 Hz)
                float cMask = std::max(0.0f, std::min(1.0f, (panCenter - 0.42f) / 0.48f));
                cMask = std::pow(cMask, 1.25f);
                float suppress = cut * bandW * (0.988f * cMask + 0.12f * cMask);
                gM = std::max(0.012f, 1.0f - suppress);
                // Also gently trim tight center reverb tails when cut is near 100%
                if (panCenter > 0.80f && bandW > 0.3f) {
                    gS = 1.0f - 0.35f * cut * bandW;
                }
            } else {
                // Strong vocal isolation (Acapella): keep ONLY dead-center vocal bins, suppress backing music (-30 dB)
                float vMask = bandW * std::pow(std::max(0.0f, std::min(1.0f, (panCenter - 0.56f) / 0.34f)), 2.2f);
                gM = (1.0f - iso) + iso * (0.015f + 1.25f * vMask);
                gS = (1.0f - iso) + iso * 0.025f;
            }

            auto outL = M * gM + S * gS;
            auto outR = M * gM - S * gS;
            fL[k] = outL;
            fR[k] = outR;
            if (k > 0 && k < kVocFft / 2) {
                fL[kVocFft - k] = std::conj(outL);
                fR[kVocFft - k] = std::conj(outR);
            }
        }

        FftInPlace(fL.data(), kVocFft, true);
        FftInPlace(fR.data(), kVocFft, true);

        for (uint32_t i = 0; i < kVocHop; ++i) {
            vocOutL_[i] = vocOlaL_[i] + fL[i].real() * vocWin_[i];
            vocOutR_[i] = vocOlaR_[i] + fR[i].real() * vocWin_[i];
            vocOlaL_[i] = fL[i + kVocHop].real() * vocWin_[i + kVocHop];
            vocOlaR_[i] = fR[i + kVocHop].real() * vocWin_[i + kVocHop];
        }
        // Shift input buffer left by kVocHop
        std::memmove(vocInL_.data(), vocInL_.data() + kVocHop, kVocHop * sizeof(float));
        std::memmove(vocInR_.data(), vocInR_.data() + kVocHop, kVocHop * sizeof(float));
    };

    for (uint32_t i = 0; i < frames; ++i) {
        vocInL_[kVocHop + vocFill_] = left[i];
        vocInR_[kVocHop + vocFill_] = right[i];
        left[i] = vocOutL_[vocFill_];
        right[i] = vocOutR_[vocFill_];
        if (++vocFill_ == kVocHop) {
            runHop();
            vocFill_ = 0;
        }
    }
}

void TaurusDspChain::MixNativeAmbient(float* left, float* right, uint32_t frames, const TaurusAudioConfig& cfg) {
    float targetMaster = cfg.ambientEnabled ? cfg.ambientMaster : 0.0f;
    if (targetMaster < 0.002f && ambMasterCur_ < 0.0005f) {
        ambientActive_ = false;
        return;
    }
    ambientActive_ = true;

    const float rainLvl  = cfg.ambientRain;
    const float fireLvl  = cfg.ambientFire;
    const float oceanLvl = cfg.ambientOcean;
    const float brownLvl = cfg.ambientBrown;
    const float cafeLvl  = cfg.ambientCafe;

    const float brownAlpha = static_cast<float>(1.0 - std::exp(-2.0 * kPiD * 220.0 / sampleRate_));
    const float rainLpA    = static_cast<float>(1.0 - std::exp(-2.0 * kPiD * 2600.0 / sampleRate_));
    const float rainHpA    = static_cast<float>(1.0 - std::exp(-2.0 * kPiD * 480.0 / sampleRate_));
    const float fireLpA    = static_cast<float>(1.0 - std::exp(-2.0 * kPiD * 240.0 / sampleRate_));
    const float cafeLpA    = static_cast<float>(1.0 - std::exp(-2.0 * kPiD * 1100.0 / sampleRate_));
    const float cafeHpA    = static_cast<float>(1.0 - std::exp(-2.0 * kPiD * 260.0 / sampleRate_));

    const double stepRain  = 0.14 / sampleRate_;
    const double stepOcean = 0.11 / sampleRate_;
    const double stepCafe  = 0.21 / sampleRate_;

    for (uint32_t i = 0; i < frames; ++i) {
        ambMasterCur_ += (targetMaster - ambMasterCur_) * 0.0015f;
        float wl = FastRand(ambRng_);
        float wr = FastRand(ambRng_);
        float pl = PinkTick(wl, ambPinkL_);
        float pr = PinkTick(wr, ambPinkR_);

        float mixL = 0.0f, mixR = 0.0f;

        if (rainLvl > 0.005f) {
            ambRainLpL_ += rainLpA * (pl - ambRainLpL_);
            ambRainLpR_ += rainLpA * (pr - ambRainLpR_);
            ambRainHpL_ += rainHpA * (ambRainLpL_ - ambRainHpL_);
            ambRainHpR_ += rainHpA * (ambRainLpR_ - ambRainHpR_);
            float mod = 0.85f + 0.15f * std::sin(static_cast<float>(ambPhaseRain_ * 2.0 * kPiD));
            float drop = (std::fabs(wl) > 0.9965f) ? (wl * 0.35f) : 0.0f;
            mixL += ((ambRainLpL_ - ambRainHpL_) * 2.1f * mod + drop) * rainLvl;
            mixR += ((ambRainLpR_ - ambRainHpR_) * 2.1f * mod - drop * 0.6f) * rainLvl;
            ambPhaseRain_ += stepRain;
            if (ambPhaseRain_ >= 1.0) ambPhaseRain_ -= 1.0;
        }

        if (fireLvl > 0.005f) {
            ambFireLpL_ += fireLpA * (pl - ambFireLpL_);
            ambFireLpR_ += fireLpA * (pr - ambFireLpR_);
            float popL = (std::fabs(wl) > 0.9982f) ? (wl * 1.15f) : 0.0f;
            float popR = (std::fabs(wr) > 0.9982f) ? (wr * 1.15f) : 0.0f;
            ambCrackleL_ = ambCrackleL_ * 0.82f + popL;
            ambCrackleR_ = ambCrackleR_ * 0.82f + popR;
            mixL += (ambFireLpL_ * 2.4f + ambCrackleL_ * 0.42f) * fireLvl;
            mixR += (ambFireLpR_ * 2.4f + ambCrackleR_ * 0.42f) * fireLvl;
        }

        if (oceanLvl > 0.005f) {
            float wave = 0.5f + 0.5f * std::sin(static_cast<float>(ambPhaseOcean_ * 2.0 * kPiD));
            float cut = 220.0f + wave * 780.0f;
            float oa = static_cast<float>(1.0 - std::exp(-2.0 * kPiD * cut / sampleRate_));
            ambOceanLpL_ += oa * (pl - ambOceanLpL_);
            ambOceanLpR_ += oa * (pr - ambOceanLpR_);
            float env = 0.45f + 0.85f * wave;
            mixL += ambOceanLpL_ * 2.0f * env * oceanLvl;
            mixR += ambOceanLpR_ * 2.0f * env * oceanLvl;
            ambPhaseOcean_ += stepOcean;
            if (ambPhaseOcean_ >= 1.0) ambPhaseOcean_ -= 1.0;
        }

        if (brownLvl > 0.005f) {
            ambBrownL_ += brownAlpha * (wl - ambBrownL_);
            ambBrownR_ += brownAlpha * (wr - ambBrownR_);
            mixL += ambBrownL_ * 1.65f * brownLvl;
            mixR += ambBrownR_ * 1.65f * brownLvl;
        }

        if (cafeLvl > 0.005f) {
            ambCafeLpL_ += cafeLpA * (pl - ambCafeLpL_);
            ambCafeLpR_ += cafeLpA * (pr - ambCafeLpR_);
            ambCafeHpL_ += cafeHpA * (ambCafeLpL_ - ambCafeHpL_);
            ambCafeHpR_ += cafeHpA * (ambCafeLpR_ - ambCafeHpR_);
            float mod = 0.78f + 0.22f * std::sin(static_cast<float>(ambPhaseCafe_ * 2.0 * kPiD));
            mixL += (ambCafeLpL_ - ambCafeHpL_) * 2.0f * mod * cafeLvl;
            mixR += (ambCafeLpR_ - ambCafeHpR_) * 2.0f * mod * cafeLvl;
            ambPhaseCafe_ += stepCafe;
            if (ambPhaseCafe_ >= 1.0) ambPhaseCafe_ -= 1.0;
        }

        // Calibrated audible mix (-14..-6 dBFS range at 100% master)
        float g = ambMasterCur_ * 0.42f;
        left[i]  += mixL * g;
        right[i] += mixR * g;
    }
}

bool TaurusDspChain::ProcessInterleaved(float* interleaved, uint32_t frames, uint32_t strideChannels,
                                        const TaurusAudioConfig& cfg, bool inputIsSilent) {
    if (!interleaved || frames == 0 || strideChannels < 1) return false;
    if (cfg.generation != appliedGen_) ApplyConfig(cfg);

    if (tmpL_.size() < frames) {
        tmpL_.resize(frames);
        tmpR_.resize(frames);
        tmpInterleaved_.resize(static_cast<size_t>(frames) * 2);
    }

    const bool stereo = (strideChannels >= 2);
    float rawPeak = 0.0f;
    for (uint32_t i = 0; i < frames; ++i) {
        const float* fp = interleaved + static_cast<size_t>(i) * strideChannels;
        float l = inputIsSilent ? 0.0f : (std::isfinite(fp[0]) ? fp[0] : 0.0f);
        float r = inputIsSilent ? 0.0f : ((stereo && std::isfinite(fp[1])) ? fp[1] : l);
        tmpL_[i] = l;
        tmpR_[i] = r;
        rawPeak = std::max(rawPeak, std::max(std::fabs(l), std::fabs(r)));
    }

    // Track silence timer for #14 Trim Silence
    if (!inputIsSilent) {
        float thresh = std::pow(10.0f, cfg.trimSilenceDb / 20.0f);
        if (rawPeak < thresh) g_silenceAccSec += static_cast<float>(frames / sampleRate_);
        else g_silenceAccSec = 0.0f;
        g_silenceSecBits.store(FloatToBits(g_silenceAccSec), std::memory_order_relaxed);
    } else {
        g_silenceAccSec = 0.0f;
        g_silenceSecBits.store(0, std::memory_order_relaxed);
    }

    // If Master DSP is bypassed, still allow fixed native Ambient mixer + spectrum telemetry
    if (!cfg.masterEnabled) {
        MixNativeAmbient(tmpL_.data(), tmpR_.data(), frames, cfg);
        if (ambientActive_) {
            for (uint32_t i = 0; i < frames; ++i) {
                float* fp = interleaved + static_cast<size_t>(i) * strideChannels;
                fp[0] = std::max(-0.98f, std::min(0.98f, tmpL_[i]));
                if (stereo) fp[1] = std::max(-0.98f, std::min(0.98f, tmpR_[i]));
            }
        }
        if (!inputIsSilent || ambientActive_) {
            PublishSpectrumSamples(interleaved, frames, strideChannels, static_cast<uint32_t>(sampleRate_));
        }
        return ambientActive_;
    }

    // A. Channel Tools (#19): Swap L/R, Phase Invert, Mono
    if (!inputIsSilent && (cfg.swapLR || cfg.invertPhaseL || cfg.invertPhaseR || cfg.monoMode)) {
        for (uint32_t i = 0; i < frames; ++i) {
            float l = tmpL_[i], r = tmpR_[i];
            if (cfg.swapLR) std::swap(l, r);
            if (cfg.invertPhaseL) l = -l;
            if (cfg.invertPhaseR) r = -r;
            if (cfg.monoMode) { float m = 0.5f * (l + r); l = m; r = m; }
            tmpL_[i] = l; tmpR_[i] = r;
        }
    }

    // B. Subsonic HPF (#20)
    if (!inputIsSilent && cfg.subsonicHz >= 15.0f) {
        for (uint32_t i = 0; i < frames; ++i) {
            tmpL_[i] = static_cast<float>(subsonicL_.Tick(tmpL_[i]));
            tmpR_[i] = static_cast<float>(subsonicR_.Tick(tmpR_[i]));
        }
    }

    // C. Karaoke / Vocal Control (#1: STFT Spectral Center-Side Masking)
    if (!inputIsSilent && cfg.vocalEnabled && std::fabs(cfg.vocalLevel - 100.0f) > 0.5f) {
        ProcessVocalStft(tmpL_.data(), tmpR_.data(), frames, cfg.vocalLevel);
    }

    // D. Real-Time Pitch Shifter (#2: 432 Hz & ±12 semitones without speed drift)
    if (!inputIsSilent && cfg.pitchEnabled && std::fabs(cfg.pitchSemitones) > 0.01f) {
        const double pitchRatio = std::pow(2.0, static_cast<double>(cfg.pitchSemitones) / 12.0);
        const double grainLen = std::max(512.0, std::min(2200.0, sampleRate_ * 0.038));
        const double phaseStep = (1.0 - pitchRatio) / grainLen;
        auto readFrac = [&](const std::array<float, kPitchBufSize>& buf, double delay) -> float {
            double pos = static_cast<double>(pitchWrite_) - delay;
            while (pos < 0.0) pos += kPitchBufSize;
            uint32_t i0 = static_cast<uint32_t>(pos) & kPitchMask;
            uint32_t i1 = (i0 + 1) & kPitchMask;
            float frac = static_cast<float>(pos - std::floor(pos));
            return buf[i0] + frac * (buf[i1] - buf[i0]);
        };
        for (uint32_t i = 0; i < frames; ++i) {
            pitchBufL_[pitchWrite_] = tmpL_[i];
            pitchBufR_[pitchWrite_] = tmpR_[i];
            double ph1 = pitchPhase_;
            double ph2 = ph1 + 0.5;
            if (ph2 >= 1.0) ph2 -= 1.0;
            float w1 = 0.5f * (1.0f - std::cos(2.0f * kPiF * static_cast<float>(ph1)));
            float w2 = 0.5f * (1.0f - std::cos(2.0f * kPiF * static_cast<float>(ph2)));
            double d1 = 16.0 + ph1 * grainLen;
            double d2 = 16.0 + ph2 * grainLen;
            tmpL_[i] = readFrac(pitchBufL_, d1) * w1 + readFrac(pitchBufL_, d2) * w2;
            tmpR_[i] = readFrac(pitchBufR_, d1) * w1 + readFrac(pitchBufR_, d2) * w2;
            pitchWrite_ = (pitchWrite_ + 1) & kPitchMask;
            pitchPhase_ += phaseStep;
            pitchPhase_ -= std::floor(pitchPhase_);
        }
    }

    // E. De-Esser (#20)
    if (!inputIsSilent && cfg.deesserEnabled && cfg.deesserAmount > 0.5f) {
        const float amt = cfg.deesserAmount * 0.01f;
        const float thresh = 0.06f * (1.3f - 0.8f * amt);
        for (uint32_t i = 0; i < frames; ++i) {
            float sL = std::fabs(static_cast<float>(deessDetL_.Tick(tmpL_[i])));
            float sR = std::fabs(static_cast<float>(deessDetR_.Tick(tmpR_[i])));
            deessEnvL_ = (sL > deessEnvL_) ? (deessEnvL_ * 0.85f + sL * 0.15f) : (deessEnvL_ * 0.996f + sL * 0.004f);
            deessEnvR_ = (sR > deessEnvR_) ? (deessEnvR_ * 0.85f + sR * 0.15f) : (deessEnvR_ * 0.996f + sR * 0.004f);
            float hiL = static_cast<float>(deessHpL_.Tick(tmpL_[i]));
            float hiR = static_cast<float>(deessHpR_.Tick(tmpR_[i]));
            float redL = (deessEnvL_ > thresh) ? std::max(0.25f, thresh / deessEnvL_) : 1.0f;
            float redR = (deessEnvR_ > thresh) ? std::max(0.25f, thresh / deessEnvR_) : 1.0f;
            tmpL_[i] = (tmpL_[i] - hiL) + hiL * (1.0f - amt * (1.0f - redL));
            tmpR_[i] = (tmpR_[i] - hiR) + hiR * (1.0f - amt * (1.0f - redR));
        }
    }

    // F. Sub-Bass Synthesizer (#21, MaxxBass sub-octave)
    if (!inputIsSilent && cfg.subBassEnabled && cfg.subBassLevel > 0.5f) {
        const float mix = cfg.subBassLevel * 0.0045f;
        for (uint32_t i = 0; i < frames; ++i) {
            float low = static_cast<float>(subBassInLp_.Tick(0.5 * (tmpL_[i] + tmpR_[i])));
            if (subPrev_ <= 0.0f && low > 0.0f) subSign_ = -subSign_;
            subPrev_ = low;
            float a = std::fabs(low);
            subEnv_ = (a > subEnv_) ? (subEnv_ * 0.96f + a * 0.04f) : (subEnv_ * 0.9985f + a * 0.0015f);
            float sub = static_cast<float>(subBassOutLp_.Tick(subSign_ * subEnv_)) * mix;
            tmpL_[i] += sub;
            tmpR_[i] += sub;
        }
    }

    // 1. Dynamic Bass Boost
    if (cfg.bassEnabled && cfg.bassGainDb > 0.01f && !inputIsSilent) {
        constexpr double kKneeDb = -3.0;
        for (uint32_t start = 0; start < frames; start += 32) {
            uint32_t end = std::min(frames, start + 32);
            for (uint32_t i = start; i < end; ++i) {
                double low = std::fabs(bassDetector_.Tick(0.5 * (tmpL_[i] + tmpR_[i])));
                double c = (low > bassLevel_) ? bassLevelAttack_ : bassLevelRelease_;
                bassLevel_ = low + (bassLevel_ - low) * c;
            }
            double levelDb = 20.0 * std::log10(bassLevel_ + 1e-9);
            double target = std::max(0.0, std::min(static_cast<double>(cfg.bassGainDb), kKneeDb - levelDb));
            double gc = (target < bassGain_) ? bassGainAttack_ : bassGainRelease_;
            double nextGain = target + (bassGain_ - target) * gc;
            if (std::fabs(nextGain - bassGain_) > 0.005) {
                bassGain_ = nextGain;
                Biquad sh = Biquad::LowShelf(sampleRate_, 100.0, kSqrt1_2F, bassGain_);
                sh.z1 = bassShelfL_.z1; sh.z2 = bassShelfL_.z2; bassShelfL_ = sh;
                sh.z1 = bassShelfR_.z1; sh.z2 = bassShelfR_.z2; bassShelfR_ = sh;
            }
            for (uint32_t i = start; i < end; ++i) {
                tmpL_[i] = static_cast<float>(bassShelfL_.Tick(tmpL_[i]));
                tmpR_[i] = static_cast<float>(bassShelfR_.Tick(tmpR_[i]));
            }
        }
    }

    // 2. 15-Band Parametric EQ
    if (cfg.eqEnabled && !inputIsSilent) {
        for (int b = 0; b < kEqBandCount; ++b) {
            if (std::fabs(cfg.eqGains[b]) < 0.01f) continue;
            for (uint32_t i = 0; i < frames; ++i) {
                tmpL_[i] = static_cast<float>(eqL_[b].Tick(tmpL_[i]));
                tmpR_[i] = static_cast<float>(eqR_[b].Tick(tmpR_[i]));
            }
        }
    }

    // G. Aural Exciter (#11)
    if (!inputIsSilent && cfg.exciterEnabled && cfg.exciterDrive > 0.5f) {
        const float wet = cfg.exciterDrive * 0.0042f;
        for (uint32_t i = 0; i < frames; ++i) {
            float hL = static_cast<float>(exciterHpL_.Tick(tmpL_[i]));
            float hR = static_cast<float>(exciterHpR_.Tick(tmpR_[i]));
            float shL = std::tanh(hL * 2.6f + 0.4f * hL * hL);
            float shR = std::tanh(hR * 2.6f + 0.4f * hR * hR);
            float dcL = shL - excDcInL_ + dcCoeff_ * excDcOutL_; excDcInL_ = shL; excDcOutL_ = FlushDenorm(dcL);
            float dcR = shR - excDcInR_ + dcCoeff_ * excDcOutR_; excDcInR_ = shR; excDcOutR_ = FlushDenorm(dcR);
            tmpL_[i] += dcL * wet;
            tmpR_[i] += dcR * wet;
        }
    }

    // H. Analog Vinyl / Tape Lo-Fi (#12)
    if (!inputIsSilent && cfg.lofiEnabled) {
        const float wf = cfg.lofiWowFlutter * 0.01f;
        const float cr = cfg.lofiCrackle * 0.01f;
        const float wm = cfg.lofiWarmth * 0.01f;
        const double wowStep = 0.55 / sampleRate_;
        const double flutStep = 6.2 / sampleRate_;
        const float lpCut = 14000.0f - wm * 9500.0f;
        const float lpA = static_cast<float>(1.0 - std::exp(-2.0 * kPiD * lpCut / sampleRate_));
        for (uint32_t i = 0; i < frames; ++i) {
            lofiBufL_[lofiWrite_] = tmpL_[i];
            lofiBufR_[lofiWrite_] = tmpR_[i];
            float mod = wf * (24.0f * std::sin(static_cast<float>(lofiWowPhase_ * 2.0 * kPiD))
                            + 5.5f * std::sin(static_cast<float>(lofiFlutPhase_ * 2.0 * kPiD)));
            double d = 48.0 + static_cast<double>(mod);
            double pos = static_cast<double>(lofiWrite_) - d;
            while (pos < 0.0) pos += kLofiBufSize;
            uint32_t i0 = static_cast<uint32_t>(pos) & kLofiMask;
            uint32_t i1 = (i0 + 1) & kLofiMask;
            float frac = static_cast<float>(pos - std::floor(pos));
            float sL = lofiBufL_[i0] + frac * (lofiBufL_[i1] - lofiBufL_[i0]);
            float sR = lofiBufR_[i0] + frac * (lofiBufR_[i1] - lofiBufR_[i0]);
            lofiWrite_ = (lofiWrite_ + 1) & kLofiMask;
            lofiWowPhase_ += wowStep; if (lofiWowPhase_ >= 1.0) lofiWowPhase_ -= 1.0;
            lofiFlutPhase_ += flutStep; if (lofiFlutPhase_ >= 1.0) lofiFlutPhase_ -= 1.0;

            lofiLpL_ += lpA * (sL - lofiLpL_);
            lofiLpR_ += lpA * (sR - lofiLpR_);
            float sat = 1.0f + wm * 1.1f;
            sL = std::tanh(lofiLpL_ * sat) / std::tanh(sat);
            sR = std::tanh(lofiLpR_ * sat) / std::tanh(sat);

            if (cr > 0.01f) {
                float r1 = FastRand(rngState_);
                float r2 = FastRand(rngState_);
                float popL = (std::fabs(r1) > (0.9994f - 0.0012f * cr)) ? (r1 * 0.22f * cr) : 0.0f;
                float popR = (std::fabs(r2) > (0.9994f - 0.0012f * cr)) ? (r2 * 0.22f * cr) : 0.0f;
                lofiPopL_ = lofiPopL_ * 0.72f + popL;
                lofiPopR_ = lofiPopR_ * 0.72f + popR;
                sL += lofiPopL_ + r1 * 0.004f * cr;
                sR += lofiPopR_ + r2 * 0.004f * cr;
            }
            tmpL_[i] = sL; tmpR_[i] = sR;
        }
    }

    // 3. Tube Warmth
    if (cfg.tubeEnabled && cfg.tubeDriveDb > 0.01f && !inputIsSilent) {
        float drive = std::pow(10.0f, cfg.tubeDriveDb / 20.0f);
        float norm = 1.0f / std::tanh(drive);
        float bias = 0.06f * (cfg.tubeDriveDb / 12.0f);
        for (uint32_t i = 0; i < frames; ++i) {
            float sL = std::tanh((tmpL_[i] + bias) * drive) * norm;
            float sR = std::tanh((tmpR_[i] + bias) * drive) * norm;
            float yL = sL - tubeDcInL_ + dcCoeff_ * tubeDcOutL_; tubeDcInL_ = sL; tubeDcOutL_ = FlushDenorm(yL);
            float yR = sR - tubeDcInR_ + dcCoeff_ * tubeDcOutR_; tubeDcInR_ = sR; tubeDcOutR_ = FlushDenorm(yR);
            tmpL_[i] = yL; tmpR_[i] = yR;
        }
    }

    // 4. Stereo Widener
    if (cfg.wideEnabled && !inputIsSilent) {
        double sideScale = std::max(0.0, static_cast<double>(cfg.wideLevel)) / 50.0;
        double extra = sideScale - 1.0;
        for (uint32_t i = 0; i < frames; ++i) {
            double mid = 0.5 * (tmpL_[i] + tmpR_[i]);
            double side = 0.5 * (tmpL_[i] - tmpR_[i]);
            double highs = wideHighs_.Tick(side);
            side = (extra > 0.0) ? (side + extra * highs) : (side * sideScale);
            tmpL_[i] = static_cast<float>(mid + side);
            tmpR_[i] = static_cast<float>(mid - side);
        }
    }

    // 5. Spatial Audio
    if (cfg.spatialEnabled && !inputIsSilent) {
        const float width = 0.90f + cfg.spatialWidth * 0.0050f;
        const float depth = cfg.spatialDepth * 0.0018f;
        const float focus = 0.96f + cfg.spatialVocalFocus * 0.0014f;
        const float allpassAmount = 0.06f + depth * 0.28f;
        for (uint32_t i = 0; i < frames; ++i) {
            const float mid = (tmpL_[i] + tmpR_[i]) * 0.5f;
            const float side = (tmpL_[i] - tmpR_[i]) * 0.5f;
            spatialSideLow_ = FlushDenorm(spatialSideLow_ + spatialLpCoeff_ * (side - spatialSideLow_));
            const float sideHigh = side - spatialSideLow_;
            const float decorr = FlushDenorm(-allpassAmount * sideHigh + spatialApIn_ + allpassAmount * spatialApOut_);
            spatialApIn_ = sideHigh; spatialApOut_ = decorr;
            const float shapedSide = spatialSideLow_ * 0.96f + sideHigh * width + (decorr - sideHigh) * depth;
            const float centered = mid * focus;
            tmpL_[i] = centered + shapedSide;
            tmpR_[i] = centered - shapedSide;
        }
    }

    // 6. BS2B Crossfeed
    if (cfg.crossfeedEnabled && !inputIsSilent) {
        for (uint32_t i = 0; i < frames; ++i) { tmpInterleaved_[2 * i] = tmpL_[i]; tmpInterleaved_[2 * i + 1] = tmpR_[i]; }
        bs2b_cross_feed_f(&bs2b_, tmpInterleaved_.data(), static_cast<int>(frames));
        for (uint32_t i = 0; i < frames; ++i) { tmpL_[i] = tmpInterleaved_[2 * i]; tmpR_[i] = tmpInterleaved_[2 * i + 1]; }
    }

    // I. AutoMix DJ Filter (#4: combines manual djFilter + lock-free transient AutoMix sweep!)
    float amFilter = 0.0f, amGain = 1.0f;
    GetAutoMixTransient(amFilter, amGain);
    float effDjFilter = std::max(-1.0f, std::min(1.0f, cfg.djFilter + amFilter));
    if (std::fabs(effDjFilter - appliedDjFilter_) > 0.008f) {
        appliedDjFilter_ = effDjFilter;
        if (effDjFilter < -0.02f) {
            double fc = 18000.0 * std::pow(220.0 / 18000.0, static_cast<double>(-effDjFilter));
            Biquad f = Biquad::LowPass(sampleRate_, fc, 0.95);
            f.z1 = djFiltL_.z1; f.z2 = djFiltL_.z2; djFiltL_ = f;
            f.z1 = djFiltR_.z1; f.z2 = djFiltR_.z2; djFiltR_ = f;
        } else if (effDjFilter > 0.02f) {
            double fc = 25.0 * std::pow(3400.0 / 25.0, static_cast<double>(effDjFilter));
            Biquad f = Biquad::HighPass(sampleRate_, fc, 0.95);
            f.z1 = djFiltL_.z1; f.z2 = djFiltL_.z2; djFiltL_ = f;
            f.z1 = djFiltR_.z1; f.z2 = djFiltR_.z2; djFiltR_ = f;
        }
    }
    if (!inputIsSilent && std::fabs(effDjFilter) > 0.02f) {
        for (uint32_t i = 0; i < frames; ++i) {
            tmpL_[i] = static_cast<float>(djFiltL_.Tick(tmpL_[i]));
            tmpR_[i] = static_cast<float>(djFiltR_.Tick(tmpR_[i]));
        }
    }

    // 7. Stereo HRIR Convolver
    if (cfg.convolverEnabled && convolver_.IsLoaded() && !inputIsSilent) {
        convolver_.Process(tmpL_.data(), tmpR_.data(), frames, cfg.convolverMix * 0.01f);
    }

    // 8. 8-Channel Hadamard FDN Reverb
    ReverbConfig revCfg;
    revCfg.enabled = cfg.reverbEnabled; revCfg.preset = cfg.reverbPreset;
    revCfg.amount = cfg.reverbAmount; revCfg.decayScale = cfg.reverbDecayScale;
    revCfg.damping = cfg.reverbDamping; revCfg.width = cfg.reverbWidth;
    revCfg.generation = cfg.generation;

    for (uint32_t i = 0; i < frames; ++i) { tmpInterleaved_[2 * i] = tmpL_[i]; tmpInterleaved_[2 * i + 1] = tmpR_[i]; }
    bool tailAlive = reverb_.ProcessStereoInterleaved(tmpInterleaved_.data(), frames, 2, revCfg, inputIsSilent);

    for (uint32_t i = 0; i < frames; ++i) { tmpL_[i] = tmpInterleaved_[2 * i]; tmpR_[i] = tmpInterleaved_[2 * i + 1]; }

    // J. 3-Band Multiband Broadcast Compressor (#22)
    if (!inputIsSilent && cfg.multibandEnabled && cfg.multibandDrive > 0.5f) {
        const float drv = cfg.multibandDrive * 0.01f;
        const float thresh = 0.26f - 0.12f * drv;
        const float ratio = 1.0f + drv * 3.0f;
        const float makeup = 1.0f + drv * 0.42f;
        for (uint32_t i = 0; i < frames; ++i) {
            float loL = static_cast<float>(mbLowL_.Tick(tmpL_[i]));
            float loR = static_cast<float>(mbLowR_.Tick(tmpR_[i]));
            float hiL = static_cast<float>(mbHighL_.Tick(tmpL_[i]));
            float hiR = static_cast<float>(mbHighR_.Tick(tmpR_[i]));
            float mdL = tmpL_[i] - loL - hiL;
            float mdR = tmpR_[i] - loR - hiR;

            auto compBand = [&](float aL, float aR, float& env) -> float {
                float p = std::max(std::fabs(aL), std::fabs(aR));
                env = (p > env) ? (env * 0.94f + p * 0.06f) : (env * 0.9992f + p * 0.0008f);
                if (env <= thresh) return makeup;
                float over = env / thresh;
                return makeup * std::pow(over, (1.0f / ratio) - 1.0f);
            };
            float gLo = compBand(loL, loR, mbEnvLow_);
            float gMd = compBand(mdL, mdR, mbEnvMid_);
            float gHi = compBand(hiL, hiR, mbEnvHigh_);
            tmpL_[i] = loL * gLo + mdL * gMd + hiL * gHi;
            tmpR_[i] = loR * gLo + mdR * gMd + hiR * gHi;
        }
    }

    // K. Late-Night Dynamics Compressor (#3)
    if (!inputIsSilent && cfg.nightModeEnabled && cfg.nightModeAmount > 0.5f) {
        const float amt = cfg.nightModeAmount * 0.01f;
        const float targetRms = 0.16f;
        for (uint32_t i = 0; i < frames; ++i) {
            float p = std::max(std::fabs(tmpL_[i]), std::fabs(tmpR_[i]));
            nightEnv_ = (p > nightEnv_) ? (nightEnv_ * 0.985f + p * 0.015f) : (nightEnv_ * 0.9997f + p * 0.0003f);
            float desired = (nightEnv_ > 0.004f) ? (targetRms / nightEnv_) : 1.0f;
            desired = std::max(0.35f, std::min(2.6f, desired));
            float g = 1.0f + amt * (desired - 1.0f);
            tmpL_[i] *= g;
            tmpR_[i] *= g;
        }
    }

    // L. 8D Audio + Smart ReplayGain (#25) + Auto-Ducking (#10) + Smooth Play Fade (#29) + Balance + Output Gain
    const bool panActive = cfg.pan8DEnabled || std::fabs(pan8DCurrent_) >= 0.0005f;
    const double phaseStep = (cfg.pan8DEnabled ? static_cast<double>(cfg.pan8DSpeedHz) : 0.0) / sampleRate_;
    const float baseGain = std::pow(10.0f, (cfg.outputGainDb + cfg.trackGainDb) / 20.0f);
    const float balTarget = cfg.balance;
    const float extDuck = cfg.duckEnabled ? GetExternalDuckGain() : 1.0f;
    const float fadeStep = 1.0f / std::max(1.0f, static_cast<float>(sampleRate_ * (cfg.smoothFadeMs * 0.001f)));
    if (cfg.smoothFadeEnabled && prevSilent_ && !inputIsSilent) {
        fadeRampCur_ = 0.0f;
    }
    prevSilent_ = inputIsSilent;

    for (uint32_t i = 0; i < frames; ++i) {
        float l = tmpL_[i];
        float r = tmpR_[i];

        if (panActive) {
            float targetPan = cfg.pan8DEnabled ? Evaluate8DWave(pan8DPhase_, cfg.pan8DDepth * 0.01f, cfg.pan8DPattern) : 0.0f;
            pan8DCurrent_ += (targetPan - pan8DCurrent_) * 0.008f;
            ApplyStereoPan(l, r, pan8DCurrent_);
            pan8DPhase_ += phaseStep;
            if (pan8DPhase_ >= 1.0) pan8DPhase_ -= std::floor(pan8DPhase_);
        }

        if (cfg.smartGainEnabled && !inputIsSilent) {
            float sq = 0.5f * (l * l + r * r);
            if (sq > 1e-6f) smartLufsSq_ = smartLufsSq_ * 0.99995f + sq * 0.00005f;
            float curLufs = -0.691f + 10.0f * std::log10(smartLufsSq_ + 1e-8f);
            float diffDb = std::max(-9.0f, std::min(9.0f, cfg.smartGainTargetLufs - curLufs));
            float smartTarget = std::pow(10.0f, diffDb / 20.0f);
            smartGainCur_ += (smartTarget - smartGainCur_) * 0.0002f;
        } else {
            smartGainCur_ += (1.0f - smartGainCur_) * 0.001f;
        }

        duckGainCur_ += (extDuck - duckGainCur_) * 0.0012f;
        automixGainCur_ += (amGain - automixGainCur_) * 0.0018f;
        if (cfg.smoothFadeEnabled && !inputIsSilent) {
            fadeRampCur_ = std::min(1.0f, fadeRampCur_ + fadeStep);
        } else if (!cfg.smoothFadeEnabled) {
            fadeRampCur_ = 1.0f;
        }

        balanceCurrent_ += (balTarget - balanceCurrent_) * 0.005f;
        gainCurrent_    += (baseGain - gainCurrent_) * 0.005f;

        float lBal = (balanceCurrent_ > 0.0f) ? (1.0f - balanceCurrent_) : 1.0f;
        float rBal = (balanceCurrent_ < 0.0f) ? (1.0f + balanceCurrent_) : 1.0f;
        float totalG = gainCurrent_ * smartGainCur_ * duckGainCur_ * automixGainCur_ * fadeRampCur_;
        tmpL_[i] = l * lBal * totalG;
        tmpR_[i] = r * rBal * totalG;
    }

    // M. Native WASAPI Procedural Ambient Sounds Mixer (FIXED - mixed cleanly after music DSP!)
    MixNativeAmbient(tmpL_.data(), tmpR_.data(), frames, cfg);

    // N. Peak Limiter (-0.3 dBFS) & Writeback
    bool fault = false;
    for (uint32_t i = 0; i < frames; ++i) {
        float l = tmpL_[i];
        float r = tmpR_[i];
        float peak = std::max(std::fabs(l), std::fabs(r));
        float limTarget = (peak > 0.966f) ? (0.966f / peak) : 1.0f;
        limiterEnv_ = (limTarget < limiterEnv_) ? limTarget : (limTarget + (limiterEnv_ - limTarget) * limiterRelease_);
        l *= limiterEnv_;
        r *= limiterEnv_;

        if (!std::isfinite(l) || !std::isfinite(r)) { fault = true; l = 0.0f; r = 0.0f; }
        float* fp = interleaved + static_cast<size_t>(i) * strideChannels;
        fp[0] = l;
        if (stereo) fp[1] = r;
    }

    if (fault) { Reset(); return false; }

    bool outAlive = tailAlive || ambientActive_;
    if (!inputIsSilent || outAlive) {
        PublishSpectrumSamples(interleaved, frames, strideChannels, static_cast<uint32_t>(sampleRate_));
    }
    return outAlive;
}

} // namespace taurus
