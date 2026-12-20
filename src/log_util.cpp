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
#include <cstdlib>
#include <sys/stat.h>
#include <unistd.h>
#endif

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdarg>
#include <cstdio>
#include <ctime>
#include <mutex>

namespace taurus {

namespace {
std::mutex g_logLock;
std::wstring g_logPath;
std::atomic<bool> g_logReady{false};
std::once_flag g_dirOnce;
std::wstring g_cachedDir;
} // namespace

std::wstring GetConfigDirectory() {
    std::call_once(g_dirOnce, []() {
#ifdef _WIN32
        wchar_t appData[MAX_PATH] = {};
        DWORD n = GetEnvironmentVariableW(L"APPDATA", appData, MAX_PATH);
        if (n > 0 && n < MAX_PATH) {
            g_cachedDir = std::wstring(appData, n) + L"\\TaurusReverb";
        } else {
            g_cachedDir = L".\\TaurusReverb";
        }
        CreateDirectoryW(g_cachedDir.c_str(), nullptr);
#elif defined(__APPLE__)
        const char* home = std::getenv("HOME");
        std::string base = home ? std::string(home) : ".";
        std::string p = base + "/Library/Application Support/TaurusReverb";
        mkdir(p.c_str(), 0755);
        g_cachedDir = std::wstring(p.begin(), p.end());
#else
        const char* home = std::getenv("HOME");
        std::string base = home ? std::string(home) : ".";
        std::string p = base + "/.config/TaurusReverb";
        mkdir(p.c_str(), 0755);
        g_cachedDir = std::wstring(p.begin(), p.end());
#endif
    });
    return g_cachedDir;
}

void LogInit(bool truncate) {
    std::lock_guard<std::mutex> lk(g_logLock);
#ifdef _WIN32
    g_logPath = GetConfigDirectory() + L"\\reverb.log";
    if (truncate) {
        HANDLE h = CreateFileW(g_logPath.c_str(), GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE,
                               nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (h != INVALID_HANDLE_VALUE) CloseHandle(h);
    }
#else
    g_logPath = GetConfigDirectory() + L"/reverb.log";
    if (truncate) {
        std::string p8(g_logPath.begin(), g_logPath.end());
        if (FILE* f = std::fopen(p8.c_str(), "wb")) std::fclose(f);
    }
#endif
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
    // Guard against snprintf returning untruncated required length > sizeof(line)
    const size_t toWrite = std::min<size_t>(static_cast<size_t>(len), sizeof(line) - 1);

    std::lock_guard<std::mutex> lk(g_logLock);
#ifdef _WIN32
    HANDLE h = CreateFileW(g_logPath.c_str(), FILE_APPEND_DATA | FILE_READ_ATTRIBUTES,
                           FILE_SHARE_READ | FILE_SHARE_WRITE,
                           nullptr, OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h != INVALID_HANDLE_VALUE) {
        LARGE_INTEGER fsz{};
        if (GetFileSizeEx(h, &fsz) && fsz.QuadPart > 2 * 1024 * 1024) {
            CloseHandle(h);
            h = CreateFileW(g_logPath.c_str(), GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE,
                            nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
        }
        if (h != INVALID_HANDLE_VALUE) {
            DWORD written = 0;
            WriteFile(h, line, static_cast<DWORD>(toWrite), &written, nullptr);
            CloseHandle(h);
        }
    }
#else
    std::string p8(g_logPath.begin(), g_logPath.end());
    if (FILE* f = std::fopen(p8.c_str(), "ab")) {
        std::fwrite(line, 1, toWrite, f);
        std::fclose(f);
    }
#endif
}

} // namespace taurus
