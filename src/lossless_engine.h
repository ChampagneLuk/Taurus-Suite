#pragma once
#include <cstdint>
#include <string>
#include <vector>

namespace taurus {

struct LosslessFileInfo {
    std::string name;      // Display / lookup key (unique filename or "[dir#N] filename")
    std::string folder;    // Source folder tag ("default" or extra folder path)
    bool deletable = true; // Only true for files inside %APPDATA%\TaurusReverb\lossless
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
    int abxMode = 0;             // C6: 0=Normal, 1=ForceSpotifyDry, 2=ForceLossless
    std::string error;
};

// Returns primary lossless directory (%APPDATA%\TaurusReverb\lossless on Windows).
std::wstring GetLosslessDirectory();

// C3: Multi-folder extra local/NAS directories persisted in extra_lossless_dirs.txt.
std::vector<std::string> GetExtraLosslessDirs();
bool SetExtraLosslessDirs(const std::vector<std::string>& dirs);

// Scans primary + extra directories for .flac and .wav files with header metadata.
std::vector<LosslessFileInfo> ListLosslessFiles();

// Starts asynchronous capture + cross-correlation anchor + streaming PCM replacement for `filename`.
bool StartLosslessAnchor(const std::string& filename, double hintSec);

// Stops active replacement / cancels pending anchor cleanly.
void StopLossless();

// Deletes a file inside the primary lossless directory ONLY (never deletes files in external user/NAS dirs).
bool DeleteLosslessFile(const std::string& filename);

// Sets analog varispeed playback rate (0.5..2.0x; 1.0 = exact sync) for active Lossless FLAC/WAV.
void SetLosslessSpeed(float speed);

// C6: Instant lock-free Blind ABX toggle (0=Normal, 1=ForceSpotifyDry, 2=ForceLossless).
void SetLosslessAbxMode(int mode);
int GetLosslessAbxMode();

// Called on audio render thread BEFORE TaurusDspChain runs.
void ProcessLosslessOnAudioThread(float* interleaved, uint32_t frames, uint32_t strideChannels,
                                  double sampleRate, uint64_t sourceEpoch, uint64_t sourceFrame,
                                  bool inputIsSilent);

// Called on IAudioClient::Reset (e.g. seek) so stale anchors detach cleanly.
void NotifyLosslessSourceReset(uint64_t newEpoch);

// Thread-safe status snapshot for GET /api/state.
LosslessStatus ReadLosslessStatus();

// Lock-free fast check for audio thread (gates timeStretchPreservePitch).
bool IsLosslessPlaying();

// Lock-free active lossless bit depth (0 when inactive, paused, or ABX Force Original; else 16/24/32).
uint32_t GetLosslessActiveBitDepth();

} // namespace taurus
