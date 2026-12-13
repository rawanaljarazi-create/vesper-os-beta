#!/usr/bin/env python3
"""Synthesize Comet UI sounds and menu music (original, no samples).

Modern, polished console style: warm detuned pads, FM electric piano and bells,
soft bass, light percussion, chorus and convolution reverb, smooth envelopes.
Nothing square-wave or chiptune. Loops are rendered with their reverb tail wrapped
to the start so they repeat seamlessly.

  python3 scripts/gen-console-audio.py OUTDIR   (needs numpy, scipy, ffmpeg)
"""
import os, subprocess, sys
import numpy as np
from scipy import signal

SR = 48000
RNG = np.random.default_rng(5150)
A4 = 440.0
NOTE = {n: i for i, n in enumerate("C C# D D# E F F# G G# A A# B".split())}


def hz(name):
    # "D#4" -> frequency
    p, o = name[:-1], int(name[-1])
    return A4 * 2 ** ((NOTE[p] + 12 * (o + 1) - 69) / 12)


def t_arr(dur):
    return np.arange(int(dur * SR)) / SR


def env_adsr(n, a, d, s, r, hold=None):
    a, d, r = int(a * SR), int(d * SR), int(r * SR)
    hold = n - a - d - r if hold is None else int(hold * SR)
    hold = max(hold, 0)
    seg = [0.5 - 0.5 * np.cos(np.linspace(0, np.pi, max(a, 1))),          # smooth attack
           s + (1 - s) * np.exp(-np.linspace(0, 5, max(d, 1))),
           np.full(hold, s),
           s * np.exp(-np.linspace(0, 6, max(r, 1)))]
    e = np.concatenate(seg)
    return np.pad(e, (0, max(0, n - len(e))))[:n]


def polyblep_saw(f, dur, phase0=0.0):
    n = int(dur * SR)
    dt = f / SR
    ph = (phase0 + dt * np.arange(n)) % 1.0
    y = 2 * ph - 1
    m = ph < dt
    x = ph[m] / dt
    y[m] -= x + x - x * x - 1
    m = ph > 1 - dt
    x = (ph[m] - 1) / dt
    y[m] -= x * x + x + x + 1
    return y


def lp(x, fc, order=2):
    sos = signal.butter(order, min(fc, SR * 0.45), "low", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=-1)


def hp(x, fc, order=2):
    sos = signal.butter(order, fc, "high", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=-1)


def bp(x, lo, hi, order=2):
    sos = signal.butter(order, [lo, hi], "band", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=-1)


def sweep_filter(x, f0, f1, q=2.0, kind="band"):
    """Time-varying state-variable filter (Chamberlin), for whooshes."""
    n = len(x)
    fc = np.geomspace(f0, f1, n)
    F = 2 * np.sin(np.pi * np.minimum(fc, SR / 6) / SR)
    damp = 1.0 / q
    low = band = 0.0
    out = np.empty(n)
    for i in range(n):
        high = x[i] - low - damp * band
        band += F[i] * high
        low += F[i] * band
        out[i] = band if kind == "band" else low
    return out


def pan(x, p):
    # p in [-1, 1], constant power
    a = (p + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)])


def reverb_ir(rt60=2.2, pre=0.02, bright=6000, seed=1):
    r = np.random.default_rng(seed)
    n = int((rt60 * 1.1 + pre) * SR)
    t = np.arange(n) / SR
    chans = []
    for c in range(2):
        noise = r.standard_normal(n)
        hi = lp(noise, bright) * np.exp(-6.9 * t / (rt60 * 0.55))     # highs die faster
        lo = lp(noise, 900) * np.exp(-6.9 * t / rt60)
        ir = 0.6 * hi + 0.8 * lo
        ir[: int(pre * SR)] = 0
        ir *= 0.5 - 0.5 * np.cos(np.clip((t - pre) / 0.03, 0, 1) * np.pi)  # soft onset
        chans.append(ir / np.sqrt(np.sum(ir ** 2)))
    return np.stack(chans)


def reverb(x, wet=0.3, rt60=2.2, pre=0.02, bright=6000):
    ir = reverb_ir(rt60, pre, bright)
    if x.ndim == 1:
        x = np.stack([x, x])
    tail = ir.shape[1]
    y = np.stack([signal.fftconvolve(x[c], ir[c]) for c in range(2)])
    dry = np.pad(x, ((0, 0), (0, tail - 1)))
    return (1 - wet) * dry + wet * y * 0.7


def chorus(x, depth=0.004, base=0.018, rates=(0.31, 0.47), mix=0.45):
    if x.ndim == 1:
        x = np.stack([x, x])
    n = x.shape[1]
    t = np.arange(n) / SR
    out = x.copy()
    for c in range(2):
        for k, rate in enumerate(rates):
            d = (base + depth * np.sin(2 * np.pi * rate * t + c * np.pi / 2 + k)) * SR
            idx = np.arange(n) - d
            i0 = np.floor(idx).astype(int)
            fr = idx - i0
            i0 = np.clip(i0, 0, n - 2)
            v = x[c][i0] * (1 - fr) + x[c][i0 + 1] * fr
            out[c] += mix * v / len(rates)
    return out / (1 + mix * 0.5)


# ---------------------------------------------------------------- instruments
def pad_note(f, dur, bright=1400, voices=5, detune=9.0, attack=1.2, release=1.8):
    tot = dur + release
    y = np.zeros(int(tot * SR))
    for v in range(voices):
        cents = (v - (voices - 1) / 2) * detune / max(1, (voices - 1) / 2)
        y += polyblep_saw(f * 2 ** (cents / 1200), tot, RNG.random())
    y /= voices
    y = lp(y, bright, 4) + 0.35 * np.sin(2 * np.pi * f * t_arr(tot))
    return y * env_adsr(len(y), attack, 0.6, 0.8, release, hold=dur - attack - 0.6)


def epiano(f, dur=1.8, vel=0.8, tine=0.08):
    """FM electric piano: 1:1 FM with a decaying index + a faint tine partial."""
    t = t_arr(dur)
    idx = 2.2 * vel * np.exp(-t * 3.0) + 0.35
    mod = np.sin(2 * np.pi * f * t)
    car = np.sin(2 * np.pi * f * t + idx * mod)
    tn = tine * vel * np.sin(2 * np.pi * f * 14.0 * t) * np.exp(-t * 28)
    amp = (1 - np.exp(-t / 0.004)) * np.exp(-t * (1.4 + f / 1200))
    trem = 1 + 0.06 * np.sin(2 * np.pi * 4.8 * t)
    y = (car + tn) * amp * trem * vel
    fade = np.minimum(1, (dur - t) / 0.08)
    return lp(y * fade, 7000)


def bell(f, dur=2.2, vel=0.7, ratio=3.5, index=2.2, decay=2.2):
    t = t_arr(dur)
    idx = index * np.exp(-t * 6) + 0.15
    y = np.sin(2 * np.pi * f * t + idx * np.sin(2 * np.pi * f * ratio * t))
    y += 0.25 * np.sin(2 * np.pi * f * 2.0 * t) * np.exp(-t * 4)
    amp = (1 - np.exp(-t / 0.002)) * np.exp(-t * decay)
    fade = np.minimum(1, (dur - t) / 0.05)
    return lp(y * amp * fade * vel, 9000)


def pluck(f, dur=0.6, vel=0.6, bright=2600):
    t = t_arr(dur)
    y = polyblep_saw(f, dur) * 0.6 + polyblep_saw(f * 1.005, dur) * 0.4
    cut = bright * np.exp(-t * 9) + 300
    # piecewise filter: approximate decaying cutoff with 3 bands crossfaded
    a, b = lp(y, cut[0], 2), lp(y, 500, 2)
    w = np.exp(-t * 9)
    y = a * w + b * (1 - w)
    return y * (1 - np.exp(-t / 0.003)) * np.exp(-t * 5) * vel


def bass(f, dur, vel=0.8):
    t = t_arr(dur + 0.15)
    y = np.sin(2 * np.pi * f * t) + 0.3 * np.sin(2 * np.pi * 2 * f * t) + 0.12 * np.sin(2 * np.pi * 3 * f * t)
    y = lp(y, 600)
    return y * env_adsr(len(y), 0.012, 0.25, 0.65, 0.15, hold=max(0.0, dur - 0.27)) * vel


def kick(vel=0.8):
    t = t_arr(0.45)
    f = 48 + 70 * np.exp(-t * 28)
    ph = 2 * np.pi * np.cumsum(f) / SR
    y = np.sin(ph) * np.exp(-t * 9)
    click = lp(RNG.standard_normal(len(t)), 2500) * np.exp(-t * 300) * 0.15
    return lp(y + click, 4000) * vel


def shaker(vel=0.25, dur=0.09):
    t = t_arr(dur)
    y = bp(RNG.standard_normal(len(t)), 5500, 13000)
    e = (1 - np.exp(-t / 0.006)) * np.exp(-t * 45)
    return y * e * vel


def snap(vel=0.3):
    t = t_arr(0.25)
    y = bp(RNG.standard_normal(len(t)), 1200, 4200) * np.exp(-t * 32)
    body = np.sin(2 * np.pi * 190 * t) * np.exp(-t * 40) * 0.5
    return (y + body) * vel


def add(buf, x, at, p=0.0, gain=1.0):
    s = int(at * SR)
    if x.ndim == 1:
        x = pan(x, p)
    e = min(buf.shape[1], s + x.shape[1])
    if s < buf.shape[1]:
        buf[:, s:e] += gain * x[:, : e - s]


def master(x, target_rms_db=-19.0):
    x = hp(x, 28)
    x = x + 1.2 * hp(x, 1600) - 0.25 * lp(x, 120)   # presence lift, tighter lows
    rms = np.sqrt(np.mean(x ** 2))
    x *= 10 ** (target_rms_db / 20) / max(rms, 1e-9)
    # gentle bus compression (soft knee) then soft clip
    envl = signal.sosfilt(signal.butter(1, 6, fs=SR, output="sos"), np.abs(x).max(axis=0))
    g = np.where(envl > 0.35, (0.35 + (envl - 0.35) * 0.5) / np.maximum(envl, 1e-9), 1.0)
    x *= g
    return np.tanh(x * 1.1) / np.tanh(1.1) * 0.95


def chord_notes(root, kind, octave=3):
    iv = {"maj9": [0, 4, 7, 11, 14], "m9": [0, 3, 7, 10, 14], "maj7": [0, 4, 7, 11], "m7": [0, 3, 7, 10],
          "69": [0, 4, 7, 9, 14], "add9": [0, 4, 7, 14], "7sus": [0, 5, 7, 10, 14], "m11": [0, 3, 7, 10, 17]}[kind]
    base = hz(root + str(octave))
    return [base * 2 ** (i / 12) for i in iv], base


def render_track(name, bpm, prog, scale, bars_per_chord=2, loops=2, drums="soft", lead="epiano", seed=0):
    rng = np.random.default_rng(seed)
    beat = 60 / bpm
    bar = 4 * beat
    nbars = len(prog) * bars_per_chord * loops
    L = nbars * bar
    tail = 3.5
    pads = np.zeros((2, int((L + tail) * SR)))
    keys = np.zeros_like(pads)
    lows = np.zeros_like(pads)
    perc = np.zeros_like(pads)
    mel = np.zeros_like(pads)
    motif = None
    for b in range(nbars):
        ci = (b // bars_per_chord) % len(prog)
        root, kind = prog[ci]
        notes, base = chord_notes(root, kind)
        t0 = b * bar
        section = b // (len(prog) * bars_per_chord)      # 0 = intro-ish, 1 = fuller
        if b % bars_per_chord == 0:
            dur = bar * bars_per_chord
            for k, f in enumerate(notes):
                add(pads, pad_note(f, dur, bright=1700 + 700 * section, attack=0.9, release=1.6), t0, p=(k / (len(notes) - 1) - 0.5) * 0.9, gain=0.16)
            add(lows, bass(base / 2, bar * 0.9), t0, gain=0.55)
        else:
            add(lows, bass(base / 2, beat * 1.4), t0, gain=0.5)
            add(lows, bass(base / 2 * (1.5 if kind != "m9" else 1.5), beat * 0.9), t0 + beat * 2.5, gain=0.4)
        # electric piano comping: off-beat chord stabs, humanized
        for k, pos in enumerate([0.0, 1.5, 2.5, 3.5] if drums != "none" else [0.0, 2.0]):
            jitter = rng.normal(0, 0.006)
            vel = 0.5 if k else 0.62
            for j, f in enumerate(notes[1:4]):
                add(keys, epiano(f * 2, 1.4, vel * 0.8), t0 + pos * beat + jitter + j * 0.008, p=-0.3 + 0.3 * j, gain=0.16)
        # light drums
        if drums != "none" and not (section == 0 and b < 2):
            for q in range(4):
                if q in (0, 2) or (drums == "bouncy" and q == 3 and b % 2):
                    add(perc, kick(0.7 if q == 0 else 0.55), t0 + q * beat, gain=0.4)
                if q in (1, 3):
                    add(perc, snap(0.28), t0 + q * beat + 0.004, p=0.1, gain=0.6)
            for e in range(8):
                sw = 0.035 if e % 2 else 0.0
                add(perc, shaker(0.22 if e % 2 else 0.14), t0 + e * beat / 2 + sw, p=0.35, gain=0.8)
        # lead melody: a 2-bar motif built from the scale, answered/varied each phrase
        if section >= 1 or b >= len(prog):
            if b % 2 == 0:
                if motif is None or rng.random() < 0.35:
                    rh = [0, 0.75, 1.5, 2.5, 3, 4.5, 5.5, 6]
                    motif = [(p, int(rng.integers(0, len(scale)))) for p in rh if rng.random() < 0.8]
                for pos, deg in motif:
                    f = hz(scale[(deg + ci) % len(scale)]) * (2 if lead != 'epiano' else 1)
                    v = 0.55 + 0.15 * rng.random()
                    if lead == "bell":
                        add(mel, bell(f, 1.6, v), t0 + pos * beat, p=0.2, gain=0.13)
                    elif lead == "pluck":
                        add(mel, pluck(f, 0.5, v), t0 + pos * beat, p=0.15, gain=0.12)
                    else:
                        add(mel, epiano(f, 1.6, v, tine=0.12), t0 + pos * beat, p=0.15, gain=0.2)
    keys = chorus(keys, mix=0.5)
    pads = chorus(pads, depth=0.006, base=0.022, mix=0.6)
    mix = 0.9 * pads + 1.15 * keys + 0.42 * lows + 0.6 * perc + 1.35 * chorus(mel, mix=0.3)
    wet = reverb(0.55 * pads + 0.7 * keys + 0.9 * mel + 0.25 * perc, wet=1.0, rt60=2.6, pre=0.025)
    mix = np.pad(mix, ((0, 0), (0, wet.shape[1] - mix.shape[1])))
    mix = mix + 0.45 * wet
    # seamless loop: wrap everything past L back onto the start
    n = int(L * SR)
    out = mix[:, :n].copy()
    rest = mix[:, n:]
    while rest.shape[1]:
        k = min(n, rest.shape[1])
        out[:, :k] += rest[:, :k]
        rest = rest[:, k:]
    return master(out)


def sfx_move():
    t = t_arr(0.12)
    tick = np.sin(2 * np.pi * 1320 * t + 0.6 * np.sin(2 * np.pi * 2640 * t) * np.exp(-t * 80)) * np.exp(-t * 70)
    thump = np.sin(2 * np.pi * 420 * t) * np.exp(-t * 60) * 0.5
    air = bp(RNG.standard_normal(len(t)), 2500, 9000) * np.exp(-t * 160) * 0.18
    y = lp(tick * 0.5 + thump + air, 6000) * (1 - np.exp(-t / 0.0015))
    return reverb(pan(y, 0), wet=0.18, rt60=0.5, pre=0.008)


def sfx_select():
    a = bell(hz("A5"), 0.9, 0.55, ratio=2.0, index=1.2, decay=4.5)
    b = bell(hz("E6"), 0.9, 0.5, ratio=2.0, index=1.0, decay=4.0)
    y = np.zeros((2, int(1.0 * SR)))
    add(y, a, 0.0, p=-0.15)
    add(y, b, 0.065, p=0.15)
    add(y, epiano(hz("A4"), 0.8, 0.45), 0.0, gain=0.5)
    return reverb(y, wet=0.3, rt60=1.2)


def sfx_back():
    t = t_arr(0.32)
    n = RNG.standard_normal(len(t))
    w = sweep_filter(n, 3200, 700, q=1.6) * np.sin(np.pi * np.clip(t / 0.32, 0, 1)) ** 1.5
    tone = epiano(hz("E5"), 0.32, 0.4) * 0.5 + epiano(hz("B4"), 0.32, 0.35)[: len(t)] * 0.0
    y = 0.35 * w + np.pad(tone, (0, len(t) - len(tone)))
    y2 = np.zeros((2, len(t)))
    add(y2, 0.35 * w, 0, p=0.2)
    add(y2, epiano(hz("D5"), 0.3, 0.38), 0.05, p=-0.1, gain=0.7)
    return reverb(y2, wet=0.22, rt60=0.8)


def sfx_launch():
    dur = 2.0
    t = t_arr(dur)
    n = RNG.standard_normal(len(t))
    w = sweep_filter(n, 250, 6500, q=1.4) * (np.clip(t / 0.9, 0, 1) ** 2) * np.exp(-np.clip(t - 0.9, 0, None) * 5) * np.minimum(1, (dur - t) / 0.6)
    y = np.zeros((2, len(t) + SR))
    add(y, chorus(0.4 * w), 0)
    notes, _ = chord_notes("D", "maj9", 4)
    for k, f in enumerate(notes):
        add(y, pad_note(f, 0.9, bright=2400, attack=0.6, release=0.9), 0.35, p=(k - 2) * 0.3, gain=0.09)
    for k, nm in enumerate(["D6", "F#6", "A6", "E7"]):
        add(y, bell(hz(nm), 1.4, 0.4, ratio=2.0, index=0.9, decay=3), 0.85 + k * 0.06, p=-0.4 + 0.27 * k, gain=0.45)
    return reverb(y, wet=0.35, rt60=1.8)


def sfx_notify():
    y = np.zeros((2, int(1.4 * SR)))
    for k, nm in enumerate(["D6", "F#6", "A6"]):
        add(y, bell(hz(nm), 1.2, 0.5, ratio=2.0, index=1.1, decay=3.2), k * 0.09, p=-0.3 + 0.3 * k)
    add(y, epiano(hz("D5"), 1.0, 0.4), 0.0, gain=0.6)
    return reverb(y, wet=0.3, rt60=1.4)


def sfx_tab():
    t = t_arr(0.18)
    n = RNG.standard_normal(len(t))
    w = sweep_filter(n, 900, 3800, q=2.0) * np.sin(np.pi * t / 0.18) ** 2
    y = np.zeros((2, len(t)))
    add(y, 0.3 * w, 0, p=0.25)
    add(y, bell(hz("B5"), 0.18, 0.25, ratio=2.0, index=0.6, decay=12), 0.02, p=-0.1)
    return reverb(y, wet=0.18, rt60=0.6)


def write(path, x, quality=5):
    x = np.asarray(x)
    if x.ndim == 1:
        x = np.stack([x, x])
    peak = np.max(np.abs(x))
    if peak > 0.98:
        x = x * 0.98 / peak
    raw = (x.T * 32767).astype("<i2").tobytes()
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "2", "-i", "-",
                    "-c:a", "libvorbis", "-q:a", str(quality), path], input=raw, check=True)


def fade_sfx(x, peak=0.5):
    n = x.shape[1]
    f = np.ones(n)
    k = int(0.03 * SR)
    f[-k:] = np.linspace(1, 0, k) ** 2
    x = x * f
    return x * peak / max(np.max(np.abs(x)), 1e-9)


def main(out):
    os.makedirs(os.path.join(out, "sounds"), exist_ok=True)
    os.makedirs(os.path.join(out, "music"), exist_ok=True)
    for name, fn, pk in [("move", sfx_move, 0.32), ("tab", sfx_tab, 0.35), ("select", sfx_select, 0.45),
                         ("back", sfx_back, 0.4), ("launch", sfx_launch, 0.55), ("notify", sfx_notify, 0.45)]:
        write(os.path.join(out, "sounds", name + ".ogg"), fade_sfx(fn(), pk), 6)
        print("sfx", name)
    D = ["D4", "E4", "F#4", "A4", "B4", "D5", "E5", "F#5"]
    F = ["F4", "G4", "A4", "C5", "D5", "F5", "G5", "A5"]
    Eb = ["Eb4" if False else "D#4", "F4", "G4", "A#4", "C5", "D#5", "F5", "G5"]
    tracks = [
        ("lobby", 100, [("D", "maj9"), ("B", "m9"), ("G", "maj9"), ("A", "69")], D, "soft", "epiano", 1),
        ("breeze", 86, [("F", "maj9"), ("A", "m7"), ("D", "m9"), ("A#", "maj9")], F, "soft", "bell", 2),
        ("bloom", 112, [("D#", "maj9"), ("C", "m9"), ("G#", "maj9"), ("A#", "7sus")], Eb, "bouncy", "pluck", 3),
    ]
    for name, bpm, prog, scale, dr, lead, seed in tracks:
        x = render_track(name, bpm, prog, scale, drums=dr, lead=lead, seed=seed)
        write(os.path.join(out, "music", name + ".ogg"), x, 4)
        print("music", name, round(x.shape[1] / SR, 1), "s")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "overlay/usr/share/vesper-console")
