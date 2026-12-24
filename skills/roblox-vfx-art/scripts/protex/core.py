"""protex.core - the shared drawing layer for our own VFX textures.

Implements PLAYBOOK 2.0 (canvas, straight alpha with bleed, value roles, cell margin), 0.6 (rim
sizing), 2.16 pipeline A (signed distance fields plus threshold erosion), T1 (crisp edges), T2 (flat
value bands), T5 (erode, don't fade) and T6 (layout by Lifetime). Family modules (soft, line,
sticker, ...) draw with it and register their generators with @generator; cli.py lists and builds them.

Units: a frame spans -1..1 on its shorter side (1 unit = half the frame side), y points up, and +X
is the streak axis (E2). Every SDF is negative inside. Everything is deterministic for a given seed.

Library rule: we learn from the library through numbers only (TABLES below cite PLAYBOOK 2.16).
Never trace, copy or paste library pixels, and never ship a library asset id.
"""
from __future__ import annotations

import hashlib
import importlib
import importlib.util
import inspect
import io
import json
import math
import pkgutil
import sys
import types
from dataclasses import dataclass, field
from pathlib import Path

sys.dont_write_bytecode = True       # the skill folder syncs over Google Drive: no __pycache__

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402
from PIL.PngImagePlugin import PngInfo  # noqa: E402
from scipy import ndimage  # noqa: E402

_PKG = Path(__file__).resolve().parent
_SCRIPTS = _PKG.parent
if str(_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS))
import gates  # noqa: E402  (one source of truth for POW2_SIDES, FLIPBOOK_GRIDS and the border ring)

# ------------------------------------------------------------------------------------------
# Constants (each names its rule)
# ------------------------------------------------------------------------------------------
SS_MIN = 4                     # supersampling floor: 4x4 samples per output pixel
MAX_SIDE = gates.MAX_SIDE      # uploads are capped at 1024 px [E]
EXTENT_MAX = 0.96              # PLAYBOOK 2.0 / T6 cell margin [Choice]: reach <= 0.96 of the half-cell
SPAN = 0.88                    # default reach of a generator's largest frame (units): with the AA edge it
                               # stays inside EXTENT_MAX, the border ring (0.9375 of the half-cell) and the
                               # old vfxcheck T3 cap 0.90 (PLAYBOOK 2.2 allows needles 0.90-0.96)
AA_PX = 1.0                    # edge ramp width in output px (T1 edge rise <= 2 % of the span)
LIGHT = (-0.6, 0.8)            # light direction (up-left) for shade and highlight bands
GAMEPLAY_PPS = 22.4            # PLAYBOOK 0.3: px per stud at CameraRoll, 1280x706 desktop
PHONE_PPS = 11.4               # PLAYBOOK 0.3: px per stud on phone_small
RIM_MIN_PX = 2.0               # PLAYBOOK 0.6: a dark edge must be >= 2 px on the gameplay capture
RIM_FLOOR = 0.02               # PLAYBOOK 0.6: rim >= max(2-3 % of the frame, 2 / (44.8 x Size))
RIM_TWIN_BELOW = 1.0           # PLAYBOOK 0.6 / T4: below Size 1.0 a twin carries the dark edge
HIGHLIGHT_MAX = 0.10           # T2 / 2.0: near-white is <= 10 % of the visible pixels
SHADE_RATIO = 0.87             # T2 / 2.0: the shade band sits at 0.85-0.9 of the body value
FPS_MIN, FPS_MAX = 16, 60      # T6
LAYOUT_BY_LIFE = ((2, 0.10, 0.25), (4, 0.27, 1.0), (8, 1.1, 4.0))    # T6 layout table (grid, life lo, hi)
TWIN_RATIOS = {"outline": (1.2, 1.35), "motion": (0.8, 1.2), "core": (0.7, 0.8)}   # L3 / U7.1
TWIN_DEFAULT = {"outline": 1.3, "motion": 1.0, "core": 0.75}
TWIN_TRANSPARENCY = (0.2, 0.5) # PLAYBOOK L3 / anti-pattern 8: a Candy twin's peak TRANSPARENCY is 0.2-0.5 ...
TWIN_OPACITY = (0.5, 0.8)      # ... i.e. peak opacity 0.5-0.8 (the soft and line families measured 0.2-0.5 opacity
                               # below R1 on the sky; the sticker family's sky twins use 0.8-1.0, sticker.twin_for).
                               # PROPS U7.3 (and compose fxlint U7.3) still reads "opacity 0.2-0.5": a source conflict
                               # the lead settles; the art side follows L3.
TWIN_VIEW = 0.65               # the mid opacity previews and sky reads draw a twin or outline file at
TWIN_Z = {"outline": (-1.0, -0.1), "motion": (-1.0, 0.0), "core": None}      # L3 ZOffset vs the lit copy
TWIN_SHADE_K = 0.33            # [Choice] a tint's darkest shade = body x 0.33 when it is not a tier body (the 6.2
                               # tier rims sit at 0.32-0.35 of their body: #5A3300 / #FF9F1C)
INK_SHARE_MAX = gates.PX_GATES["ink"]["max"]   # PX.ink: the dark share of the solid shape on every frame (0.45)
LINE_CAP = 0.30                # [Choice, g2r2 judges] a dark line is never deeper than 0.30 x the local half-thickness
                               # (cap_line): on a thin part - an arm, a strand, a sprinkle, an eroded crescent - the
                               # ink holds <= 0.30 of the width and the body keeps the rest ("the body at least twice
                               # as wide as the band"), so no small piece turns into an ink crumb. Where the capped
                               # line is under 1 px at the Size (PX.rimPx) a twin carries the edge, or the Size grows
INK_LINE_PX = 1.12             # a small sprite's baked ink line in DRAWN px at gameplay at the Size it is drawn for
                               # (PX.rimPx >= 1 px; the heavier shadow side gives the mean its room); cap_line thins
                               # it on thin parts

# Candy Night tokens (DESIGN.md; PLAYBOOK 6.2). Rims are the darkest shade per tier; "proposed"
# tokens still need the user's OK (PLAYBOOK 7 item 21). Never #000000.
INK = "#0B0820"
CREAM = "#FFF6FB"              # highlight only: it counts as near-white (0.5)
GRAPE = "#231C57"              # twin colours (6.2 neutral row)
GRAPE_LIGHT = "#33297A"
SKY = "#DB9DF4"                # plate_sky centre median (0.4)
DIM = "#513C72"                # CandyDim over the sky, computed (0.4)
RAINBOW = ("#FF5C9E", "#FFC93C", "#8BE22B", "#6FD3FF", "#B07CFF")   # Mythic stops: one per layer or ray
TIERS = {
    "common": dict(body="#9AA3B8", rim=INK),
    "rare": dict(body="#4DA8FF", rim=INK),
    "epic": dict(body="#B07CFF", rim="#33297A", shade_token="#5A49C8"),
    "legendary": dict(body="#FF9F1C", rim="#5A3300", shade_token="#C77700"),
    "mythic": dict(body="#FF7AB6", rim="#7A1F4E", proposed=("rim",)),
    "gold": dict(body="#FFC93C", rim="#5A3300", shade_token="#C77700"),
    "clover": dict(body="#8BE22B", rim="#1D4508", shade_token="#4E9A12"),
}
GREY = {"rim": 0.05, "edge": 0.70, "shade": 0.90 * SHADE_RATIO, "body": 0.90, "highlight": 1.0}   # 2.0 value roles

# Measured library per-frame tables (PLAYBOOK 2.16 [A]). Numbers only, never pixels.
TABLES = {
    "ring_thin_band": (0.77, 0.52, 0.29, 0.12, 0.05, 0.03, 0.01),   # 116#3: band / outer radius, outer fixed 0.90-0.93
    "ring_thin_continuity": (1.0, 1.0, 1.0, 1.0, 1.0, 0.61, 0.24),  # 116#3: breaks into arcs once band < 0.05
    "ring_pop_outer": (0.09, 0.41, 0.68, 0.73, 0.81, 0.84),         # 189#4: outer radius / half-cell
    "ring_pop_band": (0.78, 0.51, 0.22, 0.13, 0.06),                # 189#4: band / outer radius
    "twinkle_outer": (0.43, 0.30, 0.25, 0.22, 0.21, 0.17, 0.14),    # 26#4: tips break into dots at frames 7-9
    "puff_pop_steps": (0.14, 0.13, 0.09),                           # 176#3: outer radius gain per frame to the peak (frame 3)
}


class MarginError(ValueError):
    """A frame reaches the border ring or past EXTENT_MAX of its half-cell."""


# ------------------------------------------------------------------------------------------
# Texture and canvas
# ------------------------------------------------------------------------------------------
@dataclass
class Tex:
    """A texture in float form, straight alpha. value: HxW grey (a tint texture) or HxWx3 colour (0..1);
    alpha: HxW (0..1). meta: kind (sprite/glow/flipbook/strip), layout, mode, lint (texlint kind), axis, gen."""
    value: np.ndarray
    alpha: np.ndarray
    meta: dict = field(default_factory=dict)

    @property
    def size(self):
        h, w = self.alpha.shape
        return w, h

    @property
    def colour(self):
        return self.value.ndim == 3

    @staticmethod
    def empty(w, h=None, colour=False, **meta):
        h = h or w
        v = np.ones((h, w, 3) if colour else (h, w), np.float32)
        return Tex(v, np.zeros((h, w), np.float32), dict(meta))


class Canvas:
    """A supersampled sampling grid for one frame or sprite. X, Y are hi-res coordinates in units
    (1 unit = half the shorter output side, y up). Draw SDFs on X, Y, shade with toon(), then
    finish() box-filters to the output size, so every edge is anti-aliased over about `aa` px.

    ss is a FLOOR, not a request: Canvas(n, ss=1) or ss=2 still samples SS_MIN (4) x 4 per output px, so
    c.ss, c.hunit and every hi-res array are 4x the output side at least (T1 crisp edges need it). Read
    c.ss / c.hunit after construction instead of assuming the value passed; pass ss > 4 for finer work."""

    def __init__(self, size, height=None, ss=SS_MIN):
        w, h = int(size), int(height or size)
        if min(w, h) < 8 or max(w, h) > MAX_SIDE:
            raise ValueError(f"{w}x{h}: sides must be 8-{MAX_SIDE} px")
        self.w, self.h = w, h
        self.ss = max(SS_MIN, int(ss))
        W, H = w * self.ss, h * self.ss
        self.unit_px = min(w, h) / 2.0          # output px per unit
        self.hunit = self.unit_px * self.ss     # hi-res px per unit
        xs = ((np.arange(W, dtype=np.float32) + 0.5) - W / 2.0) / self.hunit
        ys = (H / 2.0 - (np.arange(H, dtype=np.float32) + 0.5)) / self.hunit
        self.X, self.Y = np.meshgrid(xs, ys)
        self.xmax, self.ymax = W / 2.0 / self.hunit, H / 2.0 / self.hunit

    def px(self, n=1.0):
        """n output px in units."""
        return n / self.unit_px

    def cov(self, sd, aa=AA_PX):
        """Coverage of sd <= 0 with an `aa`-output-px ramp (box-filtered later by finish/down)."""
        return np.clip(0.5 - sd * (self.unit_px / aa), 0.0, 1.0).astype(np.float32)

    def down(self, a):
        """Box filter from hi-res to output size (the supersampling resolve)."""
        s = self.ss
        return a.reshape(self.h, s, self.w, s, *a.shape[2:]).mean(axis=(1, 3)).astype(np.float32)

    def lo(self, a):
        """Point samples at output-pixel centres (for cheap solvers)."""
        o = self.ss // 2
        return a[o::self.ss, o::self.ss]

    def finish(self, value, alpha, **meta):
        """Hi-res value (scalar, HxW grey or HxWx3) and alpha -> output Tex (premultiplied box filter)."""
        alpha = np.asarray(alpha, np.float32)
        if np.isscalar(value):
            value = np.full(alpha.shape, value, np.float32)
        a = self.down(alpha)
        if value.ndim == 3:
            v = self.down(value * alpha[..., None]) / np.maximum(a, 1e-6)[..., None]
            v = np.where(a[..., None] > 1e-6, v, 1.0)
        else:
            v = self.down(value * alpha) / np.maximum(a, 1e-6)
            v = np.where(a > 1e-6, v, 1.0)
        a = np.where(a < 0.5 / 255.0, 0.0, a)
        meta.setdefault("kind", "sprite")
        return Tex(np.clip(v, 0, 1).astype(np.float32), np.clip(a, 0, 1).astype(np.float32), meta)

    def shift(self, arr, dx, dy, fill=1e3):
        """arr with its content moved by (dx, dy) units (y up), in whole hi-res px; vacated = fill."""
        return _shift(arr, int(round(dx * self.hunit)), int(round(-dy * self.hunit)), fill)

    def mask_sd(self, mask):
        """Signed distance in units (negative inside) of a hi-res boolean mask (EDT)."""
        if not mask.any():
            return np.full(mask.shape, 1e3, np.float32)
        din = ndimage.distance_transform_edt(mask)
        dout = ndimage.distance_transform_edt(~mask)
        return (np.where(mask, -(din - 0.5), dout - 0.5) / self.hunit).astype(np.float32)

    def field_sd(self, f):
        """First-order distance estimate f / |grad f| (units) of an implicit field (negative inside),
        so noise, warp and erosion fields still get crisp one-pixel edges."""
        gy, gx = np.gradient(f.astype(np.float32), 1.0 / self.hunit)
        return (f / np.maximum(np.hypot(gx, gy), 1e-3)).astype(np.float32)


def _shift(a, cx, cy, fill):
    out = np.full_like(a, fill)
    H, W = a.shape[:2]
    ys0, ys1 = max(0, cy), min(H, H + cy)
    xs0, xs1 = max(0, cx), min(W, W + cx)
    if ys1 > ys0 and xs1 > xs0:
        out[ys0:ys1, xs0:xs1] = a[ys0 - cy:ys1 - cy, xs0 - cx:xs1 - cx]
    return out


# ------------------------------------------------------------------------------------------
# SDF primitives (X, Y in units; negative inside) and operators
# ------------------------------------------------------------------------------------------
def rot(X, Y, deg, cx=0.0, cy=0.0):
    """Coordinates rotated by -deg about (cx, cy): a shape evaluated on them turns +deg (CCW)."""
    a = math.radians(deg)
    ca, sa = math.cos(a), math.sin(a)
    dx, dy = X - cx, Y - cy
    return cx + dx * ca + dy * sa, cy - dx * sa + dy * ca


def polar(X, Y, n, deg=0.0):
    """Polar repetition: folds the plane into one of n sectors centred on angle `deg` (mapped to +X)."""
    th = np.arctan2(Y, X) - math.radians(deg)
    per = 2 * math.pi / n
    th = np.mod(th + per / 2, per) - per / 2
    r = np.hypot(X, Y)
    return r * np.cos(th), r * np.sin(th)


def circle(X, Y, r, cx=0.0, cy=0.0):
    return np.hypot(X - cx, Y - cy) - r


def ellipse(X, Y, rx, ry, cx=0.0, cy=0.0, deg=0.0):
    """Approximate SDF of an ellipse (exact on the axes)."""
    x, y = rot(X, Y, deg, cx, cy)
    k = np.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2)
    return (k - 1.0) * min(rx, ry)


def box(X, Y, hw, hh, r=0.0, cx=0.0, cy=0.0, deg=0.0):
    """Exact rounded box: half-width hw, half-height hh, corner radius r."""
    x, y = rot(X, Y, deg, cx, cy)
    qx = np.abs(x - cx) - (hw - r)
    qy = np.abs(y - cy) - (hh - r)
    return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r


def segment(X, Y, a, b, r):
    """Capsule from a to b with radius r."""
    px, py = X - a[0], Y - a[1]
    bx, by = b[0] - a[0], b[1] - a[1]
    h = np.clip((px * bx + py * by) / max(bx * bx + by * by, 1e-12), 0, 1)
    return np.hypot(px - bx * h, py - by * h) - r


def tapered(X, Y, a, b, ra, rb):
    """Exact uneven capsule from a (radius ra) to b (radius rb): arms, needles, spindles."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    h = math.hypot(dx, dy)
    if h < 1e-9 or abs(ra - rb) >= h:
        return np.minimum(circle(X, Y, ra, *a), circle(X, Y, rb, *b))
    ux, uy = dx / h, dy / h
    qx, qy = X - a[0], Y - a[1]
    py = qx * ux + qy * uy
    px = np.abs(-qx * uy + qy * ux)
    bb = (ra - rb) / h
    aa = math.sqrt(1 - bb * bb)
    k = -bb * px + aa * py
    return np.where(k < 0, np.hypot(px, py) - ra,
                    np.where(k > aa * h, np.hypot(px, py - h) - rb, aa * px + bb * py - ra))


def polyline(X, Y, pts, radii):
    """Union of tapered segments through pts with a radius per point (strokes, arms, sprinkles)."""
    out = None
    for i in range(len(pts) - 1):
        d = tapered(X, Y, pts[i], pts[i + 1], radii[i], radii[i + 1])
        out = d if out is None else np.minimum(out, d)
    return out


def polygon(X, Y, pts, convex=False):
    """Exact SDF of a closed polygon (any winding). convex=True takes the fast path for a convex polygon
    (convex_polygon: about 3x cheaper at hi-res); it raises when the points are not convex."""
    if convex:
        return convex_polygon(X, Y, pts)
    v = np.asarray(pts, np.float64)
    d = (X - v[0, 0]) ** 2 + (Y - v[0, 1]) ** 2
    s = np.ones_like(X)
    j = len(v) - 1
    for i in range(len(v)):
        ex, ey = v[j] - v[i]
        wx, wy = X - v[i, 0], Y - v[i, 1]
        t = np.clip((wx * ex + wy * ey) / max(ex * ex + ey * ey, 1e-12), 0, 1)
        bx, by = wx - ex * t, wy - ey * t
        d = np.minimum(d, bx * bx + by * by)
        c1, c2, c3 = Y >= v[i, 1], Y < v[j, 1], ex * wy > ey * wx
        s = np.where((c1 & c2 & c3) | (~c1 & ~c2 & ~c3), -s, s)
        j = i
    return (s * np.sqrt(d)).astype(np.float32)


def convex_polygon(X, Y, pts):
    """Exact SDF of a convex polygon (either winding), the fast path: the max of the edge half-planes is exact
    inside and in every edge's outer region; in a vertex's outer region (outside both of its edges' ends) the
    distance is the distance to that vertex. Raises ValueError when the polygon is not convex."""
    v = np.asarray(pts, np.float64)
    n = len(v)
    if n < 3:
        raise ValueError("a polygon needs >= 3 points")
    e = np.roll(v, -1, axis=0) - v
    cross = e[:, 0] * np.roll(e, -1, axis=0)[:, 1] - e[:, 1] * np.roll(e, -1, axis=0)[:, 0]
    if (cross > 1e-12).any() and (cross < -1e-12).any():
        raise ValueError("convex_polygon: the points are not convex (use polygon())")
    if cross.sum() < 0:                               # make it counter-clockwise
        v = v[::-1].copy()
        e = np.roll(v, -1, axis=0) - v
    d = None
    for i in range(n):
        ex, ey = e[i]
        ln = math.hypot(ex, ey) or 1.0
        h = ((X - v[i, 0]) * ey - (Y - v[i, 1]) * ex) / ln          # > 0 right of a CCW edge = outside
        d = h if d is None else np.maximum(d, h)
    for i in range(n):                                # vertex regions: past the end of edge i-1 and before edge i
        (ax, ay), (bx, by) = e[i - 1], e[i]
        wx, wy = X - v[i, 0], Y - v[i, 1]
        corner = (wx * ax + wy * ay > 0) & (wx * bx + wy * by < 0)
        if corner.any():
            d = np.where(corner, np.hypot(wx, wy), d)
    return d.astype(np.float32)


def star(X, Y, n=5, r_out=0.85, r_in=0.45, deg=90.0, round=0.0, cx=0.0, cy=0.0):
    """n-point star; `round` rounds tips and notches (a chubby sticker star at 0.08-0.15)."""
    pts = []
    for k in range(2 * n):
        r = (r_out if k % 2 == 0 else r_in) - round
        a = math.radians(deg + k * 180.0 / n)
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return polygon(X, Y, pts) - round


def heart(X, Y, h=1.6, cx=0.0, cy=0.0):
    """Exact heart of height h centred on (cx, cy)."""
    k = h / 1.1036
    px = np.abs((X - cx) / k)
    py = (Y - cy) / k + 0.5518
    upper = (py + px) > 1.0
    d_up = np.hypot(px - 0.25, py - 0.75) - math.sqrt(2) / 4
    m = np.maximum(px + py, 0) * 0.5
    d_lo = np.sqrt(np.minimum(px ** 2 + (py - 1) ** 2, (px - m) ** 2 + (py - m) ** 2)) * np.sign(px - py)
    return (np.where(upper, d_up, d_lo) * k).astype(np.float32)


def ring(X, Y, r, w, cx=0.0, cy=0.0):
    """Annulus of mean radius r and width w."""
    return np.abs(circle(X, Y, r, cx, cy)) - w / 2


def union(*s):
    out = s[0]
    for x in s[1:]:
        out = np.minimum(out, x)
    return out


def intersect(*s):
    out = s[0]
    for x in s[1:]:
        out = np.maximum(out, x)
    return out


def subtract(a, b):
    """a with b cut out."""
    return np.maximum(a, -b)


def offset(s, r):
    """Grow by r units (negative r shrinks). Exact on exact SDFs."""
    return s - r


def onion(s, w):
    """A band of width w centred on the boundary."""
    return np.abs(s) - w / 2


def band(s, w):
    """The outer w of the shape: the silhouette stays, the inside hollows (a fixed-radius ring)."""
    return np.maximum(s, -(s + w))


thin_band = band


def smooth_union(a, b, k):
    """Polynomial smooth minimum (blend radius k units): lobes that melt into each other."""
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)


def smooth_subtract(a, b, k):
    """a with b cut out, the notch rounded by k."""
    h = np.clip(0.5 - 0.5 * (a + b) / k, 0, 1)
    return a * (1 - h) + (-b) * h + k * h * (1 - h)


def smooth_intersect(a, b, k):
    h = np.clip(0.5 - 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h + k * h * (1 - h)


# ------------------------------------------------------------------------------------------
# Seeded noise and domain warp (coordinate based: the same shape at every resolution)
# ------------------------------------------------------------------------------------------
_LATTICE = {}


def _lattice(seed):
    if seed not in _LATTICE:
        rng = np.random.default_rng(int(seed) & 0xFFFFFFFF)
        perm = rng.permutation(256).astype(np.int64)
        ang = rng.uniform(0, 2 * np.pi, 256)
        g = np.stack([np.cos(ang), np.sin(ang)], -1).astype(np.float32)
        off = rng.uniform(0, 64, 2)
        _LATTICE[seed] = (np.concatenate([perm, perm]), g, off)
    return _LATTICE[seed]


def perlin(X, Y, freq=1.0, seed=0, period=None):
    """Gradient noise in about [-1, 1]. freq = lattice cells per unit. period (cells, int or (px, py))
    makes it tile: with freq = n / (2 pi) on angle coordinates it wraps around a ring."""
    perm, g, off = _lattice(seed)
    x = X * freq + off[0]
    y = Y * freq + off[1]
    x0, y0 = np.floor(x), np.floor(y)
    fx, fy = (x - x0).astype(np.float32), (y - y0).astype(np.float32)
    xi, yi = x0.astype(np.int64), y0.astype(np.int64)
    xi1, yi1 = xi + 1, yi + 1
    if period is not None:
        px, py = (period, period) if np.isscalar(period) else period
        xi, xi1 = xi % int(px), xi1 % int(px)
        yi, yi1 = yi % int(py), yi1 % int(py)

    def grad(ix, iy, dx, dy):
        hsh = perm[perm[ix & 255] + (iy & 255)]
        return g[hsh, 0] * dx + g[hsh, 1] * dy

    u = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
    v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    n0 = grad(xi, yi, fx, fy) * (1 - u) + grad(xi1, yi, fx - 1, fy) * u
    n1 = grad(xi, yi1, fx, fy - 1) * (1 - u) + grad(xi1, yi1, fx - 1, fy - 1) * u
    return np.clip((n0 * (1 - v) + n1 * v) * 1.4142, -1, 1).astype(np.float32)


def fbm(X, Y, freq=2.0, octaves=3, gain=0.5, lacunarity=2.0, seed=0, period=None):
    """Fractal sum of perlin octaves, normalised to about [-1, 1]."""
    tot, amp, norm, f = 0.0, 1.0, 0.0, freq
    for i in range(octaves):
        per = None if period is None else (np.asarray(period) * lacunarity ** i).astype(int)
        tot = tot + amp * perlin(X, Y, f, seed + 7919 * i, per if period is not None else None)
        norm += amp
        amp *= gain
        f *= lacunarity
    return (tot / norm).astype(np.float32)


def loop_noise(X, Y, t, freq=2.0, octaves=2, seed=0):
    """Noise that loops in t (period 1): two fields cross-rotated by cos/sin, so boil loops close."""
    a = fbm(X, Y, freq, octaves, seed=seed)
    b = fbm(X, Y, freq, octaves, seed=seed + 1013)
    return (a * math.cos(2 * math.pi * t) + b * math.sin(2 * math.pi * t)).astype(np.float32)


def warp(X, Y, amp, freq=2.0, octaves=2, seed=0):
    """Domain warp: coordinates displaced by `amp` units of noise (wobbly, hand-drawn edges)."""
    return (X + amp * fbm(X, Y, freq, octaves, seed=seed + 101),
            Y + amp * fbm(X, Y, freq, octaves, seed=seed + 202))


# ------------------------------------------------------------------------------------------
# Rim sizing, palettes and toon shading
# ------------------------------------------------------------------------------------------
def rim_fraction(size, floor=RIM_FLOOR, pps=GAMEPLAY_PPS, min_px=RIM_MIN_PX):
    """PLAYBOOK 0.6: the baked rim as a fraction of the frame width for a particle of `size` studs
    (drawn about 2 x Size wide): max(floor, 2 px / (2 x Size x 22.4 px per stud))."""
    if size <= 0:
        raise ValueError("size must be > 0 studs")
    return max(floor, min_px / (2.0 * size * pps))


def rim_plan(size, twin_ratio=TWIN_DEFAULT["outline"]):
    """What carries the dark edge at `size` studs (PLAYBOOK 0.6, T4): a baked rim from Size 1.0,
    below that an outline twin (1.2-1.35x) or a dark body. Returns the numbers the recipe needs."""
    frac = rim_fraction(size)
    drawn = {k: 2.0 * size * p for k, p in (("gameplay", GAMEPLAY_PPS), ("phone_small", PHONE_PPS))}
    return {"size": size, "mode": "baked" if size >= RIM_TWIN_BELOW else "twin", "rim": round(frac, 4),
            "rim_px": {k: round(frac * d, 2) for k, d in drawn.items()},
            "drawn_px": {k: round(d, 1) for k, d in drawn.items()},
            "twin_ratio": twin_ratio,
            "twin_edge_px": {k: round((twin_ratio - 1) / 2 * d, 2) for k, d in drawn.items()},
            "rule": "PLAYBOOK 0.6, T4, L3"}


def hex_rgb(h):
    """'#RRGGBB' -> float RGB 0..1."""
    t = str(h).strip().lstrip("#")
    if len(t) != 6:
        raise ValueError(f"colour {h!r} is not #RRGGBB")
    return np.array([int(t[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255.0


def rgb_hex(c):
    return "#" + "".join(f"{int(round(float(x) * 255)):02X}" for x in np.clip(c, 0, 1))


def palette(tier="legendary", shade="derived", edge=None):
    """Role colours for a colour-baked toon texture: body, shade, edge, rim, highlight (hex).
    tier: a TIERS name or a dict with at least `body`. shade 'derived' = body x 0.87 (T2), 'token' =
    the 6.2 token where one exists. The rim is the tier's darkest shade (ink for common and rare)."""
    t = dict(TIERS[tier]) if isinstance(tier, str) else dict(tier)
    if "body" not in t:
        raise ValueError("a palette needs a body colour")
    body = hex_rgb(t["body"])
    derived = rgb_hex(body * SHADE_RATIO)
    sh = t.get("shade") or (t.get("shade_token", derived) if shade == "token" else derived)
    return {"body": t["body"], "shade": sh, "edge": edge or t.get("edge") or t.get("shade_token") or rgb_hex(body * 0.75),
            "rim": t.get("rim", INK), "highlight": t.get("highlight", CREAM),
            "tier": tier if isinstance(tier, str) else t.get("tier", "custom"), "proposed": tuple(t.get("proposed", ()))}


def share_solver(fn, lo=0.0, hi=2.0, target=0.2, iters=18):
    """Bisection for a monotonic increasing share(k) -> k with share(k) ~= target."""
    for _ in range(iters):
        mid = 0.5 * (lo + hi)
        if fn(mid) < target:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def lo_shift(a, dx, dy, unit_px, fill=1e3):
    """An output-px array (c.lo(...)) moved by (dx, dy) units, y up (linear resampling; vacated = fill)."""
    return ndimage.shift(a, (-dy * unit_px, dx * unit_px), order=1, mode="constant", cval=fill)


_share_solver = share_solver          # the old private names (sticker.py uses them)
_lo_shift = lo_shift


def solve_area(area_fn, targets, lo=0.0, hi=1.6, iters=11):
    """The area-target timeline solver (T5, PLAYBOOK 2.16 per-frame tables): for each target in `targets`
    (area / peak, falling), the erosion e where the decreasing area_fn(e) crosses it, by bisection. e never goes
    back (the next frame's search starts at the last e), so a sheet built from the result only erodes."""
    out = []
    for tgt in targets:
        a, b = lo, hi
        for _ in range(iters):
            mid = 0.5 * (a + b)
            if area_fn(mid) > tgt:
                a = mid
            else:
                b = mid
        lo = 0.5 * (a + b)
        out.append(lo)
    return out


def drawn_px(size, curve=None, k=0, frames=16, pps=GAMEPLAY_PPS):
    """Screen px a particle (or frame k of a OneShot sheet) is drawn at: 2 x Size x curve(t) x px per stud
    (PLAYBOOK 0.3, 0.6, U0.1), t = (k + 0.5) / frames (the sheet plays over the Lifetime). curve: the Size
    NumberSequence as [(t, scale), ...] relative to Size, or None (a flat Size)."""
    s = 1.0
    if curve:
        xs, ys = zip(*sorted(curve))
        s = float(np.interp((k + 0.5) / frames, xs, ys))
    return 2.0 * float(size) * pps * s


def rim_px(rim, size, curve=None, k=0, frames=16, pps=GAMEPLAY_PPS):
    """The px a baked rim (a fraction of the frame width, toon's `rim`) is on screen for frame k (R1 mode B needs
    >= 2 px at gameplay; 0.6)."""
    return float(rim) * drawn_px(size, curve, k, frames, pps)


@dataclass
class Toon:
    """Role weights of a toon-shaded shape at output size (premultiplied: they sum to alpha)."""
    weights: dict
    alpha: np.ndarray
    meta: dict = field(default_factory=dict)

    def shares(self, core=0.5):
        """Share of each role over the core (alpha >= 0.5), as texlint's T2 counts it."""
        m = self.alpha >= core
        tot = float(self.alpha[m].sum()) or 1.0
        return {k: round(float(w[m].sum()) / tot, 4) for k, w in self.weights.items()}

    def _mix(self, vals):
        a = np.maximum(self.alpha, 1e-6)
        acc = None
        for k, w in self.weights.items():
            term = w[..., None] * vals[k] if np.ndim(vals[k]) else w * vals[k]
            acc = term if acc is None else acc + term
        out = acc / (a[..., None] if acc.ndim == 3 else a)
        fill = 1.0
        return np.where((self.alpha > 1e-6)[..., None] if acc.ndim == 3 else self.alpha > 1e-6, out, fill)

    def grey(self, values=None):
        """A tint texture (greyscale value roles, Color multiplies it; the ink rim stays dark). values: grey
        values for extra roles (a paint added after toon: glass, facet, lip ...) or overrides of GREY."""
        vals = dict(GREY, **(values or {}))
        missing = sorted(set(self.weights) - set(vals))
        if missing:
            raise ValueError(f"grey(): no grey value for role(s) {', '.join(missing)}; pass values={{role: 0..1}}")
        return Tex(np.clip(self._mix(vals), 0, 1).astype(np.float32), self.alpha.copy(),
                   dict(self.meta, tint=True))

    def color(self, pal="legendary", extra=None):
        """A colour-baked texture (keep the emitter's Color white). pal: a tier name or palette(). extra: hex
        colours for roles the palette has no entry for (paints added after toon: glass, facet, lip ...). When a
        role the palette marks `proposed` (the Mythic rim, PLAYBOOK 7 item 21) is drawn, meta['proposed'] says so."""
        p = dict(palette(pal) if isinstance(pal, str) else pal)
        for k, v in (extra or {}).items():
            p.setdefault(k, v)
        missing = sorted(k for k in self.weights if k not in p)
        if missing:
            raise ValueError(f"color(): the palette has no colour for role(s) {', '.join(missing)}; pass extra={{role: '#hex'}}")
        vals = {k: hex_rgb(p[k]) for k in self.weights}
        meta = dict(self.meta, tint=False, palette={k: p[k] for k in self.weights})
        used = [k for k in p.get("proposed", ()) if k in self.weights and float(np.max(self.weights[k])) > 0.01]
        if used and "proposed" not in meta:
            meta["proposed"] = (f"{p.get('tier', 'custom')} {', '.join(f'{k} {p[k]}' for k in used)} is a proposed "
                                "token and needs the user's OK (PLAYBOOK 7 item 21)")
        return Tex(np.clip(self._mix(vals), 0, 1).astype(np.float32), self.alpha.copy(), meta)

    def tex(self, pal=None):
        return self.grey() if pal is None else self.color(pal)


def thickness(c: Canvas, sd, cap, step=1.25):
    """Local half-thickness (units, on the output-px grid): the radius of the biggest inscribed disc covering
    each inside pixel (a multi-scale opening in steps of `step`x, so it reads up to 1 - 1/step low), up to `cap`;
    0 outside. A horn's tip reads thin even where it joins a thick body (the plain distance-to-edge would not)."""
    m = c.lo(sd) <= 0
    depth = ndimage.distance_transform_edt(m) / c.unit_px
    th = np.where(m, 0.5 / c.unit_px, 0.0).astype(np.float32)
    r = 0.75 / c.unit_px
    while r <= cap * 1.25:
        core = depth >= r
        if not core.any():
            break
        cover = (ndimage.distance_transform_edt(~core) / c.unit_px <= r + 1.0 / c.unit_px) & m
        th = np.where(cover, r, th)
        r *= step
    return th


def _hi(c: Canvas, lo_arr, like):
    """An output-px array upsampled to the hi-res grid of `like` (linear)."""
    return ndimage.zoom(lo_arr, c.ss, order=1, mode="nearest", grid_mode=True)[:like.shape[0], :like.shape[1]]


def cap_line(c: Canvas, sd, inner, k=LINE_CAP):
    """The inner contour of a dark line (hi-res SDF, <= 0 inside the colour) with the line's depth held to k x the
    local half-thickness of the shape sd <= 0 (thickness()): min(inner, sd + k x thickness). A fat part keeps the
    line it was given; a thin part (an arm tip, a strand, a sliver) keeps a colour core of 1 - k of its width instead
    of turning into ink (PX.ink; LOOK.4 'the late frames keep their colour')."""
    m = sd <= 0
    if not m.any() or k <= 0:
        return inner
    depth = min(float(np.max((inner - sd)[m])), 2.0)
    if depth <= 0:
        return inner
    th = thickness(c, sd, depth / k, step=1.1)
    return np.minimum(inner, sd + k * _hi(c, th, sd)).astype(np.float32)


def ink_share(tex: Tex, luma=None, solid=None):
    """The dark share of a texture's solid pixels as PX.ink counts it (8-bit values: Rec.601 luma <= 0.35 among
    alpha >= 0.5), on one sprite or one cell."""
    G = gates.PX_GATES["ink"]
    luma = G["darkLuma"] if luma is None else luma
    solid = G["solidAlpha"] if solid is None else solid
    v = np.clip(np.round(tex.value * 255.0), 0, 255) / 255.0
    lum = v if v.ndim == 2 else 0.299 * v[..., 0] + 0.587 * v[..., 1] + 0.114 * v[..., 2]
    m = np.round(tex.alpha * 255.0) / 255.0 >= solid
    return float(((lum <= luma) & m).sum() / max(int(m.sum()), 1))


def ink_line_px(size_studs, cell_px, drawn=INK_LINE_PX, pps=GAMEPLAY_PPS):
    """Texture px of a line that is `drawn` px wide on screen at gameplay when the texture plays at `size_studs`
    (drawn 2 x Size wide at 22.4 px per stud, PLAYBOOK 0.3)."""
    return float(drawn) * float(cell_px) / (2.0 * float(size_studs) * pps)


def toon(c: Canvas, sd, *, rim=0.025, rim_side="in", edge=0.0, shade=0.22, highlight=0.05,
         light=LIGHT, hl_style="crescent", hl_inset=None, shade_k=None, hl_k=None, body_min=0.64,
         rim_thin=0.35, rim_k=None, aa=AA_PX, **meta):
    """Toon shading of a shape (PLAYBOOK 2.0 value roles, T2 flat bands, T4 rim).

    rim: ink outline width as a fraction of the frame width (use rim_fraction(Size)); 0 = none.
         rim_side 'in' keeps the silhouette, 'out' grows it by the rim.
    edge: a thin hue band just inside the rim (frosting edge), fraction of the frame width.
    shade: target share of the interior in the cast-shade band (0.15-0.30); 0 = none.
    highlight: target share of the interior (<= 0.10, T2); 0 = none. hl_style 'crescent' (along the
         lit edge) or 'spot' (a gloss dot). Holes and cut-outs get their rim and shade automatically,
         because everything is derived from the (eroded) SDF.
    shade_k / hl_k: fixed band offsets in units (reuse the peak frame's solved values across a sheet so
         the bands don't flicker); the solved values are returned in .meta.
    body_min: the body's floor share of the core (T2 bandTop >= 0.60 plus room for the anti-aliased
         band edges); shade, then highlight, shrink to keep it and .meta['reduced'] says so.
    rim_thin: where the shape is thinner than rim / rim_thin (half-thickness), the rim shrinks to
         rim_thin x the local half-thickness (0 = a fixed rim everywhere).
    rim_k: the local-width rim (soft family): rim = min(rim, rim_k x thickness()), the inscribed-disc
         half-thickness, so a horn or a thin crescent keeps its body colour to the tip instead of turning into
         an ink sliver (0.28 in protex.soft). Replaces rim_thin when given.
    """
    if not 0 <= highlight <= HIGHLIGHT_MAX:
        raise ValueError(f"highlight {highlight}: near-white must stay <= {HIGHLIGHT_MAX} (T2)")
    L = np.asarray(light, np.float64)
    L = L / np.linalg.norm(L)
    rim_u, edge_u = 2.0 * rim, 2.0 * edge
    sil, inner = (sd - rim_u, sd) if rim_side == "out" else (sd, sd + rim_u)
    if rim_u > 0 and rim_k is not None and rim_side != "out":
        if rim_k <= 0:
            raise ValueError("rim_k must be > 0 (the rim's share of the local half-thickness)")
        loc = np.minimum(rim_u, rim_k * thickness(c, sil, rim_u / rim_k)).astype(np.float32)
        inner = sil + _hi(c, loc, sil)
    elif rim_u > 0 and rim_thin > 0 and rim_side != "out":
        # thin parts (eroded slivers, arcs) keep a thinner rim, so they never turn into ink scratches
        cap = rim_u / rim_thin
        depth = np.clip(-c.lo(sil), 0, cap)
        R = int(math.ceil(cap * c.unit_px))
        W = ndimage.maximum_filter(depth, size=2 * R + 1, mode="constant")
        loc = np.minimum(rim_u, rim_thin * W).astype(np.float32)
        if loc.min() < rim_u:
            inner = sil + ndimage.zoom(loc, c.ss, order=1, mode="nearest", grid_mode=True)[:sil.shape[0], :sil.shape[1]]
    a = c.cov(sil, aa)
    i1 = c.cov(inner, aa) if rim_u > 0 else a
    core_sd = inner + edge_u
    i2 = c.cov(core_sd, aa) if edge_u > 0 else i1
    lo_core = c.lo(core_sd)
    m = lo_core <= 0
    n_in = max(int(m.sum()), 1)
    out = {"shade_k": None, "hl_k": None}
    # T2: the body must stay the dominant flat band (>= body_min of the core). A thick rim or edge
    # leaves less interior, so shade and then highlight give way first; the change is recorded.
    n_core = max(int((c.lo(sil) <= 0).sum()), 1)
    inner_share = m.sum() / n_core
    if m.any() and inner_share < body_min:
        out["warning"] = (f"the rim/edge leave only {inner_share:.2f} of the core for the body (< {body_min}): "
                          "T2 fails; draw the shape bigger in the frame or carry the edge with a twin (rim_plan)")
    if shade_k is None and hl_k is None and inner_share >= body_min and shade + highlight > 1 - body_min / inner_share:
        room = max(0.0, 1 - body_min / inner_share)
        hl2 = min(highlight, room / 2) if shade > 0 else min(highlight, room)
        sh2 = max(0.0, room - hl2) if shade > 0 else 0.0
        out["reduced"] = f"shade {shade}->{sh2:.3f}, highlight {highlight}->{hl2:.3f} so the body keeps {body_min} of the core (T2)"
        shade, highlight = sh2, hl2
    f_sh = np.zeros_like(a)
    if shade > 0 and m.any():
        if shade_k is None:
            shade_k = _share_solver(lambda k: float((m & (_lo_shift(lo_core, k * L[0], k * L[1], c.unit_px) > 0)).sum()) / n_in,
                                    target=shade)
        f_sh = 1.0 - c.cov(c.shift(core_sd, shade_k * L[0], shade_k * L[1]), aa)
        out["shade_k"] = round(float(shade_k), 5)
    f_hl = np.zeros_like(a)
    if highlight > 0 and m.any():
        inset = hl_inset if hl_inset is not None else max(0.6 * rim_u, c.px(2.0))
        s_hi = core_sd + inset
        lo_hi = c.lo(s_hi)
        if hl_style == "crescent":
            if hl_k is None:
                hl_k = _share_solver(lambda k: float(((lo_hi <= 0) & (_lo_shift(lo_hi, -k * L[0], -k * L[1], c.unit_px) > 0)).sum()) / n_in,
                                     target=highlight)
            f_hl = c.cov(np.maximum(s_hi, -c.shift(s_hi, -hl_k * L[0], -hl_k * L[1])), aa)
        elif hl_style == "spot":
            Xl, Yl = c.lo(c.X), c.lo(c.Y)

            def spot(r):
                ok = lo_hi <= -r
                if not ok.any():
                    return None
                score = np.where(ok, Xl * L[0] + Yl * L[1], -1e9)
                j = np.unravel_index(int(np.argmax(score)), score.shape)
                return float(Xl[j]), float(Yl[j])

            def share(r):
                p = spot(r)
                if p is None:
                    return 1.0
                return float(((np.hypot(Xl - p[0], Yl - p[1]) <= r) & (lo_hi <= 0)).sum()) / n_in

            if hl_k is None:
                hl_k = _share_solver(share, 0.0, 1.0, target=highlight)
            p = spot(hl_k)
            if p is not None:
                f_hl = c.cov(np.maximum(circle(c.X, c.Y, hl_k, *p), s_hi), aa)
        else:
            raise ValueError("hl_style must be crescent or spot")
        out["hl_k"] = round(float(hl_k), 5)
    w = {"rim": a - i1, "edge": i1 - i2}
    w["highlight"] = i2 * f_hl
    w["shade"] = i2 * (1 - f_hl) * f_sh
    w["body"] = i2 - w["highlight"] - w["shade"]
    keep = {"rim": rim_u > 0, "edge": edge_u > 0, "highlight": highlight > 0, "shade": shade > 0, "body": True}
    weights = {k: np.clip(c.down(v), 0, 1) for k, v in w.items() if keep[k]}
    meta.setdefault("kind", "sprite")
    meta.setdefault("lint", "crisp")
    meta.update(out)
    meta["rim"] = rim
    if rim_k is not None and rim_u > 0:
        meta["rim_k"] = rim_k
    return Toon(weights, np.clip(c.down(a), 0, 1), meta)


# ------------------------------------------------------------------------------------------
# Weighted brush line and T2 fitting (sticker family, promoted): the line is heavier on the shadow side
# ------------------------------------------------------------------------------------------
BODY_MIN_T2 = 0.645            # T2 bandTop >= 0.60 measured with the anti-aliased band edges: the modal band's
                               # floor share of the core the fitters aim at (sticker.BODY_MIN)


def _unit(light):
    L = np.asarray(light, np.float64)
    return L / np.linalg.norm(L)


def weighted_share(c: Canvas, sd, rim, weight=1.25, light=LIGHT):
    """Share of the core that hero_toon's weighted line takes (the output-px estimate it lands on)."""
    L = _unit(light)
    lo = c.lo(sd)
    core = lo <= 0
    if not core.any():
        return 0.0
    ru = 2.0 * rim
    d = weight * ru
    inner = np.maximum(lo + ru, lo_shift(lo, d * L[0], d * L[1], c.unit_px) + ru)
    return float((core & (inner > 0)).sum()) / float(core.sum())


def hero_toon(c: Canvas, sd, *, rim, weight=1.25, paints=(), meta=None, core_open=0.0, light=LIGHT):
    """Toon roles of a sticker whose ink is a brush line: `rim` (a fraction of the frame width, as toon()) on the
    lit side and (1 + weight) x rim on the shadow side (the inner edge is the silhouette pulled toward the light),
    so the weight change reads hand-drawn (T3: P90 >= 2 x median) and the heavy side is the shade. paints =
    [(region_sdf, role), ...] fill the inside in order (None regions are skipped); the body is the rest. core_open
    > 0 (units) opens the colour core by that radius: core slivers thinner than 2 x core_open join the ink.
    Returns a Toon (extra paint roles need grey(values) / color(extra=...))."""
    L = _unit(light)
    ru = 2.0 * rim
    d = weight * ru
    inner = np.maximum(sd + ru, c.shift(sd, d * L[0], d * L[1]) + ru) if d > 0 else sd + ru
    if core_open > 0:
        m = inner <= 0
        k = core_open * c.hunit
        er = ndimage.distance_transform_edt(m) > k
        inner = c.mask_sd((ndimage.distance_transform_edt(~er) <= k) & m) if er.any() else np.full_like(inner, 1e3)
    a = c.cov(sd)
    i1 = np.minimum(c.cov(inner), a)
    w = {"rim": a - i1}
    taken = np.zeros_like(a)
    for region, role in paints:
        if region is None:
            continue
        e = np.clip(np.minimum(c.cov(np.maximum(region, inner)), i1) - taken, 0, None)
        w[role] = w.get(role, 0) + e
        taken = taken + e
    w["body"] = np.clip(i1 - taken, 0, None)
    weights = {k: np.clip(c.down(v), 0, 1) for k, v in w.items()}
    return Toon(weights, np.clip(c.down(a), 0, 1), dict(meta or {}, kind="sprite", lint="crisp", rim=rim, weight=weight))


def t2_fit(c: Canvas, sd, rim, paints_fn, *, weight=1.25, body_min=BODY_MIN_T2, merge=(), core_open=0.0,
           scales=(1.0, 0.75, 0.5, 0.25, 0.0), light=LIGHT):
    """hero_toon with paints_fn(scale) -> paints; the paints shrink (scale 1 -> 0) until the modal band (the body,
    or the ink of a dark-body bit) holds body_min of the core (T2). merge: paint roles whose value sits inside
    the body's T2 band (texlint's band is the modal luma +-0.06; a facet at body x 0.93 merges), counted with the
    body. Returns (Toon, scale). Check the result with t2_estimate() on the rendered Tex: role shares cannot see
    two roles of near-equal luma merging into one band."""
    tn, s = None, 1.0
    for s in scales:
        tn = hero_toon(c, sd, rim=rim, weight=weight, paints=paints_fn(s), core_open=core_open, light=light)
        sh = tn.shares()
        if max(sh.get("body", 0.0) + sum(sh.get(k, 0.0) for k in merge), sh.get("rim", 0.0)) >= body_min:
            break
    tn.meta["t2_scale"] = s
    return tn, s


def t2_estimate(tex: Tex, core=0.5):
    """The luma-aware T2 estimate protex.measure will read on this texture (one sprite or cell): the greedy flat
    bands of the core's luma (modal value +-0.06, three times) -> {'bandTop', 'band3'}. Roles of near-equal luma
    merge into one band here, as they do in the measure (T2 >= 0.60 / 0.88)."""
    v = tex.value
    lum = v if v.ndim == 2 else 0.299 * v[..., 0] + 0.587 * v[..., 1] + 0.114 * v[..., 2]
    vals = lum[tex.alpha >= core].astype(np.float64)
    shares = []
    n0 = max(len(vals), 1)
    for _ in range(3):
        if len(vals) == 0:
            shares.append(0.0)
            continue
        hist, edges = np.histogram(vals, bins=50, range=(0, 1))
        i = int(np.argmax(hist))
        sel = np.abs(vals - (edges[i] + edges[i + 1]) / 2) <= 0.06
        shares.append(float(sel.sum() / n0))
        vals = vals[~sel]
    return {"bandTop": round(shares[0], 4), "band3": round(sum(shares), 4)}


# ------------------------------------------------------------------------------------------
# Dark twins (L3, U7): the same texture re-tinted; a silhouette file only when one is needed
# ------------------------------------------------------------------------------------------
def darkest_shade(tint):
    """The darkest shade of a tint (L3: a twin is the hue's darkest shade or ink): a TIERS name -> its rim token;
    a '#RRGGBB' that is a tier body -> that tier's rim; any other hex -> body x TWIN_SHADE_K [Choice]."""
    if isinstance(tint, str) and tint in TIERS:
        return TIERS[tint].get("rim", INK)
    h = rgb_hex(hex_rgb(tint))
    for t in TIERS.values():
        if t["body"].upper() == h.upper():
            return t.get("rim", INK)
    return rgb_hex(hex_rgb(h) * TWIN_SHADE_K)


def twin_spec(kind="outline", *, ratio=None, color=None, size=None, tint=None):
    """Layer settings for a dark twin of a sprite (the same texture file, re-tinted: PLAYBOOK 2.15, K5).
    kind: outline (1.2-1.35x, behind), motion (0.8-1.2x), core (0.7-0.8x, inside the light copy).
    color: the twin's Color (default ink #0B0820, U7.3); tint: for a grey tint texture, the lit layer's Color (a
    tier name or hex) -> the twin takes that tint's darkest shade (darkest_shade) unless `color` is given.
    Opacity follows L3: peak Transparency 0.2-0.5 = peakOpacity 0.5-0.8; viewOpacity is what previews draw."""
    if kind not in TWIN_RATIOS:
        raise ValueError(f"twin kind must be one of {', '.join(TWIN_RATIOS)}")
    lo, hi = TWIN_RATIOS[kind]
    r = TWIN_DEFAULT[kind] if ratio is None else float(ratio)
    if not lo - 1e-9 <= r <= hi + 1e-9:
        raise ValueError(f"{kind} twin ratio {r} outside {lo}-{hi} (L3, U7.1)")
    if color is None:
        color = darkest_shade(tint) if tint is not None else INK
    if color.upper() == "#000000":
        raise ValueError("Candy twins are never #000000 (U7.3): use ink #0B0820 or the darkest shade")
    spec = {"kind": kind, "texture": "same file as the lit layer, re-tinted", "SizeScale": r, "Color": color,
            "LightEmission": 0, "Brightness": 1, "peakOpacity": list(TWIN_OPACITY),
            "peakTransparency": list(TWIN_TRANSPARENCY), "viewOpacity": TWIN_VIEW,
            "ZOffsetDelta": list(TWIN_Z[kind]) if TWIN_Z[kind] else "compose decides (inside the light copy)",
            "rule": "L3 (peak Transparency 0.2-0.5), U7.1, U7.3 colour"}
    if tint is not None:
        spec["tint"] = tint
    if size is not None:
        spec["Size"] = round(size * r, 4)
        spec["edge_px"] = {k: round((r - 1) / 2 * 2 * size * p, 2)
                           for k, p in (("gameplay", GAMEPLAY_PPS), ("phone_small", PHONE_PPS))}
    return spec


def silhouette(tex: Tex, color=None, grow_px=0):
    """A flat copy of the shape: grey 1.0 (tint it dark with Color) or baked `color`. grow_px dilates
    it by whole pixels. Use for a contrast-twin file or a UI shadow; emitter twins reuse the file."""
    a = tex.alpha
    if grow_px > 0:
        a = ndimage.grey_dilation(a, footprint=np.hypot(*np.mgrid[-grow_px:grow_px + 1, -grow_px:grow_px + 1]) <= grow_px + 0.5)
    v = np.ones(a.shape + ((3,) if color else ()), np.float32)
    if color:
        v = v * hex_rgb(color)
    return Tex(v, a.astype(np.float32), dict(tex.meta, tint=color is None, twin=True))


# ------------------------------------------------------------------------------------------
# Outline files (PLAYBOOK 2.16 pipeline A step 4, L3, R1): the dark layer of a thin or eroding texture
# ------------------------------------------------------------------------------------------
OUTLINE_Z = (-0.2, -0.05)      # the outline layer sits just behind the lit one (ZOffset delta)


def outline_frame(c: Canvas, sd, grow, *, follow=None, gmin=0.0):
    """One frame of an OUTLINE FILE: the frame's own silhouette grown by `grow` units, grey 1.0 (the emitter's
    Color tints it ink; SizeScale 1.0 behind the lit layer). follow=None grows it evenly (the line family: a
    thin stroke gets a band on both sides); follow=k makes the grow follow the lit shape's local width
    (k x the half-thickness of the nearest inside pixel, at least min(gmin, 2 x that), smoothed; the soft family
    uses k = 1.0), so a thin crescent gets a thin edge and a horn stays a horn. Returns a Tex (a sprite)."""
    if follow is None:
        return c.finish(1.0, c.cov(sd - grow), tint=True, part="outline")
    m = c.lo(sd) <= 0
    if not m.any():
        return c.finish(1.0, np.zeros(sd.shape, np.float32), tint=True, part="outline")
    th = thickness(c, sd, grow / follow)
    iy, ix = ndimage.distance_transform_edt(~m, return_distances=False, return_indices=True)
    tn = th[iy, ix]
    g_lo = ndimage.gaussian_filter(np.minimum(grow, np.maximum(follow * tn, np.minimum(gmin, 2.0 * tn))).astype(np.float32), 1.5)
    return c.finish(1.0, c.cov(sd - _hi(c, g_lo, sd)), tint=True, part="outline")


def outline_file(tex: Tex, grow_px, *, grid=None):
    """The outline file of a finished texture: every frame's silhouette (alpha >= 0.5) grown by `grow_px` output
    px with a 1 px anti-aliased ramp, per cell (nothing leaks across cells), grey 1.0 (tint it ink with the
    outline emitter's Color). Keeps kind/layout/mode, so the two sheets play in step. Use it when the generator
    has no part='outline' of its own; a generator's own outline (outline_frame on the SDF) is sharper."""
    g = grid or gates.FLIPBOOK_GRIDS.get(tex.meta.get("layout", ""), 1)
    h, w = tex.alpha.shape
    ch, cw = h // g, w // g
    out = np.zeros_like(tex.alpha)
    for r in range(g):
        for q in range(g):
            sl = (slice(r * ch, (r + 1) * ch), slice(q * cw, (q + 1) * cw))
            a = tex.alpha[sl]
            m = a >= 0.5
            if not m.any():
                continue
            dout = ndimage.distance_transform_edt(~m)                   # px from the shape (0 inside)
            ramp = np.clip(grow_px + 0.5 - (dout - 0.5), 0, 1)           # 1 inside the grown band, 1 px AA ramp
            out[sl] = np.maximum(a, np.where(m, 1.0, ramp)).astype(np.float32)
    meta = {k: v for k, v in tex.meta.items() if k not in ("palette", "proposed", "twin", "gen")}
    meta.update(tint=True, part="outline", outline={"grow_px": float(grow_px), "Color": INK, "SizeScale": 1.0,
                                                   "peakOpacity": list(TWIN_OPACITY), "viewOpacity": TWIN_VIEW,
                                                   "ZOffsetDelta": list(OUTLINE_Z)})
    return Tex(np.ones_like(tex.alpha), out, meta)


def union_exact(c: Canvas, *sds):
    """The exact SDF of a union (EDT of the combined hi-res mask): a plain min() of SDFs is exact outside but
    leaves crease lines where shapes meet at a notch, which shift and shade bands then trace."""
    m = np.zeros(sds[0].shape, bool)
    for s in sds:
        m |= s <= 0
    return c.mask_sd(m)


# ------------------------------------------------------------------------------------------
# Piece cleaning (6.3: no scribbles, no grommets) and windowed strokes (build time)
# ------------------------------------------------------------------------------------------
def clean(c: Canvas, sd, min_depth, min_area, hole_min=0.0):
    """Drops whole pieces thinner than min_depth (their largest inscribed radius, units) or smaller than
    min_area (units^2): an isolated sliver reads as a scribble (6.3); horns on thicker pieces keep their sharp
    tips. hole_min > 0 fills pinholes narrower than that radius (a pinhole with an edge reads as a grommet)."""
    m = c.lo(sd) <= 0
    if not m.any():
        return sd
    if hole_min > 0:
        holes = ndimage.binary_fill_holes(m) & ~m
        if holes.any():
            hl, hn = ndimage.label(holes)
            hd = ndimage.distance_transform_edt(holes) / c.unit_px
            small = np.zeros(hn + 1, bool)
            small[1:] = np.asarray(ndimage.maximum(hd, hl, np.arange(1, hn + 1))) < hole_min
            if small.any():
                fill = np.kron(ndimage.binary_dilation(small[hl], iterations=1), np.ones((c.ss, c.ss), bool))
                sd = np.where(fill, np.minimum(sd, -c.px(1)), sd).astype(np.float32)
                m = c.lo(sd) <= 0
    lab, n = ndimage.label(m)
    idx = np.arange(1, n + 1)
    depth = ndimage.distance_transform_edt(m) / c.unit_px
    mx = np.asarray(ndimage.maximum(depth, lab, idx))
    ar = np.asarray(ndimage.sum(m, lab, idx)) / c.unit_px ** 2
    drop = np.zeros(n + 1, bool)
    drop[1:] = (mx < min_depth) | (ar < min_area)
    if not drop.any():
        return sd
    hi = np.kron(ndimage.binary_dilation(drop[lab], iterations=2), np.ones((c.ss, c.ss), bool))
    return np.where(hi, np.maximum(sd, c.px(3)), sd).astype(np.float32)


def drop_moons(c: Canvas, sd, share=0.10, solidity=0.72):
    """Drops small detached crescents: a piece under `share` of the largest piece's area whose area is under
    `solidity` of its convex hull (a loose moon cut off a rim reads as a stray symbol). Round pieces stay."""
    import cv2
    m = c.lo(sd) <= 0
    lab, n = ndimage.label(m)
    if n < 2:
        return sd
    ar = np.asarray(ndimage.sum(m, lab, np.arange(1, n + 1)))
    drop = np.zeros(n + 1, bool)
    for k in np.nonzero(ar < share * ar.max())[0]:
        ys, xs = np.nonzero(lab == k + 1)
        pts = np.stack([xs, ys], 1).astype(np.int32)
        hull = cv2.convexHull(pts)
        canvas = np.zeros(m.shape, np.uint8)
        cv2.fillConvexPoly(canvas, hull, 1)
        if ar[k] < solidity * max(float(canvas.sum()), 1.0):
            drop[k + 1] = True
    if not drop.any():
        return sd
    hi = np.kron(ndimage.binary_dilation(drop[lab], iterations=2), np.ones((c.ss, c.ss), bool))
    return np.where(hi, np.maximum(sd, c.px(3)), sd).astype(np.float32)


FAR = 1e3                      # the SDF value far from a windowed stroke (only the sign and the AA ramp matter there)


def win_slices(c: Canvas, x0, y0, x1, y1):
    """Hi-res (row, column) slices covering the box (units, y up), clipped to the canvas."""
    H, W = c.X.shape
    j0 = int(math.floor(x0 * c.hunit + W / 2)) - 1
    j1 = int(math.ceil(x1 * c.hunit + W / 2)) + 1
    i0 = int(math.floor(H / 2 - y1 * c.hunit)) - 1
    i1 = int(math.ceil(H / 2 - y0 * c.hunit)) + 1
    return slice(max(0, i0), min(H, i1)), slice(max(0, j0), min(W, j1))


def win_min(c: Canvas, d, box, fn):
    """d = min(d, fn(X, Y)) evaluated only inside box (x0, y0, x1, y1 in units); in place, returns d."""
    ys, xs = win_slices(c, *box)
    if ys.stop > ys.start and xs.stop > xs.start:
        np.minimum(d[ys, xs], fn(c.X[ys, xs], c.Y[ys, xs]), out=d[ys, xs])
    return d


def stroke(c: Canvas, pts, radii, pad=0.2):
    """polyline() evaluated in windows: the exact SDF of a chain of tapered capsules through pts (a radius per
    point) within `pad` units of the stroke, FAR beyond. pad must cover whatever reads the field near the shape
    (smooth-union blends, toon band offsets). About 5x faster than polyline() on a full hi-res grid."""
    out = np.full(c.X.shape, FAR, np.float32)
    pts = np.asarray(pts, np.float64)
    radii = np.broadcast_to(np.asarray(radii, np.float64), (len(pts),))
    for i in range(len(pts) - 1):
        (ax, ay), (bx, by) = pts[i], pts[i + 1]
        m = max(radii[i], radii[i + 1]) + pad
        win_min(c, out, (min(ax, bx) - m, min(ay, by) - m, max(ax, bx) + m, max(ay, by) + m),
                lambda X, Y, a=(ax, ay), b=(bx, by), ra=radii[i], rb=radii[i + 1]: tapered(X, Y, a, b, ra, rb))
    return out


# ------------------------------------------------------------------------------------------
# Erosion operators for OneShot sheets (PLAYBOOK 2.16 step 3, T5): only the mask changes
# ------------------------------------------------------------------------------------------
def shape_radius(c: Canvas, sd, center=(0.0, 0.0)):
    """Largest distance from `center` of the inside of sd (units)."""
    m = c.lo(sd) <= 0
    if not m.any():
        return 0.0
    return float(np.hypot(c.lo(c.X)[m] - center[0], c.lo(c.Y)[m] - center[1]).max())


def _erode(c, sd, v):
    return np.maximum(sd, c.field_sd(-v))


def erode_inside_out(c: Canvas, sd, e, *, center=(0.0, 0.0), wobble=0.25, freq=2.0, seed=0):
    """A hole opens at `center` and grows outward (the poof). e: 0 intact .. 1 gone. wobble: noise
    amplitude of the hole edge, as a share of the shape radius."""
    R = max(shape_radius(c, sd, center), 1e-3)
    n = fbm(c.X, c.Y, freq, 2, seed=seed)
    v = np.hypot(c.X - center[0], c.Y - center[1]) / R + wobble * (1 + n) - e * (1 + 2 * wobble)
    return _erode(c, sd, v)


def erode_bite(c: Canvas, sd, e, *, side=(1.0, 0.0), wobble=0.2, freq=2.0, seed=0):
    """A bite eats the shape from one side (`side` points at where it starts). e: 0 .. 1 gone."""
    s = np.asarray(side, np.float64)
    s = s / np.linalg.norm(s)
    proj = c.X * s[0] + c.Y * s[1]
    m = c.lo(sd) <= 0
    if not m.any():
        return sd
    lp = c.lo(proj)[m]
    hi, lo_ = float(lp.max()), float(lp.min())
    n = fbm(c.X, c.Y, freq, 2, seed=seed)
    v = (hi - proj) / max(hi - lo_, 1e-3) + wobble * (1 + n) - e * (1 + 2 * wobble)
    return _erode(c, sd, v)


def soften(c: Canvas, sd, r):
    """Rounds convex tips and concave notches by r units (an opening then a closing on the hi-res
    mask): Candy has no shards (6.3), so eroded pieces stay rounded. Returns an EDT-based SDF."""
    if r <= 0:
        return sd
    k = r * c.hunit

    def grow(m):          # dilation by k; an empty mask stays empty
        return ndimage.distance_transform_edt(~m) <= k if m.any() else m

    def shrink(m):        # erosion by k; a full mask stays full
        return ~grow(~m) if not m.all() else m

    m = grow(shrink(sd <= 0))           # opening: tips and specks under r round off or go
    m = shrink(grow(m))                 # closing: notches under r fill
    return c.mask_sd(m)


CRACK_WIDTH = 0.35             # erode_noise(mode='crack'): |n| under this is the crack valley (soft family [Choice])


def erode_noise(c: Canvas, sd, e, *, freq=2.5, octaves=1, edge_bias=0.35, seed=0, mode="smooth", drift=0.0):
    """Noise dissolve: holes open, grow and merge (95#5-style decay). edge_bias > 0 makes thin rims
    and edges go before the thick middle. e: 0 intact .. 1 gone.
    mode 'smooth' thresholds the smooth noise (round holes, round necks); 'crack' opens holes along the noise's
    zero lines (a |n| valley), so the pieces left are islands with pointed corners where cracks meet (95#5, 39#9;
    the soft family's noise decay uses it with edge_bias 0.15). drift > 0 lets the field ride an outward drift
    (the noise is read at X / (1 + drift), so it moves with pieces that drift)."""
    if mode not in ("smooth", "crack"):
        raise ValueError("mode must be smooth or crack")
    depth = np.clip(-sd / max(float(-c.lo(sd).min()), 1e-3), 0, 1)
    k = 1.0 + drift
    n = fbm(c.X / k, c.Y / k, freq, octaves, seed=seed)
    if mode == "crack":
        v = (1 - edge_bias) * np.clip(np.abs(n) / CRACK_WIDTH, 0, 1) ** 0.8 + edge_bias * depth + 0.04 - e
    else:
        v = (1 - edge_bias) * (0.5 + 0.5 * n) + edge_bias * depth - e
    return _erode(c, sd, v)


def break_arcs(c: Canvas, sd_band, half_width, fill, *, n=7, center=(0.0, 0.0), jitter=0.35, deg=0.0, seed=0):
    """Breaks a closed band into n arcs with round ends ("sprinkle arcs"). fill: share of each sector
    kept (1 = continuous; 0.61 then 0.24 in 116#3). half_width: the band's half-width in units."""
    if fill >= 1.0:
        return sd_band
    rng = np.random.default_rng(seed)
    per = 2 * math.pi / n
    fk = np.clip(fill * (1 + jitter * (rng.random(n) * 2 - 1)), 0.02, 0.98)
    ok = jitter * (rng.random(n) - 0.5) * per * (1 - fk)
    dx, dy = c.X - center[0], c.Y - center[1]
    th = np.mod(np.arctan2(dy, dx) - math.radians(deg), 2 * math.pi)
    k = np.minimum((th / per).astype(np.int64), n - 1)
    phi = th - (k + 0.5) * per - ok[k]
    dt = (np.abs(phi) - fk[k] * per / 2) * np.hypot(dx, dy)
    cl = np.maximum(sd_band + half_width, 0)
    return np.where(dt > 0, np.hypot(dt, cl) - half_width, sd_band).astype(np.float32)


def star_arms(n=4, r=SPAN, ratio=1.3, deg=90.0):
    """Arms (root, tip) of an n-point glint; the vertical arms are `ratio` x the horizontal (2.2)."""
    arms = []
    for k in range(n):
        a = math.radians(deg + k * 360.0 / n)
        L = r / ratio + (r - r / ratio) * abs(math.sin(a))
        arms.append(((0.0, 0.0), (L * math.cos(a), L * math.sin(a))))
    return arms


def fat_needle_dots(c: Canvas, arms, t, *, fat=0.16, needle=0.05, taper=2.0, shorten=0.33, t_dots=0.7,
                    dots=3, hub=1.1, tip_px=0.5):
    """Twinkle erosion (26#4): fat arms thin into needles and shorten (front-loaded), then the arms
    break into dots that shrink away. arms: [(root, tip)] in units; fat/needle: root radius (units);
    taper: width exponent along the arm (2-3 = concave needle); t: 0 .. 1."""
    t = float(np.clip(t, 0, 1))
    tip_r = c.px(tip_px)
    out = None
    if t < t_dots:
        u = t / t_dots
        w = fat + (needle - fat) * ease_out(u, 2)
        L = 1 - (1 - shorten) * ease_out(u, 2)
        for (a, b) in arms:
            pts = [(a[0] + (b[0] - a[0]) * L * s, a[1] + (b[1] - a[1]) * L * s) for s in np.linspace(0, 1, 7)]
            radii = [max(w * (1 - s) ** taper, tip_r) for s in np.linspace(0, 1, 7)]
            d = polyline(c.X, c.Y, pts, radii)
            out = d if out is None else np.minimum(out, d)
        if hub > 0:
            out = np.minimum(out, circle(c.X, c.Y, hub * w, *arms[0][0]))
        return out
    # the needle breaks from the tip inward: a shrinking stub stays at the root, dots drift outward
    u = (t - t_dots) / max(1 - t_dots, 1e-6)
    fade = (1 - u) ** 0.6
    for (a, b) in arms:
        stub = shorten * 0.45 * (1 - u)
        if stub > 0:
            pts = [(a[0] + (b[0] - a[0]) * stub * s, a[1] + (b[1] - a[1]) * stub * s) for s in np.linspace(0, 1, 4)]
            radii = [max(needle * 0.8 * (1 - s) ** taper * fade, tip_r) for s in np.linspace(0, 1, 4)]
            d = polyline(c.X, c.Y, pts, radii)
            out = d if out is None else np.minimum(out, d)
        for j in range(dots):
            s = (0.55 + 0.45 * j / max(dots - 1, 1)) * (1 + 0.3 * u)
            p = (a[0] + (b[0] - a[0]) * shorten * s, a[1] + (b[1] - a[1]) * shorten * s)
            r = max(needle * 0.45 * (1.2 - 0.5 * s), c.px(1.2)) * fade
            d = circle(c.X, c.Y, r, *p)
            out = d if out is None else np.minimum(out, d)
    if hub > 0:
        out = np.minimum(out, circle(c.X, c.Y, hub * needle * 0.8 * fade, *arms[0][0]))
    return out


# ------------------------------------------------------------------------------------------
# Front-loaded timelines (T5, TM1): the change happens early, the decay is long
# ------------------------------------------------------------------------------------------
def ease_out(t, p=3.0):
    return 1.0 - (1.0 - np.clip(t, 0, 1)) ** p


def ease_in(t, p=2.0):
    return np.clip(t, 0, 1) ** p


def ease_in_out(t, p=2.0):
    t = np.clip(t, 0, 1)
    return np.where(t < 0.5, 0.5 * (2 * t) ** p, 1 - 0.5 * (2 - 2 * t) ** p)


@dataclass(frozen=True)
class Key:
    """One frame of a planned sheet. grow: 0..1 toward the peak silhouette (radius factor); erode:
    0 intact .. 1 gone; t: 0..1 over the used frames."""
    i: int
    t: float
    phase: str
    grow: float
    erode: float
    empty: bool


def plan(frames=16, kind="pop", *, used=None, peak=None, grow_from=0.35, grow_ease=3.0,
         erode_from=0.05, erode_to=0.9, erode_ease=1.0):
    """Frame keys for a OneShot sheet (PLAYBOOK T5, 2.4, 2.16).
    pop: frame 0 small (grow_from radius 0.35 -> area 0.12 <= 0.2), ease-out growth to the peak at
         about 20 % of the used frames, then erosion to the last used frame, then empty frames.
    decay: frame 0 is the peak (the Size curve pins the growth); erosion over the used frames.
    loop: every frame intact, t = i / frames for loop_noise."""
    if kind not in ("pop", "decay", "loop"):
        raise ValueError("kind must be pop, decay or loop")
    if kind == "loop":
        return [Key(i, i / frames, "loop", 1.0, 0.0, False) for i in range(frames)]
    used = used or (frames if frames <= 4 or kind == "decay" else frames - 1)
    if not 2 <= used <= frames:
        raise ValueError(f"used {used} must be 2..{frames}")
    peak = (0 if kind == "decay" else max(1, round(0.2 * (used - 1)))) if peak is None else peak
    keys = []
    for i in range(frames):
        t = i / max(used - 1, 1)
        if i >= used:
            keys.append(Key(i, 1.0, "empty", 0.0, 1.0, True))
        elif i < peak:
            g = grow_from + (1 - grow_from) * float(ease_out(i / peak, grow_ease))
            keys.append(Key(i, t, "grow", g, 0.0, False))
        elif i == peak:
            keys.append(Key(i, t, "peak", 1.0, 0.0, False))
        else:
            u = (i - peak) / max(used - 1 - peak, 1)
            keys.append(Key(i, t, "erode", 1.0, erode_from + (erode_to - erode_from) * u ** erode_ease, False))
    return keys


def resample(table, n, log=False):
    """A measured table (TABLES) stretched onto n frames; log=True for geometric decays."""
    v = np.asarray(table, np.float64)
    x = np.linspace(0, len(v) - 1, n)
    if log:
        return np.exp(np.interp(x, np.arange(len(v)), np.log(np.maximum(v, 1e-6))))
    return np.interp(x, np.arange(len(v)), v)


# ------------------------------------------------------------------------------------------
# Sheets: layout, margin and assembly (PLAYBOOK 2.0, T6)
# ------------------------------------------------------------------------------------------
def border_px(side):
    """The empty ring every frame keeps: max(2 px, 3 % of the side) (vfxcheck T2)."""
    return max(gates.BORDER_MIN_PX, int(math.ceil(gates.BORDER_FRAC * side)))


def margin(alpha):
    """(extent, ring_max) of one frame: extent = largest |x|,|y| of alpha >= 0.1 as a share of the
    half-cell (texlint's measure); ring_max = the largest alpha inside the border ring."""
    h, w = alpha.shape
    ys, xs = np.nonzero(alpha >= 0.1)
    ext = 0.0
    if len(xs):
        ext = float(max(np.abs(xs - (w - 1) / 2).max() / (w / 2), np.abs(ys - (h - 1) / 2).max() / (h / 2)))
    b = border_px(min(h, w))
    ring = max(alpha[:b].max(), alpha[-b:].max(), alpha[:, :b].max(), alpha[:, -b:].max())
    return ext, float(ring)


def cells(tex: Tex, grid=None):
    """Splits a sheet into its frames (row-major, the Roblox frame order)."""
    g = grid or gates.FLIPBOOK_GRIDS.get(tex.meta.get("layout", ""), 1)
    h, w = tex.alpha.shape
    ch, cw = h // g, w // g
    out = []
    for r in range(g):
        for q in range(g):
            sl = (slice(r * ch, (r + 1) * ch), slice(q * cw, (q + 1) * cw))
            out.append(Tex(tex.value[sl].copy(), tex.alpha[sl].copy(), dict(tex.meta, kind="sprite", layout="None")))
    return out


def layout_for(life_min, life_max=None, timescale=1.0):
    """Picks the flipbook grid for a Lifetime range (T6 table) and checks fps = frames / (Lifetime /
    TimeScale) at both ends is 16-60. Raises with the numbers when no grid fits."""
    life_max = life_max or life_min
    mid = 0.5 * (life_min + life_max)
    order = sorted((2, 4, 8), key=lambda g: 0 if any(g == G and lo <= mid <= hi for G, lo, hi in LAYOUT_BY_LIFE) else 1)
    tried = []
    for g in order:
        n = g * g
        fps = (n / (life_min / timescale), n / (life_max / timescale))
        tried.append(f"{g}x{g}: {fps[1]:.0f}-{fps[0]:.0f} fps")
        if fps[0] <= FPS_MAX + 1e-9 and fps[1] >= FPS_MIN - 1e-9:
            return {"grid": g, "layout": f"{g}x{g}", "frames": n, "cell_px": MAX_SIDE // g,
                    "fps": [round(fps[0], 1), round(fps[1], 1)], "rule": "T6"}
    raise ValueError(f"Lifetime {life_min}-{life_max} s at TimeScale {timescale}: no grid keeps 16-60 fps "
                     f"({'; '.join(tried)}); narrow the Lifetime spread or change TimeScale")


FRAME_NOTES = ("warning", "reduced")    # toon() notes that describe one frame, not the sheet


def sheet(frames, grid=None, *, mode="OneShot", lint=None, strict=True, **meta):
    """Assembles frames (Tex, one per cell, row-major) into a 2x2, 4x4 or 8x8 sheet. Missing frames
    are padded empty (count them in the visible time, T6). Refuses sheets over 1024 px, and (strict)
    any frame that reaches the border ring or past EXTENT_MAX of its half-cell."""
    frames = list(frames)
    if not frames:
        raise ValueError("no frames")
    g = grid or next((k for k in (2, 4, 8) if k * k >= len(frames)), None)
    if g not in (2, 4, 8) or len(frames) > g * g:
        raise ValueError(f"{len(frames)} frames do not fit a 2x2, 4x4 or 8x8 grid")
    cell = frames[0].alpha.shape[0]
    colour = frames[0].value.ndim == 3
    for i, f in enumerate(frames):
        if f.alpha.shape != (cell, cell):
            raise ValueError(f"frame {i}: {f.alpha.shape[1]}x{f.alpha.shape[0]}, expected square {cell}")
        if (f.value.ndim == 3) != colour:
            raise ValueError(f"frame {i}: mixes grey and colour frames")
    if cell * g > MAX_SIDE or cell * g not in gates.POW2_SIDES:
        raise ValueError(f"{g}x{g} of {cell} px = {cell * g} px: sheets are a power of two <= {MAX_SIDE}")
    bad = []
    for i, f in enumerate(frames):
        ext, ring = margin(f.alpha)
        if ext > EXTENT_MAX or ring > 0:
            bad.append(f"frame {i}: extent {ext:.3f} (<= {EXTENT_MAX}), ring alpha {ring:.3f} (0)")
    if bad and strict:
        raise MarginError("cell margin (PLAYBOOK 2.0): " + "; ".join(bad))
    n = g * g
    side = cell * g
    value = np.ones((side, side, 3) if colour else (side, side), np.float32)
    alpha = np.zeros((side, side), np.float32)
    for i, f in enumerate(frames):
        r, q = divmod(i, g)
        value[r * cell:(r + 1) * cell, q * cell:(q + 1) * cell] = f.value
        alpha[r * cell:(r + 1) * cell, q * cell:(q + 1) * cell] = f.alpha
    m = {k: v for k, v in frames[0].meta.items() if k not in ("kind", "layout", "mode", "shade_k", "hl_k") + FRAME_NOTES}
    notes = {}
    for i, f in enumerate(frames):                   # per-frame notes stay per frame (never frame 0's for the sheet)
        got = {k: f.meta[k] for k in FRAME_NOTES if f.meta.get(k)}
        if got:
            notes[i] = got
    if notes:
        m["frame_notes"] = notes
    m.update(kind="flipbook", layout=f"{g}x{g}", mode=mode, frames=n, used=len(frames), lint=lint or m.get("lint", "crisp"))
    m.update(meta)
    return Tex(value, alpha, m)


# ------------------------------------------------------------------------------------------
# Output: straight alpha, colour bleed, PNG metadata (compatible with vfxtex.py save/pack)
# ------------------------------------------------------------------------------------------
def bleed(rgb8, a8, grid=1, min_alpha=1):
    """Every pixel with alpha < min_alpha takes the RGB of the nearest visible pixel of its own
    cell, so filtering and mips never pull a dark fringe in (PLAYBOOK 2.0). Alpha is untouched."""
    out = rgb8.copy()
    H, W = a8.shape
    ch, cw = H // grid, W // grid
    for cy in range(grid):
        for cx in range(grid):
            sl = (slice(cy * ch, (cy + 1) * ch), slice(cx * cw, (cx + 1) * cw))
            src = a8[sl] >= min_alpha
            if src.all():
                continue
            if not src.any():
                out[sl] = 255
                continue
            iy, ix = ndimage.distance_transform_edt(~src, return_distances=False, return_indices=True)
            cell = rgb8[sl]
            out[sl] = np.where(src[..., None], cell, cell[iy, ix])
    return out


BAKED_HUE_ALPHA = 0.5       # baked_hues: the solid pixels (alpha >= 0.5) ...
BAKED_HUE_SHARE = 0.03      # ... a colour holding >= 3 % of them is a hue (AA and gradient steps are not) ...
BAKED_HUE_MERGE = 32        # ... unless it sits within 32 RGB levels (Euclidean, 0-255) of a commoner one
BAKED_HUE_MAX = 6


def baked_hues(tex: Tex):
    """The hues a colour texture bakes, for a pack manifest's `hues` (vfxcheck T6 and R6): its palette's values
    when the generator records one (meta palette {role: hex}), else the commonest colours of its solid pixels
    (16 levels per channel, the mean colour of each bin), each >= BAKED_HUE_SHARE and not within BAKED_HUE_MERGE
    of a commoner one, up to BAKED_HUE_MAX. [] for a tint texture."""
    if tex.value.ndim != 3:
        return []
    pal = tex.meta.get("palette")
    if isinstance(pal, dict) and pal:
        return sorted({v for v in pal.values() if isinstance(v, str)})
    rgb = np.clip(np.round(tex.value[tex.alpha >= BAKED_HUE_ALPHA] * 255.0), 0, 255).astype(np.int32)
    if not len(rgb):
        return []
    q = rgb // 16
    _, inv, cnt = np.unique(q[:, 0] * 256 + q[:, 1] * 16 + q[:, 2], return_inverse=True, return_counts=True)
    inv = inv.reshape(-1)
    out = []
    for i in np.argsort(-cnt, kind="stable"):
        if cnt[i] < BAKED_HUE_SHARE * len(rgb) or len(out) >= BAKED_HUE_MAX:
            break
        c = rgb[inv == i].mean(0)
        if all(np.linalg.norm(c - o) > BAKED_HUE_MERGE for o in out):
            out.append(c)
    return [rgb_hex(c / 255.0) for c in out]


def to_rgba8(tex: Tex):
    """Quantised straight-alpha RGBA with the colour bled under alpha 0."""
    v = tex.value
    rgb = v if v.ndim == 3 else np.repeat(v[..., None], 3, axis=2)
    rgb8 = np.clip(np.round(rgb * 255.0), 0, 255).astype(np.uint8)
    a8 = np.clip(np.round(tex.alpha * 255.0), 0, 255).astype(np.uint8)
    g = gates.FLIPBOOK_GRIDS.get(tex.meta.get("layout", ""), 1)
    return np.dstack([bleed(rgb8, a8, g), a8])


SHIPPED_META = ("measure", "settings")   # meta keys save() writes as vfx:measure / vfx:settings (JSON chunks)


def placement_facts(tex: Tex):
    """What the compose side needs to place this texture (the recipe's `texture` block in roblox-vfx-compose),
    measured on the frames at alpha >= 0.1:
    visibleFrac  the art's largest reach from the cell centre, as a share of the half-cell;
    ink          {left, right, down, up}: each side's largest reach as a share of visibleFrac (1 = that side
                 reaches as far as the art goes, 0 = no ink on that side: an upper arc has down 0);
    hole         per frame, the radius of the clear disc round the cell centre as a share of the half-cell
                 (the largest disc that is <= 2 % ink; 0 = ink at the centre, 1 = an empty frame); one
                 number for a single image;
    directional  True when the generator's settings keep Rotation within +-20 (a lit side or an upright
                 pose), False when they let it turn freely, None when they do not say (decide by U2.6b);
    tint         True for a grey sheet (the layer's Color tints it), False for a colour-baked texture (the layer's
                 Color stays white: any other Color muddies the baked body, compose C5);
    erodes       True for a OneShot flipbook (a pop or decay sheet): the SHEET ends the particle, so the layer's
                 Transparency holds and then cuts, it never fades over the erosion (compose C5)."""
    reach = {"left": 0.0, "right": 0.0, "down": 0.0, "up": 0.0}
    holes = []
    for f in cells(tex):
        h, w = f.alpha.shape
        ys, xs = np.nonzero(f.alpha >= 0.1)
        if not len(xs):
            holes.append(1.0)
            continue
        dx, dy = (xs - (w - 1) / 2) / (w / 2), (ys - (h - 1) / 2) / (h / 2)
        for k, v in (("left", -dx.min()), ("right", dx.max()), ("up", -dy.min()), ("down", dy.max())):
            reach[k] = max(reach[k], float(v), 0.0)
        d = np.sort(np.sqrt(dx * dx + dy * dy))
        ink_share = np.arange(1, len(d) + 1) / (math.pi * np.maximum(d * w / 2, 0.5) ** 2)
        over = np.nonzero(ink_share > 0.02)[0]
        holes.append(round(float(d[over[0]]) if len(over) else 1.0, 2))
    vis = max(reach.values())
    rot = (tex.meta.get("settings") or {}).get("Rotation") if isinstance(tex.meta.get("settings"), dict) else None
    directional = None
    if isinstance(rot, (list, tuple)) and len(rot) == 2 and all(isinstance(r, (int, float)) for r in rot):
        directional = max(abs(rot[0]), abs(rot[1])) <= 20
    return {"visibleFrac": round(vis, 2), "ink": {k: round(v / vis, 2) if vis > 0 else 0.0 for k, v in reach.items()},
            "hole": holes[0] if len(holes) == 1 else holes, "directional": directional,
            "tint": bool(tex.value.ndim == 2),
            "erodes": bool(tex.meta.get("kind") == "flipbook" and tex.meta.get("mode") == "OneShot")}


def save(tex: Tex, path, *, gen=None, sidecar=False, extra=None, allow_any_size=False):
    """Writes a straight-alpha PNG with the vfx:* text chunks vfxtex/vfxcheck read (kind, layout,
    mode, tint, axis) plus vfx:lint (the texlint kind), vfx:gen, and vfx:measure / vfx:settings (the
    measure call and emitter settings the texture ships at, so protex.measure and vfxcheck read T6 at
    them). Returns the metadata with bytes, sha1 and border_ok. sidecar=True also writes <name>.json
    (gen, meta, sha1, extra, and for sprites and sheets `placement`: placement_facts)."""
    h, w = tex.alpha.shape
    kind = tex.meta.get("kind", "sprite")
    if not allow_any_size:
        if w not in gates.POW2_SIDES or h not in gates.POW2_SIDES:
            raise ValueError(f"{w}x{h}: every side must be a power of two 8-{MAX_SIDE}")
        if kind in ("sprite", "glow", "flipbook") and w != h:
            raise ValueError(f"{w}x{h}: a {kind} is square")
    rgba = to_rgba8(tex)
    meta = {"kind": kind, "layout": tex.meta.get("layout", "None"), "mode": tex.meta.get("mode", "None"),
            "tint": "true" if tex.value.ndim == 2 else "false", "lint": tex.meta.get("lint", "crisp"), "tool": "protex"}
    if "axis" in tex.meta:
        meta["axis"] = tex.meta["axis"]
    for k in SHIPPED_META:           # the measure call and emitter settings the texture was drawn for (T6 at them)
        if tex.meta.get(k):
            meta[k] = json.dumps(tex.meta[k], separators=(",", ":"), default=str)
    gen = gen or tex.meta.get("gen")
    if gen:
        meta["gen"] = json.dumps(gen, separators=(",", ":"), default=str)
    info = PngInfo()
    for k, val in meta.items():
        info.add_text(f"vfx:{k}", str(val))
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    buf = io.BytesIO()
    Image.fromarray(rgba, "RGBA").save(buf, format="PNG", pnginfo=info, optimize=True)
    data = buf.getvalue()
    path.write_bytes(data)
    g = gates.FLIPBOOK_GRIDS.get(meta["layout"], 1)
    border_ok = True
    if kind not in ("strip", "tile"):
        a8 = rgba[..., 3].astype(np.float32)
        ch = h // g
        for r in range(g):
            for q in range(g):
                if margin(a8[r * ch:(r + 1) * ch, q * ch:(q + 1) * ch])[1] > 0:
                    border_ok = False
        if not border_ok:
            print(f"WARNING {path.name}: a shape reaches the {border_px(h // g)} px border ring", file=sys.stderr)
    res = dict(meta, size=[w, h], bytes=len(data), sha1=hashlib.sha1(data).hexdigest(), border_ok=border_ok)
    if sidecar:
        side = {"file": path.name, "gen": gen, "size": [w, h], "sha1": res["sha1"],
                "meta": {k: v for k, v in tex.meta.items() if k != "gen"}}
        if kind in ("sprite", "glow", "flipbook"):
            side["placement"] = placement_facts(tex)
        side.update(extra or {})
        path.with_suffix(".json").write_text(json.dumps(side, indent=2, default=str) + "\n", encoding="utf-8", newline="\n")
    return res


# ------------------------------------------------------------------------------------------
# Viewing: plates, compositing and previews (display only)
# ------------------------------------------------------------------------------------------
PLATES_DIR = _SCRIPTS / "plates"          # plate_sky.png (our Candy lobby sky), plate_dim.png (CandyDim over it)
PLATE_CLEAN_BOX = (190, 20, 980, 440)     # x0, y0, x1, y1 of the HUD-free part of plate_sky / plate_dim (1280x706)
PLATE_FOCUS = (585, 300)                  # where preview tiles centre on it (the pink band, median #DB9DF4)


def load_plate(name="sky", size=(1280, 706)):
    """A backdrop as float RGB. Uses scripts/plates/plate_<name>.png when the skill ships one (sky, dim), else a
    flat plate in the measured colour (sky #DB9DF4, dim #513C72, ink #0B0820) or the hex given."""
    p = PLATES_DIR / f"plate_{name}.png"
    if p.is_file():
        return np.asarray(Image.open(p).convert("RGB"), np.float32) / 255.0
    col = {"sky": SKY, "dim": DIM, "ink": INK, "dark": "#110B26"}.get(name, name)
    return np.ones((size[1], size[0], 3), np.float32) * hex_rgb(col)


def plate_crop(plate="sky", side=256, hud_free=True):
    """A side x side float RGB crop of a plate for texture previews. For a named plate file (1280x706) the crop
    sits in the HUD-free box, centred on PLATE_FOCUS (scaled up from the box if it is taller than the box), so a
    preview never shows the HUD; an array or a flat plate is cropped at its centre."""
    P = load_plate(plate) if isinstance(plate, str) else plate
    H, W = P.shape[:2]
    side = int(side)
    if hud_free and isinstance(plate, str) and (W, H) == (1280, 706) and (PLATES_DIR / f"plate_{plate}.png").is_file():
        x0, y0, x1, y1 = PLATE_CLEAN_BOX
        if side <= min(x1 - x0, y1 - y0):
            cx = min(max(PLATE_FOCUS[0], x0 + side // 2), x1 - (side - side // 2))
            cy = min(max(PLATE_FOCUS[1], y0 + side // 2), y1 - (side - side // 2))
            return P[cy - side // 2:cy - side // 2 + side, cx - side // 2:cx - side // 2 + side].copy()
        box = P[y0:y1, x0:x1]
        k = min(y1 - y0, x1 - x0)
        sq = box[(box.shape[0] - k) // 2:(box.shape[0] - k) // 2 + k, (box.shape[1] - k) // 2:(box.shape[1] - k) // 2 + k]
        return np.stack([_resize(sq[..., i], side, side) for i in range(3)], -1).clip(0, 1)
    if side <= min(H, W):
        y0, x0 = (H - side) // 2, (W - side) // 2
        return P[y0:y0 + side, x0:x0 + side].copy()
    return np.stack([_resize(P[..., i], side, side) for i in range(3)], -1).clip(0, 1)


def _resize(a, w, h):
    return np.asarray(Image.fromarray(a.astype(np.float32), "F").resize((max(1, w), max(1, h)), Image.LANCZOS), np.float32)


def composite(base, tex: Tex, px, center=None, *, color=None, opacity=1.0):
    """Alpha-over a texture drawn `px` wide onto a float RGB image (in place; returns it). color
    multiplies like Roblox Color/ImageColor3."""
    v = tex.value if tex.value.ndim == 3 else np.repeat(tex.value[..., None], 3, axis=2)
    if color:
        v = v * hex_rgb(color)
    h0, w0 = tex.alpha.shape
    W, H = int(round(px)), int(round(px * h0 / w0))
    a = np.clip(_resize(tex.alpha * opacity, W, H), 0, 1)
    pre = np.stack([np.clip(_resize(v[..., k] * tex.alpha * opacity, W, H), 0, a) for k in range(3)], -1)
    cy, cx = (base.shape[0] / 2, base.shape[1] / 2) if center is None else (center[1], center[0])
    y0, x0 = int(round(cy - H / 2)), int(round(cx - W / 2))
    ys0, xs0 = max(0, y0), max(0, x0)
    ys1, xs1 = min(base.shape[0], y0 + H), min(base.shape[1], x0 + W)
    if ys1 <= ys0 or xs1 <= xs0:
        return base
    sa = a[ys0 - y0:ys1 - y0, xs0 - x0:xs1 - x0, None]
    sp = pre[ys0 - y0:ys1 - y0, xs0 - x0:xs1 - x0]
    base[ys0:ys1, xs0:xs1] = np.clip(base[ys0:ys1, xs0:xs1] * (1 - sa) + sp, 0, 1)
    return base


def _layers(tex, twin, under, over):
    """Normalised companion layers: [{'tex', 'color', 'opacity', 'scale'}] under and over the lit layer. A twin
    spec (twin_spec / a family's) becomes an under-layer of the same file at its SizeScale, Color and view
    opacity. A layer dict may name 'tex' (another Tex: an outline file, a rim layer, a hot core; default the
    lit texture itself), 'color' (hex, or None = the texture's own colours), 'opacity', 'scale' (SizeScale)."""
    def norm(L):
        L = dict(L)
        op = L.get("opacity", L.get("viewOpacity"))
        if op is None and "peakOpacity" in L:
            op = float(np.mean(L["peakOpacity"]))
        return {"tex": L.get("tex") if L.get("tex") is not None else tex, "color": L.get("color", L.get("Color")),
                "opacity": 1.0 if op is None else float(op), "scale": float(L.get("scale", L.get("SizeScale", 1.0)))}
    lo = [norm(twin)] if twin else []
    lo += [norm(L) for L in (under or ())]
    return lo, [norm(L) for L in (over or ())]


def preview(tex: Tex, *, plate="sky", sizes=(256, 64, 24), twin=None, color=None, pad=12, under=(), over=(),
            hud_free=True):
    """Uint8 RGB tiles of one sprite (or a sheet's cell) on a plate crop at each display size (the HUD-free part
    of plate_sky by default), with its companion layers: `twin` (a twin spec: the same file at SizeScale, its
    Color, its view opacity) and `under` / `over` layer dicts (tex, color, opacity, scale: an outline file, a
    rim layer, a cream hot core ...) drawn at the same centre."""
    lo, hi = _layers(tex, twin, under, over)
    tiles = []
    for s in sizes:
        big = int(round(s * max([1.0] + [L["scale"] for L in lo + hi])))
        side = max(s, big) + 2 * pad
        t = plate_crop(plate, side, hud_free)
        ctr = (side / 2, side / 2)
        for L in lo:
            composite(t, L["tex"], s * L["scale"], ctr, color=L["color"], opacity=L["opacity"])
        composite(t, tex, s, ctr, color=color)
        for L in hi:
            composite(t, L["tex"], s * L["scale"], ctr, color=L["color"], opacity=L["opacity"])
        tiles.append(t)
    H = max(t.shape[0] for t in tiles)
    row = np.concatenate([np.pad(t, ((0, H - t.shape[0]), (0, 4), (0, 0)), constant_values=1.0) for t in tiles], 1)
    return (np.clip(row, 0, 1) * 255).astype(np.uint8)


def strip(tex: Tex, *, px=96, plate="sky", used=None, color=None, gap=4, twin=None, under=(), over=(), hud_free=True):
    """Uint8 RGB frame strip of a sheet on the plate (frames left to right), for boards. Companion layers as in
    preview(); a companion 'tex' that is a sheet is split the same way, so frame i draws with its frame i."""
    fr = cells(tex)[:used] if used else cells(tex)
    lo, hi = _layers(tex, twin, under, over)

    def frames_of(L):
        t = L["tex"]
        return cells(t) if t is not tex and t.meta.get("kind") == "flipbook" else None

    lo_f = [(L, frames_of(L)) for L in lo]
    hi_f = [(L, frames_of(L)) for L in hi]
    big = int(round(px * max([1.0] + [L["scale"] for L in lo + hi])))
    side = max(px, big)
    base = plate_crop(plate, side, hud_free)
    out = []
    for i, f in enumerate(fr):
        t = base.copy()
        ctr = (side / 2, side / 2)
        for L, cs in lo_f:
            composite(t, cs[i] if cs else (f if L["tex"] is tex else L["tex"]), px * L["scale"], ctr,
                      color=L["color"], opacity=L["opacity"])
        composite(t, f, px, ctr, color=color)
        for L, cs in hi_f:
            composite(t, cs[i] if cs else (f if L["tex"] is tex else L["tex"]), px * L["scale"], ctr,
                      color=L["color"], opacity=L["opacity"])
        out.append(np.pad(t, ((0, 0), (0, gap), (0, 0)), constant_values=1.0))
    return (np.clip(np.concatenate(out, 1), 0, 1) * 255).astype(np.uint8)


# ------------------------------------------------------------------------------------------
# Generator registry
# ------------------------------------------------------------------------------------------
INFRA = {"core", "cli", "measure", "fxmeasure", "sim"}      # package modules that are not families
_SHARED = sys.modules.setdefault("protex._registry", types.ModuleType("protex._registry"))
REGISTRY = _SHARED.__dict__.setdefault("REGISTRY", {})     # one registry even if core loads twice


@dataclass
class Generator:
    key: str
    family: str
    name: str
    fn: object
    lint: str = "crisp"
    layout: str = "None"
    mode: str = "None"
    roles: tuple = ()
    doc: str = ""

    @property
    def params(self):
        return inspect.signature(self.fn).parameters

    def __call__(self, **kw):
        ps = self.params
        if not any(p.kind == p.VAR_KEYWORD for p in ps.values()):
            bad = sorted(set(kw) - set(ps))
            if bad:
                raise ValueError(f"{self.key}: no parameter(s) {', '.join(bad)} (has {', '.join(ps)})")
        tex = self.fn(**kw)
        if not all(hasattr(tex, a) for a in ("value", "alpha", "meta")):
            raise TypeError(f"{self.key} returned {type(tex).__name__}, not a Tex")
        tex.meta.setdefault("lint", self.lint)
        if self.layout != "None":
            tex.meta.setdefault("layout", self.layout)
            tex.meta.setdefault("kind", "flipbook")
        if self.mode != "None":
            tex.meta.setdefault("mode", self.mode)
        tex.meta.setdefault("kind", "sprite")
        tex.meta["gen"] = {"gen": "protex:" + self.key, "args": kw}
        return tex


def generator(name=None, *, family=None, lint="crisp", layout="None", mode=None, roles=()):
    """Registers a texture generator as '<family>.<name>' (family = the module name by default).
    The function takes keyword parameters with defaults (seed, size, layout, style, tier, ...) and
    returns a Tex. lint: the texlint kind (crisp, haloed, ink, soft, loop, variant); roles: Candy
    kit roles it serves (PLAYBOOK 2.15). The function is returned unchanged."""
    def deco(fn):
        fam = family or fn.__module__.rsplit(".", 1)[-1]
        if fam in ("__main__", "", None):
            raise ValueError(f"{fn.__name__}: pass family= when registering from a script")
        key = f"{fam}.{name or fn.__name__}"
        old = REGISTRY.get(key)
        if old and (old.fn.__module__, old.fn.__qualname__) != (fn.__module__, fn.__qualname__):
            raise ValueError(f"generator {key} is already registered by {old.fn.__module__}")
        md = mode if mode is not None else ("OneShot" if layout != "None" else "None")
        REGISTRY[key] = Generator(key, fam, name or fn.__name__, fn, lint, layout, md, tuple(roles),
                                  inspect.getdoc(fn) or "")
        return fn
    return deco


def load_families(extra=()):
    """Imports every family module of the protex package (not the INFRA ones), plus extra .py files
    (registered under their file stem). Returns the module names loaded."""
    names = []
    for m in pkgutil.iter_modules([str(_PKG)]):
        if m.name in INFRA or m.name.startswith("_"):
            continue
        importlib.import_module(f"protex.{m.name}")
        names.append(m.name)
    for f in extra:
        p = Path(f).resolve()
        if not p.is_file():
            raise ValueError(f"--load {f}: no such file")
        spec = importlib.util.spec_from_file_location(p.stem, p)
        mod = importlib.util.module_from_spec(spec)
        sys.modules[p.stem] = mod
        spec.loader.exec_module(mod)
        names.append(p.stem)
    return names


def get(key):
    """The Generator for 'family.name' (a 'protex:' prefix is accepted)."""
    k = key[len("protex:"):] if key.startswith("protex:") else key
    if k not in REGISTRY:
        load_families()
    if k not in REGISTRY:
        raise KeyError(f"unknown generator {key!r} (known: {', '.join(sorted(REGISTRY)) or 'none'})")
    return REGISTRY[k]


def generators(family=None):
    return [g for k, g in sorted(REGISTRY.items()) if family in (None, g.family)]


def build(key, **kw):
    """Runs a registered generator with checked keyword arguments."""
    return get(key)(**kw)
