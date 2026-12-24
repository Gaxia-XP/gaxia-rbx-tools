#!/usr/bin/env python3
"""vfxcheck.py - pass/fail gates for Roblox VFX textures (T gates) and effect recipes (R gates).

  python vfxcheck.py textures PATH [PATH ...]      PNG files or folders (a folder's manifest.json
                                                   is read automatically)
         [--manifest FILE] [--kind sprite|glow|flipbook|strip|ui|tile] [--layout 2x2|4x4|8x8]
         [--mode OneShot|Loop|PingPong|Random|Static] [--tint | --no-tint] [--axis v|h] [--json]
  python vfxcheck.py recipe RECIPE.json [...]  [--frames frames.json] [--textures DIR] [--json]
  python vfxcheck.py moment MOMENT.json [...]  [--frames frames.json] [--json]
  python vfxcheck.py ladder [--common none] TIER.json [...]  [--frames frames.json] [--json]
  python vfxcheck.py metrics DIR|METRICS.json [...]  [--frames frames.json] [--json]

textures: T1-T9, T11 (sparkles), T12, T14-T17 per file and T0 (the PNG's sha1 matches its
manifest entry; a folder's generated manifest matches its pack spec). T10 prints the thinnest
feature as a share of the canvas (the pass/fail is per recipe, at the display size). A protex
texture (vfx:tool protex, a manifest gen "protex:...", or a manifest `measure` object) also gets
the PX group: the protex.measure gates (PLAYBOOK 1.A) at the settings it ships at, which replace
the T3 cap, the T7 frame-timeline checks, T14 and T17 there (gates.PX_SUPERSEDED). PX.rimPx
(gates.PX_GATES["rimPx"]) is the dark edge at the Size the texture declares (sidecar, gen call or
a manifest measure `size`): the X_outline / X_rim file beside it, its baked dark band or its
declared outline, drawn 2 x Size wide at 22.4 px per stud (gameplay; 11.4 phone_small printed);
FAIL under 1 px at gameplay unless a 1.2-1.35x outline twin is declared (sidecar twin block or a
manifest measure `twin`); n/a without a declared Size, for soft glows and strips.
recipe: R0 (textures, keys, min_class, ink), R1-R3, R5-R10, R12, R13, R15, R16, R20 dim colour, R22
and R23 angles of one recipe file, plus T7 nesting, T10 and T13 at the recipe frame's display size.
moment: R0 (parts, statuses, frames, on_screen), R2, R3, R5, R6, R7, R12, R13 and R24 over every
recipe that plays together plus the effects already running there, with the moment's class caps.
ladder: R4 over the tiers of a rarity ladder (recipe or moment files, lowest tier first; >= 3
effect tiers). Tier 0 is Common: a file with no counted element, or `--common none` when Common
plays nothing.
metrics: the sim results written by vfxpreview.py: every file current (source_sha) and run with
the locked settings (M1), R14 recorded yes, no FAIL.

Texture kind comes from (first wins): the flags above, the manifest entry, the PNG's vfx:* text
chunks written by vfxtex.py, then the default (sprite, tint). A recipe's textures resolve from the
recipe's folder (or --textures), never from the working directory. frames.json is found next to
the recipe or up to two folders above it unless --frames is given. Exit codes: 0 pass; 1 a gate
fails or nothing was checked; 2 a usage or input error (one line: a missing file, bad JSON, an
unknown frame); 3 nothing fails but a result is NOT RUN (a missing frame), a recipe is blocked
(`status`) or a metrics file is pending. 3 is never a pass. Every number and tolerance lives in
gates.py (quoted in references/gates.md).
A passing value within 10 % of its limit prints a NEAR line: copy those into the report.
"""
from __future__ import annotations

import argparse
import colorsys
import hashlib
import json
import math
import sys
from pathlib import Path

sys.dont_write_bytecode = True       # the skill folder syncs over Google Drive: no __pycache__

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402
from scipy import ndimage  # noqa: E402

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
import gates as G  # noqa: E402
from gates import result as R  # noqa: E402

LUMA = np.array([0.2126, 0.7152, 0.0722], np.float32)


# ------------------------------------------------------------------------------------------
# Texture metadata
# ------------------------------------------------------------------------------------------
def load_json_object(path, what="JSON"):
    """A JSON file that must hold an object; ValueError with a one-line message otherwise."""
    path = Path(path)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        raise ValueError(f"{path.name}: not valid JSON ({e.msg}, line {e.lineno})") from None
    if not isinstance(data, dict):
        raise ValueError(f"{path.name}: a {what} file holds one JSON object, not a {type(data).__name__}")
    return data


def load_manifest(path):
    if not path or not Path(path).exists():
        return {}
    data = load_json_object(path, "manifest")
    return {t["file"]: t for t in data.get("textures", []) if isinstance(t, dict) and "file" in t}


def load_palette(path):
    """The pack palette (list of hex) from a manifest.json, or None."""
    if not path or not Path(path).exists():
        return None
    return load_json_object(path, "manifest").get("palette")


def resolve_meta(path, im, overrides=None, manifest=None):
    meta = {"kind": "sprite", "layout": "None", "mode": "None", "tint": True, "axis": "v"}
    for k, v in (im.info or {}).items():
        if k.startswith("vfx:"):
            meta[k[4:]] = v
    entry = (manifest or {}).get(Path(path).name, {})
    for k in ("kind", "layout", "mode", "tint", "axis", "hues", "family"):
        if k in entry:
            meta[k] = entry[k]
    for k, v in (overrides or {}).items():
        if v is not None:
            meta[k] = v
    if isinstance(meta["tint"], str):
        meta["tint"] = meta["tint"].lower() == "true"
    meta["_entry"] = bool(entry)
    return meta


def cells_of(a, g):
    H, W = a.shape[:2]
    return [((r, q), (slice(r * H // g, (r + 1) * H // g), slice(q * W // g, (q + 1) * W // g)))
            for r in range(g) for q in range(g)]


# ------------------------------------------------------------------------------------------
# Measurements
# ------------------------------------------------------------------------------------------
def border_px(side):
    return max(G.BORDER_MIN_PX, int(math.ceil(G.BORDER_FRAC * side)))


def ring_alpha_max(a, sides="all"):
    h, w = a.shape
    b = border_px(min(h, w)) if sides == "all" else border_px(w if sides == "lr" else h)
    parts = []
    if sides in ("all", "tb"):
        parts += [a[:b], a[-b:]]
    if sides in ("all", "lr"):
        parts += [a[:, :b], a[:, -b:]]
    return max(int(p.max()) for p in parts), b


def span_of(a, thresh=None):
    thresh = G.SPAN_ALPHA if thresh is None else thresh
    ys, xs = np.nonzero(a > thresh)
    if len(xs) == 0:
        return 0.0
    h, w = a.shape
    return max((xs.max() - xs.min() + 1) / w, (ys.max() - ys.min() + 1) / h)


def alias_ratio(a):
    af = a.astype(np.float32) / 255.0
    hard = total = 0
    for x, y in ((af[:, :-1], af[:, 1:]), (af[:-1, :], af[1:, :])):
        lo, hi = np.minimum(x, y), np.maximum(x, y)
        cross = (lo <= 0.5) & (hi > 0.5)
        total += int(cross.sum())
        hard += int((cross & (lo <= G.ALIAS_LO / 255) & (hi >= G.ALIAS_HI / 255)).sum())
    return (hard / total if total else 0.0), total


def bled_luma(rgb, a):
    """Luma of the texture with every alpha-0 pixel given the RGB of its nearest visible pixel
    (what a full colour bleed produces): the reference the mip levels are compared with."""
    lum = (rgb.astype(np.float32) / 255.0) @ LUMA
    vis = a > 0
    if vis.all() or not vis.any():
        return lum
    iy, ix = ndimage.distance_transform_edt(~vis, return_distances=False, return_indices=True)
    return np.where(vis, lum, lum[iy, ix])


def fringe_ratio(rgb, a):
    """Dark-fringe risk from filtering. GPUs filter straight-alpha textures by averaging RGB
    without alpha weights, so the RGB under transparent pixels leaks into the edges at every mip
    level. For each block size k = 2, 4, 8, ... down to cell / FRINGE_MIP_CELL_BLOCKS (the mips a
    phone shows a 16-64 px sprite at) this compares the plain block average with (a) the
    alpha-weighted average (k = 2, 4) and (b) the plain average of a fully bled copy (every k:
    a colour bled only a few px turns dark further out); returns the worst share of edge blocks
    (mean alpha 2-98 %) that come out darker by more than FRINGE_DARK (luma 0..1)."""
    lum = (rgb.astype(np.float32) / 255.0) @ LUMA
    ref = bled_luma(rgb, a)
    af = a.astype(np.float32) / 255.0
    worst = 0.0
    kmax = max(2, min(a.shape) // G.FRINGE_MIP_CELL_BLOCKS)
    k = 2
    while k <= kmax:
        h, w = (a.shape[0] // k) * k, (a.shape[1] // k) * k
        if h == 0 or w == 0:
            break
        L = lum[:h, :w].reshape(h // k, k, w // k, k)
        A = af[:h, :w].reshape(h // k, k, w // k, k)
        am = A.mean(axis=(1, 3))
        plain = L.mean(axis=(1, 3))
        refp = ref[:h, :w].reshape(h // k, k, w // k, k).mean(axis=(1, 3))
        edge = (am > G.FRINGE_EDGE_LO) & (am < G.FRINGE_EDGE_HI)
        if edge.any():
            dark = (refp - plain) > G.FRINGE_DARK
            if k <= 4:
                weighted = (L * A).sum(axis=(1, 3)) / np.maximum(A.sum(axis=(1, 3)), 1e-6)
                dark |= (weighted - plain) > G.FRINGE_DARK
            worst = max(worst, float(dark[edge].mean()))
        k *= 2
    return worst


def polar(af, n_ang=1440):
    """Alpha sampled on a polar grid around the centre: (P[r, angle], radii px, angles rad);
    radius steps of 0.5 px out to the half side, nearest-pixel sampling."""
    h, w = af.shape
    cy, cx = (h - 1) / 2.0, (w - 1) / 2.0
    rs = np.arange(0.0, min(h, w) / 2.0, 0.5)
    th = np.linspace(0, 2 * np.pi, n_ang, endpoint=False)
    xs = np.clip(np.round(cx + rs[:, None] * np.cos(th)[None, :]).astype(int), 0, w - 1)
    ys = np.clip(np.round(cy - rs[:, None] * np.sin(th)[None, :]).astype(int), 0, h - 1)
    return af[ys, xs], rs, th


def ring_gaps(a):
    """T16 on a ring's last (break-up) frame: (share of gap angles whose radial max alpha <=
    RING_GAP_ALPHA, gap share of the circle). A gap angle has a radial max < RING_GAP_SOLID."""
    P, rs, th = polar(a.astype(np.float32))
    rmax = P[rs >= 0.3 * rs.max()].max(axis=0)
    gap = rmax < G.RING_GAP_SOLID
    if not gap.any():
        return None, 0.0
    return float((rmax[gap] <= G.RING_GAP_ALPHA).mean()), float(gap.mean())


def ray_profile(a, centre_r=None):
    """T17 on a sunburst: per ray (a run of angles whose radial alpha sum is >= 25 % of the
    largest), its alpha along the axis at 50 % and 90 % of its reach and its width at 50 % and
    80 %. Returns a list of dicts (angle, a50, a90, w50, w80)."""
    af = a.astype(np.float32) / 255.0
    P, rs, th = polar(af)
    c = (centre_r if centre_r is not None else 0.0) * rs.max()
    S = P[rs >= c].sum(axis=0)
    on = S >= 0.25 * S.max() if S.max() > 0 else np.zeros_like(S, bool)
    if not on.any() or on.all():
        return []
    start = int(np.argmin(on))                     # rotate so the list starts in a gap
    idx = np.roll(np.arange(len(th)), -start)
    runs, cur = [], []
    for i in idx:
        if on[i]:
            cur.append(i)
        elif cur:
            runs.append(cur)
            cur = []
    if cur:
        runs.append(cur)
    out = []
    dth = th[1] - th[0]
    for run in runs:
        ax = run[int(np.argmax(S[run]))]
        p = P[:, ax]
        nz = np.nonzero(p > G.SPAN_ALPHA / 255.0)[0]
        if len(nz) < 4:
            continue
        r0, r1 = rs[nz[0]], rs[nz[-1]]

        def at(f):
            return float(np.interp(r0 + f * (r1 - r0), rs, p))

        def width(f):
            r = r0 + f * (r1 - r0)
            i = int(np.argmin(np.abs(rs - r)))
            ref = P[i, ax]
            if ref <= 0:
                return 0.0
            return float((P[i, run] >= 0.5 * ref).sum() * dth * r)
        out.append({"angle": round(float(np.degrees(th[ax])), 1), "a50": at(0.5), "a90": at(G.RAYS_TIP_PROBE),
                    "w50": width(0.5), "w80": width(0.8)})
    return out


def premultiplied(rgb, a):
    """True when edge pixels look premultiplied (RGB scaled by alpha): Roblox expects straight
    alpha and multiplies again, which gives dark outlines."""
    af = a.astype(np.float32) / 255.0
    edge = (af > 0.05) & (af < 0.95)
    op = af >= 0.95
    if edge.sum() < 50 or not op.any():
        return False
    lum = (rgb.astype(np.float32) / 255.0) @ LUMA
    x, y = af[edge], lum[edge]
    if x.std() < 1e-3 or y.std() < 1e-3:
        return False
    slope = float(np.polyfit(x, y, 1)[0])
    corr = float(np.corrcoef(x, y)[0, 1])
    return corr > G.PREMULT_CORR and slope > G.PREMULT_SLOPE * float(lum[op].mean())


def grey_spread(rgb, a):
    vis = a > 0
    if not vis.any():
        return 0
    c = rgb[vis].astype(np.int16)
    return int((c.max(axis=1) - c.min(axis=1)).max())


def centroid_offset(a):
    af = a.astype(np.float64)
    s = af.sum()
    if s <= 0:
        return None
    h, w = a.shape
    cy, cx = ndimage.center_of_mass(af)
    return math.hypot(cx - (w - 1) / 2, cy - (h - 1) / 2) / max(h, w)


def seam(a, axis):
    """(wrap-around step, mean neighbour step) along `axis` (0 = rows, 1 = columns)."""
    af = a.astype(np.float32) / 255.0
    d = np.abs(np.diff(af, axis=axis)).mean()
    first = af.take(0, axis=axis)
    last = af.take(-1, axis=axis)
    return float(np.abs(first - last).mean()), float(d)


def glow_profile(a):
    h, w = a.shape
    yy, xx = np.indices(a.shape)
    r = np.hypot(xx - (w - 1) / 2, yy - (h - 1) / 2)
    rb = r.astype(int)
    prof = ndimage.mean(a.astype(np.float32) / 255.0, labels=rb, index=np.arange(rb.max() + 1))
    half = min(h, w) / 2
    core = int(np.nonzero(prof >= G.GLOW_CORE_ALPHA)[0].max()) + 1 if (prof >= G.GLOW_CORE_ALPHA).any() else 0
    nz = np.nonzero(prof > 1 / 255)[0]
    end = int(nz.max()) + 1 if len(nz) else 0
    return core, end, half


def has_dark_ink(rgb, a):
    """R0: more than INK_DARK_SHARE of the opaque pixels are ink: luma < INK_DARK_LUM and HLS
    lightness < INK_DARK_L. A saturated dark hue shade (a berry or indigo rim: low luma, lightness
    >= 0.3) stays its hue at partial opacity; ink and dark greys turn into a dirty tint."""
    op = a >= 200
    if not op.any():
        return False
    px = rgb[op].astype(np.float32) / 255.0
    light = (px.max(axis=1) + px.min(axis=1)) / 2.0
    ink = (px @ LUMA < G.INK_DARK_LUM) & (light < G.INK_DARK_L)
    return float(ink.mean()) > G.INK_DARK_SHARE


def local_width(mask):
    """Thinnest local width (px) of a boolean mask: the DETAIL_PCT percentile of 2 x distance - 1
    on its ridge (the pixels whose distance to the outside is a local maximum). None if empty."""
    if mask.sum() < 4:
        return None
    dt = ndimage.distance_transform_edt(mask)
    ridge = mask & (dt >= ndimage.maximum_filter(dt, size=3)) & (dt > 0)
    w = 2.0 * dt[ridge] - 1.0
    return float(np.percentile(w, G.DETAIL_PCT)) if w.size else None


def detail_of(rgb, a, tint):
    """T10 feature widths of one cell as shares of the cell side: the alpha shape (arms, strokes),
    its outline band and enclosed gaps. Outline: grey <= DETAIL_INK_GREY on tint textures; on
    colour textures the darkest tone (luma within DETAIL_INK_BAND of the darkest shape pixel) when
    that is <= DETAIL_INK_LUMA (ink, grape; a glow's saturated edge is not an outline). Returns
    (thinnest share, which feature)."""
    side = a.shape[0]
    shape = a >= G.DETAIL_ALPHA * 255
    if not shape.any():
        return None, "empty"
    lum = (rgb.astype(np.float32) / 255.0) @ LUMA
    if tint:
        ink = shape & (lum <= G.DETAIL_INK_GREY)
    else:
        dark = float(np.percentile(lum[shape], 1))
        ink = shape & (lum <= dark + G.DETAIL_INK_BAND) if dark <= G.DETAIL_INK_LUMA else np.zeros_like(shape)
    holes = ndimage.binary_fill_holes(shape) & ~shape
    found = [("shape", local_width(shape))]
    if ink.sum() >= 20:
        found.append(("outline", local_width(ink)))
    if holes.sum() >= 20:
        found.append(("gap", local_width(holes)))
    found = [(k, w) for k, w in found if w is not None]
    k, w = min(found, key=lambda kv: kv[1])
    return w / side, k


def flipbook_areas(a, g):
    return [float(a[sl].astype(np.float64).sum()) for _, sl in cells_of(a, g)]


def nesting(a, g):
    """T7 nesting for flipbooks shown with FlipbookBlendFrames true: the worst share, over the
    neighbouring frame pairs, of visible pixels where neither frame lies inside the other (the
    later frame exceeds the earlier by > NEST_TOL somewhere AND the earlier exceeds the later
    somewhere else). A crossfade of nested frames only thins or grows the shape; frames that
    do not nest draw a translucent ghost of both outlines."""
    cells = [a[sl].astype(np.int16) for _, sl in cells_of(a, g)]
    worst = 0.0
    for i in range(len(cells) - 1):
        p, q = cells[i], cells[i + 1]
        vis = (p > 0) | (q > 0)
        n = max(1, int(vis.sum()))
        grow = float(((q - p) > G.NEST_TOL).sum()) / n          # later frame outside the earlier
        shrink = float(((p - q) > G.NEST_TOL).sum()) / n        # earlier frame outside the later
        worst = max(worst, min(grow, shrink))
    return worst


def halo_of(a):
    """T11 on a sparkle: (halo radius / full span, halo peak alpha). Read on the four diagonals,
    between the arms: past the solid core (alpha >= 0.5) and HALO_AA_PX of anti-aliased edge,
    the halo is what still has alpha > 2/255."""
    h, w = a.shape
    af = a.astype(np.float32) / 255.0
    cy, cx = (h - 1) / 2.0, (w - 1) / 2.0
    span = span_of(a) * max(h, w)
    rad, peak = 0.0, 0.0
    for dx, dy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        rs = np.arange(0, int(min(h, w) / 2 * 1.41))
        xs = np.clip(np.round(cx + dx * rs / 1.41421).astype(int), 0, w - 1)
        ys = np.clip(np.round(cy + dy * rs / 1.41421).astype(int), 0, h - 1)
        prof = af[ys, xs]
        solid = np.nonzero(prof < 0.5)[0]
        if not len(solid):
            continue
        start = int(solid[0]) + G.HALO_AA_PX
        rest = prof[start:]
        nz = np.nonzero(rest > G.SPAN_ALPHA / 255.0)[0]
        if len(nz):
            rad = max(rad, float(start + nz[-1]))
            peak = max(peak, float(rest.max()))
    return (rad / span if span else 0.0), peak


# ------------------------------------------------------------------------------------------
# Texture gates
# ------------------------------------------------------------------------------------------
def is_protex(meta, entry):
    """A protex texture: the vfx:tool chunk, a manifest gen "protex:...", or a manifest `measure` object."""
    return (str(meta.get("tool", "")) == G.PX_TOOL or str(entry.get("gen", "")).startswith(G.PX_GEN_PREFIX)
            or isinstance(entry.get(G.PX_MEASURE_KEY), dict))


# a manifest `measure` object's keys -> protex.measure.lint_file arguments
PX_ARGS = {"grid": "grid", "kind": "kind", "life": "life", "timescale": "ts", "tint": "tint", "axis": "axis",
           "cells": "cells_mode", "size": "size", "twin": "twin"}


def px_rows(path, entry):
    """The PX group: protex.measure.lint_file at the shipped settings (a manifest `measure` object overrides them).
    Returns (result rows, info). CHECK and N/A rows are n/a with the reason; a measure error is one FAIL row."""
    from protex import measure as PM
    over = entry.get(G.PX_MEASURE_KEY) if isinstance(entry.get(G.PX_MEASURE_KEY), dict) else {}
    bad = sorted(set(over) - set(PX_ARGS))
    if bad:
        raise ValueError(f"{Path(path).name}: manifest {G.PX_MEASURE_KEY} has unknown key(s) {', '.join(bad)} "
                         f"(known: {', '.join(PX_ARGS)})")
    kw = {PX_ARGS[k]: v for k, v in over.items() if v is not None}
    try:
        lr = PM.lint_file(path, **kw)
    except (ValueError, IndexError, ZeroDivisionError) as e:
        return [R(G.PX_PREFIX + "lint", False, note=f"protex.measure could not read it: {type(e).__name__}: {e}")], None
    sh = lr.get("shipped") or {}
    life = kw.get("life") or sh.get("life")
    rows = [R(G.PX_PREFIX + "settings", None, f"grid {lr['grid']}x{lr['grid']}, kind {lr['kind']}, "
              f"type {lr.get('sheetType', 'single')}, used {lr['usedFrames']}/{lr['frames']}"
              + (f", life {life[0]:g}-{life[1]:g} s" if life else ""),
              note="protex.measure at the shipped settings (" + (", ".join(sh.get("source", [])) or "defaults")
              + (", manifest measure" if kw else "") + ")")]
    for gid, v in lr["gates"].items():
        val = PM._fmt(v["value"]) + (" " + v["unit"] if v.get("unit") and v["value"] is not None else "")
        st = v["status"]
        if st in ("PASS", "FAIL"):
            rows.append(R(G.PX_PREFIX + gid, st == "PASS", val, v["limit"], v.get("rule", "")))
        elif st == "CHECK":
            rows.append(R(G.PX_PREFIX + gid, None, val if v["value"] is not None else "",
                          note=f"CHECK (recipe side): {v['limit']}"))
        else:
            rows.append(R(G.PX_PREFIX + gid, None, note=str(v["limit"])))
    info = {"grid": lr["grid"], "kind": lr["kind"], "type": lr.get("sheetType", "single"), "life": life,
            "fail": [G.PX_PREFIX + k for k in PM.failures(lr)], "check": [G.PX_PREFIX + k for k in PM.checks(lr)]}
    return rows, info


def check_file(path, overrides=None, manifest=None):
    path = Path(path)
    im = Image.open(path)
    meta = resolve_meta(path, im, overrides, manifest)
    arr = np.asarray(im.convert("RGBA"))
    rgb, a = arr[..., :3], arr[..., 3]
    h, w = a.shape
    kind, layout = meta["kind"], meta["layout"]
    g = G.FLIPBOOK_GRIDS.get(layout, 1)
    entry = (manifest or {}).get(path.name) or {}
    px = is_protex(meta, entry)
    res = []

    # T1 size
    square_needed = kind in ("sprite", "glow", "flipbook")
    ok = w in G.POW2_SIDES and h in G.POW2_SIDES and (w == h or not square_needed)
    res.append(R("T1 size", ok, f"{w}x{h}", "power of two 8-1024" + (", square" if square_needed else "")))

    # T2 border ring (T7 checks it per cell for flipbooks)
    if kind == "tile":
        res.append(R("T2 border", None, note="tileable: no border ring"))
    elif kind == "strip":
        mx, b = ring_alpha_max(a, "lr" if meta.get("axis", "v") == "v" else "tb")
        res.append(R("T2 border", mx == 0, f"max alpha {mx} in the {b}px width edges", "0"))
    elif kind == "flipbook":
        worst = max(ring_alpha_max(a[sl])[0] for _, sl in cells_of(a, g))
        res.append(R("T2 border", worst == 0, f"max alpha {worst} in the cell rings",
                     f"0 in a {border_px(min(h, w) // g)}px ring per cell"))
    else:
        mx, b = ring_alpha_max(a)
        res.append(R("T2 border", mx == 0, f"max alpha {mx} in the {b}px ring", "0"))

    # T3 span
    if kind in ("strip", "tile"):
        res.append(R("T3 span", None, note=f"{kind}: content runs to the tiling edges"))
    elif kind == "flipbook":
        spans = [span_of(a[sl]) for _, sl in cells_of(a, g)]
        ok = max(spans) >= G.SPAN_MIN and (px or max(spans) <= G.SPAN_MAX)
        res.append(R("T3 span", ok, f"frames {min(spans):.2f}-{max(spans):.2f}",
                     f"largest frame >= {G.SPAN_MIN}" if px else f"largest frame {G.SPAN_MIN}-{G.SPAN_MAX}",
                     f"protex: the {G.SPAN_MAX} cap is replaced by {G.PX_SUPERSEDED['T3']}" if px else ""))
    else:
        s = span_of(a)
        res.append(R("T3 span", G.SPAN_MIN <= s and (px or s <= G.SPAN_MAX), f"{s:.2f}",
                     f">= {G.SPAN_MIN}" if px else f"{G.SPAN_MIN}-{G.SPAN_MAX}",
                     f"protex: the {G.SPAN_MAX} cap is replaced by {G.PX_SUPERSEDED['T3']}" if px else ""))

    # T4 aliased edges
    ratio, total = alias_ratio(a)
    res.append(R("T4 aliasing", ratio <= G.ALIAS_MAX, f"{ratio:.1%} of {total} edge steps are hard 0->1",
                 f"<= {G.ALIAS_MAX:.0%}"))

    # T5 fringe (per cell for flipbooks): filtering leak + premultiplied export
    fr = max(fringe_ratio(rgb[sl], a[sl]) for _, sl in cells_of(a, g))
    pm = any(premultiplied(rgb[sl], a[sl]) for _, sl in cells_of(a, g))
    res.append(R("T5 fringe", fr <= G.FRINGE_MAX and not pm,
                 f"{fr:.2%} of edge blocks darken > {G.FRINGE_DARK} when mipped" + ("; edges look premultiplied" if pm else ""),
                 f"<= {G.FRINGE_MAX:.0%} and straight alpha (bleed colours, never premultiply)"))

    # T6 greyscale / declared colour
    if meta["tint"]:
        sp = grey_spread(rgb, a)
        res.append(R("T6 grey", sp <= G.GREY_SPREAD, f"channel spread {sp}", f"<= {G.GREY_SPREAD} for a tint texture"))
    else:
        hues = meta.get("hues")
        if meta["_entry"]:
            ok = isinstance(hues, list) and len(hues) >= 2
            res.append(R("T6 grey", ok, f"colour texture, hues {hues}",
                         "a colour texture lists its 2+ hues in the manifest"))
        else:
            res.append(R("T6 grey", None, note="colour texture (no manifest entry to check its hues)"))

    # T7 flipbook
    if kind == "flipbook":
        problems = []
        if layout not in G.FLIPBOOK_GRIDS:
            problems.append(f"layout {layout} not 2x2/4x4/8x8")
        if w != h or w % g or h % g:
            problems.append("cells not square/equal")
        n_struct = len(problems)                 # a protex texture keeps only these (the PX timeline replaces the rest)
        areas, offs = [], []
        for (r_, q_), sl in cells_of(a, g):
            cell = a[sl]
            area = float(cell.astype(np.float64).sum())
            areas.append(area)
            if area <= 0 or cell.max() < G.EMPTY_FRAME_MAX:
                problems.append(f"frame {r_ * g + q_} empty")
                continue
            off = centroid_offset(cell)
            offs.append(off)
            if off > G.REGISTRATION_MAX:
                problems.append(f"frame {r_ * g + q_} off-centre {off:.2f}")
        end_ratio = areas[-1] / max(areas) if max(areas) > 0 else 1.0
        near = [G.near("offset", max(offs) if offs else 0.0, G.REGISTRATION_MAX)]
        split = ""
        if meta.get("mode") == "OneShot":
            if end_ratio > G.ONESHOT_END_AREA:
                problems.append(f"OneShot last frame {end_ratio:.0%} of the peak area")
            # 25 % grow, 25 % hold, 50 % break up: count the frames before the first and after
            # the last "full" frame (>= 90 % of the largest area)
            n = len(areas)
            full = [i for i, ar in enumerate(areas) if ar >= G.FB_FULL * max(areas)]
            grow, brk = full[0] / n, (n - 1 - full[-1]) / n
            split = f", grow {grow:.0%} / break-up {brk:.0%}"
            if grow > G.FB_GROW_MAX:
                problems.append(f"grows over {grow:.0%} of the frames (> {G.FB_GROW_MAX:.0%})")
            if brk < G.FB_BREAK_MIN:
                problems.append(f"breaks up over {brk:.0%} of the frames (< {G.FB_BREAK_MIN:.0%})")
            near += [G.near("grow", grow, G.FB_GROW_MAX), G.near("break-up", brk, G.FB_BREAK_MIN, "min")]
        if meta.get("mode") in ("OneShot", "Loop", "PingPong"):
            cells = [a[sl].astype(np.float32) for _, sl in cells_of(a, g)]
            steps = [float(np.abs(cells[i + 1] - cells[i]).mean()) for i in range(len(cells) - 1)]
            frozen = [i for i, d in enumerate(steps) if d < G.FB_STEP_MIN]
            if frozen:
                problems.append("near-duplicate neighbours: frames " +
                                ", ".join(f"{i}->{i + 1} ({steps[i]:.2f})" for i in frozen))
            split += f", min step {min(steps):.2f}/255" if steps else ""
            near.append(G.near("min step", min(steps), G.FB_STEP_MIN, "min") if steps else None)
        value7 = (f"{layout} {meta.get('mode')}, max offset {max(offs) if offs else 0:.2f}, "
                  f"end area {end_ratio:.0%}{split}")
        if px:
            shape = problems[n_struct:]
            notes7 = problems[:n_struct] + [f"protex: registration, empty frames, OneShot end, grow / break-up and "
                                            f"near-duplicate checks are replaced by {G.PX_SUPERSEDED['T7']}"]
            if shape:
                notes7.append(f"old notes: {'; '.join(shape[:3])}{' ...' if len(shape) > 3 else ''}")
            res.append(R("T7 flipbook", not problems[:n_struct], value7, "2x2/4x4/8x8, square equal cells",
                         "; ".join(notes7)))
        else:
            res.append(R("T7 flipbook", not problems, value7, f"offset <= {G.REGISTRATION_MAX}; OneShot: end <= "
                         f"{G.ONESHOT_END_AREA:.0%}, grow <= {G.FB_GROW_MAX:.0%}, break-up >= {G.FB_BREAK_MIN:.0%}; "
                         f"neighbours differ >= {G.FB_STEP_MIN}/255", "; ".join(problems), near))
    else:
        res.append(R("T7 flipbook", None))

    # T8 seamless strips and tiles
    if kind in ("strip", "tile"):
        axes = [0 if meta.get("axis", "v") == "v" else 1] if kind == "strip" else [0, 1]
        worst = []
        ok = True
        for ax in axes:
            wrap, step = seam(a, ax)
            worst.append(f"{'rows' if ax == 0 else 'cols'} wrap {wrap:.4f} vs step {step:.4f}")
            ok &= wrap <= G.STRIP_SEAM_FACTOR * step + 1 / 255
        res.append(R("T8 seam", ok, "; ".join(worst), f"wrap <= {G.STRIP_SEAM_FACTOR}x step + 1/255"))
    else:
        res.append(R("T8 seam", None))

    # T9 file size
    nbytes = len(path.read_bytes())          # st_size can be stale on synced drives
    res.append(R("T9 bytes", nbytes <= G.MAX_FILE_BYTES, f"{nbytes / 1024:.0f} KiB", f"<= {G.MAX_FILE_BYTES // 1024} KiB"))

    # T10 detail: measured here, judged per recipe at the display size (vfxcheck recipe)
    if kind in ("strip", "tile"):
        det, what, full_u = None, "strip/tile", None
        res.append(R("T10 detail", None, note=f"{kind}: judged on a Studio capture (Trails and Beams are not simulated)"))
    else:
        full_u = None
        if kind == "flipbook" and g > 1:
            if meta.get("mode") in ("Static", "Random") or meta.get("mode") == "None":
                picks = [sl for _, sl in cells_of(a, g)]                      # variant sheets: every cell
            else:
                ar = flipbook_areas(a, g)
                full = int(np.argmax(ar))
                picks = [cells_of(a, g)[full][1]]                             # the frame that reads
                if meta.get("mode") == "OneShot":
                    full_u = full / (len(ar) - 1)                             # where it shows in a life
        else:
            picks = [(slice(None), slice(None))]
        dets = [detail_of(rgb[sl], a[sl], meta["tint"]) for sl in picks]
        dets = [d for d in dets if d[0] is not None]
        det, what = min(dets, key=lambda d: d[0]) if dets else (None, "empty")
        res.append(R("T10 detail", None, "n/a" if det is None else f"thinnest {what} {det:.3f} of the side",
                     note="" if det is None else f"needs >= {G.DETAIL_MIN_PX / det:.0f} px on phone_small; "
                     "`vfxcheck.py recipe` fails a layer shown smaller"))
    family = (meta.get("family") or "").lower()
    if family == "sparkle" and kind == "sprite":
        hr, ha = halo_of(a)
        res.append(R("T11 halo", hr <= G.HALO_SPAN_MAX + 1e-9 and ha <= G.HALO_ALPHA_MAX + 1e-9,
                     f"halo {hr:.2f} of the span at alpha {ha:.2f}",
                     f"<= {G.HALO_SPAN_MAX} of the span, alpha <= {G.HALO_ALPHA_MAX}",
                     near=[G.near("halo span", hr, G.HALO_SPAN_MAX), G.near("halo alpha", ha, G.HALO_ALPHA_MAX)]))
    else:
        res.append(R("T11 halo", None, note="sparkles only (manifest family sparkle)"))

    # T12 glow profile
    if kind == "glow":
        core, end, half = glow_profile(a)
        ok = end <= G.GLOW_END_MAX * half and (core / end if end else 1) <= G.GLOW_CORE_MAX
        res.append(R("T12 glow", ok, f"core {core}px, end {end}px of {half:.0f}px",
                     f"core <= {G.GLOW_CORE_MAX:.0%} of end, end <= {G.GLOW_END_MAX:.0%} of half side"))
    else:
        res.append(R("T12 glow", None))

    # T14 frame 0 reads alone (clients drop flipbooks on low memory, Q5)
    animated = kind == "flipbook" and g > 1 and meta.get("mode") in ("OneShot", "Loop", "PingPong")
    if animated:
        ar = flipbook_areas(a, g)
        f0 = ar[0] / max(ar) if max(ar) > 0 else 0.0
        if px:
            res.append(R("T14 frame 0", None, f"frame 0 area {f0:.0%} of the largest",
                         note=f"protex: retired, use {G.PX_SUPERSEDED['T14']}"))
        else:
            res.append(R("T14 frame 0", f0 >= G.FRAME0_AREA_MIN - 1e-9, f"frame 0 area {f0:.0%} of the largest",
                         f">= {G.FRAME0_AREA_MIN:.0%}", near=[G.near("frame 0 area", f0, G.FRAME0_AREA_MIN, "min")]))
    else:
        res.append(R("T14 frame 0", None, note="animated flipbooks only"))
    # T15 empty centre of a ray burst (rays start behind the hero)
    if family == "rays":
        hh, ww = a.shape
        yy, xx = np.indices(a.shape)
        rr = np.hypot(xx - (ww - 1) / 2, yy - (hh - 1) / 2) / (min(hh, ww) / 2)
        cmax = int(a[rr <= G.RAYS_CENTRE_R].max()) if (rr <= G.RAYS_CENTRE_R).any() else 0
        res.append(R("T15 centre", cmax == 0, f"max alpha {cmax} within {G.RAYS_CENTRE_R:.0%} of the half side", "0"))
    else:
        res.append(R("T15 centre", None, note="rays only (manifest family rays)"))
    # T16 a ring's break-up frame: the arcs end in real gaps (no hairline of the rim joins them)
    if family == "ring" and kind == "flipbook" and meta.get("mode") == "OneShot" and g > 1:
        share, gshare = ring_gaps(a[cells_of(a, g)[-1][1]])
        if share is None:
            res.append(R("T16 arc gaps", None, note="the last frame has no gap between arcs"))
        else:
            res.append(R("T16 arc gaps", share >= G.RING_GAP_SHARE_MIN - 1e-9,
                         f"{share:.0%} of the gap angles ({gshare:.0%} of the circle) hold alpha <= {G.RING_GAP_ALPHA}",
                         f">= {G.RING_GAP_SHARE_MIN:.0%}", near=[G.near("gap share", share, G.RING_GAP_SHARE_MIN, "share")]))
    else:
        res.append(R("T16 arc gaps", None, note="OneShot ring flipbooks only (manifest family ring)"))
    # T17 rays read as light: each ray fades toward its tip and narrows (not an opaque petal)
    if family == "rays" and px:
        res.append(R("T17 ray fade", None, note=f"protex: retired, use {G.PX_SUPERSEDED['T17']}"))
    elif family == "rays":
        rays_ = ray_profile(a, G.RAYS_CENTRE_R)
        probs = []
        for q in rays_:
            if q["a50"] <= 0 or q["a90"] > G.RAYS_FADE_MAX * q["a50"] + 1e-6:
                probs.append(f"ray at {q['angle']} deg: alpha {q['a90']:.2f} at 90 % vs {q['a50']:.2f} at 50 %")
            if q["w80"] > G.RAYS_TAPER_MAX * q["w50"] + 1.0:
                probs.append(f"ray at {q['angle']} deg widens: {q['w80']:.0f} px at 80 % vs {q['w50']:.0f} px at 50 %")
        worst = max((q["a90"] / q["a50"] for q in rays_ if q["a50"] > 0), default=None)
        res.append(R("T17 ray fade", bool(rays_) and not probs,
                     f"{len(rays_)} rays, worst tip/mid alpha {worst:.2f}" if worst is not None else "no ray found",
                     f"alpha at {G.RAYS_TIP_PROBE:.0%} of the reach <= {G.RAYS_FADE_MAX} x at 50 %; width at 80 % <= "
                     f"{G.RAYS_TAPER_MAX:g} x at 50 %", "; ".join(probs[:4]) + (" ..." if len(probs) > 4 else "")))
    else:
        res.append(R("T17 ray fade", None, note="rays only (manifest family rays)"))
    # PX: the protex.measure gates (PLAYBOOK 1.A) at the settings the texture ships at
    pxinfo = None
    if px:
        rows, pxinfo = px_rows(path, entry)
        res += rows
    # T0 the manifest entry describes these bytes (a PNG edited after the pack build is a stale entry)
    if entry.get("sha1"):
        sha = hashlib.sha1(path.read_bytes()).hexdigest()
        res.append(R("T0 manifest", sha == entry["sha1"], "sha1 matches" if sha == entry["sha1"] else
                     "the PNG differs from its manifest entry", "the manifest's sha1",
                     "" if sha == entry["sha1"] else "rebuild the pack (vfxtex.py pack) instead of editing a PNG"))
    fill = max(float(a[sl].mean()) / 255.0 for _, sl in cells_of(a, g))
    spans = [span_of(a[sl]) for _, sl in cells_of(a, g)]
    info = {"dark_ink": has_dark_ink(rgb, a), "fill": round(fill, 4), "span": round(max(spans), 4),
            "detail": None if det is None else round(det, 5), "detail_what": what, "full_u": full_u,
            "family": family or Path(path).stem, "cell_px": min(h, w) // g, "grid": g,
            "nest": round(nesting(a, g), 4) if animated else None,
            "hues": meta.get("hues"), "tint": bool(meta["tint"]), "min_class": entry.get("min_class"), "px": pxinfo}
    return {"file": str(path), "meta": {k: v for k, v in meta.items() if not k.startswith("_")},
            "results": res, "fail": G.failed(res), "near": G.near_misses(res, path.stem), "info": info}


def iter_pngs(paths):
    for p in paths:
        p = Path(p)
        if p.is_dir():
            man = p / "manifest.json"
            for f in sorted(p.glob("*.png")):
                yield f, man if man.exists() else None
        else:
            man = p.parent / "manifest.json"
            yield p, man if man.exists() else None


# keys vfxtex.build_pack computes or adds; every other key of a manifest entry comes from the spec
BUILT_KEYS = {"size", "bytes", "sha1", "kind", "layout", "mode", "tint", "check", "decalId", "imageId",
              "stale_ids", "lint"}


def manifest_current(folder):
    """T0 for a generated manifest (it names its `spec`): every spec entry is in the manifest with
    the same spec fields, no manifest entry is missing from the spec, and the top-level fields
    match. None when the folder has no generated manifest."""
    mpath = Path(folder) / "manifest.json"
    if not mpath.exists():
        return None
    man = load_json_object(mpath, "manifest")
    if not man.get("generated_by"):
        return None
    if not man.get("spec"):
        return R("T0 manifest", False, "the manifest does not name its spec", "a manifest built by vfxtex.py pack",
                 "rebuild the pack: `vfxtex.py pack SPEC`")
    spec = load_json_object((mpath.parent / man["spec"]).resolve(), "pack spec")
    probs = []
    for k, v in spec.items():
        if k != "textures" and man.get(k) != v:
            probs.append(f"top-level {k} differs")
    ents = {t["file"]: t for t in man.get("textures", [])}
    for e in spec.get("textures", []):
        m = ents.pop(e.get("file"), None)
        if m is None:
            probs.append(f"{e.get('file')} missing")
            continue
        diff = [k for k, v in e.items() if m.get(k) != v]
        diff += [f"+{k}" for k in set(m) - set(e) - BUILT_KEYS - {"hues"}]      # a field edited into the manifest
        if diff:
            probs.append(f"{e['file']}: {', '.join(sorted(diff))}")
    probs += [f"{f} is not in the spec" for f in ents]
    return R("T0 manifest", not probs, "manifest matches its spec" if not probs else f"{len(probs)} differences",
             "manifest.json = vfxtex.py pack output of its spec", "; ".join(probs[:6]) +
             ("; rebuild the pack (`vfxtex.py pack`)" if probs else ""))



# ------------------------------------------------------------------------------------------
# Recipe gates
# ------------------------------------------------------------------------------------------
def seq_points(seq, default):
    """Normalizes a NumberSequence: number | [[t, v], ...] | [[t, v, env], ...]."""
    if seq is None:
        return [(0.0, default, 0.0), (1.0, default, 0.0)]
    if isinstance(seq, (int, float)):
        return [(0.0, float(seq), 0.0), (1.0, float(seq), 0.0)]
    if isinstance(seq, list) and len(seq) == 2 and all(isinstance(v, (int, float)) for v in seq):
        return [(0.0, float(seq[0]), 0.0), (1.0, float(seq[1]), 0.0)]   # NumberRange-style shortcut
    return [(float(k[0]), float(k[1]), float(k[2]) if len(k) > 2 else 0.0) for k in seq]


def rng_max(v, default=0.0):
    if v is None:
        return default
    if isinstance(v, (int, float)):
        return float(v)
    return float(max(v))


def rng_min(v, default=0.0):
    if v is None:
        return default
    if isinstance(v, (int, float)):
        return float(v)
    return float(min(v))


def colours_of(col):
    if col is None:
        return []
    if isinstance(col, str):
        return [col]
    return [k[1] if isinstance(k, list) else k for k in col]


def hue_family(hexcol):
    """Hue in degrees, or None for white-ish, grey-ish or ink-ish colours."""
    h = hexcol.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    hh, s, v = colorsys.rgb_to_hsv(r, g, b)
    if v < G.HUE_SAT_MIN or s < G.HUE_SAT_MIN:
        return None
    return hh * 360.0


def count_families(hues, width=None):
    width = G.HUE_FAMILY_DEG if width is None else width
    hs = sorted(h for h in hues if h is not None)
    if not hs:
        return 0
    fam, start = 1, hs[0]
    for h in hs[1:]:
        if h - start > width:
            fam += 1
            start = h
    if fam > 1 and (hs[0] + 360 - hs[-1]) <= width and hs[-1] - start <= width:
        fam -= 1                     # wrap-around (reds)
    return fam


def colour_budget(layers, elem_of, hues_of=None):
    """(hue families outside rainbow elements, rainbow elements) for R6. An element's colours are
    its Color values plus the hues its colour textures bake in (manifest `hues`; ink and white
    drop out through HUE_SAT_MIN), so a baked rainbow counts as one."""
    cols = {}
    for L in layers:
        cs = cols.setdefault(elem_of(L), [])
        cs.extend(c for c in colours_of(L.get("Color")) if is_hex(c))
        if hues_of:
            cs.extend(c for c in (hues_of(L) or []) if is_hex(c))
    rainbow = [e for e, cs in cols.items() if count_families([hue_family(c) for c in cs]) >= G.RAINBOW_FAMILIES]
    hues = [hue_family(c) for e, cs in cols.items() if e not in rainbow for c in cs]
    return count_families(hues), rainbow


def confetti_pieces(L):
    """Confetti pieces a layer throws: EmitCount + Rate x EmitDuration (a stream without
    EmitDuration never stops: infinite)."""
    rate = rng_max(L.get("Rate"), 0.0)
    if rate > 0 and "EmitDuration" not in L:
        return math.inf
    return float(L.get("EmitCount", 0)) + rate * float(L.get("EmitDuration", 0.0))


def ink_fade_ok(L):
    """R0 ink: fully opaque (transparency + envelope 0) until INK_FADE_START of the life."""
    pts = seq_points(L.get("Transparency"), 0.0)
    us = np.linspace(0.0, G.INK_FADE_START, 81)
    tr = np.interp(us, [p[0] for p in pts], [p[1] + p[2] for p in pts])
    return float(tr.max()) <= 1e-9, float(1.0 - tr.max())


def mirror_pairs(angles):
    """(mirror pairs, whole set symmetric) of SpawnAngles about the vertical: a and 180 - a."""
    tol = G.SPAWN_MIRROR_DEG
    a = [float(x) % 360.0 for x in angles]

    def close(x, y):
        d = abs(x - y) % 360.0
        return min(d, 360.0 - d) <= tol
    pairs = sum(1 for i in range(len(a)) for j in range(i + 1, len(a)) if close((180.0 - a[i]) % 360.0, a[j]))
    sym = len(a) >= 2 and all(any(close((180.0 - x) % 360.0, y) for y in a) for x in a)
    return pairs, sym


# ---- recipe keys: what the engine runs and what a script must implement (recipes.md section 2)
COMMON_KEYS = {"name", "group", "rank", "role", "type", "texture", "about", "note", "behind_hero", "hold"}
PARTICLE_ENGINE_KEYS = {
    "EmitCount", "Rate", "Lifetime", "Speed", "EmissionDirection", "SpreadAngle", "Shape", "ShapeStyle",
    "ShapeSize", "ShapePartial", "ShapeInOut", "Offset", "Acceleration", "Drag", "Size", "Squash",
    "Transparency", "Color", "LightEmission", "LightInfluence", "Brightness", "Rotation", "RotSpeed",
    "Orientation", "ZOffset", "FlipbookLayout", "FlipbookMode", "FlipbookFramerate", "FlipbookStartRandom",
    "FlipbookBlendFrames", "VelocityInheritance", "LockedToPart", "TimeScale", "WindAffectsDrag"}
PARTICLE_SCRIPT_KEYS = {"EmitAt", "EmitDuration", "SpawnAngles", "AngleJitter", "SpawnAt", "SpawnJitter"}
UI_SPRITE_KEYS = {
    "EmitCount", "EmitAt", "Lifetime", "Speed", "Shape", "ShapeSize", "ShapePartial", "ShapeInOut",
    "SpawnAngles", "AngleJitter", "SpawnAt", "SpawnJitter", "LaunchAngle", "LaunchAngles", "LaunchMirror", "Offset",
    "Acceleration", "Drag", "Size", "Transparency", "Color", "Rotation", "RotSpeed", "FlipbookLayout",
    "FlipbookStartRandom", "Clip", "FadeY"}
UI_SHAPES = ("Point", "Box", "Disc")
LAYER_KEYS = {
    "image": {"Start", "Lifetime", "Size", "Transparency", "Color", "Rotation", "RotSpeed", "Offset", "Move",
              "Clip", "FadeY", "period", "bars"},
    "flash": {"Start", "Lifetime", "Transparency", "Color", "Size", "Offset", "Clip"},
    "dim": {"Start", "Lifetime", "Transparency", "Color"},
    "light": {"Start", "Lifetime", "Brightness", "Range", "Color", "measured_area"},
    "trail": {"EmitAt", "EmitDuration", "Lifetime", "Width", "WidthScale", "TextureMode", "TextureLength",
              "Transparency", "Color", "LightEmission", "LightInfluence", "Length", "MinLength", "MaxLength",
              "FaceCamera"},
    "existing": {"live", "LightEmission"},
}
KEY_WHY = {
    "PlaneRatio": "nothing in Roblox tilts a ground particle toward each viewer: a ring lies flat (the frame's "
                  "ground_squash) and the preview must show that",
    "LightEmission": "UI sprites and images have no additive blend (LightEmission is a ParticleEmitter property)",
    "LightInfluence": "a ParticleEmitter property; UI sprites have no lighting",
    "FlipbookMode": "a ParticleEmitter property; a UI sprite shows one variant cell (FlipbookLayout + "
                    "FlipbookStartRandom through ImageRectOffset)",
    "FlipbookFramerate": "a ParticleEmitter property; a UI sprite shows one variant cell",
    "FlipbookBlendFrames": "a ParticleEmitter property",
    "Rate": "a UI controller spawns EmitCount sprites at EmitAt; streams belong to world emitters",
    "EmitDuration": "a UI controller spawns EmitCount sprites at EmitAt",
}


def key_problems(L, scene):
    """R0 keys: every key of a layer is one the engine runs or the wiring table names a script for."""
    t = L.get("type", "particles")
    if t == "particles":
        allowed = UI_SPRITE_KEYS if scene == "ui" else PARTICLE_ENGINE_KEYS | PARTICLE_SCRIPT_KEYS
        kind = "UI sprite (scripted)" if scene == "ui" else "world ParticleEmitter"
    else:
        allowed = LAYER_KEYS.get(t)
        kind = t
        if allowed is None:
            return [f"{L.get('name')}: unknown type {t!r}"]
        if t == "image" and scene != "ui":
            return [f"{L.get('name')}: an image layer is a UI ImageLabel; its recipe must be scene ui"]
    out = []
    for k in sorted(set(L) - COMMON_KEYS - allowed):
        out.append(f"{L.get('name')}: {k} is not a {kind} key" + (f" ({KEY_WHY[k]})" if k in KEY_WHY else ""))
    if t == "particles" and scene == "ui" and L.get("Shape", "Point") not in UI_SHAPES:
        out.append(f"{L.get('name')}: Shape {L.get('Shape')} (UI sprites spawn from {', '.join(UI_SHAPES)})")
    return out


def layer_mass(L, fill=1.0, ppu=1.0):
    """R3 visual mass of one element: peak size^2 x peak opacity x texture fill x the number of
    sprites alive at once (EmitCount + Rate x min(EmitDuration, Lifetime); 1 for an image, a
    Trail or a flash), so 40 small confetti weigh 40 x one piece. A Trail's area is its width x
    `Length` (studs: the host's speed x Lifetime; default = its width)."""
    if L.get("type") == "trail":
        w = layer_peak_size(L) * ppu
        return w * float(L.get("Length", layer_peak_size(L))) * ppu * layer_peak_opacity(L) * fill
    count = max(1.0, layer_live(L)) if L.get("type", "particles") == "particles" else 1.0
    return (layer_peak_size(L) * ppu) ** 2 * layer_peak_opacity(L) * fill * count


def t10_size(L, full_u=None, frames=None):
    """T10 display Size of a layer: the DETAIL_SIZE_PCT percentile (over time) of its Size value
    while its opacity is >= DETAIL_OPAQUE_FRAC of its peak. A OneShot flipbook is judged while its
    fullest frame shows (u from full_u to the next frame)."""
    tp = seq_points(L.get("Transparency"), 0.0)
    sp = seq_points(L.get("Size"), 1.0)
    us = np.linspace(0.0, 1.0, 401)
    op = 1.0 - np.interp(us, [p[0] for p in tp], [p[1] - p[2] for p in tp])
    size = np.interp(us, [p[0] for p in sp], [p[1] for p in sp])
    keep = op >= G.DETAIL_OPAQUE_FRAC * op.max() - 1e-9
    if full_u is not None and frames and frames > 1:
        win = (us >= full_u - 1e-9) & (us <= full_u + 1.0 / (frames - 1) + 1e-9)
        keep = keep & win if (keep & win).any() else win
    if not keep.any():
        return float(size.max())
    return float(np.percentile(size[keep], G.DETAIL_SIZE_PCT))


def hex_lab(hexcol):
    """CIE L*a*b* (D65) of a #RRGGBB colour."""
    h = hexcol.lstrip("#")
    c = np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float64) / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    xyz = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]]) @ c
    xyz = xyz / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 216 / 24389, np.cbrt(xyz), (24389 / 27 * xyz + 16) / 116)
    return np.array([116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])])


def palette_de(hexcol, palette):
    """Smallest CIE76 dE from `hexcol` to a palette token."""
    lab = hex_lab(hexcol)
    return min(float(np.linalg.norm(lab - hex_lab(t))) for t in palette)


def is_hex(c):
    t = str(c).lstrip("#")
    return len(t) == 6 and all(ch in "0123456789abcdefABCDEF" for ch in t)


def layer_peak_size(L):
    if L.get("type") == "trail":          # a Trail's size is its attachment gap x WidthScale
        return float(L.get("Width", 1.0)) * max(v + e for _, v, e in seq_points(L.get("WidthScale"), 1.0))
    pts = seq_points(L.get("Size"), 1.0)
    return max(v + e for _, v, e in pts)


def layer_peak_opacity(L):
    pts = seq_points(L.get("Transparency"), 0.0)
    return max(0.0, 1.0 - min(v - e for _, v, e in pts))


def peak_time(pts, pick):
    best = pick(v for _, v, _ in pts)
    return min(t for t, v, _ in pts if v == best)


def group_of(L):
    """Layers that are one visual element split per colour share a `group` (default: name)."""
    return L.get("group") or L.get("name")


def layer_end(L):
    if L.get("type") == "trail":
        return float(L.get("EmitAt", 0.0)) + float(L.get("EmitDuration", 0.0)) + rng_max(L.get("Lifetime"), 1.0)
    if L.get("type", "particles") == "particles":
        emit = float(L.get("EmitDuration", 0.0)) if rng_max(L.get("Rate"), 0) > 0 else 0.0
        return float(L.get("EmitAt", 0.0)) + emit + rng_max(L.get("Lifetime"), 1.0)
    return float(L.get("Start", 0.0)) + rng_max(L.get("Lifetime"), 1.0)


def layer_live(L):
    if L.get("type", "particles") == "existing":
        return float(L.get("live", 0))
    if L.get("type", "particles") != "particles":
        return 0.0
    life = rng_max(L.get("Lifetime"), 1.0)
    rate = rng_max(L.get("Rate"), 0.0)
    stream = rate * (min(float(L.get("EmitDuration", life)), life) if rate > 0 else 0.0)
    return float(L.get("EmitCount", 0)) + stream


def dim_fade_s(L):
    """Seconds a dim takes from its first keypoint to its lowest transparency."""
    pts = seq_points(L.get("Transparency"), 0.0)
    t_min = peak_time(pts, min)
    return t_min * float(L.get("Lifetime", 0.0))


def is_flash(L):
    """Flash layers for R13: flashes, dims that snap on (reach their opacity in < DIM_FADE_MIN_S)
    and PointLight flashes (type light, e.g. the audio-vfx light_flash preset) unless a capture
    measured them under the flash definition: `measured_area` (from `vfxpreview.py measure
    --video`, the peak changed share of the screen) < FLASH_AREA. Until measured, a light counts."""
    t = L.get("type")
    if t == "light":
        area = L.get("measured_area")
        return area is None or float(area) >= G.FLASH_AREA
    return t == "flash" or (t == "dim" and dim_fade_s(L) < G.DIM_FADE_MIN_S)


RANKS = ("hero", "support", "accent", "backdrop", "ambient", "stage")
RECIPE_STATUSES = ("not reviewed",)         # a recipe that cannot be judged yet (step 5 blocked)
EXISTING_STATUSES = ("kept", "removed", "replaced")
RANK_ORDER = {"hero": 3, "support": 2, "accent": 1}
# keys that may differ between the emitters of one colour-split element (R5). SpawnAngles, SpawnAt
# and LaunchAngles: each colour's emitter fires from its own slots on the same ring or edge (the
# colours interleave).
GROUP_FREE_KEYS = {"name", "group", "Color", "EmitCount", "Rate", "SpawnAngles", "SpawnAt", "LaunchAngles"}


# ---- frames ------------------------------------------------------------------------------
def find_frames(start, frames_arg=None):
    """frames.json from --frames, else next to `start` or up to two folders above it; {} if none.
    Each frame gets `_base` (its folder) so image paths resolve."""
    if frames_arg:
        cand = [Path(frames_arg)]
    else:
        d = Path(start).resolve().parent
        cand = [d / "frames.json", d.parent / "frames.json", d.parent.parent / "frames.json"]
    for c in cand:
        if c.exists():
            data = json.loads(c.read_text(encoding="utf-8"))
            out = {}
            for k, v in data.items():
                if k.startswith("_"):
                    continue
                v = dict(v)
                v["_base"] = c.resolve().parent
                out[k] = v
            return out
    return {}


_SIZE_CACHE = {}


def frame_size(fr):
    """(width, height) in px of a frame's image after its crop."""
    if fr.get("crop"):
        x0, y0, x1, y1 = fr["crop"]
        return x1 - x0, y1 - y0
    p = (Path(fr["_base"]) / fr["image"]).resolve()
    if p not in _SIZE_CACHE:
        with Image.open(p) as im:
            _SIZE_CACHE[p] = im.size
    return _SIZE_CACHE[p]


def frame_ppu(fr, units):
    if units == "studs":
        return float(fr["px_per_stud"])
    if units == "H":
        return float(fr["H"])
    raise ValueError(f"unknown units {units}")


def phone_scale(fr):
    return G.PHONE[0] / float(frame_size(fr)[0])


def resolve_texture(L, rpath, textures_dir=None):
    """A layer's texture path: relative to --textures when given, else to the recipe's folder;
    never to the working directory (the lint and the sim must judge the same file)."""
    t = L.get("texture")
    if not t:
        return None
    if Path(t).is_absolute():
        return Path(t)
    return ((Path(textures_dir) if textures_dir else Path(rpath).resolve().parent) / t).resolve()


def reach_units(L, span=0.9):
    """How far (recipe units) an element reaches around its own origin (its Offset is where it
    sits, not how big it is): spawn radius + travel (speed with Drag as a half-life, over the
    longest lifetime) + half the peak size x texture span."""
    kind = L.get("type", "particles")
    size = layer_peak_size(L) * span / 2.0
    life = rng_max(L.get("Lifetime"), 1.0)
    if kind == "image":
        mv = L.get("Move", [0, 0])
        return math.hypot(mv[0], mv[1]) * life + size
    if kind != "particles":
        return 0.0
    ss = L.get("ShapeSize", [0, 0, 0])
    ss = [ss] * 3 if isinstance(ss, (int, float)) else ss
    shape = L.get("Shape", "Point")
    spawn = max(ss[0], ss[1], ss[2]) / 2.0 if shape in ("Sphere", "Disc", "Cylinder") else (max(ss[0], ss[1]) / 2.0 if shape == "Box" else 0.0)
    v0 = rng_max(L.get("Speed"), 5.0)
    d = float(L.get("Drag", 0.0))
    travel = v0 * (1.0 - 2.0 ** (-d * life)) / (d * math.log(2)) if d > 0 else v0 * life
    return spawn + travel + size


def check_recipe(path, textures_dir=None, frames_arg=None, frames=None):
    path = Path(path)
    rc = load_json_object(path, "recipe")
    cls = rc.get("class")
    res = []
    if cls not in G.CLASSES:
        res.append(R("R0 class", False, cls, "/".join(G.CLASSES)))
        return {"file": str(path), "results": res, "fail": G.failed(res), "near": []}
    caps = G.CLASS_CAPS[cls]
    layers = rc.get("layers", [])
    counted = [L for L in layers if L.get("rank") != "stage"]
    elements = [L for L in counted if L.get("type") not in ("flash", "light")]
    groups = sorted({group_of(L) for L in elements})
    frames = frames if frames is not None else find_frames(path, frames_arg)
    fr = frames.get(rc.get("frame"))

    # R0 textures exist and pass vfxcheck; colour textures keep Color white; ink needs E <= 0.1
    tex_problems = []
    fills, dets, spans, infos = {}, {}, {}, {}
    palette = None
    for L in layers:
        tp = resolve_texture(L, path, textures_dir)
        if tp is None:
            continue
        if not tp.exists():
            tex_problems.append(f"{L.get('texture')} missing")
            continue
        man = load_manifest(tp.parent / "manifest.json")
        palette = palette or load_palette(tp.parent / "manifest.json")
        if Path(tp).name not in man:
            tex_problems.append(f"{L.get('texture')} is not an entry of its pack manifest (the pack is the style)")
        chk = check_file(tp, manifest=man)
        fills[L.get("name")] = chk["info"]["fill"]
        dets[L.get("name")] = (chk["info"]["detail"], chk["info"]["detail_what"],
                               chk["info"]["full_u"] if L.get("FlipbookMode") == "OneShot" else None)
        spans[L.get("name")] = chk["info"]["span"]
        infos[L.get("name")] = chk["info"]
        if chk["fail"]:
            tex_problems.append(f"{L.get('texture')} fails {','.join(chk['fail'])}")
        if not chk["meta"]["tint"] and any(c.upper() not in ("#FFFFFF", "#FFF") for c in colours_of(L.get("Color"))):
            tex_problems.append(f"{L.get('name')}: colour texture {L.get('texture')} must keep Color #FFFFFF")
        if chk["info"]["dark_ink"] and float(L.get("LightEmission", 0)) > G.INK_E_MAX:
            tex_problems.append(f"{L.get('name')}: {L.get('texture')} has dark ink; LightEmission must be <= {G.INK_E_MAX}")
        if chk["info"]["dark_ink"] and L.get("type") != "trail":
            ok_ink, worst = ink_fade_ok(L)
            if not ok_ink:
                tex_problems.append(f"{L.get('name')}: {L.get('texture')} has dark ink; it must stay fully opaque until "
                                    f"{G.INK_FADE_START:.0%} of its life (opacity {worst:.2f} before that: ink at partial "
                                    "opacity is a dirty tint; grow and shrink it by Size)")
        mc = chk["info"].get("min_class")
        if mc in G.CLASSES and G.CLASSES.index(cls) < G.CLASSES.index(mc):
            tex_problems.append(f"{L.get('name')}: {L.get('texture')} is a {mc} texture (manifest min_class); a {cls} "
                                "recipe may not spend a higher tier's look")
    res.append(R("R0 textures", not tex_problems, f"{len(layers)} layers", "every texture passes vfxcheck, is "
                 "a pack manifest entry and fits the class; ink stays opaque until "
                 f"{G.INK_FADE_START:.0%} of its life", "; ".join(tex_problems)))
    kp = [p for L in layers for p in key_problems(L, rc.get("scene"))]
    res.append(R("R0 keys", not kp, f"scene {rc.get('scene')}", "every layer key is an engine property or a "
                 "scripted behaviour of the wiring table (recipes.md section 2)", "; ".join(kp)))
    if rc.get("status"):
        if rc["status"] not in RECIPE_STATUSES:
            res.append(R("R0 status", False, rc["status"], "/".join(RECIPE_STATUSES)))
        else:
            res.append(R("R0 status", None, rc["status"], note=rc.get("status_note", "") +
                         " (blocked: it does not count as passing until the status is removed)"))

    # T10 detail at the display size: thinnest feature x peak size on the frame's phone_small copy.
    # Without the frame the display size is unknown: NOT RUN (exit 3), never a pass or a guess.
    probs, nears, vals = [], [], []
    no_frame = (f"frame {rc.get('frame')!r} is not in frames.json: add a capture of the screen it plays on "
                "(step 1); T10, T13 and the sim cannot run without it (never borrow another frame)")
    if fr:
        units = rc.get("units", "studs")
        try:
            k = frame_ppu(fr, units) * phone_scale(fr)
        except (KeyError, ValueError) as e:
            k = None
            probs.append(f"frame {rc.get('frame')}: {e}")
        for L in layers:
            det, what, fu = dets.get(L.get("name"), (None, None, None))
            if k is None or det is None or L.get("type") in ("trail", "flash", "dim", "existing"):
                continue
            # the median Size while the layer is >= DETAIL_OPAQUE_FRAC of its peak opacity (a OneShot
            # flipbook: while its fullest frame shows)
            size = t10_size(L, fu, (infos.get(L.get("name")) or {}).get("grid", 1) ** 2)
            px = size * k * det
            if L.get("Orientation") == "VelocityPerpendicular":
                # a ground ring is foreshortened: its band keeps >= this share of its width over at
                # least half of the ellipse (1 at the sides, ground_squash at the top and bottom)
                sq = float(fr.get("ground_squash", 1.0))
                px *= math.sqrt((1.0 + sq * sq) / 2.0)
            vals.append(f"{L['name']} {px:.2f}px")
            if px < G.DETAIL_MIN_PX:
                probs.append(f"{L['name']}: {what} {px:.2f} px on phone_small at Size {size:g}")
            nears.append(G.near(f"{L['name']} {what} px", px, G.DETAIL_MIN_PX, "min"))
    res.append(R("T10 detail", not probs, ", ".join(vals) or ("not run: no frame" if not fr else "no textured layer"),
                 f">= {G.DETAIL_MIN_PX:g} px on phone_small at the median Size while >= "
                 f"{G.DETAIL_OPAQUE_FRAC:.0%} of peak opacity", "; ".join(probs) if fr else no_frame, nears,
                 not_run=not fr and bool(dets)))

    # T13 magnification at the 1080p capture: display px / texture (cell) px
    probs, nears, vals = [], [], []
    if fr:
        try:
            k13 = frame_ppu(fr, rc.get("units", "studs")) * G.CAPTURE_REF_W / float(frame_size(fr)[0])
        except (KeyError, ValueError):
            k13 = None
        for L in layers:
            inf = infos.get(L.get("name"))
            if k13 is None or inf is None or L.get("type") in ("trail", "flash", "dim", "existing"):
                continue
            disp = layer_peak_size(L) * k13
            mag = disp / max(1, inf["cell_px"])
            vals.append(f"{L['name']} {mag:.2f}x")
            if mag > G.MAGNIFY_MAX + 1e-9:
                probs.append(f"{L['name']}: {disp:.0f} px at 1080p from {inf['cell_px']} px cells ({mag:.2f}x)")
            nears.append(G.near(f"{L['name']} magnify", mag, G.MAGNIFY_MAX))
    res.append(R("T13 magnify", not probs, ", ".join(vals) or ("not run: no frame" if not fr else "no textured layer"),
                 f"<= {G.MAGNIFY_MAX}x at a {G.CAPTURE_REF_W} px capture", "; ".join(probs) if fr else no_frame, nears,
                 not_run=not fr and bool(infos)))

    # T7 nesting: a flipbook shown with FlipbookBlendFrames true (Roblox's default) must nest
    probs, nears, vals = [], [], []
    for L in layers:
        inf = infos.get(L.get("name"))
        if inf is None or inf.get("nest") is None:
            continue
        if not L.get("FlipbookBlendFrames", True):
            vals.append(f"{L['name']} blend off")
            continue
        vals.append(f"{L['name']} {inf['nest']:.1%}")
        if inf["nest"] > G.NEST_MAX + 1e-9:
            probs.append(f"{L['name']}: {inf['nest']:.1%} of a frame pair neither grows nor shrinks; set "
                         "FlipbookBlendFrames false or redraw the frames to nest")
        nears.append(G.near(f"{L['name']} nesting", inf["nest"], G.NEST_MAX))
    res.append(R("T7 nesting", not probs if vals else None, ", ".join(vals) or "no animated flipbook",
                 f"blended frames nest (<= {G.NEST_MAX:.0%} of a pair crosses)", "; ".join(probs), nears))

    # R1 job and ranks; `stage` is only for a dim, a flash or a light (it leaves the element count)
    probs = [f"{L.get('name')} rank {L.get('rank')!r}" for L in layers if L.get("rank") not in RANKS]
    probs += [f"{L.get('name')} is rank stage but type {L.get('type', 'particles')} (stage is for dim/flash/light)"
              for L in layers if L.get("rank") == "stage" and L.get("type") not in ("dim", "flash", "light")]
    ok = rc.get("job") in ("feedback", "reward", "focal", "ambience") and not probs
    res.append(R("R1 job", ok, f"job {rc.get('job')}", "job in feedback/reward/focal/ambience; every layer "
                 "ranked; stage only for dim/flash/light", "; ".join(probs)))

    # R2 exactly one hero element (ambient recipes: none, every layer ambient)
    heroes = [L for L in layers if L.get("rank") == "hero"]
    hero_groups = {group_of(L) for L in heroes}
    if cls == "ambient":
        ok = not heroes and all(L.get("rank") == "ambient" for L in counted)
        res.append(R("R2 focal", ok, f"{len(hero_groups)} hero", "ambient: 0 heroes, all layers ambient"))
    else:
        res.append(R("R2 focal", len(hero_groups) == 1, f"{len(hero_groups)} hero", "exactly 1"))

    # R3 hierarchy
    probs, nears = [], []

    def mass(L):
        """R3 mass of the element L belongs to: the sum over the element's layers (a colour-split
        confetti group weighs all its pieces together)."""
        return sum(layer_mass(M, fills.get(M.get("name"), 1.0)) for M in counted
                   if group_of(M) == group_of(L) and M.get("type") != "existing")

    if len(hero_groups) == 1:
        hm = max(mass(L) for L in heroes if L.get("type") != "existing") if any(
            L.get("type") != "existing" for L in heroes) else None
        seen = set()
        for L in counted:
            if L.get("type") == "existing" or group_of(L) in seen:
                continue
            seen.add(group_of(L))
            if L.get("rank") == "backdrop":
                tinted = (infos.get(L.get("name")) or {}).get("hues") is None
                if tinted:
                    if layer_peak_opacity(L) > G.BACKDROP_OPACITY_MAX + 1e-9:
                        probs.append(f"{L['name']} tint-texture backdrop opacity {layer_peak_opacity(L):.2f} > "
                                     f"{G.BACKDROP_OPACITY_MAX}")
                    nears.append(G.near(f"{L['name']} backdrop opacity", layer_peak_opacity(L), G.BACKDROP_OPACITY_MAX))
                if hm:
                    if mass(L) > G.BACKDROP_MASS_RATIO * hm + 1e-12:
                        probs.append(f"{L['name']} backdrop mass {mass(L):.3g} > {G.BACKDROP_MASS_RATIO} x hero {hm:.3g}")
                    nears.append(G.near(f"{L['name']} mass/hero", mass(L) / hm, G.BACKDROP_MASS_RATIO))
                if not L.get("behind_hero"):
                    probs.append(f"{L['name']} backdrop is not behind the focal object")
            if hm and L.get("rank") == "support":
                if mass(L) > G.SUPPORT_MASS_RATIO * hm + 1e-12:
                    probs.append(f"{L['name']} mass {mass(L):.3g} > {G.SUPPORT_MASS_RATIO} x hero {hm:.3g}")
                nears.append(G.near(f"{L['name']} mass/hero", mass(L) / hm, G.SUPPORT_MASS_RATIO))
            if hm and L.get("rank") == "accent":
                if mass(L) > G.ACCENT_MASS_RATIO * hm + 1e-12:
                    probs.append(f"{L['name']} mass {mass(L):.3g} > 1/{round(1 / G.ACCENT_MASS_RATIO)} x hero {hm:.3g}")
                nears.append(G.near(f"{L['name']} mass/hero", mass(L) / hm, G.ACCENT_MASS_RATIO))
    res.append(R("R3 hierarchy", not probs, f"{len(counted)} layers",
                 f"mass (size^2 x opacity x fill x live count): support <= {G.SUPPORT_MASS_RATIO} x hero, accent <= "
                 f"1/{round(1 / G.ACCENT_MASS_RATIO)} x hero, backdrop <= {G.BACKDROP_MASS_RATIO} x hero behind it "
                 f"(tint-texture backdrop <= {G.BACKDROP_OPACITY_MAX} opacity)", "; ".join(probs), nears))

    # R5 element count (a colour-split group counts once; flashes and lights are counted by R13).
    # The emitters of a group may differ only in Color, EmitCount, Rate and SpawnAngles.
    probs = []
    by_group = {}
    for L in elements:
        by_group.setdefault(group_of(L), []).append(L)
    for gname, members in by_group.items():
        keys = set().union(*(set(m) for m in members)) - GROUP_FREE_KEYS
        diff = sorted(k for k in keys if len({json.dumps(m.get(k), sort_keys=True) for m in members}) > 1)
        if len(members) > 1 and diff:
            probs.append(f"group {gname} members differ in {', '.join(diff)} (only Color, EmitCount, Rate, "
                         "SpawnAngles, SpawnAt, LaunchAngles may)")
    ok = len(groups) <= caps["layers"] and not probs
    res.append(R("R5 elements", ok, f"{len(groups)} ({', '.join(groups)})", caps["layers"], "; ".join(probs),
                 [G.near("elements", len(groups), caps["layers"])]))

    # R6 colour budget (a rainbow element is one whose own colours span 3+ hue families); a colour
    # texture's baked hues (manifest `hues`) count as its element's colours
    fam, rainbow = colour_budget(counted, group_of, lambda L: baked_hues(infos.get(L.get("name"))))
    ok = fam <= G.HUE_FAMILIES_MAX and len(rainbow) <= G.RAINBOW_LAYERS_MAX
    res.append(R("R6 colour", ok, f"{fam} hue families + {len(rainbow)} rainbow element",
                 f"<= {G.HUE_FAMILIES_MAX} families (+ white, ink), <= {G.RAINBOW_LAYERS_MAX} rainbow element"))
    res.append(palette_check(layers, infos, palette))

    # R7 glow and additive budget
    glows = {group_of(L) for L in counted if L.get("role") == "glow"}
    additive = [L for L in counted if L.get("type", "particles") in ("particles", "trail")
                and float(L.get("LightEmission", 0)) >= G.ADDITIVE_E]
    ok = len(glows) <= caps["glows"] and len(additive) <= G.ADDITIVE_LAYERS_MAX
    res.append(R("R7 glow", ok, f"{len(glows)} glow, {len(additive)} additive",
                 f"glows <= {caps['glows']}, additive layers <= {G.ADDITIVE_LAYERS_MAX}"))

    # R8 timing
    probs, nears = [], []
    for L in counted:
        burst = L.get("type", "particles") == "particles" and rng_max(L.get("Rate"), 0) == 0
        if burst or (L.get("type") == "image" and not L.get("hold")):
            ot = peak_time(seq_points(L.get("Transparency"), 0.0), min)
            if ot > G.PEAK_TIME_MAX + 1e-9:
                probs.append(f"{L['name']} is most opaque at {ot:.2f} of its life")
    for L in layers:
        # `hold` (exempt from the burst timing) is only for what frames the result while it is on
        # screen: a glow or rays behind the focal object, or the screen dim. A hold may last while
        # the result shows; the recipe's `duration` is the simulated window and the hold ends in it.
        if L.get("hold") and not (L.get("type") == "dim" or
                                  (L.get("behind_hero") and L.get("role") in ("glow", "rays"))):
            probs.append(f"{L['name']} is `hold` but is not a dim or a glow/rays behind the focal object")
        if L.get("hold") and layer_end(L) > float(rc.get("duration", 0.0)) + 1e-9:
            probs.append(f"{L['name']} holds past the recipe duration")
        if float(L.get("Start", 0.0)) < 0 and L.get("type") != "dim":
            probs.append(f"{L['name']} starts before the moment (only a dim may)")
    ends = [layer_end(L) for L in counted if not L.get("hold") and L.get("type") != "existing"]
    dur = max(ends) if ends else 0.0
    if caps["duration"] is not None:
        if dur > caps["duration"] + 1e-9:
            probs.append(f"lasts {dur:.2f}s > {caps['duration']}s")
        nears.append(G.near("duration", dur, caps["duration"]))
    lim = "loop (no cap)" if caps["duration"] is None else f"<= {caps['duration']}s"
    res.append(R("R8 timing", not probs, f"{dur:.2f}s", f"opacity peak <= {G.PEAK_TIME_MAX:.0%} of life; "
                 f"duration {lim}", "; ".join(probs), nears))

    # R9 loops vs bursts
    probs, nears = [], []
    for L in counted:
        if L.get("period") is not None:
            pause = float(L["period"]) - rng_max(L.get("Lifetime"), 1.0)
            if pause < G.SHINE_PAUSE_MIN - 1e-9:
                probs.append(f"{L['name']} pauses {pause:.2f}s between passes")
            nears.append(G.near(f"{L['name']} pause s", pause, G.SHINE_PAUSE_MIN, "min"))
        if L.get("type", "particles") != "particles":
            continue
        rate = rng_max(L.get("Rate"), 0)
        if rate > 0 and cls != "ambient" and "EmitDuration" not in L:
            probs.append(f"{L['name']} streams without EmitDuration in a {cls} moment")
        if cls == "ambient":
            if layer_peak_opacity(L) > G.AMBIENT_OPACITY_MAX + 1e-9:
                probs.append(f"{L['name']} ambient opacity {layer_peak_opacity(L):.2f} > {G.AMBIENT_OPACITY_MAX}")
            nears.append(G.near(f"{L['name']} ambient opacity", layer_peak_opacity(L), G.AMBIENT_OPACITY_MAX))
            lim = G.AMBIENT_GLINT_LIVE if L.get("role") == "glint" else caps["live"]
            if layer_live(L) > lim:
                probs.append(f"{L['name']} live {layer_live(L):.0f} > {lim}")
            nears.append(G.near(f"{L['name']} live", layer_live(L), lim))
            if rng_min(L.get("Lifetime"), 1.0) < G.AMBIENT_LIFETIME_MIN:
                probs.append(f"{L['name']} lifetime < {G.AMBIENT_LIFETIME_MIN}s")
            nears.append(G.near(f"{L['name']} lifetime s", rng_min(L.get("Lifetime"), 1.0), G.AMBIENT_LIFETIME_MIN, "min"))
            n = G.FLIPBOOK_GRIDS.get(str(L.get("FlipbookLayout", "None")).replace("Grid", ""), 0) ** 2
            fps = rng_max(L.get("FlipbookFramerate"), 0)
            if n and fps > 0 and L.get("FlipbookMode", "Loop") in ("Loop", "PingPong"):
                cycle = (2 * (n - 1) if L.get("FlipbookMode") == "PingPong" else n) / fps
                if 1.0 / cycle > G.AMBIENT_PULSE_HZ_MAX:
                    probs.append(f"{L['name']} pulses {1 / cycle:.2f} Hz")
                nears.append(G.near(f"{L['name']} pulse Hz", 1.0 / cycle, G.AMBIENT_PULSE_HZ_MAX))
    res.append(R("R9 loops", not probs, "", f"ambient live <= {G.CLASS_CAPS['ambient']['live']}/emitter "
                 f"({G.AMBIENT_GLINT_LIVE} for glints), opacity <= {G.AMBIENT_OPACITY_MAX}, sweep pause >= "
                 f"{G.SHINE_PAUSE_MIN}s, life >= {G.AMBIENT_LIFETIME_MIN}s, pulse <= {G.AMBIENT_PULSE_HZ_MAX} Hz",
                 "; ".join(probs), nears))

    # R12 particle budget and engine limits
    live = sum(layer_live(L) for L in counted)
    probs = []
    for L in counted:
        if rng_max(L.get("Rate"), 0) > G.RATE_MAX_MOBILE:
            probs.append(f"{L['name']} Rate > {G.RATE_MAX_MOBILE} (mobile clamps it)")
        if rng_max(L.get("Lifetime"), 0) > G.LIFETIME_MAX:
            probs.append(f"{L['name']} Lifetime > {G.LIFETIME_MAX}")
        if rng_max(L.get("FlipbookFramerate"), 0) > G.FLIPBOOK_FPS_MAX:
            probs.append(f"{L['name']} FlipbookFramerate > {G.FLIPBOOK_FPS_MAX}")
    confetti = sum(confetti_pieces(L) for L in counted if L.get("role") == "confetti")
    if confetti > caps["confetti"]:
        probs.append(f"confetti {confetti:.0f} pieces (EmitCount + Rate x EmitDuration) > {caps['confetti']}")
    nears = [G.near("live", live, caps["live"])]
    if caps["confetti"] and math.isfinite(confetti):
        nears.append(G.near("confetti", confetti, caps["confetti"]))
    res.append(R("R12 budget", live <= caps["live"] and not probs, f"{live:.0f} live, {confetti:.0f} confetti",
                 f"<= {caps['live']} live, <= {caps['confetti']} confetti", "; ".join(probs), nears))

    # R13 photosafety: flashes (incl. PointLight flashes and dims that snap on) and ray layers
    res.append(r13_check(layers, counted, caps))

    # R10 dim: a screen dim is left out of the sim's keep-outs and of the capture pair, so its own
    # opacity over the HUD is capped here (sRGB blending: 0.5 keeps HUD text at 4.5:1)
    dims = [L for L in layers if L.get("type") == "dim"]
    if dims:
        op = max(layer_peak_opacity(L) for L in dims)
        res.append(R("R10 dim", op <= G.DIM_OPACITY_MAX + 1e-9, f"dim peak opacity {op:.2f}",
                     f"<= {G.DIM_OPACITY_MAX} over the HUD", near=[G.near("dim opacity", op, G.DIM_OPACITY_MAX)]))
        res.append(dim_colour_check(dims))

    # R23 lint: fixed spawn slots are thrown, not stamped (no mirror-symmetric SpawnAngles)
    res.append(spawn_angles_check(layers))

    # R15 world blend
    probs, nears = [], []
    if rc.get("scene") == "bright":
        for L in counted:
            if L.get("type", "particles") in ("particles", "trail"):
                e = float(L.get("LightEmission", 0))
                if e > G.BRIGHT_SCENE_E_MAX:
                    probs.append(f"{L['name']} LightEmission {e} in a bright scene")
                elif e > 0:
                    nears.append(G.near(f"{L['name']} LightEmission", e, G.BRIGHT_SCENE_E_MAX))
    res.append(R("R15 blend", not probs, rc.get("scene"), f"bright scene: LightEmission <= {G.BRIGHT_SCENE_E_MAX}",
                 "; ".join(probs), nears))

    # R22 spectators: another player's roll is dimmer (and smaller: R4 caps its radius)
    if rc.get("audience") == "spectator":
        ops = [layer_peak_opacity(L) for L in heroes if L.get("type") != "existing"]
        op = max(ops) if ops else 0.0
        res.append(R("R22 spectator", op <= G.SPECTATOR_OPACITY_MAX + 1e-9, f"hero peak opacity {op:.2f}",
                     f"<= {G.SPECTATOR_OPACITY_MAX}", near=[G.near("spectator opacity", op, G.SPECTATOR_OPACITY_MAX)]))
    else:
        res.append(R("R22 spectator", None, note="the local player's effect (audience spectator only)"))

    # R16 reduced motion
    rm = rc.get("reduced_motion")
    ok = rm in ("off", "static") or (cls == "ambient" and rm in ("keep", "off", "static"))
    res.append(R("R16 reduced motion", ok, rm, "off or static (ambient may keep)"))
    return {"file": str(path), "results": res, "fail": G.failed(res), "near": G.near_misses(res, path.stem),
            "blocked": rc.get("status") in RECIPE_STATUSES, "not_run": G.not_run(res)}


def baked_hues(info):
    """The hues a colour texture bakes in (manifest `hues`); None for a tint texture."""
    if not info or info.get("tint", True):
        return None
    return info.get("hues")


def dim_colour_check(dims):
    """R20 dim colour: a dim's Color is saturated (HLS S >= MUD_SAT_MIN) or ink (L <= MUD_INK_L);
    a grey or brown dim turns every pastel under it to mud."""
    probs = []
    for L in dims:
        for c in colours_of(L.get("Color")) or ["#000000"]:
            if not is_hex(c):
                probs.append(f"{L.get('name')}: Color {c!r} is not #RRGGBB")
                continue
            r, g, b = (int(c.lstrip("#")[i:i + 2], 16) / 255 for i in (0, 2, 4))
            h, lt, sat = colorsys.rgb_to_hls(r, g, b)
            if sat < G.MUD_SAT_MIN and lt > G.MUD_INK_L:
                probs.append(f"{L.get('name')}: {c} (HLS S {sat:.2f}, L {lt:.2f}) is a grey or brown dim")
    return R("R20 dim colour", not probs, ", ".join(str(L.get("Color")) for L in dims),
             f"HLS S >= {G.MUD_SAT_MIN} or L <= {G.MUD_INK_L}", "; ".join(probs))


def spawn_angles_check(layers):
    """R23 lint: a layer's SpawnAngles hold at most SPAWN_MIRROR_PAIRS_MAX mirror pairs (a and
    180 - a about the vertical, within SPAWN_MIRROR_DEG) and are never a fully mirrored set."""
    probs, vals = [], []
    for L in layers:
        angs = L.get("SpawnAngles")
        if not angs:
            continue
        pairs, sym = mirror_pairs(angs)
        vals.append(f"{L.get('name')} {pairs} mirror pair{'s' if pairs != 1 else ''}")
        if pairs > G.SPAWN_MIRROR_PAIRS_MAX or sym:
            probs.append(f"{L.get('name')}: SpawnAngles {angs} are mirror-symmetric ({pairs} pairs"
                         + (", the whole set" if sym else "") + "): place them off-balance")
    if not vals:
        return R("R23 angles", None, note="no SpawnAngles")
    return R("R23 angles", not probs, ", ".join(vals), f"<= {G.SPAWN_MIRROR_PAIRS_MAX} mirror pair per layer, "
             "never a mirrored set", "; ".join(probs))


def palette_check(layers, infos, palette):
    """R6 palette: every Color (and every colour texture's listed hues) is a pack palette token
    within PALETTE_DE_MAX."""
    if not palette:
        return R("R6 palette", None, note="the pack manifest has no `palette`")
    probs, worst = [], 0.0
    cols = set()
    for L in layers:
        cols.update(c for c in colours_of(L.get("Color")) if is_hex(c))
        inf = infos.get(L.get("_key", L.get("name"))) or {}
        cols.update(c for c in (inf.get("hues") or []) if is_hex(c))
    for c in sorted(cols):
        de = palette_de(c, palette)
        worst = max(worst, de)
        if de > G.PALETTE_DE_MAX + 1e-9:
            probs.append(f"{c} is dE {de:.1f} from the palette")
    return R("R6 palette", not probs, f"{len(cols)} colours, worst dE {worst:.1f}",
             f"every colour within dE {G.PALETTE_DE_MAX:g} of a palette token", "; ".join(probs),
             [G.near("palette dE", worst, G.PALETTE_DE_MAX)])


def r13_check(layers, counted, caps):
    probs, nears = [], []
    flashes = [L for L in layers if is_flash(L)]
    if len(flashes) > caps["flashes"]:
        probs.append(f"{len(flashes)} flashes ({', '.join(L['name'] for L in flashes)}) > {caps['flashes']}")
    if caps["flashes"]:
        nears.append(G.near("flashes", len(flashes), caps["flashes"]))
    dimmed = any(L.get("type") == "dim" for L in layers)
    for L in flashes:
        if L.get("type") == "dim":
            continue                      # a snapping dim is counted above; its fade is the fix
        if L.get("type") == "light":
            continue                      # a PointLight flash is measured on the capture
        if dimmed and not L.get("texture"):
            # a full-screen colour wash over a dim lifts every dimmed pixel into khaki or plum (R20
            # stage): a flash is a textured local burst behind the reward, or nothing
            probs.append(f"{L['name']} is a full-screen wash over a dim: use a colour-baked radial burst "
                         "texture drawn at its Size behind the reward, or drop the flash")
        op = layer_peak_opacity(L)
        if op > G.FLASH_OPACITY_MAX + 1e-9:
            probs.append(f"{L['name']} peak opacity {op:.2f}")
        nears.append(G.near(f"{L['name']} opacity", op, G.FLASH_OPACITY_MAX))
        life = rng_max(L.get("Lifetime"), 0)
        if life > G.FLASH_S_MAX + 1e-9:
            probs.append(f"{L['name']} lasts {life}s")
        nears.append(G.near(f"{L['name']} s", life, G.FLASH_S_MAX))
        for cc in colours_of(L.get("Color")) or ["#FFFFFF"]:
            h = cc.lstrip("#")
            r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
            if (r + g + b) and r / (r + g + b) >= G.FLASH_RED_MAX:
                probs.append(f"{L['name']} is a saturated red flash")
    rays = [L for L in counted if L.get("role") == "rays"]
    ray_elems = {group_of(L) for L in rays}
    if len(ray_elems) > caps["rays"]:
        probs.append(f"{len(ray_elems)} ray elements > {caps['rays']}")
    if caps["rays"]:
        nears.append(G.near("ray elements", len(ray_elems), caps["rays"]))
    hz = sum(float(L.get("bars", 0)) * abs(rng_max(L.get("RotSpeed"), 0)) / 360.0 for L in rays)
    if hz >= G.RAY_FLICKER_HZ_MAX:
        probs.append(f"ray flicker {hz:.2f} Hz")
    nears.append(G.near("ray Hz", hz, G.RAY_FLICKER_HZ_MAX))
    if any(not L.get("bars") for L in rays):
        probs.append("ray layer without `bars`")
    return R("R13 photosafe", not probs, f"{len(flashes)} flash, rays {hz:.2f} Hz",
             f"flash <= {caps['flashes']}, opacity <= {G.FLASH_OPACITY_MAX}, <= {G.FLASH_S_MAX}s; dim fade >= "
             f"{G.DIM_FADE_MIN_S}s; ray elements <= {caps['rays']}, < {G.RAY_FLICKER_HZ_MAX} Hz",
             "; ".join(probs), nears)


# ------------------------------------------------------------------------------------------
# Moment gates: every recipe that plays together, plus what already runs there
# ------------------------------------------------------------------------------------------
def load_moment(path):
    path = Path(path)
    m = load_json_object(path, "moment")
    if not isinstance(m.get("parts", []), list):
        raise ValueError(f"{path.name}: `parts` must be a list of {{recipe, at}}")
    parts = []
    for p in m.get("parts", []):
        if not isinstance(p, dict) or not p.get("recipe"):
            raise ValueError(f"{path.name}: every part needs a `recipe` path")
        rp = (path.parent / p["recipe"]).resolve()
        if not rp.is_file():
            raise ValueError(f"{path.name}: part recipe not found: {p['recipe']}")
        rc = load_json_object(rp, "recipe")
        parts.append({"path": rp, "rc": rc, "at": float(p.get("at", 0.0)), "demote": p.get("demote", {}),
                      "frame": p.get("frame") or rc.get("frame")})
    return m, parts


def check_moment(path, frames_arg=None):
    path = Path(path)
    m, parts = load_moment(path)
    cls = m.get("class")
    res = []
    if cls not in G.CLASSES:
        res.append(R("R0 class", False, cls, "/".join(G.CLASSES)))
        return {"file": str(path), "results": res, "fail": G.failed(res), "near": []}
    caps = G.CLASS_CAPS[cls]
    frames = find_frames(path, frames_arg)

    # every part passes its own lint; the moment class is the highest part class (no relabelling)
    probs, blocked = [], False
    for p in parts:
        chk = check_recipe(p["path"], frames=frames)
        blocked = blocked or bool(chk.get("blocked"))
        if chk["fail"]:
            probs.append(f"{p['path'].name} fails {','.join(chk['fail'])}")
    top = max((G.CLASSES.index(p["rc"].get("class", "ambient")) for p in parts), default=0)
    if G.CLASSES.index(cls) != top:
        probs.append(f"moment class {cls} but its highest part is {G.CLASSES[top]}")
    res.append(R("R0 parts", not probs, f"{len(parts)} recipes", "each recipe passes; class = highest part class",
                 "; ".join(probs)))

    # merge layers into moment elements (sizes in px on each part's frame)
    probs, missing = [], []
    layers = []
    for p in parts:
        fr = frames.get(p["frame"])
        ppu = frame_ppu(fr, p["rc"].get("units", "studs")) if fr else None
        if fr is None:
            missing.append(f"{p['path'].name}: frame {p['frame']!r}")
        names = {L.get("name") for L in p["rc"].get("layers", [])} | {group_of(L) for L in p["rc"].get("layers", [])}
        for k, new in p["demote"].items():
            if k not in names:
                probs.append(f"demote: {p['path'].name} has no layer or group {k}")
        for L in p["rc"].get("layers", []):
            L = dict(L)
            new = p["demote"].get(L.get("name")) or p["demote"].get(group_of(L))
            if new:
                old = L.get("rank")
                if RANK_ORDER.get(new, 99) >= RANK_ORDER.get(old, 0):
                    probs.append(f"{L.get('name')}: {old} -> {new} is not a demotion (only hero -> support -> accent)")
                L["rank"] = new
            L["_elem"] = f"{p['path'].stem}:{group_of(L)}"
            L["_ppu"] = ppu
            L["_rpath"] = p["path"]
            layers.append(L)
    kept, pre = [], []
    for e in m.get("existing", []):
        if e.get("status", "kept") not in EXISTING_STATUSES:
            probs.append(f"existing {e.get('name')!r}: status {e.get('status')!r} is not one of "
                         f"{'/'.join(EXISTING_STATUSES)}")
            continue
        if e.get("status", "kept") == "kept":
            L = dict(e, type="existing")
            L.setdefault("rank", "ambient")
            L["_elem"] = f"existing:{e['name']}"
            layers.append(L)
            kept.append(e["name"])
        else:
            pre.append(f"{e['name']} {e['status']}" + (f" ({e['note']})" if e.get("note") else ""))
    # every effect a frame lists as running there (`on_screen`) is accounted for in `existing`
    listed = {e.get("name") for e in m.get("existing", [])}
    for fname in dict.fromkeys([m.get("frame")] + [p["frame"] for p in parts]):
        fr = frames.get(fname)
        if fr is None:
            if fname == m.get("frame"):
                missing.append(f"moment frame {fname!r}")
            continue
        if "on_screen" not in fr:
            probs.append(f"frame {fname} has no `on_screen` list (write [] when no effect runs there)")
            continue
        for name in fr["on_screen"]:
            if name not in listed:
                probs.append(f"{name!r} runs on frame {fname} but `existing` does not list it "
                             "(kept, removed or replaced)")
    res.append(R("R0 moment", not probs, f"{len(layers)} layers, existing kept: {', '.join(kept) or 'none'}",
                 "demotions only; every part has a frame; every on_screen effect listed with status "
                 f"{'/'.join(EXISTING_STATUSES)}", "; ".join(probs)))
    res.append(R("R0 preconditions", None, "; ".join(pre) or "none",
                 note="the moment passes only with these existing effects removed/replaced" if pre else ""))
    res.append(R("R0 frames", not missing, "; ".join(missing) or "every frame resolves", "every frame in frames.json",
                 ("not in frames.json: add captures of those screens (step 1); R3 and the sim cannot run without "
                  "them (never borrow another frame)") if missing else "", not_run=bool(missing)))

    counted = [L for L in layers if L.get("rank") != "stage"]
    elements = [L for L in counted if L.get("type") not in ("flash", "light")]
    elems = sorted({L["_elem"] for L in elements})

    # R2 one hero across the whole moment
    heroes = sorted({L["_elem"] for L in layers if L.get("rank") == "hero"})
    if cls == "ambient":
        res.append(R("R2 focal", not heroes, f"{len(heroes)} hero", "ambient: 0 heroes"))
    else:
        res.append(R("R2 focal", len(heroes) == 1, f"{len(heroes)} hero ({', '.join(heroes)})", "exactly 1"))

    # R3 hierarchy in px on the frames (support <= 1/2, accent <= 1/16 of the hero mass)
    probs, nears = [], []
    fills, infos, palette = {}, {}, None
    for L in layers:
        tp = resolve_texture(L, L.get("_rpath", path)) if L.get("_rpath") else None
        if tp is not None and tp.exists():
            man = load_manifest(tp.parent / "manifest.json")
            palette = palette or load_palette(tp.parent / "manifest.json")
            info = check_file(tp, manifest=man)["info"]
            fills[id(L)] = info["fill"]
            L["_key"] = f"{L['_elem']}/{L.get('name')}"
            infos[L["_key"]] = info

    def mass_px(L):
        if L.get("_ppu") is None or L.get("type") == "existing":
            return None
        return layer_mass(L, fills.get(id(L), 1.0), L["_ppu"])

    emass = {}
    for L in counted:
        mp = mass_px(L)
        if mp is not None:
            emass[L["_elem"]] = emass.get(L["_elem"], 0.0) + mp
    hms = [emass[e] for e in heroes if emass.get(e)]
    if len(heroes) == 1 and hms:
        hm = max(hms)
        ranks = {}
        for L in counted:
            ranks.setdefault(L["_elem"], L.get("rank"))
        for el, mp in emass.items():
            for rank, ratio in (("support", G.SUPPORT_MASS_RATIO), ("accent", G.ACCENT_MASS_RATIO),
                                ("backdrop", G.BACKDROP_MASS_RATIO)):
                if ranks.get(el) == rank:
                    if mp > ratio * hm + 1e-9:
                        probs.append(f"{el} {rank} mass {mp:.0f} px^2 > {ratio:.3g} x hero {hm:.0f}")
                    nears.append(G.near(f"{el} mass/hero", mp / hm, ratio))
    res.append(R("R3 hierarchy", not probs, f"{len(counted)} layers", f"per element, px on the frames, x live "
                 f"count: support <= {G.SUPPORT_MASS_RATIO} x hero, accent <= 1/{round(1 / G.ACCENT_MASS_RATIO)}, "
                 f"backdrop <= {G.BACKDROP_MASS_RATIO} x hero", "; ".join(probs) or
                 ("a part's frame is missing (R0 frames)" if missing else ""), nears, not_run=bool(missing)))

    # R5 elements, R6 colours, R7 glows, R12 budget, R13 flashes/rays
    res.append(R("R5 elements", len(elems) <= caps["layers"], f"{len(elems)} ({', '.join(elems)})", caps["layers"],
                 near=[G.near("elements", len(elems), caps["layers"])]))
    fam, rainbow = colour_budget(counted, lambda L: L["_elem"], lambda L: baked_hues(infos.get(L.get("_key"))))
    res.append(R("R6 colour", fam <= G.HUE_FAMILIES_MAX and len(rainbow) <= G.RAINBOW_LAYERS_MAX,
                 f"{fam} hue families + {len(rainbow)} rainbow element",
                 f"<= {G.HUE_FAMILIES_MAX} families (+ white, ink), <= {G.RAINBOW_LAYERS_MAX} rainbow element"))
    res.append(palette_check(counted, infos, palette))
    glows = sorted({L["_elem"] for L in counted if L.get("role") == "glow"})
    additive = [L for L in counted if L.get("type", "particles") in ("particles", "trail", "existing")
                and float(L.get("LightEmission", 0)) >= G.ADDITIVE_E]
    res.append(R("R7 glow", len(glows) <= caps["glows"] and len(additive) <= G.ADDITIVE_LAYERS_MAX,
                 f"{len(glows)} glow ({', '.join(glows)}), {len(additive)} additive",
                 f"glows <= {caps['glows']}, additive layers <= {G.ADDITIVE_LAYERS_MAX}",
                 near=[G.near("glows", len(glows), caps["glows"])]))
    live = sum(layer_live(L) for L in counted)
    confetti = sum(confetti_pieces(L) for L in counted if L.get("role") == "confetti")
    probs = [f"confetti {confetti:.0f} pieces (EmitCount + Rate x EmitDuration) > {caps['confetti']}"]         if confetti > caps["confetti"] else []
    nears = [G.near("live", live, caps["live"])] + ([G.near("confetti", confetti, caps["confetti"])]
                                                    if caps["confetti"] and math.isfinite(confetti) else [])
    res.append(R("R12 budget", live <= caps["live"] and not probs, f"{live:.0f} live, {confetti:.0f} confetti",
                 f"<= {caps['live']} live, <= {caps['confetti']} confetti", "; ".join(probs), nears))
    res.append(r13_check(layers, counted, caps))
    # R24 ambient loops on this screen: ambient elements of the parts plus kept existing loops
    loops = sorted({L["_elem"] for L in counted if L.get("rank") == "ambient"})
    res.append(R("R24 ambient loops", len(loops) <= G.AMBIENT_LOOPS_MAX, f"{len(loops)} ({', '.join(loops) or 'none'})",
                 f"<= {G.AMBIENT_LOOPS_MAX} per screen", near=[G.near("ambient loops", len(loops), G.AMBIENT_LOOPS_MAX)]))
    return {"file": str(path), "results": res, "fail": G.failed(res), "near": G.near_misses(res, path.stem),
            "blocked": blocked, "not_run": G.not_run(res)}


# ------------------------------------------------------------------------------------------
# Ladder gate R4
# ------------------------------------------------------------------------------------------
def element_id(L, info=None):
    """R4 element identity: what the element is, not what it is called or which colour it has:
    a kept existing effect is `existing:NAME` (a card's UIShadow is not the reveal halo), a stage
    layer (dim, flash, light) is `stage:TYPE`, anything else is its role and its texture family
    (`glint:sparkle`; one word when they agree or one is missing: `confetti`, `ring`, `star`), so
    a recoloured texture of the same family (halo_legendary -> halo_mythic) is not new."""
    if L.get("type") == "existing":
        return f"existing:{L.get('name')}"
    if L.get("rank") == "stage" or L.get("type") in ("dim", "flash", "light"):
        return f"stage:{L.get('type', 'particles')}"
    fam = (info or {}).get("family") or (Path(L["texture"]).stem if L.get("texture") else None)
    role = L.get("role")
    if role and fam and role != fam:
        return f"{role}:{fam}"
    return role or fam or L.get("type", "particles")


def tier_info(path, frames_arg=None):
    """{elements, stages, radius (px or None), frames, missing frames, spectator, kinds} of a
    recipe or moment file. Kept existing entries of a moment are elements too. kinds: "ui" for
    parts with scene ui, "world" for the others."""
    path = Path(path)
    data = load_json_object(path, "recipe or moment")
    if "parts" in data:
        m, parts = load_moment(path)
        items = [(p["path"], p["rc"], p["frame"]) for p in parts]
        existing = [dict(e, type="existing") for e in m.get("existing", []) if e.get("status", "kept") == "kept"]
    else:
        items = [(path, data, data.get("frame"))]
        existing = []
    frames = find_frames(path, frames_arg)
    names, stages, radius, fnames, missing, spect, kinds = set(), set(), 0.0, set(), [], False, set()
    names.update(element_id(e) for e in existing)
    for rp, rc, fname in items:
        fr = frames.get(fname)
        fnames.add(fname)
        if fr is None:
            missing.append(f"{Path(rp).name}: frame {fname!r}")
        spect |= rc.get("audience") == "spectator"
        kinds.add("ui" if rc.get("scene") == "ui" else "world")
        ppu = frame_ppu(fr, rc.get("units", "studs")) if fr else None
        for L in rc.get("layers", []):
            eid = element_id(L)
            if eid.startswith("stage:"):
                stages.add(eid)
                continue
            info = None
            tp = resolve_texture(L, rp)
            if tp is not None and tp.exists():
                info = check_file(tp, manifest=load_manifest(tp.parent / "manifest.json"))["info"]
            names.add(element_id(L, info))
            if L.get("type") == "existing":
                continue
            span = info["span"] if info else 0.9
            if ppu:
                radius = max(radius, reach_units(L, span) * ppu)
    return {"elements": names, "stages": stages, "radius": radius or None, "frames": fnames, "missing": missing,
            "spectator": spect, "kinds": kinds}


def check_ladder(paths, frames_arg=None, common=None):
    """R4 over tiers, lowest first. Tier 0 is Common: the first file (it must play no counted
    element and no stage layer) or, with common="none", an implicit tier that plays nothing.
    At least LADDER_TIERS_MIN effect tiers follow it; each step adds at most LADDER_NEW_MAX
    elements and LADDER_NEW_STAGE_MAX stage layers and escalates: it adds an element or a stage
    layer, or grows the radius by more than LADDER_TOL (a recolour alone is not a step)."""
    tiers = [tier_info(p, frames_arg) for p in paths]
    names = [Path(p).name for p in paths]
    empty = {"elements": set(), "stages": set(), "radius": None, "frames": set(), "missing": [],
             "spectator": False, "kinds": set()}
    if common == "none":
        tiers = [empty] + tiers
        names = ["Common (none)"] + names
    res = []
    probs = []
    n_eff = len(tiers) - 1
    if n_eff < G.LADDER_TIERS_MIN:
        probs.append(f"{n_eff} effect tier(s) after Common: a ladder shows escalation over >= {G.LADDER_TIERS_MIN} "
                     "(pass --common none when Common plays nothing)")
    if tiers and (tiers[0]["elements"] or tiers[0]["stages"]):
        probs.append(f"tier 0 ({names[0]}) is not Common: it plays "
                     f"{sorted(tiers[0]['elements'] | tiers[0]['stages'])} "
                     "(pass --common none, or put the Common file first)")
    for t, n in zip(tiers, names):
        probs += [f"{n}: {x} not found (R4 needs every tier's frame)" for x in t["missing"]]
    kinds = set().union(*(t["kinds"] for t in tiers))
    if len(kinds) > 1:      # one ladder = one kind of part: the world bursts, or the UI (toast -> reveal)
        mixed = [n for t, n in zip(tiers, names) if len(t["kinds"]) > 1] or names[1:]
        probs.append(f"the tiers mix world and UI parts ({', '.join(mixed)}): ladder the world bursts and the UI "
                     "effects separately; a moment that sums one tier of each is judged by R2, R3, R5 and R14")
    eff_frames = set().union(*(t["frames"] for t in tiers[1:])) if n_eff else set()
    same_frame = len(eff_frames) == 1 and all(t["radius"] for t in tiers[1:])
    for i in range(1, len(tiers)):
        new = sorted(tiers[i]["elements"] - tiers[i - 1]["elements"])
        new_st = sorted(tiers[i]["stages"] - tiers[i - 1]["stages"])
        if len(new) > G.LADDER_NEW_MAX:
            probs.append(f"{names[i]} adds {len(new)} elements ({', '.join(new)})")
        if len(new_st) > G.LADDER_NEW_STAGE_MAX:
            probs.append(f"{names[i]} adds {len(new_st)} stage layers ({', '.join(new_st)})")
        comparable = same_frame and i > 1
        grows = comparable and tiers[i]["radius"] > tiers[i - 1]["radius"] * (1.0 + G.LADDER_TOL)
        if not new and not new_st and not grows:
            probs.append(f"{names[i]} does not escalate over {names[i - 1]}: no new element or stage layer"
                         + (f" and the radius grows <= {G.LADDER_TOL:.0%}" if comparable else "")
                         + " (a recolour is not a tier)")

    def show(t):
        st = sorted(t["stages"])
        return "{" + ", ".join(sorted(t["elements"])) + "}" + (" + " + ", ".join(st) if st else "")
    res.append(R("R4 elements", not probs, " -> ".join(show(t) for t in tiers),
                 f"Common first, >= {G.LADDER_TIERS_MIN} effect tiers; per step <= {G.LADDER_NEW_MAX} new element "
                 f"and <= {G.LADDER_NEW_STAGE_MAX} new stage layer, and every step adds one or grows the radius "
                 f"> {G.LADDER_TOL:.0%}", "; ".join(probs)))
    eff = [(t, n) for t, n in zip(tiers, names) if t["elements"]]
    frames_all = set().union(*(t["frames"] for t, _ in eff)) if eff else set()
    if not eff:
        res.append(R("R4 radius", False, "no tier with effects", "at least one"))
    elif any(t["missing"] for t, _ in eff):
        res.append(R("R4 radius", None, "a tier's frame is missing", "every tier's frame resolves",
                     "add the frame to frames.json (step 1)", not_run=True))
    elif len(frames_all) != 1 or any(t["radius"] is None for t, _ in eff):
        res.append(R("R4 radius", None, note=f"tiers use frames {sorted(map(str, frames_all))}: radius is compared "
                     "only when every tier shares one frame (UI tiers that change frames: elements only)"))
    elif len(eff) > len(G.LADDER_RATIOS):
        res.append(R("R4 radius", False, f"{len(eff)} tiers with effects", f"<= {len(G.LADDER_RATIOS)}"))
    else:
        r0 = eff[0][0]["radius"]
        probs, nears, vals, wants = [], [], [], []
        for i, (t, n) in enumerate(eff):
            ratio = t["radius"] / r0
            want = G.LADDER_RATIOS[i]
            if t["spectator"]:
                want = min(want, G.SPECTATOR_RADIUS_MAX)          # R22: other players' rolls stay smaller
            wants.append(f"{want:g}x" + (" (spectator cap)" if t["spectator"] and want < G.LADDER_RATIOS[i] else ""))
            vals.append(f"{ratio:.2f}x")
            if abs(ratio / want - 1.0) > G.LADDER_TOL + 1e-9:
                probs.append(f"{n} radius {ratio:.2f}x, want {want:g}x +-{G.LADDER_TOL:.0%}")
            nears.append(G.near(f"{Path(n).stem} radius deviation", abs(ratio / want - 1.0), G.LADDER_TOL))
        res.append(R("R4 radius", not probs, " -> ".join(vals) + f" (first effect tier reaches {r0:.0f}px)",
                     " / ".join(wants) + f" +-{G.LADDER_TOL:.0%}", "; ".join(probs), nears))
    return {"file": " -> ".join(names), "results": res, "fail": G.failed(res), "near": G.near_misses(res, "ladder"),
            "not_run": G.not_run(res)}


# ------------------------------------------------------------------------------------------
# Metrics gate: the sims are current and their squint answers recorded
# ------------------------------------------------------------------------------------------
def check_metrics(path, frames_arg=None):
    """One *_metrics.json written by `vfxpreview.py sim`: FAIL when a stored gate failed, R14 is
    'no', the inputs changed since the sim (source_sha over the recipe/moment files, their
    textures, the frame entries and image, seed, fps, duration, frame), or the sim ran with
    other than the locked settings (seed SIM_SEED, fps SIM_FPS, the full duration, its own
    frame; a --scratch run). PENDING when R14 is not recorded; BLOCKED when a part has status
    'not reviewed'."""
    import vfxpreview                    # imported here: vfxpreview imports this module
    path = Path(path)
    m = load_json_object(path, "metrics")
    res = []
    src = m.get("source") or {}
    try:
        cur = vfxpreview.current_sha(path, src, frames_arg)
        locked = vfxpreview.settings_problems_of(path, src, frames_arg)
        if src.get("scratch"):
            locked.insert(0, "a --scratch run")
        ok = cur == m.get("source_sha") and not locked
        note = []
        if cur != m.get("source_sha"):
            note.append("inputs changed since the sim: re-run `vfxpreview.py sim`, then look again")
        if locked:
            note.append("not the locked sim settings (" + "; ".join(locked) + "): re-run without flags")
        res.append(R("M1 current", ok, "source_sha matches, locked settings" if ok else
                     ("inputs changed" if cur != m.get("source_sha") else "unlocked settings"),
                     f"current inputs; seed {G.SIM_SEED}, fps {G.SIM_FPS}, full duration, own frame", "; ".join(note)))
    except (OSError, ValueError, KeyError, TypeError, SystemExit) as e:
        res.append(R("M1 current", False, f"cannot recompute: {e}", "the sim's inputs still exist"))
    bad = [r["gate"].split()[0] for r in m.get("results", []) if r.get("ok") is False]
    res.append(R("M2 sim gates", not bad, ", ".join(bad) or "no FAIL", "0 failures"))
    rec = m.get("r14")
    status = m.get("status")
    if status:
        res.append(R("M3 R14", None, f"blocked ({status})", "yes", m.get("status_note", "")))
    elif not rec:
        res.append(R("M3 R14", None, "not recorded (pending)", "yes",
                     f"look at {m.get('squint', 'NAME_squint.png')}, then `vfxpreview.py r14`"))
    else:
        res.append(R("M3 R14", rec.get("answer") == "yes", rec.get("answer"), "yes", rec.get("note", "")))
    out = {"file": str(path), "results": res, "fail": G.failed(res), "near": [],
           "pending": (not status and not rec), "blocked": bool(status)}
    return out


def iter_metrics(paths):
    for p in paths:
        p = Path(p)
        if p.is_dir():
            yield from sorted(p.glob("*_metrics.json"))
        else:
            yield p


# ------------------------------------------------------------------------------------------
# CLI
# ------------------------------------------------------------------------------------------
def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0],
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    t = sub.add_parser("textures", help="texture gates T0-T17 (+ the PX group on protex textures)")
    t.add_argument("paths", nargs="+")
    t.add_argument("--manifest")
    t.add_argument("--kind")
    t.add_argument("--layout")
    t.add_argument("--mode")
    t.add_argument("--tint", dest="tint", action=argparse.BooleanOptionalAction, default=None)
    t.add_argument("--axis")
    t.add_argument("--json", action="store_true")
    for name, hlp in (("recipe", "restraint gates R0-R16, R22 and T7/T10/T13 on recipe JSON files"),
                      ("moment", "moment gates R0-R13 and R24 on moment JSON files"),
                      ("ladder", "rarity ladder gate R4 over tier files, lowest tier first"),
                      ("metrics", "sim metrics files (or folders of them): current, R14 yes, no FAIL")):
        r = sub.add_parser(name, help=hlp)
        r.add_argument("paths", nargs="+")
        r.add_argument("--frames")
        r.add_argument("--json", action="store_true")
        if name == "recipe":
            r.add_argument("--textures")
        if name == "ladder":
            r.add_argument("--common", choices=("none",),
                           help="Common plays no effect (tier 0 is implicit and empty)")
    a = ap.parse_args(argv)
    missing = [p for p in a.paths if not Path(p).exists()]
    if missing:
        ap.error(f"{a.cmd}: not found: {', '.join(missing)}")
    if getattr(a, "frames", None) and not Path(a.frames).is_file():
        ap.error(f"--frames: not found: {a.frames}")
    try:
        return _run(a)
    except (OSError, ValueError, KeyError, TypeError, IndexError, AttributeError) as e:
        # one line, exit 2 (JSONDecodeError is a ValueError; a wrong JSON shape is a Key/Type/
        # Index/AttributeError)
        ap.error(f"{a.cmd}: {type(e).__name__}: {str(e).splitlines()[0] if str(e) else ''}")


def _run(a):
    out, nfail, npend = [], 0, 0
    if a.cmd == "textures":
        ov = {"kind": a.kind, "layout": a.layout, "mode": a.mode, "tint": a.tint, "axis": a.axis}
        for p in a.paths:                 # T0: a generated pack's manifest is current with its spec
            if Path(p).is_dir():
                t0 = manifest_current(p)
                if t0 is not None:
                    chk = {"file": str(Path(p) / "manifest.json"), "results": [t0], "fail": G.failed([t0]),
                           "near": []}
                    out.append(chk)
                    nfail += bool(chk["fail"])
                    if not a.json:
                        print(G.format_results("manifest.json", [t0], "manifest"))
        for f, man in iter_pngs(a.paths):
            chk = check_file(f, ov, load_manifest(a.manifest or man))
            out.append(chk)
            nfail += bool(chk["fail"])
            if not a.json:
                m = chk["meta"]
                print(G.format_results(f"{Path(f).name} [{m['kind']} {m['layout']} {m['mode']} "
                                       f"tint={m['tint']}]", chk["results"], Path(f).stem))
    elif a.cmd == "ladder":
        chk = check_ladder(a.paths, a.frames, a.common)
        out.append(chk)
        nfail += bool(chk["fail"])
        npend += bool(chk.get("not_run")) and not chk["fail"]
        if not a.json:
            tag = " [NOT RUN: " + ", ".join(chk["not_run"]) + "]" if chk.get("not_run") else ""
            print(G.format_results(chk["file"] + tag, chk["results"], "ladder"))
    elif a.cmd == "metrics":
        for f in iter_metrics(a.paths):
            chk = check_metrics(f, a.frames)
            out.append(chk)
            nfail += bool(chk["fail"])
            npend += (chk["pending"] or chk["blocked"]) and not chk["fail"]
            if not a.json:
                tag = " [BLOCKED]" if chk["blocked"] else (" [PENDING]" if chk["pending"] else "")
                print(G.format_results(Path(f).name + tag, chk["results"], Path(f).stem))
    else:
        for f in a.paths:
            chk = check_recipe(f, a.textures, a.frames) if a.cmd == "recipe" else check_moment(f, a.frames)
            out.append(chk)
            nfail += bool(chk["fail"])
            npend += (bool(chk.get("blocked")) or bool(chk.get("not_run"))) and not chk["fail"]
            if not a.json:
                tag = (" [BLOCKED]" if chk.get("blocked") else "") + \
                    (" [NOT RUN: " + ", ".join(chk["not_run"]) + "]" if chk.get("not_run") else "")
                print(G.format_results(Path(f).name + tag, chk["results"], Path(f).stem))
    if not out:
        print("nothing checked: no PNG or JSON found", file=sys.stderr)
        return 1
    if a.json:
        print(json.dumps(out, indent=2, default=str))
    else:
        nn = sum(len(c.get("near") or []) for c in out)
        extra = (f", {npend} pending or blocked" if a.cmd == "metrics" else
                 f", {npend} blocked or not run" if a.cmd in ("recipe", "moment", "ladder") else "")
        print(f"\n{len(out)} checked, {nfail} with failures{extra}, {nn} near-misses")
    if nfail:
        return 1
    return 3 if npend else 0


if __name__ == "__main__":
    sys.exit(main())
