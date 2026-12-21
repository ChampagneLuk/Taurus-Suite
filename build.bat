@echo off
setlocal enabledelayedexpansion

call "C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
if errorlevel 1 exit /b 1

if not exist build\dll mkdir build\dll
if not exist build\test_dsp mkdir build\test_dsp
if not exist build\test_lossless mkdir build\test_lossless

echo [1/5] Generating built-in HRIR impulse responses...
python scripts\gen_hrir.py
if errorlevel 1 exit /b 1

echo [2/5] Assembling version_proxy.asm and compiling libbs2b...
ml64 /nologo /c /Fo build\dll\version_proxy.obj src\version_proxy.asm
if errorlevel 1 exit /b 1

cl /nologo /O2 /Ob3 /Oi /Ot /GL /Gw /Gy /fp:contract /DNDEBUG /MT /guard:cf /c /Fo:build\dll\bs2b.obj vendor\libbs2b\bs2b.c
if errorlevel 1 exit /b 1

echo [3/5] Compiling and linking Taurus Suite v4.1 version.dll (x64, /O2 /Ob3 /GL /LTCG /DNDEBUG, /MT, /guard:cf)...
cl /nologo /std:c++20 /MP /O2 /Ob3 /Oi /Ot /GL /Gw /Gy /fp:contract /DNDEBUG /MT /EHsc /W4 /wd4324 /WX- /guard:cf /DNOMINMAX /DUNICODE /D_UNICODE /DWIN32_LEAN_AND_MEAN ^
    /Fo:build\dll\ /Fe:build\version.dll ^
    src\dllmain.cpp src\log_util.cpp src\dsp_config.cpp src\reverb_dsp.cpp src\audio_dsp.cpp src\lossless_engine.cpp src\system_features.cpp src\wasapi_hook.cpp src\web_jam.cpp src\control_server.cpp ^
    build\dll\version_proxy.obj build\dll\bs2b.obj ^
    /link /DLL /LTCG /DEF:src\version.def /GUARD:CF /OPT:REF /OPT:ICF ^
    ole32.lib uuid.lib shell32.lib ws2_32.lib iphlpapi.lib advapi32.lib user32.lib gdi32.lib gdiplus.lib winhttp.lib psapi.lib
if errorlevel 1 exit /b 1

echo [4/5] Building and running full Taurus Suite v4.1 DSP tests...
cl /nologo /O2 /Ob3 /Oi /Ot /Gw /Gy /fp:contract /DNDEBUG /MT /c /Fo:build\test_dsp\bs2b.obj vendor\libbs2b\bs2b.c
if errorlevel 1 exit /b 1
cl /nologo /std:c++20 /MP /O2 /Ob3 /Oi /Ot /Gw /Gy /fp:contract /DNDEBUG /MT /EHsc /W4 /wd4324 /DNOMINMAX /DUNICODE /D_UNICODE /DWIN32_LEAN_AND_MEAN ^
    /Fo:build\test_dsp\ /Fe:build\test_dsp.exe ^
    tests\test_dsp.cpp src\log_util.cpp src\dsp_config.cpp src\reverb_dsp.cpp src\audio_dsp.cpp build\test_dsp\bs2b.obj ^
    /link shell32.lib ole32.lib
if errorlevel 1 exit /b 1

build\test_dsp.exe
if errorlevel 1 exit /b 1

echo [5/5] Building and running Lossless anchor, ABX, and parser safety tests...
cl /nologo /std:c++20 /MP /O2 /Ob3 /Oi /Ot /Gw /Gy /fp:contract /DNDEBUG /MT /EHsc /W4 /wd4324 /WX- /DNOMINMAX /DUNICODE /D_UNICODE /DWIN32_LEAN_AND_MEAN ^
    /Fo:build\test_lossless\ /Fe:build\test_lossless.exe ^
    tests\test_lossless.cpp src\log_util.cpp src\lossless_engine.cpp ^
    /link shell32.lib ole32.lib
if errorlevel 1 exit /b 1

build\test_lossless.exe
if errorlevel 1 exit /b 1

echo Build and full v4.1 DSP + Lossless verification succeeded: build\version.dll
endlocal
