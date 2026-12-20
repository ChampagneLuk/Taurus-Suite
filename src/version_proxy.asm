; x64 jump stubs for all 17 Windows version.dll exports.
; Each stub tail-jumps straight into the real System32\version.dll entry point
; with zero stack frame modification, preserving all integer, XMM, and stack arguments.

EXTERN g_ver_GetFileVersionInfoA:QWORD
EXTERN g_ver_GetFileVersionInfoByHandle:QWORD
EXTERN g_ver_GetFileVersionInfoExA:QWORD
EXTERN g_ver_GetFileVersionInfoExW:QWORD
EXTERN g_ver_GetFileVersionInfoSizeA:QWORD
EXTERN g_ver_GetFileVersionInfoSizeExA:QWORD
EXTERN g_ver_GetFileVersionInfoSizeExW:QWORD
EXTERN g_ver_GetFileVersionInfoSizeW:QWORD
EXTERN g_ver_GetFileVersionInfoW:QWORD
EXTERN g_ver_VerFindFileA:QWORD
EXTERN g_ver_VerFindFileW:QWORD
EXTERN g_ver_VerInstallFileA:QWORD
EXTERN g_ver_VerInstallFileW:QWORD
EXTERN g_ver_VerLanguageNameA:QWORD
EXTERN g_ver_VerLanguageNameW:QWORD
EXTERN g_ver_VerQueryValueA:QWORD
EXTERN g_ver_VerQueryValueW:QWORD

.code

Proxy_GetFileVersionInfoA PROC
    jmp qword ptr [g_ver_GetFileVersionInfoA]
Proxy_GetFileVersionInfoA ENDP

Proxy_GetFileVersionInfoByHandle PROC
    jmp qword ptr [g_ver_GetFileVersionInfoByHandle]
Proxy_GetFileVersionInfoByHandle ENDP

Proxy_GetFileVersionInfoExA PROC
    jmp qword ptr [g_ver_GetFileVersionInfoExA]
Proxy_GetFileVersionInfoExA ENDP

Proxy_GetFileVersionInfoExW PROC
    jmp qword ptr [g_ver_GetFileVersionInfoExW]
Proxy_GetFileVersionInfoExW ENDP

Proxy_GetFileVersionInfoSizeA PROC
    jmp qword ptr [g_ver_GetFileVersionInfoSizeA]
Proxy_GetFileVersionInfoSizeA ENDP

Proxy_GetFileVersionInfoSizeExA PROC
    jmp qword ptr [g_ver_GetFileVersionInfoSizeExA]
Proxy_GetFileVersionInfoSizeExA ENDP

Proxy_GetFileVersionInfoSizeExW PROC
    jmp qword ptr [g_ver_GetFileVersionInfoSizeExW]
Proxy_GetFileVersionInfoSizeExW ENDP

Proxy_GetFileVersionInfoSizeW PROC
    jmp qword ptr [g_ver_GetFileVersionInfoSizeW]
Proxy_GetFileVersionInfoSizeW ENDP

Proxy_GetFileVersionInfoW PROC
    jmp qword ptr [g_ver_GetFileVersionInfoW]
Proxy_GetFileVersionInfoW ENDP

Proxy_VerFindFileA PROC
    jmp qword ptr [g_ver_VerFindFileA]
Proxy_VerFindFileA ENDP

Proxy_VerFindFileW PROC
    jmp qword ptr [g_ver_VerFindFileW]
Proxy_VerFindFileW ENDP

Proxy_VerInstallFileA PROC
    jmp qword ptr [g_ver_VerInstallFileA]
Proxy_VerInstallFileA ENDP

Proxy_VerInstallFileW PROC
    jmp qword ptr [g_ver_VerInstallFileW]
Proxy_VerInstallFileW ENDP

Proxy_VerLanguageNameA PROC
    jmp qword ptr [g_ver_VerLanguageNameA]
Proxy_VerLanguageNameA ENDP

Proxy_VerLanguageNameW PROC
    jmp qword ptr [g_ver_VerLanguageNameW]
Proxy_VerLanguageNameW ENDP

Proxy_VerQueryValueA PROC
    jmp qword ptr [g_ver_VerQueryValueA]
Proxy_VerQueryValueA ENDP

Proxy_VerQueryValueW PROC
    jmp qword ptr [g_ver_VerQueryValueW]
Proxy_VerQueryValueW ENDP

END
