#include "../src/audio_dsp.h"
#include "../src/dsp_config.h"
#include "../src/reverb_dsp.h"
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <limits>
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

    // 2. Full TaurusDspChain v4.0 stress test (ALL modules + PEQ + Stems + WSOLA + HeadTrack + Vintage + Limiter)
    {
        TaurusDspChain chain;
        chain.Configure(48000.0);
        TaurusAudioConfig cfg;
        cfg.masterEnabled = true;
        cfg.reverbEnabled = true; cfg.reverbPreset = 6; cfg.reverbAmount = 120.0f;
        cfg.spatialEnabled = true; cfg.spatialWidth = 80.0f; cfg.spatialDepth = 65.0f; cfg.spatialVocalFocus = 60.0f;
        cfg.wideEnabled = true; cfg.wideLevel = 120.0f;
        cfg.crossfeedEnabled = true; cfg.crossfeedPreset = 3; cfg.crossfeedFcut = 750; cfg.crossfeedFeed = 60;
        cfg.bassEnabled = true; cfg.bassGainDb = 6.0f;
        cfg.eqEnabled = true; cfg.eqGains[2] = 4.0f; cfg.eqGains[8] = -2.0f; cfg.eqGains[13] = 3.5f;
        cfg.peqEnabled = true; cfg.peqPreampDb = -2.5f;
        cfg.peqBands[0] = {true, 1, 105.0f, 3.0f, 0.71f};
        cfg.peqBands[1] = {true, 0, 1000.0f, -3.5f, 1.4f};
        cfg.peqBands[2] = {true, 2, 10000.0f, 2.0f, 0.71f};
        cfg.tubeEnabled = true; cfg.tubeDriveDb = 4.5f;
        cfg.pan8DEnabled = true; cfg.pan8DPattern = 0; cfg.pan8DSpeedHz = 0.35f; cfg.pan8DDepth = 80.0f;
        cfg.headTrackEnabled = true;
        SetHeadTrackPose(25.0f, 10.0f);
        auto irs = ListIrFiles();
        if (!irs.empty()) {
            cfg.convolverEnabled = true;
            std::snprintf(cfg.convolverFile, sizeof(cfg.convolverFile), "%s", irs[0].c_str());
            cfg.convolverMix = 65.0f;
            std::printf("Testing with HRIR file: %s (total IRs: %zu)\n", cfg.convolverFile, irs.size());
        }
        cfg.stemsEnabled = true; cfg.stemVocals = 110.0f; cfg.stemDrums = 105.0f; cfg.stemBass = 115.0f; cfg.stemOther = 95.0f;
        cfg.pitchEnabled = true; cfg.pitchSemitones = -0.31767f; // 432 Hz
        cfg.deesserEnabled = true; cfg.deesserAmount = 50.0f;
        cfg.subsonicHz = 30.0f;
        cfg.subBassEnabled = true; cfg.subBassLevel = 40.0f;
        cfg.exciterEnabled = true; cfg.exciterDrive = 45.0f;
        cfg.lofiEnabled = true; cfg.vintageMode = 2; cfg.lofiWowFlutter = 25.0f; cfg.lofiCrackle = 20.0f; cfg.lofiWarmth = 35.0f;
        cfg.multibandEnabled = true; cfg.multibandDrive = 50.0f;
        cfg.nightModeEnabled = true; cfg.nightModeAmount = 40.0f;
        cfg.smartGainEnabled = true; cfg.smartGainTargetLufs = -14.0f;
        cfg.limiterCeilingDb = -0.5f;
        cfg.binauralEnabled = true; cfg.binauralCarrierHz = 200.0f; cfg.binauralBeatHz = 10.0f; cfg.binauralLevel = 20.0f;
        cfg.metronomeEnabled = true; cfg.metronomeBpm = 128.0f; cfg.metronomeLevel = 25.0f;
        cfg.generation = 2;

        std::vector<float> block(480 * 2);
        for (int b = 0; b < 400; ++b) {
            for (int i = 0; i < 480; ++i) {
                float t = static_cast<float>(b * 480 + i) / 48000.0f;
                block[2 * i]     = 0.7f * std::sin(2.0f * 3.14159265f * 110.0f * t) + 0.25f * std::sin(2.0f * 3.14159265f * 1000.0f * t);
                block[2 * i + 1] = 0.7f * std::sin(2.0f * 3.14159265f * 110.0f * t) + 0.25f * std::sin(2.0f * 3.14159265f * 2500.0f * t);
            }
            if (b == 5) {
                // Inject NaN on R channel to verify NaN sanitation never poisons IIR states.
                block[1] = std::numeric_limits<float>::quiet_NaN();
            }
            chain.ProcessInterleaved(block.data(), 480, 2, cfg, false);
            for (float v : block) {
                if (!std::isfinite(v) || std::fabs(v) > 1.01f) {
                    std::fprintf(stderr, "FAIL: full chain non-finite/clipped (%f) at block %d\n", v, b);
                    return 1;
                }
            }
        }
        SetHeadTrackPose(0.0f, 0.0f);

        SpectrumSnapshot sp = ComputeLiveSpectrum();
        float maxBand = 0.0f;
        for (float b : sp.bands) maxBand = (b > maxBand) ? b : maxBand;
        std::printf("Live FFT/Audiophile check: rms=%.3f peak=%.3f lufs=%.1f int=%.1f dr=%.1f phase=%.2f maxBand=%.3f\n",
                    sp.rms, sp.peak, sp.lufs, sp.lufsIntegrated, sp.dynamicRangeDb, sp.phaseCorr, maxBand);
        if (!(sp.rms > 0.05f && maxBand > 0.2f && sp.vuL > 0.2f && sp.lufs > -50.0f && std::isfinite(sp.phaseCorr))) {
            std::fprintf(stderr, "FAIL: FFT/VU/LUFS telemetry check failed\n");
            return 1;
        }
    }

    // 3. A1/N3: 10-band Parametric EQ attenuation check (-15 dB notch @ 1000 Hz)
    {
        TaurusDspChain chain;
        chain.Configure(48000.0);
        TaurusAudioConfig cfg;
        cfg.masterEnabled = true; cfg.reverbEnabled = false; cfg.smoothFadeEnabled = false;
        cfg.peqEnabled = true; cfg.peqPreampDb = 0.0f;
        cfg.peqBands[0] = {true, 0, 1000.0f, -15.0f, 2.0f};
        cfg.generation = 10;
        std::vector<float> tone1k(4800 * 2);
        for (int i = 0; i < 4800; ++i) {
            float s = 0.5f * std::sin(2.0f * 3.14159265f * 1000.0f * static_cast<float>(i) / 48000.0f);
            tone1k[2 * i] = tone1k[2 * i + 1] = s;
        }
        double inE = 0.0, outE = 0.0;
        for (size_t i = 2000; i < tone1k.size(); ++i) inE += tone1k[i] * tone1k[i];
        chain.ProcessInterleaved(tone1k.data(), 4800, 2, cfg, false);
        for (size_t i = 2000; i < tone1k.size(); ++i) outE += tone1k[i] * tone1k[i];
        double attenDb = 10.0 * std::log10((outE + 1e-12) / (inE + 1e-12));
        std::printf("A1/N3 10-band PEQ 1kHz notch check: %.2f dB (target ~ -15 dB)\n", attenDb);
        if (attenDb > -12.0 || attenDb < -18.0) {
            std::fprintf(stderr, "FAIL: PEQ notch attenuation out of range (%.2f dB)\n", attenDb);
            return 1;
        }
    }

    // 4. Verify STFT Karaoke (0%) suppresses centered vocals AND Isolation (200%) suppresses stereo backing music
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
        if (!(eVoc < eBack * 0.04 && eBack > 450.0)) {
            std::fprintf(stderr, "FAIL: STFT Karaoke vocal suppression insufficient\n");
            return 1;
        }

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
        if (!(eBack < eVoc * 0.06 && eVoc > 450.0)) {
            std::fprintf(stderr, "FAIL: STFT Vocal Isolation leaked too much backing music\n");
            return 1;
        }
    }

    // 5. A9: Side-Only audition suppresses mono center and preserves stereo side
    {
        TaurusDspChain chain;
        chain.Configure(48000.0);
        TaurusAudioConfig cfg;
        cfg.masterEnabled = true; cfg.reverbEnabled = false; cfg.smoothFadeEnabled = false;
        cfg.sideOnlyMode = true; cfg.generation = 11;
        std::vector<float> monoBuf(2048 * 2);
        std::vector<float> sideBuf(2048 * 2);
        for (int i = 0; i < 2048; ++i) {
            float s = 0.5f * std::sin(2.0f * 3.14159265f * 500.0f * static_cast<float>(i) / 48000.0f);
            monoBuf[2 * i] = monoBuf[2 * i + 1] = s;
            sideBuf[2 * i] = s; sideBuf[2 * i + 1] = -s;
        }
        chain.ProcessInterleaved(monoBuf.data(), 2048, 2, cfg, false);
        chain.ProcessInterleaved(sideBuf.data(), 2048, 2, cfg, false);
        double eMono = 0.0, eSide = 0.0;
        for (size_t i = 512; i < monoBuf.size(); ++i) { eMono += monoBuf[i] * monoBuf[i]; eSide += sideBuf[i] * sideBuf[i]; }
        std::printf("A9 Side-Only check: mono=%.5f vs side=%.2f\n", eMono, eSide);
        if (!(eMono < 1e-4 && eSide > 200.0)) {
            std::fprintf(stderr, "FAIL: Side-Only audition failed\n");
            return 1;
        }
    }

    // 6. A10 + J4 + Native Ambient: verify audible signal on silent input
    {
        TaurusDspChain chain;
        chain.Configure(48000.0);
        TaurusAudioConfig cfg;
        cfg.masterEnabled = true; cfg.reverbEnabled = false;
        cfg.ambientEnabled = true; cfg.ambientMaster = 0.7f;
        cfg.ambientRain = 0.8f; cfg.ambientFire = 0.4f; cfg.ambientOcean = 0.5f;
        cfg.binauralEnabled = true; cfg.binauralCarrierHz = 200.0f; cfg.binauralBeatHz = 10.0f; cfg.binauralLevel = 50.0f;
        cfg.metronomeEnabled = true; cfg.metronomeBpm = 120.0f; cfg.metronomeLevel = 60.0f;
        cfg.generation = 12;
        std::vector<float> buf(4800 * 2, 0.0f);
        bool alive = chain.ProcessInterleaved(buf.data(), 4800, 2, cfg, true);
        double sumSq = 0.0;
        for (float v : buf) sumSq += static_cast<double>(v) * v;
        double rms = std::sqrt(sumSq / buf.size());
        std::printf("Ambient + Binaural + Metronome silent-input check: alive=%d rms=%.4f\n", alive ? 1 : 0, rms);
        if (!alive || rms < 0.03) {
            std::fprintf(stderr, "FAIL: Ambient/Binaural/Metronome did not generate audible audio\n");
            return 1;
        }
    }

    // 7. J3: 12-bin Chromagram detection check on pure A4 (440 Hz -> pitch class 9 = A)
    {
        std::vector<float> a4(4096 * 2);
        for (int i = 0; i < 4096; ++i) {
            float s = 0.6f * std::sin(2.0f * 3.14159265f * 440.0f * static_cast<float>(i) / 48000.0f);
            a4[2 * i] = a4[2 * i + 1] = s;
        }
        PublishSpectrumSamples(a4.data(), 4096, 2, 48000);
        SpectrumSnapshot sp = ComputeLiveSpectrum();
        int bestPc = 0;
        for (int pc = 1; pc < 12; ++pc) {
            if (sp.chroma[pc] > sp.chroma[bestPc]) bestPc = pc;
        }
        std::printf("J3 Chromagram A440 check: dominant pitch class=%d (expected 9=A), phaseCorr=%.2f\n", bestPc, sp.phaseCorr);
        if (bestPc != 9 || sp.phaseCorr < 0.9f) {
            std::fprintf(stderr, "FAIL: Chromagram A440 or phase correlation check failed\n");
            return 1;
        }
    }

    // 8. Regression: leftover losslessSpeed != 1.0 with pitchEnabled == false must NOT engage WSOLA pitch shifting
    {
        TaurusDspChain chainTest, chainRef;
        chainTest.Configure(44100.0);
        chainRef.Configure(44100.0);
        SetLosslessPlayingForDsp(true);
        TaurusAudioConfig cfgTest, cfgRef;
        cfgTest.masterEnabled = true; cfgTest.reverbEnabled = false; cfgTest.smoothFadeEnabled = false;
        cfgTest.pitchEnabled = false; cfgTest.pitchSemitones = 3.0f;
        cfgTest.losslessSpeed = 1.22f; cfgTest.timeStretchPreservePitch = true;
        cfgTest.generation = 13;
        cfgRef = cfgTest;
        cfgRef.pitchSemitones = 0.0f; cfgRef.losslessSpeed = 1.0f; cfgRef.timeStretchPreservePitch = false;
        std::vector<float> buf(2048 * 2), ref(2048 * 2);
        for (int i = 0; i < 2048; ++i) {
            float s = 0.4f * std::sin(2.0f * 3.14159265f * 440.0f * static_cast<float>(i) / 44100.0f);
            buf[2 * i] = buf[2 * i + 1] = s;
            ref[2 * i] = ref[2 * i + 1] = s;
        }
        chainTest.ProcessInterleaved(buf.data(), 2048, 2, cfgTest, false);
        chainRef.ProcessInterleaved(ref.data(), 2048, 2, cfgRef, false);
        SetLosslessPlayingForDsp(false);
        float maxDiff = 0.0f;
        for (size_t i = 0; i < buf.size(); ++i) maxDiff = std::max(maxDiff, std::fabs(buf[i] - ref[i]));
        std::printf("Pitch-disabled losslessSpeed bypass check: maxDiff=%.6f (expected 0.0)\n", maxDiff);
        if (maxDiff > 1e-6f) {
            std::fprintf(stderr, "FAIL: pitchEnabled=false altered audio when losslessSpeed=1.22\n");
            return 1;
        }
    }

    std::printf("ALL TAURUS SUITE v4.0 DSP TESTS PASSED\n");
    return 0;
}
