#include "system_features.h"
#include "audio_dsp.h"
#include "control_server.h"
#include "log_util.h"
#include "lossless_engine.h"
#include "reverb_dsp.h"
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
#include <shellapi.h>
#include <shobjidl.h>
#include <tlhelp32.h>
#include <winhttp.h>
#include <winternl.h>

#include <algorithm>
namespace Gdiplus { using std::min; using std::max; }
#include <gdiplus.h>

#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <ctime>
#include <cwctype>
#include <locale>
#include <memory>
#include <mutex>
#include <sstream>
#include <string>
#include <vector>

namespace taurus {

namespace {

const PROPERTYKEY kPkeyFriendlyName = {
    {0xa45c254e, 0xdf1c, 0x4efd, {0x80, 0x20, 0x67, 0xd1, 0x46, 0xa8, 0x50, 0xe0}}, 14
};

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
using FnNtQueryInformationProcess = NTSTATUS(NTAPI*)(HANDLE, ULONG, PVOID, ULONG, PULONG);
using FnSetProcessInformation = BOOL(WINAPI*)(HANDLE, PROCESS_INFORMATION_CLASS, LPVOID, DWORD);

#ifndef PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION
#define PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION 0x4
#endif

AtomicAudioConfig* g_sysCfg = nullptr;
std::atomic<bool> g_sysStop{false};
std::atomic<bool> g_safeMode{false};
HANDLE g_sysThread = nullptr;
HANDLE g_hudThread = nullptr;
HANDLE g_sysWakeEvent = nullptr;
std::atomic<HWND> g_hudHwnd{nullptr};

SRWLOCK g_sysLock = SRWLOCK_INIT;
std::mutex g_recCtrlLock;
TrackMetadata g_trackMeta;
std::string g_deviceName;
std::string g_deviceId;
bool g_duckingNow = false;
bool g_gamingFullscreen = false;
double g_cacheSizeMb = 0.0;
double g_lastTrimFreedMb = 0.0;
std::string g_lastSampleFile;
std::atomic<uint64_t> g_trackRev{0};
std::atomic<uint64_t> g_osdExpireTick{0};
std::atomic<bool> g_obsDirty{false};
std::string g_osdFlashText;
std::vector<uint8_t> g_coverBytes;
std::string g_coverUrlLoaded;
std::string g_coverFailedUrl;
uint64_t g_coverFailTick = 0;
std::atomic<uint64_t> g_coverRev{0};
std::vector<uint8_t> g_hudStripBytes;
std::string g_hudStripUrlLoaded;
std::atomic<uint64_t> g_hudStripRev{0};
uint8_t g_coverAccent[3] = {30, 215, 96};

// Wallpaper restore state
std::wstring g_origWallpaperPath;
bool g_wallpaperApplied = false;
uint64_t g_wallpaperCoverRev = 0;

// --- Lazy-allocated Lock-Free 24-bit WAV Recorder (0 B idle / 0 B in subprocesses!) ---
constexpr uint32_t kRecRingFrames = 1u << 18; // ~5.4s @ 48 kHz = 2 MB only while recording
constexpr uint32_t kRecRingMask = kRecRingFrames - 1;
std::unique_ptr<float[]> g_recLOwn;
std::unique_ptr<float[]> g_recROwn;
std::atomic<float*> g_recLPtr{nullptr};
std::atomic<float*> g_recRPtr{nullptr};
std::atomic<int> g_recAudioInFlight{0};
std::atomic<uint64_t> g_recWrite{0};
std::atomic<uint64_t> g_recRead{0};
std::atomic<bool> g_recActive{false};
std::atomic<bool> g_recPostDsp{true};
std::atomic<uint32_t> g_recRate{44100};
std::atomic<uint64_t> g_recWrittenFrames{0};
HANDLE g_recThread = nullptr;
std::wstring g_recFullPath;
std::string g_recFileName;

// --- Lazy-allocated Rolling Micro-Sampler Ring (4 MB heap only when audio plays, 0 B in subprocesses!) ---
constexpr uint32_t kSampRingFrames = 1u << 19; // 524,288 frames (~10.9s @ 48 kHz, covers 4-8 bars)
constexpr uint32_t kSampRingMask = kSampRingFrames - 1;
std::mutex g_sampAllocLock;
std::unique_ptr<float[]> g_sampLOwn;
std::unique_ptr<float[]> g_sampROwn;
std::atomic<float*> g_sampLPtr{nullptr};
std::atomic<float*> g_sampRPtr{nullptr};
std::atomic<int> g_sampAudioInFlight{0};
std::atomic<uint64_t> g_sampWrite{0};
std::atomic<uint32_t> g_sampRate{48000};
std::atomic<uint64_t> g_sampLastTapTick{0};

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

bool ContainsCaseInsensitiveW(const wchar_t* hay, const wchar_t* needle) {
    if (!hay || !needle || !*needle) return false;
    size_t nlen = wcslen(needle);
    for (const wchar_t* p = hay; *p; ++p) {
        size_t i = 0;
        while (i < nlen && p[i] && std::towlower(p[i]) == std::towlower(needle[i])) ++i;
        if (i == nlen) return true;
    }
    return false;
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

DWORD WINAPI RecorderWriterProc(LPVOID) {
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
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
        const float* rL = g_recLPtr.load(std::memory_order_acquire);
        const float* rR = g_recRPtr.load(std::memory_order_acquire);
        uint64_t rd = g_recRead.load(std::memory_order_relaxed);
        uint64_t wt = g_recWrite.load(std::memory_order_acquire);
        if (!rL || !rR || wt <= rd) {
            if (!g_recActive.load(std::memory_order_acquire)) break;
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
            float fl = std::max(-0.9999f, std::min(0.9999f, rL[idx]));
            float fr = std::max(-0.9999f, std::min(0.9999f, rR[idx]));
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

// --- Cached Main Spotify HWND Finder (eliminates 16x/sec full-desktop EnumWindows sweeps!) ---
struct FindSpotifyHwndCtx {
    DWORD pid = 0;
    HWND found = nullptr;
};
BOOL CALLBACK EnumSpotifyWindowsProc(HWND hwnd, LPARAM lp) {
    auto* ctx = reinterpret_cast<FindSpotifyHwndCtx*>(lp);
    DWORD wpid = 0;
    GetWindowThreadProcessId(hwnd, &wpid);
    if (wpid != ctx->pid) return TRUE;
    if (GetWindow(hwnd, GW_OWNER) != nullptr) return TRUE;
    wchar_t cls[64]{};
    GetClassNameW(hwnd, cls, 64);
    if (wcscmp(cls, L"TaurusMiniHudClass") == 0) return TRUE;
    if (wcscmp(cls, L"Chrome_WidgetWin_0") != 0 && wcscmp(cls, L"Chrome_WidgetWin_1") != 0 && !IsWindowVisible(hwnd)) {
        return TRUE;
    }
    RECT rc{};
    if (GetWindowRect(hwnd, &rc) && (rc.right - rc.left) >= 320 && (rc.bottom - rc.top) >= 240) {
        ctx->found = hwnd;
        return FALSE;
    }
    if (IsIconic(hwnd) && (wcscmp(cls, L"Chrome_WidgetWin_0") == 0 || wcscmp(cls, L"Chrome_WidgetWin_1") == 0)) {
        ctx->found = hwnd;
        return FALSE;
    }
    return TRUE;
}

std::atomic<HWND> g_cachedSpotifyHwnd{nullptr};
std::atomic<uint64_t> g_cachedSpotifyHwndTick{0};

HWND FindMainSpotifyHwndCached() {
    HWND h = g_cachedSpotifyHwnd.load(std::memory_order_acquire);
    uint64_t now = GetTickCount64();
    uint64_t last = g_cachedSpotifyHwndTick.load(std::memory_order_relaxed);
    if (h && IsWindow(h) && (now - last) < 5000) {
        return h;
    }
    FindSpotifyHwndCtx ctx{GetCurrentProcessId(), nullptr};
    EnumWindows(EnumSpotifyWindowsProc, reinterpret_cast<LPARAM>(&ctx));
    g_cachedSpotifyHwnd.store(ctx.found, std::memory_order_release);
    g_cachedSpotifyHwndTick.store(now, std::memory_order_relaxed);
    return ctx.found;
}

// Accurate Fullscreen Game/App Detection (no false positives on normal maximized windows!)
bool DetectForegroundFullscreenApp() {
    QUERY_USER_NOTIFICATION_STATE quns = QUNS_ACCEPTS_NOTIFICATIONS;
    if (SUCCEEDED(SHQueryUserNotificationState(&quns))) {
        if (quns == QUNS_RUNNING_D3D_FULL_SCREEN) return true;
    }
    HWND fg = GetForegroundWindow();
    if (!fg || fg == GetDesktopWindow() || fg == GetShellWindow()) return false;
    DWORD fgPid = 0;
    GetWindowThreadProcessId(fg, &fgPid);
    if (fgPid == GetCurrentProcessId()) return false;
    // Ignore normal titled/maximized windows (only borderless fullscreen games/apps lack WS_CAPTION)
    LONG style = GetWindowLongW(fg, GWL_STYLE);
    if ((style & WS_CAPTION) == WS_CAPTION) return false;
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

// --- Spotify Process-Tree Classification & Win10/11 EcoQoS Optimizer ---
enum class SpotifyProcRole { Other, MainOrAudio, RendererOrGpu, UtilityNonAudio };

SpotifyProcRole ClassifySpotifyProcess(DWORD pid, DWORD myPid, HANDLE hProc) {
    if (pid == myPid) return SpotifyProcRole::MainOrAudio;
    static FnNtQueryInformationProcess pNtQip = reinterpret_cast<FnNtQueryInformationProcess>(
        GetProcAddress(GetModuleHandleW(L"ntdll.dll"), "NtQueryInformationProcess"));
    if (!pNtQip || !hProc) return SpotifyProcRole::Other;

    // ProcessCommandLineInformation = 60 (Win8.1+)
    ULONG len = 0;
    std::vector<uint8_t> buf(2048);
    NTSTATUS st = pNtQip(hProc, 60, buf.data(), static_cast<ULONG>(buf.size()), &len);
    if (st == static_cast<NTSTATUS>(0xC0000004L) || st == static_cast<NTSTATUS>(0xC0000023L)) {
        if (len > 0 && len < 65536) {
            buf.resize(len);
            st = pNtQip(hProc, 60, buf.data(), len, &len);
        }
    }
    if (st != 0) return SpotifyProcRole::Other;
    const auto* us = reinterpret_cast<const UNICODE_STRING*>(buf.data());
    if (!us->Buffer || us->Length == 0) return SpotifyProcRole::MainOrAudio;
    std::wstring cmd(us->Buffer, us->Length / sizeof(wchar_t));
    if (cmd.find(L"audio.mojom.AudioService") != std::wstring::npos) return SpotifyProcRole::MainOrAudio;
    if (cmd.find(L"--type=renderer") != std::wstring::npos || cmd.find(L"--type=gpu-process") != std::wstring::npos) {
        return SpotifyProcRole::RendererOrGpu;
    }
    if (cmd.find(L"--type=") != std::wstring::npos) return SpotifyProcRole::UtilityNonAudio;
    return SpotifyProcRole::MainOrAudio;
}

// Applies Win10/11 EcoQoS (Efficiency Mode) + BELOW_NORMAL priority to Spotify's renderer/GPU children
// while minimized/hidden/gaming, NEVER touching main or AudioService (zero audio glitches!).
void SetSpotifyBackgroundEcoQos(bool enable) {
    static bool s_ecoActive = false;
    if (enable == s_ecoActive) return;

    static FnSetProcessInformation pSetProcInfo = reinterpret_cast<FnSetProcessInformation>(
        GetProcAddress(GetModuleHandleW(L"kernel32.dll"), "SetProcessInformation"));

    HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snap == INVALID_HANDLE_VALUE) return;
    DWORD myPid = GetCurrentProcessId();
    PROCESSENTRY32W pe{};
    pe.dwSize = sizeof(pe);
    int affected = 0;
    if (Process32FirstW(snap, &pe)) {
        do {
            if (_wcsicmp(pe.szExeFile, L"Spotify.exe") != 0) continue;
            if (pe.th32ProcessID == myPid || pe.th32ParentProcessID != myPid) continue;
            HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_INFORMATION, FALSE, pe.th32ProcessID);
            if (!h) continue;
            SpotifyProcRole role = ClassifySpotifyProcess(pe.th32ProcessID, myPid, h);
            if (role == SpotifyProcRole::RendererOrGpu || role == SpotifyProcRole::UtilityNonAudio) {
                if (pSetProcInfo) {
                    PROCESS_POWER_THROTTLING_STATE pts{};
                    pts.Version = PROCESS_POWER_THROTTLING_CURRENT_VERSION;
                    pts.ControlMask = PROCESS_POWER_THROTTLING_EXECUTION_SPEED | PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION;
                    pts.StateMask = enable ? pts.ControlMask : 0;
                    pSetProcInfo(h, ProcessPowerThrottling, &pts, sizeof(pts));
                }
                SetPriorityClass(h, enable ? BELOW_NORMAL_PRIORITY_CLASS : NORMAL_PRIORITY_CLASS);
                ++affected;
            }
            CloseHandle(h);
        } while (Process32NextW(snap, &pe));
    }
    CloseHandle(snap);
    s_ecoActive = enable;
    if (affected > 0) {
        LogPrintf("Spotify Background EcoQoS %s (%d renderer/GPU child procs)", enable ? "ENGAGED" : "RESTORED", affected);
    }
}

double TrimSpotifyWorkingSetImpl(bool manualTrigger) {
    HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snap == INVALID_HANDLE_VALUE) return 0.0;
    DWORD myPid = GetCurrentProcessId();
    bool playingNow = false;
    {
        AcquireSRWLockShared(&g_sysLock);
        playingNow = g_trackMeta.isPlaying;
        ReleaseSRWLockShared(&g_sysLock);
    }

    PROCESSENTRY32W pe{};
    pe.dwSize = sizeof(pe);
    double freedBytes = 0.0;
    if (Process32FirstW(snap, &pe)) {
        do {
            if (_wcsicmp(pe.szExeFile, L"Spotify.exe") != 0) continue;
            // Scope strictly to our own Spotify process tree!
            if (pe.th32ProcessID != myPid && pe.th32ParentProcessID != myPid) continue;
            HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_QUOTA, FALSE, pe.th32ProcessID);
            if (!h) continue;
            SpotifyProcRole role = ClassifySpotifyProcess(pe.th32ProcessID, myPid, h);
            // NEVER hard-trim the active WASAPI audio process while playing (prevents audio crackles/dropouts!)
            if (role == SpotifyProcRole::MainOrAudio && playingNow) {
                CloseHandle(h);
                continue;
            }
            PROCESS_MEMORY_COUNTERS before{}, after{};
            if (GetProcessMemoryInfo(h, &before, sizeof(before))) {
                // On auto-trim, only trim processes using > 96 MB so we don't churn tiny processes
                if (manualTrigger || before.WorkingSetSize > 96ULL * 1024ULL * 1024ULL) {
                    SetProcessWorkingSetSizeEx(h, static_cast<SIZE_T>(-1), static_cast<SIZE_T>(-1), 0);
                    if (GetProcessMemoryInfo(h, &after, sizeof(after)) && before.WorkingSetSize > after.WorkingSetSize) {
                        freedBytes += static_cast<double>(before.WorkingSetSize - after.WorkingSetSize);
                    }
                }
            }
            CloseHandle(h);
        } while (Process32NextW(snap, &pe));
    }
    CloseHandle(snap);
    double mb = freedBytes / (1024.0 * 1024.0);
    if (mb > 0.1 || manualTrigger) {
        AcquireSRWLockExclusive(&g_sysLock);
        g_lastTrimFreedMb = mb;
        ReleaseSRWLockExclusive(&g_sysLock);
        LogPrintf("Smart RAM trimmer freed %.1f MB across Spotify renderer/GPU procs (manual=%d)", mb, manualTrigger ? 1 : 0);
    }
    return mb;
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

    std::string devName;
    IPropertyStore* store = nullptr;
    if (SUCCEEDED(dev->OpenPropertyStore(STGM_READ, &store)) && store) {
        PROPVARIANT pv;
        PropVariantInit(&pv);
        if (SUCCEEDED(store->GetValue(kPkeyFriendlyName, &pv)) && pv.vt == VT_LPWSTR && pv.pwszVal) {
            devName = WideToUtf8(pv.pwszVal);
        }
        PropVariantClear(&pv);
        store->Release();
    }
    if (!devId.empty() || !devName.empty()) {
        AcquireSRWLockExclusive(&g_sysLock);
        if (!devId.empty()) g_deviceId = std::move(devId);
        if (!devName.empty()) g_deviceName = std::move(devName);
        ReleaseSRWLockExclusive(&g_sysLock);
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
                                        if (_wcsicmp(base, L"Spotify.exe") == 0 || _wcsicmp(base, L"Mystify.exe") == 0) isSpotify = true;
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

// --- Global Windows Hotkeys & Cached Native GDI+ Mini-HUD ---
constexpr int kHkReverb    = 9001;
constexpr int kHkKaraoke   = 9002;
constexpr int kHkLossless  = 9003;
constexpr int kHkSpatial   = 9004;
constexpr int kHkMaster    = 9005;
constexpr int kHkAmbient   = 9006;
constexpr int kHkMiniHud   = 9007;
constexpr int kHkRecord    = 9008;
constexpr int kHkPreset    = 9009;
constexpr int kHkBookmark  = 9010;
constexpr int kHkNightMode = 9011;
constexpr int kHudW = 420;
constexpr int kHudH = 76;

// Cached HUD GDI/GDI+ resources (eliminates 12x/sec kernel DIB + Font creation churn!)
struct HudRenderCache {
    HDC memDc = nullptr;
    HBITMAP dib = nullptr;
    HGDIOBJ oldBmp = nullptr;
    Gdiplus::FontFamily* fam = nullptr;
    Gdiplus::Font* fTitle = nullptr;
    Gdiplus::Font* fSub = nullptr;
    Gdiplus::Font* fBadge = nullptr;

    void Init() {
        HDC scrDc = GetDC(nullptr);
        if (scrDc) {
            memDc = CreateCompatibleDC(scrDc);
            BITMAPINFO bmi{};
            bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
            bmi.bmiHeader.biWidth = kHudW;
            bmi.bmiHeader.biHeight = -kHudH;
            bmi.bmiHeader.biPlanes = 1;
            bmi.bmiHeader.biBitCount = 32;
            bmi.bmiHeader.biCompression = BI_RGB;
            void* bits = nullptr;
            dib = memDc ? CreateDIBSection(scrDc, &bmi, DIB_RGB_COLORS, &bits, nullptr, 0) : nullptr;
            if (memDc && dib) oldBmp = SelectObject(memDc, dib);
            ReleaseDC(nullptr, scrDc);
        }
        fam = new Gdiplus::FontFamily(L"Segoe UI");
        fTitle = new Gdiplus::Font(fam, 13.0f, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);
        fSub   = new Gdiplus::Font(fam, 11.2f, Gdiplus::FontStyleRegular, Gdiplus::UnitPixel);
        fBadge = new Gdiplus::Font(fam, 9.2f, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);
    }

    void Destroy() {
        delete fBadge; fBadge = nullptr;
        delete fSub; fSub = nullptr;
        delete fTitle; fTitle = nullptr;
        delete fam; fam = nullptr;
        if (memDc && oldBmp) { SelectObject(memDc, oldBmp); oldBmp = nullptr; }
        if (dib) { DeleteObject(dib); dib = nullptr; }
        if (memDc) { DeleteDC(memDc); memDc = nullptr; }
    }
};

HudRenderCache g_hudCache;
bool g_hudTimerArmed = false;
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
               (path.rfind(L"/artwork/", 0) == 0) && (path.find(L"..") == std::wstring::npos);
    }
    if (scheme == INTERNET_SCHEME_HTTPS) {
        return endsWithI(host, L".scdn.co") || endsWithI(host, L".mzstatic.com") ||
               endsWithI(host, L".deezer.com") || endsWithI(host, L".dzcdn.net") ||
               endsWithI(host, L".spotifycdn.com");
    }
    return false;
}

bool DownloadUrlBytes(HINTERNET hSess, const std::string& url, std::vector<uint8_t>& out) {
    out.clear();
    if (!hSess || url.empty() || url.size() > 2048) return false;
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

    HINTERNET hConn = WinHttpConnect(hSess, host.c_str(), uc.nPort, 0);
    HINTERNET hReq = hConn ? WinHttpOpenRequest(hConn, L"GET", path.c_str(), nullptr, WINHTTP_NO_REFERER,
                                                WINHTTP_DEFAULT_ACCEPT_TYPES,
                                                (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0) : nullptr;
    bool ok = false;
    constexpr size_t kMaxBytes = 4 * 1024 * 1024;
    if (hReq && WinHttpSendRequest(hReq, WINHTTP_NO_ADDITIONAL_HEADERS, 0, nullptr, 0, 0, 0) &&
        WinHttpReceiveResponse(hReq, nullptr)) {
        DWORD status = 0, stSz = sizeof(status);
        WinHttpQueryHeaders(hReq, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                            WINHTTP_HEADER_NAME_BY_INDEX, &status, &stSz, WINHTTP_NO_HEADER_INDEX);
        DWORD avail = 0;
        bool truncated = false;
        if (status >= 200 && status < 300) {
            while (!g_sysStop.load(std::memory_order_acquire) &&
                   WinHttpQueryDataAvailable(hReq, &avail) && avail > 0) {
                if (out.size() + avail > kMaxBytes) { truncated = true; break; }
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
            ok = !truncated && !out.empty();
            if (truncated) out.clear();
        }
    }
    if (hReq) WinHttpCloseHandle(hReq);
    if (hConn) WinHttpCloseHandle(hConn);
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

void PersistOrigWallpaperPath(const std::wstring& path) {
    if (path.empty() || ContainsCaseInsensitiveW(path.c_str(), L"TaurusReverb\\wallpaper.bmp")) return;
    std::wstring meta = GetConfigDirectory() + L"\\orig_wallpaper.txt";
    std::string u8 = WideToUtf8(path);
    HANDLE h = CreateFileW(meta.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h != INVALID_HANDLE_VALUE) {
        DWORD wr = 0;
        WriteFile(h, u8.data(), static_cast<DWORD>(u8.size()), &wr, nullptr);
        CloseHandle(h);
    }
}

std::wstring LoadPersistedOrigWallpaperPath() {
    std::wstring meta = GetConfigDirectory() + L"\\orig_wallpaper.txt";
    HANDLE h = CreateFileW(meta.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return {};
    char buf[1024]{};
    DWORD rd = 0;
    bool ok = ReadFile(h, buf, sizeof(buf) - 1, &rd, nullptr) && rd > 0;
    CloseHandle(h);
    if (!ok) return {};
    std::wstring p = Utf8ToWide(std::string(buf, rd));
    if (ContainsCaseInsensitiveW(p.c_str(), L"TaurusReverb\\wallpaper.bmp")) return {};
    return p;
}

void ApplyAlbumWallpaper(Gdiplus::Bitmap* srcBmp) {
    if (!srcBmp || srcBmp->GetWidth() == 0) return;
    if (!g_wallpaperApplied) {
        wchar_t orig[MAX_PATH]{};
        if (SystemParametersInfoW(SPI_GETDESKWALLPAPER, MAX_PATH, orig, 0) &&
            orig[0] != L'\0' && !ContainsCaseInsensitiveW(orig, L"TaurusReverb\\wallpaper.bmp")) {
            g_origWallpaperPath = orig;
            PersistOrigWallpaperPath(g_origWallpaperPath);
        } else if (g_origWallpaperPath.empty()) {
            g_origWallpaperPath = LoadPersistedOrigWallpaperPath();
        }
    }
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
        int card = 340;
        int cx = (1280 - card) / 2, cy = (720 - card) / 2;
        Gdiplus::SolidBrush sh(Gdiplus::Color(120, 0, 0, 0));
        gw.FillRectangle(&sh, cx + 8, cy + 12, card, card);
        gw.DrawImage(srcBmp, cx, cy, card, card);
    }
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

void ApplyWin11WindowEffects(const TaurusAudioConfig& cfg) {
    static HMODULE hDwm = LoadLibraryW(L"dwmapi.dll");
    static FnDwmSetWindowAttribute pDwmSet = hDwm ? reinterpret_cast<FnDwmSetWindowAttribute>(GetProcAddress(hDwm, "DwmSetWindowAttribute")) : nullptr;
    if (!pDwmSet) return;

    static HWND lastHwnd = nullptr;
    static int lastBackdrop = -1;
    static DWORD lastBorder = 0xFFFFFFFFu;
    HWND spHwnd = FindMainSpotifyHwndCached();
    if (!spHwnd || IsIconic(spHwnd) || !IsWindowVisible(spHwnd)) return;

    bool hwndChanged = (spHwnd != lastHwnd);
    int wantBackdrop = cfg.windowBackdropMode;
    if (hwndChanged || wantBackdrop != lastBackdrop) {
        DWORD val = (wantBackdrop == 1) ? 2u : (wantBackdrop == 2) ? 3u : (wantBackdrop == 3) ? 4u : 1u;
        pDwmSet(spHwnd, 38, &val, sizeof(val));
        lastBackdrop = wantBackdrop;
    }
    DWORD wantBorder = cfg.windowAccentBorder
        ? static_cast<DWORD>(RGB(g_coverAccent[0], g_coverAccent[1], g_coverAccent[2]))
        : 0xFFFFFFFFu;
    if (hwndChanged || wantBorder != lastBorder) {
        pDwmSet(spHwnd, 34, &wantBorder, sizeof(wantBorder));
        lastBorder = wantBorder;
    }
    lastHwnd = spHwnd;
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
    if (!g_hudCache.memDc || !g_hudCache.dib || !g_hudCache.fTitle) return;

    HDC scrDc = GetDC(nullptr);
    if (!scrDc) return;

    {
        Gdiplus::Graphics g(g_hudCache.memDc);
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

        Gdiplus::GraphicsPath shPath;
        AddRoundedRectPath(shPath, 3.0f, 3.0f, kHudW - 6.0f, kHudH - 6.0f, 20.0f);
        Gdiplus::SolidBrush shBr(Gdiplus::Color(95, 0, 0, 0));
        g.FillPath(&shBr, &shPath);

        Gdiplus::GraphicsPath cardPath;
        AddRoundedRectPath(cardPath, 2.0f, 2.0f, kHudW - 4.0f, kHudH - 6.0f, 19.0f);
        Gdiplus::LinearGradientBrush bgBr(
            Gdiplus::PointF(0, 0), Gdiplus::PointF(static_cast<float>(kHudW), static_cast<float>(kHudH)),
            Gdiplus::Color(240, static_cast<BYTE>(18 + ar / 7), static_cast<BYTE>(20 + ag / 7), static_cast<BYTE>(26 + ab / 7)),
            Gdiplus::Color(244, 13, 15, 20));
        g.FillPath(&bgBr, &cardPath);

        // Live 16-bar FFT mini-visualizer (needChroma=false -> skips 4096-pt chromagram!)
        if (m.isPlaying) {
            SpectrumSnapshot sp = ComputeLiveSpectrum(false);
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

        Gdiplus::Pen rimPen(Gdiplus::Color(95,
                            static_cast<BYTE>(std::min(255, 110 + ar / 2)),
                            static_cast<BYTE>(std::min(255, 110 + ag / 2)),
                            static_cast<BYTE>(std::min(255, 120 + ab / 2))), 1.15f);
        g.DrawPath(&rimPen, &cardPath);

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

        Gdiplus::StringFormat sf;
        sf.SetTrimming(Gdiplus::StringTrimmingEllipsisCharacter);
        sf.SetFormatFlags(Gdiplus::StringFormatFlagsNoWrap);

        Gdiplus::SolidBrush wBr(Gdiplus::Color(252, 248, 250, 255));
        Gdiplus::SolidBrush subBr(Gdiplus::Color(210, 185, 194, 210));
        std::wstring wTitle = Utf8ToWide(showFlash ? flash : (m.title.empty() ? "Taurus Audio Suite" : m.title));
        g.DrawString(wTitle.c_str(), -1, g_hudCache.fTitle, Gdiplus::RectF(74.0f, 11.0f, 224.0f, 20.0f), &sf, &wBr);

        std::wstring wArtist = Utf8ToWide(m.artist.empty() ? "Spotify Desktop" : m.artist);
        float artistW = m.qualityBadge.empty() ? 224.0f : 142.0f;
        g.DrawString(wArtist.c_str(), -1, g_hudCache.fSub, Gdiplus::RectF(74.0f, 30.0f, artistW, 17.0f), &sf, &subBr);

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
            g.DrawString(wb.c_str(), -1, g_hudCache.fBadge, Gdiplus::RectF(218.0f, 30.0f, 80.0f, 16.0f), &csf, &dkBr);
        }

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
    UpdateLayeredWindow(hwnd, scrDc, nullptr, &sz, g_hudCache.memDc, &ptSrc, 0, &bf, ULW_ALPHA);
    ReleaseDC(nullptr, scrDc);
}

void SyncHudTimer(HWND hwnd, bool needAnim) {
    if (needAnim && !g_hudTimerArmed) {
        SetTimer(hwnd, 1, 83, nullptr);
        g_hudTimerArmed = true;
    } else if (!needAnim && g_hudTimerArmed) {
        KillTimer(hwnd, 1);
        g_hudTimerArmed = false;
    }
}

LRESULT CALLBACK HudWndProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
    if (msg == WM_ENDSESSION || msg == WM_QUERYENDSESSION) {
        RestoreOriginalWallpaper();
        return TRUE;
    }
    if (msg == WM_CLOSE) {
        PostQuitMessage(0);
        return 0;
    }
    if (msg == WM_HOTKEY && g_sysCfg) {
        bool changed = true;
        std::string toast;
        if (wp == kHkRecord) {
            changed = false;
            if (g_recActive.load(std::memory_order_acquire)) { StopAudioRecording(); toast = "WAV Recording Saved"; }
            else { toast = StartAudioRecording("Hotkey-Rec", true) ? "WAV Recording Started" : "WAV Recording Failed"; }
        } else if (wp == kHkBookmark) {
            changed = false;
            PushNativeHudCommand("bookmark");
            toast = "Track Bookmark Added";
        } else if (wp == kHkLossless) {
            changed = false;
            StopLossless();
            toast = "Lossless stopped";
        } else {
            TaurusAudioConfig updated = g_sysCfg->Update([&](TaurusAudioConfig& c) {
                if (wp == kHkReverb) { c.reverbEnabled = !c.reverbEnabled; toast = c.reverbEnabled ? "Reverb ON" : "Reverb OFF"; }
                else if (wp == kHkKaraoke) {
                    c.vocalEnabled = !c.vocalEnabled;
                    if (c.vocalEnabled) c.vocalLevel = 0.0f;
                    toast = c.vocalEnabled ? "Karaoke ON" : "Karaoke OFF";
                } else if (wp == kHkSpatial) { c.spatialEnabled = !c.spatialEnabled; toast = c.spatialEnabled ? "Spatial ON" : "Spatial OFF"; }
                else if (wp == kHkMaster) { c.masterEnabled = !c.masterEnabled; toast = c.masterEnabled ? "Taurus DSP ON" : "Taurus DSP Bypass"; }
                else if (wp == kHkAmbient) { c.ambientEnabled = !c.ambientEnabled; toast = c.ambientEnabled ? "Ambient ON" : "Ambient OFF"; }
                else if (wp == kHkMiniHud) { c.miniHudEnabled = !c.miniHudEnabled; }
                else if (wp == kHkNightMode) { c.nightModeEnabled = !c.nightModeEnabled; toast = c.nightModeEnabled ? "Night Mode ON" : "Night Mode OFF"; }
                else if (wp == kHkPreset) {
                    c.reverbEnabled = true;
                    c.reverbPreset = (c.reverbPreset + 1) % kReverbPresetCount;
                    toast = std::string("Reverb: ") + GetReverbPreset(c.reverbPreset).name;
                } else {
                    changed = false;
                }
            });
            if (changed) SaveConfigToDisk(updated);
        }
        if (!toast.empty()) FlashOsd(toast);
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
        bool isPlaying = false;
        {
            AcquireSRWLockShared(&g_sysLock);
            isPlaying = g_trackMeta.isPlaying;
            ReleaseSRWLockShared(&g_sysLock);
        }
        if (shouldShow) {
            RenderLayeredHud(hwnd);
            if (!IsWindowVisible(hwnd)) ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            // Only keep 12Hz animation timer armed while visible AND (playing or toast countdown active)!
            SyncHudTimer(hwnd, isPlaying || wantToast);
        } else {
            if (IsWindowVisible(hwnd)) ShowWindow(hwnd, SW_HIDE);
            SyncHudTimer(hwnd, false);
        }

        // Refresh accent color even when Mini-HUD/Wallpaper are OFF if Win11 Accent Border is enabled!
        if (c.wallpaperSyncEnabled || c.windowAccentBorder) {
            RefreshHudCoverBitmap();
        }
        if (c.wallpaperSyncEnabled) {
            uint64_t crev = g_coverRev.load(std::memory_order_acquire);
            if (g_hudCoverBmp && crev != g_wallpaperCoverRev) {
                g_wallpaperCoverRev = crev;
                ApplyAlbumWallpaper(g_hudCoverBmp);
            }
        } else if (g_wallpaperApplied) {
            RestoreOriginalWallpaper();
            g_wallpaperCoverRev = 0;
        }
        ApplyWin11WindowEffects(c);
        return 0;
    }
    return DefWindowProcW(hwnd, msg, wp, lp);
}

DWORD WINAPI HudAndHotkeysThreadProc(LPVOID) {
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    HRESULT coHr = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    bool needUninit = SUCCEEDED(coHr);

    ULONG_PTR gdiplusToken = 0;
    Gdiplus::GdiplusStartupInput gsi;
    if (Gdiplus::GdiplusStartup(&gdiplusToken, &gsi, nullptr) != Gdiplus::Ok) {
        if (needUninit) CoUninitialize();
        return 1;
    }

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
        UnregisterClassW(wc.lpszClassName, wc.hInstance);
        if (taskbar) taskbar->Release();
        Gdiplus::GdiplusShutdown(gdiplusToken);
        if (needUninit) CoUninitialize();
        return 1;
    }
    g_hudCache.Init();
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

    // Event-driven message pump using MsgWaitForMultipleObjects (0 busy-loop wakeups!)
    HWND lastTbHwnd = nullptr;
    int lastTbState = -1;
    int lastTbPct = -1;
    uint32_t lastCfgGen = 0;
    MSG msg{};
    bool quitLoop = false;

    while (!g_sysStop.load(std::memory_order_acquire) && !quitLoop) {
        if (g_sysCfg) {
            uint32_t cg = g_sysCfg->Generation();
            TaurusAudioConfig cfg = g_sysCfg->Load();
            syncHotkeys(cfg.hotkeysEnabled);
            if (cg != lastCfgGen) {
                lastCfgGen = cg;
                PostMessageW(hwnd, WM_USER + 1, 0, 0);
            }
            if (taskbar) {
                HWND spHwnd = FindMainSpotifyHwndCached();
                if (spHwnd) {
                    int wantState = TBPF_NOPROGRESS;
                    int wantPct = 0;
                    if (cfg.taskbarProgressEnabled) {
                        AcquireSRWLockShared(&g_sysLock);
                        bool playing = g_trackMeta.isPlaying;
                        double pos = g_trackMeta.positionSec;
                        double dur = g_trackMeta.durationSec;
                        ReleaseSRWLockShared(&g_sysLock);
                        if (dur > 1.0) {
                            wantState = playing ? TBPF_NORMAL : TBPF_PAUSED;
                            wantPct = static_cast<int>(std::max(0.0, std::min(1000.0, (pos / dur) * 1000.0)));
                        }
                    }
                    if (spHwnd != lastTbHwnd || wantState != lastTbState) {
                        taskbar->SetProgressState(spHwnd, static_cast<TBPFLAG>(wantState));
                        lastTbHwnd = spHwnd;
                        lastTbState = wantState;
                        lastTbPct = -1;
                    }
                    if (wantState != TBPF_NOPROGRESS && wantPct != lastTbPct) {
                        taskbar->SetProgressValue(spHwnd, static_cast<ULONGLONG>(wantPct), 1000ULL);
                        lastTbPct = wantPct;
                    }
                }
            }
        }

        // Sleep in kernel until a Win32 message arrives or 1000 ms passes (0% idle CPU!)
        MsgWaitForMultipleObjects(0, nullptr, FALSE, 1000, QS_ALLINPUT);
        while (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
            if (msg.message == WM_QUIT) { quitLoop = true; break; }
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }

    RestoreOriginalWallpaper();
    syncHotkeys(false);
    SyncHudTimer(hwnd, false);
    g_hudHwnd.store(nullptr, std::memory_order_release);
    DestroyWindow(hwnd);
    g_hudCache.Destroy();
    if (g_hudCoverBmp) { delete g_hudCoverBmp; g_hudCoverBmp = nullptr; }
    if (g_hudAnimStrip) { delete g_hudAnimStrip; g_hudAnimStrip = nullptr; }
    UnregisterClassW(wc.lpszClassName, wc.hInstance);
    if (taskbar) taskbar->Release();
    Gdiplus::GdiplusShutdown(gdiplusToken);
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

// Throttled OBS writer called on SystemWorkerProc (never blocks HTTP thread, skips unchanged writes!)
void FlushObsFilesIfNeeded(uint64_t now) {
    static std::string lastTxt;
    static std::string lastJsonKey;
    static uint64_t lastJsonTick = 0;

    if (!g_obsDirty.exchange(false, std::memory_order_acq_rel)) return;
    TrackMetadata m;
    {
        AcquireSRWLockShared(&g_sysLock);
        m = g_trackMeta;
        ReleaseSRWLockShared(&g_sysLock);
    }
    std::string txt = m.artist.empty() ? m.title : (m.artist + " - " + m.title);
    if (!m.qualityBadge.empty()) txt += " [" + m.qualityBadge + "]";
    std::string jsonKey = txt + "|" + m.lyric + "|" + (m.isPlaying ? "1" : "0");

    bool txtChanged = (txt != lastTxt);
    bool keyChanged = (jsonKey != lastJsonKey);
    bool duePeriodic = m.isPlaying && (now - lastJsonTick >= 3000);
    if (!txtChanged && !keyChanged && !duePeriodic) return;

    std::wstring obsDir = GetConfigDirectory() + L"\\obs";
    CreateDirectoryW(obsDir.c_str(), nullptr);
    if (txtChanged) {
        WriteFileAtomic(obsDir + L"\\now_playing.txt", txt);
        lastTxt = txt;
    }
    if (keyChanged || duePeriodic) {
        WriteFileAtomic(obsDir + L"\\now_playing.json", BuildObsJsonStatus());
        lastJsonKey = jsonKey;
        lastJsonTick = now;
    }
}

// --- Background System Worker (Smart RAM Trimmer, Win11 EcoQoS, Device/Ducking, Cover Fetch, OBS) ---
DWORD WINAPI SystemWorkerProc(LPVOID) {
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    bool needUninit = SUCCEEDED(hr);

    IMMDeviceEnumerator* enumerator = nullptr;
    CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL,
                     __uuidof(IMMDeviceEnumerator), reinterpret_cast<void**>(&enumerator));

    // Reuse a single WinHTTP session handle across artwork fetches (avoids repeated TLS/session setup!)
    HINTERNET hHttpSess = WinHttpOpen(L"TaurusSuite/4.1", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, nullptr, nullptr, 0);
    if (hHttpSess) {
        WinHttpSetTimeouts(hHttpSess, 2000, 3000, 3000, 8000);
        DWORD redir = WINHTTP_OPTION_REDIRECT_POLICY_NEVER;
        WinHttpSetOption(hHttpSess, WINHTTP_OPTION_REDIRECT_POLICY, &redir, sizeof(redir));
    }

    uint64_t lastDevTick = 0;
    uint64_t lastCacheTick = 0;
    uint64_t lastGameTick = 0;
    uint64_t bgSince = 0;
    uint64_t lastTrimTick = 0;
    bool prevDuckEnabled = false;

    while (!g_sysStop.load(std::memory_order_acquire)) {
        TaurusAudioConfig cfg = g_sysCfg ? g_sysCfg->Load() : TaurusAudioConfig{};
        uint64_t now = GetTickCount64();

        // Immediate un-duck when duckEnabled toggles off (don't wait 2.5s!)
        if (prevDuckEnabled && !cfg.duckEnabled) {
            SetExternalDuckGain(1.0f);
            AcquireSRWLockExclusive(&g_sysLock);
            g_duckingNow = false;
            ReleaseSRWLockExclusive(&g_sysLock);
        }
        prevDuckEnabled = cfg.duckEnabled;

        uint64_t devInterval = cfg.duckEnabled ? 180 : 3500;
        if (now - lastDevTick >= devInterval) {
            PollDeviceAndDucking(enumerator, cfg);
            lastDevTick = now;
        }

        // Only poll fullscreen games when gamingModeEnabled is ON!
        bool isFs = false;
        if (cfg.gamingModeEnabled) {
            if (now - lastGameTick >= 1500) {
                isFs = DetectForegroundFullscreenApp();
                AcquireSRWLockExclusive(&g_sysLock);
                g_gamingFullscreen = isFs;
                ReleaseSRWLockExclusive(&g_sysLock);
                lastGameTick = now;
            } else {
                AcquireSRWLockShared(&g_sysLock);
                isFs = g_gamingFullscreen;
                ReleaseSRWLockShared(&g_sysLock);
            }
        } else {
            AcquireSRWLockExclusive(&g_sysLock);
            g_gamingFullscreen = false;
            ReleaseSRWLockExclusive(&g_sysLock);
        }

        // Throttled OBS file writes (moved off HTTP server thread!)
        FlushObsFilesIfNeeded(now);

        // Fetch cover artwork & animated filmstrip with 30s backoff on failures (kills 8.3x/sec retry storm!)
        if (hHttpSess && (cfg.miniHudEnabled || cfg.osdToastEnabled || cfg.wallpaperSyncEnabled || cfg.windowAccentBorder)) {
            std::string wantCover, wantStrip;
            bool stripChanged = false;
            AcquireSRWLockShared(&g_sysLock);
            if (!g_trackMeta.cover.empty() && g_trackMeta.cover != g_coverUrlLoaded) {
                if (g_trackMeta.cover != g_coverFailedUrl || (now - g_coverFailTick) >= 30000) {
                    wantCover = g_trackMeta.cover;
                }
            }
            if ((cfg.miniHudEnabled || cfg.osdToastEnabled) && g_trackMeta.motionStripUrl != g_hudStripUrlLoaded) {
                wantStrip = g_trackMeta.motionStripUrl;
                stripChanged = true;
            }
            ReleaseSRWLockShared(&g_sysLock);

            if (!wantCover.empty()) {
                std::vector<uint8_t> imgData;
                if (DownloadUrlBytes(hHttpSess, wantCover, imgData)) {
                    AcquireSRWLockExclusive(&g_sysLock);
                    g_coverBytes = std::move(imgData);
                    g_coverUrlLoaded = wantCover;
                    g_coverFailedUrl.clear();
                    ReleaseSRWLockExclusive(&g_sysLock);
                    g_coverRev.fetch_add(1, std::memory_order_release);
                    HWND h = g_hudHwnd.load(std::memory_order_acquire);
                    if (h) PostMessageW(h, WM_USER + 1, 0, 0);
                } else {
                    AcquireSRWLockExclusive(&g_sysLock);
                    g_coverFailedUrl = wantCover;
                    g_coverFailTick = now;
                    ReleaseSRWLockExclusive(&g_sysLock);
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
                    if (DownloadUrlBytes(hHttpSess, wantStrip, stripData)) {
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

        // Spotify Storage cache size every 10 minutes (was every 60s walking thousands of files!)
        if (lastCacheTick == 0 || (now - lastCacheTick) > 600000) {
            double mb = GetSpotifyCacheSizeMb();
            AcquireSRWLockExclusive(&g_sysLock);
            g_cacheSizeMb = mb;
            ReleaseSRWLockExclusive(&g_sysLock);
            lastCacheTick = now;
        }

        // Smart Spotify RAM Trimmer + Win10/11 EcoQoS for background renderer/GPU children!
        HWND spHwnd = FindMainSpotifyHwndCached();
        bool minimizedOrTray = (!spHwnd) || IsIconic(spHwnd) || !IsWindowVisible(spHwnd);
        HWND fg = GetForegroundWindow();
        DWORD fgPid = 0;
        if (fg) GetWindowThreadProcessId(fg, &fgPid);
        bool unfocused = (fgPid != GetCurrentProcessId());

        // Engage EcoQoS on renderer/GPU children whenever minimized/tray or fullscreen game is active
        bool wantEco = (cfg.ramTrimmerEnabled || cfg.gamingModeEnabled) && (minimizedOrTray || isFs);
        SetSpotifyBackgroundEcoQos(wantEco);

        if (cfg.ramTrimmerEnabled || cfg.gamingModeEnabled) {
            if (isFs && (now - lastTrimTick) > 45000) {
                TrimSpotifyWorkingSetImpl(false);
                lastTrimTick = now;
                bgSince = now;
            } else if (minimizedOrTray || unfocused) {
                if (bgSince == 0) bgSince = now;
                uint64_t waitMs = minimizedOrTray ? 20000ULL : 60000ULL;
                if ((now - bgSince) >= waitMs && (now - lastTrimTick) >= 75000ULL) {
                    TrimSpotifyWorkingSetImpl(false);
                    lastTrimTick = now;
                }
            } else {
                bgSince = 0;
            }
        }

        // Release 4 MB micro-sampler heap buffer if audio has been silent/idle for > 90 seconds
        uint64_t lastTap = g_sampLastTapTick.load(std::memory_order_relaxed);
        if (lastTap > 0 && (now - lastTap) > 90000 && g_sampLPtr.load(std::memory_order_relaxed) != nullptr) {
            std::lock_guard<std::mutex> lk(g_sampAllocLock);
            g_sampLPtr.store(nullptr, std::memory_order_release);
            g_sampRPtr.store(nullptr, std::memory_order_release);
            for (int i = 0; i < 30 && g_sampAudioInFlight.load(std::memory_order_acquire) > 0; ++i) Sleep(2);
            if (g_sampAudioInFlight.load(std::memory_order_acquire) == 0) {
                g_sampLOwn.reset();
                g_sampROwn.reset();
                g_sampWrite.store(0, std::memory_order_relaxed);
            }
        }

        // Adaptive sleep: 180ms if ducking is active, else 500ms (or instant wake via g_sysWakeEvent!)
        DWORD waitMs = cfg.duckEnabled ? 180u : 500u;
        if (g_sysWakeEvent) WaitForSingleObject(g_sysWakeEvent, waitMs);
        else Sleep(waitMs);
    }

    SetSpotifyBackgroundEcoQos(false);
    if (hHttpSess) WinHttpCloseHandle(hHttpSess);
    if (enumerator) enumerator->Release();
    if (needUninit) CoUninitialize();
    return 0;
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
    if (!g_sysWakeEvent) g_sysWakeEvent = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    if (!g_sysThread) g_sysThread = CreateThread(nullptr, 0, SystemWorkerProc, nullptr, 0, nullptr);
    if (!g_hudThread) g_hudThread = CreateThread(nullptr, 0, HudAndHotkeysThreadProc, nullptr, 0, nullptr);
}

void StopSystemFeatures() {
    StopAudioRecording();
    g_sysStop.store(true, std::memory_order_release);
    if (g_sysWakeEvent) SetEvent(g_sysWakeEvent);
    HWND h = g_hudHwnd.load(std::memory_order_acquire);
    if (h) PostMessageW(h, WM_CLOSE, 0, 0);
    if (g_sysThread) { WaitForSingleObject(g_sysThread, 1500); CloseHandle(g_sysThread); g_sysThread = nullptr; }
    if (g_hudThread) { WaitForSingleObject(g_hudThread, 1500); CloseHandle(g_hudThread); g_hudThread = nullptr; }
    if (g_sysWakeEvent) { CloseHandle(g_sysWakeEvent); g_sysWakeEvent = nullptr; }
}

void UpdateSystemTrackInfo(const TrackMetadata& meta) {
    bool titleChanged = false;
    AcquireSRWLockExclusive(&g_sysLock);
    titleChanged = (!meta.title.empty() && meta.title != g_trackMeta.title);
    g_trackMeta = meta;
    ReleaseSRWLockExclusive(&g_sysLock);

    g_trackRev.fetch_add(1, std::memory_order_release);
    g_obsDirty.store(true, std::memory_order_release);
    if (g_sysWakeEvent) SetEvent(g_sysWakeEvent);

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
    g_recAudioInFlight.fetch_add(1, std::memory_order_acquire);
    float* rL = g_recLPtr.load(std::memory_order_acquire);
    float* rR = g_recRPtr.load(std::memory_order_acquire);
    if (rL && rR && g_recActive.load(std::memory_order_acquire)) {
        g_recRate.store(sampleRate, std::memory_order_relaxed);
        uint64_t w = g_recWrite.load(std::memory_order_relaxed);
        const bool stereo = (stride >= 2);
        for (uint32_t i = 0; i < frames; ++i) {
            const float* fp = interleaved + static_cast<size_t>(i) * stride;
            uint32_t idx = static_cast<uint32_t>((w + i) & kRecRingMask);
            rL[idx] = std::isfinite(fp[0]) ? fp[0] : 0.0f;
            rR[idx] = stereo ? (std::isfinite(fp[1]) ? fp[1] : 0.0f) : rL[idx];
        }
        g_recWrite.store(w + frames, std::memory_order_release);
    }
    g_recAudioInFlight.fetch_sub(1, std::memory_order_release);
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

    if (!g_recLOwn) {
        g_recLOwn.reset(new float[kRecRingFrames]{});
        g_recROwn.reset(new float[kRecRingFrames]{});
        g_recLPtr.store(g_recLOwn.get(), std::memory_order_release);
        g_recRPtr.store(g_recROwn.get(), std::memory_order_release);
    }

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
    if (!g_recActive.load(std::memory_order_acquire) && !g_recThread && !g_recLOwn) return;
    g_recActive.store(false, std::memory_order_release);
    if (g_recThread) {
        WaitForSingleObject(g_recThread, 3000);
        CloseHandle(g_recThread);
        g_recThread = nullptr;
    }
    g_recLPtr.store(nullptr, std::memory_order_release);
    g_recRPtr.store(nullptr, std::memory_order_release);
    for (int i = 0; i < 40 && g_recAudioInFlight.load(std::memory_order_acquire) > 0; ++i) Sleep(2);
    if (g_recAudioInFlight.load(std::memory_order_acquire) == 0) {
        g_recLOwn.reset();
        g_recROwn.reset();
    }
}

// --- Lazy-Allocated Micro-Sampler Ring (4 MB only while playing audio, freed after 90s idle!) ---
void SampleLoopTap(const float* interleaved, uint32_t frames, uint32_t stride, uint32_t sampleRate) {
    if (!interleaved || frames == 0 || stride < 1) return;
    g_sampLastTapTick.store(GetTickCount64(), std::memory_order_relaxed);
    float* sL = g_sampLPtr.load(std::memory_order_acquire);
    float* sR = g_sampRPtr.load(std::memory_order_acquire);
    if (!sL || !sR) {
        if (g_sampAllocLock.try_lock()) {
            if (!g_sampLOwn) {
                g_sampLOwn.reset(new float[kSampRingFrames]{});
                g_sampROwn.reset(new float[kSampRingFrames]{});
                g_sampLPtr.store(g_sampLOwn.get(), std::memory_order_release);
                g_sampRPtr.store(g_sampROwn.get(), std::memory_order_release);
            }
            sL = g_sampLPtr.load(std::memory_order_acquire);
            sR = g_sampRPtr.load(std::memory_order_acquire);
            g_sampAllocLock.unlock();
        }
        if (!sL || !sR) return;
    }

    g_sampAudioInFlight.fetch_add(1, std::memory_order_acquire);
    sL = g_sampLPtr.load(std::memory_order_acquire);
    sR = g_sampRPtr.load(std::memory_order_acquire);
    if (sL && sR) {
        g_sampRate.store(sampleRate, std::memory_order_relaxed);
        uint64_t w = g_sampWrite.load(std::memory_order_relaxed);
        const bool stereo = (stride >= 2);
        for (uint32_t i = 0; i < frames; ++i) {
            const float* fp = interleaved + static_cast<size_t>(i) * stride;
            uint32_t idx = static_cast<uint32_t>((w + i) & kSampRingMask);
            sL[idx] = std::isfinite(fp[0]) ? fp[0] : 0.0f;
            sR[idx] = stereo ? (std::isfinite(fp[1]) ? fp[1] : 0.0f) : sL[idx];
        }
        g_sampWrite.store(w + frames, std::memory_order_release);
    }
    g_sampAudioInFlight.fetch_sub(1, std::memory_order_release);
}

std::string CaptureLoopSampleWav(int bars, double bpm, const std::string& baseName) {
    if (bars < 1) bars = 4;
    if (bars > 8) bars = 8;
    if (!std::isfinite(bpm) || bpm < 50.0 || bpm > 220.0) bpm = 120.0;

    std::lock_guard<std::mutex> allocLk(g_sampAllocLock);
    const float* sL = g_sampLPtr.load(std::memory_order_acquire);
    const float* sR = g_sampRPtr.load(std::memory_order_acquire);
    if (!sL || !sR) return "";

    uint32_t sr = g_sampRate.load(std::memory_order_relaxed);
    if (sr < 8000 || sr > 384000) sr = 48000;
    uint64_t avail = g_sampWrite.load(std::memory_order_acquire);
    double loopSec = (static_cast<double>(bars) * 4.0 * 60.0) / bpm;
    uint64_t wantFrames = static_cast<uint64_t>(std::llround(loopSec * sr));
    uint64_t maxAvail = std::min<uint64_t>(avail, kSampRingFrames - 8192);
    if (maxAvail < static_cast<uint64_t>(sr / 2)) return "";
    if (wantFrames > maxAvail) wantFrames = maxAvail;

    uint64_t endPos = avail;
    uint64_t startPos = endPos - wantFrames;

    auto findZeroCross = [&](uint64_t center) -> uint64_t {
        uint64_t best = center;
        float bestAbs = 999.0f;
        for (int off = -256; off <= 256; ++off) {
            int64_t p = static_cast<int64_t>(center) + off;
            if (p <= 1 || static_cast<uint64_t>(p) >= avail) continue;
            float v0 = 0.5f * (sL[(p - 1) & kSampRingMask] + sR[(p - 1) & kSampRingMask]);
            float v1 = 0.5f * (sL[p & kSampRingMask] + sR[p & kSampRingMask]);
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

    // Copy snapshot immediately to minimize ring overwrite window before disk I/O
    std::vector<float> snapL(static_cast<size_t>(count)), snapR(static_cast<size_t>(count));
    for (uint64_t i = 0; i < count; ++i) {
        uint32_t idx = static_cast<uint32_t>((startPos + i) & kSampRingMask);
        snapL[static_cast<size_t>(i)] = sL[idx];
        snapR[static_cast<size_t>(i)] = sR[idx];
    }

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
    if (!WriteFile(h, dummyHdr, 44, &wr, nullptr) || wr != 44) { CloseHandle(h); DeleteFileW(full.c_str()); return ""; }

    const uint64_t fadeLen = std::min<uint64_t>(count / 8, static_cast<uint64_t>(sr * 0.003));
    std::vector<uint8_t> pcm(static_cast<size_t>(count) * 6);
    uint8_t* p = pcm.data();
    for (uint64_t i = 0; i < count; ++i) {
        float env = 1.0f;
        if (i < fadeLen) env = static_cast<float>(i) / static_cast<float>(std::max<uint64_t>(1, fadeLen));
        else if (i + fadeLen >= count) env = static_cast<float>(count - 1 - i) / static_cast<float>(std::max<uint64_t>(1, fadeLen));
        float fl = std::max(-0.9999f, std::min(0.9999f, snapL[static_cast<size_t>(i)] * env));
        float fr = std::max(-0.9999f, std::min(0.9999f, snapR[static_cast<size_t>(i)] * env));
        int32_t ql = static_cast<int32_t>(std::lround(fl * 8388607.0f));
        int32_t qr = static_cast<int32_t>(std::lround(fr * 8388607.0f));
        p[0] = static_cast<uint8_t>(ql & 0xFF); p[1] = static_cast<uint8_t>((ql >> 8) & 0xFF); p[2] = static_cast<uint8_t>((ql >> 16) & 0xFF);
        p[3] = static_cast<uint8_t>(qr & 0xFF); p[4] = static_cast<uint8_t>((qr >> 8) & 0xFF); p[5] = static_cast<uint8_t>((qr >> 16) & 0xFF);
        p += 6;
    }
    BOOL ok = WriteFile(h, pcm.data(), static_cast<DWORD>(pcm.size()), &wr, nullptr) && wr == pcm.size();
    if (ok) WriteWav24Header(h, sr, count);
    CloseHandle(h);
    if (!ok) { DeleteFileW(full.c_str()); return ""; }

    AcquireSRWLockExclusive(&g_sysLock);
    g_lastSampleFile = fname;
    ReleaseSRWLockExclusive(&g_sysLock);
    LogPrintf("Captured %d-bar sample WAV (%llu frames): %s", bars, static_cast<unsigned long long>(count), fname.c_str());
    return fname;
}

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
    if (ok) LogPrintf("Switched Windows default audio output to %s", deviceId.c_str());
    return ok;
}

double TrimSpotifyWorkingSetMb() {
    return TrimSpotifyWorkingSetImpl(true);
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
            if (fd.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) continue;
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

    FILETIME nowFt{};
    GetSystemTimeAsFileTime(&nowFt);
    uint64_t now100ns = (static_cast<uint64_t>(nowFt.dwHighDateTime) << 32) | nowFt.dwLowDateTime;
    constexpr uint64_t kRecentGuard100ns = 60ULL * 10000000ULL; // Never delete active chunks written in last 60s

    struct Entry { std::wstring path; uint64_t size; uint64_t mtime; };
    std::vector<Entry> files;
    uint64_t total = 0;
    uint64_t protectedBytes = 0;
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
                uint64_t sz = (static_cast<uint64_t>(fd.nFileSizeHigh) << 32) | fd.nFileSizeLow;
                uint64_t mt = (static_cast<uint64_t>(fd.ftLastWriteTime.dwHighDateTime) << 32) | fd.ftLastWriteTime.dwLowDateTime;
                total += sz;
                if (ContainsCaseInsensitiveW(fd.cFileName, L"index.dat") ||
                    ContainsCaseInsensitiveW(fd.cFileName, L".db") ||
                    (now100ns > mt && (now100ns - mt) < kRecentGuard100ns)) {
                    protectedBytes += sz;
                    continue;
                }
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
    (void)protectedBytes;
    double newMb = static_cast<double>(total - removed) / (1024.0 * 1024.0);
    AcquireSRWLockExclusive(&g_sysLock);
    g_cacheSizeMb = newMb;
    ReleaseSRWLockExclusive(&g_sysLock);
    return static_cast<double>(removed) / (1024.0 * 1024.0);
}

bool AppendPlayLogLine(const std::string& jsonEntry) {
    if (jsonEntry.size() < 4 || jsonEntry.size() > 2048) return false;
    std::string line;
    line.reserve(jsonEntry.size() + 1);
    int braceDepth = 0;
    bool inStr = false, esc = false;
    for (char c : jsonEntry) {
        if (c == '\r' || c == '\n') continue;
        line.push_back(c);
        if (esc) { esc = false; continue; }
        if (inStr) {
            if (c == '\\') esc = true;
            else if (c == '"') inStr = false;
        } else {
            if (c == '"') inStr = true;
            else if (c == '{') ++braceDepth;
            else if (c == '}') --braceDepth;
        }
    }
    if (line.size() < 4 || line.front() != '{' || line.back() != '}' || inStr || braceDepth != 0) return false;
    line.push_back('\n');

    std::wstring path = GetConfigDirectory() + L"\\playlog.jsonl";
    // Rotate playlog.jsonl if > 2 MB (keep latest 512 KB tail so disk never grows unboundedly!)
    WIN32_FILE_ATTRIBUTE_DATA attr{};
    if (GetFileAttributesExW(path.c_str(), GetFileExInfoStandard, &attr)) {
        uint64_t sz = (static_cast<uint64_t>(attr.nFileSizeHigh) << 32) | attr.nFileSizeLow;
        if (sz > 2ULL * 1024ULL * 1024ULL) {
            HANDLE hr = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
            if (hr != INVALID_HANDLE_VALUE) {
                LARGE_INTEGER sp{}; sp.QuadPart = static_cast<LONGLONG>(sz - 512ULL * 1024ULL);
                SetFilePointerEx(hr, sp, nullptr, FILE_BEGIN);
                std::string tail(512 * 1024, '\0');
                DWORD rd = 0;
                if (ReadFile(hr, tail.data(), static_cast<DWORD>(tail.size()), &rd, nullptr) && rd > 0) {
                    tail.resize(rd);
                    size_t nl = tail.find('\n');
                    if (nl != std::string::npos) tail.erase(0, nl + 1);
                    CloseHandle(hr);
                    WriteFileAtomic(path, tail);
                } else {
                    CloseHandle(hr);
                }
            }
        }
    }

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
<div class="card"><img id="cov" alt=""><div class="info">
<div class="t" id="ti">Spotify</div><div class="a" id="ar">Taurus Audio Suite</div>
<div class="l" id="ly"></div><div class="badges" id="bg"></div>
<div class="bar"><div class="fill" id="fl"></div></div>
</div></div>
<script>
let busy=false,lastCov='',lastBadge='';
async function tick(){if(busy)return;busy=true;try{const r=await fetch('/obs/data');const d=await r.json();
document.getElementById('ti').textContent=d.title||'Spotify';
document.getElementById('ar').textContent=d.artist||'Taurus Audio Suite';
document.getElementById('ly').textContent=d.lyric||'';
if(d.cover&&/^https:\/\//i.test(d.cover)&&d.cover!==lastCov){lastCov=d.cover;document.getElementById('cov').src=d.cover;}
const bk=(d.qualityBadge||'')+'|'+(d.dspBadge||'');
if(bk!==lastBadge){lastBadge=bk;const bg=document.getElementById('bg');bg.textContent='';
if(d.qualityBadge){const s=document.createElement('span');s.className='b ll';s.textContent=d.qualityBadge;bg.appendChild(s);}
if(d.dspBadge){const s=document.createElement('span');s.className='b';s.textContent=d.dspBadge;bg.appendChild(s);}}
const p=d.durationSec>0?Math.max(0,Math.min(100,(d.positionSec/d.durationSec)*100)):0;
document.getElementById('fl').style.width=p+'%';
}catch{}finally{busy=false;}}setInterval(tick,900);tick();
</script></body></html>)HTML";
}

SystemTelemetry ReadSystemTelemetry() {
    SystemTelemetry t;
    AcquireSRWLockShared(&g_sysLock);
    t.audioDeviceName = g_deviceName;
    t.audioDeviceId = g_deviceId;
    t.duckingActive = g_duckingNow;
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
