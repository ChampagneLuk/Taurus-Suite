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
std::atomic<HANDLE> g_initThread{nullptr};
std::atomic<HANDLE> g_slskProc{nullptr};
std::atomic<HANDLE> g_slskJob{nullptr};
std::atomic<bool> g_shutdown{false};
bool g_isMainSpotify = false;
bool g_isAudioUtility = false;

// Resolve interpreter strictly from explicit PATH directories (excluding CWD / "." and WindowsApps Store stubs).
bool FindRealPythonOnPath(const wchar_t* exeName, std::wstring& outFull) {
    DWORD needed = GetEnvironmentVariableW(L"PATH", nullptr, 0);
    if (needed == 0 || needed > 65536) return false;
    std::wstring pathEnv(needed, L'\0');
    DWORD got = GetEnvironmentVariableW(L"PATH", pathEnv.data(), needed);
    if (got == 0) return false;
    pathEnv.resize(got);

    std::wstring cleanPath;
    cleanPath.reserve(pathEnv.size());
    size_t pos = 0;
    while (pos <= pathEnv.size()) {
        size_t semi = pathEnv.find(L';', pos);
        std::wstring entry = (semi == std::wstring::npos) ? pathEnv.substr(pos) : pathEnv.substr(pos, semi - pos);
        while (!entry.empty() && (entry.front() == L' ' || entry.front() == L'"')) entry.erase(entry.begin());
        while (!entry.empty() && (entry.back() == L' ' || entry.back() == L'"')) entry.pop_back();
        if (!entry.empty() && entry != L"." && entry != L".\\" && entry.find(L"WindowsApps") == std::wstring::npos) {
            if (!cleanPath.empty()) cleanPath.push_back(L';');
            cleanPath += entry;
        }
        if (semi == std::wstring::npos) break;
        pos = semi + 1;
    }
    if (cleanPath.empty()) return false;

    wchar_t full[MAX_PATH] = {};
    DWORD found = SearchPathW(cleanPath.c_str(), exeName, nullptr, MAX_PATH, full, nullptr);
    if (found == 0 || found >= MAX_PATH) return false;
    outFull.assign(full, found);
    return true;
}

void StartSoulseekHelperIfPresent() {
    if (g_shutdown.load(std::memory_order_acquire)) return;
    std::wstring scriptPath = taurus::GetConfigDirectory() + L"\\soulseek_helper.py";
    if (GetFileAttributesW(scriptPath.c_str()) == INVALID_FILE_ATTRIBUTES) return;

    DWORD pid = GetCurrentProcessId();
    const wchar_t* launchers[] = { L"pythonw.exe", L"python.exe" };
    for (const wchar_t* exe : launchers) {
        std::wstring exeFull;
        if (!FindRealPythonOnPath(exe, exeFull)) continue;

        std::wstring cmd = std::wstring(L"\"") + exeFull + L"\" \"" + scriptPath + L"\" --parent-pid "
                         + std::to_wstring(pid) + L" --port 49733";
        std::wstring mutableCmd = cmd;
        STARTUPINFOW si{};
        si.cb = sizeof(si);
        si.dwFlags = STARTF_USESHOWWINDOW;
        si.wShowWindow = SW_HIDE;
        PROCESS_INFORMATION pi{};
        // CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS | CREATE_SUSPENDED:
        // assigns Job Object BEFORE child executes a single instruction (zero orphan race) and never steals audio CPU!
        DWORD flags = CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS | CREATE_SUSPENDED;
        if (CreateProcessW(exeFull.c_str(), mutableCmd.data(), nullptr, nullptr, FALSE,
                           flags, nullptr, nullptr, &si, &pi)) {
            if (g_shutdown.load(std::memory_order_acquire)) {
                TerminateProcess(pi.hProcess, 0);
                CloseHandle(pi.hThread);
                CloseHandle(pi.hProcess);
                return;
            }
            HANDLE job = CreateJobObjectW(nullptr, nullptr);
            if (job) {
                JOBOBJECT_EXTENDED_LIMIT_INFORMATION jeli{};
                jeli.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                if (SetInformationJobObject(job, JobObjectExtendedLimitInformation, &jeli, sizeof(jeli)) &&
                    AssignProcessToJobObject(job, pi.hProcess)) {
                    HANDLE prevJob = g_slskJob.exchange(job, std::memory_order_acq_rel);
                    if (prevJob) CloseHandle(prevJob);
                } else {
                    CloseHandle(job);
                }
            }
            ResumeThread(pi.hThread);
            CloseHandle(pi.hThread);
            HANDLE prevProc = g_slskProc.exchange(pi.hProcess, std::memory_order_acq_rel);
            if (prevProc) CloseHandle(prevProc);
            taurus::LogPrintf("Helper daemon spawned (pid=%lu, below-normal priority)", pi.dwProcessId);
            return;
        }
    }
    taurus::LogPrintf("Helper daemon not started (pythonw.exe/python.exe not found in PATH)");
}

void StopSoulseekHelper() {
    HANDLE job = g_slskJob.exchange(nullptr, std::memory_order_acq_rel);
    if (job) CloseHandle(job);
    HANDLE proc = g_slskProc.exchange(nullptr, std::memory_order_acq_rel);
    if (proc) {
        TerminateProcess(proc, 0);
        CloseHandle(proc);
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

    return g_ver_GetFileVersionInfoA && g_ver_GetFileVersionInfoByHandle &&
           g_ver_GetFileVersionInfoExA && g_ver_GetFileVersionInfoExW &&
           g_ver_GetFileVersionInfoSizeA && g_ver_GetFileVersionInfoSizeExA &&
           g_ver_GetFileVersionInfoSizeExW && g_ver_GetFileVersionInfoSizeW &&
           g_ver_GetFileVersionInfoW && g_ver_VerFindFileA && g_ver_VerFindFileW &&
           g_ver_VerInstallFileA && g_ver_VerInstallFileW &&
           g_ver_VerLanguageNameA && g_ver_VerLanguageNameW &&
           g_ver_VerQueryValueA && g_ver_VerQueryValueW;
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

bool DetectSafeBoot() {
    // Only explicit safe_mode.flag triggers Safe Boot (avoids accidental Shift while typing in another app!)
    std::wstring flagPath = taurus::GetConfigDirectory() + L"\\safe_mode.flag";
    return GetFileAttributesW(flagPath.c_str()) != INVALID_FILE_ATTRIBUTES;
}

DWORD WINAPI InitWorkerProc(LPVOID) {
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    taurus::LogInit(g_isMainSpotify);
    taurus::LogPrintf("TaurusSuite v4.1 attached (main=%d audioUtil=%d)",
                      g_isMainSpotify ? 1 : 0, g_isAudioUtility ? 1 : 0);

    taurus::LoadConfigFromDisk(&g_audioConfig);
    taurus::GetLosslessDirectory();

    const bool safeBoot = DetectSafeBoot();
    if (safeBoot) {
        taurus::SetSafeModeActive(true);
        g_audioConfig.Update([](taurus::TaurusAudioConfig& c) { c.masterEnabled = false; });
        taurus::LogPrintf("Safe Boot active: DSP master bypassed");
    }

    if (g_isMainSpotify && !g_shutdown.load(std::memory_order_acquire)) {
        taurus::StartControlServer(&g_audioConfig);
        taurus::StartSystemFeatures(&g_audioConfig);
        StartSoulseekHelperIfPresent();
    }

    bool hooked = false;
    for (int attempt = 0; attempt < 30 && !g_shutdown.load(std::memory_order_acquire); ++attempt) {
        if (taurus::InstallWasapiHooks(&g_audioConfig)) {
            hooked = true;
            break;
        }
        Sleep(1000);
    }
    if (!hooked) {
        taurus::LogPrintf("WASAPI hook could not install (no active render endpoint yet)");
    }

    if (g_isAudioUtility) {
        std::wstring cfgDir = taurus::GetConfigDirectory();
        std::wstring cfgPath = cfgDir + L"\\config.json";
        FILETIME lastWrite{};
        WIN32_FILE_ATTRIBUTE_DATA initAttr{};
        if (GetFileAttributesExW(cfgPath.c_str(), GetFileExInfoStandard, &initAttr)) {
            lastWrite = initAttr.ftLastWriteTime;
        }
        // Kernel file-change notification: 0% idle CPU instead of 4x/sec polling!
        HANDLE chg = FindFirstChangeNotificationW(cfgDir.c_str(), FALSE, FILE_NOTIFY_CHANGE_LAST_WRITE | FILE_NOTIFY_CHANGE_FILE_NAME);
        while (!g_shutdown.load(std::memory_order_acquire)) {
            if (chg != INVALID_HANDLE_VALUE) {
                DWORD wr = WaitForSingleObject(chg, 1500);
                if (wr == WAIT_OBJECT_0) {
                    FindNextChangeNotification(chg);
                }
            } else {
                Sleep(1000);
            }
            if (g_shutdown.load(std::memory_order_acquire)) break;
            WIN32_FILE_ATTRIBUTE_DATA attr{};
            if (GetFileAttributesExW(cfgPath.c_str(), GetFileExInfoStandard, &attr)) {
                if (CompareFileTime(&attr.ftLastWriteTime, &lastWrite) != 0) {
                    if (taurus::LoadConfigFromDisk(&g_audioConfig)) {
                        lastWrite = attr.ftLastWriteTime;
                    }
                }
            }
        }
        if (chg != INVALID_HANDLE_VALUE) FindCloseChangeNotification(chg);
    } else {
        // Main process init is done: close thread handle cleanly so it never leaks for process lifetime.
        HANDLE h = g_initThread.exchange(nullptr, std::memory_order_acq_rel);
        if (h) CloseHandle(h);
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
            HANDLE h = CreateThread(nullptr, 0, InitWorkerProc, nullptr, 0, nullptr);
            g_initThread.store(h, std::memory_order_release);
        }
    } else if (reason == DLL_PROCESS_DETACH) {
        g_shutdown.store(true, std::memory_order_release);
        // Never block with WaitForSingleObject under the OS loader lock!
        // Signal non-blocking stops only; Job Object cleans up helper process automatically on ExitProcess.
        if (reserved == nullptr) {
            StopSoulseekHelper();
            taurus::StopLossless();
            HANDLE h = g_initThread.exchange(nullptr, std::memory_order_acq_rel);
            if (h) CloseHandle(h);
        }
    }
    return TRUE;
}
