import math, os, random, struct, wave

def write_stereo_wav(path, sr, left, right):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    peak = max(max(abs(x) for x in left), max(abs(x) for x in right), 1e-6)
    scale = 0.88 / peak
    with wave.open(path, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(sr)
        frames = bytearray()
        for l, r in zip(left, right):
            il = max(-32767, min(32767, int(round(l * scale * 32767))))
            ir = max(-32767, min(32767, int(round(r * scale * 32767))))
            frames += struct.pack('<hh', il, ir)
        w.writeframes(bytes(frames))

def make_ir(sr, dur_s, rt60_lo, rt60_hi, early_taps, seed, tail_gain=0.11, hf_start=14000.0):
    rng = random.Random(seed)
    n = int(sr * dur_s)
    l = [0.0] * n
    r = [0.0] * n
    l[0] = 1.0
    r[0] = 1.0
    itd = int(sr * 0.00028)
    l[itd] += 0.14
    r[itd] += 0.14
    for delay_ms, gl, gr in early_taps:
        idx = int(sr * delay_ms * 0.001)
        if 0 < idx < n:
            l[idx] += gl
            r[idx] += gr
    lp_l = lp_r = 0.0
    for i in range(int(sr * 0.008), n):
        t = i / sr
        env = math.pow(10.0, -3.0 * t / rt60_lo)
        cutoff = max(1000.0, hf_start * math.pow(10.0, -1.5 * t / rt60_hi))
        a = 1.0 - math.exp(-2.0 * math.pi * cutoff / sr)
        nl = rng.gauss(0.0, 1.0)
        nr = rng.gauss(0.0, 1.0)
        lp_l += a * (nl - lp_l)
        lp_r += a * (nr - lp_r)
        l[i] += lp_l * env * tail_gain
        r[i] += lp_r * env * tail_gain
    return l, r

out_dir = os.path.join(os.environ['APPDATA'], 'TaurusReverb', 'ir')
sr = 48000

presets = [
    ('Spatial-Stage-Binaural.wav', 0.42, 0.35, 0.22, [
        (4.2, 0.24, 0.14), (7.8, 0.12, 0.22), (12.1, -0.16, 0.11),
        (17.5, 0.11, -0.15), (23.4, 0.09, 0.08), (31.0, -0.07, 0.07)
    ], 101, 0.11, 14000.0),
    ('Studio-Nearfield-Monitors.wav', 0.24, 0.18, 0.12, [
        (1.8, 0.28, 0.18), (3.6, 0.15, 0.25), (6.5, -0.14, 0.10),
        (10.2, 0.09, -0.12), (14.8, 0.06, 0.05)
    ], 202, 0.08, 15000.0),
    ('Warm-Concert-Hall.wav', 0.65, 0.95, 0.55, [
        (11.0, 0.22, 0.12), (16.4, 0.13, 0.21), (24.5, -0.17, 0.14),
        (33.2, 0.14, -0.16), (45.0, 0.11, 0.10), (58.3, -0.09, 0.09)
    ], 303, 0.13, 12500.0),
    ('Acoustic-Mastering-Room.wav', 0.30, 0.24, 0.18, [
        (2.4, 0.20, 0.15), (5.1, 0.14, 0.18), (8.9, -0.11, 0.09),
        (13.6, 0.08, -0.09), (19.2, 0.05, 0.05)
    ], 404, 0.07, 16000.0),
    ('Car-Cabin-Acoustics.wav', 0.22, 0.16, 0.09, [
        (1.1, 0.34, 0.22), (2.3, -0.24, 0.28), (4.0, 0.18, -0.16),
        (6.2, -0.12, 0.11), (9.4, 0.09, 0.08)
    ], 505, 0.14, 7500.0),
    ('Night-Club-PA.wav', 0.58, 0.72, 0.36, [
        (7.5, 0.26, 0.19), (13.2, 0.18, 0.24), (21.0, -0.19, 0.16),
        (29.8, 0.15, -0.15), (41.5, 0.11, 0.12)
    ], 606, 0.15, 9500.0),
    ('Arena-Stadium.wav', 0.85, 1.45, 0.70, [
        (18.0, 0.25, 0.15), (27.5, 0.16, 0.24), (39.0, -0.18, 0.17),
        (54.0, 0.15, -0.17), (72.0, 0.12, 0.12), (96.0, -0.10, 0.10)
    ], 707, 0.16, 10500.0),
]

for name, dur, rlo, rhi, taps, seed, tg, hfs in presets:
    l, r = make_ir(sr, dur, rlo, rhi, taps, seed, tg, hfs)
    write_stereo_wav(os.path.join(out_dir, name), sr, l, r)

print(f'Generated {len(presets)} HRIR .wav files in {out_dir}')
