#include "mystify_quality_hook.h"
#include "log_util.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstring>

namespace taurus {

namespace {

uint8_t* g_patchAddr = nullptr;
uint64_t g_origQword = 0;
uint8_t* g_allocBase = nullptr;
volatile uint32_t* g_overrideSlot = nullptr;
std::atomic<bool> g_installed{false};

// Find a 2-page (8 KB) allocation within +/-1.5 GB of `nearAddr` for 5-byte rel32 jumps.
uint8_t* AllocNearTwoPages(const uint8_t* nearAddr) {
    SYSTEM_INFO si{};
    GetSystemInfo(&si);
    const uintptr_t gran = si.dwAllocationGranularity ? si.dwAllocationGranularity : 65536;
    const uintptr_t target = reinterpret_cast<uintptr_t>(nearAddr);
    const uintptr_t maxDelta = 0x58000000ULL; // ~1.4 GB safety margin inside +/-2 GB rel32 range
    const uintptr_t loBound = (target > maxDelta) ? (target - maxDelta) : reinterpret_cast<uintptr_t>(si.lpMinimumApplicationAddress);
    const uintptr_t hiBound = std::min<uintptr_t>(target + maxDelta, reinterpret_cast<uintptr_t>(si.lpMaximumApplicationAddress) - 0x20000);

    // Try searching upwards first, then downwards
    for (int dir = 0; dir < 2; ++dir) {
        uintptr_t cur = (dir == 0) ? ((target + gran - 1) & ~(gran - 1)) : ((target & ~(gran - 1)) - gran);
        for (int steps = 0; steps < 4096; ++steps) {
            if (cur < loBound || cur >= hiBound) break;
            MEMORY_BASIC_INFORMATION mbi{};
            if (VirtualQuery(reinterpret_cast<void*>(cur), &mbi, sizeof(mbi)) == 0) break;
            if (mbi.State == MEM_FREE && mbi.RegionSize >= 0x2000) {
                uintptr_t cand = (reinterpret_cast<uintptr_t>(mbi.BaseAddress) + gran - 1) & ~(gran - 1);
                uintptr_t regionEnd = reinterpret_cast<uintptr_t>(mbi.BaseAddress) + mbi.RegionSize;
                if (cand >= loBound && cand + 0x2000 <= regionEnd && cand + 0x2000 <= hiBound) {
                    void* p = VirtualAlloc(reinterpret_cast<void*>(cand), 0x2000, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
                    if (p) return static_cast<uint8_t*>(p);
                }
            }
            if (dir == 0) {
                uintptr_t next = reinterpret_cast<uintptr_t>(mbi.BaseAddress) + mbi.RegionSize;
                if (next <= cur) break;
                cur = (next + gran - 1) & ~(gran - 1);
            } else {
                uintptr_t base = reinterpret_cast<uintptr_t>(mbi.BaseAddress);
                if (base < gran || base <= loBound) break;
                cur = (base - gran) & ~(gran - 1);
            }
        }
    }
    return nullptr;
}

bool Rel32Fits(const uint8_t* fromNextRip, const uint8_t* toAddr, int32_t& outRel) {
    int64_t diff = reinterpret_cast<intptr_t>(toAddr) - reinterpret_cast<intptr_t>(fromNextRip);
    if (diff < -0x7FFF0000LL || diff > 0x7FFF0000LL) return false;
    outRel = static_cast<int32_t>(diff);
    return true;
}

// Locates the unique player_quality_line() Option<u32> stream_format switch inside Mystify.exe .text:
//   +0  (7B): 83 BF <d1:u32> 01          cmp dword ptr [rdi+d1], 1
//   +7  (2B): 75 <rel8>                  jne format_label_fallback
//   +9  (6B): 8B 97 <d2:u32>             mov edx, dword ptr [rdi+d2]   (d2 == d1 + 4)
//   +15 (3B): 83 FA 01                   cmp edx, 1
//   +18 (2B): 7E <rel8>                  jle ...
//   +20 (3B): 83 FA 02                   cmp edx, 2
//   +23 (6B): 0F 84 <rel32>              je  ... ("320 kbps")
//   +29 (3B): 83 FA 10                   cmp edx, 16
//   +32 (6B): 0F 84 <rel32>              je  ... ("Lossless · 16-bit")
//   +38 (3B): 83 FA 16                   cmp edx, 22 ("Lossless · 24-bit")
uint8_t* FindMystifyQualitySwitch(HMODULE exeMod) {
    if (!exeMod) return nullptr;
    auto* base = reinterpret_cast<uint8_t*>(exeMod);
    auto* dos = reinterpret_cast<const IMAGE_DOS_HEADER*>(base);
    if (dos->e_magic != IMAGE_DOS_SIGNATURE) return nullptr;
    auto* nt = reinterpret_cast<const IMAGE_NT_HEADERS64*>(base + dos->e_lfanew);
    if (nt->Signature != IMAGE_NT_SIGNATURE) return nullptr;

    auto* sec = IMAGE_FIRST_SECTION(nt);
    uint8_t* textPtr = nullptr;
    size_t textSize = 0;
    for (WORD i = 0; i < nt->FileHeader.NumberOfSections; ++i) {
        if (std::memcmp(sec[i].Name, ".text", 5) == 0 && (sec[i].Characteristics & IMAGE_SCN_MEM_EXECUTE)) {
            textPtr = base + sec[i].VirtualAddress;
            textSize = sec[i].Misc.VirtualSize;
            break;
        }
    }
    if (!textPtr || textSize < 64) return nullptr;

    uint8_t* found = nullptr;
    int matchCount = 0;
    for (size_t i = 0; i + 41 <= textSize; ++i) {
        const uint8_t* p = textPtr + i;
        if (p[0] != 0x83 || p[1] != 0xBF || p[6] != 0x01 || p[7] != 0x75) continue;
        if (p[9] != 0x8B || p[10] != 0x97) continue;
        if (p[15] != 0x83 || p[16] != 0xFA || p[17] != 0x01 || p[18] != 0x7E) continue;
        if (p[20] != 0x83 || p[21] != 0xFA || p[22] != 0x02) continue;
        if (p[23] != 0x0F || p[24] != 0x84) continue;
        if (p[29] != 0x83 || p[30] != 0xFA || p[31] != 0x10) continue;
        if (p[32] != 0x0F || p[33] != 0x84) continue;
        if (p[38] != 0x83 || p[39] != 0xFA || p[40] != 0x16) continue;

        uint32_t d1 = 0, d2 = 0;
        std::memcpy(&d1, p + 2, 4);
        std::memcpy(&d2, p + 11, 4);
        if (d2 != d1 + 4) continue; // Option<u32> layout guard

        found = textPtr + i;
        if (++matchCount > 1) return nullptr; // Require strict 1-of-1 uniqueness
    }
    return (matchCount == 1) ? found : nullptr;
}

} // namespace

bool InstallMystifyQualityHook() {
    if (g_installed.load(std::memory_order_acquire)) return true;

    HMODULE exeMod = GetModuleHandleW(nullptr);
    uint8_t* patchAddr = FindMystifyQualitySwitch(exeMod);
    if (!patchAddr) {
        LogPrintf("Mystify quality hook: signature not found in host binary (safe no-op)");
        return false;
    }

    const int8_t origJneRel8 = static_cast<int8_t>(patchAddr[8]);
    const uint8_t* jneTarget = patchAddr + 9 + origJneRel8;
    const uint8_t* retTarget = patchAddr + 15;

    uint8_t* allocBase = AllocNearTwoPages(patchAddr);
    if (!allocBase) {
        LogPrintf("Mystify quality hook: failed to allocate near trampoline pages");
        return false;
    }
    uint8_t* codePage = allocBase;
    uint8_t* dataPage = allocBase + 0x1000;
    auto* overrideSlot = reinterpret_cast<volatile uint32_t*>(dataPage);
    *overrideSlot = 0;

    int32_t relData = 0, relOverrideRet = 0, relJne = 0, relNormalRet = 0, relEntry = 0;
    if (!Rel32Fits(codePage + 6, dataPage, relData) ||
        !Rel32Fits(codePage + 14, retTarget, relOverrideRet) ||
        !Rel32Fits(codePage + 27, jneTarget, relJne) ||
        !Rel32Fits(codePage + 38, retTarget, relNormalRet) ||
        !Rel32Fits(patchAddr + 5, codePage, relEntry)) {
        VirtualFree(allocBase, 0, MEM_RELEASE);
        LogPrintf("Mystify quality hook: trampoline displacement out of rel32 range");
        return false;
    }

    // Emit 38-byte branch-safe trampoline (touches only EDX + RFLAGS, preserves all other regs & stack):
    //   0:  8B 15 <relData>         mov  edx, dword ptr [rip + dataPage]
    //   6:  85 D2                   test edx, edx
    //   8:  0F 85 <relOverrideRet>  jnz  retTarget         (16 -> "Lossless · 16-bit", 22 -> "Lossless · 24-bit")
    //  14:  <orig 7 bytes>          cmp  dword ptr [rdi+d1], 1
    //  21:  0F 85 <relJne>          jne  jneTarget
    //  27:  <orig 6 bytes>          mov  edx, dword ptr [rdi+d2]
    //  33:  E9 <relNormalRet>       jmp  retTarget
    size_t w = 0;
    codePage[w++] = 0x8B; codePage[w++] = 0x15;
    std::memcpy(codePage + w, &relData, 4); w += 4;
    codePage[w++] = 0x85; codePage[w++] = 0xD2;
    codePage[w++] = 0x0F; codePage[w++] = 0x85;
    std::memcpy(codePage + w, &relOverrideRet, 4); w += 4;
    std::memcpy(codePage + w, patchAddr, 7); w += 7;
    codePage[w++] = 0x0F; codePage[w++] = 0x85;
    std::memcpy(codePage + w, &relJne, 4); w += 4;
    std::memcpy(codePage + w, patchAddr + 9, 6); w += 6;
    codePage[w++] = 0xE9;
    std::memcpy(codePage + w, &relNormalRet, 4); w += 4;

    // Enforce strict W^X: codePage becomes PAGE_EXECUTE_READ, dataPage stays PAGE_READWRITE.
    DWORD oldCodeProt = 0;
    if (!VirtualProtect(codePage, 0x1000, PAGE_EXECUTE_READ, &oldCodeProt)) {
        VirtualFree(allocBase, 0, MEM_RELEASE);
        LogPrintf("Mystify quality hook: VirtualProtect(RX) failed err=%lu", GetLastError());
        return false;
    }
    FlushInstructionCache(GetCurrentProcess(), codePage, w);

    // Prepare atomic 8-byte replacement at patchAddr: E9 <relEntry> 90 90 <orig byte[7]>
    // Preserves byte[7] untouched while atomically replacing the 7-byte cmp instruction with a 5-byte jmp + 2 NOPs.
    uint64_t origQ = 0;
    std::memcpy(&origQ, patchAddr, 8);
    uint8_t newBytes[8];
    newBytes[0] = 0xE9;
    std::memcpy(newBytes + 1, &relEntry, 4);
    newBytes[5] = 0x90;
    newBytes[6] = 0x90;
    newBytes[7] = patchAddr[7];
    uint64_t newQ = 0;
    std::memcpy(&newQ, newBytes, 8);

    DWORD oldProt = 0;
    if (!VirtualProtect(patchAddr, 8, PAGE_EXECUTE_READWRITE, &oldProt)) {
        VirtualFree(allocBase, 0, MEM_RELEASE);
        LogPrintf("Mystify quality hook: VirtualProtect(patch) failed err=%lu", GetLastError());
        return false;
    }
    g_patchAddr = patchAddr;
    g_origQword = origQ;
    g_allocBase = allocBase;
    g_overrideSlot = overrideSlot;
    InterlockedExchange64(reinterpret_cast<volatile LONG64*>(patchAddr), static_cast<LONG64>(newQ));
    DWORD dummy = 0;
    VirtualProtect(patchAddr, 8, oldProt, &dummy);
    FlushInstructionCache(GetCurrentProcess(), patchAddr, 8);

    g_installed.store(true, std::memory_order_release);
    LogPrintf("Mystify quality hook installed cleanly at RVA=0x%llX (stub=%p, strict W^X)",
              static_cast<unsigned long long>(patchAddr - reinterpret_cast<uint8_t*>(exeMod)),
              static_cast<void*>(codePage));
    return true;
}

void UninstallMystifyQualityHook() {
    if (!g_installed.exchange(false, std::memory_order_acq_rel)) return;
    if (g_overrideSlot) *g_overrideSlot = 0;
    if (g_patchAddr) {
        DWORD oldProt = 0;
        if (VirtualProtect(g_patchAddr, 8, PAGE_EXECUTE_READWRITE, &oldProt)) {
            InterlockedExchange64(reinterpret_cast<volatile LONG64*>(g_patchAddr), static_cast<LONG64>(g_origQword));
            DWORD dummy = 0;
            VirtualProtect(g_patchAddr, 8, oldProt, &dummy);
            FlushInstructionCache(GetCurrentProcess(), g_patchAddr, 8);
        }
        g_patchAddr = nullptr;
    }
    Sleep(40); // Drain any UI thread currently inside the 38-byte stub before freeing
    g_overrideSlot = nullptr;
    if (g_allocBase) {
        VirtualFree(g_allocBase, 0, MEM_RELEASE);
        g_allocBase = nullptr;
    }
}

void SetMystifyQualityOverride(uint32_t streamFormatCode) {
    if (!g_installed.load(std::memory_order_acquire)) return;
    volatile uint32_t* slot = g_overrideSlot;
    if (!slot) return;
    // Only accept 0 (pass-through), 16 ("Lossless · 16-bit"), or 22 ("Lossless · 24-bit")
    if (streamFormatCode != 0 && streamFormatCode != 16 && streamFormatCode != 22) streamFormatCode = 0;
    InterlockedExchange(reinterpret_cast<volatile LONG*>(slot), static_cast<LONG>(streamFormatCode));
}

bool IsMystifyQualityHookInstalled() {
    return g_installed.load(std::memory_order_acquire);
}

} // namespace taurus
