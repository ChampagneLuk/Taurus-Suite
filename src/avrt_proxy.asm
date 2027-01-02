; x64 jump stubs for all 20 Windows avrt.dll exports (used by Mystify native Rust client).
; Each stub tail-jumps straight into the real System32\avrt.dll entry point
; with zero stack frame modification, preserving all integer, XMM, and stack arguments.

EXTERN g_avrt_AvCreateTaskIndex:QWORD
EXTERN g_avrt_AvQuerySystemResponsiveness:QWORD
EXTERN g_avrt_AvQueryTaskIndexValue:QWORD
EXTERN g_avrt_AvRevertMmThreadCharacteristics:QWORD
EXTERN g_avrt_AvRtCreateThreadOrderingGroup:QWORD
EXTERN g_avrt_AvRtCreateThreadOrderingGroupExA:QWORD
EXTERN g_avrt_AvRtCreateThreadOrderingGroupExW:QWORD
EXTERN g_avrt_AvRtDeleteThreadOrderingGroup:QWORD
EXTERN g_avrt_AvRtJoinThreadOrderingGroup:QWORD
EXTERN g_avrt_AvRtLeaveThreadOrderingGroup:QWORD
EXTERN g_avrt_AvRtWaitOnThreadOrderingGroup:QWORD
EXTERN g_avrt_AvSetMmMaxThreadCharacteristicsA:QWORD
EXTERN g_avrt_AvSetMmMaxThreadCharacteristicsW:QWORD
EXTERN g_avrt_AvSetMmThreadCharacteristicsA:QWORD
EXTERN g_avrt_AvSetMmThreadCharacteristicsW:QWORD
EXTERN g_avrt_AvSetMmThreadPriority:QWORD
EXTERN g_avrt_AvSetMultimediaMode:QWORD
EXTERN g_avrt_AvTaskIndexYield:QWORD
EXTERN g_avrt_AvTaskIndexYieldCancel:QWORD
EXTERN g_avrt_AvThreadOpenTaskIndex:QWORD

.code

Proxy_AvCreateTaskIndex PROC
    jmp qword ptr [g_avrt_AvCreateTaskIndex]
Proxy_AvCreateTaskIndex ENDP

Proxy_AvQuerySystemResponsiveness PROC
    jmp qword ptr [g_avrt_AvQuerySystemResponsiveness]
Proxy_AvQuerySystemResponsiveness ENDP

Proxy_AvQueryTaskIndexValue PROC
    jmp qword ptr [g_avrt_AvQueryTaskIndexValue]
Proxy_AvQueryTaskIndexValue ENDP

Proxy_AvRevertMmThreadCharacteristics PROC
    jmp qword ptr [g_avrt_AvRevertMmThreadCharacteristics]
Proxy_AvRevertMmThreadCharacteristics ENDP

Proxy_AvRtCreateThreadOrderingGroup PROC
    jmp qword ptr [g_avrt_AvRtCreateThreadOrderingGroup]
Proxy_AvRtCreateThreadOrderingGroup ENDP

Proxy_AvRtCreateThreadOrderingGroupExA PROC
    jmp qword ptr [g_avrt_AvRtCreateThreadOrderingGroupExA]
Proxy_AvRtCreateThreadOrderingGroupExA ENDP

Proxy_AvRtCreateThreadOrderingGroupExW PROC
    jmp qword ptr [g_avrt_AvRtCreateThreadOrderingGroupExW]
Proxy_AvRtCreateThreadOrderingGroupExW ENDP

Proxy_AvRtDeleteThreadOrderingGroup PROC
    jmp qword ptr [g_avrt_AvRtDeleteThreadOrderingGroup]
Proxy_AvRtDeleteThreadOrderingGroup ENDP

Proxy_AvRtJoinThreadOrderingGroup PROC
    jmp qword ptr [g_avrt_AvRtJoinThreadOrderingGroup]
Proxy_AvRtJoinThreadOrderingGroup ENDP

Proxy_AvRtLeaveThreadOrderingGroup PROC
    jmp qword ptr [g_avrt_AvRtLeaveThreadOrderingGroup]
Proxy_AvRtLeaveThreadOrderingGroup ENDP

Proxy_AvRtWaitOnThreadOrderingGroup PROC
    jmp qword ptr [g_avrt_AvRtWaitOnThreadOrderingGroup]
Proxy_AvRtWaitOnThreadOrderingGroup ENDP

Proxy_AvSetMmMaxThreadCharacteristicsA PROC
    jmp qword ptr [g_avrt_AvSetMmMaxThreadCharacteristicsA]
Proxy_AvSetMmMaxThreadCharacteristicsA ENDP

Proxy_AvSetMmMaxThreadCharacteristicsW PROC
    jmp qword ptr [g_avrt_AvSetMmMaxThreadCharacteristicsW]
Proxy_AvSetMmMaxThreadCharacteristicsW ENDP

Proxy_AvSetMmThreadCharacteristicsA PROC
    jmp qword ptr [g_avrt_AvSetMmThreadCharacteristicsA]
Proxy_AvSetMmThreadCharacteristicsA ENDP

Proxy_AvSetMmThreadCharacteristicsW PROC
    jmp qword ptr [g_avrt_AvSetMmThreadCharacteristicsW]
Proxy_AvSetMmThreadCharacteristicsW ENDP

Proxy_AvSetMmThreadPriority PROC
    jmp qword ptr [g_avrt_AvSetMmThreadPriority]
Proxy_AvSetMmThreadPriority ENDP

Proxy_AvSetMultimediaMode PROC
    jmp qword ptr [g_avrt_AvSetMultimediaMode]
Proxy_AvSetMultimediaMode ENDP

Proxy_AvTaskIndexYield PROC
    jmp qword ptr [g_avrt_AvTaskIndexYield]
Proxy_AvTaskIndexYield ENDP

Proxy_AvTaskIndexYieldCancel PROC
    jmp qword ptr [g_avrt_AvTaskIndexYieldCancel]
Proxy_AvTaskIndexYieldCancel ENDP

Proxy_AvThreadOpenTaskIndex PROC
    jmp qword ptr [g_avrt_AvThreadOpenTaskIndex]
Proxy_AvThreadOpenTaskIndex ENDP

END
