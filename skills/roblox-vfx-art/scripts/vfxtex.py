#!/usr/bin/env python3
"""vfxtex.py - parametric texture generators for Roblox VFX (ParticleEmitter, Beam, Trail, UI).

Library:  import vfxtex; tex = vfxtex.sparkle(size=256); vfxtex.save(tex, "sparkle4.png")
CLI:      python vfxtex.py sparkle --size 256 --out sparkle4.png
          python vfxtex.py pack path/to/pack.json      (every texture of a pack + manifest.json; an entry's
                                                       gen is a generator below or "protex:<family>.<name>",
                                                       our protex generators: `protex/cli.py list`)
          python vfxtex.py list                        (generators and their parameters)
          python vfxtex.py <generator> --help

What save() guarantees for every texture:
- RGBA with straight (non-premultiplied) alpha; the size is whatever the generator was given
  (keep it a power of two <= 1024, vfxcheck gate T1);
- white or greyscale RGB unless --ramp (a gradient map of the grey value; `candy:gold` and the
  other CANDY_RAMPS names expand to the icons/STYLE.md palettes) or --color (multiply) is given,
  so one texture can be tinted many ways with Color / ImageColor3. Tinting multiplies, so it
  can only darken: hero candy sprites that need a lighter top, white gloss or an ink outline are
  baked as colour textures with a ramp and keep Color white;
- every side a power of two from 8 to 1024 (gate T1); save() refuses anything else unless
  allow_any_size (CLI --allow-any-size);
- colour bleeding: every alpha-0 pixel takes the RGB of the nearest visible pixel (per cell for
  flipbooks), so bilinear filtering and mipmaps never pull black into the edges;
- PNG text chunks vfx:kind / vfx:layout / vfx:mode / vfx:tint / vfx:axis / vfx:gen for vfxcheck.
Generators keep a transparent border ring by construction (span <= 0.9 of the canvas); save()
prints a warning when a shape still reaches the ring, and vfxcheck fails it (gate T2).

Grey value roles used by the candy shapes (map them to a palette with --ramp):
  0.14 outline, 0.70 lip, 0.80 shade, 0.88 base, 0.96 light, 1.00 highlight.
"""
from __future__ import annotations

import argparse
import hashlib
import inspect
import io
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

sys.dont_write_bytecode = True       # the skill folder syncs over Google Drive: no __pycache__

import numpy as np
from PIL import Image, ImageDraw
from PIL.PngImagePlugin import PngInfo
from scipy import ndimage

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
import gates  # noqa: E402

OUTLINE_V, LIP_V, SHADE_V, BASE_V, LIGHT_V, HIGHLIGHT_V = 0.14, 0.70, 0.80, 0.88, 0.96, 1.0
SS_OVERRIDE: int | None = None        # set by --ss
INK = "#0B0820"

# icons/STYLE.md section 7 ramps (LIGHT, BASE, SHADE, LIP) for colour textures in grey value roles:
# 0.14 outline -> ink, 0.70 lip, 0.80 shade, 0.88 base, 0.96 light, 1.0 highlight -> white.
CANDY_PALETTES = {
    "gold": ("#FFE98A", "#FFC93C", "#E09A12", "#C77700"),        # STYLE.md gold (coin)
    "pink": ("#FF9CC6", "#FF5C9E", "#D12E74", "#A81E5A"),        # candy pink; lip = dragon wing lip
    # derived with the STYLE.md rule: LIGHT = base 35 % toward white, SHADE about 20 % darker and a
    # little warmer, LIP one step darker than SHADE
    "blue": ("#8BC6FF", "#4DA8FF", "#3E82CC", "#3268A3"),        # RarityRare
    "violet": ("#CCAAFF", "#B07CFF", "#9060CC", "#714DA3"),      # RarityEpic
    "orange": ("#FFC16B", "#FF9F1C", "#E0750A", "#C25A00"),      # RarityLegendary
    "mythic": ("#FFA9D0", "#FF7AB6", "#D0588C", "#A8437A"),      # RarityMythicSolid
}


def candy_ramp(name):
    """Gradient-map string for a CANDY_PALETTES name: ink outline, lip, shade, base, light, white."""
    if name not in CANDY_PALETTES:
        raise ValueError(f"unknown candy palette {name!r} (use {', '.join(CANDY_PALETTES)})")
    light, base, shade, lip = CANDY_PALETTES[name]
    return (f"0:{INK},{OUTLINE_V}:{INK},{LIP_V}:{lip},{SHADE_V}:{shade},{BASE_V}:{base},"
            f"{LIGHT_V}:{light},{HIGHLIGHT_V}:#FFFFFF")


# ------------------------------------------------------------------------------------------
# Core types and helpers
# ------------------------------------------------------------------------------------------
@dataclass
class Tex:
    """A texture in float form. value: HxW grey or HxWx3 colour (0..1); alpha: HxW (0..1)."""
    value: np.ndarray
    alpha: np.ndarray
    meta: dict = field(default_factory=dict)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def ease_out_cubic(t):
    return 1.0 - (1.0 - t) ** 3


def ease_out_back(t, k=1.70158):
    t = t - 1.0
    return 1.0 + (k + 1.0) * t ** 3 + k * t ** 2


def rotate(x, y, deg):
    a = math.radians(deg)
    ca, sa = math.cos(a), math.sin(a)
    return x * ca + y * sa, -x * sa + y * ca


class Canvas:
    """Hi-res sampling grid. Units: 1 unit = half of the shorter output side; y points up.

    Shapes are drawn at `ss`x supersampling and box-filtered down in finish(), so edges get a
    smooth anti-aliased ramp without any blur of the whole image.
    """

    def __init__(self, w, h=None, ss=None):
        h = h or w
        self.w, self.h = int(w), int(h)
        self.ss = int(ss or SS_OVERRIDE or max(1, min(4, 2048 // max(self.w, self.h))))
        W, H = self.w * self.ss, self.h * self.ss
        m = min(self.w, self.h)
        self.unit_px = m / 2.0                  # output px per unit
        self.hunit = m * self.ss / 2.0          # hi-res px per unit
        xs = ((np.arange(W, dtype=np.float32) + 0.5) - W / 2.0) / self.hunit
        ys = (H / 2.0 - (np.arange(H, dtype=np.float32) + 0.5)) / self.hunit
        self.X, self.Y = np.meshgrid(xs, ys)
        self.xmax, self.ymax = W / 2.0 / self.hunit, H / 2.0 / self.hunit

    # coverage of sd <= 0 (sd in units) with an `aa`-output-px ramp
    def cov(self, sd, aa=1.0):
        return np.clip(0.5 - sd * self.unit_px / aa, 0.0, 1.0).astype(np.float32)

    def sdf(self, mask):
        """Signed distance in units (negative inside) of a hi-res boolean mask."""
        if not mask.any():
            return np.full(mask.shape, 1e3, np.float32)
        din = ndimage.distance_transform_edt(mask)
        dout = ndimage.distance_transform_edt(~mask)
        sd = np.where(mask, -(din - 0.5), dout - 0.5)
        return (sd / self.hunit).astype(np.float32)

    def erode(self, mask, r):
        return ndimage.distance_transform_edt(mask) > r * self.hunit

    def dilate(self, mask, r):
        if not mask.any():
            return mask
        return ndimage.distance_transform_edt(~mask) <= r * self.hunit

    def opening(self, mask, r):      # rounds convex corners and tips with radius r
        return self.dilate(self.erode(mask, r), r) if r > 0 else mask

    def closing(self, mask, r):      # rounds concave corners and notches with radius r
        return self.erode(self.dilate(mask, r), r) if r > 0 else mask

    def shift(self, mask, dx, dy):
        """Mask translated by (dx, dy) units (y up); vacated pixels are False."""
        cx, cy = int(round(dx * self.hunit)), int(round(-dy * self.hunit))
        out = np.zeros_like(mask)
        H, W = mask.shape
        ys0, ys1 = max(0, cy), min(H, H + cy)
        xs0, xs1 = max(0, cx), min(W, W + cx)
        out[ys0:ys1, xs0:xs1] = mask[ys0 - cy:ys1 - cy, xs0 - cx:xs1 - cx]
        return out

    def polygon(self, pts):
        """Hi-res boolean mask of a polygon given in units."""
        W, H = self.X.shape[1], self.X.shape[0]
        img = Image.new("L", (W, H), 0)
        px = [(W / 2.0 + x * self.hunit, H / 2.0 - y * self.hunit) for x, y in pts]
        ImageDraw.Draw(img).polygon(px, fill=255)
        return np.asarray(img) > 127

    def finish(self, value, alpha, **meta):
        """Box-filters hi-res value/alpha (premultiplied) down to the output size."""
        ss = self.ss
        alpha = np.asarray(alpha, np.float32)
        if np.isscalar(value):
            value = np.full(alpha.shape, value, np.float32)

        def box(a):
            return a.reshape(self.h, ss, self.w, ss, *a.shape[2:]).mean(axis=(1, 3))

        a = box(alpha)
        if value.ndim == 3:
            v = box(value * alpha[..., None]) / np.maximum(a, 1e-6)[..., None]
            v = np.where(a[..., None] > 1e-6, v, 1.0)
        else:
            v = box(value * alpha) / np.maximum(a, 1e-6)
            v = np.where(a > 1e-6, v, 1.0)
        a = np.where(a < 0.5 / 255.0, 0.0, a)
        return Tex(np.clip(v, 0, 1).astype(np.float32), np.clip(a, 0, 1).astype(np.float32), dict(meta))


def ellipse_sd(X, Y, cx, cy, rx, ry, deg=0.0):
    """Approximate signed distance (units) to an ellipse."""
    x, y = rotate(X - cx, Y - cy, deg)
    k = np.sqrt((x / rx) ** 2 + (y / ry) ** 2)
    return (k - 1.0) * min(rx, ry)


def capsule_sd(X, Y, x0, y0, x1, y1, r):
    px, py = X - x0, Y - y0
    bx, by = x1 - x0, y1 - y0
    h = np.clip((px * bx + py * by) / (bx * bx + by * by), 0, 1)
    return np.hypot(px - bx * h, py - by * h) - r


def fit_span(bbox, span):
    """(scale, cx, cy) that maps a unit-space bbox (x0, y0, x1, y1) to a centred `span`."""
    x0, y0, x1, y1 = bbox
    s = 2.0 * span / max(x1 - x0, y1 - y0)
    return s, (x0 + x1) / 2.0, (y0 + y1) / 2.0


# ------------------------------------------------------------------------------------------
# Candy styling: outline + lit fill + lip crescent + one highlight (icons/STYLE.md recipe)
# ------------------------------------------------------------------------------------------
def candy_style(c: Canvas, body, outline=0.0, shade=True, highlight=True, shift=0.05,
                hl_size=0.16, extent=None, flat=False):
    """Returns (value_hi, alpha_hi) for a body mask: outline (units), lit fill, lip, highlight.

    extent: the shape's half-size in units (for the gradient and highlight sizes); defaults to
    the body's bbox.
    """
    ys, xs = np.nonzero(body)
    if len(xs) == 0:
        raise ValueError("empty body mask")
    X, Y = c.X, c.Y
    bx0, bx1 = X[0, xs.min()], X[0, xs.max()]
    by0, by1 = Y[ys.max(), 0], Y[ys.min(), 0]
    ext = extent or max(bx1 - bx0, by1 - by0) / 2.0
    cx, cy = (bx0 + bx1) / 2.0, (by0 + by1) / 2.0

    full = c.dilate(body, outline) if outline > 0 else body
    alpha = c.cov(c.sdf(full))
    body_cov = c.cov(c.sdf(body)) if outline > 0 else alpha

    if flat:
        body_v = np.full(X.shape, BASE_V, np.float32)
    else:
        gx, gy = cx - 0.3 * ext, cy + 0.3 * ext
        d = np.hypot(X - gx, Y - gy) / (1.5 * ext)
        grad = np.interp(d, [0.0, 0.55, 1.0], [LIGHT_V, BASE_V, SHADE_V]).astype(np.float32)
        if shade:
            k = shift * 2 * ext
            lit = body & c.shift(body, -k, k)
            lit_cov = c.cov(c.sdf(lit))
            body_v = LIP_V * (1 - lit_cov) + grad * lit_cov
        else:
            body_v = grad
    if highlight:
        hr = hl_size * ext
        inset = 0.1 * ext
        room = c.erode(body, hr + inset)
        if room.any():
            yy, xx = np.nonzero(room)
            score = -X[yy, xx] + Y[yy, xx]
            i = int(np.argmax(score))
            px, py = X[yy[i], xx[i]], Y[yy[i], xx[i]]
            px, py = px + 0.25 * (cx - px), py + 0.25 * (cy - py)
            hl = c.cov(ellipse_sd(X, Y, px, py, hr, 0.42 * hr, 30.0))
            body_v = body_v * (1 - 0.9 * hl) + HIGHLIGHT_V * 0.9 * hl
    value = OUTLINE_V * (1 - body_cov) + body_v * body_cov if outline > 0 else body_v
    return value.astype(np.float32), alpha


# ------------------------------------------------------------------------------------------
# Generators. Each returns a Tex. `span` = the shape's longest extent / canvas side.
# ------------------------------------------------------------------------------------------
def glow(size: int = 256, core: float = 0.06, end: float = 0.88, falloff: str = "gauss",
         value_edge: float = 1.0) -> Tex:
    """Soft radial glow: opaque core `core` (fraction of the glow radius), zero alpha by `end`.
    falloff gauss (a halo) or exp (a long haze tail). value_edge < 1 darkens the grey value toward
    the rim, so a --ramp can run from a light core colour to a saturated edge colour (a
    translucent warm glow over a dark dim mixes into brown unless its edge colour is saturated)."""
    c = Canvas(size)
    r = np.hypot(c.X, c.Y) / end
    q = np.clip((r - core) / (1.0 - core), 0.0, None)
    if falloff == "gauss":
        a = np.exp(-4.0 * q * q)
    elif falloff == "exp":
        a = np.exp(-4.5 * q)
    else:
        raise ValueError("falloff must be gauss or exp")
    a = a * (1.0 - smoothstep(0.65, 1.0, r))
    value = 1.0 - (1.0 - value_edge) * np.clip(r, 0, 1)
    return c.finish(value.astype(np.float32), a, kind="glow")


def circle(size: int = 128, radius: float = 0.8, soft: float = 0.4) -> Tex:
    """Soft circle (dust dot): solid to radius*(1-soft), then a smooth edge to `radius`."""
    c = Canvas(size)
    r = np.hypot(c.X, c.Y)
    a = c.cov(r - radius) if soft <= 0 else 1.0 - smoothstep(radius * (1.0 - soft), radius, r)
    return c.finish(1.0, a, kind="sprite")


def _arm(X, Y, length, w0, p, tip_r):
    """Mask of a vertical arm pair: half-width (w0 - tip_r)(1 - t)^p + tip_r, round tip caps."""
    L = max(length - tip_r, 1e-6)
    t = np.clip(np.abs(Y) / L, 0, 1)
    w = (w0 - tip_r) * (1.0 - t) ** p + tip_r
    m = (np.abs(X) <= w) & (np.abs(Y) <= L)
    return m | (np.hypot(X, np.abs(Y) - L) <= tip_r)


def sparkle(size: int = 256, points: int = 4, span: float = 0.86, ratio: float = 1.3,
            arm: float = 0.2, pinch: float = 2.2, core: float = 0.14, halo: float = 0.18,
            halo_alpha: float = 0.35, tip: float = 0.025, hollow: float = 0.0,
            tip_value: float = 0.86, diag: float = 0.55, angle: float = 0.0) -> Tex:
    """4- or 8-point sparkle: thin concave arms (base half-width `arm` of the vertical half
    length, taper exponent `pinch`; vertical `ratio`x horizontal), hot core `core`, one small
    halo (radius `halo` of the span, alpha `halo_alpha`), round tip caps (`tip` of the span).
    hollow > 0 draws only an outline of that width (fraction of the half span)."""
    if halo > gates.HALO_SPAN_MAX or halo_alpha > gates.HALO_ALPHA_MAX:
        raise ValueError(f"gate T11: halo <= {gates.HALO_SPAN_MAX} of the span and alpha <= "
                         f"{gates.HALO_ALPHA_MAX}")
    c = Canvas(size)
    X, Y = rotate(c.X, c.Y, angle)
    b = span
    w0 = arm * b
    tip_r = max(tip * b, 1.2 / c.unit_px)      # cap diameter = tip x full span
    m = _arm(X, Y, b, w0, pinch, tip_r) | _arm(Y, X, b / ratio, w0, pinch, tip_r)
    if points == 8:
        Xr, Yr = rotate(X, Y, 45.0)
        m |= _arm(Xr, Yr, diag * b, 0.5 * w0, pinch, tip_r) | _arm(Yr, Xr, diag * b, 0.5 * w0, pinch, tip_r)
    elif points != 4:
        raise ValueError("points must be 4 or 8")
    r = np.hypot(X, Y)
    core_r = core * b
    m |= r <= core_r
    if hollow > 0:
        m = m & ~c.erode(m, hollow * b)
    shape = c.cov(c.sdf(m))
    value = 1.0 - (1.0 - tip_value) * smoothstep(core_r, b, r)
    alpha = shape
    if halo > 0 and halo_alpha > 0 and hollow <= 0:
        hr = halo * 2.0 * b
        ha = halo_alpha * (1.0 - smoothstep(0.0, 1.0, r / hr))
        value = np.where(shape >= ha, value, 1.0)
        alpha = np.maximum(shape, ha)
    return c.finish(value.astype(np.float32), alpha, kind="sprite")


def _star_points(points, inner, rot=90.0):
    pts = []
    for i in range(points * 2):
        rad = 1.0 if i % 2 == 0 else inner
        ang = math.radians(rot + i * 180.0 / points)
        pts.append((rad * math.cos(ang), rad * math.sin(ang)))
    return pts


def star_mask(c: Canvas, span, points=5, inner=0.5, roundness=0.1, rot=90.0):
    pts = _star_points(points, inner, rot)
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    s, cx, cy = fit_span((min(xs), min(ys), max(xs), max(ys)), span)
    m = c.polygon([((x - cx) * s, (y - cy) * s) for x, y in pts])
    r = roundness * s
    return c.opening(c.closing(m, 0.6 * r), r)


def star(size: int = 256, points: int = 5, span: float = 0.84, inner: float = 0.5,
         roundness: float = 0.1, outline: float = 0.05, shade: bool = True,
         highlight: bool = True) -> Tex:
    """Rounded candy star with optional outline (fraction of the full span), lip and highlight."""
    c = Canvas(size)
    o = outline * 2.0 * span
    body = star_mask(c, span - o, points, inner, roundness)
    v, a = candy_style(c, body, outline=o, shade=shade, highlight=highlight)
    return c.finish(v, a, kind="sprite")


def heart_mask(c: Canvas, span, roundness=0.06):
    s = 1.14 / span
    x, y = c.X * s, c.Y * s + 0.11
    m = (x * x + y * y - 1.0) ** 3 - x * x * y ** 3 <= 0.0
    return c.opening(c.closing(m, roundness * 0.6 * span), roundness * span)


def heart(size: int = 256, span: float = 0.84, roundness: float = 0.06, outline: float = 0.05,
          shade: bool = True, highlight: bool = True) -> Tex:
    """Candy heart (implicit curve) with optional outline, lip and highlight."""
    c = Canvas(size)
    o = outline * 2.0 * span
    body = heart_mask(c, span - o, roundness)
    v, a = candy_style(c, body, outline=o, shade=shade, highlight=highlight)
    return c.finish(v, a, kind="sprite")


def ring(size: int = 512, radius: float = 0.86, width: float = 0.03, inner_soft: float = 0.6,
         outer_soft: float = 0.0, value_in: float = 0.85, outline: float = 0.0) -> Tex:
    """Ring/shockwave: outer radius `radius`, stroke `width` of the diameter (thin 0.02-0.04,
    thick soft 0.10-0.15); hard outer edge unless outer_soft > 0, soft inner edge. outline > 0
    paints the outer `outline` share of the stroke dark (value 0.14) so it reads on bright ground."""
    c = Canvas(size)
    r = np.hypot(c.X, c.Y)
    Ro = radius
    w = width * 2.0 * Ro
    Ri = Ro - w
    outer = c.cov(r - Ro) if outer_soft <= 0 else 1.0 - smoothstep(Ro - outer_soft * w, Ro, r)
    inner = smoothstep(Ri, Ri + inner_soft * w, r) if inner_soft > 0 else c.cov(Ri - r)
    value = value_in + (1.0 - value_in) * np.clip((r - Ri) / w, 0, 1)
    if outline > 0:
        ow = max(outline * w, 1.5 / c.unit_px)
        dark = c.cov(-(r - (Ro - ow)))          # 1 outside Ro - ow
        value = value * (1 - dark) + OUTLINE_V * dark
    return c.finish(value.astype(np.float32), outer * inner, kind="sprite")


PUFF_LOBES = [(0.0, 0.0, 1.0), (1.05, -0.15, 0.68), (-0.95, -0.25, 0.6), (0.45, 0.8, 0.62),
              (-0.45, 0.62, 0.48), (1.65, -0.4, 0.36)]


def puff_layout(seed=5, lobes=6):
    rng = np.random.default_rng(seed)
    out = []
    for i, (x, y, r) in enumerate(PUFF_LOBES[:lobes]):
        j = 0 if i == 0 else 1
        out.append((x + j * rng.uniform(-0.08, 0.08), y + j * rng.uniform(-0.08, 0.08),
                    r * (1 + j * rng.uniform(-0.08, 0.08))))
    return out


def puff_mask(c: Canvas, lobes, span, scale=1.0, dy=0.0, shrink=None, bites=(), fit=None):
    """Mask of circles `lobes` [(x, y, r)] scaled so the bbox of `fit` (default: the lobes) spans
    `span` of the canvas; returns (mask, scale)."""
    ref = fit or lobes
    x0 = min(x - r for x, y, r in ref)
    x1 = max(x + r for x, y, r in ref)
    y0 = min(y - r for x, y, r in ref)
    y1 = max(y + r for x, y, r in ref)
    s, cx, cy = fit_span((x0, y0, x1, y1), span)
    s *= scale
    m = np.zeros(c.X.shape, bool)
    for i, (x, y, r) in enumerate(lobes):
        rr = r * (shrink[i] if shrink is not None else 1.0)
        if rr > 0:
            m |= np.hypot(c.X - (x - cx) * s, c.Y - ((y - cy) * s + dy)) <= rr * s
    for bx, by, br in bites:
        if br > 0:
            m &= np.hypot(c.X - (bx - cx) * s, c.Y - ((by - cy) * s + dy)) > br * s
    return m, s


def puff(size: int = 256, span: float = 0.84, seed: int = 5, lobes: int = 6, soft: float = 1.5,
         shade: bool = True, shade_value: float = 0.86, band: float = 0.16,
         outline: float = 0.0) -> Tex:
    """Cartoon puff: clustered circles in 3+ sizes, mass off-centre, soft edge (`soft` px),
    two-tone shading (lit 1.0, bottom band `shade_value`), optional outline."""
    c = Canvas(size)
    o = outline * 2.0 * span
    body, _ = puff_mask(c, puff_layout(seed, lobes), span - o)
    return c.finish(*_puff_style(c, body, span, soft, shade, shade_value, band, o), kind="sprite")


def _puff_style(c, body, span, soft, shade, shade_value, band, o=0.0):
    full = c.dilate(body, o) if o > 0 else body
    alpha = c.cov(c.sdf(full), aa=max(1.0, soft))
    value = np.ones(body.shape, np.float32)
    if shade:
        k = band * 2.0 * span
        lit = body & c.shift(body, 0.0, k)
        lit_cov = c.cov(c.sdf(lit), aa=1.5)
        value = shade_value * (1 - lit_cov) + 1.0 * lit_cov
    if o > 0:
        bc = c.cov(c.sdf(body))
        value = OUTLINE_V * (1 - bc) + value * bc
    return value.astype(np.float32), alpha


def fft_noise(h, w, scale=4.0, beta=1.8, seed=1):
    """Tileable (periodic) noise in 0..1 with features about `scale` per image side."""
    rng = np.random.default_rng(seed)
    ky = np.fft.fftfreq(h) * h
    kx = np.fft.fftfreq(w) * w
    K = np.hypot(ky[:, None], kx[None, :])
    amp = np.where(K > 0, (np.maximum(K, 1e-6) / scale) ** (-beta), 0.0)
    amp *= 1.0 - np.exp(-((K / (scale * 0.5)) ** 4))
    phase = np.exp(2j * np.pi * rng.random((h, w)))
    f = np.real(np.fft.ifft2(amp * phase))
    lo, hi = np.percentile(f, [1, 99])
    return np.clip((f - lo) / (hi - lo + 1e-9), 0, 1).astype(np.float32)


def noise(size: int = 256, scale: float = 4.0, beta: float = 1.8, seed: int = 1,
          erode: float = -1.0, radial: bool = False) -> Tex:
    """Noise/erosion mask. Tileable in both axes (kind tile) unless --radial (a sprite with a
    radial window). erode in 0..1 thresholds the noise into hard-ish blobs (bake erosion
    steps into flipbook frames: Roblox particles have no erosion shader)."""
    n = fft_noise(size, size, scale, beta, seed)
    a = n if erode < 0 else smoothstep(erode - 0.06, erode + 0.06, n)
    if radial:
        c = Canvas(size, ss=1)
        a = a * (1.0 - smoothstep(0.55, 0.88, np.hypot(c.X, c.Y)))
        return Tex(np.ones_like(a), a.astype(np.float32), dict(kind="sprite"))
    return Tex(np.ones_like(a), a.astype(np.float32), dict(kind="tile"))


def _noise1d(n, cycles, seed):
    rng = np.random.default_rng(seed)
    k = np.fft.fftfreq(n) * n
    amp = np.where((np.abs(k) >= cycles) & (np.abs(k) <= cycles * 4), 1.0 / np.maximum(np.abs(k), 1), 0)
    f = np.real(np.fft.ifft(amp * np.exp(2j * np.pi * rng.random(n))))
    return ((f - f.min()) / (f.max() - f.min() + 1e-9)).astype(np.float32)


def strip(width: int = 128, length: int = 512, axis: str = "v", core: float = 0.14,
          soft: float = 0.66, variation: float = 0.3, wiggle: float = 0.0, cycles: int = 2,
          seed: int = 3, edge_value: float = 0.86) -> Tex:
    """Beam/Trail strip, seamless along its length. axis v = length runs along the image's
    vertical axis (what the official beam texture uses; confirm in Studio), h = horizontal.
    Across the width: hard core `core`, soft falloff `soft`, 2+ px transparent at both edges."""
    c = Canvas(width, length)
    margin_units = (2.0 + 1.0) / c.unit_px
    xm = c.xmax - margin_units
    Hh = c.X.shape[0]
    n1 = _noise1d(Hh, cycles, seed)          # periodic over the full length: seamless wrap
    n2 = _noise1d(Hh, cycles, seed + 1)
    dx = (wiggle * (n2 - 0.5))[:, None]
    u = np.abs(c.X - dx) / xm
    a = (1.0 - smoothstep(core, core + soft, u)) * ((1.0 - variation) + variation * n1[:, None])
    a = np.where(u >= 1.0, 0.0, a)
    value = 1.0 - (1.0 - edge_value) * np.clip(u, 0, 1)
    t = c.finish(value.astype(np.float32), a, kind="strip", axis=axis)
    if axis == "h":
        t = Tex(t.value.T.copy(), t.alpha.T.copy(), t.meta)
    elif axis != "v":
        raise ValueError("axis must be v or h")
    return t


def streak(size: int = 256, span: float = 0.86, width: float = 0.08, taper: float = 0.25,
           gamma: float = 1.4, tail_value: float = 0.8) -> Tex:
    """Tapered streak sprite with a bright rounded head at the top, width <= 10 % of length."""
    if width > 0.1:
        raise ValueError("streak width must be <= 0.1 of its length")
    c = Canvas(size)
    L = 2.0 * span
    t = np.clip((c.Y + span) / L, 0, 1)
    hw = 0.5 * width * L * (taper + (1.0 - taper) * t)
    m = (np.abs(c.X) <= hw) & (c.Y >= -span) & (c.Y <= span - 0.5 * width * L)
    m |= np.hypot(c.X, c.Y - (span - 0.5 * width * L)) <= 0.5 * width * L
    a = c.cov(c.sdf(m)) * np.clip(t, 0, 1) ** gamma
    value = tail_value + (1.0 - tail_value) * t
    return c.finish(value.astype(np.float32), a, kind="sprite")


def rays(size: int = 512, count: int = 12, r0: float = 0.2, length: float = 0.9, short: float = 0.8,
         root_w: float = 0.07, tip_r: float = 0.01, fade_from: float = 0.7, jitter: float = 0.06,
         seed: int = 3, inner_soft: float = 0.05, tone2: float = 0.8, colors: str = "", aa: float = 1.0) -> Tex:
    """UI sunburst of `count` (8-16) tapered spikes with real transparent gaps and an empty
    centre: each spike starts at r0 (hidden behind the icon) `root_w` wide (units) and narrows in a
    straight line to a rounded point of radius `tip_r` at its tip, so every ray ends by width;
    long (`length`) and short (`short` x length) spikes alternate. Alpha is 1 from the root and
    falls smoothly from `fade_from` of the spike's length to 0 at the tip: light, not an opaque
    petal (gate T17). Colour: grey (1.0 at the root -> tone2 at the tip) for tinting, or colour-
    baked along every spike from `colors`, comma-separated stops from root to tip (e.g. white,
    light pink, hot pink, berry): the colour deepens where the alpha falls, so a half-transparent
    tip over a dark dim stays saturated (gate R20)."""
    if not 8 <= count <= 16:
        raise ValueError("count must be 8..16")
    if not 0.0 < r0 < length <= 0.9:
        raise ValueError("need 0 < r0 < length <= 0.9 (the border ring, T2)")
    if not 0.5 <= short <= 1.0:
        raise ValueError("short must be 0.5..1 of the length")
    pitch_root = 2 * math.pi * r0 / count
    if not 0.0 < root_w <= 0.8 * pitch_root:
        raise ValueError(f"root_w must be 0..{0.8 * pitch_root:.3f} (0.8 of the pitch at r0: real gaps)")
    if not 0.0 <= fade_from < 1.0:
        raise ValueError("fade_from must be 0..1")
    stops = [s_.strip() for s_ in colors.split(",") if s_.strip()] if colors else []
    if len(stops) == 1:
        raise ValueError("colour-baked rays need 2+ --colors stops (root -> tip)")
    c = Canvas(size)
    r = np.hypot(c.X, c.Y)
    rng = np.random.default_rng(seed)
    step = 2 * math.pi / count
    alpha = np.zeros(r.shape, np.float32)
    tpar = np.zeros(r.shape, np.float32)                                 # 0 root .. 1 tip, per pixel
    for k in range(count):
        ang = k * step + rng.uniform(-jitter, jitter) * step
        x, y = rotate(c.X, c.Y, math.degrees(ang))                       # spike k along +y
        L = length * (1.0 if k % 2 == 0 else short)
        yc = L - tip_r                                                   # centre of the rounded tip
        hw = tip_r + (0.5 * root_w - tip_r) * np.clip((yc - y) / max(yc - r0, 1e-6), 0.0, 1.0)
        shaft = np.where((y >= r0) & (y <= yc), np.abs(x) - hw, 1e3)
        capd = np.where(y > yc, np.hypot(x, y - yc) - tip_r, 1e3)
        cov = c.cov(np.minimum(shaft, capd), aa)
        tt = np.clip((y - r0) / max(L - r0, 1e-6), 0.0, 1.0)
        a = cov * (1.0 - smoothstep(fade_from, 1.0, tt)) * smoothstep(r0, r0 + inner_soft, r)
        take = a > alpha
        alpha = np.where(take, a, alpha)
        tpar = np.where(take, tt, tpar)
    if stops:
        cols = np.stack([parse_hex(h) for h in stops])
        pos = np.linspace(0.0, 1.0, len(stops))
        value = np.stack([np.interp(tpar, pos, cols[:, ch]) for ch in range(3)], axis=-1).astype(np.float32)
        return c.finish(value, alpha, kind="ui")
    value = 1.0 - (1.0 - tone2) * tpar
    return c.finish(value.astype(np.float32), alpha, kind="ui")


def shine(size: int = 256, angle: float = 22.0, width: float = 0.3, edge_alpha: float = 0.6,
          second: float = 0.3, gap: float = 0.1, second_alpha: float = 0.8, reach: float = 0.8,
          aa: float = 1.5) -> Tex:
    """UI shine sweep: a band slanted `angle` deg (baked in, so the ImageLabel needs no
    Rotation and ClipsDescendants still clips it). The band is full strength over the middle
    `reach` of the canvas height (0.8 = 0.1 to 0.9), so at 1 button height or more it crosses
    the whole button; its long sides end crisply (`aa` px); inside, alpha falls from 1 at the
    centre line to `edge_alpha` at the sides. A thinner second band follows. width = band width
    / canvas width."""
    c = Canvas(size)
    th = math.radians(angle)
    u = c.X * math.cos(th) - c.Y * math.sin(th)        # across the band
    hw = width
    au = np.abs(u)
    main = (1.0 - (1.0 - edge_alpha) * np.clip(au / hw, 0, 1) ** 2) * np.clip(0.5 + (hw - au) * c.unit_px / aa, 0, 1)
    hw2 = second * hw
    uo = hw + 2 * gap + hw2
    a2 = np.abs(u - uo)
    sec = ((1.0 - (1.0 - edge_alpha) * np.clip(a2 / hw2, 0, 1) ** 2)
           * np.clip(0.5 + (hw2 - a2) * c.unit_px / aa, 0, 1) * second_alpha) if second > 0 else 0.0
    ends = np.clip(0.5 + (reach - np.abs(c.Y)) * c.unit_px / aa, 0, 1)    # crisp cut at +-reach
    ends = ends * np.clip(0.5 + (0.9 - np.abs(c.X)) * c.unit_px / aa, 0, 1)   # clear of the T2 ring
    a = np.maximum(main, sec) * ends
    return c.finish(1.0, a, kind="ui")


def confetti_mask(c: Canvas, shape, span):
    X, Y = c.X, c.Y
    if shape == "strip":
        hl = span / (math.cos(math.radians(25)) + math.sin(math.radians(25)) / 2.4)
        rw = hl / 2.4
        x, y = rotate(X, Y, 25.0)
        q = np.maximum(np.abs(x) - (hl - 0.35 * rw), 0), np.maximum(np.abs(y) - 0.65 * rw, 0)
        return np.hypot(*q) <= 0.35 * rw
    if shape == "star":
        return star_mask(c, span, 5, 0.52, 0.12)
    if shape == "disc":
        return np.hypot(X, Y) <= 0.62 * span
    if shape == "candy":
        body = ((X / (0.5 * span)) ** 2 + (Y / (0.36 * span)) ** 2) <= 1.0
        wing = c.polygon([(0.3 * span, 0.0), (span, 0.36 * span), (span, -0.36 * span)])
        wing |= c.polygon([(-0.3 * span, 0.0), (-span, 0.36 * span), (-span, -0.36 * span)])
        return c.opening(c.closing(body | wing, 0.05 * span), 0.07 * span)
    if shape == "heart":
        return heart_mask(c, span, 0.08)
    raise ValueError(f"unknown confetti shape {shape}")


def confetti(size: int = 256, shapes: str = "strip,star,candy,disc", span: float = 0.78,
             outline: float = 0.0, grid: int = 2, style: str = "tint", lip: float = 0.8) -> Tex:
    """Confetti variant sheet (grid x grid cells, one shape each: strip, star, candy, disc,
    heart). Use FlipbookLayout Grid2x2 + FlipbookStartRandom + FlipbookFramerate 0 so every
    particle keeps one random shape; in UI, crop a cell with ImageRectOffset/ImageRectSize.
    style tint (default): the lit body is grey 1.0, so Color gives exactly the palette colour,
    with a `lip` crescent below it (tinting can only darken: a body below 1.0 turns a gold tint
    mustard); style candy: the full value-role candy look for a --ramp colour texture.
    outline > 0 (share of the span): an ink band around each piece. In style tint the ink is grey
    0.14, which stays near-black under any Color, so tinted pieces keep a dark edge on bright
    scenes (gate R15)."""
    if f"{grid}x{grid}" not in gates.FLIPBOOK_GRIDS:
        raise ValueError("grid must be 2, 4 or 8")
    names = [s.strip() for s in shapes.split(",") if s.strip()]
    if len(names) != grid * grid:
        raise ValueError(f"{grid}x{grid} sheet needs {grid * grid} shapes")
    if style not in ("tint", "candy"):
        raise ValueError("style must be tint or candy")
    cell = size // grid
    frames = []
    for name in names:
        c = Canvas(cell)
        o = outline * 2.0 * span
        body = confetti_mask(c, name, span - o)
        if style == "tint" and outline > 0:
            body = confetti_mask(c, name, span - 2 * o)
            v, a = candy_style(c, body, outline=o, shade=True, highlight=True, shift=0.07, hl_size=0.2)
        else:
            ys, xs = np.nonzero(body)
            ext = max(np.ptp(c.X[0, xs]), np.ptp(c.Y[ys, 0])) / 2.0
            k = 0.07 * 2 * ext
            lit = body & c.shift(body, -k, k)
            lit_cov = c.cov(c.sdf(lit))
            v = (lip * (1 - lit_cov) + 1.0 * lit_cov).astype(np.float32)
            sd = c.sdf(body)
            a = c.cov(sd)
            if outline > 0:                   # ink band of width o around the body
                a = c.cov(sd - o)
                ink = 1.0 - c.cov(sd)
                v = (v * (1 - ink) + OUTLINE_V * ink).astype(np.float32)
        frames.append(c.finish(v, a))
    return layout(frames, grid, mode="Static")


# ------------------------------------------------------------------------------------------
# Flipbooks
# ------------------------------------------------------------------------------------------
def layout(frames, grid, mode="OneShot", **meta):
    """Lays frames left-to-right, top-to-bottom on a grid x grid sheet (Roblox frame order)."""
    if f"{grid}x{grid}" not in gates.FLIPBOOK_GRIDS:
        raise ValueError("grid must be 2, 4 or 8")
    if len(frames) != grid * grid:
        raise ValueError(f"need {grid * grid} frames, got {len(frames)}")
    cell = frames[0].alpha.shape[0]
    colour = frames[0].value.ndim == 3
    shape = (cell * grid, cell * grid) + ((3,) if colour else ())
    value = np.ones(shape, np.float32)
    alpha = np.zeros((cell * grid, cell * grid), np.float32)
    for i, f in enumerate(frames):
        r, q = divmod(i, grid)
        value[r * cell:(r + 1) * cell, q * cell:(q + 1) * cell] = f.value
        alpha[r * cell:(r + 1) * cell, q * cell:(q + 1) * cell] = f.alpha
    return Tex(value, alpha, dict(kind="flipbook", layout=f"{grid}x{grid}", mode=mode, **meta))


def fb_ring(size: int = 1024, grid: int = 2, radius: float = 0.86, w0: float = 0.42,
            w1: float = 0.1, thin: float = 1.6, inner_soft: float = 0.45, segments: int = 7,
            arc_fill: float = 0.5, arc_w: float = 0.07, rim: float = 0.012, inner_rim: float = 0.0,
            rim_follow: bool = False, arc_fade: bool = True, core: float = 0.0, crest: float = 0.0,
            arc_rims: bool = True, seed: int = 4) -> Tex:
    """OneShot flipbook of a ground ring that ends by shape, never ink: every frame has the same
    outer radius `radius` (the particle's Size does the expansion), so consecutive frames nest
    (each lies inside the one before) and FlipbookBlendFrames true only smooths the thinning (gate
    T7 nesting). Frames before the last: a band that thins from w0 (the pop, hollow centre) to
    w1 (w1 + (w0 - w1) (1 - t) ** thin); its grey runs 0.70 (a `rim` of the hue's darkest shade
    at the outer edge, for contrast on bright ground) -> 0.88 -> 1.0 (a white core line) ->
    0.96 at the soft inner edge, so with a candy --ramp the ring is LIP / BASE / white / LIGHT
    and lights the ground (gate R21). inner_rim > 0 adds the same darkest-shade rim on the inner
    edge (use a small inner_soft): a light band between two thin rims keeps its silhouette
    contrast on a light ground (R15) while its mass stays light. rim_follow scales both rims with
    the frame's band width (rim x w / w0), so the dark share stays the same as the band thins
    (R21). arc_rims false leaves both rims off the last frame: thin arcs are mostly rim, so
    rimmed arcs darken the ground under a wide ring (R21) as it ends, while the rimmed band
    before them carries the contrast at the peak (R15 is judged at the peak). core > 0 draws the band as hard candy stripes instead of a gradient: BASE for the
    outer 20 %, a white core `core` wide, then LIGHT, with anti-aliased steps. A ring shown at
    partial opacity needs this: pure white and a saturated light hue both survive 20 % of grass
    or lavender showing through, but the pale-to-white blend between them turns grey (R20), and
    the white core keeps the ring lighter than the ground (R21). crest > 0 (instead of core): a
    bright leading edge: white for the outer `crest` of the band (inside the rim), then BASE to
    60 %, then LIGHT to the soft inner edge, so the band reads as a wave front moving out, not as a
    flat object rimmed on both sides (keep inner_rim 0). Last frame: `segments` arcs covering
    `arc_fill` of the circumference, `arc_w` wide, each tapering to nothing (no caps; the arc mask
    is applied after the anti-aliasing, so no hairline of the rim joins the arcs: gate T16);
    arc_fade also fades their alpha at both ends, which only suits FlipbookBlendFrames true (a
    translucent end over a light ground is mud, R20).
    512 px cells (a 1024 2x2 sheet) keep a ring shown up to 1024 px at 1080p within the 2x
    magnification gate (T13)."""
    if f"{grid}x{grid}" not in gates.FLIPBOOK_GRIDS:
        raise ValueError("grid must be 2, 4 or 8")
    if core > 0 and crest > 0:
        raise ValueError("use core (a white core line) or crest (a white leading edge), not both")
    n, cell = grid * grid, size // grid
    rng = np.random.default_rng(seed)
    frames = []
    Ro = radius
    if arc_w > w1:
        raise ValueError("arc_w must be <= w1 (the arcs nest inside the last band)")
    for i in range(n):
        c = Canvas(cell)
        r = np.hypot(c.X, c.Y)
        last = i == n - 1
        t = i / max(1, n - 2)
        w = arc_w if last else w1 + (w0 - w1) * (1.0 - t) ** thin
        Ri = Ro - w
        a = c.cov(r - Ro) * smoothstep(Ri, Ri + inner_soft * w, r)
        if last:                                  # tapered arcs: width and alpha go to 0 at both ends
            th = (np.arctan2(c.Y, c.X) + 2 * math.pi) % (2 * math.pi)
            pitch = 2 * math.pi / segments
            off = rng.uniform(0, pitch)
            u = ((th - off) % pitch) / (pitch * arc_fill)     # 0..1 along an arc, > 1 in the gap
            prof = np.where(u <= 1.0, np.sin(np.pi * np.clip(u, 0, 1)), 0.0)
            wl = np.maximum(w * prof ** 0.6, 1e-4)            # local width: 0 at the ends
            ril = Ro - wl
            q = np.clip((r - ril) / (inner_soft * wl), 0.0, 1.0)
            # the gap mask multiplies the anti-aliased edge too (a width of 0 still leaves the outer
            # edge's half-pixel ramp): alpha reaches 0 within the last 8 % of each arc's profile
            a = (c.cov(r - Ro) * q * q * (3.0 - 2.0 * q) * smoothstep(0.0, 0.08, prof)
                 * (smoothstep(0.0, 0.35, prof) if arc_fade else 1.0))
        band = np.clip((Ro - r) / max(w, 1e-6), 0.0, 1.0)     # 0 outer edge .. 1 inner edge
        if core > 0:                                          # hard stripes: BASE | white | LIGHT
            s1, s2 = c.cov(r - (Ro - 0.2 * w)), c.cov(r - (Ro - (0.2 + core) * w))
            value = BASE_V * (1.0 - s1) + HIGHLIGHT_V * (s1 - s2) + LIGHT_V * s2
        elif crest > 0:                                       # bright leading edge: white | BASE | LIGHT
            s1, s2 = c.cov(r - (Ro - crest * w)), c.cov(r - (Ro - 0.6 * w))
            value = HIGHLIGHT_V * (1.0 - s1) + BASE_V * (s1 - s2) + LIGHT_V * s2
        else:
            value = np.interp(band, [0.0, 0.3, 0.55, 1.0], [BASE_V, HIGHLIGHT_V, LIGHT_V, LIGHT_V])
        k = w / w0 if rim_follow else 1.0
        if rim > 0 and (arc_rims or not last):                # crisp rim in the hue's darkest shade
            rim_cov = c.cov((Ro - rim * k) - r)
            value = LIP_V * rim_cov + value * (1.0 - rim_cov)
        if inner_rim > 0 and (rim_follow or not last) and (arc_rims or not last):   # inner edge (without rim_follow
            ri = ril if last else Ro - w                      # the arcs keep only the outer rim)
            in_cov = c.cov(r - (ri + inner_rim * k))
            value = LIP_V * in_cov + value * (1.0 - in_cov)
        frames.append(c.finish(value.astype(np.float32), a.astype(np.float32)))
    return layout(frames, grid, mode="OneShot")


def fb_puff(size: int = 512, grid: int = 4, span: float = 0.62, seed: int = 5,
            soft: float = 1.5, shade_value: float = 0.86, band: float = 0.16,
            outline: float = 0.0, billow: float = 0.08, drift: float = 0.55,
            pieces: int = 4) -> Tex:
    """OneShot flipbook: a cartoon puff grows (the first 25 % of frames, from half size), holds
    with a gentle billow (lobes swell and shift by `billow`, 25 %), then splits (50 %): its
    lobes fall into `pieces` (3-5) separate little clouds in three sizes that drift apart from
    the centre by `drift` (layout units), shrink and thin their outline, so the poof ends as a few
    puffs leaving, not as one shrinking bubble. The last frame is <= 25 % of the peak area; no
    two neighbouring frames are near duplicates (gate T7). Show it with FlipbookBlendFrames
    false: grow and split frames do not nest, and a crossfade ghosts the rim (T7 nesting).
    `span` leaves room for the drift inside the cell. 512 px (128 px cells) is enough for a
    poof shown at <= 256 px on a 1080p capture."""
    if not 3 <= pieces <= 5:
        raise ValueError("pieces must be 3..5")
    if f"{grid}x{grid}" not in gates.FLIPBOOK_GRIDS:
        raise ValueError("grid must be 2, 4 or 8")
    n, cell = grid * grid, size // grid
    g_n = max(1, n // 4)                 # grow frames
    h_n = max(1, n // 4)                 # hold frames
    b_n = n - g_n - h_n                  # break-up frames
    lobes = puff_layout(seed)
    rng = np.random.default_rng(seed + 11)
    tot = sum(r * r for x, y, r in lobes)
    mx = sum(x * r * r for x, y, r in lobes) / tot
    my = sum(y * r * r for x, y, r in lobes) / tot
    # split: every lobe joins the piece whose direction (evenly spaced from a random start) is
    # closest to the lobe's direction from the centroid; the central lobe is cut into `pieces`
    start = rng.uniform(0, 2 * math.pi)
    dirs = [start + 2 * math.pi * p / pieces for p in range(pieces)]
    sizes = [1.0, 0.75, 0.55, 0.75, 0.55][:pieces]            # three sizes of little cloud
    phases = rng.uniform(0, 2 * math.pi, len(lobes))
    centre = max(range(len(lobes)), key=lambda k: lobes[k][2])
    frames = []
    for i in range(n):
        c = Canvas(cell)
        o_full = max(outline * 2.0 * span, 1.5 / c.unit_px) if outline > 0 else 0.0
        if i < g_n:                                       # grow: half size -> overshoot -> 1
            q = i / g_n
            s = 0.5 + 0.56 * ease_out_cubic(q) - 0.06 * float(smoothstep(0.75, 1.0, q))
            lb = [(x, y, r) for x, y, r in lobes]
            o = o_full
        elif i < g_n + h_n:                               # hold: billow in place
            j = (i - g_n + 1) / h_n
            s = 1.0
            wob = [billow * math.sin(2 * math.pi * j + phases[k]) for k in range(len(lobes))]
            lb = [(x + 0.5 * wob[k] * r, y + 0.5 * wob[(k + 2) % len(lobes)] * r, r * (1 + wob[k]))
                  for k, (x, y, r) in enumerate(lobes)]
            o = o_full
        else:                                             # split into little clouds that drift apart
            b = (i - g_n - h_n + 1) / b_n                 # 0 < b <= 1
            s = 1.0
            e = b                                         # linear: every split frame moves on (T7)
            # the cloud's own lobes melt away over the first half of the split (so the first split
            # frame still has the cloud's outline) while the pieces leave it
            melt = max(0.0, 1.0 - 2.2 * e)
            lb = [(x, y, r * melt) for x, y, r in lobes if r * melt >= 0.3]   # no tiny leftover bubbles
            big = lobes[centre][2]
            for p, d in enumerate(dirs):
                # a piece is a mini cloud (a main lobe and two smaller ones on its top) that starts
                # inside the big cloud (the pieces' union is the cloud with dents) and leaves it
                pr = big * sizes[p] * (0.78 - 0.5 * e)
                dist = big * (0.45 + 0.1 * sizes[p]) + drift * e * (1.2 - 0.3 * sizes[p])
                px_, py_ = mx + math.cos(d) * dist, my + 0.15 * big + math.sin(d) * dist * 0.8
                lb += [(px_, py_, pr), (px_ - 0.45 * pr, py_ + 0.35 * pr, 0.7 * pr),
                       (px_ + 0.42 * pr, py_ + 0.3 * pr, 0.6 * pr)]
            o = max(o_full * (1.0 - 0.45 * e), 1.5 / c.unit_px) if outline > 0 else 0.0
        # the layout is fitted to `span` from the undrifted lobes, so every frame shares one scale
        body, _ = puff_mask(c, lb, span - o_full, scale=s, dy=0.0,
                            fit=[(x, y, r) for x, y, r in lobes])
        if not body.any():
            raise ValueError("puff frame is empty")
        v, a = _puff_style(c, body, span, soft, True, shade_value, band, o)
        frames.append(c.finish(v, a))
    return layout(frames, grid, mode="OneShot")


def fb_twinkle(size: int = 512, grid: int = 2, span: float = 0.84,
               scales: str = "0.45,0.65,0.85,1.0", halo_from: int = 2) -> Tex:
    """PingPong/Loop flipbook of a 4-point sparkle growing (scales per frame); halo only on the
    frames from index `halo_from`. At FlipbookFramerate f the PingPong cycle is 2*(n-1)/f s."""
    if f"{grid}x{grid}" not in gates.FLIPBOOK_GRIDS:
        raise ValueError("grid must be 2, 4 or 8")
    sc = [float(s) for s in scales.split(",")]
    if len(sc) != grid * grid:
        raise ValueError(f"{grid}x{grid} needs {grid * grid} scales")
    cell = size // grid
    frames = [sparkle(cell, span=span * s, halo=0.16 if i >= halo_from else 0.0)
              for i, s in enumerate(sc)]
    return layout(frames, grid, mode="PingPong")


# ------------------------------------------------------------------------------------------
# Hand-drawn SVG through headless Chrome (like icons/render.sh)
# ------------------------------------------------------------------------------------------
CHROME = os.environ.get("CHROME", r"C:\Program Files\Google\Chrome\Application\chrome.exe")


def svg(src: str = "", size: int = 256, height: int = 0, grey: bool = True, kind: str = "sprite",
        ss: int = 2) -> Tex:
    """Renders a hand-drawn SVG (with a viewBox) at size x height via headless Chrome at ss x,
    box-filters it down, and (grey) converts it to a tintable grey value (Rec.709 luma)."""
    if not src:
        raise ValueError("--src is required")
    W, H = size * ss, (height or size) * ss
    text = Path(src).read_text(encoding="utf-8")
    text = "\n".join(line for line in text.splitlines() if not line.startswith("<?xml"))
    tmp = Path(tempfile.mkdtemp(prefix="vfxsvg"))   # system temp folder, removed below
    try:
        html = tmp / "page.html"
        html.write_text("<html><head><style>html,body{margin:0;background:transparent}"
                        f"svg{{display:block;width:{W}px;height:{H}px}}</style></head><body>"
                        f"{text}</body></html>", encoding="utf-8")
        shot = tmp / "shot.png"
        subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                        "--default-background-color=00000000", f"--window-size={W},{H}",
                        "--force-device-scale-factor=1", f"--user-data-dir={tmp / 'profile'}",
                        f"--screenshot={shot}", html.as_uri()],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120)
        if not shot.exists():
            raise RuntimeError("Chrome produced no screenshot (set CHROME=path)")
        im = np.asarray(Image.open(shot).convert("RGBA"), np.float32) / 255.0
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    if im.shape[:2] != (H, W):
        raise RuntimeError(f"screenshot is {im.shape[1]}x{im.shape[0]}, expected {W}x{H}")
    a = im[..., 3]
    rgb = im[..., :3]

    def box(x):
        return x.reshape(H // ss, ss, W // ss, ss, *x.shape[2:]).mean(axis=(1, 3))

    ao = box(a)
    v = box(rgb * a[..., None]) / np.maximum(ao, 1e-6)[..., None]
    if grey:
        v = v @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    ao = np.where(ao < 0.5 / 255.0, 0.0, ao)
    return Tex(np.clip(v, 0, 1).astype(np.float32), ao.astype(np.float32),
               dict(kind=kind, bleed_min_alpha=16))


GENERATORS = {
    "glow": glow, "circle": circle, "sparkle": sparkle, "star": star, "heart": heart,
    "ring": ring, "puff": puff, "noise": noise, "strip": strip, "streak": streak,
    "rays": rays, "shine": shine, "confetti": confetti, "fb-ring": fb_ring,
    "fb-puff": fb_puff, "fb-twinkle": fb_twinkle, "svg": svg,
}


# ------------------------------------------------------------------------------------------
# Colour, bleed and save
# ------------------------------------------------------------------------------------------
def parse_hex(h):
    """'#RRGGBB' -> float RGB 0..1; ValueError with a one-line message otherwise."""
    t = str(h).strip().lstrip("#")
    if len(t) != 6 or any(ch not in "0123456789abcdefABCDEF" for ch in t):
        raise ValueError(f"colour {h!r} is not #RRGGBB")
    return np.array([int(t[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255.0


def parse_ramp(text):
    """'0.14:#5A3300,0.7:#C77700,1:#FFFFFF' -> (positions, Nx3 colours)."""
    stops = []
    for part in text.split(","):
        bits = part.split(":")
        if len(bits) != 2:
            raise ValueError(f"ramp {text!r}: expected pos:#RRGGBB,pos:#RRGGBB,... (or candy:"
                             + "|".join(CANDY_PALETTES) + ")")
        try:
            pos = float(bits[0])
        except ValueError:
            raise ValueError(f"ramp {text!r}: position {bits[0]!r} is not a number") from None
        stops.append((pos, parse_hex(bits[1])))
    if len(stops) < 2:
        raise ValueError(f"ramp {text!r}: needs at least 2 stops")
    stops.sort(key=lambda s: s[0])
    return np.array([s[0] for s in stops], np.float32), np.stack([s[1] for s in stops])


def apply_ramp(value, ramp):
    pos, cols = parse_ramp(ramp) if isinstance(ramp, str) else ramp
    return np.stack([np.interp(value, pos, cols[:, ch]) for ch in range(3)], axis=-1).astype(np.float32)


def bleed(rgb8, a8, cells=1, min_alpha=1):
    """Gives every pixel with alpha < min_alpha the RGB of the nearest pixel with alpha >=
    min_alpha, inside each of cells x cells cells. Alpha is untouched."""
    out = rgb8.copy()
    H, W = a8.shape
    ch, cw = H // cells, W // cells
    for cy in range(cells):
        for cx in range(cells):
            sl = (slice(cy * ch, (cy + 1) * ch), slice(cx * cw, (cx + 1) * cw))
            src = a8[sl] >= min_alpha
            if src.all():
                continue
            if not src.any():
                out[sl] = 255
                continue
            iy, ix = ndimage.distance_transform_edt(~src, return_distances=False, return_indices=True)
            cellrgb = rgb8[sl]
            out[sl] = np.where(src[..., None], cellrgb, cellrgb[iy, ix])
    return out


def to_rgba8(tex: Tex, ramp=None, color=None):
    """Colours (optional), quantizes and bleeds a Tex. Returns (HxWx4 uint8, tint flag)."""
    v = tex.value
    tint = True
    if ramp:
        rgb = apply_ramp(v if v.ndim == 2 else v.mean(axis=2), ramp)
        tint = False
    elif v.ndim == 3:
        rgb = v
        tint = False
    else:
        rgb = np.repeat(v[..., None], 3, axis=2)
    if color:
        rgb = rgb * parse_hex(color)
        tint = False
    rgb8 = np.clip(np.round(rgb * 255.0), 0, 255).astype(np.uint8)
    a8 = np.clip(np.round(tex.alpha * 255.0), 0, 255).astype(np.uint8)
    cells = gates.FLIPBOOK_GRIDS.get(tex.meta.get("layout", ""), 1)
    rgb8 = bleed(rgb8, a8, cells, int(tex.meta.get("bleed_min_alpha", 1)))
    return np.dstack([rgb8, a8]), tint


def border_px(side):
    return max(gates.BORDER_MIN_PX, int(math.ceil(gates.BORDER_FRAC * side)))


def save(tex: Tex, path, ramp=None, color=None, gen=None, allow_any_size=False):
    """Writes the texture as PNG with vfx:* metadata. Returns the metadata dict. Refuses a side
    that is not a power of two from 8 to 1024 (gate T1) unless allow_any_size."""
    h, w = tex.alpha.shape
    if not allow_any_size and (w not in gates.POW2_SIDES or h not in gates.POW2_SIDES):
        raise ValueError(f"{w}x{h}: every side must be a power of two from 8 to 1024 (gate T1); "
                         "pass allow_any_size / --allow-any-size for a scratch test")
    if isinstance(ramp, str) and ramp.startswith("candy:"):
        ramp = candy_ramp(ramp.split(":", 1)[1])
    rgba, tint = to_rgba8(tex, ramp, color)
    meta = {"kind": tex.meta.get("kind", "sprite"), "layout": tex.meta.get("layout", "None"),
            "mode": tex.meta.get("mode", "None"), "tint": "true" if tint else "false"}
    if "axis" in tex.meta:
        meta["axis"] = tex.meta["axis"]
    if gen:
        meta["gen"] = json.dumps(gen, separators=(",", ":"))
    info = PngInfo()
    for k, val in meta.items():
        info.add_text(f"vfx:{k}", str(val))
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    buf = io.BytesIO()
    Image.fromarray(rgba, "RGBA").save(buf, format="PNG", pnginfo=info, optimize=True)
    path.write_bytes(buf.getvalue())
    border_ok = _warn_border(rgba[..., 3], meta, path)
    return dict(meta, bytes=len(buf.getvalue()), border_ok=border_ok,
                sha1=hashlib.sha1(buf.getvalue()).hexdigest())   # synced drives can report a stale st_size


def _warn_border(a8, meta, path):
    """Prints a warning and returns False when a shape reaches the transparent border ring (T2)."""
    if meta["kind"] in ("tile",):
        return True
    g = gates.FLIPBOOK_GRIDS.get(meta["layout"], 1)
    H, W = a8.shape
    for cy in range(g):
        for cx in range(g):
            cell = a8[cy * H // g:(cy + 1) * H // g, cx * W // g:(cx + 1) * W // g]
            h, w = cell.shape
            if meta["kind"] == "strip":
                b = border_px(w if meta.get("axis", "v") == "v" else h)
                ring = cell[:, :b].any() or cell[:, -b:].any() if meta.get("axis", "v") == "v" \
                    else cell[:b].any() or cell[-b:].any()
            else:
                b = border_px(min(h, w))
                ring = cell[:b].any() or cell[-b:].any() or cell[:, :b].any() or cell[:, -b:].any()
            if ring:
                print(f"WARNING {path.name}: shape reaches the {b}px border ring (cell {cy},{cx}); "
                      "lower span/radius (gate T2 fails)", file=sys.stderr)
                return False
    return True


# ------------------------------------------------------------------------------------------
# Pack builder
# ------------------------------------------------------------------------------------------
ID_KEYS = ("decalId", "imageId")
PROTEX_PREFIX = gates.PX_GEN_PREFIX          # "protex:<family>.<name>": a protex generator (scripts/protex)


def protex_gen(name):
    """The protex Generator for a pack entry's "protex:<family>.<name>" (ValueError names the known ones)."""
    from protex import core as px
    try:
        return px.get(name)
    except KeyError as e:
        raise ValueError(str(e).strip("'\"")) from None


def build_pack(spec_path, only=None):
    """Builds every texture in a pack spec and writes manifest.json next to the textures. With
    `only`, rebuilds those files and replaces just their entries in the existing manifest (the
    other entries are kept). Uploaded ids survive a rebuild: an entry keeps its decalId/imageId
    when the rebuilt PNG's sha1 equals the recorded one; when the bytes changed, the old ids move
    to `stale_ids` (the upload no longer matches the file) and a warning is printed. Returns
    (manifest, number of textures whose vfxcheck result is FAIL or whose shape reaches the
    border ring). An entry whose gen is "protex:<family>.<name>" runs that protex generator
    (scripts/protex; its palette is baked in, so ramp and color do not apply) and records its
    texlint kind (`lint`) and, for a colour texture, its palette hues."""
    spec_path = Path(spec_path).resolve()
    try:
        spec = json.loads(spec_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        raise ValueError(f"{spec_path.name}: not valid JSON ({e.msg}, line {e.lineno})") from None
    if not isinstance(spec, dict) or not isinstance(spec.get("textures"), list):
        raise ValueError(f"{spec_path.name}: a pack spec is an object with a `textures` list")
    base = spec_path.parent
    out_dir = (base / spec.get("out", ".")).resolve()
    if out_dir != base and base not in out_dir.parents:
        raise ValueError(f"{spec_path.name}: `out` {spec.get('out')!r} leaves the spec's folder")
    seen = set()
    for i, entry in enumerate(spec["textures"]):
        if not isinstance(entry, dict):
            raise ValueError(f"{spec_path.name}: textures[{i}] is not an object")
        f = entry.get("file")
        if not isinstance(f, str) or not f.endswith(".png"):
            raise ValueError(f"{spec_path.name}: textures[{i}] needs a `file` ending in .png")
        target = (out_dir / f).resolve()
        if target.parent != out_dir:
            raise ValueError(f"{spec_path.name}: {f!r} is not a file name in the pack folder (no folders, no ..)")
        if f in seen:
            raise ValueError(f"{spec_path.name}: {f} is listed twice")
        seen.add(f)
        if not isinstance(entry.get("args", {}), dict):
            raise ValueError(f"{spec_path.name}: {f}: `args` must be an object")
        if str(entry.get("gen", "")).startswith(PROTEX_PREFIX):
            try:
                g = protex_gen(entry["gen"])
            except ValueError as e:
                raise ValueError(f"{spec_path.name}: {f}: {e}") from None
            baked = [k for k in ("ramp", "color") if entry.get(k)]
            if baked:
                raise ValueError(f"{spec_path.name}: {f}: {', '.join(baked)} do not apply to a protex texture "
                                 f"(its palette is baked in; pick the generator's palette argument)")
            bad_args = set(entry.get("args", {})) - set(g.params)
            if bad_args and not any(q.kind == q.VAR_KEYWORD for q in g.params.values()):
                raise ValueError(f"{spec_path.name}: {f}: {g.key} has no parameter(s) {', '.join(sorted(bad_args))}")
            continue
        if entry.get("gen") not in GENERATORS:
            raise ValueError(f"{spec_path.name}: {f}: unknown generator {entry.get('gen')!r} "
                             f"(one of {', '.join(GENERATORS)}, or protex:<family>.<name>)")
        bad_args = set(entry.get("args", {})) - set(inspect.signature(GENERATORS[entry["gen"]]).parameters)
        if bad_args:
            raise ValueError(f"{spec_path.name}: {f}: {entry['gen']} has no parameter(s) {', '.join(sorted(bad_args))}")
    try:
        import vfxcheck
    except ImportError:          # pragma: no cover
        vfxcheck = None
    manifest = {k: v for k, v in spec.items() if k != "textures"}
    manifest["generated_by"] = "roblox-vfx-art/scripts/vfxtex.py pack " + spec_path.name
    manifest["spec"] = Path(os.path.relpath(spec_path, out_dir)).as_posix()     # vfxcheck T0 compares them
    manifest["textures"] = []
    old = {}
    mpath = out_dir / "manifest.json"
    if mpath.exists():
        old = {t["file"]: t for t in json.loads(mpath.read_text(encoding="utf-8")).get("textures", [])}
    missing = set(only or ()) - {e["file"] for e in spec["textures"]}
    if missing:
        raise ValueError(f"--only names files that are not in {spec_path.name}: {', '.join(sorted(missing))}")
    bad = 0
    for entry in spec["textures"]:
        if only and entry["file"] not in only:
            if entry["file"] in old:
                manifest["textures"].append(old[entry["file"]])
            continue
        args = dict(entry.get("args", {}))
        out = out_dir / entry["file"]
        m = dict(entry)
        if str(entry["gen"]).startswith(PROTEX_PREFIX):
            from protex import core as px
            tex = protex_gen(entry["gen"])(**args)
            meta = px.save(tex, out, gen={"gen": entry["gen"], "args": entry.get("args", {})})
            m["lint"] = meta["lint"]                                # the texlint kind vfxcheck PX reads
            if meta["tint"] == "false" and "hues" not in m:
                m["hues"] = px.baked_hues(tex)                  # T6 / R6: the hues a colour texture bakes
        else:
            if entry["gen"] == "svg":
                args["src"] = str((base / args["src"]).resolve())
            if entry["gen"] not in GENERATORS:
                raise ValueError(f"{entry['file']}: unknown generator {entry['gen']!r}")
            tex = GENERATORS[entry["gen"]](**args)
            gen = {"gen": entry["gen"], "args": entry.get("args", {})}
            if entry.get("ramp"):
                gen["ramp"] = entry["ramp"]
            meta = save(tex, out, entry.get("ramp"), entry.get("color"), gen)
        ramp = entry.get("ramp") or ""
        if ramp.startswith("candy:") and "hues" not in m:          # T6: a colour texture lists its hues
            light, base_c, shade, lip = CANDY_PALETTES[ramp.split(":", 1)[1]]
            m["hues"] = [INK, lip, shade, base_c, light, "#FFFFFF"]
        h, w = tex.alpha.shape
        m.update({"size": [w, h], "bytes": meta["bytes"], "sha1": meta["sha1"], "kind": meta["kind"],
                  "layout": meta["layout"], "mode": meta["mode"], "tint": meta["tint"] == "true"})
        failed = not meta["border_ok"]
        if vfxcheck:
            res = vfxcheck.check_file(out, manifest={entry["file"]: m})
            m["check"] = "pass" if not res["fail"] else "FAIL " + ",".join(res["fail"])
            failed |= bool(res["fail"])
        bad += failed
        prev = old.get(entry["file"], {})
        ids = {k: prev.get(k) for k in ID_KEYS if prev.get(k)}
        if ids and prev.get("sha1") == meta["sha1"]:
            m.update(ids)                                         # same bytes: the upload still matches
        elif ids:
            m["stale_ids"] = dict(prev.get("stale_ids") or {}, **ids)
            print(f"WARNING {entry['file']}: the PNG changed since it was uploaded; ids {ids} moved to "
                  "stale_ids (re-upload with the user's approval)", file=sys.stderr)
        elif prev.get("stale_ids"):
            m["stale_ids"] = prev["stale_ids"]
        for k in ID_KEYS:
            m.setdefault(k, None)
        manifest["textures"].append(m)
        print(f"{entry['file']}: {w}x{h} {meta['kind']} {meta['layout']} {m.get('check', '')}")
    mpath.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n")
    return manifest, bad


# ------------------------------------------------------------------------------------------
# CLI
# ------------------------------------------------------------------------------------------
def _add_params(p, fn):
    for name, prm in inspect.signature(fn).parameters.items():
        d = prm.default
        flag = "--" + name.replace("_", "-")
        if isinstance(d, bool):
            p.add_argument(flag, dest=name, default=d, action=argparse.BooleanOptionalAction)
        else:
            p.add_argument(flag, dest=name, default=d, type=type(d), help=f"default {d}")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0],
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--ss", type=int, default=None, help="supersampling factor (default auto)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name, fn in GENERATORS.items():
        doc = (fn.__doc__ or "").replace("%", "%%")       # argparse %-formats help and descriptions
        sp = sub.add_parser(name, help=doc.split("\n")[0], description=doc)
        _add_params(sp, fn)
        sp.add_argument("--out", required=True)
        sp.add_argument("--ramp", default=None, help="gradient map 'pos:#hex,...' of the grey value, "
                        "or candy:" + "|".join(CANDY_PALETTES) + " (icons/STYLE.md ramps)")
        sp.add_argument("--color", default=None, help="multiply by #hex (makes a colour texture)")
        sp.add_argument("--allow-any-size", action="store_true",
                        help="write a side that is not a power of two 8-1024 (scratch tests only; fails T1)")
    pk = sub.add_parser("pack", help="build every texture of a pack spec + manifest.json")
    pk.add_argument("spec")
    pk.add_argument("--only", nargs="*", default=None, help="rebuild only these files")
    sub.add_parser("list", help="list generators and parameters")
    args = ap.parse_args(argv)
    global SS_OVERRIDE
    SS_OVERRIDE = args.ss
    if args.cmd == "list":
        for name, fn in GENERATORS.items():
            print(f"{name}{inspect.signature(fn)}\n    {(fn.__doc__ or '').splitlines()[0]}")
        return 0
    try:
        if args.cmd == "pack":
            if not Path(args.spec).is_file():
                raise ValueError(f"pack spec not found: {args.spec}")
            _, bad = build_pack(args.spec, args.only)
            if bad:
                print(f"{bad} texture(s) fail vfxcheck or reach the border ring", file=sys.stderr)
            return 1 if bad else 0
        fn = GENERATORS[args.cmd]
        kw = {k: getattr(args, k) for k in inspect.signature(fn).parameters}
        if args.cmd == "svg" and kw.get("src") and not Path(kw["src"]).is_file():
            raise ValueError(f"--src not found: {kw['src']}")
        if isinstance(kw.get("size"), int) and kw["size"] < 8:
            raise ValueError(f"--size {kw['size']}: the smallest texture side is 8 px (gate T1)")
        if args.ramp and not args.ramp.startswith("candy:"):
            parse_ramp(args.ramp)                         # validate before the (slow) generator runs
        if args.color:
            parse_hex(args.color)
        tex = fn(**kw)
        meta = save(tex, args.out, args.ramp, args.color, {"gen": args.cmd, "args": kw},
                    allow_any_size=args.allow_any_size)
    except (ValueError, KeyError, TypeError, OSError, json.JSONDecodeError, RuntimeError, ZeroDivisionError) as e:
        msg = str(e).strip("'\"").splitlines()
        ap.error(f"{type(e).__name__}: {msg[0] if msg else ''}")   # one line, exit 2
    h, w = tex.alpha.shape
    print(f"{args.out}: {w}x{h} {meta['kind']} layout {meta['layout']} tint {meta['tint']}")
    return 0 if meta["border_ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
