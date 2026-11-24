"""protex.soft - the soft and volume family: sugar dots, halos, toon puffs, the floss boil loop, the floss
tongue and the lollipop orb (PLAYBOOK 2.1, 2.4, 2.5, 2.15 kit #1 #2 #6 #7, 2.16 pipeline A, 2.19).

Every generator is ours: shapes are signed distance fields, sheets are front-loaded timelines that ERODE
(values never fade, T5), and the numbers come from the measured library tables quoted below. No library
pixel, mesh or asset id is used or shipped; the board that compares against the library is display only.

Shared parameters
  seed    int: every random choice (the cloud's archetype, lobe layout, delays, stripe tilt ...) is drawn from it.
  size    px: the sheet side (flipbooks, 1024 = four 256 px frames in 4x4) or the sprite side (singles).
  layout  '2x2' | '4x4' | '8x8' for sheets (T6: 2x2 for 0.1-0.25 s, 4x4 for 0.27-1.0 s, 8x8 for 1.1-4 s).
  style   the variant of the role (each generator lists its styles).
  tier    'grey' = a tint texture (the emitter Color tints it: use a saturated candy colour, PLAYBOOK 2.4 and
          anti-pattern 7; its rim is grey GREY_RIM, so it tints to the tint's darkest shade, 6.2), a core tier
          (common rare epic legendary mythic gold clover), a '#RRGGBB' candy colour baked with an INK rim (use this
          when the rim must stay ink #0B0820 under a tint), or a soft palette from Candy tokens ('tease' = tease-stage
          #E4DBFF body, on-surface-muted #C9C3F0 shade, ink rim). The Mythic rim is ink #0B0820 (an existing token):
          the proposed #7A1F4E still waits for the user's OK (PLAYBOOK 7 item 21).
  studs   the particle Size the texture is drawn for. It decides the dark edge (PLAYBOOK 0.3, 0.6, R3); the
          choice is written into meta['dark_edge'] with its px at gameplay (22.4 px/stud) and phone_small (11.4).
  edge    'auto', 'baked' or 'twin' (see below).

The dark edge (PLAYBOOK 0.3, 0.6, 2.16 pipeline A step 4, L3, R1 mode B, R3; judge round 2, lead round 3)
  baked    ONE file, one emitter: a constant-width ink band traced inside every frame's own eroded silhouette
           (holes included), so it registers under any Rotation, Lifetime, Speed and Emit count (PLAYBOOK 2.4
           settings). Its width is 2 px on phone_small at the declared Size (R3; 2 px at gameplay at least, 0.6),
           capped at the thinner of the role's EDGE cap and this drawing's own T2 cap (_ink_cap: the band's share
           of the peak silhouette <= INK_MAX 0.30; tongues TONGUE_INK 0.21 with a narrower shade; the orb's ring
           <= ORB_INK 0.24 of its solid pixels), so a lacy cloud gets a thinner band than a chunky one and T2
           holds on every drawing. It does not thin with the shape: a horn ends in an ink point. A piece too thin
           to hold a rim and a body (its inscribed radius under RIM_KEEP x the rim) carries NO rim at all (body
           colour only), and no band is thinner than BAND_MIN_TEX (4) texture px: no sub-threshold ink band
           bleeds around a crumb (old vfxcheck T5 fringe), and no crumb turns into an ink speck.
  twin     below the Size where the capped rim still reaches 2 px at gameplay (x BAKE_MARGIN 1.6 for puffs,
           whose thin late crescents drop a band that close to its minimum), the texture carries no rim and an L3
           twin (the same file 1.2-1.35x behind, ink, peak opacity 0.5-0.8) carries the edge (PLAYBOOK 0.6, 2.15,
           lead round 3: the twin carries the edge below the rim-size threshold). For eroding sheets it is
           auto-only: a Size-scaled twin moves every off-centre piece outward by (ratio - 1) x its distance
           (meta['dark_edge']['twin']['drift_px'] gives the px at that Size). meta['dark_edge']['baked_from'] is
           the Size from which this drawing is baked.
  The per-frame outline file of round 2 is retired (judge round 2 majors 1-2: it thinned in erosion, filled
  holes, drew orphan lobes and only registered with the per-particle randomness switched off).

Evidence tags as in PLAYBOOK 0.2: [A] atlas-measured, [S] seen in captures, [I] inferred, [Choice] ours.
"""
from __future__ import annotations

import math

import numpy as np
from scipy import ndimage

from . import core as px
from .core import generator

# ------------------------------------------------------------------------------------------
# Constants (each names its rule or its evidence)
# ------------------------------------------------------------------------------------------
LAYOUTS = {"2x2": 2, "4x4": 4, "8x8": 8}
MIN_CELL = 64                   # below 64 px per frame the lobes and rims alias away [Choice]
PEAK_R = 0.74                   # 2.4 [A]: the peak puff's bounding box is 0.75-0.93 of the cell; the drift then
DRIFT = 0.22                    # carries the crescents outward (lobe centres x 1.22 by the end: the outer edge
DRIFT_EXT = 0.10                # creeps +0.01-0.02 per frame, 176#3, 139#3 [A]) to <= PEAK_R + DRIFT_EXT
DRIFT_DECAY = 0.30              # decay pieces drift further ...
SWIRL_DECAY = 26.0              # ... and the decay turns by up to 26 degrees (smoke swirls; nested erosion alone gives
                                # consecutive IoU = the area ratio ~0.78, the library decays 0.66-0.69 [A])
SEED_R = 0.30                   # 2.4 [A]: the pop seed's outer radius is 0.09-0.43 of the final (area <= 0.2)
SEED_AREA_MAX = 0.17            # ... and its area never over this share of the peak cloud's (T5.frame0 <= 0.2)
GROW_EASE = 1.6                 # 2.4 [A]: 176#3 grows 0.54 -> 0.72 -> 0.89 -> 1.0 of its peak radius
LOBE_K = 0.018                  # cusp blend between lobes: a deep cauliflower notch, not a melted blob [S]
DOT_R = 0.86                    # 2.1 [S]: a hard disc fills 80-90 % of the frame
SHADE = 0.20                    # 2.0 / 2.4: cast shade 20-30 % of the interior (it gives way to a thick rim, T2)
BODY_MIN = 0.66                 # T2 bandTop >= 0.60 plus room for the anti-aliased band edges
GLOSS_HL = 0.04                 # the sugar bead's gloss dot share of the core; T2 caps near-white at 0.10
MOON_HL = 0.04                  # puff highlight share: one moon per big lobe (board v1: round dots read as eyes)
MOON_KEEP = 0.92                # a moon stays only while >= 92 % of it is still inside the eroded piece
CRACK_GAP_PX = 1.5              # a noise crack opens >= 2 x this many output px wide (_crack: no 1-px ink-fringe gap)
GLOW_PX = 4.0                   # 2.5 [A] 121#2: the haloed tongue's painted glow, 3-5 px outside the edge
GLOW_A = 0.45                   # its peak alpha: under measure's solid cut (0.5), so the ink band stays the outline
TIP = 0.20                      # floss tongues end in round gummy tips (a fifth of the root radius) [Choice, 6.3]

# Erosion timelines: area / peak per erosion frame (the solver finds each frame's erosion so the sheet hits them).
POP_AREA = (0.86, 0.68, 0.53, 0.40, 0.295, 0.215, 0.155, 0.11, 0.078, 0.054, 0.036)
# 176#3 [A] area/peak after the peak: 0.86 0.66 0.51 0.38 0.26 0.16 0.09 0.05 0.02 (softmotion, 84 px cells);
# ours ends on specks at frame 14 (2.4: 15 of 16 frames used). Consecutive IoU lands 0.60-0.72 (2.4: 0.5-0.8).
POP_AREA_2X2 = (0.42, 0.10)
DECAY_AREA = (0.86, 0.73, 0.61, 0.50, 0.40, 0.32, 0.25, 0.19, 0.14, 0.10, 0.075, 0.055, 0.04, 0.03)
# between 39#9 (0.84 0.70 0.57 0.45 0.34 0.28 0.21 0.15 0.10 0.06) and 95#5 (0.98 0.96 0.92 0.85 0.76 ...) [A]
DECAY_AREA_2X2 = (0.45, 0.12, 0.03)
TONGUE_AREA_TAIL = 0.035        # the tongue's last used frame keeps specks (2.5: gone at frame 15)

# The dark edge (see the module doc). PHONE and GAMEPLAY px: R3 (phone_small strokes >= 2 px) and 0.6 (>= 2 px on
# the gameplay capture). RIM_CAP per role: the thickest baked band that keeps T2 (bandTop >= 0.60) on the role's
# peak frame, measured on this module's shapes [Choice, measured]; TWIN: the L3 ratio used below the capped rim.
PHONE_EDGE_PX = 2.0
GAME_EDGE_PX = 2.0
RIM_FLOOR = px.RIM_FLOOR        # PLAYBOOK 0.6: >= 2 % of the frame at any Size
INK_MAX = 0.30                  # the baked band's share of the peak silhouette (T2, _ink_cap)
EDGE = {"puff": (0.050, 1.2), "billow": (0.060, 1.3), "tongue": (0.030, 1.25), "dot": (0.070, 1.3),
        "orb": (0.045, 1.2)}
ERODES = ("puff", "tongue", "billow")   # pieces move off-centre: a twin only where no rim fits (auto)
BAKE_MARGIN = {"puff": 1.6}      # auto bakes a puff only when its capped band is >= 1.6 x the 2-px gameplay minimum:
                                 # nearer the minimum the pop's thin late crescents cannot hold a band (RIM_KEEP) and
                                 # drew rimless from area 0.53 (R1 0.00; round 3 dev: tadpole at Size 1.2), while
                                 # 1.7 x kept R1 >= 0.6 to area ~0.25. Other roles: 1.0
RIM_KEEP = 2.0                   # a piece keeps a band only if its inscribed radius >= 2 x the thinnest band (2 px at
                                 # gameplay); thinner pieces are body only (lead round 3: no sub-threshold baked rim)
BAND_MIN_TEX = 4.0               # no band thinner than 4 texture px: the 2x2 and 4x4 mips of a thinner band mix
                                 # the body with bled ink (vfxcheck T5 fringe; lead round 3: no sub-threshold rim)
RIM_RATIO = 5.0                  # a piece's band is at most 1/5 of its inscribed radius: a disc piece stays <= 36 %
                                 # ink and a crescent <= 20 % (PX.ink 0.45 on every frame; g2r2: at 1/3 with a 2-px
                                 # floor the late pieces were 56-75 % ink and the cloud frames read as ink clumps;
                                 # measured now: <= 0.35 on every frame of 7 puffs, was 0.59-0.72 on the worst)
RIM_SHARE_MAX = 0.38             # ... and a piece whose band would hold more than this share of it (measured) has
RIM_LOCAL = (px.LINE_CAP, 0.18)  # its band thinned: at most 0.30 of the LOCAL half-thickness (core.cap_line), so it
                                 # thins on a lobe's neck, a crescent's horn and a ring's thin side and never fills
                                 # them (the b2 judge: "thin the band as a piece thins"); 0.18 if still over
BAND_LIFT_TEX = 2.5              # _thin_band: the held band stops (the line lifts) under this many texture px;
                                 # measured fringe 0.0000 on 7 puffs at 2.5, 1.2-1.8 % with no stop (limit 1 %)
GREY_RIM = px.GREY["rim"]        # a grey sheet's rim value (0.05): Color x 0.05 is a near-black of the tint's hue, dark
                                 # enough for R1 mode B (L <= plate L - 60) under any tint; it cannot be ink #0B0820
TWIN_OPACITY = px.TWIN_OPACITY   # L3: peak Transparency 0.2-0.5 = opacity 0.5-0.8
TWIN_TRANSPARENCY = px.TWIN_TRANSPARENCY
TWIN_VIEW = px.TWIN_VIEW
EAT_S = (0.30, 0.62, 2.0, 0.6)   # the poof eater (the cloud's lobes shrunk about the hole): scale at e = 0+, its
                                 # hold, the ease-out, and the e where it holds
SHRINK = (0.50, 0.12, 1.3, 0.35) # from e = 0.50 every piece also thins from all sides (by up to 0.12 x the cloud
                                 # radius at e = 1, x 1 +- 0.7 noise): thin arcs go first, the chunky middles stay as lumps that keep
                                 # their ink band to the specks (39#9 [A]: chunky to the end; judge round 2 major 1)
EAT_TURN = (12.0, 26.0)          # ... turned by up to this many degrees as it grows (its scallops cross the cusps)
EAT_SPLIT = (0.38, 0.50, 0.60, 0.60)   # an eater disc wider than 0.38 x the cloud radius is cut as a rosette of three
                                 # scallops (centres at 0.50, radii 0.60 x its radius, each +-15 %) and the core disc
                                 # under it shrinks to 0.60: a tadpole's head or a heap's giant lobe cut one big compass
                                 # arc (cutcircle 0.60-0.63 at 128 px frames; 0.47-0.50 with the rosette, round 3)
BITE_R = (0.06, 1.10, 1.2)       # the cusp breaks' radius (x the cloud radius) at their start and at e = 1, ease-in
BITE_OUT = 0.55                  # a break disc's centre: this share of the way from the eater's edge to the silhouette
BREAK_AT = (0.10, 0.30)          # when each cusp bite starts (x 0.5: share of the erosion)
HOLLOW_S = (0.22, 0.55)          # the decay's two hollows: their lobe sets' scale at the start and the hold
HOLLOW_SECOND = 0.20             # the second hollow opens at this erosion
BITE_K = 0.85                    # the bite's eater lobes (x the cloud's own): smaller scallops leave more horns
LOOP_CV = 0.15                   # the boil's coverage swing (library 141#2, 140#3: CV 0.12-0.16 [A])
LOOP_MIN_PX = 2.5                # a boil piece must be >= 2.5 output px deep (its inscribed radius), else it goes
ORB_TURNS = 2                    # stripe spacings the ball turns per loop (25#5 consecutive stripe IoU 0.63 [A])
ORB_TAPER = 1.3                  # the swoosh envelope nz^k: stripe width P90/median >= 2
ORB_SHADE_LAM = 0.42             # the orb's shade: stripes where the sphere turns > 0.42 away from the light
ORB_END = 0.10                   # the stripe ends: a stripe exists only where its envelope clears 0.10 of the band,
                                 # so it tapers to a point before the limb and the pole (judge round 2: hairlines)
ORB_ENV_POW = 0.3                # the limb envelope's shaping: fat along most of the stripe, a short V point at the ring
ORB_POLE = 0.25                  # the pole envelope's end: stripes stop in a point short of the pole (no hairlines)
ORB_EPS = 0.12                   # (rad) the stripe field's offset: where env is 0 no 1-px spine line is left
ORB_WK_MAX = 0.85                # a stripe fills <= 85 % of its period where it is fattest: the gaps stay open (more
                                 # merged the fat middles into one blob, round 3 dev)
ORB_INK = 0.24                   # the ring's share of the orb's solid pixels (ring + stripes; T2 bandTop >= 0.60)
ORB_RING_PX = 2.5                # the limb ring at gameplay (measure reads a ring round translucent glass at half width)
ORB_TERM = -0.15                 # the glass's flat terminator band: the glass beyond lam < -0.15 is a deeper shade
NOTCH_PX = 3.5                   # the tongue's V notches stay >= 3.5 px open at gameplay (judge round 2: >= 3 px)
NOTCH_FLARE = 0.05               # the notch cutter widens by this (shape units) to its mouth: a V, not a planed fin
FLAME_HUES = (12.0, 58.0)        # a haloed tongue in these hues is an amber flame: Candy has no fire (2.5, 6.3)

# Soft-family palettes built from Candy Night DESIGN.md tokens (never #000000).
PALETTES = {
    "tease": dict(body="#E4DBFF", shade="#C9C3F0", rim=px.INK, tier="tease"),
}

# Halo (2.1 [I, wall check]: alpha below 50 % by ~30 % of the half-frame, a faint tail to ~70 %).
HALO_END = 0.90                 # alpha is exactly 0 from here on (the border ring and the 0.96 margin)
HALO_CEL_STEPS = ((0.64, 0.24), (0.44, 0.52), (0.27, 1.0))    # (widest bump's radius, alpha share of peak): 2.1 [I]:
                                # alpha >= 0.5 only inside ~0.23-0.27, a mid step to ~0.38-0.44, a faint tail to ~0.6-0.7
CANDY_DIM = "#513C72"           # the reveal backdrop (6.5): every halo step keeps HSV saturation >= DIM_SAT over it
DIM_SAT = 0.5                   # (judge round 2 minor 7: the cream-mixed steps turned tan and mud there) ...
DIM_TURN = 20.0                 # ... at full chroma, the hue turned by at most this many degrees when that is needed
HALO_BLOOM = (0.22, 0.30, 0.13) # bloom: the hot step's radius, the half-alpha radius, the falloff's halving distance
HALO_SETTINGS = {"LightEmission": [0.5, 0.7], "Brightness": [1.0, 1.5], "LightInfluence": 0,
                 "rule": "PLAYBOOK 2.1, 6.5 (judge round 2 minor 7): behind the reveal icon over CandyDim the steps stay "
                         "saturated; LightEmission 0.5-0.7 keeps a normal-blend tail from muddying the dim"}


# ------------------------------------------------------------------------------------------
# Shared helpers
# ------------------------------------------------------------------------------------------
def _grid(layout, size, oneshot=False):
    if oneshot and layout == "8x8":
        raise ValueError("layout 8x8: a OneShot pop, decay or tongue sheet is 2x2 (0.1-0.25 s) or 4x4 (0.27-1.0 s) "
                         "(T6). Spread over 60 frames its frames barely change (consecutive IoU > 0.90 fails T5.iou); "
                         "8x8 is for the slow loops (floss_loop, lolli_orb)")
    if layout not in LAYOUTS:
        raise ValueError(f"layout {layout!r}: use one of {', '.join(LAYOUTS)}")
    g = LAYOUTS[layout]
    size = int(size)
    if size > px.MAX_SIDE or size & (size - 1) or size % g or size // g < MIN_CELL:
        raise ValueError(f"size {size} px with {layout}: the sheet is a power of two <= {px.MAX_SIDE} "
                         f"and every frame >= {MIN_CELL} px")
    return g, size // g


def _single(size):
    size = int(size)
    if size > px.MAX_SIDE or size < 32 or size & (size - 1):
        raise ValueError(f"size {size} px: a sprite is a power of two 32-{px.MAX_SIDE}")
    return size


def _is_hex(t):
    return isinstance(t, str) and t.startswith("#") and len(t) == 7


def _palette(tier):
    """None for a grey tint texture, else a core palette() dict. A '#RRGGBB' tier bakes that colour with an ink rim;
    'mythic' takes ink as its rim (the proposed #7A1F4E is not approved yet)."""
    if tier in (None, "", "grey"):
        return None
    if isinstance(tier, dict):
        return px.palette(tier)
    if _is_hex(tier):
        px.hex_rgb(tier)
        return px.palette({"body": tier.upper(), "rim": px.INK, "tier": tier.upper()})
    if tier in PALETTES:
        return px.palette(dict(PALETTES[tier]))
    if tier in px.TIERS:
        t = dict(px.TIERS[tier])
        if "rim" in t.get("proposed", ()):
            t["rim"], t["proposed"] = px.INK, ()
        t["tier"] = tier
        return px.palette(t)
    raise ValueError(f"tier {tier!r}: use grey, a '#RRGGBB' colour, {', '.join(PALETTES)} or {', '.join(px.TIERS)}")


def _rim_note(tier):
    if tier in px.TIERS and "rim" in px.TIERS[tier].get("proposed", ()):
        return {"rim_token": f"the {tier} rim is ink {px.INK} (an existing token): the proposed {px.TIERS[tier]['rim']} "
                             "is not used until the user approves it (PLAYBOOK 7 item 21)"}
    return {}


def _drawn(studs):
    return {"gameplay": 2.0 * studs * px.GAMEPLAY_PPS, "phone_small": 2.0 * studs * px.PHONE_PPS}


def _twin(role, studs, ratio=None):
    """An L3 outline twin (the same file 1.2-1.35x behind, ink) with the opacity L3 means (0.5-0.8)."""
    r = ratio or EDGE[role][1]
    t = px.twin_spec("outline", ratio=r, size=studs)
    t.update(viewOpacity=TWIN_VIEW,
             sync="same Size curve, Lifetime, Rotation, flipbook settings and emit call as the lit layer (an L3 twin "
                  "misregisters under any random spread between the two copies)")
    return t


def _edge_args(studs, edge):
    """The dark-edge arguments' own checks (before the shape exists)."""
    if float(studs) <= 0:
        raise ValueError("studs must be > 0 (the particle Size the texture is drawn for)")
    if edge == "outline":
        raise ValueError("edge 'outline' (the per-frame outline file) was retired in round 3: it thinned in erosion, "
                         "filled holes and only registered without per-particle randomness (judge round 2 majors "
                         "1-2). Use edge='baked' (one file, a constant ink band) or 'auto'")
    if edge not in ("auto", "baked", "twin"):
        raise ValueError("edge must be auto, baked or twin")


def _edge(studs, role, edge="auto", shape_cap=None):
    """The dark-edge plan: {mode, rim (share of the frame width, 0 = none), meta}. See the module doc. shape_cap:
    this shape's own T2 cap (_ink_cap), when it is under the role's EDGE cap."""
    _edge_args(studs, edge)
    studs = float(studs)
    cap, ratio = EDGE[role]
    cap = cap if shape_cap is None else min(cap, float(shape_cap))
    d = _drawn(studs)
    need = max(RIM_FLOOR, GAME_EDGE_PX / d["gameplay"], PHONE_EDGE_PX / d["phone_small"])
    from_game = GAME_EDGE_PX / (cap * 2 * px.GAMEPLAY_PPS)       # the Size from which the capped rim is 2 px at gameplay
    from_phone = PHONE_EDGE_PX / (cap * 2 * px.PHONE_PPS)        # ... and 2 px on phone_small
    fits = studs >= from_game - 1e-9
    margin = BAKE_MARGIN.get(role, 1.0)
    from_auto = from_game * margin                               # auto bakes only with room to spare (see BAKE_MARGIN)
    mode = edge if edge != "auto" else ("baked" if studs >= from_auto - 1e-9 else "twin")
    if mode == "baked" and not fits:
        raise ValueError(f"edge 'baked' at Size {studs}: the rim would need {GAME_EDGE_PX / d['gameplay']:.3f} of the frame "
                         f"for 2 px at gameplay, over this role's cap {cap} (T2); from Size {from_game:.2f} it is baked, "
                         "below that a twin carries the edge (edge='auto')")
    if mode == "twin" and studs >= from_auto - 1e-9 and role in ERODES:
        raise ValueError(f"edge 'twin' on a {role} sheet at Size {studs}: from Size {from_auto:.2f} the ink band is baked "
                         "(one file, one emitter). A Size-scaled twin moves every off-centre piece outward by (ratio - 1) "
                         "x its distance, so eroding pieces get a separate dark ghost (judge round 1)")
    meta = {"mode": mode, "studs": studs, "drawn_px": {k: round(v, 1) for k, v in d.items()}, "cap": cap,
            "baked_from": round(from_auto, 3), "phone_from": round(from_phone, 3)}
    if mode == "baked" and studs < from_auto - 1e-9:
        meta["late_frames"] = (f"edge 'baked' under Size {from_auto:.2f}: the band is under {margin:g} x its 2-px minimum, "
                               "so the thin late crescents cannot hold it and draw rimless (R1 0 there); edge 'auto' "
                               "gives a twin at this Size")
    rim = rim_min = 0.0
    if mode == "baked":
        rim = min(cap, need)
        rim_min = min(rim, max(RIM_FLOOR, GAME_EDGE_PX / d["gameplay"])) if role in ERODES else rim
        rpx = {k: round(rim * v, 2) for k, v in d.items()}
        meta.update(rim=round(rim, 4), rim_px=rpx, rim_min=round(rim_min, 4),
                    rim_min_px={k: round(rim_min * v, 2) for k, v in d.items()}, rim_keep=RIM_KEEP, rim_ratio=RIM_RATIO,
                    rule=("PLAYBOOK 0.6 and R3: an ink band inside every piece's own silhouette, constant along the piece: "
                          f"2 px on phone_small at this Size (capped at {cap} of the frame, T2) on big pieces, down to "
                          f"2 px at gameplay on small ones (never under: no sub-threshold band) and at most 1/{RIM_RATIO:g} "
                          f"of the piece's inscribed radius; pieces thinner than {RIM_KEEP} x that carry none; "
                          f"along a piece never over {RIM_LOCAL[0]:g} of the local half-thickness (PX.ink)"))
        if rpx["phone_small"] < PHONE_EDGE_PX - 1e-6:
            meta["phone"] = (f"the band is {rpx['phone_small']} px on phone_small (the cap {cap} keeps T2): for phone-first "
                             f"moments draw it at Size >= {from_phone:.2f}, or add meta['dark_edge']['phone_twin']")
            meta["phone_twin"] = dict(_twin(role, studs, ratio), note="optional, phone-first moments only")
    else:
        t = _twin(role, studs, ratio)
        if role in ERODES:
            t["drift_px"] = {k: round((ratio - 1) * 0.6 * v / 2, 2) for k, v in d.items()}
            t["drift_note"] = ("a piece 0.6 of the half-frame off-centre shifts outward by drift_px at this Size (the twin "
                               "misregisters there); from Size %.2f the band is baked instead" % from_auto)
        meta["twin"] = t
        meta["rule"] = (f"PLAYBOOK 0.6 and 2.15: below Size {from_auto:.2f} the capped rim is under {margin:g} x 2 px at "
                        "gameplay, so the texture has no rim and a twin carries the edge")
    return {"mode": mode, "rim": rim, "rim_min": rim_min, "meta": meta}


def _ink_cap(sd_fn, cap, ink_max=None, n=128, canvas=False):
    """The thickest baked band (share of the frame width, <= cap) that keeps the ink under ink_max of this shape's
    peak silhouette (T2: the body must stay the dominant band, bandTop >= 0.60 with the shade and highlight).
    sd_fn(X, Y) -> the peak SDF in units. A chunky cloud holds a thicker band than a lacy one [Choice, measured:
    ink 0.30 of the core gives bandTop 0.62-0.64 on every archetype at 256 px frames]."""
    ink_max = INK_MAX if ink_max is None else ink_max
    c = px.Canvas(n)
    lo = c.lo(sd_fn(c) if canvas else sd_fn(c.X, c.Y))
    m = lo <= 0
    tot = max(int(m.sum()), 1)
    share = (lambda r: float((m & (lo > -2.0 * r)).sum()) / tot)
    if share(cap) <= ink_max:
        return cap
    return round(_bisect(share, ink_max, 0.0, cap), 4)


def _finish(tn, pal, tier, **meta):
    tex = tn.grey({"rim": GREY_RIM}) if pal is None else tn.color(pal)
    tex.meta.update(meta)
    tex.meta.update(_rim_note(tier))
    return tex


def _mix(c, weights, alpha, colours, grey, **meta):
    """A Tex from role weights (premultiplied, output size) and a colour (hex) or grey value per role."""
    a = np.maximum(alpha, 1e-6)
    acc = None
    for k, w in weights.items():
        v = colours[k]
        term = w * float(v) if grey else w[..., None] * px.hex_rgb(v)
        acc = term if acc is None else acc + term
    out = acc / (a if grey else a[..., None])
    vis = alpha > 1e-6
    out = np.where(vis if grey else vis[..., None], out, 1.0)
    return px.Tex(np.clip(out, 0, 1).astype(np.float32), np.clip(alpha, 0, 1).astype(np.float32), dict(meta))


def _bisect(fn, target, lo, hi, iters=14):
    """k with fn(k) ~= target for a monotonic increasing fn."""
    for _ in range(iters):
        mid = 0.5 * (lo + hi)
        if fn(mid) < target:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def _rimmed(c, sd, rim, keep=RIM_KEEP, rim_min=None):
    """(inner SDF, share of the area rimmed, thinnest band used): the ink band of every piece, constant along the
    piece: RIM_RATIO x less than its inscribed radius, between rim_min (2 px at gameplay: never a sub-threshold
    band, lead round 3) and rim; a piece whose inscribed radius is under keep x rim_min carries none (body only).
    Along the piece the band is then held to RIM_LOCAL x the local half-thickness (_thin_band): it thins on a neck,
    a horn or a thin ring and never fills them (g2r2, PX.ink: late crescents and rings were 56-75 % ink).
    rim, rim_min: shares of the frame width."""
    rim_u = 2.0 * rim
    min_u = 2.0 * (rim if rim_min is None else min(rim_min, rim))
    min_u = min(rim_u, max(min_u, c.px(BAND_MIN_TEX)))     # a band under 4 texture px mips into a dark fringe (T5)
    m = c.lo(sd) <= 0
    if rim_u <= 0 or not m.any():
        return sd, 0.0, 0.0
    lab, n = ndimage.label(m)
    depth = ndimage.distance_transform_edt(m) / c.unit_px
    rmax = np.asarray(ndimage.maximum(depth, lab, np.arange(1, n + 1)))
    band = np.zeros(n + 1, np.float32)
    band[1:] = np.where(rmax >= keep * min_u, np.clip(rmax / RIM_RATIO, min_u, rim_u), 0.0)
    area = np.asarray(ndimage.sum(m, lab, np.arange(1, n + 1)))
    share = float(area[band[1:] > 0].sum() / max(area.sum(), 1))
    used = float(band[1:][band[1:] > 0].min()) / 2 if (band[1:] > 0).any() else 0.0
    if np.all(band[1:] == rim_u):
        return _thin_band(c, sd, (sd + rim_u).astype(np.float32), m, lab, n, area), 1.0, rim
    iy, ix = ndimage.distance_transform_edt(lab == 0, return_distances=False, return_indices=True)
    wl = band[lab[iy, ix]]
    wh = np.kron(wl, np.ones((c.ss, c.ss), np.float32))[:sd.shape[0], :sd.shape[1]]
    return _thin_band(c, sd, (sd + wh).astype(np.float32), m, lab, n, area), share, used


def _thin_band(c, sd, inner, m, lab, n, area):
    """`inner` (the body's SDF inside its constant band) with the band thinned on the pieces it would fill: a piece
    whose band holds over RIM_SHARE_MAX of it (measured) takes the band held to RIM_LOCAL[0] x the local
    half-thickness (core.cap_line), and RIM_LOCAL[1] if that is still over. Where the held band would be under
    BAND_LIFT_TEX texture px it stops (the line lifts off a thin neck): a thinner band mips into a dark fringe (lead
    round 3; vfxcheck T5 fringe). Pieces under the cap keep their constant band (the peak frame is unchanged)."""
    idx = np.arange(1, n + 1)

    def over(x):
        held = np.asarray(ndimage.sum(m & (c.lo(x) > 0), lab, idx)) / np.maximum(area, 1)
        return np.concatenate([[False], held > RIM_SHARE_MAX])

    ov = over(inner)
    if not ov.any():
        return inner
    iy, ix = ndimage.distance_transform_edt(lab == 0, return_distances=False, return_indices=True)
    near = lab[iy, ix]
    out = inner
    for k in RIM_LOCAL:
        w = px.cap_line(c, sd, inner, k) - sd
        cand = (sd + np.where(w >= c.px(BAND_LIFT_TEX), w, 0.0)).astype(np.float32)
        pick = np.kron(ov[near], np.ones((c.ss, c.ss), bool))[:sd.shape[0], :sd.shape[1]]
        out = np.where(pick, cand, out).astype(np.float32)
        ov = over(out)
        if not ov.any():
            break
    return out


def _toon(c, sd, rim, *, shade=SHADE, shade_k=None, body_min=BODY_MIN, keep=RIM_KEEP, rim_min=None, **kw):
    """core.toon with the round-3 ink band (_rimmed): constant along each piece, between rim_min and rim, none on
    pieces too thin to hold it. Shade gives way first so the body keeps body_min (T2)."""
    if rim <= 0:
        return px.toon(c, sd, rim=0.0, shade=shade, shade_k=shade_k, body_min=body_min, **kw)
    inner, rimmed, used = _rimmed(c, sd, rim, keep, rim_min)
    n_sil = max(int((c.lo(sd) <= 0).sum()), 1)
    inner_share = float((c.lo(inner) <= 0).sum()) / n_sil
    note = {}
    if shade_k is None and shade > 0:
        room = max(0.0, 1 - body_min / max(inner_share, 1e-6) - kw.get("highlight", 0.0))
        if shade > room:
            note["reduced"] = f"shade {shade}->{room:.3f} so the body keeps {body_min} of the core (T2)"
            shade = room
    tn = px.toon(c, inner, rim=0.0, shade=shade, shade_k=shade_k, body_min=0.0, **kw)
    a = np.clip(c.down(c.cov(sd)), 0, 1)
    w = dict(tn.weights)
    w["rim"] = np.clip(a - tn.alpha, 0, 1)
    meta = dict(tn.meta)
    meta.update(note, rim=rim, rimmed=round(rimmed, 3), rim_used=round(used, 4))
    return px.Toon(w, a, meta)


def _add_dots(c, tn, sd, spots, share, inset, scale=None):
    """Round gloss dots (the sugar bead's pearl gloss) carved out of the body band. spots: [(x, y, r)] in
    units, clipped to `inset` inside the silhouette. Returns (Toon with a highlight role, scale used)."""
    if not spots or share <= 0:
        return tn, scale
    Xl, Yl = c.lo(c.X), c.lo(c.Y)
    lo_in = c.lo(sd) + inset
    n = max(int((c.lo(sd) <= 0).sum()), 1)

    def dots(k, X, Y):
        d = None
        for (x, y, r) in spots:
            e = np.hypot(X - x, Y - y) - r * k
            d = e if d is None else np.minimum(d, e)
        return d

    if scale is None:
        scale = _bisect(lambda k: float(((dots(k, Xl, Yl) <= 0) & (lo_in <= 0)).sum()) / n, share, 0.0, 3.0)
    cov = c.down(c.cov(np.maximum(dots(scale, c.X, c.Y), sd + inset)))
    w = dict(tn.weights)
    hl = np.minimum(cov * tn.alpha, w["body"])
    w["highlight"] = hl
    w["body"] = w["body"] - hl
    return px.Toon(w, tn.alpha, dict(tn.meta)), scale


def _add_moons(c, tn, sd, lobes, share, inset, scale=None):
    """One moon highlight per big lobe, hugging its lit side (the toon-cloud read: every lobe is its own volume,
    Smoke-01#1 [S]). A moon is the lobe's inset disc minus the same disc pushed away from the light; clipped
    `inset` inside the silhouette, so an eroded or thin piece simply loses it. Returns (Toon, scale used)."""
    if not lobes or share <= 0:
        return tn, scale
    L = np.asarray(px.LIGHT) / np.linalg.norm(px.LIGHT)
    lo_in = c.lo(sd) + inset
    n = max(int((c.lo(sd) <= 0).sum()), 1)

    def moons(k, X, Y):
        d = None
        for lb in lobes:
            m = _one_moon(lb, k, X, Y, L)
            d = m if d is None else np.minimum(d, m)
        return d

    Xl, Yl = c.lo(c.X), c.lo(c.Y)
    if scale is None:
        scale = _bisect(lambda k: float(((moons(k, Xl, Yl) <= 0) & (lo_in <= 0)).sum()) / n, share, 0.0, 1.2)
    else:                                              # an eaten lobe loses its moon (no white stripe on a crescent)
        keep = []
        for lb in lobes:
            one = _one_moon(lb, scale, Xl, Yl, L)
            tot = int((one <= 0).sum())
            if tot and ((one <= 0) & (lo_in <= 0)).sum() >= MOON_KEEP * tot:
                keep.append(lb)
        lobes = keep
        if not lobes:
            return tn, scale
    cov = c.down(c.cov(np.maximum(moons(scale, c.X, c.Y), sd + inset)))
    w = dict(tn.weights)
    hl = np.minimum(cov * tn.alpha, w["body"])
    w["highlight"] = hl
    w["body"] = w["body"] - hl
    return px.Toon(w, tn.alpha, dict(tn.meta)), scale


def _one_moon(lb, k, X, Y, L):
    x, y, r = lb
    ri, cx, cy = 0.74 * r, x + 0.14 * r * L[0], y + 0.14 * r * L[1]
    return np.maximum(np.hypot(X - cx, Y - cy) - ri, -(np.hypot(X - cx + k * r * L[0], Y - cy + k * r * L[1]) - ri))


def _settings(layout, mode, g, *, life=None, fps=None, rule=""):
    """The emitter settings a sheet is drawn for, and the measure call they imply (judge round 1: two sidecars
    shipped a Lifetime or FlipbookFramerate their own lint had not run at)."""
    n = g * g
    if mode == "Loop":
        lo, hi = fps
        s = {"FlipbookMode": "Loop", "FlipbookFramerate": [lo, hi]}
        life = [round(n / hi, 3), round(n / lo, 3)]
    else:
        s = {"FlipbookMode": "OneShot", "Lifetime": list(life)}
    s["rule"] = rule
    return s, list(life)


GREY_RIM_NOTE = ("a grey sheet's rim is grey %.2f: Color tints it to Color x %.2f, a near-black of the tint's hue (#0D0609 "
                 "under #FF7AB6), never ink #0B0820 (judge round 2 minor 10: a scalar tint cannot make ink). For an ink rim "
                 "bake the colour instead (tier='#RRGGBB': that body, an ink rim); tint with a saturated candy colour (a "
                 "pale tint such as #FFE3F1 turns the shade band to mud)" % (GREY_RIM, GREY_RIM))


def _sheet(frames, grid, lint, pal=None, *, settings=None, life=None, tier=None, **meta):
    meta.update(_rim_note(tier))
    if pal is None and str(meta.get("dark_edge", {}).get("mode", "")).startswith("baked"):
        meta["grey_rim"] = GREY_RIM_NOTE
    tex = px.sheet(frames, grid, mode=meta.pop("mode", "OneShot"), lint=lint, **meta)
    if settings is not None:
        tex.meta["settings"] = settings
    tex.meta["measure"] = {"kind": lint, "grid": grid, "life": life,
                           "why": "the Lifetime / FlipbookFramerate in settings (T6 at the shipped settings)"}
    return tex


def _win_min(d, X, Y, box, fn):
    """d = min(d, fn(Xw, Yw)) evaluated only inside box (x0, x1, y0, y1 in units) of the grid X, Y (a meshgrid:
    x rises along columns, y falls along rows). Outside the box fn is assumed >= d's relevant range."""
    xs, ys = X[0], Y[:, 0]
    c0, c1 = int(np.searchsorted(xs, box[0])), int(np.searchsorted(xs, box[1]))
    r0, r1 = int(np.searchsorted(-ys, -box[3])), int(np.searchsorted(-ys, -box[2]))
    if c1 > c0 and r1 > r0:
        d[r0:r1, c0:c1] = np.minimum(d[r0:r1, c0:c1], fn(X[r0:r1, c0:c1], Y[r0:r1, c0:c1]))
    return d


def _clean(c, sd, min_depth, min_area, hole_min=0.0):
    """core.clean, but a filled pinhole gets a true SDF (core.clean sets it to -1 px, so the ink band filled the
    whole hole: a solid ink disc in the cloud). Holes narrower than hole_min close before inking."""
    sd = px.clean(c, sd, min_depth, min_area)
    if hole_min <= 0:
        return sd
    m = c.lo(sd) <= 0
    holes = ndimage.binary_fill_holes(m) & ~m
    if not holes.any():
        return sd
    hl, hn = ndimage.label(holes)
    hd = ndimage.distance_transform_edt(holes) / c.unit_px
    small = np.zeros(hn + 1, bool)
    small[1:] = np.asarray(ndimage.maximum(hd, hl, np.arange(1, hn + 1))) < hole_min
    if not small.any():
        return sd
    ss = np.ones((c.ss, c.ss), bool)
    fill = np.kron(ndimage.binary_dilation(small[hl], iterations=1), ss)
    core = np.kron(small[hl], ss)                  # the hole's own pixels, however deep (a hole wider than 4 px kept
    return c.mask_sd((sd <= 0) | (fill & (sd < c.px(2))) | core)   # its middle open: floss_loop's ring holes)


def _clean_limits(rim, cell):
    """(min depth, min area, min hole radius) in units for core.clean: a piece must be >= 1.5 output px deep and
    >= 3 x 3 output px in area; a hole narrower than 1.5 x the ink band (its inscribed radius) fills before inking
    (judge round 2 minor 6: ink-filled pinholes), and never under 3 px."""
    u = 1.0 / (cell / 2)
    return 1.5 * u, (3.0 * u) ** 2, max(1.5 * 2 * rim, 3.0 * u)


# ------------------------------------------------------------------------------------------
# 1. Sugar dot: the hard disc (kit #1)
# ------------------------------------------------------------------------------------------
@generator("sugar_dot", lint="crisp", roles=("#1 sugar dot", "core", "speck", "mote", "hole"))
def sugar_dot(seed: int = 1, size: int = 256, style: str = "bead", tier: str = "grey", studs: float = 0.4,
              edge: str = "auto"):
    """Hard disc filling 86 % of the frame (2.1 [S]: Charge-01 'Core1'; the same disc tinted ink is a hole).
    styles: flat (one value: speck, mote, or a hole tinted ink or grape: the dark body is its own edge, no twin),
    bead (body + lower-right cast shade + one gloss dot: a sugar pearl for cores and motes). The dark edge follows
    studs: a baked ink band 2 px on phone_small (capped at 0.07 of the frame: phone-true from Size 1.25; 2 px at
    gameplay from Size 0.64), else a
    1.3x twin (1.35x below Size 0.5, the L3 maximum) at opacity 0.5-0.8. This disc, style flat, is also the dark
    backing disc of the lolli_orb."""
    size = _single(size)
    if style not in ("flat", "bead"):
        raise ValueError("style must be flat or bead")
    c = px.Canvas(size)
    ep = _edge(studs, "dot", edge)
    if ep["mode"] == "twin" and studs < 0.5:
        ep["meta"]["twin"] = _twin("dot", studs, ratio=1.35)
        ep["meta"]["twin"].update(peakOpacity=[0.75, 0.8], peakTransparency=[0.2, 0.25], viewOpacity=0.8,
                                  opacity_rule="below Size 0.5 the dot is <= 11 px on phone_small and its twin ring "
                                               "1.5-2 px: sizedtwin R1 outline 0.00 at opacity 0.5, 0.62 at 0.8 "
                                               "(L3's top end: Transparency 0.2-0.25)")
    if ep["mode"] == "twin":
        ep["meta"]["twin"]["hole"] = "tinted ink or grape as a hole, the disc is its own dark body: no twin"
    rim = ep["rim"]
    rng = np.random.default_rng(seed)
    sd = px.circle(c.X, c.Y, DOT_R)
    if style == "flat":
        tn = _toon(c, sd, rim, shade=0.0, highlight=0.0)
    else:
        tn = _toon(c, sd, rim, shade=0.18, highlight=0.0)
        L = np.asarray(px.LIGHT) / np.linalg.norm(px.LIGHT)
        j = rng.uniform(-0.04, 0.04, 2)
        spot = [(L[0] * 0.46 + j[0], L[1] * 0.46 + j[1], 0.16)]
        tn, _ = _add_dots(c, tn, sd, spot, GLOSS_HL, inset=max(2 * rim + c.px(2), c.px(3)))
    tex = _finish(tn, _palette(tier), tier, kind="sprite", dark_edge=ep["meta"], role="sugar_dot", style=style,
                  drawn_px={"gameplay": round(2 * studs * px.GAMEPLAY_PPS, 1), "phone_small": round(2 * studs * px.PHONE_PPS, 1)})
    tex.meta["measure"] = {"kind": "crisp", "grid": 1, "life": None}
    return tex


# ------------------------------------------------------------------------------------------
# 2. Halo: the glow as its own layer (kit #2), never the focal shape
# ------------------------------------------------------------------------------------------
def _lighten(hexcol, t):
    """Mix toward cream by t, then keep one channel <= 230 so it never counts as near-white (2.0)."""
    v = px.hex_rgb(hexcol) * (1 - t) + px.hex_rgb(px.CREAM) * t
    if v.min() * 255 > 230:
        v = v * (230 / 255) / v.min()
    return px.rgb_hex(np.clip(v, 0, 1))


def _deepen(hexcol, t):
    """Toward the hue's deeper, more saturated shade (value down, chroma kept)."""
    v = px.hex_rgb(hexcol)
    m = v.max()
    sat = (v - v.min()) / max(m - v.min(), 1e-6)
    deep = v * (1 - 0.35 * t) - (1 - sat) * 0.12 * t
    return px.rgb_hex(np.clip(deep, 0, 1))


def _saturate(hexcol, k):
    """The same hue with its chroma pushed by k (HSV S x k, capped at 1; V kept)."""
    import colorsys
    r, g, b = px.hex_rgb(hexcol)
    h, s, v = colorsys.rgb_to_hsv(float(r), float(g), float(b))
    return px.rgb_hex(np.array(colorsys.hsv_to_rgb(h, min(1.0, s * k), v)))


def _hue(hexcol):
    import colorsys
    r, g, b = px.hex_rgb(hexcol)
    return colorsys.rgb_to_hsv(float(r), float(g), float(b))[0] * 360.0


def _dim_safe(hexcol, alpha):
    """(hex, saturation, hue turn): the step colour whose normal composite over CANDY_DIM at `alpha` keeps HSV
    saturation >= DIM_SAT, changed as little as it takes: the tier colour's chroma pushed first (value kept, so a
    pink stays light enough to lift off the dim), then its hue turned by <= DIM_TURN degrees (an orange tail over
    the violet dim greys out; turned toward red it stays a candy coral). The best candidate if none clears it."""
    import colorsys
    d = px.hex_rgb(CANDY_DIM)
    r, g, b = px.hex_rgb(hexcol)
    h, s0, v = colorsys.rgb_to_hsv(float(r), float(g), float(b))
    best = None
    for dh in sorted(np.arange(-DIM_TURN, DIM_TURN + 0.1, 2.5), key=abs):
        for s in np.linspace(s0, 1.0, 9):
            c = np.array(colorsys.hsv_to_rgb((h + dh / 360.0) % 1.0, float(s), v))
            m = alpha * c + (1 - alpha) * d
            sat = float((m.max() - m.min()) / max(m.max(), 1e-6))
            if best is None or sat > best[1] + 1e-9:
                best = (c, sat, float(dh))
            if sat >= DIM_SAT:
                return px.rgb_hex(c), round(sat, 3), float(dh)
    return px.rgb_hex(best[0]), round(best[1], 3), best[2]


def _wobble_radius(rng, th, n_bumps, amp, lo_k=2, hi_k=6):
    """An irregular, lopsided outline radius (1 = round) over angle th: low-order waves plus scallops of several
    widths and heights (judge round 1: a 9-scallop rosette read as a stamped badge, rotational self-IoU 0.998)."""
    rho = np.ones_like(th)
    for k in range(lo_k, hi_k + 1):
        rho = rho + amp * rng.uniform(0.25, 1.0) / k * np.cos(k * th + rng.uniform(0, 2 * math.pi))
    for _ in range(n_bumps):
        c0 = rng.uniform(0, 2 * math.pi)
        w = rng.uniform(0.18, 0.55)
        h = amp * rng.uniform(0.35, 1.1)
        dth = np.angle(np.exp(1j * (th - c0)))
        rho = rho + h * np.clip(np.cos(np.clip(dth / w, -1, 1) * math.pi / 2), 0, 1) ** 1.5
    return rho


@generator("halo", lint="soft", roles=("#2 soft halo", "halo", "back glow"))
def halo(seed: int = 1, size: int = 512, style: str = "cel", tier: str = "legendary", peak: float = 0.95):
    """A colour-baked glow for behind the reveal icon (2.1, 2.15 #2; lint kind soft), on 2.1's radius: alpha is
    under 0.5 by ~0.30 of the half-frame and a faint tail runs to ~0.65-0.7. Every outline is lopsided: low-order
    waves plus scallops of several sizes, weighted to one side (a toon glow is drawn, not stamped). Colours stay
    saturated so the steps keep their hue over CandyDim #513C72 (judge round 2 minor 7: the cream-mixed steps of
    round 2 turned tan and mud there): the hot centre is a light tier tint, the steps are the tier colour with its
    chroma pushed, never cream or grey. meta['settings'] ships LightEmission 0.5-0.7 (6.5).
    styles: cel (a toon glow in three flat alpha steps with 2 px edges: 0.24 / 0.52 / 1.0 x peak at radii
    0.64 / 0.44 / 0.27), bloom (the soft support glow: a hard hot step inside a lopsided soft falloff, alpha 0.5 by
    ~0.30, a faint tail to ~0.7; never a round Gaussian: the v1 halo's radial falloff was rejected as blurry).
    peak: the centre alpha. Alpha is 0 from 90 % of the half-frame (margin, border ring)."""
    size = _single(size)
    if style not in ("cel", "bloom"):
        raise ValueError("style must be cel or bloom (the round radial halo was rejected: it is the v1 halo again)")
    if not 0.1 <= peak <= 1.0:
        raise ValueError("peak must be 0.1-1.0")
    pal = _palette(tier)
    rng = np.random.default_rng(seed)
    c = px.Canvas(size)
    wx, wy = rng.uniform(-1, 1, 2)
    wn = math.hypot(wx, wy) or 1.0
    off = (0.05 * wx / wn, 0.05 * wy / wn + 0.02)                    # the off-centre weight
    X, Y = c.X - off[0], c.Y - off[1]
    r = np.hypot(X, Y)
    th = np.arctan2(Y, X)
    rr = np.hypot(c.X, c.Y)
    win = np.clip((HALO_END - rr) / 0.06, 0, 1)
    win = win * win * (3 - 2 * win)
    if style == "cel":
        a = np.zeros_like(r)
        tone = np.zeros_like(r)
        for k, (rad, share) in enumerate(HALO_CEL_STEPS):
            rho = _wobble_radius(rng, th, 4 + k, 0.12 + 0.04 * (2 - k))
            rho = rho / rho.max() * (1.0 + 0.12 * (2 - k))            # the widest bump reaches rad x 1.0-1.24
            edge = r - rad * rho / (1.0 + 0.12 * (2 - k))
            cov = c.cov(edge, 2.0)
            a = a * (1 - cov) + cov * peak * share
            tone = tone * (1 - cov) + cov * (k / 2.0)
        a = a * win
    else:
        hr, half, halving = HALO_BLOOM
        rho = _wobble_radius(rng, th, 5, 0.14)
        rho = rho / rho.max()
        u = r / np.maximum(rho, 1e-3)
        hrho = _wobble_radius(rng, th, 3, 0.10)
        hot = c.cov(r - hr * hrho / hrho.max(), 2.0)
        soft = np.minimum(0.8, 0.5 * np.exp2(-(u - half) / halving))      # 0.5 at `half`, halving every 0.13
        soft = soft * np.clip((0.76 - u) / 0.08, 0, 1)                    # the tail ends by ~0.7
        a = peak * np.maximum(soft, hot) * win
        tone = np.clip((0.8 * soft - 0.1) / 0.6, 0, 1) * (1 - hot) + hot
    if pal is None:
        value = 0.80 + 0.18 * tone
        cols = None
    else:
        a_mid, a_out = (peak * HALO_CEL_STEPS[1][1], peak * HALO_CEL_STEPS[0][1]) if style == "cel" else (0.5 * peak, 0.3 * peak)
        mid, s_mid, t_mid = _dim_safe(pal["body"], a_mid)
        out, s_out, t_out = _dim_safe(pal["body"], a_out)
        cols = {"centre": _lighten(pal["body"], 0.45), "mid": mid, "outer": out}   # full chroma: never cream or grey
        dim = {"backdrop": CANDY_DIM, "stepSat": {"mid": s_mid, "outer": s_out}, "hueTurn": {"mid": t_mid, "outer": t_out},
               "rule": f"judge round 2 minor 7: every step composited over CandyDim keeps saturation >= {DIM_SAT}"}
        c_out, c_mid, c_in = (px.hex_rgb(cols[k]) for k in ("outer", "mid", "centre"))
        tt = tone[..., None]
        value = np.where(tt < 0.5, c_out * (1 - 2 * tt) + c_mid * (2 * tt), c_mid * (2 - 2 * tt) + c_in * (2 * tt - 1))
    tex = c.finish(value, a, kind="glow", lint="soft", role="halo", style=style, tint=pal is None,
                   dark_edge={"mode": "none", "rule": "2.15 #2: a halo carries no dark edge (kind soft); it sits behind "
                                                       "a crisp core (the sugar dot) and is never the focal shape"})
    if cols:
        tex.meta["palette"] = cols
        tex.meta["candy_dim"] = dim
    tex.meta["settings"] = dict(HALO_SETTINGS)
    tex.meta["measure"] = {"kind": "soft", "grid": 1, "life": None}
    return tex


# ------------------------------------------------------------------------------------------
# Lobed clouds (puffs): the seed picks an archetype, then its lobes [S]
# ------------------------------------------------------------------------------------------
SHAPES = ("cumulus", "tadpole", "heap", "trefoil", "peanut", "bean")
DOMINANT = (1.0, 1.15)           # the seed's dominant lobe x its archetype size
KNEAD_PULL = 1.0                 # lobes pulled toward the middle (1 = as the archetype draws them)
STRETCH = (1.05, 1.40)           # the layout stretched flat or tall on a seeded axis (judge round 2 major 4)


def _cloud_lobes(rng, shape, n):
    """(core, lobes) of one archetype, before normalising: the silhouette families that spread ours-vs-ours peak IoU
    (judge round 2 major 4: six peaks matched at 0.82-0.87; library pairs 0.48-0.80, median 0.56). Round 3: the
    archetypes pulled further apart while the lobes still overlap (a cloud, not a bubble chain): 12 seeds, different
    archetypes median 0.72 (round 2 recipe: 0.77), same archetype 0.84. cumulus: a long flat cloud (aspect ~1.8),
    tall lobes on top; tadpole: a big head and a long curling tail; heap: one giant lobe with small puffs clinging to
    one side; trefoil: three big lobes, one cusp left open; peanut: two humps and a waist; bean: a C-shaped kidney
    round a deep bay."""
    base = rng.uniform(0, 2 * math.pi)
    L = []
    if shape == "cumulus":                                  # wider and flatter than r2 (aspect ~1.8), lobes overlapping
        n = n or int(rng.integers(6, 8))
        w = rng.uniform(0.70, 0.78)
        xs = np.linspace(-1, 1, n) * w + rng.uniform(-0.03, 0.03, n)
        big = int(rng.integers(1, n - 1))
        for i, x in enumerate(xs):
            top = 1 - (abs(x) / (w + 0.05)) ** 1.5
            r = (0.16 + 0.12 * top + rng.uniform(-0.02, 0.02)) * (rng.uniform(1.2, 1.4) if i == big else 1)
            L.append((x, -0.04 + 0.12 * top + rng.uniform(-0.02, 0.02), r))
        L += [(-w * 0.62, -0.11, 0.16), (w * 0.62, -0.11, 0.16), (-w * 0.2, -0.12, 0.18), (w * 0.2, -0.12, 0.18)]
        core = (0.0, -0.07, 0.19)
    elif shape == "tadpole":                                # a big head and a longer tail, lobes still overlapping
        n = n or int(rng.integers(5, 7))
        a = base
        turn = rng.uniform(0.25, 0.45) * rng.choice((-1, 1))
        x, y, r = 0.0, 0.0, rng.uniform(0.37, 0.41)
        for _ in range(n):
            L.append((x, y, r))
            a += turn
            nr = r * rng.uniform(0.68, 0.74)
            step = (r + nr) * 0.60
            x, y, r = x + step * math.cos(a), y + step * math.sin(a), nr
        h = L[0]
        for k in range(2):
            aa = base + math.pi + (k - 0.5) * 1.6 + rng.uniform(-0.3, 0.3)
            L.append((h[0] + 0.85 * h[2] * math.cos(aa), h[1] + 0.85 * h[2] * math.sin(aa), h[2] * rng.uniform(0.38, 0.48)))
        core = (h[0], h[1], h[2] * 0.7)
    elif shape == "heap":
        n = n or int(rng.integers(5, 8))
        R0 = rng.uniform(0.40, 0.44)
        L.append((0.0, 0.0, R0))
        span = rng.uniform(0.9, 1.25) * math.pi
        for i in range(n - 1):
            a = base + (i / max(n - 2, 1) - 0.5) * span + rng.uniform(-0.08, 0.08)
            rr = rng.uniform(0.16, 0.25)
            L.append(((R0 - 0.05 * rr) * math.cos(a), (R0 - 0.05 * rr) * math.sin(a), rr))
        core = (0.0, 0.0, R0 * 0.8)
    elif shape == "trefoil":
        n = 3 if not n else min(max(n, 3), 4)
        for i in range(n):
            a = base + 2 * math.pi * i / n + rng.uniform(-0.25, 0.25)
            d = rng.uniform(0.31, 0.35)
            L.append((d * math.cos(a), d * math.sin(a), rng.uniform(0.29, 0.35)))
            if i < n - 1:                                      # cusp puffs in all but one cusp: one deep notch
                b = a + math.pi / n + rng.uniform(-0.2, 0.2)
                L.append((0.40 * math.cos(b), 0.40 * math.sin(b), rng.uniform(0.14, 0.19)))
        core = (0.0, 0.0, 0.25)
    elif shape == "peanut":
        d = rng.uniform(0.34, 0.37)
        r1, r2 = rng.uniform(0.34, 0.38), rng.uniform(0.26, 0.30)
        L = [(-d, 0.0, r1), (d, 0.0, r2)]
        for sgn in (-1, 1):
            L.append((rng.uniform(-0.08, 0.08), sgn * rng.uniform(0.13, 0.17), rng.uniform(0.18, 0.22)))
        for _ in range(max(1, min((n or 5) - 4, 2))):
            a = rng.uniform(0, 2 * math.pi)
            L.append((-d + 0.9 * r1 * math.cos(a), 0.9 * r1 * math.sin(a), rng.uniform(0.12, 0.16)))
        core = (0.0, 0.0, 0.2)
    else:                                                    # bean: a kidney with a deeper bay than r2
        n = n or int(rng.integers(6, 8))
        span = math.radians(rng.uniform(200, 230))
        for i in range(n):
            a = base + (i / (n - 1) - 0.5) * span
            L.append((0.38 * math.cos(a), 0.38 * math.sin(a), 0.20 + 0.09 * math.sin(math.pi * i / (n - 1)) + rng.uniform(-0.02, 0.03)))
        core = (0.24 * math.cos(base), 0.24 * math.sin(base), 0.19)
    return _knead(rng, core, L, shape)


def _knead(rng, core, L, shape):
    """The seed's own proportions on top of the archetype (judge round 2 major 4: two seeds of one recipe matched at
    IoU 0.85-0.92): one dominant lobe re-sized x 1.2-1.6, the lobes pulled toward the middle so neighbours overlap
    (a cloud, not a bubble cluster: board round 3) and the layout stretched flat or tall (x 0.78-1.28 on one axis)."""
    cx = float(np.mean([p[0] for p in L]))
    cy = float(np.mean([p[1] for p in L]))
    big = int(np.argmax([p[2] for p in L]))
    ratio = rng.uniform(*DOMINANT)
    pull = KNEAD_PULL
    ang = rng.uniform(0, math.pi)
    st = rng.uniform(*STRETCH) * (1.0 if rng.random() < 0.5 else -1.0)
    st = st if st > 0 else 1.0 / -st
    ca, sa = math.cos(ang), math.sin(ang)

    def move(x, y):
        x, y = cx + (x - cx) * pull, cy + (y - cy) * pull
        u, v = (x - cx) * ca + (y - cy) * sa, -(x - cx) * sa + (y - cy) * ca
        u *= st
        return cx + u * ca - v * sa, cy + u * sa + v * ca

    out = []
    for i, (x, y, r) in enumerate(L):
        mx, my = move(x, y)
        out.append((mx, my, r * (ratio if i == big else 1.0)))
    mx, my = move(core[0], core[1])
    return (mx, my, core[2]), out




class _Cloud:
    """A seeded cloud: the seed picks one of SHAPES (or `shape` names it), then its lobes; normalised so its
    furthest point sits at `radius`. stream separates the pop's and the decay's drawings of one seed (judge round
    2: the decay tease was the pop sheet's tail)."""

    def __init__(self, seed, n=0, radius=PEAK_R, shape="auto", stream=0):
        rng = np.random.default_rng([int(seed), 17 + int(stream)])
        pick = SHAPES[int(rng.integers(0, len(SHAPES)))]
        self.shape = pick if shape in (None, "", "auto") else shape
        if self.shape not in SHAPES:
            raise ValueError(f"shape {shape!r}: use auto or one of {', '.join(SHAPES)}")
        if n and not 3 <= n <= 7:
            raise ValueError("lobes must be 0 (the archetype picks) or 3-7 (2.4: 3-6 round lobes; 7 for big billows)")
        core, L = _cloud_lobes(rng, self.shape, n)
        xs = [p[0] - p[2] for p in L] + [p[0] + p[2] for p in L]
        ys = [p[1] - p[2] for p in L] + [p[1] + p[2] for p in L]
        cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        ext = max(math.hypot(p[0] - cx, p[1] - cy) + p[2] for p in L)
        k = radius / ext
        self.core = ((core[0] - cx) * k, (core[1] - cy) * k, core[2] * k)
        self.lobes = [((x - cx) * k, (y - cy) * k, r * k) for (x, y, r) in L]
        m = len(self.lobes)
        self.delay = rng.uniform(0.0, 0.35, m)               # lobes do not grow in lockstep
        rs = np.array([p[2] for p in self.lobes])
        big = int(np.argmax(rs))
        a = rng.uniform(0, 2 * math.pi)
        bx, by = self.lobes[big][0], self.lobes[big][1]
        self.hole = hx, hy = (0.40 * bx + 0.08 * radius * math.cos(a), 0.40 * by + 0.08 * radius * math.sin(a))
        # the poof's eater: the cloud's own lobe set (every lobe re-sized x 0.8-1.2) shrunk about the hole and turned
        # as it grows, so the cut front is a row of scallops of different radii that echo the lobes (176#3), never
        # one compass circle (judge round 2 major 3: 97-100 % of the cut edge on one circle)
        self.eat_k = rng.uniform(0.70, 1.30, m)
        self.eat_rot = float(rng.uniform(*EAT_TURN) * rng.choice((-1.0, 1.0)))
        # the breaks: bites from OUTSIDE at 3-4 cusps between lobes, about evenly spaced, each opening at its own
        # time and growing: the ring splits into 3-4 chunky lobe crescents with horn tips (a disc meeting a disc),
        # and the crescents then SHORTEN from their ends instead of thinning to hairlines (an ink band needs a piece
        # >= 4 band widths thick; judge round 2 major 1: late frames lost their edge)
        by_ang = sorted((math.atan2(y - hy, x - hx), r) for (x, y, r) in self.lobes)
        cusps = [(by_ang[i][0] + (np.angle(np.exp(1j * (by_ang[(i + 1) % m][0] - by_ang[i][0]))) % (2 * math.pi)) / 2)
                 for i in range(m)]
        nb = int(rng.integers(3, 5))
        off = rng.uniform(0, 2 * math.pi)
        picks = []
        for k in range(nb):
            tgt = off + 2 * math.pi * k / nb
            best = min((c for c in cusps if c not in picks), key=lambda c: abs(np.angle(np.exp(1j * (c - tgt)))),
                       default=tgt)
            picks.append(best)
        self.breaks = [(float(c), float(rng.uniform(*BREAK_AT)), float(rng.uniform(0.75, 1.25))) for c in picks]
        # where each break ray leaves the peak silhouette (from the hole): the outside bites sit on it
        pr = _Probe(160, 1.1)
        pm = self.sd(pr.X, pr.Y) <= 0
        self.reach = []
        for (ang, _, _) in self.breaks:
            ts = np.linspace(0, 1.1, 111)
            xs, ys = hx + ts * math.cos(ang), hy + ts * math.sin(ang)
            j = np.clip(((xs + 1.1) / 2.2 * 160).astype(int), 0, 159)
            i = np.clip(((1.1 - ys) / 2.2 * 160).astype(int), 0, 159)
            inside = pm[i, j]
            last = int(np.nonzero(inside)[0].max()) if inside.any() else 0
            self.reach.append(float(ts[last]))
        # the decay's own hollowing: bays that open inside the three biggest lobes and break out
        order = sorted(range(m), key=lambda i: -self.lobes[i][2])[:3]
        self.bays = [(self.lobes[i][0] * 0.55 + 0.06 * radius * math.cos(a + i),
                      self.lobes[i][1] * 0.55 + 0.06 * radius * math.sin(a + i),
                      0.0, float(rng.uniform(0.85, 1.15))) for i in order]
        self.bite = rng.uniform(0, 2 * math.pi)
        self.seed_deg = float(rng.uniform(0, 72))
        self.radius = radius
        self.rng_seed = int(seed) * 31 + int(stream)
        self.n = m
        srng = np.random.default_rng([self.rng_seed, 911])   # its own stream: every other draw stays as it was
        self.eat_split = []                                  # per eater disc (core first): the rosette's turn and
        for _ in range(m + 1):                               # each scallop's (centre, radius) factor (EAT_SPLIT)
            a0 = float(srng.uniform(0, 2 * math.pi))
            self.eat_split.append((a0, [(float(srng.uniform(0.85, 1.15)), float(srng.uniform(0.85, 1.15))) for _ in range(3)]))

    def at(self, g=1.0, drift=0.0):
        """(core, lobes) at grow g (0..1, staggered per lobe) and outward drift (a share of each lobe's distance)."""
        out = []
        for (x, y, r), dl in zip(self.lobes, self.delay):
            s = float(px.ease_out(np.clip((g - dl) / max(1 - dl, 1e-6), 0, 1), 2.2)) if g < 1 else 1.0
            f = (0.55 + 0.45 * s) * (1 + drift)
            out.append((x * f, y * f, r * max(s, 0.0)))
        cx, cy, rc = self.core
        gc = float(px.ease_out(min(g * 1.3, 1.0), 2.0))
        return (cx * (1 + 0.5 * drift), cy * (1 + 0.5 * drift), rc * gc), out

    def sd(self, X, Y, g=1.0, drift=0.0):
        core, lobes = self.at(g, drift)
        d = px.circle(X, Y, core[2], core[0], core[1])
        for (x, y, r) in lobes:
            if r > 1e-4:
                d = px.smooth_union(d, px.circle(X, Y, r, x, y), LOBE_K)
        return d

    def big(self, g=1.0, drift=0.0, top=3):
        """The `top` biggest lobes at this grow and drift: the ones that carry a moon highlight."""
        _, lobes = self.at(g, drift)
        return [t for t in sorted(lobes, key=lambda t: -t[2])[:top] if t[2] > 0.02]

    def _noise(self, X, Y, amp, seed_off):
        key = (X.shape, float(X[0, 0]), float(X[0, -1]), float(Y[0, 0]), float(Y[-1, 0]), seed_off)
        cache = self.__dict__.setdefault("_ncache", {})
        if key not in cache:
            if len(cache) > 8:
                cache.clear()
            cache[key] = px.fbm(X, Y, 2.2, 2, seed=self.rng_seed + seed_off)
        return amp * cache[key]

    def _lobed(self, X, Y, cx0, cy0, s, th, drift):
        """The cloud's own lobe set (each lobe re-sized by eat_k) shrunk by s about (cx0, cy0) and turned th radians:
        a scalloped cutter whose arcs have the lobes' different radii (never one compass circle). A disc wider than
        EAT_SPLIT[0] x the cloud radius is itself a rosette of three smaller scallops (and the core shrinks under
        it), so one giant lobe never cuts one long arc."""
        ct, st = math.cos(th), math.sin(th)
        (cx, cy, rc), lobes = self.at(1.0, drift)
        cap, sp, sq, sc = EAT_SPLIT
        discs, krs = [(cx, cy, rc)] + lobes, [1.0] + list(self.eat_k)
        wide = {j for j in range(1, len(discs)) if discs[j][2] * krs[j] > cap * self.radius}
        d = None
        for j, ((x, y, r), kr) in enumerate(zip(discs, krs)):
            ux, uy = x - cx0, y - cy0
            qx, qy = cx0 + s * (ct * ux - st * uy), cy0 + s * (st * ux + ct * uy)
            rr = r * kr * s * (sc if j == 0 and wide else 1.0)
            if j in wide:
                a0, ks = self.eat_split[j]
                for i, (kp, kq) in enumerate(ks):
                    a = a0 + th + 2 * math.pi * i / 3
                    c = px.circle(X, Y, sq * kq * rr, qx + sp * kp * rr * math.cos(a), qy + sp * kp * rr * math.sin(a))
                    d = c if d is None else np.minimum(d, c)
            else:
                c = px.circle(X, Y, rr, qx, qy)
                d = c if d is None else np.minimum(d, c)
        return d

    def _breaks(self, X, Y, d, e, s, hx, hy, k):
        """The 3-4 cusp breaks: a lobed pair of discs (two arcs) in the ring on each break ray, growing from its own
        start: the ring splits into lobe crescents with horn tips, which then shorten from their ends."""
        R = self.radius
        for (ang, at, sp), reach in zip(self.breaks, self.reach):
            u = (e - at * 0.5) / max(1 - at * 0.5, 1e-6)
            if u <= 0:
                continue
            rho = R * (BITE_R[0] + BITE_R[1] * u ** BITE_R[2]) * sp
            dist = reach * k * (BITE_OUT + (1 - BITE_OUT) * s)      # in the ring, between the eater and the edge
            bx, by = hx + dist * math.cos(ang), hy + dist * math.sin(ang)
            d = np.minimum(d, px.circle(X, Y, rho, bx, by))
            side = 1.0 if sp > 1.0 else -1.0
            ox, oy = -math.sin(ang) * side * 0.55 * rho, math.cos(ang) * side * 0.55 * rho
            d = np.minimum(d, px.circle(X, Y, 0.62 * rho, bx + ox + 0.25 * rho * math.cos(ang),
                                        by + oy + 0.25 * rho * math.sin(ang)))
        return d

    def eat_inside_out(self, X, Y, e, drift):
        """The poof (2.4 [A] 176#3, 1#9, 139#3): the hole opens at once off-centre (inside the biggest lobe's half)
        as the cloud's own lobe set shrunk about it and turning as it grows, so its front is a row of scallops of
        different radii that echo the lobes (judge round 2 major 3: one expanding circle held 97-100 % of the cut
        edge); 3-4 lobed breaks at the cusps split the ring into lobe crescents with horn tips by area 0.55, and the
        crescents then shorten from their ends (and, from e = SHRINK[0], thin with noise) instead of thinning to
        hairlines, so they keep their ink band until the specks. Continuous in e."""
        if e <= 0:
            return np.full(X.shape, 1e3, np.float32)
        k = 1 + 0.5 * drift
        hx, hy = self.hole[0] * k, self.hole[1] * k
        ee = min(e / EAT_S[3], 1.0)                                    # the shrunk copy's scale: opens at once,
        s = EAT_S[0] + (EAT_S[1] - EAT_S[0]) * (1 - (1 - ee) ** EAT_S[2])    # then eases out and holds
        d = self._lobed(X, Y, hx, hy, s, math.radians(self.eat_rot * e), drift)
        d = self._breaks(X, Y, d, e, s, hx, hy, k)
        return d + self._noise(X, Y, 0.03 * self.radius, 7)

    def eat_hollow(self, X, Y, e, drift):
        """The decay's own hollowing (2.16 [A] 95#5, 39#9; not the pop's tail): TWO lobed hollows open inside the two
        biggest lobes at different times (the first at once, the second from e = 0.2), each the cloud's lobe set
        shrunk about its own bay and turning the other way, so they grow, meet and merge; the cusp breaks split what
        is left into chunks, which shrink with noise to specks."""
        if e <= 0:
            return np.full(X.shape, 1e3, np.float32)
        k = 1 + drift
        d = None
        for j, (bx, by, born, sp) in enumerate(self.bays[:2]):
            ej = (e - (0.0 if j == 0 else HOLLOW_SECOND)) / (1 - (0.0 if j == 0 else HOLLOW_SECOND))
            if ej <= 0:
                continue
            ee = min(ej * sp / EAT_S[3], 1.0)
            s = HOLLOW_S[0] + (HOLLOW_S[1] - HOLLOW_S[0]) * (1 - (1 - ee) ** 2)
            c = self._lobed(X, Y, bx * k, by * k, s, math.radians(self.eat_rot * ej * (1 if j == 0 else -1)), drift)
            d = c if d is None else np.minimum(d, c)
        hx, hy = self.hole[0] * k, self.hole[1] * k
        d = self._breaks(X, Y, d, e, HOLLOW_S[1], hx, hy, k)
        return d + self._noise(X, Y, 0.03 * self.radius, 11)

    def _bite_sd(self, X, Y, off):
        s = (math.cos(self.bite), math.sin(self.bite))
        (cx, cy, rc), lobes = self.at(1.0, 0.0)
        Xr, Yr = -(X - s[0] * off), -(Y - s[1] * off)
        d = px.circle(Xr, Yr, rc * BITE_K, cx, cy)
        for (x, y, r) in lobes:
            d = np.minimum(d, px.circle(Xr, Yr, r * BITE_K, x, y))
        return np.minimum(d, off - (X * s[0] + Y * s[1]))

    def eat_bite(self, X, Y, e, drift):
        """A scalloped bite sweeping in from one side (176#3, 201#2 [A]): the eater is the cloud's own lobe set
        turned 180 degrees, so the remaining edge is a row of crescents with pointed horns, not a straight cut;
        everything behind the eater stays eaten. e 0..1 moves the bite front from 2.6 R (outside) across the cloud."""
        R = self.radius
        return self._bite_sd(X, Y, (2.6 - 4.4 * e) * R)

    def eat_foam(self, X, Y, e, drift, n=16):
        """Sugar foam (62#1 [A], the round-hole decay): round bubbles open all over the cloud at staggered times,
        each born at >= 2 x the ink band (no pinholes), grow and merge, so the cloud turns into a lace of several
        strands between them (judge round 2 minor 6: round 2 left one bone-shaped stalk), then the strands break
        into pieces. The bubble field is smooth (no sawtooth spurs)."""
        rng = np.random.default_rng(self.rng_seed + 977)
        R = self.radius
        d = None
        pts = []
        tries = 0
        while len(pts) < n and tries < 400:
            tries += 1
            a, rr = rng.uniform(0, 2 * math.pi), R * math.sqrt(rng.uniform(0.0, 1.0)) * 1.02
            p = (rr * math.cos(a), rr * math.sin(a))
            if all(math.hypot(p[0] - q[0], p[1] - q[1]) > 0.16 * R for q in pts):
                pts.append(p)
        for j, p in enumerate(pts):
            born = 0.0 if j < 3 else rng.uniform(0.0, 0.55)
            u = max(0.0, (e - born) / max(1 - born, 1e-6))
            if u <= 0:
                continue
            rmax = R * rng.uniform(0.13, 0.22)
            rad = max(rmax * (0.35 + 1.0 * u ** 0.85), getattr(self, "bubble_min", 0.0))
            k = 1 + 0.5 * drift
            b = px.circle(X, Y, rad, p[0] * k, p[1] * k)
            d = b if d is None else np.minimum(d, b)
        return d if d is not None else np.full(X.shape, 1e3, np.float32)


def _eroded(c, cloud, style, e, drift, w, swirl=0.0):
    """The cloud at erosion e, drifted outward (and turned by `swirl` degrees x e) and eaten by the style's eater;
    whole slivers and pinholes dropped (core.clean). w: _clean_limits(rim, cell) (w[0] is 1.5 output px)."""
    X, Y = c.X, c.Y
    if swirl:
        X, Y = px.rot(c.X, c.Y, -swirl * e)
    sd = cloud.sd(X, Y, 1.0, drift)
    if e <= 0:
        return sd
    if style == "noise":
        sd = px.erode_noise(c, sd, e, freq=2.2, octaves=2, edge_bias=0.15, seed=cloud.rng_seed + 401, mode="crack",
                            drift=drift) if not swirl else _crack(c, sd, e, drift, cloud.rng_seed, X, Y,
                                                                  CRACK_GAP_PX * w[0] / 1.5)
    else:
        eat = {"inside_out": cloud.eat_inside_out, "hollow": cloud.eat_hollow, "bite": cloud.eat_bite,
               "foam": cloud.eat_foam}[style]
        sd = px.subtract(sd, eat(X, Y, e, drift))
        if style in ("inside_out", "hollow", "foam") and e > SHRINK[0]:   # a noisy thinning: late cuts are not arcs
            sd = sd + cloud.radius * SHRINK[1] * ((e - SHRINK[0]) / (1 - SHRINK[0])) ** SHRINK[2] *                 (1.0 + cloud._noise(X, Y, SHRINK[3], 13) / 0.5)
    return _clean(c, sd, *w)


def _crack(c, sd, e, drift, seed, X, Y, gap=0.0):
    """core.erode_noise(mode='crack') read in a turned frame (X, Y): holes open along a noise field's zero lines.
    The crack is re-distanced (EDT): the first-order estimate of |n|^0.8 is off by up to 4x near its kink, so a
    constant ink band along it came out 1 px on one side and 4 on the other. gap (units): every open crack is
    widened by this on each side, so no crack is narrower than 2 x CRACK_GAP_PX output px (a 1-px crack between an
    ink band and a bandless crumb mips into a dark fringe: old vfxcheck T5 0.04-0.20 on a baked noise decay)."""
    depth = np.clip(-sd / max(float(-c.lo(sd).min()), 1e-3), 0, 1)
    k = 1.0 + drift
    n = px.fbm(X / k, Y / k, 2.2, 2, seed=seed + 401)
    v = 0.85 * np.clip(np.abs(n) / px.CRACK_WIDTH, 0, 1) ** 0.8 + 0.15 * depth + 0.04 - e
    hole = c.field_sd(-v) > 0
    if not hole.any():
        return sd
    return np.maximum(sd, c.mask_sd(~hole) + gap)


def _puff_sheet(cloud, sched, cell, ep, pal, style, drift_k, swirl=0.0):
    """Renders a puff timeline: sched = [(phase, g, e)]. The peak frame solves the shade and highlight bands once and
    every frame reuses them (T2: bands never flicker)."""
    rim = ep["rim"]
    w = _clean_limits(rim, cell)
    peak_i = next(i for i, s in enumerate(sched) if s[0] == "peak")
    order = [peak_i] + [i for i in range(len(sched)) if i != peak_i]
    frames, ks = [None] * len(sched), {}
    for i in order:
        phase, g, e = sched[i]
        c = px.Canvas(cell)
        if phase == "empty":
            frames[i] = px.Tex.empty(cell, colour=pal is not None)
            continue
        if phase == "seed":
            R = cloud.radius * (SEED_R if len(sched) > 4 else 0.40)   # a 2x2 pop needs a bigger seed (T5 IoU >= 0.15)
            sd = px.star(c.X, c.Y, 5, R, R * 0.52, deg=90 + cloud.seed_deg, round=R * 0.18)
            ratio = float((c.lo(sd) <= 0).sum()) / max(float((c.lo(cloud.sd(c.X, c.Y, 1.0, 0.0)) <= 0).sum()), 1.0)
            if ratio > SEED_AREA_MAX:                               # a slim archetype (cumulus, peanut): the seed stays
                R *= math.sqrt(SEED_AREA_MAX / ratio)               # a pop seed (T5: frame 0 <= 0.2 of the peak)
                sd = px.star(c.X, c.Y, 5, R, R * 0.52, deg=90 + cloud.seed_deg, round=R * 0.18)
            spots = []
        else:
            drift = drift_k * e
            sd = cloud.sd(c.X, c.Y, g, drift) if e <= 0 else _eroded(c, cloud, style, e, drift, w, swirl)
            spots = [] if swirl and e > 0 else cloud.big(g, drift)
        tn = _toon(c, sd, rim, shade=SHADE, highlight=0.0, shade_k=ks.get("shade_k"), body_min=BODY_MIN + 0.5 * MOON_HL,
                   rim_min=ep["rim_min"])
        ks.setdefault("shade_k", tn.meta["shade_k"])
        if "reduced" in tn.meta:
            ks.setdefault("reduced", tn.meta["reduced"])
        inset = max(2.0 * rim + c.px(2), c.px(3))
        tn, ks["hl"] = _add_moons(c, tn, sd, spots, MOON_HL, inset, ks.get("hl"))
        frames[i] = tn.grey({"rim": GREY_RIM}) if pal is None else tn.color(pal)
    return frames, {"shade_k": ks.get("shade_k"), "moon_scale": ks.get("hl"), **({"reduced": ks["reduced"]} if "reduced" in ks else {})}


def _erosion_schedule(cloud, style, cell, ep, targets, drift_k, swirl=0.0):
    """The erosion of every erosion frame, solved so the frame's area / peak meets `targets` (front-loaded, T5),
    on a small canvas with the same sliver rule (core.solve_area: e never goes back)."""
    cs = px.Canvas(min(cell, 96))
    w = _clean_limits(ep["rim"], cell)
    full = max(float((cs.lo(cloud.sd(cs.X, cs.Y, 1.0, 0.0)) <= 0).sum()), 1.0)
    return px.solve_area(lambda e: float((cs.lo(_eroded(cs, cloud, style, e, drift_k * e, w, swirl)) <= 0).sum()) / full,
                         targets)


def _used(frames):
    return frames - max(1, round(frames / 16))       # 2.4 [A]: puffs use 0.94 of the sheet (15 of 16, 60 of 64)


def _tail_fix(frames, sched, redo):
    """If the last used frame came out empty at full size (a sliver the small solver canvas still saw), redraw it a
    little less eroded until it keeps specks (15 of 16 frames used, 2.4)."""
    last = max(i for i, s in enumerate(sched) if s[0] != "empty")
    for _ in range(8):
        if frames[last].alpha.max() >= 0.5:
            break
        ph, g, e = sched[last]
        sched[last] = (ph, g, e * 0.97)
        frames[last] = redo(last)
    return frames


def _puff_meta(cloud):
    return {"shape": cloud.shape, "lobes": cloud.n}


# ------------------------------------------------------------------------------------------
# 3. Toon puff pop sheet (kit #6, pop version)
# ------------------------------------------------------------------------------------------
@generator("puff_pop", lint="crisp", layout="4x4", roles=("#6 sugar puff (pop)", "poof", "contact puff", "pet appear"))
def puff_pop(seed: int = 1, size: int = 1024, layout: str = "4x4", style: str = "inside_out", tier: str = "tease",
             studs: float = 2.0, edge: str = "auto", lobes: int = 0, shape: str = "auto"):
    """Toon puff pop sheet (2.4 [A] after 176#3, 1#9, 139#3): a chubby star-pop seed (frame 0, area <= 0.2 of
    the peak), a cloud (the seed picks one of SHAPES: cumulus, tadpole, heap, trefoil, peanut, bean; or `shape`
    names it; `lobes` 3-7 overrides the archetype's count) that grows on an ease-out with its lobes out of step to
    the peak at frame 3, then erosion that follows 176#3's front-loaded area curve (0.86 0.68 0.53 0.40 ... of the
    peak: consecutive IoU 0.60-0.72, no hold) while the pieces drift outward. style inside_out (the poof): a hole
    opens inside the biggest lobe's half as the cloud's own lobe set shrunk about it, so the ring breaks at the
    cusps into scalloped crescents that echo the lobes (>= 3 pieces by area 0.55), then small lenses; style bite: a
    scalloped bite from one side leaves a row of pointed crescents. Specks on frame 14, frame 15 empty. Each big
    lobe carries a moon highlight. Settings: 4x4 OneShot, Lifetime 0.5-0.8 s (32-20 fps), Rotation +-180, RotSpeed
    +-20-50, Speed 1-3, Emit 3-10, Size constant or growing <= 1.3x, LE 0-0.2 (any per-particle spread: the ink band
    is in the file); 2x2: Lifetime 0.15-0.25 s. The dark edge: a baked ink band, 2 px on phone_small where this
    drawing's T2 cap allows (the puff cap 0.05, or less on a lacy archetype: _ink_cap), baked from BAKE_MARGIN x the
    Size where it reaches 2 px at gameplay (meta dark_edge.baked_from: about 1.9 for a chunky heap or tadpole, 3.0
    for a flat cumulus); a 1.2x twin below that."""
    g, cell = _grid(layout, size, oneshot=True)
    if style not in ("inside_out", "bite"):
        raise ValueError("style must be inside_out or bite (a foam, noise or hollow decay is soft.puff_decay)")
    _edge_args(studs, edge)
    pal = _palette(tier)
    n = g * g
    used = _used(n) if n > 4 else 4
    cloud = _Cloud(seed, lobes, PEAK_R, shape, stream=0)
    ep = _edge(studs, "puff", edge, _ink_cap(cloud.sd, EDGE["puff"][0]))
    peak = max(1, round(0.2 * (used - 1)))
    targets = POP_AREA_2X2 if n == 4 else [float(v) for v in px.resample(POP_AREA, used - 1 - peak, log=True)]
    dk = DRIFT if style == "inside_out" else 0.35 * DRIFT          # a bite eats from one side: little drift
    es = _erosion_schedule(cloud, style, cell, ep, targets, dk)
    sched = [("seed", 0.0, 0.0)] + [("grow", float(px.ease_out(i / peak, GROW_EASE)), 0.0) for i in range(1, peak)] + \
            [("peak", 1.0, 0.0)] + [("erode", 1.0, e) for e in es] + [("empty", 0.0, 1.0)] * (n - used)
    frames, ks = _puff_sheet(cloud, sched, cell, ep, pal, style, dk)
    frames = _tail_fix(frames, sched, lambda i: _puff_sheet(cloud, [sched[i] if k == i else ("peak", 1.0, 0.0) if s[0] == "peak"
                                                                    else ("empty", 0, 1) for k, s in enumerate(sched)],
                                                            cell, ep, pal, style, dk)[0][i])
    life = [0.15, 0.25] if n == 4 else [0.5, 0.8]
    st, life = _settings(layout, "OneShot", g, life=life, rule="PLAYBOOK 2.4, T6")
    return _sheet(frames, g, "crisp", pal=pal, tier=tier, role="puff_pop", style=style, dark_edge=ep["meta"], used=used,
                  timeline="pop", area_targets=[round(t, 3) for t in targets], settings=st, life=life,
                  **_puff_meta(cloud), **ks)


# ------------------------------------------------------------------------------------------
# 4. Toon puff decay sheet (kit #6, decay version)
# ------------------------------------------------------------------------------------------
@generator("puff_decay", lint="crisp", layout="4x4", roles=("#6 sugar puff (decay)", "contact puff", "lingering puff"))
def puff_decay(seed: int = 1, size: int = 1024, layout: str = "4x4", style: str = "hollow", tier: str = "tease",
               studs: float = 2.0, edge: str = "auto", lobes: int = 0, shape: str = "auto"):
    """Toon puff decay sheet (2.4, 2.16 [A] after 95#5, 39#9, 62#1): frame 0 is the full cloud (its own drawing:
    the decay's archetype and lobes come from a separate stream of the seed, so a decay is never a pop's tail) and
    the sheet only erodes (values never fade), on a front-loaded area curve between 39#9 and 95#5 (0.86 0.73 0.61
    0.50 ...) while the pieces drift outward and the whole puff turns up to SWIRL_DECAY degrees (smoke swirls: the
    library decays' consecutive IoU is 0.66-0.69). styles: hollow (the default: up to three lobed holes open inside
    the biggest lobes at staggered times and merge; the bridges between them are the pieces), noise (95#5 and
    39#9's noise holes as cracks that open along a noise field's zero lines and widen: islands with corners; a
    crack opens >= 3 output px wide, CRACK_GAP_PX, so the ink band never faces a crumb across a 1-px gap), foam
    (62#1: round bubbles open all over, grow and merge into a lace of several strands, which then break).
    The Size curve must supply the pop (T5 decay type; TM1: first visible Size <= 1/3 of the peak): meta['pin'].
    Settings: 4x4 OneShot 0.6-1.0 s, any Rotation, Lifetime spread and Speed. The dark edge as puff_pop."""
    g, cell = _grid(layout, size, oneshot=True)
    if style == "inside_out":
        raise ValueError("style inside_out is the pop's erosion (soft.puff_pop); the decay's own hollowing is 'hollow' "
                         "(judge round 2: the decay tease was the pop sheet's tail)")
    if style not in ("hollow", "noise", "foam"):
        raise ValueError("style must be hollow, noise or foam")
    _edge_args(studs, edge)
    pal = _palette(tier)
    n = g * g
    used = _used(n) if n > 4 else 4
    cloud = _Cloud(seed, lobes, PEAK_R, shape, stream=1)
    ep = _edge(studs, "puff", edge, _ink_cap(cloud.sd, EDGE["puff"][0]))
    cloud.bubble_min = 2.2 * ep["rim"] + 1.5 / (cell / 2)          # a bubble opens wider than 2 x the ink band
    targets = DECAY_AREA_2X2 if n == 4 else [float(v) for v in px.resample(DECAY_AREA, used - 1, log=True)]
    sw = SWIRL_DECAY * (1 if seed % 2 else -1)
    es = _erosion_schedule(cloud, style, cell, ep, targets, DRIFT_DECAY, sw)
    sched = [("peak", 1.0, 0.0)] + [("erode", 1.0, e) for e in es] + [("empty", 0.0, 1.0)] * (n - used)
    frames, ks = _puff_sheet(cloud, sched, cell, ep, pal, style, DRIFT_DECAY, sw)
    frames = _tail_fix(frames, sched, lambda i: _puff_sheet(cloud, [sched[i] if k == i else ("peak", 1.0, 0.0) if s[0] == "peak"
                                                                    else ("empty", 0, 1) for k, s in enumerate(sched)],
                                                            cell, ep, pal, style, DRIFT_DECAY, sw)[0][i])
    life = [0.15, 0.25] if n == 4 else [0.6, 1.0]
    st, life = _settings(layout, "OneShot", g, life=life, rule="PLAYBOOK 2.4, 2.16, T6")
    return _sheet(frames, g, "crisp", pal=pal, tier=tier, role="puff_decay", style=style, dark_edge=ep["meta"], used=used,
                  timeline="decay", area_targets=[round(t, 3) for t in targets], swirl_deg=sw,
                  pin="decay sheet: the recipe's Size curve must pin frame 0 (TM1: first visible Size <= 1/3 of the peak)",
                  settings=st, life=life, **_puff_meta(cloud), **ks)


# ------------------------------------------------------------------------------------------
# Views and fits (loops and tongues are drawn in shape units, then fitted into the cell)
# ------------------------------------------------------------------------------------------
class _View:
    """A canvas seen through a uniform scale and offset: a shape drawn on it lands at offset + fit x shape
    (multiply the returned SDF by fit)."""

    def __init__(self, c, fit=1.0, ox=0.0, oy=0.0):
        self.X, self.Y = (c.X - ox) / fit, (c.Y - oy) / fit
        self._c, self._fit = c, fit

    def px(self, n=1.0):
        return self._c.px(n) / self._fit


class _Probe:
    """A cheap point-sampled grid (no supersampling) covering +-span shape units: for measuring extents."""

    def __init__(self, n=200, span=2.2):
        xs = (np.arange(n, dtype=np.float32) + 0.5) / n * 2 * span - span
        self.X, self.Y = np.meshgrid(xs, xs[::-1])
        self._u = n / (2 * span)

    def px(self, k=1.0):
        return k / self._u


def _fit_box(draw, keys, reach=px.SPAN - 0.02):
    """(fit, ox, oy) that scale and centre every key's silhouette (draw(view, key) -> SDF in shape units) into
    `reach` of the half-cell, measured on a probe that sees +-2.2 shape units (nothing is clipped)."""
    v = _Probe()
    box = [9.0, -9.0, 9.0, -9.0]
    for k in keys:
        m = draw(v, k) <= 0
        if m.any():
            xs, ys = v.X[m], v.Y[m]
            box = [min(box[0], xs.min()), max(box[1], xs.max()), min(box[2], ys.min()), max(box[3], ys.max())]
    if box[0] > box[1]:
        raise ValueError("nothing to fit: every key is empty")
    half = max((box[1] - box[0]) / 2, (box[3] - box[2]) / 2, 1e-3) + v.px(1.5)
    fit = reach / half
    return fit, -(box[0] + box[1]) / 2 * fit, -(box[2] + box[3]) / 2 * fit


def _axis_slices(v, x0, x1, y0, y1):
    """Row and column slices of a view's grid (x rises along columns, y falls along rows) covering a box."""
    xs, ys = v.X[0], v.Y[:, 0]
    c0, c1 = int(np.searchsorted(xs, x0)), int(np.searchsorted(xs, x1))
    r0, r1 = int(np.searchsorted(-ys, -y1)), int(np.searchsorted(-ys, -y0))
    return slice(r0, r1), slice(c0, c1)


def _polyline(v, pts, radii, pad=0.3):
    """core.polyline evaluated only near each segment (exact within `pad` units of the stroke, clamped to `pad`
    beyond it: every band, eater and rim here works well inside that). ~20x faster on 1024 px."""
    out = np.full(v.X.shape, pad, np.float32)
    for i in range(len(pts) - 1):
        (ax, ay), (bx, by) = pts[i], pts[i + 1]
        r = max(radii[i], radii[i + 1]) + pad
        rs, cs = _axis_slices(v, min(ax, bx) - r, max(ax, bx) + r, min(ay, by) - r, max(ay, by) + r)
        if rs.stop <= rs.start or cs.stop <= cs.start:
            continue
        sub = px.tapered(v.X[rs, cs], v.Y[rs, cs], pts[i], pts[i + 1], radii[i], radii[i + 1])
        out[rs, cs] = np.minimum(out[rs, cs], sub)
    return out


# ------------------------------------------------------------------------------------------
# 5. Floss boil loop (kit #7): the aura body or the altar idle
# ------------------------------------------------------------------------------------------
class _Boil:
    """Lobe lives for a boil loop (2.4 'the boil loop', 2.16 #7 [A] after 141#2 and 140#3): lobes are born on the
    body, swell while they travel and curl round it, then shrink and shed; 1-2 hooked BITES travel round the edge
    at a time (141#2's concave notches with needle horns), and the whole billow breathes (1 cycle per loop) so the
    coverage swings like the library's (CV 0.12-0.16). The rising style also carries a travelling bulge (a big lobe
    that rolls up one side, then the other, once per half loop) and sheds its crown wisps (they tear off, float up
    and shrink): judge round 2 major 4 measured the rising loop's all-pairs / consecutive IoU at 0.90 (one thumb
    wobbling in place; 141#2 0.81). Every life runs whole times per loop, so the last frame flows into the first."""

    def __init__(self, seed, style, lobes, frames):
        rng = np.random.default_rng(seed + 5)
        self.m = m = lobes + 1
        self.style = style
        per = 16 if style == "rising" else 8                               # frames per lobe life: 8 churned the rising
        base_k = max(1, round(frames / per))                               # loop frame to frame (judge r2 major 4)
        self.k = [max(1, int(base_k + rng.choice((-1, 0, 1)))) for _ in range(m)]
        self.ph = [(i + rng.uniform(-0.1, 0.1)) / m for i in range(m)]
        base = rng.uniform(0, 2 * math.pi)
        self.ang = [base + 2 * math.pi * ((i * 0.618034) % 1.0) for i in range(m)]
        self.rmax = 1.2 * rng.uniform(0.25, 0.34, m)
        self.spin = float(rng.choice((-1.0, 1.0)))
        self.wob = rng.uniform(0, 2 * math.pi, 3)
        nb = 2 if style == "rising" else 3                                  # the round body has more edge to bite
        self.bk = [max(1, round(frames / 16)) * kk for kk in (1, 2, 1)][:nb]   # bite lives per loop
        self.bph = (rng.uniform(0, 1) + np.arange(nb) / nb) % 1.0             # staggered: 1-2 bites open at a time
        self.bang = rng.uniform(0, 2 * math.pi) + 2 * math.pi * np.arange(nb) / nb + rng.uniform(-0.5, 0.5, nb)
        self.bsize = rng.uniform(0.15, 0.22, nb)
        self.btilt = rng.uniform(0.35, 0.7, nb) * rng.choice((-1, 1), nb) * (1.0 if style == "rising" else 1.4)
        self.breath = 0.21 if style == "rising" else 0.16                # CV 0.12-0.2 (T5 loopCV <= 0.2)
        self.bulge_ph = float(rng.uniform(0, 1))
        self.shed = SHED_AT

    def swell(self, t):
        return 1.0 + self.breath * math.sin(2 * math.pi * t + self.wob[2])

    def lobe(self, i, t):
        """(x, y, r, q) of lobe i at loop time t (q: its life, 0 born .. 1 gone)."""
        q = (self.k[i] * t + self.ph[i]) % 1.0
        s = self.swell(t)
        if self.style == "round":
            a = self.ang[i] + self.spin * 1.2 * (q - 0.5)                  # lobes curl round the body (140#3)
            d = (0.10 + 0.52 * q) * (0.9 + 0.1 * s)
            r = self.rmax[i] * math.sin(math.pi * q) ** 0.55 * (1 - 0.35 * q) * s
            return d * math.cos(a), d * math.sin(a), r, q
        side = 1.0 if i % 2 == 0 else -1.0                                   # rising: foot -> sides -> crown
        y = -0.40 + 1.06 * q + 0.30 * max(0.0, q - self.shed)               # a torn-off wisp keeps rising
        x = side * 0.32 * (1 - q) ** 0.9 * math.sin(math.pi * (0.2 + 0.8 * q)) + 0.10 * self.spin * q
        r = 0.78 * self.rmax[i] * math.sin(math.pi * q) ** 0.5 * (1 - 0.62 * q) * s
        return x + self.lean(t, y), y, r, q

    def lean(self, t, y):
        """The rising column leans with the body's sway, more the higher it is (the whole billow rocks once per
        loop: frames half a loop apart lean opposite ways, so the all-pairs IoU drops below the consecutive)."""
        return SWAY * math.sin(2 * math.pi * t + self.wob[0]) * max(0.0, y + 0.40) / 0.80

    def bulge(self, t):
        """The rising billow's travelling bulge: (x, y, r), rolling up the left side, then the right."""
        u = (2 * t + self.bulge_ph) % 1.0
        side = 1.0 if ((2 * t + self.bulge_ph) % 2.0) < 1.0 else -1.0
        r = BULGE_R * math.sin(math.pi * u) ** 0.7
        y = -0.34 + 0.70 * u
        return side * (0.20 + 0.08 * math.sin(math.pi * u)) + self.lean(t, y), y, r

    def core(self, X, Y, t):
        """The body every lobe grows from: a wobbling disc (round) or a swaying rounded cone (rising)."""
        tau = 2 * math.pi * t
        s = self.swell(t)
        if self.style == "round":
            return px.circle(X, Y, 0.27 * s, 0.035 * math.sin(tau + self.wob[0]), 0.035 * math.cos(tau + self.wob[1]))
        sway = SWAY * math.sin(tau + self.wob[0])
        return px.tapered(X, Y, (0.0, -0.26), (sway, 0.40), 0.30 * s, 0.07)

    def bites(self, X, Y, t):
        """Hooked bites: a disc that grows into the edge and closes again, off the radial by its tilt, so the
        notch has two needle horns and one hooks over it."""
        d = None
        for j in range(len(self.bk)):
            q = (self.bk[j] * t + self.bph[j]) % 1.0
            rb = self.bsize[j] * math.sin(math.pi * q) ** 0.8
            if rb < 0.02:
                continue
            a = self.bang[j] + self.spin * 1.4 * q
            if self.style == "round":
                R0 = 0.52
                cx, cy = (R0 + 0.45 * rb) * math.cos(a), (R0 + 0.45 * rb) * math.sin(a)
            else:
                side = 1.0 if j % 2 == 0 else -1.0
                cy = -0.25 + 0.75 * q
                edge = 0.36 * (1 - 0.5 * q)
                bx, by, br = self.bulge(t)
                bx -= self.lean(t, by)
                if bx * side > 0 and abs(cy - by) < br:              # the bulge rolls past: bite its edge instead
                    edge = max(edge, abs(bx) + math.sqrt(br * br - (cy - by) ** 2))
                cx = side * (edge + 0.45 * rb) + self.lean(t, cy)   # it rides the column's lean
            ta = self.btilt[j]
            cx, cy = cx + 0.5 * rb * math.cos(a + math.pi / 2) * ta, cy + 0.5 * rb * math.sin(a + math.pi / 2) * ta
            b = px.circle(X, Y, rb, cx, cy)
            d = b if d is None else np.minimum(d, b)
        return d


SHED_AT = 0.70                  # a rising crown wisp tears off at 70 % of its life (judge round 2 major 4: shedding tips)
BULGE_R = 0.34                  # the rising billow's travelling bulge (x the body's shape units)
SWAY = 0.32                     # the rising column's lean at its crown, once per loop (_Boil.lean): loopspread
                                # 0.66-0.77 over seeds 1-8 (0.24 left seed 2 at 0.82, on the judge's gate)


def _billow_sd(v, t, boil, seed, warp=0.035):
    """One frame of the boil (period 1 in t): the body plus every living lobe, warped by loop noise, minus the
    travelling bites; the rising style adds its bulge and its torn-off crown wisps."""
    X = v.X + warp * px.loop_noise(v.X, v.Y, t, 1.6, 2, seed=seed + 11)
    Y = v.Y + warp * px.loop_noise(v.X, v.Y, t, 1.6, 2, seed=seed + 29)
    d = boil.core(X, Y, t)
    shed = None
    for i in range(boil.m):
        x, y, r, q = boil.lobe(i, t)
        if r <= 0.012:
            continue
        if boil.style == "rising" and q > 0.55:           # near the crown a lobe stretches up into a floss wisp
            w = min(1.0, (q - 0.55) / 0.3)
            lobe = px.tapered(X, Y, (x, y), (x + 0.4 * r * boil.spin, y + r * (1 + 1.4 * w)), r, r * (1 - 0.6 * w))
            if q > boil.shed:                              # ... and tears off (a separate piece, no smooth join)
                shed = lobe if shed is None else np.minimum(shed, lobe)
                continue
        else:
            lobe = px.circle(X, Y, r, x, y)
        d = px.smooth_union(d, lobe, LOBE_K * 1.6)
    if boil.style == "rising":
        bx, by, br = boil.bulge(t)
        if br > 0.012:
            d = px.smooth_union(d, px.circle(X, Y, br, bx, by), LOBE_K * 1.6)
    b = boil.bites(X, Y, t)
    d = d if b is None else px.subtract(d, b)
    if shed is not None:
        d = np.minimum(px.subtract(d, shed - 0.05), shed)   # a clear gap under every torn-off wisp
    return d


def _loop_scales(draw, n, fit, ox, oy):
    """Per-frame scale (<= 1, about the cell centre) that sets the loop's coverage CV to LOOP_CV: the boil's lives
    and bites swing the area by seed (CV 0.11-0.22 unscaled; T5 loopCV <= 0.2, the library 0.12-0.16). Periodic,
    so the loop still closes."""
    cs = px.Canvas(64)
    a = np.array([float((cs.lo(cs.field_sd(draw(_View(cs, fit, ox, oy), i) * fit)) <= 0).sum()) for i in range(n)])
    a = np.maximum(a, 1.0)
    mu, cv = a.mean(), a.std() / a.mean()
    want = mu * (1 + (a / mu - 1) * (LOOP_CV / max(cv, 1e-3)))
    s = np.sqrt(np.maximum(want, 0.2 * mu) / a)
    s = s / s.max()
    return list(s), list(a * s * s)


@generator("floss_loop", lint="loop", layout="4x4", mode="Loop", roles=("#7 floss billow boil loop", "aura body", "altar idle"))
def floss_loop(seed: int = 1, size: int = 1024, layout: str = "4x4", style: str = "rising", tier: str = "mythic",
               studs: float = 1.0, edge: str = "auto", lobes: int = 5):
    """Sugar-floss boil loop (2.4 'the boil loop', 2.16 #7 [A] after 141#2 and 140#3): every frame is the whole
    billow; lobes are born, swell, curl round and shed, 1-2 hooked bites travel round its edge (needle horns, 141#2)
    and the billow breathes once per loop, so the coverage swings (CV 0.12-0.2) and the silhouette churns
    (consecutive IoU 0.6-0.75; the library's 0.59-0.65), and the last frame flows into the first (loop noise and
    whole lives per loop). styles: rising (the aura body: lobes are born in the foot, climb the sides and stretch
    into floss wisps that tear off the crown; a bulge rolls up one side, then the other), round (the altar idle:
    lobes are born on the body and curl round it). lobes: 3-7. Settings: Loop mode at 16-20 fps, or OneShot with
    StartRandom and hidden ends (2.4). The dark edge: the baked ink band (billow cap 0.06, lowered to the fullest
    frame's own T2 cap: meta dark_edge.baked_from, about 1.2-1.5), a 1.3x twin below that (2.15 #7). The rising
    column leans once per loop (SWAY) and its bulge rolls up alternate sides, so frames half a loop apart differ
    (all-pairs / consecutive IoU 0.66-0.77 over 8 seeds; judge round 2 major 4: 0.90). Pieces thinner than
    LOOP_MIN_PX are dropped; torn-off wisps thinner than 1.5 x the band carry no band (no ink specks)."""
    g, cell = _grid(layout, size)
    if style not in ("rising", "round"):
        raise ValueError("style must be rising or round")
    _edge_args(studs, edge)                               # the plan itself needs the drawn shapes' cap (below)
    pal = _palette(tier)
    n = g * g
    if not 3 <= lobes <= 7:
        raise ValueError("lobes must be 3-7")
    boil = _Boil(seed, style, lobes, n)
    draw = (lambda v, i: _billow_sd(v, i / n, boil, seed))
    fit, ox, oy = _fit_box(draw, range(n), reach=px.SPAN - 0.04)
    sc, areas = _loop_scales(draw, n, fit, ox, oy)
    pk = int(np.argmax(areas))                           # T2 reads the fullest frame: its ink share sets the cap
    shape_cap = _ink_cap(lambda c: c.field_sd(draw(_View(c, fit * sc[pk], ox * sc[pk], oy * sc[pk]), pk) * fit * sc[pk]),
                         EDGE["billow"][0], canvas=True)
    ep = _edge(studs, "billow", edge, shape_cap)
    rim = ep["rim"]
    w = list(_clean_limits(rim, cell))
    w[0] = max(w[0], LOOP_MIN_PX / (cell / 2))          # judge round 1: a 100 %-ink speck and thin crescent stubs
    w[2] = 9.0                                          # a bite never closes into a ring: every enclosed hole fills
    frames, ks = [], {}
    for i in range(n):
        c = px.Canvas(cell)
        f = fit * sc[i]
        sd = px.drop_moons(c, _clean(c, c.field_sd(draw(_View(c, f, ox * sc[i], oy * sc[i]), i) * f), *w))
        tn = _toon(c, sd, rim, shade=SHADE, highlight=0.035, hl_style="crescent",
                   shade_k=ks.get("shade_k"), hl_k=ks.get("hl_k"), rim_min=ep["rim_min"])
        ks.setdefault("shade_k", tn.meta["shade_k"])
        ks.setdefault("hl_k", tn.meta["hl_k"])
        frames.append(tn.grey({"rim": GREY_RIM}) if pal is None else tn.color(pal))
    st, life = _settings(layout, "Loop", g, fps=(16, 20), rule="PLAYBOOK 2.4, 2.5, T6")
    return _sheet(frames, g, "loop", pal=pal, tier=tier, mode="Loop", role="floss_loop", style=style,
                  dark_edge=ep["meta"], timeline="loop", settings=st, life=life, **ks)


# ------------------------------------------------------------------------------------------
# 6. Floss tongue (2.5 flame tongue -> Candy sugar-floss billow)
# ------------------------------------------------------------------------------------------
def _spine(base, heading, L, lean, curl, n=24):
    """A stroke that leans one way and hooks at the tip (2.5 [S]: hooked, curling tips)."""
    pts = [base]
    ds = L / (n - 1)
    for k in range(1, n):
        s = k / (n - 1)
        th = heading + lean * math.sin(math.pi * s) + curl * s ** 3
        x, y = pts[-1]
        pts.append((x + ds * math.cos(th), y + ds * math.sin(th)))
    return pts


def _stroke(v, pts, r0, taper=0.62, tip=0.0):
    """A tapering stroke; tip: the end radius as a share of r0 (a round gummy tip instead of a flame point)."""
    n = len(pts)
    radii = [max(r0 * (1 - s) ** taper * (0.9 + 0.3 * math.sin(math.pi * min(1.0, 1.8 * s))), r0 * tip, v.px(1.2))
             for s in np.linspace(0, 1, n)]
    return _polyline(v, pts, radii), radii


def _base_eater(v, ero, rise, sgn):
    """The tongue's erosion (2.5 [A] 121#2: the lobes curl into crescents and rise): three overlapping discs below
    the base whose tops sweep upward, so every remaining piece has a concave underside and hooked horns."""
    Re = 0.46
    h = -0.62 + rise - Re + 0.10 + 1.30 * ero ** 1.25
    d = None
    for k, dx in enumerate((-0.34, 0.0, 0.34)):
        e = px.circle(v.X, v.Y, Re * (0.9 if k != 1 else 1.0), dx * sgn, h - (0.10 if k != 1 else 0.0))
        d = e if d is None else np.minimum(d, e)
    return np.minimum(d, v.Y - h)                  # and everything below the discs' centres


TONGUE_R0 = 0.31                # the main tongue's root radius (shape units): chubby floss, not a flame blade
TONGUE_TIP = 0.34               # its round gummy tip (x the root radius)
TONGUE_SECOND = (0.64, 0.80)    # the second tongue's length / the main one's (judge round 2: >= 0.6 of its height)
TONGUE_STROKE = 0.85            # the strokes' and base lobes' radius (x r0): the tongues, not the base, carry the mass
TONGUE_INK = 0.21               # the tongue's ink share cap and its underside shade: a thin tongue is mostly edge, so
TONGUE_SHADE = 0.08             # both are narrower than a puff's (T2 bandTop >= 0.60 at the baked Size)


class _Tongue:
    """The floss tongue's seeded layout (2.5 [S] Fire-03: several hooked tongues from one base with deep V notches;
    121#2 [A]: the lobes curl and rise). 2-3 tongues from spread roots that never cross: the main one rises almost
    straight, bends in an S and hooks at the tip; the second (0.64-0.80 of its length, its own round tip) leans
    further out on the other root, so the V between them opens from the base; a notch cutter keeps the V's root
    >= NOTCH_PX gameplay px open (judge round 2 major 5: the notch was a 1.4-2.2 px crack and the tongue read as one
    hooked horn; the round-2 second tongue crossed the main one and the cutter planed it into a fin). The whole
    layout tilts by a seeded lean, the base has 3-4 lobes; the licks vary in size and curl."""

    def __init__(self, seed, licks):
        rng = np.random.default_rng(seed + 3)
        self.sgn = float(rng.choice((-1.0, 1.0)))
        self.n_t = 3 if rng.random() < 0.5 else 2
        self.second = rng.uniform(*TONGUE_SECOND)
        self.tilt = rng.uniform(-0.20, 0.20)               # the whole layout's lean (rad)
        self.a_main = rng.uniform(-0.08, 0.10)             # the main tongue's heading off vertical (toward the second)
        self.a_second = rng.uniform(0.38, 0.58)            # ... the second's, further out: the V opens
        self.gap = rng.uniform(0.36, 0.52)                 # the two roots' spacing (shape units)
        self.c_main = rng.uniform(0.9, 1.6)                # the tip hooks (rad over the length)
        self.c_second = rng.uniform(0.3, 0.9)
        self.lean_m = rng.uniform(0.10, 0.26)              # the main tongue's S bend
        self.r2 = rng.uniform(0.72, 0.88)                  # the second's root radius (x the main one's)
        self.licks = []
        for q in range(licks):
            self.licks.append(dict(size=rng.uniform(0.55, 1.0) * (0.85 - 0.2 * q), side=(-1) ** q * rng.uniform(0.5, 1.0),
                                   along=0.10 + 0.17 * q + rng.uniform(-0.03, 0.05), curl=rng.uniform(1.4, 2.6) * rng.choice((-1, 1)),
                                   lean=rng.uniform(-0.35, 0.35), born=rng.uniform(0.0, 0.25)))
        self.base = [(dx + rng.uniform(-0.06, 0.06), rng.uniform(-0.05, 0.05), rr * rng.uniform(0.85, 1.05))
                     for dx, rr in ((-0.62, 0.62), (0.0, 0.78), (0.60, 0.58))]
        if rng.random() < 0.5:                             # a fourth, outer base lobe on one side
            self.base.append((float(rng.choice((-1, 1))) * rng.uniform(0.95, 1.1), -0.14, rng.uniform(0.36, 0.48)))
        self.notch = 0.0                    # the V notch's open width in shape units (set by the generator)

    def sd(self, v, L, r0, sig, rise, lick_u, lick_min):
        s = self.sgn
        by = -0.62 + rise
        ct, st = math.cos(self.tilt), math.sin(self.tilt)
        rot = (lambda x, y: (x * ct - (y - by) * st, by + x * st + (y - by) * ct))   # the layout's lean about the base
        rs = TONGUE_STROKE * r0
        d = None
        for (dx, dy, rr) in self.base:
            cx, cy = rot(dx * r0 * s, by + dy * r0)
            b = px.circle(v.X, v.Y, rs * rr, cx, cy)
            d = b if d is None else px.smooth_union(d, b, 0.02)
        up = math.pi / 2 + self.tilt
        roots = [rot(0.5 * self.gap * s, by + 0.05), rot(-0.5 * self.gap * s, by + 0.02), rot(0.62 * s, by - 0.02)]
        heads = [up + self.a_main * s, up + self.a_second * s, up - 0.55 * s]
        lengths = [L, L * self.second * (1 + 0.10 * sig), L * 0.42]
        radii = [rs, rs * self.r2, rs * 0.65]
        leans = [-self.lean_m * s * (1 + 0.4 * sig), -0.10 * s, 0.10 * s]
        curls = [self.c_main * s * (1 + 0.5 * sig), self.c_second * s * (1 + 0.4 * sig), -1.0 * s]
        spines = []
        for k in range(self.n_t):
            sp = _spine(roots[k], heads[k], lengths[k], leans[k], curls[k])
            dk, _ = _stroke(v, sp, radii[k], taper=0.85, tip=TONGUE_TIP)
            d = px.smooth_union(d, dk, 0.02)
            spines.append(sp)
        # notch cutters: a wedge from each notch root out between the neighbouring tongues keeps the V open
        for k in range(1, self.n_t):
            a, b = spines[0], spines[k]
            m = min(len(a), len(b)) // 3
            rx, ry = 0.5 * (a[4][0] + b[4][0]), 0.5 * (a[4][1] + b[4][1])
            ex, ey = 0.5 * (a[m][0] + b[m][0]), 0.5 * (a[m][1] + b[m][1])
            dx, dy = ex - rx, ey - ry
            nrm = math.hypot(dx, dy) or 1.0
            ex, ey = rx + dx / nrm * 0.8, ry + dy / nrm * 0.8
            hw = 0.5 * self.notch
            d = px.subtract(d, px.tapered(v.X, v.Y, (rx, ry), (ex, ey), max(hw, v.px(1.0)), hw + NOTCH_FLARE))
        (xa, ya), (xb, yb) = spines[0][-4], spines[0][-1]
        hx, hy = xb - xa, yb - ya
        hl = math.hypot(hx, hy) or 1.0
        hx, hy = hx / hl, hy / hl
        for lk in self.licks:
            if lick_u < lk["born"]:
                continue
            u = (lick_u - lk["born"]) / (1 - lk["born"])
            rl = r0 * 0.40 * lk["size"] * (1 - 0.55 * u)
            if rl < lick_min:
                continue
            along = lk["along"] + 0.25 * u
            lx = xb + hx * along - hy * lk["side"] * 0.11 * s
            ly = yb + hy * along + hx * lk["side"] * 0.11 * s + 0.10 * u
            sp = _spine((lx, ly), math.atan2(hy, hx) + lk["lean"], rl * 3.0, 0.0, lk["curl"], n=8)
            dl, _ = _stroke(v, sp, rl, taper=0.9, tip=0.3)
            d = np.minimum(d, dl)
        return d


def _flame(pal):
    """True when a palette's body is an amber / orange / peach flame hue (Candy has no fire: 2.5, 6.3)."""
    if pal is None:
        return False
    h = _hue(pal["body"])
    return FLAME_HUES[0] <= h <= FLAME_HUES[1]


@generator("floss_tongue", lint="crisp", layout="4x4", roles=("flame tongue -> floss billow", "aura body", "rising lick"))
def floss_tongue(seed: int = 1, size: int = 1024, layout: str = "4x4", style: str = "floss", tier: str = "mythic",
                 studs: float = 2.0, edge: str = "auto", licks: int = 2):
    """A OneShot tongue (2.5 [S][A] after Fire-03 and 121#2, turned into a sugar-floss billow for Candy, 6.3):
    2-3 chubby tongues of different heights with round gummy tips rise from a lobed floss base, each curling away
    from its neighbour; the second is 0.64-0.80 of the main one's length; every V notch is cut open to the edge at
    >= 3.5 gameplay px at the declared Size (_Tongue). A small bud (frame 0, area <= 0.2 of the peak), growth over
    frames 0-4, then it stretches and its tips curl further, a scalloped bowl eats it from below into rising
    crescents, the licks drift up and shrink, and the last used frame keeps specks before the empty tail.
    styles: floss (Candy: 3 flat bands, body + underside shade + a crescent highlight), haloed (121#2's colour
    recipe in a candy hue: a cream-pale core, the saturated tier colour along the underside, the ink band, and a
    3-5 px glow painted outside; lint kind haloed). A haloed tongue in an amber, orange or peach hue (12-58 degrees)
    is refused: it is fire (judge round 2 major 5; 2.5, 6.3). The dark edge: the baked ink band (tongue cap
    EDGE['tongue'], lowered to the peak's own T2 cap at TONGUE_INK: baked from about Size 3.2-3.9, meta
    dark_edge.baked_from; a baked tongue wants a 1024 sheet, where the 4-texture-px band minimum stays under the
    cap); below that Size a 1.25x twin (the licks drift off it: the band is the better edge, so draw tongues big). layout: 4x4 only (a 2x2 has no room for the growth, the
    curl and the erosion). Settings: 4x4 OneShot 0.5-0.7 s (32-23 fps), StartRandom allowed."""
    g, cell = _grid(layout, size, oneshot=True)
    if g != 4:
        raise ValueError("layout: the floss tongue is a 4x4 sheet (2.5: growth over frames 0-4, the curl, then the "
                         "erosion; a 2x2 keeps one eroded frame and fails T5.decaySpan)")
    if style not in ("floss", "haloed"):
        raise ValueError("style must be floss or haloed")
    if not 0 <= licks <= 3:
        raise ValueError("licks must be 0-3 (2.5: 1-4 detached licks; more reads as sparks)")
    _edge_args(studs, edge)                               # the plan itself needs the drawn peak's cap (below)
    pal = _palette(tier)
    if style == "haloed" and _flame(pal):
        raise ValueError(f"tier {tier!r} with style haloed: a pale core, a saturated band and a glow in hue "
                         f"{_hue(pal['body']):.0f} is an amber flame, and Candy has no fire (PLAYBOOK 2.5, 6.3; judge "
                         "round 2 major 5). Use a candy hue (mythic, epic, rare, clover, or a pink / violet / mint "
                         "'#RRGGBB') or style floss")
    tg = _Tongue(seed, licks)
    n = g * g
    used = n - max(1, round(n / 16))
    peak = max(1, round(0.27 * (used - 1)))                  # 2.5: grows over frames 0-4 of 16

    def params(i):
        gr = float(px.ease_out(i / peak, GROW_EASE)) if i < peak else 1.0
        u = max(0.0, (i - peak) / max(used - 1 - peak, 1))          # 0 at the peak .. 1 at the last used frame
        sig = float(np.clip(u / 0.6, 0, 1))                         # stretch and curl
        ero = float(np.clip((u - 0.2) / 0.8, 0, 1))                 # the crescents
        prm = dict(L=1.15 * (0.18 + 0.82 * gr) * (1 + 0.18 * sig), r0=TONGUE_R0 * (0.25 + 0.75 * gr) * (1 - 0.22 * sig),
                   sig=sig, rise=0.08 * sig + 0.14 * ero, lick_u=u if i >= peak - 1 else -1.0,
                   lick_min=max(0.02, 2.5 / (cell / 2)))
        return prm, ero

    glow_u = 2.6 * _glow_px(cell) / (cell / 2) if style == "haloed" else 0.0
    fit, ox, oy = _fit_box(lambda v, i: tg.sd(v, **params(i)[0]), range(used), reach=px.SPAN - 0.02 - glow_u)
    tg.notch = NOTCH_PX / (float(studs) * px.GAMEPLAY_PPS) / fit   # >= 3.5 gameplay px open, in shape units
    shape_cap = _ink_cap(lambda c: c.field_sd(tg.sd(_View(c, fit, ox, oy), **params(peak)[0]) * fit),
                         EDGE["tongue"][0], TONGUE_INK, canvas=True)   # thin tongues: T2 caps the band
    ep = _edge(studs, "tongue", edge, shape_cap)
    rim = ep["rim"]
    w = _clean_limits(rim, cell)

    def eroded(c, i, k):
        prm, ero = params(i)
        v = _View(c, fit, ox, oy)
        sd = tg.sd(v, **prm) * fit
        if ero > 0:
            sd = px.subtract(sd, _base_eater(v, ero * k, prm["rise"], tg.sgn) * fit)
        return _clean(c, sd, *w)

    cp = px.Canvas(min(cell, 112))
    full = max(float((cp.lo(eroded(cp, peak, 1.0)) <= 0).sum()), 1.0)
    k_ero = px.solve_area(lambda k: float((cp.lo(eroded(cp, used - 1, k)) <= 0).sum()) / full, [TONGUE_AREA_TAIL], 0.3, 1.2)[0]
    order = [peak] + [i for i in range(n) if i != peak]
    frames, ks = [None] * n, {}
    for i in order:
        c = px.Canvas(cell)
        if i >= used:
            frames[i] = px.Tex.empty(cell, colour=pal is not None)
            continue
        sd = eroded(c, i, k_ero)
        if style == "floss":
            tn = _toon(c, sd, rim, shade=TONGUE_SHADE, highlight=0.035, hl_style="crescent",
                       shade_k=ks.get("shade_k"), hl_k=ks.get("hl_k"), rim_min=ep["rim_min"])
            ks.setdefault("shade_k", tn.meta["shade_k"])
            ks.setdefault("hl_k", tn.meta["hl_k"])
            frames[i] = tn.grey({"rim": GREY_RIM}) if pal is None else tn.color(pal)
        else:
            gr = float(px.ease_out(i / peak, GROW_EASE)) if i < peak else 1.0
            frames[i] = _haloed_frame(c, sd, rim, ep["rim_min"], pal, ks, glow=0.4 + 0.6 * gr)   # the glow swells in with the bud
    if frames[used - 1].alpha.max() < 0.5:                  # the last used frame keeps specks (2.5: gone at 15)
        frames[used - 1] = frames[used - 2]
    st, life = _settings(layout, "OneShot", g, life=[0.5, 0.7], rule="PLAYBOOK 2.5, T6")
    lint = "haloed" if style == "haloed" else "crisp"
    notch_px = round(float(tg.notch * fit * float(studs) * px.GAMEPLAY_PPS), 2)
    return _sheet(frames, g, lint, pal=pal, tier=tier, role="floss_tongue", style=style, dark_edge=ep["meta"],
                  used=used, timeline="pop", tongues=tg.n_t, second=round(tg.second, 3),
                  notch={"gameplay_px": notch_px, "rule": "judge round 2 major 5: the V notch >= 3 gameplay px open"},
                  settings=st, life=life, **ks)


def _glow_px(cell):
    """The painted glow's width: GLOW_PX at a 256 px frame (121#2's), scaled with the frame, >= 2 px."""
    return max(2.0, GLOW_PX * cell / 256)


def _haloed_frame(c, sd, rim, rim_min, pal, ks, glow=1.0):
    """121#2's colour recipe on one frame, in a candy hue: a cream-pale core, the saturated tier colour along the
    underside, the ink band, a painted glow outside in the saturated tier colour."""
    tn = _toon(c, sd, rim, shade=0.18, highlight=0.0, shade_k=ks.get("shade_k"), rim_min=rim_min)
    ks.setdefault("shade_k", tn.meta["shade_k"])
    if pal is None:
        cols, grey = {"rim": GREY_RIM, "body": 0.95, "shade": 0.62}, True
        glow_c = 0.62
    else:
        sat = _saturate(pal["body"], 1.2)
        cols, grey = {"rim": px.INK, "body": _lighten(pal["body"], 0.66), "shade": sat}, False
        glow_c = px.hex_rgb(sat)
    core = _mix(c, tn.weights, tn.alpha, cols, grey)
    glow_w = c.px(_glow_px(c.w))                                     # 2.5: a 3-5 px soft rim glow outside
    ga = c.down(GLOW_A * glow * np.exp(-(np.clip(sd, 0, None) / glow_w) ** 2) * (sd > 0))
    A = tn.alpha + (1 - tn.alpha) * ga
    if grey:
        v = (core.value * tn.alpha + glow_c * (1 - tn.alpha) * ga) / np.maximum(A, 1e-6)
    else:
        v = (core.value * tn.alpha[..., None] + glow_c * ((1 - tn.alpha) * ga)[..., None]) / np.maximum(A, 1e-6)[..., None]
    A = np.where(A < 0.5 / 255, 0.0, A)
    meta = dict(core.meta, kind="sprite")
    if not grey:
        meta["palette"] = dict(cols, glow=px.rgb_hex(glow_c))
    return px.Tex(np.clip(v, 0, 1).astype(np.float32), A.astype(np.float32), meta)


# ------------------------------------------------------------------------------------------
# 7. Lollipop orb: the striped sphere loop (2.19)
# ------------------------------------------------------------------------------------------
@generator("lolli_orb", lint="loop", layout="4x4", mode="Loop", roles=("striped sphere", "lollipop orb", "orb body"))
def lolli_orb(seed: int = 1, size: int = 1024, layout: str = "4x4", style: str = "swirl", tier: str = "mythic",
              studs: float = 2.0, edge: str = "auto", stripes: int = 5, stripe_share: float = 0.5,
              gap_alpha: float = 0.25):
    """A no-mesh lollipop orb (2.19 [A] after 25#5, where the stripes ARE the alpha): opaque candy stripes roll
    across a sphere of translucent candy glass (gap_alpha 0.12-0.28 of a deep tier tint, below measure's 0.3
    cut), inside a baked ink limb ring. Every stripe is a swoosh: fat where the sphere faces the viewer, and it
    narrows to a point before the limb ring and before the pole (its width runs linearly to zero where its envelope
    falls to ORB_END: no square cut at the ring, no hairline to the pole; judge round 2 minor 8). The glass beyond
    the terminator is a deeper shade, so the ball reads round. styles: swirl (a helix of `stripes` turns round a
    tilted axis: the lollipop), bands (`stripes` pairs of beach-ball segments round the same axis). One loop turns
    the ball by ORB_TURNS stripe spacings, so the sheet closes. Stripes are a pale tier tint (never cream, T2
    near-white <= 0.10) with a flat shade band on the sphere's dark side and a highlight along each stripe's lit
    edge in the lit half. stripe_share: the stripes' share of the disc (0.3-0.65; 25#5 measures 0.48), reached only
    as far as ORB_WK_MAX lets the stripes widen without merging (meta stripe_share_drawn). The dark edge: the ink limb
    ring at ORB_RING_PX (2.5) px at gameplay, capped at EDGE['orb'] of the frame (a ring 2 px on phone_small was a
    fifth of the disc and failed T2 against the stripes); phone-first orbs add the dark disc behind
    (dark_edge.phone_twin). Below the Size where the capped ring is 2 px at gameplay a dark disc (soft.sugar_dot
    style flat, 1.2x, ink) sits behind as the orb's dark body (Love Orb [S]). measure reads the ring at about half
    its width (the glass inside is under its solid cut): dark_edge.measure_note. Settings: Loop at 16-20 fps."""
    g, cell = _grid(layout, size)
    if style not in ("swirl", "bands"):
        raise ValueError("style must be swirl or bands")
    if not 3 <= stripes <= 7:
        raise ValueError("stripes must be 3-7 (judge round 1: >= 4 tapered stripes read as a striped sphere)")
    if not 0.3 <= stripe_share <= 0.65:
        raise ValueError("stripe_share must be 0.3-0.65 (25#5: 0.48)")
    if not 0.12 <= gap_alpha <= 0.28:
        raise ValueError("gap_alpha must be 0.12-0.28: under measure's 0.3-0.7 edge band (a glass at 0.4 read as a slow "
                         "edge, T1) and its 0.5 core cut, so the stripes are the shape")
    if edge not in ("auto", "baked"):
        raise ValueError("the orb's dark edge is its baked limb ring (plus a dark disc behind at small Sizes): "
                         "edge auto or baked")
    studs = float(studs)
    if studs <= 0:
        raise ValueError("studs must be > 0 (the particle Size the texture is drawn for)")
    cap = EDGE["orb"][0]
    d = _drawn(studs)
    rim = min(cap, max(RIM_FLOOR, ORB_RING_PX / d["gameplay"]))  # T2: a phone-2-px ring outweighed the stripes
    pal = _palette(tier)
    rng = np.random.default_rng(seed)
    tilt = math.radians(rng.uniform(22, 36) * rng.choice((-1, 1)))
    lean = math.radians(rng.uniform(10, 20))                      # the pole stays near the limb
    ax = np.array([-math.sin(tilt) * math.cos(lean), math.cos(tilt) * math.cos(lean), math.sin(lean)])
    e1 = np.cross(ax, [0.0, 0.0, 1.0])
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(ax, e1)
    R = 0.86
    L3 = np.array([-0.55, 0.70, 0.62])
    L3 /= np.linalg.norm(L3)
    n = g * g
    cols = ({"stripe": 0.95, "shade": 0.95 * px.SHADE_RATIO, "highlight": 1.0, "glass": 0.55, "glass_dark": 0.40,
             "rim": GREY_RIM}
            if pal is None else
            {"stripe": _lighten(pal["body"], 0.45), "shade": _lighten(pal["body"], 0.12), "highlight": _lighten(pal["body"], 0.85),
             "glass": _deepen(pal["body"], 0.5), "glass_dark": _deepen(pal["body"], 1.0), "rim": px.INK})
    Ri = R - 2 * rim                                              # the ring's inner edge

    def field(c, t, wk):
        nx, ny = c.X / R, c.Y / R
        nz = np.sqrt(np.clip(1 - nx * nx - ny * ny, 0, 1))
        h = nx * ax[0] + ny * ax[1] + nz * ax[2]
        phi = np.arctan2(nx * e2[0] + ny * e2[1] + nz * e2[2], nx * e1[0] + ny * e1[1] + nz * e1[2])
        psi = (math.pi * stripes * h + phi if style == "swirl" else 2 * stripes * phi) + ORB_TURNS * 2 * math.pi * t
        crest = np.abs(np.mod(psi - math.pi / 2 + math.pi, 2 * math.pi) - math.pi)   # phase distance to a stripe's spine
        rr = np.hypot(c.X, c.Y) / (Ri - c.px(2.0))                    # 1 two px inside the ring: the stripes end there
        nzi = np.sqrt(np.clip(1 - rr * rr, 0, 1))
        limb = np.clip((nzi ** ORB_TAPER - ORB_END) / (1 - ORB_END), 0, 1) ** ORB_ENV_POW   # fat facing us, a point
        pole = np.clip((1 - (np.abs(h) / 0.80) ** 2 - ORB_POLE) / (1 - ORB_POLE), 0, 1)    # before the ring; linear
        env = limb * pole                                                   # to the pole: a V point, no hairline
        return crest - math.pi * wk * env + ORB_EPS, nx, ny, nz   # half-width ~ env: linear to a V point (a sin
        #                  threshold thinned as sqrt(env): hairline tails; ORB_EPS drops the zero-width spine line)

    probe = px.Canvas(96)

    def stripes_fit():
        disc = probe.lo(px.circle(probe.X, probe.Y, Ri)) <= 0
        share_of = (lambda k: float(((probe.lo(field(probe, 0.0, k)[0]) <= 0) & disc).sum()) / max(int(disc.sum()), 1))
        k = _bisect(share_of, stripe_share, 0.05, ORB_WK_MAX)   # capped: past it the fat middles merge into one blob
        return k, share_of(k)

    wk, drawn_share = stripes_fit()
    q = math.sqrt((1 - ORB_INK) / ((1 - ORB_INK) + ORB_INK * drawn_share))   # the ring's inner / outer radius at which
    ring_cap = R * (1 - q) / 2                                               # the ring is ORB_INK of the solid (T2)
    if rim > ring_cap:
        rim = ring_cap
        Ri = R - 2 * rim
        wk, drawn_share = stripes_fit()
    cap = min(cap, round(ring_cap, 4))
    drawn_share = round(drawn_share, 3)
    rpx = {k: round(rim * v, 2) for k, v in d.items()}
    disc_from = GAME_EDGE_PX / (cap * 2 * px.GAMEPLAY_PPS)
    em = {"mode": "baked", "studs": studs, "drawn_px": {k: round(v, 1) for k, v in d.items()}, "cap": cap,
          "rim": round(rim, 4), "rim_px": rpx, "outline_px": round(rim * cell, 2),
          "baked_from": round(disc_from, 3), "phone_from": round(PHONE_EDGE_PX / (cap * 2 * px.PHONE_PPS), 3),
          "rule": f"PLAYBOOK 0.6, R3, 2.19: the ink limb ring, {ORB_RING_PX} px at gameplay at this Size (capped by T2)",
          "measure_note": "measure's baked-band width reads this ring at about half (the glass inside it is under the "
                          "0.5 solid cut, so the band is measured from both sides): the ring is rim_px as declared"}
    if rpx["phone_small"] < PHONE_EDGE_PX - 1e-6:
        em["phone"] = (f"the limb ring is {rpx['phone_small']} px on phone_small: for phone-first orbs draw it at Size >= "
                       f"{em['phone_from']}, or put the dark disc behind it (dark_edge.phone_twin)")
        em["phone_twin"] = dict(_twin("dot", studs, ratio=1.2), texture="soft.sugar_dot(style='flat'): a dark disc")
    if rpx["gameplay"] < GAME_EDGE_PX - 1e-6:
        em["twin"] = dict(_twin("dot", studs, ratio=1.2), texture="soft.sugar_dot(style='flat'): a dark disc, not this file",
                          why=f"below Size {disc_from:.2f} the limb ring is under 2 px at gameplay ({rpx['gameplay']} px): "
                              "a dark body behind the glass carries the read (Love Orb [S]); a same-file twin would "
                              "misregister the stripes")
        em["mode"] = "baked+disc"
    frames, ks = [], {}
    L2 = np.asarray(px.LIGHT) / np.linalg.norm(px.LIGHT)
    for i in range(n):
        t = i / n
        c = px.Canvas(cell)
        sph = px.circle(c.X, c.Y, R)
        f, nx, ny, nz = field(c, t, wk)
        st_sd = np.maximum(c.field_sd(f), sph + 2 * rim)
        st_sd = px.clean(c, st_sd, c.px(1.5), c.px(3.0) ** 2)            # no sub-pixel stripe crumbs
        a_sph = c.cov(sph)
        a_st = c.cov(st_sd)
        a_in = c.cov(sph + 2 * rim)
        lam = nx * L3[0] + ny * L3[1] + nz * L3[2]
        sh = a_st * c.cov(lam + ORB_SHADE_LAM, 3.0)
        k_hl = ks.get("hl_k", 0.06)
        edge_hl = a_st * (1 - c.cov(c.shift(st_sd, -k_hl * L2[0], -k_hl * L2[1]))) * c.cov(0.45 - lam, 3.0)
        hl = np.minimum(edge_hl, a_st - sh)
        w_rim = np.clip(a_sph - a_in, 0, 1)
        w_st = np.clip(a_st - sh - hl, 0, 1)
        g_all = np.clip(a_in - a_st, 0, 1) * gap_alpha
        dark = c.cov(lam - ORB_TERM, 3.0)                                # the glass's terminator band
        w_gd = g_all * dark
        w_glass = g_all - w_gd
        alpha = w_rim + a_st + g_all
        weights = {"rim": c.down(w_rim), "stripe": c.down(w_st), "shade": c.down(sh), "highlight": c.down(hl),
                   "glass": c.down(w_glass), "glass_dark": c.down(w_gd)}
        frames.append(_mix(c, weights, c.down(alpha), cols, pal is None, kind="sprite"))
        ks.setdefault("hl_k", k_hl)
    st, life = _settings(layout, "Loop", g, fps=(16, 20), rule="PLAYBOOK 2.19, T6 (judge round 1: 12 fps failed T6)")
    meta = {"role": "lolli_orb", "style": style, "dark_edge": em, "timeline": "loop", "stripes": stripes,
            "stripe_share": stripe_share, "stripe_share_drawn": drawn_share, "gap_alpha": gap_alpha}
    if pal is not None:
        meta["palette"] = dict(cols)
    return _sheet(frames, g, "loop", pal=pal, tier=tier, mode="Loop", settings=st, life=life, **meta)
