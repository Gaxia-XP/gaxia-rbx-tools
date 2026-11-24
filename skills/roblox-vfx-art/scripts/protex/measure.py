"""protex.measure: the texture gates of PLAYBOOK section 1.A, measured on a texture's own alpha.

Port of refstudy/_playbook/texlint.py (calibrated 2026-09-28 on the 76 library atlases). The gate ids, thresholds
and metric definitions are unchanged; the port adds no library data except the calibration set's unit NAMES.

REQUIRED STEP: every texture runs through this before it enters a recipe. A FAIL row blocks it. A CHECK row names a
recipe-side check that this file cannot settle (the Size-curve pin of a decay sheet, T6 without a Lifetime).

Usage
  python measure.py png   <sheet.png> [--grid N] [--life MIN MAX] [--timescale TS] [--kind KIND] [--tint #RRGGBB]
                          [--cells peak|all] [--axis h|v] [--size STUDS] [--twin SIZESCALE] [--json]
      Our own texture: straight alpha from the PNG, value = RGB luminance. A PNG whose alpha is all 255 is read as an
      additive sheet on black (alpha = luminance / peak luminance). Every option left out is read from what the
      texture SHIPS AT (shipped()): the PNG's vfx:measure / vfx:settings / vfx:layout / vfx:lint / vfx:axis chunks
      (protex.core.save writes them), else the sidecar <name>.json (meta.measure, meta.settings), else grid 1, kind
      crisp, no Lifetime. So T6 is judged at the shipped Lifetime or FlipbookFramerate, not at a default.
  python measure.py atlas <close_atlas.png> --grid N [...]
      A booth capture: the flipbook on an unlit card over the dark plate (the card is the rectangle with blue < 34).
      There is no alpha there: a = (luminance - card black) / sheet peak, so alpha and value are one number.
  python measure.py calibrate --units <units76.json> --booth <booth dir> --out <dir>
      Re-runs atlas mode on the calibration atlases and writes measure_calib.txt / .json into --out.
From Python: lint(src, grid, ...) with src a path or an HxWx4 array; lint_file(path, **overrides) with the shipped
settings; report(res); require_pass(src, grid, ...); stroke_stats(alpha) (T3).
The CLI exits 1 when any row FAILs.

KIND picks which gates apply (combine with commas, e.g. haloed,variant):
  crisp   (default) glint, spark, streak, ring, sticker, toon puff: every gate
  haloed  a crisp core inside a soft halo: T1 on the core only (a' = (a - 0.5) / 0.5) and the halo extent is checked
  ink     dark-filled shapes: atlas mode cannot see them on the dark card, so T1/T2 are N/A there (use png mode)
  soft    glow, haze, halo cards: T1 and T2 are N/A
  loop    T5 uses the loop rule: coverage CV <= 0.2 and motion (consecutive IoU <= 0.90, T5.loopMotion)
  variant a set of poses picked by FlipbookStartRandom: T5 is N/A (cells='all' judges T1/T2 on every pose)
  strip   a beam or trail strip that tiles along its length (axis h: along image X = U; v: along Y): margin is judged
          across the strip only, T7 drops the clip test (the length has no border) and T8.seam checks the tiling
  stroke  a stroke shape (ring, swirl, slash, lightning, wisp): adds T3.taper, P90 stroke width >= 2 x the median

ink (png mode, g2r2 2026-10-02): the dark share of the solid shape (luma <= 0.35 among alpha >= 0.5) is <= 0.45 on every
used frame >= 0.1 of the peak area: the dark part is an edge, never the body. N/A for kinds soft, ink and strip.
rimPx (png mode, lead decision 2026-09-29): the dark edge at the Size the texture declares (--size, a measure `size`,
the sidecar's drawnFor.Size / edge studs / twin Size, else the gen call's studs / size_studs / float size or the
generator's default), drawn 2 x Size wide at 22.4 px per stud (gameplay) and 11.4 (phone_small). The edge is the
X_outline.png / X_rim.png file beside X.png (its band beside the lit shape), else the baked dark band (luma <= 0.35
joined to the outline, on >= half of it), else the outline the sidecar declares (grow_px, grow_units, outline_px).
FAIL under 1 px at gameplay unless a 1.2-1.35x outline twin is declared (sidecar twin block, measure `twin`, --twin);
N/A without a declared Size, for kind soft and strips; CHECK when no edge is found at all. Width = 2 x mean(EDT - 0.5)
over the band; a variant sheet counts its thinnest pose.

Metric definitions (per cell; the peak cell is the cell with the largest coverage)
  cov        share of the cell with a >= 0.1
  solidCore  n(a >= 0.8) / n(a >= 0.5): the solid share of the core; the halo (a < 0.5) is excluded
  haloShare  n(0.1 <= a < 0.5) / n(a >= 0.1): how much of the visible area is halo or ramp
  edgeRise   median 10->90 % rise width at the core edge: 0.8 / |grad a| on pixels with 0.3 <= a <= 0.7 that touch
             a >= 0.7 within 2 px; in px (edgeRisePx) and as % of the cell span (edgeRisePct)
  haloExt    90th percentile distance of halo pixels (0.1 <= a < 0.5) from the core, % of the cell span
  bandTop    share of core pixels within +-0.06 of the modal value (the dominant flat band); band3 = three bands
  nearWhite  png mode: share of the peak cell's visible pixels (a >= 0.5) with all RGB > 235, after --tint
  area[i]    cov per frame / peak cov; first80 = first frame >= 0.8; gone10 = first frame after the peak < 0.1
  f0Area     area of frame 0 / peak area
  keep30     p90 of a on the covered pixels of the first post-peak frame with area <= 0.3 x peak, over the same at the
             peak (a shape that erodes keeps ~1.0; a shape that dims falls to its fade level)
  decaySpan  (gone10 - peakFrame) / (lastUsed + 1): the share of the used frames spent eroding
  iouMed     median IoU (a >= 0.3 masks) of consecutive used frames
  extent     largest |x|,|y| of covered pixels (a >= 0.1) from the cell centre over the used frames, as a fraction of
             the half-cell (0.92 = a 4 % empty border)
  edgeFrames area of the sheet's first and last frame / peak (U2.3(b): <= 0.02 counts as an empty edge frame)
  loopMotion a loop's median consecutive IoU (a >= 0.3): <= 0.90 or it barely moves (library loops 0.27-0.84 [A])
  strokes    stroke widths on the skeleton of the peak cell (kind stroke): P10 / median / P90 px, ratio P90/median

Limits: T2 under-reads anti-aliased thin shapes at small cells (a 3-4 px ink band at 128 px per cell reads as extra
bands); measure hero sheets at >= 256 px per cell.

Atlas-mode numbers are at about 85 px per 4x4 cell (42 px per 8x8 cell), where a perfectly hard edge already measures
1.3-2.2 px. Nothing here talks to Studio. Reference only: never ship, trace or copy library textures or ids.
"""
import sys

sys.dont_write_bytecode = True       # the skill folder syncs over Google Drive: no __pycache__

import argparse  # noqa: E402
import json  # noqa: E402
import os  # noqa: E402
from pathlib import Path  # noqa: E402

_SCRIPTS = Path(__file__).resolve().parents[1]
if str(_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS))
import gates as _gates  # noqa: E402

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402
from scipy import ndimage  # noqa: E402

# ---- Thresholds (PLAYBOOK 1.A; calibrated 2026-09-28 on the 76 atlases, refstudy/_playbook/texlint_calib.txt) ----
# The ratios (solidCore, bands, T5) carry over to png mode unchanged; the png edge limit (2 % of the span, 5 px at
# 256) is a [Choice] until textures are captured at >= 256 px per cell.
GATES = _gates.PX_GATES            # the numbers live in scripts/gates.py (PX_GATES), which vfxcheck reads too

# Where each gate row comes from (PLAYBOOK section 1.A; tags as in PLAYBOOK 0.2).
RULES = {
    "T1.edgeRise": "PLAYBOOK T1 (atlas [A]; png 2 % [Choice])",
    "T1.solidCore": "PLAYBOOK T1 [A]",
    "T1.haloExtent": "PLAYBOOK T1 [A]",
    "T2.bandTop": "PLAYBOOK T2 [A]",
    "T2.band3": "PLAYBOOK T2 [A]",
    "T2.nearWhite": "PLAYBOOK T2 and 0.5 (near-white = all RGB > 235)",
    "T5.loopCV": "PLAYBOOK T5 [A]",
    "T5.peakEarly": "PLAYBOOK T5 [A]",
    "T5.frame0": "PLAYBOOK T5 types and TM1 pin",
    "T5.erodeNotFade": "PLAYBOOK T5 [A]",
    "T5.decaySpan": "PLAYBOOK T5 [A]",
    "T5.iou": "PLAYBOOK T5 [A]",
    "T5.lastSmall": "PLAYBOOK T5 [A]",
    "T5.loopMotion": "PLAYBOOK T5 [A]: every library loop's consecutive IoU is 0.27-0.84; the T5 ceiling 0.90 [Choice]",
    "T3.taper": "PLAYBOOK T3 [L] (stroke shapes: P90 >= 2 x median)",
    "T8.seam": "vfxcheck T8 (a strip tiles without a seam)",
    "T5": "PLAYBOOK T5 and 1.8",
    "T6.fps": "PLAYBOOK T6 (60 cap [Choice])",
    "T7.proxy": "PLAYBOOK T7 and the 1.8 proxy",
    "margin": "PLAYBOOK T6 cell margin [Choice]",
    "rimPx": "PLAYBOOK 0.3 / 0.6 (rim >= 2 / (44.8 x Size); below Size 1.0 a 1.2-1.35x twin); lead decision 2026-09-29: "
             "FAIL under 1 px at gameplay without a twin",
    "ink": "g2r2 look judges [Choice]: the dark part is an edge, never the body (the rejected v1 sparkle and confetti "
           "hold 0.60-0.74 ink; the stickers they kept 0.20-0.38)",
}

KINDS = ("crisp", "haloed", "ink", "soft", "loop", "variant", "strip", "stroke")

# Booth atlas geometry (booth driver2.luau): the card is the dark rectangle (blue < 34) inside a brighter backdrop,
# with a 0.08-stud border on a 4.16-stud card that is trimmed before the cells are cut.
ATLAS_CARD_BLUE_MAX = 34
ATLAS_INSET = 0.08 / 4.16


class TextureGateError(Exception):
    """Raised by require_pass() when a texture FAILs a gate; .result holds the lint result."""

    def __init__(self, result):
        self.result = result
        super().__init__(report(result))


def lum(a):
    return 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]


def _kinds(kind):
    ks = set(k.strip() for k in str(kind).split(",") if k.strip())
    bad = ks - set(KINDS)
    if bad:
        raise ValueError("unknown kind %s; use %s" % (", ".join(sorted(bad)), ", ".join(KINDS)))
    return ks or {"crisp"}


def frame_bounds(im):
    """Booth atlas: the card is the dark rectangle (blue < ATLAS_CARD_BLUE_MAX) inside the brighter backdrop."""
    h, w, _ = im.shape
    dark = im[:, :, 2] < ATLAS_CARD_BLUE_MAX
    lefts, rights, tops, bots = [], [], [], []
    for y in range(h // 4, 3 * h // 4, 3):
        xs = np.where(dark[y])[0]
        if len(xs):
            lefts.append(xs[0]); rights.append(xs[-1])
    for x in range(w // 4, 3 * w // 4, 3):
        ys = np.where(dark[:, x])[0]
        if len(ys):
            tops.append(ys[0]); bots.append(ys[-1])
    if not lefts or not tops:
        raise ValueError("atlas mode: no dark card (blue < %d) found; is this a booth close_atlas capture?" % ATLAS_CARD_BLUE_MAX)
    return int(np.median(lefts)), int(np.median(tops)), int(np.median(rights)), int(np.median(bots))


def _rgba(src):
    """A path or an HxWx4 / HxWx3 array (uint8 0-255 or float 0-1) -> float32 RGBA in 0..1."""
    if isinstance(src, np.ndarray):
        x = src.astype(np.float32)
        if src.dtype == np.uint8 or x.max() > 1.0:
            x = x / 255.0
        if x.ndim != 3 or x.shape[2] not in (3, 4):
            raise ValueError("array input must be HxWx3 or HxWx4")
        if x.shape[2] == 3:
            x = np.concatenate([x, np.ones(x.shape[:2] + (1,), np.float32)], 2)
        return x
    return np.asarray(Image.open(src).convert("RGBA")).astype(np.float32) / 255.0


def load_png(src):
    """Return (alpha, value, rgb) float arrays in 0..1 for the whole sheet."""
    rgba = _rgba(src)
    a = rgba[..., 3]
    rgb = rgba[..., :3]
    v = lum(rgb)
    if a.min() > 0.99:  # no alpha: additive sheet on black
        a = v / max(float(v.max()), 1e-6)
    return a, v, rgb


def load_atlas(src):
    """Return (alpha, value) for a booth atlas capture (alpha and value are the same number there)."""
    im = np.asarray(Image.open(src).convert("RGB")).astype(np.float32) if not isinstance(src, np.ndarray) else src.astype(np.float32)
    x0, y0, x1, y1 = frame_bounds(im.astype(int))
    ins = (x1 - x0 + 1) * ATLAS_INSET
    card = im[int(round(y0 + ins)):int(round(y1 - ins)), int(round(x0 + ins)):int(round(x1 - ins))]
    L = lum(card)
    sig = np.clip(L - np.percentile(L, 5), 0, None)
    a = np.clip(sig / max(np.percentile(sig, 99.7), 1e-6), 0, 1)
    return a, a


def cells(arr, n):
    """Cut an N x N sheet into cells, row-major, trimming 1 px on each side of every cell."""
    s = arr.shape[0] / n
    sw = arr.shape[1] / n                        # a non-square image (a strip) is cut by its own width
    out = []
    for r in range(n):
        for k in range(n):
            out.append(arr[int(r * s) + 1:int((r + 1) * s) - 1, int(k * sw) + 1:int((k + 1) * sw) - 1])
    hs, ws = {c.shape[0] for c in out}, {c.shape[1] for c in out}
    if len(hs) > 1 or len(ws) > 1:       # a side that is not a multiple of n: crop every cell to one size
        h, w = min(hs), min(ws)
        out = [c[:h, :w] for c in out]
    return out, s


def bands(vals):
    """Greedy flat-band shares: modal value +-0.06, removed, repeated three times."""
    v = vals.copy()
    n0 = max(len(v), 1)
    shares = []
    for _ in range(3):
        if len(v) == 0:
            shares.append(0.0)
            continue
        hist, edges = np.histogram(v, bins=50, range=(0, 1))
        i = int(np.argmax(hist))
        sel = np.abs(v - (edges[i] + edges[i + 1]) / 2) <= 0.06
        shares.append(float(sel.sum() / n0))
        v = v[~sel]
    return shares


def cell_metrics(a, v, span, haloed=False):
    m = {}
    full = a
    if haloed:
        a = np.clip((a - 0.5) / 0.5, 0, 1)
    vis = full >= 0.1
    m["cov"] = float(vis.mean())
    core = a >= 0.5
    if core.sum() < 6:
        m.update(solidCore=0.0, haloShare=1.0 if vis.any() else 0.0, edgeRisePx=None, edgeRisePct=None, haloExtPct=None,
                 bandTop=0.0, band3=0.0, p90A=float(np.percentile(full[vis], 90)) if vis.any() else 0.0)
        return m
    m["solidCore"] = float((a >= 0.8).sum() / core.sum())
    m["haloShare"] = float(((full >= 0.1) & (full < 0.5)).sum() / max(vis.sum(), 1))
    gy, gx = np.gradient(a)
    g = np.hypot(gx, gy)
    near = ndimage.binary_dilation(a >= 0.7, iterations=2)
    edge = (a >= 0.3) & (a <= 0.7) & near & (g > 1e-3)
    if edge.sum() >= 4:
        rise = np.clip(0.8 / g[edge], 0, span)
        m["edgeRisePx"] = float(np.median(rise))
        m["edgeRisePct"] = float(np.median(rise) / span * 100)
    else:
        m["edgeRisePx"] = m["edgeRisePct"] = None
    halo = (full >= 0.1) & (full < 0.5)
    if halo.sum() >= 4:
        d = ndimage.distance_transform_edt(full < 0.5)
        m["haloExtPct"] = float(np.percentile(d[halo], 90) / span * 100)
    else:
        m["haloExtPct"] = 0.0
    b = bands(v[core] if not haloed else v[full >= 0.75])
    m["bandTop"], m["band3"] = b[0], b[0] + b[1] + b[2]
    m["p90A"] = float(np.percentile(full[vis], 90))
    return m


# ---- PX.rimPx: the dark edge at the Size the texture declares (lead decision 2026-09-29; gates.PX_GATES["rimPx"]) ----
# Screen px of a texture px = 2 x Size x pps / cell px (a particle is drawn 2 x Size wide, PLAYBOOK 0.3 / U0.1).
SIBLING_PARTS = ("_outline", "_rim")        # X_outline.png / X_rim.png beside X.png carry X's dark edge


def _band_width(band, solid):
    """Mean width in px of a band that runs inside the outline of `solid`: 2 x mean(EDT(solid) - 0.5) over the band
    (a band w px wide has EDT 1..w on its pixels, so the mean of EDT - 0.5 is w / 2)."""
    if not band.any():
        return 0.0
    d = ndimage.distance_transform_edt(solid)
    return round(2.0 * float(np.mean(d[band] - 0.5)), 2)


def baked_band(a, v):
    """The baked dark edge of one cell: (width px, share of the outline pixels it covers) or None for an empty cell.
    Dark = Rec.601 luma <= darkLuma inside the solid shape (alpha >= solidAlpha), kept where it joins the outline."""
    G = GATES["rimPx"]
    solid = a >= G["solidAlpha"]
    if solid.sum() < 6:
        return None
    outline = solid & ~ndimage.binary_erosion(solid)
    dark = solid & (v <= G["darkLuma"])
    lab, _ = ndimage.label(dark)
    keep = np.unique(lab[outline & dark])
    band = np.isin(lab, keep[keep > 0])
    return _band_width(band, solid), round(float((outline & dark).sum() / max(outline.sum(), 1)), 3)


def part_band(a_part, a_lit):
    """The width in px of a separate edge file's band beside the lit cell: an outline file's ring outside the lit
    silhouette (part minus lit), or a rim file's ring inside it (the part itself), measured from the outside of the
    two together (a hole in the lit shape that the edge file fills is not edge). None when the cell is empty."""
    G = GATES["rimPx"]
    part, lit = a_part >= G["solidAlpha"], a_lit >= G["solidAlpha"]
    if part.sum() < 6:
        return None
    outline_file = (part & lit).sum() >= 0.9 * max(lit.sum(), 1)      # it covers the lit shape: an outline file
    band = part & ~ndimage.binary_fill_holes(lit) if outline_file else part
    return _band_width(band, part | lit)


def sibling(path):
    """(the edge file's path, the lit file's path) for X.png beside X_outline.png / X_rim.png (either one given),
    or None. The edge file is looked up next to the file itself."""
    p = Path(path)
    for suf in SIBLING_PARTS:
        if p.stem.endswith(suf):
            lit = p.with_name(p.stem[:-len(suf)] + p.suffix)
            return (p, lit) if lit.is_file() else None
    for suf in SIBLING_PARTS:
        q = p.with_name(p.stem + suf + p.suffix)
        if q.is_file():
            return q, p
    return None


def _studs(x):
    """A positive Size in studs from a number, a [lo, hi] pair or a NumberSequence [[t, v(, env)], ...] (its peak)."""
    if isinstance(x, bool):
        return None
    if isinstance(x, (int, float)):
        return float(x) if x > 0 else None
    if isinstance(x, dict):
        return _studs(x.get("gameplay") if "gameplay" in x else x.get("peak"))
    if isinstance(x, (list, tuple)) and x:
        if all(isinstance(k, (list, tuple)) and len(k) >= 2 for k in x):
            vals = [float(k[1]) for k in x if isinstance(k[1], (int, float)) and not isinstance(k[1], bool)]
        else:
            vals = [float(k) for k in x if isinstance(k, (int, float)) and not isinstance(k, bool)]
        return max(vals) if vals and max(vals) > 0 else None
    return None


def _edge_blocks(meta):
    """The dark-edge blocks a sidecar meta declares, as (where, block): meta.twin / .outline / .edge / .dark_edge and
    the twin / outline blocks inside edge and dark_edge."""
    out = []
    for k in ("twin", "outline", "edge", "dark_edge"):
        b = meta.get(k)
        if isinstance(b, dict):
            out.append((k, b))
            if k in ("edge", "dark_edge"):
                out += [(f"{k}.{j}", b[j]) for j in ("twin", "outline") if isinstance(b.get(j), dict)]
    return out


def declared_twin(meta, measure=None):
    """The outline twin the texture declares at twinScale x (1.2-1.35, L3): (SizeScale, where) or None. A manifest or
    vfx:measure `twin` (a SizeScale) counts; an outline FILE at SizeScale 1.0 is not a twin."""
    lo, hi = GATES["rimPx"]["twinScale"]
    t = (measure or {}).get("twin")
    if _studs(t) and lo <= float(t) <= hi:
        return float(t), "measure twin"
    for where, b in _edge_blocks(meta or {}):
        s = b.get("SizeScale")
        if isinstance(s, (int, float)) and lo <= s <= hi and "file" not in str(b.get("kind", "")):
            return float(s), f"meta.{where}"
    return None


def declared_grow(meta, cell_px):
    """The outline width (texture px) the sidecar declares for this file's outline file: grow_px, grow_units (x cell / 2,
    the protex Canvas unit) or outline_px. (px, where) or None."""
    blocks = [("meta", meta or {})] + _edge_blocks(meta or {})
    for where, b in blocks:
        for k in ("grow_px", "outline_px"):
            if _studs(b.get(k)):
                return float(b[k]), f"{where}.{k}"
        if _studs(b.get("grow_units")):
            return float(b["grow_units"]) * cell_px / 2.0, f"{where}.grow_units"
    return None


def _gen_size(gen):
    """The Size a protex gen call draws for: args studs / size_studs / a float size (sticker), else the generator's
    defaults. (studs, where) or None."""
    if not isinstance(gen, dict) or not str(gen.get("gen", "")):
        return None
    args = gen.get("args") or {}
    try:
        from protex import core as _core
        g = _core.get(str(gen["gen"]))
    except Exception:  # noqa: BLE001 (an unknown or unloadable generator: only its explicit studs count)
        g = None
    if g is None:
        for k in ("studs", "size_studs"):
            if _studs(args.get(k)):
                return float(args[k]), f"gen args.{k}"
        return None
    for k in ("studs", "size_studs", "size"):          # a float parameter is studs; an int `size` is px
        d = getattr(g.params.get(k), "default", None)
        if isinstance(d, float) and d > 0:
            if _studs(args.get(k)):
                return float(args[k]), f"gen args.{k}"
            return float(d), f"{g.key} default {k}"
    return None


def declared_size(meta, measure=None, gen=None):
    """The Size (studs) a texture declares and where: a `size` in the measure call (manifest or vfx:measure), then the
    sidecar meta (drawnFor.Size, dark_edge.studs, edge.studs, size, a twin block's Size / SizeScale, settings.Size),
    then the gen call (args studs / size_studs / a float size, else the generator's defaults). (studs, where) or None."""
    s = _studs((measure or {}).get("size"))
    if s:
        return s, "measure size"
    meta = meta or {}
    for where, x in (("drawnFor.Size", (meta.get("drawnFor") or {}).get("Size")),
                     ("dark_edge.studs", (meta.get("dark_edge") or {}).get("studs")),
                     ("edge.studs", (meta.get("edge") or {}).get("studs") if isinstance(meta.get("edge"), dict) else None),
                     ("size", meta.get("size"))):
        if _studs(x):
            return _studs(x), "meta." + where
    tw = meta.get("twin")
    if isinstance(tw, dict) and _studs(tw.get("Size")):
        k = tw.get("SizeScale") if isinstance(tw.get("SizeScale"), (int, float)) and tw.get("SizeScale") > 0 else 1.0
        return round(_studs(tw["Size"]) / k, 4), "meta.twin.Size / SizeScale"
    st = meta.get("settings")
    if isinstance(st, dict) and _studs(st.get("Size")):
        return _studs(st["Size"]), "meta.settings.Size"
    return _gen_size(gen)


def rim_row(r):
    """The PX.rimPx row from lint()'s res['rim'] (see rim_measure)."""
    G = GATES["rimPx"]
    rim = r.get("rim") or {}
    lim = "gameplay >= %s px (target %s: PLAYBOOK 0.3 rim >= 2 / (44.8 x Size)) or a %s-%sx outline twin" % (
        G["minPx"], G["targetPx"], G["twinScale"][0], G["twinScale"][1])
    if rim.get("na"):
        return _row("N/A", None, rim["na"], "rimPx")
    if rim.get("check"):
        return _row("CHECK", None, rim["check"], "rimPx")
    gp, ph = rim.get("gameplay"), rim.get("phone")
    val = [gp, ph]
    where = "%s at Size %g (%s)" % (rim.get("how"), rim["size"], rim.get("sizeFrom"))
    if gp is not None and gp >= G["minPx"]:
        return dict(_row("PASS", val, lim + "; " + where, "rimPx", "px gameplay / phone_small"))
    if rim.get("twin"):
        s, tw_where = rim["twin"]
        d = 2.0 * rim["size"]
        tw = [round((s - 1) / 2 * d * G["pps"], 2), round((s - 1) / 2 * d * G["ppsPhone"], 2)]
        return _row("PASS", tw, lim + "; the %sx twin (%s) carries the edge: the rim alone is %s px (%s)" % (
            s, tw_where, _fmt(gp), where), "rimPx", "px twin edge gameplay / phone_small")
    return _row("FAIL", val, lim + "; " + where + "; no outline twin declared", "rimPx", "px gameplay / phone_small")


def rim_measure(src, a, v, grid, idx, span, kinds, size=None, twin=None, grow=None, part=None):
    """res['rim'] for lint(): the edge width in texture px on the cells `idx` (the peak cell, or every used cell of a
    variant sheet: the thinnest counts), turned into screen px at the declared Size. Order: the X_outline / X_rim file
    beside a path (the band beside the lit shape), the baked dark band (when it covers >= edgeShare of the outline),
    then the outline the sidecar declares (grow). N/A without a Size, for kind soft and for strips."""
    G = GATES["rimPx"]
    if "soft" in kinds or "strip" in kinds:
        return {"na": "kind %s: no dark edge to measure (glow, haze or a strip)" % ("soft" if "soft" in kinds else "strip")}
    if not size:
        return {"na": "no declared Size (sidecar drawnFor / edge studs / gen size_studs, or a manifest measure size)"}
    s, size_from = size
    widths, how = [], None
    sib = sibling(src) if isinstance(src, (str, os.PathLike)) else None
    if sib:
        pa, _, _ = load_png(str(sib[0]))
        la, _, _ = load_png(str(sib[1]))
        cp, _ = cells(pa, grid)
        cl, _ = cells(la, grid)
        if len(idx) == 1:                              # the lit file's peak cell, whichever of the two is linted
            idx = [int(np.argmax([float((c >= 0.1).mean()) for c in cl]))]
        widths = [w for w in (part_band(cp[i], cl[i]) for i in idx if i < len(cp)) if w is not None]
        how = "%s beside %s" % (sib[0].name, sib[1].name)
    if not widths and part != "outline":
        ca, _ = cells(a, grid)
        cv, _ = cells(v, grid)
        bb = [baked_band(ca[i], cv[i]) for i in idx]
        bb = [x for x in bb if x is not None]
        if bb and min(x[1] for x in bb) >= G["edgeShare"]:
            widths = [x[0] for x in bb]
            how = "baked band (covers %s of the outline)" % _fmt(min(x[1] for x in bb))
    if not widths and grow:
        widths, how = [grow[0]], "declared outline %s px (%s)" % (_fmt(grow[0]), grow[1])
    out = {"size": s, "sizeFrom": size_from, "twin": twin}
    if not widths:
        if twin:
            return dict(out, gameplay=None, phone=None, how="no rim of its own")
        return {"check": "no dark edge found: no %s file beside it, no baked band on >= %s of the outline and no "
                         "declared outline (name the edge file X_outline.png, or declare it in the sidecar)" % (
                             "/".join(SIBLING_PARTS), G["edgeShare"])}
    w = min(widths)
    k = 2.0 * s / span
    return dict(out, texPx=w, gameplay=round(w * k * G["pps"], 2), phone=round(w * k * G["ppsPhone"], 2), how=how)


def parse_hex(h):
    h = h.strip().lstrip("#")
    if len(h) != 6:
        raise ValueError("tint must be #RRGGBB, got %r" % h)
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255.0


def near_white(rgb, a, tint=None):
    """(share, grey): the near-white share of the visible pixels (a >= 0.5) after the tint, and whether the cell is a
    grey sheet (tinted by Color in the engine). share is None for a grey sheet without a tint."""
    G = GATES["T2"]
    vis = a >= 0.5
    if not vis.any():
        return 0.0, False
    px = rgb[vis]
    spread = (px.max(1) - px.min(1)) * 255.0
    grey = float((spread <= G["greySpread"]).mean()) >= G["greyShare"]
    if tint is not None:
        px = px * parse_hex(tint) if isinstance(tint, str) else px * np.asarray(tint, np.float32)
    elif grey:
        return None, True
    return float((px * 255.0 > G["nearWhiteRGB"]).all(1).mean()), grey


def lint(src, grid, life=None, ts=1.0, kind="crisp", mode="png", tint=None, name=None, cells_mode="peak", axis="h",
         size=None, twin=None, grow=None, part=None):
    """Measure one sheet. src: a path or (png mode) an RGBA array. Returns the result dict; res["gates"] holds the rows.
    cells_mode 'all' judges T1/T2 (and near-white) on every used cell and reports the worst (variant sheets: every
    pose is shown); axis: a strip's length axis (h = image X, v = image Y). rimPx (png mode): size = (studs, where)
    the texture declares, twin = (SizeScale, where) of a declared outline twin, grow = (px, where) of a declared
    outline, part = 'outline' for an outline file (lint_file reads them from the sidecar; without size it is N/A)."""
    kinds = _kinds(kind)
    if mode not in ("png", "atlas"):
        raise ValueError("mode must be png or atlas")
    if cells_mode not in ("peak", "all"):
        raise ValueError("cells_mode must be peak or all")
    if mode == "png":
        a, v, rgb = load_png(src)
    else:
        a, v = load_atlas(src)
        rgb = None
    if "strip" in kinds and axis == "v":           # measure a strip in its U form: the length along X
        a, v = a.T.copy(), v.T.copy()
        rgb = None if rgb is None else np.swapaxes(rgb, 0, 1).copy()
    ca, span = cells(a, grid)
    cv, _ = cells(v, grid)
    per = [cell_metrics(x, y, span, haloed=("haloed" in kinds)) for x, y in zip(ca, cv)]
    covs = [p["cov"] for p in per]
    pk = int(np.argmax(covs))
    pcov = covs[pk]
    used = [i for i, c in enumerate(covs) if c > 0.01 * max(pcov, 1e-6) and c > 0.002]
    last = used[-1] if used else -1
    nfr = grid * grid
    if name is None:
        name = os.path.basename(src) if isinstance(src, (str, os.PathLike)) else "<array>"
    res = {"file": name, "mode": mode, "grid": grid, "kind": kind, "cellPx": round(span, 1), "frames": nfr,
           "usedFrames": len(used), "lastUsed": last, "peakFrame": pk, "peakCov": round(pcov, 3)}
    P = per[pk]
    res["peak"] = {k: (round(x, 3) if isinstance(x, float) else x) for k, x in P.items()}
    if rgb is not None:
        crgb, _ = cells(rgb, grid)
        nw, grey = near_white(crgb[pk], ca[pk], tint)
        res["nearWhite"] = round(nw, 3) if nw is not None else None
        res["greySheet"] = grey
        res["tint"] = tint
    if nfr > 1:
        area = [c / max(pcov, 1e-9) for c in covs]
        first80 = next((i for i, x in enumerate(area) if x >= 0.8), pk)
        after = [i for i in range(pk, nfr) if area[i] < 0.1]
        gone10 = after[0] if after else nfr
        k30 = next((i for i in range(pk + 1, nfr) if 0 < area[i] <= 0.3), None)
        keep = per[k30]["p90A"] / max(P["p90A"], 1e-6) if k30 is not None else None
        masks = [x >= 0.3 for x in ca]
        ious = []
        for i in range(used[0] if used else 0, last):
            un = (masks[i] | masks[i + 1]).sum()
            if un > 20:
                ious.append(float((masks[i] & masks[i + 1]).sum() / un))
        uc = [covs[i] for i in used]
        cvs = float(np.std(uc) / max(np.mean(uc), 1e-9)) if uc else 0.0
        t = {"area": [round(x, 3) for x in area], "first80": first80, "gone10": gone10, "f0Area": round(area[0], 3),
             "keep30": round(keep, 3) if keep is not None else None,
             "decaySpan": round((gone10 - pk) / max(last + 1, 1), 3) if last >= 0 else None,
             "iouMed": round(float(np.median(ious)), 3) if ious else None,
             "iouMin": round(float(min(ious)), 3) if ious else None,
             "lastArea": round(area[last], 3) if last >= 0 else None}
        res["timeline"] = t
        res["coverageCV"] = round(cvs, 3)
        loop_ious = []
        for i in range(len(masks)):                  # a loop's motion includes the wrap from the last frame to the first
            j = (i + 1) % len(masks)
            un = (masks[i] | masks[j]).sum()
            if un > 20 and covs[i] > 0.002 and covs[j] > 0.002:
                loop_ious.append(float((masks[i] & masks[j]).sum() / un))
        res["loopIou"] = round(float(np.median(loop_ious)), 3) if loop_ious else None
        E = GATES["edgeFrames"]["emptyArea"]
        res["edgeFrames"] = {"first": round(area[0], 3), "last": round(area[-1], 3),
                             "emptyFirst": area[0] <= E, "emptyLast": area[-1] <= E}
        if "variant" in kinds:
            st = "variant"
        elif "loop" in kinds:
            st = "loop"
        elif cvs <= GATES["T5"]["loopCV"] and last >= nfr - 2:
            st = "loop"
        elif area[0] <= GATES["T5"]["f0AreaPop"]:
            st = "pop"
        elif pk <= 1:
            st = "decay"
        else:
            st = "other"
        res["sheetType"] = st
    ext = 0.0
    for i in used:
        ys, xs = np.nonzero(ca[i] >= 0.1)
        if len(xs):
            h, w = ca[i].shape
            if "strip" in kinds:                     # the length tiles: only the across-axis extent counts
                ext = max(ext, float(np.abs(ys - (h - 1) / 2).max() / (h / 2)))
            else:
                ext = max(ext, float(max(np.abs(xs - (w - 1) / 2).max() / (w / 2), np.abs(ys - (h - 1) / 2).max() / (h / 2))))
    res["extent"] = round(ext, 3)
    if "strip" in kinds:
        steps = float(np.abs(np.diff(a, axis=1)).mean())
        wrap = float(np.abs(a[:, 0] - a[:, -1]).mean())
        res["seam"] = {"wrap": round(wrap, 4), "step": round(steps, 4), "axis": axis}
    if "stroke" in kinds:
        res["strokes"] = stroke_stats(ca[pk])
    if cells_mode == "all" and len(used) > 1:
        res["cellsMode"] = "all"
        res["cells"] = []
        for i in used:
            ci = {"cell": i, "peak": {k: (round(x, 3) if isinstance(x, float) else x) for k, x in per[i].items()}}
            if rgb is not None:
                crgb_i = cells(rgb, grid)[0][i]
                nw_i, _ = near_white(crgb_i, ca[i], tint)
                ci["nearWhite"] = round(nw_i, 3) if nw_i is not None else None
            res["cells"].append(ci)
    if life and nfr > 1:
        lo, hi = life
        res["fps"] = [round(nfr / (lo / ts), 1), round(nfr / (hi / ts), 1)]
        res["visibleS"] = [round((lo / ts) * (last + 1) / nfr, 3), round((hi / ts) * (last + 1) / nfr, 3)]
    if mode == "png":
        idx = used if cells_mode == "all" and len(used) > 1 else [pk]
        res["rim"] = rim_measure(src, a, v, grid, idx, span, kinds, size, twin, grow, part)
        res["ink"] = ink_measure(ca, cv, covs, used, pk, kinds, part)
    res["gates"] = judge(res, mode, kind)
    return res


def ink_measure(ca, cv, covs, used, pk, kinds, part=None):
    """res['ink'] for lint(): the dark share of the solid shape (GATES['ink']) on every used cell whose area is
    >= minArea of the peak: {worst, cell, peak, cells: n judged}. {na: reason} for kinds soft, ink and strip and
    for an edge file (part)."""
    G = GATES["ink"]
    for k, why in (("soft", "a glow or haze has no ink"), ("ink", "an ink shape by design (a hole, a silhouette)"),
                   ("strip", "a strip is judged in motion")):
        if k in kinds:
            return {"na": "kind %s: %s" % (k, why)}
    if part in ("rim", "outline"):
        return {"na": "an edge file (part %s)" % part}
    rows = []
    for i in used:
        solid = ca[i] >= G["solidAlpha"]
        n = int(solid.sum())
        if n and covs[i] >= G["minArea"] * covs[pk]:
            rows.append((float((solid & (cv[i] <= G["darkLuma"])).sum()) / n, i))
    if not rows:
        return {"na": "no solid pixels"}
    worst = max(rows)
    return {"worst": round(worst[0], 3), "cell": worst[1], "cells": len(rows),
            "peak": round(dict((i, s) for s, i in rows).get(pk, worst[0]), 3)}


def ink_row(r):
    """The PX.ink row from lint()'s res['ink']."""
    G = GATES["ink"]
    ink = r.get("ink") or {}
    if ink.get("na"):
        return _row("N/A", None, ink["na"], "ink")
    lim = ("<= %s of the solid px (luma <= %s) on every frame >= %s of the peak area: a dark edge, never a dark body; "
           "worst frame %d of %d judged, peak frame %s" % (G["max"], G["darkLuma"], G["minArea"], ink["cell"],
                                                             ink["cells"], _fmt(ink["peak"])))
    if ink["worst"] <= G["max"]:
        return _row("PASS", ink["worst"], lim, "ink", "of the solid px")
    return _row("FAIL", ink["worst"], lim + "; fix the drawing: a thinner line (protex caps it at core.LINE_CAP of the "
                "local half-thickness), a bigger Size, or a twin behind a lit sprite", "ink", "of the solid px")


def _row(status, value, limit, gate, unit=""):
    return {"status": status, "value": value, "unit": unit, "limit": limit,
            "rule": RULES.get(gate, RULES.get(gate.split(".")[0], ""))}


def judge(r, mode, kind):
    """The gate rows, in report order: {gate id: {status, value, limit, rule}}. Status is PASS, FAIL, CHECK or N/A."""
    g = {}
    kinds = _kinds(kind)
    G = GATES[mode]
    P = r["peak"]
    t1t2_ids = ["T1.edgeRise", "T1.solidCore"] + (["T1.haloExtent"] if "haloed" in kinds else []) + ["T2.bandTop", "T2.band3"]
    if r.get("cellsMode") == "all" and "soft" not in kinds:
        return _judge_cells(r, mode, kind)
    if "soft" in kinds:
        for k in t1t2_ids + ["T2.nearWhite"]:
            g[k] = _row("N/A", None, "kind soft: T1 and T2 do not apply (PLAYBOOK 1.A kinds)", k)
    elif "ink" in kinds and mode == "atlas":
        for k in t1t2_ids:
            g[k] = _row("N/A", None, "kind ink in atlas mode: a dark fill is invisible on the dark card; use png mode", k)
    else:
        if mode == "atlas":
            er, ep = P.get("edgeRisePx"), P.get("edgeRisePct")
            ok = er is not None and (er <= G["edgeRisePx"] or ep <= G["edgeRisePct"])
            g["T1.edgeRise"] = _row("PASS" if ok else "FAIL", [er, ep], "<= %s capture px or <= %s %% of the span" % (G["edgeRisePx"], G["edgeRisePct"]), "T1.edgeRise", "px / % of span")
        else:
            er = P.get("edgeRisePct")
            g["T1.edgeRise"] = _row("PASS" if er is not None and er <= G["edgeRisePct"] else "FAIL", er, "<= %s %% of the span" % G["edgeRisePct"], "T1.edgeRise", "% of span")
        g["T1.solidCore"] = _row("PASS" if P["solidCore"] >= G["solidCore"] else "FAIL", P["solidCore"], ">= %s" % G["solidCore"], "T1.solidCore")
        if "haloed" in kinds:
            he = P.get("haloExtPct")
            g["T1.haloExtent"] = _row("PASS" if he is not None and he <= G["haloExtPct"] else "FAIL", he, "<= %s %% of the cell" % G["haloExtPct"], "T1.haloExtent", "% of cell")
        g["T2.bandTop"] = _row("PASS" if P["bandTop"] >= G["bandTop"] else "FAIL", P["bandTop"], ">= %s" % G["bandTop"], "T2.bandTop")
        g["T2.band3"] = _row("PASS" if P["band3"] >= G["band3"] else "FAIL", P["band3"], ">= %s" % G["band3"], "T2.band3")
    if "soft" not in kinds:
        T2 = GATES["T2"]
        if mode == "atlas":
            g["T2.nearWhite"] = _row("N/A", None, "atlas mode reads luminance only; measure near-white in png mode or on a capture", "T2.nearWhite")
        elif r.get("nearWhite") is None:
            g["T2.nearWhite"] = _row("N/A", None, "grey sheet: the engine Color decides; pass --tint #RRGGBB", "T2.nearWhite")
        else:
            g["T2.nearWhite"] = _row("PASS" if r["nearWhite"] <= T2["nearWhite"] else "FAIL", r["nearWhite"],
                                     "<= %s of the visible pixels (all RGB > %d)%s" % (T2["nearWhite"], T2["nearWhiteRGB"],
                                                                                        ", tint %s" % r["tint"] if r.get("tint") else ""), "T2.nearWhite")
    t = r.get("timeline")
    st = r.get("sheetType")
    T = GATES["T5"]
    if not t:
        g["T5"] = _row("N/A", None, "single frame: no timeline", "T5")
    elif st == "variant":
        g["T5"] = _row("N/A", None, "variant set (FlipbookStartRandom): T5 does not apply", "T5")
    elif st == "loop":
        g["T5.loopCV"] = _row("PASS" if r["coverageCV"] <= T["loopCV"] else "FAIL", r["coverageCV"], "<= %s" % T["loopCV"], "T5.loopCV")
        li = r.get("loopIou")
        if li is not None:
            g["T5.loopMotion"] = _row("PASS" if li <= T["loopIouMax"] else "FAIL", li,
                                      "median consecutive IoU <= %s (a loop that barely changes reads frozen)" % T["loopIouMax"],
                                      "T5.loopMotion")
    else:
        n = r["frames"]
        frac = r["peakFrame"] / max(n - 1, 1)
        f80 = t["first80"] / max(n - 1, 1)
        g["T5.peakEarly"] = _row("PASS" if frac <= T["peakFrac"] and f80 <= T["first80Frac"] else "FAIL", [round(frac, 3), round(f80, 3)],
                                 "peak <= %s and 80 %% of peak <= %s of the sheet" % (T["peakFrac"], T["first80Frac"]), "T5.peakEarly")
        if st == "pop":
            g["T5.frame0"] = _row("PASS", t["f0Area"], "pop sheet: frame 0 <= %s of the peak area" % T["f0AreaPop"], "T5.frame0")
        elif st == "decay":
            g["T5.frame0"] = _row("CHECK", t["f0Area"], "decay sheet: frame 0 is the peak; the recipe's Size curve must pin it (TM1: first visible Size <= 1/3 of peak)", "T5.frame0")
        else:
            g["T5.frame0"] = _row("FAIL", t["f0Area"], "frame 0 <= %s of the peak (pop) or the peak at frame 0-1 (decay); this sheet is neither" % T["f0AreaPop"], "T5.frame0")
        if t["keep30"] is not None:
            g["T5.erodeNotFade"] = _row("PASS" if t["keep30"] >= T["keep"] else "FAIL", t["keep30"], ">= %s" % T["keep"], "T5.erodeNotFade")
        if t["decaySpan"] is not None:
            g["T5.decaySpan"] = _row("PASS" if t["decaySpan"] >= T["decaySpan"] else "FAIL", t["decaySpan"], ">= %s of the used frames" % T["decaySpan"], "T5.decaySpan")
        if t["iouMed"] is not None:
            ok = T["iouLo"] <= t["iouMed"] <= T["iouHi"]
            g["T5.iou"] = _row("PASS" if ok else "FAIL", t["iouMed"], "%s-%s" % (T["iouLo"], T["iouHi"]), "T5.iou")
        if t["lastArea"] is not None:
            g["T5.lastSmall"] = _row("PASS" if t["lastArea"] <= T["lastAreaMax"] else "FAIL", t["lastArea"], "<= %s" % T["lastAreaMax"], "T5.lastSmall")
    lo, hi = GATES["T6"]["fpsMin"], GATES["T6"]["fpsMax"]
    if st == "variant":
        g["T6.fps"] = _row("N/A", None, "variant set: one pose per particle, no playback rate (PLAYBOOK T6, fps 0 + StartRandom)", "T6.fps")
    elif r.get("fps"):
        f = r["fps"]
        g["T6.fps"] = _row("PASS" if max(f) <= hi and min(f) >= lo else "FAIL", f, "%s-%s at Lifetime.Min and .Max, TimeScale applied" % (lo, hi), "T6.fps", "fps")
    elif r["frames"] > 1:
        g["T6.fps"] = _row("CHECK", None, "%s-%s: pass --life MIN MAX (and --timescale) to measure" % (lo, hi), "T6.fps")
    else:
        g["T6.fps"] = _row("N/A", None, "single frame", "T6.fps")
    clip = GATES["T7"]["clipExtent"]
    if mode == "atlas":
        # 85 px booth captures put pro sheets at extent 0.97-0.99 (capture blur, 1 px trim): the clip test is uncalibrated there.
        g["T7.proxy"] = _row("N/A", None, "judged on the texture file (png mode), not on a booth capture", "T7.proxy")
    elif "strip" in kinds:
        t12fail = [k for k in g if k.startswith(("T1.", "T2.")) and g[k]["status"] == "FAIL"]
        g["T7.proxy"] = _row("PASS" if not t12fail else "FAIL", "T1/T2 fails: %s" % (",".join(t12fail) or "none"),
                             "T1 and T2 pass (strip: the length tiles, so no clip test)", "T7.proxy")
    else:
        t12fail = [k for k in g if k.startswith(("T1.", "T2.")) and g[k]["status"] == "FAIL"]
        ok7 = not t12fail and r["extent"] < clip
        g["T7.proxy"] = _row("PASS" if ok7 else "FAIL", "T1/T2 fails: %s; extent %.3f" % (",".join(t12fail) or "none", r["extent"]),
                             "T1 and T2 pass; extent < %s (a clipped edge); no rbxasset://textures/particles/ in the recipe" % clip, "T7.proxy")
    lim = GATES["margin"]["extentMax"]
    g["margin"] = _row("PASS" if r["extent"] <= lim else "FAIL", r["extent"],
                       ("<= %s of the half-width, across the strip (the length tiles, no border)" % lim) if "strip" in kinds
                       else "<= %s of the half-cell" % lim, "margin")
    if r.get("seam"):
        sm = r["seam"]
        f = GATES["T8"]["seamFactor"]
        g["T8.seam"] = _row("PASS" if sm["wrap"] <= f * sm["step"] + 1 / 255 else "FAIL", [sm["wrap"], sm["step"]],
                            "wrap <= %s x the mean column step + 1/255" % f, "T8.seam", "wrap / step")
    if "stroke" in kinds:
        st3 = r.get("strokes")
        tmin = GATES["T3"]["taperMin"]
        if not st3:
            g["T3.taper"] = _row("FAIL", None, "P90 / median stroke width >= %s (no stroke skeleton found)" % tmin, "T3.taper")
        else:
            g["T3.taper"] = _row("PASS" if st3["ratio"] >= tmin else "FAIL", st3["ratio"],
                                 "P90 / median stroke width >= %s (plain tubes 1.0-1.15 read as default)" % tmin, "T3.taper")
    if "rim" in r:
        g["rimPx"] = rim_row(r)
    if "ink" in r:
        g["ink"] = ink_row(r)
    return g


def _judge_cells(r, mode, kind):
    """judge() with T1/T2 and near-white taken on every used cell (cells_mode 'all'): each row reports the worst cell
    and FAILs when any cell fails; the other rows are the peak cell's."""
    base = dict(r)
    base.pop("cellsMode", None)
    g = judge(base, mode, kind)
    ids = [k for k in g if k.startswith(("T1.", "T2."))]
    worst = {}
    for ci in r["cells"]:
        rc = dict(base, peak=ci["peak"])
        if "nearWhite" in ci:
            rc["nearWhite"] = ci["nearWhite"]
        gc = judge(rc, mode, kind)
        for k in ids:
            row = gc.get(k)
            if row is None or row["status"] == "N/A":
                continue
            w = worst.get(k)
            if w is None or (row["status"] == "FAIL" and w[0]["status"] != "FAIL"):
                worst[k] = (row, [ci["cell"]] if row["status"] == "FAIL" else [])
            elif row["status"] == "FAIL":
                w[1].append(ci["cell"])
    for k, (row, bad) in worst.items():
        row = dict(row)
        row["limit"] = row["limit"] + " (every cell)"
        if bad:
            row["value"] = row["value"]
            row["cells"] = bad
        g[k] = row
    t12fail = [k for k in g if k.startswith(("T1.", "T2.")) and g[k]["status"] == "FAIL"]
    if "T7.proxy" in g and g["T7.proxy"]["status"] != "N/A":
        clip = GATES["T7"]["clipExtent"]
        ok7 = not t12fail and (r["extent"] < clip or "strip" in _kinds(kind))
        g["T7.proxy"] = dict(g["T7.proxy"], status="PASS" if ok7 else "FAIL",
                             value="T1/T2 fails: %s; extent %.3f" % (",".join(t12fail) or "none", r["extent"]))
    return g


def _skeleton(mask):
    """Zhang-Suen thinning of a boolean mask (the medial line the stroke widths are read on)."""
    m = np.pad(mask.astype(np.uint8), 1)
    while True:
        changed = False
        for step in (0, 1):
            P2, P3, P4 = m[:-2, 1:-1], m[:-2, 2:], m[1:-1, 2:]
            P5, P6, P7 = m[2:, 2:], m[2:, 1:-1], m[2:, :-2]
            P8, P9 = m[1:-1, :-2], m[:-2, :-2]
            ring = (P2, P3, P4, P5, P6, P7, P8, P9, P2)
            B = P2 + P3 + P4 + P5 + P6 + P7 + P8 + P9
            A = sum(((ring[i] == 0) & (ring[i + 1] == 1)).astype(np.uint8) for i in range(8))
            if step == 0:
                c1 = ((P2 & P4 & P6) == 0) & ((P4 & P6 & P8) == 0)
            else:
                c1 = ((P2 & P4 & P8) == 0) & ((P2 & P6 & P8) == 0)
            rem = (m[1:-1, 1:-1] == 1) & (B >= 2) & (B <= 6) & (A == 1) & c1
            if rem.any():
                m[1:-1, 1:-1][rem] = 0
                changed = True
        if not changed:
            return m[1:-1, 1:-1].astype(bool)


def stroke_stats(alpha, thr=0.5, max_side=512):
    """T3 stroke widths of a shape (alpha >= thr) on its skeleton: width = 2 x the distance to transparent. Returns
    P10 / median / P90 (px of the input), ratio P90/median (T3: stroke shapes taper, >= 2; plain tubes 1.0-1.15 read
    as default), constShare (within +-15 % of the median), tips (skeleton end points) with their median width and the
    share <= 3 px, and boxCov (mask share of its bounding box). Inputs larger than max_side are read at <= max_side
    px and scaled back (tip widths quantise there: pass max_side=1024 to read thin tips). None for < 30 px shapes.
    (Promoted from protex.line; line.stroke_stats is the same function.)"""
    m = np.asarray(alpha) >= thr
    if m.sum() < 30:
        return None
    ys, xs = np.nonzero(m)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    box = float((y1 - y0) * (x1 - x0))
    cov = float(m.sum()) / box
    a = np.asarray(alpha, np.float32)[max(0, y0 - 2):y1 + 2, max(0, x0 - 2):x1 + 2]
    k = max(1, int(np.ceil(max(np.asarray(alpha).shape) / max_side)))
    if k > 1:
        h, w = (a.shape[0] // k) * k, (a.shape[1] // k) * k
        a = a[:h, :w].reshape(h // k, k, w // k, k).mean(axis=(1, 3))
    mm = a >= thr
    dt = ndimage.distance_transform_edt(mm)
    sk = _skeleton(mm)
    if sk.sum() < 3:
        return None
    wd = 2.0 * dt[sk] * k
    nb = ndimage.convolve(sk.astype(np.int32), np.ones((3, 3), np.int32), mode="constant") - 1
    ends = sk & (nb == 1)
    tipw = 2.0 * dt[ends] * k
    med = float(np.median(wd))
    return {"p10": round(float(np.percentile(wd, 10)), 2), "median": round(med, 2),
            "p90": round(float(np.percentile(wd, 90)), 2), "ratio": round(float(np.percentile(wd, 90)) / med, 2),
            "constShare": round(float(np.mean(np.abs(wd - med) <= 0.15 * med)), 3), "tips": int(ends.sum()),
            "tipMedian": round(float(np.median(tipw)), 2) if len(tipw) else None,
            "tipThin": round(float(np.mean(tipw <= 3.0)), 3) if len(tipw) else None,
            "boxCov": round(cov, 3), "px": int(np.asarray(alpha).shape[1])}


GRIDS = {"2x2": 2, "4x4": 4, "8x8": 8}


def _life_from_settings(st, frames):
    """(Lifetime min, max) from shipped emitter settings: Lifetime [lo, hi], or FlipbookFramerate [lo, hi] on a loop
    (a loop sheet plays frames / fps seconds per cycle; T6 is read as fps there)."""
    if not isinstance(st, dict):
        return None
    lt = st.get("Lifetime")
    if isinstance(lt, (int, float)):
        return [float(lt), float(lt)]
    if isinstance(lt, (list, tuple)) and len(lt) == 2:
        return [float(lt[0]), float(lt[1])]
    fr = st.get("FlipbookFramerate")
    if isinstance(fr, (int, float)) and fr > 0:
        fr = [fr, fr]
    if isinstance(fr, (list, tuple)) and len(fr) == 2 and min(fr) > 0 and frames > 1:
        return [round(frames / float(max(fr)), 4), round(frames / float(min(fr)), 4)]
    return None


def shipped(path):
    """What a texture ships at, read from the PNG text chunks (protex.core.save: vfx:measure, vfx:settings,
    vfx:layout, vfx:lint, vfx:axis, vfx:gen) and, for missing keys, the sidecar <name>.json (meta.measure,
    meta.settings, meta.layout, meta.lint, gen). Returns {grid, kind, life, timescale, tint, axis, size, twin, grow,
    part, source} with None for unknowns; size / twin / grow are (value, where) for PX.rimPx (declared_size,
    declared_twin, and the sidecar's declared outline, whose px need the cell: see lint_file)."""
    path = Path(path)
    out = {"grid": None, "kind": None, "life": None, "timescale": None, "tint": None, "axis": None, "size": None,
           "twin": None, "grow": None, "part": None, "source": []}
    try:
        text = dict(Image.open(path).text)
    except (OSError, AttributeError):
        text = {}

    def js(x):
        if isinstance(x, (dict, list)):
            return x
        try:
            return json.loads(x) if x else None
        except (TypeError, ValueError):
            return None

    meas, sett = js(text.get("vfx:measure")), js(text.get("vfx:settings"))
    layout, lint_kind, axis = text.get("vfx:layout"), text.get("vfx:lint"), text.get("vfx:axis")
    tex_kind = text.get("vfx:kind")
    gen = js(text.get("vfx:gen"))
    sm = {}
    if text:
        out["source"].append("png")
    side = path.with_suffix(".json")
    if side.is_file():
        try:
            sd = json.loads(side.read_text(encoding="utf-8")) or {}
        except (OSError, ValueError):
            sd = {}
        sm = sd.get("meta") or {}
        gen = gen or sd.get("gen")
        if sm:
            out["source"].append("sidecar")
        meas = meas or js(sm.get("measure"))
        sett = sett or js(sm.get("settings"))
        layout = layout or sm.get("layout")
        lint_kind = lint_kind or sm.get("lint")
        axis = axis or sm.get("axis")
        tex_kind = tex_kind or sm.get("kind")
    meas = meas if isinstance(meas, dict) else {}
    out["grid"] = int(meas["grid"]) if meas.get("grid") else GRIDS.get(str(layout or ""), 1 if layout in ("None", None) and text else None)
    out["kind"] = meas.get("kind") or lint_kind
    if tex_kind == "strip":                          # a strip tiles along its length: the strip kind judges it
        ks = [k for k in str(out["kind"] or "crisp").split(",") if k.strip()]
        out["kind"] = ",".join(ks + ([] if "strip" in ks else ["strip"]))
    frames = (out["grid"] or 1) ** 2
    life = meas.get("life")
    if isinstance(life, (list, tuple)) and len(life) == 2 and life[0]:
        out["life"] = [float(life[0]), float(life[1])]
    else:
        out["life"] = _life_from_settings(sett, frames)
    out["timescale"] = meas.get("timescale") or (sett or {}).get("TimeScale") if isinstance(sett, dict) else meas.get("timescale")
    out["tint"] = meas.get("tint")
    out["axis"] = {"x": "h", "u": "h", "h": "h", "y": "v", "v": "v"}.get(str(axis or "").lower())
    sm = sm if isinstance(sm, dict) else {}
    gen = gen if isinstance(gen, dict) else None
    out["part"] = sm.get("part") or ((gen or {}).get("args") or {}).get("part")
    out["size"] = declared_size(sm, meas, gen)
    if out["size"] is None and out["part"]:          # an edge file draws for its lit file's Size
        lit = sibling(path)
        if lit and lit[1] != path:
            out["size"] = shipped(lit[1])["size"]
    out["twin"] = declared_twin(sm, meas)
    out["grow"] = sm or None                         # the sidecar meta: lint_file reads the declared outline per cell
    return out


def lint_file(path, grid=None, life=None, ts=None, kind=None, tint=None, cells_mode=None, axis=None, name=None,
              size=None, twin=None):
    """lint() a PNG at the settings it ships at (shipped()); every argument given overrides the shipped value.
    Variant sheets are judged on every cell unless cells_mode says otherwise. res['shipped'] records what was read.
    size (studs) and twin (an outline twin's SizeScale) override what the texture declares for PX.rimPx."""
    sh = shipped(path)
    g = grid or sh["grid"] or 1
    k = kind or sh["kind"] or "crisp"
    if axis is None:
        axis = sh["axis"] or "h"
    if cells_mode is None:
        cells_mode = "all" if "variant" in _kinds(k) else "peak"
    sz = (float(size), "size given") if _studs(size) else sh["size"]
    tw = declared_twin({}, {"twin": twin}) if twin is not None else sh["twin"]
    if twin is not None and tw is None:
        raise ValueError("twin %r: an outline twin's SizeScale is %s-%s" % ((twin,) + tuple(GATES["rimPx"]["twinScale"])))
    span = Image.open(path).size[1] / g
    grow = declared_grow(sh["grow"], span) if sh["grow"] else None
    res = lint(str(path), g, life or sh["life"], ts or sh["timescale"] or 1.0, k, "png", tint or sh["tint"], name,
               cells_mode, axis, sz, tw, grow, sh["part"])
    res["shipped"] = {kk: v for kk, v in sh.items() if v not in (None, []) and kk != "grow"}
    return res


def failures(res):
    return [k for k, v in res["gates"].items() if v["status"] == "FAIL"]


def checks(res):
    return [k for k, v in res["gates"].items() if v["status"] == "CHECK"]


def passed(res):
    return not failures(res)


def _fmt(x):
    if x is None:
        return "--"
    if isinstance(x, float):
        return ("%.3f" % x).rstrip("0").rstrip(".") if x != 0 else "0"
    if isinstance(x, (list, tuple)):
        return " / ".join(_fmt(y) for y in x)
    return str(x)


def report(res):
    """The fixed report (PLAYBOOK 1.9 row format: GATE | VALUE MEASURED | LIMIT | PASS/FAIL)."""
    out = ["TEXTURE %s  MODE %s  GRID %dx%d  CELL %.0f px  KIND %s  TYPE %s  USED %d/%d  PEAK@%d" % (
        res["file"], res["mode"], res["grid"], res["grid"], res["cellPx"], res["kind"], res.get("sheetType", "single"),
        res["usedFrames"], res["frames"], res["peakFrame"])]
    out.append("GATE | VALUE MEASURED | LIMIT | PASS/FAIL")
    for k, v in res["gates"].items():
        val = _fmt(v["value"]) + (" " + v["unit"] if v.get("unit") and v["value"] is not None else "")
        out.append("%s | %s | %s | %s" % (k, val, v["limit"], v["status"]))
    app = [k for k, v in res["gates"].items() if v["status"] != "N/A"]
    npass = sum(1 for k in app if res["gates"][k]["status"] == "PASS")
    fails, chk = failures(res), checks(res)
    line = "RESULT: %s  %d of %d applicable pass" % ("PASS" if not fails else "FAIL", npass, len(app))
    if chk:
        line += "; CHECK (recipe side): " + ", ".join(chk)
    if fails:
        line += "; FAIL: " + ", ".join(fails)
    out.append(line)
    return "\n".join(out)


def require_pass(src, grid, **kw):
    """The required step before a texture enters a recipe: lint it and raise TextureGateError on any FAIL.
    Returns the result (CHECK rows are left for the recipe linter)."""
    res = lint(src, grid, **kw)
    if not passed(res):
        raise TextureGateError(res)
    return res


# ---- Calibration (PLAYBOOK 1.A): the playbook's own picks. Library unit NAMES only; no ids, no pixels. ----------
CALIB_PRO = {"176#3", "1#9", "116#3", "26#4", "16#11", "121#2", "189#4", "139#3", "185#4", "95#5", "39#9", "70#6", "32#6",
             "29#10", "124#1", "122#1", "62#7", "129#2", "19#9", "151#1", "99#2", "56#8", "141#2", "140#3", "201#2"}
CALIB_WEAK = {"93#3", "111#4", "48#6", "146#4", "193#2", "51#6", "14#2", "45#1", "128#2", "78#1", "2#1", "57#7"}
CALIB_KIND = {"70#6": "ink", "62#7": "ink", "32#6": "ink", "99#2": "ink", "151#1": "variant", "124#1": "haloed,variant",
              "122#1": "variant", "16#11": "haloed,variant", "121#2": "haloed", "56#8": "haloed", "29#10": "loop",
              "140#3": "loop", "141#2": "loop", "57#7": "variant", "2#1": "variant", "78#1": "variant", "111#4": "variant"}
LAYOUT_GRID = {"Grid2x2": 2, "Grid4x4": 4, "Grid8x8": 8, "None": 1, "Custom": 1}


def calibrate(units_json, booth_dir, out_dir):
    """Atlas-mode run over the calibration units (refstudy/analysis/_flip/units76.json + refstudy/booth).
    Writes measure_calib.txt / .json into out_dir and returns the rows."""
    units = json.load(open(units_json, encoding="utf-8"))
    rows = []
    for u in units:
        if not u.get("atlas"):
            continue
        name = u["path"].split("/")[-1]
        k = CALIB_KIND.get(name, "crisp")
        r = lint(os.path.join(booth_dir, u["atlas"]), LAYOUT_GRID[u["layout"]], kind=k, mode="atlas", name=os.path.basename(u["atlas"]))
        r["id"], r["name"] = u["id"], name
        r["set"] = "PRO" if name in CALIB_PRO else ("WEAK" if name in CALIB_WEAK else "-")
        rows.append(r)
    os.makedirs(out_dir, exist_ok=True)
    fmt = lambda x, p="%.2f": (p % x) if isinstance(x, (int, float)) else "-"  # noqa: E731
    with open(os.path.join(out_dir, "measure_calib.txt"), "w", encoding="utf-8") as f:
        f.write("protex.measure calibration on the %d library atlases (atlas mode; 4x4 cells ~85 px, 8x8 ~42 px, 2x2 ~170 px)\n" % len(rows))
        f.write("set  id       name    grid kind    type     edgePx solidCore halo bandTop band3 haloExt | pk f0Area keep30 decay iouMed last  ext  | fails (margin excluded)\n")
        for r in sorted(rows, key=lambda x: (x["set"], x["name"])):
            P = r["peak"]
            t = r.get("timeline", {})
            fails = [k for k in failures(r) if k != "margin"]
            f.write("%-4s %s %-7s %dx%d %-7s %-8s %6s  %5.2f  %4.2f  %5.2f  %5.2f %6s | %2d %6s %6s %5s %6s %5s %5s | %s\n" % (
                r["set"], r["id"], r["name"], r["grid"], r["grid"], r["kind"], r.get("sheetType", "single"),
                fmt(P.get("edgeRisePx")), P["solidCore"], P["haloShare"], P["bandTop"], P["band3"], fmt(P.get("haloExtPct"), "%.1f"),
                r["peakFrame"], fmt(t.get("f0Area")), fmt(t.get("keep30")), fmt(t.get("decaySpan")), fmt(t.get("iouMed")),
                fmt(t.get("lastArea")), fmt(r["extent"]), ",".join(fails) or "-"))
        f.write("\nSummary (crisp kind only; ink, haloed, loop and variant sheets are listed above but not pooled)\n")
        for s_ in ("PRO", "WEAK"):
            f.write(calib_summary_line(rows, s_) + "\n")
    json.dump(rows, open(os.path.join(out_dir, "measure_calib.json"), "w", encoding="utf-8"), indent=0)
    return rows


def calib_summary_line(rows, which):
    S = [r for r in rows if r["set"] == which and r["kind"] == "crisp"]

    def q(key):
        v = sorted(round(x["peak"][key], 2) for x in S if x["peak"].get(key) is not None)
        return (v[0], v[len(v) // 2], v[-1]) if v else None

    npass12 = sum(1 for r in S if not any(v["status"] == "FAIL" for k, v in r["gates"].items() if k.startswith(("T1", "T2"))))
    npass5 = sum(1 for r in S if not any(v["status"] == "FAIL" for k, v in r["gates"].items() if k.startswith("T5")))
    return "%s crisp n=%d: pass T1+T2 %d, pass T5 %d | min/median/max edgePx %s solidCore %s bandTop %s band3 %s" % (
        which, len(S), npass12, npass5, q("edgeRisePx"), q("solidCore"), q("bandTop"), q("band3"))


def main(argv=None):
    ap = argparse.ArgumentParser(description="PLAYBOOK 1.A texture gates (T1, T2, T5, T6, T7 proxy, margin).")
    ap.add_argument("mode", choices=["png", "atlas", "calibrate"])
    ap.add_argument("path", nargs="?")
    ap.add_argument("--grid", type=int, default=None, help="default: from the texture (vfx:measure / vfx:layout), else 1")
    ap.add_argument("--life", type=float, nargs=2, metavar=("MIN", "MAX"))
    ap.add_argument("--timescale", type=float, default=1.0)
    ap.add_argument("--kind", default=None, help="crisp, haloed, ink, soft, loop, variant, strip, stroke; combine with commas, "
                    "e.g. haloed,variant (default: from the texture's vfx:lint, else crisp)")
    ap.add_argument("--cells", choices=("peak", "all"), default=None, help="judge T1/T2 on the peak cell or every cell "
                    "(default: every cell for a variant sheet)")
    ap.add_argument("--axis", choices=("h", "v"), default=None, help="a strip's length axis (default: vfx:axis, else h)")
    ap.add_argument("--tint", help="#RRGGBB: the emitter Color, for the near-white row of a grey sheet")
    ap.add_argument("--size", type=float, default=None, help="rimPx: the particle Size in studs (default: what the "
                    "texture declares)")
    ap.add_argument("--twin", type=float, default=None, help="rimPx: the SizeScale of the outline twin it plays with (1.2-1.35)")
    ap.add_argument("--units", help="calibrate: units76.json")
    ap.add_argument("--booth", help="calibrate: the booth folder the units' atlas paths are relative to")
    ap.add_argument("--out", help="calibrate: output folder")
    ap.add_argument("--json", action="store_true")
    A = ap.parse_args(argv)
    if A.mode == "calibrate":
        if not (A.units and A.booth and A.out):
            ap.error("calibrate needs --units, --booth and --out")
        rows = calibrate(A.units, A.booth, A.out)
        print("wrote %s (%d atlases)" % (os.path.join(A.out, "measure_calib.txt"), len(rows)))
        for s_ in ("PRO", "WEAK"):
            print(calib_summary_line(rows, s_))
        return 0
    if not A.path:
        ap.error("give the sheet path")
    if A.mode == "png":
        res = lint_file(A.path, A.grid, A.life, A.timescale if A.timescale != 1.0 else None, A.kind, A.tint, A.cells, A.axis,
                        size=A.size, twin=A.twin)
    else:
        res = lint(A.path, A.grid or 1, A.life, A.timescale, A.kind or "crisp", A.mode, A.tint)
    print(json.dumps(res, indent=1) if A.json else report(res))
    return 0 if passed(res) else 1


if __name__ == "__main__":
    sys.exit(main())
