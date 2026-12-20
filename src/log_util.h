#pragma once
#include <string>

namespace taurus {

// Returns %APPDATA%\TaurusReverb (creates directory if needed).
std::wstring GetConfigDirectory();

// Initializes diagnostic log (truncates on main process start).
void LogInit(bool truncate);
void LogPrintf(const char* fmt, ...);

} // namespace taurus
