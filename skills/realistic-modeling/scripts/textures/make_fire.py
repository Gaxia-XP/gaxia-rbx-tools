"""Paints the campfire and mist flipbooks (original procedural art) for ParticleEmitter Grid4x4 OneShot.

- fire_flipbook.png: 1024, 4x4 frames of 256. One flame tongue over its life: born wide and bright at the
  base, stretched upward by noise advected up the frame, then thinning and breaking into wisps. Colour baked
  (white-yellow core, orange, red edge) with straight alpha; use LightEmission 1.
- smoke_flipbook.png: 1024, 4x4 frames. A soft puff that grows, swirls and fades. Grey-white, tinted by
  the emitter's Color; also used for the ground mist (long lifetimes make it evolve slowly).
- fire_preview.png: both sheets over a dark background (not uploaded).
Run: py -I make_fire.py
"""
import os

import numpy as np
from PIL import Image

OUT = os.path.dirname(os.path.abspath(__file__))
F = 256  # frame size
rng = np.random.default_rng(11)


def noise(n, scale, power):
    """Tileable fractal noise in 0..1."""
    f = np.sqrt(np.fft.fftfreq(n)[None, :] ** 2 + np.fft.fftfreq(n)[:, None] ** 2) * n / scale
    f[0, 0] = 1
    amp = 1 / f ** power
    amp[0, 0] = 0
    field = np.real(np.fft.ifft2(amp * np.exp(1j * rng.uniform(0, 2 * np.pi, (n, n)))))
    return (field - field.min()) / (field.max() - field.min())


def sheet(frames):
    out = np.zeros((4 * F, 4 * F, 4), np.float32)
    for k, fr in enumerate(frames):
        y, x = (k // 4) * F, (k % 4) * F
        out[y:y + F, x:x + F] = fr
    return out


def fire():
    n1 = noise(F, 40, 1.3)
    n2 = noise(F, 14, 1.0)
    n3 = noise(F, 70, 1.6)
    yy, xx = np.mgrid[0:F, 0:F] / (F - 1)
    up = 1 - yy  # 0 at the bottom, 1 at the top
    frames = []
    for k in range(16):
        t = k / 15
        # noise scrolls up as the flame rises; a slow warp field bends the whole tongue
        s1 = np.roll(n1, -int(t * F * 0.9), axis=0)
        s2 = np.roll(n2, -int(t * F * 1.6), axis=0)
        warp = (np.roll(n3, -int(t * F * 0.6), axis=0) - 0.5) * 0.45 * up ** 0.9
        wx = xx + warp + (s2 - 0.5) * 0.08 * up
        height = 0.5 + 0.38 * np.sin(np.pi * min(1, t * 1.3))
        u = np.clip(up / max(height, 0.05), 0, 1.2)
        # tongue: rounded at the bottom, pointed at the top
        width = (0.26 - 0.1 * t) * np.clip(1 - u, 0, 1) ** 0.55 * np.clip(up / 0.1, 0, 1) ** 0.5
        body = np.clip(1 - np.abs(wx - 0.5) / np.maximum(width, 1e-3), 0, 1) ** 0.8
        heat = body * (0.45 + 1.1 * s1 * s2 * 1.5) - u * 0.45 - t * 0.5
        heat = np.clip(heat * 1.7, 0, 1)
        r = np.clip(heat * 2.3, 0, 1)
        g = np.clip(heat * 1.8 - 0.4, 0, 1) ** 1.3
        b = np.clip(heat * 2.0 - 1.4, 0, 1)
        a = np.clip(heat * 2.6, 0, 1) * min(1, (1 - t) * 3)
        frames.append(np.dstack([r, g * 0.9, b * 0.7, a]))
    return sheet(frames)


def smoke():
    n1 = noise(F, 60, 1.4)
    n2 = noise(F, 36, 1.2)
    yy, xx = np.mgrid[0:F, 0:F] / (F - 1) - 0.5
    rr = np.sqrt(xx * xx + yy * yy)
    ang = np.arctan2(yy, xx)
    frames = []
    for k in range(16):
        t = k / 15
        rad = 0.22 + 0.22 * t
        twist = np.roll(np.roll(n1, int(t * 30), axis=1), int(t * 18), axis=0)
        wob = rad * (1 + 0.25 * (twist - 0.5) * 2 + 0.06 * np.sin(5 * ang + t * 3))
        puff = np.clip(1 - rr / np.maximum(wob, 1e-3), 0, 1) ** 1.4
        dens = puff * (0.5 + 0.8 * np.roll(n2, int(t * 25), axis=0))
        a = np.clip(dens * 1.1, 0, 1) * (0.9 - 0.75 * t)
        shade = 0.72 + 0.28 * np.clip(0.5 - yy, 0, 1)  # lighter on top
        frames.append(np.dstack([shade, shade, shade, a]))
    return sheet(frames)


def save(arr, name):
    rgb = arr[..., :3]
    a = arr[..., 3]
    # transparent pixels keep a nearby colour so mips don't darken the edges
    mean = (rgb * a[..., None]).sum(axis=(0, 1)) / max(a.sum(), 1)
    rgb = np.where(a[..., None] > 0.01, rgb, mean)
    img = Image.fromarray((np.dstack([rgb, a]) * 255).astype(np.uint8), "RGBA")
    img.save(os.path.join(OUT, name))
    return img


fi = save(fire(), "fire_flipbook.png")
sm = save(smoke(), "smoke_flipbook.png")
pv = Image.new("RGBA", (2048, 1024), (18, 20, 24, 255))
pv.alpha_composite(fi, (0, 0))
pv.alpha_composite(sm, (1024, 0))
pv.convert("RGB").save(os.path.join(os.path.dirname(OUT), "fire_preview.png"))
print("ok")
