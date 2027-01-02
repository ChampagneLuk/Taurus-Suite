#pragma once
#include <cstdint>

namespace taurus {

// Installs a signature-scanned, strict W^X inline hook on Mystify's native player_quality_line()
// so active local FLAC playback displays "Lossless · 16-bit" / "Lossless · 24-bit" directly in
// Mystify's playbar quality label (where "160 kbps" / "320 kbps" normally appears).
// Safe no-op if signature is not found (e.g. non-Mystify process or changed build).
bool InstallMystifyQualityHook();

// Restores original instruction bytes atomically with FlushInstructionCache and frees trampoline pages.
void UninstallMystifyQualityHook();

// Sets the active Mystify stream_format override:
//   0  = pass-through (Mystify displays its real stream quality, e.g. "160 kbps")
//   16 = display "Lossless · 16-bit"
//   22 = display "Lossless · 24-bit"
void SetMystifyQualityOverride(uint32_t streamFormatCode);

// Returns true if the Mystify quality-label hook is currently installed.
bool IsMystifyQualityHookInstalled();

} // namespace taurus
