#pragma once
#include "dsp_config.h"
#include <cstdint>

namespace taurus {

constexpr uint16_t kControlPort = 49731;

bool LoadConfigFromDisk(AtomicAudioConfig* cfg);
void SaveConfigToDisk(const TaurusAudioConfig& cfg);
bool StartControlServer(AtomicAudioConfig* cfg);
void StopControlServer();

// Processes Mystify extension storage JSON (taurus_dsp_patch / taurus_track / taurus_cmd / taurus_automix).
void ProcessMystifyBridgeJson(AtomicAudioConfig* cfg, const std::string& storageJson, bool initialLoad);

} // namespace taurus
