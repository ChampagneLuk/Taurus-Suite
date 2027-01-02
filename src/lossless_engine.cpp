#include "lossless_engine.h"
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
#include <dirent.h>
#include <sys/stat.h>
#include <unistd.h>
#endif

#define DR_FLAC_IMPLEMENTATION
#define DR_FLAC_NO_OGG
#include "../vendor/dr_flac.h"

#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <cwchar>
#include <fstream>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <unordered_map>
#include <vector>

namespace taurus {

namespace {

constexpr uint32_t kCoarseFactor = 16;
constexpr uint32_t kRingFrames = 1u << 18; // 262,144 frames (~5.46s @ 48kHz = 2 MB lazy heap, 0 B idle!)
constexpr uint32_t kRingMask = kRingFrames - 1;
constexpr uint32_t kReadChunk = 8192;
constexpr double kAnchorSeconds = 3.0;
constexpr float kMinMatchScore = 0.74f;
constexpr uint32_t kMaxFileSampleRate = 384000;
constexpr uint64_t kMaxOutFrames = 384000ULL * 3600ULL * 3ULL; // Cap at 3 hours @ 384 kHz

inline void SleepMs(int ms) {
    std::this_thread::sleep_for(std::chrono::milliseconds(ms));
}

std::wstring Utf8ToW(const std::string& s) {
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

std::string WToUtf8(const std::wstring& w) {
    if (w.empty()) return {};
#ifdef _WIN32
    int n = WideCharToMultiByte(CP_UTF8, 0, w.c_str(), -1, nullptr, 0, nullptr, nullptr);
    if (n <= 1) return {};
    std::string s(static_cast<size_t>(n - 1), '\0');
    WideCharToMultiByte(CP_UTF8, 0, w.c_str(), -1, s.data(), n, nullptr, nullptr);
    return s;
#else
    return std::string(w.begin(), w.end());
#endif
}

// 256-phase x 16-tap Blackman-windowed sinc polyphase table (16 KB, 0 sin/cos per sample -> ~30x faster resampling!)
struct SincPolyphaseLut {
    static constexpr int kPhases = 256;
    static constexpr int kTaps = 16;
    static constexpr int kHalf = 8; // taps cover k = center - 7 .. center + 8
    double builtCutoff = -1.0;
    alignas(16) float coeff[kPhases][kTaps]{};

    void EnsureBuilt(double cutoff) {
        if (std::fabs(cutoff - builtCutoff) < 1e-6) return;
        builtCutoff = cutoff;
        constexpr double kPi = 3.14159265358979323846;
        constexpr double invSpan = 1.0 / 16.0;
        for (int p = 0; p < kPhases; ++p) {
            double frac = static_cast<double>(p) / static_cast<double>(kPhases);
            double sumW = 0.0;
            double row[kTaps];
            for (int t = 0; t < kTaps; ++t) {
                int relK = t - 7; // -7 .. +8
                double x = frac - static_cast<double>(relK);
                double u = (x + 8.0) * invSpan;
                double h = 0.0;
                if (u > 0.0 && u < 1.0) {
                    double c1 = std::cos(2.0 * kPi * u);
                    double c2 = 2.0 * c1 * c1 - 1.0;
                    double w = 0.42 - 0.5 * c1 + 0.08 * c2;
                    double px = kPi * cutoff * x;
                    double sinc = (std::fabs(px) < 1e-7) ? 1.0 : (std::sin(px) / px);
                    h = w * sinc;
                }
                row[t] = h;
                sumW += h;
            }
            double invSum = (sumW > 1e-9) ? (1.0 / sumW) : 1.0;
            for (int t = 0; t < kTaps; ++t) {
                coeff[p][t] = static_cast<float>(row[t] * invSum);
            }
        }
    }
};

// --- Unified cross-platform stereo float32 streaming reader for FLAC (dr_flac) and WAV ---
struct LosslessReader {
    enum Kind { None, Flac, Wav } kind = None;
    drflac* flac = nullptr;
    FILE* wavFile = nullptr;
    uint32_t wavDataOffset = 0;
    uint32_t wavFmtTag = 0;
    uint32_t wavBits = 0;
    uint32_t wavChannels = 0;
    uint64_t wavTotalFrames = 0;
    uint64_t wavCursor = 0;
    uint64_t flacCursor = 0;

    uint32_t srcRate = 0;
    uint32_t bitDepth = 0;
    uint32_t channels = 0;
    uint64_t srcTotalFrames = 0;

    double outRate = 48000.0;
    uint64_t outTotalFrames = 0;
    std::vector<int32_t> tmpI32;
    std::vector<uint8_t> tmpBytes;
    std::vector<float> resBufL, resBufR;
    // Sequential overlap cache prevents calling drflac_seek_to_pcm_frame every 170ms during resampling!
    uint64_t cachedSrcStart = 0;
    uint32_t cachedSrcCount = 0;
    SincPolyphaseLut sincLut;

    ~LosslessReader() { Close(); }

    void Close() {
        if (flac) { drflac_close(flac); flac = nullptr; }
        if (wavFile) { std::fclose(wavFile); wavFile = nullptr; }
        kind = None;
        cachedSrcStart = 0;
        cachedSrcCount = 0;
        flacCursor = 0;
        wavCursor = 0;
    }

    static bool HasExtI(const std::wstring& p, const wchar_t* ext) {
        size_t el = wcslen(ext);
        if (p.size() < el) return false;
        for (size_t i = 0; i < el; ++i) {
            wchar_t a = p[p.size() - el + i];
            wchar_t b = ext[i];
            if (a >= L'A' && a <= L'Z') a = static_cast<wchar_t>(a - L'A' + L'a');
            if (b >= L'A' && b <= L'Z') b = static_cast<wchar_t>(b - L'A' + L'a');
            if (a != b) return false;
        }
        return true;
    }

    bool Open(const std::wstring& path, double targetRate) {
        Close();
        outRate = (targetRate >= 8000.0 && targetRate <= 384000.0) ? targetRate : 48000.0;

        if (HasExtI(path, L".flac")) {
#ifdef _WIN32
            flac = drflac_open_file_w(path.c_str(), nullptr);
#else
            std::string p8 = WToUtf8(path);
            flac = drflac_open_file(p8.c_str(), nullptr);
#endif
            if (!flac) return false;
            if (flac->channels < 1 || flac->channels > 8 ||
                flac->sampleRate < 8000 || flac->sampleRate > kMaxFileSampleRate ||
                flac->totalPCMFrameCount == 0 || flac->totalPCMFrameCount > kMaxOutFrames) {
                Close();
                return false;
            }
            kind = Flac;
            srcRate = flac->sampleRate;
            bitDepth = flac->bitsPerSample;
            channels = flac->channels;
            srcTotalFrames = flac->totalPCMFrameCount;
            flacCursor = 0;
            double scaled = static_cast<double>(srcTotalFrames) * (outRate / srcRate);
            if (!std::isfinite(scaled) || scaled <= 0.0 || scaled > static_cast<double>(kMaxOutFrames)) {
                Close();
                return false;
            }
            outTotalFrames = static_cast<uint64_t>(std::llround(scaled));
            return true;
        }

        if (HasExtI(path, L".wav")) {
#ifdef _WIN32
            if (_wfopen_s(&wavFile, path.c_str(), L"rb") != 0) wavFile = nullptr;
#else
            std::string p8 = WToUtf8(path);
            wavFile = std::fopen(p8.c_str(), "rb");
#endif
            if (!wavFile) return false;
#ifdef _WIN32
            _fseeki64(wavFile, 0, SEEK_END);
            int64_t fileBytes = _ftelli64(wavFile);
            _fseeki64(wavFile, 0, SEEK_SET);
#else
            fseeko(wavFile, 0, SEEK_END);
            int64_t fileBytes = static_cast<int64_t>(ftello(wavFile));
            fseeko(wavFile, 0, SEEK_SET);
#endif
            if (fileBytes < 44) { Close(); return false; }
            uint8_t riff[12];
            if (std::fread(riff, 1, 12, wavFile) != 12) { Close(); return false; }
            if (std::memcmp(riff, "RIFF", 4) != 0 || std::memcmp(riff + 8, "WAVE", 4) != 0) { Close(); return false; }

            uint16_t tag = 0, ch = 0, bits = 0;
            uint32_t sr = 0;
            uint64_t dataOff = 0, dataSz = 0;
            int64_t pos = 12;
            while (pos + 8 <= fileBytes) {
                uint8_t chdr[8];
#ifdef _WIN32
                if (_fseeki64(wavFile, pos, SEEK_SET) != 0) break;
#else
                if (fseeko(wavFile, static_cast<off_t>(pos), SEEK_SET) != 0) break;
#endif
                if (std::fread(chdr, 1, 8, wavFile) != 8) break;
                uint32_t sz = 0;
                std::memcpy(&sz, chdr + 4, 4);
                int64_t nextPos = pos + 8 + static_cast<int64_t>(sz) + static_cast<int64_t>(sz & 1u);
                if (nextPos <= pos || pos + 8 > fileBytes) break;

                if (std::memcmp(chdr, "fmt ", 4) == 0 && sz >= 16) {
                    uint8_t fbuf[40]{};
                    size_t toRd = std::min<size_t>(sz, sizeof(fbuf));
                    if (std::fread(fbuf, 1, toRd, wavFile) >= 16) {
                        std::memcpy(&tag, fbuf + 0, 2);
                        std::memcpy(&ch, fbuf + 2, 2);
                        std::memcpy(&sr, fbuf + 4, 4);
                        std::memcpy(&bits, fbuf + 14, 2);
                        if (tag == 0xFFFE && toRd >= 40) std::memcpy(&tag, fbuf + 24, 2);
                    }
                } else if (std::memcmp(chdr, "data", 4) == 0) {
                    dataOff = static_cast<uint64_t>(pos + 8);
                    uint64_t avail = static_cast<uint64_t>(fileBytes - (pos + 8));
                    dataSz = std::min<uint64_t>(sz, avail);
                    break;
                }
                pos = nextPos;
            }
            bool validTag = (tag == 3 && bits == 32) || (tag == 1 && (bits == 16 || bits == 24 || bits == 32));
            if (!dataOff || !dataSz || !validTag || ch < 1 || ch > 8 || sr < 8000 || sr > kMaxFileSampleRate) {
                Close();
                return false;
            }
            kind = Wav;
            wavDataOffset = static_cast<uint32_t>(std::min<uint64_t>(dataOff, 0xFFFFFFFFULL));
            wavFmtTag = tag;
            wavBits = bits;
            wavChannels = ch;
            srcRate = sr;
            bitDepth = bits;
            channels = ch;
            uint32_t frameBytes = ch * (bits / 8);
            wavTotalFrames = dataSz / frameBytes;
            srcTotalFrames = wavTotalFrames;
            wavCursor = 0;
            double scaled = static_cast<double>(srcTotalFrames) * (outRate / srcRate);
            if (!std::isfinite(scaled) || scaled <= 0.0 || scaled > static_cast<double>(kMaxOutFrames)) {
                Close();
                return false;
            }
            outTotalFrames = static_cast<uint64_t>(std::llround(scaled));
#ifdef _WIN32
            _fseeki64(wavFile, static_cast<int64_t>(dataOff), SEEK_SET);
#else
            fseeko(wavFile, static_cast<off_t>(dataOff), SEEK_SET);
#endif
            return srcTotalFrames > 0;
        }
        return false;
    }

    uint32_t ReadRawSrc(uint64_t srcStart, uint32_t count, float* outL, float* outR, bool doSeek) {
        if (srcStart >= srcTotalFrames || count == 0) return 0;
        if (count > srcTotalFrames - srcStart) count = static_cast<uint32_t>(srcTotalFrames - srcStart);

        if (kind == Flac) {
            if (doSeek || flacCursor != srcStart) {
                if (!drflac_seek_to_pcm_frame(flac, srcStart)) return 0;
                flacCursor = srcStart;
            }
            size_t need = static_cast<size_t>(count) * channels;
            if (tmpI32.size() < need) tmpI32.resize(need);
            drflac_uint64 got = drflac_read_pcm_frames_s32(flac, count, tmpI32.data());
            flacCursor += got;
            constexpr float inv = 1.0f / 2147483648.0f;
            for (uint64_t i = 0; i < got; ++i) {
                outL[i] = static_cast<float>(tmpI32[i * channels]) * inv;
                outR[i] = (channels >= 2) ? static_cast<float>(tmpI32[i * channels + 1]) * inv : outL[i];
            }
            return static_cast<uint32_t>(got);
        }

        if (kind == Wav) {
            uint32_t bps = wavBits / 8;
            uint32_t stride = wavChannels * bps;
            if (doSeek || wavCursor != srcStart) {
                int64_t off = static_cast<int64_t>(wavDataOffset) + static_cast<int64_t>(srcStart) * stride;
#ifdef _WIN32
                if (_fseeki64(wavFile, off, SEEK_SET) != 0) return 0;
#else
                if (fseeko(wavFile, static_cast<off_t>(off), SEEK_SET) != 0) return 0;
#endif
                wavCursor = srcStart;
            }
            size_t needBytes = static_cast<size_t>(count) * stride;
            if (tmpBytes.size() < needBytes) tmpBytes.resize(needBytes);
            size_t rd = std::fread(tmpBytes.data(), 1, needBytes, wavFile);
            if (rd < stride) return 0;
            uint32_t got = static_cast<uint32_t>(rd / stride);
            wavCursor += got;

            auto dec = [&](const uint8_t* p) -> float {
                if (wavFmtTag == 3 && wavBits == 32) {
                    float v = 0; std::memcpy(&v, p, 4); return std::isfinite(v) ? v : 0.0f;
                } else if (wavBits == 16) {
                    int16_t v = 0; std::memcpy(&v, p, 2); return static_cast<float>(v) * (1.0f / 32768.0f);
                } else if (wavBits == 24) {
                    int32_t v = p[0] | (p[1] << 8) | (static_cast<int32_t>(static_cast<int8_t>(p[2])) << 16);
                    return static_cast<float>(v) * (1.0f / 8388608.0f);
                } else {
                    int32_t v = 0; std::memcpy(&v, p, 4); return static_cast<float>(v) * (1.0f / 2147483648.0f);
                }
            };
            for (uint32_t i = 0; i < got; ++i) {
                const uint8_t* fp = tmpBytes.data() + static_cast<size_t>(i) * stride;
                outL[i] = dec(fp);
                outR[i] = (wavChannels >= 2) ? dec(fp + bps) : outL[i];
            }
            return got;
        }
        return 0;
    }

    // Read source range [s0, s0 + sNeed) into resBufL/R, reusing overlap from previous chunk to avoid FLAC seeks!
    uint32_t FillResampleWindow(uint64_t s0, uint32_t sNeed) {
        if (resBufL.size() < sNeed) { resBufL.resize(sNeed); resBufR.resize(sNeed); }
        uint64_t prevEnd = cachedSrcStart + cachedSrcCount;
        uint32_t reused = 0;
        if (cachedSrcCount > 0 && s0 >= cachedSrcStart && s0 < prevEnd) {
            uint64_t overlapOff = s0 - cachedSrcStart;
            uint64_t avail = prevEnd - s0;
            reused = static_cast<uint32_t>(std::min<uint64_t>(avail, sNeed));
            if (reused > 0) {
                std::memmove(resBufL.data(), resBufL.data() + overlapOff, reused * sizeof(float));
                std::memmove(resBufR.data(), resBufR.data() + overlapOff, reused * sizeof(float));
            }
        }
        uint32_t gotTotal = reused;
        if (reused < sNeed) {
            uint32_t toRead = sNeed - reused;
            uint32_t got = ReadRawSrc(s0 + reused, toRead, resBufL.data() + reused, resBufR.data() + reused, false);
            gotTotal += got;
        }
        cachedSrcStart = s0;
        cachedSrcCount = gotTotal;
        return gotTotal;
    }

    uint32_t ReadOut(uint64_t outStart, uint32_t count, float* outL, float* outR, bool doSeek, bool fastLinear = false) {
        if (outStart >= outTotalFrames || count == 0) return 0;
        if (count > outTotalFrames - outStart) count = static_cast<uint32_t>(outTotalFrames - outStart);
        if (std::fabs(static_cast<double>(srcRate) - outRate) < 1.0) {
            return ReadRawSrc(outStart, count, outL, outR, doSeek);
        }
        const double ratio = static_cast<double>(srcRate) / outRate;
        const int halfTap = fastLinear ? 1 : SincPolyphaseLut::kHalf;
        int64_t s0Signed = static_cast<int64_t>(std::floor(static_cast<double>(outStart) * ratio)) - halfTap;
        uint64_t s0 = (s0Signed > 0) ? static_cast<uint64_t>(s0Signed) : 0;
        uint64_t sEnd = static_cast<uint64_t>(std::ceil(static_cast<double>(outStart + count) * ratio)) + static_cast<uint64_t>(halfTap) + 2;
        if (sEnd > srcTotalFrames) sEnd = srcTotalFrames;
        if (sEnd <= s0) return 0;
        uint32_t sNeed = static_cast<uint32_t>(sEnd - s0);
        uint32_t sGot = FillResampleWindow(s0, sNeed);
        if (sGot == 0) return 0;

        if (fastLinear) {
            uint32_t written = 0;
            for (uint32_t i = 0; i < count; ++i) {
                double pos = static_cast<double>(outStart + i) * ratio - static_cast<double>(s0);
                if (pos < 0.0) pos = 0.0;
                uint32_t idx = static_cast<uint32_t>(pos);
                if (idx >= sGot) break;
                uint32_t idx1 = (idx + 1 < sGot) ? (idx + 1) : idx;
                float frac = static_cast<float>(pos - static_cast<double>(idx));
                outL[i] = resBufL[idx] + frac * (resBufL[idx1] - resBufL[idx]);
                outR[i] = resBufR[idx] + frac * (resBufR[idx1] - resBufR[idx]);
                ++written;
            }
            return written;
        }

        const double cutoff = std::min(1.0, outRate / static_cast<double>(srcRate)) * 0.94;
        sincLut.EnsureBuilt(cutoff);

        uint32_t written = 0;
        const float* rL = resBufL.data();
        const float* rR = resBufR.data();
        const int sGotI = static_cast<int>(sGot);
        for (uint32_t i = 0; i < count; ++i) {
            double pos = static_cast<double>(outStart + i) * ratio - static_cast<double>(s0);
            int center = static_cast<int>(std::floor(pos));
            if (center < 0) center = 0;
            if (center >= sGotI) break;
            double frac = std::max(0.0, std::min(0.999999, pos - static_cast<double>(center)));
            int phase = static_cast<int>(frac * static_cast<double>(SincPolyphaseLut::kPhases));
            if (phase >= SincPolyphaseLut::kPhases) phase = SincPolyphaseLut::kPhases - 1;
            const float* taps = sincLut.coeff[phase];

            // Fast interior path: 16 unrolled FMAs, 0 branches, 0 sin/cos, 0 division!
            if (center >= 7 && center + 8 < sGotI) {
                const float* pL = rL + (center - 7);
                const float* pR = rR + (center - 7);
                float sumL = 0.0f, sumR = 0.0f;
                for (int t = 0; t < SincPolyphaseLut::kTaps; ++t) {
                    float h = taps[t];
                    sumL += h * pL[t];
                    sumR += h * pR[t];
                }
                outL[i] = sumL;
                outR[i] = sumR;
            } else {
                float sumL = 0.0f, sumR = 0.0f, sumW = 0.0f;
                for (int t = 0; t < SincPolyphaseLut::kTaps; ++t) {
                    int k = center + t - 7;
                    if (k < 0 || k >= sGotI) continue;
                    float h = taps[t];
                    sumL += h * rL[k];
                    sumR += h * rR[k];
                    sumW += h;
                }
                if (sumW > 1e-6f) {
                    float invW = 1.0f / sumW;
                    outL[i] = sumL * invW;
                    outR[i] = sumR * invW;
                } else {
                    outL[i] = rL[center];
                    outR[i] = rR[center];
                }
            }
            ++written;
        }
        return written;
    }
};

// --- Capture state (lazy heap allocated, freed after anchoring -> 0 B idle RAM!) ---
enum CapState : int { CapIdle = 0, CapArmed = 1, CapFull = 2 };
std::vector<float> g_capBuf;
std::atomic<uint32_t> g_capBufCap{0};
std::atomic<int> g_capState{CapIdle};
std::atomic<uint32_t> g_capFill{0};
std::atomic<uint32_t> g_capTarget{0};
std::atomic<uint32_t> g_capResetEpoch{0};
std::atomic<int> g_capAudioInFlight{0};
uint32_t g_capLastResetEpoch = 0;
uint64_t g_capStartFrame = 0;
uint64_t g_capNextFrame = 0;
uint64_t g_capEpoch = 0;
double g_capRate = 48000.0;

// --- Lazy-allocated lock-free stereo PCM ring (0 B static BSS, 2 MB only while playing!) ---
std::unique_ptr<float[]> g_ringLOwn;
std::unique_ptr<float[]> g_ringROwn;
std::atomic<float*> g_ringLPtr{nullptr};
std::atomic<float*> g_ringRPtr{nullptr};
std::atomic<int> g_ringAudioInFlight{0};
std::atomic<uint64_t> g_ringStart{0};
std::atomic<uint64_t> g_ringEnd{0};
std::atomic<uint64_t> g_readAt{0};

// --- Active replacement coordinates ---
std::atomic<uint64_t> g_generation{1};
std::atomic<bool> g_playing{false};
std::atomic<uint64_t> g_playSessionId{0};
std::atomic<uint64_t> g_playEpoch{0};
std::atomic<uint64_t> g_playSourceStart{0};
std::atomic<uint64_t> g_playAssetStart{0};
std::atomic<uint32_t> g_playGainBits{0};
std::atomic<uint64_t> g_replacedFrames{0};
std::atomic<double> g_playRate{48000.0};
std::atomic<uint64_t> g_latestSourceFrame{0};
std::atomic<uint64_t> g_latestSourceEpoch{0};
std::atomic<uint32_t> g_losslessSpeedBits{0x3F800000u}; // 1.0f
std::atomic<int> g_abxMode{0};
std::atomic<uint32_t> g_playBitDepth{0};
std::atomic<int> g_reanchorReason{0};      // 0=none, 1=paused_or_muted, 2=seek_desync
std::atomic<bool> g_reanchorWaiting{false};
std::atomic<uint64_t> g_audioActiveSeq{0};

// Strictly audio-thread-owned playback & capture state (zero data races!)
uint64_t g_atSessionId = 0;
double g_atVarispeedCursor = 0.0;
bool g_atVarispeedUsed = false;
float g_atCrossfade = 0.0f;
float g_atLiveGain = 1.0f;
float g_atTargetGain = 1.0f;
uint32_t g_atSilentFrames = 0;
uint32_t g_atDesyncFrames = 0;
uint32_t g_capSilentFrames = 0;

// --- Status, Extra Folder Index & Tracked Worker Threads (no static std::thread terminate on DLL unload!) ---
std::mutex g_metaLock;
std::mutex g_ctrlLock;
LosslessStatus g_status;
std::atomic<int> g_activeWorkers{0};
std::atomic<int> g_activeWriters{0};
#ifdef _WIN32
HANDLE g_workerHandle = nullptr;
HANDLE g_writerHandle = nullptr;
#else
std::thread* g_workerThreadPtr = nullptr;
std::thread* g_writerThreadPtr = nullptr;
#endif
std::unordered_map<std::string, std::wstring> g_fileRegistry;

void EnsureRingAllocated() {
    if (!g_ringLOwn) {
        g_ringLOwn.reset(new float[kRingFrames]{});
        g_ringROwn.reset(new float[kRingFrames]{});
        g_ringLPtr.store(g_ringLOwn.get(), std::memory_order_release);
        g_ringRPtr.store(g_ringROwn.get(), std::memory_order_release);
    }
}

void ReleaseIdleRingIfUnused() {
    if (g_playing.load(std::memory_order_acquire) || g_activeWriters.load(std::memory_order_acquire) > 0) return;
    g_ringLPtr.store(nullptr, std::memory_order_release);
    g_ringRPtr.store(nullptr, std::memory_order_release);
    for (int i = 0; i < 40 && g_ringAudioInFlight.load(std::memory_order_acquire) > 0; ++i) SleepMs(2);
    if (g_ringAudioInFlight.load(std::memory_order_acquire) == 0 &&
        !g_playing.load(std::memory_order_acquire) &&
        g_activeWriters.load(std::memory_order_acquire) == 0) {
        g_ringLOwn.reset();
        g_ringROwn.reset();
    }
}

inline uint32_t F2U(float f) { uint32_t u = 0; std::memcpy(&u, &f, 4); return u; }
inline float U2F(uint32_t u) { float f = 0; std::memcpy(&f, &u, 4); return f; }

void SetStatus(const std::string& st, const std::string& err = "") {
    std::lock_guard<std::mutex> lk(g_metaLock);
    g_status.state = st;
    g_status.active = (st == "playing");
    g_status.error = err;
}

float NormalizedMatch(const float* a, const float* b, uint32_t n, float* outGain) {
    double cc = 0.0, aa = 0.0, bb = 0.0;
    for (uint32_t i = 0; i < n; ++i) {
        double va = a[i], vb = b[i];
        cc += va * vb;
        aa += va * va;
        bb += vb * vb;
    }
    if (outGain) *outGain = (bb > 1e-12) ? static_cast<float>(cc / bb) : 1.0f;
    return (aa > 1e-12 && bb > 1e-12) ? static_cast<float>(cc / std::sqrt(aa * bb)) : 0.0f;
}

void SpawnAutoReanchor(const std::string& filename, uint64_t expectedGen);

void RingWriterLoop(std::wstring path, double rate, uint64_t startFrame, uint64_t generation) {
#ifdef _WIN32
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
#endif
    LosslessReader reader;
    if (!reader.Open(path, rate)) {
        LogPrintf("lossless writer: failed to reopen file");
        g_activeWriters.fetch_sub(1, std::memory_order_release);
        return;
    }
    float* ringL = g_ringLPtr.load(std::memory_order_acquire);
    float* ringR = g_ringRPtr.load(std::memory_order_acquire);
    if (!ringL || !ringR) {
        g_activeWriters.fetch_sub(1, std::memory_order_release);
        return;
    }

    std::vector<float> l(kReadChunk), r(kReadChunk);
    uint64_t end = startFrame;
    bool needSeek = true;

    while (g_generation.load(std::memory_order_acquire) == generation &&
           g_reanchorReason.load(std::memory_order_acquire) == 0) {
        uint64_t reading = std::max(g_readAt.load(std::memory_order_relaxed), g_ringStart.load(std::memory_order_relaxed));
        if (reading > end + static_cast<uint64_t>(rate)) {
            // Advance ringStart & ringEnd safely after letting audio reader observe empty range
            end = reading + static_cast<uint64_t>(rate * 0.25);
            g_ringStart.store(end, std::memory_order_release);
            g_ringEnd.store(end, std::memory_order_release);
            needSeek = true;
        }
        // Keep a generous 2-chunk safety margin between writer head and reader tail so overwrites never tear active reads
        if (end + kReadChunk > reading + kRingFrames - (kReadChunk * 2)) {
            SleepMs(20);
            continue;
        }
        uint32_t got = reader.ReadOut(end, kReadChunk, l.data(), r.data(), needSeek);
        if (got == 0) break;
        needSeek = false;

        uint64_t nextEnd = end + got;
        if (nextEnd > kRingFrames - kReadChunk) {
            uint64_t minStart = nextEnd - (kRingFrames - kReadChunk);
            if (g_ringStart.load(std::memory_order_relaxed) < minStart) {
                g_ringStart.store(minStart, std::memory_order_release);
            }
        }
        uint32_t idx = static_cast<uint32_t>(end & kRingMask);
        uint32_t first = std::min(got, kRingFrames - idx);
        std::memcpy(ringL + idx, l.data(), first * sizeof(float));
        std::memcpy(ringR + idx, r.data(), first * sizeof(float));
        if (got > first) {
            std::memcpy(ringL, l.data() + first, (got - first) * sizeof(float));
            std::memcpy(ringR, r.data() + first, (got - first) * sizeof(float));
        }
        end = nextEnd;
        g_ringEnd.store(end, std::memory_order_release);
    }

    // If we reached EOF cleanly (no pause/seek), wait for the audio thread to drain the remaining ring.
    if (g_generation.load(std::memory_order_acquire) == generation &&
        g_reanchorReason.load(std::memory_order_acquire) == 0) {
        while (g_generation.load(std::memory_order_acquire) == generation &&
               g_reanchorReason.load(std::memory_order_acquire) == 0 &&
               g_readAt.load(std::memory_order_relaxed) + 2048 < g_ringEnd.load(std::memory_order_relaxed)) {
            SleepMs(20);
        }
    }

    int reason = g_reanchorReason.exchange(0, std::memory_order_acq_rel);
    if (reason != 0 && g_generation.load(std::memory_order_acquire) == generation) {
        std::string reanchorFile;
        {
            std::lock_guard<std::mutex> lk(g_metaLock);
            reanchorFile = g_status.file;
        }
        if (reason == 1) {
            LogPrintf("lossless writer: paused/muted silence detected, waiting for audio resume to re-anchor '%s'", reanchorFile.c_str());
            SetStatus("paused");
            uint64_t startSeq = g_audioActiveSeq.load(std::memory_order_acquire);
            g_reanchorWaiting.store(true, std::memory_order_release);
            while (g_generation.load(std::memory_order_acquire) == generation) {
                if (g_audioActiveSeq.load(std::memory_order_acquire) != startSeq) break;
                SleepMs(40);
            }
            g_reanchorWaiting.store(false, std::memory_order_release);
        } else {
            LogPrintf("lossless writer: seek/desync detected, re-anchoring '%s'", reanchorFile.c_str());
            SetStatus("capturing");
        }
        if (g_generation.load(std::memory_order_acquire) == generation && !reanchorFile.empty()) {
            SpawnAutoReanchor(reanchorFile, generation);
        }
        g_activeWriters.fetch_sub(1, std::memory_order_release);
        return;
    }

    if (g_generation.load(std::memory_order_acquire) == generation) {
        g_playing.store(false, std::memory_order_release);
        SetStatus("idle");
    }
    g_activeWriters.fetch_sub(1, std::memory_order_release);
}

#ifdef _WIN32
struct WriterArgs {
    std::wstring path;
    double rate;
    uint64_t startFrame;
    uint64_t generation;
};
DWORD WINAPI RingWriterThreadProc(LPVOID lp) {
    std::unique_ptr<WriterArgs> a(static_cast<WriterArgs*>(lp));
    RingWriterLoop(std::move(a->path), a->rate, a->startFrame, a->generation);
    return 0;
}
#endif

void JoinWriterLocked() {
#ifdef _WIN32
    if (g_writerHandle) {
        WaitForSingleObject(g_writerHandle, 2000);
        CloseHandle(g_writerHandle);
        g_writerHandle = nullptr;
    }
#else
    if (g_writerThreadPtr) {
        if (g_writerThreadPtr->joinable()) g_writerThreadPtr->join();
        delete g_writerThreadPtr;
        g_writerThreadPtr = nullptr;
    }
#endif
}

void JoinWorkerLocked() {
#ifdef _WIN32
    if (g_workerHandle) {
        WaitForSingleObject(g_workerHandle, 2500);
        CloseHandle(g_workerHandle);
        g_workerHandle = nullptr;
    }
#else
    if (g_workerThreadPtr) {
        if (g_workerThreadPtr->joinable()) g_workerThreadPtr->join();
        delete g_workerThreadPtr;
        g_workerThreadPtr = nullptr;
    }
#endif
}

std::wstring ResolveRegisteredOrPrimaryPath(const std::string& filename) {
    {
        std::lock_guard<std::mutex> lk(g_metaLock);
        auto it = g_fileRegistry.find(filename);
        if (it != g_fileRegistry.end()) return it->second;
    }
    std::string cleanName;
    for (char ch : filename) {
        if (ch == '/' || ch == '\\' || ch == ':' || static_cast<unsigned char>(ch) < 32) continue;
        cleanName.push_back(ch);
    }
    if (cleanName.empty() || cleanName == "." || cleanName == "..") return {};
    std::wstring wname = Utf8ToW(cleanName);
    if (wname.empty()) return {};
#ifdef _WIN32
    return GetLosslessDirectory() + L"\\" + wname;
#else
    return GetLosslessDirectory() + L"/" + wname;
#endif
}

void WaitCapAudioQuiescent() {
    g_capState.store(CapIdle, std::memory_order_release);
    for (int i = 0; i < 40 && g_capAudioInFlight.load(std::memory_order_acquire) > 0; ++i) {
        SleepMs(2);
    }
}

void AnchorWorkerLoop(std::string filename, double hintSec, uint64_t gen) {
#ifdef _WIN32
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
#endif
    struct WorkerGuard {
        ~WorkerGuard() { g_activeWorkers.fetch_sub(1, std::memory_order_release); }
    } wg;

    while (g_activeWriters.load(std::memory_order_acquire) > 0) {
        if (g_generation.load(std::memory_order_acquire) != gen) return;
        SleepMs(5);
    }

    std::wstring fullPath = ResolveRegisteredOrPrimaryPath(filename);
    if (fullPath.empty()) {
        SetStatus("error", "Invalid lossless filename");
        return;
    }

    {
        std::lock_guard<std::mutex> lk(g_metaLock);
        g_status = LosslessStatus{};
        g_status.state = "capturing";
        g_status.file = filename;
    }

    // Wait for audio thread quiescence before touching g_capBuf!
    WaitCapAudioQuiescent();
    const uint32_t capCapacity = static_cast<uint32_t>(kAnchorSeconds * 192000.0);
    if (g_capBuf.size() < capCapacity) {
        g_capBuf.assign(capCapacity, 0.0f);
    }
    g_capBufCap.store(static_cast<uint32_t>(g_capBuf.size()), std::memory_order_release);
    g_capFill.store(0, std::memory_order_release);
    g_capTarget.store(0, std::memory_order_release);
    g_capState.store(CapArmed, std::memory_order_release);

    for (int i = 0; i < 180; ++i) {
        if (g_generation.load(std::memory_order_acquire) != gen) {
            WaitCapAudioQuiescent();
            g_capBuf.clear(); g_capBuf.shrink_to_fit();
            g_capBufCap.store(0, std::memory_order_release);
            return;
        }
        if (g_capState.load(std::memory_order_acquire) == CapFull) break;
        SleepMs(50);
    }
    if (g_capState.load(std::memory_order_acquire) != CapFull) {
        WaitCapAudioQuiescent();
        g_capBuf.clear(); g_capBuf.shrink_to_fit();
        g_capBufCap.store(0, std::memory_order_release);
        SetStatus("error", "Play the track for at least 3 seconds to anchor Lossless");
        return;
    }

    // Copy capture buffer locally and free g_capBuf right after!
    WaitCapAudioQuiescent();
    const double rate = g_capRate;
    const uint32_t capLen = g_capTarget.load(std::memory_order_acquire);
    if (capLen == 0 || capLen > g_capBuf.size()) {
        SetStatus("error", "Invalid capture window");
        return;
    }
    std::vector<float> capLocal(g_capBuf.begin(), g_capBuf.begin() + capLen);
    g_capBuf.clear(); g_capBuf.shrink_to_fit();
    g_capBufCap.store(0, std::memory_order_release);

    SetStatus("matching");

    LosslessReader reader;
    if (!reader.Open(fullPath, rate)) {
        SetStatus("error", "Could not decode FLAC/WAV file");
        return;
    }
    if (reader.outTotalFrames <= capLen) {
        SetStatus("error", "FLAC file is shorter than capture window");
        return;
    }

    {
        std::lock_guard<std::mutex> lk(g_metaLock);
        g_status.fileSampleRate = reader.srcRate;
        g_status.fileBitDepth = reader.bitDepth;
        g_status.fileChannels = reader.channels;
    }

    uint32_t capCoarseN = capLen / kCoarseFactor;
    if (capCoarseN < 16) {
        SetStatus("error", "Capture window too short");
        return;
    }
    std::vector<float> capCoarse(capCoarseN, 0.0f);
    double capE = 0.0;
    for (uint32_t i = 0; i < capCoarseN; ++i) {
        float s = 0.0f;
        for (uint32_t k = 0; k < kCoarseFactor; ++k) s += capLocal[i * kCoarseFactor + k];
        float v = s / static_cast<float>(kCoarseFactor);
        capCoarse[i] = v;
        capE += static_cast<double>(v) * v;
    }
    if (capE < 1e-9) {
        SetStatus("no_match", "Captured audio was silent");
        return;
    }

    // Decode and search ONLY a requested frame window [winStart, winEnd), collecting top 3 distinct peaks.
    struct CoarsePeak { uint64_t frame = 0; float score = -2.0f; };
    auto searchWindow = [&](uint64_t winStart, uint64_t winEnd, std::vector<CoarsePeak>& topPeaks) -> float {
        topPeaks.clear();
        winStart = (winStart / kCoarseFactor) * kCoarseFactor;
        winEnd = std::min(winEnd, reader.outTotalFrames);
        if (winEnd <= winStart) return 0.0f;
        uint64_t coarseN = (winEnd - winStart) / kCoarseFactor;
        if (coarseN <= capCoarseN) return 0.0f;

        std::vector<float> coarse(static_cast<size_t>(coarseN), 0.0f);
        std::vector<float> tmpL(kReadChunk), tmpR(kReadChunk);
        uint64_t at = winStart;
        uint64_t outIdx = 0;
        float accum = 0.0f;
        uint32_t accCnt = 0;
        bool firstSeek = true;
        while (at < winEnd && outIdx < coarseN) {
            if (g_generation.load(std::memory_order_acquire) != gen) return 0.0f;
            uint32_t want = static_cast<uint32_t>(std::min<uint64_t>(kReadChunk, winEnd - at));
            uint32_t got = reader.ReadOut(at, want, tmpL.data(), tmpR.data(), firstSeek, true);
            firstSeek = false;
            if (got == 0) break;
            for (uint32_t i = 0; i < got; ++i) {
                accum += 0.5f * (tmpL[i] + tmpR[i]);
                if (++accCnt == kCoarseFactor) {
                    if (outIdx < coarseN) coarse[static_cast<size_t>(outIdx++)] = accum / static_cast<float>(kCoarseFactor);
                    accum = 0.0f;
                    accCnt = 0;
                }
            }
            at += got;
        }
        if (outIdx <= capCoarseN) return 0.0f;

        uint64_t lags = outIdx - capCoarseN + 1;
        auto calcWinE = [&](uint64_t lagPos) -> double {
            double e = 0.0;
            const float* fp = coarse.data() + static_cast<size_t>(lagPos);
            for (uint32_t k = 0; k < capCoarseN; ++k) e += static_cast<double>(fp[k]) * fp[k];
            return e;
        };
        double winE = calcWinE(0);
        const uint64_t minSep = static_cast<uint64_t>(rate * 2.0);
        for (uint64_t lag = 0; lag < lags; ++lag) {
            if ((lag & 255u) == 0 && g_generation.load(std::memory_order_acquire) != gen) return 0.0f;
            if ((lag & 1023u) == 0 && lag > 0) winE = calcWinE(lag);
            if (winE > 1e-9) {
                double dot = 0.0;
                const float* fp = coarse.data() + static_cast<size_t>(lag);
                for (uint32_t k = 0; k < capCoarseN; ++k) dot += static_cast<double>(fp[k]) * capCoarse[k];
                float score = static_cast<float>(dot / std::sqrt(winE * capE));
                uint64_t fpos = winStart + lag * kCoarseFactor;
                bool merged = false;
                for (auto& pk : topPeaks) {
                    uint64_t d = (fpos > pk.frame) ? (fpos - pk.frame) : (pk.frame - fpos);
                    if (d < minSep) {
                        if (score > pk.score) { pk.score = score; pk.frame = fpos; }
                        merged = true;
                        break;
                    }
                }
                if (!merged) {
                    if (topPeaks.size() < 3) {
                        topPeaks.push_back({ fpos, score });
                    } else {
                        size_t minI = 0;
                        for (size_t k = 1; k < topPeaks.size(); ++k) {
                            if (topPeaks[k].score < topPeaks[minI].score) minI = k;
                        }
                        if (score > topPeaks[minI].score) topPeaks[minI] = { fpos, score };
                    }
                }
            }
            if (lag + capCoarseN < outIdx) {
                double add = coarse[static_cast<size_t>(lag + capCoarseN)];
                double sub = coarse[static_cast<size_t>(lag)];
                winE += add * add - sub * sub;
                if (winE < 0.0) winE = 0.0;
            }
        }
        std::sort(topPeaks.begin(), topPeaks.end(), [](const CoarsePeak& a, const CoarsePeak& b) { return a.score > b.score; });
        return topPeaks.empty() ? 0.0f : topPeaks[0].score;
    };

    auto fineAlignPeaks = [&](const std::vector<CoarsePeak>& peaks, float& outBestScore, int64_t& outBestLag, float& outGain) -> bool {
        outBestScore = -2.0f;
        outBestLag = 0;
        outGain = 1.0f;
        bool anyRead = false;
        for (const auto& pk : peaks) {
            if (g_generation.load(std::memory_order_acquire) != gen) return false;
            int64_t refLo = std::max<int64_t>(0, static_cast<int64_t>(pk.frame) - 64);
            int64_t refHi = std::min<int64_t>(static_cast<int64_t>(reader.outTotalFrames) - static_cast<int64_t>(capLen),
                                              static_cast<int64_t>(pk.frame) + 64);
            if (refHi < refLo) continue;
            uint32_t span = static_cast<uint32_t>(refHi - refLo) + capLen;
            std::vector<float> fineL(span), fineR(span), fineMono(span);
            uint32_t gotFine = reader.ReadOut(static_cast<uint64_t>(refLo), span, fineL.data(), fineR.data(), true);
            if (gotFine < capLen) continue;
            anyRead = true;
            for (uint32_t i = 0; i < gotFine; ++i) fineMono[i] = 0.5f * (fineL[i] + fineR[i]);

            float localBest = -2.0f;
            int64_t localLag = refLo;
            uint32_t maxLag = gotFine - capLen;
            for (uint32_t l = 0; l <= maxLag; ++l) {
                float sc = NormalizedMatch(capLocal.data(), fineMono.data() + l, capLen, nullptr);
                if (sc > localBest) { localBest = sc; localLag = refLo + static_cast<int64_t>(l); }
            }
            if (localBest > outBestScore) {
                outBestScore = localBest;
                outBestLag = localLag;
                float g = 1.0f;
                NormalizedMatch(capLocal.data(), fineMono.data() + static_cast<size_t>(localLag - refLo), capLen, &g);
                outGain = g;
            }
            if (outBestScore >= 0.94f) break; // Exact lock found
        }
        return anyRead;
    };

    std::vector<CoarsePeak> peaks;
    float bestScore = -2.0f;
    int64_t bestLag = 0;
    float gainMatch = 1.0f;
    bool searchedFull = false;
    bool anyFine = false;

    if (hintSec >= 0.0) {
        uint64_t lo = (hintSec > 14.0) ? static_cast<uint64_t>((hintSec - 14.0) * rate) : 0;
        uint64_t hi = std::min(reader.outTotalFrames, static_cast<uint64_t>((hintSec + 16.0 + kAnchorSeconds) * rate));
        float coarseScore = searchWindow(lo, hi, peaks);
        if (coarseScore >= 0.90f && !peaks.empty()) {
            anyFine = fineAlignPeaks(peaks, bestScore, bestLag, gainMatch);
        }
    }

    // Always fall back to full-track search if hint window was stale or failed fine alignment!
    if (bestScore < kMinMatchScore && g_generation.load(std::memory_order_acquire) == gen) {
        searchedFull = true;
        searchWindow(0, reader.outTotalFrames, peaks);
        if (!peaks.empty()) {
            float fullScore = -2.0f, fullGain = 1.0f;
            int64_t fullLag = 0;
            if (fineAlignPeaks(peaks, fullScore, fullLag, fullGain)) {
                anyFine = true;
                if (fullScore > bestScore) {
                    bestScore = fullScore;
                    bestLag = fullLag;
                    gainMatch = fullGain;
                }
            }
        }
    }

    if (g_generation.load(std::memory_order_acquire) != gen) return;
    if (!anyFine) {
        SetStatus("no_match", "Playback position out of range for FLAC file");
        return;
    }

    // Allow full dynamic volume range down to 0.2% (no 0.25 floor jump!) while guarding extreme amplification
    gainMatch = std::max(0.002f, std::min(3.0f, gainMatch));

    LogPrintf("lossless anchor: file=%s match=%.4f lag=%.3fs gain=%.3f full=%d (%uHz/%ubit)",
              filename.c_str(), bestScore, static_cast<double>(bestLag) / rate, gainMatch,
              searchedFull ? 1 : 0, reader.srcRate, reader.bitDepth);

    if (bestScore < kMinMatchScore) {
        char msg[128];
        snprintf(msg, sizeof(msg), "Track mismatch (correlation %.2f < %.2f)", bestScore, kMinMatchScore);
        SetStatus("no_match", msg);
        return;
    }

    if (g_generation.load(std::memory_order_acquire) != gen) return;

    // Lazily allocate the 2 MB stereo PCM ring only once we have a verified anchor match!
    EnsureRingAllocated();

    uint64_t liveEpoch = g_latestSourceEpoch.load(std::memory_order_acquire);
    uint64_t liveSrc = g_latestSourceFrame.load(std::memory_order_acquire);
    uint64_t delta = (liveEpoch == g_capEpoch && liveSrc >= g_capStartFrame)
                         ? (liveSrc - g_capStartFrame)
                         : (g_capNextFrame - g_capStartFrame);
    uint64_t cushion = static_cast<uint64_t>(rate * 0.05);
    uint64_t startAssetNow = static_cast<uint64_t>(bestLag) + (delta > cushion ? (delta - cushion) : 0);
    g_ringStart.store(startAssetNow, std::memory_order_release);
    g_ringEnd.store(startAssetNow, std::memory_order_release);
    g_readAt.store(startAssetNow, std::memory_order_release);
    g_replacedFrames.store(0, std::memory_order_release);

    g_playEpoch.store(g_capEpoch, std::memory_order_relaxed);
    g_playSourceStart.store(g_capStartFrame, std::memory_order_relaxed);
    g_playAssetStart.store(static_cast<uint64_t>(bestLag), std::memory_order_relaxed);
    g_playGainBits.store(F2U(gainMatch), std::memory_order_relaxed);
    g_playRate.store(rate, std::memory_order_relaxed);
    g_playSessionId.fetch_add(1, std::memory_order_release);

    {
        std::lock_guard<std::mutex> lk(g_ctrlLock);
        if (g_generation.load(std::memory_order_acquire) != gen) return;
        JoinWriterLocked();
        g_activeWriters.fetch_add(1, std::memory_order_release);
#ifdef _WIN32
        auto* wa = new WriterArgs{ fullPath, rate, startAssetNow, gen };
        g_writerHandle = CreateThread(nullptr, 0, RingWriterThreadProc, wa, 0, nullptr);
        if (!g_writerHandle) {
            delete wa;
            g_activeWriters.fetch_sub(1, std::memory_order_release);
            SetStatus("error", "Failed to start lossless reader thread");
            return;
        }
#else
        g_writerThreadPtr = new std::thread(RingWriterLoop, fullPath, rate, startAssetNow, gen);
#endif
    }

    for (int i = 0; i < 40 && g_ringEnd.load(std::memory_order_acquire) <= startAssetNow; ++i) {
        if (g_generation.load(std::memory_order_acquire) != gen) return;
        if (g_activeWriters.load(std::memory_order_acquire) == 0) break;
        SleepMs(10);
    }

    // Re-check generation AND verify writer actually populated ring before reporting "playing"!
    if (g_generation.load(std::memory_order_acquire) != gen) return;
    if (g_ringEnd.load(std::memory_order_acquire) <= startAssetNow) {
        SetStatus("error", "Failed to prefill lossless audio buffer");
        return;
    }

    {
        std::lock_guard<std::mutex> lk(g_metaLock);
        g_status.active = true;
        g_status.state = "playing";
        g_status.matchScore = bestScore;
        g_status.gain = gainMatch;
        g_status.error.clear();
    }
    g_playBitDepth.store(reader.bitDepth ? reader.bitDepth : 16u, std::memory_order_release);
    g_playing.store(true, std::memory_order_release);
}

#ifdef _WIN32
struct AnchorArgs {
    std::string filename;
    double hintSec;
    uint64_t gen;
};
DWORD WINAPI AnchorWorkerThreadProc(LPVOID lp) {
    std::unique_ptr<AnchorArgs> a(static_cast<AnchorArgs*>(lp));
    AnchorWorkerLoop(std::move(a->filename), a->hintSec, a->gen);
    return 0;
}

struct ReanchorArgs {
    std::string filename;
    uint64_t expectedGen;
};
DWORD WINAPI AutoReanchorThreadProc(LPVOID lp) {
    std::unique_ptr<ReanchorArgs> a(static_cast<ReanchorArgs*>(lp));
    std::lock_guard<std::mutex> lk(g_ctrlLock);
    if (g_generation.load(std::memory_order_acquire) != a->expectedGen) return 0;
    JoinWorkerLocked();
    JoinWriterLocked();
    if (g_generation.load(std::memory_order_acquire) != a->expectedGen) return 0;
    uint64_t gen = g_generation.fetch_add(1, std::memory_order_acq_rel) + 1;
    g_reanchorReason.store(0, std::memory_order_release);
    g_activeWorkers.fetch_add(1, std::memory_order_release);
    auto* aa = new AnchorArgs{ a->filename, -1.0, gen };
    g_workerHandle = CreateThread(nullptr, 0, AnchorWorkerThreadProc, aa, 0, nullptr);
    if (!g_workerHandle) {
        delete aa;
        g_activeWorkers.fetch_sub(1, std::memory_order_release);
    }
    return 0;
}
#endif

void SpawnAutoReanchor(const std::string& filename, uint64_t expectedGen) {
#ifdef _WIN32
    auto* ra = new ReanchorArgs{ filename, expectedGen };
    HANDLE h = CreateThread(nullptr, 0, AutoReanchorThreadProc, ra, 0, nullptr);
    if (h) CloseHandle(h);
    else delete ra;
#else
    std::thread([filename, expectedGen]() {
        std::lock_guard<std::mutex> lk(g_ctrlLock);
        if (g_generation.load(std::memory_order_acquire) != expectedGen) return;
        JoinWorkerLocked();
        JoinWriterLocked();
        if (g_generation.load(std::memory_order_acquire) != expectedGen) return;
        uint64_t gen = g_generation.fetch_add(1, std::memory_order_acq_rel) + 1;
        g_reanchorReason.store(0, std::memory_order_release);
        g_activeWorkers.fetch_add(1, std::memory_order_release);
        g_workerThreadPtr = new std::thread(AnchorWorkerLoop, filename, -1.0, gen);
    }).detach();
#endif
}

void ScanDirectoryLossless(const std::wstring& dir, const std::string& folderTag, bool deletable, int depth,
                           std::vector<LosslessFileInfo>& out,
                           std::unordered_map<std::string, std::wstring>& reg) {
    if (depth > 2 || out.size() >= 600) return;
#ifdef _WIN32
    WIN32_FIND_DATAW fd{};
    HANDLE h = FindFirstFileW((dir + L"\\*").c_str(), &fd);
    if (h == INVALID_HANDLE_VALUE) return;
    do {
        if (wcscmp(fd.cFileName, L".") == 0 || wcscmp(fd.cFileName, L"..") == 0) continue;
        std::wstring full = dir + L"\\" + fd.cFileName;
        if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
            if (depth < 2) ScanDirectoryLossless(full, folderTag, deletable, depth + 1, out, reg);
            continue;
        }
        if (!LosslessReader::HasExtI(full, L".flac") && !LosslessReader::HasExtI(full, L".wav")) continue;
        std::string base = WToUtf8(fd.cFileName);
        if (base.empty()) continue;
        std::string key = base;
        if (reg.count(key)) key = "[" + folderTag + "] " + base;
        if (reg.count(key)) continue;

        LosslessFileInfo info;
        info.name = key;
        info.folder = folderTag;
        info.deletable = deletable;
        info.sizeBytes = (static_cast<uint64_t>(fd.nFileSizeHigh) << 32) | fd.nFileSizeLow;
        LosslessReader r;
        if (r.Open(full, 48000.0)) {
            info.sampleRate = r.srcRate;
            info.bitDepth = r.bitDepth;
            info.channels = r.channels;
            info.durationSec = r.srcRate ? static_cast<double>(r.srcTotalFrames) / r.srcRate : 0.0;
        }
        reg[key] = full;
        out.push_back(std::move(info));
    } while (FindNextFileW(h, &fd) && out.size() < 600);
    FindClose(h);
#else
    std::string dir8 = WToUtf8(dir);
    DIR* d = opendir(dir8.c_str());
    if (!d) return;
    while (auto* ent = readdir(d)) {
        if (out.size() >= 600) break;
        std::string name(ent->d_name);
        if (name == "." || name == "..") continue;
        std::string full8 = dir8 + "/" + name;
        struct stat st{};
        if (stat(full8.c_str(), &st) != 0) continue;
        std::wstring fullW = Utf8ToW(full8);
        if (S_ISDIR(st.st_mode)) {
            if (depth < 2) ScanDirectoryLossless(fullW, folderTag, deletable, depth + 1, out, reg);
            continue;
        }
        if (!LosslessReader::HasExtI(fullW, L".flac") && !LosslessReader::HasExtI(fullW, L".wav")) continue;
        std::string key = name;
        if (reg.count(key)) key = "[" + folderTag + "] " + name;
        if (reg.count(key)) continue;

        LosslessFileInfo info;
        info.name = key;
        info.folder = folderTag;
        info.deletable = deletable;
        info.sizeBytes = static_cast<uint64_t>(st.st_size);
        LosslessReader r;
        if (r.Open(fullW, 48000.0)) {
            info.sampleRate = r.srcRate;
            info.bitDepth = r.bitDepth;
            info.channels = r.channels;
            info.durationSec = r.srcRate ? static_cast<double>(r.srcTotalFrames) / r.srcRate : 0.0;
        }
        reg[key] = fullW;
        out.push_back(std::move(info));
    }
    closedir(d);
#endif
}

std::wstring GetExtraDirsFilePath() {
#ifdef _WIN32
    return GetConfigDirectory() + L"\\extra_lossless_dirs.txt";
#else
    return GetConfigDirectory() + L"/extra_lossless_dirs.txt";
#endif
}

} // namespace

std::wstring GetLosslessDirectory() {
#ifdef _WIN32
    std::wstring dir = GetConfigDirectory() + L"\\lossless";
    CreateDirectoryW(dir.c_str(), nullptr);
    return dir;
#else
    std::wstring dir = GetConfigDirectory() + L"/lossless";
    std::string d8 = WToUtf8(dir);
    mkdir(d8.c_str(), 0755);
    return dir;
#endif
}

std::vector<std::string> GetExtraLosslessDirs() {
    std::vector<std::string> dirs;
#ifdef _WIN32
    // Pass std::wstring directly on MSVC so non-ASCII Windows usernames work!
    std::ifstream fin(GetExtraDirsFilePath());
#else
    std::ifstream fin(WToUtf8(GetExtraDirsFilePath()));
#endif
    if (!fin) return dirs;
    std::string line;
    while (std::getline(fin, line) && dirs.size() < 12) {
        while (!line.empty() && (line.back() == '\r' || line.back() == '\n' || line.back() == ' ')) line.pop_back();
        if (!line.empty()) dirs.push_back(std::move(line));
    }
    return dirs;
}

bool SetExtraLosslessDirs(const std::vector<std::string>& dirs) {
#ifdef _WIN32
    std::ofstream fout(GetExtraDirsFilePath(), std::ios::trunc);
#else
    std::ofstream fout(WToUtf8(GetExtraDirsFilePath()), std::ios::trunc);
#endif
    if (!fout) return false;
    size_t written = 0;
    for (const auto& d : dirs) {
        if (written >= 12) break;
        std::string clean;
        for (char c : d) {
            if (c != '\r' && c != '\n') clean.push_back(c);
        }
        while (!clean.empty() && (clean.back() == '\\' || clean.back() == '/' || clean.back() == ' ')) clean.pop_back();
        if (clean.empty()) continue;
        fout << clean << "\n";
        ++written;
    }
    return true;
}

std::vector<LosslessFileInfo> ListLosslessFiles() {
    std::vector<LosslessFileInfo> out;
    std::unordered_map<std::string, std::wstring> reg;
    ScanDirectoryLossless(GetLosslessDirectory(), "default", true, 0, out, reg);

    auto extras = GetExtraLosslessDirs();
    for (size_t i = 0; i < extras.size(); ++i) {
        std::wstring wd = Utf8ToW(extras[i]);
        if (!wd.empty()) {
            ScanDirectoryLossless(wd, "dir" + std::to_string(i + 1), false, 0, out, reg);
        }
    }

    {
        std::lock_guard<std::mutex> lk(g_metaLock);
        g_fileRegistry = std::move(reg);
    }

    std::sort(out.begin(), out.end(), [](const auto& a, const auto& b) { return a.name < b.name; });
    return out;
}

bool StartLosslessAnchor(const std::string& filename, double hintSec) {
    StopLossless();
    std::lock_guard<std::mutex> lk(g_ctrlLock);
    JoinWorkerLocked();
    JoinWriterLocked();
    uint64_t gen = g_generation.fetch_add(1, std::memory_order_acq_rel) + 1;
    g_activeWorkers.fetch_add(1, std::memory_order_release);
#ifdef _WIN32
    auto* aa = new AnchorArgs{ filename, hintSec, gen };
    g_workerHandle = CreateThread(nullptr, 0, AnchorWorkerThreadProc, aa, 0, nullptr);
    if (!g_workerHandle) {
        delete aa;
        g_activeWorkers.fetch_sub(1, std::memory_order_release);
        return false;
    }
#else
    g_workerThreadPtr = new std::thread(AnchorWorkerLoop, filename, hintSec, gen);
#endif
    return true;
}

void StopLossless() {
    g_generation.fetch_add(1, std::memory_order_acq_rel);
    g_playing.store(false, std::memory_order_release);
    g_reanchorReason.store(0, std::memory_order_release);
    g_reanchorWaiting.store(false, std::memory_order_release);
    g_capState.store(CapIdle, std::memory_order_release);
    {
        std::lock_guard<std::mutex> lk(g_metaLock);
        g_status.active = false;
        if (g_status.state == "playing" || g_status.state == "capturing" ||
            g_status.state == "matching" || g_status.state == "paused") {
            g_status.state = "idle";
        }
    }
}

bool DeleteLosslessFile(const std::string& filename) {
    std::string cleanName;
    for (char ch : filename) {
        if (ch == '/' || ch == '\\' || ch == ':' || static_cast<unsigned char>(ch) < 32) continue;
        cleanName.push_back(ch);
    }
    if (cleanName.empty() || cleanName == "." || cleanName == "..") return false;
    std::wstring wname = Utf8ToW(cleanName);
    if (wname.empty()) return false;

    bool isCurrent = false;
    {
        std::lock_guard<std::mutex> lk(g_metaLock);
        isCurrent = (g_status.file == cleanName || g_status.file == filename);
    }
    if (isCurrent) {
        StopLossless();
        std::lock_guard<std::mutex> lk(g_ctrlLock);
        JoinWorkerLocked();
        JoinWriterLocked();
        ReleaseIdleRingIfUnused();
    }

#ifdef _WIN32
    std::wstring fullPath = GetLosslessDirectory() + L"\\" + wname;
    return DeleteFileW(fullPath.c_str()) != FALSE;
#else
    std::string fullPath = WToUtf8(GetLosslessDirectory()) + "/" + cleanName;
    return std::remove(fullPath.c_str()) == 0;
#endif
}

void SetLosslessSpeed(float speed) {
    if (!std::isfinite(speed)) speed = 1.0f;
    speed = std::max(0.5f, std::min(2.0f, speed));
    g_losslessSpeedBits.store(F2U(speed), std::memory_order_release);
}

void SetLosslessAbxMode(int mode) {
    if (mode < 0 || mode > 2) mode = 0;
    g_abxMode.store(mode, std::memory_order_release);
}

int GetLosslessAbxMode() {
    return g_abxMode.load(std::memory_order_acquire);
}

bool IsLosslessPlaying() {
    return g_playing.load(std::memory_order_acquire);
}

uint32_t GetLosslessActiveBitDepth() {
    if (!g_playing.load(std::memory_order_acquire)) return 0;
    if (g_abxMode.load(std::memory_order_acquire) == 1) return 0;
    uint32_t bits = g_playBitDepth.load(std::memory_order_acquire);
    return bits ? bits : 16u;
}

void NotifyLosslessSourceReset(uint64_t) {
    // Signal audio thread atomically instead of racing on g_capFill / g_varispeedActive
    g_capResetEpoch.fetch_add(1, std::memory_order_release);
    g_playSessionId.fetch_add(1, std::memory_order_release);
    if (g_playing.load(std::memory_order_acquire) ||
        g_reanchorReason.load(std::memory_order_acquire) != 0 ||
        g_reanchorWaiting.load(std::memory_order_acquire)) {
        StopLossless();
    }
}

void ProcessLosslessOnAudioThread(float* interleaved, uint32_t frames, uint32_t strideChannels,
                                  double sampleRate, uint64_t sourceEpoch, uint64_t sourceFrame,
                                  bool inputIsSilent) {
    if (!interleaved || frames == 0 || strideChannels < 1) return;
    const bool stereo = (strideChannels >= 2);
    if (!inputIsSilent) {
        g_latestSourceEpoch.store(sourceEpoch, std::memory_order_relaxed);
        g_latestSourceFrame.store(sourceFrame + frames, std::memory_order_release);
        // Wake paused auto-reanchor writer as soon as real non-zero PCM resumes!
        if (g_reanchorWaiting.load(std::memory_order_relaxed)) {
            for (uint32_t i = 0; i < frames; ++i) {
                const float* fp = interleaved + static_cast<size_t>(i) * strideChannels;
                float a = std::fabs(fp[0]);
                if (stereo) a = std::max(a, std::fabs(fp[1]));
                if (a > 1e-4f) {
                    g_audioActiveSeq.fetch_add(1, std::memory_order_release);
                    break;
                }
            }
        }
    }

    // Safe capture path: in-flight counter + strict bounds check + mid-capture silence guard!
    if (!inputIsSilent && g_capState.load(std::memory_order_acquire) == CapArmed) {
        g_capAudioInFlight.fetch_add(1, std::memory_order_acquire);
        if (g_capState.load(std::memory_order_acquire) == CapArmed) {
            const uint32_t bufCap = g_capBufCap.load(std::memory_order_acquire);
            uint32_t fill = g_capFill.load(std::memory_order_relaxed);
            uint32_t curReset = g_capResetEpoch.load(std::memory_order_acquire);
            if (curReset != g_capLastResetEpoch) {
                g_capLastResetEpoch = curReset;
                fill = 0;
                g_capSilentFrames = 0;
            }
            if (fill > 0 && (sourceFrame != g_capNextFrame || sourceEpoch != g_capEpoch || std::fabs(sampleRate - g_capRate) > 1.0)) {
                fill = 0;
                g_capSilentFrames = 0;
            }
            float blkPeak = 0.0f;
            for (uint32_t i = 0; i < frames; ++i) {
                const float* fp = interleaved + static_cast<size_t>(i) * strideChannels;
                float a = std::fabs(fp[0]);
                if (stereo) a = std::max(a, std::fabs(fp[1]));
                if (a > blkPeak) blkPeak = a;
            }
            // If user paused or Mystify buffered zeros mid-capture (>40ms), restart capture cleanly.
            if (fill > 0) {
                if (blkPeak < 1e-5f) {
                    g_capSilentFrames += frames;
                    if (g_capSilentFrames > static_cast<uint32_t>(sampleRate * 0.04)) {
                        fill = 0;
                        g_capSilentFrames = 0;
                        g_capFill.store(0, std::memory_order_release);
                    }
                } else {
                    g_capSilentFrames = 0;
                }
            }
            uint32_t target = g_capTarget.load(std::memory_order_relaxed);
            bool ready = (bufCap > 0);
            if (ready && fill == 0) {
                if (blkPeak < 1e-4f) {
                    ready = false;
                } else {
                    g_capStartFrame = sourceFrame;
                    g_capEpoch = sourceEpoch;
                    g_capRate = sampleRate;
                    g_capSilentFrames = 0;
                    uint32_t want = static_cast<uint32_t>(kAnchorSeconds * std::min(sampleRate, 192000.0));
                    if (want > bufCap) want = bufCap;
                    target = want;
                    g_capTarget.store(target, std::memory_order_release);
                }
            }
            if (ready && target > 0 && fill < target && fill < bufCap) {
                uint32_t avail = std::min(target, bufCap) - fill;
                uint32_t take = std::min(frames, avail);
                for (uint32_t i = 0; i < take; ++i) {
                    const float* fp = interleaved + static_cast<size_t>(i) * strideChannels;
                    float l = std::isfinite(fp[0]) ? fp[0] : 0.0f;
                    float r = (stereo && std::isfinite(fp[1])) ? fp[1] : l;
                    g_capBuf[fill + i] = 0.5f * (l + r);
                }
                g_capNextFrame = sourceFrame + frames;
                fill += take;
                g_capFill.store(fill, std::memory_order_release);
                if (fill >= target) {
                    g_capState.store(CapFull, std::memory_order_release);
                }
            }
        }
        g_capAudioInFlight.fetch_sub(1, std::memory_order_release);
    }

    // Session reset check (audio-thread-owned state, zero races!)
    const uint64_t sess = g_playSessionId.load(std::memory_order_acquire);
    if (sess != g_atSessionId) {
        g_atSessionId = sess;
        g_atVarispeedUsed = false;
        g_atCrossfade = 0.0f;
        float initG = U2F(g_playGainBits.load(std::memory_order_relaxed));
        g_atLiveGain = initG;
        g_atTargetGain = initG;
        g_atSilentFrames = 0;
        g_atDesyncFrames = 0;
    }

    const bool wantPlay = !inputIsSilent && g_playing.load(std::memory_order_acquire)
                          && sourceEpoch == g_playEpoch.load(std::memory_order_relaxed);
    if (!wantPlay && g_atCrossfade <= 0.0f) return;

    const float fadeStep = 1.0f / std::max(1.0f, static_cast<float>(sampleRate * 0.040));
    const float maxGainStep = 1.0f / std::max(1.0f, static_cast<float>(sampleRate * 0.008));
    const float initGain = U2F(g_playGainBits.load(std::memory_order_relaxed));
    const uint64_t playSrc = g_playSourceStart.load(std::memory_order_relaxed);
    const uint64_t playAsset = g_playAssetStart.load(std::memory_order_relaxed);

    if (!wantPlay || sourceFrame < playSrc) {
        g_atCrossfade = std::max(0.0f, g_atCrossfade - fadeStep * static_cast<float>(frames));
        return;
    }

    g_ringAudioInFlight.fetch_add(1, std::memory_order_acquire);
    const float* ringL = g_ringLPtr.load(std::memory_order_acquire);
    const float* ringR = g_ringRPtr.load(std::memory_order_acquire);
    if (!ringL || !ringR) {
        g_atCrossfade = std::max(0.0f, g_atCrossfade - fadeStep * static_cast<float>(frames));
        g_ringAudioInFlight.fetch_sub(1, std::memory_order_release);
        return;
    }

    const int abx = g_abxMode.load(std::memory_order_acquire);
    const uint64_t assetStart = playAsset + (sourceFrame - playSrc);
    const float speed = U2F(g_losslessSpeedBits.load(std::memory_order_acquire));
    const bool useVarispeed = (std::fabs(speed - 1.0f) > 0.002f) || g_atVarispeedUsed;
    const bool forceDry = (abx == 1);

    if (!useVarispeed) {
        g_readAt.store(assetStart, std::memory_order_relaxed);
        const uint64_t rStart = g_ringStart.load(std::memory_order_acquire);
        const uint64_t rEnd = g_ringEnd.load(std::memory_order_acquire);
        if (assetStart < rStart || assetStart + frames > rEnd) {
            g_atCrossfade = std::max(0.0f, g_atCrossfade - fadeStep * static_cast<float>(frames));
            g_ringAudioInFlight.fetch_sub(1, std::memory_order_release);
            return;
        }

        // Real-time least-squares volume tracking + Mystify/Spotify zero-PCM pause/mute & seek detection!
        // Use 4-sample boxcar mono (~6 kHz LPF) for correlation & gain so lossy HF rolloff (>15 kHz) never biases gain low!
        double cc = 0.0, aa = 0.0, bb = 0.0;
        float peakIn = 0.0f, peakFlac = 0.0f;
        float accIn = 0.0f, accFl = 0.0f;
        uint32_t accN = 0, lpCount = 0;
        for (uint32_t i = 0; i < frames; ++i) {
            uint32_t idx = static_cast<uint32_t>((assetStart + i) & kRingMask);
            const float* fp = interleaved + static_cast<size_t>(i) * strideChannels;
            float inL = std::isfinite(fp[0]) ? fp[0] : 0.0f;
            float inR = (stereo && std::isfinite(fp[1])) ? fp[1] : inL;
            float fl = ringL[idx];
            float fr = ringR[idx];
            peakIn = std::max(peakIn, std::max(std::fabs(inL), std::fabs(inR)));
            peakFlac = std::max(peakFlac, std::max(std::fabs(fl), std::fabs(fr)));
            accIn += 0.5f * (inL + inR);
            accFl += 0.5f * (fl + fr);
            if (++accN == 4) {
                float mIn = accIn * 0.25f;
                float mFl = accFl * 0.25f;
                cc += static_cast<double>(mIn) * mFl;
                aa += static_cast<double>(mIn) * mIn;
                bb += static_cast<double>(mFl) * mFl;
                accIn = 0.0f;
                accFl = 0.0f;
                accN = 0;
                ++lpCount;
            }
        }

        const bool inputZero = (peakIn < 1e-6f);
        const bool flacAudible = (peakFlac > 5e-4f);
        if (inputZero) {
            g_atTargetGain = 0.0f;
            g_atDesyncFrames = 0;
            if (flacAudible) {
                g_atSilentFrames += frames;
                if (g_atSilentFrames >= static_cast<uint32_t>(sampleRate * 0.20)) {
                    g_reanchorReason.store(1, std::memory_order_release);
                    g_playing.store(false, std::memory_order_release);
                }
            }
        } else {
            g_atSilentFrames = 0;
            const double minEnergy = 1e-7 * static_cast<double>(std::max<uint32_t>(1, lpCount));
            if (lpCount >= 8 && bb > minEnergy && aa > 1e-12) {
                double denom = std::sqrt(aa * bb);
                float corr = (denom > 1e-12) ? static_cast<float>(cc / denom) : 0.0f;
                if (corr >= 0.45f) {
                    g_atDesyncFrames = 0;
                    float est = std::max(0.0f, std::min(3.0f, static_cast<float>(cc / bb)));
                    float alpha = (std::fabs(est - g_atTargetGain) > 0.04f) ? 0.45f : 0.20f;
                    g_atTargetGain += alpha * (est - g_atTargetGain);
                } else if (corr < 0.25f && aa > minEnergy) {
                    g_atDesyncFrames += frames;
                    if (g_atDesyncFrames >= static_cast<uint32_t>(sampleRate * 0.30)) {
                        g_reanchorReason.store(2, std::memory_order_release);
                        g_playing.store(false, std::memory_order_release);
                    }
                }
            } else if (lpCount >= 8 && bb > minEnergy && aa <= 1e-12) {
                g_atTargetGain = 0.0f;
            }
        }

        const float blockStep = (g_atTargetGain - g_atLiveGain) / static_cast<float>(frames);
        const float gainStep = std::max(-maxGainStep, std::min(maxGainStep, blockStep));
        for (uint32_t i = 0; i < frames; ++i) {
            g_atLiveGain += gainStep;
            if ((gainStep > 0.0f && g_atLiveGain > g_atTargetGain) || (gainStep < 0.0f && g_atLiveGain < g_atTargetGain)) {
                g_atLiveGain = g_atTargetGain;
            }
            g_atCrossfade = forceDry ? std::max(0.0f, g_atCrossfade - fadeStep) : std::min(1.0f, g_atCrossfade + fadeStep);
            uint32_t idx = static_cast<uint32_t>((assetStart + i) & kRingMask);
            float fl = ringL[idx] * g_atLiveGain;
            float fr = ringR[idx] * g_atLiveGain;
            float* fp = interleaved + static_cast<size_t>(i) * strideChannels;
            float dry = 1.0f - g_atCrossfade;
            if (stereo) {
                fp[0] = fp[0] * dry + fl * g_atCrossfade;
                fp[1] = fp[1] * dry + fr * g_atCrossfade;
            } else {
                fp[0] = fp[0] * dry + (0.5f * (fl + fr)) * g_atCrossfade;
            }
        }
    } else {
        // Once varispeed engages, keep advancing seamlessly even if speed returns to 1.0x (prevents teleport jump!)
        if (!g_atVarispeedUsed) {
            g_atVarispeedCursor = static_cast<double>(assetStart);
            g_atVarispeedUsed = true;
        }
        const uint64_t rStart = g_ringStart.load(std::memory_order_acquire);
        const uint64_t rEnd = g_ringEnd.load(std::memory_order_acquire);
        uint64_t curIdx = static_cast<uint64_t>(g_atVarispeedCursor);
        uint64_t endNeed = static_cast<uint64_t>(g_atVarispeedCursor + static_cast<double>(frames) * speed) + 2;
        g_readAt.store(curIdx, std::memory_order_relaxed);
        if (curIdx < rStart || endNeed > rEnd) {
            g_atCrossfade = std::max(0.0f, g_atCrossfade - fadeStep * static_cast<float>(frames));
            g_ringAudioInFlight.fetch_sub(1, std::memory_order_release);
            return;
        }
        // Still detect pause/mute silence in varispeed mode so Pause stops audio immediately!
        float peakIn = 0.0f;
        for (uint32_t i = 0; i < frames; ++i) {
            const float* fp = interleaved + static_cast<size_t>(i) * strideChannels;
            float a = std::fabs(fp[0]);
            if (stereo) a = std::max(a, std::fabs(fp[1]));
            if (a > peakIn) peakIn = a;
        }
        if (peakIn < 1e-6f) {
            g_atTargetGain = 0.0f;
            g_atSilentFrames += frames;
            if (g_atSilentFrames >= static_cast<uint32_t>(sampleRate * 0.20)) {
                g_reanchorReason.store(1, std::memory_order_release);
                g_playing.store(false, std::memory_order_release);
            }
        } else {
            g_atSilentFrames = 0;
            if (g_atTargetGain < 1e-5f) g_atTargetGain = initGain;
        }
        const float blockStep = (g_atTargetGain - g_atLiveGain) / static_cast<float>(frames);
        const float gainStep = std::max(-maxGainStep, std::min(maxGainStep, blockStep));
        for (uint32_t i = 0; i < frames; ++i) {
            g_atLiveGain += gainStep;
            if ((gainStep > 0.0f && g_atLiveGain > g_atTargetGain) || (gainStep < 0.0f && g_atLiveGain < g_atTargetGain)) {
                g_atLiveGain = g_atTargetGain;
            }
            g_atCrossfade = forceDry ? std::max(0.0f, g_atCrossfade - fadeStep) : std::min(1.0f, g_atCrossfade + fadeStep);
            uint64_t i0 = static_cast<uint64_t>(g_atVarispeedCursor);
            float frac = static_cast<float>(g_atVarispeedCursor - static_cast<double>(i0));
            uint32_t a = static_cast<uint32_t>(i0 & kRingMask);
            uint32_t b = static_cast<uint32_t>((i0 + 1) & kRingMask);
            float fl = (ringL[a] + frac * (ringL[b] - ringL[a])) * g_atLiveGain;
            float fr = (ringR[a] + frac * (ringR[b] - ringR[a])) * g_atLiveGain;
            float* fp = interleaved + static_cast<size_t>(i) * strideChannels;
            float dry = 1.0f - g_atCrossfade;
            if (stereo) {
                fp[0] = fp[0] * dry + fl * g_atCrossfade;
                fp[1] = fp[1] * dry + fr * g_atCrossfade;
            } else {
                fp[0] = fp[0] * dry + (0.5f * (fl + fr)) * g_atCrossfade;
            }
            g_atVarispeedCursor += static_cast<double>(speed);
        }
    }
    g_ringAudioInFlight.fetch_sub(1, std::memory_order_release);
    g_replacedFrames.fetch_add(frames, std::memory_order_relaxed);
}

LosslessStatus ReadLosslessStatus() {
    LosslessStatus copy;
    {
        std::lock_guard<std::mutex> lk(g_metaLock);
        copy = g_status;
    }
    double sr = g_playRate.load(std::memory_order_relaxed);
    copy.active = g_playing.load(std::memory_order_acquire);
    copy.replacedSec = (sr > 0.0) ? static_cast<double>(g_replacedFrames.load(std::memory_order_relaxed)) / sr : 0.0;
    copy.filePosSec = (sr > 0.0) ? static_cast<double>(g_readAt.load(std::memory_order_relaxed)) / sr : 0.0;
    copy.abxMode = g_abxMode.load(std::memory_order_acquire);
    return copy;
}

} // namespace taurus
