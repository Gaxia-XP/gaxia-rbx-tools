"""protex.line - the line texture family: glints, streaks, swooshes, crackle, rays, swirls, wisps and strips.

PLAYBOOK 2.2 (needle twinkle, chubby sticker star), 2.3 (streaks, lens lines, dashes), 2.7 (crescents and
swooshes), 2.8 (lightning: the sugar crackle), 2.9 (ray sheet), 2.10 (swirls), 2.11 (wisps), 2.14 (beam and trail
strips); the Candy kit rows #3, #4, #5, #9, #10, #13 and #14 (2.15). Study notes: vfxskills/families/line/notes.md.

Every generator takes seed, size (px of one frame or sprite), layout, style and tier:
  tier None       -> a grey tint texture (value roles of PLAYBOOK 2.0; the emitter's Color tints it)
  tier "epic" ... -> colour-baked with the Candy palette (core.palette; rims are the tier's darkest shade, never
                     #000000; "mythic" rays take one RarityMythic stop per ray, lifted to one value band)
The dark edge follows PLAYBOOK 0.6 at the Size the texture is drawn for (meta drawnFor.Size; PX.rimPx) and PX.ink
(g2r2: the dark part is an edge, never the body). Every shape is LIT-FIRST: the tier colour (grey 1.0 on a tint
sheet) fills the shape inside a thin ink line - INK_LINE_PX drawn px at gameplay at that Size, never deeper than
core.LINE_CAP x the local half-thickness (so needles, tips and strands keep their colour) - and stroke shapes carry
their weight as a dark under-band on the shadow side (the chrome approach, Slashes-01: a dark band beside a light
band, STROKE_UNDER of the width), never a uniform outline file (round 2: outlines read as clip-art) and never an ink
body with a lit sliver (rounds g2r1-g2r2: every look judge called that ink, not candy; 0.65-0.81 ink).
Where the line is under 1 px at the Size (PX.rimPx), the sidecar declares the twin that carries the edge: a 1.3x
ink outline twin (glints, the candy star under Size 1.5) or a same-size 1.2x ink motion twin (streaks, wisps).
No texture ships an outline file.

Twins (L3 and anti-pattern 8, U7.3): the same file re-tinted, 1.2-1.35x, peak opacity 0.5-0.8 (peak Transparency
0.2-0.5). The twin colour is the tier's darkest shade only when it holds >= 3.5:1 on the sky at opacity 0.65; no
current tier token does (#5A3300 2.85, #7A1F4E 2.68, #33297A 2.99), so Candy twins are ink #0B0820 (4.54:1).

What the recipe needs rides in the texture's meta:
  measure         the protex.measure call that must pass (kind, grid, life, tint)
  twin            the twin layer (SizeScale, Color, peakOpacity 0.5-0.8, peakTransparency 0.2-0.5, ZOffsetDelta)
  rim_layer       the grey candy star: its baked rim ships as a separate ink layer (a grey rim tints to #0D0801)
  drawnFor        the Size the texture is drawn for (given, or its own minimum) and its px at gameplay / phone_small
  dark_edge       the baked dark band as PX.rimPx measures it: texture px, share of the outline, px at the Size
  sky_read        drawn_read() of the whole layer stack AT THE DRAWN SIZE on the sky: ring1 = share of the outer
                  1-px ring at >= 3:1 (R1 >= 0.60 at gameplay), per used frame for sheets; close256 = the 256 px view
  strokes         skeleton stroke widths (P10 / median / P90 px, P90/median: T3 wants >= 2 on stroke shapes)
  min_size_studs  the Size at which the median stroke is >= 1 px (drawn 2 x Size: 22.4 and 11.4 px per stud, 0.3),
                  where the dark body alone is >= 1 px (dark_body) and where the stack reads (read)
  axis / lead     directional sprites (streaks and wisps are long along +X, E2); edgeFrames for sheets (U2.3(b))

Strips (strand_strip) tile along their length: by default V = image Y runs along the beam or trail (Q2, read on a
Beam 2026-10-17 and on a Trail in motion the same day); they are measured with protex.measure's strip kind (margin
across the strip only, no clip test, T8.seam).

Library rule: learn from the numbers only. Nothing here reads, traces or embeds library pixels or ids.
"""
from __future__ import annotations

import math
import sys

sys.dont_write_bytecode = True       # the skill folder syncs over Google Drive: no __pycache__

import numpy as np  # noqa: E402
from scipy import ndimage  # noqa: E402

from . import core as px  # noqa: E402
from .core import generator  # noqa: E402

FAMILY = "line"
LAYOUTS = {"None": 1, "2x2": 2, "4x4": 4}

TWIN_TRANSPARENCY = (0.2, 0.5)  # PLAYBOOK L3, anti-pattern 8: a Candy twin's peak Transparency
TWIN_OPACITY = (0.5, 0.8)       # the same range as opacity (core.TWIN_OPACITY = 0.2-0.5 is inverted: CORE REQUEST)
TWIN_VIEW = 0.65                # the twin's mid opacity: board previews and sky_read draw it at this
TWIN_CR_MIN = 3.5               # a twin colour must hold this on the sky at TWIN_VIEW (3:1 plus the AA ramp's loss)
SKY_CR = 3.0                    # R1: an outline pixel reads at >= 3:1 against the backdrop
HOT_CORE = 0.4                  # SizeScale of the cream hot-core copy of a grey sheet (L3 value stack)


# ------------------------------------------------------------------------------------------
# Shared helpers
# ------------------------------------------------------------------------------------------
def _grid(layout, allowed):
    lay = "None" if layout in (None, "", "none", "1x1") else str(layout)
    if lay not in allowed:
        raise ValueError(f"layout {layout!r}: use one of {', '.join(allowed)}")
    return lay, LAYOUTS[lay]


def _check_size(size, grid=1):
    size = int(size)
    if size not in (64, 128, 256, 512, 1024) or size * grid > px.MAX_SIDE:
        raise ValueError(f"size {size} x grid {grid}: frames are 64-1024 px and the sheet <= {px.MAX_SIDE} px")
    return size


def _rgb(fill):
    if isinstance(fill, str):
        return px.hex_rgb(fill)
    return np.asarray(fill, np.float32)


def _roles(tier, shade="derived"):
    """Fill per value role: grey values for a tint texture (PLAYBOOK 2.0), palette colours when colour-baked."""
    if tier is None:
        g = dict(px.GREY)
        g["deep"] = 0.24          # a dark body share (crackle, strip dark strands): stays dark under any tint
        g["cream"] = 1.0
        return g, None
    p = px.palette(tier, shade=shade)
    out = {k: px.hex_rgb(p[k]) for k in ("body", "shade", "edge", "rim", "highlight")}
    out["deep"] = out["rim"]
    out["cream"] = px.hex_rgb(px.CREAM)
    return out, p


def _snap(tex, fills, colour, alpha_min=0.5):
    """Cel bands inside a stroke: every core pixel (alpha >= alpha_min) takes the nearest of the flat fills, so a
    band boundary INSIDE the silhouette is a one-pixel step (the silhouette keeps its anti-aliased edge). On strokes
    only 6-16 px wide the 1-px blend between a dark body and its lit band is a quarter of the core and spreads T2's
    value bands; the library's line sheets have flat bands (T2 bandTop 0.83-0.89 [A])."""
    op = tex.alpha >= alpha_min
    if not op.any() or not fills:
        return tex
    if colour:
        F = np.stack([np.asarray(_rgb(f), np.float32) for f in fills])
        d = ((tex.value[op][:, None, :] - F[None]) ** 2).sum(-1)
    else:
        F = np.asarray([float(f) for f in fills], np.float32)
        d = np.abs(tex.value[op][:, None] - F[None])
    tex.value[op] = F[np.argmin(d, 1)]
    return tex


def _paint(c, layers, colour, snap=False, nested=False):
    """Flat fills composited back to front on the hi-res grid, then resolved (premultiplied box filter).
    layers: [(sd, fill)] with sd an SDF (hard edge) or ("cov", hi-res coverage 0..1) for a soft layer (a halo);
    fill a grey value or an RGB triple / hex. A later layer covers the earlier ones. snap: cel bands (_snap) - the
    opaque pixels take the nearest hard-layer fill.
    nested: every later layer lies INSIDE the first silhouette (a lit body inside its ink line): it replaces the
    paint it covers and the silhouette's alpha stays as it is. Plain 'over' compositing of two edges that coincide
    (a lit body that reaches the silhouette where its line stops) leaves the ink under the anti-aliased edge: mid-grey
    edge pixels, bled outward, a dark fringe at every mip (vfxcheck T5 fringe 0.2-0.8 on the grey sheets)."""
    if snap:
        fills = [f for sd, f in layers if sd is not None and not isinstance(sd, tuple)]
        return _snap(_paint(c, layers, colour, nested=nested), fills, colour)
    A = np.zeros(c.X.shape, np.float32)
    P = np.zeros(c.X.shape + ((3,) if colour else ()), np.float32)
    for sd, fill in layers:
        if sd is None:
            continue
        cov = sd[1] if isinstance(sd, tuple) else c.cov(sd)
        nz = cov > 0
        rows, cols = np.flatnonzero(nz.any(1)), np.flatnonzero(nz.any(0))
        if rows.size == 0:
            continue
        w = (slice(rows[0], rows[-1] + 1), slice(cols[0], cols[-1] + 1))   # composite only where the layer is
        cv = cov[w]
        f = _rgb(fill) if colour else float(fill)
        if nested and A.any():                  # inside the silhouette: replace what it covers, keep the alpha
            cv = np.minimum(cv, A[w])
            keep = 1 - cv / np.maximum(A[w], 1e-6)
            P[w] = P[w] * (keep[..., None] if colour else keep) + f * (cv[..., None] if colour else cv)
            continue
        if colour:
            P[w] = P[w] * (1 - cv[..., None]) + f * cv[..., None]
        else:
            P[w] = P[w] * (1 - cv) + f * cv
        A[w] = A[w] * (1 - cv) + cv
    V = P / np.maximum(A, 1e-6)[..., None] if colour else P / np.maximum(A, 1e-6)
    return c.finish(np.clip(V, 0, 1).astype(np.float32), A)


def _toon_tex(tn, tier, fills=None):
    """A core.Toon as a Tex: grey (tint) or baked in the tier palette; fills overrides role colours."""
    if tier is None:
        return tn.grey(fills)
    pal = px.palette(tier)
    if fills:
        pal = dict(pal, **fills)
    return tn.color(pal)


def _rim_mode(size_studs, rim, baked_from=px.RIM_TWIN_BELOW):
    """PLAYBOOK 0.6: 'auto' = a baked rim of rim_fraction(Size) from Size `baked_from`, a twin below; or
    'baked', 'twin', 'none', or a fraction of the frame width."""
    if isinstance(rim, (int, float)) and not isinstance(rim, bool):
        return ("baked" if rim > 0 else "none"), float(rim)
    if rim == "auto":
        if size_studs >= baked_from:
            return "baked", px.rim_fraction(size_studs)
        return "twin", 0.0
    if rim == "baked":
        return "baked", px.rim_fraction(size_studs)
    if rim in ("twin", "none"):
        return rim, 0.0
    raise ValueError(f"rim {rim!r}: use auto, baked, twin, none or a fraction of the frame width")


# ---- contrast on the sky (WCAG, sRGB-linearised) ------------------------------------------
def _wlum(rgb):
    c = np.asarray(rgb, np.float32)
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * lin[..., 0] + 0.7152 * lin[..., 1] + 0.0722 * lin[..., 2]


def contrast(a, b):
    """WCAG contrast ratio of two sRGB colours (arrays broadcast; 0..1)."""
    la, lb = _wlum(a), _wlum(b)
    return (np.maximum(la, lb) + 0.05) / (np.minimum(la, lb) + 0.05)


def twin_colour(tier, opacity=TWIN_VIEW, plate=px.SKY):
    """(hex, why): the twin colour for a tier (L3: the hue's darkest shade or grape; U7.3: ink). The tier's darkest
    shade is used only when it holds TWIN_CR_MIN on the sky at `opacity`; otherwise ink, which holds 4.5:1."""
    sky = px.hex_rgb(plate)
    tried = []
    cands = [] if tier in (None, "common", "rare") else [px.palette(tier)["rim"]]
    for col in cands:
        cr = float(contrast(opacity * px.hex_rgb(col) + (1 - opacity) * sky, sky))
        if cr >= TWIN_CR_MIN:
            return col, f"the tier's darkest shade {col} holds {cr:.2f}:1 on the sky at opacity {opacity}"
        tried.append(f"{col} {cr:.2f}:1")
    cr = float(contrast(opacity * px.hex_rgb(px.INK) + (1 - opacity) * sky, sky))
    why = f"ink {px.INK} holds {cr:.2f}:1 on the sky at opacity {opacity} (U7.3)"
    if tried:
        why += f"; the tier shade fails ({', '.join(tried)} < {TWIN_CR_MIN})"
    return px.INK, why


def _twin(kind, size_studs, tier, ratio=None, view=TWIN_VIEW):
    """A twin block: the same file at `ratio`, ink (twin_colour), peak opacity 0.5-0.8 (U7.3); view = the peak
    opacity the texture is read at and ships with (board previews and sky_read draw it at this)."""
    col, why = twin_colour(tier)
    t = px.twin_spec(kind, ratio=ratio, color=col, size=size_studs)
    t.update(peakOpacity=list(TWIN_OPACITY), peakTransparency=list(TWIN_TRANSPARENCY), viewOpacity=view,
             colour_why=why,
             opacity_rule=("PLAYBOOK L3 and anti-pattern 8: peak Transparency 0.2-0.5, i.e. opacity 0.5-0.8 "
                           "(core.TWIN_OPACITY reads it as opacity 0.2-0.5; overridden here)"))
    return t


def _placed(a, w, side):
    """a (HxW) resized to w px wide and centred on a side x side canvas (clipped)."""
    h0, w0 = a.shape
    W, H = max(1, int(round(w))), max(1, int(round(w * h0 / w0)))
    r = np.clip(px._resize(np.asarray(a, np.float32), W, H), 0, None)
    out = np.zeros((side, side), np.float32)
    y0, x0 = (side - H) // 2, (side - W) // 2
    ys0, xs0, ys1, xs1 = max(0, y0), max(0, x0), min(side, y0 + H), min(side, x0 + W)
    out[ys0:ys1, xs0:xs1] = r[ys0 - y0:ys1 - y0, xs0 - x0:xs1 - x0]
    return out


def _peak_cell(tex):
    if tex.meta.get("kind") != "flipbook":
        return tex
    g = {"2x2": 2, "4x4": 4, "8x8": 8}[tex.meta["layout"]]
    cs = px.cells(tex, g)
    return cs[int(np.argmax([c.alpha.sum() for c in cs]))]


def sky_read(tex, *, twin=None, tint=None, at_px=256, opacity=TWIN_VIEW, cell=None, plate=px.SKY, twin_tex=None):
    """Does the sprite (plus its twin) separate from the pastel sky? Drawn at_px wide over the flat sky #DB9DF4
    (or `plate`, e.g. CandyDim #513C72),
    the twin behind at its SizeScale, Color and `opacity` (twin_tex: an outline file drawn in place of the sprite's own
    alpha). U = sprite alpha >= 0.5 or twin alpha x opacity >= 0.25.
    edge3: the share of U's outer 3-px ring at >= 3:1 against the bare sky (R1 outline continuity >= 0.60);
    edgeCR: its median contrast; bodyCR: the median contrast of the sprite's own core pixels."""
    t, tw = tex, twin_tex
    if tex.meta.get("kind") == "flipbook":
        g = {"2x2": 2, "4x4": 4, "8x8": 8}[tex.meta["layout"]]
        cs = px.cells(tex, g)
        i = cell if cell is not None else int(np.argmax([c.alpha.sum() for c in cs]))
        t = cs[i]
        tw = px.cells(twin_tex, g)[i] if twin_tex is not None else None
    tw = t if tw is None else tw
    ratio = float(twin["SizeScale"]) if twin else 1.0
    if twin and "viewOpacity" in twin and opacity == TWIN_VIEW:
        opacity = float(twin["viewOpacity"])
    side = int(at_px * max(1.0, ratio)) + 24
    sky = px.hex_rgb(plate)
    P = np.ones((side, side, 3), np.float32) * sky
    C = P.copy()
    U = np.zeros((side, side), bool)
    if twin:
        ta = np.clip(_placed(tw.alpha, at_px * ratio, side), 0, 1) * opacity
        if twin_tex is not None and tw.value.ndim == 3:     # a colour-baked rim layer (the ray sheet's)
            tc = np.stack([np.clip(_placed(tw.value[..., k] * tw.alpha, at_px * ratio, side), 0, None) for k in range(3)], -1)
            tc = tc / np.maximum(np.clip(_placed(tw.alpha, at_px * ratio, side), 0, 1), 1e-6)[..., None]
        else:
            tc = px.hex_rgb(twin["Color"])
        C = C * (1 - ta[..., None]) + np.clip(tc, 0, 1) * ta[..., None]
        U |= ta >= 0.25
    v = t.value if t.value.ndim == 3 else np.repeat(t.value[..., None], 3, axis=2)
    if tint:
        v = v * px.hex_rgb(tint)
    sa = np.clip(_placed(t.alpha, at_px, side), 0, 1)
    pre = np.stack([np.clip(_placed(v[..., k] * t.alpha, at_px, side), 0, sa) for k in range(3)], -1)
    C = C * (1 - sa[..., None]) + pre
    U |= sa >= 0.5
    ring = U & ~ndimage.binary_erosion(U, iterations=3)
    cr = contrast(C, P)
    core = sa >= 0.5
    return {"edge3": round(float(np.mean(cr[ring] >= SKY_CR)), 3) if ring.any() else 0.0,
            "edgeCR": round(float(np.median(cr[ring])), 2) if ring.any() else 1.0,
            "bodyCR": round(float(np.median(cr[core])), 2) if core.any() else 1.0,
            "at_px": at_px, "twinOpacity": opacity if twin else None,
            "plate": ("flat sky " if plate == px.SKY else "flat ") + plate,
            "rule": "R1 outline continuity >= 0.60 (edge3)"}


# ---- the read at the px the player sees (PLAYBOOK 0.6: R1 is judged at gameplay; rims under 2 px vanish) ----------
DRAWN_RING_MIN = 0.60       # R1 at the drawn size: >= 60 % of the silhouette's outer 1-px ring at >= 3:1 on the sky
DRAWN_VIEWS = (("gameplay", px.GAMEPLAY_PPS), ("phone_small", px.PHONE_PPS))


def _cell_of(t, i):
    """Cell i of a sheet (a sprite is its own cell)."""
    if t.meta.get("kind") != "flipbook":
        return t
    return px.cells(t, {"2x2": 2, "4x4": 4, "8x8": 8}[t.meta["layout"]])[i]


def _stack(tex, *, twin_tex=None, tint=None, under=()):
    """The layers a recipe draws with this texture, back to front: [(Tex, Color or None, opacity, SizeScale)].
    Under: the declared twin (the same file at its SizeScale, Color and view opacity) or a separate edge file
    (twin_tex: an outline or rim file, drawn at SizeScale 1), then `under` (layers given as such: the grey candy
    star's ink rim layer); the lit texture (a grey sheet under `tint`); over: a grey sheet's cream hot-core copy
    (meta core_layer)."""
    m = tex.meta
    tw = m.get("twin") if isinstance(m.get("twin"), dict) else None
    out = []
    if tw is not None:
        op = float(tw.get("viewOpacity", TWIN_VIEW))
        if twin_tex is not None:
            out.append((twin_tex, None if tw.get("baked") else tw.get("Color"), op, 1.0))
        else:
            out.append((tex, tw.get("Color"), op, float(tw.get("SizeScale", 1.0))))
    out += list(under)
    out.append((tex, tint if tex.value.ndim == 2 else None, 1.0, 1.0))
    cl = m.get("core_layer")
    if isinstance(cl, dict):
        out.append((tex, cl.get("Color"), 1.0, float(cl.get("SizeScale", HOT_CORE))))
    return out


def drawn_read(layers, size_studs, *, cell=None, plate="sky", views=DRAWN_VIEWS, u_min=0.25):
    """The whole layer stack (see _stack) drawn at the px the player sees - 2 x Size x px-per-stud, 44.8 x Size at
    gameplay and 22.8 x Size on phone_small (PLAYBOOK 0.3 / 0.6) - on the HUD-free sky plate, every layer resized
    with LANCZOS the way a mip level shrinks it. U = the pixels where any layer's alpha x opacity >= u_min (0.25; a
    haloed texture 0.5: its halo is a glow under 0.5 by definition, and R1 is read on the stroke it surrounds).
    Per view: ring1 = the share of U's outer 1-px ring at >= 3:1 WCAG against the bare plate (R1 at the drawn size:
    >= DRAWN_RING_MIN at gameplay), ringCR its median contrast, any3 = the share of U at >= 3:1, maxCR the best
    pixel, n = the pixels in U. cell: which cell of a sheet (every layer that is a sheet uses the same cell)."""
    out = {"Size": float(size_studs), "plate": plate,
           "rule": "PLAYBOOK 0.6 R1 at the drawn size: gameplay ring1 >= %.2f" % DRAWN_RING_MIN}
    for name, pps in views:
        dpx = 2.0 * float(size_studs) * pps
        side = int(math.ceil(dpx * max([1.0] + [L[3] for L in layers]))) + 6
        P = px.plate_crop(plate, side)
        C = P.copy()
        U = np.zeros(P.shape[:2], bool)
        for t, col, op, sc in layers:
            t = _cell_of(t, cell) if cell is not None else t
            if not t.alpha.any():
                continue
            a0 = np.zeros(P.shape[:2] + (3,), np.float32)
            px.composite(a0, px.Tex(np.ones_like(t.alpha), t.alpha, {}), dpx * sc, (side / 2, side / 2), opacity=op)
            U |= a0[..., 0] >= u_min
            px.composite(C, t, dpx * sc, (side / 2, side / 2), color=col, opacity=op)
        if not U.any():
            out[name] = {"px": round(dpx, 1), "n": 0, "ring1": 0.0, "ringCR": 1.0, "any3": 0.0, "maxCR": 1.0}
            continue
        c = contrast(C, P)
        ring = U & ~ndimage.binary_erosion(U, iterations=1)
        out[name] = {"px": round(dpx, 1), "n": int(U.sum()), "ring1": round(float(np.mean(c[ring] >= SKY_CR)), 3),
                     "ringCR": round(float(np.median(c[ring])), 2), "any3": round(float(np.mean(c[U] >= SKY_CR)), 3),
                     "maxCR": round(float(c[U].max()), 2)}
    g = out.get("gameplay")
    out["pass"] = bool(g and g["ring1"] >= DRAWN_RING_MIN)
    return out


def _body_frames(tex, share=0.3):
    """The used cells of a sheet whose area is >= share x the peak (the frames that carry the read), or [None]."""
    if tex.meta.get("kind") != "flipbook":
        return [None]
    g = {"2x2": 2, "4x4": 4, "8x8": 8}[tex.meta["layout"]]
    ar = [float((c.alpha >= 0.1).mean()) for c in px.cells(tex, g)]
    pk = max(ar) or 1.0
    return [i for i, a in enumerate(ar) if a >= share * pk]


# ---- stroke numbers (T3) ------------------------------------------------------------------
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
    """Stroke widths of a shape (alpha >= thr) on its skeleton: width = 2 x the distance to transparent.
    Returns P10 / median / P90 (px of the input), ratio P90/median (T3: stroke shapes taper, >= 2; plain tubes
    1.0-1.15 read as default), constShare (share within +-15 % of the median), tips (skeleton end points) with
    their widths and the share <= 3 px, and boxCov (mask share of its own bounding box). Large inputs are read at
    <= max_side px and scaled back."""
    m = np.asarray(alpha) >= thr
    if m.sum() < 30:
        return None
    ys, xs = np.nonzero(m)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    box = float((y1 - y0) * (x1 - x0))
    cov = float(m.sum()) / box
    a = np.asarray(alpha, np.float32)[max(0, y0 - 2):y1 + 2, max(0, x0 - 2):x1 + 2]
    k = max(1, int(math.ceil(max(np.asarray(alpha).shape) / max_side)))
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


def _min_size(st):
    """The Size (studs) at which the median stroke is >= 1 px (texture drawn 2 x Size wide, PLAYBOOK 0.3)."""
    w, n = st["median"], st["px"]
    return {"gameplay": round(n / (2 * px.GAMEPLAY_PPS * w), 2), "phone_small": round(n / (2 * px.PHONE_PPS * w), 2),
            "rule": "median stroke >= 1 px at the view; drawn 2 x Size wide at 22.4 (gameplay) / 11.4 (phone_small) px per stud"}


def dark_edge(tex, cells_mode="peak"):
    """The texture's own dark edge as PX.rimPx measures it (protex.measure.baked_band on the 8-bit file values): the
    width in texture px of the dark band joined to the outline and the share of the outline it covers, on the peak
    cell (cells_mode 'all': every used cell, the thinnest counts - a variant sheet). Returns (px, share, cell px) or
    None when the texture has no dark band on >= half of its outline (it then needs a twin or an edge file)."""
    from . import measure as pm
    a, v, _ = pm.load_png(px.to_rgba8(tex))
    g = {"2x2": 2, "4x4": 4, "8x8": 8}.get(tex.meta.get("layout"), 1) if tex.meta.get("kind") == "flipbook" else 1
    ca, span = pm.cells(a, g)
    cv, _ = pm.cells(v, g)
    covs = [float((c >= 0.1).mean()) for c in ca]
    pk = int(np.argmax(covs))
    idx = [i for i, cv_ in enumerate(covs) if cv_ > 0.01 * covs[pk] and cv_ > 0.002] if cells_mode == "all" else [pk]
    bb = [b for b in (pm.baked_band(ca[i], cv[i]) for i in idx) if b is not None]
    edge = pm.GATES["rimPx"]["edgeShare"]
    if not bb or min(b[1] for b in bb) < edge:
        return None
    return min(b[0] for b in bb), min(b[1] for b in bb), span


def _px_at(width_px, cell_px, size_studs, pps=px.GAMEPLAY_PPS):
    """Screen px of a texture-px width drawn 2 x Size wide at pps px per stud (PLAYBOOK 0.3)."""
    return width_px * 2.0 * float(size_studs) * pps / cell_px


_SIZE_STEPS = tuple([round(0.3 + 0.05 * i, 2) for i in range(15)] + [round(1.1 + 0.1 * i, 1) for i in range(10)]
                    + [2.25, 2.5, 2.75, 3.0, 3.5, 4.0, 5.0, 6.0])


def _split(layers, frames):
    """{frame: its layers} with every sheet layer cut to that cell once (sprites: {None: layers})."""
    out = {}
    cache = {}
    for i in frames:
        L = []
        for t, col, op, sc in layers:
            if i is not None and t.meta.get("kind") == "flipbook":
                if id(t) not in cache:
                    cache[id(t)] = px.cells(t, {"2x2": 2, "4x4": 4, "8x8": 8}[t.meta["layout"]])
                t = cache[id(t)][i]
            L.append((t, col, op, sc))
        out[i] = L
    return out


def _read_ok(per, s, frames, u_min=0.25):
    """Every frame in `frames` reads at Size s on the sky at gameplay (ring1 >= DRAWN_RING_MIN); per = _split()."""
    return all(drawn_read(per[i], s, views=DRAWN_VIEWS[:1], u_min=u_min)["gameplay"]["ring1"] >= DRAWN_RING_MIN
               for i in frames)


def _stamp(tex, *, lint, grid, life=None, tint=None, twin=None, roles=(), read=True, twin_tex=None, size_studs=None,
           twin_kind=None, cells_mode="peak", support=False, auto_twin=False, under=(), **extra):
    """Records the measure call the texture must pass, the layer notes the recipe needs and (read) what the player
    sees: the stroke numbers, the dark edge in px and the read on the sky AT THE DRAWN SIZE.
      drawnFor.Size   the Size the texture is drawn for (PX.rimPx and the sky read use it): size_studs, or by default
                      the texture's own minimum - the smallest Size on _SIZE_STEPS where the median stroke is >= 1 px
                      at gameplay (min_size_studs.gameplay) and the whole layer stack, with the twin it declares there,
                      reads (sky_read.pass) on the peak and body frames. With a dark body and auto_twin False (glints,
                      swooshes, wisps) that minimum is also >= the Size where the dark body alone is >= 1 px, so the
                      texture needs no twin at its own Size; auto_twin True (streaks: 'a streak is always under Size
                      1.0 in width', PLAYBOOK 2.3) lets it declare its motion twin there instead.
      dark_edge       the baked dark band (dark_edge()): texture px, share of the outline, px at gameplay / phone_small.
      twin            twin_kind 'outline' (1.3x, fat shapes) or 'motion' (1.2x, a same-size dark copy for strokes:
                      Part Line1 black + Line2 white): declared automatically when the Size sits under the Size where
                      the dark body alone is >= 1 px (PX.rimPx; PLAYBOOK 0.6: below that a twin carries the edge). An
                      explicit `twin` (a rim layer, a UI rim file) is kept as given. With neither, Sizes under the dark
                      body's minimum are never picked.
      sky_read        drawn_read() of the whole stack at drawnFor.Size: gameplay and phone_small; sheets also list the
                      gameplay ring1 of every used frame; pass = the peak and body frames reach DRAWN_RING_MIN.
      min_size_studs  gameplay / phone_small (the median stroke >= 1 px), dark_body (rimPx >= 1 px), read (sky_read).
    support: a faint support layer (a swirl at <= 0.25 opacity) - its read is reported, never required.
    under: extra layers drawn under the texture in the read (see _stack)."""
    m = {"kind": lint, "grid": grid}
    if life:
        m["life"] = [float(life[0]), float(life[1])]
    if tint:
        m["tint"] = tint
    tex.meta["measure"] = m
    tex.meta["lint"] = lint
    if twin:
        tex.meta["twin"] = twin
    if roles:
        tex.meta["roles"] = list(roles)
    tex.meta.update(extra)
    if not read:
        return tex
    pk = _peak_cell(tex)
    st = stroke_stats(pk.alpha)
    ms = _min_size(st) if st else {}
    if st:
        tex.meta["strokes"] = st
    if tex.meta.get("kind") == "strip":
        if ms:
            tex.meta["min_size_studs"] = ms
        return tex
    frames = _body_frames(tex)
    pk_i = frames[int(np.argmax([_cell_of(tex, i).alpha.sum() for i in frames]))] if frames[0] is not None else None
    de = dark_edge(tex, cells_mode)
    body_min = None
    if de is not None:
        w, share, span = de
        body_min = round(1.0 * span / (w * 2.0 * px.GAMEPLAY_PPS), 3)       # rimPx 1 px (minPx)
        tex.meta["dark_edge"] = {"how": "baked dark band (PX.rimPx: luma <= 0.35, joined to the outline)",
                                 "texPx": round(w, 2), "outlineShare": share, "cellPx": round(span, 1),
                                 "Size_for_1px": body_min, "Size_for_2px": round(2 * body_min, 3)}
    n = int(tex.meta.get("used") or len(px.cells(tex, grid))) if tex.meta.get("kind") == "flipbook" else 0
    fixed_twin = twin

    def twin_at(s):
        """The twin the texture declares at Size s: the given one, or (twin_kind) an ink twin under body_min."""
        if fixed_twin is not None or not twin_kind or (body_min is not None and s >= body_min):
            return fixed_twin
        ratio = 1.3 if twin_kind == "outline" else 1.2
        t = px.twin_spec(twin_kind, ratio=ratio, color=px.INK, size=s)
        t.update(why="Size %g is under the %s where the dark body alone is >= 1 px at gameplay (PX.rimPx): an ink "
                     "%s twin carries the edge (PLAYBOOK 0.6, L3)" % (s, body_min or "Size", twin_kind),
                 sync=("same Size curve, Lifetime, Rotation and flipbook settings as the lit layer; emitted with it "
                       "(a same-size dark copy: Part Line1 black + Line2 white)") if twin_kind == "motion" else
                      "same Size curve, Lifetime, Rotation and flipbook settings as the lit layer")
        return t

    cache = {}

    def per_at(s):
        tw = twin_at(s)
        key = id(tw) if tw is fixed_twin else ("auto", twin_kind)
        if key not in cache:
            if tw is None:
                tex.meta.pop("twin", None)
            else:
                tex.meta["twin"] = tw
            cache[key] = _split(_stack(tex, twin_tex=twin_tex, tint=tint, under=under), range(n) if n else [None])
        return cache[key]

    stroke_min = ms.get("gameplay") if ms else None
    u_min = 0.5 if "haloed" in lint else 0.25      # a haloed texture's R1 is read on its stroke (drawn_read)
    read_min, auto = None, None
    for s in _SIZE_STEPS:                   # the read improves with Size; stop once both minima are known
        if twin_at(s) is None and body_min is not None and s < body_min:
            continue                        # no twin allowed here: the dark body alone must hold (PX.rimPx)
        if support or _read_ok(per_at(s), s, frames, u_min):
            read_min = s if read_min is None else read_min
            if auto is None and (stroke_min is None or s >= stroke_min) and \
                    (auto_twin or body_min is None or s >= body_min):
                auto = s
        if read_min is not None and (size_studs is not None or auto is not None):
            break
    if size_studs is None:                  # the texture's own minimum
        size_studs = auto if auto is not None else _SIZE_STEPS[-1]
        why = ("its own minimum: the smallest Size where the median stroke is >= 1 px at gameplay and the whole "
               "stack (with the twin it declares there) reads on the sky")
    else:
        why = "given"
    size_studs = float(size_studs)
    twin = twin_at(size_studs)
    if twin is None:
        tex.meta.pop("twin", None)
    else:
        tex.meta["twin"] = twin
        lo, hi = px.gates.PX_GATES["rimPx"]["twinScale"]
        if lo <= float(twin.get("SizeScale", 0)) <= hi:     # the PNG's vfx:measure carries the twin, so a pack
            m["twin"] = float(twin["SizeScale"])            # (which writes no sidecar) still declares it (TR.2)
    per = _split(_stack(tex, twin_tex=twin_tex, tint=tint, under=under), range(n) if n else [None])
    tex.meta["drawnFor"] = {"Size": size_studs, "why": why,
                            "px": {"gameplay": round(2 * size_studs * px.GAMEPLAY_PPS, 1),
                                   "phone_small": round(2 * size_studs * px.PHONE_PPS, 1)}}
    if de is not None:
        tex.meta["dark_edge"]["px"] = {"gameplay": round(_px_at(de[0], de[2], size_studs), 2),
                                       "phone_small": round(_px_at(de[0], de[2], size_studs, px.PHONE_PPS), 2)}
    sr = drawn_read(per[pk_i], size_studs, u_min=u_min)
    if u_min != 0.25:
        sr["u_min"] = u_min
    if n:
        sr["frames"] = [drawn_read(per[i], size_studs, views=DRAWN_VIEWS[:1], u_min=u_min)["gameplay"]["ring1"]
                        for i in range(n)]
        sr["bodyFrames"] = frames
        sr["pass"] = all(sr["frames"][i] >= DRAWN_RING_MIN for i in frames if i < n)
    if support:
        sr["support"] = "a faint support layer (<= 0.25 opacity): the read is reported, not required"
    sr["close256"] = sky_read(tex, twin=tex.meta.get("twin"), tint=tint, twin_tex=twin_tex)["edge3"]
    tex.meta["sky_read"] = sr
    ms = dict(ms)
    ms.update(dark_body=body_min, read=read_min)
    tex.meta["min_size_studs"] = ms
    return tex


def _default_tint(tier):
    """The tint a grey sheet is measured under (T2 near-white): the Legendary body, a warm mid tone."""
    return None if tier is not None else px.TIERS["legendary"]["body"]


def _edge_frames(frames):
    a = [float((f.alpha >= 0.1).mean()) for f in frames]
    pk = max(a) or 1.0
    return {"first": round(a[0] / pk, 3), "last": round(a[-1] / pk, 3)}


def _win(c, x0, y0, x1, y1):
    """Hi-res row/column slices covering the box (units, y up), clipped to the canvas."""
    H, W = c.X.shape
    j0 = int(math.floor(x0 * c.hunit + W / 2)) - 1
    j1 = int(math.ceil(x1 * c.hunit + W / 2)) + 1
    i0 = int(math.floor(H / 2 - y1 * c.hunit)) - 1
    i1 = int(math.ceil(H / 2 - y0 * c.hunit)) + 1
    return slice(max(0, i0), min(H, i1)), slice(max(0, j0), min(W, j1))


FAR = 1e3                   # the SDF value far from a windowed stroke (only the sign and the AA ramp matter there)


def _stroke(c, pts, radii, pad=0.2, w=None):
    """Exact SDF of a stroke through pts with a radius per point (a chain of tapered capsules), evaluated only
    in a window around each segment (exact within `pad` units of the stroke, FAR beyond): pad covers the
    smooth-union blends and toon band offsets that read the field near the shape. w: (row slice, column slice) of
    the hi-res grid - returns only that window (a big canvas with many small strokes)."""
    H, W = c.X.shape
    wy, wx = w if w is not None else (slice(0, H), slice(0, W))
    out = np.full((wy.stop - wy.start, wx.stop - wx.start), FAR, np.float32)
    pts = np.asarray(pts, np.float64)
    radii = np.asarray(radii, np.float64)
    for i in range(len(pts) - 1):
        (ax, ay), (bx, by) = pts[i], pts[i + 1]
        m = max(radii[i], radii[i + 1]) + pad
        ys, xs = _win(c, min(ax, bx) - m, min(ay, by) - m, max(ax, bx) + m, max(ay, by) + m)
        ys = slice(max(ys.start, wy.start), min(ys.stop, wy.stop))
        xs = slice(max(xs.start, wx.start), min(xs.stop, wx.stop))
        if ys.stop <= ys.start or xs.stop <= xs.start:
            continue
        d = px.tapered(c.X[ys, xs], c.Y[ys, xs], (ax, ay), (bx, by), radii[i], radii[i + 1])
        lo = (slice(ys.start - wy.start, ys.stop - wy.start), slice(xs.start - wx.start, xs.stop - wx.start))
        np.minimum(out[lo], d, out=out[lo])
    return out


def _chunks(on):
    """(start, stop) index pairs of the True runs of a boolean array."""
    d = np.diff(np.concatenate([[0], np.asarray(on, np.int8), [0]]))
    return list(zip(np.flatnonzero(d == 1), np.flatnonzero(d == -1)))


def _noise1d(n, rng, lo=2.0, hi=5.0, periodic=False):
    """Smooth 1D noise in 0..1 over n samples: two random sines, lo-hi blobs along the strand (periodic: whole
    cycles only, so a closed loop has no seam)."""
    t = np.linspace(0, 1, n)
    f1, f2 = rng.uniform(lo, hi), rng.uniform(hi, 2 * hi)
    if periodic:
        f1, f2 = max(1.0, round(f1)), max(2.0, round(f2))
    v = np.sin(2 * np.pi * f1 * t + rng.uniform(0, 2 * np.pi)) + 0.55 * np.sin(2 * np.pi * f2 * t + rng.uniform(0, 2 * np.pi))
    return (v - v.min()) / max(float(v.max() - v.min()), 1e-9)


def _noise_fn(rng, lo=2.0, hi=5.0):
    """A fixed smooth 1D noise f(x) in 0..1 for x in 0..1 (two random sines). Evaluated at ABSOLUTE positions along
    a strand, the same noise serves every frame, so a fray threshold rising frame by frame erodes a nested set of
    pieces (129#2) instead of re-drawing new dashes each frame."""
    f1, f2 = rng.uniform(lo, hi), rng.uniform(hi, 2 * hi)
    p1, p2 = rng.uniform(0, 2 * np.pi), rng.uniform(0, 2 * np.pi)
    lo_, hi_ = -1.55, 1.55

    def f(x):
        v = np.sin(2 * np.pi * f1 * np.asarray(x) + p1) + 0.55 * np.sin(2 * np.pi * f2 * np.asarray(x) + p2)
        return np.clip((v - lo_) / (hi_ - lo_), 0, 1)
    return f


def _fray_keep(s, u, noise, ends=0.5):
    """PLAYBOOK 2.16 pipeline A step 3 along a strand: a sample stays while 0.5 noise + 0.5 end-distance > u, so
    the strand erodes from both ends inward and breaks at the noise minima into pieces of different lengths
    (129#2 frays from both ends over ~4 frames), instead of switching to evenly spaced dashes."""
    e = np.clip(np.minimum(s, 1 - s) / ends, 0, 1) ** 0.7
    return 0.5 * noise + 0.5 * e > u


def _frayed(c, pts, radii, keep, floor_px=0.7):
    """The kept pieces of a strand, each tapering at its own broken ends (flecks of varied length and weight)."""
    out = None
    for a, b in _chunks(keep):
        if b - a < 2:
            continue
        t = np.linspace(0, 1, b - a)
        rr = np.maximum(radii[a:b] * np.maximum(np.sin(np.pi * t), 0.0) ** 0.45, c.px(floor_px))
        d = _stroke(c, pts[a:b], rr)
        out = d if out is None else np.minimum(out, d)
    return out


def _resample(pts, step):
    """Points every `step` units along a polyline (strokes need dense points for a smooth radius profile)."""
    pts = np.asarray(pts, np.float64)
    seg = np.hypot(*np.diff(pts, axis=0).T)
    L = np.concatenate([[0], np.cumsum(seg)])
    n = max(2, int(L[-1] / step) + 1)
    t = np.linspace(0, L[-1], n)
    return np.stack([np.interp(t, L, pts[:, 0]), np.interp(t, L, pts[:, 1])], -1)


def _taper(s, ends=0.14):
    s = np.clip(s, 0, 1)
    return np.clip(np.minimum(s, 1 - s) / ends, 0, 1) ** 0.55


# ------------------------------------------------------------------------------------------
# Glints (PLAYBOOK 2.2): the needle twinkle (kit #3) and the chubby sticker star (kit #4)
# ------------------------------------------------------------------------------------------
# 26#4 read with the judge's glintframes (booth atlas, alpha >= 0.5, from the centroid along the axes): the reach eases
# 1.0 -> 0.75 of frame 0 over frames 0-6 while the arm width a quarter of the way out falls 0.84 -> 0.36 -> 0.28 ->
# 0.24 -> 0.19 -> 0.17 -> 0.15 of the reach - the arms THIN into needles (PLAYBOOK 2.2: "the arms thin and shorten
# each frame") - then frames 7-9 shrink to a small cross whose tips fray from the ends (1-2 parts, never a one-frame
# snap into beads; 26#4 keeps 1-2 parts there). The star is a concave superellipse per quadrant, |x/a|^q + |y/b|^q <= 1
# (q = 2/3 is the astroid): one exponent takes it from the fat star (q 0.66) to a needle (q 0.35) with smooth concave
# sides and hair tips. q per frame is solved so glintframes' "fat" comes out at NEEDLE_FAT (r3/qsolve.py, 5 seeds).
# Source conflict (notes.md round 3): PLAYBOOK 2.2 / core.TABLES["twinkle_outer"] reads 26#4's outer radius as 0.43 ->
# 0.30 -> ... -> 0.14 of the cell, glintframes on the same atlas 0.72 -> 0.54 of the half-cell; this sheet follows
# glintframes (the look, and T5's decay span, need the reach to hold while the arms thin).
_NEEDLE = {
    "reach": (1.0, 0.93, 0.90, 0.85, 0.82, 0.78, 0.75, 0.66, 0.56, 0.44),
    "q": (0.658, 0.454, 0.431, 0.411, 0.389, 0.354, 0.356, 0.40, 0.37, 0.42),
    "fray": (0.0, 0.0, 0.0, 0.0, 0.0, 0.1, 0.2, 0.32, 0.44, 0.56),
}
NEEDLE_FAT = (0.84, 0.36, 0.28, 0.24, 0.19, 0.17, 0.15)   # 26#4 per frame (glintframes): arm width at 1/4 / reach
NEEDLE_REACH0 = 0.86        # frame 0's vertical arm (units): 0.43 of the cell, PLAYBOOK 2.2
NEEDLE_Q_THIN = 0.33        # style 'needle': 2.2's needle, <= 4 % of the span a quarter out and ~0.6 % halfway
NEEDLE_JITTER = 0.05        # +-5 % per arm per frame (29#10 jitters its arm lengths; 26#4's arms stay on the axes)
NEEDLE_SIZE = 0.65          # the Size a twinkle is drawn for when none is given (kit #3: twinkles are 0.5-0.8)
GLINT_LINE_PX = 2.0         # a glint's ink line in drawn px at gameplay (PLAYBOOK 0.6's 2 px target), held to ...
GLINT_CAP = 0.2             # a glint's ink line / its local half-thickness (under core.LINE_CAP: a 4-point star is
                            # thin everywhere, so the cap is the whole line and the body must keep >= 0.60, T2)
TIP_PX = 0.7                # the tip's half-width floor: a 1.4 px tip stays one part at alpha >= 0.5 (26#4: 1 part)


def _needle_table(used):
    """The 10-entry _NEEDLE table resampled to `used` frames (8-12): (reach, q, fray) per frame."""
    n = len(_NEEDLE["reach"])
    pos = np.linspace(0, n - 1, int(used))
    return [tuple(float(np.interp(p, np.arange(n), _NEEDLE[k])) for k in ("reach", "q", "fray")) for p in pos]


def _arm_keep(s, u, noise):
    """The fray of a glint arm (2.16 pipeline A step 3): a sample stays while 0.35 noise + 0.65 tip-distance > u, so
    the arm erodes from its tip inward and breaks at a noise minimum into at most a piece or two."""
    return 0.35 * noise + 0.65 * np.clip((1 - s) / 0.8, 0, 1) ** 0.9 > u


def _piece_w(keep, s):
    """Width factor along an arm from its keep samples: 0 in the gaps, a detached piece tapers at both broken ends
    (sin^0.5), the root piece at its broken outer end."""
    w = np.zeros(len(s), np.float32)
    for i0, i1 in _chunks(keep):
        if i1 - i0 < 2:
            continue
        t = np.linspace(0, 1, i1 - i0)
        if i0 > 0:
            w[i0:i1] = np.sin(np.pi * t) ** 0.5
        elif i1 < len(s):
            w[i0:i1] = np.clip((1 - t) / 0.35, 0, 1) ** 0.6
        else:
            w[i0:i1] = 1.0
    return w


_SGRID = np.linspace(0, 1, 200)


def _star_mask(c, ext, q, *, keeps=None, tip_px=TIP_PX, scale=(1.0, 1.0), qk=1.0, cx=0.0, cy=0.0):
    """Hi-res boolean mask of a concave 4-point star: per quadrant |x/a|^q + |y/b|^q <= 1, ext = the (right, up, left,
    down) arm lengths in units (scaled by `scale` = (x, y)), q x qk. The vertical arms are |x| <= a g(v) w(v), the
    horizontal |y| <= b g(u) w(u) with g(t) = (1 - t^q)^(1/q), u = |x| / a, v = |y| / b; w is the fray width factor
    (keeps: per arm r, u, l, d, a bool per _SGRID sample; None = whole arms). The half-width never drops under tip_px
    while the arm lasts (hair tips that hold)."""
    X, Y = c.X - cx, c.Y - cy
    ar, bu, al, bd = ext[0] * scale[0], ext[1] * scale[1], ext[2] * scale[0], ext[3] * scale[1]
    a = np.where(X >= 0, ar, al)
    b = np.where(Y >= 0, bu, bd)
    u, v = np.abs(X) / a, np.abs(Y) / b
    qq = q * qk
    V = v >= u
    wv = np.ones_like(v)
    wh = np.ones_like(u)
    if keeps is not None:
        for j, sel in enumerate(((~V) & (X >= 0), V & (Y >= 0), (~V) & (X < 0), V & (Y < 0))):
            prof = _piece_w(keeps[j], _SGRID)
            if j % 2:
                wv = np.where(sel, np.interp(v, _SGRID, prof), wv)
            else:
                wh = np.where(sel, np.interp(u, _SGRID, prof), wh)
    tip = c.px(tip_px)
    gv = np.clip(1 - np.clip(v, 0, 1) ** qq, 0, 1) ** (1 / qq)
    gu = np.clip(1 - np.clip(u, 0, 1) ** qq, 0, 1) ** (1 / qq)
    hv = np.maximum(a * gv * wv, np.where(wv > 0, tip, 0.0))
    hh = np.maximum(b * gu * wh, np.where(wh > 0, tip, 0.0))
    return np.where(V, (np.abs(X) <= hv) & (v <= 1), (np.abs(Y) <= hh) & (u <= 1))


def _glint_paint(c, ext, q, keeps, roles, colour, edge_px):
    """A lit-first glint (PX.ink; g2r2: the old ink star with a lit diamond inside was the rejected v1 sparkle_ink):
    the star filled in the light role (the tier body, or grey 1.0 = the tint) inside an ink line of edge_px texture
    px (ink #0B0820, or grey 0.05 = the tint's near-black, 6.2) that thins with the arms (_lit_inside: <= LINE_CAP
    of the local half-thickness, so needles and tips stay lit), and a cream hot core (colour tiers; <= 10 % of the
    span, 2.2). Returns the Tex (an empty frame when nothing is left)."""
    body = _star_mask(c, ext, q, keeps=keeps)
    if not body.any():
        return px.Tex.empty(c.w, colour=colour)
    sd = c.mask_sd(body)
    layers = [(sd, roles["dark"])]
    lit = _lit_inside(c, sd, edge_px, GLINT_CAP)
    if (lit < 0).sum() >= 30 * c.ss * c.ss:
        layers.append((lit, roles["light"]))
        if colour:
            core = np.maximum(c.mask_sd(_star_mask(c, ext, q, scale=(0.16, 0.3), qk=0.9, tip_px=0.0)), lit + c.px(1.0))
            if (core < 0).any():
                layers.append((core, roles["cream"]))
    return _paint(c, layers, colour, snap=True, nested=True)


def _glint_ext(R, ratio, rng=None, jitter=0.0):
    """(right, up, left, down) arm lengths: the vertical arms reach R, the horizontal R / ratio (2.2: 1.2-1.5), each
    scaled by 1 +- jitter."""
    j = 1 + jitter * (rng.random(4) * 2 - 1) if rng is not None and jitter else np.ones(4)
    return (R / ratio * j[0], R * j[1], R / ratio * j[2], R * j[3])


def _glint_roles(tier):
    """dark / light / cream fills of a dark-bodied line shape: grey 0.05 / 1.0 / 1.0 for a tint sheet (Color turns
    0.05 into the tint's near-black and 1.0 into the tint), ink / the tier body / cream when colour-baked."""
    if tier is None:
        return {"dark": px.GREY["rim"], "light": 1.0, "cream": 1.0, "mid": 0.62}
    p = px.palette(tier)
    return {"dark": px.hex_rgb(px.INK), "light": px.hex_rgb(p["body"]), "cream": px.hex_rgb(px.CREAM),
            "mid": px.hex_rgb(p["rim"])}


@generator("needle_twinkle", lint="crisp", layout="4x4", mode="OneShot", roles=("kit.needle_twinkle",))
def needle_twinkle(seed: int = 0, size: int = 256, layout: str = "4x4", style: str = "sheet", tier: str = None,
                   ratio: float = 1.3, used: int = 10, size_studs: float = NEEDLE_SIZE, life_min: float = 0.3,
                   life_max: float = 0.6):
    """Needle twinkle (kit #3, PLAYBOOK 2.2, after 26#4 as the judge's glintframes reads it): a decay sheet - frame 0
    is a fat concave 4-point star (a superellipse, q 0.66); over frames 1-6 the reach eases to 0.75 while the arms
    THIN into needles (arm width a quarter out: 0.84 -> 0.36 -> 0.28 -> 0.24 -> 0.19 -> 0.17 -> 0.15 of the reach,
    NEEDLE_FAT); from frame 5 the tips fray from the ends (one fixed noise per arm) and frames 7-9 are a small cross
    breaking into a piece or two; 16 - used frames empty. Arm lengths jitter +-5 % per frame.
    LIT-FIRST (PX.ink): the star is the tier body (grey 1.0 = the tint) with a cream hot core, inside an ink line
    (grey 0.05 on a tint sheet = the tint's near-black, 6.2) of INK_LINE_PX drawn px at the Size it is drawn for,
    thinning with the arms; no outline file, no hot-core copy. layout None gives one sprite: style 'fat' (frame 0:
    a chubby sparkle) or 'needle' (full reach, arms <= 4 % of the span a quarter out: a big-Size lens needle).
    size_studs: the Size the texture is drawn for (default NEEDLE_SIZE 0.65: pass the layer's Size); where the line
    is under 1 px at that Size (PX.rimPx: needles, small Sizes) the sidecar declares a 1.3x ink outline twin (L3,
    0.6) - at a fixed slot the twin sits behind the lit star, so the ink never eats the star.
    The recipe's Size curve pins the growth (decay sheet: TM1). life_min/max: the Lifetime the T6 fps check uses."""
    lay, g = _grid(layout, ("None", "4x4"))
    size = _check_size(size, g)
    roles = _glint_roles(tier)
    colour = tier is not None
    tint = _default_tint(tier)
    size_studs = float(size_studs or NEEDLE_SIZE)
    edge = _edge_px(size, size_studs, GLINT_LINE_PX)
    if lay == "None":
        if style not in ("fat", "needle"):
            raise ValueError("style for one sprite: needle or fat")
        c = px.Canvas(size)
        if style == "fat":
            R, q = NEEDLE_REACH0, _NEEDLE["q"][0]
        else:                                   # 2.2: arms reach 90-96 % of the frame, <= 4 % of the span a quarter out
            R, q = px.SPAN, NEEDLE_Q_THIN
        tex = _glint_paint(c, _glint_ext(R, ratio, np.random.default_rng(seed), 0.03), q, None, roles, colour, edge)
        tex.meta.update(kind="sprite", layout="None", mode="None")     # the registry default is the 4x4 sheet
        return _stamp(tex, lint="crisp", grid=1, tint=tint, roles=("kit.needle_twinkle",), size_studs=size_studs,
                      twin_kind="outline", axis="upright (vertical arm = %gx)" % ratio, style=style,
                      ink_line="lit star (%s) inside an ink line that thins with the arms" % (
                          "tier body, cream core" if colour else "the tint"))
    if style != "sheet":
        raise ValueError("the 4x4 twinkle has style 'sheet'")
    used = int(used)
    if not 8 <= used <= 12:
        raise ValueError("used frames 8-12 (26#4 uses 10 of 16)")
    rng = np.random.default_rng(seed)
    noises = [_noise_fn(np.random.default_rng(seed * 11 + k + 3), 1.2, 2.6) for k in range(4)]
    frames = []
    for i, (reach, q, fray) in enumerate(_needle_table(used)):
        c = px.Canvas(size)
        ext = _glint_ext(NEEDLE_REACH0 * reach, ratio, rng, NEEDLE_JITTER)
        keeps = [_arm_keep(_SGRID, fray, noises[k](0.8 * _SGRID)) for k in range(4)] if fray > 0 else None
        frames.append(_glint_paint(c, ext, q, keeps, roles, colour, edge))
    frames += [px.Tex.empty(size, colour=colour) for _ in range(16 - used)]
    sh = px.sheet(frames, 4, mode="OneShot", lint="crisp")
    return _stamp(sh, lint="crisp", grid=4, life=(float(life_min), float(life_max)), tint=tint,
                  roles=("kit.needle_twinkle",), size_studs=size_studs, twin_kind="outline",
                  edgeFrames=_edge_frames(frames), sheet_type="decay", used=used, needle_fat=list(NEEDLE_FAT),
                  reach_table=[round(NEEDLE_REACH0 * r[0] / 2, 3) for r in _needle_table(used)],
                  ink_line="lit star (%s) inside an ink line that thins with the arms" % (
                      "tier body, cream core" if colour else "the tint"),
                  pin="decay sheet: the Size curve pins the growth (first visible Size <= 1/3 of peak, TM1)")


# ---- the chubby candy star: its own hand-feel silhouette, not the rejected v1 sparkle ----
# Poses: tilt (deg), hub (radius, x, y), arms (angle deg, length, root half-width, tip radius, bend). bend pushes
# the arm sideways by bend x length x s^2 (a hand-drawn lean that grows toward the tip). The hero pose has one long
# bent top arm and uneven side arms (axis ratio 1.2-1.5, T3; 16#11's poses are never symmetric).
_STAR = {
    "sparkle": dict(tilt=-8.0, hub=(0.36, 0.0, 0.0), arms=((90, 0.95, 0.35, 0.09, 0.13), (0, 0.66, 0.335, 0.084, -0.06),
                                                           (270, 0.72, 0.335, 0.084, 0.07), (180, 0.58, 0.325, 0.082, 0.03))),
    "wide": dict(tilt=6.0, hub=(0.3, 0.0, 0.0), arms=((0, 0.95, 0.27, 0.075, 0.06), (180, 0.86, 0.27, 0.075, -0.05),
                                                    (90, 0.44, 0.24, 0.07, 0.10), (270, 0.38, 0.23, 0.068, -0.06))),
    "tilt": dict(tilt=17.0, hub=(0.35, 0.0, 0.0), arms=((90, 0.90, 0.335, 0.086, -0.15), (0, 0.55, 0.315, 0.08, 0.05),
                                                      (270, 0.66, 0.325, 0.082, -0.05), (180, 0.70, 0.325, 0.082, 0.09))),
    "lean": dict(tilt=-24.0, hub=(0.34, 0.0, 0.0), arms=((90, 0.72, 0.33, 0.085, 0.1), (0, 0.66, 0.32, 0.08, -0.08),
                                                       (270, 0.94, 0.34, 0.09, -0.12), (180, 0.58, 0.32, 0.08, 0.05))),
}
_STAR_DIAG = ((45, 0.52, 0.11, 0.035, 0.05), (135, 0.43, 0.10, 0.033, -0.04), (225, 0.56, 0.11, 0.035, 0.03),
              (315, 0.40, 0.10, 0.033, -0.05))


def _star_parts(pose, scale=1.0, ox=0.0, oy=0.0, jit=None, diag=False):
    """Centre lines, radii and hubs of one star pose (units, before fitting to the frame)."""
    P = _STAR[pose]
    hr, hx, hy = P["hub"]
    cx, cy = ox + hx * scale, oy + hy * scale
    arms = list(P["arms"]) + (list(_STAR_DIAG) if diag else [])
    strokes = []
    for k, (ang, L, root, tip, bend) in enumerate(arms):
        L = L * scale * (jit[k] if jit is not None and k < len(jit) else 1.0)
        a = math.radians(ang + P["tilt"])
        ux, uy, nx, ny = math.cos(a), math.sin(a), -math.sin(a), math.cos(a)
        s = np.linspace(0, 1, 14)
        reach = L - tip * scale
        off = bend * L * s ** 2
        pts = np.stack([cx + ux * reach * s + nx * off, cy + uy * reach * s + ny * off], -1)
        rad = tip * scale + (root - tip) * scale * (1 - s) ** 1.35
        strokes.append((pts, rad))
    return strokes, [(hr * scale, cx, cy)]


def _star_fit(strokes, hubs, span=px.SPAN - 0.02):
    """Centre the star's bounding box on the frame and scale it so its farthest edge sits at `span`."""
    xs, ys = [], []
    for pts, rad in strokes:
        xs += [pts[:, 0] - rad, pts[:, 0] + rad]
        ys += [pts[:, 1] - rad, pts[:, 1] + rad]
    for r, x, y in hubs:
        xs += [np.array([x - r, x + r])]
        ys += [np.array([y - r, y + r])]
    xs, ys = np.concatenate(xs), np.concatenate(ys)
    mx, my = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
    k = span / max(xs.max() - mx, ys.max() - my)
    strokes = [(np.stack([(p[:, 0] - mx) * k, (p[:, 1] - my) * k], -1), r * k) for p, r in strokes]
    hubs = [(r * k, (x - mx) * k, (y - my) * k) for r, x, y in hubs]
    return strokes, hubs, k


def _star_geom(c, strokes, hubs, k):
    arms = None
    for pts, rad in strokes:
        d = _stroke(c, pts, rad)
        arms = d if arms is None else np.minimum(arms, d)
    hub = px.union(*[px.circle(c.X, c.Y, r, x, y) for r, x, y in hubs])
    return px.smooth_union(arms, hub, 0.1 * k)


def _star_sd(c, pose, seed):
    """(sd, glint (x, y, r, light)) of a pose: arms melted into the hub (smooth union), with its AREA CENTROID on the
    frame centre and its farthest edge at the span - a same-file twin (SizeScale about the frame centre) then leaves
    an even ring (round-2: a bounding-box fit left the centroid off-centre and a lopsided twin ring)."""
    rng = np.random.default_rng(seed)
    jit = 1 + 0.04 * (rng.random(8) * 2 - 1)
    if pose in ("sparkle", "wide", "tilt", "lean"):
        strokes, hubs = _star_parts(pose, jit=jit)
    elif pose == "sparkle8":          # the hero plus 4 short, slim diagonal arms of different lengths
        strokes, hubs = _star_parts("sparkle", jit=jit, diag=True)
    else:
        raise ValueError("pose: sparkle, sparkle8, wide, tilt or lean")
    strokes, hubs, k = _star_fit(strokes, hubs)
    sd = _star_geom(c, strokes, hubs, k)
    m = c.lo(sd) <= 0
    cx, cy = float(c.lo(c.X)[m].mean()), float(c.lo(c.Y)[m].mean())
    ext = 0.0
    for pts, rad in strokes:
        ext = max(ext, float((np.abs(pts[:, 0] - cx) + rad).max()), float((np.abs(pts[:, 1] - cy) + rad).max()))
    for r, x, y in hubs:
        ext = max(ext, abs(x - cx) + r, abs(y - cy) + r)
    f = (px.SPAN - 0.02) / ext
    strokes = [(np.stack([(p_[:, 0] - cx) * f, (p_[:, 1] - cy) * f], -1), r * f) for p_, r in strokes]
    hubs = [(r * f, (x - cx) * f, (y - cy) * f) for r, x, y in hubs]
    sd = _star_geom(c, strokes, hubs, k * f)
    r0, x0, y0 = hubs[0]
    L = np.asarray(px.LIGHT) / np.linalg.norm(px.LIGHT)
    return sd, (x0, y0, r0, L)


def _add_glint(c, tn, sd, glint, rim_frac):
    """The sugar glint: a short cream shine dash (tapered at both ends) across the lit side of the hub, with a small
    dot beyond it - a candy-coating shine, not a sparkle glyph (round-2: a cream 4-point sparkle in every star is the
    emoji trope). It moves the body and shade bands' weight to the highlight role, so it never touches the rim."""
    x0, y0, r0, L = glint
    n = np.array([-L[1], L[0]])                                 # across the light direction
    cx, cy = x0 + L[0] * 0.5 * r0, y0 + L[1] * 0.5 * r0
    s = np.linspace(-1, 1, 15)
    bow = 0.12 * r0 * (1 - s ** 2)                              # bowed along the hub's curve
    pts = np.stack([cx + n[0] * 0.3 * r0 * s + L[0] * bow, cy + n[1] * 0.3 * r0 * s + L[1] * bow], -1)
    g = _stroke(c, pts, np.maximum(0.085 * r0 * np.sin(np.pi * (s + 1) / 2) ** 0.7, c.px(0.8)))
    dx, dy = cx + n[0] * 0.48 * r0 + L[0] * 0.02 * r0, cy + n[1] * 0.48 * r0 + L[1] * 0.02 * r0
    g = np.minimum(g, px.circle(c.X, c.Y, 0.07 * r0, dx, dy))
    g = np.maximum(g, sd + 2.0 * rim_frac + c.px(2.0))          # stays inside the rim with a 2 px margin
    f = np.clip(c.down(c.cov(g)), 0, 1)
    w = dict(tn.weights)
    take = f * (w["body"] + w.get("shade", 0.0))
    w["highlight"] = w.get("highlight", 0.0) + take
    w["body"] = w["body"] * (1 - f)
    if "shade" in w:
        w["shade"] = w["shade"] * (1 - f)
    return px.Toon(w, tn.alpha, dict(tn.meta, glint="shine dash + dot"))


def _star_part(tn, part):
    """part 'all': the toon as drawn; 'body': without the rim ring (it becomes transparent); 'rim': the flat
    silhouette (grey 1.0, tinted ink by Color) that goes behind the body layer."""
    if part == "all":
        return tn
    if part == "body":
        w = {k: v for k, v in tn.weights.items() if k != "rim"}
        return px.Toon(w, np.clip(tn.alpha - tn.weights.get("rim", 0.0), 0, 1), dict(tn.meta, part="body"))
    return None


STAR_TWIN = (1.35, 0.8)     # the star's twin: SizeScale (L3's top: a 1.3x ring is uneven on uneven arms) and the peak
                            # opacity it ships at (U7.3's top): ring1 >= 0.64 on every pose at Size 0.6-1.0


@generator("candy_star", lint="crisp", roles=("kit.candy_star",))
def candy_star(seed: int = 0, size: int = 256, layout: str = "None", style: str = "sparkle", tier: str = "legendary",
               size_studs: float = 1.0, rim="auto", shade: float = 0.2, highlight: float = 0.0, part: str = "auto"):
    """Chubby candy star sticker (kit #4, PLAYBOOK 2.2 [Choice]) with its own hand-feel silhouette (the v1 pack's
    symmetric sparkle was rejected): one long top arm that bends, uneven side arms (axis ratio 1.2-1.5, T3), a
    slight tilt and an offset hub; a flat fill, one shade band on every tier, and a sugar glint (a cream shine dash
    and dot cut into the lit side, never a sparkle glyph). Every pose sits with its area centroid on the frame centre
    (an even twin ring). layout None: one sprite in `style` (sparkle, sparkle8, wide, tilt, lean); 2x2: sparkle,
    wide (anamorphic, 16#11), tilt and lean as a variant set (FlipbookFramerate 0 + StartRandom), one blob each.
    rim 'auto' follows PLAYBOOK 2.2 and 0.6 for size_studs: an ink twin (STAR_TWIN: 1.35x at peak opacity 0.8)
    below Size 1.5, a baked rim of
    rim_fraction(Size) (>= 3 % of the frame) from 1.5. The body keeps 0.66 of the core (T2 with margin); the shade
    band takes what the rim leaves (7-12 %); highlight: an extra lit-edge crescent share (default 0: the glint is
    the highlight).
    part: 'auto' = 'all' (rim baked in) for a colour tier; for a grey star with a baked rim, 'body' - a grey rim
    tints to near-black (value 13 x #FF9F1C = #0D0801), so the rim ships as its own layer: part='rim' is the flat
    silhouette to tint ink #0B0820, same Size, ZOffset -0.05 behind the body (meta rim_layer)."""
    lay, g = _grid(layout, ("None", "2x2"))
    size = _check_size(size, g)
    mode, rfrac = _rim_mode(size_studs, rim, baked_from=1.5)
    if part == "auto":
        part = "body" if (tier is None and mode == "baked") else "all"
    if part not in ("all", "body", "rim"):
        raise ValueError("part: auto, all, body or rim")
    if part != "all" and mode != "baked":
        raise ValueError("part body/rim splits a baked rim: use Size >= 1.5 or rim='baked'")
    twin = _twin("outline", size_studs, tier, ratio=STAR_TWIN[0], view=STAR_TWIN[1]) if mode == "twin" else None
    if twin:
        twin["why"] = ("Size %g is under 1.5 (PLAYBOOK 2.2): an ink %gx twin at peak opacity %g carries the edge; at "
                       "the mid 0.65 its anti-aliased ring stays under 3:1 on the sky (ring1 < 0.60)"
                       % (size_studs, STAR_TWIN[0], STAR_TWIN[1]))
    poses = [style] if lay == "None" else ["sparkle", "wide", "tilt", "lean"]
    frames, rims, sk, hk = [], [], None, None
    body_min = 0.64 if mode == "baked" else 0.66    # a baked rim takes ~23 %: the shade band keeps ~9 %
    for i, pose in enumerate(poses):
        c = px.Canvas(size)
        sd, glint = _star_sd(c, pose, seed + i)
        if part in ("rim", "body"):                   # the rim layer: the flat silhouette (tinted ink)
            rims.append(c.finish(1.0, c.cov(sd)))
        if part == "rim":
            frames.append(rims[-1])
            continue
        tn = px.toon(c, sd, rim=rfrac, shade=shade, highlight=highlight, hl_style="crescent", rim_thin=0.22,
                     shade_k=sk, hl_k=hk, body_min=body_min)
        sk, hk = sk or tn.meta.get("shade_k"), hk or tn.meta.get("hl_k")
        tn = _star_part(_add_glint(c, tn, sd, glint, rfrac), part)
        frames.append(_toon_tex(tn, tier, {"rim": px.INK} if mode == "baked" else None))   # 2.2: a baked INK stroke
    tint = px.INK if part == "rim" else _default_tint(tier)
    extra = dict(rim_mode=mode, rim=round(rfrac, 4), part=part)
    if part == "body":
        extra["rim_layer"] = {"texture": "line.candy_star(part='rim', same seed/style/layout/size)", "Color": px.INK,
                              "SizeScale": 1.0, "ZOffsetDelta": -0.05, "LightEmission": 0, "Brightness": 1,
                              "why": "PLAYBOOK 2.2 / 0.6 baked ink stroke; a grey rim under Color is never ink"}
    under = ()
    if part == "body":                                  # the read draws the rim layer under the body
        rl = rims[0] if lay == "None" else px.sheet(rims, 2, mode="Loop", lint="variant")
        under = ((rl, px.INK, 1.0, 1.0),)
    if lay == "None":
        tex = frames[0]
        tex.meta.update(kind="sprite", pose=style)
        return _stamp(tex, lint="crisp", grid=1, tint=tint, twin=twin, roles=("kit.candy_star",), size_studs=size_studs,
                      under=under, **extra)
    sh = px.sheet(frames, 2, mode="Loop", lint="variant")
    return _stamp(sh, lint="crisp,variant", grid=2, tint=tint, twin=twin, roles=("kit.candy_star",), size_studs=size_studs,
                  framerate=0, start_random=True, poses=poses, under=under, **extra)


# ------------------------------------------------------------------------------------------
# Streaks, lens lines and dashes (PLAYBOOK 2.3; kit #5 sugar streak)
# ------------------------------------------------------------------------------------------
def _normals(pts):
    """Unit left normals (the tangent turned +90 deg) of a polyline."""
    p = np.asarray(pts, np.float64)
    t = np.gradient(p, axis=0)
    t /= np.maximum(np.hypot(t[:, 0], t[:, 1]), 1e-12)[:, None]
    return np.stack([-t[:, 1], t[:, 0]], -1)


def _cream_line(c, lit_sd, pts, radii, *, k=0.3, shift=0.3, inset_px=0.8):
    """A cream line along the lit band's middle (colour tiers: the hot core, <= 10 % of the stroke - T2 near-white)."""
    pts = np.asarray(pts, np.float64)
    radii = np.asarray(radii, np.float64)
    lp = pts + _normals(pts) * (shift * radii)[:, None]
    return np.maximum(_stroke(c, lp, k * radii, pad=0.05), lit_sd + c.px(inset_px))


EDGE_DRAWN_PX = 1.3         # the dark hairline beside a lit band, in DRAWN px at gameplay (R1 ring at the drawn size)


def _edge_inset(size, size_studs, floor=1.2):
    """Texture px that keep a lit band off the silhouette by EDGE_DRAWN_PX at the Size the texture is drawn for
    (2 x Size x 22.4 px wide, PLAYBOOK 0.3): a lit band that touches the edge gives the sky ring 1.4:1 pixels there
    (rarity bodies sit at 1.0-1.4:1 against the sky, 6.2), so the outer ring falls under R1's 0.60."""
    if not size_studs:
        return floor * size / 256.0
    return max(floor * size / 256.0, EDGE_DRAWN_PX * size / (2.0 * px.GAMEPLAY_PPS * float(size_studs)))


def _spindle_pts(c, length, half_w, *, head=0.55, tip_px=1.0, cy=0.0, x0=None, n=41):
    """(points, radii) of a spindle along +X: widest at `head` of its length (0.5 = symmetric; > 0.5 = the head
    leads toward +X), both ends tapering to tip_px, sides concave near the tips."""
    x0 = -length / 2 if x0 is None else x0
    s = np.linspace(0, 1, n)
    w = np.where(s < head, np.sin(0.5 * np.pi * np.clip(s / head, 0, 1)) ** 1.35,
                 np.cos(0.5 * np.pi * np.clip((s - head) / (1 - head), 0, 1)) ** 1.2)
    rad = np.maximum(half_w * w, c.px(tip_px))
    return np.stack([x0 + length * s, np.full_like(s, cy)], -1), rad


def _spindle(c, length, half_w, **kw):
    pts, rad = _spindle_pts(c, length, half_w, **kw)
    return _stroke(c, pts, rad)


def _edge_px(size, size_studs, drawn=px.INK_LINE_PX, floor=1.2):
    """Texture px of a lit-first shape's ink line: `drawn` px at gameplay at the Size it is drawn for (2 x Size x
    22.4 px wide, PLAYBOOK 0.3; PX.rimPx wants >= 1 px), never under `floor` px of a 256 px frame."""
    f = floor * size / 256.0
    return f if not size_studs else max(f, px.ink_line_px(size_studs, size, drawn))


LINE_LIFT_PX = 1.2          # a held line under this many texture px stops (the line lifts off a thin arm or tip): a
                            # thinner line is only anti-aliasing, and its dark colour bled under alpha 0 mips
                            # into a dark fringe (vfxcheck T5 fringe: 0.05-0.74 with no stop, 0.000-0.005 at 1.0)


def _lit_inside(c, sd, edge_px, k=px.LINE_CAP, lift_px=None):
    """The lit region of a lit-first shape (hi-res SDF, <= 0 inside the colour): everything deeper than its ink line,
    edge_px texture px held to k x the local half-thickness (core.cap_line), so a thin part keeps 1 - k of its width
    in colour and a fat part keeps the full line (PX.ink). Where the held line would be under lift_px texture px it
    stops: the thin part is all colour, to its edge."""
    w = px.cap_line(c, sd, sd + c.px(edge_px), k) - sd
    return (sd + np.where(w >= c.px(LINE_LIFT_PX if lift_px is None else lift_px), w, 0.0)).astype(np.float32)


STROKE_UNDER = 0.2          # a stroke's dark under-band: this share of its width on the shadow side (the chrome
                            # approach, Slashes-01: a dark band beside a light band), with the hairline of
STROKE_HAIR = 0.2           # ... _lit_inside held to this share of the local half-thickness on the lit side: the
                            # colour keeps >= 0.7 of a stroke (g2r2 judges: body >= 0.55, dark <= 0.30)


def _under(c, lit, sd, pts, radii, *, under=STROKE_UNDER, side=1.0):
    """`lit` (a lit region inside the silhouette, as _lit_inside gives) minus the dark under-band of one stroke
    sd = _stroke(pts, radii): the `under` share of the stroke's width on its -normal side (side -1: the +normal
    side) stays dark. Returns the new lit SDF."""
    pts = np.asarray(pts, np.float64)
    radii = np.asarray(radii, np.float64)
    lp = pts + side * _normals(pts) * (under * radii)[:, None]
    body = _stroke(c, lp, np.maximum((1.0 - under) * radii, 0.0), pad=0.05)
    return np.maximum(lit, np.minimum(-sd, body))


STREAK_EDGE_SIZE = 1.0      # the Size a streak's ink line is sized for when none is given (streaks play at 0.3-1.6)
STREAK_ASPECT_MIN = 14.0    # PLAYBOOK 2.3: spindles are 15-30:1; g2r2: a 10:1 streak with an ink body read as a slab


@generator("sugar_streak", lint="crisp", roles=("kit.sugar_streak",))
def sugar_streak(seed: int = 0, size: int = 256, layout: str = "None", style: str = "spindle", tier: str = None,
                 aspect: float = 16.0, size_studs: float = STREAK_EDGE_SIZE):
    """Sugar streak (kit #5, PLAYBOOK 2.3): drawn long along +X for VelocityParallel (E2), hard edges, tapered tips.
    LIT-FIRST (PX.ink; the chrome approach of 19#9 / Slashes-01, a dark band beside a light band): the streak is the
    tier body (grey 1.0 = the tint) with a dark under-band along its lower side (STROKE_UNDER of the width: ink
    #0B0820, or grey 0.05 = the tint's near-black, PLAYBOOK 6.2), a hairline on its upper side and, on colour tiers,
    a cream centre line; the tips stay lit. A streak is a few px thick on screen, so its dark read is the twin. style:
      spindle - aspect 15-30 (default 16; under 14 is refused: a stubby streak reads as a capsule), symmetric;
      comet   - the belly leads toward +X (meta lead '+X'), for converging or speed streaks;
      lens    - a lens line, aspect >= 90 (draw it at size 512 so the line keeps a few px; its own minimum Size is
                large: a lens line is a big-Size accent);
      dashes  - one streak broken into 4 dashes of falling length (Slash-Impact-01: the line and the specks).
    size_studs: the Size it is drawn for (default STREAK_EDGE_SIZE 1.0: pass the layer's Size); under the Size where
    the baked dark band is >= 1 px at gameplay the sidecar declares a 1.2x ink motion twin (a same-size dark copy
    emitted with it, L3): that twin, not the texture, is the streak's dark read. A streak is a support layer: its
    sky_read is reported, never required (R1 applies to hero and symbol layers)."""
    _, g = _grid(layout, ("None",))
    size = _check_size(size, g)
    aspect = float(aspect)
    lo = 90.0 if style == "lens" else STREAK_ASPECT_MIN
    if not lo <= aspect <= 400:
        raise ValueError(f"aspect {aspect}: " + ("lens lines are >= 90:1" if style == "lens" else
                         f"streaks are {STREAK_ASPECT_MIN:g}-400:1 (PLAYBOOK 2.3: 15-30:1; a stubbier streak reads as "
                         "a capsule - widen the ribbon in the recipe with Squash or Size, not here)"))
    roles = _glint_roles(tier)
    colour = tier is not None
    c = px.Canvas(size)
    L = 2 * px.SPAN
    hw = L / aspect / 2
    rng = np.random.default_rng(seed)
    if style in ("spindle", "lens"):
        strokes = [_spindle_pts(c, L, hw, head=0.5)]
        lead = "none (symmetric)"
    elif style == "comet":
        strokes = [_spindle_pts(c, L, hw, head=0.72)]
        lead = "+X"
    elif style == "dashes":
        lens = np.array([0.46, 0.24, 0.14, 0.07]) * (1 + 0.08 * (rng.random(4) - 0.5))
        gaps = 0.035
        x = -L / 2
        strokes = []
        for i, f in enumerate(lens):
            ln = f * L / lens.sum() * (1 - gaps * 3)
            strokes.append(_spindle_pts(c, ln, hw * (1.0 - 0.14 * i), head=0.62, x0=x, n=25))
            x += ln + gaps * L
        lead = "+X (the longest dash leads)"
    else:
        raise ValueError("style: spindle, comet, lens or dashes")
    layers_d, layers_l, layers_c = [], [], []
    edge = _edge_px(size, size_studs or STREAK_EDGE_SIZE)
    for pts, rad in strokes:
        sd = _stroke(c, pts, rad)
        lit = _under(c, _lit_inside(c, sd, edge, STROKE_HAIR), sd, pts, rad)
        layers_d.append(sd)
        layers_l.append(lit)
        if colour and style != "lens":
            layers_c.append(_cream_line(c, lit, pts, rad, k=0.1, shift=0.3, inset_px=1.0))
    layers = [(px.union(*layers_d), roles["dark"]), (px.union(*layers_l), roles["light"])]
    if layers_c:
        layers.append((px.union(*layers_c), roles["cream"]))
    tex = _paint(c, layers, colour, snap=True, nested=True)
    tex.meta.update(kind="sprite", axis="x")
    return _stamp(tex, lint="crisp", grid=1, tint=_default_tint(tier), roles=("kit.sugar_streak",), lead=lead,
                  aspect=aspect, size_studs=size_studs, twin_kind="motion", auto_twin=True,
                  ink_line="lit body (%s) + a dark under-band of %g of the width" % (
                      "tier body, cream line" if colour else "the tint", STROKE_UNDER),
                  orientation="VelocityParallel, Rotation 0 (+-10), Squash for length")


# ------------------------------------------------------------------------------------------
# Crescents and swooshes (PLAYBOOK 2.7; kit #9 ribbon-candy swoosh)
# ------------------------------------------------------------------------------------------
def _arc_pts(R, t0, t1, n=None, drift=0.0, cx=0.0, cy=0.0):
    """(points, s) along the arc from angle t0 to t1 (radians, CCW); drift pushes it outward by drift x s."""
    n = n or max(4, int(math.degrees(abs(t1 - t0)) / 2.5) + 2)
    s = np.linspace(0, 1, n)
    t = t0 + (t1 - t0) * s
    r = R + drift * s
    return np.stack([cx + r * np.cos(t), cy + r * np.sin(t)], -1), s


def _arc_stroke(c, cx, cy, R, t0, t1, radii_fn, n=None, drift=0.0):
    """A stroke along the arc from angle t0 to t1 (radians, CCW): radii_fn(s) gives the radius at s = 0 (t0)
    .. 1 (t1). drift pushes the arc outward by drift x s (a swoosh opens as it travels)."""
    pts, s = _arc_pts(R, t0, t1, n, drift, cx, cy)
    return _stroke(c, pts, np.maximum(radii_fn(s), c.px(0.6)))


# Sweep keys per used frame (PLAYBOOK 2.16 pipeline B brief for #9, and 62#7 [A]: the arc sweeps in over 4 frames,
# peaks at frame 3-4, keeps turning while the tail catches up, then frays from both ends over the last frames
# (129#2); 4 empty frames). fray: the erosion level of _fray_keep per frame (one fixed noise per strand).
_SWOOSH = {
    "head": (0.05, 0.52, 0.86, 1.0, 1.05, 1.09, 1.12, 1.14, 1.155, 1.165, 1.172, 1.177),
    "tail": (0.0, 0.0, 0.02, 0.06, 0.13, 0.22, 0.32, 0.42, 0.5, 0.57, 0.63, 0.68),
    "width": (0.42, 0.86, 1.0, 1.0, 0.96, 0.92, 0.87, 0.82, 0.78, 0.74, 0.7, 0.66),
    "fray": (0, 0, 0, 0, 0, 0, 0, 0.13, 0.26, 0.38, 0.49, 0.6),
}
_SWOOSH_STRANDS = ((0.0, 0.0, 1.0, 1.0), (0.115, 0.12, 0.8, 0.48), (0.19, 0.34, 0.7, 0.3))   # (dr, lo, hi, width)
SWOOSH_UNDER = 0.14         # the main strand's dark under-band (share of its width, on the outer side)
SWOOSH_HAIR = px.LINE_CAP   # the ink line round every strand / its local half-thickness (1 px at gameplay on a
                            # strand >= 7 px wide; default width 0.14 [g2r2: 0.075 left a 10 px strand at Size 3])
SWOOSH_HL = 0.13            # the pale highlight strand's radius / the main strand's (colour-baked sheets): ~13 % of
SWOOSH_HL_AT = 0.62         # its width, centred this share of the radius toward the inner edge
SWOOSH_HL_LUMA = 0.14       # the highlight is the body lifted by this much luma toward cream (never near-white)
SWOOSH_UNDERCOPY = 0.35     # the under-copy's SizeScale is 1 + this x width / arc radius: the dark copy shows about a
                            # third of the strand's half-width outside the arc (1.04-1.07; the library pair is +9 %,
                            # turned -11 deg, behind the bright arc: compose energy.slash). A 1.2x copy of an arc is
                            # a detached second arc: R1 outline 0.39-0.60 at Size 2.3 against 0.56-0.75 at 1.06
SWOOSH_UC_VIEW = 0.8        # the under-copy's peak opacity (L3: 0.5-0.8)


def _swoosh_main_r(ws):
    """The main strand's radius along s (0 = tail .. 1 = head): a hairline tail, the belly at 0.7 of the length,
    then a taper to a point at the head (PLAYBOOK 2.7: tips taper to 1 px)."""
    def f(s):
        s = np.clip(s, 0, 1)
        return ws * np.where(s < 0.7, (s / 0.7) ** 1.35, np.clip(1 - (s - 0.7) / 0.3, 0, 1) ** 1.1)
    return f


def _swoosh_sd(c, i, *, a0, full, R, W, noises, rng, chrome=False):
    """The ribbon swoosh at used frame i: a thick-to-thin main strand (hairline tail, pointed head) with two
    thinner strands inside it, two trailing flecks of different size just behind the tail (frames 1-6), and from
    frame 7 a fray from both ends: one fixed noise per strand read at the absolute angle, so the pieces erode frame
    by frame (129#2) instead of switching to new dashes. Returns (all strands, [(strand sd, radii-ok)] per strand,
    main strand sd, main points, main radii) - chrome paints bands inside the main strand."""
    K = _SWOOSH
    H = a0 + full * K["head"][i]
    T = a0 + full * K["tail"][i]
    ws = K["width"][i] * W
    u = K["fray"][i]
    drift = 0.035 * i / 11.0
    main_r = _swoosh_main_r(ws)
    if i == 0:                  # the birth frame: a sliver of the head only (U2.3(b): <= 2 % of the peak)
        head = _arc_stroke(c, 0.0, 0.0, R, H - full * 0.06, H, lambda s: ws * 0.4 * np.sin(np.pi * s) ** 0.7, n=8)
        return head, [head], head, None, None
    out, parts, main = None, [], (None, None, None)
    for k, (dr, lo, hi, wf) in enumerate(_SWOOSH_STRANDS):
        t0, t1 = T + (H - T) * lo, T + (H - T) * hi
        if t1 - t0 < 1e-3:
            continue
        pts, s = _arc_pts(R - dr, t0, t1, drift=drift)
        radii = main_r(s) if k == 0 else ws * wf * np.sin(np.pi * np.clip(s, 0, 1)) ** 0.85
        if u > 0:
            ang = (t0 + (t1 - t0) * s - a0) / (full * 1.2)          # the absolute place along the sweep
            keep = _fray_keep(s, u, noises[k](ang))
            radii = radii * (1 - 0.3 * u)
            d = _frayed(c, pts, radii, keep)
        else:
            d = _stroke(c, pts, np.maximum(radii, c.px(0.6)))
        if d is None:
            continue
        parts.append(d)
        if k == 0:
            main = (d, pts, radii)
        out = d if out is None else np.minimum(out, d)
    if 1 <= i <= 6:             # two trailing flecks just behind the tail, the second smaller and farther
        off = full * rng.uniform(0.012, 0.025)
        for rr, ln in ((rng.uniform(0.22, 0.3), rng.uniform(0.04, 0.06)), (rng.uniform(0.1, 0.15), rng.uniform(0.015, 0.03))):
            t1 = T - off
            d = _arc_stroke(c, 0.0, 0.0, R, t1 - full * ln, t1,
                            lambda s, rr=rr: ws * rr * np.sin(np.pi * s) ** 0.6 + c.px(0.7), n=8)
            parts.append(d)
            out = d if out is None else np.minimum(out, d)
            off += full * (ln + rng.uniform(0.03, 0.06))
    if out is None:
        out = np.full(c.X.shape, FAR, np.float32)
    return out, parts, main[0], main[1], main[2]


@generator("ribbon_swoosh", lint="crisp", layout="4x4", mode="OneShot", roles=("kit.ribbon_swoosh",))
def ribbon_swoosh(seed: int = 0, size: int = 256, layout: str = "4x4", style: str = "sweep", tier: str = None,
                  size_studs: float = 3.0, width: float = 0.14, span_deg: float = 190.0,
                  life_min: float = 0.27, life_max: float = 0.35):
    """Ribbon-candy swoosh (kit #9, PLAYBOOK 2.7): a 4x4 OneShot pop sheet - frame 0 is a sliver of the head
    (<= 2 % of the peak), the arc sweeps in over frames 0-3, keeps turning while its hairline tail catches up
    (4-6), then frays from both ends (7-11: one fixed noise per strand, so the pieces erode frame by frame into
    flecks of different lengths); frames 12-15 are empty. Three strands: a thick main strand (hairline tail, a head
    tapered to a point) and two thinner ones inside it; two flecks of different size trail the tail (1-6). Drawn
    face-on, sweeping CCW. Lifetime 0.27-0.35 s keeps 46-59 fps (T6; the library's 86 fps is capped at 60).
    LIT-FIRST ribbon candy (PX.ink; g2r2: the old sheet was 0.74-0.81 ink with a colour sliver and read as an ink
    slab): every strand and fleck is the body colour (grey 1.0 on a tint sheet = the tint; the tier body when
    colour-baked) inside a thin ink line that thins with the strand; the main strand carries its weight as a dark
    under-band along its OUTER side (SWOOSH_UNDER of its width - Slashes-01: a dark band beside a light band, never a
    uniform outline round every strand) and, colour-baked, a pale highlight strand along its inner, leading edge
    (SWOOSH_HL of its width: bake it per tier with tier=, so the highlight is not tinted). Every tip tapers to a
    hairline; the frayed pieces of the last frames keep their colour. No outline file.
    The read on the pastel sky (R1, when the swoosh is the hero) is the UNDER-COPY the sidecar declares (meta twin,
    kind motion): the same sheet in the darkest shade, SizeScale 1.04-1.07 (SWOOSH_UNDERCOPY), ZOffset -0.2, peak
    opacity 0.8, emitted with the lit layer. A lit ribbon alone measures R1 outline 0.31-0.43: no ink share under
    PX.ink puts a 2 px band round a tapered strand.
    style 'sweep' (default) or 'chrome' (the round-2 name of the same drawing)."""
    _, g = _grid(layout, ("4x4",))
    size = _check_size(size, g)
    if style not in ("sweep", "chrome"):
        raise ValueError("style: sweep (baked dark band; 'chrome' is the same drawing)")
    if not 120 <= span_deg <= 240:
        raise ValueError("span_deg 120-240 (the arc spans 70-90 % of the frame)")
    rng = np.random.default_rng(seed)
    a0 = math.radians(200.0 + rng.uniform(-8, 8))
    full = math.radians(span_deg)
    noises = [_noise_fn(np.random.default_rng(seed * 13 + k + 1), 3.0, 6.0) for k in range(len(_SWOOSH_STRANDS))]
    colour = tier is not None
    roles = _glint_roles(tier)       # dark: grey 0.05 (the tint's near-black, 6.2) or ink; light: grey 1.0 or the body
    edge = _edge_px(size, size_studs)
    hl_fill = _lift(roles["light"], min(0.9, float(_lum(roles["light"])) + SWOOSH_HL_LUMA)) if colour else None
    frames = []
    for i in range(12):
        c = px.Canvas(size)
        R = px.SPAN - width - 0.06
        sd, parts, msd, mpts, mrad = _swoosh_sd(c, i, a0=a0, full=full, R=R, W=width, noises=noises,
                                                rng=np.random.default_rng(seed * 31 + i), chrome=True)
        if not (sd <= 0).any():
            frames.append(px.Tex.empty(size, colour=colour))
            continue
        lit = _lit_inside(c, sd, edge, SWOOSH_HAIR)          # every strand, fleck and frayed piece keeps its colour
        layers = [(sd, roles["dark"])]
        hl = None
        if msd is not None and mpts is not None:
            # the main strand: a dark under-band along its outer side (the arc's centre is the origin, so the radial
            # direction is the outer normal), and colour-baked a pale highlight strand along its inner edge
            n_ = np.asarray(mpts)
            mrad = np.asarray(mrad, np.float64)
            nrm = n_ / np.maximum(np.hypot(n_[:, 0], n_[:, 1]), 1e-9)[:, None]
            body = _stroke(c, n_ - nrm * (SWOOSH_UNDER * mrad)[:, None], np.maximum((1 - SWOOSH_UNDER) * mrad, 0.0),
                           pad=0.03)
            lit = np.maximum(lit, np.minimum(-msd, body))
            wide = mrad * c.unit_px >= 4.0                   # the highlight only where the strand is >= 8 px wide
            if hl_fill is not None and wide.any():
                hl = np.maximum(_stroke(c, n_ - nrm * (SWOOSH_HL_AT * mrad)[:, None],
                                        np.where(wide, SWOOSH_HL * mrad, 0.0), pad=0.03), lit + c.px(1.0))
        layers.append((lit, roles["light"]))
        if hl is not None:
            layers.append((hl, hl_fill))
        frames.append(_paint(c, layers, colour, snap=True, nested=True))
    frames += [px.Tex.empty(size, colour=colour) for _ in range(4)]
    sh = px.sheet(frames, 4, mode="OneShot", lint="crisp")
    uc = _twin("motion", size_studs, tier, ratio=round(1.0 + SWOOSH_UNDERCOPY * width / (px.SPAN - width - 0.06), 3),
               view=SWOOSH_UC_VIEW)
    uc.update(role="under-copy", ZOffsetDelta=-0.2,
              why="the swoosh's read on the sky (R1): the same sheet in the darkest shade, a little larger, behind "
                  "the lit arc (the library's swoosh pair: +9 %, turned -11 deg). Not a rimPx twin: the baked line is "
                  "the edge",
              sync="same Size curve, Lifetime, Rotation, flipbook settings and emit time as the lit layer")
    return _stamp(sh, lint="crisp", grid=4, life=(life_min, life_max), tint=_default_tint(tier), twin=uc,
                  roles=("kit.ribbon_swoosh",), style=style, size_studs=size_studs, edgeFrames=_edge_frames(frames),
                  sheet_type="pop", used=12,
                  ink_line="lit strands inside a thin ink line; a dark under-band of %g on the main strand's outer "
                           "side%s" % (SWOOSH_UNDER, "; a pale highlight strand on its inner edge" if colour else ""),
                  orientation="VelocityPerpendicular or FacingCamera; copies in a 40-65 deg window")


# ------------------------------------------------------------------------------------------
# Lightning: the sugar crackle (PLAYBOOK 2.8; kit #14, Mythic only)
# ------------------------------------------------------------------------------------------
def _kink(pts, rng, amt=(0.15, 0.35), min_len=0.0, prob=1.0):
    """Lightning kinks: every segment longer than `min_len` (with probability `prob`) gets one sharp corner at a
    random point 30-70 % along it, pushed sideways by amt x its length. Signs mostly alternate, so the bolt
    zigzags irregularly; the segments stay straight (a smooth wobble reads as a worm, not a bolt)."""
    p = np.asarray(pts, np.float64)
    out, sign = [p[0]], 1.0 if rng.random() < 0.5 else -1.0
    for a, b in zip(p[:-1], p[1:]):
        d = b - a
        L = math.hypot(*d)
        if L > min_len and rng.random() < prob:
            nrm = np.array([-d[1], d[0]]) / max(L, 1e-9)
            sign = -sign if rng.random() < 0.8 else sign
            out.append(a + d * rng.uniform(0.3, 0.7) + nrm * L * rng.uniform(*amt) * sign)
        out.append(b)
    return np.asarray(out)


def _jag(pts, rng, fine=True):
    """Kinks at three scales (Lighting-03, 124#1): big direction changes, then mid kinks, then the small jag every
    ~1-2 stroke widths that makes a line read as a spark, not a vine."""
    p = _kink(pts, rng, (0.16, 0.34))
    p = _kink(p, rng, (0.12, 0.28), min_len=0.12, prob=0.75)
    if fine:
        p = _kink(p, rng, (0.1, 0.22), min_len=0.05, prob=0.8)
    return p


def _arc_anchors(rng, th0, sweep, r, rlo=0.4, rhi=0.74, closed=False):
    th, pts = th0, []
    while th < th0 + sweep - 1e-6:
        pts.append((r * math.cos(th), r * math.sin(th)))
        th += math.radians(rng.uniform(28, 55))
        r = float(np.clip(r + rng.normal(0, 0.06), rlo, rhi))
    if closed:
        pts.append(pts[0])
    else:
        pts.append((r * math.cos(th0 + sweep), r * math.sin(th0 + sweep)))
    return pts


def _fork(rng, src, j, outward=0.65, steps=(2, 5), step=(0.07, 0.15)):
    """An angular fork from corner j of src: 2-4 straight legs, each turning 25-50 deg the other way."""
    p = np.asarray(src[j], np.float64).copy()
    ang = math.atan2(p[1], p[0]) + (0 if rng.random() < outward else math.pi) + rng.uniform(-0.6, 0.6)
    fork, sgn = [p.copy()], 1.0
    for _k in range(int(rng.integers(*steps))):
        sgn = -sgn
        ang += sgn * math.radians(rng.uniform(25, 50))
        p = p + rng.uniform(*step) * np.array([math.cos(ang), math.sin(ang)])
        fork.append(p.copy())
    return _kink(np.asarray(fork), rng, (0.08, 0.2), min_len=0.05, prob=0.7)


def _bolt_paths(rng, shape, band=None, th0=None):
    """A tangle of bolts around an empty centre (Lighting-03, 124#1, 207#1). Returns [(corners, weight, kind)]:
      trunk  - the main channel on a wandering arc (anchors every 28-55 deg), weight 1; band: its radius band
               (+-0.07; default 0.5-0.6), th0: where it starts (default random) - a variant set gives every cell
               its own band and start, so the cells do not repeat one ring (round-2: variant IoU 0.17-0.30);
      arc    - (noodle) a second channel on the other side of the trunk's band (Lighting-03's tangle), met by the
               forks, weight 0.75;
      double - a thin strand that departs from the trunk and rejoins it (124#1's hollow double line), weight 0.36;
      fork   - 6-9 thin angular forks off the channels, outward or inward, weight 0.4 at the root.
    The channels kink at two scales (big turns, mid kinks), the thin members at three (plus the small jag); the
    channels carry the weight, the thin members the tangle."""
    th0 = rng.uniform(0, 2 * math.pi) if th0 is None else th0
    loop = shape == "loop"
    sweep = 2 * math.pi if loop else math.radians(rng.uniform(200, 260))
    if band is None:
        main = _jag(_arc_anchors(rng, th0, sweep, rng.uniform(0.5, 0.6), closed=loop), rng, fine=False)
        ab = 0.36
    else:
        main = _jag(_arc_anchors(rng, th0, sweep, rng.uniform(band - 0.07, band + 0.07), band - 0.07, band + 0.07,
                                 closed=loop), rng, fine=False)
        ab = 0.3 if band >= 0.5 else 0.66
    paths = [(main, 1.0, "trunk")]
    if not loop:
        th1 = th0 + sweep * rng.uniform(0.3, 0.55)
        arc = _arc_anchors(rng, th1, math.radians(rng.uniform(120, 180)), rng.uniform(ab - 0.05, ab + 0.05),
                           ab - 0.08, ab + 0.08)
        paths.append((_jag(arc, rng, fine=False), 0.75, "arc"))
    n = len(main)
    if n > 10:
        a = int(rng.integers(n // 5, max(n // 5 + 1, n // 2)))
        b = int(min(n - 1, a + rng.integers(max(4, n // 6), max(5, n // 3))))
        seg = main[a:b + 1].copy()
        tang = np.gradient(seg, axis=0)
        nrm = np.stack([-tang[:, 1], tang[:, 0]], -1) / np.maximum(np.hypot(*tang.T), 1e-9)[:, None]
        bulge = np.sin(np.linspace(0, math.pi, len(seg)))[:, None]
        off = rng.uniform(0.15, 0.2) * (1 if rng.random() < 0.5 else -1)   # clear of the trunk (r <= 0.072): a hollow
        paths.append((_kink(seg + nrm * off * bulge, rng, (0.1, 0.25), min_len=0.05, prob=0.7), 0.36, "double"))
    chans = [q for q, _, kd in paths if kd in ("trunk", "arc")]
    for _ in range(int(rng.integers(6, 10))):
        src = chans[int(rng.integers(0, len(chans)))]
        paths.append((_fork(rng, src, int(rng.integers(1, len(src) - 1))), 0.4, "fork"))
    allp = np.concatenate([q for q, _, _ in paths])        # keep inside the frame margin (the halo needs room)
    m = np.abs(allp).max()
    lim = px.SPAN - 0.16
    if m > lim:
        paths = [(q * lim / m, f, kd) for q, f, kd in paths]
    return paths


def _bolt_profile(corners, step, rng, kind, *, closed=False):
    """Points every `step` units along a bolt and a width factor per point. The channels (trunk, arc) swell in
    their middle and taper to a point at both ends, with a slow irregular throb along them (a closed loop has
    no ends: 2-3 thick stretches and thin ones between); forks start at 0.4 and taper to a point; the double
    strand is thin with pointed ends. So the thick part is the channels' middle and most of the skeleton is thin
    (T3: P90/median >= 2, as Lighting-03's strands are), never a constant tube or a string of beads."""
    q = _resample(corners, step)
    seg = np.hypot(*np.diff(q, axis=0).T)
    arc = np.concatenate([[0.0], np.cumsum(seg)])
    s = arc / (float(arc[-1]) or 1.0)
    if kind in ("trunk", "arc"):
        throb = 0.75 + 0.5 * _noise1d(len(q), rng, 1.2, 2.5, periodic=closed)
        if closed:                                   # a thick stretch per 1.5-2.2 units of loop, so a small loop
            L = float(arc[-1])                       # does not break into short lens blobs (beads on a string)
            k = _noise1d(len(q), rng, max(1.0, L / 2.2), max(1.2, L / 1.5), periodic=True)
            env = 0.22 + 0.78 * np.clip((k - 0.35) / 0.65, 0, 1) ** 1.3
        else:
            env = np.sin(np.pi * np.clip(s, 0, 1)) ** 1.6
        w = env * throb
    elif kind == "fork":
        w = (1 - s) ** 1.3
    else:
        w = np.sin(np.pi * s) ** 0.6
    return q, np.clip(w, 0, 1.2), s


BOLT_SMOOTH = (0.7, 6)      # a thick stretch's centre line is averaged over +-0.7 x its radius, at most +-6 points
                            # (+-0.036 units): its corners round off, the mid kinks (0.1-0.2 units apart) stay


def _turn_thin(q, step, closed=False, reach=0.048):
    """A width factor per point that dips where the path turns sharply over +-`reach` units: 1 up to a 45 deg turn,
    0.65 at 90 deg, 0.3 from 135 deg - a channel thins at its sharp turns, as a bolt kinks (round-2 / round-3: a
    thick stretch starting at a sharp corner or folding back made a fat round 'heel' or 'thumb' end)."""
    n = len(q)
    m = max(1, int(round(reach / step)))
    idx = np.arange(n)
    if closed:
        a, b = q[(idx - m) % (n - 1)], q[(idx + m) % (n - 1)]
    else:
        a, b = q[np.maximum(idx - m, 0)], q[np.minimum(idx + m, n - 1)]
    d0, d1 = q - a, b - q
    ang = np.abs((np.arctan2(d1[:, 1], d1[:, 0]) - np.arctan2(d0[:, 1], d0[:, 0]) + np.pi) % (2 * np.pi) - np.pi)
    f = np.clip(1 - 0.7 * np.clip(ang - np.pi / 4, 0, None) / (np.pi / 2), 0.3, 1)
    k = np.ones(2 * m + 1) / (2 * m + 1)                 # hold the dip's depth over +-reach, then ease it in and out
    fp = np.concatenate([f[-2 * m - 1:-1], f, f[1:2 * m + 1]]) if closed else np.pad(f, 2 * m, mode="edge")
    fp = ndimage.minimum_filter1d(fp, 2 * m + 1)
    return np.convolve(fp, k, mode="valid")[m:-m]


def _smooth_thick(q, r, step, closed=False):
    """The centre line averaged over a window of about its own radius per point: the fine jag (a few px) stays on
    the thin members, and the thick stretches get a clean outline. Round-2: jag bumps smaller than the stroke made
    skeleton spurs whose tips were 33-38 px wide - they read as knob or matchstick ends."""
    n = len(q)
    k = np.minimum(np.round(BOLT_SMOOTH[0] * np.asarray(r) / step).astype(int), BOLT_SMOOTH[1])
    idx = np.arange(n)
    if not closed:                                   # the ends stay put (a fork root stays on its channel)
        k = np.minimum(k, np.minimum(idx, n - 1 - idx))
    k = np.clip(k, 0, n // 4)
    K = int(k.max())
    if K == 0:
        return q
    qp = np.concatenate([q[-K - 1:-1], q, q[1:K + 1]]) if closed else np.pad(q, ((K, K), (0, 0)), mode="edge")
    cs = np.concatenate([[[0.0, 0.0]], np.cumsum(qp, axis=0)])
    lo, hi = idx + K - k, idx + K + k + 1
    return (cs[hi] - cs[lo]) / (2 * k + 1)[:, None]


CRACKLE_BANDS = (0.34, 0.46, 0.58, 0.7)    # the trunk's radius band per cell (a shuffled order per seed)
CRACKLE_TRIES = 16          # candidate tangles per cell: the one least like the other cells is kept
CRACKLE_IOU = 0.08          # accept a candidate at once when its IoU with every earlier cell is under this
CRACKLE_BOX = (0.2, 0.25)   # 2.8: the lines cover 20-25 % of their box
CRACKLE_CORE = 0.17         # the cream core's radius / the channel's: T2 near-white <= 0.10
CRACKLE_GLOW_LUMA = 0.86    # the halo: the tier body lifted toward cream, so it lightens the pastel sky (a glow)
CRACKLE_GLOW = 0.26         # the halo's skirt stays under this (the variant IoU masks read alpha >= 0.3)
CRACKLE_EDGE_SIZE = 2.0     # the Size the deep edge beside the lit band is sized for when none is given


def _bolt_set(rng, shape, stroke, step, floor, band=None, th0=None):
    """One cell's tangle: [(centre line, radii, kind, weight)] with the thick stretches smoothed (_smooth_thick).
    A fork is never wider at its root than 0.8 x the channel where it leaves it (round-2: a 0.4-weight fork leaving
    a thin stretch of the channel made a bulb - a knob - at the junction)."""
    out = []
    for corners, f, kind in _bolt_paths(rng, shape, band, th0):
        closed = shape == "loop" and kind == "trunk"
        q, wf, s = _bolt_profile(corners, step, rng, kind, closed=closed)
        if kind in ("trunk", "arc"):
            wf = wf * _turn_thin(q, step, closed)
        r = np.maximum(stroke * f * wf, floor)
        if kind == "fork":
            cq = np.concatenate([o[0] for o in out if o[2] in ("trunk", "arc")])
            cr = np.concatenate([o[1] for o in out if o[2] in ("trunk", "arc")])
            root = cr[int(np.argmin(np.hypot(*(cq - q[0]).T)))]
            r = np.maximum(r * min(1.0, 0.8 * root / r[0]), floor)
        out.append((_smooth_thick(q, r, step, closed), r, kind, wf * f))
    return out


def _bolt_mask(paths, skirt, px_=512):
    """Coarse masks of a tangle drawn with cv2 at px_ px: the strokes (box coverage) and the strokes grown by
    `skirt` units (the halo's alpha >= 0.3 skirt: the variant IoU), read before any cell is drawn."""
    import cv2
    m = np.zeros((px_, px_), np.uint8)
    u = px_ / 2.0
    for q, r, _kind, _w in paths:                    # a disc per point (1/8 px precision): the tapered stroke
        P = np.round(8 * np.stack([q[:, 0] * u + u, u - q[:, 1] * u], -1)).astype(np.int64)
        R = np.round(8 * np.maximum(r * u, 0.9)).astype(np.int64)
        for (x, y), rr in zip(P, R):
            cv2.circle(m, (int(x), int(y)), int(rr), 1, -1, cv2.LINE_8, 3)
    g = max(1, int(round(skirt * u)))
    grown = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * g + 1, 2 * g + 1)))
    return m.astype(bool), grown.astype(bool)


def _box_cov(m):
    ys, xs = np.nonzero(m)
    return float(m.sum() / max(1, (xs.max() - xs.min() + 1) * (ys.max() - ys.min() + 1))) if len(xs) else 0.0


def _iou(a, b):
    u = (a | b).sum()
    return float((a & b).sum() / u) if u else 0.0


@generator("sugar_crackle", lint="haloed,variant", layout="2x2", mode="Random", roles=("kit.sugar_crackle",))
def sugar_crackle(seed: int = 0, size: int = 512, layout: str = "2x2", style: str = "ink", tier: str = "mythic",
                  shape: str = "noodle", stroke: float = 0.06, blank: int = 0, halo: float = 0.42,
                  size_studs: float = None):
    """Sugar crackle (kit #14, PLAYBOOK 2.8; Mythic only, <= 0.2 s, <= 2 bursts): a 2x2 variant set, every cell a
    new tangle of bolts around an empty centre - a main channel on the cell's own radius band and start angle and
    (noodle) a second channel on the other side of that band, a thin strand that departs and rejoins
    (124#1's hollow double line), 6-9 thin angular forks no wider at the root than the channel they leave. The
    channels kink at two scales (big turns, mid kinks: straight runs and sharp corners, a bolt, not a worm); the
    thin members add the small jag. The channels swell in their middle and THIN at their sharp turns (_turn_thin);
    the fine jag is smoothed out of the thick stretches (_smooth_thick); every free end tapers to a point (round
    2: 33-38 px knob ends). P90/median stroke >= 2 (T3; Lighting-03). Each cell is the least alike of CRACKLE_TRIES
    candidate tangles (IoU vs the other cells, 124#1: 0.03) whose lines cover 20-25 % of their box (2.8). 512 px
    cells (a 1024 sheet): 2.8 judges bolt strokes at >= 256 px.
    Candy layers (2.8: 'a white core, a rarity halo and a deep rim'):
      a halo of the tier body lifted toward cream (it lightens the pastel sky, a glow): a lip up to `halo` (< 0.5)
        at the edge and a skirt under CRACKLE_GLOW reaching ~2.5 channel widths (kind haloed: R1 is read on the
        stroke, alpha >= 0.5),
      style 'ink' (default): an ink stroke (grey 0.05 on a tint sheet) - the part that reads on the pastel sky
        (Black Flash, E9) - with a tier-body lit band inside the fat stretches (the edge kept >= EDGE_DRAWN_PX at
        the drawn Size) and a cream core line (CRACKLE_CORE of the channel) that swells and tapers WITH the channel,
        pointed at both ends: a hot channel, not a wine-coloured vein (round 2). BLACK LIGHTNING BY DESIGN: its
        lint kind carries `ink`, so PX.ink is N/A (a hairline bolt has no room for a colour body under Size 4-6);
        it is Mythic only, <= 0.2 s, <= 2 bursts, never a body or a hero;
      style 'bright': the channels a tier body inside a thin deep rim, the thin members body only, with the
        cream core line (for the dim plate: on the bare sky only the rim reads; PX.rimPx finds no dark edge).
    shape 'noodle' (open arcs) or 'loop' (a closed jagged loop, Lighting-02). stroke: the channel's peak half-width
    in units. blank: 1 leaves one cell empty (flicker, 122#1). size_studs: the Size it is drawn for (default: its
    own minimum, ~1.9).
    FlipbookMode Random at 20-30 fps, or FlipbookFramerate 0 + StartRandom for one bolt per particle."""
    _, g = _grid(layout, ("2x2",))
    size = _check_size(size, g)
    if style not in ("ink", "bright"):
        raise ValueError("style: ink or bright")
    if shape not in ("noodle", "loop"):
        raise ValueError("shape: noodle or loop")
    if not 0 <= int(blank) <= 1:
        raise ValueError("blank: 0 or 1 empty cell")
    if not 0.2 <= halo < 0.5:
        raise ValueError("halo: peak alpha 0.2-0.49 (kind haloed: the halo stays under 0.5)")
    roles, _ = _roles(tier)
    dark = _glint_roles(tier)["dark"]                    # 'ink': ink (grey 0.05 on a tint sheet) - Black Flash
    glow = roles["body"] if tier is None else _lift(roles["body"], CRACKLE_GLOW_LUMA)   # lighter than the sky
    colour = tier is not None
    step = 0.006
    reach = 5.0 * stroke                                 # the halo: ~2.5 channel widths, a glow skirt, never a band
    rng0 = np.random.default_rng(seed * 101)
    order, base = rng0.permutation(len(CRACKLE_BANDS)), rng0.uniform(0, 2 * math.pi)
    frames, masks, picks = [], [], []
    for k in range(4):
        c = px.Canvas(size)
        edge = c.px(_edge_inset(size, size_studs or CRACKLE_EDGE_SIZE))
        if k >= 4 - int(blank):
            frames.append(px.Tex.empty(size, colour=colour))
            continue
        best = None
        for t in range(CRACKLE_TRIES):
            rng = np.random.default_rng(seed * 101 + k * 7 + 1 + 7919 * t)
            th0 = base + k * math.pi / 2 + rng.uniform(-0.4, 0.4)
            paths = _bolt_set(rng, shape, stroke, step, c.px(0.9), CRACKLE_BANDS[order[k]], th0)
            mk, m = _bolt_mask(paths, 1.5 / 256)
            worst = max([_iou(m, o) for o in masks], default=0.0)
            box = _box_cov(mk)
            miss = max(0.0, CRACKLE_BOX[0] - box, box - CRACKLE_BOX[1])
            score = worst + 2.0 * miss
            if best is None or score < best[0]:
                best = (score, paths, m, worst, box, t)
            if worst < CRACKLE_IOU and miss == 0:
                break
        _, paths, m, worst, box, t = best
        masks.append(m)
        picks.append({"try": t, "iou_max": round(worst, 3), "box": round(box, 3)})
        outer, inner, cores, lits = [], [], [], []
        for q, r, kind, wf in paths:
            outer.append(_stroke(c, q, r, pad=0.04))
            if style == "ink" and kind in ("trunk", "arc"):    # the lit band inside the fat stretches: the deep
                lr = (r - edge) * np.clip((r - edge) / c.px(4.0), 0, 1)   # edge stays >= EDGE_DRAWN_PX drawn
                for a, b in _chunks(lr >= c.px(0.8)):
                    if b - a >= 12:
                        lits.append(_stroke(c, q[a:b], lr[a:b], pad=0.04))
            if style == "bright":                        # the channels: a body inside a thin deep rim
                if kind in ("trunk", "arc"):             # (the thin members are body only: a rim would eat them)
                    rim = np.where(r >= c.px(3.2 * size / 512), c.px(1.6 * size / 512), 0.0)   # none on thin stretches
                    inner.append((_stroke(c, q, r - rim, pad=0.04), None))
                else:
                    inner.append((None, outer[-1]))
            if kind in ("trunk", "arc"):                 # the cream core: along the channel wherever it is >= 8 px,
                on = r >= c.px(4.0)                      # its width a share of the channel's, pointed at both ends
                for a, b in _chunks(on):
                    if b - a >= 12:
                        tt = np.linspace(0, 1, b - a)
                        cr = CRACKLE_CORE * r[a:b] * np.sin(np.pi * tt) ** 0.8
                        cores.append(_stroke(c, q[a:b], np.maximum(cr, c.px(0.3)), pad=0.04))
        o = np.maximum(px.union(*outer), 0)
        halo_cov = np.minimum(halo, CRACKLE_GLOW * np.clip(1 - o / reach, 0, 1) ** 1.6       # the glow skirt
                              + (halo - CRACKLE_GLOW) * np.clip(1 - o / c.px(2.5), 0, 1))    # + a lip at the edge
        layers = [(("cov", halo_cov.astype(np.float32)), glow)]
        if style == "ink":
            layers.append((px.union(*outer), dark))
            if lits:
                layers.append((px.union(*lits), roles["body"]))
        else:
            chan_rim = px.union(*[outer[i] for i, (b, _t) in enumerate(inner) if b is not None])
            body = px.union(*[b if b is not None else t_ for b, t_ in inner])
            layers += [(chan_rim, roles["rim"]), (body, roles["body"])]
        if cores:
            layers.append((px.union(*cores), roles["cream"]))
        frames.append(_paint(c, layers, colour, snap=True))
    kind = "haloed,variant,ink" if style == "ink" else "haloed,variant"     # 'ink': black lightning by design (PX.ink)
    sh = px.sheet(frames, 2, mode="Random", lint=kind)
    sh = _stamp(sh, lint=kind, grid=2, tint=_default_tint(tier), roles=("kit.sugar_crackle",),
                size_studs=size_studs, cells_mode="all", style=style, shape=shape, halo=halo,
                framerate="20-30 (Random) or 0 + StartRandom",
                variants=picks, variant_rule="IoU < %g with every other cell where it can; box cover %g-%g"
                % (CRACKLE_IOU, CRACKLE_BOX[0], CRACKLE_BOX[1]),
                orientation="FacingCamera, random rotation 360; Squash flicker 0.8 -> -0.19 -> 0.9 (2.8)")
    if style == "bright":                               # the plate it is meant for: CandyDim under the reveal
        sh.meta["dim_read"] = sky_read(sh, tint=_default_tint(tier), plate=px.DIM)
        sh.meta["plate_note"] = "bright reads on CandyDim (dim_read); on the bare sky use style 'ink' (sky_read)"
    return sh


# ------------------------------------------------------------------------------------------
# The candy-stripe ray sheet (PLAYBOOK 2.9; kit #10)
# ------------------------------------------------------------------------------------------
def _lum(rgb):
    """Rec.601 luma, the value protex.measure bands on (T2)."""
    r, g, b = np.asarray(rgb, np.float32)
    return 0.299 * r + 0.587 * g + 0.114 * b


def _toward(rgb, to, target):
    """rgb mixed toward `to` just enough to reach luma `target` (the same hue family, one value band)."""
    rgb, to = np.asarray(rgb, np.float32), np.asarray(to, np.float32)
    l0, l1 = _lum(rgb), _lum(to)
    if (l1 - l0) == 0 or (target - l0) / (l1 - l0) <= 0:
        return rgb
    t = min(1.0, (target - l0) / (l1 - l0))
    return rgb * (1 - t) + to * t


def _lift(rgb, target=0.74):
    """A pastel of the hue at luma `target`: the Mythic ray bodies keep ONE value band (T2) while each ray keeps
    its own RarityMythic hue."""
    return _toward(rgb, px.hex_rgb(px.CREAM), target)


def _sink(rgb, target=0.24):
    """The hue's deep shade at luma `target` (mixed toward ink): the Mythic rims share one value band too."""
    return _toward(np.asarray(rgb, np.float32) * 0.55, px.hex_rgb(px.INK), target)


RAY_CLASSES = (0.87, 0.75, 0.63, 0.5)      # tip radius per length class (units); drawn in random order
RAY_CLASS_P = (0.3, 0.3, 0.25, 0.15)


def _alternation(lengths):
    """Share of the neighbour triples (around the circle) whose length goes up then down or down then up: a strict
    long/short alternation scores 1.0, a random order about 0.67."""
    d = np.sign(np.diff(np.concatenate([lengths, lengths[:1]])))
    return float(np.mean(d * np.roll(d, -1) < 0))


def _ray_plan(rng, n, root):
    """Per ray: root radius (staggered 0.26-0.35), tip radius (3-4 length classes in random order, never a strict
    long/short alternation: orders whose up/down turns exceed 60 % of the neighbours are redrawn), angular weight
    (>= 2.5x spread), centre angle (uneven gaps), widest point along the ray."""
    for _try in range(40):
        cls = rng.choice(len(RAY_CLASSES), n, p=RAY_CLASS_P)
        cls[rng.integers(0, n)] = 0
        free = [j for j in range(n) if cls[j] != 0]
        cls[free[int(rng.integers(0, len(free)))]] = len(RAY_CLASSES) - 1
        end = np.asarray(RAY_CLASSES)[cls] * (1 + 0.03 * (rng.random(n) * 2 - 1))
        if _alternation(end) <= 0.6:
            break
    end = np.minimum(end, px.SPAN - 0.01)
    r0 = np.clip(root + rng.uniform(-0.045, 0.045, n), 0.26, 0.35)
    ang = 0.4 + 0.6 * rng.uniform(0.0, 1.0, n) ** 0.7
    ang *= 0.7 + 0.3 * (end - r0) / (end - r0).max()                # the long rays carry a little more weight
    ang[np.argmin(end - r0)] = min(ang.min(), 0.36)
    ang[np.argmax(end - r0)] = 1.0
    ang = np.clip(ang, 0.3, 1.0)
    ang[np.argmin(ang)] = 0.38                                      # the >= 2.5x width spread
    gaps = rng.uniform(0.6, 1.4, n)                                 # uneven gaps
    cen = np.cumsum(gaps) / gaps.sum() * 2 * math.pi + rng.uniform(0, 2 * math.pi)
    peak = rng.uniform(0.28, 0.42, n)                               # widest at 28-42 % of the length
    return {"cls": cls, "end": end, "r0": r0, "ang": ang, "cen": cen, "peak": peak}


RAY_STEPS = ((0.6, 0.82), (0.82, 0.46))    # (share of the length, alpha from there on): flat steps down outward
                                            # (erosion, not an airbrushed fade; T1 solidCore counts 0.82 as solid)
RAY_DARK = 0.15             # share of the solid wedge's width in the dark side band (the chrome approach, 2.9 Candy rim)
RAY_STRIPE = (0.04, 0.42)   # the cream stripe runs along this part of the length, near the root (the hot end)
RAY_SIZE = 10.0             # a world ray card is a big billboard (starter cards 6-60 studs): its band is >= 1 px from ~9
RAY_UI_PX = 512             # a UI ray card is drawn ~400-600 px (ROLL-SPEC 3.2): the dim / sky read is taken here


RAY_BELLY = 0.62            # a ray is widest at this share of its length, then closes to a point


def _ray_prof(s):
    """Ray half-width along its length (0 = root, 1 = the tip), a share of its widest: it widens steadily from a
    narrow root (0.18) to its belly at RAY_BELLY of the length (Shiny-01's rays widen outward from the hot core;
    round-2: spindles widest near the root read as spikes or leaves) and then closes smoothly to a POINT at the tip
    (g2r1 and g2r2: wedges widest at the tip and cut flat on their arc read as blunt sticks, 'blunt ends 1.00')."""
    s = np.clip(s, 0, 1.2)
    t = np.clip((s - RAY_BELLY) / (1.0 - RAY_BELLY), 0, 1)
    return (0.18 + 0.82 * np.clip(s / RAY_BELLY, 0, 1) ** 0.9) * (1.0 - t * t * (3.0 - 2.0 * t)) ** 0.75


def _ray_cover(R, radii):
    """Share of the circumference the rays cover at each radius (per ray: 2 x half-width / r, chord approx.) with
    unit weights; the caller scales the weights so the value at the median mid-radius is the target coverage."""
    out = []
    for r in radii:
        s = (r - R["r0"]) / (R["end"] - R["r0"])
        w = np.where((s > 0) & (s < 1), R["ang"] * _ray_prof(s), 0.0)
        out.append(float(2 * w.sum() / (2 * math.pi * r)))
    return np.asarray(out)


@generator("stripe_rays", lint="crisp", roles=("kit.stripe_rays",))
def stripe_rays(seed: int = 0, size: int = 1024, layout: str = "None", style: str = "straight", tier: str = "legendary",
                rays: int = 17, root: float = 0.3, coverage: float = 0.2, flare: float = 0.3, curve_deg: float = 30.0,
                size_studs: float = RAY_SIZE):
    """Candy-stripe ray sheet (kit #10, PLAYBOOK 2.9): `rays` (17-30) WEDGE rays around an empty centre, roots
    staggered at 0.26-0.35 of the radius (under the icon). Each ray widens from a narrow root to its belly at 0.62
    of its length and closes to a point (_ray_prof: smooth, no flat end); lengths come in 3-4 classes in random order (never
    a strict long/short alternation), widths vary >= 2.5x, gaps are uneven, and the rays cover `coverage` of the
    circumference at the rays' median mid-radius (Shiny-01: 0.18; PLAYBOOK <= 0.20-0.25).
    style 'straight' / 'swirl' (Candy, crisp): value and alpha step DOWN outward in flat bands, so the eye goes to
      the core (Shiny-01's intensity halves outward) - a cream stripe (~17-20 % of the width, 2.9) on the hot inner
      stretch, the body over the wedge, and alpha stepping 1.0 -> 0.82 -> 0.46 over the outer part (RAY_STEPS);
      the dark read is BAKED beside the light: a darkest-shade side band (RAY_DARK of the width) on
      one side of every ray and a hairline on the other (the chrome approach; round-2: a uniform 5 px outline read
      as outlined spikes). Mythic: one RarityMythic stop per ray, its body lifted toward cream and its dark band sunk
      toward ink to ONE value band each (T2 bands on luma). 'swirl' bends the rays by curve_deg.
    style 'soft' (the library sheet, Shiny-01): a grey mask with soft sides whose intensity halves every ~13 %
      of the radius; kind soft (T1/T2 N/A). The shimmer layer: many copies at Transparency >= 0.7.
    size_studs: the Size a world ray card is drawn for (PX.rimPx); a UI card is read at RAY_UI_PX on CandyDim and the
    sky (meta ui_read). Use two copies: one spinning 20-50 deg/s, a counter layer the other way (2.9, ROLL-SPEC 4.2)."""
    _, g = _grid(layout, ("None",))
    size = _check_size(size, g)
    n = int(rays)
    if not 17 <= n <= 30:
        raise ValueError("rays 17-30 (PLAYBOOK 2.9)")
    if style not in ("straight", "swirl", "soft"):
        raise ValueError("style: straight, swirl or soft")
    if not 0.25 <= root <= 0.35:
        raise ValueError("root 0.25-0.35 of the radius")
    if not 0.12 <= coverage <= 0.25:
        raise ValueError("coverage 0.12-0.25 of the circumference at mid-radius (PLAYBOOK 2.9)")
    rng = np.random.default_rng(seed)
    soft = style == "soft"
    tier = None if soft else tier
    roles, _ = _roles(tier)
    colour = tier is not None
    R = _ray_plan(rng, n, root)
    end, r0, ang, cen = R["end"], R["r0"], R["ang"], R["cen"]
    bend = math.radians(curve_deg) if style == "swirl" else 0.0
    r_mid = root + 0.5 * (px.SPAN - root)
    r_med = float(np.median((r0 + end) / 2))                       # the rays' median mid-radius (raysheet's)
    if soft:                                                        # a soft mask needs no supersampling:
        alpha = coverage * math.pi / ang.sum() * ang                # angular half-widths at mid-radius
        xs = ((np.arange(size, dtype=np.float32) + 0.5) - size / 2.0) / (size / 2.0)   # drawn at output size
        X, Y = np.meshgrid(xs, -xs)
        Rr, T = np.hypot(X, Y), np.arctan2(Y, X)
        A = np.zeros(X.shape, np.float32)
        for i in range(n):
            half = alpha[i] * (np.maximum(Rr, 1e-3) / r_mid) ** (flare * 0.5)
            d = np.abs((T - cen[i] + math.pi) % (2 * math.pi) - math.pi) / half
            side = np.clip(1.0 - d, 0, 1) ** 1.6                        # soft sides, peak on the axis
            rise = np.clip((Rr - r0[i] + 0.02) / 0.08, 0, 1)
            fall = 0.5 ** (np.maximum(Rr - (r0[i] + 0.06), 0) / 0.13 * (0.62 / (end[i] - r0[i] + 0.04)) ** 0.5)
            cut = np.clip((end[i] - Rr) / 0.05, 0, 1)
            A = np.maximum(A, side * rise * fall * cut)
        A = np.where(A < 0.5 / 255.0, 0.0, A).astype(np.float32)
        tex = px.Tex(np.ones(A.shape, np.float32), A, {"kind": "sprite"})
        lint = "soft"
        half_max = alpha
    else:
        c = px.Canvas(size)
        k = coverage / max(float(_ray_cover(R, [r_med])[0]), 1e-9)
        half_max = k * ang                                          # widest half-width per ray (units)
        stops = list(px.RAINBOW)
        rng.shuffle(stops)
        e = c.px(max(1.2, 1.3 * size / RAY_UI_PX))                  # the hairline: ~1.3 px on a 512 px UI card
        Rr = np.hypot(c.X, c.Y)
        acc = {"dark": {}, "body": {}, "cream": {}}                  # per role and fill: the union over the rays
        outer = [np.full(c.X.shape, FAR, np.float32) for _ in RAY_STEPS]

        def add(role, fill, sd, w):
            key = tuple(np.round(np.atleast_1d(np.asarray(fill, np.float32)), 4).tolist())
            if key not in acc[role]:
                acc[role][key] = (fill, np.full(c.X.shape, FAR, np.float32))
            np.minimum(acc[role][key][1][w], sd, out=acc[role][key][1][w])

        corner = c.px(3.0 * size / 1024.0)                           # the clipped end's rounded corners
        for i in range(n):
            L = end[i] - r0[i]
            s = np.linspace(0, 1.08, 66)                             # past the end: the arc cut clips it flat
            r = r0[i] + L * s
            hw = np.maximum(half_max[i] * _ray_prof(s), c.px(0.6))
            th = cen[i] + bend * np.clip((r - 0.25) / (px.SPAN - 0.25), 0, 1) ** 1.25
            pts = np.stack([r * np.cos(th), r * np.sin(th)], -1)
            nrm = _normals(pts)
            m = float(hw.max()) + 0.05
            w = _win(c, pts[:, 0].min() - m, pts[:, 1].min() - m, pts[:, 0].max() + m, pts[:, 1].max() + m)
            Rw = Rr[w]
            ray = px.smooth_intersect(_stroke(c, pts, hw, pad=0.03, w=w), Rw - end[i], corner)
            # the body: the wedge minus a dark side band (+normal side, RAY_DARK of the width) and a hairline e on the
            # other side - the shifted stroke covers lateral offsets [-hw + e, hw (1 - 2 RAY_DARK)] - and the arc end
            bc = pts + nrm * (-RAY_DARK * hw + 0.5 * e)[:, None]
            body = np.maximum(_stroke(c, bc, np.maximum(hw * (1 - RAY_DARK) - 0.5 * e, 0.0), pad=0.03, w=w),
                              Rw - (end[i] - e))
            sel = (s >= RAY_STRIPE[0]) & (s <= RAY_STRIPE[1])
            prof = np.sin(np.linspace(0.12, math.pi - 0.12, int(sel.sum()))) ** 0.6
            cream = np.maximum(_stroke(c, bc[sel], np.maximum(0.17 * hw[sel] * prof, c.px(0.7)), pad=0.03, w=w),
                               body + c.px(1.0))
            for j, (sj, _) in enumerate(RAY_STEPS):                  # the outer steps
                np.minimum(outer[j][w], np.maximum(ray, r0[i] + sj * L - Rw), out=outer[j][w])
            if tier == "mythic":
                hue = px.hex_rgb(stops[i % len(stops)])
                fb, fd = _lift(hue), _sink(hue)
            else:
                fb, fd = roles["body"], roles["rim"]
            add("dark", fd, ray, w)
            add("body", fb, body, w)
            add("cream", roles["cream"], cream, w)
        layers = [(sd, f) for role in ("dark", "body", "cream") for f, sd in acc[role].values()]
        tex = _paint(c, layers, colour, snap=True)
        mult = np.ones_like(tex.alpha)                               # alpha steps down at each outer step
        prev = 1.0
        for (sj, aj), o in zip(RAY_STEPS, outer):
            mult = mult * (1 - (1 - aj / prev) * c.down(c.cov(o)))
            prev = aj
        a = tex.alpha * mult
        tex.alpha = np.where(a < 0.5 / 255.0, 0.0, a).astype(np.float32)
        lint = "crisp"
    tex.meta.update(kind="sprite")
    lens = end - r0
    tex = _stamp(tex, lint=lint, grid=1, tint=None if soft else _default_tint(tier), roles=("kit.stripe_rays",),
                 size_studs=None if soft else size_studs, support=True,
                 rays=n, width_spread=round(float(half_max.max() / half_max.min()), 2),
                 length_spread=round(float(lens.max() / lens.min()), 2),
                 length_classes=int(len(set(R["cls"].tolist()))), roots=[round(float(r0.min()), 3), round(float(r0.max()), 3)],
                 shape="narrow root, widest at %g of the length, a pointed tip" % RAY_BELLY,
                 steps=None if soft else {"stripe": list(RAY_STRIPE), "alpha": [[0.0, 1.0]] + [list(x) for x in RAY_STEPS],
                                          "darkSide": RAY_DARK},
                 coverage_mid=coverage, mid_radius=round(r_med, 3), pivot="centre (the icon)",
                 counter_layer="the same card (another seed) spinning the opposite way; Mythic -25 deg/s (ROLL-SPEC 4.2)")
    if not soft:        # a UI card drawn ~400-600 px: its usual plate is CandyDim (R2); the sky read is shown too
        tint = _default_tint(tier)
        tex.meta["ui_read"] = {"px": RAY_UI_PX,
                               "dim": sky_read(tex, tint=tint, at_px=RAY_UI_PX, plate=px.DIM),
                               "sky": sky_read(tex, tint=tint, at_px=RAY_UI_PX),
                               "rule": "UI ray card: R2 on the CandyDim plate (edge3, bodyCR), sky shown"}
    return tex


# ------------------------------------------------------------------------------------------
# Swirls (PLAYBOOK 2.10: a faint rising ring for buffs) and wisps (2.11: sugar-floss strands)
# ------------------------------------------------------------------------------------------
@generator("swirl", lint="crisp", roles=("kit.x.swirl_ring",))
def swirl(seed: int = 0, size: int = 256, layout: str = "None", style: str = "ring", tier: str = None, arms: int = 3,
          sweep_deg: float = 150.0, width: float = 0.05):
    """Swirl ring (PLAYBOOK 2.10; Candy uses it only as a faint rising ring for buffs, after DogmathPan/Heal):
    `arms` (2-4) spiral arcs around an empty centre, each with a short rounded head and a long taper to a hairline
    tail (T3: P90 width >= 2x the median). Drawn face-on to lie flat (VelocityPerpendicular) and spin (about
    180 deg/s); peak opacity <= 0.22-0.25 in the recipe, so no dark edge and no hot core (a support layer, F10).
    style 'ring' (arcs spiral outward) or 'wind' (one long arc and two short, a gust)."""
    _, g = _grid(layout, ("None",))
    size = _check_size(size, g)
    if not 2 <= int(arms) <= 4:
        raise ValueError("arms 2-4")
    if style not in ("ring", "wind"):
        raise ValueError("style: ring or wind")
    rng = np.random.default_rng(seed)
    c = px.Canvas(size)
    out = None
    k = int(arms)
    phase = rng.uniform(0, 2 * math.pi)
    for j in range(k):
        long = style == "ring" or j == 0
        sw = math.radians(sweep_deg * (1 if long else 0.6) * (1 + 0.08 * (rng.random() * 2 - 1)))
        t0 = phase + j * 2 * math.pi / k + rng.uniform(-0.15, 0.15)
        r_in, r_out = (0.46, px.SPAN - width - 0.02) if long else (0.36, 0.62)
        s = np.linspace(0, 1, max(16, int(math.degrees(sw) / 3)))
        r = r_in + (r_out - r_in) * s
        th = t0 + sw * s
        pts = np.stack([r * np.cos(th), r * np.sin(th)], -1)
        wj = width * (1 if long else 0.8)
        prof = np.where(s < 0.86, (s / 0.86) ** 2.6, 1 - 0.55 * ((s - 0.86) / 0.14) ** 2)
        d = _stroke(c, pts, np.maximum(wj * prof, c.px(0.6)))
        out = d if out is None else np.minimum(out, d)
    tn = px.toon(c, out, rim=0.0, shade=0.16, highlight=0.04)
    tex = _toon_tex(tn, tier)
    tex.meta.update(kind="sprite")
    return _stamp(tex, lint="crisp", grid=1, tint=_default_tint(tier), roles=("kit.x.swirl_ring",), support=True,
                  orientation="VelocityPerpendicular (flat), spin ~180 deg/s", opacity="peak <= 0.22-0.25 (2.10)",
                  core_layer="none: a support layer at <= 0.25 opacity reads as a faint tint (2.10)")


def _wisp_params(rng):
    """A floss tuft: 4-5 strands of different lengths and weights from a shared root patch, rising along +X. Every
    strand draws its own wander (a slow bend, a mid sway and the small wiggle of Void's tendrils), its own hook -
    starting 50-80 % along it, 70-300 deg, left or right at random, one strand only flicking - its own swell and
    fray noises and its own drift, so no two hooks repeat (round-2 judgement: 5 near-identical spirals read as a
    'wind gust' icon)."""
    n = 4 + int(rng.random() < 0.5)
    lens = (1.5, 1.15, 0.92, 0.72, 0.56)[:n]
    wfs = (1.0, 0.64, 0.52, 0.44, 0.38)[:n]
    turns = rng.choice([-1.0, 1.0], n)
    if abs(turns.sum()) == n:                       # both hands present
        turns[int(rng.integers(1, n))] *= -1
    flick = int(rng.integers(1, n))
    out = []
    for j in range(n):
        wander = [(rng.uniform(alo, ahi), rng.uniform(klo, khi), rng.uniform(0, 2 * np.pi))
                  for (klo, khi), (alo, ahi) in (((0.5, 1.2), (0.18, 0.36)), ((1.5, 2.6), (0.07, 0.15)),
                                                 ((3.5, 5.5), (0.03, 0.07)))]
        out.append({"root": (rng.uniform(-0.05, 0.05), rng.uniform(-0.06, 0.06) + 0.05 * j * (1 if j % 2 else -1)),
                    "heading": math.radians(rng.uniform(4, 22) + (8 if j % 2 else -6) * j),
                    "length": lens[j] * rng.uniform(0.9, 1.1), "wf": wfs[j], "delay": 0.08 * j,
                    "turn": float(turns[j]), "hook0": rng.uniform(0.5, 0.8),
                    "curl": rng.uniform(35, 60) if j == flick else rng.uniform(70, 300) * (0.75 + 0.25 * (j == 0)),
                    "wander": wander, "drift": (rng.uniform(0.012, 0.024), rng.uniform(-0.012, 0.016)),
                    "sway": rng.uniform(0.12, 0.3) * (1 if rng.random() < 0.5 else -1),
                    "swell": _noise_fn(rng, 1.0, 2.2), "fray": _noise_fn(rng, 2.0, 4.5)})
    return out


def _wisp_path(P, i, n=140):
    """Strand P at used frame i: its heading wanders by its three sines, whose phase sways a little per frame, and
    the hook tightens as the tuft unfurls (to its full curl by frame 6); the whole strand drifts by its own step per
    frame, so the tuft keeps moving through the hold (round-2: frames 3-6 were a hold)."""
    t = np.linspace(0, 1, n)
    head = np.full(n, float(P["heading"]))
    for a, k, ph in P["wander"]:
        head = head + a * np.sin(2 * np.pi * k * t + ph + P["sway"] * i)
    curl = math.radians(P["curl"]) * (0.7 + 0.3 * min(1.0, i / 6.0))
    head = head + P["turn"] * curl * np.clip((t - P["hook0"]) / (1 - P["hook0"]), 0, 1) ** 1.7
    step = P["length"] / (n - 1)
    d = np.stack([np.cos(head), np.sin(head)], -1) * step
    root = np.asarray(P["root"], np.float64) + np.asarray(P["drift"]) * i
    return root + np.concatenate([[[0.0, 0.0]], np.cumsum(d[:-1], axis=0)])


def _wisp_width(u, swell):
    """A hairline root that rises over the first fifth (no tadpole bulb at the root), one or two swells from the
    strand's own noise, and a long taper to a hairline hook end: most of each strand is thin (T3: P90/median >= 2,
    Void's tendrils), never a tube."""
    u = np.clip(u, 0, 1)
    rise = np.sin(0.5 * np.pi * np.clip(u / 0.2, 0, 1)) ** 1.3
    sw = 0.3 + 0.7 * np.clip((swell(u) - 0.25) / 0.75, 0, 1) ** 1.2
    return rise * sw * (1 - u) ** 1.3


_WISP = {  # per used frame: visible start / end along the path, width scale, fray level (noise threshold)
    "u0": (0, 0, 0, 0, 0.04, 0.09, 0.15, 0.21, 0.26, 0.31, 0.36, 0.41),
    "u1": (0.12, 0.45, 0.8, 1, 1, 1, 1, 1, 1, 1, 1, 1),
    "w": (0.6, 0.9, 1, 1, 0.97, 0.93, 0.88, 0.83, 0.79, 0.75, 0.71, 0.67),
    "fray": (0, 0, 0, 0, 0, 0, 0, 0.12, 0.24, 0.36, 0.47, 0.58),
}
WISP_EDGE_SIZE = 2.0        # the Size the ink line is sized for when size_studs is not given


@generator("wisp", lint="crisp", layout="4x4", mode="OneShot", roles=("kit.x.floss_wisp",))
def wisp(seed: int = 0, size: int = 256, layout: str = "4x4", style: str = "curl", tier: str = None,
         width: float = 0.18, size_studs: float = None, life_min: float = 0.5, life_max: float = 0.9):
    """Sugar-floss wisp (PLAYBOOK 2.11; most Candy effects skip this family): a 4x4 OneShot pop sheet of a floss
    tuft drawn along +X (VelocityParallel, E2) - 4-5 strands of different lengths and weights from one root patch,
    each with its own wander, swells, drift and hook (_wisp_params); a hairline root and a long taper to a hairline
    hook (T3: P90/median >= 2, as Void's tendrils). It unfurls from the root (frames 0-3) while the hooks tighten,
    drifts off its root (4-6), then frays from both ends (7-11: one fixed noise per strand, so the pieces erode frame
    by frame); frames 12-15 empty.
    LIT-FIRST (PX.ink): every strand is the body colour (grey 1.0 on a tint sheet = the tint) inside a thin ink
    line that thins with it, with a dark under-band on one side of its thick stretches (STROKE_UNDER: the chrome
    approach, Slashes-01); the hairline hooks keep their colour. No outline file (round-2 judgement: a uniform
    outline around every strand read as a clip-art icon and capped every tip). size_studs: the Size it is drawn for
    (default: its own minimum); where the baked band is under 1 px there the sidecar declares a 1.2x ink motion
    twin, which carries the dark read."""
    _, g = _grid(layout, ("4x4",))
    size = _check_size(size, g)
    if style != "curl":
        raise ValueError("style: curl")
    rng = np.random.default_rng(seed)
    strands = _wisp_params(rng)
    paths = [[_wisp_path(P, i) for P in strands] for i in range(12)]
    allp = np.concatenate([p for fr in paths for p in fr])
    lo, hi = allp.min(axis=0), allp.max(axis=0)
    mid = (lo + hi) / 2
    k = (px.SPAN - 0.1) / max(float((hi - lo).max()) / 2, 1e-6)
    roles = _glint_roles(tier)
    colour = tier is not None
    K = _WISP
    edge = _edge_px(size, size_studs or WISP_EDGE_SIZE)
    frames = []
    for i in range(12):
        c = px.Canvas(size)
        dark, thick_strands = [], []
        for P, path in zip(strands, paths[i]):
            path = (path - mid) * k
            upath = np.linspace(0, 1, len(path))
            u0, u1 = K["u0"][i], min(1.0, max(0.0, (K["u1"][i] - P["delay"]) / (1 - P["delay"])))
            m = (upath >= u0) & (upath <= u1)
            if m.sum() < 3:
                continue
            q = path[m]
            prof = width * P["wf"] * K["w"][i] * _wisp_width(upath[m], P["swell"]) * (0.8 if i == 0 else 1.0)
            if u1 < 1.0:                                # unfurling: the growing end is drawn out to a point
                prof = prof * np.clip((u1 - upath[m]) / 0.3, 0, 1) ** 0.9
            if K["fray"][i] > 0:
                s = np.linspace(0, 1, len(q))
                d = _frayed(c, q, prof, _fray_keep(s, K["fray"][i], P["fray"](upath[m])), floor_px=0.6)
            else:
                d = _stroke(c, q, np.maximum(prof, c.px(0.55)))
            if d is None:
                continue
            dark.append(d)
            thick = 2 * prof * c.unit_px >= 6.0                 # the under-band only where the strand is >= 6 px
            if thick.any():
                thick_strands.append((d, q, np.where(thick, prof, 0.0)))
        layers = []
        if dark:
            sd = px.union(*dark)
            lit = _lit_inside(c, sd, edge, STROKE_HAIR)         # every strand keeps its colour to the hook
            for d, q, pr in thick_strands:                      # a dark under-band on one side of the thick stretches:
                lp = q + _normals(q) * (STROKE_UNDER * pr)[:, None]      # outside them the whole strand stays lit
                body = np.minimum(_stroke(c, lp, np.maximum((1 - STROKE_UNDER) * pr, 0.0), pad=0.05),
                                  _stroke(c, q, np.where(pr > 0, 0.0, 1.0) * c.px(40.0), pad=0.05))
                lit = np.maximum(lit, np.minimum(-d, body))
            layers = [(sd, roles["dark"]), (lit, roles["light"])]
        frames.append(_paint(c, layers, colour, snap=True, nested=True) if layers else px.Tex.empty(size, colour=colour))
    frames += [px.Tex.empty(size, colour=colour) for _ in range(4)]
    sh = px.sheet(frames, 4, mode="OneShot", lint="crisp")
    return _stamp(sh, lint="crisp", grid=4, life=(life_min, life_max), tint=_default_tint(tier),
                  roles=("kit.x.floss_wisp",), size_studs=size_studs, twin_kind="motion", axis="x",
                  lead="+X (the hooks)", edgeFrames=_edge_frames(frames), sheet_type="pop", used=12,
                  ink_line="lit strands inside a thin ink line + a dark under-band on the thick stretches",
                  orientation="VelocityParallel, Squash -0.5 -> +0.5 (2.11)")


# ------------------------------------------------------------------------------------------
# Beam and trail strips (PLAYBOOK 2.14; kit #13), tiling along their length
# ------------------------------------------------------------------------------------------
def _lane(c, P, y0, hw, amp, m, ph, wmod, ph2, dash=None, amp2=0.0, m2=3, wmod2=0.0, ph3=0.0):
    """A strand running along X, periodic over P units: centre y0 + amp sin(2 pi m x / P + ph) (+ amp2 at the
    m2-th harmonic, so the wave is not a regular sine), half-width hw (1 + wmod sin(2 pi x / P + ph2) + wmod2 at the
    2nd harmonic: the width swells and thins unevenly along U). dash: a list of (start, length) in shares of the
    period - round-ended dashes of unequal length."""
    X, Y = c.X, c.Y
    k = 2 * math.pi / P
    yc = y0 + amp * np.sin(k * m * (X + P / 2) + ph) + amp2 * np.sin(k * m2 * (X + P / 2) + 2 * ph)
    w = hw * np.maximum(1 + wmod * np.sin(k * (X + P / 2) + ph2) + wmod2 * np.sin(2 * k * (X + P / 2) + ph3), 0.25)
    if dash is None:
        return c.field_sd(np.abs(Y - yc) - w)
    xp = np.mod(X + P / 2, P)
    out = None
    for a, ln in dash:                               # a dash = the lane clipped to [a, a + ln) of the period
        mid, half = (a + ln / 2) * P, ln * P / 2
        dx = np.abs(np.mod(xp - mid + P / 2, P) - P / 2)
        d = np.hypot(np.maximum(dx - np.maximum(half - w, 0), 0), Y - yc) - w
        out = d if out is None else np.minimum(out, d)
    return out.astype(np.float32)


def _dashes(rng, n=(5, 8), cover=(0.45, 0.6), shortest=0.035):
    """n dashes per period with random lengths and random gaps (round-2: one long-medium-short motif per tile read
    as a stamped pattern when the strip tiled): [(start, length)] in shares of the period."""
    k = int(rng.integers(n[0], n[1] + 1))
    L = shortest + rng.dirichlet(np.full(k, 0.7)) * (rng.uniform(*cover) - k * shortest)
    G = 0.02 + rng.dirichlet(np.full(k, 0.7)) * (1 - L.sum() - 0.02 * k)
    x, out = rng.uniform(0, 1), []
    for ln, gp in zip(L, G):
        out.append((float(x % 1.0), float(ln)))
        x += ln + gp
    return out


STRIP_FEATHER = 0.14        # the soft side: alpha <= STRIP_SKIRT fading out over this many units (half-width = 1)
STRIP_SKIRT = 0.42          # (kind haloed: the core keeps its crisp edge, the side ramps under 0.5)


@generator("strand_strip", lint="haloed,strip", roles=("kit.strand_strip",))
def strand_strip(seed: int = 0, size: int = 256, layout: str = "None", style: str = "strands", tier: str = None,
                 aspect: float = 2.0, axis: str = "v"):
    """Beam/trail strip (kit #13, PLAYBOOK 2.14): seamless along its length, crisp strands of clearly unequal width
    with open gaps between them, off-centre (no mirror symmetry across the strip), a dark strand for its dark edge
    (2.15), and SOFT SIDES: every strand keeps a crisp core and fades out beside it under alpha STRIP_SKIRT over
    STRIP_FEATHER of the half-width (kind haloed,strip; round-2: flat hard stripes with a 1.6 px edge). Widths swell
    and thin unevenly along the length (two harmonics per strand). size = the length in px; the width is size / aspect (2:1
    by default, so a Trail's TextureLength = band width x 2). axis 'v' (default): the length runs along image Y (V
    along the beam or trail: Q2, read on a Beam and on a Trail in motion 2026-10-17, H3); 'u' lays it along
    image X.
      strands - a wide main band below the centre with a bright line, a dark strand in the gap above it, a
                narrower strand, a thin strand broken into 5-8 dashes of random length and spacing above that, and
                a thin strand below broken into 3-4 (widths ~0.2 / 0.09 / 0.06 / 0.04 / 0.03 of the width, 2.14:
                3-6 strands with gaps);
      slash   - chrome (Slashes-01): a wide bright band hugged by a dark band on one side only, a medium band with
                its own thin dark line, a thin band; no two alike;
      ribbon  - one band with a deep outline and light rims that swap sides once per tile; its top and bottom edges
                swell on their own harmonics and its centre drifts, so neither the tile nor its twist is mirrored
                (round-2: mirror IoU 0.86 / 0.81); the rims are a light tint of the body, not cream, so near-white
                stays <= 10 % (T2)."""
    _grid(layout, ("None",))
    size = _check_size(size, 1)
    if float(aspect) not in (1.0, 2.0, 4.0):
        raise ValueError("aspect 1, 2 or 4 (both sides stay powers of two)")
    if axis not in ("u", "v"):
        raise ValueError("axis: u (length along X) or v (length along Y)")
    h = int(size / float(aspect))
    if h < 32:
        raise ValueError("the strip is at least 32 px wide")
    rng = np.random.default_rng(seed)
    roles, _ = _roles(tier)
    colour = tier is not None
    c = px.Canvas(size, h)
    P = 2 * c.xmax

    def j(a, f=0.1):
        return a * (1 + f * (rng.random() * 2 - 1))

    def ph():
        return rng.uniform(0, 2 * math.pi)

    def wm():                                        # the 2nd-harmonic width swell of one strand
        return dict(wmod2=rng.uniform(0.12, 0.25), ph3=ph())

    if style == "strands":
        p0 = ph()
        main = _lane(c, P, -0.13, j(0.2), 0.04, 1, p0, 0.2, ph(), amp2=0.02, **wm())
        layers = [
            (main, roles["body"]),
            (_lane(c, P, 0.29, j(0.04), 0.025, 1, p0 + 0.4, 0.3, ph(), amp2=0.01, **wm()), roles["deep"]),
            (_lane(c, P, 0.52, j(0.09), 0.03, 1, ph(), 0.3, ph(), amp2=0.015, m2=2, **wm()), roles["body"]),
            (_lane(c, P, 0.76, 0.03, 0.015, 1, ph(), 0.2, ph(), dash=_dashes(rng), **wm()), roles["body"]),
            (_lane(c, P, -0.6, j(0.06), 0.03, 1, ph(), 0.3, ph(), amp2=0.015, dash=_dashes(rng, (3, 4), (0.62, 0.8)),
                   **wm()), roles["body"]),
        ]
        hl = _lane(c, P, -0.05, 0.028, 0.04, 1, p0, 0.3, 0.0, amp2=0.02)
        layers.append((np.maximum(hl, main + c.px(1.5)), roles["highlight"]))
    elif style == "slash":
        p1 = ph()
        wide = _lane(c, P, 0.28, j(0.22), 0.035, 1, p1, 0.2, ph(), amp2=0.02, **wm())
        mid_ = _lane(c, P, -0.24, j(0.11), 0.035, 1, ph(), 0.3, ph(), amp2=0.02, m2=2, **wm())
        layers = [
            (wide, roles["body"]),
            (_lane(c, P, 0.565, 0.06, 0.035, 1, p1, 0.35, ph(), amp2=0.02), roles["deep"]),   # hugs the wide band's top
            (mid_, roles["body"]),
            (_lane(c, P, -0.24, 0.025, 0.035, 1, ph(), 0.3, ph()), roles["deep"]),          # a thin dark line in it
            (_lane(c, P, -0.62, j(0.05), 0.03, 1, ph(), 0.35, ph(), amp2=0.015, dash=_dashes(rng, (3, 5), (0.6, 0.8)),
                   **wm()), roles["body"]),
        ]
        hl = _lane(c, P, 0.22, 0.045, 0.035, 1, p1, 0.3, 0.0, amp2=0.02)
        layers.append((np.maximum(hl, wide + c.px(1.5)), roles["highlight"]))
    elif style == "ribbon":
        X, Y = c.X, c.Y
        k = 2 * math.pi / P
        xx = k * (X + P / 2)
        q, q2, q3 = ph(), ph(), ph()
        yc = 0.17 * np.sin(xx + q) + 0.07 * np.sin(2 * xx + 2 * q)                   # the centre drifts
        ht = 0.46 * (0.74 + 0.2 * np.cos(xx) + 0.1 * np.cos(2 * xx + q2) + 0.05 * np.cos(3 * xx + q))
        hb = 0.46 * (0.74 + 0.2 * np.cos(xx + 0.6) + 0.09 * np.cos(2 * xx + q3))   # its own pinch and swells
        yy = Y - yc
        band = c.field_sd(np.maximum(yy - ht, -yy - hb))
        sw = np.sin(xx + 0.45 * np.sin(2 * xx + q))                                   # the rims swap unevenly
        top = c.field_sd(np.maximum(yy - ht, ht * (1 - 0.18 * (1 + 0.85 * sw)) - yy))
        bot = c.field_sd(np.maximum(-yy - hb, hb * (1 - 0.3 * (1 - 0.85 * sw)) + yy))
        rim_u = c.px(1.6)
        light = roles["highlight"] if not colour else 0.45 * roles["body"] + 0.55 * roles["cream"] * 0.93
        layers = [(band, roles["rim"] if colour else roles["deep"]), (band + rim_u, roles["body"]),
                  (np.maximum(top, band + rim_u), light), (np.maximum(bot, band + rim_u), light)]
    else:
        raise ValueError("style: strands, slash or ribbon")
    o = np.maximum(px.union(*[sd for sd, _ in layers]), 0)              # the soft sides: a skirt under 0.5
    skirt = STRIP_SKIRT * np.clip(1 - o / STRIP_FEATHER, 0, 1) ** 1.6
    edge_fill = roles["rim"] if (style == "ribbon" and colour) else roles["deep"] if style == "ribbon" else roles["body"]
    tex = _paint(c, [(("cov", skirt.astype(np.float32)), edge_fill)] + layers, colour)
    if axis == "v":
        tex = px.Tex(np.ascontiguousarray(np.swapaxes(tex.value, 0, 1)), tex.alpha.T.copy(), tex.meta)
    tex.meta.update(kind="strip", axis="h" if axis == "u" else "v", layout="None", mode="None")
    tex = _stamp(tex, lint="haloed,strip", grid=1, tint=_default_tint(tier), roles=("kit.strand_strip",),
                 stroke_axis=axis.upper(), aspect=float(aspect), soft_sides={"skirt": STRIP_SKIRT,
                                                                           "feather": STRIP_FEATHER},
                 texture_length="Trail: TextureLength = band width x %g (art aspect, PROPS 2.16); Beam: Stretch" % float(aspect))
    tex.meta["measure"]["axis"] = tex.meta["axis"]
    return tex


def seam(tex):
    """T8-style seam check along the tiling axis: the wrap step (last -> first column) against the mean step
    between neighbouring columns. Returns (wrap, step)."""
    a = tex.alpha if tex.meta.get("axis", "h") == "h" else tex.alpha.T
    steps = float(np.abs(np.diff(a, axis=1)).mean())
    wrap = float(np.abs(a[:, 0] - a[:, -1]).mean())
    return wrap, steps


def measure_strip(tex, path=None):
    """protex.measure for a strip: lint() with kind strip (margin across the strip only, T7 without the clip test,
    T8.seam) on the axis the strip records."""
    from . import measure as pm
    m = tex.meta.get("measure") or {"kind": "crisp,strip", "grid": 1}
    kind = m.get("kind", "crisp")
    kind = kind if "strip" in kind else kind + ",strip"
    src = str(path) if path is not None else px.to_rgba8(tex)
    return pm.lint(src, 1, kind=kind, tint=m.get("tint"), axis=tex.meta.get("axis", "h"),
                   name=(str(path) if path else "<strip>"))


# ------------------------------------------------------------------------------------------
# Measuring (the required step before a texture enters a recipe: protex.measure)
# ------------------------------------------------------------------------------------------
def measure_tex(tex, path=None):
    """Runs protex.measure.lint with the call the generator recorded in meta['measure'] (kind, grid, life, tint)
    and what the texture declares for PX.rimPx (drawnFor.Size and a 1.2-1.35x twin: measure.declared_size /
    declared_twin), as lint_file() does from the sidecar; variant sheets are judged on every cell. path: the saved
    PNG (measured as written); without it the in-memory RGBA is measured."""
    from . import measure as pm
    if tex.meta.get("kind") == "strip":
        return measure_strip(tex, path)
    m = tex.meta.get("measure") or {"kind": tex.meta.get("lint", "crisp"), "grid": 1}
    src = str(path) if path is not None else px.to_rgba8(tex)
    name = None if path is not None else f"<{tex.meta.get('gen', {}).get('gen', 'array')}>"
    kind = m.get("kind", "crisp")
    return pm.lint(src, int(m.get("grid", 1)), life=m.get("life"), kind=kind, tint=m.get("tint"), name=name,
                   cells_mode="all" if "variant" in kind else "peak", size=pm.declared_size(tex.meta, m),
                   twin=pm.declared_twin(tex.meta, m))
