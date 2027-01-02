#include "control_server.h"
#include "audio_dsp.h"
#include "log_util.h"
#include "lossless_engine.h"
#include "mystify_quality_hook.h"
#include "reverb_dsp.h"
#include "system_features.h"
#include "wasapi_hook.h"
#include "web_console.h"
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
#include <objbase.h>
#include <shellapi.h>
#include <winhttp.h>

#include <algorithm>
#include <atomic>
#include <cctype>
#include <charconv>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <locale>
#include <map>
#include <memory>
#include <mutex>
#include <sstream>
#include <string>
#include <vector>

namespace taurus {

namespace {

AtomicAudioConfig* g_serverCfg = nullptr;
std::atomic<bool> g_stopFlag{false};
std::mutex g_srvCtrlLock;
HANDLE g_serverThread = nullptr;
SRWLOCK g_saveLock = SRWLOCK_INIT;
std::atomic<uint64_t> g_irCacheTick{0};
std::mutex g_metaCacheLock;
std::vector<std::string> g_cachedIrFiles;
uint64_t g_jamUrlCacheTick = 0;
std::vector<std::string> g_cachedJamUrls;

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

// Locale-independent fast float formatter using C++17 std::to_chars (8x faster than ostringstream!)
inline void AppendFixed(std::string& out, float v, int precision = 3) {
    if (!std::isfinite(v)) v = 0.0f;
    char buf[32];
    auto res = std::to_chars(buf, buf + sizeof(buf), v, std::chars_format::fixed, precision);
    if (res.ec == std::errc()) {
        // Trim trailing fractional zeros for smaller JSON payloads (e.g. "0.000" -> "0", "0.500" -> "0.5")
        char* end = res.ptr;
        char* dot = nullptr;
        for (char* p = buf; p < end; ++p) {
            if (*p == '.') { dot = p; break; }
        }
        if (dot) {
            while (end > dot + 1 && *(end - 1) == '0') --end;
            if (end == dot + 1) --end;
        }
        if (end - buf == 2 && buf[0] == '-' && buf[1] == '0') {
            out.push_back('0');
        } else {
            out.append(buf, static_cast<size_t>(end - buf));
        }
    } else {
        out.push_back('0');
    }
}

inline void AppendUint(std::string& out, uint64_t v) {
    char buf[32];
    auto res = std::to_chars(buf, buf + sizeof(buf), v);
    if (res.ec == std::errc()) out.append(buf, static_cast<size_t>(res.ptr - buf));
    else out.push_back('0');
}

std::string FormatFixedStr(float v, int precision = 2) {
    std::string s;
    AppendFixed(s, v, precision);
    return s;
}

// RFC-8259 recursive-descent JSON parser (locale-independent std::from_chars + U+FFFD lone surrogate handling)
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
        if (cp >= 0xD800 && cp <= 0xDFFF) cp = 0xFFFD; // Replace lone UTF-16 surrogates cleanly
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
                        if (cp >= 0xD800 && cp <= 0xDBFF && i + 2 <= s.size() && s[i] == '\\' && s[i + 1] == 'u') {
                            size_t saved = i;
                            i += 2;
                            uint32_t lo = 0;
                            if (ParseHex4(lo) && lo >= 0xDC00 && lo <= 0xDFFF) {
                                cp = 0x10000 + (((cp - 0xD800) << 10) | (lo - 0xDC00));
                            } else {
                                i = saved;
                                cp = 0xFFFD;
                            }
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
        if (c == '"') {
            out = JsonVal{}; out.type = JsonVal::String;
            return ParseString(out.str);
        }
        if (s.compare(i, 4, "true") == 0) {
            i += 4; out = JsonVal{}; out.type = JsonVal::Bool; out.b = true; return true;
        }
        if (s.compare(i, 5, "false") == 0) {
            i += 5; out = JsonVal{}; out.type = JsonVal::Bool; out.b = false; return true;
        }
        if (s.compare(i, 4, "null") == 0) {
            i += 4; out = JsonVal{}; out.type = JsonVal::Null; return true;
        }
        if (c == '-' || (c >= '0' && c <= '9')) {
            double v = 0.0;
            const char* first = s.data() + i;
            const char* last = s.data() + s.size();
            auto res = std::from_chars(first, last, v);
            if (res.ec != std::errc() || res.ptr == first || !std::isfinite(v)) return false;
            i = static_cast<size_t>(res.ptr - s.data());
            out = JsonVal{}; out.type = JsonVal::Number; out.num = v; return true;
        }
        return false;
    }
};

bool ParseJsonObject(const std::string& text, JsonVal& root) {
    JsonParser p{text, 0, 0};
    if (!p.ParseValue(root) || root.type != JsonVal::Object) return false;
    return true;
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

// Pre-baked static presets + EQ frequencies JSON (computed once, reused on every /api/state!)
const std::string& GetStaticMetaJson() {
    static const std::string s = []() {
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
    return s;
}

std::vector<std::string> GetCachedIrFiles() {
    uint64_t now = GetTickCount64();
    std::lock_guard<std::mutex> lk(g_metaCacheLock);
    uint64_t last = g_irCacheTick.load(std::memory_order_acquire);
    if (last == 0 || (now - last) > 15000) {
        g_cachedIrFiles = ListIrFiles();
        g_irCacheTick.store(now, std::memory_order_release);
    }
    return g_cachedIrFiles;
}

std::vector<std::string> GetCachedJamUrls() {
    if (!IsWebJamRunning()) return {};
    uint64_t now = GetTickCount64();
    std::lock_guard<std::mutex> lk(g_metaCacheLock);
    if (g_jamUrlCacheTick == 0 || (now - g_jamUrlCacheTick) > 15000) {
        g_cachedJamUrls = GetWebJamUrls();
        g_jamUrlCacheTick = now;
    }
    return g_cachedJamUrls;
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
       << "  \"webJamEnabled\": " << B(c.webJamEnabled) << ",\n"
       << "  \"lanStreamEnabled\": " << B(c.lanStreamEnabled) << ",\n"
       << "  \"hotkeysEnabled\": " << B(c.hotkeysEnabled) << ",\n"
       << "  \"duckEnabled\": " << B(c.duckEnabled) << ",\n"
       << "  \"duckAmountDb\": " << SafeNum(c.duckAmountDb) << ",\n"
       << "  \"miniHudEnabled\": " << B(c.miniHudEnabled) << ",\n"
       << "  \"osdToastEnabled\": " << B(c.osdToastEnabled) << ",\n"
       << "  \"ramTrimmerEnabled\": " << B(c.ramTrimmerEnabled) << ",\n"
       << "  \"gamingModeEnabled\": " << B(c.gamingModeEnabled) << ",\n"
       << "  \"wallpaperSyncEnabled\": " << B(c.wallpaperSyncEnabled) << ",\n"
       << "  \"windowBackdropMode\": " << c.windowBackdropMode << ",\n"
       << "  \"windowAccentBorder\": " << B(c.windowAccentBorder) << ",\n"
       << "  \"taskbarProgressEnabled\": " << B(c.taskbarProgressEnabled) << "\n"
       << "}\n";
    return os.str();
}

std::string SerializeLosslessFilesJson(const std::vector<LosslessFileInfo>& files) {
    std::ostringstream os;
    os.imbue(std::locale::classic());
    os << "[";
    for (size_t i = 0; i < files.size(); ++i) {
        const auto& f = files[i];
        if (i > 0) os << ",";
        os << "{\"name\":\"" << JsonEscape(f.name) << "\","
           << "\"folder\":\"" << JsonEscape(f.folder) << "\","
           << "\"deletable\":" << (f.deletable ? "true" : "false") << ","
           << "\"sizeBytes\":" << f.sizeBytes << ","
           << "\"sampleRate\":" << f.sampleRate << ","
           << "\"bitDepth\":" << f.bitDepth << ","
           << "\"channels\":" << f.channels << ","
           << "\"durationSec\":" << SafeNum(f.durationSec) << "}";
    }
    os << "]";
    return os.str();
}

std::string SerializeLosslessStatusJson(bool includeFiles) {
    LosslessStatus ls = ReadLosslessStatus();
    std::ostringstream os;
    os.imbue(std::locale::classic());
    os << "{"
       << "\"active\":" << (ls.active ? "true" : "false") << ","
       << "\"state\":\"" << JsonEscape(ls.state) << "\","
       << "\"file\":\"" << JsonEscape(ls.file) << "\","
       << "\"fileSampleRate\":" << ls.fileSampleRate << ","
       << "\"fileBitDepth\":" << ls.fileBitDepth << ","
       << "\"fileChannels\":" << ls.fileChannels << ","
       << "\"matchScore\":" << SafeNum(ls.matchScore) << ","
       << "\"gain\":" << SafeNum(ls.gain) << ","
       << "\"replacedSec\":" << SafeNum(ls.replacedSec) << ","
       << "\"filePosSec\":" << SafeNum(ls.filePosSec) << ","
       << "\"abxMode\":" << ls.abxMode << ","
       << "\"error\":\"" << JsonEscape(ls.error) << "\"";
    if (includeFiles) {
        os << ",\"files\":" << SerializeLosslessFilesJson(ListLosslessFiles());
        auto dirs = GetExtraLosslessDirs();
        os << ",\"extraDirs\":[";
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
    WasapiTelemetry t = ReadWasapiTelemetry();
    SystemTelemetry st = ReadSystemTelemetry();
    auto irFiles = GetCachedIrFiles();
    auto jamUrls = GetCachedJamUrls();

    std::ostringstream os;
    os.imbue(std::locale::classic());
    os << "{";
    os << "\"version\":\"4.1.2\",";
    os << "\"config\":" << SerializeConfigJson(c) << ",";
    os << "\"telemetry\":{"
       << "\"hookInstalled\":" << (t.hookInstalled ? "true" : "false") << ","
       << "\"exclusiveActive\":" << (t.exclusiveActive ? "true" : "false") << ","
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
       << "\"audioDeviceId\":\"" << JsonEscape(st.audioDeviceId) << "\","
       << "\"recording\":" << (st.recording ? "true" : "false") << ","
       << "\"recordPostDsp\":" << (st.recordPostDsp ? "true" : "false") << ","
       << "\"recordFile\":\"" << JsonEscape(st.recordFile) << "\","
       << "\"recordSec\":" << SafeNum(st.recordSec) << ","
       << "\"duckingActive\":" << (st.duckingActive ? "true" : "false") << ","
       << "\"gamingFullscreenActive\":" << (st.gamingFullscreenActive ? "true" : "false") << ","
       << "\"safeModeActive\":" << (st.safeModeActive ? "true" : "false") << ","
       << "\"cacheSizeMb\":" << SafeNum(st.cacheSizeMb) << ","
       << "\"lastTrimFreedMb\":" << SafeNum(st.lastTrimFreedMb) << ","
       << "\"lastSampleFile\":\"" << JsonEscape(st.lastSampleFile) << "\""
       << "},";
    os << GetStaticMetaJson() << ",";
    os << "\"irFiles\":[";
    for (size_t i = 0; i < irFiles.size(); ++i) { if (i > 0) os << ","; os << "\"" << JsonEscape(irFiles[i]) << "\""; }
    os << "],";
    os << "\"lossless\":" << SerializeLosslessStatusJson(false) << ",";
    os << "\"webJam\":{\"running\":" << (IsWebJamRunning() ? "true" : "false")
       << ",\"streamClients\":" << GetWebJamStreamClients()
       << ",\"onlineGuests\":" << GetWebJamOnlineGuests() << ",\"urls\":[";
    for (size_t i = 0; i < jamUrls.size(); ++i) { if (i > 0) os << ","; os << "\"" << JsonEscape(jamUrls[i]) << "\""; }
    os << "]}}";
    return os.str();
}

// Fast zero-ostringstream spectrum JSON serializer (~8x faster & ~50% smaller payload)
std::string SerializeSpectrumJson(bool needChroma) {
    SpectrumSnapshot sp = ComputeLiveSpectrum(needChroma);
    std::string out;
    out.reserve(2048);
    out += "{\"sampleRate\":"; AppendUint(out, sp.sampleRate);
    out += ",\"rms\":"; AppendFixed(out, sp.rms, 3);
    out += ",\"peak\":"; AppendFixed(out, sp.peak, 3);
    out += ",\"vuL\":"; AppendFixed(out, sp.vuL, 3);
    out += ",\"vuR\":"; AppendFixed(out, sp.vuR, 3);
    out += ",\"lufs\":"; AppendFixed(out, sp.lufs, 1);
    out += ",\"lufsIntegrated\":"; AppendFixed(out, sp.lufsIntegrated, 1);
    out += ",\"truePeakDb\":"; AppendFixed(out, sp.truePeakDb, 2);
    out += ",\"dynamicRangeDb\":"; AppendFixed(out, sp.dynamicRangeDb, 1);
    out += ",\"phaseCorr\":"; AppendFixed(out, sp.phaseCorr, 2);
    out += ",\"subBassEnergy\":"; AppendFixed(out, sp.subBassEnergy, 3);
    out += ",\"clipping\":"; out += (sp.clipping ? "true" : "false");
    out += ",\"bpm\":"; AppendFixed(out, sp.bpm, 1);
    out += ",\"silenceSec\":"; AppendFixed(out, sp.silenceSec, 2);
    out += ",\"duckGain\":"; AppendFixed(out, sp.duckGain, 3);
    out += ",\"bands\":[";
    for (uint32_t i = 0; i < kSpectrumBins; ++i) { if (i) out.push_back(','); AppendFixed(out, sp.bands[i], 3); }
    out += "],\"waveform\":[";
    for (uint32_t i = 0; i < kOscilloscopePoints; ++i) { if (i) out.push_back(','); AppendFixed(out, sp.waveform[i], 3); }
    out += "],\"waveL\":[";
    for (uint32_t i = 0; i < kOscilloscopePoints; ++i) { if (i) out.push_back(','); AppendFixed(out, sp.waveL[i], 3); }
    out += "],\"waveR\":[";
    for (uint32_t i = 0; i < kOscilloscopePoints; ++i) { if (i) out.push_back(','); AppendFixed(out, sp.waveR[i], 3); }
    out += "],\"chroma\":[";
    for (uint32_t i = 0; i < kChromaBins; ++i) { if (i) out.push_back(','); AppendFixed(out, sp.chroma[i], 3); }
    out += "]}";
    return out;
}

std::string SerializePipelineJson(const TaurusAudioConfig& c) {
    WasapiTelemetry t = ReadWasapiTelemetry();
    LosslessStatus ls = ReadLosslessStatus();
    SpectrumSnapshot sp = ComputeLiveSpectrum(false); // Pipeline inspector doesn't need 4096-pt chroma!
    SystemTelemetry st = ReadSystemTelemetry();

    struct Stage { const char* name; bool active; std::string detail; };
    std::vector<Stage> stages;
    stages.push_back({"Source PCM", t.activeStreams > 0,
        ls.active ? ("Lossless " + std::to_string(ls.fileBitDepth) + "-bit/" + std::to_string(ls.fileSampleRate) + "Hz")
                  : ("Spotify WASAPI " + std::to_string(t.bitsPerSample) + "-bit/" + std::to_string(t.sampleRate) + "Hz")});
    stages.push_back({"STFT Vocal / 4-Stem", c.masterEnabled && (c.vocalEnabled || c.stemsEnabled),
        c.stemsEnabled ? "4-Stem Spectral Mixer" : (c.vocalEnabled ? "STFT Vocal Control" : "Bypass")});
    stages.push_back({"WSOLA Pitch / Stretch", c.masterEnabled && c.pitchEnabled && (std::abs(c.pitchSemitones) > 0.01f || (ls.active && std::abs(c.losslessSpeed - 1.0f) > 0.01f)),
        FormatFixedStr(c.pitchSemitones, 2) + " st"});
    stages.push_back({"15-Band Graphic EQ", c.masterEnabled && c.eqEnabled, c.eqEnabled ? "Active" : "Bypass"});
    stages.push_back({"10-Band AutoEQ / REW PEQ", c.masterEnabled && c.peqEnabled,
        c.peqEnabled ? ("Preamp " + FormatFixedStr(c.peqPreampDb, 1) + " dB") : "Bypass"});
    stages.push_back({"Dynamic Bass + Sub-Bass", c.masterEnabled && (c.bassEnabled || c.subBassEnabled),
        c.bassEnabled ? ("+" + FormatFixedStr(c.bassGainDb, 1) + " dB") : "Bypass"});
    stages.push_back({"Analog / Vintage Mastering", c.masterEnabled && (c.tubeEnabled || c.lofiEnabled || c.exciterEnabled),
        c.lofiEnabled ? ("Mode " + std::to_string(c.vintageMode)) : "Bypass"});
    stages.push_back({"Spatial / Wide / BS2B / HeadTrack", c.masterEnabled && (c.spatialEnabled || c.wideEnabled || c.crossfeedEnabled || c.headTrackEnabled || c.pan8DEnabled),
        c.headTrackEnabled ? "Webcam 3D Head-Track" : (c.crossfeedEnabled ? "BS2B Crossfeed" : (c.spatialEnabled ? "Spatial" : "Bypass"))});
    stages.push_back({"HRIR Convolver", c.masterEnabled && c.convolverEnabled && c.convolverFile[0] != '\0',
        c.convolverFile[0] ? std::string(c.convolverFile) : "None"});
    stages.push_back({"FDN Studio Reverb", c.masterEnabled && c.reverbEnabled,
        c.reverbEnabled ? std::string(GetReverbPreset(c.reverbPreset).name) : "Bypass"});
    stages.push_back({"Dynamics + EBU R128 + Limiter", c.masterEnabled,
        "Ceiling " + FormatFixedStr(c.limiterCeilingDb, 1) + " dBTP"});
    stages.push_back({"WASAPI Output", t.hookInstalled,
        (t.exclusiveActive ? "Exclusive Bit-Perfect -> " : "Shared -> ") + st.audioDeviceName});

    std::ostringstream os;
    os.imbue(std::locale::classic());
    os << "{\"masterEnabled\":" << (c.masterEnabled ? "true" : "false")
       << ",\"safeMode\":" << (st.safeModeActive ? "true" : "false")
       << ",\"exclusiveActive\":" << (t.exclusiveActive ? "true" : "false")
       << ",\"sampleRate\":" << t.sampleRate
       << ",\"bitsPerSample\":" << t.bitsPerSample
       << ",\"processUs\":" << t.lastProcessUs
       << ",\"lufs\":" << SafeNum(sp.lufs)
       << ",\"lufsIntegrated\":" << SafeNum(sp.lufsIntegrated)
       << ",\"truePeakDb\":" << SafeNum(sp.truePeakDb)
       << ",\"dynamicRangeDb\":" << SafeNum(sp.dynamicRangeDb)
       << ",\"clipping\":" << (sp.clipping ? "true" : "false")
       << ",\"stages\":[";
    for (size_t i = 0; i < stages.size(); ++i) {
        if (i > 0) os << ",";
        os << "{\"name\":\"" << JsonEscape(stages[i].name)
           << "\",\"active\":" << (stages[i].active ? "true" : "false")
           << ",\"detail\":\"" << JsonEscape(stages[i].detail) << "\"}";
    }
    os << "]}";
    return os.str();
}

void ApplyJsonPatch(const std::string& body, AtomicAudioConfig* cfg, bool persist) {
    JsonVal root;
    if (!ParseJsonObject(body, root)) return;

    // Preload HRIR IR file BEFORE publishing config so the real-time audio thread performs zero disk I/O!
    std::string reqIrFile;
    bool reqConvEn = false;
    {
        TaurusAudioConfig cur = cfg->Load();
        reqConvEn = cur.convolverEnabled;
        reqIrFile = cur.convolverFile;
        GetBool(root, "convolverEnabled", reqConvEn);
        GetStr(root, "convolverFile", reqIrFile);
    }
    if (reqConvEn && !reqIrFile.empty()) {
        WasapiTelemetry t = ReadWasapiTelemetry();
        double sr = (t.sampleRate >= 8000 && t.sampleRate <= 384000) ? static_cast<double>(t.sampleRate) : 48000.0;
        PreloadConvolverIr(reqIrFile, sr);
    }

    TaurusAudioConfig stored = cfg->Update([&](TaurusAudioConfig& c) {
        bool b = false;
        double d = 0.0;
        std::string s;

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
                if (eqArr->arr[i].type == JsonVal::Number && std::isfinite(eqArr->arr[i].num)) {
                    c.eqGains[i] = static_cast<float>(eqArr->arr[i].num);
                }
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
                if (GetBool(band, "enabled", eb)) c.peqBands[i].enabled = eb; else c.peqBands[i].enabled = true;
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

        if (GetBool(root, "convolverEnabled", b)) c.convolverEnabled = b;
        if (GetStr(root, "convolverFile", s)) {
            std::memset(c.convolverFile, 0, sizeof(c.convolverFile));
            size_t copyLen = std::min(s.size(), sizeof(c.convolverFile) - 1);
            std::memcpy(c.convolverFile, s.data(), copyLen);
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
        if (GetNum(root, "losslessSpeed", d)) c.losslessSpeed = static_cast<float>(d);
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

        if (GetBool(root, "webJamEnabled", b)) c.webJamEnabled = b;
        if (GetBool(root, "lanStreamEnabled", b)) c.lanStreamEnabled = b;
        if (GetBool(root, "hotkeysEnabled", b)) c.hotkeysEnabled = b;
        if (GetBool(root, "duckEnabled", b)) c.duckEnabled = b;
        if (GetNum(root, "duckAmountDb", d)) c.duckAmountDb = static_cast<float>(d);
        if (GetBool(root, "miniHudEnabled", b)) c.miniHudEnabled = b;
        if (GetBool(root, "osdToastEnabled", b)) c.osdToastEnabled = b;
        if (GetBool(root, "ramTrimmerEnabled", b)) c.ramTrimmerEnabled = b;
        if (GetBool(root, "gamingModeEnabled", b)) c.gamingModeEnabled = b;
        if (GetBool(root, "wallpaperSyncEnabled", b)) c.wallpaperSyncEnabled = b;
        if (GetNum(root, "windowBackdropMode", d)) c.windowBackdropMode = static_cast<int>(std::lround(d));
        if (GetBool(root, "windowAccentBorder", b)) c.windowAccentBorder = b;
        if (GetBool(root, "taskbarProgressEnabled", b)) c.taskbarProgressEnabled = b;
    });

    SetLanStreamEnabled(stored.lanStreamEnabled);
    if (persist) {
        g_irCacheTick.store(0, std::memory_order_release);
        if ((stored.webJamEnabled || stored.lanStreamEnabled) != IsWebJamRunning()) {
            SetWebJamRunning(stored.webJamEnabled || stored.lanStreamEnabled);
        }
        SaveConfigToDisk(stored);
    }
}

// Strict Origin allowlist: blocks Origin: null (sandboxed iframe CSRF) and rejects control chars / non-numeric ports!
std::string ResolveAllowedOrigin(const std::string& origin) {
    if (origin.empty()) return "https://xpui.app.spotify.com";
    for (unsigned char ch : origin) {
        if (ch < 32 || ch >= 127) return ""; // Prevents CRLF / HTTP response splitting
    }
    if (origin == "https://xpui.app.spotify.com") return origin;
    auto checkLocal = [&](const char* prefix) -> bool {
        size_t plen = std::strlen(prefix);
        if (origin.size() < plen || origin.compare(0, plen, prefix) != 0) return false;
        if (origin.size() == plen) return true;
        if (origin[plen] != ':') return false;
        size_t pStart = plen + 1;
        if (pStart >= origin.size() || origin.size() - pStart > 5) return false;
        uint32_t port = 0;
        for (size_t k = pStart; k < origin.size(); ++k) {
            if (!std::isdigit(static_cast<unsigned char>(origin[k]))) return false;
            port = port * 10 + static_cast<uint32_t>(origin[k] - '0');
        }
        return port >= 1 && port <= 65535;
    };
    if (checkLocal("http://127.0.0.1") || checkLocal("http://localhost")) return origin;
    return "";
}

std::string BuildHttpResponse(int status, const char* statusText, const char* contentType,
                              const std::string& body, bool keepAlive, const std::string& allowedOrigin) {
    std::string resp;
    resp.reserve(body.size() + 320);
    resp += "HTTP/1.1 "; AppendUint(resp, static_cast<uint64_t>(status));
    resp += " "; resp += statusText; resp += "\r\n";
    if (!allowedOrigin.empty()) {
        resp += "Access-Control-Allow-Origin: "; resp += allowedOrigin; resp += "\r\n";
        resp += "Vary: Origin\r\n";
        resp += "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n";
        resp += "Access-Control-Allow-Headers: Content-Type\r\n";
        resp += "Access-Control-Allow-Private-Network: true\r\n";
    }
    resp += "Cache-Control: no-store\r\n";
    resp += "Connection: "; resp += (keepAlive ? "keep-alive" : "close"); resp += "\r\n";
    if (keepAlive) resp += "Keep-Alive: timeout=15, max=1000\r\n";
    if (contentType && !body.empty()) {
        resp += "Content-Type: "; resp += contentType; resp += "\r\n";
        resp += "Content-Length: "; AppendUint(resp, body.size()); resp += "\r\n\r\n";
        resp += body;
    } else {
        resp += "Content-Length: 0\r\n\r\n";
    }
    return resp;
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
        if (headerEnd == std::string::npos) return slot.recvBuf.size() < 65536;

        size_t lineEnd = slot.recvBuf.find("\r\n");
        if (lineEnd == std::string::npos || lineEnd > headerEnd) return false;
        std::string firstLine = slot.recvBuf.substr(0, lineEnd);

        size_t sp1 = firstLine.find(' ');
        size_t sp2 = (sp1 != std::string::npos) ? firstLine.find(' ', sp1 + 1) : std::string::npos;
        if (sp1 == std::string::npos || sp2 == std::string::npos) {
            SendAll(slot.sock, BuildHttpResponse(400, "Bad Request", "application/json", "{\"error\":\"bad_line\"}", false, ""));
            return false;
        }
        std::string version = firstLine.substr(sp2 + 1);
        bool isHttp10 = (version.rfind("HTTP/1.0", 0) == 0);

        size_t contentLength = 0;
        bool hasContentLength = false;
        bool hasTransferEncoding = false;
        bool wantKeepAlive = !isHttp10;
        std::string originHdr;

        size_t pos = lineEnd + 2;
        while (pos < headerEnd) {
            size_t next = slot.recvBuf.find("\r\n", pos);
            if (next == std::string::npos || next > headerEnd) next = headerEnd;
            std::string line = slot.recvBuf.substr(pos, next - pos);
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
                if (hasContentLength || val.empty()) {
                    SendAll(slot.sock, BuildHttpResponse(400, "Bad Request", "application/json", "{\"error\":\"bad_cl\"}", false, ""));
                    return false;
                }
                for (char ch : val) {
                    if (!std::isdigit(static_cast<unsigned char>(ch))) {
                        SendAll(slot.sock, BuildHttpResponse(400, "Bad Request", "application/json", "{\"error\":\"bad_cl\"}", false, ""));
                        return false;
                    }
                }
                contentLength = static_cast<size_t>(std::strtoull(val.c_str(), nullptr, 10));
                hasContentLength = true;
                if (contentLength > 65536) {
                    SendAll(slot.sock, BuildHttpResponse(413, "Payload Too Large", "application/json", "{\"error\":\"too_large\"}", false, ""));
                    return false;
                }
            } else if (name == "transfer-encoding") {
                hasTransferEncoding = true;
            } else if (name == "connection") {
                std::string vl = val;
                for (char& ch : vl) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
                if (vl.find("close") != std::string::npos) wantKeepAlive = false;
                else if (isHttp10 && vl.find("keep-alive") != std::string::npos) wantKeepAlive = true;
            } else if (name == "origin") {
                originHdr = val;
            }
        }
        if (hasTransferEncoding) {
            SendAll(slot.sock, BuildHttpResponse(400, "Bad Request", "application/json", "{\"error\":\"te_unsupported\"}", false, ""));
            return false;
        }

        size_t totalReqLen = headerEnd + 4 + contentLength;
        if (slot.recvBuf.size() < totalReqLen) return true;

        std::string method = firstLine.substr(0, sp1);
        std::string rawTarget = firstLine.substr(sp1 + 1, sp2 - sp1 - 1);
        std::string path = rawTarget;
        std::string query;
        size_t qpos = path.find('?');
        if (qpos != std::string::npos) {
            query = path.substr(qpos + 1);
            path.resize(qpos);
        }
        std::string body = slot.recvBuf.substr(headerEnd + 4, contentLength);
        slot.recvBuf.erase(0, totalReqLen);
        if (slot.recvBuf.empty() && slot.recvBuf.capacity() > 16384) {
            slot.recvBuf.shrink_to_fit();
        }

        std::string allowedOrigin = ResolveAllowedOrigin(originHdr);
        if (!originHdr.empty() && allowedOrigin.empty()) {
            SendAll(slot.sock, BuildHttpResponse(403, "Forbidden", "application/json", "{\"error\":\"origin_forbidden\"}", false, ""));
            return false;
        }

        std::string resp;
        if (method == "OPTIONS") {
            resp = BuildHttpResponse(204, "No Content", nullptr, "", wantKeepAlive, allowedOrigin);
        } else if (method == "GET" && (path == "/api/state" || path == "/")) {
            resp = BuildHttpResponse(200, "OK", "application/json", SerializeStateJson(g_serverCfg->Load()), wantKeepAlive, allowedOrigin);
        } else if (method == "GET" && path == "/api/spectrum") {
            bool needChroma = (query.find("chroma=0") == std::string::npos);
            resp = BuildHttpResponse(200, "OK", "application/json", SerializeSpectrumJson(needChroma), wantKeepAlive, allowedOrigin);
        } else if (method == "GET" && path == "/api/pipeline") {
            resp = BuildHttpResponse(200, "OK", "application/json", SerializePipelineJson(g_serverCfg->Load()), wantKeepAlive, allowedOrigin);
        } else if (method == "POST" && path == "/api/config") {
            ApplyJsonPatch(body, g_serverCfg, true);
            resp = BuildHttpResponse(200, "OK", "application/json", SerializeStateJson(g_serverCfg->Load()), wantKeepAlive, allowedOrigin);
        } else if (method == "POST" && path == "/api/automix") {
            JsonVal j; double f = 0.0, g = 1.0, bs = 0.0;
            if (!ParseJsonObject(body, j)) {
                resp = BuildHttpResponse(400, "Bad Request", "application/json", "{\"ok\":false,\"error\":\"bad_json\"}", wantKeepAlive, allowedOrigin);
            } else {
                GetNum(j, "filter", f);
                GetNum(j, "gain", g);
                GetNum(j, "bassSwap", bs);
                SetAutoMixTransient(static_cast<float>(f), static_cast<float>(g), static_cast<float>(bs));
                resp = BuildHttpResponse(200, "OK", "application/json", "{\"ok\":true}", wantKeepAlive, allowedOrigin);
            }
        } else if (method == "POST" && path == "/api/headtrack") {
            JsonVal j; double yaw = 0.0, pitch = 0.0;
            if (!ParseJsonObject(body, j)) {
                resp = BuildHttpResponse(400, "Bad Request", "application/json", "{\"ok\":false,\"error\":\"bad_json\"}", wantKeepAlive, allowedOrigin);
            } else {
                GetNum(j, "yaw", yaw);
                GetNum(j, "pitch", pitch);
                SetHeadTrackPose(static_cast<float>(yaw), static_cast<float>(pitch));
                resp = BuildHttpResponse(200, "OK", "application/json", "{\"ok\":true}", wantKeepAlive, allowedOrigin);
            }
        } else if (method == "POST" && path == "/api/reset") {
            g_serverCfg->RequestReset();
            ResetIntegratedLoudness();
            g_irCacheTick.store(0, std::memory_order_release);
            resp = BuildHttpResponse(200, "OK", "application/json", SerializeStateJson(g_serverCfg->Load()), wantKeepAlive, allowedOrigin);
        } else if (method == "POST" && (path == "/api/jam/state" || path == "/api/track")) {
            UpdateWebJamTrackState(body);
            JsonVal j;
            if (ParseJsonObject(body, j)) {
                TrackMetadata m;
                GetStr(j, "title", m.title);
                GetStr(j, "artist", m.artist);
                GetStr(j, "album", m.album);
                GetStr(j, "lyric", m.lyric);
                GetStr(j, "cover", m.cover);
                GetStr(j, "motionStripUrl", m.motionStripUrl);
                GetStr(j, "qualityBadge", m.qualityBadge);
                GetStr(j, "dspBadge", m.dspBadge);
                GetBool(j, "isPlaying", m.isPlaying);
                double posMs = 0.0, durMs = 0.0;
                if (GetNum(j, "positionMs", posMs)) m.positionSec = posMs / 1000.0;
                if (GetNum(j, "durationMs", durMs)) m.durationSec = durMs / 1000.0;
                UpdateSystemTrackInfo(m);
            }
            resp = BuildHttpResponse(200, "OK", "application/json", "{\"ok\":true}", wantKeepAlive, allowedOrigin);
        } else if (method == "GET" && path == "/api/jam/commands") {
            resp = BuildHttpResponse(200, "OK", "application/json", DrainWebJamCommandsJson(), wantKeepAlive, allowedOrigin);
        } else if (method == "GET" && path == "/api/jam/chat") {
            resp = BuildHttpResponse(200, "OK", "application/json", GetWebJamChatJson(), wantKeepAlive, allowedOrigin);
        } else if (method == "POST" && path == "/api/jam/chat") {
            JsonVal j; std::string u = "Host", t;
            if (ParseJsonObject(body, j) && GetStr(j, "text", t) && !t.empty()) {
                GetStr(j, "user", u);
                PushWebJamChat(u.empty() ? "Host" : u, t);
                resp = BuildHttpResponse(200, "OK", "application/json", "{\"ok\":true}", wantKeepAlive, allowedOrigin);
            } else {
                resp = BuildHttpResponse(400, "Bad Request", "application/json", "{\"ok\":false}", wantKeepAlive, allowedOrigin);
            }
        } else if (method == "GET" && path == "/api/audio/devices") {
            auto devs = ListAudioOutputDevices();
            std::ostringstream os;
            os.imbue(std::locale::classic());
            os << "{\"devices\":[";
            for (size_t i = 0; i < devs.size(); ++i) {
                if (i > 0) os << ",";
                os << "{\"id\":\"" << JsonEscape(devs[i].id)
                   << "\",\"name\":\"" << JsonEscape(devs[i].name)
                   << "\",\"isDefault\":" << (devs[i].isDefault ? "true" : "false") << "}";
            }
            os << "]}";
            resp = BuildHttpResponse(200, "OK", "application/json", os.str(), wantKeepAlive, allowedOrigin);
        } else if (method == "POST" && path == "/api/audio/device") {
            JsonVal j; std::string devId;
            bool ok = ParseJsonObject(body, j) && GetStr(j, "id", devId) && SwitchAudioOutputDevice(devId);
            resp = BuildHttpResponse(ok ? 200 : 400, ok ? "OK" : "Bad Request", "application/json",
                                     ok ? "{\"ok\":true}" : "{\"ok\":false}", wantKeepAlive, allowedOrigin);
        } else if (method == "GET" && path == "/api/lossless/files") {
            resp = BuildHttpResponse(200, "OK", "application/json", SerializeLosslessStatusJson(true), wantKeepAlive, allowedOrigin);
        } else if (method == "GET" && path == "/api/lossless/dirs") {
            auto dirs = GetExtraLosslessDirs();
            std::ostringstream os;
            os << "{\"dirs\":[";
            for (size_t i = 0; i < dirs.size(); ++i) {
                if (i > 0) os << ",";
                os << "\"" << JsonEscape(dirs[i]) << "\"";
            }
            os << "]}";
            resp = BuildHttpResponse(200, "OK", "application/json", os.str(), wantKeepAlive, allowedOrigin);
        } else if (method == "POST" && path == "/api/lossless/dirs") {
            JsonVal j; std::vector<std::string> dirs;
            bool ok = false;
            if (ParseJsonObject(body, j)) {
                if (const JsonVal* arr = j.Get("dirs"); arr && arr->type == JsonVal::Array) {
                    for (const auto& item : arr->arr) {
                        if (item.type == JsonVal::String && !item.str.empty()) dirs.push_back(item.str);
                    }
                    ok = SetExtraLosslessDirs(dirs);
                }
            }
            resp = BuildHttpResponse(ok ? 200 : 400, ok ? "OK" : "Bad Request", "application/json",
                                     SerializeLosslessStatusJson(true), wantKeepAlive, allowedOrigin);
        } else if (method == "POST" && path == "/api/lossless/abx") {
            JsonVal j; double mode = 0.0;
            if (ParseJsonObject(body, j) && GetNum(j, "mode", mode)) {
                SetLosslessAbxMode(static_cast<int>(std::lround(mode)));
                uint32_t bits = GetLosslessActiveBitDepth();
                SetMystifyQualityOverride((bits >= 24u) ? 22u : (bits > 0u ? 16u : 0u));
            }
            resp = BuildHttpResponse(200, "OK", "application/json", SerializeLosslessStatusJson(false), wantKeepAlive, allowedOrigin);
        } else if (method == "POST" && path == "/api/lossless/attach") {
            JsonVal j; std::string file; double hintSec = -1.0;
            if (ParseJsonObject(body, j)) {
                GetStr(j, "file", file);
                GetNum(j, "hintSec", hintSec);
            }
            bool ok = !file.empty() && StartLosslessAnchor(file, hintSec);
            resp = BuildHttpResponse(ok ? 200 : 400, ok ? "OK" : "Bad Request", "application/json", SerializeLosslessStatusJson(false), wantKeepAlive, allowedOrigin);
        } else if (method == "POST" && path == "/api/lossless/stop") {
            StopLossless();
            SetMystifyQualityOverride(0);
            resp = BuildHttpResponse(200, "OK", "application/json", SerializeLosslessStatusJson(false), wantKeepAlive, allowedOrigin);
        } else if (method == "POST" && path == "/api/lossless/delete") {
            JsonVal j; std::string file;
            if (ParseJsonObject(body, j)) GetStr(j, "file", file);
            bool ok = !file.empty() && DeleteLosslessFile(file);
            resp = BuildHttpResponse(ok ? 200 : 404, ok ? "OK" : "Not Found", "application/json", SerializeLosslessStatusJson(true), wantKeepAlive, allowedOrigin);
        } else if (method == "POST" && path == "/api/record/start") {
            JsonVal j; std::string name = "Spotify-Recording"; bool postDsp = true;
            if (ParseJsonObject(body, j)) {
                GetStr(j, "name", name);
                GetBool(j, "postDsp", postDsp);
            }
            bool ok = StartAudioRecording(name, postDsp);
            resp = BuildHttpResponse(ok ? 200 : 500, ok ? "OK" : "Error", "application/json", SerializeStateJson(g_serverCfg->Load()), wantKeepAlive, allowedOrigin);
        } else if (method == "POST" && path == "/api/record/stop") {
            StopAudioRecording();
            resp = BuildHttpResponse(200, "OK", "application/json", SerializeStateJson(g_serverCfg->Load()), wantKeepAlive, allowedOrigin);
        } else if (method == "POST" && path == "/api/sample/capture") {
            JsonVal j; double bars = 4.0, bpm = 120.0; std::string name = "Loop";
            if (ParseJsonObject(body, j)) {
                GetNum(j, "bars", bars);
                GetNum(j, "bpm", bpm);
                GetStr(j, "name", name);
            }
            std::string saved = CaptureLoopSampleWav(static_cast<int>(std::lround(bars)), bpm, name);
            std::ostringstream js;
            js << "{\"ok\":" << (!saved.empty() ? "true" : "false") << ",\"file\":\"" << JsonEscape(saved) << "\"}";
            resp = BuildHttpResponse(!saved.empty() ? 200 : 400, !saved.empty() ? "OK" : "Bad Request", "application/json", js.str(), wantKeepAlive, allowedOrigin);
        } else if (method == "POST" && path == "/api/safemode") {
            JsonVal j; bool en = false;
            if (!ParseJsonObject(body, j) || !GetBool(j, "enabled", en)) {
                resp = BuildHttpResponse(400, "Bad Request", "application/json", "{\"ok\":false,\"error\":\"bad_json\"}", wantKeepAlive, allowedOrigin);
            } else {
                std::wstring flagPath = GetConfigDirectory() + L"\\safe_mode.flag";
                if (en) {
                    HANDLE h = CreateFileW(flagPath.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
                    if (h != INVALID_HANDLE_VALUE) CloseHandle(h);
                    g_serverCfg->Update([](TaurusAudioConfig& c) { c.masterEnabled = false; });
                } else {
                    DeleteFileW(flagPath.c_str());
                    g_serverCfg->Update([](TaurusAudioConfig& c) { c.masterEnabled = true; });
                }
                SetSafeModeActive(en);
                resp = BuildHttpResponse(200, "OK", "application/json", SerializeStateJson(g_serverCfg->Load()), wantKeepAlive, allowedOrigin);
            }
        } else if (method == "POST" && path == "/api/system/trim-ram") {
            double freed = TrimSpotifyWorkingSetMb();
            std::ostringstream js;
            js.imbue(std::locale::classic());
            js << "{\"ok\":true,\"freedMb\":" << SafeNum(freed) << "}";
            resp = BuildHttpResponse(200, "OK", "application/json", js.str(), wantKeepAlive, allowedOrigin);
        } else if (method == "POST" && path == "/api/system/clean-cache") {
            JsonVal j; double maxMb = 512.0;
            if (ParseJsonObject(body, j)) GetNum(j, "maxMb", maxMb);
            double freed = PruneSpotifyCacheMb(maxMb);
            std::ostringstream js;
            js.imbue(std::locale::classic());
            js << "{\"ok\":true,\"freedMb\":" << SafeNum(freed) << ",\"cacheSizeMb\":" << SafeNum(GetSpotifyCacheSizeMb()) << "}";
            resp = BuildHttpResponse(200, "OK", "application/json", js.str(), wantKeepAlive, allowedOrigin);
        } else if (method == "GET" && path == "/api/playlog") {
            resp = BuildHttpResponse(200, "OK", "application/json", ReadPlayLogJsonArray(3000), wantKeepAlive, allowedOrigin);
        } else if (method == "POST" && path == "/api/playlog") {
            bool ok = AppendPlayLogLine(body);
            resp = BuildHttpResponse(ok ? 200 : 400, ok ? "OK" : "Bad Request", "application/json", ok ? "{\"ok\":true}" : "{\"ok\":false}", wantKeepAlive, allowedOrigin);
        } else if (method == "GET" && (path == "/ui" || path == "/ui/")) {
            resp = BuildHttpResponse(200, "OK", "text/html; charset=utf-8", BuildWebAudioConsoleHtml(), wantKeepAlive, allowedOrigin);
        } else if (method == "GET" && (path == "/obs" || path == "/obs/")) {
            resp = BuildHttpResponse(200, "OK", "text/html; charset=utf-8", BuildObsWidgetHtml(), wantKeepAlive, allowedOrigin);
        } else if (method == "GET" && path == "/obs/data") {
            resp = BuildHttpResponse(200, "OK", "application/json", BuildObsJsonStatus(), wantKeepAlive, allowedOrigin);
        } else {
            resp = BuildHttpResponse(404, "Not Found", "application/json", "{\"error\":\"not_found\"}", wantKeepAlive, allowedOrigin);
        }

        if (!SendAll(slot.sock, resp) || !wantKeepAlive) return false;
        slot.lastActiveTick = GetTickCount64();
    }
}

DWORD WINAPI ServerThreadProc(LPVOID) {
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    HRESULT coHr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    bool needUninit = SUCCEEDED(coHr);

    WSADATA wsa{};
    if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) {
        if (needUninit) CoUninitialize();
        return 1;
    }

    SOCKET listenSock = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (listenSock == INVALID_SOCKET) {
        WSACleanup();
        if (needUninit) CoUninitialize();
        return 1;
    }

    BOOL excl = TRUE;
    setsockopt(listenSock, SOL_SOCKET, SO_EXCLUSIVEADDRUSE, reinterpret_cast<const char*>(&excl), sizeof(excl));

    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_port = htons(kControlPort);
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);

    bool bound = false;
    int lastErr = 0;
    for (int attempt = 0; attempt < 16 && !g_stopFlag.load(std::memory_order_acquire); ++attempt) {
        if (bind(listenSock, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) != SOCKET_ERROR) {
            bound = true;
            break;
        }
        lastErr = WSAGetLastError();
        if (lastErr != WSAEADDRINUSE) break;
        Sleep(250);
    }
    if (!bound || listen(listenSock, 32) == SOCKET_ERROR) {
        LogPrintf("bind/listen 127.0.0.1:%u failed err=%d", kControlPort, bound ? WSAGetLastError() : lastErr);
        closesocket(listenSock);
        WSACleanup();
        if (needUninit) CoUninitialize();
        return 1;
    }

    LogPrintf("Taurus Suite v4.1 HTTP/1.1 Keep-Alive server listening on http://127.0.0.1:%u", kControlPort);

    TaurusAudioConfig initCfg = g_serverCfg->Load();
    SetLanStreamEnabled(initCfg.lanStreamEnabled);
    if (initCfg.webJamEnabled || initCfg.lanStreamEnabled) {
        SetWebJamRunning(true);
    }

    std::vector<ClientSlot> clients(kMaxClients);
    char tmpBuf[4096];

    // Only ServerThreadProc owns & closes listenSock (zero cross-thread closesocket UB!)
    while (!g_stopFlag.load(std::memory_order_acquire)) {
        fd_set rfds;
        FD_ZERO(&rfds);
        FD_SET(listenSock, &rfds);
        for (const auto& c : clients) { if (c.sock != INVALID_SOCKET) FD_SET(c.sock, &rfds); }

        timeval tv{0, 250000};
        int sel = select(0, &rfds, nullptr, nullptr, &tv);
        uint64_t now = GetTickCount64();

        if (sel > 0) {
            if (FD_ISSET(listenSock, &rfds)) {
                SOCKET ns = accept(listenSock, nullptr, nullptr);
                if (ns != INVALID_SOCKET) {
                    BOOL nodelay = TRUE;
                    setsockopt(ns, IPPROTO_TCP, TCP_NODELAY, reinterpret_cast<const char*>(&nodelay), sizeof(nodelay));
                    DWORD ioTo = 1500;
                    setsockopt(ns, SOL_SOCKET, SO_SNDTIMEO, reinterpret_cast<const char*>(&ioTo), sizeof(ioTo));
                    setsockopt(ns, SOL_SOCKET, SO_RCVTIMEO, reinterpret_cast<const char*>(&ioTo), sizeof(ioTo));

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
    WSACleanup();
    if (needUninit) CoUninitialize();
    return 0;
}

} // namespace

bool LoadConfigFromDisk(AtomicAudioConfig* cfg) {
    if (!cfg) return false;
    GetIrDirectory();
    std::wstring path = GetConfigDirectory() + L"\\config.json";
    HANDLE h = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE,
                           nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) {
        if (GetLastError() == ERROR_FILE_NOT_FOUND) {
            SaveConfigToDisk(cfg->Load());
        }
        return false;
    }
    std::string buf(65536, '\0');
    DWORD read = 0;
    BOOL ok = ReadFile(h, buf.data(), static_cast<DWORD>(buf.size() - 1), &read, nullptr);
    CloseHandle(h);
    if (!ok || read == 0) return false;
    buf.resize(read);
    ApplyJsonPatch(buf, cfg, false);
    return true;
}

void SaveConfigToDisk(const TaurusAudioConfig& cfg) {
    AcquireSRWLockExclusive(&g_saveLock);
    std::wstring dir = GetConfigDirectory();
    std::wstring tmpPath = dir + L"\\config.json.tmp";
    std::wstring dstPath = dir + L"\\config.json";
    std::string data = SerializeConfigJson(cfg);

    HANDLE h = CreateFileW(tmpPath.c_str(), GENERIC_WRITE, 0, nullptr,
                           CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h != INVALID_HANDLE_VALUE) {
        DWORD written = 0;
        BOOL ok = WriteFile(h, data.data(), static_cast<DWORD>(data.size()), &written, nullptr)
                  && written == data.size();
        CloseHandle(h);
        if (ok) MoveFileExW(tmpPath.c_str(), dstPath.c_str(), MOVEFILE_REPLACE_EXISTING);
    }
    ReleaseSRWLockExclusive(&g_saveLock);
}

bool StartControlServer(AtomicAudioConfig* cfg) {
    if (!cfg) return false;
    std::lock_guard<std::mutex> lk(g_srvCtrlLock);
    if (g_serverThread) return true;
    g_serverCfg = cfg;
    g_stopFlag.store(false, std::memory_order_release);
    g_serverThread = CreateThread(nullptr, 0, ServerThreadProc, nullptr, 0, nullptr);
    return g_serverThread != nullptr;
}

void StopControlServer() {
    std::lock_guard<std::mutex> lk(g_srvCtrlLock);
    g_stopFlag.store(true, std::memory_order_release);
    if (g_serverThread) {
        WaitForSingleObject(g_serverThread, 2000);
        CloseHandle(g_serverThread);
        g_serverThread = nullptr;
    }
    SetWebJamRunning(false);
}

namespace {

std::mutex g_mystifyBridgeLock;
double g_mystifyPatchVer = -1.0;
double g_mystifyAutoMixVer = -1.0;
double g_mystifyCmdSeq = -1.0;
double g_mystifyTrackTs = -1.0;
std::string g_mystifyTrackUri;
std::string g_mystifyTrackTitle;
std::string g_mystifyTrackArtist;
std::string g_mystifyTrackAlbum;
double g_mystifyTrackDurSec = 0.0;
double g_mystifyTrackPosSec = 0.0;
uint64_t g_mystifyTrackUpdateTick = 0;
bool g_mystifyTrackIsPlaying = false;
std::string g_mystifyHandledFlacUri;
bool g_mystifyAutoLossless = true;
bool g_mystifyAutoDownloadFlac = false;
bool g_mystifyPredictiveCache = false;
bool g_mystifyRejectFakeFlac = true;
double g_mystifySlskMaxGb = 0.0;

double EstimateMystifyTrackPosSec() {
    if (!g_mystifyTrackIsPlaying || g_mystifyTrackUpdateTick == 0) return g_mystifyTrackPosSec;
    uint64_t now = GetTickCount64();
    double elapsed = (now >= g_mystifyTrackUpdateTick) ? static_cast<double>(now - g_mystifyTrackUpdateTick) / 1000.0 : 0.0;
    double est = g_mystifyTrackPosSec + elapsed;
    if (g_mystifyTrackDurSec > 5.0 && est > g_mystifyTrackDurSec) est = g_mystifyTrackDurSec;
    return std::max(0.0, est);
}

// Fold UTF-8 Latin-1 accented characters (e.g. é->e, á->a, ñ->n) to ASCII lowercase for reliable filename matching.
std::string FoldLatinUtf8Lower(const std::string& s) {
    std::string out;
    out.reserve(s.size());
    for (size_t i = 0; i < s.size(); ++i) {
        unsigned char c = static_cast<unsigned char>(s[i]);
        if (c == 0xC3 && i + 1 < s.size()) {
            unsigned char n = static_cast<unsigned char>(s[i + 1]);
            char mapped = 0;
            if ((n >= 0x80 && n <= 0x85) || (n >= 0xA0 && n <= 0xA5)) mapped = 'a';
            else if (n == 0x87 || n == 0xA7) mapped = 'c';
            else if ((n >= 0x88 && n <= 0x8B) || (n >= 0xA8 && n <= 0xAB)) mapped = 'e';
            else if ((n >= 0x8C && n <= 0x8F) || (n >= 0xAC && n <= 0xAF)) mapped = 'i';
            else if (n == 0x91 || n == 0xB1) mapped = 'n';
            else if ((n >= 0x92 && n <= 0x96) || n == 0x98 || (n >= 0xB2 && n <= 0xB6) || n == 0xB8) mapped = 'o';
            else if ((n >= 0x99 && n <= 0x9C) || (n >= 0xB9 && n <= 0xBC)) mapped = 'u';
            else if (n == 0x9D || n == 0xBD || n == 0xBF) mapped = 'y';
            if (mapped) {
                out.push_back(mapped);
                ++i;
                continue;
            }
        }
        if (c >= 'A' && c <= 'Z') out.push_back(static_cast<char>(c - 'A' + 'a'));
        else out.push_back(static_cast<char>(c));
    }
    return out;
}

std::string NormalizeMatchTokens(const std::string& s, std::vector<std::string>& outTokens, bool allowSingleCharFallback = true) {
    outTokens.clear();
    std::string folded = FoldLatinUtf8Lower(s);
    std::vector<std::string> allAlnum;
    std::string cur;
    int parenDepth = 0, bracketDepth = 0;
    auto flushTok = [&]() {
        if (cur.empty()) return;
        if (cur != "feat" && cur != "ft" && cur != "the" && cur != "and" && cur != "flac" && cur != "wav") {
            allAlnum.push_back(cur);
            if (cur.size() >= 2) outTokens.push_back(cur);
        }
        cur.clear();
    };
    for (unsigned char ch : folded) {
        if (ch == '(') { ++parenDepth; flushTok(); continue; }
        if (ch == ')') { if (parenDepth > 0) --parenDepth; continue; }
        if (ch == '[') { ++bracketDepth; flushTok(); continue; }
        if (ch == ']') { if (bracketDepth > 0) --bracketDepth; continue; }
        if (parenDepth > 0 || bracketDepth > 0) continue;
        bool keep = (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch >= 0x80;
        if (keep) cur.push_back(static_cast<char>(ch));
        else flushTok();
    }
    flushTok();
    // Preserve 1-character titles such as "<3" ("3"), "O", "X", "7" when no >=2-char tokens exist.
    if (outTokens.empty() && allowSingleCharFallback && !allAlnum.empty()) {
        outTokens = std::move(allAlnum);
    }
    std::string joined;
    for (const auto& t : outTokens) {
        if (!joined.empty()) joined.push_back(' ');
        joined += t;
    }
    return joined;
}

std::string MatchLocalLosslessFile(const std::string& artist, const std::string& title, double durationSec) {
    if (title.empty()) return "";
    std::vector<std::string> titleToks, artistToks;
    NormalizeMatchTokens(title, titleToks, true);
    std::string leadArtist = artist;
    size_t comma = leadArtist.find(',');
    if (comma != std::string::npos) leadArtist.resize(comma);
    NormalizeMatchTokens(leadArtist, artistToks, true);
    if (titleToks.empty()) return "";

    auto files = ListLosslessFiles();
    std::string bestName;
    int bestScore = 0;
    for (const auto& f : files) {
        if (durationSec > 10.0 && f.durationSec > 10.0 && std::fabs(f.durationSec - durationSec) > 15.0) continue;
        std::string low = FoldLatinUtf8Lower(f.name);
        std::vector<std::string> fileToks;
        NormalizeMatchTokens(f.name, fileToks, true);
        // Also collect all alphanumeric words (including single-char like "3" in "Bad Bunny - -3.flac")
        std::vector<std::string> fileAllWords;
        {
            std::string w;
            for (unsigned char ch : low) {
                if ((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch >= 0x80) w.push_back(static_cast<char>(ch));
                else if (!w.empty()) { fileAllWords.push_back(w); w.clear(); }
            }
            if (!w.empty()) fileAllWords.push_back(w);
        }
        auto hasTok = [&](const std::string& tok) -> bool {
            if (tok.size() == 1) {
                for (const auto& fw : fileAllWords) { if (fw == tok) return true; }
                return false;
            }
            return low.find(tok) != std::string::npos;
        };

        int tHits = 0;
        for (const auto& t : titleToks) {
            if (hasTok(t)) ++tHits;
        }
        if (tHits * 2 < static_cast<int>(titleToks.size())) continue;
        int aHits = 0;
        for (const auto& a : artistToks) {
            if (hasTok(a)) ++aHits;
        }
        if (!artistToks.empty() && aHits == 0) continue;
        int score = tHits * 10 + aHits * 6;
        if (durationSec > 10.0 && f.durationSec > 10.0 && std::fabs(f.durationSec - durationSec) < 4.0) score += 5;
        if (score > bestScore) {
            bestScore = score;
            bestName = f.name;
        }
    }
    return bestName;
}

struct HelperPostTask {
    std::wstring path;
    std::string body;
};

DWORD WINAPI HelperPostThreadProc(LPVOID lp) {
    std::unique_ptr<HelperPostTask> task(static_cast<HelperPostTask*>(lp));
    HINTERNET hSess = WinHttpOpen(L"TaurusSuite-Mystify/4.1", WINHTTP_ACCESS_TYPE_NO_PROXY, WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
    if (!hSess) return 0;
    HINTERNET hConn = WinHttpConnect(hSess, L"127.0.0.1", 49733, 0);
    if (hConn) {
        HINTERNET hReq = WinHttpOpenRequest(hConn, L"POST", task->path.c_str(), nullptr, WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES, 0);
        if (hReq) {
            WinHttpSetTimeouts(hReq, 2000, 2000, 3000, 5000);
            const wchar_t* hdrs = L"Content-Type: application/json\r\nOrigin: http://127.0.0.1:49731\r\n";
            if (WinHttpSendRequest(hReq, hdrs, static_cast<DWORD>(-1),
                                   const_cast<char*>(task->body.data()), static_cast<DWORD>(task->body.size()),
                                   static_cast<DWORD>(task->body.size()), 0)) {
                WinHttpReceiveResponse(hReq, nullptr);
            }
            WinHttpCloseHandle(hReq);
        }
        WinHttpCloseHandle(hConn);
    }
    WinHttpCloseHandle(hSess);
    return 0;
}

void PostToLocalHelperAsync(const wchar_t* path, const std::string& jsonBody) {
    auto* task = new HelperPostTask{path, jsonBody};
    HANDLE h = CreateThread(nullptr, 0, HelperPostThreadProc, task, 0, nullptr);
    if (h) CloseHandle(h);
    else delete task;
}

} // namespace

void ProcessMystifyBridgeJson(AtomicAudioConfig* cfg, const std::string& storageJson, bool initialLoad) {
    if (!cfg || storageJson.empty()) return;
    JsonVal root;
    if (!ParseJsonObject(storageJson, root)) return;

    std::lock_guard<std::mutex> lk(g_mystifyBridgeLock);

    auto triggerCurrentTrackAutoFlac = [&]() {
        if (!g_mystifyTrackIsPlaying || g_mystifyTrackTitle.empty() || g_mystifyTrackUri.empty()) return;
        if (g_mystifyTrackUri == g_mystifyHandledFlacUri) return;
        std::string matched = MatchLocalLosslessFile(g_mystifyTrackArtist, g_mystifyTrackTitle, g_mystifyTrackDurSec);
        if (!matched.empty()) {
            g_mystifyHandledFlacUri = g_mystifyTrackUri;
            if (g_mystifyAutoLossless) {
                LogPrintf("Mystify bridge: auto-anchoring local lossless '%s'", matched.c_str());
                StartLosslessAnchor(matched, EstimateMystifyTrackPosSec());
            }
        } else if (g_mystifyAutoDownloadFlac) {
            g_mystifyHandledFlacUri = g_mystifyTrackUri;
            std::string leadA = g_mystifyTrackArtist;
            size_t cpos = leadA.find(',');
            if (cpos != std::string::npos) leadA.resize(cpos);
            while (!leadA.empty() && (leadA.back() == ' ' || leadA.back() == '\t')) leadA.pop_back();
            std::ostringstream os;
            os.imbue(std::locale::classic());
            os << "{\"artist\":\"" << JsonEscape(leadA)
               << "\",\"title\":\"" << JsonEscape(g_mystifyTrackTitle)
               << "\",\"durationSec\":" << static_cast<int>(std::lround(g_mystifyTrackDurSec))
               << ",\"hintSec\":" << SafeNum(g_mystifyTrackPosSec)
               << ",\"autoAttach\":" << (g_mystifyAutoLossless ? "true" : "false") << "}";
            LogPrintf("Mystify bridge: auto-downloading FLAC for '%s - %s'", leadA.c_str(), g_mystifyTrackTitle.c_str());
            PostToLocalHelperAsync(L"/slsk/download", os.str());
        }
    };

    // 1. DSP configuration patch
    std::string patchStr;
    bool autoDlJustEnabled = false;
    if (GetStr(root, "taurus_dsp_patch", patchStr) && !patchStr.empty()) {
        JsonVal pj;
        if (ParseJsonObject(patchStr, pj)) {
            double ver = 0.0;
            GetNum(pj, "ver", ver);
            bool autoLl = g_mystifyAutoLossless;
            if (GetBool(pj, "autoLossless", autoLl)) g_mystifyAutoLossless = autoLl;
            bool autoDl = g_mystifyAutoDownloadFlac;
            if (GetBool(pj, "autoDownloadFlac", autoDl)) {
                if (autoDl && !g_mystifyAutoDownloadFlac && !initialLoad) autoDlJustEnabled = true;
                g_mystifyAutoDownloadFlac = autoDl;
            }
            bool predCache = g_mystifyPredictiveCache;
            if (GetBool(pj, "predictiveQueueCache", predCache)) g_mystifyPredictiveCache = predCache;
            double maxGb = g_mystifySlskMaxGb;
            if (GetNum(pj, "slskMaxGb", maxGb) && maxGb >= 0.0) g_mystifySlskMaxGb = maxGb;
            bool rejectFake = g_mystifyRejectFakeFlac;
            if (GetBool(pj, "rejectFakeFlac", rejectFake) && rejectFake != g_mystifyRejectFakeFlac) {
                g_mystifyRejectFakeFlac = rejectFake;
                if (!initialLoad) {
                    PostToLocalHelperAsync(L"/slsk/options", rejectFake ? "{\"rejectFakeFlac\":true}" : "{\"rejectFakeFlac\":false}");
                }
            }
            if (ver > 0.0 && ver != g_mystifyPatchVer) {
                g_mystifyPatchVer = ver;
                ApplyJsonPatch(patchStr, cfg, !initialLoad);
                LogPrintf("Mystify bridge: applied DSP patch ver=%.0f (initial=%d)", ver, initialLoad ? 1 : 0);
            }
        }
    }

    // 2. Transient AutoMix bass-swap / filter sweep
    std::string amStr;
    if (GetStr(root, "taurus_automix", amStr) && !amStr.empty()) {
        JsonVal aj;
        if (ParseJsonObject(amStr, aj)) {
            double ver = 0.0;
            GetNum(aj, "ver", ver);
            if (ver > 0.0 && ver != g_mystifyAutoMixVer) {
                g_mystifyAutoMixVer = ver;
                double f = 0.0, g = 1.0, bs = 0.0;
                GetNum(aj, "filter", f);
                GetNum(aj, "gain", g);
                GetNum(aj, "bassSwap", bs);
                SetAutoMixTransient(static_cast<float>(f), static_cast<float>(g), static_cast<float>(bs));
            }
        }
    }

    // 3. Track metadata sync -> Web Jam, Mini-HUD, OBS & Auto-Lossless FLAC anchor
    std::string trackStr;
    if (GetStr(root, "taurus_track", trackStr) && !trackStr.empty()) {
        JsonVal tj;
        if (ParseJsonObject(trackStr, tj)) {
            double ts = 0.0;
            GetNum(tj, "ts", ts);
            if (ts > 0.0 && ts != g_mystifyTrackTs) {
                g_mystifyTrackTs = ts;
                UpdateWebJamTrackState(trackStr);

                std::string uri, title, artist, album, cover, dspBadge;
                bool isPlaying = false;
                double posMs = 0.0, durMs = 0.0;
                GetStr(tj, "uri", uri);
                GetStr(tj, "title", title);
                GetStr(tj, "artist", artist);
                GetStr(tj, "album", album);
                GetStr(tj, "cover", cover);
                GetStr(tj, "dspBadge", dspBadge);
                GetBool(tj, "isPlaying", isPlaying);
                GetNum(tj, "positionMs", posMs);
                GetNum(tj, "durationMs", durMs);

                TrackMetadata m;
                m.title = title;
                m.artist = artist;
                m.album = album;
                m.cover = cover;
                m.dspBadge = dspBadge;
                m.isPlaying = isPlaying;
                m.positionSec = posMs / 1000.0;
                m.durationSec = durMs / 1000.0;
                UpdateSystemTrackInfo(m);

                const bool trackChanged = (!uri.empty() && uri != g_mystifyTrackUri);
                g_mystifyTrackUri = uri;
                g_mystifyTrackTitle = title;
                g_mystifyTrackArtist = artist;
                g_mystifyTrackAlbum = album;
                g_mystifyTrackDurSec = durMs / 1000.0;
                g_mystifyTrackPosSec = posMs / 1000.0;
                g_mystifyTrackUpdateTick = GetTickCount64();
                g_mystifyTrackIsPlaying = isPlaying;

                if (trackChanged && !initialLoad) {
                    StopLossless();
                    g_mystifyHandledFlacUri.clear();
                }
                if (!initialLoad) {
                    triggerCurrentTrackAutoFlac();
                }
            }
        }
    }
    if (autoDlJustEnabled) {
        g_mystifyHandledFlacUri.clear();
        triggerCurrentTrackAutoFlac();
    }

    // 4. One-shot commands (never replay stale commands from disk on initial startup load!)
    std::string cmdStr;
    if (GetStr(root, "taurus_cmd", cmdStr) && !cmdStr.empty()) {
        JsonVal cj;
        if (ParseJsonObject(cmdStr, cj)) {
            double seq = 0.0;
            GetNum(cj, "seq", seq);
            if (initialLoad) {
                if (seq > g_mystifyCmdSeq) g_mystifyCmdSeq = seq;
            } else if (seq > g_mystifyCmdSeq) {
                g_mystifyCmdSeq = seq;
                std::string type;
                GetStr(cj, "type", type);
                LogPrintf("Mystify bridge: executing cmd='%s' seq=%.0f", type.c_str(), seq);
                if (type == "open_console") {
                    ShellExecuteW(nullptr, L"open", L"http://127.0.0.1:49731/ui", nullptr, nullptr, SW_SHOWNORMAL);
                } else if (type == "record_toggle") {
                    if (ReadSystemTelemetry().recording) StopAudioRecording();
                    else {
                        bool postDsp = true;
                        GetBool(cj, "postDsp", postDsp);
                        std::string name = g_mystifyTrackTitle.empty() ? "Mystify-Recording" : g_mystifyTrackTitle;
                        StartAudioRecording(name, postDsp);
                    }
                } else if (type == "sample_capture") {
                    double bars = 8.0, bpm = 120.0;
                    GetNum(cj, "bars", bars);
                    GetNum(cj, "bpm", bpm);
                    std::string name = g_mystifyTrackTitle.empty() ? "Mystify-Loop" : g_mystifyTrackTitle;
                    CaptureLoopSampleWav(static_cast<int>(std::lround(bars)), bpm, name);
                } else if (type == "lossless_anchor") {
                    std::string file;
                    GetStr(cj, "file", file);
                    if (file.empty()) file = MatchLocalLosslessFile(g_mystifyTrackArtist, g_mystifyTrackTitle, g_mystifyTrackDurSec);
                    if (!file.empty()) StartLosslessAnchor(file, EstimateMystifyTrackPosSec());
                } else if (type == "lossless_stop") {
                    StopLossless();
                    SetMystifyQualityOverride(0);
                } else if (type == "abx_cycle") {
                    SetLosslessAbxMode((GetLosslessAbxMode() + 1) % 3);
                    uint32_t bits = GetLosslessActiveBitDepth();
                    SetMystifyQualityOverride((bits >= 24u) ? 22u : (bits > 0u ? 16u : 0u));
                } else if (type == "slsk_login") {
                    std::string u, p;
                    GetStr(cj, "username", u);
                    GetStr(cj, "password", p);
                    if (!u.empty() && !p.empty()) {
                        std::ostringstream os;
                        os << "{\"username\":\"" << JsonEscape(u) << "\",\"password\":\"" << JsonEscape(p) << "\"}";
                        PostToLocalHelperAsync(L"/slsk/account", os.str());
                    }
                } else if (type == "slsk_logout") {
                    PostToLocalHelperAsync(L"/slsk/logout", "{}");
                } else if (type == "slsk_queue_clear") {
                    PostToLocalHelperAsync(L"/slsk/queue/clear", "{}");
                } else if (type == "slsk_prefetch") {
                    double maxGb = g_mystifySlskMaxGb;
                    GetNum(cj, "maxGb", maxGb);
                    const JsonVal* arr = cj.Get("tracks");
                    if (arr && arr->type == JsonVal::Array && !arr->arr.empty()) {
                        std::ostringstream os;
                        os.imbue(std::locale::classic());
                        os << "{\"maxGb\":" << SafeNum(maxGb) << ",\"tracks\":[";
                        int added = 0;
                        for (const auto& item : arr->arr) {
                            if (item.type != JsonVal::Object) continue;
                            std::string a, t; double dur = 0.0;
                            GetStr(item, "artist", a);
                            GetStr(item, "title", t);
                            GetNum(item, "durationSec", dur);
                            if (t.empty()) continue;
                            if (!MatchLocalLosslessFile(a, t, dur).empty()) continue;
                            if (added > 0) os << ",";
                            os << "{\"artist\":\"" << JsonEscape(a)
                               << "\",\"title\":\"" << JsonEscape(t)
                               << "\",\"durationSec\":" << static_cast<int>(std::lround(dur)) << "}";
                            if (++added >= 5) break;
                        }
                        os << "]}";
                        if (added > 0) {
                            LogPrintf("Mystify bridge: prefetching %d upcoming queue track(s) via Soulseek", added);
                            PostToLocalHelperAsync(L"/slsk/queue", os.str());
                        }
                    }
                } else if (type == "slsk_download") {
                    std::string a = g_mystifyTrackArtist, t = g_mystifyTrackTitle;
                    double dur = g_mystifyTrackDurSec;
                    double hint = g_mystifyTrackPosSec;
                    GetStr(cj, "artist", a);
                    GetStr(cj, "title", t);
                    GetNum(cj, "durationSec", dur);
                    GetNum(cj, "hintSec", hint);
                    if (!t.empty()) {
                        std::ostringstream os;
                        os.imbue(std::locale::classic());
                        os << "{\"artist\":\"" << JsonEscape(a)
                           << "\",\"title\":\"" << JsonEscape(t)
                           << "\",\"durationSec\":" << static_cast<int>(std::lround(dur))
                           << ",\"hintSec\":" << SafeNum(hint)
                           << ",\"autoAttach\":" << (g_mystifyAutoLossless ? "true" : "false") << "}";
                        PostToLocalHelperAsync(L"/slsk/download", os.str());
                    }
                } else if (type == "reset_dsp") {
                    TaurusAudioConfig fresh;
                    fresh.masterEnabled = true;
                    cfg->Update([&](TaurusAudioConfig& c) { c = fresh; });
                    cfg->RequestReset();
                    SaveConfigToDisk(fresh);
                }
            }
        }
    }
}

} // namespace taurus
