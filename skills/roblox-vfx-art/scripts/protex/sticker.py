"""protex.sticker - the sticker family: symbols, candy bits and rings, drawn from SDFs.

Implements PLAYBOOK 2.12 (sticker shapes), 2.13 (bits), 2.6 (rings and shockwaves), 2.15 kit #4 (chubby
candy star), #8 (frosting ring), #11 (candy bits), #12 (heart sticker), 2.16 pipeline A (SDF plus threshold
erosion, per-frame tables), 2.17 (a pop ring doubles as a bubble or syrup ring) and 2.18 (dissolve masks: the
Candy version is pipeline A erosion). Gates: T1 crisp edges, T2 flat bands (body >= 0.60 of the core,
near-white <= 0.10), T4 / 0.6 / R1 mode B dark edge sized for the px it is drawn at, T5 erode-don't-fade
timelines, T6 layouts, cell margin <= 0.96. Run protex.measure on every output before it enters a recipe (the
tests do), and read it at its drawn size (2 x Size x 22.4 px at gameplay).

Generators (python scripts/protex/cli.py list --family sticker):
  sticker.heart          kit #12 candy heart (our own silhouette: unequal lobes, blunt tip, a lean): jelly,
                         bitten or nested; single, or a 2x2 of hearts that differ in shape (mini hearts)
  sticker.candy_star     kit #4: concave 4-point sparkle, or our 5-point pillow star with faceted arms
  sticker.wrapped_candy  kit #11 wrapped candy: a bit (Size < 0.7) or a sticker, single or 2x2 variant
  sticker.coin           gold coin BITS (the one bit that falls, 6.4) with a visible edge; single or 2x2 turns
  sticker.sprinkles      2x2 variant of bent capsule sprinkles (a colour body inside a thin ink line)
  sticker.confetti       2x2 variant of rounded confetti: folded strip, sequin, curled ribbon, tilted square
  sticker.candy_bits     kit #11 mixed bits (sprinkle, dot, mini heart, wrapped candy, gumdrop, ...), 2x2 variant
  sticker.shard          library-style kite shards for OTHER styles: never for Candy Night (6.3 removes shards)
  sticker.frosting_ring  kit #8 fixed-radius thinning ring (116#3 plan) that tears into uneven tapered arcs
  sticker.pop_ring       pop ring (the sheet draws its own ease-out, 189#4 table) with a flower, heart or round hole
  sticker.dissolve       a sticker shape (heart, star, disc, candy) dissolving by noise-threshold erosion (2.18)

Conventions shared by every generator:
  seed    deterministic shape jitter (the hand-made wobble); the same seed gives the same bytes.
  size    the particle Size in studs the texture is drawn for. It sizes the dark edge (PLAYBOOK 0.6, R1 mode B):
          Size >= 0.7 (a readable symbol, K3) gets a weighted ink line: STICKER_RIM_PX drawn px at gameplay on
          the lit side, (1 + RIM_WEIGHT) x that on the shadow side (the hand-drawn weight change, which is also
          the shade); a thin shape whose line would eat the body carries the read with a 1.3x twin at opacity
          >= 0.8 (edge.twin). Below 0.7 a piece is a BIT: a colour body inside an ink LINE of BIT_INK_PX drawn
          px at gameplay at that Size, heavier on the shadow side and never deeper than core.LINE_CAP of the
          piece's local half-thickness (PX.ink: the ink is an edge, never the body - the old 0.665 "dark body"
          read as ink crumbs, g2r2). A piece too thin to hold a 1-px line under that cap at the Size is refused
          with the smallest Size that works (bits cannot carry a twin: they spread at random).
  layout  'None' (one sprite), '2x2' (a variant set: FlipbookFramerate 0 + FlipbookStartRandom, T6) or
          '4x4' (a OneShot timeline), as each generator allows.
  style   the drawing variant (each generator lists its own).
  tier    a core TIERS name (common, rare, epic, legendary, mythic, gold, clover), 'rainbow' (the Mythic stops,
          one per variant cell: 6.2), or 'grey' (a tint texture: keep the emitter Color for the hue; the ink
          stays dark under any tint). The Mythic rim #7A1F4E is a proposed token (PLAYBOOK 7 item 21).
  res     the frame or sprite side in px (a power of two).

Library rule: the numbers here come from the PLAYBOOK tables (116#3, 189#4, 185#4, ForceField-Break-01 and
the sticker specs) and from the judges' measured targets, never from library pixels; nothing here reads a
library file. The rejected v1 pack's heart and star silhouettes are not reused (silhouette IoU <= 0.8).
"""
from __future__ import annotations

import math
import sys

sys.dont_write_bytecode = True       # the skill folder syncs over Google Drive: no __pycache__

import numpy as np  # noqa: E402
from scipy import ndimage  # noqa: E402
from scipy.spatial import ConvexHull  # noqa: E402

from . import core as px  # noqa: E402
from .core import generator  # noqa: E402

# ------------------------------------------------------------------------------------------
# Constants (each names its rule)
# ------------------------------------------------------------------------------------------
REACH = 0.86                 # a sticker's reach in units (<= core SPAN 0.88: margin 0.96 and the border ring)
STICKER_MIN_SIZE = 0.7       # K3 / 0.5 table: a shape that must read has Size >= 0.7; below, it is a bit
BODY_MIN = 0.645             # T2 bandTop >= 0.60 is measured with the anti-aliased band edges: keep the modal
                             # band at 0.645 of the core so the measured band clears 0.60 (the shares-only fitters)
T2_TOP = 0.607               # the render-checked fitter (_t2_fit) aims the measured estimate (px.t2_estimate on the
T2_BAND3 = 0.89              # rendered texture) at >= 0.607 / 0.89: T2 is >= 0.60 / 0.88 (a 512-px sticker loses ~0.004)
RIM_SHARE_MAX = 0.37         # a weighted line above this share of the core leaves the body under T2 with the paints:
                             # the shape is too thin, a twin carries the edge instead (hearts 0.35, gumdrop star 0.36)
RIM_SHARE_TWIN = 0.28        # the baked line a twin-carried sticker keeps (its share of the core): with the ink twin
                             # at 0.65 the sparkle reads 0.64 on phone at 0.20, more at 0.28 (T2 keeps the body >= 0.70)
STICKER_RIM_PX = 2.1         # R1 mode B / 0.6: the lit side of a sticker's ink line is >= 2.1 drawn px at gameplay
                             # (0.6's 2 px; an ink band that wide reads 1.00 at gameplay in every sizedread run) ...
STICKER_PHONE_PX = 1.5       # ... and >= 1.5 px on phone_small (11.4 px/stud: 4.4 % of the frame at Size 1.5), IN INK.
                             # Measured (sizedread R1 mode B on the booth sky, the heart at Size 1.5, phone 34 px): a 1.2-px
                             # lit side reads 0.34 in the mythic rim #7A1F4E and 0.47 in ink; 1.5 px of ink with the shadow
                             # weight reads 0.98-1.00 (the rejected heart_pink's even 1.5 px of ink: 1.00). Round-2 judge
LINE_INK = px.INK            # a sticker's line is ink #0B0820 in every tier (DESIGN.md thick ink outlines, U7.3): a tier
                             # rim mixes with the body at 1-2 phone px and drops under 3:1; the tier shows in the body
RIM_WEIGHT = 1.4             # the shadow side is (1 + RIM_WEIGHT) x the lit side: a brush line whose P90 width is
                             # >= 2 x its median (T3 weight change: 2.23 on the heart at 1.4, 1.85 at 1.25 with the
                             # heavier lit side), and the heavy side doubles as the shade
STAR_WEIGHT = {"pillow": 1.6, "sparkle": 1.75}   # a star's arms: the gumdrop star 1.6 (P90/median 2.4), the
                             # sparkle's narrow arms 1.75 (P90/median 3.0, twin-carried)
STAR_PHONE_PX = 1.1          # the gumdrop star's lit side on phone_small: its five arms put the heavy side on most of the
                             # perimeter, so 1.1 phone px of ink reads 0.78 there (1.5 px would take 0.46 of the core)
BIT_INK_PX = px.INK_LINE_PX  # a bit's ink line on its lit side: 1.12 drawn px at gameplay at the Size it is drawn for
                             # (PX.rimPx: the mean dark band >= 1 px at the declared Size) ...
BIT_WEIGHT = 0.15            # ... (1 + BIT_WEIGHT) x that on the shadow side (the colour body sits a little lit-side) ...
BIT_LINE_CAP = px.LINE_CAP   # ... and never deeper than 0.30 x the piece's local half-thickness (core.cap_line): the
                             # body keeps >= 0.60 of every piece (T2) and the ink stays an edge (PX.ink <= 0.45).
                             # g2r2: the old dark body (ink grown to 0.665 of the bit, "the v1 ink confetti") was
                             # called ink crumbs by all four look judges; they asked for ink 0.35-0.45 and a second fill
BIT_LINE_STEPS = (1.0, 1.15, 1.3, 1.5, 1.75, 2.0)   # the line tried at these multiples of BIT_INK_PX (see _bit_line)
BIT_MIN_PX = 1.12            # the capped line's mean width in drawn px at gameplay as _band_px reads it on the hard
                             # SDF (the 8-bit file measures ~10 % thinner: PX.rimPx minPx 1.0): a piece under it at
                             # the Size is refused with the Size that works
BIT_INK_MAX = 0.375          # ... and so is a piece whose line would hold more than this (the body must keep
                             # >= 0.625 of the piece: T2 bandTop measures ~0.01 under the body's share and needs
                             # 0.60): a small chunky piece at a small Size
BIT_ACCENT = 0.10            # a bit's second fill: a lighter lit-side crescent (the `accent` role), fitted under T2
COIN_DARK_SHARE = 0.34       # a coin bit: its darkest-shade line and edge band together hold this share (PX.ink)
TWIN_RATIO = 1.35            # an outline twin (L3 1.2-1.35x, PX.rimPx twinScale): the top of the range, for the Size
                             # 0.7-1.0 stickers whose shape must read on phone (round-2 judge)
TWIN_COLOUR = px.INK         # U7.3: twins ship at peak opacity 0.5-0.8 (core TWIN_OPACITY, resolve 2026-09-29); only ink
                             # reaches 3:1 on the sky there (4.6:1 at the 0.65 view opacity; the tier shades 2.1-2.8)
GLOSS_SHARE = 0.04           # icons/STYLE.md 5: one crisp highlight; T2 near-white <= 0.10 of the visible px
GLASS_SHARE = 0.10           # the jelly heart's sugar-glass layer along the lit side (a lighter flat value; the T2 fit
                             # shrinks it under the heavier line: 0.02-0.04 ships)
SUGAR_SHARE = 0.08           # the gumdrop star's sugar face: one lighter value along its lit arms (>= 0.15 L over the
                             # body, so it survives at 24 px: the round-2 facets did not)
NESTED_BAND = 0.075          # 2.12 two-value heart: the outer body-colour band inside the line (units)
CLEFT_ROUND = 0.06           # the heart's cleft is rounded by a morphological close of this radius (units x scale)
COIN_THICK = 0.28            # a coin bit's thickness as a share of its radius: the edge band is >= 15 % of the
                             # width at 50-62 degrees of turn (judge) [Choice: no coin in the library]
SPRINKLE_RATIOS = (2.6, 2.8, 2.9, 2.7)   # 2.13 capsules 3:1-5:1 [library]; ours are chunkier so a capsule holds
                                         # its 1-px line under BIT_LINE_CAP from Size 0.55 (g2r2: 3.0-3.5 needed 0.65)
SPRINKLE_FORMS = ((1.70, 2.6), (1.62, 2.5), (1.66, 2.6), (1.36, 2.1))   # (length, ratio): straight, C-bent,
                                         # S-wiggle, a short tapered drop ('bent' style)
SCALLOP_DEPTH = 0.07         # 2.6 Candy: 6-8 rounded scallops; notches deep enough to read at 64 px
COIN_POSES = ((0.0, 0.0), (32.0, 12.0), (50.0, -20.0), (62.0, 30.0))   # (turn about the vertical axis, lean): 0,
                             # 50 and 74 are three silhouettes (rotation-matched IoU <= 0.80); 62 was 0.84 from 50
RING_R = 0.885               # fixed outer radius of a ring (116#3 keeps 0.90-0.93; ours stays inside the 0.9375
                             # border ring and the 0.96 margin)
RING_BAND_15 = tuple(0.75 * 0.8 ** i for i in range(15))       # 2.6 plan A: band x 0.8 per frame, 0.75 -> 0.03
RING_CONT_15 = (1.0,) * 12 + (0.85, 0.61, 0.24)                # 2.6: continuous until band < 0.05, then arcs
RING_BAND_7 = (0.77, 0.52, 0.29, 0.12, 0.05, 0.03, 0.015)      # 2.16 #8: the 116#3 table (last value floored)
RING_CONT_7 = (1.0, 1.0, 1.0, 1.0, 1.0, 0.61, 0.24)            # 116#3 continuity
RING_SEED_R = 0.14           # pin 'sheet': frame 0 is a seed at 0.14 of the ring radius (x RING_CURVE's 0.62 start =
                             # 0.087 of the peak extent: C1 rings start <= 0.1, TM1 <= 1/3)
RING_GROW_R = 0.62           # pin 'sheet': frame 1 is the ring at 0.62 of its radius (C1: 30-50 % of final by 10 %)
RING_CURVE = ((0.0, 0.62), (0.15, 0.80), (0.5, 0.90), (1.0, 1.0))   # the Size curve (x Size) a 'sheet' ring is drawn
                             # for: an ease-in that still grows 11 % in the second half (C1) [Choice]
RING_SPRINKLE = (0.30, 0.15) # baked frosting sprinkles, length x width in units: 2x the v4 width, in ink (judge)
POP_OUTER = (0.09, 0.41, 0.68, 0.73, 0.78, 0.81, 0.83, 0.84, 0.84)   # 189#4 outer radius (extended to 9 used)
POP_BAND = (None, 0.78, 0.70, 0.44, 0.26, 0.13, 0.07, 0.045, 0.03)   # 189#4 band 0.78 -> 0.06, then broken
POP_CONT = (1.0,) * 6 + (0.8, 0.55, 0.25)
POP_WOBBLE = {"flower": 0.10, "heart": 0.03, "round": 0.10}   # hand-cut outline: outCV >= 0.08 (189#4 0.08-0.19)
POP_PETAL = 0.20             # the flower pop's petal depth (x R): 5 fat petals, outCV >= 0.08 with the wobble
POP_CURVE = ((0.0, 0.9), (1.0, 1.0))   # a pop sheet grows by itself: the Size stays about constant (2.6)
INK_PX = 2.6                 # R1 mode B: a dark band >= 2 px wide after resampling. 2.6 drawn px of ink #0B0820 keeps
                             # 2 solid px at any sub-pixel phase (a pixel >= 50 % ink still reads 3:1 on the sky)
RIM_PX = 3.0                 # the same for a tier's darkest shade (lighter than ink: it needs ~70-80 % coverage)
FROST_INK_PX = 3.4           # the frosting ring's thicker edge: it also reads at phone px (0.6: Size 2.4 is ~54 px on a
FROST_RIM_PX = 3.8           # phone, so 2.6/3.0 drawn px shrink under 2 px there); the pop ring keeps INK_PX/RIM_PX
                             # (measured: its peak frame fails T2 bandTop at 3.4/3.8)
BAND_FLOOR_PX = 2.2          # a thinning ring band is never drawn under this before it tears (the arcs' ends taper)
RING_BODY_MIN = 0.655        # T2 bandTop >= 0.60 measured with the anti-aliased band edges (see BODY_MIN)
RIM_ALL = 1.0e4              # 'the rest of the band' for a thin ring's darkest-shade fill (drawn px)
RING_LINE_K = 0.18           # no dark edge of a ring is wider than 0.18 x the band it sits on, in every mode, so the
                             # colour keeps >= 0.62 of the band to the last arc (PX.ink, LOOK.4: the old mid bands were
                             # 0.6-0.8 ink and the thin 'line' frames 1.00, on frames still 0.3-0.5 of the peak area)
MID_EDGE_PX = 2.0            # a mid band (judge 2026-09-29: a hue core while the band is >= 6 drawn px): an ink edge of
MID_CORE_PX = 2.0            # this on each side and a colour core >= MID_CORE_PX; a thick band whose body would be
                             # under 2 x the inner edge turns mid instead (no ink / sliver / shade pinstripes)
POP_EDGE_PX = 4.2            # a pop ring's ink on both edges of its thick frames: 2.1 px on phone_small (11.4 / 22.4
                             # of the gameplay px), so R1 mode B reads there too (judge issue 3: 0.16-0.69)
POP_INNER_PX = 2.8           # ... except the hole's edge when the hollow is small (<= POP_SMALL_HOLE of the ring's edge
POP_SMALL_HOLE = 0.3         # length): the outer ink alone carries >= 0.6 of the phone read there and the body stays
                             # T2's modal band (4.2 px on both edges left the peak at body 0.43 / ink 0.48)
POP_T2_STEPS = (1.0, 0.9, 0.8, 0.7, 0.6, 0.5)   # a pop frame that misses T2 (thick: the body under 0.60) or holds more
                             # ink than POP_INK_FIT is redrawn with both edges scaled by these steps, never under
POP_EDGE_MIN_PX = 1.5        # ... this many drawn px (the colour comes first: g2r2, PX.ink; R1 keeps >= 1 px)
POP_INK_FIT = 0.38           # the ink share a pop frame is fitted under (PX.ink's 0.45 on the 8-bit file)
POP_CLEAR = 0.55             # a pop ring's centre is cleared inside this share of its inner radius on every frame (no
                             # leftover marks over the pet: judge issue 2)
HOLE_SMOOTH_PX = 3.5         # a whole (untorn) ring's hole edge is opened and closed by this many texture px: no hair
                             # spurs, knobs or spike notches under 3 px at 256 (judge issue 2)
ARC_ROUND = 0.42             # a torn arc is opened by this share of its band: round ends, not square ink dashes
TEAR_WANDER = 0.40           # the sigma of a thin band's log thickness round the ring, the same for every seed (the
                             # noise is divided by its own std): bandCV 0.33-0.40 on thin frames (judge >= 0.25;
                             # 116#3 0.40-0.51). A max-normalised noise gave 0.22-0.39 by seed.
PALE = 0.55                  # 2.6 frosting ring: a pale body (tier hue toward white, one channel <= 230)
NEAR_WHITE = 235             # T2 / 0.5: all channels > 235 counts as near-white
CRUMB_STRETCH = 2.0          # dissolve crumbs are elongated lumps (aspect >= 1.3; 95#5 1.34-1.83)
CRUMB_PRUNE_PX = 1.5         # dissolve: pieces and tails under 2 x this (3 px of the cell) go before the line pass
GREY_EXTRA = {"accent": 0.97, "lip": 0.62, "spr": 0.05, "crease": 0.62, "glass": 0.97, "sugar": 0.99,
              "band": 0.78, "ink": px.GREY["rim"], "seam": 0.05, "edgeband": 0.66, "holeline": px.GREY["rim"]}
                             # extra role values of a tint texture
BIT_SETTINGS = {"Rotation": [-180, 180], "RotSpeed": [-300, 300], "Speed": [15, 25], "Drag": [6, 9],
                "Acceleration.Y": [3, 6], "Size": "0 -> peak @0.1-0.3 -> 0 (C1)", "Lifetime": [0.6, 1.5],
                "FlipbookFramerate": 0, "FlipbookStartRandom": True, "rule": "2.13, 6.4 [M]/[Choice]"}
SYMBOL_SETTINGS = {"Rotation": [-8, 8], "RotSpeed": [-15, 15], "Orientation": "FacingCameraWorldUp",
                   "LightEmission": 0, "rule": "2.12, C5 [M]"}


# ------------------------------------------------------------------------------------------
# Colour helpers
# ------------------------------------------------------------------------------------------
def _mix(a, b, t):
    return px.rgb_hex(px.hex_rgb(a) * (1 - t) + px.hex_rgb(b) * t)


def pale(hexc, t=PALE):
    """The tier hue toward white until one channel is <= 230 at most (2.0: a pale body never counts as
    near-white). Returns hex."""
    for k in range(40):
        c = _mix(hexc, "#FFFFFF", max(0.0, t - 0.02 * k))
        if min(int(c[i:i + 2], 16) for i in (1, 3, 5)) <= 230:
            return c
    return hexc


def _is_grey(tier):
    return tier in (None, "grey", "tint")


def _palettes(tier, n):
    """n cell palettes (dict) or None per cell for a grey tint texture."""
    if _is_grey(tier):
        return [None] * n
    if tier == "rainbow":
        return [px.palette(dict(body=px.RAINBOW[i % len(px.RAINBOW)], rim=px.INK, tier="rainbow")) for i in range(n)]
    if isinstance(tier, (list, tuple)):
        return [px.palette(t if t in px.TIERS else dict(body=t, rim=px.INK)) for t in (list(tier) * n)[:n]]
    if isinstance(tier, str) and tier not in px.TIERS:
        raise ValueError(f"tier {tier!r}: use grey, rainbow or one of {', '.join(px.TIERS)}")
    return [px.palette(tier)] * n


def _palette_ext(pal):
    """Colours of the extra roles for a baked palette: accent = a lighter layer, glass = the jelly's sugar-glass
    layer, facet = a pillow facet, band = 2.12's outer band, edgeband = a coin's edge or a folded back side."""
    return {"accent": pale(pal["body"], 0.35), "glass": pale(pal["body"], 0.40), "sugar": pale(pal["body"], 0.50),
            "band": pal["body"], "lip": pal["shade"], "spr": px.INK, "crease": pal["shade"], "seam": pal["rim"],
            "ink": px.INK, "edgeband": pal["edge"], "holeline": LINE_INK}


def _ink_line(extra=None):
    """Extra role colours of a sticker or bit: its line (a sticker) or dark body (a bit) is ink #0B0820 in every
    tier; the tier shows in the body or the colour core. Measured: at 12 px (smallread) the legendary / gold
    #5A3300, mythic #7A1F4E and clover #1D4508 shades mix with the core on thin bits and read 0.35-0.59 where ink
    holds >= 0.85; at phone_small the stickers' tier rims read 0.32-0.40 where ink reads 0.98-1.00 (STICKER_PHONE_PX).
    The coin keeps its tier shade (its dark body is also the coin's edge)."""
    return dict(extra or {}, rim=LINE_INK)


def _render(tn, pal, extra=None):
    """Toon -> Tex, grey (pal None) or colour-baked; extra roles get GREY_EXTRA values or _palette_ext. A palette
    whose proposed token (the Mythic rim, PLAYBOOK 7 item 21) is overridden by `extra` stops flagging it."""
    extra = dict(extra or {})
    if pal is None:
        vals = {k: GREY_EXTRA.get(k, 0.9) for k in tn.weights if k not in px.GREY}
        vals.update({k: v for k, v in extra.items() if isinstance(v, (int, float))})
        return tn.grey(vals)
    p = dict(pal)
    p.update({k: v for k, v in _palette_ext(pal).items() if k not in p})
    p.update({k: v for k, v in extra.items() if isinstance(v, str)})
    p["proposed"] = tuple(k for k in pal.get("proposed", ()) if p.get(k) == pal.get(k))
    for k in tn.weights:
        p.setdefault(k, p["body"])
    return tn.color(p)


# ------------------------------------------------------------------------------------------
# Drawing helpers (hi-res SDFs in units, negative inside)
# ------------------------------------------------------------------------------------------
def heart_sd(c, h=1.56, cx=0.0, cy=0.0, deg=0.0, chub=0.06, squash=1.0):
    """A symmetric chubby heart of height about h (the pop ring's heart outline and hollow: 189#4 shape). The
    sticker heart is candy_heart_sd (the v1 pack's symmetric icon heart is rejected)."""
    X, Y = px.rot(c.X, c.Y, deg, cx, cy)
    X = cx + (X - cx) / squash
    r = chub * h
    h2 = max(h - 2 * r / 1.094, 0.2)
    return (px.heart(X, Y, h2, cx, cy) - r) * min(1.0, squash)


def _convex_sd(X, Y, pts):
    """Distance field of a convex polygon (counter-clockwise points) as the max of its edge half-planes: exact
    inside, a lower bound outside (every use here unions it with the discs at its corners)."""
    out = None
    n = len(pts)
    for k in range(n):
        (x0, y0), (x1, y1) = pts[k], pts[(k + 1) % n]
        ex, ey = x1 - x0, y1 - y0
        ln = math.hypot(ex, ey) or 1.0
        d = ((X - x0) * ey - (Y - y0) * ex) / ln               # > 0 right of the edge = outside for CCW order
        out = d if out is None else np.maximum(out, d)
    return out


def candy_heart_sd(c, *, scale=1.0, deg=-14.0, squash=1.10, cx=0.0, cy=0.0, lobes=((-0.42, 0.22, 0.52), (0.40, 0.12, 0.43)),
                   tip=(0.16, -0.64, 0.20), bite=0, seed=0):
    """A candy heart (a conversation heart, not the symmetric icon heart: silhouette IoU <= 0.8 against the
    rejected v1 heart): a fuller left lobe, a smaller, lower right lobe, a blunt round tip pulled right, straight
    tangent sides (the hull of the three circles below the lobe line) and the lobes' own notch above it; wide
    (squash 1.10) and leaning `deg`. bite > 0 takes that many overlapping tooth marks out of the right lobe."""
    X, Y = px.rot(c.X, c.Y, deg, cx, cy)
    X, Y = (X - cx) / (scale * squash), (Y - cy) / scale
    (x1, y1, r1), (x2, y2, r2) = lobes
    circles = (lobes[0], lobes[1], tip)
    pts, ids = [], []
    for j, (x, y, r) in enumerate(circles):
        for a in np.linspace(0, 2 * math.pi, 720, endpoint=False):
            pts.append((x + r * math.cos(a), y + r * math.sin(a)))
            ids.append(j)
    pts, ids = np.asarray(pts), np.asarray(ids)
    v = ConvexHull(pts).vertices                              # the hull of discs = the discs + the polygon through
    keep = [i for k, i in enumerate(v) if ids[v[k - 1]] != ids[i] or ids[v[(k + 1) % len(v)]] != ids[i]]
    hull = np.minimum(_convex_sd(X, Y, [tuple(pts[i]) for i in keep]),      # their tangent points (<= 6 vertices)
                      np.minimum.reduce([px.circle(X, Y, r, x, y) for (x, y, r) in circles]))
    ln = math.hypot(x2 - x1, y2 - y1)
    tx, ty = (x2 - x1) / ln, (y2 - y1) / ln
    above = (X - x1) * (-ty) + (Y - y1) * tx                  # > 0 above the line through the lobe centres
    along = (X - x1) * tx + (Y - y1) * ty
    notch = np.maximum.reduce([-above, -along, along - ln])  # <= 0 above the line, between the lobe centres
    lobe = np.minimum(px.circle(X, Y, r1, x1, y1), px.circle(X, Y, r2, x2, y2))
    sd = np.minimum(np.maximum(hull, -notch), lobe)
    if bite:
        rng = np.random.default_rng(seed + 31)
        teeth = None
        for k in range(bite):
            a = math.radians(44 - 28 * k + rng.uniform(-4, 4))
            t = px.circle(X, Y, 0.16 + rng.uniform(-0.015, 0.015), x2 + 0.47 * math.cos(a), y2 + 0.47 * math.sin(a))
            teeth = t if teeth is None else np.minimum(teeth, t)
        sd = px.smooth_subtract(sd, teeth, 0.03)
    m = sd <= 0
    k = CLEFT_ROUND * scale * c.hunit            # a morphological close rounds the cleft (round 2: the line stepped
    if k >= 1.0:                                 # where the lobes meet)
        m = m | (ndimage.distance_transform_edt(ndimage.distance_transform_edt(~m) <= k) > k)
    return c.mask_sd(m)                # exact distances: the lobe circles' inner arcs never leave a crease line


def sparkle_sd(c, rx=0.60, ry=0.84, ra=0.28, rb=0.07, k=0.20, cx=0.0, cy=0.0, deg=0.0):
    """A chubby concave 4-point candy sparkle (2.2): four tapered arms (root radius ra, round tip radius rb)
    whose smooth-union fillets (k) curve the sides in; the vertical arms reach ry, the horizontal rx
    (ry / rx 1.2-1.5, 2.2)."""
    X, Y = px.rot(c.X, c.Y, deg, cx, cy)
    X, Y = X - cx, Y - cy
    sd = None
    for (tx, ty, r0) in ((0.0, ry, ra), (0.0, -ry, ra), (rx, 0.0, ra * 0.9), (-rx, 0.0, ra * 0.9)):
        L = math.hypot(tx, ty)
        tip = (tx * (L - rb) / L, ty * (L - rb) / L)
        a = px.tapered(X, Y, (0.0, 0.0), tip, min(r0, 0.95 * (L - rb)), rb)
        sd = a if sd is None else px.smooth_union(sd, a, k)
    return sd


GUMDROP_ARMS = ((96.0, 0.88, 0.36), (166.0, 0.68, 0.37), (232.0, 0.80, 0.38), (300.0, 0.72, 0.37), (20.0, 0.84, 0.35))
GUMDROP_BEND = (0, 26.0)     # (arm, degrees its outer half turns): one bent arm, a hand-squished candy (round-2 judge)


def pillow_star_sd(c, *, scale=1.0, lean=0.0, arms=GUMDROP_ARMS, bend=GUMDROP_BEND, tip=0.18, core=0.48, k=0.12,
                   jitter=0.0, cx=0.0, cy=0.0, seed=0):
    """Our gumdrop star (kit #4 'pillow'): five fat tapered arms of unequal reach (0.68-0.88) and root (0.35-0.38)
    round a swollen centre, soft valleys (smooth union k), round tips, and one arm bent (its outer half turns
    `bend` degrees): a squishy candy star, not the stock 5-point star (rotation- and squash-matched silhouette IoU
    0.75 against the rejected v1 star_pink; round-2's straight pillow star was 0.93). jitter > 0 moves each arm's
    angle and reach a little by seed. Returns (exact sdf, arm angles in degrees)."""
    rng = np.random.default_rng(seed + 7)
    X, Y = (c.X - cx) / scale, (c.Y - cy) / scale
    sd = px.circle(X, Y, core)
    out = []
    for i, (a0, L, r0) in enumerate(arms):
        a0 = a0 + lean + (rng.uniform(-6, 6) * jitter if jitter else 0.0)
        L = L * (1 + (rng.uniform(-0.06, 0.04) * jitter if jitter else 0.0))
        a = math.radians(a0)
        out.append(a0)
        if bend and i == bend[0]:
            b = math.radians(bend[1])
            mid = (0.5 * L * math.cos(a), 0.5 * L * math.sin(a))
            end = (mid[0] + 0.5 * (L - tip) * math.cos(a + b), mid[1] + 0.5 * (L - tip) * math.sin(a + b))
            arm = px.smooth_union(px.tapered(X, Y, (0.0, 0.0), mid, r0, 0.5 * (r0 + tip)),
                                  px.tapered(X, Y, mid, end, 0.5 * (r0 + tip), tip), 0.05)
        else:
            end = ((L - tip) * math.cos(a), (L - tip) * math.sin(a))
            arm = px.tapered(X, Y, (0.0, 0.0), end, r0, tip)
        sd = px.smooth_union(sd, arm, k)
    return c.mask_sd(sd <= 0), out


def capsule_sd(c, length, width, deg=0.0, bend=0.0, cx=0.0, cy=0.0, taper=1.0):
    """A (bent) capsule sprinkle: length tip to tip, width = 2 x radius; bend = sagitta / length."""
    r = width / 2
    half = length / 2 - r
    pts, rad = [], []
    for t in np.linspace(-1, 1, 11):
        x = half * t
        y = bend * length * (1 - t * t)
        a = math.radians(deg)
        pts.append((cx + x * math.cos(a) - y * math.sin(a), cy + x * math.sin(a) + y * math.cos(a)))
        rad.append(r * (1 - (1 - taper) * abs(t)))
    return px.polyline(c.X, c.Y, pts, rad)


def curl_sd(c, deg=0.0, turns=0.8, r0=0.56, r1=0.26, width=0.66):
    """A curled ribbon: a stroke that winds from radius r0 in to r1 over `turns` of a turn (a hook curl, not a full
    spiral), thinning a little toward the inside, its outer end tapered to 0.4 of the width over the first fifth:
    no free round knob (round 2: a full turn plus a round-capped tail read as a Q or 9 at 24 px; a closed spiral at
    this width overlaps into a dark ball). width 0.66 keeps a colour core inside the dark body at 12 px (ink 0.74 of
    the bit; 0.58 left 0.15 colour)."""
    pts, rad = [], []
    n = 32
    for k in range(n):
        t = k / (n - 1)
        a = math.radians(deg) + 2 * math.pi * turns * t
        r = r0 + (r1 - r0) * t
        pts.append((r * math.cos(a) + 0.05, r * math.sin(a)))
        rad.append(width / 2 * (1 - 0.2 * t) * (0.4 + 0.6 * min(1.0, t / 0.2)))
    return px.polyline(c.X, c.Y, pts, rad)


def wiggle_sd(c, length, width, amp, deg=0.0, cx=0.0, cy=0.0):
    """An S-wiggle sprinkle: a capsule of `width` whose centre line is one sine period of amplitude `amp`."""
    a = math.radians(deg)
    pts = []
    half = length / 2 - width / 2
    for t in np.linspace(-1, 1, 15):
        x, y = half * t, amp * math.sin(math.pi * t)
        pts.append((cx + x * math.cos(a) - y * math.sin(a), cy + x * math.sin(a) + y * math.cos(a)))
    return px.polyline(c.X, c.Y, pts, [width / 2] * len(pts))


WRAPPED_FORMS = {            # (body half-axes, neck x, fan reach, fan half-height, sides, knot radius): a 2x2 holds
                             # >= 3 silhouettes (judge 2026-09-29: pairwise rotation-matched IoU <= 0.80)
    "twist": ((0.38, 0.29), 0.34, 0.74, 0.28, (-1, 1), 0.0),
    "bonbon": ((0.47, 0.20), 0.42, 0.76, 0.19, (-1, 1), 0.0),     # a long bonbon, small fans
    "round": ((0.42, 0.40), 0.36, 0.64, 0.20, (-1, 1), 0.0),      # a round sweet, short fans
    "frill": ((0.40, 0.31), 0.34, 0.80, 0.36, (1,), 0.12),        # one big frill, a knot on the other end
}


def wrapped_sd(c, scale=1.0, deg=-18.0, cx=0.0, cy=0.0, seed=0, form="twist"):
    """Wrapped candy: an oval body, pinched necks, fan wrappers with a ruffled (scalloped) far edge. form
    (WRAPPED_FORMS): 'twist' (two fans), 'bonbon' (a long body, small fans), 'round' (a round sweet) or 'frill'
    (one big frill and a knot). Returns (silhouette, body_oval, wrappers) SDFs."""
    (bx, by), neck, reach, fl0, sides, knot = WRAPPED_FORMS[form]
    rng = np.random.default_rng(seed)
    X, Y = px.rot(c.X, c.Y, deg, cx, cy)
    X, Y = (X - cx) / scale, (Y - cy) / scale
    ox = -0.08 if len(sides) == 1 else 0.0          # a one-frill candy sits a little toward its knot
    body = px.ellipse(X, Y, bx, by, ox, 0.0)
    fans = []
    for s_ in sides:
        fl = fl0 + rng.uniform(-0.02, 0.02)
        fan = px.polygon(X, Y, [(ox + s_ * neck, -0.07), (ox + s_ * reach, -fl), (ox + s_ * reach, fl),
                                (ox + s_ * neck, 0.07)])
        fan = px.offset(fan, 0.03)
        ruff = None                                  # ruffles: three round bumps on the far edge
        rr = 0.105 * fl0 / 0.28
        for k, yy in enumerate((-fl * 0.66, 0.0, fl * 0.66)):
            b = px.circle(X, Y, rr + 0.01 * (k % 2), ox + s_ * (reach - 0.02 + rng.uniform(-0.01, 0.01)), yy)
            ruff = b if ruff is None else np.minimum(ruff, b)
        fans.append(px.smooth_union(fan, ruff, 0.04))
    if knot:
        fans.append(px.circle(X, Y, knot, ox - bx - 0.05, 0.0))
    wr = fans[0] if len(fans) == 1 else np.minimum.reduce(fans)
    sil = px.smooth_union(body, wr, 0.045)
    return sil * scale, body * scale, wr * scale


def gumdrop_sd(c, scale=1.0, cx=0.0, cy=0.0, deg=0.0):
    """A gumdrop: a round dome on a flat base that flares a little at the foot, every corner rounded (round 2:
    the dome on a squared box read as a light bulb in a tombstone). A dark-body bit's colour core is this shape
    inset, so it is a dome too (no socket nub)."""
    X, Y = px.rot(c.X, c.Y, deg, cx, cy)
    X, Y = (X - cx) / scale, (Y - cy) / scale
    dome = np.maximum(px.circle(X, Y, 0.60, 0.0, -0.08), -(Y + 0.08))   # the upper half-disc: its widest point
    foot = px.offset(px.polygon(X, Y, [(-0.61, -0.60), (0.61, -0.60), (0.55, -0.08), (-0.55, -0.08)]), 0.05)
    return c.mask_sd(np.minimum(dome, foot) <= 0)     # sits where the foot starts to flare; a flat bottom. Exact
                                                       # (EDT): the union's inner seam must not inset as a gap


# ------------------------------------------------------------------------------------------
# Shading: a hand-weighted line plus flat paints (T2 flat bands, T3 weight change, T4 / 0.6 / R1 edge)
# ------------------------------------------------------------------------------------------
def _light():
    L = np.asarray(px.LIGHT, np.float64)
    return L / np.linalg.norm(L)


def _wedge(c, center, deg, half):
    """A field <= 0 inside the angular wedge (deg +- half degrees) seen from `center` (units)."""
    dx, dy = c.X - center[0], c.Y - center[1]
    r = np.hypot(dx, dy)
    a = math.radians(deg)
    cosv = (dx * math.cos(a) + dy * math.sin(a)) / np.maximum(r, 1e-6)
    return (math.cos(math.radians(half)) - cosv) * np.maximum(r, 0.05)


def _centroid(c, sd):
    m = c.lo(sd) <= 0
    if not m.any():
        return 0.0, 0.0
    return float(c.lo(c.X)[m].mean()), float(c.lo(c.Y)[m].mean())


def lit_band(c, sd, width, *, half=180.0, center=None, deg=None):
    """The part of a shape within `width` units of its lit edge (a crescent along the side facing LIGHT),
    limited to a wedge of +-half degrees round the light direction seen from `center`: a streak on a lobe
    or an arm, a crescent on a disc, a glass layer when wide. Region SDF (<= 0 inside)."""
    L = _light()
    reg = np.maximum(sd, -c.shift(sd, -width * L[0], -width * L[1]))
    if half < 180.0:
        center = center or _centroid(c, sd)
        reg = np.maximum(reg, _wedge(c, center, math.degrees(math.atan2(L[1], L[0])) if deg is None else deg, half))
    return reg


def solve_lit_band(c, sd, share, *, half=180.0, center=None, deg=None, lo=None, hi=0.6, core=None):
    """lit_band() whose area is `share` of the core (of `core`, default sd) by bisection on the width.
    Returns (region, width)."""
    m = c.lo(sd if core is None else core) <= 0
    n = max(int(m.sum()), 1)
    L = _light()
    lsd = c.lo(sd)
    wedge = None
    if half < 180.0:
        ctr = center or _centroid(c, sd)
        dx, dy = c.lo(c.X) - ctr[0], c.lo(c.Y) - ctr[1]
        a = math.radians(math.degrees(math.atan2(L[1], L[0])) if deg is None else deg)
        r = np.hypot(dx, dy)
        wedge = (math.cos(math.radians(half)) - (dx * math.cos(a) + dy * math.sin(a)) / np.maximum(r, 1e-6)) * np.maximum(r, 0.05)

    def area(w):                                  # on the output-px samples (the hi-res region is built once)
        reg = np.maximum(lsd, -px.lo_shift(lsd, -w * L[0], -w * L[1], c.unit_px))
        if wedge is not None:
            reg = np.maximum(reg, wedge)
        return float((reg <= 0).sum()) / n

    w = px.share_solver(area, lo if lo is not None else c.px(1.0), hi, target=share, iters=12)
    return lit_band(c, sd, w, half=half, center=center, deg=deg), w


LINE_BLEND = 0.6             # the lit inset and the LIGHT-shifted inset meet in a smooth max over this x the lit width:
                             # where they cross at a concave corner (the heart's cleft) the line turned with a kink


def _line_inner(c, sd, rim, weight, core_open=0.0, blend=LINE_BLEND, cap=0.0):
    """The inner contour of a weighted brush line (hi-res SDF, <= 0 inside the colour): the silhouette inset by
    2 x rim (a fraction of the frame width, as toon()) and pulled toward LIGHT by weight x that, so the shadow side
    is (1 + weight) x the lit side; the two insets join in a smooth max (blend x the lit width, LINE_BLEND), so the
    weight turns without a kink at concave corners (round 2: the heart's cleft); blend 0 is a hard max. core_open > 0
    (units) opens the colour core by that radius: slivers thinner than 2 x core_open (a gumdrop's base, a wrapper
    tip) join the ink instead of floating in it. cap > 0 (bits: BIT_LINE_CAP) holds the line to cap x the local
    half-thickness (core.cap_line), so a thin part keeps its colour."""
    L = _light()
    ru = 2.0 * rim
    d = weight * ru
    if d > 0 and blend > 0:
        inner = -px.smooth_union(-(sd + ru), -(c.shift(sd, d * L[0], d * L[1]) + ru), blend * ru)
    elif d > 0:
        inner = np.maximum(sd + ru, c.shift(sd, d * L[0], d * L[1]) + ru)
    else:
        inner = sd + ru
    if core_open > 0:
        m = inner <= 0
        k = core_open * c.hunit
        er = ndimage.distance_transform_edt(m) > k
        inner = c.mask_sd((ndimage.distance_transform_edt(~er) <= k) & m) if er.any() else np.full_like(inner, 1e3)
    if cap > 0:
        inner = px.cap_line(c, sd, inner, cap)
    return inner


def _toon_paint(c, sd, inner, paints=(), meta=None, line="rim"):
    """Role coverage: `line` between the silhouette sd and the inner contour, paints [(region_sdf, role), ...] in
    order inside it, the body elsewhere. Returns a core Toon."""
    a = c.cov(sd)
    i1 = np.minimum(c.cov(inner), a)
    w = {line: a - i1}
    taken = np.zeros_like(a)
    for region, role in paints:
        if region is None:
            continue
        e = np.clip(np.minimum(c.cov(np.maximum(region, inner)), i1) - taken, 0, None)
        w[role] = w.get(role, 0) + e
        taken = taken + e
    w["body"] = np.clip(i1 - taken, 0, None)
    weights = {k: np.clip(c.down(v), 0, 1) for k, v in w.items()}
    return px.Toon(weights, np.clip(c.down(a), 0, 1), dict(meta or {}, kind="sprite", lint="crisp"))


def hero_toon(c, sd, *, rim, weight=RIM_WEIGHT, paints=(), meta=None, core_open=0.0):
    """Toon roles of a sticker whose ink is a brush line (core px.hero_toon's model): `rim` (a fraction of the frame
    width) on the lit side, (1 + weight) x rim on the shadow side: the weight change reads hand-drawn (T3: P90 >= 2 x
    median) and the heavy side is the shade. paints = [(region_sdf, role), ...] fill the inside in order; the body
    is the rest. Holes and bites get their weighted line too (everything derives from sd). Returns a core Toon."""
    inner = _line_inner(c, sd, rim, weight, core_open)
    return _toon_paint(c, sd, inner, paints, dict(meta or {}, rim=rim, weight=weight))


def weighted_share(c, sd, rim, weight=RIM_WEIGHT):
    """Share of the core the weighted line takes (core px.weighted_share: the output-px estimate hero_toon lands on)."""
    return px.weighted_share(c, sd, rim, weight)


def sticker_rim(size, phone_px=STICKER_PHONE_PX):
    """The lit side of a sticker's ink line as a fraction of the frame width: >= 2 % (0.6), >= STICKER_RIM_PX at
    gameplay and >= phone_px on phone_small (2 x Size x 11.4 px). Size 1.5: 0.0439 (2.95 px gameplay, 1.5 px
    phone) for a heart; the gumdrop star 0.0322 (STAR_PHONE_PX)."""
    return max(px.rim_fraction(size, min_px=STICKER_RIM_PX), phone_px / (2.0 * size * px.PHONE_PPS))


def bit_band_min(size):
    """A bit's lit-side ink line in units (1 unit = Size x 22.4 px at gameplay): BIT_INK_PX drawn px at the Size it
    ships at (PX.rimPx: the band >= 1 px at gameplay)."""
    return BIT_INK_PX / (max(size, 1e-3) * px.GAMEPLAY_PPS)


def _band_px(c, sd, inner, size):
    """(the line's mean width in drawn px at gameplay at `size`, its share of the piece), measured on the output
    grid as PX.rimPx does (2 x mean(EDT - 0.5) over the band)."""
    solid, core = c.lo(sd) <= 0, c.lo(inner) <= 0
    band = solid & ~core
    if not band.any():
        return 0.0, 0.0
    d = ndimage.distance_transform_edt(solid)
    w = 2.0 * float(np.mean(d[band] - 0.5))
    return w * 2.0 * size * px.GAMEPLAY_PPS / c.w, float(band.sum()) / max(int(solid.sum()), 1)


def _bit_line(c, sd, size, why=None):
    """A bit's edge: an ink line of BIT_INK_PX drawn px on the lit side at the Size, (1 + BIT_WEIGHT) x on the shadow
    side, held to BIT_LINE_CAP of the local half-thickness. Refuses a piece whose capped line is under BIT_MIN_PX at
    the Size (bits spread at random, so no twin can carry their edge): the message names the Size that works."""
    def at(s):
        """(rim, drawn px, share, ok) at Size s: the thinnest line of BIT_LINE_STEPS x BIT_INK_PX whose capped mean
        width holds BIT_MIN_PX (a shape with thin arms loses width to the cap, so its line is drawn a step wider)."""
        out = None
        for f in BIT_LINE_STEPS:
            r_ = 0.5 * f * bit_band_min(s)
            d_, sh_ = _band_px(c, sd, _line_inner(c, sd, r_, BIT_WEIGHT, cap=BIT_LINE_CAP), s)
            out = out or (r_, d_, sh_, False)
            if sh_ > BIT_INK_MAX:
                break
            if d_ >= BIT_MIN_PX:
                return r_, d_, sh_, True
        return out

    r, drawn, share, ok = at(size)
    if not ok:
        need = None
        for k in range(1, 21):                       # the smallest Size (0.05 steps) where both hold
            s_ = round(size + 0.05 * k, 2)
            if at(s_)[3]:
                need = s_
                break
        raise ValueError(f"size {size}: an ink line would eat this piece at this Size - held to {BIT_LINE_CAP} of its "
                         f"local width the line is {drawn:.2f} px at gameplay (the 1-px PX.rimPx floor reads as "
                         f"{BIT_MIN_PX} here) and holds {share:.2f} of the piece (at most {BIT_INK_MAX}: T2, PX.ink). "
                         + (f"Draw it for size >= {need:.2f}, or pick a chunkier piece" if need else
                            "No Size up to +1.0 holds it: pick a chunkier piece"))
    out = {"mode": "bit_line", "rim": round(r, 5), "weight": BIT_WEIGHT, "cap": BIT_LINE_CAP, "share": round(share, 3),
           "band_units": round(2 * r, 4), "band_px_gameplay": round(drawn, 2),
           "colour": "ink #0B0820 in every tier (_ink_line); the coin keeps its tier shade",
           "rule": "PX.ink (the ink is an edge: <= 0.45 of the piece, target 0.30-0.40) and PX.rimPx (the line's mean "
                   "width >= 1 px at gameplay at the declared Size); bits carry no twin"}
    if why:
        out["why"] = why
    return out


def edge_for(c, sd, size, weight=RIM_WEIGHT, *, twin_ok=True, phone_px=STICKER_PHONE_PX):
    """The dark edge for a Size (PLAYBOOK 0.6, 2.2, 2.12, 2.13, R1 mode B), as {mode, rim, weight, ...}:
    - bit (Size < 0.7): a colour body inside an ink LINE (_bit_line): bit_band_min(Size) on the lit side, heavier
      on the shadow side, held to BIT_LINE_CAP of the local half-thickness (PX.ink);
    - baked: an ink line whose lit side is sticker_rim(Size) (>= STICKER_RIM_PX at gameplay and STICKER_PHONE_PX on
      phone), the shadow side (1 + weight) x that, when the line leaves the body room (<= RIM_SHARE_MAX of the core);
    - twin: a thin shape (a sparkle's arms) where that line would eat the body: a TWIN_RATIO outline twin in ink at
      peak opacity 0.5-0.8 (U7.3) carries the read, and a thinner baked line keeps close range. twin_ok=False (a
      variant sheet of spread bits: no twin can follow them) gives the bit line instead."""
    if size < STICKER_MIN_SIZE:
        return _bit_line(c, sd, size)
    r = sticker_rim(size, phone_px)
    rule = (f"0.6 / 2.12 / R1 mode B: an ink line, lit side {r * 2 * size * px.GAMEPLAY_PPS:.2f} px at gameplay and "
            f"{r * 2 * size * px.PHONE_PPS:.2f} px on phone_small, shadow side x{1 + weight:g}")
    if weighted_share(c, sd, r, weight) <= RIM_SHARE_MAX:
        return {"mode": "baked", "rim": round(r, 5), "weight": weight, "colour": LINE_INK, "rule": rule}
    if not twin_ok:
        return _bit_line(c, sd, size, why="the baked line would eat the piece and no twin can follow spread bits")
    r2 = px.share_solver(lambda x: weighted_share(c, sd, x, weight), c.px(1.0), r, target=RIM_SHARE_TWIN, iters=12)
    return {"mode": "twin", "rim": round(r2, 5), "rim_baked": round(r, 5), "weight": weight, "colour": LINE_INK,
            "rule": f"2.2 / L3 / U7.1 / U7.3: a {TWIN_RATIO}x ink outline twin at peak opacity 0.5-0.8 carries the "
                    "read; the thinner baked line keeps close range"}


TWIN_PEAK_OPACITY = (0.65, 0.8)   # inside U7.3's 0.5-0.8: the sparkle at Size 1.0 with its ink twin reads 0.56 on
                                  # phone_small at 0.5, 0.99 at 0.65 and 1.00 at 0.8 (sizedtwin on the booth sky)


def twin_for(size, ratio=TWIN_RATIO, color=TWIN_COLOUR):
    """The outline twin of a twin-carried sticker: core twin_spec (U7.3, L3) at TWIN_RATIO x in ink (the tier shades
    stay under 3:1 on the sky at 0.5-0.8), its peak opacity held to TWIN_PEAK_OPACITY (the top of U7.3's range)."""
    spec = px.twin_spec("outline", ratio=ratio, size=size, color=color)
    spec.update(peakOpacity=list(TWIN_PEAK_OPACITY),
                peakTransparency=[round(1 - TWIN_PEAK_OPACITY[1], 2), round(1 - TWIN_PEAK_OPACITY[0], 2)],
                viewOpacity=TWIN_PEAK_OPACITY[0],
                opacityNote="U7.3 0.5-0.8; this sticker needs >= 0.65 for its phone_small read on the sky")
    return spec


PHONE_TWINKLE_BELOW = 0.9    # a twin-carried sticker under this Size is a twinkle on phone_small, not a symbol (0.5:
                             # "anything whose shape must read has Size >= 0.7"; measured with the 1.35x ink twin at
                             # 0.65 on the booth sky)


def _meta_common(tex, *, role, kit, size, edge, settings, tier, extra=None):
    p = px.palette(tier) if isinstance(tier, str) and tier in px.TIERS else None
    if isinstance(edge, dict) and edge.get("mode") == "twin":
        edge = dict(edge, twin=edge.get("twin") or twin_for(size),          # a generator's own twin stays
                    phoneRole="twinkle (the shape reads at gameplay; on phone_small it is a glint)"
                    if size < PHONE_TWINKLE_BELOW else "symbol (the twin carries the shape on phone_small)")
    tex.meta.update(family="sticker", role=role, kit=kit, size=size, edge=edge, settings=settings,
                    tier=tier if isinstance(tier, str) else list(tier))
    pal = tex.meta.get("palette") or {}
    if p and p["proposed"] and any(pal.get(k) == p[k] for k in p["proposed"]):
        tex.meta["proposed"] = f"{tier} {', '.join(p['proposed'])} token needs the user's OK (PLAYBOOK 7 item 21)"
    elif not (p is None and tex.meta.get("proposed")):
        tex.meta.pop("proposed", None)
    if extra:
        tex.meta.update(extra)
    return tex


def _variant_sheet(frames, **meta):
    sh = px.sheet(frames, 2, mode="Loop", lint="variant", **meta)
    sh.meta.update(fps=0, startRandom=True, technique="variant set: FlipbookFramerate 0 + FlipbookStartRandom (T6)")
    for k in ("warning", "reduced"):                # per-frame notes never describe the whole sheet
        sh.meta.pop(k, None)
    merged = {}
    for f in frames:                                # every cell's colours, not frame 0's only
        for k, v in (f.meta.get("palette") or {}).items():
            merged.setdefault(k, v)
    if merged:
        sh.meta["palette"] = merged
    return sh


def _sheet_palette(sh, frames):
    """Every frame's colours in the sheet's meta palette (px.sheet keeps frame 0's: a ring's seed frame has no
    inner edge colour, so a proposed tier token used from frame 1 went unflagged)."""
    merged = dict(sh.meta.get("palette") or {})
    for f in frames:
        for k, v in (f.meta.get("palette") or {}).items():
            merged.setdefault(k, v)
    if merged:
        sh.meta["palette"] = merged
    return sh


def _check_layout(layout, allowed):
    if layout not in allowed:
        raise ValueError(f"layout {layout!r}: this generator makes {', '.join(allowed)}")


def _shares_meta(tn):
    return {k: round(v, 3) for k, v in tn.shares().items()}


def _solve_paint(c, sd, share, **kw):
    """solve_lit_band() region, or None when share is 0."""
    return solve_lit_band(c, sd, share, **kw)[0] if share > 0 else None


PAINT_SCALES = (1.0, 0.75, 0.5, 0.35, 0.25, 0.15, 0.0)


def _t2_fit(c, sd, edge, paints_fn, *, weight, render=None, merge=()):
    """The line (computed once) with the paints from paints_fn(scale); the paints shrink (PAINT_SCALES) until T2
    holds. render(Toon) -> Tex: the check is px.t2_estimate on the rendered texture (the measure's luma bands:
    roles of near-equal luma merge there) at >= T2_TOP / T2_BAND3; without render, the role shares (the body +
    `merge` >= BODY_MIN). Returns (Toon, scale)."""
    inner = _line_inner(c, sd, edge["rim"], weight, cap=BIT_LINE_CAP if edge.get("mode") == "bit_line" else 0.0)
    tn, s = None, 1.0
    for s in PAINT_SCALES:
        tn = _toon_paint(c, sd, inner, paints_fn(s), dict(rim=edge["rim"], weight=weight))
        if render is not None:
            est = px.t2_estimate(render(tn))
            if est["bandTop"] >= T2_TOP and est["band3"] >= T2_BAND3:
                break
        else:
            sh = tn.shares()
            if sh.get("body", 0.0) + sum(sh.get(k, 0.0) for k in merge) >= BODY_MIN:
                break
    return tn, s


def _weight(edge, size):
    return BIT_WEIGHT if edge.get("mode") == "bit_line" else edge.get("weight", RIM_WEIGHT)


# ------------------------------------------------------------------------------------------
# Stickers (symbols): candy heart, candy star
# ------------------------------------------------------------------------------------------
HEART_FORMS = (              # four heart forms that differ in shape, not pose (rotation- and mirror-matched pairwise
                             # silhouette IoU <= 0.80; round 2's leans and bites were 0.81-0.90): our candy heart, a
                             # tall narrow heart, a round-lobed puffy heart and one whose tip swings out
    ("candy", dict(deg=-14.0, squash=1.10)),
    ("tall", dict(lobes=((-0.30, 0.30, 0.40), (0.30, 0.26, 0.37)), tip=(0.02, -0.80, 0.14), deg=-8.0, squash=0.82)),
    ("puffy", dict(lobes=((-0.36, 0.14, 0.50), (0.36, 0.14, 0.50)), tip=(0.0, -0.50, 0.28), deg=6.0, squash=1.0)),
    ("swing", dict(lobes=((-0.44, 0.26, 0.44), (0.22, 0.32, 0.29)), tip=(0.64, -0.62, 0.11), deg=-6.0, squash=1.0)),
)
BITE_MIN_SIZE = 0.5          # a bite reads only on a sticker: a bitten heart BIT reads as a boot at 12-24 px (round 2)
HEART_FILL = 0.86            # 2.12: a heart fills about 80-85 % of the frame (its larger bounding side; 0.86 gives
                             # the weighted line room)


def fitted_heart_sd(c, fill=HEART_FILL, **kw):
    """candy_heart_sd scaled so its larger bounding side is `fill` of the frame and its bounding box is centred
    (any lean, squash or bite: the cell margin holds)."""
    cl = px.Canvas(32)                           # the extent is a share of the frame: measure it on a small canvas,
    m = candy_heart_sd(cl, **dict(kw, scale=0.5, cx=0.0, cy=0.0)) <= 0     # at half size so no pose clips
    ys, xs = np.nonzero(m)
    h = m.shape[0] / 2.0                         # hi-res px per unit
    ext = 2.0 * max(xs.max() - xs.min() + 1, ys.max() - ys.min() + 1) / float(m.shape[0])
    k = kw.get("scale", 1.0) * fill / ext
    bx = ((xs.min() + xs.max() + 1) / 2.0 - h) / h * (k / 0.5)
    by = (h - (ys.min() + ys.max() + 1) / 2.0) / h * (k / 0.5)
    return candy_heart_sd(c, **dict(kw, scale=k, cx=-bx, cy=-by))


def _heart_paints(c, sd, edge, style, size, gloss="auto"):
    """paints_fn(scale) of a candy heart: the jelly's sugar-glass layer along the lit side, 2.12's nested band,
    and a streak highlight on the full left lobe (bits get none: they are 12-16 px on screen)."""
    bit = size < STICKER_MIN_SIZE
    ctr = _centroid(c, sd)
    inner = sd + 2 * edge["rim"]
    cache = {}

    def paints(s):
        if s <= 0 or bit:
            return []
        if s in cache:
            return cache[s]
        out = []
        if gloss != "none":
            out.append((_solve_paint(c, inner + c.px(3.0), GLOSS_SHARE * s, half=34.0, core=sd,
                                     center=(ctr[0] - 0.36, ctr[1] + 0.24)), "highlight"))
        if style in ("jelly", "bitten"):
            out.append((_solve_paint(c, inner, GLASS_SHARE * s, core=sd), "glass"))       # the sugar-glass layer
        if style == "nested":
            out.append((np.maximum(inner, -(inner + NESTED_BAND * s)), "band"))            # 2.12 outer band
        cache[s] = out
        return out

    return paints


def _heart_frame(c, *, size, style, form=None, bite=None, seed=0, gloss="auto", render=None, twin_ok=True):
    """One heart: `form` a HEART_FORMS kwargs dict (default our candy heart), the style's bite (a sticker only:
    none below BITE_MIN_SIZE), the ink line for the Size and the paints fitted to T2 on the rendered texture."""
    rng = np.random.default_rng(seed)
    teeth = (3 if style == "bitten" else 0) if bite is None else bite
    if size < BITE_MIN_SIZE:
        teeth = 0
    kw = dict(form or HEART_FORMS[0][1])
    sd = fitted_heart_sd(c, scale=1 + rng.uniform(-0.01, 0.01), bite=teeth, seed=seed, **kw)
    edge = edge_for(c, sd, size, twin_ok=twin_ok)
    tn, s = _t2_fit(c, sd, edge, _heart_paints(c, sd, edge, style, size, gloss), weight=_weight(edge, size),
                    render=render)
    return tn, dict(edge, paintScale=s)


def _nested_colours(tier, style):
    """'nested': the centre is the lighter value (it holds the T2 share), the outer band the tier body."""
    if style != "nested":
        return None
    if _is_grey(tier):
        return {"body": 0.95, "band": 0.78}
    p = px.palette(tier) if tier in px.TIERS else None
    return {"body": pale(p["body"], 0.30), "band": p["body"]} if p else None


@generator("heart", roles=("kit#12 heart sticker", "hero symbol", "pet or love moment", "mini heart"))
def heart(seed: int = 0, size: float = 1.5, layout: str = "None", style: str = "jelly", tier: str = "grey",
          res: int = 512, gloss: str = "auto"):
    """Candy heart sticker (kit #12), our own silhouette: unequal round lobes, a blunt tip, a lean (silhouette
    IoU <= 0.8 against the rejected v1 heart). Its line is ink #0B0820 in every tier, a brush line sized for the
    Size (sticker_rim: >= STICKER_RIM_PX at gameplay and >= STICKER_PHONE_PX on phone_small on the lit side),
    (1 + RIM_WEIGHT) x on the shadow side, which is also the shade. style 'jelly' (default: a lighter sugar-glass
    layer along the lit side and a streak highlight on the left lobe), 'bitten' (jelly with three tooth marks out
    of the right lobe; a sticker only) or 'nested' (2.12's two-value heart: a body-colour outer band round a
    lighter centre). The paints shrink until T2 holds on the rendered texture. gloss 'auto' or 'none'. layout 2x2
    = the four HEART_FORMS (candy, tall, puffy, swing: they differ in shape, not pose): mini hearts (Size < 0.7 =
    dark-body bits); a variant sheet never leans on a twin (a random start cell has no twin to match)."""
    _check_layout(layout, ("None", "2x2"))
    if style not in ("jelly", "bitten", "nested"):
        raise ValueError("heart style must be jelly, bitten or nested")
    extra = _ink_line(_nested_colours(tier, style))
    if layout == "None":
        c = px.Canvas(res)
        pal = _palettes(tier, 1)[0]
        tn, note = _heart_frame(c, size=size, style=style, seed=seed, gloss=gloss,
                                render=lambda t: _render(t, pal, extra))
        tex = _render(tn, pal, extra)
        return _meta_common(tex, role="heart sticker", kit="#12", size=size, edge=note, settings=SYMBOL_SETTINGS,
                            tier=tier, extra={"shares": _shares_meta(tn), "lint": "crisp", "style": style})
    frames, pals, notes = [], _palettes(tier, 4), []
    for i, (name, form) in enumerate(HEART_FORMS):
        c = px.Canvas(res)
        tn, note = _heart_frame(c, size=size, style=style, form=form, seed=seed + i, gloss=gloss, twin_ok=False,
                                render=lambda t, p=pals[i]: _render(t, p, extra))
        frames.append(_render(tn, pals[i], extra))
        notes.append(note)
    sh = _variant_sheet(frames)
    return _meta_common(sh, role="mini heart variants", kit="#11/#12", size=size, edge=_thinnest(notes),
                        settings=BIT_SETTINGS if size < STICKER_MIN_SIZE else SYMBOL_SETTINGS, tier=tier,
                        extra={"style": style, "cells": [n for n, _ in HEART_FORMS]})


def _thinnest(notes):
    """The edge note a variant sheet declares: the thinnest cell (PX.rimPx judges the thinnest cell)."""
    return min(notes, key=lambda n: n.get("band_units", 2 * n.get("rim", 1.0)))


def _star_shape(c, kind, *, deg=0.0, seed=0):
    """The silhouette (exact SDF) and arm angles of one star cell: 'sparkle' (2.2 chubby 4-point, vertical 1.4x),
    'sparkle_tall' (a slim 4-point, vertical 2.2x), 'cluster' (a sparkle with a smaller one at its shoulder),
    'pillow' (the gumdrop star) or 'pillow_b' (the gumdrop star with another arm bent and its arms moved by seed)."""
    rng = np.random.default_rng(seed)
    if kind == "sparkle":
        return c.mask_sd(sparkle_sd(c, rx=0.60 + rng.uniform(-0.02, 0.02), ry=0.84, deg=deg) <= 0), [90.0, 0.0, 180.0, 270.0]
    if kind == "sparkle_tall":
        return c.mask_sd(sparkle_sd(c, rx=0.40, ry=0.88, ra=0.24, rb=0.07, k=0.16, deg=deg) <= 0), [90.0, 270.0]
    if kind == "cluster":
        big = sparkle_sd(c, rx=0.44, ry=0.64, ra=0.22, rb=0.06, k=0.16, cx=-0.20, cy=-0.18, deg=deg)
        small = sparkle_sd(c, rx=0.25, ry=0.34, ra=0.12, rb=0.045, k=0.09, cx=0.50, cy=0.48, deg=deg)
        return px.union_exact(c, big, small), [90.0]
    if kind == "pillow":
        return pillow_star_sd(c, lean=deg, seed=seed)
    if kind == "pillow_b":
        return pillow_star_sd(c, lean=deg + 17.0, bend=(2, -30.0), jitter=1.0, seed=seed + 3)
    raise ValueError(f"unknown star cell {kind!r}")


def _star_frame(c, *, size, style, deg, seed, kind=None, gloss="auto", render=None, twin_ok=True):
    """One candy star: its silhouette, the ink line for the Size (STAR_WEIGHT by style), a highlight streak on the
    arm nearest the light and, on the gumdrop star, a sugar face (one lighter value along the lit arms)."""
    kind = kind or style
    sd, arms = _star_shape(c, kind, deg=deg, seed=seed)
    stl = "pillow" if kind.startswith("pillow") else "sparkle"
    edge = edge_for(c, sd, size, STAR_WEIGHT[stl], twin_ok=twin_ok,
                    phone_px=STAR_PHONE_PX if stl == "pillow" else STICKER_PHONE_PX)
    inner = sd + 2 * edge["rim"]
    Ld = math.degrees(math.atan2(px.LIGHT[1], px.LIGHT[0]))
    bit = edge["mode"] == "bit_line"
    cache = {}

    def paints(s):
        if s <= 0 or bit:
            return []
        if s in cache:
            return cache[s]
        out = []
        if gloss != "none":
            aim = max(arms, key=lambda a: math.cos(math.radians(a - Ld)))
            ctr = (0.30 * math.cos(math.radians(aim)), 0.30 * math.sin(math.radians(aim)))
            out.append((_solve_paint(c, inner + c.px(3.0), GLOSS_SHARE * 0.6 * s, half=30.0, center=ctr, deg=aim,
                                     core=sd), "highlight"))
        if stl == "pillow":                # the sugar face: one lighter value on the lit arms, gathered in a wedge
            out.append((_solve_paint(c, inner, SUGAR_SHARE * s, half=55.0, center=(0.0, 0.0), core=sd), "sugar"))
        cache[s] = out
        return out

    tn, s = _t2_fit(c, sd, edge, paints, weight=_weight(edge, size), render=render)
    return tn, dict(edge, paintScale=s, cell=kind)


STAR_CELLS = {"sparkle": ("sparkle", "sparkle_tall", "cluster", "pillow"),
              "pillow": ("pillow", "pillow_b", "cluster", "sparkle")}   # 2x2 cells: rotation-matched IoU <= 0.8


@generator("candy_star", roles=("kit#4 chubby candy star", "focal glint", "frame glint", "UI glint"))
def candy_star(seed: int = 0, size: float = 1.0, layout: str = "None", style: str = "sparkle", tier: str = "grey",
               res: int = 256, gloss: str = "auto"):
    """Chubby candy star (kit #4, 2.2): 'sparkle' = a rounded concave 4-point sparkle (vertical axis 1.4x),
    'pillow' = our gumdrop star: five fat unequal arms, one bent, soft valleys (rotation-matched IoU 0.75 against
    the rejected v1 star), with a sugar face (one lighter value along the lit arms). The line is ink, sized by
    sticker_rim; where it would eat the arms (a sparkle at Size 0.7-1.0) edge.twin names a TWIN_RATIO ink twin at
    peak opacity 0.5-0.8 (U7.3) and edge.phoneRole says whether the shape still reads on phone_small. A short
    streak highlight on the arm nearest the light. Upright: glints never spin (C5). layout 2x2 = four different
    silhouettes (STAR_CELLS) for StartRandom; a variant sheet never leans on a twin (dark-body cells instead)."""
    _check_layout(layout, ("None", "2x2"))
    if style not in ("sparkle", "pillow"):
        raise ValueError("candy_star style must be sparkle or pillow")
    extra = _ink_line()
    if layout == "None":
        c = px.Canvas(res)
        pal = _palettes(tier, 1)[0]
        tn, note = _star_frame(c, size=size, style=style, deg=0.0, seed=seed, gloss=gloss,
                               render=lambda t: _render(t, pal, extra))
        tex = _render(tn, pal, extra)
        return _meta_common(tex, role="candy star", kit="#4", size=size, edge=note, settings=SYMBOL_SETTINGS,
                            tier=tier, extra={"shares": _shares_meta(tn), "lint": "crisp", "style": style})
    frames, pals, notes = [], _palettes(tier, 4), []
    for i, kind in enumerate(STAR_CELLS[style]):
        c = px.Canvas(res)
        tn, note = _star_frame(c, size=size, style=style, deg=0.0, seed=seed + i, kind=kind, gloss=gloss,
                               twin_ok=False, render=lambda t, p=pals[i]: _render(t, p, extra))
        frames.append(_render(tn, pals[i], extra))
        notes.append(note)
    sh = _variant_sheet(frames)
    return _meta_common(sh, role="candy star variants", kit="#4", size=size, edge=_thinnest(notes),
                        settings=SYMBOL_SETTINGS, tier=tier,
                        extra={"style": style, "cells": list(STAR_CELLS[style]), "cell_edges": [n["mode"] for n in notes]})


# ------------------------------------------------------------------------------------------
# Bits: wrapped candy, coin, sprinkles, confetti, mixed candy bits, shards
# ------------------------------------------------------------------------------------------
def _pleats(c, deg, scale, n=2):
    """Short cellophane pleat lines fanning out of each neck (thin capsules)."""
    out = None
    a = math.radians(deg)
    for s in (-1, 1):
        for yy in ((-0.13, 0.13) if n == 2 else (0.0,)):
            p0, p1 = (s * 0.44, yy * 0.25), (s * 0.66, yy)
            q0 = (p0[0] * math.cos(a) - p0[1] * math.sin(a), p0[0] * math.sin(a) + p0[1] * math.cos(a))
            q1 = (p1[0] * math.cos(a) - p1[1] * math.sin(a), p1[0] * math.sin(a) + p1[1] * math.cos(a))
            d = px.tapered(c.X, c.Y, (q0[0] * scale, q0[1] * scale), (q1[0] * scale, q1[1] * scale),
                           0.022 * scale, 0.012 * scale)
            out = d if out is None else np.minimum(out, d)
    return out


def _bit_toon(c, sd, size, paints=()):
    """A bit in one call: its ink line (_bit_line, at any Size: every cell of a bit sheet takes the same kind of
    line) then hero_toon() with `paints` [(region, role)] fitted to T2. A bit with no paints of its own gets the
    second fill (BIT_ACCENT): a lighter crescent along its lit side."""
    edge = _bit_line(c, sd, size)                    # bits spread at random: no twin can follow them
    if callable(paints):
        fn = paints
    elif paints:
        fn = (lambda s, p=tuple(paints): list(p) if s > 0 else [])
    else:
        inner = sd + 2 * edge["rim"]
        fn = (lambda s: [(_solve_paint(c, inner, BIT_ACCENT * s, core=sd), "accent")] if s > 0 else [])
    tn, s = _t2_fit(c, sd, edge, fn, weight=_weight(edge, size))
    return tn, dict(edge, paintScale=s)


def _wrapped_frame(c, *, size, deg, seed, scale=1.0, gloss="auto", form="twist"):
    """Wrapped candy: an oval body pinched into two ruffled fan wrappers. A bit (Size < 0.7) is the candy in
    colour with lighter wrappers inside a thin ink line; a sticker adds candy stripes on the oval, lighter
    wrappers and a streak highlight along the oval (a capsule-like form gets a streak)."""
    sil, body, wr = wrapped_sd(c, scale=scale, deg=deg, seed=seed, form=form)
    if size < STICKER_MIN_SIZE:
        return _bit_toon(c, sil, size, [(np.maximum(wr, sil), "accent")])
    edge = edge_for(c, sil, size)
    inner = sil + 2 * edge["rim"]
    X, Y = px.rot(c.X, c.Y, deg)
    f = 2.8 / scale
    stripes = (np.abs(np.mod((X + Y * 0.9) * f + 0.25, 1.0) - 0.5) - 0.14) / f

    def paints(s):
        out = []
        if s <= 0:
            return out
        if gloss != "none":
            out.append((_solve_paint(c, np.maximum(body, inner) + c.px(3.0), GLOSS_SHARE * 0.8 * s, half=40.0,
                                     center=(0.0, 0.0), core=sil), "highlight"))
        out.append((np.maximum(np.maximum(wr, inner), -(np.maximum(wr, inner) + 0.10 * s)), "accent"))
        out.append((np.maximum(stripes + 0.02 * (1 - s), px.offset(body, -0.06 * scale)), "accent"))
        return out

    tn, s = _t2_fit(c, sil, edge, paints, weight=_weight(edge, size))
    return tn, dict(edge, paintScale=s)


@generator("wrapped_candy", roles=("kit#11 wrapped candy", "candy bit", "shop or reward sticker"))
def wrapped_candy(seed: int = 0, size: float = 0.7, layout: str = "None", style: str = "twist", tier: str = "grey",
                  res: int = 256):
    """Wrapped candy (kit #11): an oval body pinched into two ruffled fan wrappers. As a bit (Size < 0.7) it
    is the candy in colour inside a thin ink line (_bit_line: PX.ink, PX.rimPx at the Size); as a
    sticker (Size >= 0.7) it adds candy stripes, lighter wrappers, a weighted line sized by 0.6 (or a twin at
    opacity 0.5-0.8 where the line would eat the wrappers) and a streak. layout 2x2 = four forms at four tumble
    angles (WRAPPED_FORMS: twist, long bonbon, round sweet, one-frill twist)."""
    _check_layout(layout, ("None", "2x2"))
    if style != "twist":
        raise ValueError("wrapped_candy style: twist")
    if layout == "None":
        c = px.Canvas(res)
        tn, note = _wrapped_frame(c, size=size, deg=-18.0, seed=seed)
        tex = _render(tn, _palettes(tier, 1)[0], _ink_line())
        return _meta_common(tex, role="wrapped candy", kit="#11", size=size, edge=note,
                            settings=BIT_SETTINGS if size < STICKER_MIN_SIZE else SYMBOL_SETTINGS, tier=tier,
                            extra={"shares": _shares_meta(tn), "lint": "crisp"})
    frames, pals = [], _palettes(tier, 4)
    forms = tuple(WRAPPED_FORMS)
    for i, deg in enumerate((-18.0, 24.0, -62.0, 70.0)):
        c = px.Canvas(res)
        tn, note = _wrapped_frame(c, size=size, deg=deg, seed=seed + i, form=forms[i])
        frames.append(_render(tn, pals[i], _ink_line()))
    sh = _variant_sheet(frames)
    return _meta_common(sh, role="wrapped candy variants", kit="#11", size=size, edge=note, settings=BIT_SETTINGS,
                        tier=tier, extra={"cells": list(forms)})


def _coin_frame(c, *, size, turn, deg):
    """A coin bit turned `turn` degrees about its vertical axis. The tier's darkest shade (gold #5A3300) holds the
    line AND the coin's edge, so the thickness reads as one dark band: face-on (seen a little from above) the lower
    crescent is the edge; turned, the face squashes to cos(turn) and the edge shows on the far side, >= 15 % of the
    width at 50-62 degrees (COIN_THICK). The gold face is the body (the face inset until the dark holds
    COIN_DARK_SHARE: PX.ink); milled ridges on the edge band in the gold edge shade are lost under a pixel at 13 px
    but carry close-ups."""
    R = 0.80
    th = math.radians(turn)
    X, Y = px.rot(c.X, c.Y, deg)
    if turn > 5:
        rx = max(R * math.cos(th), 0.12)
        t = COIN_THICK * R * math.sin(th) + 0.02
        ox = -t / 2
        face = px.ellipse(X, Y, rx, R, ox + t, 0.0)
        sil = px.union(*[px.ellipse(X, Y, rx, R, ox + s, 0.0) for s in np.linspace(0, t, 9)])
        ridge = (np.abs(np.mod(Y * 4.0, 1.0) - 0.5) - 0.34) / 4.0
    else:                                          # face-on: a round silhouette (round 2: the stacked ellipses left
        ry = R * 0.90                              # flat sides) with the face, seen a little from above, touching
        face = px.ellipse(X, Y, R - 0.03, ry, 0.0, R - ry - 0.03)   # its top: the edge is the lower crescent
        sil = px.circle(X, Y, R)
        t = 2 * (R - ry)
        ridge = None
    face, sil = c.mask_sd(face <= 0), c.mask_sd(sil <= 0)
    lo_sil = c.lo(sil) <= 0
    n = max(int(lo_sil.sum()), 1)
    L = _light()
    lo_face = c.lo(face)

    def dark_share(b):                                 # the face inset by b, pulled lit-side by BIT_WEIGHT x b
        inner = np.maximum(lo_face + b, px.lo_shift(lo_face, BIT_WEIGHT * b * L[0], BIT_WEIGHT * b * L[1], c.unit_px) + b)
        return 1.0 - float((lo_sil & (inner <= 0)).sum()) / n

    rg_sd = None if ridge is None else np.maximum.reduce([ridge, sil + 0.07, -(face - c.px(1.0))])   # ridges stay
    rg_share = 0.0 if rg_sd is None else float((c.lo(rg_sd) <= 0).sum()) / n     # clear of the outline (smallread)
    b = px.share_solver(dark_share, 0.0, 0.6, target=COIN_DARK_SHARE, iters=14)   # the ridges sit inside that share
    inner = np.maximum(face + b, c.shift(face, BIT_WEIGHT * b * L[0], BIT_WEIGHT * b * L[1]) + b)
    a = c.cov(sil)
    core = np.minimum(c.cov(inner), a)
    w = {"rim": a - core, "body": core}
    if rg_sd is not None:                          # the ridges are drawn over the dark edge band only
        rg = np.minimum(c.cov(rg_sd), w["rim"])
        w["lip"] = rg
        w["rim"] = w["rim"] - rg
    weights = {k: np.clip(c.down(v), 0, 1) for k, v in w.items()}
    tn = px.Toon(weights, np.clip(c.down(a), 0, 1), {"kind": "sprite", "lint": "crisp"})
    edge = {"mode": "bit_line", "rim": round(b / 2.0, 5), "weight": BIT_WEIGHT, "share": round(dark_share(b), 3),
            "band_px_gameplay": round(b * size * px.GAMEPLAY_PPS, 2),
            "edge_band_share_of_width": round(t / (2 * max(R * math.cos(th), 0.12) + t), 3) if turn > 5 else None,
            "rule": "the tier's darkest shade holds the line and the coin's edge band, COIN_DARK_SHARE of the coin (PX.ink)"}
    return tn, edge


@generator("coin", roles=("gold coin bit", "falling reward bit", "shop buy bits"))
def coin(seed: int = 0, size: float = 0.35, layout: str = "None", style: str = "plain", tier: str = "gold",
         res: int = 256):
    """Gold coin BITS (Size < 0.7), the one Candy bit that falls (6.4: Acceleration -10 to -15): a gold face
    inside a darkest-shade line, the coin's edge a band that shows its thickness. A UI or
    sticker coin (Size >= 0.7) comes from the icon pipeline (icons/STYLE.md coin: ring, star, lip), not from
    here: Size >= 0.7 is refused. layout 2x2 = four turn angles (COIN_POSES: 0, 32, 50, 62 degrees): a variant
    set that tumbles by FlipbookStartRandom plus RotSpeed. No library capture holds a coin (PLAYBOOK 0.1): the
    numbers are [Choice]."""
    _check_layout(layout, ("None", "2x2"))
    if style != "plain":
        raise ValueError("coin style: plain (an engraved UI coin comes from the icon pipeline)")
    if size >= STICKER_MIN_SIZE:
        raise ValueError(f"coin size {size}: the sticker family draws coin BITS (Size < {STICKER_MIN_SIZE}); a UI or "
                         "sticker coin comes from the icon pipeline (icons/STYLE.md)")
    settings = dict(BIT_SETTINGS, **{"Acceleration.Y": [-15, -10], "rule": "2.13, 6.4: only coins and gold fall"})
    if layout == "None":
        c = px.Canvas(res)
        tn, note = _coin_frame(c, size=size, turn=0.0, deg=0.0)
        tex = _render(tn, _palettes(tier, 1)[0])
        return _meta_common(tex, role="coin", kit="bit", size=size, edge=note, settings=settings, tier=tier,
                            extra={"shares": _shares_meta(tn), "lint": "crisp", "evidence": "[Choice]: no coin in the library"})
    frames, pals = [], _palettes(tier, 4)
    for i, (turn, deg) in enumerate(COIN_POSES):
        c = px.Canvas(res)
        tn, note = _coin_frame(c, size=size, turn=turn, deg=deg)
        frames.append(_render(tn, pals[i]))
    sh = _variant_sheet(frames)
    return _meta_common(sh, role="coin tumble variants", kit="bit", size=size, edge=note, settings=settings,
                        tier=tier, extra={"evidence": "[Choice]: no coin in the library"})


def _piece(c, kind, rng, i=0):
    """One bit's silhouette and its colour paints [(region, role)] (inside the colour core)."""
    a = rng.uniform(-1, 1)
    if kind == "sprinkle":
        ratio = SPRINKLE_RATIOS[i % 4]
        L = 1.66
        return capsule_sd(c, L, L / ratio, deg=(-38, 22, 64, -72)[i % 4] + 6 * a,
                          bend=(0.0, 0.06, 0.10, -0.05)[i % 4]), []
    if kind == "dot":                                # a sequin seen at a tilt: an oval, not a disc (the curl is round)
        return px.ellipse(c.X, c.Y, 0.76, 0.46, 0.0, 0.0, 25 + 10 * a), []
    if kind == "heart":                              # a bit has no bite (BITE_MIN_SIZE: it read as a boot)
        kw = dict(HEART_FORMS[i % 4][1])
        kw["deg"] = kw.get("deg", 0.0) + 4 * a
        return fitted_heart_sd(c, seed=int(rng.integers(99)), **kw), []
    if kind == "wrapped":
        deg = -20 + 10 * a
        sil, body, wr = wrapped_sd(c, scale=1.14, deg=deg, seed=int(rng.integers(1 << 16)), form="round")
        return sil, [(wr, "accent")]                 # the round sweet at 1.14: its body keeps >= 0.2 colour at bit size
    if kind == "gumdrop":
        return gumdrop_sd(c, 1.0, 0.0, 0.04, 8 * a), []
    if kind == "strip":                            # a confetti strip with one folded corner (the back shows)
        deg = 28 + 12 * a
        X, Y = px.rot(c.X, c.Y, deg)
        sd = px.box(X, Y, 0.82, 0.34, 0.14)
        fold = -(X - 0.46 + 0.42 * Y) / 1.09
        return sd, [(fold, "edgeband")]
    if kind == "curl":
        return curl_sd(c, deg=-30 + 25 * a), []
    if kind == "square":
        X, Y = px.rot(c.X, c.Y, 18 + 14 * a)
        X = X - 0.50 * Y                            # tilted in depth: a leaning parallelogram (not a round tile)
        return px.box(X, Y, 0.50, 0.50, 0.10) * 0.9, []
    if kind == "star":
        return pillow_star_sd(c, scale=0.93, lean=-20 + 6 * a, seed=int(rng.integers(99)))[0], []
    raise ValueError(f"unknown piece {kind!r}")


PIECES = ("sprinkle", "dot", "heart", "wrapped", "gumdrop", "strip", "curl", "square", "star")


def _bits_sheet(kinds, *, seed, size, tier, res):
    rng = np.random.default_rng(seed)
    pals = _palettes(tier, 4)
    frames, shares, note = [], [], ""
    for i, k in enumerate(kinds):
        c = px.Canvas(res)
        sd, paints = _piece(c, k, rng, i)
        try:
            tn, note = _bit_toon(c, sd, size, paints)
        except ValueError as err:
            raise ValueError(f"piece '{k}': {err}") from None
        frames.append(_render(tn, pals[i], _ink_line()))
        shares.append(_shares_meta(tn))
    return _variant_sheet(frames), shares, note


@generator("sprinkles", layout="2x2", mode="Loop", lint="variant",
           roles=("kit#11 capsule sprinkle", "burst bits", "confetti"))
def sprinkles(seed: int = 0, size: float = 0.7, layout: str = "2x2", style: str = "bent", tier: str = "grey",
              res: int = 256):
    """Capsule sprinkles (2.13: 3:1-5:1 with round ends; ours 2.5-3.6:1), four per sheet, one per particle by
    FlipbookStartRandom (T6). style 'bent': four forms (straight, C-bent, S-wiggle, a short tapered drop:
    SPRINKLE_FORMS); 'straight': four straight capsules. A colour body with a lighter lit-side crescent inside a
    thin ink line (_bit_line: heavier on the shadow side, <= BIT_LINE_CAP of the width; PX.ink). A capsule is the
    thinnest bit: under about Size 0.65 its line drops under 1 px and the build is refused with the Size that
    works. tier 'rainbow' bakes one Mythic stop per cell (6.2); other tiers keep one hue family."""
    _check_layout(layout, ("2x2",))
    if style not in ("bent", "straight"):
        raise ValueError("sprinkles style must be bent or straight")
    rng = np.random.default_rng(seed)
    pals = _palettes(tier, 4)
    frames, shares, note = [], [], ""
    for i in range(4):
        c = px.Canvas(res)
        a = rng.uniform(-1, 1)
        deg = (-38, 22, 64, -72)[i] + 6 * a
        if style == "bent":                          # four forms: straight, C-bent, S-wiggle, tapered (judge: 2x2
            L, ratio = SPRINKLE_FORMS[i]             # cells differ in silhouette, not only in colour)
            if i == 2:
                sd = wiggle_sd(c, L, L / ratio, 0.13, deg=deg)
            else:
                sd = capsule_sd(c, L, L / ratio, deg=deg, bend=(0.0, 0.17, 0.0, 0.0)[i],
                                taper=(1.0, 1.0, 1.0, 0.8)[i])
        else:
            L = 1.66
            sd = capsule_sd(c, L, L / SPRINKLE_RATIOS[i], deg=deg)
        tn, note = _bit_toon(c, sd, size)
        frames.append(_render(tn, pals[i], _ink_line()))
        shares.append(_shares_meta(tn))
    sh = _variant_sheet(frames)
    return _meta_common(sh, role="sprinkles", kit="#11", size=size, edge=note, settings=BIT_SETTINGS, tier=tier,
                        extra={"cell_shares": shares})


@generator("confetti", layout="2x2", mode="Loop", lint="variant",
           roles=("kit#11 round confetti", "confetti strip", "UI confetti", "shop confetti"))
def confetti(seed: int = 0, size: float = 0.7, layout: str = "2x2", style: str = "mixed", tier: str = "grey",
             res: int = 256):
    """Rounded confetti (2.13: strips with round corners, no shards): style 'mixed' = a strip with a folded
    corner, a tilted sequin, a curled ribbon (a rounded spiral) and a square tilted in depth; 'strips' = four
    folded strips. Colour bodies inside a thin ink line (the fold shows the back side), one per particle (T6)."""
    _check_layout(layout, ("2x2",))
    kinds = {"mixed": ("strip", "dot", "curl", "square"), "strips": ("strip",) * 4}.get(style)
    if kinds is None:
        raise ValueError("confetti style must be mixed or strips")
    sh, shares, note = _bits_sheet(kinds, seed=seed, size=size, tier=tier, res=res)
    return _meta_common(sh, role="confetti", kit="#11", size=size, edge=note, settings=BIT_SETTINGS, tier=tier,
                        extra={"cell_shares": shares, "cells": list(kinds)})


@generator("candy_bits", layout="2x2", mode="Loop", lint="variant",
           roles=("kit#11 candy bits", "burst bits", "reward bits"))
def candy_bits(seed: int = 0, size: float = 0.7, layout: str = "2x2", style: str = "kit",
               tier: str = "grey", res: int = 256, pieces: tuple = ("sprinkle", "dot", "heart", "wrapped")):
    """Candy bits (kit #11): four pieces in one variant sheet, one per particle by FlipbookStartRandom.
    style 'kit' = the kit's capsule sprinkle, round confetti, mini heart and wrapped candy (or `pieces`, any
    four of sprinkle, dot, heart, wrapped, gumdrop, strip, curl, square, star). Rounded shapes only: Candy
    bits never crack (6.3, 6.4). Colour bodies with a lighter lit-side crescent inside a thin ink line (_bit_line:
    PX.ink <= 0.45; the line is sized for `size`, so build the sheet at the layer's Size). A piece too thin for a
    1-px line at the Size is refused by name with the Size that works (heart and gumdrop hold from about 0.5,
    dot, square, strip and star from 0.6-0.65, sprinkle, curl and wrapped from 0.65-0.7)."""
    _check_layout(layout, ("2x2",))
    if style != "kit":
        raise ValueError("candy_bits style: kit (choose the shapes with pieces=)")
    pieces = tuple(pieces)
    if len(pieces) != 4 or any(p not in PIECES for p in pieces):
        raise ValueError(f"pieces: four of {', '.join(PIECES)}")
    sh, shares, note = _bits_sheet(pieces, seed=seed, size=size, tier=tier, res=res)
    return _meta_common(sh, role="candy bits", kit="#11", size=size, edge=note, settings=BIT_SETTINGS, tier=tier,
                        extra={"cell_shares": shares, "cells": list(pieces)})


@generator("shard", layout="2x2", mode="Loop", lint="variant", roles=("shard (not Candy)", "debris"))
def shard(seed: int = 0, size: float = 1.1, layout: str = "2x2", style: str = "kite", tier: str = "grey",
          res: int = 256):
    """Library-style shards (2.13 library: kites pointed at both ends, a light facet and a darker facet, a dark
    edge) for games in other styles. NOT FOR CANDY NIGHT: PLAYBOOK 6.3 removes shards, cracks and rocks, and
    6.4 says bits never crack; use candy_bits there (meta candy=False). style 'kite' or 'sliver' (thin curved
    shards thrown off a breaking ring). Variant set, one pose per particle."""
    _check_layout(layout, ("2x2",))
    if style not in ("kite", "sliver"):
        raise ValueError("shard style must be kite or sliver")
    rng = np.random.default_rng(seed)
    pals = _palettes(tier, 4)
    frames, shares, note = [], [], ""
    for i in range(4):
        c = px.Canvas(res)
        deg = rng.uniform(-70, 70)
        X, Y = px.rot(c.X, c.Y, deg)
        if style == "kite":
            L, W, k = 0.86, rng.uniform(0.30, 0.40), rng.uniform(-0.25, 0.25)
            pts = [(-L, 0.0), (k * L, W), (L, 0.02), (k * L - 0.1, -W * 0.8)]
            sd = px.polygon(X, Y, pts)
            facet = (Y + 0.1 * W) - 0.1 * (X - k * L)
        else:
            R = rng.uniform(0.9, 1.3)
            outer = px.circle(X, Y, R, 0.0, -R + 0.34)
            inner = px.circle(X, Y, R * 0.88, 0.05, -R + 0.20)
            sd = np.maximum(px.subtract(outer, inner), np.abs(X) - 0.84 + 0.25 * np.abs(Y))
            facet = -(Y - 0.22)
        tn, note = _bit_toon(c, sd, size, [(facet, "lip")])
        frames.append(_render(tn, pals[i], _ink_line()))
        shares.append(_shares_meta(tn))
    sh = _variant_sheet(frames)
    return _meta_common(sh, role="shard", kit="-", size=size, edge=note, settings=dict(BIT_SETTINGS, **{
        "Acceleration.Y": "style decides", "rule": "2.13 library row"}), tier=tier,
        extra={"candy": False, "cell_shares": shares,
               "warning": "not for Candy Night: PLAYBOOK 6.3 replaces shards with candy_bits"})


# ------------------------------------------------------------------------------------------
# Rings: the frosting ring and the pop ring
# ------------------------------------------------------------------------------------------
def drawn_px(size, curve, k, frames=16, pps=px.GAMEPLAY_PPS):
    """The width in screen px at which frame k of a OneShot sheet is drawn: 2 x Size x curve(t) x px per stud
    (PLAYBOOK 0.3, 0.6), with t = (k + 0.5) / frames (the whole sheet plays over the Lifetime)."""
    xs, ys = zip(*sorted(curve))
    return 2.0 * size * pps * float(np.interp((k + 0.5) / frames, xs, ys))


def _theta_lut(rng, lo, hi, slope=1.0, n=4096):
    """A seeded periodic 1-D noise around the ring (sum of harmonics lo..hi with 1/f^slope amplitudes),
    normalised to [-1, 1], as a lookup table over n angles."""
    fs = np.arange(lo, hi + 1, dtype=np.float64)
    amp = fs ** -slope * rng.uniform(0.4, 1.0, len(fs))
    ph = rng.uniform(0, 2 * math.pi, len(fs))
    th = np.linspace(0, 2 * math.pi, n, endpoint=False)
    v = (amp[:, None] * np.cos(fs[:, None] * th[None, :] + ph[:, None])).sum(0)
    return (v / np.abs(v).max()).astype(np.float32)


def _lut_at(lut, th):
    n = len(lut)
    return lut[(np.mod(th, 2 * math.pi) * (n / (2 * math.pi))).astype(np.int64) % n]


def _scallop_sd(c, R, n, depth, deg=0.0, cx=0.0, cy=0.0, rng=None, jitter=0.0):
    """A scalloped disc reaching R: n round bumps on a base circle (frosting, 6-8 scallops: 2.6 Candy). With
    rng and jitter > 0 each bump gets its own depth (+-40 % x jitter) and angle (+-25 % of a sector x jitter):
    hand-piped frosting instead of a gear."""
    X, Y = c.X - cx, c.Y - cy
    if n <= 0 or depth <= 0:
        return px.circle(X, Y, R)
    Rb = R - depth                                 # the notches sit on the base circle
    phi = math.pi / n
    base = px.circle(X, Y, Rb)
    if rng is None or jitter <= 0:
        rb = (Rb * Rb + R * R - 2 * Rb * R * math.cos(phi)) / (2 * (R - Rb * math.cos(phi)))
        bumps = px.circle(*px.polar(X, Y, n, deg), rb, R - rb, 0.0)
        return px.smooth_union(base, bumps, depth * 0.35)
    bumps = None
    for i in range(n):
        a = math.radians(deg + 360.0 * (i + jitter * rng.uniform(-0.25, 0.25)) / n)
        Ri = Rb + depth * (1 + jitter * rng.uniform(-0.4, 0.25))
        rb = (Rb * Rb + Ri * Ri - 2 * Rb * Ri * math.cos(phi)) / (2 * (Ri - Rb * math.cos(phi)))
        b = px.circle(X, Y, rb, (Ri - rb) * math.cos(a), (Ri - rb) * math.sin(a))
        bumps = b if bumps is None else np.minimum(bumps, b)
    return px.smooth_union(base, bumps, depth * 0.35)


def _ring_hole(c, Ri, b, ph, *, wobble=0.12, seed=0):
    """The hole of a thick ring (> 0 inside the hole): a circle of radius Ri, a little off-centre (0.2 of the band,
    toward `ph`, fixed for the whole sheet) with a wobbly edge (wobble x the band, <= 0.06 units), as in 116#3:
    the hole is off-centre and uneven while the band is thick and centres as it thins."""
    off = 0.2 * b
    amp = min(0.06, wobble * b)
    Xw, Yw = px.warp(c.X - off * math.cos(ph), c.Y - off * math.sin(ph), amp, 1.6, 2, seed=seed + 11)
    return -c.field_sd(np.hypot(Xw, Yw) - max(Ri, 0.0))


class _Tear:
    """How a thin ring tears (116#3, 185#4): the band's thickness wanders around the ring (bandCV 0.4-0.5 in
    the library's thin frames) and the ring parts where a seeded noise is lowest, so the arcs differ in
    length, their count changes frame to frame, some scallops survive as long arcs and every arc end tapers
    to a point. Built once per sheet (seeded); frame keys pick the thinness and the kept share."""

    def __init__(self, rng):
        self.m = _theta_lut(rng, 3, 12, 0.8)                           # thickness wander
        self.m_unit = self.m / max(float(self.m.std()), 1e-6)           # unit std: every seed wanders as much
        self.g = 0.55 * self.m + 0.45 * _theta_lut(rng, 4, 48, 0.4)     # where it tears: thin places go first
        self.g_std = float(self.g.std())                                # (4-48 harmonics: arcCV / gapCV ~0.9)

    def band(self, c, b, thin, keep, *, center=(0.0, 0.0)):
        """Per-pixel band width (units) for a nominal band b. thin 0..1 scales the wander; keep < 1 tears the
        ring so about that share of the circle stays, each arc end tapering over a short run."""
        th = np.arctan2(c.Y - center[1], c.X - center[0])
        w = np.exp(TEAR_WANDER * thin * _lut_at(self.m_unit, th))
        w = w / float(np.median(np.exp(TEAR_WANDER * thin * self.m_unit)))
        if keep < 1.0:
            thr = float(np.quantile(self.g, 1.0 - keep))
            tw = 0.12 * self.g_std
            k = np.clip((_lut_at(self.g, th) - thr) / tw, 0.0, 1.0)
            w = w * k ** 0.5
            # a torn gap must be empty, not a zero-width band (that leaves a 50 % hairline on the contour)
            return (b * w - c.px(1.0) * (1.0 - np.clip(k / 0.15, 0.0, 1.0))).astype(np.float32)
        return (b * w).astype(np.float32)


def _ring_colours(pal, body="hue"):
    """Ring colours (role -> hex, or grey values for a tint texture). body 'hue' (default): the tier body with
    a pale icing highlight on the lit side; 'pale': the 2.6 frosting wording (a pale body with a hue band
    inside the outer ink), weaker on the sky: #DBC4FF sits at CR 1.33 on it and its S 0.23 is under R1's
    0.45. The outer edge is ink #0B0820 (U7.3), the inner edge the tier's darkest shade (2.6, 6.2); baked
    sprinkles are ink."""
    if body not in ("pale", "hue"):
        raise ValueError("body must be hue or pale")
    grey = {"ink": px.GREY["rim"], "rim": 0.18, "edge": 0.70, "body": 0.82 if body == "hue" else 0.92,
            "highlight": 1.0, "spr": px.GREY["rim"]}
    if pal is None:
        return None, grey
    if body == "hue":
        col = {"body": pal["body"], "highlight": pale(pal["body"], 0.6), "edge": pal["edge"]}
    else:
        col = {"body": pale(pal["body"]), "highlight": px.CREAM, "edge": pal["body"]}
    col.update(ink=px.INK, rim=pal["rim"], spr=px.INK)
    return col, None


def _ring_toon(c, ring, outer, hole, *, wo, wi, we=0.0, wh=0.0, spr=None, light_min=0.35):
    """Role coverage of one ring frame (units): ink `wo` inside the outer edge, the tier rim `wi` inside the
    hole's edge, an optional hue band `we` inside the ink (pale body), an icing highlight `wh` inside the ink
    on the lit side (directions within acos(light_min) of the light), sprinkles `spr`, the body elsewhere."""
    a = c.cov(ring)
    ink = c.cov(np.maximum(ring, -(outer + wo))) if wo > 0 else np.zeros_like(a)
    rim = np.clip(c.cov(np.maximum(ring, -(hole + wi))) - ink, 0, None) if wi > 0 else np.zeros_like(a)
    w = {"ink": ink, "rim": rim}
    taken = ink + rim
    if we > 0:
        w["edge"] = np.clip(c.cov(np.maximum(ring, -(outer + wo + we))) - taken, 0, None)
        taken = taken + w["edge"]
    if wh > 0:
        L = _light()
        r = np.maximum(np.hypot(c.X, c.Y), 1e-6)
        lit = light_min - (c.X * L[0] + c.Y * L[1]) / r               # <= 0 on the lit side
        band = np.maximum(-(outer + wo + we + wh), outer + wo + we)    # the strip just inside the ink / hue band
        w["highlight"] = np.clip(c.cov(np.maximum.reduce([ring, band, lit * r])) - taken, 0, None)
        taken = taken + w["highlight"]
    if spr is not None:
        w["spr"] = np.clip(c.cov(np.maximum(spr, ring)) - taken, 0, None)
        taken = taken + w["spr"]
    w["body"] = np.clip(a - taken, 0, None)
    weights = {k: np.clip(c.down(v), 0, 1) for k, v in w.items()}
    return px.Toon(weights, np.clip(c.down(a), 0, 1), {"kind": "sprite", "lint": "crisp"})


def _hole_sd(c, f):
    """A ring's hole as an exact distance (> 0 inside the hole) from an implicit field (> 0 inside): the EDT of
    the hi-res mask. field_sd() breaks where the field is discontinuous (a heart's crease, the tear noise at the
    centre) and leaves dots and hairlines inside the hole."""
    return -c.mask_sd(f > 0)


def _ring_toon_budget(c, ring, outer, hole, *, wo, wi, we=0.0, wh=0.0, sprs=None):
    """_ring_toon that keeps T2: the body (the modal band) holds >= RING_BODY_MIN of the core, so the icing
    highlight (or the pale body's hue band) gives way first, then every other sprinkle; the ink and rim never do
    (R1). Returns (Toon, sprinkles kept)."""
    sprs = list(sprs or [])

    def run():
        spr = None
        for d in sprs:
            spr = d if spr is None else np.minimum(spr, d)
        return _ring_toon(c, ring, outer, hole, wo=wo, wi=wi, we=we, wh=wh, spr=spr)

    tn = run()
    for _ in range(8):
        if tn.shares().get("body", 0.0) >= RING_BODY_MIN or (wh <= 0 and we <= 0 and not sprs):
            break
        if wh > 0 or we > 0:
            wh, we = wh * 0.5 if wh > c.px(1.2) else 0.0, we * 0.5 if we > c.px(1.2) else 0.0
        else:
            sprs = sprs[::2] if len(sprs) > 1 else []
        tn = run()
    return tn, len(sprs)


def _toon_tex(tn, pal, grey):
    if pal is None:
        return tn.grey({k: grey[k] for k in tn.weights})
    return tn.color({k: pal[k] for k in tn.weights})


def _edges_for(band_px, **kw):
    """_edges_plan() with every dark edge held to RING_LINE_K of the band (PX.ink)."""
    wo, wi, mode = _edges_plan(band_px, **kw)
    cap = RING_LINE_K * band_px
    return min(wo, cap), min(wi, cap if kw.get("ink") == "both" else 2.0 * cap), mode


def _edges_plan(band_px, *, ink, ink_px=INK_PX, rim_px=RIM_PX, mid_px=MID_EDGE_PX, body_min=2.0, mid_outer=None):
    """(outer ink, inner rim, mode) widths in DRAWN px for a band of band_px drawn px (R1 mode B: every edge
    within 2 px of a dark band >= 2 px wide): 'thick' = ink_px of ink #0B0820 outside, rim_px of the inner edge
    colour inside and a body >= body_min x rim_px between (with the icing highlight); 'mid' = mid_px of dark on
    each side of a hue core >= MID_CORE_PX (judge 2026-09-29: the break-up arcs stay coloured sprinkles with ink
    edges, and no body sliver between two wide dark bands); mid_outer: a wider outer edge when the core keeps
    MID_CORE_PX (the pop ring's phone read); 'line' = a band too thin for that: RING_LINE_K of the band dark on
    each side, the colour between (the thin ring and its arcs stay candy, never an ink stroke: PX.ink).
    ink='inner': only the inner edge colour on the hole's edge (2.6 wording)."""
    if ink != "both":
        if band_px >= (1.0 + body_min) * rim_px:
            return 0.0, rim_px, "thick"
        if band_px >= mid_px + MID_CORE_PX:
            return 0.0, mid_px, "mid"
        return 0.0, 2.0 * RING_LINE_K * band_px, "line"
    if band_px >= ink_px + (1.0 + body_min) * rim_px:
        return ink_px, rim_px, "thick"
    if band_px >= 2.0 * mid_px + MID_CORE_PX:
        wo = mid_px
        if mid_outer and band_px - mid_outer - mid_px >= MID_CORE_PX:
            wo = mid_outer
        return wo, mid_px, "mid"
    return RING_LINE_K * band_px, RING_LINE_K * band_px, "line"


def _round_arcs(c, ring, r_units):
    """A torn ring opened by r_units (hi-res): every arc end becomes a round cap (no square-cut ink dashes, no
    tapered hairs). Returns an exact SDF of the ring."""
    m = ring <= 0
    k = r_units * c.hunit
    if k < 1.0 or not m.any():
        return ring
    er = ndimage.distance_transform_edt(m) > k
    return c.mask_sd(ndimage.distance_transform_edt(~er) <= k) if er.any() else np.full_like(ring, 1e3)


def _smooth_hole(c, hole, r_px):
    """A hole (> 0 inside) opened and closed by r_px texture px (px.soften on the hole region): hair spurs and
    knobs on its edge go, spike notches fill. Returns the hole as an exact distance (> 0 inside)."""
    return -px.soften(c, -hole, c.px(r_px))


def _seed_frame(c, R, D, pal, grey, *, spin=0.0):
    """A pop sheet's frame 0: a small candy sparkle with an ink body and a hue pip (it is drawn about 10 px
    wide, so the whole shape is the dark read)."""
    sd = sparkle_sd(c, R * 0.8, R * 1.05, R * 0.34, R * 0.1, R * 0.2, deg=spin)
    core = sd + INK_PX * 2.0 / D
    a = c.cov(sd)
    body = np.minimum(c.cov(core), a)
    w = {"ink": np.clip(c.down(a - body), 0, 1), "body": np.clip(c.down(body), 0, 1)}
    return _toon_tex(px.Toon(w, np.clip(c.down(a), 0, 1), {"kind": "sprite", "lint": "crisp"}), pal, grey)


def _sprinkle_field(c, r_in, r_out, n, seed, *, length=RING_SPRINKLE[0], width=RING_SPRINKLE[1]):
    """n sugar sprinkles (capsules length x width units, 2.13 proportions) scattered in the annulus r_in..r_out,
    as a list of SDFs (the T2 budget can drop some)."""
    rng = np.random.default_rng(seed)
    out = []
    for k in range(n):
        ang = 2 * math.pi * (k + rng.uniform(-0.3, 0.3)) / n
        rr = rng.uniform(r_in, r_out)
        out.append(capsule_sd(c, length, width, deg=rng.uniform(0, 180), bend=rng.uniform(-0.06, 0.06),
                              cx=rr * math.cos(ang), cy=rr * math.sin(ang)))
    return out


def _tier_code(tier):
    return sum(ord(ch) for ch in str(tier)) if tier is not None else 0


def _plan_ring(used, pin):
    """Frame keys (kind, radius share, band share, kept share) of a frosting ring sheet."""
    if used == 15:
        bands, conts = RING_BAND_15, RING_CONT_15
    elif used == 7:
        bands, conts = RING_BAND_7, RING_CONT_7
    else:
        raise ValueError("used must be 15 (band x 0.8 per frame) or 7 (the 116#3 table): PLAYBOOK 2.6")
    if pin == "curve":
        return [("ring", 1.0, b, k) for b, k in zip(bands, conts)]
    n = used - 2                                   # frame 0 = seed, frame 1 = the ring at RING_GROW_R
    if used == 15:
        bs = px.resample(bands, n, log=True)
        ks = (1.0,) * (n - 3) + (0.85, 0.61, 0.24)
    else:
        # 7 used: five ring frames log-spaced from the 116#3 start to 0.03, so the thin frames still hold >= 0.1 of
        # the peak area until the last two (T5.decaySpan >= 0.45 with the seed and grow frames in front)
        bs = np.exp(np.linspace(math.log(bands[0]), math.log(0.03), n))
        ks = (1.0,) * (n - 2) + (0.85, 0.40)
    return [("seed", RING_SEED_R, None, 1.0), ("ring", RING_GROW_R, 0.80, 1.0)] + \
        [("ring", 1.0, float(b), k) for b, k in zip(bs, ks)]


@generator("frosting_ring", layout="4x4", mode="OneShot", lint="crisp",
           roles=("kit#8 frosting ring", "shockwave", "rarity ring", "ground ring"))
def frosting_ring(seed: int = 0, size: float = 2.4, layout: str = "4x4", style: str = "scallop", tier: str = "grey",
                  res: int = 256, used: int = 15, scallops: int = 0, sprinkles: int = 0, ink: str = "both",
                  body: str = "hue", pin: str = "sheet", curve: tuple = None, band: float = 0.3):
    """Frosting ring (kit #8) on the 116#3 plan (2.6, 2.16): a thick scalloped band at a fixed outer radius
    thins (used=15: x 0.8 per frame; used=7: the 116#3 range), its thickness wanders more as it thins, then it
    tears into tapered arcs of uneven length at noise-picked places (not at every notch). Scallops: 6-8 by
    seed (scallops=0) or the given count, each piped a little differently.
    pin 'sheet' (default): frame 0 is a small ink sparkle seed and frame 1 the ring at 0.62 of its radius,
    so the sheet draws the pin (C1 rings start <= 0.1 of the peak, TM1) and the Size curve only eases in
    (RING_CURVE 0.62 -> 1). pin 'curve': the plain decay sheet (frame 0 = the peak) grown by the recipe's Size
    curve, which must then be passed as curve= [(t, share of Size), ...].
    The dark edge is sized per frame for the px that frame is drawn at (R1 mode B needs >= 2 px of solid dark:
    FROST_INK_PX of ink #0B0820 outside, FROST_RIM_PX of the tier's darkest shade inside, from drawn_px(size,
    curve); thick enough to read at phone px too);
    a band too thin for both keeps a colour core between two thin dark edges (RING_LINE_K). body 'hue' (default: the tier colour with a pale icing
    highlight) or 'pale' (2.6 wording, weak on the sky). ink 'both' (default) or 'inner' (2.6 wording: no outer
    ink, fails R1 on the sky). sprinkles > 0 bakes up to that many ink sugar sprinkles (RING_SPRINKLE) into the
    thick frames (the T2 budget may keep fewer; meta says how many).
    layout 'None' = a static ring band (compose role kit.x.ring_band: a loop or held ring round a pet, a pad or
    an icon): one image, the scalloped band at `band` of the radius (default 0.3; the centre stays clear), with
    the dark edge sized per drawn px (the thick edges, or 2 px each side where those would leave the colour under
    60 % of the band). The colour must stay the largest value (PX.T2), which takes about 11 drawn px of band
    (band >= 0.63 / Size); a thinner one is refused with the band to pass. It never erodes: the emitter's
    Transparency plateau makes the loop."""
    _check_layout(layout, ("4x4", "None"))
    static = layout == "None"
    if static:
        if not 0.06 <= band <= 0.45:
            raise ValueError("band (static ring) is 0.06-0.45 of the radius: thinner is a hairline, thicker a disc")
        pin, curve = "curve", ((0.0, 1.0), (1.0, 1.0))
    if ink not in ("both", "inner"):
        raise ValueError("ink must be both or inner")
    if style not in ("scallop", "round"):
        raise ValueError("frosting_ring style must be scallop or round")
    if pin not in ("sheet", "curve"):
        raise ValueError("pin must be sheet or curve")
    if pin == "curve" and not curve:
        raise ValueError("pin='curve' needs the recipe's Size curve (curve=[(t, share), ...]) to size the ink")
    curve = tuple(tuple(p) for p in (curve or RING_CURVE))
    keys = [("ring", 1.0, float(band), 1.0)] if static else _plan_ring(used, pin)
    pal, grey = _ring_colours(_palettes(tier, 1)[0], body)
    rng = np.random.default_rng([int(seed), _tier_code(tier), 8])
    n_sc = int(scallops) if scallops else int(rng.integers(6, 9))
    deg0 = rng.uniform(0, 360)
    ph = rng.uniform(0, 2 * math.pi)
    tear = _Tear(rng)
    depth = SCALLOP_DEPTH if style == "scallop" else 0.0
    sc_rng_state = int(rng.integers(1 << 30))
    peak_band = max(b for kind, _, b, _ in keys if kind == "ring") * (RING_R - depth)
    peak_i = min(i for i, (kind, rs, _, _) in enumerate(keys) if kind == "ring" and rs >= 1.0)   # T2 is read here
    frames, rows, kept = [], [], []
    for i in range(1 if static else 16):
        c = px.Canvas(res)
        if i >= len(keys):
            frames.append(px.Tex.empty(res, colour=pal is not None))
            continue
        kind, rs, bk, keep = keys[i]
        D = drawn_px(size, curve, i)
        u = 2.0 / D                                  # units per drawn px
        R = RING_R * rs
        if kind == "seed":
            frames.append(_seed_frame(c, R, D, pal, grey, spin=deg0))
            rows.append({"frame": i, "kind": "seed", "drawn_px": round(D, 1)})
            continue
        dep = depth * rs
        outer = _scallop_sd(c, R, n_sc if style == "scallop" else 0, dep, deg0, rng=np.random.default_rng(sc_rng_state),
                            jitter=1.0)
        b = bk * (R - dep)
        b_px = b / u
        floor = BAND_FLOOR_PX * u
        thin = float(np.clip((0.32 - bk) / 0.22, 0.0, 1.0))
        bb = tear.band(c, max(b, floor), thin, keep)
        uniform = -(outer + bb)                      # > 0 inside the hole: the band follows the scallops
        t = float(np.clip((0.45 - bk) / 0.30, 0.0, 1.0))
        if t < 1.0:
            shaped = _ring_hole(c, R - dep - b, b, ph, wobble=0.35 if style == "round" else 0.12, seed=seed)
            hole = _hole_sd(c, shaped * (1 - t) + uniform * t if t > 0 else shaped)
        else:
            hole = _hole_sd(c, uniform)
        ring = np.maximum(outer, hole)
        if keep < 1.0:                               # torn: round arc ends
            ring = _round_arcs(c, ring, ARC_ROUND * max(b, floor))
        bpx = max(b_px, BAND_FLOOR_PX)
        edges = [_edges_for(bpx, ink=ink, ink_px=FROST_INK_PX, rim_px=FROST_RIM_PX, mid_outer=FROST_INK_PX)]
        if static:                                   # one image: the thick edges, else 2 px each side; T2 decides
            edges = [e for e in edges if e[2] == "thick"] + [(MID_EDGE_PX, MID_EDGE_PX, "mid"), edges[0]]
        elif i == peak_i and edges[0][2] == "mid":   # a peak drawn small (pin 'curve'): if T2 misses, the old thick
            edges.append(_edges_for(bpx, ink=ink, ink_px=FROST_INK_PX, rim_px=FROST_RIM_PX, body_min=0.5))   # band
        for wo_px, wi_px, mode in edges:
            wh = 0.0
            we = 0.0
            room = b_px - wo_px - wi_px
            if mode == "thick":
                if body == "hue":
                    wh = min(2.5, 0.25 * room) * u
                else:
                    we = min(3.0, 0.3 * room) * u
            elif mode == "mid" and body == "pale":   # the core of a mid band is the hue, not the pale body
                we = RIM_ALL * u
            sprs = None
            if sprinkles and mode == "thick" and b_px >= 14 and rs >= 1.0:
                sprs = _sprinkle_field(c, RING_R - depth - peak_band + 0.12, RING_R - depth - 0.14, sprinkles, seed + 99)
            tn, n_kept = _ring_toon_budget(c, ring, outer, hole, wo=wo_px * u, wi=wi_px * u, we=we, wh=wh, sprs=sprs)
            tex = _toon_tex(tn, pal, grey)
            est = px.t2_estimate(tex) if len(edges) > 1 else None
            if est is None or (est["bandTop"] >= T2_TOP and est["band3"] >= T2_BAND3):
                break
        if sprs:
            kept.append(n_kept)
        frames.append(tex)
        rows.append({"frame": i, "kind": mode, "drawn_px": round(D, 1), "band_px": round(b_px, 1),
                     "ink_px": round(wo_px, 1), "rim_px": "rest" if wi_px >= RIM_ALL else round(wi_px, 1), "keep": keep})
    if static:
        tex = frames[0]
        est = px.t2_estimate(tex)
        if est["bandTop"] < T2_TOP or est["band3"] < T2_BAND3:
            need = 11.5 / ((RING_R - depth) * size * px.GAMEPLAY_PPS)
            raise ValueError(f"band {band:g} at Size {size:g} draws {rows[0]['band_px']} px: its ink edges leave the "
                             f"colour {est['bandTop']:.2f} of the ring (PX.T2 needs {T2_TOP}). Pass band >= "
                             f"{need:.2f} (<= 0.45), or a larger Size")
        tex.meta.update(kind="sprite", layout="None", mode="None", lint="crisp",
                        scallops=n_sc if style == "scallop" else 0,
                        drawnFor={"Size": size, "pps": px.GAMEPLAY_PPS, "frames": rows},
                        static=f"one image: the band is {band:g} of the radius, the centre is clear")
        settings = {"Rate": [1, 1.5], "Lifetime": [1.0, 2.2], "Size": f"{size:g} (constant, or a swell <= 10 %)",
                    "Transparency": "1 -> 0 @0.2-0.3 -> 0 @0.7-0.8 -> 1 (the loop plateau)",
                    "Orientation": "FacingCamera", "Rotation": [-15, 15], "RotSpeed": [0, 0],
                    "LightEmission": [0, 0.3], "ZOffset": "behind the subject (<= -0.5)",
                    "rule": "a loop ring: compose U10.4 steady cards and the C4 plateau; the icing highlight is on "
                            "the upper scallops, so the ring keeps its up (U2.6b)"}
        return _meta_common(tex, role="ring band (static)", kit="#8", size=size,
                            edge={"mode": "ring ink per drawn px", "ink_px": FROST_INK_PX, "rim_px": FROST_RIM_PX,
                                  "rule": "0.6 / R1 mode B: >= 2 px of solid dark at the px it is drawn at"},
                            settings=settings, tier=tier, extra={"style": style, "body": body, "band": band})
    sh = _sheet_palette(px.sheet(frames, 4, mode="OneShot", lint="crisp"), frames)
    used_m = _used_frames(sh)
    sh.meta.update(sheetType="pop" if pin == "sheet" else "decay", used=used_m, scallops=n_sc if style == "scallop" else 0,
                   plan="seed, grow 0.62 R, then band " + " ".join(f"{b:.3f}" for kind, _, b, _ in keys if kind == "ring")
                   if pin == "sheet" else "band " + " ".join(f"{b:.3f}" for _, _, b, _ in keys),
                   drawnFor={"Size": size, "curve": [list(p) for p in curve], "pps": px.GAMEPLAY_PPS, "frames": rows},
                   pin=("the sheet: frame 0 is a seed at 0.14 R, frame 1 the ring at 0.62 R (C1 <= 0.1 of the peak "
                        "extent with the curve's 0.62 start; TM1)" if pin == "sheet" else
                        "Size curve: first visible Size <= 1/3 of peak (TM1); the ink is sized for curve="))
    if sprinkles:
        sh.meta["sprinkles"] = {"asked": int(sprinkles), "kept_per_frame": kept,
                                "rule": "T2: the body keeps >= RING_BODY_MIN; every other sprinkle goes first"}
    settings = {"EmitCount": [1, 2], "Lifetime": [0.3, 0.5], "Transparency": 0,
                "Size": _curve_text(size, curve), "Orientation": "FacingCamera at the altar",
                "Rotation": [-15, 15], "LightEmission": [0, 0.3],
                "rule": "2.6 [A]/[M]; C1 rings; 0.6 per frame; the icing highlight is on the upper scallops, so the "
                        "ring keeps its up (compose U2.6b: Rotation and RotSpeed within +-20)"}
    return _meta_common(sh, role="frosting ring", kit="#8", size=size,
                        edge={"mode": "ring ink per drawn px", "ink_px": FROST_INK_PX, "rim_px": FROST_RIM_PX,
                              "rule": "0.6 / R1 mode B: >= 2 px of solid dark at the px each frame is drawn at "
                                      "(sized to read at phone px too)"},
                        settings=settings, tier=tier, extra={"style": style, "body": body, "pin_mode": pin})


def _curve_text(size, curve):
    return " -> ".join(f"{size * v:.2f} @{t:g}" for t, v in curve)


def _used_frames(sh, grid=4):
    """The used-frame count protex.measure reports (T6 plans from it): cells whose coverage (alpha >= 0.1 on the
    8-bit texture) is > 1 % of the peak cell's and > 0.2 % of the cell."""
    a8 = px.to_rgba8(sh)[..., 3] >= 26
    h = a8.shape[0] // grid
    covs = [float(a8[r * h:(r + 1) * h, q * h:(q + 1) * h].mean()) for r in range(grid) for q in range(grid)]
    pk = max(covs) or 1e-6
    return sum(1 for v in covs if v > 0.01 * pk and v > 0.002)


def _pop_outer(c, R, style, rng_state, deg, *, wobble=None):
    """The hand-cut outer edge of a pop ring (189#4's outline is cut by hand, outCV 0.08-0.19): 'flower' =
    5 fat petals of uneven size; 'heart' = a chubby heart; 'round' = a 9-11 sided polygon with rounded corners
    and uneven sides. A low-frequency radial wobble (wobble x R) sits on every style."""
    rng = np.random.default_rng(rng_state)
    X, Y = c.X, c.Y
    if style == "flower":
        base = _scallop_sd(c, R / 1.035, 5, POP_PETAL * R, deg, rng=rng, jitter=1.0)   # jittered petals stay <= R
    elif style == "heart":
        base = heart_sd(c, 2.0 * R * 0.88, 0.0, -0.02 * R, deg * 0.05 - 4.0, 0.10)
    else:
        n = int(rng.integers(8, 11))
        pts = []
        for i in range(n):
            a = math.radians(deg + 360.0 * (i + rng.uniform(-0.3, 0.3)) / n)
            r = R * (1.0 + rng.uniform(-0.22, 0.0)) - 0.04 * R
            pts.append((r * math.cos(a), r * math.sin(a)))
        base = px.polygon(X, Y, pts) - 0.04 * R
    if wobble is None:
        wobble = POP_WOBBLE[style]
    th = np.arctan2(Y, X)
    lut = _theta_lut(rng, 2, 5, 1.0)
    return c.field_sd(base + wobble * R * (1.0 + _lut_at(lut, th)))   # inward only (0..2 x wobble): the margin holds


def _pop_hole(c, style, Ri, t_round, deg, rng_state):
    """The early hollow of a pop ring (> 0 inside): 'flower' a 4-petal clover cut-out (ForceField-Break),
    'heart' a heart hollow (189#4), 'round' an off-centre wobbly hole. t_round 0..1 rounds it out."""
    rng = np.random.default_rng(rng_state)
    Ri = max(Ri, 0.02)
    if style == "flower":
        th = np.arctan2(c.Y, c.X) - math.radians(45.0 + deg * 0.1)
        return -c.field_sd(np.hypot(c.X, c.Y) - Ri * (1 + 0.22 * (1 - t_round) * np.cos(4 * th)))
    if style == "heart":
        return -heart_sd(c, Ri * 1.9, 0.0, 0.0, 0.0, 0.10)
    return _ring_hole(c, Ri, 0.2, rng.uniform(0, 2 * math.pi), wobble=0.3, seed=int(rng.integers(1000)))


@generator("pop_ring", layout="4x4", mode="OneShot", lint="crisp",
           roles=("pop ring", "reward pop", "bubble or syrup pop", "hatch pop"))
def pop_ring(seed: int = 0, size: float = 2.4, layout: str = "4x4", style: str = "flower", tier: str = "grey",
             res: int = 256, ink: str = "both", body: str = "hue", curve: tuple = None):
    """Pop ring, a POP sheet after 189#4 (2.6, 2.16): the sheet draws its own ease-out: a small ink sparkle
    seed (frame 0 <= 0.2 of the peak area), then a hand-cut ring whose hollow opens (outer 0.09 -> 0.41 ->
    0.68 -> 0.73 -> 0.84, band 0.75 -> 0.03), tearing into tapered arcs in the last frames; 9 of 16 frames
    used. Each style has its own outline and breakup: 'flower' = 5 uneven petals round a clover cut-out
    (ForceField-Break in Candy shapes); 'heart' = a heart-shaped ring round a heart hollow (189#4); 'round' =
    a hand-cut polygon round an off-centre hole. The dark edge is sized per frame for its drawn px (curve:
    the Size curve, default POP_CURVE 0.9 -> 1). Colours, ink and body as frosting_ring."""
    _check_layout(layout, ("4x4",))
    if ink not in ("both", "inner"):
        raise ValueError("ink must be both or inner")
    if style not in ("flower", "heart", "round"):
        raise ValueError("pop_ring style must be flower, heart or round")
    curve = tuple(tuple(p) for p in (curve or POP_CURVE))
    pal, grey = _ring_colours(_palettes(tier, 1)[0], body)
    if pal is not None:                              # both edges ink: the tier's darkest shade blotched into a burnt
        pal = dict(pal, rim=px.INK)                  # crust where the band wandered (judge issue 2)
    else:
        grey = dict(grey, rim=grey["ink"])
    rng = np.random.default_rng([int(seed), _tier_code(tier), ("flower", "heart", "round").index(style), 189])
    deg0 = rng.uniform(0, 360) if style != "heart" else rng.uniform(-8, 8)
    shape_state = int(rng.integers(1 << 30))
    hole_state = int(rng.integers(1 << 30))
    tear = _Tear(rng)
    k = RING_R / POP_OUTER[-1]
    frames, rows, used = [], [], len(POP_OUTER)
    for i in range(16):
        c = px.Canvas(res)
        if i >= used:
            frames.append(px.Tex.empty(res, colour=pal is not None))
            continue
        D = drawn_px(size, curve, i)
        u = 2.0 / D
        R = POP_OUTER[i] * k
        if POP_BAND[i] is None:
            frames.append(_seed_frame(c, max(R, 0.14 * RING_R), D, pal, grey, spin=deg0 if style != "heart" else 0.0))
            rows.append({"frame": i, "kind": "seed", "drawn_px": round(D, 1)})
            continue
        outer = _pop_outer(c, R, style, shape_state, deg0 + 9 * i)
        Re = R * (1.0 - POP_WOBBLE[style]) * (0.90 if style == "heart" else 1.0)   # the mean outer radius
        b = POP_BAND[i] * Re
        b_px = b / u
        thin = float(np.clip((0.40 - POP_BAND[i]) / 0.30, 0.0, 1.0))
        bb = tear.band(c, max(b, BAND_FLOOR_PX * u), thin, POP_CONT[i])
        uniform = -(outer + bb)
        t = float(np.clip((0.62 - POP_BAND[i]) / 0.5, 0.0, 1.0))
        if t < 1.0:
            shaped = _pop_hole(c, style, Re - b, t, deg0, hole_state)
            hole = _hole_sd(c, shaped * (1 - t) + uniform * t if t > 0 else shaped)
        else:
            hole = _hole_sd(c, uniform)
        hole = np.maximum(hole, POP_CLEAR * (Re - b) - np.hypot(c.X, c.Y))     # a clear centre on every frame
        if POP_CONT[i] >= 1.0:
            hole = _smooth_hole(c, hole, HOLE_SMOOTH_PX)
        ring = np.maximum(outer, hole)
        if POP_CONT[i] < 1.0:                        # torn: round arc ends
            ring = _round_arcs(c, ring, ARC_ROUND * max(b, BAND_FLOOR_PX * u))
        m = ring <= 0
        e_out = int((m & ndimage.binary_dilation(outer > 0)).sum())
        e_hole = int((m & ndimage.binary_dilation((hole > 0) & (outer <= 0))).sum())
        small = e_hole <= POP_SMALL_HOLE * max(e_out + e_hole, 1)
        wo_px, wi_px, mode = _edges_for(max(b_px, BAND_FLOOR_PX), ink=ink, ink_px=POP_EDGE_PX,
                                        rim_px=POP_INNER_PX if small else POP_EDGE_PX, body_min=1.5,
                                        mid_outer=POP_EDGE_PX)
        wh = we = 0.0
        room = b_px - wo_px - wi_px
        if mode == "thick":
            if body == "hue":
                wh = min(2.5, 0.25 * room) * u
            else:
                we = min(3.0, 0.3 * room) * u
        elif mode == "mid" and body == "pale":
            we = RIM_ALL * u
        for f in POP_T2_STEPS:                       # T2 keeps the body the modal band, PX.ink keeps the edges edges
            lo = POP_EDGE_MIN_PX if mode == "thick" else 0.0      # thin bands scale freely: their colour comes first
            wo_f, wi_f = max(wo_px * f, min(wo_px, lo)), max(wi_px * f, min(wi_px, lo))
            wh_f = min(2.5, 0.25 * (b_px - wo_f - wi_f)) * u if mode == "thick" and body == "hue" else wh
            tn, _ = _ring_toon_budget(c, ring, outer, hole, wo=wo_f * u, wi=wi_f * u, we=we, wh=wh_f)
            tex = _toon_tex(tn, pal, grey)
            est = px.t2_estimate(tex)
            if px.ink_share(tex) <= POP_INK_FIT and (mode != "thick" or (est["bandTop"] >= T2_TOP and
                                                                          est["band3"] >= T2_BAND3)):
                break
        frames.append(tex)
        rows.append({"frame": i, "kind": mode, "drawn_px": round(D, 1), "band_px": round(b_px, 1),
                     "ink_px": round(wo_f, 1), "rim_px": "rest" if wi_f >= RIM_ALL else round(wi_f, 1), "keep": POP_CONT[i]})
    sh = _sheet_palette(px.sheet(frames, 4, mode="OneShot", lint="crisp"), frames)
    sh.meta.update(sheetType="pop", used=_used_frames(sh),
                   drawnFor={"Size": size, "curve": [list(p) for p in curve], "pps": px.GAMEPLAY_PPS, "frames": rows})
    settings = {"EmitCount": 1, "Lifetime": [0.3, 0.5], "Size": _curve_text(size, curve) + " (the sheet grows)",
                "Transparency": 0, "Orientation": "FacingCamera", "LightEmission": [0, 0.3], "rule": "2.6 [A], 2.17"}
    return _meta_common(sh, role="pop ring", kit="#8 pop", size=size,
                        edge={"mode": "ring ink per drawn px", "ink_px": POP_EDGE_PX, "rim_px": POP_EDGE_PX,
                              "mid_px": MID_EDGE_PX, "colour": "ink #0B0820 on both edges",
                              "rule": "0.6 / R1 mode B: >= 2 px of solid dark at the px each frame is drawn at, on "
                                      "phone_small too (POP_EDGE_PX); mid bands keep a hue core"},
                        settings=settings, tier=tier, extra={"style": style, "body": body})


# ------------------------------------------------------------------------------------------
# Dissolve: a sticker that cracks into candy chunks and crumbles away (2.18 -> pipeline A)
# ------------------------------------------------------------------------------------------
CRUMB_CHUNKS = 5             # the crack splits the sticker into this many chunks (warped Voronoi, seeded) ...
CRUMB_UNEVEN = 0.06          # ... relaxed to even areas, then made uneven by power-diagram weights +-this (units^2)
CRUMB_STRETCH = 1.0          # chunk elongation (a Voronoi in a frame stretched this much along a seeded direction)
CRUMB_HOLD = 0.7             # a chunk keeps its size for this share of its life, then crumbles from its own edge
CRUMB_SPREAD = (0.28, 1.0)   # chunk lives as a share of the timeline: chunks leave one by one (sizeCV, nnCV vary)
CRUMB_NOISE = 0.5            # how ragged a crumbling edge is (0 = an even inset, 1 = noise only)
CRUMB_CRACK_PX = (1.0, 3.2)  # the crack gap in drawn px on the first and the last eroding frame: under R1's ~4 px
                             # closing the cluster still reads as one silhouette
CRUMB_MIN_PX = 7.0           # pieces narrower than this (drawn px at the declared Size) go before the line pass: a
                             # crumb that cannot hold a colour core inside a 2-px line turns into a dark speck
CRUMB_LINE_PX = (1.45, 1.85) # a crumb's lit-side line in drawn px, small piece .. large piece (CRUMB_LINE_K x its
CRUMB_LINE_K = 0.17          # inscribed radius): judge 2026-09-29, the re-rimmed crumbs of round 2 went all dark
CRUMB_WEIGHT = 0.4           # the crumb line's shadow side is (1 + this) x its lit side
CRUMB_LINE_BLEND = 0.0       # a crumb's line joins its two insets in a hard max: the smooth max (LINE_BLEND) adds ink on
                             # the small late pieces (the heart dissolve's frame 9 went to 0.42 dark at 256)
CRUMB_THIN_PX = 0.9          # a crack face inside the cluster (a gap under 2 x CRUMB_CLOSE_PX) gets a thin line only
CRUMB_CLOSE_PX = 2.2         # R1 mode B closes gaps under ~2 x 2 px before it traces the outline (fxmeasure)
CRUMB_DARK_MAX = 0.40        # the judge's cap: the dark line holds <= 0.40 of the visible px on frames 1-9 while the
CRUMB_BODY_MIN = 0.45        # body colour keeps >= 0.45 on every frame with >= 0.1 of the peak area
CRUMB_LOOSE = (2, 6)         # loose crumbs per frame (seeded count in this range), broken off where the chunks crumbled
                             # since the last frame: 95#5 keeps 4-20 pieces of uneven size (sizeCV 0.52-1.73)
CRUMB_LOOSE_PX = (2.0, 3.2)  # a loose crumb's radius in drawn px: a body-colour lump (95#5 keeps one light value to
CRUMB_LOOSE_INK_PX = 2.2     # the last crumb) with an ink crescent on its shadow side only, this wide (R1's 2-px
                             # band): a full 2-px ring would leave a dark speck, no ink at all an unread edge
CRUMB_LOOSE_GAP_PX = 1.5     # its gap from the pieces and from other crumbs (drawn px), and at most 2.5 px further out
CRUMB_LOOSE_AREA = 120.0     # at most one loose crumb per this many drawn px^2 of the pieces: the last small pieces
                             # keep their outline read (R1 >= 0.60: a crumb's edge carries no ink)


def chunk_order(c, sd0, *, seed=0, k=None, hold=None, spread=None, noise=None, warp=0.10, nfreq=4.0, keep_at=None):
    """The crumble plan of a sticker (pipeline A, 2.16 step 3; Candy has no shards, 6.3): a warped Voronoi splits
    the shape into k chunks; chunk i lives spread[0]..1 of the timeline (one lives to the end), keeps its size for
    `hold` of its life, then crumbles from its own edge inward with a ragged (noise) front. Returns (order, crack):
    order rank-equalised to 0..1 over the shape (a threshold e removes about e of the area), crack the distance to
    the nearest chunk boundary in units (a frame opens the cracks by thresholding it). keep_at (x, y): the chunk
    there (the sticker's highlight) is the second to last to go."""
    k = CRUMB_CHUNKS if k is None else k
    hold = CRUMB_HOLD if hold is None else hold
    spread = CRUMB_SPREAD if spread is None else spread
    noise = CRUMB_NOISE if noise is None else noise
    rng = np.random.default_rng(seed + 41)
    inside = sd0 <= 0
    step = max(1, c.ss * 2)
    a = math.radians(rng.uniform(0, 180))            # chunks are elongated CRUMB_STRETCH : 1 along a seeded direction
    sx = math.sqrt(CRUMB_STRETCH)                    # (Voronoi in a stretched frame; 95#5 crumbs: aspect 1.34-1.83)
    Xw, Yw = px.warp(c.X, c.Y, warp, 2.2, 2, seed=seed + 5)
    U = (Xw * math.cos(a) + Yw * math.sin(a)) / sx
    V = (-Xw * math.sin(a) + Yw * math.cos(a)) * sx
    sub = inside[::step, ::step]
    cand = np.stack([U[::step, ::step][sub], V[::step, ::step][sub]], 1).astype(np.float64)
    pts = cand[rng.choice(len(cand), k, replace=False)]
    for _ in range(10):                             # Lloyd relaxation: chunks of about even area ...
        near = np.argmin(((cand[:, None, :] - pts[None]) ** 2).sum(-1), 1)
        pts = np.array([cand[near == i].mean(0) if (near == i).any() else pts[i] for i in range(k)])
    wgt = rng.uniform(-CRUMB_UNEVEN, CRUMB_UNEVEN, k)   # ... then a power diagram makes them uneven
    dists = np.stack([np.sqrt(np.maximum((U - p[0]) ** 2 + (V - p[1]) ** 2 - w, 0.0)) for p, w in zip(pts, wgt)], 0)
    srt = np.sort(dists, 0)
    lab = np.argmin(dists, 0)
    crack = ((srt[1] - srt[0]) / 2.0).astype(np.float32)
    depth = np.minimum(crack, np.clip(-sd0, 0, None))
    areas = np.array([float(((lab == i) & inside).sum()) for i in range(k)])
    rank = list(np.argsort(areas))                  # the smallest chunk goes first, the biggest last ...
    if keep_at is not None:                          # ... and the one holding the highlight second to last
        ku = (keep_at[0] * math.cos(a) + keep_at[1] * math.sin(a)) / sx
        kv = (-keep_at[0] * math.sin(a) + keep_at[1] * math.cos(a)) * sx
        j = int(np.argmin([(p[0] - ku) ** 2 + (p[1] - kv) ** 2 for p in pts]))
        if j != rank[-1]:
            rank.remove(j)
            rank.insert(k - 1 - 1, j)
    life = np.empty(k)
    life[rank] = np.linspace(spread[0], spread[1], k) + np.r_[rng.uniform(-0.04, 0.04, k - 1), 0.0]
    nz = px.fbm(c.X, c.Y, nfreq, 2, seed=seed + 9)
    t = np.zeros_like(depth)
    for i in range(k):
        m = (lab == i) & inside
        if not m.any():
            continue
        v = (1 - noise) * depth[m] / max(float(depth[m].max()), 1e-6) + noise * (0.5 + 0.5 * nz[m])
        r = np.argsort(np.argsort(v)) / max(v.size - 1, 1)
        t[m] = life[i] * (hold + (1 - hold) * r)
    ref = np.sort(t[inside].ravel()[::7])
    order = (np.searchsorted(ref, t) / max(len(ref), 1)).astype(np.float32)
    return order, crack


def crumble_order(c, sd0, *, seed=0, stretch=2.0, edge_bias=0.05):
    """A single-noise erosion order (rank-equalised 0..1): the round-2 crumble, kept for other families and for
    comparison. The sticker dissolve uses chunk_order."""
    rng = np.random.default_rng(seed)
    deg = rng.uniform(0, 180)
    X, Y = px.rot(c.X, c.Y, deg)
    s = math.sqrt(stretch)
    Xw, Yw = px.warp(X / s, Y * s, 0.05, 2.0, 2, seed=seed + 17)
    n = 0.58 * px.fbm(Xw, Yw, 3.6, 3, gain=0.6, seed=seed + 1) + 0.42 * px.fbm(X, Y, 1.2, 1, seed=seed + 2)
    lo = c.lo(sd0)
    depth = np.clip(-sd0 / max(float(-lo.min()), 1e-3), 0, 1)
    v = (1 - edge_bias) * n + edge_bias * (2 * depth - 1)
    inside = sd0 <= 0
    if not inside.any():
        return np.zeros_like(v)
    ref = np.sort(v[inside].ravel()[::7])
    return (np.searchsorted(ref, v) / max(len(ref), 1)).astype(np.float32)


def _prune(c, sd, width_px):
    """Morphological opening of a shape by width_px / 2 output px (hi-res mask): pieces and tails narrower than
    width_px go before the line pass (rimmed slivers and specks, judge issue 6). Returns an EDT SDF."""
    m = sd <= 0
    if not m.any():
        return sd
    k = 0.5 * width_px * c.ss
    er = ndimage.distance_transform_edt(m) > k
    if not er.any():
        return np.full_like(sd, 1e3)
    op = ndimage.distance_transform_edt(~er) <= k
    return c.mask_sd(op & m)


BITE_KEEP_FRAC = 0.25        # a bite keeps every remnant piece >= this share of the largest: cut-off arm tips go (the
                             # round-2 hook); a star's last two arms stay (keeping one piece made the area jump 0.37 -> 0.06)
ERODE_FIT_STEPS = 21         # bite / inside_out: the erosion parameter is fitted so frame k keeps about 1 - e_k of the
                             # area (e_k from the plan), as the crumble's rank-equalised order does


def _keep_pieces(c, sd, frac=BITE_KEEP_FRAC):
    """The shape without its pieces under `frac` of the largest piece (cut-off arm tips render as curled dark hooks:
    judge issue 7, the bite star's frame 1). Returns an EDT SDF."""
    m = sd <= 0
    lab, n = ndimage.label(m)
    if n <= 1:
        return sd
    area = np.asarray(ndimage.sum(m, lab, index=np.arange(1, n + 1)))
    return c.mask_sd(np.isin(lab, 1 + np.nonzero(area >= frac * area.max())[0]))


def _share_fit(sd0, fn, steps=ERODE_FIT_STEPS):
    """e -> the parameter p (0..1) for which fn(p) keeps about 1 - e of sd0's area: a lookup over `steps` values of
    p (made monotone), interpolated. fn(p) is the eroded, post-processed SDF."""
    a0 = max(float((sd0 <= 0).sum()), 1.0)
    P = np.linspace(0.0, 1.0, steps)
    keep = np.minimum.accumulate([float((fn(p) <= 0).sum()) / a0 for p in P])
    return lambda e: float(np.interp(1.0 - e, keep[::-1], P[::-1]))


def dark_share(tex, luma=0.35):
    """Share of a texture's visible px (alpha >= 0.5) at Rec.601 luma <= `luma` (the ink and any near-ink shade)."""
    a8 = px.to_rgba8(tex).astype(np.float32)
    vis = a8[..., 3] >= 128
    L = (0.299 * a8[..., 0] + 0.587 * a8[..., 1] + 0.114 * a8[..., 2]) / 255.0
    return float(((L <= luma) & vis).sum() / max(int(vis.sum()), 1))


CRUMB_WEIGHT_FIT = 0.2       # the last fit step: the crumb line's shadow side eases to (1 + this) x its lit side
CRUMB_LINE_FIT = ((True, True, CRUMB_WEIGHT), (False, True, CRUMB_WEIGHT), (False, False, CRUMB_WEIGHT),
                  (False, False, CRUMB_WEIGHT_FIT))
                             # an eroding frame whose ink would pass CRUMB_DARK_MAX - 0.01 is redrawn: (loose crumbs
                             # kept, a bite's surviving outline keeps the sticker's line, the crumb line's shadow
                             # weight) in this order, the last step kept (a crumble has no sticker line: it skips the
                             # third). The lit side is never thinned: under CRUMB_LINE_PX the line drops under R1's
                             # 2-px band (0.9 x read 0.46 on the bite star's frame 11); the shadow side at 1.2 x stays
                             # over it
CRUMB_CAP_FIT = (px.LINE_CAP, 0.2, 0.12)   # the last resort of that fit: the line held to this share of each piece's
                             # local half-thickness (core.cap_line), stepping down until the frame is under the cap
CRUMB_FIT_AREA = 0.08        # pieces under this share of the peak area are not fitted: they take the crumb line (the
                             # body rule covers frames >= 0.1 of the peak; R1 needs the ink)


def crumb_inner(c, sd, drawn, *, weight=None):
    """The inner contour of a crumbling frame's ink (hi-res SDF): each piece's line is sized for the px it is drawn
    at and for the piece (CRUMB_LINE_PX by its inscribed radius: a small crumb keeps a colour core), weighted to the
    shadow side, and traced round the CLUSTER (the pieces closed by CRUMB_CLOSE_PX, as R1 reads them); crack faces
    inside the cluster get CRUMB_THIN_PX only. drawn = the frame's width in px at gameplay."""
    weight = CRUMB_WEIGHT if weight is None else weight
    m = sd <= 0
    if not m.any():
        return np.full_like(sd, 1e3)
    hpx = c.hunit * 2.0 / drawn                     # hi-res px per drawn px
    r = CRUMB_CLOSE_PX * hpx
    grown = ndimage.distance_transform_edt(~m) <= r
    clo = (ndimage.distance_transform_edt(grown) > r) | m
    lab, n = ndimage.label(clo)
    edt = ndimage.distance_transform_edt(clo)
    rin = np.asarray(ndimage.maximum(edt, lab, index=np.arange(1, n + 1))) / hpx
    lits = np.round(np.clip(CRUMB_LINE_K * rin, *CRUMB_LINE_PX), 2)
    sdc = c.mask_sd(clo)
    inner = np.full_like(sd, 1e3)
    for v in np.unique(lits):
        sel = np.isin(lab, 1 + np.nonzero(lits == v)[0])
        inner = np.where(sel, _line_inner(c, sdc, float(v) / drawn, weight, blend=CRUMB_LINE_BLEND), inner)
    return np.maximum(inner, sd + 2.0 * CRUMB_THIN_PX / drawn)


def loose_crumbs(c, sd, eaten, gone, drawn, rng):
    """Loose crumbs as (SDF, inner contour) in units, or None: CRUMB_LOOSE lumps of CRUMB_LOOSE_PX radius (drawn px,
    aspect 1.2-1.6, seeded), one per CRUMB_LOOSE_AREA of the pieces at most, CRUMB_LOOSE_GAP_PX clear of the pieces
    `sd` and of each other and near them, so they read as crumbs breaking off, not as a dot field. They sit in
    `eaten` (the area crumbled since the last frame) first, then anywhere in `gone` (the area crumbled so far).
    The inner contour leaves a CRUMB_LOOSE_INK_PX ink crescent on the shadow side and body colour elsewhere."""
    hpx = c.hunit * 2.0 / drawn                        # hi-res px per drawn px
    area = float((sd <= 0).sum()) / hpx ** 2
    want = min(int(rng.integers(CRUMB_LOOSE[0], CRUMB_LOOSE[1] + 1)), int(area / CRUMB_LOOSE_AREA))
    if want <= 0 or not gone.any():
        return None
    dist = ndimage.distance_transform_edt(sd > 0) / hpx
    g = CRUMB_LOOSE_GAP_PX
    near = (dist >= g + CRUMB_LOOSE_PX[0]) & (dist <= g + CRUMB_LOOSE_PX[1] + 2.5)
    cand = []
    for where in (eaten, gone):
        ys, xs = np.nonzero(where & near)
        cand += [(int(ys[j]), int(xs[j])) for j in rng.permutation(len(ys))[:300]]
    out, placed = None, []
    for y, x in cand:
        if len(placed) >= want:
            break
        r, asp = float(rng.uniform(*CRUMB_LOOSE_PX)), float(rng.uniform(1.2, 1.6))
        rl = r * math.sqrt(asp)                        # the long radius keeps the gap
        if not g + rl <= dist[y, x] <= g + rl + 2.5:
            continue
        if any(math.hypot(x - q, y - p) / hpx < rl + rq + g for p, q, rq in placed):
            continue
        placed.append((y, x, rl))
        ru = r * 2.0 / drawn                           # drawn px -> units
        e = px.ellipse(c.X, c.Y, ru * math.sqrt(asp), ru / math.sqrt(asp), float(c.X[y, x]), float(c.Y[y, x]),
                       float(rng.uniform(0, 180)))
        out = e if out is None else np.minimum(out, e)
    if out is None:
        return None
    L, d = _light(), CRUMB_LOOSE_INK_PX * 2.0 / drawn
    return out, np.maximum(out, c.shift(out, d * L[0], d * L[1]))


MASK_TWIN_RATIO = 1.2         # style 'mask' (a flat white silhouette to tint) has no line of its own: an outline twin at
                              # the bottom of L3's 1.2-1.35x carries its edge (6.7 px at gameplay, 3.4 on phone at Size 1.5)


def _mask_edge(size):
    """The dark edge of a flat dissolve mask: a MASK_TWIN_RATIO ink outline twin (the same sheet behind it, re-tinted:
    core twin_spec, U7.3 peak opacity 0.5-0.8), declared so PX.rimPx reads it at the Size."""
    return {"mode": "twin", "rim": 0.0, "fill": "flat mask",
            "twin": px.twin_spec("outline", ratio=MASK_TWIN_RATIO, size=size, color=TWIN_COLOUR),
            "rule": f"PX.rimPx / L3 / U7.3: a flat mask has no baked line; a {MASK_TWIN_RATIO}x ink outline twin of the "
                    "same sheet (an ImageLabel or emitter behind it) carries the edge"}


def _dissolve_shape(c, shape, seed):
    if shape == "heart":
        return fitted_heart_sd(c, seed=seed)
    if shape == "star":                              # the gumdrop star: its fat arms leave a bite a remnant that
        return pillow_star_sd(c, seed=seed)[0]              # holds a colour core (a sparkle's thin arms went all ink)
    if shape == "disc":
        return px.circle(c.X, c.Y, REACH - 0.02)
    if shape == "candy":
        return wrapped_sd(c, 1.0, -18.0, seed=seed)[0]
    raise ValueError("dissolve shape must be heart, star, disc or candy")


@generator("dissolve", layout="4x4", mode="OneShot", lint="crisp",
           roles=("dissolve mask", "sticker dissolve", "sugar crumble"))
def dissolve(seed: int = 0, size: float = 1.5, layout: str = "4x4", style: str = "sticker", tier: str = "grey",
             res: int = 256, shape: str = "heart", mode: str = "crumble", used: int = 13):
    """Dissolve (2.18 Candy = pipeline A erosion, 2.16 decay row: frame 0 = the peak; values never fade). shape
    heart (the candy heart), star (the gumdrop star), disc or candy. mode 'crumble' (default): the sticker cracks into CRUMB_CHUNKS
    candy chunks (a warped Voronoi crack that widens from CRUMB_CRACK_PX), each chunk holds, then crumbles from its
    own edge and leaves at its own time, so the last pieces are rounded lumps of uneven size (no shards: 6.3);
    'bite' (eaten from the top-right down to one remnant) or 'inside_out' (a hole opens in the middle at frame 1).
    Front-loaded: frame 1 already loses ~15 % of the area (no hold). Pieces under CRUMB_MIN_PX drawn px go before
    the line pass. style 'sticker': frame 0 is the sticker with its line; from frame 1 a crumble's pieces carry a
    CRUMB line (sized for each piece, traced round the cluster as R1 reads it) so the ink never outgrows the body
    (judge 2026-09-29: <= CRUMB_DARK_MAX dark, >= CRUMB_BODY_MIN body colour); a bite or inside_out keeps the
    sticker's line where the outline survives and gives the eaten edge a crumb line; the glass layer and highlight
    stay where frame 0 has them. style 'mask': a flat white silhouette to tint (UI, CanvasGroup), its edge a
    MASK_TWIN_RATIO ink outline twin (edge.twin). DECAY sheet: pin it
    with the Size curve (TM1). meta 'used' is the measured count (protex.measure's used frames); 'planned' the
    argument."""
    _check_layout(layout, ("4x4",))
    if style not in ("sticker", "mask"):
        raise ValueError("dissolve style must be sticker or mask")
    if mode not in ("crumble", "bite", "inside_out"):
        raise ValueError("dissolve mode must be crumble, bite or inside_out")
    if not 6 <= used <= 15:
        raise ValueError("used must be 6-15 frames")
    pal = _palettes(tier, 1)[0] if style == "sticker" else None
    extra = _ink_line()
    keys = px.plan(16, "decay", used=used, erode_from=0.15, erode_to=0.95, erode_ease=0.8)   # front-loaded (T5.iou)
    drawn = 2.0 * size * px.GAMEPLAY_PPS
    n_er = sum(1 for kf in keys if kf.erode > 0)
    frames, note, order, crack, paints, inner0, k_er = [], _mask_edge(size), None, None, None, None, 0
    prev, rng_l, erode, p_for = None, np.random.default_rng(seed + 57), None, None
    for kf in keys:
        c = px.Canvas(res)
        if kf.empty:
            frames.append(px.Tex.empty(res, colour=pal is not None))
            continue
        sd0 = _dissolve_shape(c, shape, seed)
        if style == "sticker" and paints is None:      # frame 0: the sticker as it ships (its line and paints)
            note = (edge_for(c, sd0, size, STAR_WEIGHT["pillow"], phone_px=STAR_PHONE_PX) if shape == "star"
                    else edge_for(c, sd0, size))
            if shape == "heart":
                paints_fn = _heart_paints(c, sd0, note, "jelly", size)
            else:
                g = _solve_paint(c, sd0 + 2 * note["rim"] + c.px(3.0), GLOSS_SHARE, half=40.0, core=sd0)
                paints_fn = (lambda s, g=g: [(g, "highlight")] if s > 0 else [])
            _, s_fit = _t2_fit(c, sd0, note, paints_fn, weight=_weight(note, size),
                               render=lambda t: _render(t, pal, extra))
            note = dict(note, paintScale=s_fit)
            paints = paints_fn(s_fit)
            inner0 = _line_inner(c, sd0, note["rim"], _weight(note, size))
        sd = sd0
        if kf.erode > 0:
            k_er += 1
            if mode == "crumble":
                if order is None:
                    ctr = _centroid(c, sd0)
                    order, crack = chunk_order(c, sd0, seed=seed + 3, keep_at=(ctr[0] - 0.36, ctr[1] + 0.24))
                cw = np.interp(k_er, (1, max(n_er, 2)), CRUMB_CRACK_PX) / drawn     # the crack's half-width (units)
                sd = px.soften(c, c.mask_sd((sd0 <= 0) & (order >= kf.erode)), 0.02)
                sd = c.mask_sd((sd <= 0) & (crack > cw))           # the crack is cut after the soften: it stays open
                sd = _prune(c, sd, CRUMB_MIN_PX * res / drawn)
            else:                                    # bite / inside_out, fitted to the plan's eroded share
                if erode is None:
                    def erode(p, c=c, sd0=sd0):
                        if mode == "bite":
                            e = px.erode_bite(c, sd0, p, side=(0.6, 0.8), wobble=0.2, seed=seed + 3)
                        else:
                            e = px.erode_inside_out(c, sd0, p, wobble=0.3, seed=seed + 3)
                        e = _prune(c, px.soften(c, e, 0.02), CRUMB_MIN_PX * res / drawn)
                        return _keep_pieces(c, e) if mode == "bite" else e   # no cut-off hooks
                    p_for = _share_fit(sd0, erode)
                sd = erode(p_for(kf.erode))
        loose = None
        if mode == "crumble" and kf.erode > 0:       # crumbs break off where the chunks crumbled since the last frame
            gone = (sd0 <= 0) & (sd > 0)
            loose = loose_crumbs(c, sd, (prev if prev is not None else sd0 <= 0) & gone, gone, drawn, rng_l)
        prev = sd <= 0
        if style == "mask":
            frames.append(c.finish(1.0, c.cov(sd if loose is None else np.minimum(sd, loose[0]))))
            continue
        tex = None
        if kf.erode <= 0:
            steps = ((True, True, CRUMB_WEIGHT),)
        elif float((sd <= 0).sum()) < CRUMB_FIT_AREA * float((sd0 <= 0).sum()):
            steps = ((True, False, CRUMB_WEIGHT),)   # the last small pieces: the crumb line only
        elif mode == "crumble":                      # a crumble has no sticker line left to drop
            steps = CRUMB_LINE_FIT[:2] + CRUMB_LINE_FIT[3:]
        else:
            steps = CRUMB_LINE_FIT
        for keep_loose, sticker_line, w_fit in steps:
            if kf.erode <= 0:
                inner = inner0
            elif mode == "crumble" or not sticker_line:
                inner = crumb_inner(c, sd, drawn, weight=w_fit)
            else:
                inner = np.maximum(inner0, crumb_inner(c, sd, drawn, weight=w_fit))
            sdl = sd
            if loose is not None and keep_loose:     # a loose crumb: body colour, ink on its shadow side only
                sdl, inner = np.minimum(sd, loose[0]), np.minimum(inner, loose[1])
            tex = _render(_toon_paint(c, sdl, inner, paints), pal, extra)
            if kf.erode <= 0 or dark_share(tex) <= CRUMB_DARK_MAX - 0.01:
                break
        if kf.erode > 0 and len(steps) > 1 and dark_share(tex) > CRUMB_DARK_MAX:
            for k in CRUMB_CAP_FIT:                  # still over the cap (PX.ink): the line thins with each piece
                tex = _render(_toon_paint(c, sd, px.cap_line(c, sd, inner, k), paints), pal, extra)
                if dark_share(tex) <= CRUMB_DARK_MAX:
                    break
        frames.append(tex)
    sh = px.sheet(frames, 4, mode="OneShot", lint="crisp")
    sh.meta.update(sheetType="decay", used=_used_frames(sh), planned=used, shape=shape, erosion=mode,
                   pin="Size curve: first visible Size <= 1/3 of peak (TM1)")
    settings = {"EmitCount": [1, 2], "Lifetime": [0.4, 0.9], "Transparency": 0, "rule": "2.16 decay row, 2.18"}
    if style == "sticker":
        note = dict(note, crumbs={"line_px": list(CRUMB_LINE_PX), "weight": CRUMB_WEIGHT, "weight_fit": CRUMB_WEIGHT_FIT,
                                  "thin_px": CRUMB_THIN_PX,
                                  "min_px": CRUMB_MIN_PX, "chunks": CRUMB_CHUNKS if mode == "crumble" else None,
                                  "loose": {"count": list(CRUMB_LOOSE), "radius_px": list(CRUMB_LOOSE_PX),
                                            "gap_px": CRUMB_LOOSE_GAP_PX, "shadow_ink_px": CRUMB_LOOSE_INK_PX} if mode == "crumble" else None,
                                  "rule": "frame 0 = the sticker's line; later frames a crumb line sized per piece "
                                          "(dark <= %.2f, body >= %.2f: judge 2026-09-29)" % (CRUMB_DARK_MAX, CRUMB_BODY_MIN)})
    return _meta_common(sh, role=f"{shape} dissolve", kit="#6/#12 erosion", size=size, edge=note, settings=settings,
                        tier=tier if style == "sticker" else "grey", extra={"style": style})
