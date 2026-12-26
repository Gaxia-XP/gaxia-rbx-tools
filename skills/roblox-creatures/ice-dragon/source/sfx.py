"""The three sounds made here from filtered noise -> sfx/*.ogg : BreathLoop (2.4 s, seamless), Step, Thud."""
import numpy as np, os, subprocess, wave
from scipy.signal import butter, sosfilt, sosfiltfilt
SR = 44100; rng = np.random.default_rng(3); os.makedirs("sfx", exist_ok=True)
def bp(x, a, b, o=2): return sosfiltfilt(butter(o, [a, b], "band", fs=SR, output="sos"), x)
def lp(x, a, o=2): return sosfiltfilt(butter(o, a, "low", fs=SR, output="sos"), x)
def out(n, x, peak=.89):
    x = x / np.abs(x).max() * peak; w = wave.open(f"sfx/{n}.wav", "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((x * 32767).astype("<i2").tobytes()); w.close()
    subprocess.run([os.environ.get("FFMPEG") or "ffmpeg", "-v", "error", "-y", "-i", f"sfx/{n}.wav", "-c:a", "libvorbis", "-q:a", "5", f"sfx/{n}.ogg"], check=True); print(n, round(len(x) / SR, 2), "s  rms", round(float(np.sqrt((x**2).mean())), 3))
def crackle(n, count, lo=2500, hi=9000):
    """Little ice ticks: short ringing clicks."""
    x = np.zeros(n)
    for _ in range(count): i = rng.integers(0, n - 2600); f = rng.uniform(lo, hi); t = np.arange(2600) / SR; x[i:i + 2600] += np.sin(2 * np.pi * f * t) * np.exp(-t * rng.uniform(150, 420)) * rng.uniform(.2, 1)
    return x
L, F = int(2.4 * SR), int(.5 * SR); n = L + F; t = np.arange(n) / SR; w = rng.normal(size=n)
body = bp(w, 180, 900) * 1.0 + bp(rng.normal(size=n), 900, 3200) * .75 + bp(rng.normal(size=n), 3500, 11000) * .5; body *= 1 + .22 * lp(rng.normal(size=n), 14) / .02 * .05; low = bp(rng.normal(size=n), 45, 130) * 1.6
x = np.tanh((body + low) * 1.4) + crackle(n, 95) * .30; k = np.linspace(0, 1, F); y = x[:L].copy(); y[:F] = x[:F] * np.sqrt(k) + x[L:L + F] * np.sqrt(1 - k); out("BreathLoop", y)
def hit(T, f0, f1, dec, crunch, ticks, knock, sub, ring, body, snow):
    """A weight that lands in snow. sub: gain of the falling low tone, ring: how fast it dies (smaller = longer); its overtones and body = (low, high, gain),
    a knock, are all that a phone's speaker plays of the weight; snow = (gain, highest Hz) of the crunch and the ticks: less is deeper."""
    n = int(T * SR); t = np.arange(n) / SR; ph = 2 * np.pi * np.cumsum(f1 + (f0 - f1) * np.exp(-t * 22)) / SR; s = np.sin(ph) * np.exp(-t * dec * ring) * sub; s += (np.sin(3 * ph) * .35 + np.sin(5 * ph) * .25 + np.sin(8 * ph) * .15) * np.exp(-t * dec * 1.6) * knock + bp(rng.normal(size=n), *body[:2]) * np.exp(-t * dec * 2.4) * body[2] * knock; s += bp(rng.normal(size=n), 120, 700) * np.exp(-t * dec * 2.2) * 2.2
    for j in range(5): i = int((.004 + .022 * j + rng.uniform(0, .01)) * SR); m = n - i; s[i:] += bp(rng.normal(size=m), 900, snow[1]) * np.exp(-np.arange(m) / SR * 60) * crunch * snow[0] * (1 - .15 * j)
    s += crackle(n, ticks) * np.exp(-t * 6) * .35 * snow[0]; s[:60] *= np.linspace(0, 1, 60); s[-2000:] *= np.linspace(1, 0, 2000); return np.tanh(s * 1.2)
out("Step", hit(.55, 105, 42, 11, 1.6, 10, 1, 1.15, .85, (200, 1100, 4.2), (.6, 5000)), .74); out("Thud", hit(1.5, 120, 34, 4.2, 2.2, 34, 1.2, 1.6, .75, (160, 900, 4.8), (.42, 4500)), .74)                 # .74: a hard attack comes out of the ogg about a quarter higher
