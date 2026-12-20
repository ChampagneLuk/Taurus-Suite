#pragma once
#include <cstdint>
#include <string>
#include <vector>

namespace taurus {

constexpr uint16_t kWebJamPort = 49732;

// Starts or stops the LAN Web Jam HTTP server on 0.0.0.0:49732.
bool SetWebJamRunning(bool enabled);
bool IsWebJamRunning();

// Returns local IPv4 LAN URLs (e.g. "http://192.168.1.42:49732").
std::vector<std::string> GetWebJamUrls();

// Updates the JSON snapshot pushed from Spicetify (track title, artist, art, position, duration, paused, volume, lyric).
void UpdateWebJamTrackState(const std::string& jsonState);
std::string GetWebJamTrackState();

// Remote guest command queue (drained by Spicetify via GET /api/jam/commands).
void PushWebJamCommand(const std::string& jsonCmd);
inline void EnqueueWebJamCommandJson(const std::string& jsonCmd) { PushWebJamCommand(jsonCmd); }
std::string DrainWebJamCommandsJson();

// Shared Listen Together room chat + live room & audio listener counts.
void PushWebJamChat(const std::string& user, const std::string& text);
std::string GetWebJamChatJson();
int GetWebJamStreamClients();
int GetWebJamOnlineGuests();

// LAN / Tunnel Audio Streaming (GET /stream.pcm & GET /stream.wav on Web Jam server)
void SetLanStreamEnabled(bool enabled);
void PublishLanStreamSamples(const float* interleaved, uint32_t frames, uint32_t stride, uint32_t sampleRate);

} // namespace taurus
