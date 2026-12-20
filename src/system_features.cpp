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
#include <sstream>
#include <string>
#include <vector>

namespace taurus {

namespace {

// PKEY_Device_FriendlyName = {a45c254e-df1c-4efd-8020-67d146a850e0}, pid 14
const PROPERTYKEY kPkeyFriendlyName = {
    {0xa45c254e, 0xdf1c, 0x4efd, {0x80, 0x20, 0x67, 0xd1, 0x46, 0xa8, 0x50, 0xe0}}, 14
};

AtomicAudioConfig* g_sysCfg = nullptr;
std::atomic<bool> g_sysStop{false};
HANDLE g_sysThread = nullptr;
HANDLE g_hudThread = nullptr;
HWND g_hudHwnd = nullptr;

SRWLOCK g_sysLock = SRWLOCK_INIT;
TrackMetadata g_trackMeta;
std::string g_deviceName;
bool g_duckingNow = false;
bool g_discordConnected = false;
double g_cacheSizeMb = 0.0;
double g_lastTrimFreedMb = 0.0;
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

// --- #13 Lock-Free 24-bit WAV Recorder ---
constexpr uint32_t kRecRingFrames = 1u << 18; // 262,144 stereo frames (~5.4s @ 48kHz)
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

std::string JsonEsc(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 8);
    for (char c : s) {
        if (c == '"' || c == '\\') { out.push_back('\\'); out.push_back(c); }
        else if (static_cast<unsigned char>(c) >= 32) out.push_back(c);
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

// --- #13 WAV Writer Thread ---
DWORD WINAPI RecorderWriterProc(LPVOID) {
    HANDLE h = CreateFileW(g_recFullPath.c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr,
                           CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) {
        g_recActive.store(false, std::memory_order_release);
        return 1;
    }
    uint8_t hdr[44]{};
    DWORD wr = 0;
    WriteFile(h, hdr, 44, &wr, nullptr);

    std::vector<uint8_t> pcm;
    pcm.reserve(8192 * 6);
    uint64_t totalFrames = 0;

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
        WriteFile(h, pcm.data(), static_cast<DWORD>(pcm.size()), &wr, nullptr);
        rd += chunk;
        totalFrames += chunk;
        g_recRead.store(rd, std::memory_order_release);
        g_recWrittenFrames.store(totalFrames, std::memory_order_relaxed);
    }

    // Patch final 24-bit stereo RIFF WAVE header
    uint32_t sr = g_recRate.load(std::memory_order_relaxed);
    if (sr < 8000) sr = 44100;
    uint32_t dataBytes = static_cast<uint32_t>(std::min<uint64_t>(totalFrames * 6, 0xFFFFFF00ULL));
    uint32_t riffSize = 36 + dataBytes;
    uint16_t pcmTag = 1, ch = 2, blockAlign = 6, bits = 24;
    uint32_t fmtSize = 16, byteRate = sr * 6;
    std::memcpy(hdr + 0, "RIFF", 4);
    std::memcpy(hdr + 4, &riffSize, 4);
    std::memcpy(hdr + 8, "WAVE", 4);
    std::memcpy(hdr + 12, "fmt ", 4);
    std::memcpy(hdr + 16, &fmtSize, 4);
    std::memcpy(hdr + 20, &pcmTag, 2);
    std::memcpy(hdr + 22, &ch, 2);
    std::memcpy(hdr + 24, &sr, 4);
    std::memcpy(hdr + 28, &byteRate, 4);
    std::memcpy(hdr + 32, &blockAlign, 2);
    std::memcpy(hdr + 34, &bits, 2);
    std::memcpy(hdr + 36, "data", 4);
    std::memcpy(hdr + 40, &dataBytes, 4);
    LARGE_INTEGER z{};
    SetFilePointerEx(h, z, nullptr, FILE_BEGIN);
    WriteFile(h, hdr, 44, &wr, nullptr);
    CloseHandle(h);
    return 0;
}

// --- #17 Native Discord Rich Presence (\\.\pipe\discord-ipc-0) ---
class DiscordIpcClient {
public:
    ~DiscordIpcClient() { Disconnect(); }

    void Disconnect() {
        if (pipe_ != INVALID_HANDLE_VALUE) {
            CloseHandle(pipe_);
            pipe_ = INVALID_HANDLE_VALUE;
        }
        connected_ = false;
    }

    bool IsConnected() const { return connected_; }

    bool Connect() {
        if (connected_) return true;
        for (int i = 0; i < 4; ++i) {
            wchar_t path[64];
            swprintf_s(path, L"\\\\.\\pipe\\discord-ipc-%d", i);
            HANDLE h = CreateFileW(path, GENERIC_READ | GENERIC_WRITE, 0, nullptr, OPEN_EXISTING, 0, nullptr);
            if (h != INVALID_HANDLE_VALUE) {
                pipe_ = h;
                if (SendFrame(0, "{\"v\":1,\"client_id\":\"1218310480492101723\"}")) {
                    DrainNonBlocking();
                    connected_ = true;
                    return true;
                }
                Disconnect();
            }
        }
        return false;
    }

    void UpdateActivity(const TrackMetadata& m) {
        if (!Connect()) return;
        std::ostringstream js;
        int64_t nowSec = static_cast<int64_t>(std::time(nullptr));
        int64_t startTs = nowSec - static_cast<int64_t>(m.positionSec);
        int64_t endTs = (m.durationSec > 1.0) ? (startTs + static_cast<int64_t>(m.durationSec)) : 0;

        std::string details = m.title.empty() ? "Spotify Desktop" : m.title;
        std::string state = m.artist.empty() ? "Taurus Audio Suite" : ("by " + m.artist);
        if (!m.qualityBadge.empty()) state += " | " + m.qualityBadge;
        else if (!m.dspBadge.empty()) state += " | " + m.dspBadge;

        js << "{\"cmd\":\"SET_ACTIVITY\",\"args\":{\"pid\":" << GetCurrentProcessId() << ",\"activity\":{"
           << "\"type\":2,"
           << "\"details\":\"" << JsonEsc(details.substr(0, 120)) << "\","
           << "\"state\":\"" << JsonEsc(state.substr(0, 120)) << "\"";
        if (m.isPlaying && endTs > startTs) {
            js << ",\"timestamps\":{\"start\":" << startTs << ",\"end\":" << endTs << "}";
        }
        js << "}},\"nonce\":\"taurus-" << ++nonce_ << "\"}";

        if (!SendFrame(1, js.str())) Disconnect();
        else DrainNonBlocking();
    }

    void ClearActivity() {
        if (!connected_) return;
        std::ostringstream js;
        js << "{\"cmd\":\"SET_ACTIVITY\",\"args\":{\"pid\":" << GetCurrentProcessId()
           << ",\"activity\":null},\"nonce\":\"taurus-clr-" << ++nonce_ << "\"}";
        if (!SendFrame(1, js.str())) Disconnect();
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

    void DrainNonBlocking() {
        DWORD avail = 0;
        if (pipe_ != INVALID_HANDLE_VALUE && PeekNamedPipe(pipe_, nullptr, 0, nullptr, &avail, nullptr) && avail > 0) {
            char sink[1024];
            DWORD rd = 0;
            ReadFile(pipe_, sink, std::min<DWORD>(avail, sizeof(sink)), &rd, nullptr);
        }
    }

    HANDLE pipe_ = INVALID_HANDLE_VALUE;
    bool connected_ = false;
    uint32_t nonce_ = 0;
};

// --- #9 Audio Device Name + #10 Smart Auto-Ducking Monitor ---
void PollDeviceAndDucking(IMMDeviceEnumerator* enumerator, const TaurusAudioConfig& cfg) {
    if (!enumerator) return;
    IMMDevice* dev = nullptr;
    if (FAILED(enumerator->GetDefaultAudioEndpoint(eRender, eConsole, &dev)) || !dev) return;

    // 1. Friendly name for #9 Auto-Device Profiles
    IPropertyStore* store = nullptr;
    if (SUCCEEDED(dev->OpenPropertyStore(STGM_READ, &store)) && store) {
        PROPVARIANT pv;
        PropVariantInit(&pv);
        if (SUCCEEDED(store->GetValue(kPkeyFriendlyName, &pv)) && pv.vt == VT_LPWSTR && pv.pwszVal) {
            std::string name = WideToUtf8(pv.pwszVal);
            AcquireSRWLockExclusive(&g_sysLock);
            g_deviceName = std::move(name);
            ReleaseSRWLockExclusive(&g_sysLock);
        }
        PropVariantClear(&pv);
        store->Release();
    }

    // 2. Smart Auto-Ducking via IAudioSessionManager2 (#10)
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
                                        std::wstring wp(pname, plen);
                                        if (wp.find(L"Spotify.exe") != std::wstring::npos || wp.find(L"spotify.exe") != std::wstring::npos) {
                                            isSpotify = true;
                                        }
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

// --- #15 Native Always-on-Top GDI+ Glass Mini-HUD (Cover Art + Animated Accent + Controls) ---
constexpr int kHkReverb   = 9001;
constexpr int kHkKaraoke  = 9002;
constexpr int kHkLossless = 9003;
constexpr int kHkSpatial  = 9004;
constexpr int kHkMaster   = 9005;
constexpr int kHkAmbient  = 9006;
constexpr int kHkMiniHud  = 9007;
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
    if (g_hudHwnd) PostMessageW(g_hudHwnd, WM_USER + 1, 0, 0);
}

bool DownloadUrlBytes(const std::string& url, std::vector<uint8_t>& out) {
    out.clear();
    std::wstring wurl = Utf8ToWide(url);
    URL_COMPONENTSW uc{};
    uc.dwStructSize = sizeof(uc);
    wchar_t host[256]{}, path[1024]{};
    uc.lpszHostName = host; uc.dwHostNameLength = 255;
    uc.lpszUrlPath = path;  uc.dwUrlPathLength = 1023;
    if (!WinHttpCrackUrl(wurl.c_str(), 0, 0, &uc)) return false;

    HINTERNET hSess = WinHttpOpen(L"TaurusSuite/3.1", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, nullptr, nullptr, 0);
    if (!hSess) return false;
    WinHttpSetTimeouts(hSess, 3000, 4000, 4000, 18000);
    HINTERNET hConn = WinHttpConnect(hSess, host, uc.nPort, 0);
    HINTERNET hReq = hConn ? WinHttpOpenRequest(hConn, L"GET", path, nullptr, WINHTTP_NO_REFERER,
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
            while (WinHttpQueryDataAvailable(hReq, &avail) && avail > 0 && out.size() < 4 * 1024 * 1024) {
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
    if (ptr) { std::memcpy(ptr, bytes.data(), bytes.size()); GlobalUnlock(hg); }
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
    HDC memDc = CreateCompatibleDC(scrDc);
    void* bits = nullptr;
    HBITMAP dib = CreateDIBSection(scrDc, &bmi, DIB_RGB_COLORS, &bits, nullptr, 0);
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

        // Main glass pill with calm cover-tinted ambient gradient
        Gdiplus::GraphicsPath cardPath;
        AddRoundedRectPath(cardPath, 2.0f, 2.0f, kHudW - 4.0f, kHudH - 6.0f, 19.0f);
        Gdiplus::LinearGradientBrush bgBr(
            Gdiplus::PointF(0, 0), Gdiplus::PointF(static_cast<float>(kHudW), static_cast<float>(kHudH)),
            Gdiplus::Color(240, static_cast<BYTE>(18 + ar / 7), static_cast<BYTE>(20 + ag / 7), static_cast<BYTE>(26 + ab / 7)),
            Gdiplus::Color(244, 13, 15, 20));
        g.FillPath(&bgBr, &cardPath);

        // Clean calm rim highlight
        Gdiplus::Pen rimPen(Gdiplus::Color(95,
                            static_cast<BYTE>(std::min(255, 110 + ar / 2)),
                            static_cast<BYTE>(std::min(255, 110 + ag / 2)),
                            static_cast<BYTE>(std::min(255, 120 + ab / 2))), 1.15f);
        g.DrawPath(&rimPen, &cardPath);

        // Rounded 52x52 Cover Art Thumbnail: REAL animated artwork filmstrip when available, crisp static cover otherwise (ZERO shake!)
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
            std::wstring wb = Utf8ToWide(m.qualityBadge.substr(0, 12));
            g.DrawString(wb.c_str(), -1, &fBadge, Gdiplus::RectF(218.0f, 30.0f, 80.0f, 16.0f), &csf, &dkBr);
        }

        // Smooth rounded progress bar under text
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

        // Right circular glass transport buttons: Prev (312), Play/Pause (346), Next (380)
        Gdiplus::SolidBrush btnBg(Gdiplus::Color(36, 255, 255, 255));
        Gdiplus::SolidBrush playBg(Gdiplus::Color(240, 255, 255, 255));
        Gdiplus::SolidBrush icoW(Gdiplus::Color(240, 255, 255, 255));
        Gdiplus::SolidBrush icoD(Gdiplus::Color(255, 14, 16, 22));

        // Prev circle
        g.FillEllipse(&btnBg, 308.0f, 22.0f, 28.0f, 28.0f);
        Gdiplus::PointF prevTri[3] = {{326, 30}, {326, 42}, {317, 36}};
        g.FillPolygon(&icoW, prevTri, 3);
        g.FillRectangle(&icoW, 315.0f, 30.0f, 2.2f, 12.0f);

        // Play / Pause circle (highlighted white)
        g.FillEllipse(&playBg, 342.0f, 18.0f, 34.0f, 34.0f);
        if (m.isPlaying) {
            g.FillRectangle(&icoD, 353.5f, 28.5f, 3.6f, 13.0f);
            g.FillRectangle(&icoD, 360.5f, 28.5f, 3.6f, 13.0f);
        } else {
            Gdiplus::PointF pTri[3] = {{355, 28}, {355, 42}, {366, 35}};
            g.FillPolygon(&icoD, pTri, 3);
        }

        // Next circle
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
        else if (wp == kHkLossless) {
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
        if (x >= 306 && x < 338) { PushNativeHudCommand("prev"); return 0; }
        if (x >= 340 && x < 378) { PushNativeHudCommand("toggle"); return 0; }
        if (x >= 380 && x < 414) { PushNativeHudCommand("next"); return 0; }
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
        return 0;
    }
    return DefWindowProcW(hwnd, msg, wp, lp);
}

DWORD WINAPI HudAndHotkeysThreadProc(LPVOID) {
    ULONG_PTR gdiplusToken = 0;
    Gdiplus::GdiplusStartupInput gsi;
    Gdiplus::GdiplusStartup(&gdiplusToken, &gsi, nullptr);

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
        Gdiplus::GdiplusShutdown(gdiplusToken);
        return 1;
    }
    g_hudHwnd = hwnd;

    bool hkRegistered = false;
    auto syncHotkeys = [&](bool enable) {
        if (enable && !hkRegistered) {
            RegisterHotKey(hwnd, kHkReverb,   MOD_CONTROL | MOD_ALT, 'R');
            RegisterHotKey(hwnd, kHkKaraoke,  MOD_CONTROL | MOD_ALT, 'K');
            RegisterHotKey(hwnd, kHkLossless, MOD_CONTROL | MOD_ALT, 'L');
            RegisterHotKey(hwnd, kHkSpatial,  MOD_CONTROL | MOD_ALT, 'S');
            RegisterHotKey(hwnd, kHkMaster,   MOD_CONTROL | MOD_ALT, 'M');
            RegisterHotKey(hwnd, kHkAmbient,  MOD_CONTROL | MOD_ALT, 'B');
            RegisterHotKey(hwnd, kHkMiniHud,  MOD_CONTROL | MOD_ALT, 'H');
            hkRegistered = true;
        } else if (!enable && hkRegistered) {
            for (int id : {kHkReverb, kHkKaraoke, kHkLossless, kHkSpatial, kHkMaster, kHkAmbient, kHkMiniHud}) {
                UnregisterHotKey(hwnd, id);
            }
            hkRegistered = false;
        }
    };

    SetTimer(hwnd, 1, 83, nullptr);
    MSG msg{};
    while (!g_sysStop.load(std::memory_order_acquire)) {
        if (g_sysCfg) syncHotkeys(g_sysCfg->Load().hotkeysEnabled);
        while (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
            if (msg.message == WM_QUIT) break;
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        Sleep(20);
    }

    syncHotkeys(false);
    KillTimer(hwnd, 1);
    DestroyWindow(hwnd);
    g_hudHwnd = nullptr;
    if (g_hudCoverBmp) { delete g_hudCoverBmp; g_hudCoverBmp = nullptr; }
    if (g_hudAnimStrip) { delete g_hudAnimStrip; g_hudAnimStrip = nullptr; }
    UnregisterClassW(wc.lpszClassName, wc.hInstance);
    Gdiplus::GdiplusShutdown(gdiplusToken);
    return 0;
}

// --- Background System Worker (Device, Ducking, Discord RPC, Auto RAM Trim, Cache Size) ---
DWORD WINAPI SystemWorkerProc(LPVOID) {
    HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    bool needUninit = SUCCEEDED(hr);

    IMMDeviceEnumerator* enumerator = nullptr;
    CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL,
                     __uuidof(IMMDeviceEnumerator), reinterpret_cast<void**>(&enumerator));

    DiscordIpcClient discord;
    uint64_t lastRpcRev = 0;
    uint64_t lastRpcTick = 0;
    uint64_t lastDevTick = 0;
    uint64_t lastCacheTick = 0;
    uint64_t minimizedSince = 0;
    uint64_t lastTrimTick = 0;

    while (!g_sysStop.load(std::memory_order_acquire)) {
        TaurusAudioConfig cfg = g_sysCfg ? g_sysCfg->Load() : TaurusAudioConfig{};
        uint64_t now = GetTickCount64();

        // Poll audio device & auto-ducking (every 150ms if ducking on, else every 2500ms)
        uint64_t devInterval = cfg.duckEnabled ? 150 : 2500;
        if (now - lastDevTick >= devInterval) {
            PollDeviceAndDucking(enumerator, cfg);
            lastDevTick = now;
        }

        // Fetch song cover artwork + real animated filmstrip asynchronously for Mini-HUD / OSD Toast
        if (cfg.miniHudEnabled || cfg.osdToastEnabled) {
            std::string wantCover, wantStrip;
            bool stripChanged = false;
            AcquireSRWLockShared(&g_sysLock);
            if (!g_trackMeta.cover.empty() && g_trackMeta.cover != g_coverUrlLoaded) {
                wantCover = g_trackMeta.cover;
            }
            if (g_trackMeta.motionStripUrl != g_hudStripUrlLoaded) {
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
                    if (g_hudHwnd) PostMessageW(g_hudHwnd, WM_USER + 1, 0, 0);
                } else {
                    AcquireSRWLockExclusive(&g_sysLock);
                    g_coverUrlLoaded = wantCover;
                    ReleaseSRWLockExclusive(&g_sysLock);
                }
            }

            if (stripChanged) {
                // Immediately clear previous track's animated strip so it never shows over a new track
                AcquireSRWLockExclusive(&g_sysLock);
                g_hudStripBytes.clear();
                g_hudStripUrlLoaded = wantStrip;
                ReleaseSRWLockExclusive(&g_sysLock);
                g_hudStripRev.fetch_add(1, std::memory_order_release);
                if (g_hudHwnd) PostMessageW(g_hudHwnd, WM_USER + 1, 0, 0);

                if (!wantStrip.empty()) {
                    std::vector<uint8_t> stripData;
                    if (DownloadUrlBytes(wantStrip, stripData)) {
                        AcquireSRWLockExclusive(&g_sysLock);
                        if (g_trackMeta.motionStripUrl == wantStrip) {
                            g_hudStripBytes = std::move(stripData);
                        }
                        ReleaseSRWLockExclusive(&g_sysLock);
                        g_hudStripRev.fetch_add(1, std::memory_order_release);
                        if (g_hudHwnd) PostMessageW(g_hudHwnd, WM_USER + 1, 0, 0);
                    }
                }
            }
        }

        // #17 Discord RPC updates
        if (cfg.discordRpcEnabled) {
            uint64_t rev = g_trackRev.load(std::memory_order_acquire);
            if (rev != lastRpcRev || (now - lastRpcTick) > 15000) {
                AcquireSRWLockShared(&g_sysLock);
                TrackMetadata m = g_trackMeta;
                ReleaseSRWLockShared(&g_sysLock);
                if (!m.title.empty()) discord.UpdateActivity(m);
                lastRpcRev = rev;
                lastRpcTick = now;
            }
        } else if (discord.IsConnected()) {
            discord.ClearActivity();
            discord.Disconnect();
        }
        AcquireSRWLockExclusive(&g_sysLock);
        g_discordConnected = discord.IsConnected();
        ReleaseSRWLockExclusive(&g_sysLock);

        // #48 Spotify Storage cache size every 60s
        if (lastCacheTick == 0 || (now - lastCacheTick) > 60000) {
            double mb = GetSpotifyCacheSizeMb();
            AcquireSRWLockExclusive(&g_sysLock);
            g_cacheSizeMb = mb;
            ReleaseSRWLockExclusive(&g_sysLock);
            lastCacheTick = now;
        }

        // #49 Auto RAM Trimmer when Spotify is minimized > 2 minutes
        if (cfg.ramTrimmerEnabled && (now - lastTrimTick) > 180000) {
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

void WriteObsFiles(const TrackMetadata& m) {
    std::wstring obsDir = GetConfigDirectory() + L"\\obs";
    CreateDirectoryW(obsDir.c_str(), nullptr);

    std::string txt = m.artist.empty() ? m.title : (m.artist + " - " + m.title);
    if (!m.qualityBadge.empty()) txt += " [" + m.qualityBadge + "]";
    std::wstring txtPath = obsDir + L"\\now_playing.txt";
    HANDLE h = CreateFileW(txtPath.c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h != INVALID_HANDLE_VALUE) {
        DWORD wr = 0;
        WriteFile(h, txt.data(), static_cast<DWORD>(txt.size()), &wr, nullptr);
        CloseHandle(h);
    }

    std::string js = BuildObsJsonStatus();
    std::wstring jsPath = obsDir + L"\\now_playing.json";
    h = CreateFileW(jsPath.c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h != INVALID_HANDLE_VALUE) {
        DWORD wr = 0;
        WriteFile(h, js.data(), static_cast<DWORD>(js.size()), &wr, nullptr);
        CloseHandle(h);
    }
}

std::wstring GetSpotifyStorageDir() {
    wchar_t buf[MAX_PATH]{};
    DWORD n = GetEnvironmentVariableW(L"LOCALAPPDATA", buf, MAX_PATH);
    if (n == 0 || n >= MAX_PATH) return {};
    return std::wstring(buf, n) + L"\\Spotify\\Storage";
}

} // namespace

void StartSystemFeatures(AtomicAudioConfig* cfg) {
    g_sysCfg = cfg;
    g_sysStop.store(false, std::memory_order_release);
    if (!g_sysThread) g_sysThread = CreateThread(nullptr, 0, SystemWorkerProc, nullptr, 0, nullptr);
    if (!g_hudThread) g_hudThread = CreateThread(nullptr, 0, HudAndHotkeysThreadProc, nullptr, 0, nullptr);
}

void StopSystemFeatures() {
    StopAudioRecording();
    g_sysStop.store(true, std::memory_order_release);
    if (g_hudHwnd) PostMessageW(g_hudHwnd, WM_QUIT, 0, 0);
    if (g_sysThread) { WaitForSingleObject(g_sysThread, 1200); CloseHandle(g_sysThread); g_sysThread = nullptr; }
    if (g_hudThread) { WaitForSingleObject(g_hudThread, 1200); CloseHandle(g_hudThread); g_hudThread = nullptr; }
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
    if (g_hudHwnd) PostMessageW(g_hudHwnd, WM_USER + 1, 0, 0);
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
        g_recR[idx] = (stereo && std::isfinite(fp[1])) ? fp[1] : g_recL[idx];
    }
    g_recWrite.store(w + frames, std::memory_order_release);
}

bool StartAudioRecording(const std::string& baseName, bool postDsp) {
    StopAudioRecording();
    std::wstring recDir = GetConfigDirectory() + L"\\recordings";
    CreateDirectoryW(recDir.c_str(), nullptr);

    SYSTEMTIME st{};
    GetLocalTime(&st);
    char ts[32];
    snprintf(ts, sizeof(ts), "_%04u%02u%02u_%02u%02u%02u", st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond);
    std::string fname = SanitizeSafeStem(baseName) + ts + ".wav";

    g_recFileName = fname;
    g_recFullPath = recDir + L"\\" + Utf8ToWide(fname);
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
    if (!g_recActive.load(std::memory_order_acquire) && !g_recThread) return;
    g_recActive.store(false, std::memory_order_release);
    if (g_recThread) {
        WaitForSingleObject(g_recThread, 2000);
        CloseHandle(g_recThread);
        g_recThread = nullptr;
    }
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
            std::wstring full = dir + L"\\" + fd.cFileName;
            if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
                stack.push_back(std::move(full));
            } else {
                uint64_t sz = (static_cast<uint64_t>(fd.nFileSizeHigh) << 32) | fd.nFileSizeLow;
                uint64_t mt = (static_cast<uint64_t>(fd.ftLastWriteTime.dwHighDateTime) << 32) | fd.ftLastWriteTime.dwLowDateTime;
                total += sz;
                files.push_back({std::move(full), sz, mt});
            }
        } while (FindNextFileW(h, &fd));
        FindClose(h);
    }
    uint64_t cap = static_cast<uint64_t>(std::max(0.0, targetMaxMb) * 1024.0 * 1024.0);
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
    if (jsonEntry.empty() || jsonEntry.size() > 2048) return false;
    std::wstring path = GetConfigDirectory() + L"\\playlog.jsonl";
    HANDLE h = CreateFileW(path.c_str(), FILE_APPEND_DATA, FILE_SHARE_READ, nullptr, OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return false;
    std::string line = jsonEntry;
    while (!line.empty() && (line.back() == '\n' || line.back() == '\r')) line.pop_back();
    line.push_back('\n');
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
    // Read at most last 512 KB for speed
    const int64_t maxBytes = 512 * 1024;
    if (fsz.QuadPart > maxBytes) {
        LARGE_INTEGER sp{}; sp.QuadPart = fsz.QuadPart - maxBytes;
        SetFilePointerEx(h, sp, nullptr, FILE_BEGIN);
    }
    size_t toRead = static_cast<size_t>(std::min<int64_t>(fsz.QuadPart, maxBytes));
    std::string buf(toRead, '\0');
    DWORD rd = 0;
    ReadFile(h, buf.data(), static_cast<DWORD>(toRead), &rd, nullptr);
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
        if (line.size() > 2 && line.front() == '{' && line.back() == '}') lines.push_back(std::move(line));
        if (nl == std::string::npos) break;
        pos = nl + 1;
    }
    size_t start = (lines.size() > maxEntries) ? (lines.size() - maxEntries) : 0;
    std::ostringstream os;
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
    std::ostringstream os;
    os << "{"
       << "\"title\":\"" << JsonEsc(m.title) << "\","
       << "\"artist\":\"" << JsonEsc(m.artist) << "\","
       << "\"album\":\"" << JsonEsc(m.album) << "\","
       << "\"cover\":\"" << JsonEsc(m.cover) << "\","
       << "\"qualityBadge\":\"" << JsonEsc(m.qualityBadge) << "\","
       << "\"dspBadge\":\"" << JsonEsc(m.dspBadge) << "\","
       << "\"isPlaying\":" << (m.isPlaying ? "true" : "false") << ","
       << "\"positionSec\":" << m.positionSec << ","
       << "\"durationSec\":" << m.durationSec
       << "}";
    return os.str();
}

std::string BuildObsWidgetHtml() {
    return R"HTML(<!doctype html><html><head><meta charset="utf-8"><title>Taurus OBS Widget</title>
<style>
*{box-sizing:border-box;margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
body{background:transparent;overflow:hidden;padding:12px}
.card{display:flex;align-items:center;gap:14px;width:440px;padding:12px 16px;border-radius:18px;
background:rgba(16,18,24,0.84);border:1px solid rgba(255,255,255,0.14);color:#fff;box-shadow:0 12px 32px rgba(0,0,0,0.45)}
img{width:64px;height:64px;border-radius:12px;object-fit:cover;background:#1f2430;flex-shrink:0}
.info{min-width:0;flex:1}
.t{font-size:17px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.a{font-size:13px;color:rgba(255,255,255,0.72);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.badges{display:flex;gap:6px;margin-top:6px}
.b{font-size:10px;font-weight:800;padding:2px 7px;border-radius:6px;background:rgba(30,215,96,0.2);color:#86efac}
.b.ll{background:linear-gradient(135deg,#1ed760,#38bdf8);color:#04120a}
.bar{height:4px;border-radius:99px;background:rgba(255,255,255,0.15);margin-top:8px;overflow:hidden}
.fill{height:100%;background:#1ed760;width:0%;transition:width .5s linear}
</style></head><body>
<div class="card"><img id="cov" src="" alt=""><div class="info">
<div class="t" id="ti">Spotify</div><div class="a" id="ar">Taurus Audio Suite</div>
<div class="badges" id="bg"></div><div class="bar"><div class="fill" id="fl"></div></div>
</div></div>
<script>
async function tick(){try{const r=await fetch('/obs/data');const d=await r.json();
document.getElementById('ti').textContent=d.title||'Spotify';
document.getElementById('ar').textContent=d.artist||'Taurus Audio Suite';
if(d.cover)document.getElementById('cov').src=d.cover;
let h='';if(d.qualityBadge)h+='<span class="b ll">'+d.qualityBadge+'</span>';
if(d.dspBadge)h+='<span class="b">'+d.dspBadge+'</span>';
document.getElementById('bg').innerHTML=h;
const p=d.durationSec>0?Math.min(100,(d.positionSec/d.durationSec)*100):0;
document.getElementById('fl').style.width=p+'%';
}catch{}}setInterval(tick,1000);tick();
</script></body></html>)HTML";
}

SystemTelemetry ReadSystemTelemetry() {
    SystemTelemetry t;
    AcquireSRWLockShared(&g_sysLock);
    t.audioDeviceName = g_deviceName;
    t.duckingActive = g_duckingNow;
    t.discordConnected = g_discordConnected;
    t.cacheSizeMb = g_cacheSizeMb;
    t.lastTrimFreedMb = g_lastTrimFreedMb;
    t.recordFile = g_recFileName;
    ReleaseSRWLockShared(&g_sysLock);
    t.recording = g_recActive.load(std::memory_order_acquire);
    t.recordPostDsp = g_recPostDsp.load(std::memory_order_relaxed);
    uint32_t sr = g_recRate.load(std::memory_order_relaxed);
    t.recordSec = (sr > 0) ? (static_cast<double>(g_recWrittenFrames.load(std::memory_order_relaxed)) / sr) : 0.0;
    return t;
}

void PushNativeHudCommand(const std::string& action) {
    EnqueueWebJamCommandJson("{\"action\":\"" + JsonEsc(action) + "\"}");
}

} // namespace taurus
