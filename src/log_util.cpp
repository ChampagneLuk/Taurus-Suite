#include "log_util.h"
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <cstdarg>
#include <cstdio>

namespace taurus {

namespace {
SRWLOCK g_logLock = SRWLOCK_INIT;
std::wstring g_logPath;
bool g_logReady = false;
} // namespace

std::wstring GetConfigDirectory() {
    wchar_t appData[MAX_PATH] = {};
    DWORD n = GetEnvironmentVariableW(L"APPDATA", appData, MAX_PATH);
    std::wstring dir;
    if (n > 0 && n < MAX_PATH) {
        dir = appData;
        dir += L"\\TaurusReverb";
    } else {
        dir = L".\\TaurusReverb";
    }
    CreateDirectoryW(dir.c_str(), nullptr);
    return dir;
}

void LogInit(bool truncate) {
    AcquireSRWLockExclusive(&g_logLock);
    g_logPath = GetConfigDirectory() + L"\\reverb.log";
    g_logReady = true;
    if (truncate) {
        HANDLE h = CreateFileW(g_logPath.c_str(), GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE,
                               nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (h != INVALID_HANDLE_VALUE) CloseHandle(h);
    }
    ReleaseSRWLockExclusive(&g_logLock);
}

void LogPrintf(const char* fmt, ...) {
    if (!g_logReady) return;
    char body[1024];
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(body, sizeof(body), fmt, ap);
    va_end(ap);

    SYSTEMTIME st{};
    GetLocalTime(&st);
    char line[1152];
    int len = snprintf(line, sizeof(line), "[%02u:%02u:%02u.%03u][pid=%lu] %s\r\n",
                       st.wHour, st.wMinute, st.wSecond, st.wMilliseconds,
                       GetCurrentProcessId(), body);
    if (len <= 0) return;

    AcquireSRWLockExclusive(&g_logLock);
    HANDLE h = CreateFileW(g_logPath.c_str(), FILE_APPEND_DATA, FILE_SHARE_READ | FILE_SHARE_WRITE,
                           nullptr, OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h != INVALID_HANDLE_VALUE) {
        DWORD written = 0;
        WriteFile(h, line, static_cast<DWORD>(len), &written, nullptr);
        CloseHandle(h);
    }
    ReleaseSRWLockExclusive(&g_logLock);
}

} // namespace taurus
