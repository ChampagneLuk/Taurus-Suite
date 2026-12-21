// Taurus Suite v4.1 — Native macOS 14.2+ CoreAudio Process Tap Audio Daemon
// Runs as a lightweight companion daemon (no SIP disable, no Spotify binary patching):
//   - Taps com.spotify.client via Apple CoreAudio Process Tap (CATapMutedWhenTapped)
//   - Runs the exact shared C++20 TaurusDspChain + LosslessEngine in real-time IOProc
//   - Exposes the identical loopback HTTP/1.1 API on 127.0.0.1:49731 + CoreAudio device switcher
//   - Renders an optional native Liquid Glass NSPanel Mini-HUD and manages soulseek_helper.py

#import <AudioToolbox/AudioToolbox.h>
#import <Cocoa/Cocoa.h>
#import <CoreAudio/AudioHardwareTapping.h>
#import <CoreAudio/CATapDescription.h>
#import <CoreAudio/CoreAudio.h>
#import <Foundation/Foundation.h>

#include "../src/audio_dsp.h"
#include "../src/dsp_config.h"
#include "../src/log_util.h"
#include "../src/lossless_engine.h"
#include "../src/reverb_dsp.h"

#include <arpa/inet.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <signal.h>
#include <spawn.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

#include <algorithm>
#include <atomic>
#include <cctype>
#include <cerrno>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <fstream>
#include <locale>
#include <map>
#include <mutex>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

extern char** environ;

namespace {

using namespace taurus;

constexpr uint16_t kHttpPort = 49731;
constexpr uint32_t kMaxIoFrames = 16384;
constexpr size_t kMaxHttpClients = 16;
constexpr int kMaxHttpReqsPerConn = 64;
constexpr int kHttpIdleTimeoutSec = 15;
constexpr size_t kMaxHttpBodyBytes = 65536;
constexpr size_t kMaxPlaylogBytes = 2u * 1024u * 1024u;

// --- Shared Atomic Telemetry & Config ---
AtomicAudioConfig g_config;
std::atomic<bool> g_stopAll{false};
std::atomic<bool> g_safeMode{false};
std::atomic<bool> g_tapActive{false};
std::atomic<bool> g_rebindRequested{false};
std::atomic<uint32_t> g_sampleRate{48000};
std::atomic<uint32_t> g_channels{2};
std::atomic<uint64_t> g_framesProcessed{0};
std::atomic<uint64_t> g_callbackCount{0};
std::atomic<uint64_t> g_lastProcessUs{0};
std::atomic<bool> g_tailActive{false};
std::atomic<uint64_t> g_sourceEpoch{1};
std::atomic<uint64_t> g_sourceFrameCursor{0};

std::mutex g_stateLock;
std::string g_curDeviceName = "System Default";
std::string g_curDeviceId;
std::string g_trackTitle;
std::string g_trackArtist;
std::string g_trackBadge;
bool g_trackPlaying = false;

std::mutex g_saveLock;
std::mutex g_playlogLock;
std::atomic<pid_t> g_helperPid{0};

// --- Real-time CoreAudio state (only modified while IOProc is stopped) ---
TaurusDspChain g_dspChain;
std::vector<float> g_ioScratch(kMaxIoFrames * 2, 0.0f);
uint32_t g_appliedResetEpoch = 0;
uint32_t g_cachedCfgGen = 0;
TaurusAudioConfig g_cachedCfg{};
double g_ioSampleRate = 48000.0;
UInt32 g_tapInputBufferOffset = 0;

AudioObjectID g_tapId = kAudioObjectUnknown;
std::atomic<AudioDeviceID> g_aggDeviceId{kAudioObjectUnknown};
AudioDeviceIOProcID g_ioProcId = nullptr;
pid_t g_tappedSpotifyPid = 0;
std::string g_boundOutputUid;
double g_boundSampleRate = 0.0;
std::mutex g_audioCtrlLock;

// Cached IR list (15s TTL)
std::mutex g_irCacheLock;
std::vector<std::string> g_cachedIrFiles;
std::chrono::steady_clock::time_point g_irCacheAt{};

// --- String / Path Utilities ---
std::string WToUtf8(const std::wstring& w) {
    std::string out;
    out.reserve(w.size());
    for (wchar_t ch : w) {
        uint32_t cp = static_cast<uint32_t>(ch);
        if (cp <= 0x7F) {
            out.push_back(static_cast<char>(cp));
        } else if (cp <= 0x7FF) {
            out.push_back(static_cast<char>(0xC0 | (cp >> 6)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        } else if (cp <= 0xFFFF) {
            out.push_back(static_cast<char>(0xE0 | (cp >> 12)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        } else if (cp <= 0x10FFFF) {
            out.push_back(static_cast<char>(0xF0 | (cp >> 18)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 12) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        }
    }
    return out;
}

NSString* SafeNSString(const std::string& s) {
    if (s.empty()) return @"";
    NSString* ns = [[NSString alloc] initWithBytes:s.data()
                                            length:s.size()
                                          encoding:NSUTF8StringEncoding];
    if (ns) return ns;
    ns = [[NSString alloc] initWithBytes:s.data()
                                  length:s.size()
                                encoding:NSISOLatin1StringEncoding];
    return ns ? ns : @"";
}

std::string JsonEscape(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 8);
    for (unsigned char ch : s) {
        if (ch == '"' || ch == '\\') { out.push_back('\\'); out.push_back(static_cast<char>(ch)); }
        else if (ch == '\n') out += "\\n";
        else if (ch == '\r') out += "\\r";
        else if (ch == '\t') out += "\\t";
        else if (ch >= 32) out.push_back(static_cast<char>(ch));
    }
    return out;
}

float SafeNum(float v) { return std::isfinite(v) ? v : 0.0f; }
double SafeNum(double v) { return std::isfinite(v) ? v : 0.0; }

// --- RFC-8259 Recursive-Descent JSON Parser (locale-independent, safe surrogates) ---
struct JsonVal {
    enum Type { Null, Bool, Number, String, Array, Object } type = Null;
    bool b = false;
    double num = 0.0;
    std::string str;
    std::vector<JsonVal> arr;
    std::map<std::string, JsonVal> obj;

    const JsonVal* Get(const char* k) const {
        if (type != Object) return nullptr;
        auto it = obj.find(k);
        return (it != obj.end()) ? &it->second : nullptr;
    }
};

struct JsonParser {
    const std::string& s;
    size_t i = 0;
    int depth = 0;

    void SkipWs() {
        while (i < s.size() && (s[i] == ' ' || s[i] == '\t' || s[i] == '\r' || s[i] == '\n')) ++i;
    }

    static void AppendUtf8(std::string& out, uint32_t cp) {
        // Never emit lone UTF-16 surrogates as invalid UTF-8
        if (cp >= 0xD800 && cp <= 0xDFFF) cp = 0xFFFD;
        if (cp <= 0x7F) out.push_back(static_cast<char>(cp));
        else if (cp <= 0x7FF) {
            out.push_back(static_cast<char>(0xC0 | (cp >> 6)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        } else if (cp <= 0xFFFF) {
            out.push_back(static_cast<char>(0xE0 | (cp >> 12)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        } else if (cp <= 0x10FFFF) {
            out.push_back(static_cast<char>(0xF0 | (cp >> 18)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 12) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        }
    }

    bool ParseHex4(uint32_t& out) {
        if (i + 4 > s.size()) return false;
        uint32_t v = 0;
        for (int k = 0; k < 4; ++k) {
            char c = s[i++];
            v <<= 4;
            if (c >= '0' && c <= '9') v |= static_cast<uint32_t>(c - '0');
            else if (c >= 'a' && c <= 'f') v |= static_cast<uint32_t>(10 + c - 'a');
            else if (c >= 'A' && c <= 'F') v |= static_cast<uint32_t>(10 + c - 'A');
            else return false;
        }
        out = v;
        return true;
    }

    bool ParseString(std::string& out) {
        SkipWs();
        if (i >= s.size() || s[i] != '"') return false;
        ++i;
        out.clear();
        while (i < s.size()) {
            char c = s[i++];
            if (c == '"') return true;
            if (c == '\\') {
                if (i >= s.size()) return false;
                char e = s[i++];
                switch (e) {
                    case '"': case '\\': case '/': out.push_back(e); break;
                    case 'b': out.push_back('\b'); break;
                    case 'f': out.push_back('\f'); break;
                    case 'n': out.push_back('\n'); break;
                    case 'r': out.push_back('\r'); break;
                    case 't': out.push_back('\t'); break;
                    case 'u': {
                        uint32_t cp = 0;
                        if (!ParseHex4(cp)) return false;
                        if (cp >= 0xD800 && cp <= 0xDBFF) {
                            size_t saved = i;
                            if (i + 2 <= s.size() && s[i] == '\\' && s[i + 1] == 'u') {
                                i += 2;
                                uint32_t lo = 0;
                                if (!ParseHex4(lo)) return false;
                                if (lo >= 0xDC00 && lo <= 0xDFFF) {
                                    cp = 0x10000 + (((cp - 0xD800) << 10) | (lo - 0xDC00));
                                } else {
                                    // Unpaired high surrogate: emit replacement and rewind second \uXXXX
                                    i = saved;
                                    cp = 0xFFFD;
                                }
                            } else {
                                cp = 0xFFFD;
                            }
                        } else if (cp >= 0xDC00 && cp <= 0xDFFF) {
                            cp = 0xFFFD;
                        }
                        AppendUtf8(out, cp);
                        break;
                    }
                    default: out.push_back(e); break;
                }
            } else {
                out.push_back(c);
            }
        }
        return false;
    }

    bool ParseValue(JsonVal& out) {
        SkipWs();
        if (i >= s.size() || depth > 24) return false;
        char c = s[i];
        if (c == '{') {
            ++depth; ++i;
            out = JsonVal{}; out.type = JsonVal::Object;
            SkipWs();
            if (i < s.size() && s[i] == '}') { ++i; --depth; return true; }
            while (i < s.size()) {
                std::string key;
                if (!ParseString(key)) { --depth; return false; }
                SkipWs();
                if (i >= s.size() || s[i] != ':') { --depth; return false; }
                ++i;
                JsonVal val;
                if (!ParseValue(val)) { --depth; return false; }
                out.obj[std::move(key)] = std::move(val);
                SkipWs();
                if (i < s.size() && s[i] == ',') { ++i; continue; }
                if (i < s.size() && s[i] == '}') { ++i; --depth; return true; }
                --depth; return false;
            }
            --depth; return false;
        }
        if (c == '[') {
            ++depth; ++i;
            out = JsonVal{}; out.type = JsonVal::Array;
            SkipWs();
            if (i < s.size() && s[i] == ']') { ++i; --depth; return true; }
            while (i < s.size()) {
                JsonVal elem;
                if (!ParseValue(elem)) { --depth; return false; }
                if (out.arr.size() < 256) out.arr.push_back(std::move(elem));
                SkipWs();
                if (i < s.size() && s[i] == ',') { ++i; continue; }
                if (i < s.size() && s[i] == ']') { ++i; --depth; return true; }
                --depth; return false;
            }
            --depth; return false;
        }
        if (c == '"') { out = JsonVal{}; out.type = JsonVal::String; return ParseString(out.str); }
        if (s.compare(i, 4, "true") == 0) { i += 4; out = JsonVal{}; out.type = JsonVal::Bool; out.b = true; return true; }
        if (s.compare(i, 5, "false") == 0) { i += 5; out = JsonVal{}; out.type = JsonVal::Bool; out.b = false; return true; }
        if (s.compare(i, 4, "null") == 0) { i += 4; out = JsonVal{}; out.type = JsonVal::Null; return true; }
        if (c == '-' || (c >= '0' && c <= '9')) {
            size_t start = i;
            if (s[i] == '-') ++i;
            size_t intStart = i;
            while (i < s.size() && s[i] >= '0' && s[i] <= '9') ++i;
            if (i == intStart) return false;
            if (i < s.size() && s[i] == '.') {
                ++i;
                size_t fracStart = i;
                while (i < s.size() && s[i] >= '0' && s[i] <= '9') ++i;
                if (i == fracStart) return false;
            }
            if (i < s.size() && (s[i] == 'e' || s[i] == 'E')) {
                ++i;
                if (i < s.size() && (s[i] == '+' || s[i] == '-')) ++i;
                size_t expStart = i;
                while (i < s.size() && s[i] >= '0' && s[i] <= '9') ++i;
                if (i == expStart) return false;
            }
            std::istringstream iss(s.substr(start, i - start));
            iss.imbue(std::locale::classic());
            double v = 0.0;
            if (!(iss >> v) || !std::isfinite(v)) return false;
            out = JsonVal{}; out.type = JsonVal::Number; out.num = v; return true;
        }
        return false;
    }
};

bool ParseJsonObject(const std::string& text, JsonVal& root) {
    JsonParser p{text, 0, 0};
    if (!p.ParseValue(root) || root.type != JsonVal::Object) return false;
    p.SkipWs();
    return p.i == text.size();
}
bool GetBool(const JsonVal& obj, const char* k, bool& out) {
    const JsonVal* v = obj.Get(k);
    if (!v || v->type != JsonVal::Bool) return false;
    out = v->b; return true;
}
bool GetNum(const JsonVal& obj, const char* k, double& out) {
    const JsonVal* v = obj.Get(k);
    if (!v || v->type != JsonVal::Number || !std::isfinite(v->num)) return false;
    out = v->num; return true;
}
bool GetStr(const JsonVal& obj, const char* k, std::string& out) {
    const JsonVal* v = obj.Get(k);
    if (!v || v->type != JsonVal::String) return false;
    out = v->str; return true;
}

// --- Config Serialization, Safe Mode Flag & Atomic Disk Persistence ---
std::string GetConfigPath() {
    return WToUtf8(GetConfigDirectory()) + "/config.json";
}

std::string GetSafeModeFlagPath() {
    return WToUtf8(GetConfigDirectory()) + "/safe_mode.flag";
}

std::string GetPlaylogPath() {
    return WToUtf8(GetConfigDirectory()) + "/playlog.jsonl";
}

void LoadSafeModeFlag() {
    struct stat st{};
    if (stat(GetSafeModeFlagPath().c_str(), &st) == 0) {
        g_safeMode.store(true, std::memory_order_release);
        LogPrintf("macOS: Safe Mode active from safe_mode.flag");
    }
}

void SetSafeModePersisted(bool enabled) {
    g_safeMode.store(enabled, std::memory_order_release);
    std::string flagPath = GetSafeModeFlagPath();
    if (enabled) {
        std::ofstream f(flagPath, std::ios::binary | std::ios::trunc);
        if (f) f << "1\n";
    } else {
        std::remove(flagPath.c_str());
        // Mirror Windows control_server: disabling Safe Mode restores masterEnabled
        g_config.Update([](TaurusAudioConfig& c) { c.masterEnabled = true; });
    }
}

std::vector<std::string> GetCachedIrFiles() {
    auto now = std::chrono::steady_clock::now();
    std::lock_guard<std::mutex> lk(g_irCacheLock);
    if (g_irCacheAt.time_since_epoch().count() == 0 ||
        std::chrono::duration_cast<std::chrono::seconds>(now - g_irCacheAt).count() >= 15) {
        g_cachedIrFiles = ListIrFiles();
        g_irCacheAt = now;
    }
    return g_cachedIrFiles;
}

std::string SerializeConfigJson(const TaurusAudioConfig& c) {
    std::ostringstream os;
    os.imbue(std::locale::classic());
    auto B = [](bool v) { return v ? "true" : "false"; };
    os << "{\n"
       << "  \"masterEnabled\": " << B(c.masterEnabled) << ",\n"
       << "  \"reverbEnabled\": " << B(c.reverbEnabled) << ",\n"
       << "  \"reverbPreset\": " << c.reverbPreset << ",\n"
       << "  \"reverbAmount\": " << SafeNum(c.reverbAmount) << ",\n"
       << "  \"reverbDecayScale\": " << SafeNum(c.reverbDecayScale) << ",\n"
       << "  \"reverbDamping\": " << SafeNum(c.reverbDamping) << ",\n"
       << "  \"reverbWidth\": " << SafeNum(c.reverbWidth) << ",\n"
       << "  \"spatialEnabled\": " << B(c.spatialEnabled) << ",\n"
       << "  \"spatialWidth\": " << SafeNum(c.spatialWidth) << ",\n"
       << "  \"spatialDepth\": " << SafeNum(c.spatialDepth) << ",\n"
       << "  \"spatialVocalFocus\": " << SafeNum(c.spatialVocalFocus) << ",\n"
       << "  \"wideEnabled\": " << B(c.wideEnabled) << ",\n"
       << "  \"wideLevel\": " << SafeNum(c.wideLevel) << ",\n"
       << "  \"crossfeedEnabled\": " << B(c.crossfeedEnabled) << ",\n"
       << "  \"crossfeedPreset\": " << c.crossfeedPreset << ",\n"
       << "  \"crossfeedFcut\": " << c.crossfeedFcut << ",\n"
       << "  \"crossfeedFeed\": " << c.crossfeedFeed << ",\n"
       << "  \"bassEnabled\": " << B(c.bassEnabled) << ",\n"
       << "  \"bassGainDb\": " << SafeNum(c.bassGainDb) << ",\n"
       << "  \"eqEnabled\": " << B(c.eqEnabled) << ",\n"
       << "  \"eqGains\": [";
    for (int i = 0; i < kEqBandCount; ++i) { if (i > 0) os << ","; os << SafeNum(c.eqGains[i]); }
    os << "],\n"
       << "  \"peqEnabled\": " << B(c.peqEnabled) << ",\n"
       << "  \"peqPreampDb\": " << SafeNum(c.peqPreampDb) << ",\n"
       << "  \"peqBands\": [";
    for (int i = 0; i < kPeqBandCount; ++i) {
        if (i > 0) os << ",";
        os << "{\"enabled\":" << B(c.peqBands[i].enabled)
           << ",\"type\":" << c.peqBands[i].type
           << ",\"freqHz\":" << SafeNum(c.peqBands[i].freqHz)
           << ",\"gainDb\":" << SafeNum(c.peqBands[i].gainDb)
           << ",\"q\":" << SafeNum(c.peqBands[i].q) << "}";
    }
    os << "],\n"
       << "  \"tubeEnabled\": " << B(c.tubeEnabled) << ",\n"
       << "  \"tubeDriveDb\": " << SafeNum(c.tubeDriveDb) << ",\n"
       << "  \"pan8DEnabled\": " << B(c.pan8DEnabled) << ",\n"
       << "  \"pan8DPattern\": " << c.pan8DPattern << ",\n"
       << "  \"pan8DSpeedHz\": " << SafeNum(c.pan8DSpeedHz) << ",\n"
       << "  \"pan8DDepth\": " << SafeNum(c.pan8DDepth) << ",\n"
       << "  \"convolverEnabled\": " << B(c.convolverEnabled) << ",\n"
       << "  \"convolverFile\": \"" << JsonEscape(c.convolverFile) << "\",\n"
       << "  \"convolverMix\": " << SafeNum(c.convolverMix) << ",\n"
       << "  \"headTrackEnabled\": " << B(c.headTrackEnabled) << ",\n"
       << "  \"vocalEnabled\": " << B(c.vocalEnabled) << ",\n"
       << "  \"vocalLevel\": " << SafeNum(c.vocalLevel) << ",\n"
       << "  \"stemsEnabled\": " << B(c.stemsEnabled) << ",\n"
       << "  \"stemVocals\": " << SafeNum(c.stemVocals) << ",\n"
       << "  \"stemDrums\": " << SafeNum(c.stemDrums) << ",\n"
       << "  \"stemBass\": " << SafeNum(c.stemBass) << ",\n"
       << "  \"stemOther\": " << SafeNum(c.stemOther) << ",\n"
       << "  \"pitchEnabled\": " << B(c.pitchEnabled) << ",\n"
       << "  \"pitchSemitones\": " << SafeNum(c.pitchSemitones) << ",\n"
       << "  \"losslessSpeed\": " << SafeNum(c.losslessSpeed) << ",\n"
       << "  \"timeStretchPreservePitch\": " << B(c.timeStretchPreservePitch) << ",\n"
       << "  \"nightModeEnabled\": " << B(c.nightModeEnabled) << ",\n"
       << "  \"nightModeAmount\": " << SafeNum(c.nightModeAmount) << ",\n"
       << "  \"multibandEnabled\": " << B(c.multibandEnabled) << ",\n"
       << "  \"multibandDrive\": " << SafeNum(c.multibandDrive) << ",\n"
       << "  \"djFilter\": " << SafeNum(c.djFilter) << ",\n"
       << "  \"exciterEnabled\": " << B(c.exciterEnabled) << ",\n"
       << "  \"exciterDrive\": " << SafeNum(c.exciterDrive) << ",\n"
       << "  \"exciterFreqHz\": " << SafeNum(c.exciterFreqHz) << ",\n"
       << "  \"lofiEnabled\": " << B(c.lofiEnabled) << ",\n"
       << "  \"vintageMode\": " << c.vintageMode << ",\n"
       << "  \"lofiWowFlutter\": " << SafeNum(c.lofiWowFlutter) << ",\n"
       << "  \"lofiCrackle\": " << SafeNum(c.lofiCrackle) << ",\n"
       << "  \"lofiWarmth\": " << SafeNum(c.lofiWarmth) << ",\n"
       << "  \"monoMode\": " << B(c.monoMode) << ",\n"
       << "  \"sideOnlyMode\": " << B(c.sideOnlyMode) << ",\n"
       << "  \"swapLR\": " << B(c.swapLR) << ",\n"
       << "  \"invertPhaseL\": " << B(c.invertPhaseL) << ",\n"
       << "  \"invertPhaseR\": " << B(c.invertPhaseR) << ",\n"
       << "  \"subsonicHz\": " << SafeNum(c.subsonicHz) << ",\n"
       << "  \"deesserEnabled\": " << B(c.deesserEnabled) << ",\n"
       << "  \"deesserAmount\": " << SafeNum(c.deesserAmount) << ",\n"
       << "  \"subBassEnabled\": " << B(c.subBassEnabled) << ",\n"
       << "  \"subBassLevel\": " << SafeNum(c.subBassLevel) << ",\n"
       << "  \"smartGainEnabled\": " << B(c.smartGainEnabled) << ",\n"
       << "  \"smartGainTargetLufs\": " << SafeNum(c.smartGainTargetLufs) << ",\n"
       << "  \"trackGainDb\": " << SafeNum(c.trackGainDb) << ",\n"
       << "  \"limiterCeilingDb\": " << SafeNum(c.limiterCeilingDb) << ",\n"
       << "  \"smoothFadeEnabled\": " << B(c.smoothFadeEnabled) << ",\n"
       << "  \"smoothFadeMs\": " << SafeNum(c.smoothFadeMs) << ",\n"
       << "  \"trimSilenceEnabled\": " << B(c.trimSilenceEnabled) << ",\n"
       << "  \"trimSilenceDb\": " << SafeNum(c.trimSilenceDb) << ",\n"
       << "  \"trimSilenceSec\": " << SafeNum(c.trimSilenceSec) << ",\n"
       << "  \"exclusiveMode\": " << B(c.exclusiveMode) << ",\n"
       << "  \"ambientEnabled\": " << B(c.ambientEnabled) << ",\n"
       << "  \"ambientMaster\": " << SafeNum(c.ambientMaster) << ",\n"
       << "  \"ambientRain\": " << SafeNum(c.ambientRain) << ",\n"
       << "  \"ambientFire\": " << SafeNum(c.ambientFire) << ",\n"
       << "  \"ambientOcean\": " << SafeNum(c.ambientOcean) << ",\n"
       << "  \"ambientBrown\": " << SafeNum(c.ambientBrown) << ",\n"
       << "  \"ambientCafe\": " << SafeNum(c.ambientCafe) << ",\n"
       << "  \"binauralEnabled\": " << B(c.binauralEnabled) << ",\n"
       << "  \"binauralCarrierHz\": " << SafeNum(c.binauralCarrierHz) << ",\n"
       << "  \"binauralBeatHz\": " << SafeNum(c.binauralBeatHz) << ",\n"
       << "  \"binauralLevel\": " << SafeNum(c.binauralLevel) << ",\n"
       << "  \"metronomeEnabled\": " << B(c.metronomeEnabled) << ",\n"
       << "  \"metronomeBpm\": " << SafeNum(c.metronomeBpm) << ",\n"
       << "  \"metronomeSubdiv\": " << c.metronomeSubdiv << ",\n"
       << "  \"metronomeLevel\": " << SafeNum(c.metronomeLevel) << ",\n"
       << "  \"balance\": " << SafeNum(c.balance) << ",\n"
       << "  \"outputGainDb\": " << SafeNum(c.outputGainDb) << ",\n"
       << "  \"miniHudEnabled\": " << B(c.miniHudEnabled) << "\n"
       << "}\n";
    return os.str();
}

void SaveConfigToDisk(const TaurusAudioConfig& cfg) {
    std::lock_guard<std::mutex> lk(g_saveLock);
    std::string finalPath = GetConfigPath();
    std::string tmpPath = finalPath + ".tmp";
    std::string json = SerializeConfigJson(cfg);
    std::ofstream fout(tmpPath, std::ios::binary | std::ios::trunc);
    if (!fout) return;
    fout.write(json.data(), static_cast<std::streamsize>(json.size()));
    fout.close();
    std::rename(tmpPath.c_str(), finalPath.c_str());
}

bool ApplyJsonPatch(const std::string& body, bool persist) {
    JsonVal root;
    if (!ParseJsonObject(body, root)) return false;
    bool preloadIr = false;
    std::string irToPreload;
    float newLosslessSpeed = -1.0f;

    TaurusAudioConfig updated = g_config.Update([&](TaurusAudioConfig& c) {
        bool b = false; double d = 0.0; std::string s;
        if (GetBool(root, "masterEnabled", b)) c.masterEnabled = b;
        if (GetBool(root, "enabled", b)) c.reverbEnabled = b;
        if (GetBool(root, "reverbEnabled", b)) c.reverbEnabled = b;
        if (GetNum(root, "preset", d)) c.reverbPreset = static_cast<int>(std::lround(d));
        if (GetNum(root, "reverbPreset", d)) c.reverbPreset = static_cast<int>(std::lround(d));
        if (GetNum(root, "amount", d)) c.reverbAmount = static_cast<float>(d);
        if (GetNum(root, "reverbAmount", d)) c.reverbAmount = static_cast<float>(d);
        if (GetNum(root, "decayScale", d)) c.reverbDecayScale = static_cast<float>(d);
        if (GetNum(root, "reverbDecayScale", d)) c.reverbDecayScale = static_cast<float>(d);
        if (GetNum(root, "damping", d)) c.reverbDamping = static_cast<float>(d);
        if (GetNum(root, "reverbDamping", d)) c.reverbDamping = static_cast<float>(d);
        if (GetNum(root, "width", d)) c.reverbWidth = static_cast<float>(d);
        if (GetNum(root, "reverbWidth", d)) c.reverbWidth = static_cast<float>(d);
        if (GetBool(root, "spatialEnabled", b)) c.spatialEnabled = b;
        if (GetNum(root, "spatialWidth", d)) c.spatialWidth = static_cast<float>(d);
        if (GetNum(root, "spatialDepth", d)) c.spatialDepth = static_cast<float>(d);
        if (GetNum(root, "spatialVocalFocus", d)) c.spatialVocalFocus = static_cast<float>(d);
        if (GetBool(root, "wideEnabled", b)) c.wideEnabled = b;
        if (GetNum(root, "wideLevel", d)) c.wideLevel = static_cast<float>(d);
        if (GetBool(root, "crossfeedEnabled", b)) c.crossfeedEnabled = b;
        if (GetNum(root, "crossfeedPreset", d)) c.crossfeedPreset = static_cast<int>(std::lround(d));
        if (GetNum(root, "crossfeedFcut", d)) c.crossfeedFcut = static_cast<int>(std::lround(d));
        if (GetNum(root, "crossfeedFeed", d)) c.crossfeedFeed = static_cast<int>(std::lround(d));
        if (GetBool(root, "bassEnabled", b)) c.bassEnabled = b;
        if (GetNum(root, "bassGainDb", d)) c.bassGainDb = static_cast<float>(d);
        if (GetBool(root, "eqEnabled", b)) c.eqEnabled = b;
        if (const JsonVal* eqArr = root.Get("eqGains"); eqArr && eqArr->type == JsonVal::Array) {
            size_t n = std::min<size_t>(eqArr->arr.size(), kEqBandCount);
            for (size_t i = 0; i < n; ++i) {
                if (eqArr->arr[i].type == JsonVal::Number && std::isfinite(eqArr->arr[i].num))
                    c.eqGains[i] = static_cast<float>(eqArr->arr[i].num);
            }
        }
        if (GetBool(root, "peqEnabled", b)) c.peqEnabled = b;
        if (GetNum(root, "peqPreampDb", d)) c.peqPreampDb = static_cast<float>(d);
        if (const JsonVal* peqArr = root.Get("peqBands"); peqArr && peqArr->type == JsonVal::Array) {
            for (int i = 0; i < kPeqBandCount; ++i) c.peqBands[i] = PeqBand{};
            size_t n = std::min<size_t>(peqArr->arr.size(), kPeqBandCount);
            for (size_t i = 0; i < n; ++i) {
                const JsonVal& band = peqArr->arr[i];
                if (band.type != JsonVal::Object) continue;
                bool eb = true; double bt = 0, bf = 1000.0, bg = 0.0, bq = 1.414;
                c.peqBands[i].enabled = GetBool(band, "enabled", eb) ? eb : true;
                if (GetNum(band, "type", bt)) c.peqBands[i].type = static_cast<int>(std::lround(bt));
                if (GetNum(band, "freqHz", bf)) c.peqBands[i].freqHz = static_cast<float>(bf);
                if (GetNum(band, "gainDb", bg)) c.peqBands[i].gainDb = static_cast<float>(bg);
                if (GetNum(band, "q", bq)) c.peqBands[i].q = static_cast<float>(bq);
            }
        }
        if (GetBool(root, "tubeEnabled", b)) c.tubeEnabled = b;
        if (GetNum(root, "tubeDriveDb", d)) c.tubeDriveDb = static_cast<float>(d);
        if (GetBool(root, "pan8DEnabled", b)) c.pan8DEnabled = b;
        if (GetNum(root, "pan8DPattern", d)) c.pan8DPattern = static_cast<int>(std::lround(d));
        if (GetNum(root, "pan8DSpeedHz", d)) c.pan8DSpeedHz = static_cast<float>(d);
        if (GetNum(root, "pan8DDepth", d)) c.pan8DDepth = static_cast<float>(d);
        if (GetBool(root, "convolverEnabled", b)) {
            c.convolverEnabled = b;
            if (b) preloadIr = true;
        }
        if (GetStr(root, "convolverFile", s)) {
            std::memset(c.convolverFile, 0, sizeof(c.convolverFile));
            std::memcpy(c.convolverFile, s.data(), std::min(s.size(), sizeof(c.convolverFile) - 1));
            preloadIr = true;
        }
        if (GetNum(root, "convolverMix", d)) c.convolverMix = static_cast<float>(d);
        if (GetBool(root, "headTrackEnabled", b)) c.headTrackEnabled = b;
        if (GetBool(root, "vocalEnabled", b)) c.vocalEnabled = b;
        if (GetNum(root, "vocalLevel", d)) c.vocalLevel = static_cast<float>(d);
        if (GetBool(root, "stemsEnabled", b)) c.stemsEnabled = b;
        if (GetNum(root, "stemVocals", d)) c.stemVocals = static_cast<float>(d);
        if (GetNum(root, "stemDrums", d)) c.stemDrums = static_cast<float>(d);
        if (GetNum(root, "stemBass", d)) c.stemBass = static_cast<float>(d);
        if (GetNum(root, "stemOther", d)) c.stemOther = static_cast<float>(d);
        if (GetBool(root, "pitchEnabled", b)) c.pitchEnabled = b;
        if (GetNum(root, "pitchSemitones", d)) c.pitchSemitones = static_cast<float>(d);
        if (GetNum(root, "losslessSpeed", d)) {
            c.losslessSpeed = static_cast<float>(d);
            newLosslessSpeed = c.losslessSpeed;
        }
        if (GetBool(root, "timeStretchPreservePitch", b)) c.timeStretchPreservePitch = b;
        if (GetBool(root, "nightModeEnabled", b)) c.nightModeEnabled = b;
        if (GetNum(root, "nightModeAmount", d)) c.nightModeAmount = static_cast<float>(d);
        if (GetBool(root, "multibandEnabled", b)) c.multibandEnabled = b;
        if (GetNum(root, "multibandDrive", d)) c.multibandDrive = static_cast<float>(d);
        if (GetNum(root, "djFilter", d)) c.djFilter = static_cast<float>(d);
        if (GetBool(root, "exciterEnabled", b)) c.exciterEnabled = b;
        if (GetNum(root, "exciterDrive", d)) c.exciterDrive = static_cast<float>(d);
        if (GetNum(root, "exciterFreqHz", d)) c.exciterFreqHz = static_cast<float>(d);
        if (GetBool(root, "lofiEnabled", b)) c.lofiEnabled = b;
        if (GetNum(root, "vintageMode", d)) c.vintageMode = static_cast<int>(std::lround(d));
        if (GetNum(root, "lofiWowFlutter", d)) c.lofiWowFlutter = static_cast<float>(d);
        if (GetNum(root, "lofiCrackle", d)) c.lofiCrackle = static_cast<float>(d);
        if (GetNum(root, "lofiWarmth", d)) c.lofiWarmth = static_cast<float>(d);
        if (GetBool(root, "monoMode", b)) c.monoMode = b;
        if (GetBool(root, "sideOnlyMode", b)) c.sideOnlyMode = b;
        if (GetBool(root, "swapLR", b)) c.swapLR = b;
        if (GetBool(root, "invertPhaseL", b)) c.invertPhaseL = b;
        if (GetBool(root, "invertPhaseR", b)) c.invertPhaseR = b;
        if (GetNum(root, "subsonicHz", d)) c.subsonicHz = static_cast<float>(d);
        if (GetBool(root, "deesserEnabled", b)) c.deesserEnabled = b;
        if (GetNum(root, "deesserAmount", d)) c.deesserAmount = static_cast<float>(d);
        if (GetBool(root, "subBassEnabled", b)) c.subBassEnabled = b;
        if (GetNum(root, "subBassLevel", d)) c.subBassLevel = static_cast<float>(d);
        if (GetBool(root, "smartGainEnabled", b)) c.smartGainEnabled = b;
        if (GetNum(root, "smartGainTargetLufs", d)) c.smartGainTargetLufs = static_cast<float>(d);
        if (GetNum(root, "trackGainDb", d)) c.trackGainDb = static_cast<float>(d);
        if (GetNum(root, "limiterCeilingDb", d)) c.limiterCeilingDb = static_cast<float>(d);
        if (GetBool(root, "smoothFadeEnabled", b)) c.smoothFadeEnabled = b;
        if (GetNum(root, "smoothFadeMs", d)) c.smoothFadeMs = static_cast<float>(d);
        if (GetBool(root, "trimSilenceEnabled", b)) c.trimSilenceEnabled = b;
        if (GetNum(root, "trimSilenceDb", d)) c.trimSilenceDb = static_cast<float>(d);
        if (GetNum(root, "trimSilenceSec", d)) c.trimSilenceSec = static_cast<float>(d);
        if (GetBool(root, "exclusiveMode", b)) c.exclusiveMode = b;
        if (GetBool(root, "ambientEnabled", b)) c.ambientEnabled = b;
        if (GetNum(root, "ambientMaster", d)) c.ambientMaster = static_cast<float>(d);
        if (GetNum(root, "ambientRain", d)) c.ambientRain = static_cast<float>(d);
        if (GetNum(root, "ambientFire", d)) c.ambientFire = static_cast<float>(d);
        if (GetNum(root, "ambientOcean", d)) c.ambientOcean = static_cast<float>(d);
        if (GetNum(root, "ambientBrown", d)) c.ambientBrown = static_cast<float>(d);
        if (GetNum(root, "ambientCafe", d)) c.ambientCafe = static_cast<float>(d);
        if (GetBool(root, "binauralEnabled", b)) c.binauralEnabled = b;
        if (GetNum(root, "binauralCarrierHz", d)) c.binauralCarrierHz = static_cast<float>(d);
        if (GetNum(root, "binauralBeatHz", d)) c.binauralBeatHz = static_cast<float>(d);
        if (GetNum(root, "binauralLevel", d)) c.binauralLevel = static_cast<float>(d);
        if (GetBool(root, "metronomeEnabled", b)) c.metronomeEnabled = b;
        if (GetNum(root, "metronomeBpm", d)) c.metronomeBpm = static_cast<float>(d);
        if (GetNum(root, "metronomeSubdiv", d)) c.metronomeSubdiv = static_cast<int>(std::lround(d));
        if (GetNum(root, "metronomeLevel", d)) c.metronomeLevel = static_cast<float>(d);
        if (GetNum(root, "balance", d)) c.balance = static_cast<float>(d);
        if (GetNum(root, "outputGainDb", d)) c.outputGainDb = static_cast<float>(d);
        if (GetBool(root, "miniHudEnabled", b)) c.miniHudEnabled = b;

        if (preloadIr && c.convolverEnabled && c.convolverFile[0] != '\0') {
            irToPreload = c.convolverFile;
        }
    });

    if (newLosslessSpeed > 0.0f) SetLosslessSpeed(updated.losslessSpeed);
    if (!irToPreload.empty()) {
        uint32_t sr = g_sampleRate.load(std::memory_order_relaxed);
        PreloadConvolverIr(irToPreload, sr >= 8000 ? static_cast<double>(sr) : 48000.0);
    }
    if (persist) SaveConfigToDisk(updated);
    return true;
}

void LoadConfigFromDisk() {
    std::ifstream fin(GetConfigPath(), std::ios::binary);
    if (!fin) return;
    std::ostringstream ss;
    ss << fin.rdbuf();
    ApplyJsonPatch(ss.str(), false);
}

// --- Playlog Persistence (mirrors Windows GET/POST /api/playlog) ---
void AppendPlaylogEntry(const std::string& jsonLine) {
    if (jsonLine.empty() || jsonLine.size() > 8192) return;
    std::lock_guard<std::mutex> lk(g_playlogLock);
    std::string path = GetPlaylogPath();
    struct stat st{};
    if (stat(path.c_str(), &st) == 0 && static_cast<size_t>(st.st_size) > kMaxPlaylogBytes) {
        std::string bak = path + ".old";
        std::remove(bak.c_str());
        std::rename(path.c_str(), bak.c_str());
    }
    std::string clean = jsonLine;
    for (char& ch : clean) {
        if (ch == '\r' || ch == '\n') ch = ' ';
    }
    std::ofstream fout(path, std::ios::binary | std::ios::app);
    if (fout) {
        fout.write(clean.data(), static_cast<std::streamsize>(clean.size()));
        fout.put('\n');
    }
}

std::string ReadPlaylogJsonArray(size_t maxEntries = 250) {
    std::lock_guard<std::mutex> lk(g_playlogLock);
    std::ifstream fin(GetPlaylogPath(), std::ios::binary);
    if (!fin) return "[]";
    std::deque<std::string> lines;
    std::string line;
    while (std::getline(fin, line)) {
        while (!line.empty() && (line.back() == '\r' || line.back() == ' ')) line.pop_back();
        if (line.size() < 2 || line.front() != '{' || line.back() != '}') continue;
        lines.push_back(std::move(line));
        if (lines.size() > maxEntries) lines.pop_front();
    }
    std::string out = "[";
    for (size_t i = 0; i < lines.size(); ++i) {
        if (i > 0) out.push_back(',');
        out += lines[i];
    }
    out.push_back(']');
    return out;
}

// --- CoreAudio Device Helpers ---
struct CoreAudioDeviceInfo {
    AudioDeviceID devId = kAudioObjectUnknown;
    std::string uid;
    std::string name;
    bool isDefault = false;
};

std::string CopyCFStringUtf8(CFStringRef cf) {
    if (!cf) return {};
    NSString* ns = (__bridge NSString*)cf;
    const char* utf8 = [ns UTF8String];
    return utf8 ? std::string(utf8) : std::string();
}

std::string GetDeviceStringProp(AudioDeviceID devId, AudioObjectPropertySelector sel) {
    AudioObjectPropertyAddress addr = { sel, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain };
    CFStringRef cf = nullptr;
    UInt32 sz = sizeof(cf);
    if (AudioObjectGetPropertyData(devId, &addr, 0, nullptr, &sz, &cf) != noErr || !cf) return {};
    std::string res = CopyCFStringUtf8(cf);
    CFRelease(cf);
    return res;
}

AudioDeviceID GetDefaultOutputDeviceId() {
    AudioObjectPropertyAddress addr = {
        kAudioHardwarePropertyDefaultOutputDevice,
        kAudioObjectPropertyScopeGlobal,
        kAudioObjectPropertyElementMain
    };
    AudioDeviceID dev = kAudioObjectUnknown;
    UInt32 sz = sizeof(dev);
    if (AudioObjectGetPropertyData(kAudioObjectSystemObject, &addr, 0, nullptr, &sz, &dev) != noErr) {
        return kAudioObjectUnknown;
    }
    return dev;
}

double GetDeviceNominalSampleRate(AudioDeviceID devId) {
    Float64 nominalRate = 48000.0;
    UInt32 srSize = sizeof(nominalRate);
    AudioObjectPropertyAddress srAddr = {
        kAudioDevicePropertyNominalSampleRate,
        kAudioObjectPropertyScopeGlobal,
        kAudioObjectPropertyElementMain
    };
    if (AudioObjectGetPropertyData(devId, &srAddr, 0, nullptr, &srSize, &nominalRate) != noErr ||
        nominalRate < 8000.0 || nominalRate > 384000.0) {
        return 48000.0;
    }
    return static_cast<double>(nominalRate);
}

UInt32 CountDeviceInputBuffers(AudioDeviceID devId) {
    AudioObjectPropertyAddress addr = {
        kAudioDevicePropertyStreamConfiguration,
        kAudioObjectPropertyScopeInput,
        kAudioObjectPropertyElementMain
    };
    UInt32 sz = 0;
    if (AudioObjectGetPropertyDataSize(devId, &addr, 0, nullptr, &sz) != noErr || sz < sizeof(AudioBufferList)) {
        return 0;
    }
    std::vector<uint8_t> raw(sz);
    auto* abl = reinterpret_cast<AudioBufferList*>(raw.data());
    if (AudioObjectGetPropertyData(devId, &addr, 0, nullptr, &sz, abl) != noErr) {
        return 0;
    }
    return abl->mNumberBuffers;
}

bool HasOutputStreams(AudioDeviceID devId) {
    AudioObjectPropertyAddress addr = {
        kAudioDevicePropertyStreams,
        kAudioObjectPropertyScopeOutput,
        kAudioObjectPropertyElementMain
    };
    UInt32 sz = 0;
    return AudioObjectGetPropertyDataSize(devId, &addr, 0, nullptr, &sz) == noErr && sz > 0;
}

std::vector<CoreAudioDeviceInfo> ListCoreAudioOutputDevices() {
    std::vector<CoreAudioDeviceInfo> out;
    AudioDeviceID defDev = GetDefaultOutputDeviceId();
    AudioDeviceID curAgg = g_aggDeviceId.load(std::memory_order_acquire);
    AudioObjectPropertyAddress addr = {
        kAudioHardwarePropertyDevices,
        kAudioObjectPropertyScopeGlobal,
        kAudioObjectPropertyElementMain
    };
    UInt32 sz = 0;
    if (AudioObjectGetPropertyDataSize(kAudioObjectSystemObject, &addr, 0, nullptr, &sz) != noErr || sz == 0) {
        return out;
    }
    std::vector<AudioDeviceID> ids(sz / sizeof(AudioDeviceID));
    if (AudioObjectGetPropertyData(kAudioObjectSystemObject, &addr, 0, nullptr, &sz, ids.data()) != noErr) {
        return out;
    }
    for (AudioDeviceID id : ids) {
        if (id == curAgg) continue;
        if (!HasOutputStreams(id)) continue;
        std::string uid = GetDeviceStringProp(id, kAudioDevicePropertyDeviceUID);
        std::string name = GetDeviceStringProp(id, kAudioObjectPropertyName);
        if (uid.empty() || uid.find("com.taurus.suite.") == 0) continue;
        CoreAudioDeviceInfo info;
        info.devId = id;
        info.uid = std::move(uid);
        info.name = name.empty() ? info.uid : std::move(name);
        info.isDefault = (id == defDev);
        out.push_back(std::move(info));
    }
    return out;
}

bool SwitchCoreAudioOutputDevice(const std::string& targetUid) {
    auto devs = ListCoreAudioOutputDevices();
    for (const auto& d : devs) {
        if (d.uid == targetUid) {
            AudioObjectPropertyAddress addr = {
                kAudioHardwarePropertyDefaultOutputDevice,
                kAudioObjectPropertyScopeGlobal,
                kAudioObjectPropertyElementMain
            };
            AudioDeviceID devId = d.devId;
            OSStatus st = AudioObjectSetPropertyData(kAudioObjectSystemObject, &addr, 0, nullptr, sizeof(devId), &devId);
            if (st == noErr) {
                g_rebindRequested.store(true, std::memory_order_release);
                return true;
            }
            return false;
        }
    }
    return false;
}

void RefreshCurrentDeviceTelemetry() {
    AudioDeviceID defDev = GetDefaultOutputDeviceId();
    if (defDev == kAudioObjectUnknown) return;
    std::string uid = GetDeviceStringProp(defDev, kAudioDevicePropertyDeviceUID);
    std::string name = GetDeviceStringProp(defDev, kAudioObjectPropertyName);
    std::lock_guard<std::mutex> lk(g_stateLock);
    g_curDeviceId = uid;
    g_curDeviceName = name.empty() ? "System Default" : name;
}

// --- Real-Time CoreAudio IOProc (ZERO heap allocations, handles interleaved & planar buffers) ---
OSStatus TaurusCoreAudioIOProc(AudioDeviceID, const AudioTimeStamp*,
                               const AudioBufferList* inInputData, const AudioTimeStamp*,
                               AudioBufferList* outOutputData, const AudioTimeStamp*,
                               void*) {
    if (!outOutputData || outOutputData->mNumberBuffers == 0) return noErr;
    ScopedDenormalFlush denormGuard;

    auto t0 = std::chrono::steady_clock::now();

    // Determine frame count from first output buffer
    const AudioBuffer& ob0 = outOutputData->mBuffers[0];
    if (!ob0.mData || ob0.mNumberChannels == 0) return noErr;
    uint32_t outCh0 = ob0.mNumberChannels;
    uint32_t frames = static_cast<uint32_t>(ob0.mDataByteSize / (static_cast<uint32_t>(sizeof(float)) * outCh0));
    if (frames == 0) return noErr;
    if (frames > kMaxIoFrames) frames = kMaxIoFrames;

    // 1. Copy tapped Spotify input into interleaved stereo scratch buffer
    // Skip any subdevice microphone input buffers that precede the tap streams in the aggregate device
    float* stereo = g_ioScratch.data();
    std::memset(stereo, 0, static_cast<size_t>(frames) * 2 * sizeof(float));

    bool inputSilent = true;
    if (inInputData && inInputData->mNumberBuffers > 0) {
        UInt32 baseIdx = (g_tapInputBufferOffset < inInputData->mNumberBuffers) ? g_tapInputBufferOffset : 0;
        UInt32 remBufs = inInputData->mNumberBuffers - baseIdx;
        const AudioBuffer& ib0 = inInputData->mBuffers[baseIdx];
        if (remBufs == 1 && ib0.mData) {
            const float* src = static_cast<const float*>(ib0.mData);
            uint32_t ch = std::max<uint32_t>(1, ib0.mNumberChannels);
            uint32_t inFrames = std::min<uint32_t>(frames, static_cast<uint32_t>(ib0.mDataByteSize / (static_cast<uint32_t>(sizeof(float)) * ch)));
            for (uint32_t i = 0; i < inFrames; ++i) {
                float l = src[static_cast<size_t>(i) * ch];
                float r = (ch >= 2) ? src[static_cast<size_t>(i) * ch + 1] : l;
                if (!std::isfinite(l)) l = 0.0f;
                if (!std::isfinite(r)) r = 0.0f;
                if (std::fabs(l) > 1e-6f || std::fabs(r) > 1e-6f) inputSilent = false;
                stereo[2 * i] = l;
                stereo[2 * i + 1] = r;
            }
        } else if (ib0.mData) {
            const float* srcL = static_cast<const float*>(ib0.mData);
            uint32_t inFramesL = std::min<uint32_t>(frames, static_cast<uint32_t>(ib0.mDataByteSize / static_cast<uint32_t>(sizeof(float))));
            const float* srcR = nullptr;
            uint32_t inFramesR = 0;
            if (remBufs >= 2 && inInputData->mBuffers[baseIdx + 1].mData) {
                const AudioBuffer& ib1 = inInputData->mBuffers[baseIdx + 1];
                srcR = static_cast<const float*>(ib1.mData);
                inFramesR = std::min<uint32_t>(frames, static_cast<uint32_t>(ib1.mDataByteSize / static_cast<uint32_t>(sizeof(float))));
            }
            for (uint32_t i = 0; i < inFramesL; ++i) {
                float l = srcL[i];
                float r = (srcR && i < inFramesR) ? srcR[i] : l;
                if (!std::isfinite(l)) l = 0.0f;
                if (!std::isfinite(r)) r = 0.0f;
                if (std::fabs(l) > 1e-6f || std::fabs(r) > 1e-6f) inputSilent = false;
                stereo[2 * i] = l;
                stereo[2 * i + 1] = r;
            }
        }
    }

    // 2. Run Lossless FLAC/WAV replacement + full TaurusDspChain (unless Safe Mode)
    uint64_t epoch = g_sourceEpoch.load(std::memory_order_relaxed);
    uint64_t cursor = g_sourceFrameCursor.fetch_add(frames, std::memory_order_relaxed);

    if (!g_safeMode.load(std::memory_order_acquire)) {
        uint32_t resetEp = g_config.ResetEpoch();
        if (resetEp != g_appliedResetEpoch) {
            g_dspChain.Reset();
            g_appliedResetEpoch = resetEp;
        }
        uint32_t gen = g_config.Generation();
        if (gen != g_cachedCfgGen) {
            g_cachedCfg = g_config.Load();
            g_cachedCfgGen = gen;
        }
        ProcessLosslessOnAudioThread(stereo, frames, 2, g_ioSampleRate, epoch, cursor, inputSilent);
        SetLosslessPlayingForDsp(IsLosslessPlaying());
        bool audible = g_dspChain.ProcessInterleaved(stereo, frames, 2, g_cachedCfg, inputSilent);
        g_tailActive.store(g_dspChain.TailActive() || audible, std::memory_order_relaxed);
    }

    PublishSpectrumSamples(stereo, frames, 2, static_cast<uint32_t>(g_ioSampleRate));

    // 3. Write processed stereo audio into output device buffers (interleaved OR planar)
    if (outOutputData->mNumberBuffers == 1) {
        float* dst = static_cast<float*>(ob0.mData);
        for (uint32_t i = 0; i < frames; ++i) {
            dst[static_cast<size_t>(i) * outCh0] = stereo[2 * i];
            if (outCh0 >= 2) dst[static_cast<size_t>(i) * outCh0 + 1] = stereo[2 * i + 1];
            for (uint32_t c = 2; c < outCh0; ++c) dst[static_cast<size_t>(i) * outCh0 + c] = 0.0f;
        }
    } else {
        for (UInt32 b = 0; b < outOutputData->mNumberBuffers; ++b) {
            float* dst = static_cast<float*>(outOutputData->mBuffers[b].mData);
            if (!dst) continue;
            uint32_t n = std::min<uint32_t>(frames, static_cast<uint32_t>(outOutputData->mBuffers[b].mDataByteSize / static_cast<uint32_t>(sizeof(float))));
            if (b == 0) {
                for (uint32_t i = 0; i < n; ++i) dst[i] = stereo[2 * i];
            } else if (b == 1) {
                for (uint32_t i = 0; i < n; ++i) dst[i] = stereo[2 * i + 1];
            } else {
                std::memset(dst, 0, n * sizeof(float));
            }
        }
    }

    auto t1 = std::chrono::steady_clock::now();
    g_framesProcessed.fetch_add(frames, std::memory_order_relaxed);
    g_callbackCount.fetch_add(1, std::memory_order_relaxed);
    g_lastProcessUs.store(
        static_cast<uint64_t>(std::chrono::duration_cast<std::chrono::microseconds>(t1 - t0).count()),
        std::memory_order_relaxed);
    return noErr;
}

void TearDownProcessTapLocked() {
    AudioDeviceID aggId = g_aggDeviceId.load(std::memory_order_acquire);
    if (aggId != kAudioObjectUnknown && g_ioProcId != nullptr) {
        AudioDeviceStop(aggId, g_ioProcId);
        AudioDeviceDestroyIOProcID(aggId, g_ioProcId);
        g_ioProcId = nullptr;
    }
    if (aggId != kAudioObjectUnknown) {
        g_aggDeviceId.store(kAudioObjectUnknown, std::memory_order_release);
        AudioHardwareDestroyAggregateDevice(aggId);
    }
    if (@available(macOS 14.2, *)) {
        if (g_tapId != kAudioObjectUnknown) {
            AudioHardwareDestroyProcessTap(g_tapId);
            g_tapId = kAudioObjectUnknown;
        }
    }
    g_tapActive.store(false, std::memory_order_release);
    g_tappedSpotifyPid = 0;
    g_boundOutputUid.clear();
    g_boundSampleRate = 0.0;
    g_tapInputBufferOffset = 0;
}

pid_t FindRunningSpotifyPid() {
    @autoreleasepool {
        NSArray<NSRunningApplication*>* apps =
            [NSRunningApplication runningApplicationsWithBundleIdentifier:@"com.spotify.client"];
        for (NSRunningApplication* app in apps) {
            if (!app.isTerminated && app.processIdentifier > 0) {
                return app.processIdentifier;
            }
        }
    }
    return 0;
}

bool AttachSpotifyProcessTapLocked(pid_t spotifyPid) {
    if (@available(macOS 14.2, *)) {
        @autoreleasepool {
            AudioObjectID procObj = kAudioObjectUnknown;
            UInt32 propSize = sizeof(procObj);
            AudioObjectPropertyAddress transAddr = {
                kAudioHardwarePropertyTranslatePIDToProcessObject,
                kAudioObjectPropertyScopeGlobal,
                kAudioObjectPropertyElementMain
            };
            OSStatus st = AudioObjectGetPropertyData(
                kAudioObjectSystemObject, &transAddr, sizeof(spotifyPid), &spotifyPid, &propSize, &procObj);
            if (st != noErr || procObj == kAudioObjectUnknown) {
                return false;
            }

            AudioDeviceID outDev = GetDefaultOutputDeviceId();
            if (outDev == kAudioObjectUnknown) return false;
            std::string outUidStr = GetDeviceStringProp(outDev, kAudioDevicePropertyDeviceUID);
            if (outUidStr.empty()) return false;

            double nominalRate = GetDeviceNominalSampleRate(outDev);
            UInt32 subdevInputBufs = CountDeviceInputBuffers(outDev);

            CATapDescription* tapDesc =
                [[CATapDescription alloc] initStereoMixdownOfProcesses:@[@(procObj)]];
            tapDesc.name = @"Taurus Suite Spotify Tap";
            tapDesc.UUID = [NSUUID UUID];
            tapDesc.muteBehavior = CATapMutedWhenTapped;
            tapDesc.privateTap = YES;

            AudioObjectID tapId = kAudioObjectUnknown;
            st = AudioHardwareCreateProcessTap(tapDesc, &tapId);
            if (st != noErr || tapId == kAudioObjectUnknown) {
                LogPrintf("macOS: AudioHardwareCreateProcessTap failed (%d). Check System Audio Recording permission.", static_cast<int>(st));
                return false;
            }

            std::string tapUidStr = GetDeviceStringProp(tapId, kAudioTapPropertyUID);
            if (tapUidStr.empty()) {
                AudioHardwareDestroyProcessTap(tapId);
                return false;
            }

            NSString* outUid = SafeNSString(outUidStr);
            NSString* tapUid = SafeNSString(tapUidStr);
            NSString* aggUid = [NSString stringWithFormat:@"com.taurus.suite.agg.%@", [[NSUUID UUID] UUIDString]];

            NSDictionary* aggDesc = @{
                @kAudioAggregateDeviceNameKey: @"Taurus Suite Tap Aggregate",
                @kAudioAggregateDeviceUIDKey: aggUid,
                @kAudioAggregateDeviceMainSubDeviceKey: outUid,
                @kAudioAggregateDeviceIsPrivateKey: @YES,
                @kAudioAggregateDeviceIsStackedKey: @NO,
                @kAudioAggregateDeviceTapAutoStartKey: @YES,
                @kAudioAggregateDeviceSubDeviceListKey: @[
                    @{ @kAudioSubDeviceUIDKey: outUid }
                ],
                @kAudioAggregateDeviceTapListKey: @[
                    @{
                        @kAudioSubTapDriftCompensationKey: @YES,
                        @kAudioSubTapUIDKey: tapUid
                    }
                ]
            };

            AudioDeviceID aggId = kAudioObjectUnknown;
            st = AudioHardwareCreateAggregateDevice((__bridge CFDictionaryRef)aggDesc, &aggId);
            if (st != noErr || aggId == kAudioObjectUnknown) {
                LogPrintf("macOS: AudioHardwareCreateAggregateDevice failed (%d)", static_cast<int>(st));
                AudioHardwareDestroyProcessTap(tapId);
                return false;
            }

            g_ioSampleRate = nominalRate;
            g_tapInputBufferOffset = subdevInputBufs;
            g_sampleRate.store(static_cast<uint32_t>(nominalRate), std::memory_order_release);
            g_dspChain.Configure(nominalRate);
            g_cachedCfg = g_config.Load();
            g_cachedCfgGen = g_config.Generation();
            if (g_cachedCfg.convolverEnabled && g_cachedCfg.convolverFile[0] != '\0') {
                PreloadConvolverIr(g_cachedCfg.convolverFile, nominalRate);
            }
            uint64_t newEp = g_sourceEpoch.fetch_add(1, std::memory_order_acq_rel) + 1;
            NotifyLosslessSourceReset(newEp);

            AudioDeviceIOProcID procId = nullptr;
            st = AudioDeviceCreateIOProcID(aggId, TaurusCoreAudioIOProc, nullptr, &procId);
            if (st != noErr || !procId) {
                LogPrintf("macOS: AudioDeviceCreateIOProcID failed (%d)", static_cast<int>(st));
                AudioHardwareDestroyAggregateDevice(aggId);
                AudioHardwareDestroyProcessTap(tapId);
                return false;
            }

            st = AudioDeviceStart(aggId, procId);
            if (st != noErr) {
                LogPrintf("macOS: AudioDeviceStart failed (%d)", static_cast<int>(st));
                AudioDeviceDestroyIOProcID(aggId, procId);
                AudioHardwareDestroyAggregateDevice(aggId);
                AudioHardwareDestroyProcessTap(tapId);
                return false;
            }

            g_tapId = tapId;
            g_aggDeviceId.store(aggId, std::memory_order_release);
            g_ioProcId = procId;
            g_tappedSpotifyPid = spotifyPid;
            g_boundOutputUid = outUidStr;
            g_boundSampleRate = nominalRate;
            g_tapActive.store(true, std::memory_order_release);
            RefreshCurrentDeviceTelemetry();
            LogPrintf("macOS: Attached CoreAudio Process Tap to Spotify PID=%d @ %.0f Hz (tapBufOff=%u) -> %s",
                      static_cast<int>(spotifyPid), nominalRate, static_cast<unsigned>(subdevInputBufs), outUidStr.c_str());
            return true;
        }
    } else {
        LogPrintf("macOS 14.2 or later is required for CoreAudio Process Taps.");
        return false;
    }
}

void AudioSupervisorLoop() {
    AudioObjectPropertyAddress defOutAddr = {
        kAudioHardwarePropertyDefaultOutputDevice,
        kAudioObjectPropertyScopeGlobal,
        kAudioObjectPropertyElementMain
    };
    dispatch_queue_t q = dispatch_queue_create("com.taurus.suite.audio-listener", DISPATCH_QUEUE_SERIAL);
    AudioObjectPropertyListenerBlock listener = ^(UInt32, const AudioObjectPropertyAddress*) {
        if (g_stopAll.load(std::memory_order_acquire)) return;
        RefreshCurrentDeviceTelemetry();
        g_rebindRequested.store(true, std::memory_order_release);
    };
    AudioObjectAddPropertyListenerBlock(kAudioObjectSystemObject, &defOutAddr, q, listener);
    RefreshCurrentDeviceTelemetry();

    int failStreak = 0;
    auto nextRetryAt = std::chrono::steady_clock::time_point{};

    while (!g_stopAll.load(std::memory_order_acquire)) {
        pid_t pid = FindRunningSpotifyPid();
        bool wantRebind = g_rebindRequested.exchange(false, std::memory_order_acq_rel);

        {
            std::lock_guard<std::mutex> lk(g_audioCtrlLock);
            if (pid == 0) {
                failStreak = 0;
                if (g_tapActive.load(std::memory_order_acquire)) {
                    LogPrintf("macOS: Spotify exited, tearing down CoreAudio tap");
                    TearDownProcessTapLocked();
                }
            } else {
                AudioDeviceID defDev = GetDefaultOutputDeviceId();
                std::string curUid = (defDev != kAudioObjectUnknown)
                    ? GetDeviceStringProp(defDev, kAudioDevicePropertyDeviceUID) : std::string();
                double curRate = (defDev != kAudioObjectUnknown) ? GetDeviceNominalSampleRate(defDev) : 48000.0;
                bool needAttach = !g_tapActive.load(std::memory_order_acquire) ||
                                  (pid != g_tappedSpotifyPid) ||
                                  wantRebind ||
                                  (!curUid.empty() && curUid != g_boundOutputUid) ||
                                  (g_boundSampleRate > 0.0 && std::fabs(curRate - g_boundSampleRate) > 1.0);
                auto now = std::chrono::steady_clock::now();
                if (needAttach && (wantRebind || now >= nextRetryAt)) {
                    TearDownProcessTapLocked();
                    if (AttachSpotifyProcessTapLocked(pid)) {
                        failStreak = 0;
                        nextRetryAt = now;
                    } else {
                        ++failStreak;
                        int backoffMs = std::min(10000, 1200 * (1 << std::min(failStreak - 1, 3)));
                        nextRetryAt = now + std::chrono::milliseconds(backoffMs);
                    }
                }
            }
        }
        // Sleep in short slices so shutdown exits promptly
        for (int s = 0; s < 6 && !g_stopAll.load(std::memory_order_acquire); ++s) {
            std::this_thread::sleep_for(std::chrono::milliseconds(200));
        }
    }

    AudioObjectRemovePropertyListenerBlock(kAudioObjectSystemObject, &defOutAddr, q, listener);
    dispatch_sync(q, ^{});
    std::lock_guard<std::mutex> lk(g_audioCtrlLock);
    TearDownProcessTapLocked();
}

// --- HTTP/1.1 Loopback Server on 127.0.0.1:49731 ---
std::string ResolveAllowedOrigin(const std::string& origin) {
    if (origin.empty()) return "https://xpui.app.spotify.com";
    for (unsigned char ch : origin) {
        if (ch < 32 || ch >= 127) return "";
    }
    if (origin == "https://xpui.app.spotify.com") return origin;
    const char* prefix = nullptr;
    if (origin == "http://127.0.0.1" || origin == "http://localhost") return origin;
    if (origin.rfind("http://127.0.0.1:", 0) == 0) prefix = "http://127.0.0.1:";
    else if (origin.rfind("http://localhost:", 0) == 0) prefix = "http://localhost:";
    if (prefix) {
        std::string portStr = origin.substr(std::strlen(prefix));
        if (portStr.empty() || portStr.size() > 5) return "";
        unsigned long port = 0;
        for (char c : portStr) {
            if (c < '0' || c > '9') return "";
            port = port * 10 + static_cast<unsigned long>(c - '0');
        }
        if (port >= 1 && port <= 65535) return origin;
    }
    return "";
}

const std::string& GetStaticPresetsAndEqJson() {
    static const std::string kStatic = []() {
        std::ostringstream os;
        os.imbue(std::locale::classic());
        os << "\"presets\":[";
        for (int i = 0; i < kReverbPresetCount; ++i) {
            const auto& p = GetReverbPreset(i);
            if (i > 0) os << ",";
            os << "{\"index\":" << i << ",\"id\":\"" << p.id << "\",\"name\":\"" << p.name
               << "\",\"mix\":" << p.mixPercent << ",\"decay\":" << p.decaySec
               << ",\"decayHigh\":" << p.decayHighSec << "}";
        }
        os << "],\"eqFrequencies\":[";
        for (int i = 0; i < kEqBandCount; ++i) { if (i > 0) os << ","; os << kEqFrequencies[i]; }
        os << "]";
        return os.str();
    }();
    return kStatic;
}

std::string SerializeLosslessStatusJson(bool includeFiles) {
    LosslessStatus ls = ReadLosslessStatus();
    std::ostringstream os;
    os.imbue(std::locale::classic());
    os << "{\"active\":" << (ls.active ? "true" : "false")
       << ",\"state\":\"" << JsonEscape(ls.state) << "\""
       << ",\"file\":\"" << JsonEscape(ls.file) << "\""
       << ",\"fileSampleRate\":" << ls.fileSampleRate
       << ",\"fileBitDepth\":" << ls.fileBitDepth
       << ",\"fileChannels\":" << ls.fileChannels
       << ",\"matchScore\":" << SafeNum(ls.matchScore)
       << ",\"gain\":" << SafeNum(ls.gain)
       << ",\"replacedSec\":" << SafeNum(ls.replacedSec)
       << ",\"filePosSec\":" << SafeNum(ls.filePosSec)
       << ",\"abxMode\":" << ls.abxMode
       << ",\"error\":\"" << JsonEscape(ls.error) << "\"";
    if (includeFiles) {
        auto files = ListLosslessFiles();
        os << ",\"files\":[";
        for (size_t i = 0; i < files.size(); ++i) {
            const auto& f = files[i];
            if (i > 0) os << ",";
            os << "{\"name\":\"" << JsonEscape(f.name) << "\",\"folder\":\"" << JsonEscape(f.folder)
               << "\",\"deletable\":" << (f.deletable ? "true" : "false")
               << ",\"sizeBytes\":" << f.sizeBytes << ",\"sampleRate\":" << f.sampleRate
               << ",\"bitDepth\":" << f.bitDepth << ",\"channels\":" << f.channels
               << ",\"durationSec\":" << SafeNum(f.durationSec) << "}";
        }
        os << "],\"extraDirs\":[";
        auto dirs = GetExtraLosslessDirs();
        for (size_t i = 0; i < dirs.size(); ++i) {
            if (i > 0) os << ",";
            os << "\"" << JsonEscape(dirs[i]) << "\"";
        }
        os << "]";
    }
    os << "}";
    return os.str();
}

std::string SerializeStateJson(const TaurusAudioConfig& c) {
    auto irFiles = GetCachedIrFiles();
    std::string devName, devId;
    {
        std::lock_guard<std::mutex> lk(g_stateLock);
        devName = g_curDeviceName;
        devId = g_curDeviceId;
    }
    std::ostringstream os;
    os.imbue(std::locale::classic());
    os << "{\"version\":\"4.1.0-macos\",\"platform\":\"macos\",\"config\":" << SerializeConfigJson(c)
       << ",\"telemetry\":{"
       << "\"hookInstalled\":" << (g_tapActive.load(std::memory_order_acquire) ? "true" : "false")
       << ",\"exclusiveActive\":false"
       << ",\"activeStreams\":" << (g_tapActive.load(std::memory_order_acquire) ? 1 : 0)
       << ",\"sampleRate\":" << g_sampleRate.load(std::memory_order_relaxed)
       << ",\"channels\":" << g_channels.load(std::memory_order_relaxed)
       << ",\"bitsPerSample\":32,\"isFloat\":true"
       << ",\"tailActive\":" << (g_tailActive.load(std::memory_order_relaxed) ? "true" : "false")
       << ",\"framesProcessed\":" << g_framesProcessed.load(std::memory_order_relaxed)
       << ",\"callbackCount\":" << g_callbackCount.load(std::memory_order_relaxed)
       << ",\"lastProcessUs\":" << g_lastProcessUs.load(std::memory_order_relaxed)
       << "},\"system\":{"
       << "\"audioDeviceName\":\"" << JsonEscape(devName) << "\""
       << ",\"audioDeviceId\":\"" << JsonEscape(devId) << "\""
       << ",\"safeModeActive\":" << (g_safeMode.load(std::memory_order_acquire) ? "true" : "false")
       << ",\"gamingModeActive\":false,\"cacheSizeMb\":0,\"cacheLimitMb\":0"
       << ",\"recording\":false,\"recordingDurationSec\":0,\"recMode\":0"
       << ",\"duckActive\":false"
       << "}," << GetStaticPresetsAndEqJson()
       << ",\"irFiles\":[";
    for (size_t i = 0; i < irFiles.size(); ++i) { if (i > 0) os << ","; os << "\"" << JsonEscape(irFiles[i]) << "\""; }
    os << "],\"lossless\":" << SerializeLosslessStatusJson(false)
       << ",\"webJam\":{\"running\":false,\"streamClients\":0,\"onlineGuests\":0,\"urls\":[]}}";
    return os.str();
}

std::string SerializeSpectrumJson(bool needChroma) {
    SpectrumSnapshot sp = ComputeLiveSpectrum(needChroma);
    std::ostringstream os;
    os.imbue(std::locale::classic());
    os << "{\"sampleRate\":" << sp.sampleRate
       << ",\"rms\":" << SafeNum(sp.rms) << ",\"peak\":" << SafeNum(sp.peak)
       << ",\"vuL\":" << SafeNum(sp.vuL) << ",\"vuR\":" << SafeNum(sp.vuR)
       << ",\"lufs\":" << SafeNum(sp.lufs) << ",\"lufsIntegrated\":" << SafeNum(sp.lufsIntegrated)
       << ",\"truePeakDb\":" << SafeNum(sp.truePeakDb) << ",\"dynamicRangeDb\":" << SafeNum(sp.dynamicRangeDb)
       << ",\"phaseCorr\":" << SafeNum(sp.phaseCorr) << ",\"subBassEnergy\":" << SafeNum(sp.subBassEnergy)
       << ",\"clipping\":" << (sp.clipping ? "true" : "false")
       << ",\"bpm\":" << SafeNum(sp.bpm) << ",\"silenceSec\":" << SafeNum(sp.silenceSec)
       << ",\"duckGain\":" << SafeNum(sp.duckGain) << ",\"bands\":[";
    for (uint32_t i = 0; i < kSpectrumBins; ++i) { if (i > 0) os << ","; os << SafeNum(sp.bands[i]); }
    os << "],\"waveform\":[";
    for (uint32_t i = 0; i < kOscilloscopePoints; ++i) { if (i > 0) os << ","; os << SafeNum(sp.waveform[i]); }
    os << "],\"waveL\":[";
    for (uint32_t i = 0; i < kOscilloscopePoints; ++i) { if (i > 0) os << ","; os << SafeNum(sp.waveL[i]); }
    os << "],\"waveR\":[";
    for (uint32_t i = 0; i < kOscilloscopePoints; ++i) { if (i > 0) os << ","; os << SafeNum(sp.waveR[i]); }
    os << "],\"chroma\":[";
    for (uint32_t i = 0; i < kChromaBins; ++i) { if (i > 0) os << ","; os << SafeNum(sp.chroma[i]); }
    os << "]}";
    return os.str();
}

std::string SerializePipelineJson(const TaurusAudioConfig& c) {
    LosslessStatus ls = ReadLosslessStatus();
    SpectrumSnapshot sp = ComputeLiveSpectrum(false);
    std::string devName;
    { std::lock_guard<std::mutex> lk(g_stateLock); devName = g_curDeviceName; }
    std::ostringstream os;
    os.imbue(std::locale::classic());
    os << "{\"masterEnabled\":" << (c.masterEnabled ? "true" : "false")
       << ",\"safeMode\":" << (g_safeMode.load(std::memory_order_acquire) ? "true" : "false")
       << ",\"exclusiveActive\":false"
       << ",\"sampleRate\":" << g_sampleRate.load(std::memory_order_relaxed)
       << ",\"bitsPerSample\":32"
       << ",\"processUs\":" << g_lastProcessUs.load(std::memory_order_relaxed)
       << ",\"lufs\":" << SafeNum(sp.lufs) << ",\"lufsIntegrated\":" << SafeNum(sp.lufsIntegrated)
       << ",\"truePeakDb\":" << SafeNum(sp.truePeakDb) << ",\"dynamicRangeDb\":" << SafeNum(sp.dynamicRangeDb)
       << ",\"clipping\":" << (sp.clipping ? "true" : "false")
       << ",\"stages\":["
       << "{\"name\":\"CoreAudio Process Tap\",\"active\":" << (g_tapActive.load() ? "true" : "false")
       << ",\"detail\":\"" << (ls.active ? ("Lossless " + std::to_string(ls.fileBitDepth) + "b/" + std::to_string(ls.fileSampleRate) + "Hz") : "Spotify Process Tap 32f") << "\"},"
       << "{\"name\":\"10-Band AutoEQ / REW PEQ\",\"active\":" << (c.masterEnabled && c.peqEnabled ? "true" : "false") << ",\"detail\":\"" << (c.peqEnabled ? "Active" : "Bypass") << "\"},"
       << "{\"name\":\"STFT Vocal / 4-Stem\",\"active\":" << (c.masterEnabled && (c.vocalEnabled || c.stemsEnabled) ? "true" : "false") << ",\"detail\":\"" << (c.stemsEnabled ? "4-Stem" : "Vocal") << "\"},"
       << "{\"name\":\"Spatial / BS2B / HeadTrack / HRIR\",\"active\":" << (c.masterEnabled && (c.spatialEnabled || c.crossfeedEnabled || c.headTrackEnabled || c.convolverEnabled) ? "true" : "false") << ",\"detail\":\"Stereo Field\"},"
       << "{\"name\":\"FDN Studio Reverb\",\"active\":" << (c.masterEnabled && c.reverbEnabled ? "true" : "false") << ",\"detail\":\"" << JsonEscape(GetReverbPreset(c.reverbPreset).name) << "\"},"
       << "{\"name\":\"CoreAudio Output\",\"active\":" << (g_tapActive.load() ? "true" : "false") << ",\"detail\":\"" << JsonEscape(devName) << "\"}"
       << "]}";
    return os.str();
}

std::string BuildHttpResponse(int status, const char* statusText, const char* contentType,
                              const std::string& body, bool keepAlive, const std::string& allowedOrigin) {
    std::ostringstream r;
    r.imbue(std::locale::classic());
    r << "HTTP/1.1 " << status << " " << statusText << "\r\n";
    if (!allowedOrigin.empty()) {
        r << "Access-Control-Allow-Origin: " << allowedOrigin << "\r\n"
          << "Vary: Origin\r\n"
          << "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
          << "Access-Control-Allow-Headers: Content-Type\r\n"
          << "Access-Control-Allow-Private-Network: true\r\n";
    }
    r << "Cache-Control: no-store\r\nConnection: " << (keepAlive ? "keep-alive" : "close") << "\r\n";
    if (contentType && !body.empty()) {
        r << "Content-Type: " << contentType << "\r\nContent-Length: " << body.size() << "\r\n\r\n" << body;
    } else {
        r << "Content-Length: 0\r\n\r\n";
    }
    return r.str();
}

std::string DispatchHttpRequest(const std::string& method, const std::string& rawTarget,
                                const std::string& body, bool keepAlive, const std::string& allowedOrigin) {
    std::string path = rawTarget;
    std::string query;
    size_t qpos = path.find('?');
    if (qpos != std::string::npos) {
        query = path.substr(qpos + 1);
        path.resize(qpos);
    }

    if (method == "OPTIONS") {
        return BuildHttpResponse(204, "No Content", nullptr, "", keepAlive, allowedOrigin);
    }
    if (method == "GET" && (path == "/api/state" || path == "/")) {
        return BuildHttpResponse(200, "OK", "application/json", SerializeStateJson(g_config.Load()), keepAlive, allowedOrigin);
    }
    if (method == "GET" && path == "/api/spectrum") {
        bool needChroma = (query.find("chroma=0") == std::string::npos);
        return BuildHttpResponse(200, "OK", "application/json", SerializeSpectrumJson(needChroma), keepAlive, allowedOrigin);
    }
    if (method == "GET" && path == "/api/pipeline") {
        return BuildHttpResponse(200, "OK", "application/json", SerializePipelineJson(g_config.Load()), keepAlive, allowedOrigin);
    }
    if (method == "POST" && path == "/api/config") {
        if (!ApplyJsonPatch(body, true)) {
            return BuildHttpResponse(400, "Bad Request", "application/json", "{\"error\":\"invalid_json\"}", keepAlive, allowedOrigin);
        }
        return BuildHttpResponse(200, "OK", "application/json", SerializeStateJson(g_config.Load()), keepAlive, allowedOrigin);
    }
    if (method == "POST" && path == "/api/automix") {
        JsonVal j; double f = 0.0, g = 1.0, bs = 0.0;
        if (!ParseJsonObject(body, j)) {
            return BuildHttpResponse(400, "Bad Request", "application/json", "{\"error\":\"invalid_json\"}", keepAlive, allowedOrigin);
        }
        GetNum(j, "filter", f); GetNum(j, "gain", g); GetNum(j, "bassSwap", bs);
        SetAutoMixTransient(static_cast<float>(f), static_cast<float>(g), static_cast<float>(bs));
        return BuildHttpResponse(200, "OK", "application/json", "{\"ok\":true}", keepAlive, allowedOrigin);
    }
    if (method == "POST" && path == "/api/headtrack") {
        JsonVal j; double yaw = 0.0, pitch = 0.0;
        if (!ParseJsonObject(body, j)) {
            return BuildHttpResponse(400, "Bad Request", "application/json", "{\"error\":\"invalid_json\"}", keepAlive, allowedOrigin);
        }
        GetNum(j, "yaw", yaw); GetNum(j, "pitch", pitch);
        SetHeadTrackPose(static_cast<float>(yaw), static_cast<float>(pitch));
        return BuildHttpResponse(200, "OK", "application/json", "{\"ok\":true}", keepAlive, allowedOrigin);
    }
    if (method == "POST" && path == "/api/reset") {
        g_config.RequestReset();
        ResetIntegratedLoudness();
        return BuildHttpResponse(200, "OK", "application/json", SerializeStateJson(g_config.Load()), keepAlive, allowedOrigin);
    }
    if (method == "POST" && (path == "/api/track" || path == "/api/jam/state")) {
        JsonVal j;
        if (ParseJsonObject(body, j)) {
            std::lock_guard<std::mutex> lk(g_stateLock);
            GetStr(j, "title", g_trackTitle);
            GetStr(j, "artist", g_trackArtist);
            GetStr(j, "qualityBadge", g_trackBadge);
            GetBool(j, "isPlaying", g_trackPlaying);
        }
        return BuildHttpResponse(200, "OK", "application/json", "{\"ok\":true}", keepAlive, allowedOrigin);
    }
    if (method == "GET" && path == "/api/audio/devices") {
        auto devs = ListCoreAudioOutputDevices();
        std::ostringstream os;
        os << "{\"devices\":[";
        for (size_t i = 0; i < devs.size(); ++i) {
            if (i > 0) os << ",";
            os << "{\"id\":\"" << JsonEscape(devs[i].uid) << "\",\"name\":\"" << JsonEscape(devs[i].name)
               << "\",\"isDefault\":" << (devs[i].isDefault ? "true" : "false") << "}";
        }
        os << "]}";
        return BuildHttpResponse(200, "OK", "application/json", os.str(), keepAlive, allowedOrigin);
    }
    if (method == "POST" && path == "/api/audio/device") {
        JsonVal j; std::string uid;
        bool ok = ParseJsonObject(body, j) && GetStr(j, "id", uid) && SwitchCoreAudioOutputDevice(uid);
        return BuildHttpResponse(ok ? 200 : 400, ok ? "OK" : "Bad Request", "application/json",
                                 ok ? "{\"ok\":true}" : "{\"ok\":false}", keepAlive, allowedOrigin);
    }
    if (method == "GET" && path == "/api/lossless/files") {
        return BuildHttpResponse(200, "OK", "application/json", SerializeLosslessStatusJson(true), keepAlive, allowedOrigin);
    }
    if (method == "GET" && path == "/api/lossless/dirs") {
        auto dirs = GetExtraLosslessDirs();
        std::ostringstream os; os << "{\"dirs\":[";
        for (size_t i = 0; i < dirs.size(); ++i) { if (i > 0) os << ","; os << "\"" << JsonEscape(dirs[i]) << "\""; }
        os << "]}";
        return BuildHttpResponse(200, "OK", "application/json", os.str(), keepAlive, allowedOrigin);
    }
    if (method == "POST" && path == "/api/lossless/dirs") {
        JsonVal j; std::vector<std::string> dirs; bool ok = false;
        if (ParseJsonObject(body, j)) {
            if (const JsonVal* arr = j.Get("dirs"); arr && arr->type == JsonVal::Array) {
                for (const auto& it : arr->arr) if (it.type == JsonVal::String && !it.str.empty()) dirs.push_back(it.str);
                ok = SetExtraLosslessDirs(dirs);
            }
        }
        return BuildHttpResponse(ok ? 200 : 400, ok ? "OK" : "Bad Request", "application/json",
                                 SerializeLosslessStatusJson(true), keepAlive, allowedOrigin);
    }
    if (method == "POST" && path == "/api/lossless/abx") {
        JsonVal j; double mode = 0.0;
        if (ParseJsonObject(body, j) && GetNum(j, "mode", mode)) SetLosslessAbxMode(static_cast<int>(std::lround(mode)));
        return BuildHttpResponse(200, "OK", "application/json", SerializeLosslessStatusJson(false), keepAlive, allowedOrigin);
    }
    if (method == "POST" && path == "/api/lossless/attach") {
        JsonVal j; std::string file; double hintSec = -1.0;
        if (ParseJsonObject(body, j)) { GetStr(j, "file", file); GetNum(j, "hintSec", hintSec); }
        bool ok = !file.empty() && StartLosslessAnchor(file, hintSec);
        return BuildHttpResponse(ok ? 200 : 400, ok ? "OK" : "Bad Request", "application/json", SerializeLosslessStatusJson(false), keepAlive, allowedOrigin);
    }
    if (method == "POST" && path == "/api/lossless/stop") {
        StopLossless();
        return BuildHttpResponse(200, "OK", "application/json", SerializeLosslessStatusJson(false), keepAlive, allowedOrigin);
    }
    if (method == "POST" && path == "/api/lossless/delete") {
        JsonVal j; std::string file;
        if (ParseJsonObject(body, j)) GetStr(j, "file", file);
        bool ok = !file.empty() && DeleteLosslessFile(file);
        return BuildHttpResponse(ok ? 200 : 404, ok ? "OK" : "Not Found", "application/json", SerializeLosslessStatusJson(true), keepAlive, allowedOrigin);
    }
    if (method == "POST" && path == "/api/safemode") {
        JsonVal j; bool en = false;
        if (!ParseJsonObject(body, j) || !GetBool(j, "enabled", en)) {
            return BuildHttpResponse(400, "Bad Request", "application/json", "{\"error\":\"invalid_json\"}", keepAlive, allowedOrigin);
        }
        SetSafeModePersisted(en);
        return BuildHttpResponse(200, "OK", "application/json", SerializeStateJson(g_config.Load()), keepAlive, allowedOrigin);
    }
    if (method == "GET" && path == "/api/playlog") {
        return BuildHttpResponse(200, "OK", "application/json", ReadPlaylogJsonArray(250), keepAlive, allowedOrigin);
    }
    if (method == "POST" && path == "/api/playlog") {
        JsonVal j;
        if (!ParseJsonObject(body, j)) {
            return BuildHttpResponse(400, "Bad Request", "application/json", "{\"error\":\"invalid_json\"}", keepAlive, allowedOrigin);
        }
        AppendPlaylogEntry(body);
        return BuildHttpResponse(200, "OK", "application/json", "{\"ok\":true}", keepAlive, allowedOrigin);
    }
    if (method == "GET" && path == "/api/jam/commands") {
        return BuildHttpResponse(200, "OK", "application/json", "{\"commands\":[]}", keepAlive, allowedOrigin);
    }
    if (method == "GET" && path == "/api/jam/chat") {
        return BuildHttpResponse(200, "OK", "application/json", "{\"messages\":[],\"onlineGuests\":0}", keepAlive, allowedOrigin);
    }
    return BuildHttpResponse(404, "Not Found", "application/json", "{\"error\":\"not_found\"}", keepAlive, allowedOrigin);
}

// Single-threaded poll()-multiplexed keep-alive HTTP server: zero detached threads, bounded connections, clean shutdown
struct HttpConn {
    int fd = -1;
    std::string inBuf;
    std::string outBuf;
    size_t outOff = 0;
    int reqCount = 0;
    bool closeAfterSend = false;
    std::chrono::steady_clock::time_point lastActive;
};

void ProcessConnInput(HttpConn& c) {
    while (!c.closeAfterSend) {
        size_t hdrEnd = c.inBuf.find("\r\n\r\n");
        if (hdrEnd == std::string::npos) {
            if (c.inBuf.size() > kMaxHttpBodyBytes) c.closeAfterSend = true;
            return;
        }
        size_t lineEnd = c.inBuf.find("\r\n");
        if (lineEnd == std::string::npos || lineEnd > hdrEnd) { c.closeAfterSend = true; return; }
        std::string firstLine = c.inBuf.substr(0, lineEnd);

        size_t sp1 = firstLine.find(' ');
        size_t sp2 = (sp1 != std::string::npos) ? firstLine.find(' ', sp1 + 1) : std::string::npos;
        if (sp1 == std::string::npos || sp2 == std::string::npos) { c.closeAfterSend = true; return; }
        std::string method = firstLine.substr(0, sp1);
        std::string target = firstLine.substr(sp1 + 1, sp2 - sp1 - 1);
        std::string proto = firstLine.substr(sp2 + 1);

        size_t contentLen = 0;
        bool hasCl = false, hasTe = false;
        bool keepAlive = (proto.find("1.0") == std::string::npos);
        std::string originHdr;

        size_t pos = lineEnd + 2;
        while (pos < hdrEnd) {
            size_t next = c.inBuf.find("\r\n", pos);
            if (next == std::string::npos || next > hdrEnd) next = hdrEnd;
            std::string line = c.inBuf.substr(pos, next - pos);
            pos = next + 2;
            size_t colon = line.find(':');
            if (colon == std::string::npos) continue;
            std::string name = line.substr(0, colon);
            for (char& ch : name) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
            size_t vs = colon + 1;
            while (vs < line.size() && (line[vs] == ' ' || line[vs] == '\t')) ++vs;
            std::string val = line.substr(vs);
            while (!val.empty() && (val.back() == ' ' || val.back() == '\t')) val.pop_back();
            if (name == "content-length") {
                if (hasCl || val.empty()) { c.closeAfterSend = true; return; }
                for (char ch : val) if (!std::isdigit(static_cast<unsigned char>(ch))) { c.closeAfterSend = true; return; }
                contentLen = static_cast<size_t>(std::strtoull(val.c_str(), nullptr, 10));
                if (contentLen > kMaxHttpBodyBytes) { c.closeAfterSend = true; return; }
                hasCl = true;
            } else if (name == "transfer-encoding") {
                hasTe = true;
            } else if (name == "connection") {
                std::string vl = val;
                for (char& ch : vl) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
                if (vl.find("close") != std::string::npos) keepAlive = false;
                else if (vl.find("keep-alive") != std::string::npos) keepAlive = true;
            } else if (name == "origin") {
                originHdr = val;
            }
        }
        if (hasTe) { c.closeAfterSend = true; return; }

        size_t totalLen = hdrEnd + 4 + contentLen;
        if (c.inBuf.size() < totalLen) return;

        std::string body = c.inBuf.substr(hdrEnd + 4, contentLen);
        c.inBuf.erase(0, totalLen);
        if (c.inBuf.empty() && c.inBuf.capacity() > 16384) {
            std::string().swap(c.inBuf);
        }

        ++c.reqCount;
        if (c.reqCount >= kMaxHttpReqsPerConn) keepAlive = false;

        std::string allowedOrigin = ResolveAllowedOrigin(originHdr);
        if (!originHdr.empty() && allowedOrigin.empty()) {
            c.outBuf += BuildHttpResponse(403, "Forbidden", "application/json", "{\"error\":\"origin_forbidden\"}", false, "");
            c.closeAfterSend = true;
            return;
        }

        c.outBuf += DispatchHttpRequest(method, target, body, keepAlive, allowedOrigin);
        if (!keepAlive) {
            c.closeAfterSend = true;
            return;
        }
    }
}

void HttpServerLoop() {
    int srv = socket(AF_INET, SOCK_STREAM, 0);
    if (srv < 0) return;
    int one = 1;
    setsockopt(srv, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
    int fl = fcntl(srv, F_GETFL, 0);
    if (fl >= 0) fcntl(srv, F_SETFL, fl | O_NONBLOCK);

    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    addr.sin_port = htons(kHttpPort);
    if (bind(srv, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) != 0 || listen(srv, 16) != 0) {
        LogPrintf("macOS: Could not bind 127.0.0.1:%u", kHttpPort);
        close(srv);
        return;
    }
    LogPrintf("macOS: HTTP control server listening on http://127.0.0.1:%u", kHttpPort);

    std::vector<HttpConn> conns;
    std::vector<struct pollfd> pfds;
    char tmp[4096];

    while (!g_stopAll.load(std::memory_order_acquire)) {
        pfds.clear();
        pfds.push_back({srv, POLLIN, 0});
        for (const auto& c : conns) {
            short ev = 0;
            if (!c.closeAfterSend) ev |= POLLIN;
            if (c.outOff < c.outBuf.size()) ev |= POLLOUT;
            pfds.push_back({c.fd, ev, 0});
        }

        int rc = poll(pfds.data(), static_cast<nfds_t>(pfds.size()), 200);
        auto now = std::chrono::steady_clock::now();

        if (rc > 0 && (pfds[0].revents & POLLIN)) {
            for (;;) {
                int cli = accept(srv, nullptr, nullptr);
                if (cli < 0) break;
                if (conns.size() >= kMaxHttpClients) {
                    close(cli);
                    continue;
                }
                int nodelay = 1;
                setsockopt(cli, IPPROTO_TCP, TCP_NODELAY, &nodelay, sizeof(nodelay));
                int cfl = fcntl(cli, F_GETFL, 0);
                if (cfl >= 0) fcntl(cli, F_SETFL, cfl | O_NONBLOCK);
                HttpConn nc;
                nc.fd = cli;
                nc.lastActive = now;
                conns.push_back(std::move(nc));
            }
        }

        // Service existing clients in reverse order so swap/erase is O(1) safe
        for (size_t idx = pfds.size(); idx-- > 1; ) {
            size_t ci = idx - 1;
            if (ci >= conns.size()) continue;
            HttpConn& c = conns[ci];
            short rev = pfds[idx].revents;
            bool drop = false;

            if (rev & (POLLERR | POLLHUP | POLLNVAL)) {
                drop = true;
            }
            if (!drop && (rev & POLLIN)) {
                ssize_t n = recv(c.fd, tmp, sizeof(tmp), 0);
                if (n > 0) {
                    c.inBuf.append(tmp, static_cast<size_t>(n));
                    c.lastActive = now;
                    ProcessConnInput(c);
                } else if (n == 0 || (errno != EAGAIN && errno != EWOULDBLOCK)) {
                    drop = true;
                }
            }
            if (!drop && c.outOff < c.outBuf.size()) {
                ssize_t n = send(c.fd, c.outBuf.data() + c.outOff, c.outBuf.size() - c.outOff, 0);
                if (n > 0) {
                    c.outOff += static_cast<size_t>(n);
                    c.lastActive = now;
                    if (c.outOff >= c.outBuf.size()) {
                        c.outBuf.clear();
                        c.outOff = 0;
                        if (c.outBuf.capacity() > 32768) std::string().swap(c.outBuf);
                        if (c.closeAfterSend) drop = true;
                    }
                } else if (n < 0 && errno != EAGAIN && errno != EWOULDBLOCK) {
                    drop = true;
                }
            }
            if (!drop && c.closeAfterSend && c.outOff >= c.outBuf.size()) {
                drop = true;
            }
            if (!drop && std::chrono::duration_cast<std::chrono::seconds>(now - c.lastActive).count() >= kHttpIdleTimeoutSec) {
                drop = true;
            }
            if (drop) {
                close(c.fd);
                conns.erase(conns.begin() + static_cast<ptrdiff_t>(ci));
            }
        }
    }

    for (auto& c : conns) close(c.fd);
    close(srv);
}

void LaunchPythonHelperIfPresent() {
    std::string cfgDir = WToUtf8(GetConfigDirectory());
    std::string helperPath = cfgDir + "/soulseek_helper.py";
    struct stat st{};
    if (stat(helperPath.c_str(), &st) != 0) return;

    std::string pidStr = std::to_string(static_cast<long>(getpid()));
    const char* pyBin = "/usr/bin/python3";
    if (access("/opt/homebrew/bin/python3", X_OK) == 0) pyBin = "/opt/homebrew/bin/python3";
    else if (access("/usr/local/bin/python3", X_OK) == 0) pyBin = "/usr/local/bin/python3";

    char* argv[] = {
        const_cast<char*>(pyBin),
        const_cast<char*>(helperPath.c_str()),
        const_cast<char*>("--parent-pid"),
        const_cast<char*>(pidStr.c_str()),
        nullptr
    };
    pid_t child = 0;
    if (posix_spawn(&child, pyBin, nullptr, nullptr, argv, environ) == 0) {
        g_helperPid.store(child, std::memory_order_release);
        LogPrintf("macOS: Spawned Python helper PID=%d (%s)", static_cast<int>(child), helperPath.c_str());
    }
}

void StopPythonHelper() {
    pid_t pid = g_helperPid.exchange(0, std::memory_order_acq_rel);
    if (pid <= 0) return;
    kill(pid, SIGTERM);
    int status = 0;
    for (int i = 0; i < 20; ++i) {
        if (waitpid(pid, &status, WNOHANG) == pid) return;
        std::this_thread::sleep_for(std::chrono::milliseconds(50));
    }
    kill(pid, SIGKILL);
    waitpid(pid, &status, 0);
}

} // namespace

// --- Native macOS Frosted Liquid Glass Mini-HUD Controller ---
@interface TaurusHudController : NSObject
@property (strong) NSPanel* panel;
@property (strong) NSTextField* titleLabel;
@property (strong) NSTextField* subLabel;
@property (strong) NSTextField* badgeLabel;
@property (strong) NSTimer* timer;
@property (assign) BOOL fastTick;
@property (copy) NSString* lastTitle;
@property (copy) NSString* lastSub;
@property (copy) NSString* lastBadge;
- (void)setup;
- (void)rescheduleTimer:(NSTimeInterval)interval fast:(BOOL)fast;
- (void)tick;
- (void)shutdown;
@end

@implementation TaurusHudController
- (void)setup {
    NSRect rect = NSMakeRect(40, 40, 320, 74);
    self.panel = [[NSPanel alloc] initWithContentRect:rect
                                            styleMask:(NSWindowStyleMaskNonactivatingPanel | NSWindowStyleMaskBorderless)
                                              backing:NSBackingStoreBuffered
                                                defer:NO];
    self.panel.level = NSFloatingWindowLevel;
    self.panel.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorStationary;
    self.panel.opaque = NO;
    self.panel.backgroundColor = [NSColor clearColor];
    self.panel.movableByWindowBackground = YES;
    self.panel.hasShadow = YES;

    NSVisualEffectView* fx = [[NSVisualEffectView alloc] initWithFrame:NSMakeRect(0, 0, 320, 74)];
    fx.material = NSVisualEffectMaterialHUDWindow;
    fx.blendingMode = NSVisualEffectBlendingModeBehindWindow;
    fx.state = NSVisualEffectStateActive;
    fx.wantsLayer = YES;
    fx.layer.cornerRadius = 18.0;
    fx.layer.masksToBounds = YES;
    fx.layer.borderWidth = 1.0;
    fx.layer.borderColor = [[NSColor colorWithWhite:1.0 alpha:0.16] CGColor];

    self.titleLabel = [NSTextField labelWithString:@"Taurus Suite v4.1"];
    self.titleLabel.frame = NSMakeRect(16, 40, 224, 20);
    self.titleLabel.font = [NSFont systemFontOfSize:13 weight:NSFontWeightBold];
    self.titleLabel.textColor = [NSColor whiteColor];
    self.titleLabel.lineBreakMode = NSLineBreakByTruncatingTail;

    self.subLabel = [NSTextField labelWithString:@"macOS CoreAudio Process Tap"];
    self.subLabel.frame = NSMakeRect(16, 18, 224, 18);
    self.subLabel.font = [NSFont systemFontOfSize:11 weight:NSFontWeightRegular];
    self.subLabel.textColor = [NSColor colorWithWhite:1.0 alpha:0.72];
    self.subLabel.lineBreakMode = NSLineBreakByTruncatingTail;

    self.badgeLabel = [NSTextField labelWithString:@"COREAUDIO"];
    self.badgeLabel.frame = NSMakeRect(242, 28, 68, 18);
    self.badgeLabel.alignment = NSTextAlignmentRight;
    self.badgeLabel.font = [NSFont monospacedSystemFontOfSize:9.5 weight:NSFontWeightBold];
    self.badgeLabel.textColor = [NSColor colorWithRed:0.11 green:0.84 blue:0.38 alpha:1.0];

    [fx addSubview:self.titleLabel];
    [fx addSubview:self.subLabel];
    [fx addSubview:self.badgeLabel];
    self.panel.contentView = fx;

    self.fastTick = NO;
    [self rescheduleTimer:2.0 fast:NO];
}

- (void)rescheduleTimer:(NSTimeInterval)interval fast:(BOOL)fast {
    [self.timer invalidate];
    self.fastTick = fast;
    self.timer = [NSTimer scheduledTimerWithTimeInterval:interval
                                                  target:self
                                                selector:@selector(tick)
                                                userInfo:nil
                                                 repeats:YES];
    self.timer.tolerance = interval * 0.25;
}

- (void)shutdown {
    [self.timer invalidate];
    self.timer = nil;
    if (self.panel.isVisible) [self.panel orderOut:nil];
}

- (void)tick {
    if (g_stopAll.load(std::memory_order_acquire)) return;
    TaurusAudioConfig cfg = g_config.Load();
    if (!cfg.miniHudEnabled) {
        if (self.panel.isVisible) [self.panel orderOut:nil];
        if (self.fastTick) [self rescheduleTimer:2.0 fast:NO];
        return;
    }
    if (!self.panel.isVisible) [self.panel orderFront:nil];
    if (!self.fastTick) [self rescheduleTimer:0.5 fast:YES];

    std::string title, artist, badge;
    {
        std::lock_guard<std::mutex> lk(g_stateLock);
        title = g_trackTitle;
        artist = g_trackArtist;
        badge = g_trackBadge;
    }
    if (!title.empty()) {
        NSString* nsTitle = SafeNSString(title);
        if (![nsTitle isEqualToString:self.lastTitle]) {
            self.lastTitle = nsTitle;
            self.titleLabel.stringValue = nsTitle;
        }
    }
    if (!artist.empty()) {
        NSString* nsSub = SafeNSString(artist);
        if (![nsSub isEqualToString:self.lastSub]) {
            self.lastSub = nsSub;
            self.subLabel.stringValue = nsSub;
        }
    }
    LosslessStatus ls = ReadLosslessStatus();
    NSString* nsBadge = nil;
    if (ls.active) {
        nsBadge = @"FLAC";
    } else if (!badge.empty()) {
        nsBadge = SafeNSString(badge);
    } else {
        nsBadge = g_tapActive.load(std::memory_order_acquire) ? @"DSP ON" : @"IDLE";
    }
    if (![nsBadge isEqualToString:self.lastBadge]) {
        self.lastBadge = nsBadge;
        self.badgeLabel.stringValue = nsBadge;
    }
}
@end

static dispatch_source_t CreateSignalSource(int sig, TaurusHudController* hud) {
    dispatch_source_t src = dispatch_source_create(
        DISPATCH_SOURCE_TYPE_SIGNAL, static_cast<uintptr_t>(sig), 0, dispatch_get_main_queue());
    dispatch_source_set_event_handler(src, ^{
        if (g_stopAll.exchange(true, std::memory_order_acq_rel)) return;
        [hud shutdown];
        [NSApp stop:nil];
        NSEvent* wakeup = [NSEvent otherEventWithType:NSEventTypeApplicationDefined
                                             location:NSZeroPoint
                                        modifierFlags:0
                                            timestamp:0
                                         windowNumber:0
                                              context:nil
                                              subtype:0
                                                data1:0
                                                data2:0];
        [NSApp postEvent:wakeup atStart:YES];
    });
    dispatch_resume(src);
    return src;
}

int main(int argc, const char* argv[]) {
    (void)argc; (void)argv;
    signal(SIGPIPE, SIG_IGN);
    signal(SIGINT, SIG_IGN);
    signal(SIGTERM, SIG_IGN);

    LogInit(true);
    LogPrintf("=== Taurus Suite v4.1 macOS CoreAudio Daemon starting (pid=%d) ===", static_cast<int>(getpid()));
    LoadSafeModeFlag();
    LoadConfigFromDisk();
    LaunchPythonHelperIfPresent();

    std::thread audioThread(AudioSupervisorLoop);
    std::thread httpThread(HttpServerLoop);

    @autoreleasepool {
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
        TaurusHudController* hud = [[TaurusHudController alloc] init];
        [hud setup];

        // Use GCD signal sources + [NSApp stop:nil] so [NSApp run] returns cleanly
        // and tears down the CoreAudio Process Tap (unmuting Spotify) + helper process.
        dispatch_source_t sigIntSrc = CreateSignalSource(SIGINT, hud);
        dispatch_source_t sigTermSrc = CreateSignalSource(SIGTERM, hud);

        [NSApp run];

        dispatch_source_cancel(sigIntSrc);
        dispatch_source_cancel(sigTermSrc);
        [hud shutdown];
    }

    g_stopAll.store(true, std::memory_order_release);
    if (audioThread.joinable()) audioThread.join();
    if (httpThread.joinable()) httpThread.join();
    StopPythonHelper();
    LogPrintf("=== Taurus Suite v4.1 macOS Daemon stopped cleanly ===");
    return 0;
}
