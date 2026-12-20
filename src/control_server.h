#pragma once
#include "dsp_config.h"
#include <cstdint>

namespace taurus {

constexpr uint16_t kControlPort = 49731;

void LoadConfigFromDisk(AtomicAudioConfig* cfg);
void SaveConfigToDisk(const TaurusAudioConfig& cfg);
bool StartControlServer(AtomicAudioConfig* cfg);
void StopControlServer();

} // namespace taurus
