@echo off
setlocal enabledelayedexpansion

call "C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
if errorlevel 1 exit /b 1

if not exist build mkdir build

echo [1/5] Generating built-in HRIR impulse responses...
python scripts\gen_hrir.py
if errorlevel 1 exit /b 1

echo [2/5] Assembling version_proxy.asm and compiling libbs2b...
ml64 /nologo /c /Fo build\version_proxy.obj src\version_proxy.asm
if errorlevel 1 exit /b 1

cl /nologo /O2 /MT /guard:cf /c /Fo:build\bs2b.obj vendor\libbs2b\bs2b.c
if errorlevel 1 exit /b 1

echo [3/5] Compiling and linking Taurus Suite v4.0 version.dll (x64, /O2, /MT, /guard:cf)...
cl /nologo /std:c++20 /O2 /MT /EHsc /W4 /WX- /guard:cf /DNOMINMAX /DUNICODE /D_UNICODE /DWIN32_LEAN_AND_MEAN ^
    /Fo:build\ /Fe:build\version.dll ^
    src\dllmain.cpp src\log_util.cpp src\dsp_config.cpp src\reverb_dsp.cpp src\audio_dsp.cpp src\lossless_engine.cpp src\system_features.cpp src\wasapi_hook.cpp src\web_jam.cpp src\control_server.cpp ^
    build\version_proxy.obj build\bs2b.obj ^
    /link /DLL /DEF:src\version.def /GUARD:CF /OPT:REF /OPT:ICF ^
    ole32.lib uuid.lib shell32.lib ws2_32.lib iphlpapi.lib advapi32.lib user32.lib gdi32.lib gdiplus.lib winhttp.lib psapi.lib
if errorlevel 1 exit /b 1

echo [4/5] Building and running full Taurus Suite v4.0 DSP tests...
cl /nologo /std:c++20 /O2 /MT /EHsc /W4 /DNOMINMAX /DUNICODE /D_UNICODE /DWIN32_LEAN_AND_MEAN ^
    /Fo:build\ /Fe:build\test_dsp.exe ^
    tests\test_dsp.cpp src\log_util.cpp src\dsp_config.cpp src\reverb_dsp.cpp src\audio_dsp.cpp build\bs2b.obj
if errorlevel 1 exit /b 1

build\test_dsp.exe
if errorlevel 1 exit /b 1

echo [5/5] Building and running Lossless anchor, ABX, and parser safety tests...
cl /nologo /std:c++20 /O2 /MT /EHsc /W4 /WX- /DNOMINMAX /DUNICODE /D_UNICODE /DWIN32_LEAN_AND_MEAN ^
    /Fo:build\ /Fe:build\test_lossless.exe ^
    tests\test_lossless.cpp src\log_util.cpp src\lossless_engine.cpp
if errorlevel 1 exit /b 1

build\test_lossless.exe
if errorlevel 1 exit /b 1

echo Build and full v4.0 DSP + Lossless verification succeeded: build\version.dll
endlocal
