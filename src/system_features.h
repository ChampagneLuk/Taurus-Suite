#pragma once
#include "dsp_config.h"

#include <cstdint>
#include <string>
#include <vector>

namespace taurus {

struct AudioOutputDevice {
    std::string id;
    std::string name;
    bool isDefault = false;
};

struct SystemTelemetry {
    std::string audioDeviceName;
    std::string audioDeviceId;
    bool recording = false;
    bool recordPostDsp = true;
    std::string recordFile;
    double recordSec = 0.0;
    bool duckingActive = false;
    bool discordConnected = false;
    bool gamingFullscreenActive = false; // G4: fullscreen game/app foreground detected
    bool safeModeActive = false;         // O4: Safe Boot active
    double cacheSizeMb = 0.0;
    double lastTrimFreedMb = 0.0;
    std::string lastSampleFile;          // J6: last captured micro-sample loop WAV
};

struct TrackMetadata {
    std::string title;
    std::string artist;
    std::string album;
    std::string trackUrl;       // F5: https://open.spotify.com/track/...
    std::string lyric;          // F5: optional live synced lyric line
    std::string cover;
    std::string motionStripUrl;
    std::string qualityBadge;
    std::string dspBadge;
    bool isPlaying = false;
    double positionSec = 0.0;
    double durationSec = 0.0;
};

// Starts background system manager (Hotkeys, Device monitor, Auto-Ducking, Mini-HUD/OSD,
// Discord RPC Pro, RAM Trimmer, Gaming Mode, Wallpaper Sync, Win11 Mica/Border, Taskbar Progress).
void StartSystemFeatures(AtomicAudioConfig* cfg);
void StopSystemFeatures();

// O4: Safe mode flag accessor
void SetSafeModeActive(bool active);
bool IsSafeModeActive();

// Called when Spotify updates current playing track.
void UpdateSystemTrackInfo(const TrackMetadata& meta);

// Lock-free audio thread tap for 24-bit WAV recorder (pre-DSP and post-DSP call sites).
void RecordAudioTap(const float* interleaved, uint32_t frames, uint32_t stride, uint32_t sampleRate, bool isPostDsp);
bool StartAudioRecording(const std::string& baseName, bool postDsp);
void StopAudioRecording();

// J6: Lock-free 30-second rolling audio ring tap + 24-bit zero-crossing loop chopper.
void SampleLoopTap(const float* interleaved, uint32_t frames, uint32_t stride, uint32_t sampleRate);
std::string CaptureLoopSampleWav(int bars, double bpm, const std::string& baseName);

// M4: Enumerate and switch default Windows audio render output device.
std::vector<AudioOutputDevice> ListAudioOutputDevices();
bool SwitchAudioOutputDevice(const std::string& deviceId);

// RAM Trimmer & Storage Cache Cleaner
double TrimSpotifyWorkingSetMb();
double GetSpotifyCacheSizeMb();
double PruneSpotifyCacheMb(double targetMaxMb);

// Extended Play Log (%APPDATA%\TaurusReverb\playlog.jsonl)
bool AppendPlayLogLine(const std::string& jsonEntry);
std::string ReadPlayLogJsonArray(size_t maxEntries = 2000);

// Transparent OBS Browser Source HTML widget
std::string BuildObsWidgetHtml();
std::string BuildObsJsonStatus();

// Snapshot for GET /api/state
SystemTelemetry ReadSystemTelemetry();

// Queue a playback command from native Mini-HUD / Hotkeys back to Spotify.
void PushNativeHudCommand(const std::string& action);

} // namespace taurus
