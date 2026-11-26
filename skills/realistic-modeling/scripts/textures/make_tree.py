"""Paints the conifer textures (original procedural art) for the realistic pines.

- needles.png: 1024x1024 RGBA atlas, 2x2 cells of 512. Each cell is one drooping spruce spray seen from
  above: a main twig from the cell's left edge (where the card meets the trunk) to its right, side twigs
  alternating along it, every twig covered in short needles. Painted at 2x, downsampled for soft alpha.
- bark_color.png / bark_normal.png: 1024x1024 tileable bark with vertical fissures (FFT noise is periodic,
  so the edges match), normal map from the height gradient (OpenGL/Roblox convention: +Y up).
Run: py -I make_tree.py
"""
import math
import os
import random

import numpy as np
from PIL import Image, ImageDraw

OUT = os.path.dirname(os.path.abspath(__file__))
S = 2048  # atlas paint size; saved at 1024
CELL = S // 2


def mix(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def needles_along(draw, rng, x0, y0, x1, y1, length, dark, light, width):
    """Short needle strokes on both sides of the twig (x0,y0)->(x1,y1), pointing forward."""
    dx, dy = x1 - x0, y1 - y0
    seg = math.hypot(dx, dy)
    if seg < 1:
        return
    ux, uy = dx / seg, dy / seg
    nx, ny = -uy, ux
    steps = int(seg / 3.5)  # dense needles
    for i in range(steps):
        t = i / max(steps - 1, 1)
        px, py = x0 + dx * t, y0 + dy * t
        taper = 0.55 + 0.45 * math.sin(math.pi * min(1, t * 1.1))  # shorter at the base and tip
        for side in (-1, 1):
            ang = rng.uniform(0.35, 0.85)  # angle away from the twig, swept forward
            ln = length * taper * rng.uniform(0.75, 1.15)
            ex = px + (ux * math.cos(ang) + side * nx * math.sin(ang)) * ln
            ey = py + (uy * math.cos(ang) + side * ny * math.sin(ang)) * ln
            col = mix(dark, light, min(1, t * 0.6 + rng.uniform(0, 0.5)))
            draw.line([(px, py), (ex, ey)], fill=col + (255,), width=width)


def spray(draw, rng, ox, oy, seed_shade, scale=1.0, dy=0.0):
    """One spruce spray inside the cell at (ox, oy): the twig runs left (base) -> right, drooping slightly.
    Olive greens matched to Picea abies photos; darker near the base (the shaded inside of the crown),
    yellow-green new growth at the tips. Short dense needles read as a rough clump, not a fern leaf."""
    C = CELL * scale
    x0 = ox + CELL * (1 - scale) * 0.0
    yc = oy + CELL * (0.5 + dy)
    twig = (52, 40, 28)
    pts = []
    n = 14
    for i in range(n + 1):
        t = i / n
        x = x0 + C * (0.04 + 0.92 * t)
        y = yc + C * (0.05 * math.sin(t * 3.0) + rng.uniform(-0.01, 0.01))
        pts.append((x, y))

    def cols(t):
        # t = 0 at the spray base .. 1 at the tip
        ao = 0.55 + 0.45 * min(1, t * 1.4)
        dark = tuple(int(c * seed_shade * ao) for c in (24, 38, 18))
        light = tuple(int(c * seed_shade * ao) for c in (84, 108, 44))
        return dark, light

    for i in range(1, n):
        t = i / n
        for side in (-1, 1):
            x, y = pts[i]
            ln = C * (0.42 * (1 - t) + 0.1) * rng.uniform(0.7, 1.15)
            ang = rng.uniform(0.5, 1.0)
            ex = x + math.cos(ang) * ln
            ey = y + side * math.sin(ang) * ln
            ex, ey = min(ex, ox + CELL * 0.97), min(max(ey, oy + CELL * 0.03), oy + CELL * 0.97)
            dark, light = cols(t)
            draw.line([(x, y), (ex, ey)], fill=twig + (255,), width=4)
            needles_along(draw, rng, x, y, ex, ey, C * 0.045, dark, light, 4)
            mx, my = x + (ex - x) * 0.45, y + (ey - y) * 0.45
            sx, sy = mx + math.cos(ang * 0.3) * ln * 0.35, my + side * math.sin(ang * 0.6 + 0.6) * ln * 0.35
            sy = min(max(sy, oy + CELL * 0.03), oy + CELL * 0.97)
            needles_along(draw, rng, mx, my, sx, sy, C * 0.04, dark, light, 4)
    for (pa, pb) in zip(pts, pts[1:]):
        draw.line([pa, pb], fill=twig + (255,), width=7)
    for i, (pa, pb) in enumerate(zip(pts, pts[1:])):
        dark, light = cols(i / n)
        needles_along(draw, rng, pa[0], pa[1], pb[0], pb[1], C * 0.055, dark, (int(light[0] * 1.15), int(light[1] * 1.12), light[2]), 4)


def atlas():
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    shades = [1.0, 0.86, 1.12, 0.94]
    for k in range(4):
        rng = random.Random(100 + k)
        ox, oy = (k % 2) * CELL, (k // 2) * CELL
        # a second, smaller spray overlapping the first breaks the single-feather outline
        spray(draw, rng, ox, oy, shades[k] * 0.85, 0.7, rng.choice((-0.2, 0.2)))
        spray(draw, rng, ox, oy, shades[k], 1.0, 0.0)
    img = img.resize((1024, 1024), Image.LANCZOS)
    # premultiply-free edge fix: give fully transparent pixels the average leaf colour so mips don't halo
    a = np.array(img).astype(np.float32)
    mask = a[..., 3] > 8
    avg = a[mask][:, :3].mean(axis=0)
    a[~mask, :3] = avg
    Image.fromarray(a.astype(np.uint8)).save(os.path.join(OUT, "needles.png"))


def periodic_noise(n, rng, sx, sy, power):
    """Tileable noise: random-phase spectrum with 1/f^power falloff, stretched by (sx, sy)."""
    fx = np.fft.fftfreq(n)[None, :] * sx
    fy = np.fft.fftfreq(n)[:, None] * sy
    f = np.sqrt(fx * fx + fy * fy)
    f[0, 0] = 1
    amp = 1 / f ** power
    amp[f < 0.01] = 0  # no features wider than ~1/10 of the tile
    phase = rng.uniform(0, 2 * np.pi, (n, n))
    field = np.real(np.fft.ifft2(amp * np.exp(1j * phase)))
    return (field - field.min()) / (field.max() - field.min())


def bark():
    n = 1024
    rng = np.random.default_rng(7)
    ridges = periodic_noise(n, rng, 1.0, 9.0, 1.6)     # long vertical plates
    detail = periodic_noise(n, rng, 1.0, 2.5, 1.1)     # small flakes
    plates = np.clip((ridges - 0.38) * 3.0, 0, 1)      # deep fissures between plates
    cracks = periodic_noise(n, rng, 6.0, 1.0, 1.2)     # short horizontal breaks across the plates
    plates *= 1 - np.clip((cracks - 0.8) * 6, 0, 1) * 0.8
    h = plates * 0.8 + detail * 0.2
    # Roblox cylinder Parts run along their X axis, so the material's image X goes up the trunk:
    # transpose so the plates run along image X (vertical on the tree)
    h = h.T.copy()
    plates = plates.T.copy()
    dark = np.array([34, 26, 21], np.float32)
    mid = np.array([86, 68, 54], np.float32)
    lite = np.array([128, 112, 96], np.float32)
    t = h[..., None]
    col = np.where(t < 0.5, dark + (mid - dark) * (t / 0.5), mid + (lite - mid) * ((t - 0.5) / 0.5))
    lichen = periodic_noise(n, rng, 1.0, 1.0, 1.3).T
    tint = np.clip((lichen - 0.72) * 4, 0, 1)[..., None] * plates[..., None]
    col = col * (1 - 0.35 * tint) + np.array([96, 110, 84], np.float32) * 0.35 * tint
    Image.fromarray(np.clip(col, 0, 255).astype(np.uint8)).save(os.path.join(OUT, "bark_color.png"))
    strength = 6.0
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    nrm = np.dstack([-gx, gy, np.ones_like(h)])  # image rows go down, +Y up in tangent space
    nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
    Image.fromarray(((nrm * 0.5 + 0.5) * 255).astype(np.uint8)).save(os.path.join(OUT, "bark_normal.png"))


atlas()
bark()
print("ok")
