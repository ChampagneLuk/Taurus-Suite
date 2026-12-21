#include "log_util.h"
#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <shlobj.h>
#else
#include <cstdlib>
#include <sys/stat.h>
#include <unistd.h>
#endif

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdarg>
#include <cstdio>
#include <cstring>
#include <ctime>
#include <mutex>

namespace taurus {

namespace {
constexpr uint64_t kMaxLogBytes = 2ULL * 1024ULL * 1024ULL;
std::mutex g_logLock;
std::wstring g_logPath;
std::atomic<bool> g_logReady{false};
std::once_flag g_dirOnce;
std::wstring g_cachedDir;
uint64_t g_writtenBytes = 0;
#ifdef _WIN32
HANDLE g_logHandle = INVALID_HANDLE_VALUE;
#else
FILE* g_logFile = nullptr;
#endif

#ifndef _WIN32
std::string WideToUtf8Simple(const std::wstring& w) {
    std::string out;
    out.reserve(w.size());
    for (wchar_t ch : w) out.push_back(static_cast<char>(static_cast<unsigned char>(ch)));
    return out;
}
#endif

void CloseLogHandleLocked() {
#ifdef _WIN32
    if (g_logHandle != INVALID_HANDLE_VALUE) {
        CloseHandle(g_logHandle);
        g_logHandle = INVALID_HANDLE_VALUE;
    }
#else
    if (g_logFile) {
        std::fclose(g_logFile);
        g_logFile = nullptr;
    }
#endif
}

void OpenLogHandleLocked(bool truncate) {
    CloseLogHandleLocked();
#ifdef _WIN32
    DWORD disp = truncate ? CREATE_ALWAYS : OPEN_ALWAYS;
    DWORD access = truncate ? GENERIC_WRITE : (FILE_APPEND_DATA | FILE_READ_ATTRIBUTES);
    g_logHandle = CreateFileW(g_logPath.c_str(), access, FILE_SHARE_READ | FILE_SHARE_WRITE,
                              nullptr, disp, FILE_ATTRIBUTE_NORMAL, nullptr);
    g_writtenBytes = 0;
    if (g_logHandle != INVALID_HANDLE_VALUE && !truncate) {
        LARGE_INTEGER fsz{};
        if (GetFileSizeEx(g_logHandle, &fsz) && fsz.QuadPart > 0) {
            g_writtenBytes = static_cast<uint64_t>(fsz.QuadPart);
        }
    }
#else
    std::string p8 = WideToUtf8Simple(g_logPath);
    g_logFile = std::fopen(p8.c_str(), truncate ? "wb" : "ab");
    g_writtenBytes = 0;
    if (g_logFile && !truncate) {
        struct stat st{};
        if (stat(p8.c_str(), &st) == 0 && st.st_size > 0) {
            g_writtenBytes = static_cast<uint64_t>(st.st_size);
        }
    }
#endif
}
} // namespace

std::wstring GetConfigDirectory() {
    std::call_once(g_dirOnce, []() {
#ifdef _WIN32
        wchar_t appData[MAX_PATH] = {};
        DWORD n = GetEnvironmentVariableW(L"APPDATA", appData, MAX_PATH);
        if (n > 0 && n < MAX_PATH) {
            g_cachedDir = std::wstring(appData, n) + L"\\TaurusReverb";
        } else {
            PWSTR known = nullptr;
            if (SUCCEEDED(SHGetKnownFolderPath(FOLDERID_RoamingAppData, 0, nullptr, &known)) && known) {
                g_cachedDir = std::wstring(known) + L"\\TaurusReverb";
                CoTaskMemFree(known);
            } else {
                g_cachedDir = L".\\TaurusReverb";
            }
        }
        CreateDirectoryW(g_cachedDir.c_str(), nullptr);
#elif defined(__APPLE__)
        const char* home = std::getenv("HOME");
        std::string base = home ? std::string(home) : ".";
        std::string p = base + "/Library/Application Support/TaurusReverb";
        mkdir((base + "/Library").c_str(), 0755);
        mkdir((base + "/Library/Application Support").c_str(), 0755);
        mkdir(p.c_str(), 0755);
        g_cachedDir.clear();
        for (unsigned char c : p) g_cachedDir.push_back(static_cast<wchar_t>(c));
#else
        const char* home = std::getenv("HOME");
        std::string base = home ? std::string(home) : ".";
        mkdir((base + "/.config").c_str(), 0755);
        std::string p = base + "/.config/TaurusReverb";
        mkdir(p.c_str(), 0755);
        g_cachedDir.clear();
        for (unsigned char c : p) g_cachedDir.push_back(static_cast<wchar_t>(c));
#endif
    });
    return g_cachedDir;
}

void LogInit(bool truncate) {
    std::lock_guard<std::mutex> lk(g_logLock);
#ifdef _WIN32
    g_logPath = GetConfigDirectory() + L"\\reverb.log";
#else
    g_logPath = GetConfigDirectory() + L"/reverb.log";
#endif
    OpenLogHandleLocked(truncate);
    g_logReady.store(true, std::memory_order_release);
}

void LogPrintf(const char* fmt, ...) {
    if (!g_logReady.load(std::memory_order_acquire)) return;
    char body[1024];
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(body, sizeof(body), fmt, ap);
    va_end(ap);

    char line[1152];
    int len = 0;
#ifdef _WIN32
    SYSTEMTIME st{};
    GetLocalTime(&st);
    len = snprintf(line, sizeof(line), "[%02u:%02u:%02u.%03u][pid=%lu] %s\r\n",
                   st.wHour, st.wMinute, st.wSecond, st.wMilliseconds,
                   GetCurrentProcessId(), body);
#else
    auto now = std::chrono::system_clock::now();
    std::time_t tt = std::chrono::system_clock::to_time_t(now);
    struct tm tmv{};
    localtime_r(&tt, &tmv);
    len = snprintf(line, sizeof(line), "[%02d:%02d:%02d][pid=%d] %s\n",
                   tmv.tm_hour, tmv.tm_min, tmv.tm_sec, static_cast<int>(getpid()), body);
#endif
    if (len <= 0) return;
    size_t toWrite = static_cast<size_t>(len);
    if (toWrite >= sizeof(line)) {
        toWrite = sizeof(line) - 1;
#ifdef _WIN32
        line[toWrite - 2] = '\r';
        line[toWrite - 1] = '\n';
#else
        line[toWrite - 1] = '\n';
#endif
    }

    std::lock_guard<std::mutex> lk(g_logLock);
    // Persistent handle avoids per-line open/close AV scan overhead while rotating cleanly at 2 MB on all platforms!
    if (g_writtenBytes + toWrite > kMaxLogBytes) {
        OpenLogHandleLocked(true);
    }
#ifdef _WIN32
    if (g_logHandle == INVALID_HANDLE_VALUE) OpenLogHandleLocked(false);
    if (g_logHandle != INVALID_HANDLE_VALUE) {
        DWORD written = 0;
        if (WriteFile(g_logHandle, line, static_cast<DWORD>(toWrite), &written, nullptr)) {
            g_writtenBytes += written;
        }
    }
#else
    if (!g_logFile) OpenLogHandleLocked(false);
    if (g_logFile) {
        size_t wr = std::fwrite(line, 1, toWrite, g_logFile);
        std::fflush(g_logFile);
        g_writtenBytes += wr;
    }
#endif
}

} // namespace taurus
