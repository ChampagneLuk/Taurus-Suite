#include "lossless_engine.h"
#include "log_util.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>

#define DR_FLAC_IMPLEMENTATION
#define DR_FLAC_NO_OGG
#include "../vendor/dr_flac.h"

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstring>
#include <memory>
#include <string>
#include <vector>

namespace taurus {

namespace {

constexpr uint32_t kCoarseFactor = 16;
constexpr uint32_t kRingFrames = 1u << 19; // 524,288 frames (~10.9s @ 48kHz, ~11.9s @ 44.1kHz)
constexpr uint32_t kRingMask = kRingFrames - 1;
constexpr uint32_t kReadChunk = 8192;
constexpr double kAnchorSeconds = 3.0;
constexpr float kMinMatchScore = 0.78f;

// --- Unified stereo float32 streaming reader for FLAC (dr_flac) and WAV ---
struct LosslessReader {
    enum Kind { None, Flac, Wav } kind = None;
    drflac* flac = nullptr;
    HANDLE wavHandle = INVALID_HANDLE_VALUE;
    uint32_t wavDataOffset = 0;
    uint32_t wavFmtTag = 0;
    uint32_t wavBits = 0;
    uint32_t wavChannels = 0;
    uint64_t wavTotalFrames = 0;
    uint64_t wavCursor = 0;

    uint32_t srcRate = 0;
    uint32_t bitDepth = 0;
    uint32_t channels = 0;
    uint64_t srcTotalFrames = 0;

    double outRate = 48000.0;
    uint64_t outTotalFrames = 0;
    std::vector<int32_t> tmpI32;
    std::vector<uint8_t> tmpBytes;
    std::vector<float> resBufL, resBufR;

    ~LosslessReader() { Close(); }

    void Close() {
        if (flac) { drflac_close(flac); flac = nullptr; }
        if (wavHandle != INVALID_HANDLE_VALUE) { CloseHandle(wavHandle); wavHandle = INVALID_HANDLE_VALUE; }
        kind = None;
    }

    static bool HasExtI(const std::wstring& p, const wchar_t* ext) {
        size_t el = wcslen(ext);
        if (p.size() < el) return false;
        return _wcsicmp(p.c_str() + p.size() - el, ext) == 0;
    }

    bool Open(const std::wstring& path, double targetRate) {
        Close();
        outRate = (targetRate >= 8000.0 && targetRate <= 384000.0) ? targetRate : 48000.0;

        if (HasExtI(path, L".flac")) {
            flac = drflac_open_file_w(path.c_str(), nullptr);
            if (!flac) return false;
            if (flac->channels < 1 || flac->channels > 8 || flac->sampleRate < 8000 || flac->totalPCMFrameCount == 0) {
                Close();
                return false;
            }
            kind = Flac;
            srcRate = flac->sampleRate;
            bitDepth = flac->bitsPerSample;
            channels = flac->channels;
            srcTotalFrames = flac->totalPCMFrameCount;
            outTotalFrames = static_cast<uint64_t>(std::llround(static_cast<double>(srcTotalFrames) * (outRate / srcRate)));
            return true;
        }

        if (HasExtI(path, L".wav")) {
            wavHandle = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
            if (wavHandle == INVALID_HANDLE_VALUE) return false;
            uint8_t hdr[4096];
            DWORD got = 0;
            if (!ReadFile(wavHandle, hdr, sizeof(hdr), &got, nullptr) || got < 44) { Close(); return false; }
            if (std::memcmp(hdr, "RIFF", 4) != 0 || std::memcmp(hdr + 8, "WAVE", 4) != 0) { Close(); return false; }

            uint16_t tag = 0, ch = 0, bits = 0;
            uint32_t sr = 0, dataOff = 0, dataSz = 0;
            size_t pos = 12;
            while (pos + 8 <= got) {
                uint32_t sz = 0;
                std::memcpy(&sz, hdr + pos + 4, 4);
                if (std::memcmp(hdr + pos, "fmt ", 4) == 0 && pos + 8 + 16 <= got) {
                    std::memcpy(&tag, hdr + pos + 8, 2);
                    std::memcpy(&ch, hdr + pos + 10, 2);
                    std::memcpy(&sr, hdr + pos + 12, 4);
                    std::memcpy(&bits, hdr + pos + 22, 2);
                    if (tag == 0xFFFE && pos + 40 <= got) std::memcpy(&tag, hdr + pos + 32, 2);
                } else if (std::memcmp(hdr + pos, "data", 4) == 0) {
                    dataOff = static_cast<uint32_t>(pos + 8);
                    dataSz = sz;
                    break;
                }
                pos += 8 + sz + (sz & 1u);
            }
            if (!dataOff || !dataSz || ch < 1 || ch > 8 || sr < 8000 || (bits != 16 && bits != 24 && bits != 32)) {
                Close();
                return false;
            }
            kind = Wav;
            wavDataOffset = dataOff;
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
            outTotalFrames = static_cast<uint64_t>(std::llround(static_cast<double>(srcTotalFrames) * (outRate / srcRate)));
            LARGE_INTEGER seekPos{};
            seekPos.QuadPart = wavDataOffset;
            SetFilePointerEx(wavHandle, seekPos, nullptr, FILE_BEGIN);
            return srcTotalFrames > 0;
        }
        return false;
    }

    uint32_t ReadRawSrc(uint64_t srcStart, uint32_t count, float* outL, float* outR, bool doSeek) {
        if (srcStart >= srcTotalFrames || count == 0) return 0;
        if (srcStart + count > srcTotalFrames) count = static_cast<uint32_t>(srcTotalFrames - srcStart);

        if (kind == Flac) {
            if (doSeek) {
                if (!drflac_seek_to_pcm_frame(flac, srcStart)) return 0;
            }
            size_t need = static_cast<size_t>(count) * channels;
            if (tmpI32.size() < need) tmpI32.resize(need);
            drflac_uint64 got = drflac_read_pcm_frames_s32(flac, count, tmpI32.data());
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
                LARGE_INTEGER sp{};
                sp.QuadPart = static_cast<LONGLONG>(wavDataOffset) + static_cast<LONGLONG>(srcStart) * stride;
                if (!SetFilePointerEx(wavHandle, sp, nullptr, FILE_BEGIN)) return 0;
                wavCursor = srcStart;
            }
            size_t needBytes = static_cast<size_t>(count) * stride;
            if (tmpBytes.size() < needBytes) tmpBytes.resize(needBytes);
            DWORD rd = 0;
            if (!ReadFile(wavHandle, tmpBytes.data(), static_cast<DWORD>(needBytes), &rd, nullptr) || rd < stride) return 0;
            uint32_t got = rd / stride;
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

    // Reads frames at outRate: bit-exact when rates match; 16-tap Blackman-windowed sinc
    // (anti-aliased for 96k/192k -> 44.1k/48k downsampling) for playback, or fast linear for coarse scan.
    uint32_t ReadOut(uint64_t outStart, uint32_t count, float* outL, float* outR, bool doSeek, bool fastLinear = false) {
        if (outStart >= outTotalFrames || count == 0) return 0;
        if (outStart + count > outTotalFrames) count = static_cast<uint32_t>(outTotalFrames - outStart);
        if (std::fabs(static_cast<double>(srcRate) - outRate) < 1.0) {
            return ReadRawSrc(outStart, count, outL, outR, doSeek);
        }
        constexpr double kPi = 3.14159265358979323846;
        const double ratio = static_cast<double>(srcRate) / outRate;
        const int halfTap = fastLinear ? 1 : 8;
        int64_t s0Signed = static_cast<int64_t>(std::floor(static_cast<double>(outStart) * ratio)) - halfTap;
        uint64_t s0 = (s0Signed > 0) ? static_cast<uint64_t>(s0Signed) : 0;
        uint64_t sEnd = static_cast<uint64_t>(std::ceil(static_cast<double>(outStart + count) * ratio)) + static_cast<uint64_t>(halfTap) + 2;
        if (sEnd > srcTotalFrames) sEnd = srcTotalFrames;
        if (sEnd <= s0) return 0;
        uint32_t sNeed = static_cast<uint32_t>(sEnd - s0);
        if (resBufL.size() < sNeed) { resBufL.resize(sNeed); resBufR.resize(sNeed); }
        uint32_t sGot = ReadRawSrc(s0, sNeed, resBufL.data(), resBufR.data(), true);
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
        const double invSpan = 1.0 / 16.0;
        uint32_t written = 0;
        for (uint32_t i = 0; i < count; ++i) {
            double pos = static_cast<double>(outStart + i) * ratio - static_cast<double>(s0);
            int center = static_cast<int>(std::floor(pos));
            if (center < 0 || static_cast<uint32_t>(center) >= sGot) {
                if (center < 0) center = 0;
                else break;
            }
            double sumL = 0.0, sumR = 0.0, sumW = 0.0;
            int kLo = std::max(0, center - 7);
            int kHi = std::min(static_cast<int>(sGot) - 1, center + 8);
            for (int k = kLo; k <= kHi; ++k) {
                double x = pos - static_cast<double>(k);
                double u = (x + 8.0) * invSpan;
                if (u <= 0.0 || u >= 1.0) continue;
                double w = 0.42 - 0.5 * std::cos(2.0 * kPi * u) + 0.08 * std::cos(4.0 * kPi * u);
                double px = kPi * cutoff * x;
                double sinc = (std::fabs(px) < 1e-7) ? 1.0 : (std::sin(px) / px);
                double h = w * sinc;
                sumL += h * resBufL[static_cast<size_t>(k)];
                sumR += h * resBufR[static_cast<size_t>(k)];
                sumW += h;
            }
            if (sumW > 1e-9) {
                outL[i] = static_cast<float>(sumL / sumW);
                outR[i] = static_cast<float>(sumR / sumW);
            } else {
                outL[i] = resBufL[static_cast<size_t>(center)];
                outR[i] = resBufR[static_cast<size_t>(center)];
            }
            ++written;
        }
        return written;
    }
};

// --- Capture state (written by WASAPI audio thread when armed) ---
enum CapState : int { CapIdle = 0, CapArmed = 1, CapFull = 2 };
std::vector<float> g_capBuf;
std::atomic<int> g_capState{CapIdle};
std::atomic<uint32_t> g_capFill{0};
uint32_t g_capTarget = 0;
uint64_t g_capStartFrame = 0;
uint64_t g_capNextFrame = 0;
uint64_t g_capEpoch = 0;
double g_capRate = 48000.0;

// --- Lock-free stereo PCM ring (static lifetime, never freed while audio runs) ---
float g_ringL[kRingFrames]{};
float g_ringR[kRingFrames]{};
std::atomic<uint64_t> g_ringStart{0};
std::atomic<uint64_t> g_ringEnd{0};
std::atomic<uint64_t> g_readAt{0};

// --- Active replacement coordinates ---
std::atomic<uint64_t> g_generation{1};
std::atomic<bool> g_playing{false};
std::atomic<uint64_t> g_playEpoch{0};
std::atomic<uint64_t> g_playSourceStart{0};
std::atomic<uint64_t> g_playAssetStart{0};
std::atomic<uint32_t> g_playGainBits{0};
std::atomic<uint64_t> g_replacedFrames{0};
std::atomic<double> g_playRate{48000.0};
std::atomic<uint64_t> g_latestSourceFrame{0};
std::atomic<uint64_t> g_latestSourceEpoch{0};
std::atomic<uint32_t> g_losslessSpeedBits{0x3F800000u}; // 1.0f
double g_varispeedCursor = 0.0;
bool g_varispeedActive = false;
float g_crossfade = 0.0f;

// --- Status & Worker Threads ---
SRWLOCK g_metaLock = SRWLOCK_INIT;
SRWLOCK g_ctrlLock = SRWLOCK_INIT;
LosslessStatus g_status;
HANDLE g_workerThread = nullptr;
std::atomic<int> g_activeWriters{0};

struct AnchorJob {
    std::string filename;
    double hintSec = -1.0;
    uint64_t generation = 0;
};

struct WriterJob {
    std::wstring path;
    double rate = 48000.0;
    uint64_t startFrame = 0;
    uint64_t generation = 0;
};

inline uint32_t F2U(float f) { uint32_t u = 0; std::memcpy(&u, &f, 4); return u; }
inline float U2F(uint32_t u) { float f = 0; std::memcpy(&f, &u, 4); return f; }

void SetStatus(const std::string& st, const std::string& err = "") {
    AcquireSRWLockExclusive(&g_metaLock);
    g_status.state = st;
    g_status.active = (st == "playing");
    g_status.error = err;
    ReleaseSRWLockExclusive(&g_metaLock);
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

DWORD WINAPI RingWriterProc(LPVOID param) {
    std::unique_ptr<WriterJob> job(static_cast<WriterJob*>(param));
    LosslessReader reader;
    if (!reader.Open(job->path, job->rate)) {
        LogPrintf("lossless writer: failed to reopen file");
        g_activeWriters.fetch_sub(1, std::memory_order_release);
        return 1;
    }
    std::vector<float> l(kReadChunk), r(kReadChunk);
    uint64_t end = job->startFrame;
    bool needSeek = true;

    while (g_generation.load(std::memory_order_acquire) == job->generation) {
        uint64_t reading = std::max(g_readAt.load(std::memory_order_relaxed), g_ringStart.load(std::memory_order_relaxed));
        if (reading > end + static_cast<uint64_t>(job->rate)) {
            end = reading + static_cast<uint64_t>(job->rate * 0.25);
            g_ringStart.store(end, std::memory_order_release);
            g_ringEnd.store(end, std::memory_order_release);
            needSeek = true;
        }
        if (end + kReadChunk > reading + kRingFrames - kReadChunk) {
            Sleep(20);
            continue;
        }
        uint32_t got = reader.ReadOut(end, kReadChunk, l.data(), r.data(), needSeek);
        if (got == 0) break;
        needSeek = false;

        uint32_t idx = static_cast<uint32_t>(end & kRingMask);
        uint32_t first = std::min(got, kRingFrames - idx);
        std::memcpy(g_ringL + idx, l.data(), first * sizeof(float));
        std::memcpy(g_ringR + idx, r.data(), first * sizeof(float));
        if (got > first) {
            std::memcpy(g_ringL, l.data() + first, (got - first) * sizeof(float));
            std::memcpy(g_ringR, r.data() + first, (got - first) * sizeof(float));
        }
        end += got;
        if (end > kRingFrames) {
            uint64_t minStart = end - kRingFrames;
            if (g_ringStart.load(std::memory_order_relaxed) < minStart) {
                g_ringStart.store(minStart, std::memory_order_release);
            }
        }
        g_ringEnd.store(end, std::memory_order_release);
    }

    g_activeWriters.fetch_sub(1, std::memory_order_release);
    return 0;
}

DWORD WINAPI AnchorWorkerProc(LPVOID param) {
    std::unique_ptr<AnchorJob> job(static_cast<AnchorJob*>(param));
    const uint64_t gen = job->generation;

    // Wait for any previous writer to exit before touching the ring
    while (g_activeWriters.load(std::memory_order_acquire) > 0) {
        if (g_generation.load(std::memory_order_acquire) != gen) return 0;
        Sleep(5);
    }

    // Sanitize filename
    std::string cleanName;
    for (char ch : job->filename) {
        if (ch == '/' || ch == '\\' || ch == ':') continue;
        cleanName.push_back(ch);
    }
    if (cleanName.empty() || cleanName.find("..") != std::string::npos) {
        SetStatus("error", "Invalid lossless filename");
        return 1;
    }

    int wlen = MultiByteToWideChar(CP_UTF8, 0, cleanName.c_str(), -1, nullptr, 0);
    std::wstring wname(static_cast<size_t>(std::max(1, wlen - 1)), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, cleanName.c_str(), -1, wname.data(), wlen);
    std::wstring fullPath = GetLosslessDirectory() + L"\\" + wname;

    AcquireSRWLockExclusive(&g_metaLock);
    g_status = LosslessStatus{};
    g_status.state = "capturing";
    g_status.file = cleanName;
    ReleaseSRWLockExclusive(&g_metaLock);

    // Preallocate capture storage (max 3s @ 192 kHz = 576k floats = 2.3 MB)
    if (g_capBuf.size() < static_cast<size_t>(kAnchorSeconds * 192000.0)) {
        g_capBuf.resize(static_cast<size_t>(kAnchorSeconds * 192000.0));
    }
    g_capState.store(CapIdle, std::memory_order_release);
    g_capFill.store(0, std::memory_order_release);
    g_capTarget = 0;
    g_capState.store(CapArmed, std::memory_order_release);

    // Wait up to 9s for 3.0s of unbroken Spotify playback
    for (int i = 0; i < 180; ++i) {
        if (g_generation.load(std::memory_order_acquire) != gen) {
            g_capState.store(CapIdle, std::memory_order_release);
            return 0;
        }
        if (g_capState.load(std::memory_order_acquire) == CapFull) break;
        Sleep(50);
    }
    if (g_capState.load(std::memory_order_acquire) != CapFull) {
        g_capState.store(CapIdle, std::memory_order_release);
        SetStatus("error", "Play the track for at least 3 seconds to anchor Lossless");
        return 1;
    }

    SetStatus("matching");
    const double rate = g_capRate;
    const uint32_t capLen = g_capTarget;

    LosslessReader reader;
    if (!reader.Open(fullPath, rate)) {
        SetStatus("error", "Could not decode FLAC/WAV file");
        return 1;
    }
    if (reader.outTotalFrames <= capLen) {
        SetStatus("error", "FLAC file is shorter than capture window");
        return 1;
    }

    AcquireSRWLockExclusive(&g_metaLock);
    g_status.fileSampleRate = reader.srcRate;
    g_status.fileBitDepth = reader.bitDepth;
    g_status.fileChannels = reader.channels;
    ReleaseSRWLockExclusive(&g_metaLock);

    // Build 1/16x decimated coarse mono timeline of the lossless file
    uint64_t coarseCount = reader.outTotalFrames / kCoarseFactor;
    std::vector<float> coarse(static_cast<size_t>(coarseCount), 0.0f);
    std::vector<float> tmpL(kReadChunk), tmpR(kReadChunk);
    uint64_t at = 0;
    float accum = 0.0f;
    bool firstSeek = true;
    while (at < reader.outTotalFrames) {
        if (g_generation.load(std::memory_order_acquire) != gen) return 0;
        uint32_t got = reader.ReadOut(at, kReadChunk, tmpL.data(), tmpR.data(), firstSeek, true);
        firstSeek = false;
        if (got == 0) break;
        for (uint32_t i = 0; i < got; ++i) {
            uint64_t f = at + i;
            accum += 0.5f * (tmpL[i] + tmpR[i]);
            if ((f & (kCoarseFactor - 1)) == (kCoarseFactor - 1)) {
                uint64_t ci = f / kCoarseFactor;
                if (ci < coarseCount) coarse[static_cast<size_t>(ci)] = accum / static_cast<float>(kCoarseFactor);
                accum = 0.0f;
            }
        }
        at += got;
    }

    // Decimate capture by 1/16x
    uint32_t capCoarseN = capLen / kCoarseFactor;
    std::vector<float> capCoarse(capCoarseN, 0.0f);
    for (uint32_t i = 0; i < capCoarseN; ++i) {
        float s = 0.0f;
        for (uint32_t k = 0; k < kCoarseFactor; ++k) s += g_capBuf[i * kCoarseFactor + k];
        capCoarse[i] = s / static_cast<float>(kCoarseFactor);
    }

    auto runCoarse = [&](uint64_t fromFrame, uint64_t toFrame, float& bestCoarseScore) -> uint64_t {
        uint64_t lo = fromFrame / kCoarseFactor;
        uint64_t hi = std::min(toFrame / kCoarseFactor, coarseCount);
        if (hi <= lo || hi - lo <= capCoarseN) { bestCoarseScore = 0.0f; return 0; }
        double capE = 0.0;
        for (float v : capCoarse) capE += static_cast<double>(v) * v;
        if (capE < 1e-9) { bestCoarseScore = 0.0f; return 0; }

        uint64_t lags = (hi - lo) - capCoarseN + 1;
        double winE = 0.0;
        for (uint32_t k = 0; k < capCoarseN; ++k) {
            double v = coarse[static_cast<size_t>(lo + k)];
            winE += v * v;
        }
        uint64_t bestIdx = 0;
        float best = -2.0f;
        for (uint64_t lag = 0; lag < lags; ++lag) {
            if (winE > 1e-9) {
                double dot = 0.0;
                const float* fp = coarse.data() + static_cast<size_t>(lo + lag);
                for (uint32_t k = 0; k < capCoarseN; ++k) dot += static_cast<double>(fp[k]) * capCoarse[k];
                float score = static_cast<float>(dot / std::sqrt(winE * capE));
                if (score > best) { best = score; bestIdx = lag; }
            }
            if (lag + capCoarseN < hi - lo) {
                double add = coarse[static_cast<size_t>(lo + lag + capCoarseN)];
                double sub = coarse[static_cast<size_t>(lo + lag)];
                winE += add * add - sub * sub;
                if (winE < 0.0) winE = 0.0;
            }
        }
        bestCoarseScore = best;
        return (lo + bestIdx) * kCoarseFactor;
    };

    float coarseScore = 0.0f;
    uint64_t center = 0;
    if (job->hintSec >= 0.0) {
        uint64_t lo = (job->hintSec > 12.0) ? static_cast<uint64_t>((job->hintSec - 12.0) * rate) : 0;
        uint64_t hi = std::min(reader.outTotalFrames, static_cast<uint64_t>((job->hintSec + 15.0 + kAnchorSeconds) * rate));
        center = runCoarse(lo, hi, coarseScore);
    }
    if (coarseScore < 0.65f) {
        // Full-track fallback search
        center = runCoarse(0, reader.outTotalFrames, coarseScore);
    }

    if (g_generation.load(std::memory_order_acquire) != gen) return 0;

    // Fine exact-sample refinement around coarse winner (±48 frames)
    int64_t refLo = std::max<int64_t>(0, static_cast<int64_t>(center) - 48);
    int64_t refHi = std::min<int64_t>(static_cast<int64_t>(reader.outTotalFrames) - static_cast<int64_t>(capLen),
                                      static_cast<int64_t>(center) + 48);
    if (refHi < refLo) {
        SetStatus("no_match", "Playback position out of range for FLAC file");
        return 1;
    }

    uint32_t span = static_cast<uint32_t>(refHi - refLo) + capLen;
    std::vector<float> fineL(span), fineR(span), fineMono(span);
    uint32_t gotFine = reader.ReadOut(static_cast<uint64_t>(refLo), span, fineL.data(), fineR.data(), true);
    if (gotFine < capLen) {
        SetStatus("error", "Incomplete FLAC read during fine alignment");
        return 1;
    }
    for (uint32_t i = 0; i < gotFine; ++i) fineMono[i] = 0.5f * (fineL[i] + fineR[i]);

    float bestScore = -2.0f;
    int64_t bestLag = refLo;
    uint32_t maxLag = gotFine - capLen;
    for (uint32_t l = 0; l <= maxLag; ++l) {
        float sc = NormalizedMatch(g_capBuf.data(), fineMono.data() + l, capLen, nullptr);
        if (sc > bestScore) { bestScore = sc; bestLag = refLo + static_cast<int64_t>(l); }
    }
    float gainMatch = 1.0f;
    NormalizedMatch(g_capBuf.data(), fineMono.data() + static_cast<size_t>(bestLag - refLo), capLen, &gainMatch);
    gainMatch = std::max(0.25f, std::min(2.5f, gainMatch));

    LogPrintf("lossless anchor: file=%s match=%.4f lag=%.3fs gain=%.3f (%uHz/%ubit)",
              cleanName.c_str(), bestScore, static_cast<double>(bestLag) / rate, gainMatch, reader.srcRate, reader.bitDepth);

    if (bestScore < kMinMatchScore) {
        char msg[128];
        snprintf(msg, sizeof(msg), "Track mismatch (correlation %.2f < %.2f)", bestScore, kMinMatchScore);
        SetStatus("no_match", msg);
        return 1;
    }

    if (g_generation.load(std::memory_order_acquire) != gen) return 0;

    // Seed ring right at live playback head (accounting for time spent decoding/correlating)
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

    g_activeWriters.fetch_add(1, std::memory_order_release);
    auto* wjob = new WriterJob{fullPath, rate, startAssetNow, gen};
    HANDLE wt = CreateThread(nullptr, 0, RingWriterProc, wjob, 0, nullptr);
    if (!wt) {
        delete wjob;
        g_activeWriters.fetch_sub(1, std::memory_order_release);
        SetStatus("error", "Could not start FLAC reader thread");
        return 1;
    }
    CloseHandle(wt);

    // Wait briefly (~150 ms) for first chunk to enter the ring so handoff is immediate
    for (int i = 0; i < 30 && g_ringEnd.load(std::memory_order_acquire) <= startAssetNow; ++i) {
        Sleep(10);
    }

    AcquireSRWLockExclusive(&g_metaLock);
    g_status.active = true;
    g_status.state = "playing";
    g_status.matchScore = bestScore;
    g_status.gain = gainMatch;
    g_status.error.clear();
    ReleaseSRWLockExclusive(&g_metaLock);

    g_playing.store(true, std::memory_order_release);
    return 0;
}

} // namespace

std::wstring GetLosslessDirectory() {
    std::wstring dir = GetConfigDirectory() + L"\\lossless";
    CreateDirectoryW(dir.c_str(), nullptr);
    return dir;
}

std::vector<LosslessFileInfo> ListLosslessFiles() {
    std::vector<LosslessFileInfo> out;
    std::wstring dir = GetLosslessDirectory();
    for (const wchar_t* pat : {L"\\*.flac", L"\\*.wav"}) {
        WIN32_FIND_DATAW fd{};
        HANDLE h = FindFirstFileW((dir + pat).c_str(), &fd);
        if (h == INVALID_HANDLE_VALUE) continue;
        do {
            if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) continue;
            LosslessFileInfo info;
            char utf8[512]{};
            int n = WideCharToMultiByte(CP_UTF8, 0, fd.cFileName, -1, utf8, sizeof(utf8), nullptr, nullptr);
            if (n <= 1) continue;
            info.name = utf8;
            info.sizeBytes = (static_cast<uint64_t>(fd.nFileSizeHigh) << 32) | fd.nFileSizeLow;

            LosslessReader r;
            if (r.Open(dir + L"\\" + fd.cFileName, 48000.0)) {
                info.sampleRate = r.srcRate;
                info.bitDepth = r.bitDepth;
                info.channels = r.channels;
                info.durationSec = r.srcRate ? static_cast<double>(r.srcTotalFrames) / r.srcRate : 0.0;
            }
            out.push_back(std::move(info));
        } while (FindNextFileW(h, &fd) && out.size() < 200);
        FindClose(h);
    }
    std::sort(out.begin(), out.end(), [](const auto& a, const auto& b) { return a.name < b.name; });
    return out;
}

bool StartLosslessAnchor(const std::string& filename, double hintSec) {
    StopLossless();
    AcquireSRWLockExclusive(&g_ctrlLock);
    if (g_workerThread) {
        WaitForSingleObject(g_workerThread, 1500);
        CloseHandle(g_workerThread);
        g_workerThread = nullptr;
    }
    uint64_t gen = g_generation.fetch_add(1, std::memory_order_acq_rel) + 1;
    auto* job = new AnchorJob{filename, hintSec, gen};
    HANDLE th = CreateThread(nullptr, 0, AnchorWorkerProc, job, 0, nullptr);
    if (!th) {
        delete job;
        ReleaseSRWLockExclusive(&g_ctrlLock);
        return false;
    }
    g_workerThread = th;
    ReleaseSRWLockExclusive(&g_ctrlLock);
    return true;
}

void StopLossless() {
    g_generation.fetch_add(1, std::memory_order_acq_rel);
    g_playing.store(false, std::memory_order_release);
    g_capState.store(CapIdle, std::memory_order_release);
    AcquireSRWLockExclusive(&g_metaLock);
    g_status.active = false;
    if (g_status.state == "playing" || g_status.state == "capturing" || g_status.state == "matching") {
        g_status.state = "idle";
    }
    ReleaseSRWLockExclusive(&g_metaLock);
}

bool DeleteLosslessFile(const std::string& filename) {
    std::string cleanName;
    for (char ch : filename) {
        if (ch == '/' || ch == '\\' || ch == ':') continue;
        cleanName.push_back(ch);
    }
    if (cleanName.empty() || cleanName.find("..") != std::string::npos) return false;

    AcquireSRWLockShared(&g_metaLock);
    bool isCurrent = (g_status.file == cleanName);
    ReleaseSRWLockShared(&g_metaLock);
    if (isCurrent) {
        StopLossless();
        AcquireSRWLockExclusive(&g_ctrlLock);
        if (g_workerThread) {
            WaitForSingleObject(g_workerThread, 1500);
            CloseHandle(g_workerThread);
            g_workerThread = nullptr;
        }
        ReleaseSRWLockExclusive(&g_ctrlLock);
        for (int i = 0; i < 40 && g_activeWriters.load(std::memory_order_acquire) > 0; ++i) {
            Sleep(10);
        }
    }

    int wlen = MultiByteToWideChar(CP_UTF8, 0, cleanName.c_str(), -1, nullptr, 0);
    std::wstring wname(static_cast<size_t>(std::max(1, wlen - 1)), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, cleanName.c_str(), -1, wname.data(), wlen);
    std::wstring fullPath = GetLosslessDirectory() + L"\\" + wname;
    return DeleteFileW(fullPath.c_str()) != FALSE;
}

void SetLosslessSpeed(float speed) {
    if (!std::isfinite(speed)) speed = 1.0f;
    speed = std::max(0.5f, std::min(2.0f, speed));
    g_losslessSpeedBits.store(F2U(speed), std::memory_order_release);
}

void NotifyLosslessSourceReset(uint64_t) {
    g_varispeedActive = false;
    // If a track switch fires IAudioClient::Reset right AFTER StartLosslessAnchor armed capture,
    // restart capture cleanly on the new post-reset stream instead of aborting the anchor!
    if (g_playing.load(std::memory_order_acquire)) {
        StopLossless();
    } else if (g_capState.load(std::memory_order_acquire) == CapArmed) {
        g_capFill.store(0, std::memory_order_release);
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
    }

    // 1. Capture reference audio if armed (skip leading digital silence until real audio arrives)
    if (!inputIsSilent && g_capState.load(std::memory_order_acquire) == CapArmed) {
        uint32_t fill = g_capFill.load(std::memory_order_relaxed);
        if (fill > 0 && (sourceFrame != g_capNextFrame || sourceEpoch != g_capEpoch || std::fabs(sampleRate - g_capRate) > 1.0)) {
            fill = 0;
        }
        if (fill == 0) {
            float peak = 0.0f;
            for (uint32_t i = 0; i < frames; ++i) {
                const float* fp = interleaved + static_cast<size_t>(i) * strideChannels;
                float a = std::fabs(fp[0]);
                if (a > peak) peak = a;
            }
            if (peak < 1e-4f) {
                goto skip_capture;
            }
            g_capStartFrame = sourceFrame;
            g_capEpoch = sourceEpoch;
            g_capRate = sampleRate;
            uint32_t want = static_cast<uint32_t>(kAnchorSeconds * std::min(sampleRate, 192000.0));
            if (want > g_capBuf.size()) want = static_cast<uint32_t>(g_capBuf.size());
            g_capTarget = want;
        }
        {
            uint32_t take = std::min(frames, g_capTarget - fill);
            for (uint32_t i = 0; i < take; ++i) {
                const float* fp = interleaved + static_cast<size_t>(i) * strideChannels;
                float l = std::isfinite(fp[0]) ? fp[0] : 0.0f;
                float r = stereo && std::isfinite(fp[1]) ? fp[1] : l;
                g_capBuf[fill + i] = 0.5f * (l + r);
            }
            g_capNextFrame = sourceFrame + frames;
            fill += take;
            g_capFill.store(fill, std::memory_order_release);
            if (fill >= g_capTarget && g_capTarget > 0) {
                g_capState.store(CapFull, std::memory_order_release);
            }
        }
    }
skip_capture:

    // 2. Active FLAC PCM replacement (with click-free 40 ms equal-gain crossfade)
    const bool wantPlay = !inputIsSilent && g_playing.load(std::memory_order_acquire)
                          && sourceEpoch == g_playEpoch.load(std::memory_order_relaxed);
    if (!wantPlay && g_crossfade <= 0.0f) return;

    const float fadeStep = 1.0f / std::max(1.0f, static_cast<float>(sampleRate * 0.040));
    const float gain = U2F(g_playGainBits.load(std::memory_order_relaxed));
    const uint64_t playSrc = g_playSourceStart.load(std::memory_order_relaxed);
    const uint64_t playAsset = g_playAssetStart.load(std::memory_order_relaxed);

    if (!wantPlay || sourceFrame < playSrc) {
        g_crossfade = std::max(0.0f, g_crossfade - fadeStep * static_cast<float>(frames));
        return;
    }

    const uint64_t assetStart = playAsset + (sourceFrame - playSrc);
    const float speed = U2F(g_losslessSpeedBits.load(std::memory_order_acquire));
    const bool useVarispeed = (std::fabs(speed - 1.0f) > 0.002f);

    if (!useVarispeed) {
        g_varispeedActive = false;
        g_readAt.store(assetStart, std::memory_order_relaxed);
        const uint64_t rStart = g_ringStart.load(std::memory_order_acquire);
        const uint64_t rEnd = g_ringEnd.load(std::memory_order_acquire);
        if (assetStart < rStart || assetStart + frames > rEnd) {
            g_crossfade = std::max(0.0f, g_crossfade - fadeStep * static_cast<float>(frames));
            return;
        }
        for (uint32_t i = 0; i < frames; ++i) {
            g_crossfade = std::min(1.0f, g_crossfade + fadeStep);
            uint32_t idx = static_cast<uint32_t>((assetStart + i) & kRingMask);
            float fl = g_ringL[idx] * gain;
            float fr = g_ringR[idx] * gain;
            float* fp = interleaved + static_cast<size_t>(i) * strideChannels;
            float dry = 1.0f - g_crossfade;
            fp[0] = fp[0] * dry + fl * g_crossfade;
            if (stereo) fp[1] = fp[1] * dry + fr * g_crossfade;
        }
    } else {
        if (!g_varispeedActive) {
            g_varispeedCursor = static_cast<double>(assetStart);
            g_varispeedActive = true;
        }
        const uint64_t rStart = g_ringStart.load(std::memory_order_acquire);
        const uint64_t rEnd = g_ringEnd.load(std::memory_order_acquire);
        uint64_t curIdx = static_cast<uint64_t>(g_varispeedCursor);
        uint64_t endNeed = static_cast<uint64_t>(g_varispeedCursor + static_cast<double>(frames) * speed) + 2;
        g_readAt.store(curIdx, std::memory_order_relaxed);
        if (curIdx < rStart || endNeed > rEnd) {
            g_crossfade = std::max(0.0f, g_crossfade - fadeStep * static_cast<float>(frames));
            return;
        }
        for (uint32_t i = 0; i < frames; ++i) {
            g_crossfade = std::min(1.0f, g_crossfade + fadeStep);
            uint64_t i0 = static_cast<uint64_t>(g_varispeedCursor);
            float frac = static_cast<float>(g_varispeedCursor - static_cast<double>(i0));
            uint32_t a = static_cast<uint32_t>(i0 & kRingMask);
            uint32_t b = static_cast<uint32_t>((i0 + 1) & kRingMask);
            float fl = (g_ringL[a] + frac * (g_ringL[b] - g_ringL[a])) * gain;
            float fr = (g_ringR[a] + frac * (g_ringR[b] - g_ringR[a])) * gain;
            float* fp = interleaved + static_cast<size_t>(i) * strideChannels;
            float dry = 1.0f - g_crossfade;
            fp[0] = fp[0] * dry + fl * g_crossfade;
            if (stereo) fp[1] = fp[1] * dry + fr * g_crossfade;
            g_varispeedCursor += static_cast<double>(speed);
        }
    }
    g_replacedFrames.fetch_add(frames, std::memory_order_relaxed);
}

LosslessStatus ReadLosslessStatus() {
    AcquireSRWLockShared(&g_metaLock);
    LosslessStatus copy = g_status;
    ReleaseSRWLockShared(&g_metaLock);
    double sr = g_playRate.load(std::memory_order_relaxed);
    copy.active = g_playing.load(std::memory_order_acquire);
    copy.replacedSec = (sr > 0.0) ? static_cast<double>(g_replacedFrames.load(std::memory_order_relaxed)) / sr : 0.0;
    copy.filePosSec = (sr > 0.0) ? static_cast<double>(g_readAt.load(std::memory_order_relaxed)) / sr : 0.0;
    return copy;
}

} // namespace taurus
