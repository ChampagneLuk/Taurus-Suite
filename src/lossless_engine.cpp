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
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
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
constexpr uint32_t kRingFrames = 1u << 19; // 524,288 frames (~10.9s @ 48kHz)
constexpr uint32_t kRingMask = kRingFrames - 1;
constexpr uint32_t kReadChunk = 8192;
constexpr double kAnchorSeconds = 3.0;
constexpr float kMinMatchScore = 0.78f;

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
        if (wavFile) { std::fclose(wavFile); wavFile = nullptr; }
        kind = None;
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
            if (!dataOff || !dataSz || !validTag || ch < 1 || ch > 8 || sr < 8000 || sr > 384000) {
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
            outTotalFrames = static_cast<uint64_t>(std::llround(static_cast<double>(srcTotalFrames) * (outRate / srcRate)));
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

// --- Capture state ---
enum CapState : int { CapIdle = 0, CapArmed = 1, CapFull = 2 };
std::vector<float> g_capBuf;
std::atomic<int> g_capState{CapIdle};
std::atomic<uint32_t> g_capFill{0};
uint32_t g_capTarget = 0;
uint64_t g_capStartFrame = 0;
uint64_t g_capNextFrame = 0;
uint64_t g_capEpoch = 0;
double g_capRate = 48000.0;

// --- Lock-free stereo PCM ring ---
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
std::atomic<int> g_abxMode{0}; // C6: 0=Normal, 1=ForceSpotifyDry, 2=ForceLossless
double g_varispeedCursor = 0.0;
bool g_varispeedActive = false;
float g_crossfade = 0.0f;

// --- Status, Extra Folder Index & Worker Threads ---
std::mutex g_metaLock;
std::mutex g_ctrlLock;
LosslessStatus g_status;
std::thread g_workerThread;
std::atomic<int> g_activeWriters{0};
// Safe key -> full path registry populated by ListLosslessFiles() so external NAS/music folders work without path traversal
std::unordered_map<std::string, std::wstring> g_fileRegistry;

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

void RingWriterLoop(std::wstring path, double rate, uint64_t startFrame, uint64_t generation) {
    LosslessReader reader;
    if (!reader.Open(path, rate)) {
        LogPrintf("lossless writer: failed to reopen file");
        g_activeWriters.fetch_sub(1, std::memory_order_release);
        return;
    }
    std::vector<float> l(kReadChunk), r(kReadChunk);
    uint64_t end = startFrame;
    bool needSeek = true;

    while (g_generation.load(std::memory_order_acquire) == generation) {
        uint64_t reading = std::max(g_readAt.load(std::memory_order_relaxed), g_ringStart.load(std::memory_order_relaxed));
        if (reading > end + static_cast<uint64_t>(rate)) {
            end = reading + static_cast<uint64_t>(rate * 0.25);
            g_ringStart.store(end, std::memory_order_release);
            g_ringEnd.store(end, std::memory_order_release);
            needSeek = true;
        }
        if (end + kReadChunk > reading + kRingFrames - kReadChunk) {
            SleepMs(20);
            continue;
        }
        uint32_t got = reader.ReadOut(end, kReadChunk, l.data(), r.data(), needSeek);
        if (got == 0) break;
        needSeek = false;

        // Advance ringStart BEFORE overwriting ring slots so audio reader never sees torn data
        uint64_t nextEnd = end + got;
        if (nextEnd > kRingFrames) {
            uint64_t minStart = nextEnd - kRingFrames;
            if (g_ringStart.load(std::memory_order_relaxed) < minStart) {
                g_ringStart.store(minStart, std::memory_order_release);
            }
        }
        uint32_t idx = static_cast<uint32_t>(end & kRingMask);
        uint32_t first = std::min(got, kRingFrames - idx);
        std::memcpy(g_ringL + idx, l.data(), first * sizeof(float));
        std::memcpy(g_ringR + idx, r.data(), first * sizeof(float));
        if (got > first) {
            std::memcpy(g_ringL, l.data() + first, (got - first) * sizeof(float));
            std::memcpy(g_ringR, r.data() + first, (got - first) * sizeof(float));
        }
        end = nextEnd;
        g_ringEnd.store(end, std::memory_order_release);
    }

    if (g_generation.load(std::memory_order_acquire) == generation) {
        // Reached EOF cleanly; let audio thread drain remaining ring then go idle
        while (g_generation.load(std::memory_order_acquire) == generation &&
               g_readAt.load(std::memory_order_relaxed) + 2048 < g_ringEnd.load(std::memory_order_relaxed)) {
            SleepMs(30);
        }
        if (g_generation.load(std::memory_order_acquire) == generation) {
            g_playing.store(false, std::memory_order_release);
            SetStatus("idle");
        }
    }
    g_activeWriters.fetch_sub(1, std::memory_order_release);
}

std::wstring ResolveRegisteredOrPrimaryPath(const std::string& filename) {
    {
        std::lock_guard<std::mutex> lk(g_metaLock);
        auto it = g_fileRegistry.find(filename);
        if (it != g_fileRegistry.end()) return it->second;
    }
    // Fallback to sanitized filename inside primary lossless dir (allow "..." ellipses, reject "."/".." segments)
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

void AnchorWorkerLoop(std::string filename, double hintSec, uint64_t gen) {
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

    if (g_capBuf.size() < static_cast<size_t>(kAnchorSeconds * 192000.0)) {
        g_capBuf.resize(static_cast<size_t>(kAnchorSeconds * 192000.0));
    }
    g_capState.store(CapIdle, std::memory_order_release);
    g_capFill.store(0, std::memory_order_release);
    g_capTarget = 0;
    g_capState.store(CapArmed, std::memory_order_release);

    for (int i = 0; i < 180; ++i) {
        if (g_generation.load(std::memory_order_acquire) != gen) {
            g_capState.store(CapIdle, std::memory_order_release);
            return;
        }
        if (g_capState.load(std::memory_order_acquire) == CapFull) break;
        SleepMs(50);
    }
    if (g_capState.load(std::memory_order_acquire) != CapFull) {
        g_capState.store(CapIdle, std::memory_order_release);
        SetStatus("error", "Play the track for at least 3 seconds to anchor Lossless");
        return;
    }

    SetStatus("matching");
    const double rate = g_capRate;
    const uint32_t capLen = g_capTarget;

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

    uint64_t coarseCount = reader.outTotalFrames / kCoarseFactor;
    std::vector<float> coarse(static_cast<size_t>(coarseCount), 0.0f);
    std::vector<float> tmpL(kReadChunk), tmpR(kReadChunk);
    uint64_t at = 0;
    float accum = 0.0f;
    bool firstSeek = true;
    while (at < reader.outTotalFrames) {
        if (g_generation.load(std::memory_order_acquire) != gen) return;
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
            if ((lag & 255u) == 0 && g_generation.load(std::memory_order_acquire) != gen) {
                bestCoarseScore = 0.0f;
                return 0;
            }
            if (winE > 1e-9) {
                double dot = 0.0;
                const float* fp = coarse.data() + static_cast<size_t>(lo + lag);
                for (uint32_t k = 0; k < capCoarseN; k += 2) dot += static_cast<double>(fp[k]) * capCoarse[k];
                float score = static_cast<float>((dot * 2.0) / std::sqrt(winE * capE));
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
    if (hintSec >= 0.0) {
        uint64_t lo = (hintSec > 12.0) ? static_cast<uint64_t>((hintSec - 12.0) * rate) : 0;
        uint64_t hi = std::min(reader.outTotalFrames, static_cast<uint64_t>((hintSec + 15.0 + kAnchorSeconds) * rate));
        center = runCoarse(lo, hi, coarseScore);
    }
    if (coarseScore < 0.65f) {
        center = runCoarse(0, reader.outTotalFrames, coarseScore);
    }

    if (g_generation.load(std::memory_order_acquire) != gen) return;

    int64_t refLo = std::max<int64_t>(0, static_cast<int64_t>(center) - 48);
    int64_t refHi = std::min<int64_t>(static_cast<int64_t>(reader.outTotalFrames) - static_cast<int64_t>(capLen),
                                      static_cast<int64_t>(center) + 48);
    if (refHi < refLo) {
        SetStatus("no_match", "Playback position out of range for FLAC file");
        return;
    }

    uint32_t span = static_cast<uint32_t>(refHi - refLo) + capLen;
    std::vector<float> fineL(span), fineR(span), fineMono(span);
    uint32_t gotFine = reader.ReadOut(static_cast<uint64_t>(refLo), span, fineL.data(), fineR.data(), true);
    if (gotFine < capLen) {
        SetStatus("error", "Incomplete FLAC read during fine alignment");
        return;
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
              filename.c_str(), bestScore, static_cast<double>(bestLag) / rate, gainMatch, reader.srcRate, reader.bitDepth);

    if (bestScore < kMinMatchScore) {
        char msg[128];
        snprintf(msg, sizeof(msg), "Track mismatch (correlation %.2f < %.2f)", bestScore, kMinMatchScore);
        SetStatus("no_match", msg);
        return;
    }

    if (g_generation.load(std::memory_order_acquire) != gen) return;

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
    std::thread(RingWriterLoop, fullPath, rate, startAssetNow, gen).detach();

    for (int i = 0; i < 30 && g_ringEnd.load(std::memory_order_acquire) <= startAssetNow; ++i) {
        SleepMs(10);
    }

    {
        std::lock_guard<std::mutex> lk(g_metaLock);
        g_status.active = true;
        g_status.state = "playing";
        g_status.matchScore = bestScore;
        g_status.gain = gainMatch;
        g_status.error.clear();
    }

    g_playing.store(true, std::memory_order_release);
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
    std::string p8 = WToUtf8(GetExtraDirsFilePath());
    std::ifstream fin(p8);
    if (!fin) return dirs;
    std::string line;
    while (std::getline(fin, line) && dirs.size() < 12) {
        while (!line.empty() && (line.back() == '\r' || line.back() == '\n' || line.back() == ' ')) line.pop_back();
        if (!line.empty()) dirs.push_back(std::move(line));
    }
    return dirs;
}

bool SetExtraLosslessDirs(const std::vector<std::string>& dirs) {
    std::string p8 = WToUtf8(GetExtraDirsFilePath());
    std::ofstream fout(p8, std::ios::trunc);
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

    // C3: Also scan user-configured external music/NAS folders (read-only, never deleted by DeleteLosslessFile)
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
    if (g_workerThread.joinable()) {
        g_workerThread.join();
    }
    uint64_t gen = g_generation.fetch_add(1, std::memory_order_acq_rel) + 1;
    g_workerThread = std::thread(AnchorWorkerLoop, filename, hintSec, gen);
    return true;
}

void StopLossless() {
    g_generation.fetch_add(1, std::memory_order_acq_rel);
    g_playing.store(false, std::memory_order_release);
    g_capState.store(CapIdle, std::memory_order_release);
    std::lock_guard<std::mutex> lk(g_metaLock);
    g_status.active = false;
    if (g_status.state == "playing" || g_status.state == "capturing" || g_status.state == "matching") {
        g_status.state = "idle";
    }
}

bool DeleteLosslessFile(const std::string& filename) {
    // Strictly allow deleting ONLY files inside primary lossless dir (never external NAS/music folders)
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
        {
            std::lock_guard<std::mutex> lk(g_ctrlLock);
            if (g_workerThread.joinable()) g_workerThread.join();
        }
        for (int i = 0; i < 40 && g_activeWriters.load(std::memory_order_acquire) > 0; ++i) {
            SleepMs(10);
        }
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

void NotifyLosslessSourceReset(uint64_t) {
    g_varispeedActive = false;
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

    // C6: Blind ABX instant dry-Spotify bypass while keeping ring cursor synchronized!
    const int abx = g_abxMode.load(std::memory_order_acquire);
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
        const bool forceDry = (abx == 1);
        for (uint32_t i = 0; i < frames; ++i) {
            g_crossfade = forceDry ? std::max(0.0f, g_crossfade - fadeStep) : std::min(1.0f, g_crossfade + fadeStep);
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
        const bool forceDry = (abx == 1);
        for (uint32_t i = 0; i < frames; ++i) {
            g_crossfade = forceDry ? std::max(0.0f, g_crossfade - fadeStep) : std::min(1.0f, g_crossfade + fadeStep);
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
