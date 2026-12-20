#pragma once
#include "dsp_config.h"

#include <cstdint>
#include <string>

namespace taurus {

struct SystemTelemetry {
    std::string audioDeviceName;
    bool recording = false;
    bool recordPostDsp = true;
    std::string recordFile;
    double recordSec = 0.0;
    bool duckingActive = false;
    bool discordConnected = false;
    double cacheSizeMb = 0.0;
    double lastTrimFreedMb = 0.0;
};

struct TrackMetadata {
    std::string title;
    std::string artist;
    std::string album;
    std::string cover;
    std::string motionStripUrl;
    std::string qualityBadge;
    std::string dspBadge;
    bool isPlaying = false;
    double positionSec = 0.0;
    double durationSec = 0.0;
};

// Starts background system manager (Hotkeys, Device monitor, Auto-Ducking, Mini-HUD/OSD, Discord RPC, RAM Trimmer).
void StartSystemFeatures(AtomicAudioConfig* cfg);
void StopSystemFeatures();

// Called when Spotify updates current playing track (drives Mini-HUD, OSD Toast, Discord RPC, OBS files).
void UpdateSystemTrackInfo(const TrackMetadata& meta);

// Lock-free audio thread tap for #13 WAV recorder (pre-DSP and post-DSP call sites).
void RecordAudioTap(const float* interleaved, uint32_t frames, uint32_t stride, uint32_t sampleRate, bool isPostDsp);
bool StartAudioRecording(const std::string& baseName, bool postDsp);
void StopAudioRecording();

// #49 RAM Trimmer & #48 Storage Cache Cleaner
double TrimSpotifyWorkingSetMb();
double GetSpotifyCacheSizeMb();
double PruneSpotifyCacheMb(double targetMaxMb);

// #6/#39 Extended Play Log (%APPDATA%\TaurusReverb\playlog.jsonl)
bool AppendPlayLogLine(const std::string& jsonEntry);
std::string ReadPlayLogJsonArray(size_t maxEntries = 2000);

// #45 Transparent OBS Browser Source HTML widget
std::string BuildObsWidgetHtml();
std::string BuildObsJsonStatus();

// Snapshot for GET /api/state
SystemTelemetry ReadSystemTelemetry();

// Queue a playback command from native Mini-HUD buttons back to Spotify (handled via /api/jam/commands).
void PushNativeHudCommand(const std::string& action);

} // namespace taurus
