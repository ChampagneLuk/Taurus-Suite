#include "../src/audio_dsp.h"
#include "../src/dsp_config.h"
#include "../src/reverb_dsp.h"
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>

using namespace taurus;

static double MeasureReverbTail(int presetIndex, double sampleRate) {
    FdnReverb rev;
    rev.Configure(sampleRate);
    ReverbConfig cfg;
    cfg.enabled = true;
    cfg.preset = presetIndex;
    cfg.amount = 100.0f;
    cfg.generation = 2;

    uint32_t warmFrames = static_cast<uint32_t>(sampleRate * 0.05);
    std::vector<float> warm(warmFrames * 2, 0.0f);
    rev.ProcessStereoInterleaved(warm.data(), warmFrames, 2, cfg, false);

    uint32_t totalFrames = static_cast<uint32_t>(sampleRate * 3.0);
    std::vector<float> buf(totalFrames * 2, 0.0f);
    uint32_t burst = static_cast<uint32_t>(sampleRate * 0.01);
    for (uint32_t i = 0; i < burst; ++i) {
        float s = 0.6f * std::sin(2.0f * 3.14159265f * 440.0f * static_cast<float>(i) / static_cast<float>(sampleRate));
        buf[2 * i] = s;
        buf[2 * i + 1] = s;
    }
    for (uint32_t off = 0; off < totalFrames; off += 480) {
        uint32_t chunk = (off + 480 <= totalFrames) ? 480 : (totalFrames - off);
        rev.ProcessStereoInterleaved(buf.data() + off * 2, chunk, 2, cfg, false);
    }
    uint32_t s0 = static_cast<uint32_t>(sampleRate * 0.25);
    uint32_t s1 = static_cast<uint32_t>(sampleRate * 2.50);
    double energy = 0.0;
    for (uint32_t i = 0; i < totalFrames * 2; ++i) {
        if (!std::isfinite(buf[i]) || std::fabs(buf[i]) > 1.05f) {
            std::fprintf(stderr, "FAIL: non-finite reverb sample at preset %d\n", presetIndex);
            std::exit(1);
        }
    }
    for (uint32_t i = s0 * 2; i < s1 * 2; ++i) energy += static_cast<double>(buf[i]) * buf[i];
    return energy;
}

int main() {
    // 1. Reverb monotonic RT60 across 44.1 / 48 / 96 kHz
    for (double rate : {44100.0, 48000.0, 96000.0}) {
        double eAmb  = MeasureReverbTail(0, rate);
        double eMed  = MeasureReverbTail(2, rate);
        double eHall = MeasureReverbTail(6, rate);
        double eCath = MeasureReverbTail(8, rate);
        std::printf("rate=%.0f reverb tail: Amb=%.4f Med=%.4f Hall=%.4f Cath=%.4f\n",
                    rate, eAmb, eMed, eHall, eCath);
        if (!(eAmb > 0.0 && eAmb < eMed && eMed < eHall && eHall < eCath)) {
            std::fprintf(stderr, "FAIL: non-monotonic reverb ordering\n");
            return 1;
        }
    }

    // 2. Full TaurusDspChain stress test with ALL effects enabled simultaneously + HRIR + Spectrum FFT
    {
        TaurusDspChain chain;
        chain.Configure(48000.0);
        TaurusAudioConfig cfg;
        cfg.masterEnabled = true;
        cfg.reverbEnabled = true; cfg.reverbPreset = 6; cfg.reverbAmount = 120.0f;
        cfg.spatialEnabled = true; cfg.spatialWidth = 80.0f; cfg.spatialDepth = 65.0f; cfg.spatialVocalFocus = 60.0f;
        cfg.wideEnabled = true; cfg.wideLevel = 120.0f;
        cfg.crossfeedEnabled = true; cfg.crossfeedPreset = 0;
        cfg.bassEnabled = true; cfg.bassGainDb = 6.0f;
        cfg.eqEnabled = true; cfg.eqGains[2] = 4.0f; cfg.eqGains[8] = -2.0f; cfg.eqGains[13] = 3.5f;
        cfg.tubeEnabled = true; cfg.tubeDriveDb = 4.5f;
        cfg.pan8DEnabled = true; cfg.pan8DPattern = 0; cfg.pan8DSpeedHz = 0.35f; cfg.pan8DDepth = 80.0f;
        auto irs = ListIrFiles();
        if (!irs.empty()) {
            cfg.convolverEnabled = true;
            std::snprintf(cfg.convolverFile, sizeof(cfg.convolverFile), "%s", irs[0].c_str());
            cfg.convolverMix = 65.0f;
            std::printf("Testing with HRIR file: %s (total IRs: %zu)\n", cfg.convolverFile, irs.size());
        }
        cfg.vocalEnabled = true; cfg.vocalLevel = 80.0f;
        cfg.pitchEnabled = true; cfg.pitchSemitones = -0.31767f; // 432 Hz
        cfg.deesserEnabled = true; cfg.deesserAmount = 50.0f;
        cfg.subsonicHz = 30.0f;
        cfg.subBassEnabled = true; cfg.subBassLevel = 40.0f;
        cfg.exciterEnabled = true; cfg.exciterDrive = 45.0f;
        cfg.lofiEnabled = true; cfg.lofiWowFlutter = 25.0f; cfg.lofiCrackle = 20.0f; cfg.lofiWarmth = 35.0f;
        cfg.multibandEnabled = true; cfg.multibandDrive = 50.0f;
        cfg.nightModeEnabled = true; cfg.nightModeAmount = 40.0f;
        cfg.smartGainEnabled = true; cfg.smartGainTargetLufs = -14.0f;
        cfg.generation = 2;

        std::vector<float> block(480 * 2);
        for (int b = 0; b < 400; ++b) {
            for (int i = 0; i < 480; ++i) {
                float t = static_cast<float>(b * 480 + i) / 48000.0f;
                block[2 * i]     = 0.7f * std::sin(2.0f * 3.14159265f * 110.0f * t) + 0.25f * std::sin(2.0f * 3.14159265f * 1000.0f * t);
                block[2 * i + 1] = 0.7f * std::sin(2.0f * 3.14159265f * 110.0f * t) + 0.25f * std::sin(2.0f * 3.14159265f * 2500.0f * t);
            }
            chain.ProcessInterleaved(block.data(), 480, 2, cfg, false);
            for (float v : block) {
                if (!std::isfinite(v) || std::fabs(v) > 1.01f) {
                    std::fprintf(stderr, "FAIL: full chain non-finite/clipped (%f) at block %d\n", v, b);
                    return 1;
                }
            }
        }

        SpectrumSnapshot sp = ComputeLiveSpectrum();
        float maxBand = 0.0f;
        for (float b : sp.bands) maxBand = (b > maxBand) ? b : maxBand;
        std::printf("Live FFT spectrum check: rms=%.3f peak=%.3f vu=%.2f/%.2f lufs=%.1f maxBand=%.3f\n",
                    sp.rms, sp.peak, sp.vuL, sp.vuR, sp.lufs, maxBand);
        if (!(sp.rms > 0.05f && maxBand > 0.2f && sp.vuL > 0.2f && sp.lufs > -50.0f)) {
            std::fprintf(stderr, "FAIL: FFT/VU/LUFS telemetry check failed\n");
            return 1;
        }
    }

    // 3. Verify STFT Karaoke (0%) suppresses centered vocals AND Isolation (200%) suppresses stereo backing music
    {
        TaurusDspChain chain;
        chain.Configure(48000.0);
        TaurusAudioConfig cfg;
        cfg.masterEnabled = true; cfg.reverbEnabled = false;
        cfg.vocalEnabled = true; cfg.vocalLevel = 0.0f; cfg.smoothFadeEnabled = false;
        cfg.generation = 3;
        std::vector<float> vocOnly(9600 * 2);
        std::vector<float> bassAndSide(9600 * 2);
        for (int i = 0; i < 9600; ++i) {
            float t = static_cast<float>(i) / 48000.0f;
            float v = 0.5f * std::sin(2.0f * 3.14159265f * 1000.0f * t);
            float b = 0.5f * std::sin(2.0f * 3.14159265f * 85.0f * t);
            float side = 0.45f * std::sin(2.0f * 3.14159265f * 660.0f * t);
            vocOnly[2 * i] = vocOnly[2 * i + 1] = v;
            bassAndSide[2 * i] = b + side;
            bassAndSide[2 * i + 1] = b - side;
        }
        chain.ProcessInterleaved(vocOnly.data(), 9600, 2, cfg, false);
        chain.Reset();
        chain.ProcessInterleaved(bassAndSide.data(), 9600, 2, cfg, false);
        double eVoc = 0.0, eBack = 0.0;
        for (size_t i = 4000; i < vocOnly.size(); ++i) { eVoc += vocOnly[i] * vocOnly[i]; eBack += bassAndSide[i] * bassAndSide[i]; }
        std::printf("STFT Karaoke 0%% check: centered 1kHz=%.2f vs bass+stereo=%.2f\n", eVoc, eBack);
        if (!(eVoc < eBack * 0.03 && eBack > 500.0)) {
            std::fprintf(stderr, "FAIL: STFT Karaoke vocal suppression insufficient\n");
            return 1;
        }

        // Now test 200% Vocal Isolation: centered vocal stays loud, stereo backing + sub-bass suppressed strongly!
        cfg.vocalLevel = 200.0f; cfg.generation = 4;
        for (int i = 0; i < 9600; ++i) {
            float t = static_cast<float>(i) / 48000.0f;
            float v = 0.45f * std::sin(2.0f * 3.14159265f * 1000.0f * t);
            float b = 0.45f * std::sin(2.0f * 3.14159265f * 85.0f * t);
            float side = 0.45f * std::sin(2.0f * 3.14159265f * 660.0f * t);
            vocOnly[2 * i] = vocOnly[2 * i + 1] = v;
            bassAndSide[2 * i] = b + side;
            bassAndSide[2 * i + 1] = b - side;
        }
        chain.Reset();
        chain.ProcessInterleaved(vocOnly.data(), 9600, 2, cfg, false);
        chain.Reset();
        chain.ProcessInterleaved(bassAndSide.data(), 9600, 2, cfg, false);
        eVoc = 0.0; eBack = 0.0;
        for (size_t i = 4000; i < vocOnly.size(); ++i) { eVoc += vocOnly[i] * vocOnly[i]; eBack += bassAndSide[i] * bassAndSide[i]; }
        std::printf("STFT Isolation 200%% check: centered 1kHz=%.2f vs bass+stereo=%.2f\n", eVoc, eBack);
        if (!(eBack < eVoc * 0.05 && eVoc > 500.0)) {
            std::fprintf(stderr, "FAIL: STFT Vocal Isolation leaked too much backing music\n");
            return 1;
        }
    }

    // 4. Verify FIXED Native WASAPI Ambient Sounds produces real audible signal on silent input
    {
        TaurusDspChain chain;
        chain.Configure(48000.0);
        TaurusAudioConfig cfg;
        cfg.masterEnabled = true; cfg.reverbEnabled = false;
        cfg.ambientEnabled = true; cfg.ambientMaster = 0.7f;
        cfg.ambientRain = 0.8f; cfg.ambientFire = 0.4f; cfg.ambientOcean = 0.5f;
        cfg.generation = 4;
        std::vector<float> buf(4800 * 2, 0.0f);
        bool alive = chain.ProcessInterleaved(buf.data(), 4800, 2, cfg, true);
        double sumSq = 0.0;
        for (float v : buf) sumSq += static_cast<double>(v) * v;
        double rms = std::sqrt(sumSq / buf.size());
        std::printf("Native WASAPI Ambient check: alive=%d rms=%.4f\n", alive ? 1 : 0, rms);
        if (!alive || rms < 0.015) {
            std::fprintf(stderr, "FAIL: Native Ambient synth did not generate audible audio\n");
            return 1;
        }
    }

    std::printf("ALL TAURUS SUITE v3.0 DSP TESTS PASSED\n");
    return 0;
}
