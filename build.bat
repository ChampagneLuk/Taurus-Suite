@echo off
setlocal enabledelayedexpansion

call "C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
if errorlevel 1 exit /b 1

if not exist build\dll mkdir build\dll
if not exist build\avrt mkdir build\avrt
if not exist build\test_dsp mkdir build\test_dsp
if not exist build\test_lossless mkdir build\test_lossless

echo [1/6] Generating built-in HRIR impulse responses...
python scripts\gen_hrir.py
if errorlevel 1 exit /b 1

echo [2/6] Assembling version_proxy.asm, avrt_proxy.asm, and compiling libbs2b...
ml64 /nologo /c /Fo build\dll\version_proxy.obj src\version_proxy.asm
if errorlevel 1 exit /b 1
ml64 /nologo /c /Fo build\avrt\avrt_proxy.obj src\avrt_proxy.asm
if errorlevel 1 exit /b 1

cl /nologo /O2 /Ob3 /Oi /Ot /GL /Gw /Gy /fp:contract /DNDEBUG /MT /guard:cf /c /Fo:build\dll\bs2b.obj vendor\libbs2b\bs2b.c
if errorlevel 1 exit /b 1

echo [3/6] Compiling and linking Taurus Suite v4.2.0 version.dll (Spotify Desktop)...
cl /nologo /std:c++20 /MP /O2 /Ob3 /Oi /Ot /GL /Gw /Gy /fp:contract /DNDEBUG /MT /EHsc /W4 /wd4324 /WX- /guard:cf /DNOMINMAX /DUNICODE /D_UNICODE /DWIN32_LEAN_AND_MEAN ^
    /Fo:build\dll\ /Fe:build\version.dll ^
    src\dllmain.cpp src\log_util.cpp src\dsp_config.cpp src\reverb_dsp.cpp src\audio_dsp.cpp src\lossless_engine.cpp src\mystify_quality_hook.cpp src\system_features.cpp src\wasapi_hook.cpp src\web_jam.cpp src\control_server.cpp ^
    build\dll\version_proxy.obj build\dll\bs2b.obj ^
    /link /DLL /LTCG /DEF:src\version.def /GUARD:CF /OPT:REF /OPT:ICF ^
    ole32.lib uuid.lib shell32.lib ws2_32.lib iphlpapi.lib advapi32.lib user32.lib gdi32.lib gdiplus.lib winhttp.lib psapi.lib
if errorlevel 1 exit /b 1

echo [4/6] Compiling and linking Taurus Suite v4.2.0 avrt.dll (Mystify Native Rust Client)...
cl /nologo /std:c++20 /O2 /Ob3 /Oi /Ot /GL /Gw /Gy /fp:contract /DNDEBUG /MT /EHsc /W4 /wd4324 /WX- /guard:cf /DNOMINMAX /DUNICODE /D_UNICODE /DWIN32_LEAN_AND_MEAN /DTAURUS_PROXY_AVRT ^
    /c /Fo:build\avrt\dllmain_avrt.obj src\dllmain.cpp
if errorlevel 1 exit /b 1
link /nologo /DLL /LTCG /DEF:src\avrt.def /GUARD:CF /OPT:REF /OPT:ICF /OUT:build\avrt.dll ^
    build\avrt\dllmain_avrt.obj build\avrt\avrt_proxy.obj build\dll\bs2b.obj ^
    build\dll\log_util.obj build\dll\dsp_config.obj build\dll\reverb_dsp.obj build\dll\audio_dsp.obj ^
    build\dll\lossless_engine.obj build\dll\mystify_quality_hook.obj build\dll\system_features.obj build\dll\wasapi_hook.obj build\dll\web_jam.obj build\dll\control_server.obj ^
    ole32.lib uuid.lib shell32.lib ws2_32.lib iphlpapi.lib advapi32.lib user32.lib gdi32.lib gdiplus.lib winhttp.lib psapi.lib
if errorlevel 1 exit /b 1

echo [5/6] Building and running full Taurus Suite v4.2.0 DSP tests...
cl /nologo /O2 /Ob3 /Oi /Ot /Gw /Gy /fp:contract /DNDEBUG /MT /c /Fo:build\test_dsp\bs2b.obj vendor\libbs2b\bs2b.c
if errorlevel 1 exit /b 1
cl /nologo /std:c++20 /MP /O2 /Ob3 /Oi /Ot /Gw /Gy /fp:contract /DNDEBUG /MT /EHsc /W4 /wd4324 /DNOMINMAX /DUNICODE /D_UNICODE /DWIN32_LEAN_AND_MEAN ^
    /Fo:build\test_dsp\ /Fe:build\test_dsp.exe ^
    tests\test_dsp.cpp src\log_util.cpp src\dsp_config.cpp src\reverb_dsp.cpp src\audio_dsp.cpp build\test_dsp\bs2b.obj ^
    /link shell32.lib ole32.lib
if errorlevel 1 exit /b 1

build\test_dsp.exe
if errorlevel 1 exit /b 1

echo [6/6] Building and running Lossless anchor, ABX, and parser safety tests...
cl /nologo /std:c++20 /MP /O2 /Ob3 /Oi /Ot /Gw /Gy /fp:contract /DNDEBUG /MT /EHsc /W4 /wd4324 /WX- /DNOMINMAX /DUNICODE /D_UNICODE /DWIN32_LEAN_AND_MEAN ^
    /Fo:build\test_lossless\ /Fe:build\test_lossless.exe ^
    tests\test_lossless.cpp src\log_util.cpp src\lossless_engine.cpp ^
    /link shell32.lib ole32.lib
if errorlevel 1 exit /b 1

build\test_lossless.exe
if errorlevel 1 exit /b 1

echo Build and full v4.2.0 DSP + Lossless verification succeeded: build\version.dll + build\avrt.dll
endlocal
