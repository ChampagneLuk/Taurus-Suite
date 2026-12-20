#include "system_features.h"
#include "audio_dsp.h"
#include "control_server.h"
#include "log_util.h"
#include "lossless_engine.h"
#include "web_jam.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <audiopolicy.h>
#include <endpointvolume.h>
#include <mmdeviceapi.h>
#include <ole2.h>
#include <psapi.h>
#include <shobjidl.h>
#include <tlhelp32.h>
#include <winhttp.h>

#include <algorithm>
namespace Gdiplus { using std::min; using std::max; }
#include <gdiplus.h>

#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <ctime>
#include <locale>
#include <mutex>
#include <sstream>
#include <string>
#include <vector>

namespace taurus {

namespace {

// PKEY_Device_FriendlyName = {a45c254e-df1c-4efd-8020-67d146a850e0}, pid 14
const PROPERTYKEY kPkeyFriendlyName = {
    {0xa45c254e, 0xdf1c, 0x4efd, {0x80, 0x20, 0x67, 0xd1, 0x46, 0xa8, 0x50, 0xe0}}, 14
};

// M4: Undocumented but stable Windows Vista/10/11 COM interface IPolicyConfig for switching default audio device
const CLSID kClsidPolicyConfig = {0x870af99c, 0x171d, 0x4f9e, {0xaf, 0x0d, 0xe6, 0x3d, 0xf4, 0x0c, 0x2b, 0xc9}};
const IID kIidPolicyConfig     = {0xf8679f50, 0x850a, 0x41cf, {0x9c, 0x72, 0x43, 0x0f, 0x29, 0x02, 0x90, 0xc8}};

struct IPolicyConfig : public IUnknown {
    virtual HRESULT STDMETHODCALLTYPE GetMixFormat(PCWSTR, WAVEFORMATEX**) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetDeviceFormat(PCWSTR, INT, WAVEFORMATEX**) = 0;
    virtual HRESULT STDMETHODCALLTYPE ResetDeviceFormat(PCWSTR) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetDeviceFormat(PCWSTR, WAVEFORMATEX*, WAVEFORMATEX*) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetProcessingPeriod(PCWSTR, INT, PINT64, PINT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetProcessingPeriod(PCWSTR, PINT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetShareMode(PCWSTR, void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetShareMode(PCWSTR, void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetPropertyValue(PCWSTR, const PROPERTYKEY&, PROPVARIANT*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetPropertyValue(PCWSTR, const PROPERTYKEY&, PROPVARIANT*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetDefaultEndpoint(PCWSTR wszDeviceId, ERole eRole) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetEndpointVisibility(PCWSTR, INT) = 0;
};

using FnDwmSetWindowAttribute = HRESULT(WINAPI*)(HWND, DWORD, LPCVOID, DWORD);

AtomicAudioConfig* g_sysCfg = nullptr;
std::atomic<bool> g_sysStop{false};
std::atomic<bool> g_safeMode{false};
HANDLE g_sysThread = nullptr;
HANDLE g_hudThread = nullptr;
std::atomic<HWND> g_hudHwnd{nullptr};

SRWLOCK g_sysLock = SRWLOCK_INIT;
std::mutex g_recCtrlLock;
TrackMetadata g_trackMeta;
std::string g_deviceName;
std::string g_deviceId;
bool g_duckingNow = false;
bool g_discordConnected = false;
bool g_gamingFullscreen = false;
double g_cacheSizeMb = 0.0;
double g_lastTrimFreedMb = 0.0;
std::string g_lastSampleFile;
std::atomic<uint64_t> g_trackRev{0};
std::atomic<uint64_t> g_osdExpireTick{0};
std::string g_osdFlashText;
std::vector<uint8_t> g_coverBytes;
std::string g_coverUrlLoaded;
std::atomic<uint64_t> g_coverRev{0};
std::vector<uint8_t> g_hudStripBytes;
std::string g_hudStripUrlLoaded;
std::atomic<uint64_t> g_hudStripRev{0};
uint8_t g_coverAccent[3] = {30, 215, 96};

// L2: Wallpaper restore state
std::wstring g_origWallpaperPath;
bool g_wallpaperApplied = false;
uint64_t g_wallpaperCoverRev = 0;

// --- Lock-Free 24-bit WAV Recorder ---
constexpr uint32_t kRecRingFrames = 1u << 18; // ~5.4s @ 48 kHz
constexpr uint32_t kRecRingMask = kRecRingFrames - 1;
float g_recL[kRecRingFrames]{};
float g_recR[kRecRingFrames]{};
std::atomic<uint64_t> g_recWrite{0};
std::atomic<uint64_t> g_recRead{0};
std::atomic<bool> g_recActive{false};
std::atomic<bool> g_recPostDsp{true};
std::atomic<uint32_t> g_recRate{44100};
std::atomic<uint64_t> g_recWrittenFrames{0};
HANDLE g_recThread = nullptr;
std::wstring g_recFullPath;
std::string g_recFileName;

// --- J6: Lock-Free 30-second Rolling Micro-Sampler Ring ---
constexpr uint32_t kSampRingFrames = 1u << 21; // 2,097,152 frames (~43s @ 48 kHz)
constexpr uint32_t kSampRingMask = kSampRingFrames - 1;
float g_sampL[kSampRingFrames]{};
float g_sampR[kSampRingFrames]{};
std::atomic<uint64_t> g_sampWrite{0};
std::atomic<uint32_t> g_sampRate{48000};

std::wstring Utf8ToWide(const std::string& s) {
    if (s.empty()) return {};
    int n = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, nullptr, 0);
    if (n <= 1) return {};
    std::wstring w(static_cast<size_t>(n - 1), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, w.data(), n);
    return w;
}

std::string WideToUtf8(const std::wstring& w) {
    if (w.empty()) return {};
    int n = WideCharToMultiByte(CP_UTF8, 0, w.c_str(), -1, nullptr, 0, nullptr, nullptr);
    if (n <= 1) return {};
    std::string s(static_cast<size_t>(n - 1), '\0');
    WideCharToMultiByte(CP_UTF8, 0, w.c_str(), -1, s.data(), n, nullptr, nullptr);
    return s;
}

// UTF-8 safe byte truncation: never slices mid-codepoint (prevents invalid JSON in Discord/HUD)
std::string Utf8Truncate(const std::string& s, size_t maxBytes) {
    if (s.size() <= maxBytes) return s;
    size_t len = maxBytes;
    while (len > 0 && (static_cast<unsigned char>(s[len]) & 0xC0) == 0x80) --len;
    return s.substr(0, len);
}

std::string JsonEsc(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 8);
    for (unsigned char c : s) {
        if (c == '"' || c == '\\') { out.push_back('\\'); out.push_back(static_cast<char>(c)); }
        else if (c == '\n') out += "\\n";
        else if (c == '\r') out += "\\r";
        else if (c == '\t') out += "\\t";
        else if (c >= 32) out.push_back(static_cast<char>(c));
    }
    return out;
}

std::string SanitizeSafeStem(const std::string& raw) {
    std::string out;
    for (char c : raw) {
        if (c == '/' || c == '\\' || c == ':' || c == '*' || c == '?' || c == '"' || c == '<' || c == '>' || c == '|') {
            out.push_back('-');
        } else if (static_cast<unsigned char>(c) >= 32) {
            out.push_back(c);
        }
        if (out.size() >= 100) break;
    }
    while (!out.empty() && (out.back() == ' ' || out.back() == '.')) out.pop_back();
    if (out.empty()) out = "Spotify-Recording";
    return out;
}

void WriteWav24Header(HANDLE h, uint32_t sr, uint64_t totalFrames) {
    uint8_t hdr[44]{};
    if (sr < 8000) sr = 44100;
    uint32_t dataBytes = static_cast<uint32_t>(std::min<uint64_t>(totalFrames * 6, 0xFFFFFF00ULL));
    uint32_t riffSize = 36 + dataBytes;
    uint16_t pcmTag = 1, ch = 2, blockAlign = 6, bits = 24;
    uint32_t fmtSize = 16, byteRate = sr * 6;
    std::memcpy(hdr + 0, "RIFF", 4);  std::memcpy(hdr + 4, &riffSize, 4);
    std::memcpy(hdr + 8, "WAVE", 4);  std::memcpy(hdr + 12, "fmt ", 4);
    std::memcpy(hdr + 16, &fmtSize, 4); std::memcpy(hdr + 20, &pcmTag, 2);
    std::memcpy(hdr + 22, &ch, 2);    std::memcpy(hdr + 24, &sr, 4);
    std::memcpy(hdr + 28, &byteRate, 4); std::memcpy(hdr + 32, &blockAlign, 2);
    std::memcpy(hdr + 34, &bits, 2);  std::memcpy(hdr + 36, "data", 4);
    std::memcpy(hdr + 40, &dataBytes, 4);
    LARGE_INTEGER z{}, cur{};
    SetFilePointerEx(h, z, &cur, FILE_CURRENT);
    SetFilePointerEx(h, z, nullptr, FILE_BEGIN);
    DWORD wr = 0;
    WriteFile(h, hdr, 44, &wr, nullptr);
    SetFilePointerEx(h, cur, nullptr, FILE_BEGIN);
}

// --- 24-bit WAV Writer Thread (with periodic header flush so normal exit never leaves corrupt WAV!) ---
DWORD WINAPI RecorderWriterProc(LPVOID) {
    std::wstring pathCopy;
    {
        AcquireSRWLockShared(&g_sysLock);
        pathCopy = g_recFullPath;
        ReleaseSRWLockShared(&g_sysLock);
    }
    HANDLE h = CreateFileW(pathCopy.c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr,
                           CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) {
        g_recActive.store(false, std::memory_order_release);
        return 1;
    }
    uint8_t hdr[44]{};
    DWORD wr = 0;
    if (!WriteFile(h, hdr, 44, &wr, nullptr) || wr != 44) {
        CloseHandle(h);
        g_recActive.store(false, std::memory_order_release);
        return 1;
    }

    std::vector<uint8_t> pcm;
    pcm.reserve(8192 * 6);
    uint64_t totalFrames = 0;
    uint64_t lastHeaderFlushFrames = 0;

    while (g_recActive.load(std::memory_order_acquire) ||
           g_recRead.load(std::memory_order_acquire) < g_recWrite.load(std::memory_order_acquire)) {
        uint64_t rd = g_recRead.load(std::memory_order_relaxed);
        uint64_t wt = g_recWrite.load(std::memory_order_acquire);
        if (wt <= rd) {
            Sleep(15);
            continue;
        }
        uint64_t avail = wt - rd;
        if (avail > kRecRingFrames) { rd = wt - kRecRingFrames; avail = kRecRingFrames; }
        uint32_t chunk = static_cast<uint32_t>(std::min<uint64_t>(avail, 4096));
        pcm.resize(static_cast<size_t>(chunk) * 6);
        uint8_t* p = pcm.data();
        for (uint32_t i = 0; i < chunk; ++i) {
            uint32_t idx = static_cast<uint32_t>((rd + i) & kRecRingMask);
            float fl = std::max(-0.9999f, std::min(0.9999f, g_recL[idx]));
            float fr = std::max(-0.9999f, std::min(0.9999f, g_recR[idx]));
            int32_t ql = static_cast<int32_t>(std::lround(fl * 8388607.0f));
            int32_t qr = static_cast<int32_t>(std::lround(fr * 8388607.0f));
            p[0] = static_cast<uint8_t>(ql & 0xFF);
            p[1] = static_cast<uint8_t>((ql >> 8) & 0xFF);
            p[2] = static_cast<uint8_t>((ql >> 16) & 0xFF);
            p[3] = static_cast<uint8_t>(qr & 0xFF);
            p[4] = static_cast<uint8_t>((qr >> 8) & 0xFF);
            p[5] = static_cast<uint8_t>((qr >> 16) & 0xFF);
            p += 6;
        }
        if (!WriteFile(h, pcm.data(), static_cast<DWORD>(pcm.size()), &wr, nullptr) || wr != pcm.size()) {
            g_recActive.store(false, std::memory_order_release);
            break;
        }
        rd += chunk;
        totalFrames += chunk;
        g_recRead.store(rd, std::memory_order_release);
        g_recWrittenFrames.store(totalFrames, std::memory_order_relaxed);

        // Flush valid RIFF header every ~2 seconds so crash/ExitProcess still leaves playable WAV
        uint32_t sr = g_recRate.load(std::memory_order_relaxed);
        if (sr >= 8000 && (totalFrames - lastHeaderFlushFrames) >= sr * 2ULL) {
            WriteWav24Header(h, sr, totalFrames);
            lastHeaderFlushFrames = totalFrames;
        }
    }

    WriteWav24Header(h, g_recRate.load(std::memory_order_relaxed), totalFrames);
    CloseHandle(h);
    return 0;
}

// --- Native Discord Rich Presence Pro (verified handshake, album art, Listen button, Lossless/DSP badge, live lyrics) ---
class DiscordIpcClient {
public:
    ~DiscordIpcClient() { Disconnect(); }

    void Disconnect() {
        if (pipe_ != INVALID_HANDLE_VALUE) {
            CloseHandle(pipe_);
            pipe_ = INVALID_HANDLE_VALUE;
        }
        connected_ = false;
        activeClientId_.clear();
    }

    bool IsConnected() const { return connected_; }

    bool Connect(const std::string& clientId) {
        std::string cid = clientId.empty() ? std::string("1458014647193047042") : clientId;
        if (connected_ && activeClientId_ == cid) return true;
        if (connected_) Disconnect();

        // Scan discord-ipc-0..9 to support Stable, PTB, Canary, and multi-client installs
        for (int i = 0; i < 10; ++i) {
            wchar_t path[64];
            swprintf_s(path, L"\\\\.\\pipe\\discord-ipc-%d", i);
            HANDLE h = CreateFileW(path, GENERIC_READ | GENERIC_WRITE, 0, nullptr, OPEN_EXISTING, 0, nullptr);
            if (h == INVALID_HANDLE_VALUE) continue;

            pipe_ = h;
            std::string hs = "{\"v\":1,\"client_id\":\"" + JsonEsc(cid) + "\"}";
            uint32_t respOp = 0;
            std::string respBody;
            // Must read & verify op=1 READY (Discord returns op=2 code=4000 and closes pipe on bad Client ID)
            if (SendFrame(0, hs) && ReadFrameWithTimeout(respOp, respBody, 1500) &&
                respOp == 1 && respBody.find("\"READY\"") != std::string::npos) {
                connected_ = true;
                activeClientId_ = cid;
                LogPrintf("Discord RPC connected on pipe %d (client_id=%s)", i, cid.c_str());
                return true;
            }
            if (!respBody.empty()) {
                LogPrintf("Discord RPC handshake rejected on pipe %d (op=%u): %s", i, respOp, respBody.substr(0, 180).c_str());
            }
            Disconnect();
        }
        return false;
    }

    static std::string EnsureMin2Chars(std::string s, const char* fallback) {
        if (s.empty()) return fallback;
        if (s.size() == 1) s.push_back(' ');
        return s;
    }

    bool UpdateActivity(const TrackMetadata& m, bool showLyrics, const std::string& clientId) {
        if (!Connect(clientId)) return false;

        std::ostringstream js;
        js.imbue(std::locale::classic());
        int64_t nowSec = static_cast<int64_t>(std::time(nullptr));
        double safePos = std::isfinite(m.positionSec) ? std::max(0.0, m.positionSec) : 0.0;
        double safeDur = std::isfinite(m.durationSec) ? std::max(0.0, m.durationSec) : 0.0;
        int64_t startTs = nowSec - static_cast<int64_t>(safePos);
        int64_t endTs = (safeDur > 1.0) ? (startTs + static_cast<int64_t>(safeDur)) : 0;

        std::string details = EnsureMin2Chars(Utf8Truncate(m.title, 120), "Spotify Desktop");
        std::string state;
        if (showLyrics && m.isPlaying && !m.lyric.empty()) {
            state = "\xE2\x99\xAA " + m.lyric; // "♪ <lyric>"
        } else {
            state = m.artist.empty() ? "Taurus Audio Suite" : m.artist;
            if (!m.isPlaying) state += " (Paused)";
            if (!m.qualityBadge.empty()) state += " | " + m.qualityBadge;
            else if (!m.dspBadge.empty()) state += " | " + m.dspBadge;
        }
        state = EnsureMin2Chars(Utf8Truncate(state, 120), "Taurus Audio Suite");

        js << "{\"cmd\":\"SET_ACTIVITY\",\"args\":{\"pid\":" << GetCurrentProcessId() << ",\"activity\":{"
           << "\"type\":2,"
           << "\"status_display_type\":2,"
           << "\"details\":\"" << JsonEsc(details) << "\","
           << "\"state\":\"" << JsonEsc(state) << "\"";

        if (!m.cover.empty() && m.cover.rfind("https://", 0) == 0 && m.cover.size() <= 250) {
            std::string ltext = m.album.empty() ? "Taurus Suite" : m.album;
            if (!m.qualityBadge.empty()) ltext += " · " + m.qualityBadge;
            else if (!m.dspBadge.empty()) ltext += " · " + m.dspBadge;
            js << ",\"assets\":{\"large_image\":\"" << JsonEsc(m.cover) << "\","
               << "\"large_text\":\"" << JsonEsc(EnsureMin2Chars(Utf8Truncate(ltext, 120), "Taurus Suite")) << "\"}";
        }
        if (!m.trackUrl.empty() && m.trackUrl.rfind("https://open.spotify.com/", 0) == 0 && m.trackUrl.size() <= 200) {
            js << ",\"buttons\":[{\"label\":\"Listen on Spotify\",\"url\":\"" << JsonEsc(m.trackUrl) << "\"}]";
        }
        if (m.isPlaying && endTs > startTs) {
            js << ",\"timestamps\":{\"start\":" << startTs << ",\"end\":" << endTs << "}";
        }
        js << "}},\"nonce\":\"taurus-" << ++nonce_ << "\"}";

        if (!SendFrame(1, js.str())) {
            Disconnect();
            return false;
        }
        uint32_t respOp = 0;
        std::string respBody;
        if (ReadFrameWithTimeout(respOp, respBody, 800)) {
            if (respOp == 2) {
                LogPrintf("Discord RPC closed pipe after SET_ACTIVITY: %s", respBody.substr(0, 180).c_str());
                Disconnect();
                return false;
            }
            if (respBody.find("\"evt\":\"ERROR\"") != std::string::npos) {
                LogPrintf("Discord RPC SET_ACTIVITY error: %s", respBody.substr(0, 220).c_str());
                return false;
            }
        }
        return true;
    }

    void ClearActivity() {
        if (!connected_) return;
        std::ostringstream js;
        js.imbue(std::locale::classic());
        js << "{\"cmd\":\"SET_ACTIVITY\",\"args\":{\"pid\":" << GetCurrentProcessId()
           << ",\"activity\":null},\"nonce\":\"taurus-clr-" << ++nonce_ << "\"}";
        if (!SendFrame(1, js.str())) {
            Disconnect();
            return;
        }
        uint32_t op = 0;
        std::string body;
        ReadFrameWithTimeout(op, body, 300);
    }

private:
    bool SendFrame(uint32_t op, const std::string& payload) {
        if (pipe_ == INVALID_HANDLE_VALUE) return false;
        uint32_t hdr[2] = { op, static_cast<uint32_t>(payload.size()) };
        DWORD wr = 0;
        if (!WriteFile(pipe_, hdr, 8, &wr, nullptr) || wr != 8) return false;
        if (!WriteFile(pipe_, payload.data(), static_cast<DWORD>(payload.size()), &wr, nullptr) || wr != payload.size()) return false;
        return true;
    }

    bool ReadExact(void* dst, DWORD need, uint32_t timeoutMs) {
        uint8_t* p = static_cast<uint8_t*>(dst);
        DWORD got = 0;
        uint64_t deadline = GetTickCount64() + timeoutMs;
        while (got < need) {
            if (pipe_ == INVALID_HANDLE_VALUE) return false;
            DWORD avail = 0;
            if (!PeekNamedPipe(pipe_, nullptr, 0, nullptr, &avail, nullptr)) return false;
            if (avail == 0) {
                if (GetTickCount64() >= deadline) return false;
                Sleep(15);
                continue;
            }
            DWORD rd = 0;
            if (!ReadFile(pipe_, p + got, std::min<DWORD>(need - got, avail), &rd, nullptr) || rd == 0) return false;
            got += rd;
        }
        return true;
    }

    bool ReadFrameWithTimeout(uint32_t& outOp, std::string& outBody, uint32_t timeoutMs) {
        uint32_t hdr[2]{};
        if (!ReadExact(hdr, 8, timeoutMs)) return false;
        outOp = hdr[0];
        uint32_t len = hdr[1];
        if (len > 65536) return false;
        outBody.assign(len, '\0');
        if (len > 0 && !ReadExact(outBody.data(), len, timeoutMs)) return false;
        return true;
    }

    HANDLE pipe_ = INVALID_HANDLE_VALUE;
    bool connected_ = false;
    std::string activeClientId_;
    uint32_t nonce_ = 0;
};

// --- Find Spotify's main top-level window HWND (for L3 Mica/Acrylic + Border Color & L4 Taskbar Progress) ---
struct FindSpotifyHwndCtx {
    DWORD pid = 0;
    HWND found = nullptr;
};
BOOL CALLBACK EnumSpotifyWindowsProc(HWND hwnd, LPARAM lp) {
    auto* ctx = reinterpret_cast<FindSpotifyHwndCtx*>(lp);
    DWORD wpid = 0;
    GetWindowThreadProcessId(hwnd, &wpid);
    if (wpid != ctx->pid) return TRUE;
    if (!IsWindowVisible(hwnd) || GetWindow(hwnd, GW_OWNER) != nullptr) return TRUE;
    wchar_t cls[64]{};
    GetClassNameW(hwnd, cls, 64);
    if (wcscmp(cls, L"TaurusMiniHudClass") == 0) return TRUE;
    RECT rc{};
    if (GetWindowRect(hwnd, &rc) && (rc.right - rc.left) >= 320 && (rc.bottom - rc.top) >= 240) {
        ctx->found = hwnd;
        return FALSE;
    }
    return TRUE;
}

HWND FindMainSpotifyHwnd() {
    FindSpotifyHwndCtx ctx{GetCurrentProcessId(), nullptr};
    EnumWindows(EnumSpotifyWindowsProc, reinterpret_cast<LPARAM>(&ctx));
    return ctx.found;
}

// --- G4: Detect non-Spotify foreground fullscreen games/apps ---
bool DetectForegroundFullscreenApp() {
    HWND fg = GetForegroundWindow();
    if (!fg || fg == GetDesktopWindow() || fg == GetShellWindow()) return false;
    DWORD fgPid = 0;
    GetWindowThreadProcessId(fg, &fgPid);
    if (fgPid == GetCurrentProcessId()) return false;
    wchar_t cls[64]{};
    GetClassNameW(fg, cls, 64);
    if (wcscmp(cls, L"Progman") == 0 || wcscmp(cls, L"WorkerW") == 0 || wcscmp(cls, L"Shell_TrayWnd") == 0) return false;
    HMONITOR mon = MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST);
    MONITORINFO mi{};
    mi.cbSize = sizeof(mi);
    RECT rc{};
    if (!mon || !GetMonitorInfoW(mon, &mi) || !GetWindowRect(fg, &rc)) return false;
    return rc.left <= mi.rcMonitor.left && rc.top <= mi.rcMonitor.top &&
           rc.right >= mi.rcMonitor.right && rc.bottom >= mi.rcMonitor.bottom;
}

// --- Audio Device Name + ID + Smart Auto-Ducking Monitor ---
void PollDeviceAndDucking(IMMDeviceEnumerator* enumerator, const TaurusAudioConfig& cfg) {
    if (!enumerator) return;
    IMMDevice* dev = nullptr;
    if (FAILED(enumerator->GetDefaultAudioEndpoint(eRender, eConsole, &dev)) || !dev) return;

    LPWSTR rawId = nullptr;
    std::string devId;
    if (SUCCEEDED(dev->GetId(&rawId)) && rawId) {
        devId = WideToUtf8(rawId);
        CoTaskMemFree(rawId);
    }

    IPropertyStore* store = nullptr;
    if (SUCCEEDED(dev->OpenPropertyStore(STGM_READ, &store)) && store) {
        PROPVARIANT pv;
        PropVariantInit(&pv);
        if (SUCCEEDED(store->GetValue(kPkeyFriendlyName, &pv)) && pv.vt == VT_LPWSTR && pv.pwszVal) {
            std::string name = WideToUtf8(pv.pwszVal);
            AcquireSRWLockExclusive(&g_sysLock);
            g_deviceName = std::move(name);
            g_deviceId = std::move(devId);
            ReleaseSRWLockExclusive(&g_sysLock);
        }
        PropVariantClear(&pv);
        store->Release();
    }

    bool otherTalking = false;
    if (cfg.duckEnabled) {
        IAudioSessionManager2* mgr = nullptr;
        if (SUCCEEDED(dev->Activate(__uuidof(IAudioSessionManager2), CLSCTX_ALL, nullptr, reinterpret_cast<void**>(&mgr))) && mgr) {
            IAudioSessionEnumerator* se = nullptr;
            if (SUCCEEDED(mgr->GetSessionEnumerator(&se)) && se) {
                int count = 0;
                se->GetCount(&count);
                DWORD myPid = GetCurrentProcessId();
                for (int i = 0; i < count; ++i) {
                    IAudioSessionControl* ctrl = nullptr;
                    if (FAILED(se->GetSession(i, &ctrl)) || !ctrl) continue;
                    AudioSessionState st = AudioSessionStateInactive;
                    if (SUCCEEDED(ctrl->GetState(&st)) && st == AudioSessionStateActive) {
                        IAudioSessionControl2* ctrl2 = nullptr;
                        DWORD spid = 0;
                        bool isSpotify = false;
                        if (SUCCEEDED(ctrl->QueryInterface(__uuidof(IAudioSessionControl2), reinterpret_cast<void**>(&ctrl2))) && ctrl2) {
                            ctrl2->GetProcessId(&spid);
                            if (spid == myPid || spid == 0) isSpotify = true;
                            else {
                                HANDLE hp = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, spid);
                                if (hp) {
                                    wchar_t pname[MAX_PATH]{};
                                    DWORD plen = MAX_PATH;
                                    if (QueryFullProcessImageNameW(hp, 0, pname, &plen)) {
                                        const wchar_t* slash = wcsrchr(pname, L'\\');
                                        const wchar_t* base = slash ? (slash + 1) : pname;
                                        if (_wcsicmp(base, L"Spotify.exe") == 0) isSpotify = true;
                                    }
                                    CloseHandle(hp);
                                }
                            }
                            ctrl2->Release();
                        }
                        if (!isSpotify) {
                            IAudioMeterInformation* meter = nullptr;
                            if (SUCCEEDED(ctrl->QueryInterface(__uuidof(IAudioMeterInformation), reinterpret_cast<void**>(&meter))) && meter) {
                                float pk = 0.0f;
                                if (SUCCEEDED(meter->GetPeakValue(&pk)) && pk > 0.025f) {
                                    otherTalking = true;
                                }
                                meter->Release();
                            }
                        }
                    }
                    ctrl->Release();
                    if (otherTalking) break;
                }
                se->Release();
            }
            mgr->Release();
        }
    }

    dev->Release();
    float targetDuck = (cfg.duckEnabled && otherTalking) ? std::pow(10.0f, cfg.duckAmountDb / 20.0f) : 1.0f;
    SetExternalDuckGain(targetDuck);
    AcquireSRWLockExclusive(&g_sysLock);
    g_duckingNow = (cfg.duckEnabled && otherTalking);
    ReleaseSRWLockExclusive(&g_sysLock);
}

// --- Global Windows Hotkeys (G2) & Native GDI+ Mini-HUD + Live 16-Bar FFT (B5) ---
constexpr int kHkReverb    = 9001;
constexpr int kHkKaraoke   = 9002;
constexpr int kHkLossless  = 9003;
constexpr int kHkSpatial   = 9004;
constexpr int kHkMaster    = 9005;
constexpr int kHkAmbient   = 9006;
constexpr int kHkMiniHud   = 9007;
constexpr int kHkRecord    = 9008; // G2: Ctrl+Alt+W Toggle 24-bit WAV REC
constexpr int kHkPreset    = 9009; // G2: Ctrl+Alt+P Cycle Reverb Preset
constexpr int kHkBookmark  = 9010; // G2: Ctrl+Alt+O Drop Track Bookmark/Cue
constexpr int kHkNightMode = 9011; // G2: Ctrl+Alt+N Toggle Late-Night Mode
constexpr int kHudW = 420;
constexpr int kHudH = 76;

Gdiplus::Bitmap* g_hudCoverBmp = nullptr;
uint64_t g_hudCoverBmpRev = 0;
Gdiplus::Bitmap* g_hudAnimStrip = nullptr;
uint64_t g_hudAnimStripRev = 0;

void FlashOsd(const std::string& msg) {
    AcquireSRWLockExclusive(&g_sysLock);
    g_osdFlashText = msg;
    ReleaseSRWLockExclusive(&g_sysLock);
    g_osdExpireTick.store(GetTickCount64() + 2600, std::memory_order_release);
    HWND h = g_hudHwnd.load(std::memory_order_acquire);
    if (h) PostMessageW(h, WM_USER + 1, 0, 0);
}

bool IsAllowedMediaUrl(const std::wstring& host, INTERNET_SCHEME scheme, INTERNET_PORT port, const std::wstring& path) {
    auto endsWithI = [](const std::wstring& s, const wchar_t* suf) -> bool {
        size_t sl = wcslen(suf);
        if (s.size() < sl) return false;
        return _wcsicmp(s.c_str() + s.size() - sl, suf) == 0;
    };
    if (scheme == INTERNET_SCHEME_HTTP) {
        return (_wcsicmp(host.c_str(), L"127.0.0.1") == 0) && port == 49733 &&
               (path.rfind(L"/artwork/", 0) == 0);
    }
    if (scheme == INTERNET_SCHEME_HTTPS) {
        return endsWithI(host, L".scdn.co") || endsWithI(host, L".mzstatic.com") ||
               endsWithI(host, L".deezer.com") || endsWithI(host, L".dzcdn.net") ||
               endsWithI(host, L".spotifycdn.com");
    }
    return false;
}

bool DownloadUrlBytes(const std::string& url, std::vector<uint8_t>& out) {
    out.clear();
    if (url.empty() || url.size() > 2048) return false;
    std::wstring wurl = Utf8ToWide(url);
    URL_COMPONENTSW uc{};
    uc.dwStructSize = sizeof(uc);
    std::vector<wchar_t> hostBuf(256, L'\0'), pathBuf(2048, L'\0');
    uc.lpszHostName = hostBuf.data(); uc.dwHostNameLength = static_cast<DWORD>(hostBuf.size() - 1);
    uc.lpszUrlPath = pathBuf.data();  uc.dwUrlPathLength = static_cast<DWORD>(pathBuf.size() - 1);
    if (!WinHttpCrackUrl(wurl.c_str(), 0, 0, &uc)) return false;

    std::wstring host(uc.lpszHostName, uc.dwHostNameLength);
    std::wstring path(uc.lpszUrlPath, uc.dwUrlPathLength);
    if (!IsAllowedMediaUrl(host, uc.nScheme, uc.nPort, path)) return false;

    HINTERNET hSess = WinHttpOpen(L"TaurusSuite/4.0", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, nullptr, nullptr, 0);
    if (!hSess) return false;
    WinHttpSetTimeouts(hSess, 2000, 3000, 3000, 8000);
    // Disallow cross-origin/arbitrary redirects to prevent SSRF bypass
    DWORD redir = WINHTTP_OPTION_REDIRECT_POLICY_NEVER;
    WinHttpSetOption(hSess, WINHTTP_OPTION_REDIRECT_POLICY, &redir, sizeof(redir));

    HINTERNET hConn = WinHttpConnect(hSess, host.c_str(), uc.nPort, 0);
    HINTERNET hReq = hConn ? WinHttpOpenRequest(hConn, L"GET", path.c_str(), nullptr, WINHTTP_NO_REFERER,
                                                WINHTTP_DEFAULT_ACCEPT_TYPES,
                                                (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0) : nullptr;
    bool ok = false;
    if (hReq && WinHttpSendRequest(hReq, WINHTTP_NO_ADDITIONAL_HEADERS, 0, nullptr, 0, 0, 0) &&
        WinHttpReceiveResponse(hReq, nullptr)) {
        DWORD status = 0, stSz = sizeof(status);
        WinHttpQueryHeaders(hReq, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                            WINHTTP_HEADER_NAME_BY_INDEX, &status, &stSz, WINHTTP_NO_HEADER_INDEX);
        DWORD avail = 0;
        if (status >= 200 && status < 300) {
            while (!g_sysStop.load(std::memory_order_acquire) &&
                   WinHttpQueryDataAvailable(hReq, &avail) && avail > 0 && out.size() < 4 * 1024 * 1024) {
                size_t oldSz = out.size();
                size_t take = std::min<size_t>(avail, 32768);
                out.resize(oldSz + take);
                DWORD rd = 0;
                if (!WinHttpReadData(hReq, out.data() + oldSz, static_cast<DWORD>(take), &rd) || rd == 0) {
                    out.resize(oldSz);
                    break;
                }
                out.resize(oldSz + rd);
            }
            ok = !out.empty();
        }
    }
    if (hReq) WinHttpCloseHandle(hReq);
    if (hConn) WinHttpCloseHandle(hConn);
    WinHttpCloseHandle(hSess);
    return ok;
}

void AddRoundedRectPath(Gdiplus::GraphicsPath& p, float x, float y, float w, float h, float r) {
    float d = r * 2.0f;
    p.AddArc(x, y, d, d, 180.0f, 90.0f);
    p.AddArc(x + w - d, y, d, d, 270.0f, 90.0f);
    p.AddArc(x + w - d, y + h - d, d, d, 0.0f, 90.0f);
    p.AddArc(x, y + h - d, d, d, 90.0f, 90.0f);
    p.CloseFigure();
}

Gdiplus::Bitmap* DecodeBitmapFromBytes(const std::vector<uint8_t>& bytes) {
    if (bytes.empty()) return nullptr;
    HGLOBAL hg = GlobalAlloc(GMEM_MOVEABLE, bytes.size());
    if (!hg) return nullptr;
    void* ptr = GlobalLock(hg);
    if (!ptr) { GlobalFree(hg); return nullptr; }
    std::memcpy(ptr, bytes.data(), bytes.size());
    GlobalUnlock(hg);
    IStream* stm = nullptr;
    Gdiplus::Bitmap* result = nullptr;
    if (SUCCEEDED(CreateStreamOnHGlobal(hg, TRUE, &stm)) && stm) {
        auto* bmp = Gdiplus::Bitmap::FromStream(stm);
        if (bmp && bmp->GetLastStatus() == Gdiplus::Ok && bmp->GetWidth() > 0) {
            result = bmp;
        } else {
            delete bmp;
        }
        stm->Release();
    } else {
        GlobalFree(hg);
    }
    return result;
}

// L2: Render blurred 1920x1080 BMP wallpaper from cover bitmap & apply via SystemParametersInfoW
void ApplyAlbumWallpaper(Gdiplus::Bitmap* srcBmp) {
    if (!srcBmp || srcBmp->GetWidth() == 0) return;
    if (!g_wallpaperApplied) {
        wchar_t orig[MAX_PATH]{};
        if (SystemParametersInfoW(SPI_GETDESKWALLPAPER, MAX_PATH, orig, 0)) {
            g_origWallpaperPath = orig;
        }
    }
    // Downscale to 48x27 then upscale smoothly to 1280x720 for ultra-fast smooth Gaussian-like ambient wallpaper
    Gdiplus::Bitmap tiny(48, 27, PixelFormat32bppARGB);
    {
        Gdiplus::Graphics gt(&tiny);
        gt.SetInterpolationMode(Gdiplus::InterpolationModeHighQualityBilinear);
        gt.DrawImage(srcBmp, 0, 0, 48, 27);
        Gdiplus::SolidBrush dim(Gdiplus::Color(115, 8, 10, 16));
        gt.FillRectangle(&dim, 0, 0, 48, 27);
    }
    Gdiplus::Bitmap wall(1280, 720, PixelFormat24bppRGB);
    {
        Gdiplus::Graphics gw(&wall);
        gw.SetInterpolationMode(Gdiplus::InterpolationModeHighQualityBicubic);
        gw.DrawImage(&tiny, -32, -18, 1344, 756);
        // Subtle centered crisp album card
        int card = 340;
        int cx = (1280 - card) / 2, cy = (720 - card) / 2;
        Gdiplus::SolidBrush sh(Gdiplus::Color(120, 0, 0, 0));
        gw.FillRectangle(&sh, cx + 8, cy + 12, card, card);
        gw.DrawImage(srcBmp, cx, cy, card, card);
    }
    // Find built-in BMP encoder CLSID
    UINT num = 0, sz = 0;
    Gdiplus::GetImageEncodersSize(&num, &sz);
    if (sz == 0) return;
    std::vector<uint8_t> buf(sz);
    auto* encs = reinterpret_cast<Gdiplus::ImageCodecInfo*>(buf.data());
    Gdiplus::GetImageEncoders(num, sz, encs);
    CLSID bmpClsid{};
    bool found = false;
    for (UINT i = 0; i < num; ++i) {
        if (encs[i].MimeType && wcscmp(encs[i].MimeType, L"image/bmp") == 0) {
            bmpClsid = encs[i].Clsid;
            found = true;
            break;
        }
    }
    if (!found) return;
    std::wstring dst = GetConfigDirectory() + L"\\wallpaper.bmp";
    if (wall.Save(dst.c_str(), &bmpClsid, nullptr) == Gdiplus::Ok) {
        SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, const_cast<wchar_t*>(dst.c_str()),
                              SPIF_UPDATEINIFILE | SPIF_SENDCHANGE);
        g_wallpaperApplied = true;
    }
}

void RestoreOriginalWallpaper() {
    if (g_wallpaperApplied && !g_origWallpaperPath.empty()) {
        SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, const_cast<wchar_t*>(g_origWallpaperPath.c_str()),
                              SPIF_UPDATEINIFILE | SPIF_SENDCHANGE);
        g_wallpaperApplied = false;
    }
}

// L3: Apply Windows 11 Native Mica/Acrylic & Reactive Album Border Color to Spotify main HWND
void ApplyWin11WindowEffects(const TaurusAudioConfig& cfg) {
    static HMODULE hDwm = LoadLibraryW(L"dwmapi.dll");
    static FnDwmSetWindowAttribute pDwmSet = hDwm ? reinterpret_cast<FnDwmSetWindowAttribute>(GetProcAddress(hDwm, "DwmSetWindowAttribute")) : nullptr;
    if (!pDwmSet) return;

    static int lastBackdrop = -1;
    static DWORD lastBorder = 0xFFFFFFFFu;
    HWND spHwnd = FindMainSpotifyHwnd();
    if (!spHwnd) return;

    // DWMWA_SYSTEMBACKDROP_TYPE = 38 (1=None, 2=Mica, 3=Acrylic/Transient, 4=Tabbed)
    int wantBackdrop = cfg.windowBackdropMode;
    if (wantBackdrop != lastBackdrop) {
        DWORD val = (wantBackdrop == 1) ? 2u : (wantBackdrop == 2) ? 3u : (wantBackdrop == 3) ? 4u : 1u;
        pDwmSet(spHwnd, 38, &val, sizeof(val));
        lastBackdrop = wantBackdrop;
    }
    // DWMWA_BORDER_COLOR = 34 (COLORREF 0x00BBGGRR, or 0xFFFFFFFF for default)
    DWORD wantBorder = cfg.windowAccentBorder
        ? static_cast<DWORD>(RGB(g_coverAccent[0], g_coverAccent[1], g_coverAccent[2]))
        : 0xFFFFFFFFu;
    if (wantBorder != lastBorder) {
        pDwmSet(spHwnd, 34, &wantBorder, sizeof(wantBorder));
        lastBorder = wantBorder;
    }
}

void RefreshHudCoverBitmap() {
    uint64_t rev = g_coverRev.load(std::memory_order_acquire);
    if (rev != g_hudCoverBmpRev) {
        g_hudCoverBmpRev = rev;
        if (g_hudCoverBmp) { delete g_hudCoverBmp; g_hudCoverBmp = nullptr; }
        std::vector<uint8_t> bytes;
        AcquireSRWLockShared(&g_sysLock);
        bytes = g_coverBytes;
        ReleaseSRWLockShared(&g_sysLock);
        auto* bmp = DecodeBitmapFromBytes(bytes);
        if (bmp) {
            uint64_t rs = 0, gs = 0, bs = 0, cnt = 0;
            UINT bw = bmp->GetWidth(), bh = bmp->GetHeight();
            for (UINT y = bh / 8; y < bh * 7 / 8; y += std::max<UINT>(1, bh / 8)) {
                for (UINT x = bw / 8; x < bw * 7 / 8; x += std::max<UINT>(1, bw / 8)) {
                    Gdiplus::Color col;
                    if (bmp->GetPixel(x, y, &col) == Gdiplus::Ok) {
                        int lum = col.GetR() + col.GetG() + col.GetB();
                        if (lum > 70 && lum < 680) { rs += col.GetR(); gs += col.GetG(); bs += col.GetB(); ++cnt; }
                    }
                }
            }
            if (cnt > 0) {
                g_coverAccent[0] = static_cast<uint8_t>(rs / cnt);
                g_coverAccent[1] = static_cast<uint8_t>(gs / cnt);
                g_coverAccent[2] = static_cast<uint8_t>(bs / cnt);
            }
            g_hudCoverBmp = bmp;
        }
    }

    uint64_t srev = g_hudStripRev.load(std::memory_order_acquire);
    if (srev != g_hudAnimStripRev) {
        g_hudAnimStripRev = srev;
        if (g_hudAnimStrip) { delete g_hudAnimStrip; g_hudAnimStrip = nullptr; }
        std::vector<uint8_t> sbytes;
        AcquireSRWLockShared(&g_sysLock);
        sbytes = g_hudStripBytes;
        ReleaseSRWLockShared(&g_sysLock);
        g_hudAnimStrip = DecodeBitmapFromBytes(sbytes);
    }
}

void RenderLayeredHud(HWND hwnd) {
    RefreshHudCoverBitmap();

    BITMAPINFO bmi{};
    bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
    bmi.bmiHeader.biWidth = kHudW;
    bmi.bmiHeader.biHeight = -kHudH;
    bmi.bmiHeader.biPlanes = 1;
    bmi.bmiHeader.biBitCount = 32;
    bmi.bmiHeader.biCompression = BI_RGB;

    HDC scrDc = GetDC(nullptr);
    if (!scrDc) return;
    HDC memDc = CreateCompatibleDC(scrDc);
    if (!memDc) { ReleaseDC(nullptr, scrDc); return; }
    void* bits = nullptr;
    HBITMAP dib = CreateDIBSection(scrDc, &bmi, DIB_RGB_COLORS, &bits, nullptr, 0);
    if (!dib) { DeleteDC(memDc); ReleaseDC(nullptr, scrDc); return; }
    HGDIOBJ oldBmp = SelectObject(memDc, dib);

    {
        Gdiplus::Graphics g(memDc);
        g.SetSmoothingMode(Gdiplus::SmoothingModeHighQuality);
        g.SetInterpolationMode(Gdiplus::InterpolationModeHighQualityBicubic);
        g.SetTextRenderingHint(Gdiplus::TextRenderingHintAntiAliasGridFit);
        g.Clear(Gdiplus::Color(0, 0, 0, 0));

        AcquireSRWLockShared(&g_sysLock);
        TrackMetadata m = g_trackMeta;
        std::string flash = g_osdFlashText;
        ReleaseSRWLockShared(&g_sysLock);
        bool showFlash = (GetTickCount64() < g_osdExpireTick.load(std::memory_order_acquire)) && !flash.empty();

        uint8_t ar = g_coverAccent[0], ag = g_coverAccent[1], ab = g_coverAccent[2];

        // Outer soft drop shadow
        Gdiplus::GraphicsPath shPath;
        AddRoundedRectPath(shPath, 3.0f, 3.0f, kHudW - 6.0f, kHudH - 6.0f, 20.0f);
        Gdiplus::SolidBrush shBr(Gdiplus::Color(95, 0, 0, 0));
        g.FillPath(&shBr, &shPath);

        // Main glass pill
        Gdiplus::GraphicsPath cardPath;
        AddRoundedRectPath(cardPath, 2.0f, 2.0f, kHudW - 4.0f, kHudH - 6.0f, 19.0f);
        Gdiplus::LinearGradientBrush bgBr(
            Gdiplus::PointF(0, 0), Gdiplus::PointF(static_cast<float>(kHudW), static_cast<float>(kHudH)),
            Gdiplus::Color(240, static_cast<BYTE>(18 + ar / 7), static_cast<BYTE>(20 + ag / 7), static_cast<BYTE>(26 + ab / 7)),
            Gdiplus::Color(244, 13, 15, 20));
        g.FillPath(&bgBr, &cardPath);

        // B5: Subtle live 16-bar FFT mini-visualizer synced to real WASAPI PCM along bottom edge
        if (m.isPlaying) {
            SpectrumSnapshot sp = ComputeLiveSpectrum();
            g.SetClip(&cardPath);
            for (int b = 0; b < 16; ++b) {
                float lvl = std::max(0.0f, std::min(1.0f, 0.5f * (sp.bands[b * 2] + sp.bands[b * 2 + 1])));
                float bh = std::max(2.0f, lvl * 18.0f);
                float bx = 74.0f + b * 14.0f;
                Gdiplus::SolidBrush vb(Gdiplus::Color(static_cast<BYTE>(42 + lvl * 70),
                                                      static_cast<BYTE>(std::min(255, 60 + ar)),
                                                      static_cast<BYTE>(std::min(255, 160 + ag / 3)),
                                                      static_cast<BYTE>(std::min(255, 110 + ab / 2))));
                g.FillRectangle(&vb, bx, 69.0f - bh, 9.0f, bh);
            }
            g.ResetClip();
        }

        // Calm rim highlight
        Gdiplus::Pen rimPen(Gdiplus::Color(95,
                            static_cast<BYTE>(std::min(255, 110 + ar / 2)),
                            static_cast<BYTE>(std::min(255, 110 + ag / 2)),
                            static_cast<BYTE>(std::min(255, 120 + ab / 2))), 1.15f);
        g.DrawPath(&rimPen, &cardPath);

        // Rounded 52x52 Cover Art Thumbnail (animated PNG filmstrip or crisp static cover, zero shake)
        float cx = 12.0f, cy = 10.0f, cs = 52.0f;
        Gdiplus::GraphicsPath covPath;
        AddRoundedRectPath(covPath, cx, cy, cs, cs, 11.0f);
        g.SetClip(&covPath);
        bool drewAnim = false;
        if (g_hudAnimStrip && g_hudAnimStrip->GetWidth() > 0 && g_hudAnimStrip->GetHeight() >= g_hudAnimStrip->GetWidth() * 2) {
            UINT fw = g_hudAnimStrip->GetWidth();
            UINT nFrames = g_hudAnimStrip->GetHeight() / fw;
            if (nFrames >= 2) {
                UINT fIdx = m.isPlaying ? static_cast<UINT>((GetTickCount64() / 83ULL) % nFrames) : 0u;
                g.DrawImage(g_hudAnimStrip, Gdiplus::RectF(cx, cy, cs, cs),
                            0.0f, static_cast<float>(fIdx * fw), static_cast<float>(fw), static_cast<float>(fw),
                            Gdiplus::UnitPixel);
                drewAnim = true;
            }
        }
        if (!drewAnim) {
            if (g_hudCoverBmp) {
                g.DrawImage(g_hudCoverBmp, cx, cy, cs, cs);
            } else {
                Gdiplus::LinearGradientBrush phBr(Gdiplus::PointF(cx, cy), Gdiplus::PointF(cx + cs, cy + cs),
                    Gdiplus::Color(255, 34, 42, 56), Gdiplus::Color(255, 20, 24, 34));
                g.FillRectangle(&phBr, cx, cy, cs, cs);
            }
        }
        g.ResetClip();
        Gdiplus::Pen covRim(Gdiplus::Color(60, 255, 255, 255), 1.0f);
        g.DrawPath(&covRim, &covPath);

        // Text region
        Gdiplus::FontFamily fam(L"Segoe UI");
        Gdiplus::Font fTitle(&fam, 13.0f, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);
        Gdiplus::Font fSub(&fam, 11.2f, Gdiplus::FontStyleRegular, Gdiplus::UnitPixel);
        Gdiplus::Font fBadge(&fam, 9.2f, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);
        Gdiplus::StringFormat sf;
        sf.SetTrimming(Gdiplus::StringTrimmingEllipsisCharacter);
        sf.SetFormatFlags(Gdiplus::StringFormatFlagsNoWrap);

        Gdiplus::SolidBrush wBr(Gdiplus::Color(252, 248, 250, 255));
        Gdiplus::SolidBrush subBr(Gdiplus::Color(210, 185, 194, 210));
        std::wstring wTitle = Utf8ToWide(showFlash ? flash : (m.title.empty() ? "Taurus Audio Suite" : m.title));
        g.DrawString(wTitle.c_str(), -1, &fTitle, Gdiplus::RectF(74.0f, 11.0f, 224.0f, 20.0f), &sf, &wBr);

        std::wstring wArtist = Utf8ToWide(m.artist.empty() ? "Spotify Desktop" : m.artist);
        float artistW = m.qualityBadge.empty() ? 224.0f : 142.0f;
        g.DrawString(wArtist.c_str(), -1, &fSub, Gdiplus::RectF(74.0f, 30.0f, artistW, 17.0f), &sf, &subBr);

        if (!m.qualityBadge.empty()) {
            Gdiplus::GraphicsPath bp;
            AddRoundedRectPath(bp, 218.0f, 30.0f, 80.0f, 16.0f, 5.0f);
            Gdiplus::LinearGradientBrush bBr(Gdiplus::PointF(218, 30), Gdiplus::PointF(298, 46),
                Gdiplus::Color(255, 30, 215, 96), Gdiplus::Color(255, 56, 189, 248));
            g.FillPath(&bBr, &bp);
            Gdiplus::SolidBrush dkBr(Gdiplus::Color(255, 4, 18, 12));
            Gdiplus::StringFormat csf;
            csf.SetAlignment(Gdiplus::StringAlignmentCenter);
            csf.SetLineAlignment(Gdiplus::StringAlignmentCenter);
            std::wstring wb = Utf8ToWide(Utf8Truncate(m.qualityBadge, 14));
            g.DrawString(wb.c_str(), -1, &fBadge, Gdiplus::RectF(218.0f, 30.0f, 80.0f, 16.0f), &csf, &dkBr);
        }

        // Progress bar
        Gdiplus::GraphicsPath pbBg;
        AddRoundedRectPath(pbBg, 74.0f, 54.0f, 224.0f, 4.5f, 2.2f);
        Gdiplus::SolidBrush pbBgBr(Gdiplus::Color(80, 255, 255, 255));
        g.FillPath(&pbBgBr, &pbBg);
        if (m.durationSec > 1.0) {
            float frac = static_cast<float>(std::max(0.0, std::min(1.0, m.positionSec / m.durationSec)));
            float fw = std::max(5.0f, 224.0f * frac);
            Gdiplus::GraphicsPath pbFg;
            AddRoundedRectPath(pbFg, 74.0f, 54.0f, fw, 4.5f, 2.2f);
            Gdiplus::LinearGradientBrush pbFgBr(Gdiplus::PointF(74, 54), Gdiplus::PointF(298, 54),
                Gdiplus::Color(255, 30, 215, 96),
                Gdiplus::Color(255, !m.qualityBadge.empty() ? 56 : std::max<BYTE>(80, ar),
                                    !m.qualityBadge.empty() ? 189 : std::max<BYTE>(160, ag),
                                    !m.qualityBadge.empty() ? 248 : std::max<BYTE>(120, ab)));
            g.FillPath(&pbFgBr, &pbFg);
        }

        // Right circular glass transport buttons
        Gdiplus::SolidBrush btnBg(Gdiplus::Color(36, 255, 255, 255));
        Gdiplus::SolidBrush playBg(Gdiplus::Color(240, 255, 255, 255));
        Gdiplus::SolidBrush icoW(Gdiplus::Color(240, 255, 255, 255));
        Gdiplus::SolidBrush icoD(Gdiplus::Color(255, 14, 16, 22));

        g.FillEllipse(&btnBg, 308.0f, 22.0f, 28.0f, 28.0f);
        Gdiplus::PointF prevTri[3] = {{326, 30}, {326, 42}, {317, 36}};
        g.FillPolygon(&icoW, prevTri, 3);
        g.FillRectangle(&icoW, 315.0f, 30.0f, 2.2f, 12.0f);

        g.FillEllipse(&playBg, 342.0f, 18.0f, 34.0f, 34.0f);
        if (m.isPlaying) {
            g.FillRectangle(&icoD, 353.5f, 28.5f, 3.6f, 13.0f);
            g.FillRectangle(&icoD, 360.5f, 28.5f, 3.6f, 13.0f);
        } else {
            Gdiplus::PointF pTri[3] = {{355, 28}, {355, 42}, {366, 35}};
            g.FillPolygon(&icoD, pTri, 3);
        }

        g.FillEllipse(&btnBg, 382.0f, 22.0f, 28.0f, 28.0f);
        Gdiplus::PointF nextTri[3] = {{391, 30}, {391, 42}, {400, 36}};
        g.FillPolygon(&icoW, nextTri, 3);
        g.FillRectangle(&icoW, 400.0f, 30.0f, 2.2f, 12.0f);
    }

    POINT ptSrc{0, 0};
    SIZE sz{kHudW, kHudH};
    BLENDFUNCTION bf{};
    bf.BlendOp = AC_SRC_OVER;
    bf.SourceConstantAlpha = 255;
    bf.AlphaFormat = AC_SRC_ALPHA;
    UpdateLayeredWindow(hwnd, scrDc, nullptr, &sz, memDc, &ptSrc, 0, &bf, ULW_ALPHA);

    SelectObject(memDc, oldBmp);
    DeleteObject(dib);
    DeleteDC(memDc);
    ReleaseDC(nullptr, scrDc);
}

LRESULT CALLBACK HudWndProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
    if (msg == WM_HOTKEY && g_sysCfg) {
        TaurusAudioConfig c = g_sysCfg->Load();
        bool changed = true;
        if (wp == kHkReverb) { c.reverbEnabled = !c.reverbEnabled; FlashOsd(c.reverbEnabled ? "Reverb ON" : "Reverb OFF"); }
        else if (wp == kHkKaraoke) {
            c.vocalEnabled = !c.vocalEnabled;
            if (c.vocalEnabled) c.vocalLevel = 0.0f;
            FlashOsd(c.vocalEnabled ? "Karaoke ON" : "Karaoke OFF");
        } else if (wp == kHkSpatial) { c.spatialEnabled = !c.spatialEnabled; FlashOsd(c.spatialEnabled ? "Spatial ON" : "Spatial OFF"); }
        else if (wp == kHkMaster) { c.masterEnabled = !c.masterEnabled; FlashOsd(c.masterEnabled ? "Taurus DSP ON" : "Taurus DSP Bypass"); }
        else if (wp == kHkAmbient) { c.ambientEnabled = !c.ambientEnabled; FlashOsd(c.ambientEnabled ? "Ambient ON" : "Ambient OFF"); }
        else if (wp == kHkMiniHud) { c.miniHudEnabled = !c.miniHudEnabled; }
        else if (wp == kHkNightMode) { c.nightModeEnabled = !c.nightModeEnabled; FlashOsd(c.nightModeEnabled ? "Night Mode ON" : "Night Mode OFF"); }
        else if (wp == kHkPreset) {
            c.reverbEnabled = true;
            c.reverbPreset = (c.reverbPreset + 1) % 9;
            FlashOsd("Reverb Preset #" + std::to_string(c.reverbPreset + 1));
        } else if (wp == kHkRecord) {
            changed = false;
            if (g_recActive.load(std::memory_order_acquire)) { StopAudioRecording(); FlashOsd("WAV Recording Saved"); }
            else { StartAudioRecording("Hotkey-Rec", true); FlashOsd("WAV Recording Started"); }
        } else if (wp == kHkBookmark) {
            changed = false;
            PushNativeHudCommand("bookmark");
            FlashOsd("Track Bookmark Added");
        } else if (wp == kHkLossless) {
            changed = false;
            StopLossless();
            FlashOsd("Lossless stopped");
        }
        if (changed) {
            g_sysCfg->Store(c);
            SaveConfigToDisk(g_sysCfg->Load());
        }
        PostMessageW(hwnd, WM_USER + 1, 0, 0);
        return 0;
    }
    if (msg == WM_LBUTTONDOWN) {
        int x = static_cast<int>(static_cast<short>(LOWORD(lp)));
        int y = static_cast<int>(static_cast<short>(HIWORD(lp)));
        if (y >= 16 && y <= 56) {
            if (x >= 306 && x < 338) { PushNativeHudCommand("prev"); return 0; }
            if (x >= 340 && x < 378) { PushNativeHudCommand("toggle"); return 0; }
            if (x >= 380 && x < 414) { PushNativeHudCommand("next"); return 0; }
        }
        ReleaseCapture();
        SendMessageW(hwnd, WM_NCLBUTTONDOWN, HTCAPTION, 0);
        return 0;
    }
    if (msg == WM_USER + 1 || msg == WM_TIMER) {
        if (!g_sysCfg) return 0;
        TaurusAudioConfig c = g_sysCfg->Load();
        bool wantToast = (GetTickCount64() < g_osdExpireTick.load(std::memory_order_acquire));
        bool shouldShow = c.miniHudEnabled || wantToast;
        if (shouldShow) {
            RenderLayeredHud(hwnd);
            if (!IsWindowVisible(hwnd)) ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        } else {
            if (IsWindowVisible(hwnd)) ShowWindow(hwnd, SW_HIDE);
        }
        // L2: Wallpaper Sync update on HUD thread (where GDI+ is initialized!)
        if (c.wallpaperSyncEnabled) {
            RefreshHudCoverBitmap();
            uint64_t crev = g_coverRev.load(std::memory_order_acquire);
            if (g_hudCoverBmp && crev != g_wallpaperCoverRev) {
                g_wallpaperCoverRev = crev;
                ApplyAlbumWallpaper(g_hudCoverBmp);
            }
        } else if (g_wallpaperApplied) {
            RestoreOriginalWallpaper();
            g_wallpaperCoverRev = 0;
        }
        // L3: Windows 11 Mica/Acrylic & Reactive Album Border Color
        ApplyWin11WindowEffects(c);
        return 0;
    }
    return DefWindowProcW(hwnd, msg, wp, lp);
}

DWORD WINAPI HudAndHotkeysThreadProc(LPVOID) {
    HRESULT coHr = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    bool needUninit = SUCCEEDED(coHr);

    ULONG_PTR gdiplusToken = 0;
    Gdiplus::GdiplusStartupInput gsi;
    if (Gdiplus::GdiplusStartup(&gdiplusToken, &gsi, nullptr) != Gdiplus::Ok) {
        if (needUninit) CoUninitialize();
        return 1;
    }

    // L4: Taskbar progress bar interface (STA COM)
    ITaskbarList3* taskbar = nullptr;
    if (SUCCEEDED(CoCreateInstance(CLSID_TaskbarList, nullptr, CLSCTX_INPROC_SERVER,
                                   IID_ITaskbarList3, reinterpret_cast<void**>(&taskbar))) && taskbar) {
        taskbar->HrInit();
    }

    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = HudWndProc;
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.lpszClassName = L"TaurusMiniHudClass";
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    RegisterClassExW(&wc);

    int scrW = GetSystemMetrics(SM_CXSCREEN);
    int x = (scrW - kHudW) / 2;
    int y = 20;

    HWND hwnd = CreateWindowExW(
        WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_LAYERED | WS_EX_NOACTIVATE,
        wc.lpszClassName, L"Taurus HUD", WS_POPUP,
        x, y, kHudW, kHudH, nullptr, nullptr, wc.hInstance, nullptr);
    if (!hwnd) {
        if (taskbar) taskbar->Release();
        Gdiplus::GdiplusShutdown(gdiplusToken);
        if (needUninit) CoUninitialize();
        return 1;
    }
    g_hudHwnd.store(hwnd, std::memory_order_release);

    bool hkRegistered = false;
    auto syncHotkeys = [&](bool enable) {
        if (enable && !hkRegistered) {
            RegisterHotKey(hwnd, kHkReverb,    MOD_CONTROL | MOD_ALT, 'R');
            RegisterHotKey(hwnd, kHkKaraoke,   MOD_CONTROL | MOD_ALT, 'K');
            RegisterHotKey(hwnd, kHkLossless,  MOD_CONTROL | MOD_ALT, 'L');
            RegisterHotKey(hwnd, kHkSpatial,   MOD_CONTROL | MOD_ALT, 'S');
            RegisterHotKey(hwnd, kHkMaster,    MOD_CONTROL | MOD_ALT, 'M');
            RegisterHotKey(hwnd, kHkAmbient,   MOD_CONTROL | MOD_ALT, 'B');
            RegisterHotKey(hwnd, kHkMiniHud,   MOD_CONTROL | MOD_ALT, 'H');
            RegisterHotKey(hwnd, kHkRecord,    MOD_CONTROL | MOD_ALT, 'W');
            RegisterHotKey(hwnd, kHkPreset,    MOD_CONTROL | MOD_ALT, 'P');
            RegisterHotKey(hwnd, kHkBookmark,  MOD_CONTROL | MOD_ALT, 'O');
            RegisterHotKey(hwnd, kHkNightMode, MOD_CONTROL | MOD_ALT, 'N');
            hkRegistered = true;
        } else if (!enable && hkRegistered) {
            for (int id : {kHkReverb, kHkKaraoke, kHkLossless, kHkSpatial, kHkMaster, kHkAmbient,
                           kHkMiniHud, kHkRecord, kHkPreset, kHkBookmark, kHkNightMode}) {
                UnregisterHotKey(hwnd, id);
            }
            hkRegistered = false;
        }
    };

    SetTimer(hwnd, 1, 83, nullptr);
    uint64_t lastTbTick = 0;
    MSG msg{};
    bool quitLoop = false;
    while (!g_sysStop.load(std::memory_order_acquire) && !quitLoop) {
        if (g_sysCfg) {
            TaurusAudioConfig cfg = g_sysCfg->Load();
            syncHotkeys(cfg.hotkeysEnabled);
            // L4: Update Windows Taskbar Progress Bar (~4 Hz)
            uint64_t now = GetTickCount64();
            if (taskbar && (now - lastTbTick) >= 250) {
                lastTbTick = now;
                HWND spHwnd = FindMainSpotifyHwnd();
                if (spHwnd) {
                    if (!cfg.taskbarProgressEnabled) {
                        taskbar->SetProgressState(spHwnd, TBPF_NOPROGRESS);
                    } else {
                        AcquireSRWLockShared(&g_sysLock);
                        bool playing = g_trackMeta.isPlaying;
                        double pos = g_trackMeta.positionSec;
                        double dur = g_trackMeta.durationSec;
                        ReleaseSRWLockShared(&g_sysLock);
                        if (dur > 1.0) {
                            taskbar->SetProgressState(spHwnd, playing ? TBPF_NORMAL : TBPF_PAUSED);
                            uint64_t curV = static_cast<uint64_t>(std::max(0.0, std::min(dur, pos)) * 100.0);
                            uint64_t maxV = static_cast<uint64_t>(dur * 100.0);
                            taskbar->SetProgressValue(spHwnd, curV, std::max<uint64_t>(1, maxV));
                        } else {
                            taskbar->SetProgressState(spHwnd, TBPF_NOPROGRESS);
                        }
                    }
                }
            }
        }
        while (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
            if (msg.message == WM_QUIT) { quitLoop = true; break; }
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        Sleep(20);
    }

    RestoreOriginalWallpaper();
    syncHotkeys(false);
    KillTimer(hwnd, 1);
    g_hudHwnd.store(nullptr, std::memory_order_release);
    DestroyWindow(hwnd);
    if (g_hudCoverBmp) { delete g_hudCoverBmp; g_hudCoverBmp = nullptr; }
    if (g_hudAnimStrip) { delete g_hudAnimStrip; g_hudAnimStrip = nullptr; }
    UnregisterClassW(wc.lpszClassName, wc.hInstance);
    if (taskbar) taskbar->Release();
    Gdiplus::GdiplusShutdown(gdiplusToken);
    if (needUninit) CoUninitialize();
    return 0;
}

// --- Background System Worker ---
DWORD WINAPI SystemWorkerProc(LPVOID) {
    HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    bool needUninit = SUCCEEDED(hr);

    IMMDeviceEnumerator* enumerator = nullptr;
    CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL,
                     __uuidof(IMMDeviceEnumerator), reinterpret_cast<void**>(&enumerator));

    DiscordIpcClient discord;
    uint64_t lastRpcTick = 0;
    std::string lastRpcSig;
    std::string lastRpcLyric;
    int64_t lastRpcStartTs = 0;
    uint64_t lastDevTick = 0;
    uint64_t lastCacheTick = 0;
    uint64_t lastGameTick = 0;
    uint64_t minimizedSince = 0;
    uint64_t lastTrimTick = 0;

    while (!g_sysStop.load(std::memory_order_acquire)) {
        TaurusAudioConfig cfg = g_sysCfg ? g_sysCfg->Load() : TaurusAudioConfig{};
        uint64_t now = GetTickCount64();

        uint64_t devInterval = cfg.duckEnabled ? 150 : 2500;
        if (now - lastDevTick >= devInterval) {
            PollDeviceAndDucking(enumerator, cfg);
            lastDevTick = now;
        }

        // G4: Gaming Fullscreen Foreground Check (every 1200 ms)
        if (now - lastGameTick >= 1200) {
            bool isFs = DetectForegroundFullscreenApp();
            AcquireSRWLockExclusive(&g_sysLock);
            g_gamingFullscreen = isFs;
            ReleaseSRWLockExclusive(&g_sysLock);
            lastGameTick = now;
        }

        // Fetch song cover artwork & animated filmstrip for Mini-HUD / OSD / Wallpaper Sync / Win11 Accent Border
        if (cfg.miniHudEnabled || cfg.osdToastEnabled || cfg.wallpaperSyncEnabled || cfg.windowAccentBorder) {
            std::string wantCover, wantStrip;
            bool stripChanged = false;
            AcquireSRWLockShared(&g_sysLock);
            if (!g_trackMeta.cover.empty() && g_trackMeta.cover != g_coverUrlLoaded) {
                wantCover = g_trackMeta.cover;
            }
            if ((cfg.miniHudEnabled || cfg.osdToastEnabled) && g_trackMeta.motionStripUrl != g_hudStripUrlLoaded) {
                wantStrip = g_trackMeta.motionStripUrl;
                stripChanged = true;
            }
            ReleaseSRWLockShared(&g_sysLock);

            if (!wantCover.empty()) {
                std::vector<uint8_t> imgData;
                if (DownloadUrlBytes(wantCover, imgData)) {
                    AcquireSRWLockExclusive(&g_sysLock);
                    g_coverBytes = std::move(imgData);
                    g_coverUrlLoaded = wantCover;
                    ReleaseSRWLockExclusive(&g_sysLock);
                    g_coverRev.fetch_add(1, std::memory_order_release);
                    HWND h = g_hudHwnd.load(std::memory_order_acquire);
                    if (h) PostMessageW(h, WM_USER + 1, 0, 0);
                }
            }

            if (stripChanged) {
                AcquireSRWLockExclusive(&g_sysLock);
                g_hudStripBytes.clear();
                g_hudStripUrlLoaded = wantStrip;
                ReleaseSRWLockExclusive(&g_sysLock);
                g_hudStripRev.fetch_add(1, std::memory_order_release);
                HWND h = g_hudHwnd.load(std::memory_order_acquire);
                if (h) PostMessageW(h, WM_USER + 1, 0, 0);

                if (!wantStrip.empty()) {
                    std::vector<uint8_t> stripData;
                    if (DownloadUrlBytes(wantStrip, stripData)) {
                        AcquireSRWLockExclusive(&g_sysLock);
                        if (g_trackMeta.motionStripUrl == wantStrip) {
                            g_hudStripBytes = std::move(stripData);
                        }
                        ReleaseSRWLockExclusive(&g_sysLock);
                        g_hudStripRev.fetch_add(1, std::memory_order_release);
                        HWND h2 = g_hudHwnd.load(std::memory_order_acquire);
                        if (h2) PostMessageW(h2, WM_USER + 1, 0, 0);
                    }
                }
            }
        }

        // Discord Rich Presence Pro (change-gated + respects Discord's 5 updates / 20s IPC rate limit)
        if (cfg.discordRpcEnabled) {
            AcquireSRWLockShared(&g_sysLock);
            TrackMetadata m = g_trackMeta;
            ReleaseSRWLockShared(&g_sysLock);
            if (!m.title.empty()) {
                std::string cid(cfg.discordClientId);
                std::string sig = cid + "|" + m.title + "|" + m.artist + "|" + m.album + "|" +
                                  m.cover + "|" + m.trackUrl + "|" + m.qualityBadge + "|" + m.dspBadge + "|" +
                                  (m.isPlaying ? "1" : "0") + "|" + (cfg.discordShowLyrics ? "1" : "0");
                int64_t nowSec = static_cast<int64_t>(std::time(nullptr));
                int64_t curStart = nowSec - static_cast<int64_t>(std::isfinite(m.positionSec) ? std::max(0.0, m.positionSec) : 0.0);
                bool majorChange = (sig != lastRpcSig) || (m.isPlaying && lastRpcStartTs > 0 && std::llabs(curStart - lastRpcStartTs) >= 3);
                bool lyricChange = cfg.discordShowLyrics && m.isPlaying && (m.lyric != lastRpcLyric) && ((now - lastRpcTick) >= 4200);
                bool retryOrHeartbeat = (!discord.IsConnected() && (now - lastRpcTick) >= 4000) ||
                                        (discord.IsConnected() && (now - lastRpcTick) >= 20000);
                if (majorChange || lyricChange || retryOrHeartbeat) {
                    if (discord.UpdateActivity(m, cfg.discordShowLyrics, cid)) {
                        lastRpcSig = std::move(sig);
                        lastRpcLyric = m.lyric;
                        lastRpcStartTs = m.isPlaying ? curStart : 0;
                    }
                    lastRpcTick = now;
                }
            }
        } else if (discord.IsConnected()) {
            discord.ClearActivity();
            discord.Disconnect();
            lastRpcSig.clear();
            lastRpcLyric.clear();
            lastRpcStartTs = 0;
        }
        AcquireSRWLockExclusive(&g_sysLock);
        g_discordConnected = discord.IsConnected();
        ReleaseSRWLockExclusive(&g_sysLock);

        // Spotify Storage cache size every 60s
        if (lastCacheTick == 0 || (now - lastCacheTick) > 60000) {
            double mb = GetSpotifyCacheSizeMb();
            AcquireSRWLockExclusive(&g_sysLock);
            g_cacheSizeMb = mb;
            ReleaseSRWLockExclusive(&g_sysLock);
            lastCacheTick = now;
        }

        // Auto RAM Trimmer when unfocused > 2 min (or Gaming Mode fullscreen)
        if ((cfg.ramTrimmerEnabled || cfg.gamingModeEnabled) && (now - lastTrimTick) > 180000) {
            HWND fg = GetForegroundWindow();
            DWORD fgPid = 0;
            if (fg) GetWindowThreadProcessId(fg, &fgPid);
            if (fgPid != GetCurrentProcessId()) {
                if (minimizedSince == 0) minimizedSince = now;
                else if (now - minimizedSince > 120000) {
                    TrimSpotifyWorkingSetMb();
                    lastTrimTick = now;
                    minimizedSince = 0;
                }
            } else {
                minimizedSince = 0;
            }
        }

        Sleep(120);
    }

    discord.ClearActivity();
    discord.Disconnect();
    if (enumerator) enumerator->Release();
    if (needUninit) CoUninitialize();
    return 0;
}

void WriteFileAtomic(const std::wstring& dstPath, const std::string& content) {
    std::wstring tmpPath = dstPath + L".tmp";
    HANDLE h = CreateFileW(tmpPath.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return;
    DWORD wr = 0;
    BOOL ok = WriteFile(h, content.data(), static_cast<DWORD>(content.size()), &wr, nullptr) && wr == content.size();
    CloseHandle(h);
    if (ok) MoveFileExW(tmpPath.c_str(), dstPath.c_str(), MOVEFILE_REPLACE_EXISTING);
    else DeleteFileW(tmpPath.c_str());
}

void WriteObsFiles(const TrackMetadata& m) {
    std::wstring obsDir = GetConfigDirectory() + L"\\obs";
    CreateDirectoryW(obsDir.c_str(), nullptr);

    std::string txt = m.artist.empty() ? m.title : (m.artist + " - " + m.title);
    if (!m.qualityBadge.empty()) txt += " [" + m.qualityBadge + "]";
    WriteFileAtomic(obsDir + L"\\now_playing.txt", txt);
    WriteFileAtomic(obsDir + L"\\now_playing.json", BuildObsJsonStatus());
}

std::wstring GetSpotifyStorageDir() {
    wchar_t buf[MAX_PATH]{};
    DWORD n = GetEnvironmentVariableW(L"LOCALAPPDATA", buf, MAX_PATH);
    if (n == 0 || n >= MAX_PATH) return {};
    return std::wstring(buf, n) + L"\\Spotify\\Storage";
}

} // namespace

void SetSafeModeActive(bool active) { g_safeMode.store(active, std::memory_order_release); }
bool IsSafeModeActive() { return g_safeMode.load(std::memory_order_acquire); }

void StartSystemFeatures(AtomicAudioConfig* cfg) {
    g_sysCfg = cfg;
    g_sysStop.store(false, std::memory_order_release);
    if (!g_sysThread) g_sysThread = CreateThread(nullptr, 0, SystemWorkerProc, nullptr, 0, nullptr);
    if (!g_hudThread) g_hudThread = CreateThread(nullptr, 0, HudAndHotkeysThreadProc, nullptr, 0, nullptr);
}

void StopSystemFeatures() {
    StopAudioRecording();
    g_sysStop.store(true, std::memory_order_release);
    HWND h = g_hudHwnd.load(std::memory_order_acquire);
    if (h) PostMessageW(h, WM_QUIT, 0, 0);
    if (g_sysThread) { WaitForSingleObject(g_sysThread, 1500); CloseHandle(g_sysThread); g_sysThread = nullptr; }
    if (g_hudThread) { WaitForSingleObject(g_hudThread, 1500); CloseHandle(g_hudThread); g_hudThread = nullptr; }
}

void UpdateSystemTrackInfo(const TrackMetadata& meta) {
    bool titleChanged = false;
    AcquireSRWLockExclusive(&g_sysLock);
    titleChanged = (!meta.title.empty() && meta.title != g_trackMeta.title);
    g_trackMeta = meta;
    ReleaseSRWLockExclusive(&g_sysLock);

    g_trackRev.fetch_add(1, std::memory_order_release);
    WriteObsFiles(meta);

    if (titleChanged && g_sysCfg && g_sysCfg->Load().osdToastEnabled) {
        HWND fg = GetForegroundWindow();
        DWORD fgPid = 0;
        if (fg) GetWindowThreadProcessId(fg, &fgPid);
        if (fgPid != GetCurrentProcessId()) {
            AcquireSRWLockExclusive(&g_sysLock);
            g_osdFlashText.clear();
            ReleaseSRWLockExclusive(&g_sysLock);
            g_osdExpireTick.store(GetTickCount64() + 3600, std::memory_order_release);
        }
    }
    HWND h = g_hudHwnd.load(std::memory_order_acquire);
    if (h) PostMessageW(h, WM_USER + 1, 0, 0);
}

void RecordAudioTap(const float* interleaved, uint32_t frames, uint32_t stride, uint32_t sampleRate, bool isPostDsp) {
    if (!g_recActive.load(std::memory_order_acquire)) return;
    if (g_recPostDsp.load(std::memory_order_relaxed) != isPostDsp) return;
    if (!interleaved || frames == 0 || stride < 1) return;
    g_recRate.store(sampleRate, std::memory_order_relaxed);
    uint64_t w = g_recWrite.load(std::memory_order_relaxed);
    const bool stereo = (stride >= 2);
    for (uint32_t i = 0; i < frames; ++i) {
        const float* fp = interleaved + static_cast<size_t>(i) * stride;
        uint32_t idx = static_cast<uint32_t>((w + i) & kRecRingMask);
        g_recL[idx] = std::isfinite(fp[0]) ? fp[0] : 0.0f;
        g_recR[idx] = stereo ? (std::isfinite(fp[1]) ? fp[1] : 0.0f) : g_recL[idx];
    }
    g_recWrite.store(w + frames, std::memory_order_release);
}

bool StartAudioRecording(const std::string& baseName, bool postDsp) {
    StopAudioRecording();
    std::lock_guard<std::mutex> lk(g_recCtrlLock);
    std::wstring recDir = GetConfigDirectory() + L"\\recordings";
    CreateDirectoryW(recDir.c_str(), nullptr);

    SYSTEMTIME st{};
    GetLocalTime(&st);
    char ts[32];
    snprintf(ts, sizeof(ts), "_%04u%02u%02u_%02u%02u%02u", st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond);
    std::string fname = SanitizeSafeStem(baseName) + ts + ".wav";

    {
        AcquireSRWLockExclusive(&g_sysLock);
        g_recFileName = fname;
        g_recFullPath = recDir + L"\\" + Utf8ToWide(fname);
        ReleaseSRWLockExclusive(&g_sysLock);
    }
    g_recWrite.store(0, std::memory_order_relaxed);
    g_recRead.store(0, std::memory_order_relaxed);
    g_recWrittenFrames.store(0, std::memory_order_relaxed);
    g_recPostDsp.store(postDsp, std::memory_order_release);
    g_recActive.store(true, std::memory_order_release);

    g_recThread = CreateThread(nullptr, 0, RecorderWriterProc, nullptr, 0, nullptr);
    if (!g_recThread) {
        g_recActive.store(false, std::memory_order_release);
        return false;
    }
    LogPrintf("Started 24-bit WAV recording: %s (postDsp=%d)", fname.c_str(), postDsp ? 1 : 0);
    return true;
}

void StopAudioRecording() {
    std::lock_guard<std::mutex> lk(g_recCtrlLock);
    if (!g_recActive.load(std::memory_order_acquire) && !g_recThread) return;
    g_recActive.store(false, std::memory_order_release);
    if (g_recThread) {
        WaitForSingleObject(g_recThread, 3000);
        CloseHandle(g_recThread);
        g_recThread = nullptr;
    }
}

// --- J6: Micro-Sampler Rolling Ring Tap + Zero-Crossing 24-bit WAV Chopper ---
void SampleLoopTap(const float* interleaved, uint32_t frames, uint32_t stride, uint32_t sampleRate) {
    if (!interleaved || frames == 0 || stride < 1) return;
    g_sampRate.store(sampleRate, std::memory_order_relaxed);
    uint64_t w = g_sampWrite.load(std::memory_order_relaxed);
    const bool stereo = (stride >= 2);
    for (uint32_t i = 0; i < frames; ++i) {
        const float* fp = interleaved + static_cast<size_t>(i) * stride;
        uint32_t idx = static_cast<uint32_t>((w + i) & kSampRingMask);
        g_sampL[idx] = std::isfinite(fp[0]) ? fp[0] : 0.0f;
        g_sampR[idx] = stereo ? (std::isfinite(fp[1]) ? fp[1] : 0.0f) : g_sampL[idx];
    }
    g_sampWrite.store(w + frames, std::memory_order_release);
}

std::string CaptureLoopSampleWav(int bars, double bpm, const std::string& baseName) {
    if (bars < 1) bars = 4;
    if (bars > 16) bars = 16;
    if (!std::isfinite(bpm) || bpm < 50.0 || bpm > 220.0) bpm = 120.0;

    uint32_t sr = g_sampRate.load(std::memory_order_relaxed);
    if (sr < 8000 || sr > 384000) sr = 48000;
    uint64_t avail = g_sampWrite.load(std::memory_order_acquire);
    double loopSec = (static_cast<double>(bars) * 4.0 * 60.0) / bpm;
    uint64_t wantFrames = static_cast<uint64_t>(std::llround(loopSec * sr));
    uint64_t maxAvail = std::min<uint64_t>(avail, kSampRingFrames - 4096);
    if (maxAvail < static_cast<uint64_t>(sr / 2)) return "";
    if (wantFrames > maxAvail) wantFrames = maxAvail;

    uint64_t endPos = avail;
    uint64_t startPos = endPos - wantFrames;

    // Snap start/end within ±512 samples to nearest positive-going zero crossing for click-free DAW loop
    auto findZeroCross = [&](uint64_t center) -> uint64_t {
        uint64_t best = center;
        float bestAbs = 999.0f;
        for (int off = -256; off <= 256; ++off) {
            int64_t p = static_cast<int64_t>(center) + off;
            if (p <= 1 || static_cast<uint64_t>(p) >= avail) continue;
            float v0 = 0.5f * (g_sampL[(p - 1) & kSampRingMask] + g_sampR[(p - 1) & kSampRingMask]);
            float v1 = 0.5f * (g_sampL[p & kSampRingMask] + g_sampR[p & kSampRingMask]);
            if (v0 <= 0.0f && v1 >= 0.0f && std::fabs(v1) < bestAbs) {
                bestAbs = std::fabs(v1);
                best = static_cast<uint64_t>(p);
            }
        }
        return best;
    };
    startPos = findZeroCross(startPos);
    endPos = findZeroCross(endPos);
    if (endPos <= startPos + 1024) return "";
    uint64_t count = endPos - startPos;

    std::wstring dir = GetConfigDirectory() + L"\\samples";
    CreateDirectoryW(dir.c_str(), nullptr);
    SYSTEMTIME st{};
    GetLocalTime(&st);
    char ts[48];
    snprintf(ts, sizeof(ts), "_%dbars_%dbpm_%02u%02u%02u", bars, static_cast<int>(std::lround(bpm)), st.wHour, st.wMinute, st.wSecond);
    std::string fname = SanitizeSafeStem(baseName) + ts + ".wav";
    std::wstring full = dir + L"\\" + Utf8ToWide(fname);

    HANDLE h = CreateFileW(full.c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return "";
    uint8_t dummyHdr[44]{};
    DWORD wr = 0;
    WriteFile(h, dummyHdr, 44, &wr, nullptr);

    const uint64_t fadeLen = std::min<uint64_t>(count / 8, static_cast<uint64_t>(sr * 0.003));
    std::vector<uint8_t> pcm(static_cast<size_t>(count) * 6);
    uint8_t* p = pcm.data();
    for (uint64_t i = 0; i < count; ++i) {
        uint32_t idx = static_cast<uint32_t>((startPos + i) & kSampRingMask);
        float env = 1.0f;
        if (i < fadeLen) env = static_cast<float>(i) / static_cast<float>(std::max<uint64_t>(1, fadeLen));
        else if (i + fadeLen >= count) env = static_cast<float>(count - 1 - i) / static_cast<float>(std::max<uint64_t>(1, fadeLen));
        float fl = std::max(-0.9999f, std::min(0.9999f, g_sampL[idx] * env));
        float fr = std::max(-0.9999f, std::min(0.9999f, g_sampR[idx] * env));
        int32_t ql = static_cast<int32_t>(std::lround(fl * 8388607.0f));
        int32_t qr = static_cast<int32_t>(std::lround(fr * 8388607.0f));
        p[0] = static_cast<uint8_t>(ql & 0xFF); p[1] = static_cast<uint8_t>((ql >> 8) & 0xFF); p[2] = static_cast<uint8_t>((ql >> 16) & 0xFF);
        p[3] = static_cast<uint8_t>(qr & 0xFF); p[4] = static_cast<uint8_t>((qr >> 8) & 0xFF); p[5] = static_cast<uint8_t>((qr >> 16) & 0xFF);
        p += 6;
    }
    WriteFile(h, pcm.data(), static_cast<DWORD>(pcm.size()), &wr, nullptr);
    WriteWav24Header(h, sr, count);
    CloseHandle(h);

    AcquireSRWLockExclusive(&g_sysLock);
    g_lastSampleFile = fname;
    ReleaseSRWLockExclusive(&g_sysLock);
    LogPrintf("J6: Captured %d-bar sample WAV (%llu frames): %s", bars, static_cast<unsigned long long>(count), fname.c_str());
    return fname;
}

// --- M4: Enumerate and Switch Default Windows Audio Render Output Device ---
std::vector<AudioOutputDevice> ListAudioOutputDevices() {
    std::vector<AudioOutputDevice> out;
    HRESULT coHr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    bool needUninit = SUCCEEDED(coHr);

    IMMDeviceEnumerator* enumerator = nullptr;
    if (SUCCEEDED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL,
                                   __uuidof(IMMDeviceEnumerator), reinterpret_cast<void**>(&enumerator))) && enumerator) {
        std::wstring defId;
        IMMDevice* defDev = nullptr;
        if (SUCCEEDED(enumerator->GetDefaultAudioEndpoint(eRender, eConsole, &defDev)) && defDev) {
            LPWSTR wid = nullptr;
            if (SUCCEEDED(defDev->GetId(&wid)) && wid) { defId = wid; CoTaskMemFree(wid); }
            defDev->Release();
        }

        IMMDeviceCollection* col = nullptr;
        if (SUCCEEDED(enumerator->EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE, &col)) && col) {
            UINT count = 0;
            col->GetCount(&count);
            for (UINT i = 0; i < count && i < 32; ++i) {
                IMMDevice* d = nullptr;
                if (FAILED(col->Item(i, &d)) || !d) continue;
                LPWSTR wid = nullptr;
                if (SUCCEEDED(d->GetId(&wid)) && wid) {
                    AudioOutputDevice item;
                    item.id = WideToUtf8(wid);
                    item.isDefault = (!defId.empty() && defId == wid);
                    IPropertyStore* st = nullptr;
                    if (SUCCEEDED(d->OpenPropertyStore(STGM_READ, &st)) && st) {
                        PROPVARIANT pv;
                        PropVariantInit(&pv);
                        if (SUCCEEDED(st->GetValue(kPkeyFriendlyName, &pv)) && pv.vt == VT_LPWSTR && pv.pwszVal) {
                            item.name = WideToUtf8(pv.pwszVal);
                        }
                        PropVariantClear(&pv);
                        st->Release();
                    }
                    CoTaskMemFree(wid);
                    if (!item.name.empty()) out.push_back(std::move(item));
                }
                d->Release();
            }
            col->Release();
        }
        enumerator->Release();
    }
    if (needUninit) CoUninitialize();
    return out;
}

bool SwitchAudioOutputDevice(const std::string& deviceId) {
    if (deviceId.empty() || deviceId.size() > 256) return false;
    std::wstring wid = Utf8ToWide(deviceId);
    if (wid.empty()) return false;

    HRESULT coHr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    bool needUninit = SUCCEEDED(coHr);
    bool ok = false;

    IPolicyConfig* pPolicy = nullptr;
    if (SUCCEEDED(CoCreateInstance(kClsidPolicyConfig, nullptr, CLSCTX_ALL,
                                   kIidPolicyConfig, reinterpret_cast<void**>(&pPolicy))) && pPolicy) {
        HRESULT hr1 = pPolicy->SetDefaultEndpoint(wid.c_str(), eConsole);
        pPolicy->SetDefaultEndpoint(wid.c_str(), eMultimedia);
        pPolicy->SetDefaultEndpoint(wid.c_str(), eCommunications);
        ok = SUCCEEDED(hr1);
        pPolicy->Release();
    }
    if (needUninit) CoUninitialize();
    if (ok) LogPrintf("M4: Switched Windows default audio output to %s", deviceId.c_str());
    return ok;
}

double TrimSpotifyWorkingSetMb() {
    HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snap == INVALID_HANDLE_VALUE) return 0.0;
    PROCESSENTRY32W pe{};
    pe.dwSize = sizeof(pe);
    double freedBytes = 0.0;
    if (Process32FirstW(snap, &pe)) {
        do {
            if (_wcsicmp(pe.szExeFile, L"Spotify.exe") != 0) continue;
            HANDLE h = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_SET_QUOTA, FALSE, pe.th32ProcessID);
            if (!h) continue;
            PROCESS_MEMORY_COUNTERS before{}, after{};
            if (GetProcessMemoryInfo(h, &before, sizeof(before))) {
                EmptyWorkingSet(h);
                if (GetProcessMemoryInfo(h, &after, sizeof(after)) && before.WorkingSetSize > after.WorkingSetSize) {
                    freedBytes += static_cast<double>(before.WorkingSetSize - after.WorkingSetSize);
                }
            }
            CloseHandle(h);
        } while (Process32NextW(snap, &pe));
    }
    CloseHandle(snap);
    double mb = freedBytes / (1024.0 * 1024.0);
    AcquireSRWLockExclusive(&g_sysLock);
    g_lastTrimFreedMb = mb;
    ReleaseSRWLockExclusive(&g_sysLock);
    LogPrintf("RAM trimmer freed %.1f MB across Spotify.exe processes", mb);
    return mb;
}

double GetSpotifyCacheSizeMb() {
    std::wstring root = GetSpotifyStorageDir();
    if (root.empty()) return 0.0;
    uint64_t total = 0;
    std::vector<std::wstring> stack{root};
    while (!stack.empty()) {
        std::wstring dir = std::move(stack.back());
        stack.pop_back();
        WIN32_FIND_DATAW fd{};
        HANDLE h = FindFirstFileW((dir + L"\\*").c_str(), &fd);
        if (h == INVALID_HANDLE_VALUE) continue;
        do {
            if (wcscmp(fd.cFileName, L".") == 0 || wcscmp(fd.cFileName, L"..") == 0) continue;
            if (fd.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) continue; // Prevent junction loops / traversal
            if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
                stack.push_back(dir + L"\\" + fd.cFileName);
            } else {
                total += (static_cast<uint64_t>(fd.nFileSizeHigh) << 32) | fd.nFileSizeLow;
            }
        } while (FindNextFileW(h, &fd));
        FindClose(h);
    }
    return static_cast<double>(total) / (1024.0 * 1024.0);
}

double PruneSpotifyCacheMb(double targetMaxMb) {
    if (!std::isfinite(targetMaxMb)) targetMaxMb = 512.0;
    targetMaxMb = std::max(64.0, std::min(100000.0, targetMaxMb));
    std::wstring root = GetSpotifyStorageDir();
    if (root.empty()) return 0.0;
    struct Entry { std::wstring path; uint64_t size; uint64_t mtime; };
    std::vector<Entry> files;
    uint64_t total = 0;
    std::vector<std::wstring> stack{root};
    while (!stack.empty()) {
        std::wstring dir = std::move(stack.back());
        stack.pop_back();
        WIN32_FIND_DATAW fd{};
        HANDLE h = FindFirstFileW((dir + L"\\*").c_str(), &fd);
        if (h == INVALID_HANDLE_VALUE) continue;
        do {
            if (wcscmp(fd.cFileName, L".") == 0 || wcscmp(fd.cFileName, L"..") == 0) continue;
            if (fd.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) continue;
            std::wstring full = dir + L"\\" + fd.cFileName;
            if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
                stack.push_back(std::move(full));
            } else {
                // Skip Spotify's index/database files
                if (wcsstr(fd.cFileName, L"index.dat") != nullptr || wcsstr(fd.cFileName, L".db") != nullptr) continue;
                uint64_t sz = (static_cast<uint64_t>(fd.nFileSizeHigh) << 32) | fd.nFileSizeLow;
                uint64_t mt = (static_cast<uint64_t>(fd.ftLastWriteTime.dwHighDateTime) << 32) | fd.ftLastWriteTime.dwLowDateTime;
                total += sz;
                files.push_back({std::move(full), sz, mt});
            }
        } while (FindNextFileW(h, &fd));
        FindClose(h);
    }
    uint64_t cap = static_cast<uint64_t>(targetMaxMb * 1024.0 * 1024.0);
    if (total <= cap) return 0.0;
    std::sort(files.begin(), files.end(), [](const Entry& a, const Entry& b) { return a.mtime < b.mtime; });
    uint64_t removed = 0;
    for (const auto& e : files) {
        if (total - removed <= cap) break;
        if (DeleteFileW(e.path.c_str())) removed += e.size;
    }
    double newMb = static_cast<double>(total - removed) / (1024.0 * 1024.0);
    AcquireSRWLockExclusive(&g_sysLock);
    g_cacheSizeMb = newMb;
    ReleaseSRWLockExclusive(&g_sysLock);
    return static_cast<double>(removed) / (1024.0 * 1024.0);
}

bool AppendPlayLogLine(const std::string& jsonEntry) {
    if (jsonEntry.size() < 4 || jsonEntry.size() > 2048) return false;
    // Strip control newlines so 1 entry == 1 JSONL object line
    std::string line;
    line.reserve(jsonEntry.size() + 1);
    for (char c : jsonEntry) {
        if (c == '\r' || c == '\n') continue;
        line.push_back(c);
    }
    if (line.size() < 4 || line.front() != '{' || line.back() != '}') return false;
    line.push_back('\n');

    std::wstring path = GetConfigDirectory() + L"\\playlog.jsonl";
    HANDLE h = CreateFileW(path.c_str(), FILE_APPEND_DATA, FILE_SHARE_READ, nullptr, OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return false;
    DWORD wr = 0;
    BOOL ok = WriteFile(h, line.data(), static_cast<DWORD>(line.size()), &wr, nullptr);
    CloseHandle(h);
    return ok != FALSE;
}

std::string ReadPlayLogJsonArray(size_t maxEntries) {
    std::wstring path = GetConfigDirectory() + L"\\playlog.jsonl";
    HANDLE h = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return "[]";
    LARGE_INTEGER fsz{};
    if (!GetFileSizeEx(h, &fsz) || fsz.QuadPart <= 0) { CloseHandle(h); return "[]"; }
    const int64_t maxBytes = 512 * 1024;
    if (fsz.QuadPart > maxBytes) {
        LARGE_INTEGER sp{}; sp.QuadPart = fsz.QuadPart - maxBytes;
        SetFilePointerEx(h, sp, nullptr, FILE_BEGIN);
    }
    size_t toRead = static_cast<size_t>(std::min<int64_t>(fsz.QuadPart, maxBytes));
    std::string buf(toRead, '\0');
    DWORD rd = 0;
    if (!ReadFile(h, buf.data(), static_cast<DWORD>(toRead), &rd, nullptr)) { CloseHandle(h); return "[]"; }
    CloseHandle(h);
    buf.resize(rd);

    std::vector<std::string> lines;
    size_t pos = 0;
    if (fsz.QuadPart > maxBytes) {
        size_t nl = buf.find('\n');
        pos = (nl == std::string::npos) ? buf.size() : (nl + 1);
    }
    while (pos < buf.size()) {
        size_t nl = buf.find('\n', pos);
        std::string line = (nl == std::string::npos) ? buf.substr(pos) : buf.substr(pos, nl - pos);
        while (!line.empty() && (line.back() == '\r' || line.back() == ' ')) line.pop_back();
        if (line.size() > 2 && line.front() == '{' && line.back() == '}') lines.push_back(std::move(line));
        if (nl == std::string::npos) break;
        pos = nl + 1;
    }
    size_t start = (lines.size() > maxEntries) ? (lines.size() - maxEntries) : 0;
    std::ostringstream os;
    os.imbue(std::locale::classic());
    os << "[";
    for (size_t i = start; i < lines.size(); ++i) {
        if (i > start) os << ",";
        os << lines[i];
    }
    os << "]";
    return os.str();
}

std::string BuildObsJsonStatus() {
    AcquireSRWLockShared(&g_sysLock);
    TrackMetadata m = g_trackMeta;
    ReleaseSRWLockShared(&g_sysLock);
    double safePos = std::isfinite(m.positionSec) ? m.positionSec : 0.0;
    double safeDur = std::isfinite(m.durationSec) ? m.durationSec : 0.0;
    std::ostringstream os;
    os.imbue(std::locale::classic());
    os << "{"
       << "\"title\":\"" << JsonEsc(m.title) << "\","
       << "\"artist\":\"" << JsonEsc(m.artist) << "\","
       << "\"album\":\"" << JsonEsc(m.album) << "\","
       << "\"cover\":\"" << JsonEsc(m.cover) << "\","
       << "\"lyric\":\"" << JsonEsc(m.lyric) << "\","
       << "\"qualityBadge\":\"" << JsonEsc(m.qualityBadge) << "\","
       << "\"dspBadge\":\"" << JsonEsc(m.dspBadge) << "\","
       << "\"isPlaying\":" << (m.isPlaying ? "true" : "false") << ","
       << "\"positionSec\":" << safePos << ","
       << "\"durationSec\":" << safeDur
       << "}";
    return os.str();
}

std::string BuildObsWidgetHtml() {
    // XSS-safe DOM construction (zero innerHTML with untrusted badge/track strings!)
    return R"HTML(<!doctype html><html><head><meta charset="utf-8"><title>Taurus OBS Widget</title>
<style>
*{box-sizing:border-box;margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
body{background:transparent;overflow:hidden;padding:12px}
.card{display:flex;align-items:center;gap:14px;width:440px;padding:12px 16px;border-radius:18px;
background:rgba(16,18,24,0.86);border:1px solid rgba(255,255,255,0.14);color:#fff;box-shadow:0 12px 32px rgba(0,0,0,0.45)}
img{width:64px;height:64px;border-radius:12px;object-fit:cover;background:#1f2430;flex-shrink:0}
.info{min-width:0;flex:1}
.t{font-size:17px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.a{font-size:13px;color:rgba(255,255,255,0.72);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.l{font-size:11.5px;color:#93c5fd;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-height:15px}
.badges{display:flex;gap:6px;margin-top:5px}
.b{font-size:10px;font-weight:800;padding:2px 7px;border-radius:6px;background:rgba(30,215,96,0.2);color:#86efac}
.b.ll{background:linear-gradient(135deg,#1ed760,#38bdf8);color:#04120a}
.bar{height:4px;border-radius:99px;background:rgba(255,255,255,0.15);margin-top:7px;overflow:hidden}
.fill{height:100%;background:#1ed760;width:0%;transition:width .5s linear}
</style></head><body>
<div class="card"><img id="cov" src="" alt=""><div class="info">
<div class="t" id="ti">Spotify</div><div class="a" id="ar">Taurus Audio Suite</div>
<div class="l" id="ly"></div><div class="badges" id="bg"></div>
<div class="bar"><div class="fill" id="fl"></div></div>
</div></div>
<script>
async function tick(){try{const r=await fetch('/obs/data');const d=await r.json();
document.getElementById('ti').textContent=d.title||'Spotify';
document.getElementById('ar').textContent=d.artist||'Taurus Audio Suite';
document.getElementById('ly').textContent=d.lyric||'';
if(d.cover&&/^https:\/\//i.test(d.cover))document.getElementById('cov').src=d.cover;
const bg=document.getElementById('bg');bg.textContent='';
if(d.qualityBadge){const s=document.createElement('span');s.className='b ll';s.textContent=d.qualityBadge;bg.appendChild(s);}
if(d.dspBadge){const s=document.createElement('span');s.className='b';s.textContent=d.dspBadge;bg.appendChild(s);}
const p=d.durationSec>0?Math.max(0,Math.min(100,(d.positionSec/d.durationSec)*100)):0;
document.getElementById('fl').style.width=p+'%';
}catch{}}setInterval(tick,900);tick();
</script></body></html>)HTML";
}

SystemTelemetry ReadSystemTelemetry() {
    SystemTelemetry t;
    AcquireSRWLockShared(&g_sysLock);
    t.audioDeviceName = g_deviceName;
    t.audioDeviceId = g_deviceId;
    t.duckingActive = g_duckingNow;
    t.discordConnected = g_discordConnected;
    t.gamingFullscreenActive = g_gamingFullscreen;
    t.cacheSizeMb = g_cacheSizeMb;
    t.lastTrimFreedMb = g_lastTrimFreedMb;
    t.recordFile = g_recFileName;
    t.lastSampleFile = g_lastSampleFile;
    ReleaseSRWLockShared(&g_sysLock);
    t.safeModeActive = g_safeMode.load(std::memory_order_acquire);
    t.recording = g_recActive.load(std::memory_order_acquire);
    t.recordPostDsp = g_recPostDsp.load(std::memory_order_relaxed);
    uint32_t sr = g_recRate.load(std::memory_order_relaxed);
    t.recordSec = (sr > 0) ? (static_cast<double>(g_recWrittenFrames.load(std::memory_order_relaxed)) / sr) : 0.0;
    return t;
}

void PushNativeHudCommand(const std::string& action) {
    PushWebJamCommand("{\"action\":\"" + JsonEsc(action) + "\"}");
}

} // namespace taurus
