#include "audio_dsp.h"
#include "log_util.h"

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#else
#include <chrono>
#include <fstream>
#endif

#if defined(_M_X64) || defined(__x86_64__) || defined(_M_IX86) || defined(__i386__)
#define TAURUS_X86_SSE2 1
#include <emmintrin.h>
#include <xmmintrin.h>
#else
#define TAURUS_X86_SSE2 0
#endif

#include <algorithm>
#include <cmath>
#include <cstring>
#include <mutex>

namespace taurus {

namespace {

constexpr double kPiD = 3.14159265358979323846;
constexpr float kPiF = 3.14159265358979323846f;
constexpr float kTwoPiF = 6.28318530717958647692f;
constexpr float kSqrt1_2F = 0.70710678118654752440f;

// RAII MXCSR FTZ (Flush-To-Zero) + DAZ (Denormals-Are-Zero) guard: eliminates x86 denormal stalls in all IIRs.
struct ScopedDenormalFlush {
#if TAURUS_X86_SSE2
    unsigned int prevCsr;
    ScopedDenormalFlush() {
        prevCsr = _mm_getcsr();
        _mm_setcsr(prevCsr | 0x8040u); // FTZ (bit 15) + DAZ (bit 6)
    }
    ~ScopedDenormalFlush() {
        _mm_setcsr(prevCsr);
    }
#else
    ScopedDenormalFlush() = default;
    ~ScopedDenormalFlush() = default;
#endif
};

inline uint64_t MonotonicMillis() {
#ifdef _WIN32
    return GetTickCount64();
#else
    using namespace std::chrono;
    return static_cast<uint64_t>(duration_cast<milliseconds>(steady_clock::now().time_since_epoch()).count());
#endif
}

std::wstring Utf8ToWideLocal(const std::string& s) {
    if (s.empty()) return {};
#ifdef _WIN32
    int n = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, nullptr, 0);
    if (n <= 1) return {};
    std::wstring w(static_cast<size_t>(n - 1), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, w.data(), n);
    return w;
#else
    return std::wstring(s.begin(), s.end());
#endif
}

// Fast rational Padé approximation of tanh(x), accurate to <0.001 on [-3, 3] and vectorizable (~8x faster than std::tanh)
inline float FastTanh(float x) {
    if (x < -3.0f) return -1.0f;
    if (x > 3.0f) return 1.0f;
    float x2 = x * x;
    return x * (27.0f + x2) / (27.0f + 9.0f * x2);
}

// --- Precomputed Split-Array Radix-2 FFT Plan (0 sin/cos per FFT, double-precision twiddles, SoA layout) ---
template <uint32_t N>
struct FftPlan {
    uint32_t bitrev[N]{};
    // Flat stage twiddles: stage s (half = 1<<s) starts at offset (half - 1)
    float twRe[N]{};
    float twIm[N]{};

    FftPlan() {
        uint32_t j = 0;
        for (uint32_t i = 0; i < N; ++i) {
            bitrev[i] = j;
            uint32_t bit = N >> 1;
            for (; j & bit; bit >>= 1) j ^= bit;
            j ^= bit;
        }
        for (uint32_t len = 2; len <= N; len <<= 1) {
            uint32_t half = len >> 1;
            uint32_t base = half - 1;
            double step = -2.0 * kPiD / static_cast<double>(len);
            for (uint32_t k = 0; k < half; ++k) {
                double ang = step * static_cast<double>(k);
                twRe[base + k] = static_cast<float>(std::cos(ang));
                twIm[base + k] = static_cast<float>(std::sin(ang));
            }
        }
    }

    void Run(float* re, float* im, bool inverse) const {
        for (uint32_t i = 1; i < N; ++i) {
            uint32_t j = bitrev[i];
            if (i < j) {
                std::swap(re[i], re[j]);
                std::swap(im[i], im[j]);
            }
        }
        const float imSign = inverse ? -1.0f : 1.0f;
        for (uint32_t len = 2; len <= N; len <<= 1) {
            uint32_t half = len >> 1;
            const float* wr = twRe + (half - 1);
            const float* wi = twIm + (half - 1);
            for (uint32_t i = 0; i < N; i += len) {
                float* r0 = re + i;
                float* i0 = im + i;
                float* r1 = r0 + half;
                float* i1 = i0 + half;
                for (uint32_t k = 0; k < half; ++k) {
                    float tr = wr[k];
                    float ti = wi[k] * imSign;
                    float vr = r1[k] * tr - i1[k] * ti;
                    float vi = r1[k] * ti + i1[k] * tr;
                    float ur = r0[k];
                    float ui = i0[k];
                    r0[k] = ur + vr;
                    i0[k] = ui + vi;
                    r1[k] = ur - vr;
                    i1[k] = ui - vi;
                }
            }
        }
        if (inverse) {
            constexpr float invN = 1.0f / static_cast<float>(N);
            for (uint32_t i = 0; i < N; ++i) {
                re[i] *= invN;
                im[i] *= invN;
            }
        }
    }
};

const FftPlan<512>& GetFft512()   { static const FftPlan<512> p;  return p; }
const FftPlan<1024>& GetFft1024() { static const FftPlan<1024> p; return p; }
const FftPlan<4096>& GetFft4096() { static const FftPlan<4096> p; return p; }

// Unpack two real signals' half-spectra from one complex FFT of z = L + j*R
template <uint32_t N>
inline void UnpackStereoRealSpectrum(const float* zRe, const float* zIm,
                                     float* lRe, float* lIm, float* rRe, float* rIm) {
    constexpr uint32_t half = N / 2;
    lRe[0] = zRe[0]; lIm[0] = 0.0f;
    rRe[0] = zIm[0]; rIm[0] = 0.0f;
    lRe[half] = zRe[half]; lIm[half] = 0.0f;
    rRe[half] = zIm[half]; rIm[half] = 0.0f;
    for (uint32_t k = 1; k < half; ++k) {
        uint32_t m = N - k;
        float ar = zRe[k], ai = zIm[k];
        float br = zRe[m], bi = zIm[m];
        lRe[k] = 0.5f * (ar + br);
        lIm[k] = 0.5f * (ai - bi);
        rRe[k] = 0.5f * (ai + bi);
        rIm[k] = 0.5f * (br - ar);
    }
}

// Pack two Hermitian half-spectra L, R into Z = L + j*R for a single inverse FFT (re=outL, im=outR)
template <uint32_t N>
inline void PackStereoRealSpectrum(const float* lRe, const float* lIm,
                                   const float* rRe, const float* rIm,
                                   float* zRe, float* zIm) {
    constexpr uint32_t half = N / 2;
    zRe[0] = lRe[0]; zIm[0] = rRe[0];
    zRe[half] = lRe[half]; zIm[half] = rRe[half];
    for (uint32_t k = 1; k < half; ++k) {
        uint32_t m = N - k;
        float lr = lRe[k], li = lIm[k];
        float rr = rRe[k], ri = rIm[k];
        zRe[k] = lr - ri;
        zIm[k] = li + rr;
        zRe[m] = lr + ri;
        zIm[m] = rr - li;
    }
}

// --- Lock-free spectrum, oscilloscope, Lissajous, VU, LUFS, DR, Chromagram, BPM, and silence telemetry ---
// 8192-sample ring (2x chromagram FFT size) eliminates reader/writer overlap tearing!
constexpr uint32_t kSpecRingSize = 8192;
constexpr uint32_t kSpecRingMask = kSpecRingSize - 1;
constexpr uint32_t kChromaFftSize = 4096;
float g_specRingL[kSpecRingSize]{};
float g_specRingR[kSpecRingSize]{};
std::atomic<uint32_t> g_specWrite{0};
std::atomic<uint32_t> g_specRate{48000};
std::atomic<uint64_t> g_specLastTick{0};
std::atomic<uint32_t> g_duckGainBits{0x3F800000u};     // 1.0f
std::atomic<uint32_t> g_automixFilterBits{0u};         // 0.0f
std::atomic<uint32_t> g_automixGainBits{0x3F800000u};  // 1.0f
std::atomic<uint32_t> g_automixBassBits{0u};           // 0.0f
std::atomic<uint32_t> g_headYawBits{0u};               // 0.0f deg
std::atomic<uint32_t> g_headPitchBits{0u};             // 0.0f deg
std::atomic<bool> g_losslessPlayingFlag{false};

// Integrated loudness accumulator (single-writer protected via atomic try-lock to avoid multi-stream race)
std::atomic<bool> g_specPublishBusy{false};
std::atomic<uint32_t> g_intLufsBits{0xC28C0000u}; // -70.0f
double g_intLufsSumSq = 0.0;
uint64_t g_intLufsCount = 0;
uint32_t g_intLufsLogDiv = 0;
std::atomic<bool> g_intLufsResetReq{false};

// BPM onset energy ring (100 Hz hop = 10 ms per bin, 256 bins = 2.56 s)
constexpr uint32_t kBpmRingSize = 256;
constexpr uint32_t kBpmRingMask = kBpmRingSize - 1;
float g_bpmFlux[kBpmRingSize]{};
std::atomic<uint32_t> g_bpmWrite{0};
float g_bpmLpState = 0.0f;
float g_bpmEnergyAcc = 0.0f;
uint32_t g_bpmSampleAcc = 0;
float g_bpmPrevEnergy = 0.0f;
uint32_t g_bpmCachedRate = 0;
float g_bpmCachedAlpha = 0.023f;

// Silence timer telemetry
std::atomic<uint32_t> g_silenceSecBits{0};
float g_silenceAccSec = 0.0f;

// Shared pre-decoded IR cache (allows preloading off the audio thread & sharing across stream slots)
std::mutex g_irCacheMutex;
std::shared_ptr<const PreparedIr> g_cachedIr;
std::string g_cachedIrFailedKey;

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

// 4-point Catmull-Rom cubic interpolation for 4x oversampled True Peak estimation
inline float CubicInterp(float y0, float y1, float y2, float y3, float t) {
    float a0 = -0.5f * y0 + 1.5f * y1 - 1.5f * y2 + 0.5f * y3;
    float a1 = y0 - 2.5f * y1 + 2.0f * y2 - 0.5f * y3;
    float a2 = -0.5f * y0 + 0.5f * y2;
    float a3 = y1;
    return ((a0 * t + a1) * t + a2) * t + a3;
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
    std::vector<uint8_t> raw;
#ifdef _WIN32
    HANDLE h = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr,
                           OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return false;
    LARGE_INTEGER fsz{};
    if (!GetFileSizeEx(h, &fsz) || fsz.QuadPart < 44 || fsz.QuadPart > 4 * 1024 * 1024) {
        CloseHandle(h);
        return false;
    }
    raw.resize(static_cast<size_t>(fsz.QuadPart));
    DWORD read = 0;
    BOOL ok = ReadFile(h, raw.data(), static_cast<DWORD>(raw.size()), &read, nullptr);
    CloseHandle(h);
    if (!ok || read != raw.size()) return false;
#else
    std::string p8(path.begin(), path.end());
    std::ifstream fin(p8, std::ios::binary | std::ios::ate);
    if (!fin) return false;
    std::streamsize fsz = fin.tellg();
    if (fsz < 44 || fsz > 4 * 1024 * 1024) return false;
    fin.seekg(0, std::ios::beg);
    raw.resize(static_cast<size_t>(fsz));
    if (!fin.read(reinterpret_cast<char*>(raw.data()), fsz)) return false;
#endif
    if (std::memcmp(raw.data(), "RIFF", 4) != 0 || std::memcmp(raw.data() + 8, "WAVE", 4) != 0) return false;

    uint16_t fmtTag = 0, channels = 0, bits = 0;
    uint32_t sampleRate = 0;
    const uint8_t* dataPtr = nullptr;
    uint32_t dataBytes = 0;

    size_t pos = 12;
    while (pos + 8 <= raw.size()) {
        uint32_t chunkSz = 0;
        std::memcpy(&chunkSz, raw.data() + pos + 4, 4);
        if (chunkSz > raw.size() - (pos + 8)) break;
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
        size_t adv = 8 + static_cast<size_t>(chunkSz) + (chunkSz & 1u);
        if (adv == 0 || pos + adv <= pos) break;
        pos += adv;
    }

    if (!dataPtr || dataBytes == 0 || channels < 1 || channels > 8 || sampleRate < 8000 || sampleRate > 384000) return false;
    bool validFmt = (fmtTag == 3 && bits == 32) || (fmtTag == 1 && (bits == 16 || bits == 24 || bits == 32));
    if (!validFmt) return false;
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

std::shared_ptr<PreparedIr> BuildPreparedIr(const std::wstring& path, const std::string& name, double targetSampleRate) {
    std::vector<float> rawL, rawR;
    uint32_t srcRate = 0;
    if (!ReadWavStereo(path, rawL, rawR, srcRate) || rawL.empty()) return nullptr;

    constexpr uint32_t kBlock = PreparedIr::kBlock;
    constexpr uint32_t kFft = PreparedIr::kFft;
    constexpr uint32_t kBins = PreparedIr::kBins;
    constexpr uint32_t kMaxParts = PreparedIr::kMaxPartitions;

    std::vector<float> resL, resR;
    size_t maxLen = static_cast<size_t>(kBlock) * kMaxParts;
    if (std::fabs(static_cast<double>(srcRate) - targetSampleRate) > 1.0) {
        double ratio = targetSampleRate / static_cast<double>(srcRate);
        size_t newLen = std::min(maxLen, std::max<size_t>(1, static_cast<size_t>(std::llround(rawL.size() * ratio))));
        resL.resize(newLen);
        resR.resize(newLen);
        const size_t lastSrc = rawL.size() - 1;
        for (size_t i = 0; i < newLen; ++i) {
            double srcPos = static_cast<double>(i) / ratio;
            size_t i0 = std::min(static_cast<size_t>(srcPos), lastSrc);
            double frac = std::max(0.0, std::min(1.0, srcPos - static_cast<double>(i0)));
            size_t i1 = std::min(i0 + 1, lastSrc);
            resL[i] = static_cast<float>(rawL[i0] + frac * (rawL[i1] - rawL[i0]));
            resR[i] = static_cast<float>(rawR[i0] + frac * (rawR[i1] - rawR[i0]));
        }
    } else {
        if (rawL.size() > maxLen) { rawL.resize(maxLen); rawR.resize(maxLen); }
        resL = std::move(rawL);
        resR = std::move(rawR);
    }

    double energyL = 0.0, energyR = 0.0;
    for (size_t i = 0; i < resL.size(); ++i) {
        energyL += static_cast<double>(resL[i]) * resL[i];
        energyR += static_cast<double>(resR[i]) * resR[i];
    }
    double normE = std::sqrt(std::max(1e-9, 0.5 * (energyL + energyR)));
    float gain = std::min(4.0f, (normE > 1e-4) ? static_cast<float>(0.85 / normE) : 1.0f);

    uint32_t parts = std::max<uint32_t>(1, std::min<uint32_t>(
        static_cast<uint32_t>((resL.size() + kBlock - 1) / kBlock), kMaxParts));

    auto ir = std::make_shared<PreparedIr>();
    ir->name = name;
    ir->sampleRate = targetSampleRate;
    ir->numPartitions = parts;
    const size_t totalBins = static_cast<size_t>(parts) * kBins;
    ir->irLRe.assign(totalBins, 0.0f);
    ir->irLIm.assign(totalBins, 0.0f);
    ir->irRRe.assign(totalBins, 0.0f);
    ir->irRIm.assign(totalBins, 0.0f);

    const auto& fft = GetFft1024();
    alignas(16) float zRe[kFft], zIm[kFft];
    for (uint32_t p = 0; p < parts; ++p) {
        std::memset(zRe, 0, sizeof(zRe));
        std::memset(zIm, 0, sizeof(zIm));
        for (uint32_t i = 0; i < kBlock; ++i) {
            size_t idx = static_cast<size_t>(p) * kBlock + i;
            if (idx < resL.size()) {
                zRe[i] = resL[idx] * gain;
                zIm[i] = resR[idx] * gain;
            }
        }
        fft.Run(zRe, zIm, false);
        size_t off = static_cast<size_t>(p) * kBins;
        UnpackStereoRealSpectrum<kFft>(zRe, zIm,
                                       ir->irLRe.data() + off, ir->irLIm.data() + off,
                                       ir->irRRe.data() + off, ir->irRIm.data() + off);
    }
    return ir;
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

    int bestLag = 0;
    double bestScore = 0.0;
    for (int lag = 34; lag <= 92; ++lag) {
        double corr = 0.0;
        for (int i = lag; i < static_cast<int>(kBpmRingSize); ++i) {
            corr += static_cast<double>(flux[i]) * flux[i - lag];
        }
        double bpm = 6000.0 / static_cast<double>(lag);
        double prior = 1.0 - 0.18 * std::fabs(bpm - 118.0) / 60.0;
        double weighted = corr * std::max(0.6, prior);
        if (weighted > bestScore) { bestScore = weighted; bestLag = lag; }
    }
    if (bestLag <= 0 || bestScore < 1e-7) return 0.0f;
    return static_cast<float>(std::round(6000.0 / static_cast<double>(bestLag)));
}

// Cached Hann windows & bin tables for ComputeLiveSpectrum (zero trig/pow/log2/heap alloc per poll!)
struct SpectrumTables {
    alignas(16) float hann512[kSpectrumFftSize]{};
    alignas(16) float hann4096[kChromaFftSize]{};
    uint32_t cachedRate = 0;
    uint32_t bandK0[kSpectrumBins]{};
    uint32_t bandK1[kSpectrumBins]{};
    float bandTilt[kSpectrumBins]{};
    int8_t chromaPc[kChromaFftSize / 2]{}; // -1 = outside [65..2200 Hz], else 0..11

    SpectrumTables() {
        for (uint32_t i = 0; i < kSpectrumFftSize; ++i) {
            hann512[i] = 0.5f * (1.0f - std::cos(kTwoPiF * static_cast<float>(i) / static_cast<float>(kSpectrumFftSize - 1)));
        }
        for (uint32_t i = 0; i < kChromaFftSize; ++i) {
            hann4096[i] = 0.5f * (1.0f - std::cos(kTwoPiF * static_cast<float>(i) / static_cast<float>(kChromaFftSize - 1)));
        }
        for (uint32_t b = 0; b < kSpectrumBins; ++b) {
            bandTilt[b] = 1.0f + 0.045f * static_cast<float>(b);
        }
        EnsureRate(48000);
    }

    void EnsureRate(uint32_t rate) {
        if (rate == 0) rate = 48000;
        if (rate == cachedRate) return;
        cachedRate = rate;
        double sr = static_cast<double>(rate);
        double binHz = sr / static_cast<double>(kSpectrumFftSize);
        constexpr double fMin = 35.0;
        double fMax = std::min(16000.0, sr * 0.45);
        double ratio = std::pow(fMax / fMin, 1.0 / static_cast<double>(kSpectrumBins));
        for (uint32_t b = 0; b < kSpectrumBins; ++b) {
            double f0 = fMin * std::pow(ratio, static_cast<double>(b));
            double f1 = f0 * ratio;
            uint32_t k0 = std::max<uint32_t>(1, static_cast<uint32_t>(std::floor(f0 / binHz)));
            uint32_t k1 = std::min<uint32_t>(kSpectrumFftSize / 2 - 1, std::max(k0, static_cast<uint32_t>(std::ceil(f1 / binHz))));
            bandK0[b] = k0;
            bandK1[b] = k1;
        }
        double cBinHz = sr / static_cast<double>(kChromaFftSize);
        for (uint32_t k = 0; k < kChromaFftSize / 2; ++k) {
            double hz = static_cast<double>(k) * cBinHz;
            if (k == 0 || hz < 65.0 || hz > 2200.0) {
                chromaPc[k] = -1;
            } else {
                double midi = 69.0 + 12.0 * std::log2(hz / 440.0);
                chromaPc[k] = static_cast<int8_t>((static_cast<int>(std::llround(midi)) % 12 + 12) % 12);
            }
        }
    }
};

// Fast 256-entry power curve LUTs for STFT vocal/stem masking (eliminates 514 std::pow/hop)
struct StftPowLuts {
    float p125[257]{};
    float p160[257]{};
    float p220[257]{};
    StftPowLuts() {
        for (int i = 0; i <= 256; ++i) {
            float x = static_cast<float>(i) * (1.0f / 256.0f);
            p125[i] = std::pow(x, 1.25f);
            p160[i] = std::pow(x, 1.60f);
            p220[i] = std::pow(x, 2.20f);
        }
    }
    static inline float Lookup(const float* tbl, float x) {
        if (x <= 0.0f) return 0.0f;
        if (x >= 1.0f) return 1.0f;
        float pos = x * 256.0f;
        int idx = static_cast<int>(pos);
        float frac = pos - static_cast<float>(idx);
        return tbl[idx] + frac * (tbl[idx + 1] - tbl[idx]);
    }
};

const StftPowLuts& GetStftLuts() { static const StftPowLuts l; return l; }

} // namespace

void ResetIntegratedLoudness() {
    g_intLufsResetReq.store(true, std::memory_order_release);
}

void SetLosslessPlayingForDsp(bool playing) {
    g_losslessPlayingFlag.store(playing, std::memory_order_release);
}

bool IsLosslessPlayingForDsp() {
    return g_losslessPlayingFlag.load(std::memory_order_acquire);
}

void PreloadConvolverIr(const std::string& filename, double sampleRate) {
    if (filename.empty()) {
        std::lock_guard<std::mutex> lk(g_irCacheMutex);
        g_cachedIr.reset();
        g_cachedIrFailedKey.clear();
        return;
    }
    if (!std::isfinite(sampleRate) || sampleRate < 8000.0 || sampleRate > 384000.0) sampleRate = 48000.0;
    {
        std::lock_guard<std::mutex> lk(g_irCacheMutex);
        if (g_cachedIr && g_cachedIr->name == filename && std::fabs(g_cachedIr->sampleRate - sampleRate) < 1.0) {
            return;
        }
    }
    std::wstring wname = Utf8ToWideLocal(filename);
#ifdef _WIN32
    std::wstring irPath = GetIrDirectory() + L"\\" + wname;
#else
    std::wstring irPath = GetIrDirectory() + L"/" + wname;
#endif
    auto built = BuildPreparedIr(irPath, filename, sampleRate);
    std::lock_guard<std::mutex> lk(g_irCacheMutex);
    if (built) {
        g_cachedIr = std::move(built);
        g_cachedIrFailedKey.clear();
    } else {
        g_cachedIrFailedKey = filename;
    }
}

void SetExternalDuckGain(float linearGain) {
    if (!std::isfinite(linearGain)) linearGain = 1.0f;
    linearGain = std::max(0.05f, std::min(1.0f, linearGain));
    g_duckGainBits.store(FloatToBits(linearGain), std::memory_order_release);
}

float GetExternalDuckGain() {
    return BitsToFloat(g_duckGainBits.load(std::memory_order_acquire));
}

void SetAutoMixTransient(float filter, float gain, float bassSwap) {
    if (!std::isfinite(filter)) filter = 0.0f;
    if (!std::isfinite(gain)) gain = 1.0f;
    if (!std::isfinite(bassSwap)) bassSwap = 0.0f;
    filter = std::max(-1.0f, std::min(1.0f, filter));
    gain = std::max(0.05f, std::min(1.0f, gain));
    bassSwap = std::max(-1.0f, std::min(0.0f, bassSwap));
    g_automixFilterBits.store(FloatToBits(filter), std::memory_order_release);
    g_automixGainBits.store(FloatToBits(gain), std::memory_order_release);
    g_automixBassBits.store(FloatToBits(bassSwap), std::memory_order_release);
}

void GetAutoMixTransient(float& outFilter, float& outGain, float& outBassSwap) {
    outFilter = BitsToFloat(g_automixFilterBits.load(std::memory_order_acquire));
    outGain = BitsToFloat(g_automixGainBits.load(std::memory_order_acquire));
    outBassSwap = BitsToFloat(g_automixBassBits.load(std::memory_order_acquire));
}

void SetHeadTrackPose(float yawDeg, float pitchDeg) {
    if (!std::isfinite(yawDeg)) yawDeg = 0.0f;
    if (!std::isfinite(pitchDeg)) pitchDeg = 0.0f;
    yawDeg = std::max(-90.0f, std::min(90.0f, yawDeg));
    pitchDeg = std::max(-45.0f, std::min(45.0f, pitchDeg));
    g_headYawBits.store(FloatToBits(yawDeg), std::memory_order_release);
    g_headPitchBits.store(FloatToBits(pitchDeg), std::memory_order_release);
}

void GetHeadTrackPose(float& outYawDeg, float& outPitchDeg) {
    outYawDeg = BitsToFloat(g_headYawBits.load(std::memory_order_acquire));
    outPitchDeg = BitsToFloat(g_headPitchBits.load(std::memory_order_acquire));
}

// --- Live Spectrum / Oscilloscope / Vectorscope / VU / LUFS / DR / Chromagram / BPM Capture ---
void PublishSpectrumSamples(const float* interleaved, uint32_t frames, uint32_t stride, uint32_t sampleRate) {
    if (!interleaved || frames == 0 || stride < 1) return;
    // Non-blocking try-lock prevents multi-stream audio threads from racing on ring/BPM/LUFS state
    if (g_specPublishBusy.exchange(true, std::memory_order_acquire)) return;

    if (g_intLufsResetReq.exchange(false, std::memory_order_acq_rel)) {
        g_intLufsSumSq = 0.0;
        g_intLufsCount = 0;
        g_intLufsBits.store(FloatToBits(-70.0f), std::memory_order_relaxed);
    }

    uint32_t w = g_specWrite.load(std::memory_order_relaxed);
    const bool stereo = (stride >= 2);
    const uint32_t safeRate = std::max<uint32_t>(8000, sampleRate);
    const uint32_t hopSamples = std::max<uint32_t>(80, safeRate / 100);
    if (g_bpmCachedRate != safeRate) {
        g_bpmCachedRate = safeRate;
        g_bpmCachedAlpha = static_cast<float>(1.0 - std::exp(-2.0 * kPiD * 180.0 / safeRate));
    }
    const float lpAlpha = g_bpmCachedAlpha;

    double blockSq = 0.0;
    for (uint32_t i = 0; i < frames; ++i) {
        const float* p = interleaved + static_cast<size_t>(i) * stride;
        float l = std::isfinite(p[0]) ? p[0] : 0.0f;
        float r = stereo ? (std::isfinite(p[1]) ? p[1] : 0.0f) : l;
        g_specRingL[w & kSpecRingMask] = l;
        g_specRingR[w & kSpecRingMask] = r;
        ++w;

        blockSq += 0.5 * (static_cast<double>(l) * l + static_cast<double>(r) * r);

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

    double meanBlockSq = blockSq / static_cast<double>(frames);
    if (meanBlockSq > 1e-7) {
        g_intLufsSumSq += blockSq;
        g_intLufsCount += frames;
        uint64_t capFrames = static_cast<uint64_t>(safeRate) * 60ULL;
        if (g_intLufsCount > capFrames) {
            g_intLufsSumSq *= 0.5;
            g_intLufsCount >>= 1;
        }
        // Compute log10 only every 4th block (~40ms) to minimize audio-thread transcendentals
        if ((++g_intLufsLogDiv & 3u) == 0u || g_intLufsCount <= frames * 2) {
            double avgSq = g_intLufsSumSq / static_cast<double>(std::max<uint64_t>(1, g_intLufsCount));
            float intLufs = static_cast<float>(-0.691 + 10.0 * std::log10(avgSq + 1e-10));
            g_intLufsBits.store(FloatToBits(intLufs), std::memory_order_relaxed);
        }
    }

    g_specWrite.store(w, std::memory_order_release);
    g_specRate.store(safeRate, std::memory_order_relaxed);
    g_specLastTick.store(MonotonicMillis(), std::memory_order_relaxed);
    g_specPublishBusy.store(false, std::memory_order_release);
}

SpectrumSnapshot ComputeLiveSpectrum(bool needChroma) {
    // Memoize by (g_specWrite, needChroma) so HUD + WebJam + HTTP polling within the same audio block share work
    static std::mutex s_cacheMu;
    static SpectrumTables s_tables;
    static SpectrumSnapshot s_cached{};
    static uint32_t s_cachedW = 0xFFFFFFFFu;
    static bool s_cachedHasChroma = false;
    static alignas(16) float s_cRe[kChromaFftSize]{};
    static alignas(16) float s_cIm[kChromaFftSize]{};

    uint64_t nowMs = MonotonicMillis();
    uint64_t lastMs = g_specLastTick.load(std::memory_order_relaxed);
    if (nowMs > lastMs && (nowMs - lastMs) > 450) {
        SpectrumSnapshot idle;
        idle.sampleRate = g_specRate.load(std::memory_order_relaxed);
        idle.silenceSec = BitsToFloat(g_silenceSecBits.load(std::memory_order_relaxed));
        idle.duckGain = GetExternalDuckGain();
        idle.lufsIntegrated = BitsToFloat(g_intLufsBits.load(std::memory_order_relaxed));
        return idle;
    }

    uint32_t w = g_specWrite.load(std::memory_order_acquire);
    std::lock_guard<std::mutex> lk(s_cacheMu);
    if (w == s_cachedW && (!needChroma || s_cachedHasChroma)) {
        SpectrumSnapshot copy = s_cached;
        copy.silenceSec = BitsToFloat(g_silenceSecBits.load(std::memory_order_relaxed));
        copy.duckGain = GetExternalDuckGain();
        return copy;
    }

    SpectrumSnapshot snap;
    snap.sampleRate = g_specRate.load(std::memory_order_relaxed);
    snap.silenceSec = BitsToFloat(g_silenceSecBits.load(std::memory_order_relaxed));
    snap.duckGain = GetExternalDuckGain();
    snap.lufsIntegrated = BitsToFloat(g_intLufsBits.load(std::memory_order_relaxed));
    s_tables.EnsureRate(snap.sampleRate);

    alignas(16) float fftRe[kSpectrumFftSize];
    alignas(16) float fftIm[kSpectrumFftSize];
    alignas(16) float rawL[kSpectrumFftSize];
    alignas(16) float rawR[kSpectrumFftSize];
    double sumSqL = 0.0, sumSqR = 0.0, dotLR = 0.0;
    float peak = 0.0f;
    for (uint32_t i = 0; i < kSpectrumFftSize; ++i) {
        uint32_t idx = (w - kSpectrumFftSize + i) & kSpecRingMask;
        float l = g_specRingL[idx];
        float r = g_specRingR[idx];
        rawL[i] = l;
        rawR[i] = r;
        float m = 0.5f * (l + r);
        sumSqL += static_cast<double>(l) * l;
        sumSqR += static_cast<double>(r) * r;
        dotLR += static_cast<double>(l) * r;
        peak = std::max(peak, std::max(std::fabs(l), std::fabs(r)));
        fftRe[i] = m * s_tables.hann512[i];
        fftIm[i] = 0.0f;
    }

    // 4x oversampled True Peak estimate (only evaluate Catmull-Rom near local peaks >= 0.7 * peak)
    float truePeak = peak;
    if (peak > 1e-4f) {
        const float checkGate = peak * 0.65f;
        for (uint32_t i = 1; i + 2 < kSpectrumFftSize; ++i) {
            if (std::fabs(rawL[i]) >= checkGate || std::fabs(rawL[i + 1]) >= checkGate) {
                for (float t : {0.25f, 0.5f, 0.75f}) {
                    truePeak = std::max(truePeak, std::fabs(CubicInterp(rawL[i - 1], rawL[i], rawL[i + 1], rawL[i + 2], t)));
                }
            }
            if (std::fabs(rawR[i]) >= checkGate || std::fabs(rawR[i + 1]) >= checkGate) {
                for (float t : {0.25f, 0.5f, 0.75f}) {
                    truePeak = std::max(truePeak, std::fabs(CubicInterp(rawR[i - 1], rawR[i], rawR[i + 1], rawR[i + 2], t)));
                }
            }
        }
    }

    constexpr uint32_t oscStep = kSpectrumFftSize / kOscilloscopePoints;
    for (uint32_t i = 0; i < kOscilloscopePoints; ++i) {
        uint32_t idx = i * oscStep;
        snap.waveL[i] = rawL[idx];
        snap.waveR[i] = rawR[idx];
        snap.waveform[i] = 0.5f * (rawL[idx] + rawR[idx]);
    }

    double rmsL = std::sqrt(sumSqL / kSpectrumFftSize);
    double rmsR = std::sqrt(sumSqR / kSpectrumFftSize);
    double meanSq = 0.5 * (sumSqL + sumSqR) / kSpectrumFftSize;
    double rms = std::sqrt(meanSq);
    snap.rms = static_cast<float>(rms);
    snap.peak = peak;
    snap.vuL = std::max(0.0f, std::min(1.0f, static_cast<float>((20.0 * std::log10(rmsL + 1e-6) + 50.0) / 50.0)));
    snap.vuR = std::max(0.0f, std::min(1.0f, static_cast<float>((20.0 * std::log10(rmsR + 1e-6) + 50.0) / 50.0)));
    snap.lufs = (meanSq > 1e-10) ? static_cast<float>(-0.691 + 10.0 * std::log10(meanSq)) : -70.0f;
    snap.truePeakDb = (truePeak > 1e-6f) ? (20.0f * std::log10(truePeak)) : -90.0f;
    snap.clipping = (snap.truePeakDb > -0.15f);
    snap.dynamicRangeDb = (rms > 1e-5 && peak > 1e-5f)
        ? std::max(0.0f, std::min(24.0f, static_cast<float>(20.0 * std::log10(peak / rms))))
        : 0.0f;
    double denom = std::sqrt(sumSqL * sumSqR);
    snap.phaseCorr = (denom > 1e-10)
        ? std::max(-1.0f, std::min(1.0f, static_cast<float>(dotLR / denom)))
        : 1.0f;
    snap.bpm = EstimateBpmFromFlux();

    GetFft512().Run(fftRe, fftIm, false);

    constexpr float invScale = 1.0f / (kSpectrumFftSize * 0.25f);
    for (uint32_t b = 0; b < kSpectrumBins; ++b) {
        uint32_t k0 = s_tables.bandK0[b];
        uint32_t k1 = s_tables.bandK1[b];
        float magSum = 0.0f;
        uint32_t cnt = k1 - k0 + 1;
        for (uint32_t k = k0; k <= k1; ++k) {
            magSum += std::sqrt(fftRe[k] * fftRe[k] + fftIm[k] * fftIm[k]);
        }
        float avg = (cnt > 0) ? (magSum / static_cast<float>(cnt)) * invScale : 0.0f;
        float db = 20.0f * std::log10(avg * s_tables.bandTilt[b] + 1e-6f);
        snap.bands[b] = std::max(0.0f, std::min(1.0f, (db + 54.0f) / 52.0f));
    }
    snap.subBassEnergy = (snap.bands[0] + snap.bands[1] + snap.bands[2] + snap.bands[3]) * 0.25f;

    if (needChroma) {
        for (uint32_t i = 0; i < kChromaFftSize; ++i) {
            uint32_t idx = (w - kChromaFftSize + i) & kSpecRingMask;
            float m = 0.5f * (g_specRingL[idx] + g_specRingR[idx]);
            s_cRe[i] = m * s_tables.hann4096[i];
            s_cIm[i] = 0.0f;
        }
        GetFft4096().Run(s_cRe, s_cIm, false);
        float chromaMax = 1e-6f;
        for (uint32_t k = 1; k < kChromaFftSize / 2; ++k) {
            int8_t pc = s_tables.chromaPc[k];
            if (pc < 0) continue;
            float magSq = s_cRe[k] * s_cRe[k] + s_cIm[k] * s_cIm[k];
            snap.chroma[pc] += magSq;
            if (snap.chroma[pc] > chromaMax) chromaMax = snap.chroma[pc];
        }
        float invCMax = 1.0f / chromaMax;
        for (uint32_t c = 0; c < kChromaBins; ++c) {
            snap.chroma[c] = std::sqrt(snap.chroma[c] * invCMax);
        }
    }

    s_cached = snap;
    s_cachedW = w;
    s_cachedHasChroma = needChroma;
    return snap;
}

// --- StereoConvolver (Half-spectrum SoA, packed stereo real FFT, dry-path latency aligned) ---
StereoConvolver::StereoConvolver() = default;

bool StereoConvolver::LoadWavFile(const std::wstring& path, double targetSampleRate) {
    auto built = BuildPreparedIr(path, "", targetSampleRate);
    if (!built) { Unload(); return false; }
    SetPreparedIr(std::move(built));
    return true;
}

void StereoConvolver::SetPreparedIr(std::shared_ptr<const PreparedIr> ir) {
    if (!ir || ir->numPartitions == 0) { Unload(); return; }
    ir_ = std::move(ir);
    const size_t totalBins = static_cast<size_t>(ir_->numPartitions) * kBins;
    fdlLRe_.assign(totalBins, 0.0f);
    fdlLIm_.assign(totalBins, 0.0f);
    fdlRRe_.assign(totalBins, 0.0f);
    fdlRIm_.assign(totalBins, 0.0f);
    Reset();
}

void StereoConvolver::Unload() {
    ir_.reset();
    fdlLRe_.clear(); fdlLIm_.clear();
    fdlRRe_.clear(); fdlRIm_.clear();
    Reset();
}

void StereoConvolver::Reset() {
    fdlPos_ = 0; fill_ = 0; tailBlocks_ = 0;
    std::fill(fdlLRe_.begin(), fdlLRe_.end(), 0.0f);
    std::fill(fdlLIm_.begin(), fdlLIm_.end(), 0.0f);
    std::fill(fdlRRe_.begin(), fdlRRe_.end(), 0.0f);
    std::fill(fdlRIm_.begin(), fdlRIm_.end(), 0.0f);
    inBufL_.fill(0.0f); inBufR_.fill(0.0f);
    dryDelayL_.fill(0.0f); dryDelayR_.fill(0.0f);
    overlapL_.fill(0.0f); overlapR_.fill(0.0f);
    outQueueL_.fill(0.0f); outQueueR_.fill(0.0f);
}

void StereoConvolver::ProcessBlock(float* outL, float* outR) {
    const uint32_t parts = ir_->numPartitions;
    const auto& fft = GetFft1024();

    // 1. Pack L + j*R into one 1024-pt FFT (2x faster than separate L/R FFTs)
    for (uint32_t i = 0; i < kBlock; ++i) { workRe_[i] = inBufL_[i]; workIm_[i] = inBufR_[i]; }
    std::memset(workRe_.data() + kBlock, 0, kBlock * sizeof(float));
    std::memset(workIm_.data() + kBlock, 0, kBlock * sizeof(float));
    fft.Run(workRe_.data(), workIm_.data(), false);

    const size_t curOff = static_cast<size_t>(fdlPos_) * kBins;
    UnpackStereoRealSpectrum<kFft>(workRe_.data(), workIm_.data(),
                                   fdlLRe_.data() + curOff, fdlLIm_.data() + curOff,
                                   fdlRRe_.data() + curOff, fdlRIm_.data() + curOff);

    // 2. Half-spectrum SoA complex MAC (513 bins instead of 1024 -> 2x fewer MACs, SSE2-friendly)
    alignas(16) float accLRe[kBins]{};
    alignas(16) float accLIm[kBins]{};
    alignas(16) float accRRe[kBins]{};
    alignas(16) float accRIm[kBins]{};

    for (uint32_t p = 0; p < parts; ++p) {
        uint32_t idx = (fdlPos_ + parts - p) % parts;
        const size_t xOff = static_cast<size_t>(idx) * kBins;
        const size_t hOff = static_cast<size_t>(p) * kBins;
        const float* xlr = fdlLRe_.data() + xOff;
        const float* xli = fdlLIm_.data() + xOff;
        const float* hlr = ir_->irLRe.data() + hOff;
        const float* hli = ir_->irLIm.data() + hOff;
        const float* xrr = fdlRRe_.data() + xOff;
        const float* xri = fdlRIm_.data() + xOff;
        const float* hrr = ir_->irRRe.data() + hOff;
        const float* hri = ir_->irRIm.data() + hOff;
        for (uint32_t k = 0; k < kBins; ++k) {
            accLRe[k] += xlr[k] * hlr[k] - xli[k] * hli[k];
            accLIm[k] += xlr[k] * hli[k] + xli[k] * hlr[k];
            accRRe[k] += xrr[k] * hrr[k] - xri[k] * hri[k];
            accRIm[k] += xrr[k] * hri[k] + xri[k] * hrr[k];
        }
    }

    // 3. Pack L + j*R half-spectra and run ONE inverse FFT
    PackStereoRealSpectrum<kFft>(accLRe, accLIm, accRRe, accRIm, workRe_.data(), workIm_.data());
    fft.Run(workRe_.data(), workIm_.data(), true);

    for (uint32_t i = 0; i < kBlock; ++i) {
        outL[i] = workRe_[i] + overlapL_[i];
        overlapL_[i] = workRe_[i + kBlock];
        outR[i] = workIm_[i] + overlapR_[i];
        overlapR_[i] = workIm_[i + kBlock];
    }
    fdlPos_ = (fdlPos_ + 1) % parts;
}

void StereoConvolver::Process(float* left, float* right, uint32_t frames, float wetMix, bool inputIsSilent) {
    if (!IsLoaded() || frames == 0 || wetMix <= 0.001f) {
        if (tailBlocks_ > 0) Reset();
        return;
    }
    if (!inputIsSilent) {
        tailBlocks_ = ir_->numPartitions + 2;
    } else if (tailBlocks_ == 0) {
        return;
    }
    const float dry = 1.0f - wetMix;
    for (uint32_t i = 0; i < frames; ++i) {
        const float inL = inputIsSilent ? 0.0f : left[i];
        const float inR = inputIsSilent ? 0.0f : right[i];
        inBufL_[fill_] = inL;
        inBufR_[fill_] = inR;
        // Dry signal delayed by exactly kBlock samples to match convolution latency (zero comb filtering!)
        const float dL = dryDelayL_[fill_];
        const float dR = dryDelayR_[fill_];
        dryDelayL_[fill_] = inL;
        dryDelayR_[fill_] = inR;
        left[i] = dL * dry + outQueueL_[fill_] * wetMix;
        right[i] = dR * dry + outQueueR_[fill_] * wetMix;
        if (++fill_ == kBlock) {
            ProcessBlock(outQueueL_.data(), outQueueR_.data());
            fill_ = 0;
            if (inputIsSilent && tailBlocks_ > 0) --tailBlocks_;
        }
    }
}

// --- Biquad & SSE2 StereoBiquad ---
inline double TaurusDspChain::Biquad::Tick(double x) {
    double y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    return y;
}

inline void TaurusDspChain::StereoBiquad::TickPair(float& l, float& r) {
#if TAURUS_X86_SSE2
    __m128d vx = _mm_set_pd(static_cast<double>(r), static_cast<double>(l));
    __m128d vz1 = _mm_load_pd(z1);
    __m128d vz2 = _mm_load_pd(z2);
    __m128d vy = _mm_add_pd(_mm_mul_pd(_mm_set1_pd(b0), vx), vz1);
    vz1 = _mm_add_pd(_mm_sub_pd(_mm_mul_pd(_mm_set1_pd(b1), vx), _mm_mul_pd(_mm_set1_pd(a1), vy)), vz2);
    vz2 = _mm_sub_pd(_mm_mul_pd(_mm_set1_pd(b2), vx), _mm_mul_pd(_mm_set1_pd(a2), vy));
    _mm_store_pd(z1, vz1);
    _mm_store_pd(z2, vz2);
    __m128 vf = _mm_cvtpd_ps(vy);
    l = _mm_cvtss_f32(vf);
    r = _mm_cvtss_f32(_mm_shuffle_ps(vf, vf, 1));
#else
    double yl = b0 * l + z1[0];
    z1[0] = b1 * l - a1 * yl + z2[0];
    z2[0] = b2 * l - a2 * yl;
    double yr = b0 * r + z1[1];
    z1[1] = b1 * r - a1 * yr + z2[1];
    z2[1] = b2 * r - a2 * yr;
    l = static_cast<float>(yl);
    r = static_cast<float>(yr);
#endif
}

inline void TaurusDspChain::StereoBiquad::ProcessBlock(float* left, float* right, uint32_t frames) {
#if TAURUS_X86_SSE2
    const __m128d vb0 = _mm_set1_pd(b0);
    const __m128d vb1 = _mm_set1_pd(b1);
    const __m128d vb2 = _mm_set1_pd(b2);
    const __m128d va1 = _mm_set1_pd(a1);
    const __m128d va2 = _mm_set1_pd(a2);
    __m128d vz1 = _mm_load_pd(z1);
    __m128d vz2 = _mm_load_pd(z2);
    for (uint32_t i = 0; i < frames; ++i) {
        __m128d vx = _mm_set_pd(static_cast<double>(right[i]), static_cast<double>(left[i]));
        __m128d vy = _mm_add_pd(_mm_mul_pd(vb0, vx), vz1);
        vz1 = _mm_add_pd(_mm_sub_pd(_mm_mul_pd(vb1, vx), _mm_mul_pd(va1, vy)), vz2);
        vz2 = _mm_sub_pd(_mm_mul_pd(vb2, vx), _mm_mul_pd(va2, vy));
        __m128 vf = _mm_cvtpd_ps(vy);
        left[i] = _mm_cvtss_f32(vf);
        right[i] = _mm_cvtss_f32(_mm_shuffle_ps(vf, vf, 1));
    }
    _mm_store_pd(z1, vz1);
    _mm_store_pd(z2, vz2);
#else
    double z1l = z1[0], z2l = z2[0], z1r = z1[1], z2r = z2[1];
    for (uint32_t i = 0; i < frames; ++i) {
        double xl = left[i], xr = right[i];
        double yl = b0 * xl + z1l;
        z1l = b1 * xl - a1 * yl + z2l;
        z2l = b2 * xl - a2 * yl;
        double yr = b0 * xr + z1r;
        z1r = b1 * xr - a1 * yr + z2r;
        z2r = b2 * xr - a2 * yr;
        left[i] = static_cast<float>(yl);
        right[i] = static_cast<float>(yr);
    }
    z1[0] = z1l; z2[0] = z2l; z1[1] = z1r; z2[1] = z2r;
#endif
}

TaurusDspChain::Biquad TaurusDspChain::Biquad::LowPass(double rate, double freq, double q) {
    Biquad b;
    double w0 = 2.0 * kPiD * std::max(10.0, std::min(freq, rate * 0.45)) / rate;
    double c = std::cos(w0), s = std::sin(w0);
    double alpha = s / (2.0 * std::max(0.1, q));
    double a0 = 1.0 + alpha;
    b.b0 = (1.0 - c) * 0.5 / a0; b.b1 = (1.0 - c) / a0; b.b2 = (1.0 - c) * 0.5 / a0;
    b.a1 = (-2.0 * c) / a0; b.a2 = (1.0 - alpha) / a0;
    return b;
}

TaurusDspChain::Biquad TaurusDspChain::Biquad::HighPass(double rate, double freq, double q) {
    Biquad b;
    double w0 = 2.0 * kPiD * std::max(10.0, std::min(freq, rate * 0.45)) / rate;
    double c = std::cos(w0), s = std::sin(w0);
    double alpha = s / (2.0 * std::max(0.1, q));
    double a0 = 1.0 + alpha;
    b.b0 = (1.0 + c) * 0.5 / a0; b.b1 = -(1.0 + c) / a0; b.b2 = (1.0 + c) * 0.5 / a0;
    b.a1 = (-2.0 * c) / a0; b.a2 = (1.0 - alpha) / a0;
    return b;
}

TaurusDspChain::Biquad TaurusDspChain::Biquad::BandPass(double rate, double freq, double q) {
    Biquad b;
    double w0 = 2.0 * kPiD * std::max(10.0, std::min(freq, rate * 0.45)) / rate;
    double c = std::cos(w0), s = std::sin(w0);
    double alpha = s / (2.0 * std::max(0.1, q));
    double a0 = 1.0 + alpha;
    b.b0 = alpha / a0; b.b1 = 0.0; b.b2 = -alpha / a0;
    b.a1 = (-2.0 * c) / a0; b.a2 = (1.0 - alpha) / a0;
    return b;
}

TaurusDspChain::Biquad TaurusDspChain::Biquad::LowShelf(double rate, double freq, double q, double gainDb) {
    Biquad b;
    if (std::fabs(gainDb) < 0.01) return b;
    double A = std::pow(10.0, gainDb / 40.0);
    double w0 = 2.0 * kPiD * std::max(10.0, std::min(freq, rate * 0.45)) / rate;
    double c = std::cos(w0), s = std::sin(w0);
    double alpha = s / (2.0 * std::max(0.1, q));
    double twoSqrtAAlpha = 2.0 * std::sqrt(A) * alpha;
    double a0 = (A + 1.0) + (A - 1.0) * c + twoSqrtAAlpha;
    b.b0 = A * ((A + 1.0) - (A - 1.0) * c + twoSqrtAAlpha) / a0;
    b.b1 = 2.0 * A * ((A - 1.0) - (A + 1.0) * c) / a0;
    b.b2 = A * ((A + 1.0) - (A - 1.0) * c - twoSqrtAAlpha) / a0;
    b.a1 = -2.0 * ((A - 1.0) + (A + 1.0) * c) / a0;
    b.a2 = ((A + 1.0) + (A - 1.0) * c - twoSqrtAAlpha) / a0;
    return b;
}

TaurusDspChain::Biquad TaurusDspChain::Biquad::HighShelf(double rate, double freq, double q, double gainDb) {
    Biquad b;
    if (std::fabs(gainDb) < 0.01) return b;
    double A = std::pow(10.0, gainDb / 40.0);
    double w0 = 2.0 * kPiD * std::max(10.0, std::min(freq, rate * 0.45)) / rate;
    double c = std::cos(w0), s = std::sin(w0);
    double alpha = s / (2.0 * std::max(0.1, q));
    double twoSqrtAAlpha = 2.0 * std::sqrt(A) * alpha;
    double a0 = (A + 1.0) - (A - 1.0) * c + twoSqrtAAlpha;
    b.b0 = A * ((A + 1.0) + (A - 1.0) * c + twoSqrtAAlpha) / a0;
    b.b1 = -2.0 * A * ((A - 1.0) + (A + 1.0) * c) / a0;
    b.b2 = A * ((A + 1.0) + (A - 1.0) * c - twoSqrtAAlpha) / a0;
    b.a1 = 2.0 * ((A - 1.0) - (A + 1.0) * c) / a0;
    b.a2 = ((A + 1.0) - (A - 1.0) * c - twoSqrtAAlpha) / a0;
    return b;
}

TaurusDspChain::Biquad TaurusDspChain::Biquad::Peaking(double rate, double freq, double q, double gainDb) {
    Biquad b;
    if (std::fabs(gainDb) < 0.01 || freq >= rate * 0.48 || freq < 10.0) return b;
    double A = std::pow(10.0, gainDb / 40.0);
    double w0 = 2.0 * kPiD * freq / rate;
    double c = std::cos(w0), s = std::sin(w0);
    double alpha = s / (2.0 * std::max(0.1, q));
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

    // Reset all sample-rate-dependent filter caches so ApplyConfig rebuilds them for the new rate!
    appliedSubsonicHz_ = -1.0f;
    appliedExciterHz_ = -1.0f;
    appliedVintageMode_ = -1;
    appliedDjFilter_ = 999.0f;
    appliedDjBassSwap_ = 999.0f;
    appliedBs2bLevel_ = 0;
    appliedBinCarrier_ = -1.0f;
    appliedBinBeat_ = -1.0f;
    eqDirtyInit_ = false;
    peqDirtyInit_ = false;

    const double binHz = sampleRate_ / static_cast<double>(kVocFft);
    for (uint32_t i = 0; i < kVocFft; ++i) {
        vocWin_[i] = std::sin(kPiF * (static_cast<float>(i) + 0.5f) / static_cast<float>(kVocFft));
    }
    for (uint32_t k = 0; k <= kVocFft / 2; ++k) {
        double hz = static_cast<double>(k) * binHz;
        float bandW = 0.0f;
        if (hz >= 130.0 && hz <= 8500.0) {
            float lo = static_cast<float>(std::min(1.0, (hz - 130.0) / 120.0));
            float hi = static_cast<float>(std::min(1.0, (8500.0 - hz) / 2200.0));
            bandW = std::max(0.0f, std::min(lo, hi));
        }
        vocBandW_[k] = bandW;
        vocBassProb_[k] = (hz < 180.0) ? 1.0f : (hz < 280.0 ? static_cast<float>((280.0 - hz) / 100.0) : 0.0f);
        vocDrumScale_[k] = (hz < 140.0 || hz > 4200.0) ? 1.15f : 0.85f;
    }

    // Sample-rate-invariant time constants
    auto onePoleA = [&](double tauSec) -> float {
        return static_cast<float>(1.0 - std::exp(-1.0 / std::max(1.0, tauSec * sampleRate_)));
    };
    auto lpA = [&](double hz) -> float {
        return static_cast<float>(1.0 - std::exp(-2.0 * kPiD * hz / sampleRate_));
    };
    ambBrownAlpha_ = lpA(220.0);
    ambRainLpA_    = lpA(2600.0);
    ambRainHpA_    = lpA(480.0);
    ambFireLpA_    = lpA(240.0);
    ambCafeLpA_    = lpA(1100.0);
    ambCafeHpA_    = lpA(260.0);
    metClickDecay_ = static_cast<float>(std::exp(-1.0 / (0.012 * sampleRate_)));
    smFastA_       = onePoleA(0.0042);
    smMedA_        = onePoleA(0.0115);
    smSlowA_       = onePoleA(0.0175);
    deessAtkA_     = onePoleA(0.00013);
    deessRelA_     = onePoleA(0.0052);
    subAtkA_       = onePoleA(0.0005);
    subRelA_       = onePoleA(0.014);
    mbAtkA_        = onePoleA(0.00035);
    mbRelA_        = onePoleA(0.026);
    nightAtkA_     = onePoleA(0.0014);
    nightRelA_     = onePoleA(0.070);
    smartSqA_      = onePoleA(0.350);
    smartGainA_    = onePoleA(0.105);
    htSmoothA_     = onePoleA(0.0085);
    ambMasterA_    = onePoleA(0.014);
    binSmoothA_    = onePoleA(0.018);
    pan8DSmoothA_  = onePoleA(0.0026);
    lofiPopDecay_  = static_cast<float>(std::exp(-1.0 / (0.000065 * sampleRate_)));
    ambCrackleDecay_ = static_cast<float>(std::exp(-1.0 / (0.000105 * sampleRate_)));

    // Quadrature rotation increments for Vintage wow (0.55 Hz) and flutter (6.2 Hz)
    float wInc = static_cast<float>(2.0 * kPiD * 0.55 / sampleRate_);
    float fInc = static_cast<float>(2.0 * kPiD * 6.2 / sampleRate_);
    lofiWowDs_ = std::sin(wInc); lofiWowDc_ = std::cos(wInc);
    lofiFlutDs_ = std::sin(fInc); lofiFlutDc_ = std::cos(fInc);

    deessDet_.SetCoeffs(Biquad::BandPass(sampleRate_, 6500.0, 1.6), false);
    deessHp_.SetCoeffs(Biquad::HighPass(sampleRate_, 4500.0, kSqrt1_2F), false);

    subBassInLp_  = Biquad::LowPass(sampleRate_, 95.0, kSqrt1_2F);
    subBassOutLp_ = Biquad::LowPass(sampleRate_, 70.0, 0.85);

    exciterHp_.SetCoeffs(Biquad::HighPass(sampleRate_, 6500.0, kSqrt1_2F), false);
    appliedExciterHz_ = 6500.0f;

    mbLow_.SetCoeffs(Biquad::LowPass(sampleRate_, 240.0, kSqrt1_2F), false);
    mbHigh_.SetCoeffs(Biquad::HighPass(sampleRate_, 3400.0, kSqrt1_2F), false);

    // ITU-R BS.1770-4 K-Weighting
    kStage1_.SetCoeffs(Biquad::HighShelf(sampleRate_, 1681.97, 0.707175, 4.0), false);
    kStage2_.SetCoeffs(Biquad::HighPass(sampleRate_, 38.135, 0.500327), false);

    bassDetector_ = Biquad::LowPass(sampleRate_, 150.0, kSqrt1_2F);
    double bw0 = 2.0 * kPiD * 100.0 / sampleRate_;
    bassShelfCos_ = std::cos(bw0);
    bassShelfAlpha_ = std::sin(bw0) / (2.0 * kSqrt1_2F);
    bassLevelAttack_  = std::exp(-1.0 / (0.005 * sampleRate_));
    bassLevelRelease_ = std::exp(-1.0 / (0.200 * sampleRate_));
    bassGainAttack_   = std::exp(-32.0 / (0.010 * sampleRate_));
    bassGainRelease_  = std::exp(-32.0 / (0.300 * sampleRate_));

    wideHighs_ = Biquad::HighPass(sampleRate_, 150.0, kSqrt1_2F);
    spatialLpCoeff_ = lpA(180.0);
    dcCoeff_ = static_cast<float>(std::exp(-2.0 * kPiD * 12.0 / sampleRate_));
    limiterRelease_ = static_cast<float>(std::exp(-1.0 / (0.060 * sampleRate_)));

    std::memset(&bs2b_, 0, sizeof(bs2b_));
    bs2b_.level = BS2B_JMEIER_CLEVEL;
    uint32_t bs2bRate = static_cast<uint32_t>(std::max(BS2B_MINSRATE + 0.0, std::min(BS2B_MAXSRATE + 0.0, sampleRate_)));
    bs2b_set_srate(&bs2b_, bs2bRate);
    appliedBs2bLevel_ = BS2B_JMEIER_CLEVEL;

    reverb_.Configure(sampleRate_);

    if (!loadedIrName_.empty()) {
        std::string keep = loadedIrName_;
        loadedIrName_.clear();
        failedIrName_.clear();
        PreloadConvolverIr(keep, sampleRate_);
        std::lock_guard<std::mutex> lk(g_irCacheMutex);
        if (g_cachedIr && g_cachedIr->name == keep && std::fabs(g_cachedIr->sampleRate - sampleRate_) < 1.0) {
            convolver_.SetPreparedIr(g_cachedIr);
            loadedIrName_ = keep;
        }
    }

    Reset();
}

void TaurusDspChain::Reset() {
    subsonic_.Reset();
    vocInL_.fill(0.0f); vocInR_.fill(0.0f);
    vocOlaL_.fill(0.0f); vocOlaR_.fill(0.0f);
    vocOutL_.fill(0.0f); vocOutR_.fill(0.0f);
    stemMagEma_.fill(0.0f);
    vocFill_ = 0;
    wasStftActive_ = false;
    pitchBufL_.fill(0.0f); pitchBufR_.fill(0.0f);
    pitchWrite_ = 0; pitchPhase_ = 0.0; pitchWsolaOff1_ = 0.0; pitchWsolaOff2_ = 0.0;
    wasPitchActive_ = false;
    deessDet_.Reset(); deessHp_.Reset();
    deessEnvL_ = deessEnvR_ = 0.0f;
    subBassInLp_.Reset(); subBassOutLp_.Reset(); subPrev_ = 0.0f; subSign_ = 1.0f; subEnv_ = 0.0f;
    for (int i = 0; i < kEqBandCount; ++i) eq_[i].Reset();
    for (int i = 0; i < kPeqBandCount; ++i) peq_[i].Reset();
    bassDetector_.Reset();
    bassShelf_.SetCoeffs(Biquad{}, false);
    bassLevel_ = 0.0; bassGain_ = 0.0;
    exciterHp_.Reset();
    excDcInL_ = excDcOutL_ = excDcInR_ = excDcOutR_ = 0.0f;
    lofiBufL_.fill(0.0f); lofiBufR_.fill(0.0f); lofiWrite_ = 0;
    lofiWowSin_ = 0.0f; lofiWowCos_ = 1.0f; lofiFlutSin_ = 0.0f; lofiFlutCos_ = 1.0f;
    lofiLpL_ = lofiLpR_ = lofiPopL_ = lofiPopR_ = 0.0f;
    vintageHp_.Reset(); vintageLp_.Reset(); vintageMid_.Reset();
    wideHighs_.Reset();
    spatialSideLow_ = spatialApIn_ = spatialApOut_ = 0.0f;
    htBufL_.fill(0.0f); htBufR_.fill(0.0f); htWrite_ = 0;
    htYawCur_ = 0.0f; htPitchCur_ = 0.0f;
    htShadowL_.Reset(); htShadowR_.Reset(); htElev_.Reset();
    htAppliedYaw_ = 999.0f; htAppliedPitch_ = 999.0f;
    tubeDcInL_ = tubeDcOutL_ = tubeDcInR_ = tubeDcOutR_ = 0.0f;
    bs2b_clear(&bs2b_);
    djFilt_.Reset();
    djBass_.Reset();
    convolver_.Reset();
    reverb_.Reset();
    mbLow_.Reset(); mbHigh_.Reset();
    mbEnvLow_ = mbEnvMid_ = mbEnvHigh_ = 0.0f;
    kStage1_.Reset(); kStage2_.Reset();
    nightEnv_ = 0.05f;
    smartLufsSq_ = 0.02f;
    smartTargetGain_ = 1.0f;
    smartGainCur_ = 1.0f;
    duckGainCur_ = 1.0f;
    automixGainCur_ = 1.0f;
    fadeRampCur_ = 0.0f;
    prevSilent_ = true;
    pan8DCurrent_ = 0.0f;
    ambMasterCur_ = 0.0f;
    std::memset(ambPinkL_, 0, sizeof(ambPinkL_));
    std::memset(ambPinkR_, 0, sizeof(ambPinkR_));
    ambBrownL_ = ambBrownR_ = 0.0f;
    ambOceanLpL_ = ambOceanLpR_ = 0.0f;
    ambRainLpL_ = ambRainLpR_ = ambRainHpL_ = ambRainHpR_ = 0.0f;
    ambFireLpL_ = ambFireLpR_ = ambCrackleL_ = ambCrackleR_ = 0.0f;
    ambCafeLpL_ = ambCafeLpR_ = ambCafeHpL_ = ambCafeHpR_ = 0.0f;
    binSinL_ = 0.0f; binCosL_ = 1.0f; binSinR_ = 0.0f; binCosR_ = 1.0f;
    binLevelCur_ = 0.0f;
    metSampleAcc_ = 0.0; metBeatIdx_ = 0; metClickEnv_ = 0.0f;
    metSin_ = 0.0f; metCos_ = 1.0f;
    balanceCurrent_ = 0.0f;
    gainCurrent_ = 1.0f;
    limBufL_.fill(0.0f); limBufR_.fill(0.0f); limPeakRing_.fill(0.0f);
    limWrite_ = 0;
    limiterEnv_ = 1.0f;
    limAttackRate_ = 0.0f;
}

void TaurusDspChain::ApplyConfig(const TaurusAudioConfig& cfg) {
    // Cache scalar dB -> linear conversions once per config change (not per audio callback!)
    trimSilenceThresh_ = std::pow(10.0f, cfg.trimSilenceDb / 20.0f);
    baseGainTarget_    = std::pow(10.0f, (cfg.outputGainDb + cfg.trackGainDb) / 20.0f);
    limiterCeiling_    = std::pow(10.0f, cfg.limiterCeilingDb / 20.0f);
    peqPreampGain_     = std::pow(10.0f, cfg.peqPreampDb / 20.0f);
    tubeDriveLin_      = std::pow(10.0f, cfg.tubeDriveDb / 20.0f);
    tubeNorm_          = 1.0f / std::max(0.05f, FastTanh(tubeDriveLin_));
    tubeBias_          = 0.06f * (cfg.tubeDriveDb / 12.0f);
    smoothFadeStep_    = 1.0f / std::max(1.0f, static_cast<float>(sampleRate_ * (cfg.smoothFadeMs * 0.001f)));

    // 15-band Graphic EQ (dirty-checked per band; clears z1/z2 on bypass to avoid re-enable clicks)
    for (int i = 0; i < kEqBandCount; ++i) {
        if (!eqDirtyInit_ || std::fabs(cfg.eqGains[i] - appliedEqGains_[i]) > 0.005f) {
            appliedEqGains_[i] = cfg.eqGains[i];
            if (std::fabs(cfg.eqGains[i]) < 0.01f) {
                eq_[i].SetCoeffs(Biquad{}, false);
            } else {
                eq_[i].SetCoeffs(Biquad::Peaking(sampleRate_, kEqFrequencies[i], 1.41421356, cfg.eqGains[i]), true);
            }
        }
    }
    eqDirtyInit_ = true;

    // 10-band True Parametric EQ (dirty-checked per band)
    for (int i = 0; i < kPeqBandCount; ++i) {
        const auto& pb = cfg.peqBands[i];
        const auto& ap = appliedPeqBands_[i];
        bool changed = !peqDirtyInit_ || pb.enabled != ap.enabled || pb.type != ap.type ||
                       std::fabs(pb.freqHz - ap.freqHz) > 0.05f ||
                       std::fabs(pb.gainDb - ap.gainDb) > 0.005f ||
                       std::fabs(pb.q - ap.q) > 0.002f;
        if (changed) {
            appliedPeqBands_[i] = pb;
            if (pb.enabled && std::fabs(pb.gainDb) >= 0.01f) {
                Biquad b;
                if (pb.type == 1) b = Biquad::LowShelf(sampleRate_, pb.freqHz, pb.q, pb.gainDb);
                else if (pb.type == 2) b = Biquad::HighShelf(sampleRate_, pb.freqHz, pb.q, pb.gainDb);
                else b = Biquad::Peaking(sampleRate_, pb.freqHz, pb.q, pb.gainDb);
                peq_[i].SetCoeffs(b, true);
            } else {
                peq_[i].SetCoeffs(Biquad{}, false);
            }
        }
    }
    peqDirtyInit_ = true;

    if (std::fabs(cfg.subsonicHz - appliedSubsonicHz_) > 0.5f) {
        appliedSubsonicHz_ = cfg.subsonicHz;
        if (cfg.subsonicHz >= 15.0f) {
            subsonic_.SetCoeffs(Biquad::HighPass(sampleRate_, cfg.subsonicHz, kSqrt1_2F), true);
        } else {
            subsonic_.SetCoeffs(Biquad{}, false);
        }
    }

    if (std::fabs(cfg.exciterFreqHz - appliedExciterHz_) > 10.0f) {
        appliedExciterHz_ = cfg.exciterFreqHz;
        exciterHp_.SetCoeffs(Biquad::HighPass(sampleRate_, cfg.exciterFreqHz, kSqrt1_2F), true);
    }

    if (cfg.vintageMode != appliedVintageMode_) {
        appliedVintageMode_ = cfg.vintageMode;
        if (cfg.vintageMode == 3) {
            vintageHp_.SetCoeffs(Biquad::HighPass(sampleRate_, 340.0, 0.85), false);
            vintageLp_.SetCoeffs(Biquad::LowPass(sampleRate_, 3200.0, 0.9), false);
            vintageMid_.SetCoeffs(Biquad::Peaking(sampleRate_, 1450.0, 1.6, 5.5), false);
        } else if (cfg.vintageMode == 4) {
            vintageHp_.SetCoeffs(Biquad::HighPass(sampleRate_, 36.0, 0.7), false);
            vintageLp_.SetCoeffs(Biquad::LowPass(sampleRate_, 12500.0, 0.7), false);
            vintageMid_.SetCoeffs(Biquad::Peaking(sampleRate_, 115.0, 1.1, 4.5), false);
        } else if (cfg.vintageMode == 2) {
            vintageHp_.SetCoeffs(Biquad::HighPass(sampleRate_, 28.0, 0.7), false);
            vintageLp_.SetCoeffs(Biquad::LowPass(sampleRate_, 14200.0, 0.65), false);
            vintageMid_.SetCoeffs(Biquad::Peaking(sampleRate_, 95.0, 0.9, 2.2), false);
        } else if (cfg.vintageMode == 5) {
            vintageHp_.SetCoeffs(Biquad::HighPass(sampleRate_, 140.0, 0.7), false);
            vintageLp_.SetCoeffs(Biquad::LowPass(sampleRate_, 4800.0, 0.75), false);
            vintageMid_.SetCoeffs(Biquad::Peaking(sampleRate_, 650.0, 0.9, 2.5), false);
        } else {
            vintageHp_.SetCoeffs(Biquad{}, false);
            vintageLp_.SetCoeffs(Biquad{}, false);
            vintageMid_.SetCoeffs(Biquad{}, false);
        }
    }

    // BS2B Crossfeed: combine custom fcut/feed into one call and dirty-check level
    uint32_t targetBs2b = BS2B_JMEIER_CLEVEL;
    if (cfg.crossfeedPreset == 3) {
        targetBs2b = static_cast<uint32_t>(cfg.crossfeedFcut) | (static_cast<uint32_t>(cfg.crossfeedFeed) << 16);
    } else {
        static constexpr uint32_t kBs2bLevels[3] = { BS2B_JMEIER_CLEVEL, BS2B_CMOY_CLEVEL, BS2B_DEFAULT_CLEVEL };
        int cp = (cfg.crossfeedPreset < 0) ? 0 : (cfg.crossfeedPreset > 2 ? 2 : cfg.crossfeedPreset);
        targetBs2b = kBs2bLevels[cp];
    }
    if (targetBs2b != appliedBs2bLevel_) {
        appliedBs2bLevel_ = targetBs2b;
        bs2b_set_level(&bs2b_, targetBs2b);
    }

    // Binaural quadrature increments (recomputed only when frequencies change)
    if (std::fabs(cfg.binauralCarrierHz - appliedBinCarrier_) > 0.05f ||
        std::fabs(cfg.binauralBeatHz - appliedBinBeat_) > 0.02f) {
        appliedBinCarrier_ = cfg.binauralCarrierHz;
        appliedBinBeat_ = cfg.binauralBeatHz;
        double incL = 2.0 * kPiD * static_cast<double>(cfg.binauralCarrierHz) / sampleRate_;
        double incR = 2.0 * kPiD * static_cast<double>(cfg.binauralCarrierHz + cfg.binauralBeatHz) / sampleRate_;
        binDsL_ = static_cast<float>(std::sin(incL));
        binDcL_ = static_cast<float>(std::cos(incL));
        binDsR_ = static_cast<float>(std::sin(incR));
        binDcR_ = static_cast<float>(std::cos(incR));
    }

    // Only bump reverbGen_ when reverb parameters actually changed (prevents 22 pow() rebuilds on unrelated toggles!)
    if (cfg.reverbEnabled != prevRevEnabled_ || cfg.reverbPreset != prevRevPreset_ ||
        std::fabs(cfg.reverbAmount - prevRevAmount_) > 0.01f ||
        std::fabs(cfg.reverbDecayScale - prevRevDecay_) > 0.002f ||
        std::fabs(cfg.reverbDamping - prevRevDamp_) > 0.01f ||
        std::fabs(cfg.reverbWidth - prevRevWidth_) > 0.01f) {
        prevRevEnabled_ = cfg.reverbEnabled;
        prevRevPreset_ = cfg.reverbPreset;
        prevRevAmount_ = cfg.reverbAmount;
        prevRevDecay_ = cfg.reverbDecayScale;
        prevRevDamp_ = cfg.reverbDamping;
        prevRevWidth_ = cfg.reverbWidth;
        ++reverbGen_;
    }

    // HRIR Convolver: use preloaded shared PreparedIr when available (zero audio-thread disk I/O),
    // and track failedIrName_ so missing files never cause retry storms on unrelated config edits!
    std::string reqIr = cfg.convolverEnabled ? std::string(cfg.convolverFile) : std::string();
    if (reqIr != loadedIrName_) {
        if (reqIr.empty()) {
            convolver_.Unload();
            loadedIrName_.clear();
            failedIrName_.clear();
        } else if (reqIr != failedIrName_) {
            std::shared_ptr<const PreparedIr> ready;
            {
                std::lock_guard<std::mutex> lk(g_irCacheMutex);
                if (g_cachedIr && g_cachedIr->name == reqIr && std::fabs(g_cachedIr->sampleRate - sampleRate_) < 1.0) {
                    ready = g_cachedIr;
                }
            }
            if (ready) {
                convolver_.SetPreparedIr(std::move(ready));
                loadedIrName_ = reqIr;
                failedIrName_.clear();
            } else {
                // Direct fallback for offline unit tests (control_server preloads asynchronously in live Spotify)
                PreloadConvolverIr(reqIr, sampleRate_);
                std::lock_guard<std::mutex> lk(g_irCacheMutex);
                if (g_cachedIr && g_cachedIr->name == reqIr && std::fabs(g_cachedIr->sampleRate - sampleRate_) < 1.0) {
                    convolver_.SetPreparedIr(g_cachedIr);
                    loadedIrName_ = reqIr;
                    failedIrName_.clear();
                } else {
                    convolver_.Unload();
                    loadedIrName_.clear();
                    failedIrName_ = reqIr;
                }
            }
        }
    }
    appliedGen_ = cfg.generation;
}

// Unified 512-pt 50%-OLA Sqrt-Hann STFT Processor (Packed Stereo Real FFT = 2x fewer FFTs + LUT power curves)
void TaurusDspChain::ProcessSpectralVocalAndStems(float* left, float* right, uint32_t frames, const TaurusAudioConfig& cfg) {
    const bool useVocal = cfg.vocalEnabled && std::fabs(cfg.vocalLevel - 100.0f) > 0.5f;
    const bool useStems = cfg.stemsEnabled && (
        std::fabs(cfg.stemVocals - 100.0f) > 0.5f || std::fabs(cfg.stemDrums - 100.0f) > 0.5f ||
        std::fabs(cfg.stemBass - 100.0f) > 0.5f || std::fabs(cfg.stemOther - 100.0f) > 0.5f);

    const bool karaoke = (cfg.vocalLevel < 100.0f);
    const float cut = karaoke ? std::max(0.0f, std::min(1.0f, (100.0f - cfg.vocalLevel) / 100.0f)) : 0.0f;
    const float iso = !karaoke ? std::max(0.0f, std::min(1.0f, (cfg.vocalLevel - 100.0f) / 100.0f)) : 0.0f;
    const float sVoc = cfg.stemVocals * 0.01f;
    const float sDrm = cfg.stemDrums * 0.01f;
    const float sBas = cfg.stemBass * 0.01f;
    const float sOth = cfg.stemOther * 0.01f;
    const auto& fft = GetFft512();
    const auto& luts = GetStftLuts();
    constexpr uint32_t kBins = kVocFft / 2 + 1;

    auto runHop = [&]() {
        alignas(16) float zRe[kVocFft], zIm[kVocFft];
        for (uint32_t i = 0; i < kVocFft; ++i) {
            float w = vocWin_[i];
            zRe[i] = vocInL_[i] * w;
            zIm[i] = vocInR_[i] * w;
        }
        fft.Run(zRe, zIm, false);

        alignas(16) float lRe[kBins], lIm[kBins], rRe[kBins], rIm[kBins];
        UnpackStereoRealSpectrum<kVocFft>(zRe, zIm, lRe, lIm, rRe, rIm);

        for (uint32_t k = 0; k < kBins; ++k) {
            const float bandW = vocBandW_[k];
            const float mr = 0.5f * (lRe[k] + rRe[k]);
            const float mi = 0.5f * (lIm[k] + rIm[k]);
            const float sr = 0.5f * (lRe[k] - rRe[k]);
            const float si = 0.5f * (lIm[k] - rIm[k]);
            const float eM = mr * mr + mi * mi;
            const float eS = sr * sr + si * si;
            const float panCenter = eM / (eM + eS + 1e-12f);

            float gM = 1.0f;
            float gS = 1.0f;

            if (useStems) {
                float mag = std::sqrt(eM + eS + 1e-12f);
                float prevEma = stemMagEma_[k];
                stemMagEma_[k] = prevEma * 0.78f + mag * 0.22f;
                float fluxRatio = (mag > prevEma * 1.15f) ? std::min(1.0f, (mag - prevEma) / (mag + 1e-6f) * 1.8f) : 0.0f;
                float bassProb = vocBassProb_[k];
                float drumProb = std::min(1.0f, fluxRatio * vocDrumScale_[k]);
                float vNorm = (panCenter - 0.52f) * (1.0f / 0.36f);
                float vocProb = bandW * StftPowLuts::Lookup(luts.p160, vNorm) * (1.0f - drumProb * 0.65f);
                float rem = std::max(0.0f, 1.0f - std::min(1.0f, bassProb + drumProb + vocProb));
                float sumP = bassProb + drumProb + vocProb + rem + 1e-6f;
                gM = (bassProb * sBas + drumProb * sDrm + vocProb * sVoc + rem * sOth) / sumP;
                float sideDrum = drumProb * 0.65f;
                gS = sideDrum * sDrm + (1.0f - sideDrum) * sOth;
            }

            if (useVocal) {
                float vGm = 1.0f, vGs = 1.0f;
                if (karaoke) {
                    float cNorm = (panCenter - 0.42f) * (1.0f / 0.48f);
                    float cMask = StftPowLuts::Lookup(luts.p125, cNorm);
                    float suppress = cut * bandW * 0.988f * cMask;
                    vGm = std::max(0.012f, 1.0f - suppress);
                    if (panCenter > 0.80f && bandW > 0.3f) {
                        vGs = 1.0f - 0.35f * cut * bandW;
                    }
                } else {
                    float vNorm = (panCenter - 0.56f) * (1.0f / 0.34f);
                    float vMask = bandW * StftPowLuts::Lookup(luts.p220, vNorm);
                    vGm = (1.0f - iso) + iso * (0.015f + 1.25f * vMask);
                    vGs = (1.0f - iso) + iso * 0.025f;
                }
                gM *= vGm;
                gS *= vGs;
            }

            lRe[k] = mr * gM + sr * gS;
            lIm[k] = mi * gM + si * gS;
            rRe[k] = mr * gM - sr * gS;
            rIm[k] = mi * gM - si * gS;
        }

        PackStereoRealSpectrum<kVocFft>(lRe, lIm, rRe, rIm, zRe, zIm);
        fft.Run(zRe, zIm, true);

        for (uint32_t i = 0; i < kVocHop; ++i) {
            vocOutL_[i] = vocOlaL_[i] + zRe[i] * vocWin_[i];
            vocOutR_[i] = vocOlaR_[i] + zIm[i] * vocWin_[i];
            vocOlaL_[i] = zRe[i + kVocHop] * vocWin_[i + kVocHop];
            vocOlaR_[i] = zIm[i + kVocHop] * vocWin_[i + kVocHop];
        }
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

// Real-Time Head-Tracking Binaural Rotator (ITD fractional delay up to 384 kHz + ILD head-shadow + Elevation shelf)
void TaurusDspChain::ProcessHeadTracking(float* left, float* right, uint32_t frames, float yawDeg, float pitchDeg) {
    if (std::fabs(yawDeg - htAppliedYaw_) > 1.5f) {
        htAppliedYaw_ = yawDeg;
        float yn = yawDeg / 90.0f;
        float shadowL = (yn < 0.0f) ? (yn * 6.5f) : 0.0f;
        float shadowR = (yn > 0.0f) ? (-yn * 6.5f) : 0.0f;
        Biquad fl = Biquad::HighShelf(sampleRate_, 1900.0, 0.707, shadowL);
        fl.z1 = htShadowL_.z1; fl.z2 = htShadowL_.z2; htShadowL_ = fl;
        Biquad fr = Biquad::HighShelf(sampleRate_, 1900.0, 0.707, shadowR);
        fr.z1 = htShadowR_.z1; fr.z2 = htShadowR_.z2; htShadowR_ = fr;
    }
    if (std::fabs(pitchDeg - htAppliedPitch_) > 1.5f) {
        htAppliedPitch_ = pitchDeg;
        float elevDb = (pitchDeg / 45.0f) * 3.0f;
        htElev_.SetCoeffs(Biquad::HighShelf(sampleRate_, 5200.0, 0.707, elevDb), true);
    }

    auto readHt = [](const std::array<float, kHtDelaySize>& buf, uint32_t w, float d) -> float {
        float clamped = std::max(1.0f, std::min(static_cast<float>(kHtDelaySize - 4), d));
        uint32_t iDelay = static_cast<uint32_t>(clamped);
        float frac = clamped - static_cast<float>(iDelay);
        uint32_t idx0 = (w - iDelay) & kHtDelayMask;
        uint32_t idx1 = (idx0 - 1) & kHtDelayMask;
        return buf[idx0] + frac * (buf[idx1] - buf[idx0]);
    };

    const float maxItdSamples = static_cast<float>(0.00065 * sampleRate_);
    float sinAz = std::sin(htYawCur_ * (kPiF / 180.0f));
    for (uint32_t i = 0; i < frames; ++i) {
        htYawCur_ += (yawDeg - htYawCur_) * htSmoothA_;
        htPitchCur_ += (pitchDeg - htPitchCur_) * htSmoothA_;
        if ((i & 15u) == 0u) {
            sinAz = std::sin(htYawCur_ * (kPiF / 180.0f));
        }

        float l = static_cast<float>(htShadowL_.Tick(left[i]));
        float r = static_cast<float>(htShadowR_.Tick(right[i]));
        htElev_.TickPair(l, r);
        htBufL_[htWrite_] = l;
        htBufR_[htWrite_] = r;

        float dL = 8.0f + std::max(0.0f, -sinAz * maxItdSamples);
        float dR = 8.0f + std::max(0.0f, sinAz * maxItdSamples);

        float dl = readHt(htBufL_, htWrite_, dL);
        float dr = readHt(htBufR_, htWrite_, dR);
        float gL = 1.0f + 0.22f * sinAz;
        float gR = 1.0f - 0.22f * sinAz;
        left[i] = dl * gL;
        right[i] = dr * gR;
        htWrite_ = (htWrite_ + 1) & kHtDelayMask;
    }
}

void TaurusDspChain::MixNativeAmbient(float* left, float* right, uint32_t frames, const TaurusAudioConfig& cfg) {
    const float layerSum = cfg.ambientRain + cfg.ambientFire + cfg.ambientOcean + cfg.ambientBrown + cfg.ambientCafe;
    float targetMaster = (cfg.ambientEnabled && layerSum > 0.005f) ? cfg.ambientMaster : 0.0f;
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
    const bool needPink  = (rainLvl > 0.005f) || (fireLvl > 0.005f) || (oceanLvl > 0.005f) || (cafeLvl > 0.005f);

    const double stepRain  = 0.14 / sampleRate_;
    const double stepOcean = 0.11 / sampleRate_;
    const double stepCafe  = 0.21 / sampleRate_;

    // Evaluate ultra-slow LFO modulations every 32 samples (eliminates per-sample sin & exp!)
    float rainMod = 0.85f, oceanWave = 0.5f, oceanAlpha = 0.05f, cafeMod = 0.78f;
    for (uint32_t i = 0; i < frames; ++i) {
        if ((i & 31u) == 0u) {
            if (rainLvl > 0.005f) rainMod = 0.85f + 0.15f * std::sin(static_cast<float>(ambPhaseRain_ * 2.0 * kPiD));
            if (oceanLvl > 0.005f) {
                oceanWave = 0.5f + 0.5f * std::sin(static_cast<float>(ambPhaseOcean_ * 2.0 * kPiD));
                float cut = 220.0f + oceanWave * 780.0f;
                oceanAlpha = static_cast<float>(1.0 - std::exp(-2.0 * kPiD * cut / sampleRate_));
            }
            if (cafeLvl > 0.005f) cafeMod = 0.78f + 0.22f * std::sin(static_cast<float>(ambPhaseCafe_ * 2.0 * kPiD));
        }

        ambMasterCur_ += (targetMaster - ambMasterCur_) * ambMasterA_;
        float wl = FastRand(ambRng_);
        float wr = FastRand(ambRng_);
        float pl = needPink ? PinkTick(wl, ambPinkL_) : 0.0f;
        float pr = needPink ? PinkTick(wr, ambPinkR_) : 0.0f;

        float mixL = 0.0f, mixR = 0.0f;
        if (rainLvl > 0.005f) {
            ambRainLpL_ += ambRainLpA_ * (pl - ambRainLpL_);
            ambRainLpR_ += ambRainLpA_ * (pr - ambRainLpR_);
            ambRainHpL_ += ambRainHpA_ * (ambRainLpL_ - ambRainHpL_);
            ambRainHpR_ += ambRainHpA_ * (ambRainLpR_ - ambRainHpR_);
            float drop = (std::fabs(wl) > 0.9965f) ? (wl * 0.35f) : 0.0f;
            mixL += ((ambRainLpL_ - ambRainHpL_) * 2.1f * rainMod + drop) * rainLvl;
            mixR += ((ambRainLpR_ - ambRainHpR_) * 2.1f * rainMod - drop * 0.6f) * rainLvl;
            ambPhaseRain_ += stepRain;
            if (ambPhaseRain_ >= 1.0) ambPhaseRain_ -= 1.0;
        }
        if (fireLvl > 0.005f) {
            ambFireLpL_ += ambFireLpA_ * (pl - ambFireLpL_);
            ambFireLpR_ += ambFireLpA_ * (pr - ambFireLpR_);
            float popL = (std::fabs(wl) > 0.9982f) ? (wl * 1.15f) : 0.0f;
            float popR = (std::fabs(wr) > 0.9982f) ? (wr * 1.15f) : 0.0f;
            ambCrackleL_ = ambCrackleL_ * ambCrackleDecay_ + popL;
            ambCrackleR_ = ambCrackleR_ * ambCrackleDecay_ + popR;
            mixL += (ambFireLpL_ * 2.4f + ambCrackleL_ * 0.42f) * fireLvl;
            mixR += (ambFireLpR_ * 2.4f + ambCrackleR_ * 0.42f) * fireLvl;
        }
        if (oceanLvl > 0.005f) {
            ambOceanLpL_ += oceanAlpha * (pl - ambOceanLpL_);
            ambOceanLpR_ += oceanAlpha * (pr - ambOceanLpR_);
            float env = 0.45f + 0.85f * oceanWave;
            mixL += ambOceanLpL_ * 2.0f * env * oceanLvl;
            mixR += ambOceanLpR_ * 2.0f * env * oceanLvl;
            ambPhaseOcean_ += stepOcean;
            if (ambPhaseOcean_ >= 1.0) ambPhaseOcean_ -= 1.0;
        }
        if (brownLvl > 0.005f) {
            ambBrownL_ += ambBrownAlpha_ * (wl - ambBrownL_);
            ambBrownR_ += ambBrownAlpha_ * (wr - ambBrownR_);
            mixL += ambBrownL_ * 1.65f * brownLvl;
            mixR += ambBrownR_ * 1.65f * brownLvl;
        }
        if (cafeLvl > 0.005f) {
            ambCafeLpL_ += ambCafeLpA_ * (pl - ambCafeLpL_);
            ambCafeLpR_ += ambCafeLpA_ * (pr - ambCafeLpR_);
            ambCafeHpL_ += ambCafeHpA_ * (ambCafeLpL_ - ambCafeHpL_);
            ambCafeHpR_ += ambCafeHpA_ * (ambCafeLpR_ - ambCafeHpR_);
            mixL += (ambCafeLpL_ - ambCafeHpL_) * 2.0f * cafeMod * cafeLvl;
            mixR += (ambCafeLpR_ - ambCafeHpR_) * 2.0f * cafeMod * cafeLvl;
            ambPhaseCafe_ += stepCafe;
            if (ambPhaseCafe_ >= 1.0) ambPhaseCafe_ -= 1.0;
        }
        float g = ambMasterCur_ * 0.42f;
        left[i]  += mixL * g;
        right[i] += mixR * g;
    }
}

// Binaural Beats Focus Oscillator + Sample-Accurate Metronome (quadrature rotation: 0 sin() per sample)
void TaurusDspChain::MixBinauralAndMetronome(float* left, float* right, uint32_t frames, const TaurusAudioConfig& cfg) {
    float targetBin = (cfg.binauralEnabled && cfg.binauralLevel > 0.5f) ? (cfg.binauralLevel * 0.0022f) : 0.0f;
    if (targetBin > 0.0001f || binLevelCur_ > 0.00005f) {
        binauralActive_ = true;
        for (uint32_t i = 0; i < frames; ++i) {
            binLevelCur_ += (targetBin - binLevelCur_) * binSmoothA_;
            left[i]  += binSinL_ * binLevelCur_;
            right[i] += binSinR_ * binLevelCur_;
            float nSinL = binSinL_ * binDcL_ + binCosL_ * binDsL_;
            float nCosL = binCosL_ * binDcL_ - binSinL_ * binDsL_;
            binSinL_ = nSinL; binCosL_ = nCosL;
            float nSinR = binSinR_ * binDcR_ + binCosR_ * binDsR_;
            float nCosR = binCosR_ * binDcR_ - binSinR_ * binDsR_;
            binSinR_ = nSinR; binCosR_ = nCosR;
        }
        auto renorm = [](float& s, float& c) {
            float r2 = s * s + c * c;
            if (r2 > 0.5f) { float inv = 1.5f - 0.5f * r2; s *= inv; c *= inv; }
        };
        renorm(binSinL_, binCosL_);
        renorm(binSinR_, binCosR_);
    } else {
        binauralActive_ = false;
    }

    if (cfg.metronomeEnabled && cfg.metronomeLevel > 0.5f) {
        metronomeActive_ = true;
        const int subdiv = (cfg.metronomeSubdiv >= 2) ? 2 : 1;
        const double samplesPerTick = (60.0 / static_cast<double>(cfg.metronomeBpm)) * sampleRate_ / static_cast<double>(subdiv);
        if (metSampleAcc_ > samplesPerTick) metSampleAcc_ = samplesPerTick; // Fix BPM increase delay bug
        const float metGain = cfg.metronomeLevel * 0.0045f;
        for (uint32_t i = 0; i < frames; ++i) {
            if (metSampleAcc_ <= 0.0) {
                metSampleAcc_ += samplesPerTick;
                uint32_t measureTicks = static_cast<uint32_t>(4 * subdiv);
                uint32_t pos = metBeatIdx_ % measureTicks;
                float freq = 980.0f;
                if (pos == 0) { freq = 1480.0f; metClickEnv_ = 1.0f; }
                else if (subdiv == 2 && (pos & 1u)) { freq = 740.0f; metClickEnv_ = 0.48f; }
                else { freq = 980.0f; metClickEnv_ = 0.72f; }
                float inc = static_cast<float>(2.0 * kPiD * static_cast<double>(freq) / sampleRate_);
                metDs_ = std::sin(inc);
                metDc_ = std::cos(inc);
                metSin_ = 0.0f;
                metCos_ = 1.0f;
                ++metBeatIdx_;
            }
            metSampleAcc_ -= 1.0;
            if (metClickEnv_ > 1e-4f) {
                float clk = metSin_ * metClickEnv_ * metGain;
                left[i] += clk;
                right[i] += clk;
                float ns = metSin_ * metDc_ + metCos_ * metDs_;
                float nc = metCos_ * metDc_ - metSin_ * metDs_;
                metSin_ = ns; metCos_ = nc;
                metClickEnv_ *= metClickDecay_;
            }
        }
    } else {
        metronomeActive_ = false;
        metSampleAcc_ = 0.0;
        metBeatIdx_ = 0;
        metClickEnv_ = 0.0f;
    }
}

bool TaurusDspChain::ProcessInterleaved(float* interleaved, uint32_t frames, uint32_t strideChannels,
                                        const TaurusAudioConfig& cfg, bool inputIsSilent) {
    if (!interleaved || frames == 0 || strideChannels < 1) return false;
    ScopedDenormalFlush ftzGuard;
    if (cfg.generation != appliedGen_) ApplyConfig(cfg);

    // Process in fixed <=512-frame L1-cache-resident chunks (ZERO heap allocations on audio thread!)
    bool anyAlive = false;
    uint32_t off = 0;
    while (off < frames) {
        uint32_t chunk = std::min(kSubBlock, frames - off);
        bool alive = ProcessSubBlock(interleaved + static_cast<size_t>(off) * strideChannels,
                                     chunk, strideChannels, cfg, inputIsSilent);
        anyAlive = anyAlive || alive;
        off += chunk;
    }
    return anyAlive;
}

bool TaurusDspChain::ProcessSubBlock(float* interleaved, uint32_t frames, uint32_t strideChannels,
                                     const TaurusAudioConfig& cfg, bool inputIsSilent) {
    const bool stereo = (strideChannels >= 2);
    float rawPeak = 0.0f;
    for (uint32_t i = 0; i < frames; ++i) {
        const float* fp = interleaved + static_cast<size_t>(i) * strideChannels;
        float l = inputIsSilent ? 0.0f : (std::isfinite(fp[0]) ? fp[0] : 0.0f);
        float r = inputIsSilent ? 0.0f : (stereo ? (std::isfinite(fp[1]) ? fp[1] : 0.0f) : l);
        bufL_[i] = l;
        bufR_[i] = r;
        rawPeak = std::max(rawPeak, std::max(std::fabs(l), std::fabs(r)));
    }

    // Track silence timer for Trim Silence (only advance when stream is active, not silent UI beep streams)
    if (!inputIsSilent) {
        if (rawPeak < trimSilenceThresh_) g_silenceAccSec += static_cast<float>(frames / sampleRate_);
        else g_silenceAccSec = 0.0f;
        g_silenceSecBits.store(FloatToBits(g_silenceAccSec), std::memory_order_relaxed);
    } else {
        g_silenceAccSec = 0.0f;
        g_silenceSecBits.store(0, std::memory_order_relaxed);
    }

    // If Master DSP is bypassed, sanitize output and still allow Native Ambient / Binaural / Metronome + spectrum
    if (!cfg.masterEnabled) {
        MixNativeAmbient(bufL_, bufR_, frames, cfg);
        MixBinauralAndMetronome(bufL_, bufR_, frames, cfg);
        bool auxAlive = ambientActive_ || binauralActive_ || metronomeActive_;
        if (auxAlive) {
            for (uint32_t i = 0; i < frames; ++i) {
                float* fp = interleaved + static_cast<size_t>(i) * strideChannels;
                fp[0] = std::max(-0.98f, std::min(0.98f, bufL_[i]));
                if (stereo) fp[1] = std::max(-0.98f, std::min(0.98f, bufR_[i]));
            }
        }
        if (!inputIsSilent || auxAlive) {
            PublishSpectrumSamples(interleaved, frames, strideChannels, static_cast<uint32_t>(sampleRate_));
        }
        return auxAlive;
    }

    // Channel Tools (Swap L/R, Phase Invert, Mono, Side-Only Audition)
    if (!inputIsSilent && (cfg.swapLR || cfg.invertPhaseL || cfg.invertPhaseR || cfg.monoMode || cfg.sideOnlyMode)) {
        for (uint32_t i = 0; i < frames; ++i) {
            float l = bufL_[i], r = bufR_[i];
            if (cfg.swapLR) std::swap(l, r);
            if (cfg.invertPhaseL) l = -l;
            if (cfg.invertPhaseR) r = -r;
            if (cfg.sideOnlyMode) { float s = 0.5f * (l - r); l = s; r = -s; }
            else if (cfg.monoMode) { float m = 0.5f * (l + r); l = m; r = m; }
            bufL_[i] = l; bufR_[i] = r;
        }
    }

    // Subsonic HPF (SSE2 StereoBiquad)
    if (!inputIsSilent && cfg.subsonicHz >= 15.0f) {
        subsonic_.ProcessBlock(bufL_, bufR_, frames);
    }

    // 4-Stem Spectral Mixer + STFT Karaoke / Vocal Isolation (flush stale OLA on toggle!)
    const bool needStft = (!inputIsSilent) && (
        (cfg.vocalEnabled && std::fabs(cfg.vocalLevel - 100.0f) > 0.5f) ||
        (cfg.stemsEnabled && (std::fabs(cfg.stemVocals - 100.0f) > 0.5f || std::fabs(cfg.stemDrums - 100.0f) > 0.5f ||
                              std::fabs(cfg.stemBass - 100.0f) > 0.5f || std::fabs(cfg.stemOther - 100.0f) > 0.5f)));
    if (needStft) {
        if (!wasStftActive_) {
            vocInL_.fill(0.0f); vocInR_.fill(0.0f);
            vocOlaL_.fill(0.0f); vocOlaR_.fill(0.0f);
            vocOutL_.fill(0.0f); vocOutR_.fill(0.0f);
            stemMagEma_.fill(0.0f);
            vocFill_ = 0;
            wasStftActive_ = true;
        }
        ProcessSpectralVocalAndStems(bufL_, bufR_, frames, cfg);
    } else if (wasStftActive_) {
        wasStftActive_ = false;
    }

    // WSOLA Real-Time Pitch Shifter (timeStretchPreservePitch gated on active Lossless playback!)
    float effPitchSt = cfg.pitchEnabled ? cfg.pitchSemitones : 0.0f;
    if (cfg.timeStretchPreservePitch && IsLosslessPlayingForDsp() && std::fabs(cfg.losslessSpeed - 1.0f) > 0.005f) {
        effPitchSt += static_cast<float>(-12.0 * std::log2(static_cast<double>(cfg.losslessSpeed)));
        effPitchSt = std::max(-12.0f, std::min(12.0f, effPitchSt));
    }
    if (!inputIsSilent && std::fabs(effPitchSt) > 0.01f) {
        if (!wasPitchActive_) {
            pitchBufL_.fill(0.0f); pitchBufR_.fill(0.0f);
            pitchWrite_ = 0; pitchPhase_ = 0.0; pitchWsolaOff1_ = 0.0; pitchWsolaOff2_ = 0.0;
            wasPitchActive_ = true;
        }
        const double pitchRatio = std::pow(2.0, static_cast<double>(effPitchSt) / 12.0);
        const double grainLen = std::max(768.0, std::min(2400.0, sampleRate_ * 0.042));
        const double phaseStep = (1.0 - pitchRatio) / grainLen;

        auto readFracStereo = [&](double delay, float& outL, float& outR) {
            double clamped = std::max(1.0, std::min(static_cast<double>(kPitchBufSize - 4), delay));
            uint32_t iDelay = static_cast<uint32_t>(clamped);
            float frac = static_cast<float>(clamped - static_cast<double>(iDelay));
            uint32_t idx0 = (pitchWrite_ - iDelay) & kPitchMask;
            uint32_t idx1 = (idx0 - 1) & kPitchMask;
            outL = pitchBufL_[idx0] + frac * (pitchBufL_[idx1] - pitchBufL_[idx0]);
            outR = pitchBufR_[idx0] + frac * (pitchBufR_[idx1] - pitchBufR_[idx0]);
        };
        auto findWsolaShift = [&](double refDelay, double targetDelay) -> double {
            // Normalized mono similarity search avoids bias toward louder transients
            double bestOff = 0.0;
            double bestScore = -1e18;
            uint32_t rBase = static_cast<uint32_t>(std::max(1.0, refDelay));
            uint32_t tBase = static_cast<uint32_t>(std::max(1.0, targetDelay));
            for (int off = -32; off <= 32; off += 4) {
                double corr = 0.0, eB = 1e-6;
                for (int k = 0; k < 48; k += 3) {
                    uint32_t ri = (pitchWrite_ - rBase - k) & kPitchMask;
                    uint32_t ti = (pitchWrite_ - tBase - off - k) & kPitchMask;
                    float a = pitchBufL_[ri] + pitchBufR_[ri];
                    float b = pitchBufL_[ti] + pitchBufR_[ti];
                    corr += static_cast<double>(a) * b;
                    eB += static_cast<double>(b) * b;
                }
                double score = corr / std::sqrt(eB);
                if (score > bestScore) { bestScore = score; bestOff = static_cast<double>(off); }
            }
            return bestOff;
        };

        for (uint32_t i = 0; i < frames; ++i) {
            pitchBufL_[pitchWrite_] = bufL_[i];
            pitchBufR_[pitchWrite_] = bufR_[i];
            double ph1 = pitchPhase_;
            double ph2 = ph1 + 0.5;
            if (ph2 >= 1.0) ph2 -= 1.0;

            double prevPh = pitchPhase_;
            pitchPhase_ += phaseStep;
            double wrapped = pitchPhase_ - std::floor(pitchPhase_);
            double wrapped2 = wrapped + 0.5;
            if (wrapped2 >= 1.0) wrapped2 -= 1.0;
            if (std::floor(pitchPhase_) != 0.0) {
                pitchWsolaOff1_ = findWsolaShift(64.0 + ph2 * grainLen + pitchWsolaOff2_, 64.0 + wrapped * grainLen);
            } else if ((prevPh < 0.5 && wrapped >= 0.5) || (prevPh >= 0.5 && wrapped < 0.5)) {
                // Fix: align against post-wrap incoming grain phase wrapped2!
                pitchWsolaOff2_ = findWsolaShift(64.0 + ph1 * grainLen + pitchWsolaOff1_, 64.0 + wrapped2 * grainLen);
            }
            pitchPhase_ = wrapped;

            // w1 + w2 = 1.0 identically (saves 1 cos() per sample!)
            float w1 = 0.5f * (1.0f - std::cos(kTwoPiF * static_cast<float>(ph1)));
            float w2 = 1.0f - w1;
            double d1 = std::max(16.0, 64.0 + ph1 * grainLen + pitchWsolaOff1_);
            double d2 = std::max(16.0, 64.0 + ph2 * grainLen + pitchWsolaOff2_);
            float l1, r1, l2, r2;
            readFracStereo(d1, l1, r1);
            readFracStereo(d2, l2, r2);
            bufL_[i] = l1 * w1 + l2 * w2;
            bufR_[i] = r1 * w1 + r2 * w2;
            pitchWrite_ = (pitchWrite_ + 1) & kPitchMask;
        }
    } else if (wasPitchActive_) {
        wasPitchActive_ = false;
    }

    // De-Esser (SSE2 paired biquads + sample-rate-invariant envelope)
    if (!inputIsSilent && cfg.deesserEnabled && cfg.deesserAmount > 0.5f) {
        const float amt = cfg.deesserAmount * 0.01f;
        const float thresh = 0.06f * (1.3f - 0.8f * amt);
        for (uint32_t i = 0; i < frames; ++i) {
            float dL = bufL_[i], dR = bufR_[i];
            deessDet_.TickPair(dL, dR);
            float sL = std::fabs(dL), sR = std::fabs(dR);
            deessEnvL_ += (sL - deessEnvL_) * ((sL > deessEnvL_) ? deessAtkA_ : deessRelA_);
            deessEnvR_ += (sR - deessEnvR_) * ((sR > deessEnvR_) ? deessAtkA_ : deessRelA_);
            float hiL = bufL_[i], hiR = bufR_[i];
            deessHp_.TickPair(hiL, hiR);
            float redL = (deessEnvL_ > thresh) ? std::max(0.25f, thresh / deessEnvL_) : 1.0f;
            float redR = (deessEnvR_ > thresh) ? std::max(0.25f, thresh / deessEnvR_) : 1.0f;
            bufL_[i] = (bufL_[i] - hiL) + hiL * (1.0f - amt * (1.0f - redL));
            bufR_[i] = (bufR_[i] - hiR) + hiR * (1.0f - amt * (1.0f - redR));
        }
    }

    // Sub-Bass Synthesizer (asymmetric even-harmonic punch + sub-octave + FastTanh)
    if (!inputIsSilent && cfg.subBassEnabled && cfg.subBassLevel > 0.5f) {
        const float mix = cfg.subBassLevel * 0.0045f;
        for (uint32_t i = 0; i < frames; ++i) {
            float low = static_cast<float>(subBassInLp_.Tick(0.5 * (bufL_[i] + bufR_[i])));
            if (subPrev_ <= 0.0f && low > 0.0f) subSign_ = -subSign_;
            subPrev_ = low;
            float a = std::fabs(low);
            subEnv_ += (a - subEnv_) * ((a > subEnv_) ? subAtkA_ : subRelA_);
            float subOct = static_cast<float>(subBassOutLp_.Tick(subSign_ * subEnv_));
            // True 2nd harmonic via full-wave rectification minus envelope (even harmonics) + gentle warmth
            float harm2 = (FastTanh(low * 2.2f) + (a - subEnv_ * 0.5f) * 0.6f) * 0.22f;
            float sub = (subOct + harm2) * mix;
            bufL_[i] += sub;
            bufR_[i] += sub;
        }
    }

    // Dynamic Bass Boost (cached 100 Hz trig + SSE2 StereoBiquad)
    if (cfg.bassEnabled && cfg.bassGainDb > 0.01f && !inputIsSilent) {
        constexpr double kKneeDb = -3.0;
        for (uint32_t start = 0; start < frames; start += 32) {
            uint32_t end = std::min(frames, start + 32);
            for (uint32_t i = start; i < end; ++i) {
                double low = std::fabs(bassDetector_.Tick(0.5 * (bufL_[i] + bufR_[i])));
                double c = (low > bassLevel_) ? bassLevelAttack_ : bassLevelRelease_;
                bassLevel_ = low + (bassLevel_ - low) * c;
            }
            double levelDb = 20.0 * std::log10(bassLevel_ + 1e-9);
            double target = std::max(0.0, std::min(static_cast<double>(cfg.bassGainDb), kKneeDb - levelDb));
            double gc = (target < bassGain_) ? bassGainAttack_ : bassGainRelease_;
            double nextGain = target + (bassGain_ - target) * gc;
            if (std::fabs(nextGain - bassGain_) > 0.005) {
                bassGain_ = nextGain;
                Biquad sh;
                if (std::fabs(bassGain_) >= 0.01) {
                    double A = std::pow(10.0, bassGain_ / 40.0);
                    double twoSqrtAAlpha = 2.0 * std::sqrt(A) * bassShelfAlpha_;
                    double a0 = (A + 1.0) + (A - 1.0) * bassShelfCos_ + twoSqrtAAlpha;
                    sh.b0 = A * ((A + 1.0) - (A - 1.0) * bassShelfCos_ + twoSqrtAAlpha) / a0;
                    sh.b1 = 2.0 * A * ((A - 1.0) - (A + 1.0) * bassShelfCos_) / a0;
                    sh.b2 = A * ((A + 1.0) - (A - 1.0) * bassShelfCos_ - twoSqrtAAlpha) / a0;
                    sh.a1 = -2.0 * ((A - 1.0) + (A + 1.0) * bassShelfCos_) / a0;
                    sh.a2 = ((A + 1.0) + (A - 1.0) * bassShelfCos_ - twoSqrtAAlpha) / a0;
                }
                bassShelf_.SetCoeffs(sh, true);
            }
            bassShelf_.ProcessBlock(bufL_ + start, bufR_ + start, end - start);
        }
    }

    // 15-Band Graphic/Peaking EQ (SSE2 2-wide)
    if (cfg.eqEnabled && !inputIsSilent) {
        for (int b = 0; b < kEqBandCount; ++b) {
            if (std::fabs(cfg.eqGains[b]) < 0.01f) continue;
            eq_[b].ProcessBlock(bufL_, bufR_, frames);
        }
    }

    // 10-Band True Parametric EQ (SSE2 2-wide + cached preamp gain)
    if (cfg.peqEnabled && !inputIsSilent) {
        if (std::fabs(cfg.peqPreampDb) >= 0.01f) {
            const float pg = peqPreampGain_;
            for (uint32_t i = 0; i < frames; ++i) { bufL_[i] *= pg; bufR_[i] *= pg; }
        }
        for (int b = 0; b < kPeqBandCount; ++b) {
            if (!cfg.peqBands[b].enabled || std::fabs(cfg.peqBands[b].gainDb) < 0.01f) continue;
            peq_[b].ProcessBlock(bufL_, bufR_, frames);
        }
    }

    // Aural Exciter (SSE2 + FastTanh)
    if (!inputIsSilent && cfg.exciterEnabled && cfg.exciterDrive > 0.5f) {
        const float wet = cfg.exciterDrive * 0.0042f;
        for (uint32_t i = 0; i < frames; ++i) {
            float hL = bufL_[i], hR = bufR_[i];
            exciterHp_.TickPair(hL, hR);
            float shL = FastTanh(hL * 2.6f + 0.4f * hL * hL);
            float shR = FastTanh(hR * 2.6f + 0.4f * hR * hR);
            float dcL = shL - excDcInL_ + dcCoeff_ * excDcOutL_; excDcInL_ = shL; excDcOutL_ = dcL;
            float dcR = shR - excDcInR_ + dcCoeff_ * excDcOutR_; excDcInR_ = shR; excDcOutR_ = dcR;
            bufL_[i] += dcL * wet;
            bufR_[i] += dcR * wet;
        }
    }

    // Analog Vinyl / Tape / Radio AM / Car Stereo / Lo-Fi Vintage Mastering
    // (Hoisted invTanhSat, FastTanh, quadrature wow/flutter osc, sample-rate-scaled wow depth!)
    if (!inputIsSilent && (cfg.lofiEnabled || cfg.vintageMode > 0)) {
        const int vm = cfg.vintageMode;
        const float wf = (vm == 2 ? 22.0f : vm == 3 ? 8.0f : vm == 4 ? 0.0f : cfg.lofiWowFlutter) * 0.01f;
        const float cr = (vm == 1 ? std::max(cfg.lofiCrackle, 35.0f) : vm == 3 ? 28.0f : (vm == 2 || vm == 4) ? 0.0f : cfg.lofiCrackle) * 0.01f;
        const float wm = (vm == 2 ? 55.0f : vm == 3 ? 75.0f : vm == 4 ? 35.0f : cfg.lofiWarmth) * 0.01f;
        const float lpCut = 14000.0f - wm * 9500.0f;
        const float lpA = static_cast<float>(1.0 - std::exp(-2.0 * kPiD * lpCut / sampleRate_));
        const float sat = 1.0f + wm * 1.15f;
        const float invTanhSat = 1.0f / std::max(0.05f, FastTanh(sat));
        const float rateScale = static_cast<float>(sampleRate_ / 48000.0);
        const float baseDelay = std::min(220.0f, 48.0f * rateScale);
        const float wowAmp = std::min(120.0f, 24.0f * rateScale);
        const float flutAmp = std::min(28.0f, 5.5f * rateScale);

        if (vm >= 2) {
            vintageHp_.ProcessBlock(bufL_, bufR_, frames);
            vintageLp_.ProcessBlock(bufL_, bufR_, frames);
            vintageMid_.ProcessBlock(bufL_, bufR_, frames);
        }

        const bool useWow = (wf > 0.005f || cfg.lofiEnabled);
        for (uint32_t i = 0; i < frames; ++i) {
            float sL = bufL_[i], sR = bufR_[i];
            if (useWow) {
                lofiBufL_[lofiWrite_] = sL;
                lofiBufR_[lofiWrite_] = sR;
                float mod = wf * (wowAmp * lofiWowSin_ + flutAmp * lofiFlutSin_);
                float d = std::max(1.0f, std::min(static_cast<float>(kLofiBufSize - 4), baseDelay + mod));
                uint32_t iDelay = static_cast<uint32_t>(d);
                float frac = d - static_cast<float>(iDelay);
                uint32_t idx0 = (lofiWrite_ - iDelay) & kLofiMask;
                uint32_t idx1 = (idx0 - 1) & kLofiMask;
                sL = lofiBufL_[idx0] + frac * (lofiBufL_[idx1] - lofiBufL_[idx0]);
                sR = lofiBufR_[idx0] + frac * (lofiBufR_[idx1] - lofiBufR_[idx0]);
                lofiWrite_ = (lofiWrite_ + 1) & kLofiMask;
                float nws = lofiWowSin_ * lofiWowDc_ + lofiWowCos_ * lofiWowDs_;
                float nwc = lofiWowCos_ * lofiWowDc_ - lofiWowSin_ * lofiWowDs_;
                lofiWowSin_ = nws; lofiWowCos_ = nwc;
                float nfs = lofiFlutSin_ * lofiFlutDc_ + lofiFlutCos_ * lofiFlutDs_;
                float nfc = lofiFlutCos_ * lofiFlutDc_ - lofiFlutSin_ * lofiFlutDs_;
                lofiFlutSin_ = nfs; lofiFlutCos_ = nfc;
            }
            lofiLpL_ += lpA * (sL - lofiLpL_);
            lofiLpR_ += lpA * (sR - lofiLpR_);
            sL = FastTanh(lofiLpL_ * sat) * invTanhSat;
            sR = FastTanh(lofiLpR_ * sat) * invTanhSat;
            if (cr > 0.01f) {
                float r1 = FastRand(rngState_);
                float r2 = FastRand(rngState_);
                float popThresh = 0.9994f - 0.0012f * cr;
                float popL = (std::fabs(r1) > popThresh) ? (r1 * 0.22f * cr) : 0.0f;
                float popR = (std::fabs(r2) > popThresh) ? (r2 * 0.22f * cr) : 0.0f;
                lofiPopL_ = lofiPopL_ * lofiPopDecay_ + popL;
                lofiPopR_ = lofiPopR_ * lofiPopDecay_ + popR;
                sL += lofiPopL_ + r1 * 0.004f * cr;
                sR += lofiPopR_ + r2 * 0.004f * cr;
            }
            bufL_[i] = sL; bufR_[i] = sR;
        }
        if (useWow) {
            auto renorm = [](float& s, float& c) {
                float r2 = s * s + c * c;
                if (r2 > 0.5f) { float inv = 1.5f - 0.5f * r2; s *= inv; c *= inv; }
            };
            renorm(lofiWowSin_, lofiWowCos_);
            renorm(lofiFlutSin_, lofiFlutCos_);
        }
    }

    // Tube Warmth (cached drive/norm/bias + FastTanh)
    if (cfg.tubeEnabled && cfg.tubeDriveDb > 0.01f && !inputIsSilent) {
        const float drive = tubeDriveLin_, norm = tubeNorm_, bias = tubeBias_;
        for (uint32_t i = 0; i < frames; ++i) {
            float sL = FastTanh((bufL_[i] + bias) * drive) * norm;
            float sR = FastTanh((bufR_[i] + bias) * drive) * norm;
            float yL = sL - tubeDcInL_ + dcCoeff_ * tubeDcOutL_; tubeDcInL_ = sL; tubeDcOutL_ = yL;
            float yR = sR - tubeDcInR_ + dcCoeff_ * tubeDcOutR_; tubeDcInR_ = sR; tubeDcOutR_ = yR;
            bufL_[i] = yL; bufR_[i] = yR;
        }
    }

    // Stereo Widener
    if (cfg.wideEnabled && !inputIsSilent) {
        double sideScale = std::max(0.0, static_cast<double>(cfg.wideLevel)) / 50.0;
        double extra = sideScale - 1.0;
        for (uint32_t i = 0; i < frames; ++i) {
            double mid = 0.5 * (bufL_[i] + bufR_[i]);
            double side = 0.5 * (bufL_[i] - bufR_[i]);
            double highs = wideHighs_.Tick(side);
            side = (extra > 0.0) ? (side + extra * highs) : (side * sideScale);
            bufL_[i] = static_cast<float>(mid + side);
            bufR_[i] = static_cast<float>(mid - side);
        }
    }

    // Spatial Audio
    if (cfg.spatialEnabled && !inputIsSilent) {
        const float width = 0.90f + cfg.spatialWidth * 0.0050f;
        const float depth = cfg.spatialDepth * 0.0018f;
        const float focus = 0.96f + cfg.spatialVocalFocus * 0.0014f;
        const float allpassAmount = 0.06f + depth * 0.28f;
        for (uint32_t i = 0; i < frames; ++i) {
            const float mid = (bufL_[i] + bufR_[i]) * 0.5f;
            const float side = (bufL_[i] - bufR_[i]) * 0.5f;
            spatialSideLow_ = spatialSideLow_ + spatialLpCoeff_ * (side - spatialSideLow_);
            const float sideHigh = side - spatialSideLow_;
            const float decorr = -allpassAmount * sideHigh + spatialApIn_ + allpassAmount * spatialApOut_;
            spatialApIn_ = sideHigh; spatialApOut_ = decorr;
            const float shapedSide = spatialSideLow_ * 0.96f + sideHigh * width + (decorr - sideHigh) * depth;
            const float centered = mid * focus;
            bufL_[i] = centered + shapedSide;
            bufR_[i] = centered - shapedSide;
        }
    }

    // Head-Tracking Binaural Rotator
    if (cfg.headTrackEnabled && !inputIsSilent) {
        float yaw = 0.0f, pitch = 0.0f;
        GetHeadTrackPose(yaw, pitch);
        ProcessHeadTracking(bufL_, bufR_, frames, yaw, pitch);
    }

    // Inline Planar BS2B Crossfeed (zero temp buffer copy!)
    if (cfg.crossfeedEnabled && !inputIsSilent) {
        const double a0lo = bs2b_.a0_lo, b1lo = bs2b_.b1_lo;
        const double a0hi = bs2b_.a0_hi, a1hi = bs2b_.a1_hi, b1hi = bs2b_.b1_hi;
        double lo0 = bs2b_.lfs.lo[0], lo1 = bs2b_.lfs.lo[1];
        double hi0 = bs2b_.lfs.hi[0], hi1 = bs2b_.lfs.hi[1];
        double as0 = bs2b_.lfs.asis[0], as1 = bs2b_.lfs.asis[1];
        for (uint32_t i = 0; i < frames; ++i) {
            double s0 = bufL_[i], s1 = bufR_[i];
            lo0 = a0lo * s0 + b1lo * lo0;
            lo1 = a0lo * s1 + b1lo * lo1;
            hi0 = a0hi * s0 + a1hi * as0 + b1hi * hi0;
            hi1 = a0hi * s1 + a1hi * as1 + b1hi * hi1;
            as0 = s0;
            as1 = s1;
            bufL_[i] = static_cast<float>(hi0 + lo1);
            bufR_[i] = static_cast<float>(hi1 + lo0);
        }
        bs2b_.lfs.lo[0] = lo0; bs2b_.lfs.lo[1] = lo1;
        bs2b_.lfs.hi[0] = hi0; bs2b_.lfs.hi[1] = hi1;
        bs2b_.lfs.asis[0] = as0; bs2b_.lfs.asis[1] = as1;
    }

    // AutoMix DJ Filter + Bass-Swap 220 Hz Low-Shelf (SSE2)
    float amFilter = 0.0f, amGain = 1.0f, amBassSwap = 0.0f;
    GetAutoMixTransient(amFilter, amGain, amBassSwap);
    float effDjFilter = std::max(-1.0f, std::min(1.0f, cfg.djFilter + amFilter));
    if (std::fabs(effDjFilter - appliedDjFilter_) > 0.008f) {
        int prevMode = (appliedDjFilter_ < -0.02f) ? -1 : (appliedDjFilter_ > 0.02f ? 1 : 0);
        int nextMode = (effDjFilter < -0.02f) ? -1 : (effDjFilter > 0.02f ? 1 : 0);
        appliedDjFilter_ = effDjFilter;
        bool keep = (prevMode == nextMode);
        if (nextMode == -1) {
            double fc = 18000.0 * std::pow(220.0 / 18000.0, static_cast<double>(-effDjFilter));
            djFilt_.SetCoeffs(Biquad::LowPass(sampleRate_, fc, 0.95), keep);
        } else if (nextMode == 1) {
            double fc = 25.0 * std::pow(3400.0 / 25.0, static_cast<double>(effDjFilter));
            djFilt_.SetCoeffs(Biquad::HighPass(sampleRate_, fc, 0.95), keep);
        } else {
            djFilt_.SetCoeffs(Biquad{}, false);
        }
    }
    if (!inputIsSilent && std::fabs(effDjFilter) > 0.02f) {
        djFilt_.ProcessBlock(bufL_, bufR_, frames);
    }
    if (std::fabs(amBassSwap - appliedDjBassSwap_) > 0.01f) {
        appliedDjBassSwap_ = amBassSwap;
        djBass_.SetCoeffs(Biquad::LowShelf(sampleRate_, 220.0, kSqrt1_2F, static_cast<double>(amBassSwap) * 24.0), true);
    }
    if (!inputIsSilent && amBassSwap < -0.02f) {
        djBass_.ProcessBlock(bufL_, bufR_, frames);
    }

    // Stereo HRIR Convolver (now drains tail cleanly during silence + dry-path aligned!)
    if (cfg.convolverEnabled && convolver_.IsLoaded()) {
        convolver_.Process(bufL_, bufR_, frames, cfg.convolverMix * 0.01f, inputIsSilent);
    }

    // Zero-Copy Planar 8-Channel Hadamard FDN Reverb (skips internal limiter; downstream lookahead limiter handles ceiling!)
    ReverbConfig revCfg;
    revCfg.enabled = cfg.reverbEnabled; revCfg.preset = cfg.reverbPreset;
    revCfg.amount = cfg.reverbAmount; revCfg.decayScale = cfg.reverbDecayScale;
    revCfg.damping = cfg.reverbDamping; revCfg.width = cfg.reverbWidth;
    revCfg.generation = reverbGen_;
    bool tailAlive = reverb_.ProcessPlanar(bufL_, bufR_, frames, revCfg, inputIsSilent, false) || convolver_.TailActive();

    // 3-Band Multiband Broadcast Compressor (hoisted exponent, gain computed every 8 samples!)
    if (!inputIsSilent && cfg.multibandEnabled && cfg.multibandDrive > 0.5f) {
        const float drv = cfg.multibandDrive * 0.01f;
        const float thresh = 0.26f - 0.12f * drv;
        const float invThresh = 1.0f / thresh;
        const float ratio = 1.0f + drv * 3.0f;
        const float compExp = (1.0f / ratio) - 1.0f;
        const float makeup = 1.0f + drv * 0.42f;
        float gLo = makeup, gMd = makeup, gHi = makeup;
        for (uint32_t i = 0; i < frames; ++i) {
            float loL = bufL_[i], loR = bufR_[i];
            mbLow_.TickPair(loL, loR);
            float hiL = bufL_[i], hiR = bufR_[i];
            mbHigh_.TickPair(hiL, hiR);
            float mdL = bufL_[i] - loL - hiL;
            float mdR = bufR_[i] - loR - hiR;

            float pLo = std::max(std::fabs(loL), std::fabs(loR));
            float pMd = std::max(std::fabs(mdL), std::fabs(mdR));
            float pHi = std::max(std::fabs(hiL), std::fabs(hiR));
            mbEnvLow_  += (pLo - mbEnvLow_)  * ((pLo > mbEnvLow_)  ? mbAtkA_ : mbRelA_);
            mbEnvMid_  += (pMd - mbEnvMid_)  * ((pMd > mbEnvMid_)  ? mbAtkA_ : mbRelA_);
            mbEnvHigh_ += (pHi - mbEnvHigh_) * ((pHi > mbEnvHigh_) ? mbAtkA_ : mbRelA_);

            if ((i & 7u) == 0u) {
                gLo = (mbEnvLow_  > thresh) ? (makeup * std::pow(mbEnvLow_  * invThresh, compExp)) : makeup;
                gMd = (mbEnvMid_  > thresh) ? (makeup * std::pow(mbEnvMid_  * invThresh, compExp)) : makeup;
                gHi = (mbEnvHigh_ > thresh) ? (makeup * std::pow(mbEnvHigh_ * invThresh, compExp)) : makeup;
            }
            bufL_[i] = loL * gLo + mdL * gMd + hiL * gHi;
            bufR_[i] = loR * gLo + mdR * gMd + hiR * gHi;
        }
    }

    // Late-Night Dynamics Compressor (sample-rate-invariant envelope)
    if (!inputIsSilent && cfg.nightModeEnabled && cfg.nightModeAmount > 0.5f) {
        const float amt = cfg.nightModeAmount * 0.01f;
        const float targetRms = 0.16f;
        for (uint32_t i = 0; i < frames; ++i) {
            float p = std::max(std::fabs(bufL_[i]), std::fabs(bufR_[i]));
            nightEnv_ += (p - nightEnv_) * ((p > nightEnv_) ? nightAtkA_ : nightRelA_);
            float desired = (nightEnv_ > 0.004f) ? (targetRms / nightEnv_) : 1.0f;
            desired = std::max(0.35f, std::min(2.6f, desired));
            float g = 1.0f + amt * (desired - 1.0f);
            bufL_[i] *= g;
            bufR_[i] *= g;
        }
    }

    // 8D Audio + K-Weighted Smart ReplayGain + Auto-Ducking + Smooth Fade + Balance + Output Gain
    const bool panActive = cfg.pan8DEnabled || std::fabs(pan8DCurrent_) >= 0.0005f;
    const double phaseStep = (cfg.pan8DEnabled ? static_cast<double>(cfg.pan8DSpeedHz) : 0.0) / sampleRate_;
    const float baseGain = baseGainTarget_;
    const float balTarget = cfg.balance;
    const float extDuck = cfg.duckEnabled ? GetExternalDuckGain() : 1.0f;
    if (cfg.smoothFadeEnabled && prevSilent_ && !inputIsSilent) {
        fadeRampCur_ = 0.0f;
    }
    prevSilent_ = inputIsSilent;

    // Fast bypass check when all output gains/pans are completely steady at unity
    const bool outputSteadyUnity =
        !panActive && !cfg.smartGainEnabled &&
        std::fabs(smartGainCur_ - 1.0f) < 1e-4f &&
        std::fabs(duckGainCur_ - 1.0f) < 1e-4f && std::fabs(extDuck - 1.0f) < 1e-4f &&
        std::fabs(automixGainCur_ - 1.0f) < 1e-4f && std::fabs(amGain - 1.0f) < 1e-4f &&
        (!cfg.smoothFadeEnabled || fadeRampCur_ >= 0.9999f) &&
        std::fabs(balanceCurrent_) < 1e-4f && std::fabs(balTarget) < 1e-4f &&
        std::fabs(gainCurrent_ - 1.0f) < 1e-4f && std::fabs(baseGain - 1.0f) < 1e-4f;

    float lastTotalG = 1.0f;
    if (!outputSteadyUnity) {
        float panTarget = 0.0f, panGL = 1.0f, panGR = 1.0f, panSideG = 1.0f;
        for (uint32_t i = 0; i < frames; ++i) {
            float l = bufL_[i];
            float r = bufR_[i];

            if (panActive) {
                // Recompute 8D wave & sqrt pan gains every 16 samples (~0.33 ms, 16x fewer sin/sqrt!)
                if ((i & 15u) == 0u) {
                    panTarget = cfg.pan8DEnabled ? Evaluate8DWave(pan8DPhase_, cfg.pan8DDepth * 0.01f, cfg.pan8DPattern) : 0.0f;
                    float p = std::max(-1.0f, std::min(1.0f, pan8DCurrent_)) * 0.72f;
                    panGL = std::sqrt(std::max(0.0f, 1.0f - p));
                    panGR = std::sqrt(std::max(0.0f, 1.0f + p));
                    panSideG = 1.0f - std::fabs(p) * 0.10f;
                }
                pan8DCurrent_ += (panTarget - pan8DCurrent_) * pan8DSmoothA_;
                float mid = 0.5f * (l + r);
                float side = 0.5f * (l - r);
                l = mid * panGL + side * panSideG;
                r = mid * panGR - side * panSideG;
                pan8DPhase_ += phaseStep;
                if (pan8DPhase_ >= 1.0) pan8DPhase_ -= std::floor(pan8DPhase_);
            }

            if (cfg.smartGainEnabled && !inputIsSilent) {
                float kl = l, kr = r;
                kStage1_.TickPair(kl, kr);
                kStage2_.TickPair(kl, kr);
                float sq = 0.5f * (kl * kl + kr * kr);
                if (sq > 1e-6f) smartLufsSq_ += (sq - smartLufsSq_) * smartSqA_;
                // Evaluate log10/pow once every 32 samples (~0.66 ms for a 350 ms AGC -> 32x faster!)
                if ((i & 31u) == 0u) {
                    float curLufs = -0.691f + 10.0f * std::log10(smartLufsSq_ + 1e-8f);
                    float diffDb = std::max(-9.0f, std::min(9.0f, cfg.smartGainTargetLufs - curLufs));
                    smartTargetGain_ = std::pow(10.0f, diffDb / 20.0f);
                }
                smartGainCur_ += (smartTargetGain_ - smartGainCur_) * smartGainA_;
            } else {
                smartGainCur_ += (1.0f - smartGainCur_) * smSlowA_;
            }

            duckGainCur_    += (extDuck - duckGainCur_) * smSlowA_;
            automixGainCur_ += (amGain - automixGainCur_) * smMedA_;
            if (cfg.smoothFadeEnabled && !inputIsSilent) {
                fadeRampCur_ = std::min(1.0f, fadeRampCur_ + smoothFadeStep_);
            } else if (!cfg.smoothFadeEnabled) {
                fadeRampCur_ = 1.0f;
            }

            balanceCurrent_ += (balTarget - balanceCurrent_) * smFastA_;
            gainCurrent_    += (baseGain - gainCurrent_) * smFastA_;

            float lBal = (balanceCurrent_ > 0.0f) ? (1.0f - balanceCurrent_) : 1.0f;
            float rBal = (balanceCurrent_ < 0.0f) ? (1.0f + balanceCurrent_) : 1.0f;
            float totalG = gainCurrent_ * smartGainCur_ * duckGainCur_ * automixGainCur_ * fadeRampCur_;
            lastTotalG = totalG;
            bufL_[i] = l * lBal * totalG;
            bufR_[i] = r * rBal * totalG;
        }
    } else if (!cfg.smoothFadeEnabled) {
        fadeRampCur_ = 1.0f;
    }

    // Native Ambient + Binaural Beats + Metronome
    MixNativeAmbient(bufL_, bufR_, frames, cfg);
    MixBinauralAndMetronome(bufL_, bufR_, frames, cfg);

    // True Smooth Lookahead Brickwall Limiter (64-sample smooth ramp, zero 1-sample click!)
    const float ceiling = limiterCeiling_;
    constexpr float invLookahead = 1.0f / static_cast<float>(kLimDelay - 1);
    bool fault = false;
    for (uint32_t i = 0; i < frames; ++i) {
        const float inL = bufL_[i];
        const float inR = bufR_[i];
        const float pk = std::max(std::fabs(inL), std::fabs(inR));

        limBufL_[limWrite_] = inL;
        limBufR_[limWrite_] = inR;
        limPeakRing_[limWrite_] = pk;

        // If incoming peak exceeds ceiling, schedule smooth linear ramp over the next 63 samples
        if (pk > ceiling) {
            float reqGain = ceiling / pk;
            if (reqGain < limiterEnv_) {
                float neededSlope = (limiterEnv_ - reqGain) * invLookahead;
                if (neededSlope > limAttackRate_) limAttackRate_ = neededSlope;
            }
        }

        // Compute minimum required gain across the 64-sample lookahead window (auto-vectorizes to 16 SSE maxps)
        float winPeak = 0.0f;
        for (uint32_t k = 0; k < kLimDelay; ++k) {
            if (limPeakRing_[k] > winPeak) winPeak = limPeakRing_[k];
        }
        float winTarget = (winPeak > ceiling) ? (ceiling / winPeak) : 1.0f;

        if (winTarget < limiterEnv_) {
            float step = std::max(limAttackRate_, (limiterEnv_ - winTarget) * invLookahead);
            limiterEnv_ = std::max(winTarget, limiterEnv_ - step);
            if (limiterEnv_ <= winTarget + 1e-6f) limAttackRate_ = 0.0f;
        } else {
            limAttackRate_ = 0.0f;
            if (limiterEnv_ < winTarget) {
                limiterEnv_ = winTarget + (limiterEnv_ - winTarget) * limiterRelease_;
            }
        }

        uint32_t readIdx = (limWrite_ + 1) & kLimMask;
        float l = limBufL_[readIdx] * limiterEnv_;
        float r = limBufR_[readIdx] * limiterEnv_;
        limWrite_ = readIdx;

        // Hard brickwall safety net in case of extreme step transient
        if (std::fabs(l) > ceiling) l = std::copysign(ceiling, l);
        if (std::fabs(r) > ceiling) r = std::copysign(ceiling, r);

        if (!std::isfinite(l) || !std::isfinite(r)) { fault = true; l = 0.0f; r = 0.0f; }
        float* fp = interleaved + static_cast<size_t>(i) * strideChannels;
        fp[0] = l;
        if (stereo) fp[1] = r;
        // Attenuate surround channels (5.1/7.1) consistently when ducking/fading/mono/sideOnly
        if (strideChannels > 2) {
            float surrG = (cfg.monoMode || cfg.sideOnlyMode) ? 0.0f : lastTotalG;
            for (uint32_t ch = 2; ch < strideChannels; ++ch) {
                fp[ch] = std::isfinite(fp[ch]) ? (fp[ch] * surrG) : 0.0f;
            }
        }
    }

    if (fault) { Reset(); return false; }

    bool outAlive = tailAlive || ambientActive_ || binauralActive_ || metronomeActive_;
    if (!inputIsSilent || outAlive) {
        PublishSpectrumSamples(interleaved, frames, strideChannels, static_cast<uint32_t>(sampleRate_));
    }
    return outAlive;
}

} // namespace taurus
