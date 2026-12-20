cmake_minimum_required(VERSION 3.20)
project(TaurusSuiteMacOS LANGUAGES C CXX OBJCXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_OBJCXX_STANDARD 20)
set(CMAKE_OBJCXX_STANDARD_REQUIRED ON)
set(CMAKE_OSX_DEPLOYMENT_TARGET "14.2" CACHE STRING "Minimum macOS version for CoreAudio Process Taps")
set(CMAKE_OSX_ARCHITECTURES "arm64;x86_64" CACHE STRING "Universal Apple Silicon + Intel binary")

set(TAURUS_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/..")

set(TAURUS_CORE_SOURCES
    "${TAURUS_ROOT}/src/log_util.cpp"
    "${TAURUS_ROOT}/src/dsp_config.cpp"
    "${TAURUS_ROOT}/src/reverb_dsp.cpp"
    "${TAURUS_ROOT}/src/audio_dsp.cpp"
    "${TAURUS_ROOT}/src/lossless_engine.cpp"
    "${TAURUS_ROOT}/vendor/libbs2b/bs2b.c"
)

add_executable(taurus-audio-daemon
    taurus_coreaudio_daemon.mm
    ${TAURUS_CORE_SOURCES}
)

target_include_directories(taurus-audio-daemon PRIVATE
    "${TAURUS_ROOT}/src"
    "${TAURUS_ROOT}/vendor"
)

target_compile_options(taurus-audio-daemon PRIVATE
    $<$<COMPILE_LANGUAGE:OBJCXX>:-fobjc-arc>
    -O2
    -Wall
    -Wextra
    -Wno-unused-parameter
)

target_link_options(taurus-audio-daemon PRIVATE
    -Wl,-sectcreate,__TEXT,__info_plist,${CMAKE_CURRENT_SOURCE_DIR}/Info.plist
)

target_link_libraries(taurus-audio-daemon PRIVATE
    "-framework CoreAudio"
    "-framework AudioToolbox"
    "-framework Cocoa"
    "-framework Foundation"
    "-framework Accelerate"
)

# Portable C++20 DSP unit test executable (runs natively on macOS CI runner)
add_executable(test_dsp
    "${TAURUS_ROOT}/tests/test_dsp.cpp"
    "${TAURUS_ROOT}/src/log_util.cpp"
    "${TAURUS_ROOT}/src/dsp_config.cpp"
    "${TAURUS_ROOT}/src/reverb_dsp.cpp"
    "${TAURUS_ROOT}/src/audio_dsp.cpp"
    "${TAURUS_ROOT}/vendor/libbs2b/bs2b.c"
)
target_include_directories(test_dsp PRIVATE "${TAURUS_ROOT}/src" "${TAURUS_ROOT}/vendor")
target_compile_options(test_dsp PRIVATE -O2 -Wall -Wextra -Wno-unused-parameter)
