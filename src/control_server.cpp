#include "control_server.h"
#include "audio_dsp.h"
#include "log_util.h"
#include "lossless_engine.h"
#include "reverb_dsp.h"
#include "system_features.h"
#include "wasapi_hook.h"
#include "web_jam.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>

#include <atomic>
#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <sstream>
#include <string>
#include <vector>

namespace taurus {

namespace {

AtomicAudioConfig* g_serverCfg = nullptr;
std::atomic<bool> g_stopFlag{false};
SOCKET g_listenSock = INVALID_SOCKET;
HANDLE g_serverThread = nullptr;

std::string JsonEscape(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 8);
    for (char ch : s) {
        if (ch == '"' || ch == '\\') { out.push_back('\\'); out.push_back(ch); }
        else if (static_cast<unsigned char>(ch) >= 32) out.push_back(ch);
    }
    return out;
}

bool ExtractJsonBool(const std::string& json, const char* key, bool& out) {
    std::string needle = std::string("\"") + key + "\"";
    size_t pos = json.find(needle);
    if (pos == std::string::npos) return false;
    pos = json.find(':', pos + needle.size());
    if (pos == std::string::npos) return false;
    ++pos;
    while (pos < json.size() && std::isspace(static_cast<unsigned char>(json[pos]))) ++pos;
    if (json.compare(pos, 4, "true") == 0) { out = true; return true; }
    if (json.compare(pos, 5, "false") == 0) { out = false; return true; }
    return false;
}

bool ExtractJsonNumber(const std::string& json, const char* key, double& out) {
    std::string needle = std::string("\"") + key + "\"";
    size_t pos = json.find(needle);
    if (pos == std::string::npos) return false;
    pos = json.find(':', pos + needle.size());
    if (pos == std::string::npos) return false;
    ++pos;
    while (pos < json.size() && std::isspace(static_cast<unsigned char>(json[pos]))) ++pos;
    if (pos >= json.size()) return false;
    char* end = nullptr;
    double val = std::strtod(json.c_str() + pos, &end);
    if (end == json.c_str() + pos || !std::isfinite(val)) return false;
    out = val;
    return true;
}

bool ExtractJsonString(const std::string& json, const char* key, std::string& out) {
    std::string needle = std::string("\"") + key + "\"";
    size_t pos = json.find(needle);
    if (pos == std::string::npos) return false;
    pos = json.find(':', pos + needle.size());
    if (pos == std::string::npos) return false;
    pos = json.find('"', pos + 1);
    if (pos == std::string::npos) return false;
    ++pos;
    std::string res;
    while (pos < json.size() && json[pos] != '"') {
        if (json[pos] == '\\' && pos + 1 < json.size()) ++pos;
        res.push_back(json[pos++]);
    }
    out = res;
    return true;
}

bool ExtractJsonFloatArray(const std::string& json, const char* key, float* out, int count) {
    std::string needle = std::string("\"") + key + "\"";
    size_t pos = json.find(needle);
    if (pos == std::string::npos) return false;
    pos = json.find('[', pos + needle.size());
    if (pos == std::string::npos) return false;
    size_t endPos = json.find(']', pos + 1);
    if (endPos == std::string::npos) return false;
    const char* p = json.c_str() + pos + 1;
    const char* lim = json.c_str() + endPos;
    int idx = 0;
    while (p < lim && idx < count) {
        while (p < lim && (std::isspace(static_cast<unsigned char>(*p)) || *p == ',')) ++p;
        if (p >= lim) break;
        char* next = nullptr;
        double v = std::strtod(p, &next);
        if (next == p) break;
        if (std::isfinite(v)) out[idx] = static_cast<float>(v);
        ++idx;
        p = next;
    }
    return idx > 0;
}

std::string SerializeConfigJson(const TaurusAudioConfig& c) {
    std::ostringstream os;
    auto B = [](bool v) { return v ? "true" : "false"; };
    os << "{\n"
       << "  \"masterEnabled\": " << B(c.masterEnabled) << ",\n"
       << "  \"reverbEnabled\": " << B(c.reverbEnabled) << ",\n"
       << "  \"reverbPreset\": " << c.reverbPreset << ",\n"
       << "  \"reverbAmount\": " << c.reverbAmount << ",\n"
       << "  \"reverbDecayScale\": " << c.reverbDecayScale << ",\n"
       << "  \"reverbDamping\": " << c.reverbDamping << ",\n"
       << "  \"reverbWidth\": " << c.reverbWidth << ",\n"
       << "  \"spatialEnabled\": " << B(c.spatialEnabled) << ",\n"
       << "  \"spatialWidth\": " << c.spatialWidth << ",\n"
       << "  \"spatialDepth\": " << c.spatialDepth << ",\n"
       << "  \"spatialVocalFocus\": " << c.spatialVocalFocus << ",\n"
       << "  \"wideEnabled\": " << B(c.wideEnabled) << ",\n"
       << "  \"wideLevel\": " << c.wideLevel << ",\n"
       << "  \"crossfeedEnabled\": " << B(c.crossfeedEnabled) << ",\n"
       << "  \"crossfeedPreset\": " << c.crossfeedPreset << ",\n"
       << "  \"bassEnabled\": " << B(c.bassEnabled) << ",\n"
       << "  \"bassGainDb\": " << c.bassGainDb << ",\n"
       << "  \"eqEnabled\": " << B(c.eqEnabled) << ",\n"
       << "  \"eqGains\": [";
    for (int i = 0; i < kEqBandCount; ++i) { if (i > 0) os << ","; os << c.eqGains[i]; }
    os << "],\n"
       << "  \"tubeEnabled\": " << B(c.tubeEnabled) << ",\n"
       << "  \"tubeDriveDb\": " << c.tubeDriveDb << ",\n"
       << "  \"pan8DEnabled\": " << B(c.pan8DEnabled) << ",\n"
       << "  \"pan8DPattern\": " << c.pan8DPattern << ",\n"
       << "  \"pan8DSpeedHz\": " << c.pan8DSpeedHz << ",\n"
       << "  \"pan8DDepth\": " << c.pan8DDepth << ",\n"
       << "  \"convolverEnabled\": " << B(c.convolverEnabled) << ",\n"
       << "  \"convolverFile\": \"" << JsonEscape(c.convolverFile) << "\",\n"
       << "  \"convolverMix\": " << c.convolverMix << ",\n"
       << "  \"vocalEnabled\": " << B(c.vocalEnabled) << ",\n"
       << "  \"vocalLevel\": " << c.vocalLevel << ",\n"
       << "  \"pitchEnabled\": " << B(c.pitchEnabled) << ",\n"
       << "  \"pitchSemitones\": " << c.pitchSemitones << ",\n"
       << "  \"losslessSpeed\": " << c.losslessSpeed << ",\n"
       << "  \"nightModeEnabled\": " << B(c.nightModeEnabled) << ",\n"
       << "  \"nightModeAmount\": " << c.nightModeAmount << ",\n"
       << "  \"multibandEnabled\": " << B(c.multibandEnabled) << ",\n"
       << "  \"multibandDrive\": " << c.multibandDrive << ",\n"
       << "  \"djFilter\": " << c.djFilter << ",\n"
       << "  \"exciterEnabled\": " << B(c.exciterEnabled) << ",\n"
       << "  \"exciterDrive\": " << c.exciterDrive << ",\n"
       << "  \"exciterFreqHz\": " << c.exciterFreqHz << ",\n"
       << "  \"lofiEnabled\": " << B(c.lofiEnabled) << ",\n"
       << "  \"lofiWowFlutter\": " << c.lofiWowFlutter << ",\n"
       << "  \"lofiCrackle\": " << c.lofiCrackle << ",\n"
       << "  \"lofiWarmth\": " << c.lofiWarmth << ",\n"
       << "  \"monoMode\": " << B(c.monoMode) << ",\n"
       << "  \"swapLR\": " << B(c.swapLR) << ",\n"
       << "  \"invertPhaseL\": " << B(c.invertPhaseL) << ",\n"
       << "  \"invertPhaseR\": " << B(c.invertPhaseR) << ",\n"
       << "  \"subsonicHz\": " << c.subsonicHz << ",\n"
       << "  \"deesserEnabled\": " << B(c.deesserEnabled) << ",\n"
       << "  \"deesserAmount\": " << c.deesserAmount << ",\n"
       << "  \"subBassEnabled\": " << B(c.subBassEnabled) << ",\n"
       << "  \"subBassLevel\": " << c.subBassLevel << ",\n"
       << "  \"smartGainEnabled\": " << B(c.smartGainEnabled) << ",\n"
       << "  \"smartGainTargetLufs\": " << c.smartGainTargetLufs << ",\n"
       << "  \"trackGainDb\": " << c.trackGainDb << ",\n"
       << "  \"smoothFadeEnabled\": " << B(c.smoothFadeEnabled) << ",\n"
       << "  \"smoothFadeMs\": " << c.smoothFadeMs << ",\n"
       << "  \"trimSilenceEnabled\": " << B(c.trimSilenceEnabled) << ",\n"
       << "  \"trimSilenceDb\": " << c.trimSilenceDb << ",\n"
       << "  \"trimSilenceSec\": " << c.trimSilenceSec << ",\n"
       << "  \"exclusiveMode\": " << B(c.exclusiveMode) << ",\n"
       << "  \"ambientEnabled\": " << B(c.ambientEnabled) << ",\n"
       << "  \"ambientMaster\": " << c.ambientMaster << ",\n"
       << "  \"ambientRain\": " << c.ambientRain << ",\n"
       << "  \"ambientFire\": " << c.ambientFire << ",\n"
       << "  \"ambientOcean\": " << c.ambientOcean << ",\n"
       << "  \"ambientBrown\": " << c.ambientBrown << ",\n"
       << "  \"ambientCafe\": " << c.ambientCafe << ",\n"
       << "  \"balance\": " << c.balance << ",\n"
       << "  \"outputGainDb\": " << c.outputGainDb << ",\n"
       << "  \"webJamEnabled\": " << B(c.webJamEnabled) << ",\n"
       << "  \"lanStreamEnabled\": " << B(c.lanStreamEnabled) << ",\n"
       << "  \"hotkeysEnabled\": " << B(c.hotkeysEnabled) << ",\n"
       << "  \"duckEnabled\": " << B(c.duckEnabled) << ",\n"
       << "  \"duckAmountDb\": " << c.duckAmountDb << ",\n"
       << "  \"miniHudEnabled\": " << B(c.miniHudEnabled) << ",\n"
       << "  \"osdToastEnabled\": " << B(c.osdToastEnabled) << ",\n"
       << "  \"discordRpcEnabled\": " << B(c.discordRpcEnabled) << ",\n"
       << "  \"ramTrimmerEnabled\": " << B(c.ramTrimmerEnabled) << "\n"
       << "}\n";
    return os.str();
}

std::string SerializeLosslessFilesJson(const std::vector<LosslessFileInfo>& files) {
    std::ostringstream os;
    os << "[";
    for (size_t i = 0; i < files.size(); ++i) {
        const auto& f = files[i];
        if (i > 0) os << ",";
        os << "{\"name\":\"" << JsonEscape(f.name) << "\","
           << "\"sizeBytes\":" << f.sizeBytes << ","
           << "\"sampleRate\":" << f.sampleRate << ","
           << "\"bitDepth\":" << f.bitDepth << ","
           << "\"channels\":" << f.channels << ","
           << "\"durationSec\":" << f.durationSec << "}";
    }
    os << "]";
    return os.str();
}

std::string SerializeLosslessStatusJson(bool includeFiles) {
    LosslessStatus ls = ReadLosslessStatus();
    std::ostringstream os;
    os << "{"
       << "\"active\":" << (ls.active ? "true" : "false") << ","
       << "\"state\":\"" << JsonEscape(ls.state) << "\","
       << "\"file\":\"" << JsonEscape(ls.file) << "\","
       << "\"fileSampleRate\":" << ls.fileSampleRate << ","
       << "\"fileBitDepth\":" << ls.fileBitDepth << ","
       << "\"fileChannels\":" << ls.fileChannels << ","
       << "\"matchScore\":" << ls.matchScore << ","
       << "\"gain\":" << ls.gain << ","
       << "\"replacedSec\":" << ls.replacedSec << ","
       << "\"filePosSec\":" << ls.filePosSec << ","
       << "\"error\":\"" << JsonEscape(ls.error) << "\"";
    if (includeFiles) os << ",\"files\":" << SerializeLosslessFilesJson(ListLosslessFiles());
    os << "}";
    return os.str();
}

std::string SerializeStateJson(const TaurusAudioConfig& c) {
    WasapiTelemetry t = ReadWasapiTelemetry();
    SystemTelemetry st = ReadSystemTelemetry();
    auto irFiles = ListIrFiles();
    auto jamUrls = GetWebJamUrls();

    std::ostringstream os;
    os << "{";
    os << "\"version\":\"3.1.0\",";
    os << "\"config\":" << SerializeConfigJson(c) << ",";
    os << "\"telemetry\":{"
       << "\"hookInstalled\":" << (t.hookInstalled ? "true" : "false") << ","
       << "\"activeStreams\":" << t.activeStreams << ","
       << "\"sampleRate\":" << t.sampleRate << ","
       << "\"channels\":" << t.channels << ","
       << "\"bitsPerSample\":" << t.bitsPerSample << ","
       << "\"isFloat\":" << (t.isFloat ? "true" : "false") << ","
       << "\"tailActive\":" << (t.tailActive ? "true" : "false") << ","
       << "\"framesProcessed\":" << t.framesProcessed << ","
       << "\"callbackCount\":" << t.callbackCount << ","
       << "\"lastProcessUs\":" << t.lastProcessUs
       << "},";
    os << "\"system\":{"
       << "\"audioDeviceName\":\"" << JsonEscape(st.audioDeviceName) << "\","
       << "\"recording\":" << (st.recording ? "true" : "false") << ","
       << "\"recordPostDsp\":" << (st.recordPostDsp ? "true" : "false") << ","
       << "\"recordFile\":\"" << JsonEscape(st.recordFile) << "\","
       << "\"recordSec\":" << st.recordSec << ","
       << "\"duckingActive\":" << (st.duckingActive ? "true" : "false") << ","
       << "\"discordConnected\":" << (st.discordConnected ? "true" : "false") << ","
       << "\"cacheSizeMb\":" << st.cacheSizeMb << ","
       << "\"lastTrimFreedMb\":" << st.lastTrimFreedMb
       << "},";
    os << "\"presets\":[";
    for (int i = 0; i < kReverbPresetCount; ++i) {
        const auto& p = GetReverbPreset(i);
        if (i > 0) os << ",";
        os << "{\"index\":" << i << ",\"id\":\"" << p.id << "\",\"name\":\"" << p.name
           << "\",\"mix\":" << p.mixPercent << ",\"decay\":" << p.decaySec
           << ",\"decayHigh\":" << p.decayHighSec << "}";
    }
    os << "],";
    os << "\"eqFrequencies\":[";
    for (int i = 0; i < kEqBandCount; ++i) { if (i > 0) os << ","; os << kEqFrequencies[i]; }
    os << "],";
    os << "\"irFiles\":[";
    for (size_t i = 0; i < irFiles.size(); ++i) { if (i > 0) os << ","; os << "\"" << JsonEscape(irFiles[i]) << "\""; }
    os << "],";
    os << "\"lossless\":" << SerializeLosslessStatusJson(false) << ",";
    os << "\"webJam\":{\"running\":" << (IsWebJamRunning() ? "true" : "false") << ",\"urls\":[";
    for (size_t i = 0; i < jamUrls.size(); ++i) { if (i > 0) os << ","; os << "\"" << JsonEscape(jamUrls[i]) << "\""; }
    os << "]}}";
    return os.str();
}

std::string SerializeSpectrumJson() {
    SpectrumSnapshot sp = ComputeLiveSpectrum();
    std::ostringstream os;
    os << "{\"sampleRate\":" << sp.sampleRate
       << ",\"rms\":" << sp.rms
       << ",\"peak\":" << sp.peak
       << ",\"vuL\":" << sp.vuL
       << ",\"vuR\":" << sp.vuR
       << ",\"lufs\":" << sp.lufs
       << ",\"truePeakDb\":" << sp.truePeakDb
       << ",\"bpm\":" << sp.bpm
       << ",\"silenceSec\":" << sp.silenceSec
       << ",\"duckGain\":" << sp.duckGain
       << ",\"bands\":[";
    for (uint32_t i = 0; i < kSpectrumBins; ++i) { if (i > 0) os << ","; os << sp.bands[i]; }
    os << "],\"waveform\":[";
    for (uint32_t i = 0; i < kOscilloscopePoints; ++i) { if (i > 0) os << ","; os << sp.waveform[i]; }
    os << "]}";
    return os.str();
}

void ApplyJsonPatch(const std::string& body, AtomicAudioConfig* cfg, bool persist) {
    TaurusAudioConfig c = cfg->Load();
    bool b = false;
    double d = 0.0;
    std::string s;

    if (ExtractJsonBool(body, "masterEnabled", b)) c.masterEnabled = b;
    if (ExtractJsonBool(body, "enabled", b)) c.reverbEnabled = b;
    if (ExtractJsonBool(body, "reverbEnabled", b)) c.reverbEnabled = b;
    if (ExtractJsonNumber(body, "preset", d)) c.reverbPreset = static_cast<int>(std::lround(d));
    if (ExtractJsonNumber(body, "reverbPreset", d)) c.reverbPreset = static_cast<int>(std::lround(d));
    if (ExtractJsonNumber(body, "amount", d)) c.reverbAmount = static_cast<float>(d);
    if (ExtractJsonNumber(body, "reverbAmount", d)) c.reverbAmount = static_cast<float>(d);
    if (ExtractJsonNumber(body, "decayScale", d)) c.reverbDecayScale = static_cast<float>(d);
    if (ExtractJsonNumber(body, "reverbDecayScale", d)) c.reverbDecayScale = static_cast<float>(d);
    if (ExtractJsonNumber(body, "damping", d)) c.reverbDamping = static_cast<float>(d);
    if (ExtractJsonNumber(body, "reverbDamping", d)) c.reverbDamping = static_cast<float>(d);
    if (ExtractJsonNumber(body, "width", d)) c.reverbWidth = static_cast<float>(d);
    if (ExtractJsonNumber(body, "reverbWidth", d)) c.reverbWidth = static_cast<float>(d);

    if (ExtractJsonBool(body, "spatialEnabled", b)) c.spatialEnabled = b;
    if (ExtractJsonNumber(body, "spatialWidth", d)) c.spatialWidth = static_cast<float>(d);
    if (ExtractJsonNumber(body, "spatialDepth", d)) c.spatialDepth = static_cast<float>(d);
    if (ExtractJsonNumber(body, "spatialVocalFocus", d)) c.spatialVocalFocus = static_cast<float>(d);

    if (ExtractJsonBool(body, "wideEnabled", b)) c.wideEnabled = b;
    if (ExtractJsonNumber(body, "wideLevel", d)) c.wideLevel = static_cast<float>(d);

    if (ExtractJsonBool(body, "crossfeedEnabled", b)) c.crossfeedEnabled = b;
    if (ExtractJsonNumber(body, "crossfeedPreset", d)) c.crossfeedPreset = static_cast<int>(std::lround(d));

    if (ExtractJsonBool(body, "bassEnabled", b)) c.bassEnabled = b;
    if (ExtractJsonNumber(body, "bassGainDb", d)) c.bassGainDb = static_cast<float>(d);

    if (ExtractJsonBool(body, "eqEnabled", b)) c.eqEnabled = b;
    ExtractJsonFloatArray(body, "eqGains", c.eqGains, kEqBandCount);

    if (ExtractJsonBool(body, "tubeEnabled", b)) c.tubeEnabled = b;
    if (ExtractJsonNumber(body, "tubeDriveDb", d)) c.tubeDriveDb = static_cast<float>(d);

    if (ExtractJsonBool(body, "pan8DEnabled", b)) c.pan8DEnabled = b;
    if (ExtractJsonNumber(body, "pan8DPattern", d)) c.pan8DPattern = static_cast<int>(std::lround(d));
    if (ExtractJsonNumber(body, "pan8DSpeedHz", d)) c.pan8DSpeedHz = static_cast<float>(d);
    if (ExtractJsonNumber(body, "pan8DDepth", d)) c.pan8DDepth = static_cast<float>(d);

    if (ExtractJsonBool(body, "convolverEnabled", b)) c.convolverEnabled = b;
    if (ExtractJsonString(body, "convolverFile", s)) {
        std::memset(c.convolverFile, 0, sizeof(c.convolverFile));
        size_t copyLen = (s.size() < sizeof(c.convolverFile) - 1) ? s.size() : (sizeof(c.convolverFile) - 1);
        std::memcpy(c.convolverFile, s.data(), copyLen);
    }
    if (ExtractJsonNumber(body, "convolverMix", d)) c.convolverMix = static_cast<float>(d);

    if (ExtractJsonBool(body, "vocalEnabled", b)) c.vocalEnabled = b;
    if (ExtractJsonNumber(body, "vocalLevel", d)) c.vocalLevel = static_cast<float>(d);
    if (ExtractJsonBool(body, "pitchEnabled", b)) c.pitchEnabled = b;
    if (ExtractJsonNumber(body, "pitchSemitones", d)) c.pitchSemitones = static_cast<float>(d);
    if (ExtractJsonNumber(body, "losslessSpeed", d)) c.losslessSpeed = static_cast<float>(d);

    if (ExtractJsonBool(body, "nightModeEnabled", b)) c.nightModeEnabled = b;
    if (ExtractJsonNumber(body, "nightModeAmount", d)) c.nightModeAmount = static_cast<float>(d);
    if (ExtractJsonBool(body, "multibandEnabled", b)) c.multibandEnabled = b;
    if (ExtractJsonNumber(body, "multibandDrive", d)) c.multibandDrive = static_cast<float>(d);
    if (ExtractJsonNumber(body, "djFilter", d)) c.djFilter = static_cast<float>(d);

    if (ExtractJsonBool(body, "exciterEnabled", b)) c.exciterEnabled = b;
    if (ExtractJsonNumber(body, "exciterDrive", d)) c.exciterDrive = static_cast<float>(d);
    if (ExtractJsonNumber(body, "exciterFreqHz", d)) c.exciterFreqHz = static_cast<float>(d);

    if (ExtractJsonBool(body, "lofiEnabled", b)) c.lofiEnabled = b;
    if (ExtractJsonNumber(body, "lofiWowFlutter", d)) c.lofiWowFlutter = static_cast<float>(d);
    if (ExtractJsonNumber(body, "lofiCrackle", d)) c.lofiCrackle = static_cast<float>(d);
    if (ExtractJsonNumber(body, "lofiWarmth", d)) c.lofiWarmth = static_cast<float>(d);

    if (ExtractJsonBool(body, "monoMode", b)) c.monoMode = b;
    if (ExtractJsonBool(body, "swapLR", b)) c.swapLR = b;
    if (ExtractJsonBool(body, "invertPhaseL", b)) c.invertPhaseL = b;
    if (ExtractJsonBool(body, "invertPhaseR", b)) c.invertPhaseR = b;
    if (ExtractJsonNumber(body, "subsonicHz", d)) c.subsonicHz = static_cast<float>(d);
    if (ExtractJsonBool(body, "deesserEnabled", b)) c.deesserEnabled = b;
    if (ExtractJsonNumber(body, "deesserAmount", d)) c.deesserAmount = static_cast<float>(d);
    if (ExtractJsonBool(body, "subBassEnabled", b)) c.subBassEnabled = b;
    if (ExtractJsonNumber(body, "subBassLevel", d)) c.subBassLevel = static_cast<float>(d);

    if (ExtractJsonBool(body, "smartGainEnabled", b)) c.smartGainEnabled = b;
    if (ExtractJsonNumber(body, "smartGainTargetLufs", d)) c.smartGainTargetLufs = static_cast<float>(d);
    if (ExtractJsonNumber(body, "trackGainDb", d)) c.trackGainDb = static_cast<float>(d);
    if (ExtractJsonBool(body, "smoothFadeEnabled", b)) c.smoothFadeEnabled = b;
    if (ExtractJsonNumber(body, "smoothFadeMs", d)) c.smoothFadeMs = static_cast<float>(d);
    if (ExtractJsonBool(body, "trimSilenceEnabled", b)) c.trimSilenceEnabled = b;
    if (ExtractJsonNumber(body, "trimSilenceDb", d)) c.trimSilenceDb = static_cast<float>(d);
    if (ExtractJsonNumber(body, "trimSilenceSec", d)) c.trimSilenceSec = static_cast<float>(d);
    if (ExtractJsonBool(body, "exclusiveMode", b)) c.exclusiveMode = b;

    if (ExtractJsonBool(body, "ambientEnabled", b)) c.ambientEnabled = b;
    if (ExtractJsonNumber(body, "ambientMaster", d)) c.ambientMaster = static_cast<float>(d);
    if (ExtractJsonNumber(body, "ambientRain", d)) c.ambientRain = static_cast<float>(d);
    if (ExtractJsonNumber(body, "ambientFire", d)) c.ambientFire = static_cast<float>(d);
    if (ExtractJsonNumber(body, "ambientOcean", d)) c.ambientOcean = static_cast<float>(d);
    if (ExtractJsonNumber(body, "ambientBrown", d)) c.ambientBrown = static_cast<float>(d);
    if (ExtractJsonNumber(body, "ambientCafe", d)) c.ambientCafe = static_cast<float>(d);

    if (ExtractJsonNumber(body, "balance", d)) c.balance = static_cast<float>(d);
    if (ExtractJsonNumber(body, "outputGainDb", d)) c.outputGainDb = static_cast<float>(d);

    if (ExtractJsonBool(body, "webJamEnabled", b)) c.webJamEnabled = b;
    if (ExtractJsonBool(body, "lanStreamEnabled", b)) c.lanStreamEnabled = b;
    if (ExtractJsonBool(body, "hotkeysEnabled", b)) c.hotkeysEnabled = b;
    if (ExtractJsonBool(body, "duckEnabled", b)) c.duckEnabled = b;
    if (ExtractJsonNumber(body, "duckAmountDb", d)) c.duckAmountDb = static_cast<float>(d);
    if (ExtractJsonBool(body, "miniHudEnabled", b)) c.miniHudEnabled = b;
    if (ExtractJsonBool(body, "osdToastEnabled", b)) c.osdToastEnabled = b;
    if (ExtractJsonBool(body, "discordRpcEnabled", b)) c.discordRpcEnabled = b;
    if (ExtractJsonBool(body, "ramTrimmerEnabled", b)) c.ramTrimmerEnabled = b;

    cfg->Store(c);
    TaurusAudioConfig stored = cfg->Load();
    SetLanStreamEnabled(stored.lanStreamEnabled);
    if (persist) {
        if ((stored.webJamEnabled || stored.lanStreamEnabled) != IsWebJamRunning()) {
            SetWebJamRunning(stored.webJamEnabled || stored.lanStreamEnabled);
        }
        SaveConfigToDisk(stored);
    }
}

std::string BuildHttpResponse(int status, const char* statusText, const char* contentType,
                              const std::string& body, bool keepAlive) {
    std::ostringstream resp;
    resp << "HTTP/1.1 " << status << " " << statusText << "\r\n"
         << "Access-Control-Allow-Origin: *\r\n"
         << "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
         << "Access-Control-Allow-Headers: Content-Type\r\n"
         << "Access-Control-Allow-Private-Network: true\r\n"
         << "Cache-Control: no-store\r\n"
         << "Connection: " << (keepAlive ? "keep-alive" : "close") << "\r\n";
    if (keepAlive) resp << "Keep-Alive: timeout=15, max=1000\r\n";
    if (contentType && !body.empty()) {
        resp << "Content-Type: " << contentType << "\r\n"
             << "Content-Length: " << body.size() << "\r\n\r\n"
             << body;
    } else {
        resp << "Content-Length: 0\r\n\r\n";
    }
    return resp.str();
}

bool SendAll(SOCKET s, const std::string& data) {
    size_t sent = 0;
    while (sent < data.size()) {
        int n = send(s, data.data() + sent, static_cast<int>(data.size() - sent), 0);
        if (n <= 0) return false;
        sent += static_cast<size_t>(n);
    }
    return true;
}

struct ClientSlot {
    SOCKET sock = INVALID_SOCKET;
    std::string recvBuf;
    uint64_t lastActiveTick = 0;
};

constexpr size_t kMaxClients = 16;

bool ProcessClientBuffer(ClientSlot& slot) {
    for (;;) {
        size_t headerEnd = slot.recvBuf.find("\r\n\r\n");
        if (headerEnd == std::string::npos) return slot.recvBuf.size() < 32768;

        std::string headersLower = slot.recvBuf.substr(0, headerEnd);
        for (char& ch : headersLower) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));

        size_t contentLength = 0;
        size_t clPos = headersLower.find("content-length:");
        if (clPos != std::string::npos) {
            contentLength = static_cast<size_t>(std::strtoul(headersLower.c_str() + clPos + 15, nullptr, 10));
            if (contentLength > 32768) {
                SendAll(slot.sock, BuildHttpResponse(413, "Payload Too Large", "application/json", "{\"error\":\"too_large\"}", false));
                return false;
            }
        }

        size_t totalReqLen = headerEnd + 4 + contentLength;
        if (slot.recvBuf.size() < totalReqLen) return true;

        bool wantKeepAlive = (headersLower.find("connection: close") == std::string::npos);

        size_t lineEnd = slot.recvBuf.find("\r\n");
        std::string firstLine = slot.recvBuf.substr(0, lineEnd);
        size_t sp1 = firstLine.find(' ');
        size_t sp2 = (sp1 != std::string::npos) ? firstLine.find(' ', sp1 + 1) : std::string::npos;
        if (sp1 == std::string::npos || sp2 == std::string::npos) {
            SendAll(slot.sock, BuildHttpResponse(400, "Bad Request", "application/json", "{\"error\":\"bad_line\"}", false));
            return false;
        }

        std::string method = firstLine.substr(0, sp1);
        std::string path = firstLine.substr(sp1 + 1, sp2 - sp1 - 1);
        std::string body = slot.recvBuf.substr(headerEnd + 4, contentLength);
        slot.recvBuf.erase(0, totalReqLen);

        std::string resp;
        if (method == "OPTIONS") {
            resp = BuildHttpResponse(204, "No Content", nullptr, "", wantKeepAlive);
        } else if (method == "GET" && (path == "/api/state" || path == "/")) {
            resp = BuildHttpResponse(200, "OK", "application/json", SerializeStateJson(g_serverCfg->Load()), wantKeepAlive);
        } else if (method == "GET" && path == "/api/spectrum") {
            resp = BuildHttpResponse(200, "OK", "application/json", SerializeSpectrumJson(), wantKeepAlive);
        } else if (method == "POST" && path == "/api/config") {
            ApplyJsonPatch(body, g_serverCfg, true);
            resp = BuildHttpResponse(200, "OK", "application/json", SerializeStateJson(g_serverCfg->Load()), wantKeepAlive);
        } else if (method == "POST" && path == "/api/automix") {
            double f = 0.0, g = 1.0;
            ExtractJsonNumber(body, "filter", f);
            ExtractJsonNumber(body, "gain", g);
            SetAutoMixTransient(static_cast<float>(f), static_cast<float>(g));
            resp = BuildHttpResponse(200, "OK", "application/json", "{\"ok\":true}", wantKeepAlive);
        } else if (method == "POST" && path == "/api/reset") {
            g_serverCfg->RequestReset();
            resp = BuildHttpResponse(200, "OK", "application/json", SerializeStateJson(g_serverCfg->Load()), wantKeepAlive);
        } else if (method == "POST" && (path == "/api/jam/state" || path == "/api/track")) {
            UpdateWebJamTrackState(body);
            TrackMetadata m;
            ExtractJsonString(body, "title", m.title);
            ExtractJsonString(body, "artist", m.artist);
            ExtractJsonString(body, "album", m.album);
            ExtractJsonString(body, "cover", m.cover);
            ExtractJsonString(body, "motionStripUrl", m.motionStripUrl);
            ExtractJsonString(body, "qualityBadge", m.qualityBadge);
            ExtractJsonString(body, "dspBadge", m.dspBadge);
            ExtractJsonBool(body, "isPlaying", m.isPlaying);
            double posMs = 0.0, durMs = 0.0;
            if (ExtractJsonNumber(body, "positionMs", posMs)) m.positionSec = posMs / 1000.0;
            if (ExtractJsonNumber(body, "durationMs", durMs)) m.durationSec = durMs / 1000.0;
            UpdateSystemTrackInfo(m);
            resp = BuildHttpResponse(200, "OK", "application/json", "{\"ok\":true}", wantKeepAlive);
        } else if (method == "GET" && path == "/api/jam/commands") {
            resp = BuildHttpResponse(200, "OK", "application/json", DrainWebJamCommandsJson(), wantKeepAlive);
        } else if (method == "GET" && path == "/api/lossless/files") {
            resp = BuildHttpResponse(200, "OK", "application/json", SerializeLosslessStatusJson(true), wantKeepAlive);
        } else if (method == "POST" && path == "/api/lossless/attach") {
            std::string file; double hintSec = -1.0;
            ExtractJsonString(body, "file", file);
            ExtractJsonNumber(body, "hintSec", hintSec);
            bool ok = !file.empty() && StartLosslessAnchor(file, hintSec);
            resp = BuildHttpResponse(ok ? 200 : 400, ok ? "OK" : "Bad Request", "application/json", SerializeLosslessStatusJson(false), wantKeepAlive);
        } else if (method == "POST" && path == "/api/lossless/stop") {
            StopLossless();
            resp = BuildHttpResponse(200, "OK", "application/json", SerializeLosslessStatusJson(false), wantKeepAlive);
        } else if (method == "POST" && path == "/api/lossless/delete") {
            std::string file;
            ExtractJsonString(body, "file", file);
            bool ok = !file.empty() && DeleteLosslessFile(file);
            resp = BuildHttpResponse(ok ? 200 : 404, ok ? "OK" : "Not Found", "application/json", SerializeLosslessStatusJson(true), wantKeepAlive);
        } else if (method == "POST" && path == "/api/record/start") {
            std::string name = "Spotify-Recording";
            bool postDsp = true;
            ExtractJsonString(body, "name", name);
            ExtractJsonBool(body, "postDsp", postDsp);
            bool ok = StartAudioRecording(name, postDsp);
            resp = BuildHttpResponse(ok ? 200 : 500, ok ? "OK" : "Error", "application/json", SerializeStateJson(g_serverCfg->Load()), wantKeepAlive);
        } else if (method == "POST" && path == "/api/record/stop") {
            StopAudioRecording();
            resp = BuildHttpResponse(200, "OK", "application/json", SerializeStateJson(g_serverCfg->Load()), wantKeepAlive);
        } else if (method == "POST" && path == "/api/system/trim-ram") {
            double freed = TrimSpotifyWorkingSetMb();
            std::ostringstream js;
            js << "{\"ok\":true,\"freedMb\":" << freed << "}";
            resp = BuildHttpResponse(200, "OK", "application/json", js.str(), wantKeepAlive);
        } else if (method == "POST" && path == "/api/system/clean-cache") {
            double maxMb = 512.0;
            ExtractJsonNumber(body, "maxMb", maxMb);
            double freed = PruneSpotifyCacheMb(maxMb);
            std::ostringstream js;
            js << "{\"ok\":true,\"freedMb\":" << freed << ",\"cacheSizeMb\":" << GetSpotifyCacheSizeMb() << "}";
            resp = BuildHttpResponse(200, "OK", "application/json", js.str(), wantKeepAlive);
        } else if (method == "GET" && path == "/api/playlog") {
            resp = BuildHttpResponse(200, "OK", "application/json", ReadPlayLogJsonArray(3000), wantKeepAlive);
        } else if (method == "POST" && path == "/api/playlog") {
            bool ok = AppendPlayLogLine(body);
            resp = BuildHttpResponse(ok ? 200 : 400, ok ? "OK" : "Bad Request", "application/json", ok ? "{\"ok\":true}" : "{\"ok\":false}", wantKeepAlive);
        } else if (method == "GET" && (path == "/obs" || path == "/obs/")) {
            resp = BuildHttpResponse(200, "OK", "text/html; charset=utf-8", BuildObsWidgetHtml(), wantKeepAlive);
        } else if (method == "GET" && path == "/obs/data") {
            resp = BuildHttpResponse(200, "OK", "application/json", BuildObsJsonStatus(), wantKeepAlive);
        } else {
            resp = BuildHttpResponse(404, "Not Found", "application/json", "{\"error\":\"not_found\"}", wantKeepAlive);
        }

        if (!SendAll(slot.sock, resp) || !wantKeepAlive) return false;
        slot.lastActiveTick = GetTickCount64();
    }
}

DWORD WINAPI ServerThreadProc(LPVOID) {
    WSADATA wsa{};
    if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) return 1;

    SOCKET listenSock = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (listenSock == INVALID_SOCKET) { WSACleanup(); return 1; }

    BOOL reuse = TRUE;
    setsockopt(listenSock, SOL_SOCKET, SO_REUSEADDR, reinterpret_cast<const char*>(&reuse), sizeof(reuse));

    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_port = htons(kControlPort);
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);

    if (bind(listenSock, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) == SOCKET_ERROR ||
        listen(listenSock, 16) == SOCKET_ERROR) {
        LogPrintf("bind/listen 127.0.0.1:%u failed err=%d", kControlPort, WSAGetLastError());
        closesocket(listenSock);
        WSACleanup();
        return 1;
    }

    g_listenSock = listenSock;
    LogPrintf("Taurus Suite v3.0 HTTP/1.1 Keep-Alive server listening on http://127.0.0.1:%u", kControlPort);

    TaurusAudioConfig initCfg = g_serverCfg->Load();
    SetLanStreamEnabled(initCfg.lanStreamEnabled);
    if (initCfg.webJamEnabled || initCfg.lanStreamEnabled) {
        SetWebJamRunning(true);
    }

    std::vector<ClientSlot> clients(kMaxClients);
    char tmpBuf[2048];

    while (!g_stopFlag.load(std::memory_order_acquire)) {
        fd_set rfds;
        FD_ZERO(&rfds);
        FD_SET(listenSock, &rfds);
        for (const auto& c : clients) { if (c.sock != INVALID_SOCKET) FD_SET(c.sock, &rfds); }

        timeval tv{0, 200000};
        int sel = select(0, &rfds, nullptr, nullptr, &tv);
        uint64_t now = GetTickCount64();

        if (sel > 0) {
            if (FD_ISSET(listenSock, &rfds)) {
                SOCKET ns = accept(listenSock, nullptr, nullptr);
                if (ns != INVALID_SOCKET) {
                    BOOL nodelay = TRUE;
                    setsockopt(ns, IPPROTO_TCP, TCP_NODELAY, reinterpret_cast<const char*>(&nodelay), sizeof(nodelay));
                    DWORD sendTo = 1500;
                    setsockopt(ns, SOL_SOCKET, SO_SNDTIMEO, reinterpret_cast<const char*>(&sendTo), sizeof(sendTo));

                    size_t target = kMaxClients, oldest = 0;
                    for (size_t i = 0; i < kMaxClients; ++i) {
                        if (clients[i].sock == INVALID_SOCKET) { target = i; break; }
                        if (clients[i].lastActiveTick < clients[oldest].lastActiveTick) oldest = i;
                    }
                    if (target == kMaxClients) {
                        closesocket(clients[oldest].sock);
                        clients[oldest].sock = INVALID_SOCKET;
                        clients[oldest].recvBuf.clear();
                        target = oldest;
                    }
                    clients[target].sock = ns;
                    clients[target].recvBuf.clear();
                    clients[target].lastActiveTick = now;
                }
            }

            for (auto& c : clients) {
                if (c.sock == INVALID_SOCKET || !FD_ISSET(c.sock, &rfds)) continue;
                int n = recv(c.sock, tmpBuf, sizeof(tmpBuf), 0);
                if (n <= 0) {
                    closesocket(c.sock); c.sock = INVALID_SOCKET; c.recvBuf.clear();
                    continue;
                }
                c.recvBuf.append(tmpBuf, static_cast<size_t>(n));
                c.lastActiveTick = now;
                if (!ProcessClientBuffer(c)) {
                    closesocket(c.sock); c.sock = INVALID_SOCKET; c.recvBuf.clear();
                }
            }
        }

        for (auto& c : clients) {
            if (c.sock != INVALID_SOCKET && (now - c.lastActiveTick) > 15000) {
                closesocket(c.sock); c.sock = INVALID_SOCKET; c.recvBuf.clear();
            }
        }
    }

    for (auto& c : clients) { if (c.sock != INVALID_SOCKET) { closesocket(c.sock); c.sock = INVALID_SOCKET; } }
    SetWebJamRunning(false);
    closesocket(listenSock);
    g_listenSock = INVALID_SOCKET;
    WSACleanup();
    return 0;
}

} // namespace

void LoadConfigFromDisk(AtomicAudioConfig* cfg) {
    if (!cfg) return;
    GetIrDirectory();
    std::wstring path = GetConfigDirectory() + L"\\config.json";
    HANDLE h = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE,
                           nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) {
        SaveConfigToDisk(cfg->Load());
        return;
    }
    std::string buf(16384, '\0');
    DWORD read = 0;
    if (ReadFile(h, buf.data(), static_cast<DWORD>(buf.size() - 1), &read, nullptr) && read > 0) {
        buf.resize(read);
        ApplyJsonPatch(buf, cfg, false);
    }
    CloseHandle(h);
}

void SaveConfigToDisk(const TaurusAudioConfig& cfg) {
    std::wstring dir = GetConfigDirectory();
    std::wstring tmpPath = dir + L"\\config.json.tmp";
    std::wstring dstPath = dir + L"\\config.json";
    std::string data = SerializeConfigJson(cfg);

    HANDLE h = CreateFileW(tmpPath.c_str(), GENERIC_WRITE, 0, nullptr,
                           CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return;
    DWORD written = 0;
    BOOL ok = WriteFile(h, data.data(), static_cast<DWORD>(data.size()), &written, nullptr)
              && written == data.size();
    CloseHandle(h);
    if (ok) MoveFileExW(tmpPath.c_str(), dstPath.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH);
}

bool StartControlServer(AtomicAudioConfig* cfg) {
    if (!cfg) return false;
    g_serverCfg = cfg;
    g_stopFlag.store(false, std::memory_order_release);
    g_serverThread = CreateThread(nullptr, 0, ServerThreadProc, nullptr, 0, nullptr);
    return g_serverThread != nullptr;
}

void StopControlServer() {
    g_stopFlag.store(true, std::memory_order_release);
    SetWebJamRunning(false);
    if (g_listenSock != INVALID_SOCKET) { closesocket(g_listenSock); g_listenSock = INVALID_SOCKET; }
    if (g_serverThread) { WaitForSingleObject(g_serverThread, 1000); CloseHandle(g_serverThread); g_serverThread = nullptr; }
}

} // namespace taurus
