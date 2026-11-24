"""Gate thresholds and tolerances shared by vfxcheck.py and vfxpreview.py.

Every number here is quoted in references/gates.md (and the class caps in SKILL.md). Change it
there and here or not at all, and never change a number to make a failing texture or effect pass
(SKILL.md, stop rule). Every threshold and allowance the tools apply is a named constant below,
with the gate it belongs to; the only literals left in the tools are unit conversions (sRGB,
Rec.709 luma) and image-processing kernels.
"""
import sys

sys.dont_write_bytecode = True       # the skill folder syncs over Google Drive: no __pycache__

# ---- Texture gates (T) -------------------------------------------------------------------
POW2_SIDES = (8, 16, 32, 64, 128, 256, 512, 1024)   # T1: every side is one of these
MAX_SIDE = 1024                                      # T1
BORDER_FRAC = 0.03                                   # T2: transparent ring = max(2 px, 3 % of side)
BORDER_MIN_PX = 2                                    # T2
SPAN_MIN, SPAN_MAX = 0.45, 0.90                      # T3: content bbox / canvas (sprites, frames)
ALIAS_MAX = 0.10                                     # T4: share of edge steps that jump 0 -> 1 in one px
FRINGE_DARK = 0.20                                   # T5: an edge block that mips darker than it should by this much ...
FRINGE_MAX = 0.01                                    # T5: ... on more than 1 % of the edge blocks = fail
FRINGE_MIP_CELL_BLOCKS = 8                           # T5: checked at every mip level down to cell / 8 px blocks (a
                                                     #     sprite shown at 16-64 px on a phone uses mips 2-4)
GREY_SPREAD = 6                                      # T6: max(R,G,B) - min(R,G,B) on a tint texture (0-255)
FLIPBOOK_GRIDS = {"2x2": 2, "4x4": 4, "8x8": 8}      # T7
REGISTRATION_MAX = 0.08                              # T7: frame centroid offset / cell side
ONESHOT_END_AREA = 0.25                              # T7: last frame area / largest frame area
FB_FULL = 0.90                                       # T7: a frame at >= 90 % of the largest area is "full"
FB_GROW_MAX = 0.35                                   # T7: OneShot frames before the first full frame <= 35 %
FB_BREAK_MIN = 0.40                                  # T7: OneShot frames after the last full frame >= 40 %
FB_STEP_MIN = 2.0                                    # T7: neighbouring animated frames differ by >= 2/255 mean alpha
STRIP_SEAM_FACTOR = 2.0                              # T8: wrap-around step <= 2x the mean row step + 1/255
MAX_FILE_BYTES = 1 << 20                             # T9: 1 MiB
DETAIL_MIN_PX = 1.0                                  # T10: thinnest outline / arm / gap >= 1 px on phone_small
DETAIL_PCT = 10                                      # T10: "thinnest" = 10th percentile of the local width
DETAIL_ALPHA = 0.5                                   # T10: the shape is alpha >= 0.5
DETAIL_INK_LUMA = 0.45                               # T10 colour textures: the darkest tone is an outline when its luma <= 0.45 ...
DETAIL_INK_BAND = 0.10                               # T10: ... and the outline = luma within 0.10 of that darkest tone
DETAIL_INK_GREY = 0.42                               # T10 tint textures: the outline = grey <= 0.42
HALO_ALPHA_MAX = 0.40                                # T11: generator-enforced
HALO_SPAN_MAX = 0.20                                 # T11: halo radius / full span
GLOW_CORE_MAX = 0.20                                 # T12: alpha >= 0.95 core radius / glow radius
GLOW_END_MAX = 0.90                                  # T12: glow reaches alpha 0 by 90 % of the half side
GLOW_CORE_ALPHA = 0.95                               # T12: the "opaque core" is alpha >= 0.95
MAGNIFY_MAX = 2.0                                    # T13: display px at the 1080p capture / texture (cell) px
CAPTURE_REF_W = 1920                                 # T13: the promo clips are recorded 1920 px wide (1080p)
FRAME0_AREA_MIN = 0.20                               # T14: flipbook frame 0 area >= 20 % of the largest frame
RAYS_CENTRE_R = 0.15                                 # T15: rays keep alpha 0 within 15 % of the half side
RING_GAP_SOLID = 128                                 # T16: in a OneShot ring's last frame, an angle whose radial max
RING_GAP_ALPHA = 8                                   #     alpha is < 128 is a gap; >= 90 % of the gap angles hold
RING_GAP_SHARE_MIN = 0.90                            #     alpha <= 8 (no hairline of the rim joins the arcs)
RAYS_FADE_MAX = 0.5                                  # T17: along every ray, alpha at 90 % of its reach <= 0.5 x its
RAYS_TIP_PROBE = 0.90                                #      alpha at 50 % (a soft ramp to the tip: light, not a petal) ...
RAYS_TAPER_MAX = 1.0                                 #      ... and its width at 80 % of its reach <= its width at 50 %
NEST_TOL = 16                                        # T7 nesting: a later frame may exceed the earlier by 16/255 alpha ...
NEST_MAX = 0.02                                      # ... on at most 2 % of the pair's visible pixels (blended flipbooks)
DETAIL_OPAQUE_FRAC = 0.80                            # T10: judged over the stretch where opacity >= 80 % of its peak ...
DETAIL_SIZE_PCT = 50                                 # ... at the Size it shows for at least half of that time (the median; a
                                                     #     brief size spike cannot pass, a short pop-in cannot fail); a ground
                                                     #     ring (VelocityPerpendicular) at the thickness it has over at least
                                                     #     half of its ellipse: x sqrt((1 + ground_squash^2) / 2)
HALO_AA_PX = 2                                       # T11: skip 2 px of anti-aliased edge before reading the halo
# thresholds inside the texture measurements (T2-T7)
SPAN_ALPHA = 2                                       # T3: a pixel counts as content when alpha > 2/255
ALIAS_LO, ALIAS_HI = 2, 253                          # T4: a "hard" edge step goes from <= 2/255 to >= 253/255 alpha
FRINGE_EDGE_LO, FRINGE_EDGE_HI = 0.02, 0.98          # T5: a mip block is an edge block when its mean alpha is 2-98 %
PREMULT_CORR, PREMULT_SLOPE = 0.9, 0.5               # T5: premultiplied when edge luma follows alpha (corr > 0.9,
                                                     #     slope > 0.5 x the opaque luma)
EMPTY_FRAME_MAX = 8                                  # T7: a frame whose alpha never exceeds 8/255 is empty

# ---- protex texture gates (PX): scripts/protex/measure.py, run by `vfxcheck.py textures` -----
# A protex texture (PNG chunk vfx:tool "protex" from protex.core.save, a manifest entry whose gen is
# "protex:<family>.<name>", or a manifest entry with a `measure` object) also gets the PX group: one row
# per protex.measure gate, "PX.<gate id>" (PX.T1.edgeRise, PX.T5.frame0, PX.margin, ...), measured at the
# settings the texture ships at (vfx:measure / vfx:settings chunks; a manifest `measure` object overrides:
# grid, kind, life, timescale, tint, axis, cells). PASS/FAIL count like any gate; CHECK (recipe side: the
# Size-curve pin of a decay sheet, fps without a Lifetime) and N/A rows print n/a with the reason.
PX_TOOL = "protex"                                   # the vfx:tool chunk value
PX_GEN_PREFIX = "protex:"                            # a manifest entry's gen
PX_MEASURE_KEY = "measure"                           # a manifest entry's lint_file overrides
PX_PREFIX = "PX."                                    # row ids: PX.<protex.measure gate id>
PX_GATES = {                                         # protex.measure thresholds (PLAYBOOK 1.A; calibrated 2026-09-28 on
                                                     # the 76 library atlases; protex.measure.GATES is this dict)
    "atlas": {"edgeRisePx": 2.6, "edgeRisePct": 2.0, "solidCore": 0.75, "bandTop": 0.60, "band3": 0.88, "haloExtPct": 20.0},
    "png": {"edgeRisePct": 2.0, "solidCore": 0.75, "bandTop": 0.60, "band3": 0.88, "haloExtPct": 20.0},
    "T2": {"nearWhite": 0.10, "nearWhiteRGB": 235, "greySpread": 6, "greyShare": 0.99},
    "T5": {"peakFrac": 0.50, "first80Frac": 0.35, "f0AreaPop": 0.20, "keep": 0.75, "decaySpan": 0.45,
           "iouLo": 0.15, "iouHi": 0.90, "lastAreaMax": 0.30, "loopCV": 0.20, "loopIouMax": 0.90},
    "T6": {"fpsMin": 16, "fpsMax": 60},
    "T7": {"clipExtent": 0.99},
    "margin": {"extentMax": 0.96},   # [Choice]: 9 of 13 pro crisp sheets reach 0.97-0.99; not pooled in calibration
    "edgeFrames": {"emptyArea": 0.02},
    "T3": {"taperMin": 2.0},        # PLAYBOOK T3 [L]: stroke shapes taper, P90 width >= 2 x the median (mesh strands 2.1-3.1)
    "T8": {"seamFactor": 2.0},      # vfxcheck T8: the wrap step <= 2 x the mean step + 1/255 (strips)
    # PX.rimPx (lead decision 2026-09-29): the dark edge (a baked rim, the rim or outline file beside it, or the
    # outline the sidecar declares) measured at the Size the texture declares, drawn 2 x Size wide at `pps` px per
    # stud (PLAYBOOK 0.3: 22.4 gameplay, 11.4 phone_small). FAIL under minPx at gameplay unless the sidecar declares
    # an outline twin at twinScale x (PLAYBOOK 0.3 / 0.6: rim >= 2 / (44.8 x Size) of the frame, i.e. the 2 px
    # target; below Size 1.0 a twin at 1.2-1.35x carries the edge). A baked band is the dark (Rec.601 luma <=
    # darkLuma) part of the solid shape (alpha >= solidAlpha) joined to its outline, counted when it covers
    # >= edgeShare of the outline pixels.
    "rimPx": {"minPx": 1.0, "targetPx": 2.0, "pps": 22.4, "ppsPhone": 11.4, "darkLuma": 0.35, "solidAlpha": 0.5,
              "edgeShare": 0.5, "twinScale": [1.2, 1.35]},
    # PX.ink (g2r2, 2026-10-02) [Choice]: the dark part is an EDGE, never the body. Ink share = the dark (Rec.601
    # luma <= darkLuma) share of the solid shape (alpha >= solidAlpha), on every used frame whose area is >= minArea
    # of the peak. Evidence: the rejected v1 sparkle and confetti hold 0.60-0.74 and our "dark body" bits, needle,
    # streak and swoosh 0.65-0.81 (all four g2r2 look judges called them ink, not candy); the stickers the judges
    # kept hold 0.20-0.38. n/a for kinds soft, ink (a shape that is ink by design: a hole, a silhouette) and strip.
    "ink": {"max": 0.45, "minArea": 0.1, "darkLuma": 0.35, "solidAlpha": 0.5},
}
# On a protex texture the PX rows replace these older T checks (BUILD SPEC S3.2; the old rows still print,
# with the measured value, as n/a or with only the part that stays):
PX_SUPERSEDED = {
    "T3": "PX.margin (<= 0.96 of the half-cell; PLAYBOOK 2.2 lets needles reach 0.90-0.96)",
    "T7": "PX.T5 and PX.T6.fps",
    "T14": "PX.T5.frame0 (PLAYBOOK T5 / TM1 pin)",
    "T17": "a probe along the ray's own centreline (curved rays are legal)",
}

# ---- Restraint gates (R): caps per moment class --------------------------------------------
# ambient = a loop that runs while nothing happens; feedback = a tap, pickup, hit or landing;
# reward = a rare/epic result or a purchase; cinematic = legendary/mythic reveal, level-up.
CLASSES = ("ambient", "feedback", "reward", "cinematic")
CLASS_CAPS = {
    #              elements  live  coverage  duration_s  flashes  ray_elems  glows  confetti
    "ambient":   dict(layers=2, live=20,  coverage=0.03, duration=None, flashes=0, rays=0, glows=1, confetti=0),
    "feedback":  dict(layers=2, live=30,  coverage=0.05, duration=0.5,  flashes=0, rays=0, glows=1, confetti=0),
    "reward":    dict(layers=3, live=120, coverage=0.15, duration=1.5,  flashes=0, rays=1, glows=1, confetti=30),
    "cinematic": dict(layers=4, live=300, coverage=0.50, duration=2.0,  flashes=1, rays=2, glows=1, confetti=60),
}
SCREEN_LIVE_MAX = 1500          # R12: all effects on screen together
RATE_MAX = 400                  # R12: per emitter (100 on mobile)
RATE_MAX_MOBILE = 100
LIFETIME_MAX = 20.0
FLIPBOOK_FPS_MAX = 30
# R3 visual mass of one element = the sum over its layers of peak Size^2 x peak opacity x texture
# fill (mean alpha of the fullest cell) x sprites alive at once (EmitCount + Rate x its emit time), so
# 40 small confetti weigh 40 pieces. It folds Riot's "smaller, fainter, fewer" secondary traits into
# one number.
SUPPORT_MASS_RATIO = 0.50       # R3: a support element weighs <= 50 % of the hero element
ACCENT_MASS_RATIO = 1.0 / 16    # R3: an accent element weighs <= 1/16 (a quarter of the size) of the hero
AMBIENT_OPACITY_MAX = 0.60      # R9: ambient peak opacity (Transparency >= 0.4)
AMBIENT_GLINT_LIVE = 8          # R9: ambient glints/sparkles per object (role "glint"); dust may reach the class cap
BACKDROP_OPACITY_MAX = 0.50     # R3: a tint-texture backdrop (rank "backdrop") peaks <= 50 % opacity (a
                                #     translucent tint mixes with what is behind it; a colour-baked
                                #     backdrop is judged by R20 instead) ...
BACKDROP_MASS_RATIO = 1.0       # R3: ... and every backdrop weighs <= 1 x the hero
SHINE_PAUSE_MIN = 2.0           # R9: a looping sweep/glint pauses >= 2 s between passes
AMBIENT_LIFETIME_MIN = 1.5      # R9: ambient particles live at least 1.5 s (slow)
AMBIENT_PULSE_HZ_MAX = 1.0      # R9: a loop pulses at most once per second
PEAK_TIME_MAX = 0.25            # R8: opacity peak within the first 25 % of a burst lifetime; measured:
                                #     burst alpha mass reaches 90 % of its peak within the first 25 %
BUSY_MAX_S = 0.30               # R8: busiest stretch (burst alpha mass >= 80 % of peak) lasts <= 0.3 s
HUE_FAMILIES_MAX = 2            # R6: saturated hue families per moment (+ white + ink)
RAINBOW_LAYERS_MAX = 1          # R6: rainbow on at most one element per moment
HUE_SAT_MIN = 0.25              # R6: a colour with HSV saturation or value < 0.25 is white/grey/ink, not a hue
HUE_FAMILY_DEG = 30.0           # R6: hues within 30 degrees are one family
RAINBOW_FAMILIES = 3            # R6: an element whose own colours span 3+ families is a rainbow element
PALETTE_DE_MAX = 12.0           # R6: every Color and colour-texture hue is within CIE76 dE 12 of a pack palette token
INK_DARK_LUM = 0.30             # R0: a texture has dark ink when > 2 % of its opaque pixels have luma < 0.30 ...
INK_DARK_L = 0.30               # ... and HLS lightness < 0.30 (a saturated dark hue shade such as #A81E5A, luma 0.25
                                # but lightness 0.39, keeps its hue at partial opacity; ink and dark greys do not)
INK_DARK_SHARE = 0.02
INK_E_MAX = 0.10                # R0: ... and then LightEmission <= 0.1 (additive ink turns into a hole)
INK_FADE_START = 0.80           # R0: ... and it stays fully opaque (ink at partial opacity is a dirty tint) until
                                # 80 % of its life: before that it grows and shrinks by Size only
FLASH_RED_MAX = 0.80            # R13: a flash is red when R / (R + G + B) >= 0.8
# A flash is a textured burst drawn at its Size behind the reward (R13); a full-screen colour wash
# tints the whole screen (a khaki or plum veil over a dim, R20 stage).
BUSY_FRAC = 0.80                # R8 busy: frames at >= 80 % of the peak burst mass
IMPACT_FRAC = 0.90              # R8 impact: the first frame at >= 90 % of the peak burst mass
CLIP_LEVEL = 250.0 / 255.0      # R7 clip: a pixel with every channel >= 250/255 is clipped white
ADDITIVE_LAYERS_MAX = 1         # R7: layers with LightEmission >= 0.5 per moment
ADDITIVE_E = 0.5
BRIGHT_SCENE_E_MAX = 0.3        # R15: LightEmission in bright/pastel world scenes
CONTRAST_MIN = 3.0              # R15: median contrast of the hero's silhouette band on phone_small
CONTRAST_BAND_PX = 1            # R15: the band = hero pixels within 1 phone px of the hero's edge
DARK_BG_LUM_MAX = 0.20          # R15: additive only over backgrounds this dark (relative luminance)
CLIP_MAX = 0.05                 # R7: share of additive-effect pixels clipped to pure white at the peak
KEEPOUT_ALPHA = 0.25            # R10: effect alpha that counts as covering a keep-out rect
KEEPOUT_MAX = 0.0               # R10: share of a keep-out rect covered (sim: exact)
KEEPOUT_CAPTURE_NOISE = 0.02    # R10 on captures only: share of keep-out pixels that change for other
                                #     reasons (idle animation, compression) between two captures
KEEPOUT_PASS_S = 0.15           # R10: layers with role "confetti" may cross a keep-out for <= 150 ms in total
DIM_OPACITY_MAX = 0.50          # R10 dim: a stage dim may lie over HUD keep-outs (the sim and the capture pair leave
                                #     it out) only up to 50 % opacity; the result it frames is UI drawn above it.
                                #     GUI layers blend in sRGB values (the sim does the same, Studio test Q14): white
                                #     text on a #1A1545 pill under a #16123A dim keeps 5.07:1 at 0.5, 4.34:1 at 0.55 and
                                #     2.63:1 at 0.7, so the 4.5:1 text floor is lost near 0.54
FLASH_OPACITY_MAX = 0.75        # R13
FLASH_S_MAX = 0.5               # R13
FLASH_PER_S_MAX = 3             # R13
FLASH_AREA = 0.20               # R13: a >= 10 % luminance change over >= 20 % of the screen is a flash
FLASH_LUM_STEP = 0.10
FLASH_WINDOW_S = 0.25           # R13 video: a rise is measured against the darkest value of the last 0.25 s
DIM_FADE_MIN_S = 0.30           # R13: a dim reaches its opacity in >= 0.3 s, or it counts as a flash
RAY_FLICKER_HZ_MAX = 3.0        # R13: bars x deg/s / 360
PATTERN_AREA = 0.20             # R13: ray discs over 20 % of the screen ...
PATTERN_CONTRAST_MAX = 0.10     # R13: ... keep ray/gap luminance contrast <= 10 %
CALM_MIN = 0.50                 # R11: >= 50 % of the screen stays calm at the peak
CALM_LUM = 0.05                 # R11: "calm" = luminance changes < 5 %
COVERAGE_ALPHA = 0.05           # effect alpha that counts as "covered" in coverage metrics
# R4 rarity ladder
LADDER_RATIOS = (1.0, 1.5, 2.0, 3.0)   # main radius per tier, relative to the first tier with effects
LADDER_TOL = 0.20                      # each ratio within +-20 %
LADDER_NEW_MAX = 1                     # new elements per tier step (and in the first tier with effects)
LADDER_NEW_STAGE_MAX = 1               # new stage layers (dim, flash, light) per tier step
LADDER_TIERS_MIN = 3                   # effect tiers after Common; each one must add an element or a stage, or
                                       # grow the radius (a recolour alone is not an escalation)
# R22 spectators: what other players see of someone else's roll is smaller and dimmer (lesson 24)
SPECTATOR_RADIUS_MAX = 2.0             # a spectator tier's main radius <= 2x the first tier's (R4 target capped)
SPECTATOR_OPACITY_MAX = 0.80           # a spectator recipe's hero peaks at <= 80 % opacity
# R15 for a spectator hero: the local floor dimmed by the same opacity cap, 1 + (3 - 1) x 0.8 = 2.6:1.
# At 80 % opacity no ink-free rim reaches 3:1 on the bright altar ground (an ink texture must be fully
# opaque, R0), so 3:1 and R22 cannot both hold; this keeps the spectator ring legible but quieter.
SPECTATOR_CONTRAST_MIN = 1.0 + (CONTRAST_MIN - 1.0) * SPECTATOR_OPACITY_MAX
# R17 host: particles hidden inside or behind the object they burst from, at their size peak
HOST_HIDDEN_MAX = 0.10
# R18 mute: removing an element must change >= 64 px of the phone_small copy by > 24/255
MUTE_DIFF = 24.0 / 255.0
MUTE_MIN_PHONE_PX = 64
MUTE_SAMPLE_EVERY = 3           # the mute runs compare every 3rd simulated frame
# R19 on screen: >= 80 % of confetti pieces stay inside the frame during their first 0.5 s
ONSCREEN_MIN = 0.80
ONSCREEN_S = 0.5
# R19 clip: a sprite sliced by its Clip container while visible (opacity >= KEEPOUT_ALPHA) looks like a bug
CLIP_CUT_MAX = 0.05             # <= 5 % of a clipped layer's sprites are ever cut while visible
CLIP_CUT_LOSS = 0.02            # a sprite is cut when the clip removes > 2 % of its alpha
# R20 no mud: effect pixels stay saturated (a translucent warm tint over a dark dim turns khaki/plum)
MUD_ALPHA = 0.50                # pixels where the non-confetti effects' alpha >= 0.5 ...
MUD_SAT_MIN = 0.35              # ... have HLS saturation >= 0.35 ...
MUD_WHITE_L = 0.90              # ... unless near-white (HLS lightness >= 0.9) ...
MUD_INK_L = 0.12                # ... or ink (lightness <= 0.12)
MUD_SHARE_MIN = 0.90            # at least 90 % of those pixels, in every sampled frame ...
MUD_MIN_PX = 400                # ... that has at least 400 such pixels on the capture
MUD_LINE_PX = 1                 # grey runs <= 2 px wide are anti-aliased seams (ink outline to fill), not mud:
                                # the failing pixels are opened by 1 px before they are counted
# R20 stage: while a full-screen dim or flash is on, in every simulated frame >= MUD_SHARE_MIN of the screen
# pixels that were clean (saturated, near-white or ink) and carry no effect stay clean or dimmed (HLS lightness
# <= the same pixel under the active dims alone): a dim only darkens; a colour wash on top lifts them into
# khaki or plum.
# A dim's own Color is saturated (HLS S >= MUD_SAT_MIN) or ink (L <= MUD_INK_L), never a grey or brown.
MUD_STAGE_L_TOL = 0.01          # R20 stage: "dimmed" = HLS lightness <= the same pixel under the dims alone + 0.01
# R21 light, not dark (bright world scenes): effects light the scene; ink is line, never mass
DARK_LUM = 0.05                 # near-black = relative luminance < 0.05
DARK_LINE_PX = 2                # near-black regions that survive a 2 px opening (thicker than ~4 px) are mass
DARK_MASS_MAX = 0.05            # dark mass <= 5 % of an element's pixels (alpha >= 0.5)
LIGHT_BIG_W = 0.25              # an element wider than 25 % of the frame must not lower the mean luminance under it
                                # (confetti excepted: scattered saturated pieces, judged on dark mass only)
# R23 no touching: sprites of one small burst never overlap (the user's spacing rule)
OVERLAP_MAX_N = 12              # layers of <= 12 particles (not confetti or dust) are checked
OVERLAP_FRAC = 0.80             # a pair overlaps when centre distance < 0.8 x their mean silhouette diameter
OVERLAP_SEEDS = 20              # seeds simulated (positions only)
OVERLAP_PASS = 18               # seeds with 0 overlapping pairs needed
OVERLAP_SIZE_FRAC = 0.80        # compared while the layer's mean Size >= 80 % of its peak
CONFETTI_TOUCH_MAX = 0.20       # confetti: in >= OVERLAP_PASS of OVERLAP_SEEDS seeds, at every frame <= 20 % of the
                                # pieces at >= 80 % of their peak Size touch another piece (no clump, no garland)
SPAWN_MIRROR_DEG = 5.0          # R23 lint: SpawnAngles a and 180 - a (within 5 deg) are a mirror pair ...
SPAWN_MIRROR_PAIRS_MAX = 1      # ... at most one per layer: a burst is thrown, not stamped (off-balance accents)
# R24 ambient per screen: loops that run while nothing happens stay few
AMBIENT_LOOPS_MAX = 2           # ambient loops (parts plus kept existing effects) on one screen
# sim and capture measurement details
INK_LUM = 0.03                  # `above`/keep-out ink masks: an ink outline pixel has relative luminance <= 0.03
SQUINT_BLUR = 2.5               # R14 squint copy: Gaussian blur radius in phone_small px
PATTERN_RING_FRAC = 0.60        # R13 on captures: the ray swing is read on a circle at 0.6 x the ray radius
# M1: the sim settings are locked; a sim run with other settings is a scratch run and fails M1
SIM_SEED = 1
SIM_FPS = 30
# Near-miss reporting (stop rule): a passing value within 10 % of its limit is printed as NEAR; for a share
# with a floor (0..1) the band is 10 % of the headroom to 1.0
NEAR_FRAC = 0.10
PHONE = (640, 360)              # phone_small, the size T10, R14 and R15 are judged at


def cap(cls, key):
    """Returns the cap `key` for moment class `cls` (KeyError on an unknown class)."""
    return CLASS_CAPS[cls][key]


# ---- Result helpers shared by the CLIs -----------------------------------------------------
def near(label, value, limit, kind="max"):
    """A near-miss note when a passing `value` sits within NEAR_FRAC of `limit` (kind max: value
    <= limit; kind min: value >= limit; kind share: a 0..1 share with a floor, near when it is
    within NEAR_FRAC of the headroom 1 - limit), else None. Values at the limit are near-misses."""
    try:
        v, lim = float(value), float(limit)
    except (TypeError, ValueError):
        return None
    if kind == "max":
        ok = v <= lim + 1e-12
        close = v >= lim * (1.0 - NEAR_FRAC) - 1e-12 if lim > 0 else v >= lim
    elif kind == "share":
        ok = v >= lim - 1e-12
        close = v - lim <= NEAR_FRAC * (1.0 - lim) + 1e-12
    else:
        ok = v >= lim - 1e-12
        close = v <= lim * (1.0 + NEAR_FRAC) + 1e-12
    if ok and close:
        return f"{label} {_fmt(v)}/{_fmt(lim)}"
    return None


def _fmt(x):
    return f"{x:.3g}" if abs(x) < 1000 else f"{x:.0f}"


def result(gate, ok, value="", limit="", note="", near=None, not_run=False):
    """One gate outcome. ok is True (PASS), False (FAIL) or None (not applicable). not_run=True:
    the gate applies but could not be measured (a missing frame or capture): it prints NOT RUN,
    is never a pass and makes the CLI exit 3. numpy bools are converted, so `ok is False` holds
    for every failure. near: near-miss notes (strings)."""
    return {"gate": gate, "ok": None if ok is None or not_run else bool(ok), "value": value, "limit": limit,
            "note": note, "near": [n for n in (near or []) if n] if ok and not not_run else [],
            "not_run": bool(not_run)}


def format_results(title, results, stem=None):
    """Printable results. NEAR lines carry `stem` (the file they belong to), so a copied line
    still says which recipe or moment it is from."""
    lines = [title]
    for r in results:
        tag = ("NOT RUN" if r.get("not_run") else "n/a ") if r["ok"] is None else ("PASS" if r["ok"] else "FAIL")
        val = f" {r['value']}" if r["value"] != "" else ""
        lim = f" (limit {r['limit']})" if r["limit"] != "" else ""
        note = f"  - {r['note']}" if r["note"] else ""
        lines.append(f"  {tag} {r['gate']}{val}{lim}{note}")
        for n in r.get("near", []):
            lines.append(f"  NEAR {stem + ' ' if stem else ''}{r['gate'].split()[0]} {n}")
    return "\n".join(lines)


def failed(results):
    return [r["gate"].split()[0] for r in results if r["ok"] is False]


def not_run(results):
    """Gates that apply but could not be measured: never a pass (exit 3), reported by name."""
    return [r["gate"].split()[0] for r in results if r.get("not_run")]


def near_misses(results, stem=None):
    pre = f"{stem} " if stem else ""
    return [f"{pre}{r['gate'].split()[0]} {n}" for r in results for n in r.get("near", [])]
