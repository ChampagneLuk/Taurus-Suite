#pragma once
#include <cstdint>
#include <string>
#include <vector>

namespace taurus {

struct LosslessFileInfo {
    std::string name;
    uint64_t sizeBytes = 0;
    uint32_t sampleRate = 0;
    uint32_t bitDepth = 0;
    uint32_t channels = 0;
    double durationSec = 0.0;
};

struct LosslessStatus {
    bool active = false;         // True while decoded FLAC PCM is replacing Spotify audio
    std::string state = "idle";  // idle | capturing | matching | playing | no_match | error
    std::string file;
    uint32_t fileSampleRate = 0;
    uint32_t fileBitDepth = 0;
    uint32_t fileChannels = 0;
    float matchScore = 0.0f;
    float gain = 1.0f;
    double replacedSec = 0.0;
    double filePosSec = 0.0;
    std::string error;
};

// Returns %APPDATA%\TaurusReverb\lossless (creates directory if needed).
std::wstring GetLosslessDirectory();

// Scans %APPDATA%\TaurusReverb\lossless for .flac and .wav files with header metadata.
std::vector<LosslessFileInfo> ListLosslessFiles();

// Starts asynchronous capture + cross-correlation anchor + streaming PCM replacement for `filename`.
// hintSec < 0 searches the whole file; otherwise searches [hintSec - 12, hintSec + 15] first with full fallback.
bool StartLosslessAnchor(const std::string& filename, double hintSec);

// Stops active replacement / cancels pending anchor cleanly.
void StopLossless();

// Deletes a file inside %APPDATA%\TaurusReverb\lossless safely (stops playback if active on it).
bool DeleteLosslessFile(const std::string& filename);

// Sets analog varispeed playback rate (0.5..2.0x; 1.0 = exact sync) for active Lossless FLAC/WAV.
void SetLosslessSpeed(float speed);

// Called on WASAPI audio render thread BEFORE TaurusDspChain runs.
// Captures mono reference frames when armed, and smoothly substitutes aligned FLAC PCM when locked.
void ProcessLosslessOnAudioThread(float* interleaved, uint32_t frames, uint32_t strideChannels,
                                  double sampleRate, uint64_t sourceEpoch, uint64_t sourceFrame,
                                  bool inputIsSilent);

// Called on IAudioClient::Reset (e.g. seek) so stale anchors detach cleanly.
void NotifyLosslessSourceReset(uint64_t newEpoch);

// Thread-safe status snapshot for GET /api/state.
LosslessStatus ReadLosslessStatus();

} // namespace taurus
