#!/usr/bin/env python3
"""Pawprentice's app sounds, made in code (numpy and scipy), then encoded with ffmpeg to mono AAC (.m4a) at 48 kHz.

Nothing is recorded, sampled, downloaded or licensed: every sound is synthesised here, so there is no licensing
question. The musical sounds (results, badges, the certificate's fanfare) use the instruments and the D major theme of
the brand music (trial-run-business/media/marketing-2026-12/scripts/music.py, ours; the parts used are copied in
below): a plucked, ukulele-like string (Karplus-Strong) and a soft electric piano (two-operator FM). The puppy and
kitten noises are stylised and cute rather than realistic: a voice (a band-limited pulse with a pitch line) through
vowel formants, plus shaped noise.

The same seed always gives the same samples (reproducible); the .m4a bytes can differ slightly between ffmpeg builds.

    python3 scripts/sounds/make-sounds.py            render every sound, analyse it, write www/sounds/*.m4a and
                                                     www/sounds/manifest.json, print the analysis table
    python3 scripts/sounds/make-sounds.py --wav DIR  also keep the 48 kHz WAV renders in DIR (to listen to)
    python3 scripts/sounds/make-sounds.py --only bark,meow   render just these (the manifest is still written whole
                                                     from the files on disk)

Every render is checked: peak (and an oversampled true-peak estimate) under the ceiling, loudness matched to its
category (an ITU-R BS.1770-style K-weighted loudness), no click at the start or end (short raised-cosine fades, ends at
exact silence), no DC offset, and loops seamless (the last samples run into the first). The encoded file is decoded
again and checked for peak and size against the app's budget (www/js/app/features/sound/engine.js BUDGET).
Needs: python3 with numpy and scipy, and ffmpeg with its AAC encoder. See docs/sound.md.
"""
import argparse, json, os, subprocess, sys, tempfile, wave
import numpy as np
from scipy import signal

SR = 48000
SEED = 20261221
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'www', 'sounds')
BUDGET = {'perFile': 150 * 1024, 'total': 1024 * 1024}     # the same as BUDGET in features/sound/engine.js

# Loudness by category (LUFS, K-weighted, over the sound's active part) and the true-peak ceiling (dBFS).
# Taps sit well under everything; stingers and animal noises together; room sounds far below.
TARGET = {'tap': -31.0, 'ui': -25.0, 'stinger': -21.0, 'animal': -21.0, 'ambience': -33.0}
CEILING_DB = -3.0
BITRATE = {'tap': '48k', 'ui': '56k', 'stinger': '64k', 'animal': '64k', 'ambience': '48k'}

def rng(k):
    return np.random.default_rng(SEED + k)

def T(sec):
    return np.arange(int(round(sec * SR))) / SR

def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)

# ------------------------------------------------------------------ instruments from the brand music (music.py)
_pluck_cache = {}

def pluck(m, variant=0, t60=1.3, length=2.6):
    """Karplus-Strong plucked string at MIDI m (a ukulele-like nylon pluck). From music.py."""
    key = (m, variant, t60, length)
    if key in _pluck_cache:
        return _pluck_cache[key]
    f = hz(m)
    n = max(int(round(SR / f - 0.5)), 8)
    sr2 = f * (n + 0.5)
    total = int(length * sr2) + n + 2
    r = np.random.default_rng(SEED + 1000 * variant + m)
    exc = r.uniform(-1, 1, n)
    exc = np.convolve(exc, np.ones(4 if m < 70 else 6) / (4 if m < 70 else 6), mode='same')
    p = max(1, int(n * 0.22))
    exc = exc - 0.6 * np.roll(exc, p)
    exc -= exc.mean()
    exc /= np.abs(exc).max() + 1e-9
    y = np.zeros(total + 1)
    y[1:n + 1] = exc
    rho = 10 ** (-3 * n / (t60 * sr2))
    k = n + 1
    while k < total + 1:
        e = min(k + n, total + 1)
        y[k:e] = rho * 0.5 * (y[k - n:e - n] + y[k - n - 1:e - n - 1])
        k = e
    y = y[1:]
    t = np.arange(int(length * SR)) / SR
    out = np.interp(t * sr2, np.arange(len(y)), y)
    out[:int(0.003 * SR)] *= np.linspace(0, 1, int(0.003 * SR)) ** 2
    _pluck_cache[key] = out
    return out

def epiano(m, dur, vel=1.0, rel=0.25):
    """A soft electric piano note (two-operator FM with a gentle tine). From music.py."""
    t = np.arange(int((dur + rel) * SR)) / SR
    f = hz(m)
    index = 1.1 * np.exp(-t / 0.25) + 0.12
    car = np.sin(2 * np.pi * f * t + index * np.sin(2 * np.pi * f * t))
    tine = 0.06 * np.sin(2 * np.pi * f * 7.02 * t) * np.exp(-t / 0.03)
    env = np.minimum(t / 0.006, 1) * np.exp(-t / 1.0)
    off = np.clip((t - dur) / rel, 0, 1)
    env *= 0.5 * (1 + np.cos(np.pi * off))
    return vel * (car + tine) * env

def pad_tone(m, dur, r):
    """One pad voice: additive, soft harmonics, three detuned copies (mono here). From music.py."""
    t = np.arange(int(dur * SR)) / SR
    out = np.zeros(len(t))
    f0 = hz(m)
    for d in (-7, 0, 7):
        f = f0 * 2 ** (d / 1200)
        for k in range(1, 10):
            if f * k > 3500:
                break
            out += np.sin(2 * np.pi * f * k * t + r.uniform(0, 2 * np.pi)) / k ** 1.8
    return out / 3

def bass(m, dur, vel=1.0):
    """A round bass note. From music.py."""
    rel = 0.08
    t = np.arange(int((dur + rel) * SR)) / SR
    f = hz(m)
    w = np.sin(2 * np.pi * f * t) + 0.28 * np.sin(4 * np.pi * f * t) + 0.08 * np.sin(6 * np.pi * f * t)
    env = np.minimum(t / 0.008, 1) * (0.55 + 0.45 * np.exp(-t / 0.35))
    off = np.clip((t - dur) / rel, 0, 1)
    env *= 0.5 * (1 + np.cos(np.pi * off))
    return vel * w * env

def kick(vel=1.0):
    """A soft kick. From music.py."""
    t = np.arange(int(0.35 * SR)) / SR
    f = 46 + 70 * np.exp(-t / 0.028)
    ph = 2 * np.pi * np.cumsum(f) / SR
    env = np.minimum(t / 0.002, 1) * np.exp(-t / 0.14)
    return vel * np.sin(ph) * env

def bandnoise(r, n, lo, hi):
    """Gaussian noise with a log-normal band shape between lo and hi. From music.py (_bandnoise)."""
    x = r.normal(0, 1, n)
    X = np.fft.rfft(x)
    fr = np.fft.rfftfreq(n, 1 / SR)
    X *= np.exp(-0.5 * ((np.log(np.maximum(fr, 1)) - np.log(np.sqrt(lo * hi))) / (0.5 * np.log(hi / lo))) ** 2)
    y = np.fft.irfft(X, n)
    return y / (np.abs(y).max() + 1e-9)

def shaker(r, vel=1.0):
    n = int(0.12 * SR)
    t = np.arange(n) / SR
    env = np.minimum(t / 0.012, 1) * np.exp(-np.maximum(t - 0.012, 0) / 0.035)
    return vel * bandnoise(r, n, 5000, 11000) * env

# The theme (music.py): chord voicings and the cadence that ends every piece.
CHORDS = {
    'D':  ([62, 66, 69, 74], 38, [50, 54, 57, 62]),
    'G':  ([62, 67, 71, 74], 43, [47, 50, 55, 59]),
    'A':  ([64, 69, 73, 76], 45, [49, 52, 57, 61]),
    'Bm': ([62, 66, 71, 74], 35, [47, 50, 54, 59]),
    'Gadd9': ([62, 67, 69, 74], 43, [47, 50, 55, 57]),
}

# ------------------------------------------------------------------ a small mixing desk
class Mix:
    def __init__(self, seconds):
        self.x = np.zeros(int(round(seconds * SR)) + SR)
        self.n = int(round(seconds * SR))

    def add(self, sig, t, gain=1.0):
        i = int(round(t * SR))
        L = min(len(sig), len(self.x) - i)
        if L > 0:
            self.x[i:i + L] += gain * sig[:L]
        return self

    def out(self):
        return self.x[:self.n].copy()

def strum(mx, chord, t, vel=1.0, ring=1.6, down=True, gap=0.014, r=None):
    """A down (or up) strum of the chord's ukulele voicing, as in music.py."""
    r = r or rng(5)
    strings = CHORDS[chord][0] if down else CHORDS[chord][0][::-1]
    for j, m in enumerate(strings):
        s = pluck(m, variant=j % 3, t60=1.4, length=max(2.6, ring + 0.2)).copy()
        L = int(ring * SR)
        s = s[:L]
        f = min(int(0.04 * SR), L)
        s[L - f:] *= 0.5 * (1 + np.cos(np.linspace(0, np.pi, f)))
        mx.add(s, t + j * gap, 0.32 * vel * (0.88 + 0.12 * r.random()))

def note(mx, m, t, ring=1.2, vel=1.0, kind='pluck', variant=0):
    if kind == 'pluck':
        s = pluck(m, variant=variant, t60=1.2, length=max(2.6, ring + 0.2))[:int(ring * SR)].copy()
        f = min(int(0.05 * SR), len(s))
        s[-f:] *= 0.5 * (1 + np.cos(np.linspace(0, np.pi, f)))
        mx.add(s, t, 0.4 * vel)
    else:
        mx.add(epiano(m, ring, vel), t, 0.16)

def lowpass(x, f, order=2):
    sos = signal.butter(order, f, 'low', fs=SR, output='sos')
    return signal.sosfiltfilt(sos, x)

def highpass(x, f, order=2):
    sos = signal.butter(order, f, 'high', fs=SR, output='sos')
    return signal.sosfiltfilt(sos, x)

def bandpass(x, lo, hi, order=2):
    sos = signal.butter(order, [lo, hi], 'band', fs=SR, output='sos')
    return signal.sosfiltfilt(sos, x)

def room(x, rt60=0.45, wet=0.16, k=7):
    """A small, dark room (from music.py's reverb, shorter): adds a little air to the musical sounds."""
    r = rng(100 + k)
    n = int(rt60 * 1.4 * SR)
    t = np.arange(n) / SR
    ir = r.normal(0, 1, n) * np.exp(-6.9 * t / rt60)
    ir = lowpass(ir, 4000)
    pre = int(0.012 * SR)
    ir = np.concatenate([np.zeros(pre), ir[:n - pre]])
    ir /= np.sqrt((ir ** 2).sum())
    y = signal.fftconvolve(x, ir)[:len(x)]
    return x + wet * y

# ------------------------------------------------------------------ voices (puppy and kitten), stylised
def contour(points, sec):
    """A smooth line through (time 0..1, value) points over sec seconds (cubic, monotone between points)."""
    t = T(sec)
    xs = np.array([p[0] for p in points]) * sec
    ys = np.array([p[1] for p in points], dtype=float)
    from scipy.interpolate import PchipInterpolator
    return PchipInterpolator(xs, ys)(np.clip(t, xs[0], xs[-1]))

def voice(f0, amp, r, harmonics=24, tilt=1.6, jitter=0.0, shimmer=0.0, breath=0.0, rough=0.0):
    """A band-limited pulse (sum of harmonics, falling tilt dB per harmonic step) following the pitch line f0, with
    optional jitter (pitch wobble), shimmer, breath noise and roughness (sub-harmonic, for growls and barks)."""
    n = len(f0)
    if jitter:
        j = lowpass(r.normal(0, 1, n), 60) * jitter
        f0 = f0 * (1 + j / (np.abs(j).max() + 1e-9) * jitter)
    ph = 2 * np.pi * np.cumsum(f0) / SR
    y = np.zeros(n)
    for k in range(1, harmonics + 1):
        lim = np.clip((9000 - f0 * k) / 1500, 0, 1)     # no harmonics past 9 kHz: soft, nothing shrill
        if lim.max() <= 0:
            break
        y += lim * np.sin(k * ph) / k ** (tilt * 0.5)
    if rough:
        y *= 1 + rough * np.sin(ph / 2 + 0.3)
    if shimmer:
        y *= 1 + shimmer * lowpass(r.normal(0, 1, n), 40) / 0.05
    if breath:
        y += breath * bandpass(r.normal(0, 1, n), 1500, 6000) * 3
    return y * amp

def formants(x, fs_list, bw=None, gains=None):
    """Parallel formant resonators (band-pass): fs_list is a list of (formant frequency lines or constants)."""
    out = np.zeros_like(x)
    for i, F in enumerate(fs_list):
        g = 1.0 if gains is None else gains[i]
        B = (bw or [90, 120, 180, 250, 300])[i]
        if np.isscalar(F):
            b, a = signal.iirpeak(F, F / B, fs=SR)
            out += g * signal.lfilter(b, a, x)
        else:   # a moving formant: filter in short overlapping blocks
            blk, hop = 1024, 256
            win = np.hanning(blk)
            acc = np.zeros(len(x) + blk)
            norm = np.zeros(len(x) + blk)
            xp = np.concatenate([x, np.zeros(blk)])
            for s0 in range(0, len(x), hop):
                fc = float(F[min(s0 + blk // 2, len(F) - 1)])
                b, a = signal.iirpeak(fc, max(fc / B, 0.7), fs=SR)
                seg = signal.lfilter(b, a, xp[max(0, s0 - 512):s0 + blk])[-blk:]
                acc[s0:s0 + blk] += seg * win
                norm[s0:s0 + blk] += win
            out += g * (acc / np.maximum(norm, 1e-6))[:len(x)]
    return out

def env_ad(sec, att, rel, shape=1.0):
    t = T(sec)
    e = np.minimum(t / max(att, 1e-4), 1) * np.clip((sec - t) / max(rel, 1e-4), 0, 1) ** shape
    return e

# ------------------------------------------------------------------ the sounds
SOUNDS = {}

def sound(sid, cat, loop=None, variants=1):
    def deco(fn):
        SOUNDS[sid] = {'fn': fn, 'cat': cat, 'loop': loop, 'variants': variants}
        return fn
    return deco

# ---- interface: taps and moves (very soft)
@sound('tap', 'tap')
def s_tap(v=0):
    """A soft wooden tick: a short, damped pluck high on the neck, low-passed."""
    t = T(0.09)
    body = np.sin(2 * np.pi * 1180 * t) * np.exp(-t / 0.012) + 0.5 * np.sin(2 * np.pi * 590 * t) * np.exp(-t / 0.02)
    click = bandnoise(rng(1), len(t), 1500, 3500) * np.exp(-t / 0.002) * 0.25
    return lowpass(body + click, 4500)

@sound('tab', 'tap')
def s_tab(v=0):
    """Moving between tabs: two soft, rounded ticks a fifth apart (A then D)."""
    mx = Mix(0.2)
    for i, (f, at) in enumerate([(hz(81), 0.0), (hz(86), 0.045)]):
        t = T(0.12)
        s = (np.sin(2 * np.pi * f * t) + 0.25 * np.sin(4 * np.pi * f * t)) * np.exp(-t / 0.022) * np.minimum(t / 0.002, 1)
        mx.add(s, at, 0.8 if i == 0 else 0.6)
    return lowpass(mx.out(), 5000)

@sound('swipe', 'tap')
def s_swipe(v=0):
    """A card sliding over: a soft breath of air that rises a little."""
    sec = 0.2
    t = T(sec)
    n = rng(3).normal(0, 1, len(t))
    fc = 700 + 1300 * (t / sec)
    y = formants(n, [fc], bw=[500])
    e = np.sin(np.pi * np.clip(t / sec, 0, 1)) ** 1.5
    return lowpass(y * e, 4000)

# ---- interface: answers and messages
@sound('good', 'ui')
def s_good(v=0):
    """Right: two electric-piano notes going up (D to A), with a pluck under the second."""
    mx = Mix(0.6)
    note(mx, 74, 0.0, 0.16, kind='ep'); note(mx, 81, 0.085, 0.3, kind='ep')
    note(mx, 81, 0.085, 0.35, vel=0.35)
    return room(mx.out())

@sound('bad', 'ui')
def s_bad(v=0):
    """Not quite: a gentle step down (F sharp to D), soft and low, never a buzzer."""
    mx = Mix(0.6)
    note(mx, 66, 0.0, 0.16, vel=0.9, kind='ep'); note(mx, 62, 0.11, 0.28, vel=0.8, kind='ep')
    return room(lowpass(mx.out(), 2500))

@sound('toast', 'ui')
def s_toast(v=0):
    """A message: one soft bell-like note (F sharp) with its octave, like a gentle tap on a glass."""
    mx = Mix(0.7)
    note(mx, 78, 0.0, 0.35, kind='ep'); note(mx, 90, 0.004, 0.25, vel=0.3, kind='ep')
    return room(mx.out(), wet=0.2)

@sound('error', 'ui')
def s_error(v=0):
    """Something did not work: two low, muted notes, the same pitch, like a soft knock. Calm, not alarming."""
    mx = Mix(0.45)
    for at in (0.0, 0.13):
        t = T(0.25)
        f = hz(57)
        s = (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t)) * np.exp(-t / 0.07) * np.minimum(t / 0.004, 1)
        mx.add(s, at, 1.0 if at == 0 else 0.8)
    return lowpass(mx.out(), 1500)

@sound('event', 'ui')
def s_event(v=0):
    """Something needs you (a trial moment, a reminder): two soft chimes, A then D above, like a friendly doorbell."""
    mx = Mix(0.9)
    note(mx, 81, 0.0, 0.3, kind='ep'); note(mx, 74, 0.2, 0.45, kind='ep')
    note(mx, 81, 0.0, 0.3, vel=0.3); note(mx, 74, 0.2, 0.45, vel=0.3)
    return room(mx.out(), wet=0.2)

@sound('mark', 'ui')
def s_mark(v=0):
    """The trainer's clicker ("Yes!"): the press and release of a box clicker, two quick snaps, rounded off."""
    mx = Mix(0.12)
    for at, g, f in ((0.0, 1.0, 2600), (0.028, 0.75, 2200)):
        t = T(0.03)
        s = bandnoise(rng(9 + int(at * 1000)), len(t), f * 0.6, f * 1.4) * np.exp(-t / 0.0028)
        s += 0.6 * np.sin(2 * np.pi * f * 0.5 * t) * np.exp(-t / 0.004)
        mx.add(s * np.minimum(t / 0.0004, 1), at, g)
    return lowpass(mx.out(), 5500)

@sound('reward', 'ui')
def s_reward(v=0):
    """A treat: a little kibble pop and a sparkle (two plucks, high D and F sharp)."""
    mx = Mix(0.5)
    t = T(0.06)
    pop = np.sin(2 * np.pi * (380 + 900 * t / 0.06) * t) * np.exp(-t / 0.012)
    mx.add(pop, 0.0, 0.9)
    note(mx, 86, 0.05, 0.3, vel=0.5); note(mx, 90, 0.1, 0.3, vel=0.4)
    return room(mx.out())

# ---- stingers: short musical moments from the brand theme (D major)
@sound('pass', 'stinger')
def s_pass(v=0):
    """A result you can be pleased with: a D strum and the theme's opening notes on the piano."""
    mx = Mix(1.9)
    strum(mx, 'D', 0.0, ring=1.6)
    for at, m in ((0.0, 74), (0.12, 78), (0.24, 81)):
        note(mx, m, at, 0.9 if m == 81 else 0.18, kind='ep')
    mx.add(bass(38, 1.2, 0.8), 0.0, 0.16)
    return room(mx.out(), rt60=0.6, wet=0.2)

@sound('tryagain', 'stinger')
def s_tryagain(v=0):
    """Not passed yet: warm and encouraging, never sad. A soft G (add 9) strum and two piano notes going up."""
    mx = Mix(1.6)
    strum(mx, 'Gadd9', 0.0, vel=0.8, ring=1.3)
    note(mx, 71, 0.05, 0.2, vel=0.8, kind='ep'); note(mx, 74, 0.25, 0.8, vel=0.8, kind='ep')
    return room(lowpass(mx.out(), 5000), rt60=0.6, wet=0.2)

@sound('badge', 'stinger')
def s_badge(v=0):
    """A badge: a quick sparkle up the D major chord (plucked), topped by a high piano note."""
    mx = Mix(1.6)
    for i, m in enumerate([74, 78, 81, 86]):
        note(mx, m, i * 0.06, 0.8, vel=0.75 + 0.08 * i, variant=i)
    note(mx, 86, 0.18, 0.9, kind='ep'); note(mx, 93, 0.2, 0.5, vel=0.25, kind='ep')
    return room(mx.out(), rt60=0.7, wet=0.22)

@sound('level', 'stinger')
def s_level(v=0):
    """A skill goes up a level: three rising notes (A, D, F sharp), plucked and doubled on the piano."""
    mx = Mix(1.4)
    for i, m in enumerate([69, 74, 78]):
        note(mx, m, i * 0.11, 0.9 if i == 2 else 0.3, variant=i)
        note(mx, m + 12, i * 0.11, 0.8 if i == 2 else 0.14, vel=0.6, kind='ep')
    return room(mx.out(), rt60=0.6, wet=0.2)

@sound('stop', 'stinger')
def s_stop(v=0):
    """A stop on the Road done: the first bar of the brand theme (A, D, F sharp) over a D strum and bass."""
    mx = Mix(2.0)
    strum(mx, 'D', 0.0, ring=1.8)
    mx.add(bass(38, 1.4, 0.9), 0.0, 0.18)
    mx.add(kick(0.6), 0.0, 0.18)
    for at, ln, m in ((0.0, 0.15, 69), (0.15, 0.15, 74), (0.3, 1.1, 78)):
        note(mx, m, at, ln, kind='ep')
    return room(mx.out(), rt60=0.7, wet=0.22)

@sound('plate', 'stinger')
def s_plate(v=0):
    """The L-plate flips to a P-plate: a soft whoosh as it turns, then a bright D chord lands."""
    mx = Mix(1.9)
    sec = 0.35
    t = T(sec)
    n = rng(21).normal(0, 1, len(t))
    w = formants(n, [500 + 2200 * (t / sec) ** 1.5], bw=[600]) * np.sin(np.pi * t / sec) ** 2
    mx.add(lowpass(w, 4500), 0.0, 0.6)
    strum(mx, 'D', 0.3, ring=1.5, gap=0.01)
    note(mx, 81, 0.31, 1.0, kind='ep'); note(mx, 86, 0.33, 0.8, vel=0.4, kind='ep')
    mx.add(bass(38, 1.0, 0.8), 0.3, 0.15)
    return room(mx.out(), rt60=0.7, wet=0.22)

@sound('cert', 'stinger')
def s_cert(v=0):
    """The certificate: a short fanfare from the brand theme. The theme's cadence (G, A) with its melody, strummed,
    with bass, a soft kick, a shaker and the pad, landing on the home chord (D) and ringing out."""
    beat = 0.5
    mx = Mix(4.2)
    r = rng(31)
    plan = [('G', 0.0, [(0, 0.5, 71), (0.5, 0.5, 74)]), ('A', 2 * beat, [(0, 0.5, 73), (0.5, 0.5, 76)])]
    for ch, t0, mel in plan:
        for p, d, vel in ((0, True, 1.0), (1, True, 0.75), (1.5, False, 0.55)):
            strum(mx, ch, t0 + p * beat, vel=vel, ring=0.55, down=d, r=r)
        for (p, ln, m) in mel:
            mx.add(epiano(m, ln * 2 * beat * 0.95, 0.95), t0 + p * 2 * beat, 0.16)
        mx.add(bass(CHORDS[ch][1], 2 * beat * 0.9), t0, 0.2)
        mx.add(kick(0.8), t0, 0.22)
        for k in range(4):
            mx.add(shaker(r, 1.0 if k % 2 else 0.55), t0 + k * beat / 2 + 0.01, 0.04)
        for m in CHORDS[ch][2]:
            s = pad_tone(m, 2 * beat + 0.4, r)
            tt = np.arange(len(s)) / SR
            mx.add(s * np.clip(tt / 0.2, 0, 1) * np.clip((2 * beat + 0.4 - tt) / 0.3, 0, 1), t0, 0.03)
    hit = 4 * beat
    ring = 4.2 - hit
    for j, m in enumerate(CHORDS['D'][0]):
        mx.add(pluck(m, variant=1, t60=2.0, length=2.6)[:int(ring * SR)], hit + j * 0.022, 0.34)
    mx.add(epiano(74, ring - 0.3, 1.0), hit, 0.17)
    mx.add(epiano(86, ring - 0.5, 0.5), hit + 0.01, 0.08)
    mx.add(bass(38, ring - 0.2), hit, 0.2)
    mx.add(kick(0.8), hit, 0.24)
    for m in CHORDS['D'][2]:
        s = pad_tone(m, ring, r)
        tt = np.arange(len(s)) / SR
        mx.add(s * np.clip(tt / 0.2, 0, 1), hit, 0.03)
    y = room(mx.out(), rt60=0.9, wet=0.25)
    return np.tanh(1.1 * y / (np.abs(y).max() + 1e-9))

@sound('checkin', 'stinger')
def s_checkin(v=0):
    """A daily check-in: two plucked notes, F sharp up to A, with a soft piano echo. Small and friendly."""
    mx = Mix(1.0)
    note(mx, 78, 0.0, 0.3); note(mx, 81, 0.12, 0.8, variant=1)
    note(mx, 81, 0.12, 0.6, vel=0.5, kind='ep')
    return room(mx.out())

@sound('streak', 'stinger')
def s_streak(v=0):
    """A streak goes on: three quick plucks up (D, F sharp, A) and a high D on the piano."""
    mx = Mix(1.2)
    for i, m in enumerate([74, 78, 81]):
        note(mx, m, i * 0.075, 0.4, variant=i)
    note(mx, 86, 0.225, 0.8, kind='ep')
    return room(mx.out())

@sound('handover', 'stinger')
def s_handover(v=0):
    """The puppy handed to someone else in the household: a soft rising breath and two notes (D to A)."""
    mx = Mix(1.1)
    sec = 0.28
    t = T(sec)
    w = formants(rng(41).normal(0, 1, len(t)), [600 + 1600 * t / sec], bw=[500]) * np.sin(np.pi * t / sec) ** 2
    mx.add(lowpass(w, 4000), 0.0, 0.5)
    note(mx, 74, 0.2, 0.2, kind='ep'); note(mx, 81, 0.34, 0.6, kind='ep')
    note(mx, 81, 0.34, 0.6, vel=0.35)
    return room(mx.out())

@sound('hello', 'stinger')
def s_hello(v=0):
    """Sounds switched on: a gentle D major arpeggio on the ukulele, so you hear the volume straight away."""
    mx = Mix(1.4)
    for i, m in enumerate([62, 66, 69, 74]):
        note(mx, m, i * 0.07, 1.1 - i * 0.07, vel=0.8, variant=i)
    note(mx, 78, 0.28, 0.8, vel=0.6, kind='ep')
    return room(mx.out())

# ---- the puppy (stylised: cute, clearly what it is)
@sound('whine', 'animal', variants=2)
def s_whine(v=0):
    """A puppy whine: a thin, nasal voice that rises and falls, with a little wobble and breath."""
    r = rng(50 + v)
    sec = 0.85 if v == 0 else 0.7
    top = 1150 if v == 0 else 1050
    f0 = contour([(0, 760), (0.3, top), (0.65, top * 0.93), (1, 700)], sec)
    f0 = f0 * (1 + 0.012 * np.sin(2 * np.pi * 6.5 * T(sec)))
    y = voice(f0, 1.0, r, harmonics=6, tilt=3.0, jitter=0.004, breath=0.01)
    y = formants(y, [1100, 2400], bw=[300, 500], gains=[1.0, 0.35])
    return lowpass(y * env_ad(sec, 0.08, 0.25, 1.3), 3800)

@sound('cry', 'animal')
def s_cry(v=0):
    """A puppy crying at night: two longer whines, the second higher, with a soft catch between."""
    mx = Mix(2.2)
    r = rng(55)
    for at, sec, top in ((0.0, 0.9, 1200), (1.05, 1.05, 1350)):
        f0 = contour([(0, 800), (0.2, top), (0.55, top * 0.96), (0.85, top * 0.85), (1, 720)], sec)
        f0 = f0 * (1 + 0.018 * np.sin(2 * np.pi * 7 * T(sec)))
        y = voice(f0, 1.0, r, harmonics=6, tilt=3.0, jitter=0.006, breath=0.015)
        y = formants(y, [1150, 2500], bw=[300, 500], gains=[1.0, 0.35])
        mx.add(y * env_ad(sec, 0.1, 0.3, 1.3), at)
    return lowpass(mx.out(), 3800)

@sound('bark', 'animal', variants=2)
def s_bark(v=0):
    """A puppy bark: "ruff!", a short, rounded, slightly rough voice with an "a" vowel and a puff of air."""
    r = rng(60 + v)
    mx = Mix(0.55 if v == 0 else 0.3)
    hits = [(0.0, 0.16, 520), (0.27, 0.13, 480)] if v == 0 else [(0.0, 0.17, 560)]
    for at, sec, p in hits:
        f0 = contour([(0, p * 0.8), (0.15, p * 1.1), (0.5, p * 0.85), (1, p * 0.6)], sec)
        y = voice(f0, 1.0, r, harmonics=14, tilt=1.4, jitter=0.03, rough=0.35)
        y = y / (np.abs(y).max() + 1e-9) + 0.5 * r.normal(0, 1, len(y)) * np.exp(-T(sec) / 0.06)   # a raspy, breathy edge
        y = formants(y, [contour([(0, 650), (0.4, 900), (1, 700)], sec), 1500, 2600], bw=[160, 220, 300], gains=[1.0, 0.7, 0.25])
        puff = bandpass(r.normal(0, 1, len(y)), 600, 3000) * np.exp(-T(sec) / 0.03) * 0.25
        e = env_ad(sec, 0.006, sec * 0.7, 1.6)
        mx.add((y + puff) * e, at)
    return lowpass(mx.out(), 4500)

@sound('yip', 'animal', variants=2)
def s_yip(v=0):
    """A happy yip: one quick, bright little bark that jumps up."""
    r = rng(65 + v)
    sec = 0.2 if v == 0 else 0.17
    p = 800 if v == 0 else 900
    f0 = contour([(0, p), (0.3, p * 1.45), (1, p * 1.0)], sec)
    y = voice(f0, 1.0, r, harmonics=8, tilt=2.2, jitter=0.01)
    y = formants(y, [1300, 2600], bw=[250, 400], gains=[1.0, 0.4])
    return lowpass(y * env_ad(sec, 0.008, sec * 0.6, 1.5), 4200)

@sound('growl', 'animal')
def s_growl(v=0):
    """A soft puppy growl: a low, rough, rumbling voice (more a grumble than a threat)."""
    r = rng(70)
    sec = 1.0
    f0 = contour([(0, 120), (0.3, 135), (0.8, 125), (1, 110)], sec)
    y = voice(f0, 1.0, r, harmonics=30, tilt=1.2, jitter=0.08, rough=0.6)
    y *= 1 + 0.5 * np.sin(2 * np.pi * 24 * T(sec)) * lowpass(np.abs(r.normal(0, 1, len(y))), 30) / 0.3
    y = y / (np.abs(y).max() + 1e-9) + 0.35 * lowpass(r.normal(0, 1, len(y)), 1200)            # breath in the rumble
    y = formants(y, [420, 950, 2200], bw=[120, 200, 300], gains=[1.0, 0.6, 0.15])
    return lowpass(y * env_ad(sec, 0.12, 0.3, 1.2), 1600, order=4)

@sound('squeak', 'animal')
def s_squeak(v=0):
    """A squeaky toy: squeezed and let go, two rubbery squeaks (the second lower and airier)."""
    mx = Mix(0.45)
    r = rng(75)
    for at, sec, p, air in ((0.0, 0.14, 1250, 0.01), (0.19, 0.17, 1050, 0.03)):
        f0 = contour([(0, p * 0.85), (0.25, p * 1.15), (1, p)], sec)
        y = voice(f0, 1.0, r, harmonics=5, tilt=2.5, breath=air)
        y = formants(y, [p * 1.1, 2800], bw=[400, 600], gains=[1.0, 0.3])
        mx.add(y * env_ad(sec, 0.01, 0.05), at)
    return lowpass(mx.out(), 4000)

@sound('lap', 'animal')
def s_lap(v=0):
    """Lapping water: quick, wet "plips" about four a second (a small bubble each: a fast upward pitch flick)."""
    mx = Mix(1.0)
    r = rng(80)
    for i in range(5):
        at = i * 0.18 + r.uniform(-0.015, 0.015)
        sec = 0.05
        t = T(sec)
        f = 420 + 700 * (t / sec) ** 0.7 + r.uniform(-40, 40)
        s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.014) * np.minimum(t / 0.001, 1)
        s += bandpass(r.normal(0, 1, len(t)), 800, 3500) * np.exp(-t / 0.006) * 0.3
        mx.add(s, at, 0.85 + 0.15 * r.random())
    return lowpass(mx.out(), 4000)

@sound('eat', 'animal')
def s_eat(v=0):
    """Feeding: kibble rattles into a bowl, then munching (soft crunches, about three a second)."""
    mx = Mix(1.4)
    r = rng(85)
    for i in range(9):   # kibble into the bowl: little hollow ticks
        at = 0.01 + i * 0.022 + r.uniform(0, 0.012)
        t = T(0.04)
        f = r.uniform(1400, 2200)
        s = np.sin(2 * np.pi * f * t) * np.exp(-t / 0.006) + 0.4 * np.sin(2 * np.pi * f * 1.5 * t) * np.exp(-t / 0.004)
        mx.add(s, at, 0.35 * (1 - i / 12))
    for k in range(3):   # munches
        at = 0.45 + k * 0.32
        sec = 0.16
        t = T(sec)
        cr = np.zeros(len(t))
        for _ in range(14):
            j = int(r.uniform(0, 0.11) * SR)
            L = int(0.012 * SR)
            if j + L < len(cr):
                cr[j:j + L] += r.normal(0, 1, L) * np.exp(-np.arange(L) / (0.002 * SR))
        cr = bandpass(cr, 700, 3500) * np.sin(np.pi * np.clip(t / sec, 0, 1)) ** 0.5
        mx.add(cr, at, 0.6)
    return lowpass(mx.out(), 4500)

@sound('door', 'animal')
def s_door(v=0):
    """The garden door: the handle clicks, a short soft creak, and the latch."""
    mx = Mix(0.9)
    r = rng(90)
    t = T(0.03)
    click = bandnoise(r, len(t), 1200, 3000) * np.exp(-t / 0.004)
    mx.add(click, 0.0, 0.6)
    sec = 0.4
    cr = np.zeros(len(T(sec)))      # a hinge creak: stick-slip, an uneven train of tiny clicks that speeds up and slows
    at, k = 0.0, 0
    while at < sec - 0.01:
        f = 70 + 90 * np.sin(np.pi * at / sec)
        cr[int(at * SR)] += 1.0 + 0.3 * r.normal()
        at += (1 / f) * (1 + 0.3 * r.normal())
        at = max(at, (k + 1) * 0.002); k += 1
    cr = formants(cr, [650, 1300, 2100], bw=[90, 140, 200], gains=[1.0, 0.6, 0.25]) * np.sin(np.pi * T(sec) / sec) ** 2
    mx.add(lowpass(cr, 2500) / (np.abs(cr).max() + 1e-9), 0.06, 0.5)
    t2 = T(0.1)
    thud = 0.6 * np.sin(2 * np.pi * 150 * t2) * np.exp(-t2 / 0.03) + bandnoise(r, len(t2), 800, 2500) * np.exp(-t2 / 0.006) * 0.4
    mx.add(thud, 0.55, 0.8)
    return lowpass(mx.out(), 4000)

# ---- the kitten
@sound('meow', 'animal', variants=2)
def s_meow(v=0):
    """A kitten's meow, "mi-a-ow": the vowel opens from "ee" to "ah" and closes to "oo" as the pitch rises and falls."""
    r = rng(100 + v)
    sec = 0.6 if v == 0 else 0.45
    p = 620 if v == 0 else 700
    f0 = contour([(0, p * 0.9), (0.35, p * 1.25), (0.7, p * 1.1), (1, p * 0.8)], sec)
    y = voice(f0, 1.0, r, harmonics=12, tilt=2.0, jitter=0.006, breath=0.008)
    F1 = contour([(0, 380), (0.4, 900), (0.8, 700), (1, 420)], sec)
    F2 = contour([(0, 2300), (0.4, 1500), (0.8, 1100), (1, 850)], sec)
    y = formants(y, [F1, F2, 3200], bw=[160, 220, 400], gains=[1.0, 0.8, 0.2])
    return lowpass(y * env_ad(sec, 0.04, 0.15, 1.3), 4500)

@sound('purr', 'animal')
def s_purr(v=0):
    """A purr: a low rumble pulsing about 26 times a second, in on one breath and out on the next."""
    r = rng(110)
    sec = 1.8
    t = T(sec)
    pulses = 0.5 * (1 + np.sin(2 * np.pi * 26 * t)) ** 3
    noise = lowpass(r.normal(0, 1, len(t)), 500, order=4)
    breath = np.where(t < 0.85, np.sin(np.pi * t / 0.85), 0.8 * np.sin(np.pi * np.clip(t - 0.9, 0, 0.85) / 0.85)) ** 0.6
    tone = np.sin(2 * np.pi * 26 * 2 * t) * 0.2
    y = (noise / (np.abs(noise).max() + 1e-9) + tone) * pulses * breath
    return lowpass(highpass(y, 40), 900)

# ---- room sounds (seamless loops: periodic, so any window of the loop length joins up)
def seamless(fn, loop, extra=0.3):
    """Renders fn(seconds) for loop + 1 s, then crossfades the tail into the head so the first `loop` seconds repeat
    seamlessly; returns loop + extra seconds (the start again at the end), so the app can loop any `loop`-long window."""
    y = fn(loop + 1.0)
    L = int(loop * SR)
    xf = int(0.5 * SR)
    a = 0.5 * (1 - np.cos(np.linspace(0, np.pi, xf)))
    body = y[:L].copy()
    body[:xf] = body[:xf] * a + y[L:L + xf] * (1 - a)
    reps = np.concatenate([body, body[:int(extra * SR)]])
    return reps

@sound('room', 'ambience', loop=6.0)
def s_room(v=0):
    """Indoors: a soft, warm room tone (brown noise, very low), with the faintest fridge hum."""
    def gen(sec):
        r = rng(120)
        n = r.normal(0, 1, int(sec * SR))
        b = np.cumsum(n)
        b = highpass(b, 30, order=2)
        b = lowpass(b, 500, order=2)
        b /= np.abs(b).max() + 1e-9
        air = bandpass(r.normal(0, 1, len(b)), 250, 1800)
        air /= np.abs(air).max() + 1e-9
        t = T(sec)
        hum = 0.03 * np.sin(2 * np.pi * 100 * t) + 0.02 * np.sin(2 * np.pi * 150 * t)
        return b + 0.12 * air + hum
    return seamless(gen, 6.0)

@sound('rain', 'ambience', loop=6.0)
def s_rain(v=0):
    """Rain on the window: soft wide noise and many small drops."""
    def gen(sec):
        r = rng(125)
        n = len(T(sec))
        bed = bandpass(r.normal(0, 1, n), 400, 5000)
        bed /= np.abs(bed).max() + 1e-9
        drops = np.zeros(n)
        for _ in range(int(sec * 60)):
            j = int(r.uniform(0, sec - 0.02) * SR)
            L = int(0.015 * SR)
            f = r.uniform(1800, 4200)
            tt = np.arange(L) / SR
            drops[j:j + L] += r.uniform(0.1, 0.5) * np.sin(2 * np.pi * f * tt) * np.exp(-tt / 0.003)
        return highpass(lowpass(0.5 * bed + drops, 5000), 60)
    return seamless(gen, 6.0)

@sound('garden', 'ambience', loop=8.0)
def s_garden(v=0):
    """The garden: soft air and a few distant birds (gentle chirps, low in the mix)."""
    def gen(sec):
        r = rng(130)
        n = len(T(sec))
        air = lowpass(r.normal(0, 1, n), 900)
        air /= np.abs(air).max() + 1e-9
        birds = np.zeros(n)
        at = 0.3
        while at < sec - 0.6:
            for k in range(int(r.integers(2, 5))):
                L = int(r.uniform(0.05, 0.09) * SR)
                tt = np.arange(L) / SR
                f0 = r.uniform(2300, 3200)
                f = f0 * (1 + 0.25 * np.sin(np.pi * tt / tt[-1])) if k % 2 else f0 * (1.2 - 0.3 * tt / tt[-1])
                s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.sin(np.pi * tt / tt[-1]) ** 2
                j = int((at + k * 0.11) * SR)
                if j + L < n:
                    birds[j:j + L] += s * r.uniform(0.25, 0.5)
            at += r.uniform(1.1, 2.4)
        return highpass(0.35 * air + lowpass(birds, 4500), 40)
    return seamless(gen, 8.0)

@sound('night', 'ambience', loop=6.0)
def s_night(v=0):
    """Night: a very quiet, dark room and a soft clock tick, slow and calm."""
    def gen(sec):
        r = rng(135)
        n = len(T(sec))
        b = np.cumsum(r.normal(0, 1, n))
        b = lowpass(highpass(b, 30), 350)
        b /= np.abs(b).max() + 1e-9
        b += 0.06 * bandpass(r.normal(0, 1, n), 200, 1200) / 0.3
        tick = np.zeros(n)
        for k in range(int(sec)):
            j = int((k + 0.5) * SR)
            L = int(0.02 * SR)
            tt = np.arange(L) / SR
            tick[j:j + L] += (np.sin(2 * np.pi * 1800 * tt) * 0.5 + np.sin(2 * np.pi * 900 * tt)) * np.exp(-tt / 0.003) * (0.18 if k % 2 else 0.14)
        return 0.6 * b + lowpass(tick, 3000)
    return seamless(gen, 6.0)

# ------------------------------------------------------------------ analysis
def k_weight(x):
    """ITU-R BS.1770 K-weighting at 48 kHz (the standard's two biquads)."""
    b1 = [1.53512485958697, -2.69169618940638, 1.19839281085285]
    a1 = [1.0, -1.69065929318241, 0.73248077421585]
    b2 = [1.0, -2.0, 1.0]
    a2 = [1.0, -1.99004745483398, 0.99007225036621]
    return signal.lfilter(b2, a2, signal.lfilter(b1, a1, x))

def loudness(x):
    """Gated loudness (LUFS) in 100 ms blocks of 400 ms (shorter sounds: the whole sound as one block), absolute gate
    at -70 LUFS and relative gate 10 LU below."""
    y = k_weight(x)
    blk, hop = int(0.4 * SR), int(0.1 * SR)
    if len(y) <= blk:
        ms = [np.mean(y ** 2)]
    else:
        ms = [np.mean(y[i:i + blk] ** 2) for i in range(0, len(y) - blk + 1, hop)]
    ms = np.array(ms)
    lk = -0.691 + 10 * np.log10(ms + 1e-20)
    ms = ms[lk > -70]
    if not len(ms):
        return -99.0
    rel = -0.691 + 10 * np.log10(ms.mean()) - 10
    ms2 = ms[(-0.691 + 10 * np.log10(ms + 1e-20)) > rel]
    return float(-0.691 + 10 * np.log10((ms2 if len(ms2) else ms).mean()))

def true_peak_db(x, k=4):
    up = signal.resample_poly(x, k, 1)
    return float(20 * np.log10(np.abs(up).max() + 1e-12))

def running_min(g, w):
    """Centred running minimum of width w (van Herk / Gil-Werman). From music.py."""
    h = w // 2
    p = np.concatenate([np.ones(h), g, np.ones(w)])
    m = (len(p) + w - 1) // w * w
    p = np.concatenate([p, np.ones(m - len(p))]).reshape(-1, w)
    pre = np.minimum.accumulate(p, axis=1).ravel()
    suf = np.minimum.accumulate(p[:, ::-1], axis=1)[:, ::-1].ravel()
    i = np.arange(len(g))
    return np.minimum(suf[i], pre[i + w - 1])

def limit(x, ceiling_db, window=0.008):
    """Look-ahead peak limiter (after music.py's): a smooth gain that keeps the 4x oversampled peak under the ceiling,
    so a peaky sound (kibble, a clicker) can reach its category's loudness without clipping."""
    ceiling = 10 ** (ceiling_db / 20)
    up = np.abs(signal.resample_poly(x, 4, 1)).reshape(-1, 4).max(axis=1)[:len(x)]
    g = np.minimum(1.0, ceiling / np.maximum(up, 1e-12))
    if g.min() >= 1.0:
        return x
    w = max(int(window * SR), 4)
    g = running_min(g, w)
    k = np.hanning(w // 2 + 1); k /= k.sum()
    h = len(k) // 2
    g = np.convolve(np.pad(g, (h, len(k) - 1 - h), mode='edge'), k, mode='valid')
    return x * g

def finish(x, cat, loop):
    """DC out, a gentle high-pass, level to the category's loudness, peak under the ceiling, clean edges. Loops are
    only scaled (their own generator filters them), so they stay periodic."""
    if loop:
        x = x - x[:int(loop * SR)].mean()
        x = x * 10 ** ((TARGET[cat] - loudness(x[:int(loop * SR)])) / 20)
        tp = true_peak_db(x)
        return x * (10 ** ((CEILING_DB - tp) / 20) if tp > CEILING_DB else 1)
    x = highpass(x - x.mean(), 45)
    # trim silence at the end
    a = np.abs(x)
    last = np.nonzero(a > a.max() * 10 ** (-60 / 20))[0]
    x = x[:min(len(x), (last[-1] + int(0.02 * SR)) if len(last) else len(x))]
    # 3 ms raised-cosine in and 15 ms out, ending at exact silence (before the level, so short sounds still reach it)
    fi, fo = int(0.003 * SR), min(int(0.015 * SR), len(x) // 4)
    x[:fi] *= 0.5 * (1 - np.cos(np.linspace(0, np.pi, fi)))
    x[-fo:] *= 0.5 * (1 + np.cos(np.linspace(0, np.pi, fo)))
    x[0] = x[-1] = 0.0
    # loudness to the category's, with the limiter catching the peaks (a few rounds, as limiting lowers loudness);
    # the limiter's gain is smooth and never above 1, so the silent edges stay silent
    for _ in range(5):
        x = x * 10 ** ((TARGET[cat] - loudness(x)) / 20)
        x = limit(x, CEILING_DB - 0.3)
    return x

def analyse(x, cat, loop, sid):
    rep = {
        'seconds': round(len(x) / SR, 3),
        'lufs': round(loudness(x if not loop else x[:int(loop * SR)]), 1),
        'peak_db': round(float(20 * np.log10(np.abs(x).max() + 1e-12)), 1),
        'true_peak_db': round(true_peak_db(x), 1),
        'dc': round(float(abs(x.mean()) / (np.abs(x).max() + 1e-12)), 4),
    }
    sp = np.abs(np.fft.rfft(x)) ** 2
    fr = np.fft.rfftfreq(len(x), 1 / SR)
    rep['centroid_hz'] = int((sp * fr).sum() / (sp.sum() + 1e-20))
    rep['above_4k_pct'] = round(100 * float(sp[fr > 4000].sum() / (sp.sum() + 1e-20)), 1)
    probs = []
    if rep['true_peak_db'] > CEILING_DB + 0.05:
        probs.append('peak over the ceiling')
    if rep['dc'] > 0.01:
        probs.append('DC offset')
    if rep['above_4k_pct'] > (25 if sid in ('mark', 'rain') else 10):
        probs.append('too bright (shrill)')
    if loop:
        L = int(loop * SR)
        jump = abs(x[L] - x[L - 1]) if L < len(x) else 0
        seam = float(np.max(np.abs(x[L:L + 2000] - x[:2000]))) if L + 2000 <= len(x) else 1
        rep['seam'] = round(seam, 6)
        if seam > 1e-6:
            probs.append('loop window does not repeat')
        step = np.abs(np.diff(x[:L])).max()
        if jump > step * 1.5 + 1e-6:
            probs.append('click at the loop point')
    else:
        if abs(x[0]) > 1e-4 or abs(x[-1]) > 1e-4:
            probs.append('click at the start or end')
        head = np.abs(x[:int(0.001 * SR)]).max()
        if head > 0.3 * np.abs(x).max():
            probs.append('starts too suddenly')
    if cat != 'ambience':
        lim = TARGET[cat]
        if rep['lufs'] < lim - 1.5 and rep['true_peak_db'] < CEILING_DB - 0.3:
            probs.append('quieter than its category')
    rep['problems'] = probs
    return rep

# ------------------------------------------------------------------ files
def write_wav(path, x):
    pcm = (np.clip(x, -1, 1) * 32767).round().astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())

def encode(wav, out, bitrate):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-c:a', 'aac', '-b:a', bitrate, '-ac', '1', '-ar', str(SR),
                    '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', '-movflags', '+faststart', out], check=True)

def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype='<f4').astype(np.float64)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--wav', help='keep the WAV renders in this folder')
    ap.add_argument('--only', help='comma-separated sound ids')
    a = ap.parse_args()
    only = set(a.only.split(',')) if a.only else None
    os.makedirs(OUT, exist_ok=True)
    if a.wav:
        os.makedirs(a.wav, exist_ok=True)
    rows, bad = [], []
    with tempfile.TemporaryDirectory() as tmp:
        for sid, spec in SOUNDS.items():
            if only and sid not in only:
                continue
            for v in range(spec['variants']):
                name = sid if spec['variants'] == 1 else f'{sid}-{v + 1}'
                x = finish(spec['fn'](v), spec['cat'], spec['loop'])
                rep = analyse(x, spec['cat'], spec['loop'], sid)
                wav = os.path.join(a.wav or tmp, name + '.wav')
                write_wav(wav, x)
                out = os.path.join(OUT, name + '.m4a')
                encode(wav, out, BITRATE[spec['cat']])
                dec = decode(out)
                rep['m4a_bytes'] = os.path.getsize(out)
                rep['m4a_true_peak_db'] = round(true_peak_db(dec), 1)
                if rep['m4a_true_peak_db'] > -1.0:
                    rep['problems'].append('encoded peak over -1 dBFS')
                if rep['m4a_bytes'] > BUDGET['perFile']:
                    rep['problems'].append('over the per-file budget')
                rows.append((name, spec['cat'], rep))
                if rep['problems']:
                    bad.append((name, rep['problems']))
    write_manifest()
    print(f"{'file':<12}{'cat':<10}{'sec':>6}{'LUFS':>7}{'peak':>7}{'tpeak':>7}{'m4a tp':>8}{'centr':>7}{'>4k%':>6}{'bytes':>8}  problems")
    for name, cat, r in rows:
        print(f"{name:<12}{cat:<10}{r['seconds']:>6}{r['lufs']:>7}{r['peak_db']:>7}{r['true_peak_db']:>7}{r['m4a_true_peak_db']:>8}{r['centroid_hz']:>7}{r['above_4k_pct']:>6}{r['m4a_bytes']:>8}  {', '.join(r['problems'])}")
    print(f"total {sum(r['m4a_bytes'] for _, _, r in rows)} bytes in {len(rows)} files")
    if bad:
        print('\nProblems:', bad)
        sys.exit(1)

def write_manifest():
    """www/sounds/manifest.json from the files on disk: every sound id, its variants, sizes, loop length and category."""
    sounds, total = {}, 0
    for sid, spec in SOUNDS.items():
        names = [sid] if spec['variants'] == 1 else [f'{sid}-{v + 1}' for v in range(spec['variants'])]
        files = []
        for nm in names:
            p = os.path.join(OUT, nm + '.m4a')
            if os.path.exists(p):
                files.append({'file': nm + '.m4a', 'bytes': os.path.getsize(p)})
                total += os.path.getsize(p)
        if files:
            e = {'files': files, 'gain': 1, 'category': spec['cat']}
            if spec['loop']:
                e['loop'] = spec['loop']
            sounds[sid] = e
    if total > BUDGET['total']:
        print(f'over the total budget: {total} bytes')
        sys.exit(1)
    m = {
        'version': 1,
        'about': ('Pawprentice\'s sounds, made in code by scripts/sounds/make-sounds.py (no recorded, downloaded or licensed '
                  'audio). Mono AAC, 48 kHz, loudness-matched per category. To replace one, keep its name and list it here; '
                  'format and budget: docs/sound.md.'),
        'totalBytes': total,
        'sounds': sounds,
    }
    with open(os.path.join(OUT, 'manifest.json'), 'w') as f:
        json.dump(m, f, indent=2)
        f.write('\n')

if __name__ == '__main__':
    main()
