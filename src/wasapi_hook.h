#pragma once
#include "dsp_config.h"
#include <cstdint>

namespace taurus {

struct WasapiTelemetry {
    bool hookInstalled = false;
    bool exclusiveActive = false; // M5: true when Bit-Perfect WASAPI Exclusive stream is active
    uint32_t activeStreams = 0;
    uint32_t sampleRate = 0;
    uint32_t channels = 0;
    uint32_t bitsPerSample = 0;
    bool isFloat = false;
    bool tailActive = false;
    uint64_t framesProcessed = 0;
    uint64_t callbackCount = 0;
    uint32_t lastProcessUs = 0;
};

// Installs WASAPI COM vtable hooks inside the current process (Spotify.exe only).
bool InstallWasapiHooks(AtomicAudioConfig* cfg);

// Restores original COM vtable entries with in-flight quiescence (safe on clean shutdown).
void UninstallWasapiHooks();

// Thread-safe snapshot of live WASAPI audio telemetry.
WasapiTelemetry ReadWasapiTelemetry();

} // namespace taurus
