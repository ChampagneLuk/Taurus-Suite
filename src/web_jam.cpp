#include "web_jam.h"
#include "audio_dsp.h"
#include "log_util.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <winsock2.h>
#include <ws2tcpip.h>
#include <iphlpapi.h>
#include <windows.h>

#include <algorithm>
#include <atomic>
#include <cctype>
#include <charconv>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <deque>
#include <locale>
#include <memory>
#include <mutex>
#include <sstream>
#include <string>
#include <unordered_map>
#include <vector>

namespace taurus {

namespace {

SRWLOCK g_jamLock = SRWLOCK_INIT;
std::mutex g_jamCtrlLock;
std::mutex g_activeSockLock;
std::vector<SOCKET> g_activeClientSocks;

std::string g_trackStateJson =
    "{\"title\":\"Waiting for Spotify\",\"artist\":\"\",\"album\":\"\",\"cover\":\"\","
    "\"isPlaying\":false,\"positionMs\":0,\"durationMs\":0,\"volume\":1,\"lyric\":\"\",\"nextLyric\":\"\"}";
std::deque<std::string> g_cmdQueue;

struct ChatMsg {
    uint64_t id = 0;
    uint64_t ts = 0;
    std::string user;
    std::string text;
};
std::deque<ChatMsg> g_chatLog;
uint64_t g_chatSeq = 0;
std::unordered_map<std::string, uint64_t> g_guestLastSeen;

std::atomic<bool> g_running{false};
std::atomic<bool> g_stop{false};
std::atomic<bool> g_lanStreamEnabled{false};
HANDLE g_jamThread = nullptr;
std::atomic<int> g_activeWorkers{0};

// Lazy-allocated lock-free broadcast ring for LAN / Tunnel Audio Streaming (0 B static BSS in subprocesses!)
constexpr uint32_t kStreamRingFrames = 1u << 17; // 131,072 stereo frames (~2.9s = 512 KB only while enabled)
constexpr uint32_t kStreamRingMask = kStreamRingFrames - 1;
std::mutex g_ringAllocLock;
std::unique_ptr<int16_t[]> g_streamRingOwn;
std::atomic<int16_t*> g_streamRingPtr{nullptr};
std::atomic<int> g_ringAudioInFlight{0};
std::atomic<uint64_t> g_streamWrite{0};
std::atomic<uint32_t> g_streamRate{44100};
std::atomic<int> g_streamClients{0};
constexpr int16_t kSharedSilence[2048 * 2]{};

void TrackClientSocket(SOCKET s) {
    std::lock_guard<std::mutex> lk(g_activeSockLock);
    g_activeClientSocks.push_back(s);
}

void UntrackClientSocket(SOCKET s) {
    std::lock_guard<std::mutex> lk(g_activeSockLock);
    auto it = std::find(g_activeClientSocks.begin(), g_activeClientSocks.end(), s);
    if (it != g_activeClientSocks.end()) g_activeClientSocks.erase(it);
}

void ShutdownAllClientSockets() {
    std::lock_guard<std::mutex> lk(g_activeSockLock);
    for (SOCKET s : g_activeClientSocks) {
        if (s != INVALID_SOCKET) shutdown(s, SD_BOTH);
    }
}

void EnsureStreamRingAllocated() {
    std::lock_guard<std::mutex> lk(g_ringAllocLock);
    if (!g_streamRingOwn) {
        g_streamRingOwn.reset(new int16_t[kStreamRingFrames * 2]{});
        g_streamRingPtr.store(g_streamRingOwn.get(), std::memory_order_release);
    }
}

void ReleaseStreamRingIfIdle() {
    std::lock_guard<std::mutex> lk(g_ringAllocLock);
    if (g_lanStreamEnabled.load(std::memory_order_acquire) || g_streamClients.load(std::memory_order_acquire) > 0) return;
    g_streamRingPtr.store(nullptr, std::memory_order_release);
    for (int i = 0; i < 40 && g_ringAudioInFlight.load(std::memory_order_acquire) > 0; ++i) Sleep(2);
    if (g_ringAudioInFlight.load(std::memory_order_acquire) == 0 &&
        !g_lanStreamEnabled.load(std::memory_order_acquire) &&
        g_streamClients.load(std::memory_order_acquire) == 0) {
        g_streamRingOwn.reset();
    }
}

// UTF-8 safe byte truncation: never slices mid-multibyte codepoint!
std::string Utf8TruncateJam(const std::string& s, size_t maxBytes) {
    if (s.size() <= maxBytes) return s;
    size_t len = maxBytes;
    while (len > 0 && (static_cast<unsigned char>(s[len]) & 0xC0) == 0x80) --len;
    return s.substr(0, len);
}

std::string JamJsonEsc(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 8);
    for (unsigned char ch : s) {
        if (ch == '"' || ch == '\\') { out.push_back('\\'); out.push_back(static_cast<char>(ch)); }
        else if (ch == '\n') out += "\\n";
        else if (ch == '\r') out += "\\r";
        else if (ch == '\t') out += "\\t";
        else if (ch >= 32) out.push_back(static_cast<char>(ch));
    }
    return out;
}

bool SendBytesAll(SOCKET s, const char* data, size_t len) {
    size_t sent = 0;
    while (sent < len) {
        int n = send(s, data + sent, static_cast<int>(len - sent), 0);
        if (n <= 0) return false;
        sent += static_cast<size_t>(n);
    }
    return true;
}

bool SendHttpChunk(SOCKET s, const char* data, size_t len) {
    if (len == 0) return true;
    char hdr[24];
    int hlen = snprintf(hdr, sizeof(hdr), "%zx\r\n", len);
    if (hlen <= 0) return false;
    return SendBytesAll(s, hdr, static_cast<size_t>(hlen))
        && SendBytesAll(s, data, len)
        && SendBytesAll(s, "\r\n", 2);
}

void TouchGuestCid(const std::string& cid) {
    if (cid.empty() || cid.size() > 48) return;
    std::string clean;
    for (char c : cid) {
        if (std::isalnum(static_cast<unsigned char>(c)) || c == '-' || c == '_') clean.push_back(c);
    }
    if (clean.empty()) return;
    uint64_t now = GetTickCount64();
    AcquireSRWLockExclusive(&g_jamLock);
    auto itExist = g_guestLastSeen.find(clean);
    if (itExist != g_guestLastSeen.end()) {
        itExist->second = now;
    } else {
        if (g_guestLastSeen.size() >= 128) {
            for (auto it = g_guestLastSeen.begin(); it != g_guestLastSeen.end();) {
                if (now - it->second > 10000) it = g_guestLastSeen.erase(it);
                else ++it;
            }
        }
        // Hard cap prevents memory flood under unique ?cid= spam within 10s
        if (g_guestLastSeen.size() < 128) {
            g_guestLastSeen[clean] = now;
        }
    }
    ReleaseSRWLockExclusive(&g_jamLock);
}

int CountOnlineGuestsLocked(uint64_t now) {
    int cnt = 0;
    for (auto it = g_guestLastSeen.begin(); it != g_guestLastSeen.end();) {
        if (now - it->second > 10000) it = g_guestLastSeen.erase(it);
        else { ++cnt; ++it; }
    }
    return cnt;
}

std::string ExtractQueryParam(const std::string& rawTarget, const char* key) {
    size_t q = rawTarget.find('?');
    if (q == std::string::npos) return {};
    std::string needle = std::string(key) + "=";
    size_t p = q + 1;
    while (p < rawTarget.size()) {
        size_t amp = rawTarget.find('&', p);
        size_t end = (amp == std::string::npos) ? rawTarget.size() : amp;
        if (rawTarget.compare(p, needle.size(), needle) == 0) {
            return rawTarget.substr(p + needle.size(), end - (p + needle.size()));
        }
        if (amp == std::string::npos) break;
        p = amp + 1;
    }
    return {};
}

// Proper flat JSON object parser with \uXXXX UTF-8 decoding & locale-independent numbers (no key-collision bugs!)
struct JamFlatObj {
    std::unordered_map<std::string, std::string> strs;
    std::unordered_map<std::string, double> nums;
};

static void AppendUtf8Jam(std::string& out, uint32_t cp) {
    if (cp >= 0xD800 && cp <= 0xDFFF) cp = 0xFFFD;
    if (cp <= 0x7F) out.push_back(static_cast<char>(cp));
    else if (cp <= 0x7FF) {
        out.push_back(static_cast<char>(0xC0 | (cp >> 6)));
        out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
    } else if (cp <= 0xFFFF) {
        out.push_back(static_cast<char>(0xE0 | (cp >> 12)));
        out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
        out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
    } else if (cp <= 0x10FFFF) {
        out.push_back(static_cast<char>(0xF0 | (cp >> 18)));
        out.push_back(static_cast<char>(0x80 | ((cp >> 12) & 0x3F)));
        out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
        out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
    }
}

bool ParseJamJsonObj(const std::string& js, JamFlatObj& out) {
    size_t i = 0;
    auto skipWs = [&]() { while (i < js.size() && (js[i] == ' ' || js[i] == '\t' || js[i] == '\r' || js[i] == '\n')) ++i; };
    auto hex4 = [&](uint32_t& cp) -> bool {
        if (i + 4 > js.size()) return false;
        uint32_t v = 0;
        for (int k = 0; k < 4; ++k) {
            char c = js[i++]; v <<= 4;
            if (c >= '0' && c <= '9') v |= static_cast<uint32_t>(c - '0');
            else if (c >= 'a' && c <= 'f') v |= static_cast<uint32_t>(10 + c - 'a');
            else if (c >= 'A' && c <= 'F') v |= static_cast<uint32_t>(10 + c - 'A');
            else return false;
        }
        cp = v; return true;
    };
    auto parseStr = [&](std::string& dst, size_t maxBytes) -> bool {
        skipWs();
        if (i >= js.size() || js[i] != '"') return false;
        ++i; dst.clear();
        while (i < js.size()) {
            char c = js[i++];
            if (c == '"') return true;
            if (c == '\\') {
                if (i >= js.size()) return false;
                char e = js[i++];
                if (e == 'n') { if (dst.size() < maxBytes) dst.push_back('\n'); }
                else if (e == 'r') { if (dst.size() < maxBytes) dst.push_back('\r'); }
                else if (e == 't') { if (dst.size() < maxBytes) dst.push_back('\t'); }
                else if (e == 'u') {
                    uint32_t cp = 0;
                    if (!hex4(cp)) return false;
                    if (cp >= 0xD800 && cp <= 0xDBFF && i + 2 <= js.size() && js[i] == '\\' && js[i + 1] == 'u') {
                        size_t sv = i; i += 2; uint32_t lo = 0;
                        if (hex4(lo) && lo >= 0xDC00 && lo <= 0xDFFF) cp = 0x10000 + (((cp - 0xD800) << 10) | (lo - 0xDC00));
                        else { i = sv; cp = 0xFFFD; }
                    }
                    if (dst.size() + 4 <= maxBytes) AppendUtf8Jam(dst, cp);
                } else {
                    if (dst.size() < maxBytes) dst.push_back(e);
                }
            } else {
                if (dst.size() < maxBytes) dst.push_back(c);
            }
        }
        return false;
    };
    skipWs();
    if (i >= js.size() || js[i] != '{') return false;
    ++i; skipWs();
    if (i < js.size() && js[i] == '}') return true;
    int fields = 0;
    while (i < js.size() && fields < 32) {
        std::string key;
        if (!parseStr(key, 64)) return false;
        skipWs();
        if (i >= js.size() || js[i] != ':') return false;
        ++i; skipWs();
        if (i >= js.size()) return false;
        if (js[i] == '"') {
            std::string val;
            if (!parseStr(val, 512)) return false;
            out.strs[std::move(key)] = std::move(val);
        } else if (js[i] == '-' || (js[i] >= '0' && js[i] <= '9')) {
            double v = 0.0;
            auto res = std::from_chars(js.data() + i, js.data() + js.size(), v);
            if (res.ec != std::errc() || !std::isfinite(v)) return false;
            i = static_cast<size_t>(res.ptr - js.data());
            out.nums[std::move(key)] = v;
        } else if (js.compare(i, 4, "true") == 0) { i += 4; }
        else if (js.compare(i, 5, "false") == 0) { i += 5; }
        else if (js.compare(i, 4, "null") == 0) { i += 4; }
        else return false;
        ++fields;
        skipWs();
        if (i < js.size() && js[i] == ',') { ++i; continue; }
        if (i < js.size() && js[i] == '}') return true;
        return false;
    }
    return false;
}

std::string SanitizeGuestCommandJson(const std::string& body) {
    JamFlatObj obj;
    if (!ParseJamJsonObj(body, obj)) return "";
    auto itAct = obj.strs.find("action");
    if (itAct == obj.strs.end()) return "";
    const std::string& action = itAct->second;
    std::ostringstream os;
    os.imbue(std::locale::classic());
    if (action == "prev" || action == "next" || action == "toggle" || action == "play" || action == "pause") {
        os << "{\"action\":\"" << action << "\"}";
        return os.str();
    }
    if (action == "seek") {
        auto it = obj.nums.find("positionMs");
        if (it == obj.nums.end()) return "";
        long long pos = static_cast<long long>(std::max(0.0, std::min(36000000.0, it->second)));
        os << "{\"action\":\"seek\",\"positionMs\":" << pos << "}";
        return os.str();
    }
    if (action == "volume") {
        auto it = obj.nums.find("volume");
        if (it == obj.nums.end()) return "";
        double vol = std::max(0.0, std::min(1.0, it->second));
        os << "{\"action\":\"volume\",\"volume\":" << vol << "}";
        return os.str();
    }
    if (action == "queue") {
        auto it = obj.strs.find("uri");
        if (it == obj.strs.end() || it->second.empty()) return "";
        os << "{\"action\":\"queue\",\"uri\":\"" << JamJsonEsc(Utf8TruncateJam(it->second, 256)) << "\"}";
        return os.str();
    }
    return "";
}

struct StreamJob {
    SOCKET sock = INVALID_SOCKET;
    bool wavHeader = false;
};

DWORD WINAPI LanStreamClientProc(LPVOID param) {
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    auto* job = static_cast<StreamJob*>(param);
    SOCKET c = job->sock;
    bool wantWav = job->wavHeader;
    delete job;

    DWORD sndTo = 4000;
    setsockopt(c, SOL_SOCKET, SO_SNDTIMEO, reinterpret_cast<const char*>(&sndTo), sizeof(sndTo));
    BOOL nodelay = TRUE;
    setsockopt(c, IPPROTO_TCP, TCP_NODELAY, reinterpret_cast<const char*>(&nodelay), sizeof(nodelay));

    uint32_t sr = g_streamRate.load(std::memory_order_relaxed);
    if (sr < 8000 || sr > 192000) sr = 44100;

    std::ostringstream hdr;
    hdr.imbue(std::locale::classic());
    hdr << "HTTP/1.1 200 OK\r\n"
        << "Content-Type: " << (wantWav ? "audio/wav" : "application/octet-stream") << "\r\n"
        << "Transfer-Encoding: chunked\r\n"
        << "X-Sample-Rate: " << sr << "\r\n"
        << "X-Channels: 2\r\n"
        << "X-Accel-Buffering: no\r\n"
        << "Access-Control-Allow-Origin: *\r\n"
        << "Access-Control-Expose-Headers: X-Sample-Rate, X-Channels\r\n"
        << "Cache-Control: no-cache, no-store, no-transform\r\n"
        << "Connection: close\r\n\r\n";
    std::string hdrStr = hdr.str();
    bool ok = SendBytesAll(c, hdrStr.data(), hdrStr.size());

    if (ok && wantWav) {
        uint8_t wav[44]{};
        uint32_t infData = 0x7FFFFF00u;
        uint32_t infRiff = infData + 36;
        uint16_t pcmTag = 1, ch = 2, blockAlign = 4, bits = 16;
        uint32_t fmtSz = 16, byteRate = sr * 4;
        std::memcpy(wav + 0, "RIFF", 4);  std::memcpy(wav + 4, &infRiff, 4);
        std::memcpy(wav + 8, "WAVE", 4);  std::memcpy(wav + 12, "fmt ", 4);
        std::memcpy(wav + 16, &fmtSz, 4); std::memcpy(wav + 20, &pcmTag, 2);
        std::memcpy(wav + 22, &ch, 2);    std::memcpy(wav + 24, &sr, 4);
        std::memcpy(wav + 28, &byteRate, 4); std::memcpy(wav + 32, &blockAlign, 2);
        std::memcpy(wav + 34, &bits, 2);  std::memcpy(wav + 36, "data", 4);
        std::memcpy(wav + 40, &infData, 4);
        ok = SendHttpChunk(c, reinterpret_cast<const char*>(wav), sizeof(wav));
    }

    uint64_t rd = g_streamWrite.load(std::memory_order_acquire);
    int16_t chunk[2048 * 2];
    const uint32_t silentFrames = std::max<uint32_t>(512, std::min<uint32_t>(2048, sr / 40));
    uint64_t lastSentTick = GetTickCount64();

    while (ok && !g_stop.load(std::memory_order_acquire) && g_lanStreamEnabled.load(std::memory_order_acquire)) {
        const int16_t* ring = g_streamRingPtr.load(std::memory_order_acquire);
        uint64_t wt = g_streamWrite.load(std::memory_order_acquire);
        if (!ring || wt <= rd) {
            uint64_t now = GetTickCount64();
            if (now - lastSentTick >= 25) {
                ok = SendHttpChunk(c, reinterpret_cast<const char*>(kSharedSilence), static_cast<size_t>(silentFrames) * 4);
                lastSentTick = now;
            } else {
                Sleep(12);
            }
            continue;
        }
        uint64_t avail = wt - rd;
        if (avail > kStreamRingFrames / 2) rd = wt - 4096;
        uint32_t take = static_cast<uint32_t>(std::min<uint64_t>(wt - rd, 2048));
        if (take < 512 && (GetTickCount64() - lastSentTick) < 20) {
            Sleep(8);
            continue;
        }
        for (uint32_t i = 0; i < take; ++i) {
            uint32_t idx = static_cast<uint32_t>((rd + i) & kStreamRingMask);
            chunk[2 * i] = ring[2 * idx];
            chunk[2 * i + 1] = ring[2 * idx + 1];
        }
        rd += take;
        ok = SendHttpChunk(c, reinterpret_cast<const char*>(chunk), static_cast<size_t>(take) * 4);
        lastSentTick = GetTickCount64();
    }
    if (ok) SendBytesAll(c, "0\r\n\r\n", 5);
    UntrackClientSocket(c);
    closesocket(c);
    g_streamClients.fetch_sub(1, std::memory_order_release);
    ReleaseStreamRingIfIdle();
    return 0;
}

// Dark Liquid Glass Listen Together Web App (WebAudio PCM streamer, live lyrics, presence, chat & tab-hidden pause!)
const char* kWebJamHtml = R"HTML(<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"/>
<title>Taurus Listen Together</title>
<style>
  :root{--accent:#1ed760;--bg:#0b0c10;}
  *{box-sizing:border-box;-webkit-tap-highlight-color:transparent;}
  body{margin:0;min-height:100vh;color:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
    background:var(--bg);display:flex;align-items:center;justify-content:center;padding:16px;overflow-x:hidden;}
  .bg{position:fixed;inset:-40px;background-size:cover;background-position:center;filter:blur(48px) saturate(180%) brightness(0.42);z-index:-1;transition:background-image .5s ease;}
  .card{width:100%;max-width:430px;padding:20px;border-radius:26px;background:rgba(24,26,32,0.72);
    backdrop-filter:blur(28px) saturate(160%);-webkit-backdrop-filter:blur(28px) saturate(160%);
    border:1px solid rgba(255,255,255,0.14);box-shadow:0 24px 64px rgba(0,0,0,0.65);}
  .hdr{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px;}
  .badge{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:rgba(255,255,255,.82);}
  .dot{width:8px;height:8px;border-radius:50%;background:var(--accent);box-shadow:0 0 10px var(--accent);}
  .pill{font-size:10.5px;padding:3px 9px;border-radius:999px;background:rgba(30,215,96,0.16);color:#8ff3b3;font-weight:700;white-space:nowrap;}
  .cover{width:100%;aspect-ratio:1/1;border-radius:18px;object-fit:cover;background:rgba(255,255,255,0.06);box-shadow:0 16px 38px rgba(0,0,0,0.48);margin-bottom:14px;}
  .title{font-size:19px;font-weight:800;letter-spacing:-0.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
  .artist{font-size:13.5px;color:rgba(255,255,255,0.68);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
  .lyric-wrap{margin:12px 0 10px;padding:10px 12px;border-radius:13px;background:rgba(255,255,255,0.07);min-height:46px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:3px;}
  .lyric{font-size:13.5px;font-weight:650;line-height:1.35;color:#fff;}
  .lyric-next{font-size:11.5px;line-height:1.3;color:rgba(255,255,255,0.48);}
  .prog-wrap{margin:10px 0;}
  .range{width:100%;accent-color:var(--accent);cursor:pointer;}
  .times{display:flex;justify-content:space-between;font-size:11px;color:rgba(255,255,255,0.55);font-variant-numeric:tabular-nums;}
  .ctrls{display:flex;align-items:center;justify-content:center;gap:18px;margin:12px 0;}
  .btn{border:none;border-radius:50%;background:rgba(255,255,255,0.12);color:#fff;width:46px;height:46px;font-size:18px;cursor:pointer;display:grid;place-items:center;}
  .btn.play{width:58px;height:58px;background:#fff;color:#000;font-size:21px;}
  .btn:active{transform:scale(0.94);}
  .vol-row{display:flex;align-items:center;gap:10px;margin:8px 0 12px;font-size:12px;color:rgba(255,255,255,0.68);}
  .row{display:flex;gap:8px;margin-top:8px;}
  .inp{flex:1;padding:9px 11px;border-radius:11px;border:1px solid rgba(255,255,255,0.14);background:rgba(0,0,0,0.38);color:#fff;font-size:12.5px;outline:none;min-width:0;}
  .act{padding:9px 13px;border-radius:11px;border:none;background:var(--accent);color:#000;font-weight:700;font-size:12.5px;cursor:pointer;white-space:nowrap;}
  .act.stop{background:#ef4444;color:#fff;}
  .stream-box{margin-top:11px;padding:10px 12px;border-radius:14px;background:rgba(30,215,96,0.08);border:1px solid rgba(30,215,96,0.24);}
  .stream-top{display:flex;align-items:center;justify-content:space-between;gap:8px;}
  .stream-st{font-size:11.5px;color:rgba(255,255,255,0.78);}
  .chat-box{margin-top:12px;padding:10px;border-radius:14px;background:rgba(0,0,0,0.28);border:1px solid rgba(255,255,255,0.08);}
  .chat-log{max-height:120px;overflow-y:auto;display:flex;flex-direction:column;gap:5px;margin-bottom:8px;font-size:12px;}
  .chat-item{line-height:1.3;word-break:break-word;color:rgba(255,255,255,0.88);}
  .chat-user{font-weight:700;color:#1ed760;margin-right:5px;}
  .msg{font-size:11.5px;color:var(--accent);margin-top:6px;min-height:15px;text-align:center;}
  canvas{width:100%;height:30px;display:block;margin-top:6px;}
</style>
</head>
<body>
<div class="bg" id="bg"></div>
<div class="card">
  <div class="hdr">
    <div class="badge"><span class="dot"></span> Taurus Listen Together</div>
    <span class="pill" id="listeners">1 in room · 0 listening</span>
  </div>
  <img class="cover" id="cover" alt=""/>
  <div class="title" id="title">Connecting...</div>
  <div class="artist" id="artist"></div>
  <canvas id="spec" width="320" height="30"></canvas>
  <div class="lyric-wrap">
    <div class="lyric" id="lyric">Waiting for synced lyrics...</div>
    <div class="lyric-next" id="lyricNext"></div>
  </div>
  <div class="prog-wrap">
    <input type="range" class="range" id="seek" min="0" max="1000" value="0"/>
    <div class="times"><span id="pos">0:00</span><span id="dur">0:00</span></div>
  </div>
  <div class="ctrls">
    <button class="btn" onclick="sendCmd({action:'prev'})">&#9198;</button>
    <button class="btn play" id="playBtn" onclick="sendCmd({action:'toggle'})">&#9654;</button>
    <button class="btn" onclick="sendCmd({action:'next'})">&#9197;</button>
  </div>
  <div class="vol-row">
    <span>Host Vol</span>
    <input type="range" class="range" id="vol" min="0" max="100" value="100"/>
    <span id="volTxt">100%</span>
  </div>
  <div class="row">
    <input class="inp" id="qInput" placeholder="Paste Spotify track URL or URI..."/>
    <button class="act" onclick="addQueue()">+ Queue</button>
  </div>
  <div class="stream-box">
    <div class="stream-top">
      <div>
        <div style="font-size:12px;font-weight:700;color:#fff">Live Party Audio Stream</div>
        <div class="stream-st" id="streamStatus">Click Listen Live to hear Host audio in real time</div>
      </div>
      <button class="act" id="streamBtn" onclick="toggleLiveAudio()">&#9654; Listen Live</button>
    </div>
    <div class="vol-row" style="margin:8px 0 0">
      <span>My Audio</span>
      <input type="range" class="range" id="localVol" min="0" max="100" value="90"/>
      <span id="localVolTxt">90%</span>
    </div>
  </div>
  <div class="chat-box">
    <div style="font-size:11px;font-weight:700;color:rgba(255,255,255,0.7);margin-bottom:6px">Room Chat</div>
    <div class="chat-log" id="chatLog"><div style="color:rgba(255,255,255,0.45)">Say hi to the room...</div></div>
    <div class="row" style="margin-top:0">
      <input class="inp" id="chatName" style="max-width:96px" placeholder="Name" value="Guest"/>
      <input class="inp" id="chatMsg" placeholder="Message..." onkeydown="if(event.key==='Enter')sendChat()"/>
      <button class="act" onclick="sendChat()">Send</button>
    </div>
  </div>
  <div class="msg" id="msg"></div>
</div>
<script>
const CID=(localStorage.getItem('taurus_jam_cid')||('g'+Math.random().toString(36).slice(2,10)+Date.now().toString(36).slice(-4)));
try{localStorage.setItem('taurus_jam_cid',CID);}catch{}
let seeking=false, volDrag=false, curDur=0, lastChatId=0, lastCover='', hostPlaying=false;
let stateBusy=false, chatBusy=false, specBusy=false;
const fmt=ms=>{const s=Math.max(0,Math.floor(ms/1000));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
const safeImgUrl=u=>{try{const p=new URL(u,location.href);return (p.protocol==='https:'||p.protocol==='http:')?p.href:'';}catch{return '';}};

let audioCtx=null, gainNode=null, streamAbort=null, streaming=false, nextPlayTime=0;
const localVolEl=document.getElementById('localVol');
localVolEl.addEventListener('input',()=>{
  document.getElementById('localVolTxt').textContent=localVolEl.value+'%';
  if(gainNode && audioCtx) gainNode.gain.setTargetAtTime(Number(localVolEl.value)/100, audioCtx.currentTime, 0.02);
});
function setStreamUi(active, text){
  const btn=document.getElementById('streamBtn');
  btn.textContent=active?'\u25A0 Stop Audio':'\u25B6 Listen Live';
  btn.className=active?'act stop':'act';
  document.getElementById('streamStatus').textContent=text;
}
function stopLiveAudio(msg){
  streaming=false;
  if(streamAbort){try{streamAbort.abort();}catch{} streamAbort=null;}
  if(audioCtx){try{audioCtx.close();}catch{} audioCtx=null; gainNode=null;}
  setStreamUi(false, msg||'Stopped — click Listen Live to reconnect');
}
async function startLiveAudio(){
  stopLiveAudio();
  streaming=true;
  setStreamUi(true, 'Connecting to Host audio stream...');
  try{
    const AC=window.AudioContext||window.webkitAudioContext;
    audioCtx=new AC();
    if(audioCtx.state==='suspended') await audioCtx.resume();
    gainNode=audioCtx.createGain();
    gainNode.gain.value=Number(localVolEl.value)/100;
    gainNode.connect(audioCtx.destination);
    streamAbort=new AbortController();
    const res=await fetch('/stream.pcm?cid='+encodeURIComponent(CID)+'&t='+Date.now(), {cache:'no-store', signal:streamAbort.signal});
    if(!res.ok || !res.body){
      stopLiveAudio('Party Audio Stream is disabled on Host (enable it in System tab)');
      return;
    }
    const sr=Math.max(8000, Math.min(192000, parseInt(res.headers.get('X-Sample-Rate')||'44100',10)||44100));
    setStreamUi(true, 'LIVE · '+(sr/1000).toFixed(sr%1000?1:0)+' kHz Stereo PCM');
    const reader=res.body.getReader();
    let carry=new Uint8Array(0);
    nextPlayTime=audioCtx.currentTime+0.18;
    while(streaming){
      const {value, done}=await reader.read();
      if(done || !streaming) break;
      if(!value || !value.length) continue;
      const merged=new Uint8Array(carry.length+value.length);
      merged.set(carry,0); merged.set(value,carry.length);
      const frames=Math.floor(merged.length/4);
      const used=frames*4;
      carry=merged.slice(used);
      if(frames<=0 || !audioCtx) continue;
      const dv=new DataView(merged.buffer, merged.byteOffset, used);
      const ab=audioCtx.createBuffer(2, frames, sr);
      const chL=ab.getChannelData(0), chR=ab.getChannelData(1);
      for(let i=0;i<frames;i++){
        chL[i]=dv.getInt16(i*4, true)/32768.0;
        chR[i]=dv.getInt16(i*4+2, true)/32768.0;
      }
      const now=audioCtx.currentTime;
      if(nextPlayTime<now+0.02 || nextPlayTime>now+0.90) nextPlayTime=now+0.16;
      const src=audioCtx.createBufferSource();
      src.buffer=ab; src.connect(gainNode); src.start(nextPlayTime);
      nextPlayTime+=ab.duration;
    }
    if(streaming) stopLiveAudio('Stream ended — click Listen Live to reconnect');
  }catch(err){
    if(streaming) stopLiveAudio('Stream disconnected — click Listen Live to retry');
  }
}
function toggleLiveAudio(){ if(streaming) stopLiveAudio(); else startLiveAudio(); }

async function sendCmd(obj){
  try{await fetch('/jam/command',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(obj)});}catch{}
}
async function addQueue(){
  const inp=document.getElementById('qInput');
  const v=inp.value.trim(); if(!v) return;
  await sendCmd({action:'queue',uri:v});
  inp.value='';
  const m=document.getElementById('msg'); m.textContent='Added to Spotify queue';
  setTimeout(()=>m.textContent='',2500);
}
async function sendChat(){
  const u=(document.getElementById('chatName').value||'Guest').trim().slice(0,24);
  const inp=document.getElementById('chatMsg');
  const t=inp.value.trim().slice(0,240);
  if(!t) return;
  inp.value='';
  try{
    await fetch('/jam/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user:u,text:t})});
    pollChat();
  }catch{}
}
const seekEl=document.getElementById('seek');
seekEl.addEventListener('pointerdown',()=>seeking=true);
window.addEventListener('pointerup',()=>{seeking=false;volDrag=false;});
seekEl.addEventListener('change',()=>{seeking=false; if(curDur>0) sendCmd({action:'seek',positionMs:Math.round((seekEl.value/1000)*curDur)});});
const volEl=document.getElementById('vol');
volEl.addEventListener('pointerdown',()=>volDrag=true);
volEl.addEventListener('input',()=>document.getElementById('volTxt').textContent=volEl.value+'%');
volEl.addEventListener('change',()=>{volDrag=false; sendCmd({action:'volume',volume:Number(volEl.value)/100});});

function updateCounts(guests, listeners){
  const g=Math.max(1, Number(guests||0));
  const l=Math.max(0, Number(listeners||0));
  document.getElementById('listeners').textContent=g+' in room · '+l+' listening';
}
async function pollState(){
  if(document.hidden || stateBusy) return; stateBusy=true;
  try{
    const r=await fetch('/jam/state?cid='+encodeURIComponent(CID),{cache:'no-store'});
    if(!r.ok) return;
    const d=await r.json();
    hostPlaying=!!d.isPlaying;
    document.getElementById('title').textContent=d.title||'Spotify paused';
    document.getElementById('artist').textContent=d.artist||'';
    const safeCover=safeImgUrl(d.cover||'');
    if(safeCover && safeCover!==lastCover){
      lastCover=safeCover;
      document.getElementById('cover').src=safeCover;
      document.getElementById('bg').style.backgroundImage='url('+JSON.stringify(safeCover)+')';
    }
    document.getElementById('playBtn').textContent=d.isPlaying?'\u275A\u275A':'\u25B6';
    document.getElementById('lyric').textContent=d.lyric||(d.isPlaying?'♪ Instrumental / Syncing lyrics...':'Paused on Host');
    document.getElementById('lyricNext').textContent=d.nextLyric||'';
    curDur=d.durationMs||0;
    document.getElementById('pos').textContent=fmt(d.positionMs||0);
    document.getElementById('dur').textContent=fmt(curDur);
    if(!seeking && curDur>0) seekEl.value=String(Math.round((d.positionMs/curDur)*1000));
    if(!volDrag && typeof d.volume==='number'){
      const vp=Math.round(d.volume*100);
      volEl.value=String(vp);
      document.getElementById('volTxt').textContent=vp+'%';
    }
    if(typeof d.onlineGuests==='number' || typeof d.streamClients==='number'){
      updateCounts(d.onlineGuests, d.streamClients);
    }
  }catch{} finally{stateBusy=false;}
}
async function pollChat(){
  if(document.hidden || chatBusy) return; chatBusy=true;
  try{
    const r=await fetch('/jam/chat?cid='+encodeURIComponent(CID),{cache:'no-store'});
    if(!r.ok) return;
    const d=await r.json();
    updateCounts(d.onlineGuests, d.streamClients);
    const msgs=d.messages||[];
    if(!msgs.length) return;
    const topId=msgs[msgs.length-1].id||0;
    if(topId===lastChatId) return;
    lastChatId=topId;
    const box=document.getElementById('chatLog');
    box.textContent='';
    for(const m of msgs){
      const row=document.createElement('div'); row.className='chat-item';
      const u=document.createElement('span'); u.className='chat-user'; u.textContent=m.user+':';
      const t=document.createElement('span'); t.textContent=m.text;
      row.appendChild(u); row.appendChild(t); box.appendChild(row);
    }
    box.scrollTop=box.scrollHeight;
  }catch{} finally{chatBusy=false;}
}
const specCv=document.getElementById('spec'), specCtx=specCv.getContext('2d');
async function pollSpec(){
  if(document.hidden || !hostPlaying || specBusy) return; specBusy=true;
  try{
    const r=await fetch('/jam/spectrum',{cache:'no-store'});
    if(!r.ok) return;
    const d=await r.json();
    specCtx.clearRect(0,0,specCv.width,specCv.height);
    const b=d.bands||[], w=specCv.width/Math.max(1,b.length);
    specCtx.fillStyle='rgba(30,215,96,0.78)';
    for(let i=0;i<b.length;i++){
      const v=Number.isFinite(b[i])?b[i]:0;
      const h=Math.max(2,v*specCv.height);
      specCtx.fillRect(i*w+2,specCv.height-h,Math.max(2,w-4),h);
    }
  }catch{} finally{specBusy=false;}
}
document.addEventListener('visibilitychange',()=>{ if(!document.hidden){ pollState(); pollChat(); } });
setInterval(pollState,750); pollState();
setInterval(pollChat,1600); pollChat();
setInterval(pollSpec,250);
</script>
</body></html>)HTML";

bool SendResp(SOCKET c, int code, const char* status, const char* ctype, const std::string& body, bool keepAlive = false) {
    std::ostringstream os;
    os.imbue(std::locale::classic());
    os << "HTTP/1.1 " << code << " " << status << "\r\n"
       << "Access-Control-Allow-Origin: *\r\n"
       << "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
       << "Access-Control-Allow-Headers: Content-Type\r\n"
       << "Cache-Control: no-store\r\n"
       << "Connection: " << (keepAlive ? "keep-alive" : "close") << "\r\n";
    if (keepAlive) os << "Keep-Alive: timeout=10, max=200\r\n";
    if (ctype) {
        os << "Content-Type: " << ctype << "\r\n"
           << "Content-Length: " << body.size() << "\r\n\r\n"
           << body;
    } else {
        os << "Content-Length: 0\r\n\r\n";
    }
    std::string raw = os.str();
    return SendBytesAll(c, raw.data(), raw.size());
}

std::string SerializeSpectrumJson() {
    SpectrumSnapshot sp = ComputeLiveSpectrum(false); // WebJam does not use 4096-pt chromagram!
    std::ostringstream os;
    os.imbue(std::locale::classic());
    os << "{\"rms\":" << (std::isfinite(sp.rms) ? sp.rms : 0.0f)
       << ",\"peak\":" << (std::isfinite(sp.peak) ? sp.peak : 0.0f) << ",\"bands\":[";
    for (uint32_t i = 0; i < kSpectrumBins; ++i) {
        if (i > 0) os << ",";
        os << (std::isfinite(sp.bands[i]) ? sp.bands[i] : 0.0f);
    }
    os << "]}";
    return os.str();
}

std::string BuildDecoratedStateJson() {
    std::string base = GetWebJamTrackState();
    int listeners = g_streamClients.load(std::memory_order_relaxed);
    int guests = GetWebJamOnlineGuests();
    bool streamOn = g_lanStreamEnabled.load(std::memory_order_relaxed);
    size_t closePos = base.rfind('}');
    if (closePos != std::string::npos) {
        // Check if JSON object is empty ({}) so we don't emit invalid leading comma
        bool emptyObj = true;
        for (size_t k = base.find('{') + 1; k < closePos; ++k) {
            if (!std::isspace(static_cast<unsigned char>(base[k]))) { emptyObj = false; break; }
        }
        std::ostringstream extra;
        extra.imbue(std::locale::classic());
        if (!emptyObj) extra << ",";
        extra << "\"streamClients\":" << listeners
              << ",\"onlineGuests\":" << guests
              << ",\"lanStreamEnabled\":" << (streamOn ? "true" : "false") << "}";
        base.replace(closePos, 1, extra.str());
    }
    return base;
}

// Keep-alive worker loop: serves multiple pooled requests per TCP socket (eliminates thread/TIME_WAIT churn!)
bool HandleJamClient(SOCKET c) {
    DWORD rcvTo = 10000;
    DWORD sndTo = 2500;
    setsockopt(c, SOL_SOCKET, SO_RCVTIMEO, reinterpret_cast<const char*>(&rcvTo), sizeof(rcvTo));
    setsockopt(c, SOL_SOCKET, SO_SNDTIMEO, reinterpret_cast<const char*>(&sndTo), sizeof(sndTo));
    BOOL nodelay = TRUE;
    setsockopt(c, IPPROTO_TCP, TCP_NODELAY, reinterpret_cast<const char*>(&nodelay), sizeof(nodelay));

    std::string req;
    char buf[2048];
    int reqCount = 0;

    while (!g_stop.load(std::memory_order_acquire) && reqCount < 200) {
        size_t headerEnd = req.find("\r\n\r\n");
        while (headerEnd == std::string::npos && req.size() < 16384) {
            int n = recv(c, buf, sizeof(buf), 0);
            if (n <= 0) return true;
            req.append(buf, static_cast<size_t>(n));
            headerEnd = req.find("\r\n\r\n");
        }
        if (headerEnd == std::string::npos) return true;

        size_t le = req.find("\r\n");
        if (le == std::string::npos || le > headerEnd) return true;
        std::string fl = req.substr(0, le);
        size_t sp1 = fl.find(' ');
        size_t sp2 = (sp1 != std::string::npos) ? fl.find(' ', sp1 + 1) : std::string::npos;
        if (sp1 == std::string::npos || sp2 == std::string::npos) return true;
        bool isHttp10 = (fl.substr(sp2 + 1).rfind("HTTP/1.0", 0) == 0);
        bool wantKeepAlive = !isHttp10;

        size_t clen = 0;
        bool hasCl = false, hasTe = false;
        size_t pos = le + 2;
        while (pos < headerEnd) {
            size_t nxt = req.find("\r\n", pos);
            if (nxt == std::string::npos || nxt > headerEnd) nxt = headerEnd;
            std::string line = req.substr(pos, nxt - pos);
            pos = nxt + 2;
            size_t col = line.find(':');
            if (col == std::string::npos) continue;
            std::string name = line.substr(0, col);
            for (char& ch : name) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
            size_t vs = col + 1;
            while (vs < line.size() && (line[vs] == ' ' || line[vs] == '\t')) ++vs;
            std::string val = line.substr(vs);
            while (!val.empty() && (val.back() == ' ' || val.back() == '\t')) val.pop_back();
            if (name == "content-length") {
                if (hasCl || val.empty()) { SendResp(c, 400, "Bad Request", "application/json", "{\"error\":\"bad_cl\"}"); return true; }
                for (char ch : val) {
                    if (!std::isdigit(static_cast<unsigned char>(ch))) {
                        SendResp(c, 400, "Bad Request", "application/json", "{\"error\":\"bad_cl\"}");
                        return true;
                    }
                }
                clen = static_cast<size_t>(std::strtoull(val.c_str(), nullptr, 10));
                hasCl = true;
                if (clen > 4096) { SendResp(c, 413, "Payload Too Large", "application/json", "{}"); return true; }
            } else if (name == "transfer-encoding") {
                hasTe = true;
            } else if (name == "connection") {
                std::string vl = val;
                for (char& ch : vl) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
                if (vl.find("close") != std::string::npos) wantKeepAlive = false;
                else if (isHttp10 && vl.find("keep-alive") != std::string::npos) wantKeepAlive = true;
            }
        }
        if (hasTe) { SendResp(c, 400, "Bad Request", "application/json", "{\"error\":\"te_unsupported\"}"); return true; }

        while (req.size() < headerEnd + 4 + clen) {
            int n = recv(c, buf, sizeof(buf), 0);
            if (n <= 0) return true;
            req.append(buf, static_cast<size_t>(n));
        }

        std::string method = fl.substr(0, sp1);
        std::string rawTarget = fl.substr(sp1 + 1, sp2 - sp1 - 1);
        std::string cid = ExtractQueryParam(rawTarget, "cid");
        if (!cid.empty()) TouchGuestCid(cid);

        std::string path = rawTarget;
        size_t qpos = path.find('?');
        if (qpos != std::string::npos) path.resize(qpos);
        std::string body = req.substr(headerEnd + 4, clen);
        req.erase(0, headerEnd + 4 + clen);
        ++reqCount;
        bool keep = wantKeepAlive && (reqCount < 200);

        bool sentOk = true;
        if (method == "OPTIONS") {
            sentOk = SendResp(c, 204, "No Content", nullptr, "", keep);
        } else if (method == "GET" && (path == "/" || path == "/index.html")) {
            sentOk = SendResp(c, 200, "OK", "text/html; charset=utf-8", kWebJamHtml, keep);
        } else if (method == "GET" && path == "/jam/state") {
            sentOk = SendResp(c, 200, "OK", "application/json", BuildDecoratedStateJson(), keep);
        } else if (method == "GET" && path == "/jam/spectrum") {
            sentOk = SendResp(c, 200, "OK", "application/json", SerializeSpectrumJson(), keep);
        } else if (method == "GET" && path == "/jam/chat") {
            sentOk = SendResp(c, 200, "OK", "application/json", GetWebJamChatJson(), keep);
        } else if (method == "POST" && path == "/jam/chat") {
            JamFlatObj obj;
            if (ParseJamJsonObj(body, obj)) {
                auto itText = obj.strs.find("text");
                auto itUser = obj.strs.find("user");
                if (itText != obj.strs.end() && !itText->second.empty()) {
                    std::string u = (itUser != obj.strs.end() && !itUser->second.empty()) ? itUser->second : "Guest";
                    PushWebJamChat(u, itText->second);
                    sentOk = SendResp(c, 200, "OK", "application/json", "{\"ok\":true}", keep);
                } else {
                    sentOk = SendResp(c, 400, "Bad Request", "application/json", "{\"ok\":false}", keep);
                }
            } else {
                sentOk = SendResp(c, 400, "Bad Request", "application/json", "{\"ok\":false}", keep);
            }
        } else if (method == "GET" && (path == "/stream.pcm" || path == "/stream.wav")) {
            if (!g_lanStreamEnabled.load(std::memory_order_acquire)) {
                SendResp(c, 503, "Service Unavailable", "text/plain", "Party Audio Stream disabled", false);
                return true;
            }
            // Atomic CAS cap at 12 concurrent stream listeners (no TOCTOU race!)
            int cur = g_streamClients.load(std::memory_order_acquire);
            bool acquired = false;
            while (cur < 12) {
                if (g_streamClients.compare_exchange_weak(cur, cur + 1, std::memory_order_acq_rel)) {
                    acquired = true;
                    break;
                }
            }
            if (!acquired) {
                SendResp(c, 503, "Service Unavailable", "text/plain", "Party Audio Stream full", false);
                return true;
            }
            EnsureStreamRingAllocated();
            auto* job = new StreamJob{c, path == "/stream.wav"};
            HANDLE th = CreateThread(nullptr, 0, LanStreamClientProc, job, 0, nullptr);
            if (th) { CloseHandle(th); return false; } // socket stays tracked & owned by stream thread
            delete job;
            g_streamClients.fetch_sub(1, std::memory_order_release);
            SendResp(c, 500, "Internal Server Error", "text/plain", "Thread error", false);
            return true;
        } else if (method == "POST" && path == "/jam/command") {
            std::string cleanCmd = SanitizeGuestCommandJson(body);
            if (!cleanCmd.empty()) {
                PushWebJamCommand(cleanCmd);
                sentOk = SendResp(c, 200, "OK", "application/json", "{\"ok\":true}", keep);
            } else {
                sentOk = SendResp(c, 400, "Bad Request", "application/json", "{\"ok\":false,\"error\":\"invalid_command\"}", keep);
            }
        } else {
            sentOk = SendResp(c, 404, "Not Found", "application/json", "{\"error\":\"not_found\"}", keep);
        }
        if (!sentOk || !keep) return true;
    }
    return true;
}

DWORD WINAPI JamWorkerProc(LPVOID param) {
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    SOCKET client = reinterpret_cast<SOCKET>(param);
    if (HandleJamClient(client)) {
        UntrackClientSocket(client);
        closesocket(client);
    }
    g_activeWorkers.fetch_sub(1, std::memory_order_release);
    return 0;
}

DWORD WINAPI JamServerProc(LPVOID) {
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    WSADATA wsa{};
    if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) return 1;

    SOCKET s = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (s == INVALID_SOCKET) { WSACleanup(); return 1; }

    BOOL excl = TRUE;
    setsockopt(s, SOL_SOCKET, SO_EXCLUSIVEADDRUSE, reinterpret_cast<const char*>(&excl), sizeof(excl));

    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_port = htons(kWebJamPort);
    addr.sin_addr.s_addr = htonl(INADDR_ANY);

    bool bound = false;
    int lastErr = 0;
    for (int attempt = 0; attempt < 12 && !g_stop.load(std::memory_order_acquire); ++attempt) {
        if (bind(s, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) != SOCKET_ERROR) {
            bound = true;
            break;
        }
        lastErr = WSAGetLastError();
        if (lastErr != WSAEADDRINUSE) break;
        Sleep(200);
    }
    if (!bound || listen(s, 32) == SOCKET_ERROR) {
        LogPrintf("WebJam bind/listen :%u failed err=%d", kWebJamPort, bound ? WSAGetLastError() : lastErr);
        closesocket(s);
        WSACleanup();
        g_running.store(false, std::memory_order_release);
        return 1;
    }

    g_running.store(true, std::memory_order_release);
    LogPrintf("WebJam Listen Together server listening on 0.0.0.0:%u", kWebJamPort);

    while (!g_stop.load(std::memory_order_acquire)) {
        fd_set rfds;
        FD_ZERO(&rfds);
        FD_SET(s, &rfds);
        timeval tv{0, 200000};
        int sel = select(0, &rfds, nullptr, nullptr, &tv);
        if (sel > 0 && FD_ISSET(s, &rfds)) {
            SOCKET client = accept(s, nullptr, nullptr);
            if (client != INVALID_SOCKET) {
                if (g_activeWorkers.load(std::memory_order_acquire) < 32) {
                    TrackClientSocket(client);
                    g_activeWorkers.fetch_add(1, std::memory_order_release);
                    HANDLE th = CreateThread(nullptr, 0, JamWorkerProc, reinterpret_cast<LPVOID>(client), 0, nullptr);
                    if (th) {
                        CloseHandle(th);
                    } else {
                        g_activeWorkers.fetch_sub(1, std::memory_order_release);
                        UntrackClientSocket(client);
                        closesocket(client);
                    }
                } else {
                    DWORD sndTo = 500;
                    setsockopt(client, SOL_SOCKET, SO_SNDTIMEO, reinterpret_cast<const char*>(&sndTo), sizeof(sndTo));
                    SendResp(client, 503, "Service Unavailable", "text/plain", "Room busy", false);
                    closesocket(client);
                }
            }
        }
    }

    closesocket(s);
    ShutdownAllClientSockets();
    for (int i = 0; i < 80 && (g_streamClients.load(std::memory_order_acquire) > 0 || g_activeWorkers.load(std::memory_order_acquire) > 0); ++i) {
        Sleep(25);
    }

    g_running.store(false, std::memory_order_release);
    ReleaseStreamRingIfIdle();
    WSACleanup();
    LogPrintf("WebJam server stopped");
    return 0;
}

} // namespace

bool SetWebJamRunning(bool enabled) {
    std::lock_guard<std::mutex> lk(g_jamCtrlLock);
    if (enabled) {
        if (g_jamThread) {
            DWORD wait = WaitForSingleObject(g_jamThread, 0);
            if (wait == WAIT_TIMEOUT) return true; // Already starting or running
            CloseHandle(g_jamThread);
            g_jamThread = nullptr;
        }
        g_stop.store(false, std::memory_order_release);
        g_jamThread = CreateThread(nullptr, 0, JamServerProc, nullptr, 0, nullptr);
        return g_jamThread != nullptr;
    } else {
        g_stop.store(true, std::memory_order_release);
        ShutdownAllClientSockets();
        if (g_jamThread) {
            WaitForSingleObject(g_jamThread, 2500);
            CloseHandle(g_jamThread);
            g_jamThread = nullptr;
        }
        g_running.store(false, std::memory_order_release);
        return true;
    }
}

bool IsWebJamRunning() {
    return g_running.load(std::memory_order_acquire);
}

std::vector<std::string> GetWebJamUrls() {
    std::vector<std::string> urls;
    ULONG sz = 16384;
    std::vector<uint8_t> buf(sz);
    auto* addrs = reinterpret_cast<IP_ADAPTER_ADDRESSES*>(buf.data());
    ULONG rc = GetAdaptersAddresses(AF_INET, GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER,
                                    nullptr, addrs, &sz);
    if (rc == ERROR_BUFFER_OVERFLOW) {
        buf.resize(sz);
        addrs = reinterpret_cast<IP_ADAPTER_ADDRESSES*>(buf.data());
        rc = GetAdaptersAddresses(AF_INET, GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER,
                                  nullptr, addrs, &sz);
    }
    if (rc == NO_ERROR) {
        for (auto* a = addrs; a; a = a->Next) {
            if (a->OperStatus != IfOperStatusUp) continue;
            if (a->IfType == IF_TYPE_SOFTWARE_LOOPBACK) continue;
            for (auto* u = a->FirstUnicastAddress; u; u = u->Next) {
                if (u->Address.lpSockaddr && u->Address.lpSockaddr->sa_family == AF_INET) {
                    auto* sin = reinterpret_cast<sockaddr_in*>(u->Address.lpSockaddr);
                    char ip[64]{};
                    if (inet_ntop(AF_INET, &sin->sin_addr, ip, sizeof(ip))) {
                        if (std::strncmp(ip, "169.254.", 8) == 0 || std::strncmp(ip, "127.", 4) == 0) continue;
                        urls.push_back(std::string("http://") + ip + ":" + std::to_string(kWebJamPort));
                    }
                }
            }
        }
    }
    if (urls.empty()) {
        urls.push_back(std::string("http://127.0.0.1:") + std::to_string(kWebJamPort));
    }
    return urls;
}

void UpdateWebJamTrackState(const std::string& jsonState) {
    if (jsonState.size() > 8192) return;
    AcquireSRWLockExclusive(&g_jamLock);
    g_trackStateJson = jsonState;
    ReleaseSRWLockExclusive(&g_jamLock);
}

std::string GetWebJamTrackState() {
    AcquireSRWLockShared(&g_jamLock);
    std::string copy = g_trackStateJson;
    ReleaseSRWLockShared(&g_jamLock);
    return copy;
}

void PushWebJamCommand(const std::string& jsonCmd) {
    AcquireSRWLockExclusive(&g_jamLock);
    if (g_cmdQueue.size() < 48) {
        g_cmdQueue.push_back(jsonCmd);
    }
    ReleaseSRWLockExclusive(&g_jamLock);
}

std::string DrainWebJamCommandsJson() {
    std::ostringstream os;
    os.imbue(std::locale::classic());
    os << "{\"commands\":[";
    AcquireSRWLockExclusive(&g_jamLock);
    bool first = true;
    while (!g_cmdQueue.empty()) {
        if (!first) os << ",";
        first = false;
        os << g_cmdQueue.front();
        g_cmdQueue.pop_front();
    }
    ReleaseSRWLockExclusive(&g_jamLock);
    os << "]}";
    return os.str();
}

void PushWebJamChat(const std::string& user, const std::string& text) {
    if (text.empty()) return;
    AcquireSRWLockExclusive(&g_jamLock);
    ChatMsg m;
    m.id = ++g_chatSeq;
    m.ts = static_cast<uint64_t>(std::time(nullptr));
    m.user = user.empty() ? "Guest" : Utf8TruncateJam(user, 24);
    m.text = Utf8TruncateJam(text, 240);
    g_chatLog.push_back(std::move(m));
    while (g_chatLog.size() > 60) g_chatLog.pop_front();
    ReleaseSRWLockExclusive(&g_jamLock);
}

std::string GetWebJamChatJson() {
    std::ostringstream os;
    os.imbue(std::locale::classic());
    int listeners = g_streamClients.load(std::memory_order_relaxed);
    uint64_t now = GetTickCount64();
    AcquireSRWLockExclusive(&g_jamLock);
    int guests = CountOnlineGuestsLocked(now);
    os << "{\"streamClients\":" << listeners << ",\"onlineGuests\":" << guests << ",\"messages\":[";
    for (size_t i = 0; i < g_chatLog.size(); ++i) {
        const auto& m = g_chatLog[i];
        if (i > 0) os << ",";
        os << "{\"id\":" << m.id
           << ",\"ts\":" << m.ts
           << ",\"user\":\"" << JamJsonEsc(m.user) << "\""
           << ",\"text\":\"" << JamJsonEsc(m.text) << "\"}";
    }
    ReleaseSRWLockExclusive(&g_jamLock);
    os << "]}";
    return os.str();
}

int GetWebJamStreamClients() {
    return g_streamClients.load(std::memory_order_relaxed);
}

int GetWebJamOnlineGuests() {
    uint64_t now = GetTickCount64();
    AcquireSRWLockExclusive(&g_jamLock);
    int guests = CountOnlineGuestsLocked(now);
    ReleaseSRWLockExclusive(&g_jamLock);
    return guests;
}

void SetLanStreamEnabled(bool enabled) {
    g_lanStreamEnabled.store(enabled, std::memory_order_release);
    if (enabled) EnsureStreamRingAllocated();
    else ReleaseStreamRingIfIdle();
}

void PublishLanStreamSamples(const float* interleaved, uint32_t frames, uint32_t stride, uint32_t sampleRate) {
    if (!g_lanStreamEnabled.load(std::memory_order_relaxed) || g_streamClients.load(std::memory_order_relaxed) <= 0) return;
    if (!interleaved || frames == 0 || stride < 1) return;
    g_ringAudioInFlight.fetch_add(1, std::memory_order_acquire);
    int16_t* ring = g_streamRingPtr.load(std::memory_order_acquire);
    if (ring) {
        g_streamRate.store(sampleRate, std::memory_order_relaxed);
        uint64_t w = g_streamWrite.load(std::memory_order_relaxed);
        const bool stereo = (stride >= 2);
        for (uint32_t i = 0; i < frames; ++i) {
            const float* fp = interleaved + static_cast<size_t>(i) * stride;
            float fl = std::max(-1.0f, std::min(1.0f, std::isfinite(fp[0]) ? fp[0] : 0.0f));
            float fr = stereo ? std::max(-1.0f, std::min(1.0f, std::isfinite(fp[1]) ? fp[1] : fl)) : fl;
            uint32_t idx = static_cast<uint32_t>((w + i) & kStreamRingMask);
            ring[2 * idx]     = static_cast<int16_t>(fl * 32767.0f);
            ring[2 * idx + 1] = static_cast<int16_t>(fr * 32767.0f);
        }
        g_streamWrite.store(w + frames, std::memory_order_release);
    }
    g_ringAudioInFlight.fetch_sub(1, std::memory_order_release);
}

} // namespace taurus
