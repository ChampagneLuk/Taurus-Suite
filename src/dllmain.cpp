#include "control_server.h"
#include "dsp_config.h"
#include "log_util.h"
#include "lossless_engine.h"
#include "system_features.h"
#include "wasapi_hook.h"
#include "web_jam.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>

#include <atomic>
#include <cwctype>
#include <string>

extern "C" {
FARPROC g_ver_GetFileVersionInfoA = nullptr;
FARPROC g_ver_GetFileVersionInfoByHandle = nullptr;
FARPROC g_ver_GetFileVersionInfoExA = nullptr;
FARPROC g_ver_GetFileVersionInfoExW = nullptr;
FARPROC g_ver_GetFileVersionInfoSizeA = nullptr;
FARPROC g_ver_GetFileVersionInfoSizeExA = nullptr;
FARPROC g_ver_GetFileVersionInfoSizeExW = nullptr;
FARPROC g_ver_GetFileVersionInfoSizeW = nullptr;
FARPROC g_ver_GetFileVersionInfoW = nullptr;
FARPROC g_ver_VerFindFileA = nullptr;
FARPROC g_ver_VerFindFileW = nullptr;
FARPROC g_ver_VerInstallFileA = nullptr;
FARPROC g_ver_VerInstallFileW = nullptr;
FARPROC g_ver_VerLanguageNameA = nullptr;
FARPROC g_ver_VerLanguageNameW = nullptr;
FARPROC g_ver_VerQueryValueA = nullptr;
FARPROC g_ver_VerQueryValueW = nullptr;
}

namespace {

HMODULE g_realVersion = nullptr;
taurus::AtomicAudioConfig g_audioConfig;
HANDLE g_initThread = nullptr;
HANDLE g_slskProc = nullptr;
std::atomic<bool> g_shutdown{false};
bool g_isMainSpotify = false;
bool g_isAudioUtility = false;

void StartSoulseekHelperIfPresent() {
    std::wstring scriptPath = taurus::GetConfigDirectory() + L"\\soulseek_helper.py";
    if (GetFileAttributesW(scriptPath.c_str()) == INVALID_FILE_ATTRIBUTES) return;

    DWORD pid = GetCurrentProcessId();
    const wchar_t* launchers[] = { L"pythonw.exe", L"python.exe" };
    for (const wchar_t* exe : launchers) {
        std::wstring cmd = std::wstring(exe) + L" \"" + scriptPath + L"\" --parent-pid "
                         + std::to_wstring(pid) + L" --port 49733";
        std::wstring mutableCmd = cmd;
        STARTUPINFOW si{};
        si.cb = sizeof(si);
        si.dwFlags = STARTF_USESHOWWINDOW;
        si.wShowWindow = SW_HIDE;
        PROCESS_INFORMATION pi{};
        if (CreateProcessW(nullptr, mutableCmd.data(), nullptr, nullptr, FALSE,
                           CREATE_NO_WINDOW | DETACHED_PROCESS, nullptr, nullptr, &si, &pi)) {
            CloseHandle(pi.hThread);
            g_slskProc = pi.hProcess;
            taurus::LogPrintf("Soulseek helper spawned (pid=%lu)", pi.dwProcessId);
            return;
        }
    }
    taurus::LogPrintf("Soulseek helper not started (pythonw.exe/python.exe not found in PATH)");
}

void StopSoulseekHelper() {
    if (g_slskProc) {
        TerminateProcess(g_slskProc, 0);
        CloseHandle(g_slskProc);
        g_slskProc = nullptr;
    }
}

bool LoadRealVersionDll() {
    wchar_t sysDir[MAX_PATH] = {};
    UINT len = GetSystemDirectoryW(sysDir, MAX_PATH);
    if (len == 0 || len >= MAX_PATH - 16) return false;
    std::wstring path(sysDir, len);
    path += L"\\version.dll";
    g_realVersion = LoadLibraryW(path.c_str());
    if (!g_realVersion) return false;

    #define RESOLVE_VER(name) g_ver_##name = GetProcAddress(g_realVersion, #name)
    RESOLVE_VER(GetFileVersionInfoA);
    RESOLVE_VER(GetFileVersionInfoByHandle);
    RESOLVE_VER(GetFileVersionInfoExA);
    RESOLVE_VER(GetFileVersionInfoExW);
    RESOLVE_VER(GetFileVersionInfoSizeA);
    RESOLVE_VER(GetFileVersionInfoSizeExA);
    RESOLVE_VER(GetFileVersionInfoSizeExW);
    RESOLVE_VER(GetFileVersionInfoSizeW);
    RESOLVE_VER(GetFileVersionInfoW);
    RESOLVE_VER(VerFindFileA);
    RESOLVE_VER(VerFindFileW);
    RESOLVE_VER(VerInstallFileA);
    RESOLVE_VER(VerInstallFileW);
    RESOLVE_VER(VerLanguageNameA);
    RESOLVE_VER(VerLanguageNameW);
    RESOLVE_VER(VerQueryValueA);
    RESOLVE_VER(VerQueryValueW);
    #undef RESOLVE_VER

    return g_ver_GetFileVersionInfoW != nullptr && g_ver_GetFileVersionInfoSizeW != nullptr;
}

bool EndsWithCaseInsensitive(const std::wstring& s, const std::wstring& suffix) {
    if (s.size() < suffix.size()) return false;
    size_t off = s.size() - suffix.size();
    for (size_t i = 0; i < suffix.size(); ++i) {
        if (std::towlower(s[off + i]) != std::towlower(suffix[i])) return false;
    }
    return true;
}

void ClassifyCurrentProcess() {
    wchar_t exePath[MAX_PATH] = {};
    DWORD n = GetModuleFileNameW(nullptr, exePath, MAX_PATH);
    if (n == 0 || n >= MAX_PATH) return;
    std::wstring path(exePath, n);
    if (!EndsWithCaseInsensitive(path, L"\\spotify.exe")) return;

    const wchar_t* cmd = GetCommandLineW();
    std::wstring cmdLine = cmd ? cmd : L"";
    if (cmdLine.find(L"--type=") == std::wstring::npos) {
        g_isMainSpotify = true;
    } else if (cmdLine.find(L"audio.mojom.AudioService") != std::wstring::npos) {
        g_isAudioUtility = true;
    }
}

DWORD WINAPI InitWorkerProc(LPVOID) {
    taurus::LogInit(g_isMainSpotify);
    taurus::LogPrintf("TaurusSuite v3.0 attached (main=%d audioUtil=%d)",
                      g_isMainSpotify ? 1 : 0, g_isAudioUtility ? 1 : 0);

    taurus::LoadConfigFromDisk(&g_audioConfig);
    taurus::GetLosslessDirectory();

    bool hooked = false;
    for (int attempt = 0; attempt < 30 && !g_shutdown.load(std::memory_order_acquire); ++attempt) {
        if (taurus::InstallWasapiHooks(&g_audioConfig)) {
            hooked = true;
            break;
        }
        Sleep(1000);
    }
    if (!hooked) {
        taurus::LogPrintf("WASAPI hook could not install");
    }

    if (g_isMainSpotify && !g_shutdown.load(std::memory_order_acquire)) {
        taurus::StartControlServer(&g_audioConfig);
        taurus::StartSystemFeatures(&g_audioConfig);
        StartSoulseekHelperIfPresent();
    } else if (g_isAudioUtility) {
        FILETIME lastWrite{};
        std::wstring cfgPath = taurus::GetConfigDirectory() + L"\\config.json";
        while (!g_shutdown.load(std::memory_order_acquire)) {
            WIN32_FILE_ATTRIBUTE_DATA attr{};
            if (GetFileAttributesExW(cfgPath.c_str(), GetFileExInfoStandard, &attr)) {
                if (CompareFileTime(&attr.ftLastWriteTime, &lastWrite) != 0) {
                    lastWrite = attr.ftLastWriteTime;
                    taurus::LoadConfigFromDisk(&g_audioConfig);
                }
            }
            Sleep(250);
        }
    }
    return 0;
}

} // namespace

BOOL WINAPI DllMain(HINSTANCE hinst, DWORD reason, LPVOID reserved) {
    if (reason == DLL_PROCESS_ATTACH) {
        DisableThreadLibraryCalls(hinst);
        if (!LoadRealVersionDll()) return FALSE;
        ClassifyCurrentProcess();
        if (g_isMainSpotify || g_isAudioUtility) {
            g_initThread = CreateThread(nullptr, 0, InitWorkerProc, nullptr, 0, nullptr);
        }
    } else if (reason == DLL_PROCESS_DETACH) {
        g_shutdown.store(true, std::memory_order_release);
        if (reserved == nullptr) {
            StopSoulseekHelper();
            taurus::StopSystemFeatures();
            taurus::StopLossless();
            taurus::StopControlServer();
            taurus::UninstallWasapiHooks();
            if (g_initThread) {
                WaitForSingleObject(g_initThread, 1000);
                CloseHandle(g_initThread);
                g_initThread = nullptr;
            }
            if (g_realVersion) {
                FreeLibrary(g_realVersion);
                g_realVersion = nullptr;
            }
        }
    }
    return TRUE;
}
