#include "../src/lossless_engine.h"
#include "../src/log_util.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>

#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

namespace {

constexpr double kPi = 3.14159265358979323846;

void SynthFrame(double t, float& outL, float& outR, bool includeLosslessSparkle) {
    double beatPhase = std::fmod(t * 2.13, 1.0);
    double env = 0.35 + 0.65 * std::exp(-beatPhase * 5.0);
    double f1 = 180.0 + 95.0 * std::sin(2.0 * kPi * 0.27 * t) + 14.0 * t;
    double f2 = 410.0 + 160.0 * std::cos(2.0 * kPi * 0.19 * t + 0.7);
    double f3 = 890.0 + 210.0 * std::sin(2.0 * kPi * 0.43 * t + 1.3);

    double sL = 0.28 * std::sin(2.0 * kPi * f1 * t)
              + 0.22 * std::sin(2.0 * kPi * f2 * t + 0.3)
              + 0.14 * std::sin(2.0 * kPi * f3 * t + 1.1);
    double sR = 0.28 * std::sin(2.0 * kPi * f1 * t + 0.12)
              + 0.22 * std::cos(2.0 * kPi * f2 * t + 0.5)
              + 0.14 * std::sin(2.0 * kPi * (f3 * 1.01) * t + 0.4);

    sL *= env;
    sR *= env;

    if (includeLosslessSparkle) {
        sL += 0.12 * std::sin(2.0 * kPi * 14500.0 * t);
        sR -= 0.12 * std::sin(2.0 * kPi * 14500.0 * t);
    }

    outL = static_cast<float>(sL);
    outR = static_cast<float>(sR);
}

bool WriteWav24Stereo(const std::wstring& path, uint32_t sampleRate, double seconds) {
    uint32_t frames = static_cast<uint32_t>(seconds * sampleRate);
    uint32_t dataBytes = frames * 2 * 3;
    std::vector<uint8_t> buf(44 + dataBytes, 0);

    auto put32 = [&](size_t off, uint32_t v) { std::memcpy(buf.data() + off, &v, 4); };
    auto put16 = [&](size_t off, uint16_t v) { std::memcpy(buf.data() + off, &v, 2); };

    std::memcpy(buf.data() + 0, "RIFF", 4);
    put32(4, 36 + dataBytes);
    std::memcpy(buf.data() + 8, "WAVE", 4);
    std::memcpy(buf.data() + 12, "fmt ", 4);
    put32(16, 16);
    put16(20, 1); // PCM
    put16(22, 2); // Stereo
    put32(24, sampleRate);
    put32(28, sampleRate * 2 * 3);
    put16(32, 6);
    put16(34, 24);
    std::memcpy(buf.data() + 36, "data", 4);
    put32(40, dataBytes);

    uint8_t* p = buf.data() + 44;
    for (uint32_t i = 0; i < frames; ++i) {
        float l = 0.0f, r = 0.0f;
        SynthFrame(static_cast<double>(i) / sampleRate, l, r, true);
        auto write24 = [&](float v) {
            if (v > 0.9999f) v = 0.9999f;
            if (v < -0.9999f) v = -0.9999f;
            int32_t q = static_cast<int32_t>(std::lround(v * 8388607.0f));
            p[0] = static_cast<uint8_t>(q & 0xFF);
            p[1] = static_cast<uint8_t>((q >> 8) & 0xFF);
            p[2] = static_cast<uint8_t>((q >> 16) & 0xFF);
            p += 3;
        };
        write24(l);
        write24(r);
    }

    HANDLE h = CreateFileW(path.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return false;
    DWORD written = 0;
    BOOL ok = WriteFile(h, buf.data(), static_cast<DWORD>(buf.size()), &written, nullptr) && written == buf.size();
    CloseHandle(h);
    return ok != FALSE;
}

bool WriteMalformedWrapWav(const std::wstring& path) {
    // Crafted WAV with 0xFFFFFFFF chunk size to verify parser never infinite-loops on uint32 wrap.
    uint8_t bad[28] = {};
    std::memcpy(bad + 0, "RIFF", 4);
    uint32_t sz = 20; std::memcpy(bad + 4, &sz, 4);
    std::memcpy(bad + 8, "WAVE", 4);
    std::memcpy(bad + 12, "JUNK", 4);
    uint32_t wrapSz = 0xFFFFFFFFu; std::memcpy(bad + 16, &wrapSz, 4);
    HANDLE h = CreateFileW(path.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return false;
    DWORD w = 0;
    BOOL ok = WriteFile(h, bad, sizeof(bad), &w, nullptr) && w == sizeof(bad);
    CloseHandle(h);
    return ok != FALSE;
}

} // namespace

int main() {
    using namespace taurus;

    // 0. Ellipsis filename + malformed WAV resilience check
    const std::string testFile = "_test_anchor...24bit.wav";
    const std::wstring fullPath = GetLosslessDirectory() + L"\\_test_anchor...24bit.wav";
    const std::wstring badWavPath = GetLosslessDirectory() + L"\\_test_malformed_wrap.wav";
    const uint32_t fileRate = 44100;
    const double streamRate = 48000.0;

    if (!WriteWav24Stereo(fullPath, fileRate, 12.0) || !WriteMalformedWrapWav(badWavPath)) {
        std::printf("FAIL: could not write synthetic test WAVs\n");
        return 1;
    }

    // 1. Verify header metadata enumeration (must NOT hang on malformed WAV and MUST accept "..." in song title)
    auto files = ListLosslessFiles();
    DeleteFileW(badWavPath.c_str());
    bool foundMeta = false;
    for (const auto& f : files) {
        if (f.name == testFile && f.sampleRate == fileRate && f.bitDepth == 24 && f.channels == 2 && f.durationSec > 11.9 && f.deletable) {
            foundMeta = true;
            break;
        }
    }
    if (!foundMeta) {
        std::printf("FAIL: ListLosslessFiles did not return expected ellipsis-name 24-bit/44.1kHz metadata\n");
        DeleteLosslessFile(testFile);
        return 1;
    }
    std::printf("[PASS] ListLosslessFiles metadata + ellipsis filename + malformed WAV wrap guard\n");

    // 2. Verify cross-correlation anchor + gain match + lossless PCM replacement across sample rates
    const double startOffsetSec = 4.25;
    const float spotifyGain = 0.72f;
    const uint64_t epoch = 10;
    uint64_t srcFrame = 0;

    if (!StartLosslessAnchor(testFile, 4.0)) {
        std::printf("FAIL: StartLosslessAnchor returned false\n");
        DeleteLosslessFile(testFile);
        return 1;
    }

    Sleep(40);

    std::vector<float> block(480 * 2, 0.0f);
    for (int i = 0; i < 25; ++i) {
        std::fill(block.begin(), block.end(), 0.0f);
        ProcessLosslessOnAudioThread(block.data(), 480, 2, streamRate, epoch, srcFrame, false);
        srcFrame += 480;
    }

    const uint64_t audioStartFrame = srcFrame;
    for (int b = 0; b < 310; ++b) {
        for (uint32_t i = 0; i < 480; ++i) {
            double t = startOffsetSec + static_cast<double>((srcFrame - audioStartFrame) + i) / streamRate;
            float l = 0.0f, r = 0.0f;
            SynthFrame(t, l, r, false);
            block[i * 2] = l * spotifyGain;
            block[i * 2 + 1] = r * spotifyGain;
        }
        ProcessLosslessOnAudioThread(block.data(), 480, 2, streamRate, epoch, srcFrame, false);
        srcFrame += 480;
    }

    LosslessStatus st;
    for (int w = 0; w < 80; ++w) {
        st = ReadLosslessStatus();
        if (st.state == "playing" || st.state == "no_match" || st.state == "error") break;
        Sleep(50);
    }

    if (!st.active || st.state != "playing" || st.matchScore < 0.95f || std::fabs(st.gain - spotifyGain) > 0.06f) {
        std::printf("FAIL: anchor failed state=%s active=%d match=%.4f gain=%.3f err=%s\n",
                    st.state.c_str(), st.active ? 1 : 0, st.matchScore, st.gain, st.error.c_str());
        DeleteLosslessFile(testFile);
        return 1;
    }
    std::printf("[PASS] Anchor locked across 44.1k->48k: match=%.4f gain=%.3f (target %.2f)\n",
                st.matchScore, st.gain, spotifyGain);

    // 3. C6: Verify Blind ABX mode=1 forces Spotify dry while keeping anchor alive, then mode=2 restores lossless!
    SetLosslessAbxMode(1);
    double dryDiff = 0.0;
    for (int b = 0; b < 10; ++b) {
        std::vector<float> lossyCopy(480 * 2);
        for (uint32_t i = 0; i < 480; ++i) {
            double t = startOffsetSec + static_cast<double>((srcFrame - audioStartFrame) + i) / streamRate;
            float l0 = 0.0f, r0 = 0.0f;
            SynthFrame(t, l0, r0, false);
            block[i * 2] = lossyCopy[i * 2] = l0 * spotifyGain;
            block[i * 2 + 1] = lossyCopy[i * 2 + 1] = r0 * spotifyGain;
        }
        ProcessLosslessOnAudioThread(block.data(), 480, 2, streamRate, epoch, srcFrame, false);
        for (size_t k = 0; k < block.size(); ++k) {
            double d = block[k] - lossyCopy[k];
            dryDiff += d * d;
        }
        srcFrame += 480;
    }
    if (dryDiff > 1e-9) {
        std::printf("FAIL: C6 ABX ForceSpotifyDry leaked lossless PCM (diff=%f)\n", dryDiff);
        DeleteLosslessFile(testFile);
        return 1;
    }
    SetLosslessAbxMode(2); // Switch instantaneously back to Lossless
    double diffEnergyVsLossy = 0.0;
    double errVsTrueLossless = 0.0;
    double refEnergy = 0.0;
    for (int b = 0; b < 50; ++b) {
        std::vector<float> lossyCopy(480 * 2);
        std::vector<float> expectedLossless(480 * 2);
        for (uint32_t i = 0; i < 480; ++i) {
            double t = startOffsetSec + static_cast<double>((srcFrame - audioStartFrame) + i) / streamRate;
            float l0 = 0.0f, r0 = 0.0f, l1 = 0.0f, r1 = 0.0f;
            SynthFrame(t, l0, r0, false);
            SynthFrame(t, l1, r1, true);
            block[i * 2] = lossyCopy[i * 2] = l0 * spotifyGain;
            block[i * 2 + 1] = lossyCopy[i * 2 + 1] = r0 * spotifyGain;
            expectedLossless[i * 2] = l1 * st.gain;
            expectedLossless[i * 2 + 1] = r1 * st.gain;
        }
        ProcessLosslessOnAudioThread(block.data(), 480, 2, streamRate, epoch, srcFrame, false);
        if (b >= 10) {
            for (size_t k = 0; k < block.size(); ++k) {
                double dLossy = block[k] - lossyCopy[k];
                double dTrue = block[k] - expectedLossless[k];
                diffEnergyVsLossy += dLossy * dLossy;
                errVsTrueLossless += dTrue * dTrue;
                refEnergy += expectedLossless[k] * expectedLossless[k];
            }
        }
        srcFrame += 480;
    }
    SetLosslessAbxMode(0);

    st = ReadLosslessStatus();
    double relErr = (refEnergy > 1e-9) ? std::sqrt(errVsTrueLossless / refEnergy) : 1.0;
    if (st.replacedSec < 0.40 || diffEnergyVsLossy < 1.0 || relErr > 0.15) {
        std::printf("FAIL: PCM replacement mismatch replacedSec=%.3f diffVsLossy=%.3f relErr=%.4f\n",
                    st.replacedSec, diffEnergyVsLossy, relErr);
        DeleteLosslessFile(testFile);
        return 1;
    }
    std::printf("[PASS] C6 Blind ABX toggle + Stereo PCM replacement verified: replaced=%.2fs relErr=%.4f\n",
                st.replacedSec, relErr);

    // 3B. Verify live volume slider change (0.72 -> 0.18) tracks output smoothly while staying locked!
    const float quietGain = 0.18f;
    double quietErr = 0.0, quietRef = 0.0;
    for (int b = 0; b < 35; ++b) {
        std::vector<float> expectedQuiet(480 * 2);
        for (uint32_t i = 0; i < 480; ++i) {
            double t = startOffsetSec + static_cast<double>((srcFrame - audioStartFrame) + i) / streamRate;
            float l0 = 0.0f, r0 = 0.0f, l1 = 0.0f, r1 = 0.0f;
            SynthFrame(t, l0, r0, false);
            SynthFrame(t, l1, r1, true);
            block[i * 2] = l0 * quietGain;
            block[i * 2 + 1] = r0 * quietGain;
            expectedQuiet[i * 2] = l1 * quietGain;
            expectedQuiet[i * 2 + 1] = r1 * quietGain;
        }
        ProcessLosslessOnAudioThread(block.data(), 480, 2, streamRate, epoch, srcFrame, false);
        if (b >= 15) {
            for (size_t k = 0; k < block.size(); ++k) {
                double d = block[k] - expectedQuiet[k];
                quietErr += d * d;
                quietRef += expectedQuiet[k] * expectedQuiet[k];
            }
        }
        srcFrame += 480;
    }
    double quietRelErr = (quietRef > 1e-9) ? std::sqrt(quietErr / quietRef) : 1.0;
    if (!IsLosslessPlaying() || quietRelErr > 0.12) {
        std::printf("FAIL: live volume slider tracking failed playing=%d relErr=%.4f\n",
                    IsLosslessPlaying() ? 1 : 0, quietRelErr);
        DeleteLosslessFile(testFile);
        return 1;
    }
    std::printf("[PASS] Live volume slider tracking verified (0.72->0.18, relErr=%.4f)\n", quietRelErr);

    // 3C. Verify Mystify-style zero-PCM Pause (dwFlags=0, inputIsSilent=false, 0.0f samples) mutes immediately & enters paused!
    double pauseEnergyAfter20ms = 0.0;
    for (int b = 0; b < 30; ++b) {
        std::fill(block.begin(), block.end(), 0.0f);
        ProcessLosslessOnAudioThread(block.data(), 480, 2, streamRate, epoch, srcFrame, false);
        if (b >= 3) {
            for (float v : block) pauseEnergyAfter20ms += static_cast<double>(v) * v;
        }
        srcFrame += 480;
    }
    Sleep(80);
    st = ReadLosslessStatus();
    if (pauseEnergyAfter20ms > 1e-6 || st.active || st.state != "paused") {
        std::printf("FAIL: Mystify zero-PCM pause failed energy=%.6f active=%d state=%s\n",
                    pauseEnergyAfter20ms, st.active ? 1 : 0, st.state.c_str());
        DeleteLosslessFile(testFile);
        return 1;
    }
    std::printf("[PASS] Zero-PCM Pause immediate silence + paused state verified (energy=%.2e)\n", pauseEnergyAfter20ms);

    // 3D. Verify stale hintSec=0.0 when playback is actually at 4.5s still locks cleanly via full-track fallback!
    if (!StartLosslessAnchor(testFile, 0.0)) {
        std::printf("FAIL: StartLosslessAnchor (stale hint) returned false\n");
        DeleteLosslessFile(testFile);
        return 1;
    }
    Sleep(40);
    const uint64_t staleEpoch = epoch + 1;
    uint64_t staleSrc = 0;
    const double lateStartSec = 4.60;
    for (int b = 0; b < 310; ++b) {
        for (uint32_t i = 0; i < 480; ++i) {
            double t = lateStartSec + static_cast<double>(staleSrc + i) / streamRate;
            float l = 0.0f, r = 0.0f;
            SynthFrame(t, l, r, false);
            block[i * 2] = l * 0.12f; // Low volume (12% < old 25% floor!)
            block[i * 2 + 1] = r * 0.12f;
        }
        ProcessLosslessOnAudioThread(block.data(), 480, 2, streamRate, staleEpoch, staleSrc, false);
        staleSrc += 480;
    }
    for (int w = 0; w < 80; ++w) {
        st = ReadLosslessStatus();
        if (st.state == "playing" || st.state == "no_match" || st.state == "error") break;
        Sleep(50);
    }
    if (!st.active || st.state != "playing" || st.matchScore < 0.95f || std::fabs(st.gain - 0.12f) > 0.03f) {
        std::printf("FAIL: stale hint / low-volume anchor failed state=%s match=%.4f gain=%.3f\n",
                    st.state.c_str(), st.matchScore, st.gain);
        DeleteLosslessFile(testFile);
        return 1;
    }
    std::printf("[PASS] Low-volume (12%%) + stale-hint full-track anchor verified (match=%.4f gain=%.3f)\n",
                st.matchScore, st.gain);

    // 3E. Verify Mystify-style Seek without Reset (jumping timeline by +3.5s) detaches cleanly via desync monitor!
    for (int b = 0; b < 45; ++b) {
        for (uint32_t i = 0; i < 480; ++i) {
            double t = 0.5 + static_cast<double>(b * 480 + i) / streamRate; // Jumped back to 0.5s!
            float l = 0.0f, r = 0.0f;
            SynthFrame(t, l, r, false);
            block[i * 2] = l * 0.5f;
            block[i * 2 + 1] = r * 0.5f;
        }
        ProcessLosslessOnAudioThread(block.data(), 480, 2, streamRate, staleEpoch, staleSrc, false);
        staleSrc += 480;
    }
    if (IsLosslessPlaying()) {
        std::printf("FAIL: Mystify seek-without-reset did not detach stale lossless anchor\n");
        DeleteLosslessFile(testFile);
        return 1;
    }
    std::printf("[PASS] Seek-without-Reset desync auto-detach verified\n");

    // 4. Verify reset detaches cleanly
    NotifyLosslessSourceReset(epoch + 2);
    st = ReadLosslessStatus();
    if (st.active) {
        std::printf("FAIL: NotifyLosslessSourceReset did not deactivate lossless\n");
        DeleteLosslessFile(testFile);
        return 1;
    }
    std::printf("[PASS] Seek/reset detach verified\n");

    // 5. Verify mismatched audio is rejected cleanly
    StartLosslessAnchor(testFile, 0.0);
    Sleep(40);
    uint64_t badSrc = 0;
    for (int b = 0; b < 310; ++b) {
        for (uint32_t i = 0; i < 480; ++i) {
            double t = static_cast<double>(badSrc + i) / streamRate;
            float v = 0.4f * static_cast<float>(std::sin(2.0 * kPi * 1234.5 * t));
            block[i * 2] = v;
            block[i * 2 + 1] = -v;
        }
        ProcessLosslessOnAudioThread(block.data(), 480, 2, streamRate, epoch + 3, badSrc, false);
        badSrc += 480;
    }
    for (int w = 0; w < 80; ++w) {
        st = ReadLosslessStatus();
        if (st.state == "no_match" || st.state == "playing" || st.state == "error") break;
        Sleep(50);
    }
    if (st.active || st.state != "no_match") {
        std::printf("FAIL: mismatched audio was not rejected (state=%s score=%.3f)\n", st.state.c_str(), st.matchScore);
        DeleteLosslessFile(testFile);
        return 1;
    }
    std::printf("[PASS] Wrong-track rejection verified (state=no_match)\n");

    // 6. Verify DeleteLosslessFile cleans up
    if (!DeleteLosslessFile(testFile)) {
        std::printf("FAIL: DeleteLosslessFile failed\n");
        return 1;
    }
    std::printf("[PASS] DeleteLosslessFile verified\n");
    return 0;
}
