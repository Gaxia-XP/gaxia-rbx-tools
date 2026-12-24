"""fxcommon.py - shared numbers, rule table and math for the effect-setup tools (schema, builder, linter, cards).

Every threshold lives here with the rule id it implements and its evidence tag, so a report row can print
"RULE [tag]". Sources: refstudy/props/PROPS-PLAYBOOK.md (U0-U12, sections 3, 4.2, 6), refstudy/PLAYBOOK.md
(3.3, 3.8, 6.2, 6.7), ROLL-SPEC.md (4.2, 5.1). Tags: [M] measured in the library catalog, [S] seen on a capture,
[E] engine fact, [E?] engine belief not yet tested, [I] inferred, [Choice] our Candy Night decision.
"""
from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path

sys.dont_write_bytecode = True

HERE = Path(__file__).resolve().parent
SKILL = HERE.parent
TEMPLATES = SKILL / "templates"
RUNTIME = SKILL / "runtime"
ART_SCRIPTS = SKILL.parent / "roblox-vfx-art" / "scripts"
PROJECT = SKILL.parent.parent.parent
CANDY_VFX = PROJECT / "gaxia-ui" / "design" / "presets" / "candy-night" / "vfx"
SCHEMA_ID = "gaxia.vfx.recipe/2"
H = 5.0                                   # studs, one R6 character (U0.1)

# ---------------------------------------------------------------------------------------------
# Rule table: id -> (short text, evidence tag, source)
# ---------------------------------------------------------------------------------------------
RULES = {
    "G1": ("host block complete", "[Choice]", "PROPS 6.9 gate 1"),
    "G2": ("attachment table: numeric pos, axes, tag; parent is a BasePart", "[E]", "PROPS 6.9 gate 2, U8.1"),
    "G3": ("typed property block, Roblox names only", "[E]", "PROPS 6.9 gate 3, 6.5"),
    "G4": ("beam and trail block complete", "[E]", "PROPS 6.9 gate 4"),
    "G5": ("firing contract: preview switch-off first, cleanup, real layers", "[M]", "PROPS 6.9 gate 5, 6.7"),
    "G6": ("scale rule with a numeric reference", "[M]", "PROPS 6.9 gate 6, U4.3"),
    "G7": ("texture spec per particle, beam and trail layer", "[Choice]", "PROPS 6.9 gate 7"),
    "G8": ("tiers and budgets", "[Choice]", "PROPS 6.9 gate 8"),
    "G9": ("mesh block complete", "[M]", "PROPS 6.9 gate 9, 6.6"),
    "G10": ("verification block", "[Choice]", "PROPS 6.9 gate 10"),
    "G11": ("unknowns with fallbacks", "[E?]", "PROPS 6.9 gate 11, 4.2"),
    "G12": ("traceability of pro layers (src, changed[])", "[M]", "PROPS 6.9 gate 12"),
    "G13": ("a layer plays its kit texture at the texture's own FlipbookLayout and a mode the sheet allows",
            "[Choice]", "PLAYBOOK 2.15 kit layouts (KIT_SHEETS); lead decision 2026-09-29"),
    "U0.1": ("drawn width = 2 x Size, written in H; clearances judged at 2x", "[S]", "PROPS U0.1, PLAYBOOK 0.3"),
    "U0.2": ("every layer sets the seven decisions; no silent Roblox default", "[M]", "PROPS U0.2"),
    "U1.1": ("one emitter per role", "[M]", "PROPS U1.1"),
    "U1.2": ("the role picks the Orientation", "[M]", "PROPS U1.2"),
    "U1.3": ("EmitCount within x2 of the role median, or a reason", "[M]", "PROPS U1.3"),
    "U1.4": ("Lifetime in the role band", "[M]", "PROPS U1.4"),
    "U2.3": ("birth and death hidden", "[M]", "PROPS U2.3"),
    "U2.4": ("Lifetime max / min <= 2 (Candy); only a glint tail without stepped slots takes 3-4 (TM3)", "[M]",
             "PROPS U2.4, PLAYBOOK TM3 (g2r2 b1)"),
    "U2.5": ("size variety comes from the envelope: pieces, streaks and twinkles carry >= 0.2 x the peak at the peak key",
             "[M]", "PROPS U2.5 (library medians: bits 1.0, streaks 0.56, loop glints >= 0.25 on 65 %)"),
    "U2.6b": ("a sheet with a baked light side or a one-way erosion keeps Rotation within +-20 and RotSpeed within +-20",
              "[S]", "PROPS U2.6, drawing rule 7 (g2r1 b2, b3)"),
    "U2.6": ("EmitCount > 1 needs a random Rotation or spin", "[M]", "PROPS U2.6"),
    "U2.7": ("LE 1 tints are V = 1", "[M]", "PROPS U2.7"),
    "U2.8": ("Squash only on streaks, glints, flares, facing trios", "[M]", "PROPS U2.8"),
    "U3.1": ("flat cards keep Speed 0.001-0.1", "[M]", "PROPS U3.1"),
    "U3.3": ("reach and t90 under both Drag readings; t90 <= Lifetime min; Candy Speed <= 5.2 x Drag", "[E?]",
             "PROPS U3.3, PLAYBOOK C3"),
    "U3.4": ("no negative Drag on a converging layer", "[M]", "PROPS U3.4, section 3 #5"),
    "U3.4b": ("a gather is Size -> 0 at a point or negative Speed on a Part", "[M]", "PROPS U3.4b"),
    "U3.4c": ("a converging mover arrives: it travels 0.8-1.3 x the way to the core under both Drag readings, and "
              "the gates leave no gap above 120 deg round the core", "[M]", "PROPS 2.14 (library charges gather from "
              "all round), g2r1 b4"),
    "U3.5": ("Acceleration Y only; Candy bits rise +3..+6, only coins fall", "[M]/[Choice]", "PROPS U3.5, PLAYBOOK 6.4"),
    "U3.6": ("layers on a moving host are LockedToPart", "[M]", "PROPS U3.6"),
    "U4.1": ("peak Size in the role ladder band; a kit bit plays at the Size its colour shows at (smaller pieces "
             "are specks)", "[M]", "PROPS U4.1, bursts.md 3; art gate PX.ink (g2r2 b1)"),
    "U4.2": ("largest drawn width <= 10 H", "[M]", "PROPS U4.2"),
    "U4.4": ("Br x peak opacity <= 2.2 from 10 studs drawn (2.0 from 20)", "[M]", "PROPS U4.4"),
    "U4.5": ("Candy Size cap per tier (tier-less = lowest tier)", "[Choice]", "PROPS U4.5, 6.7"),
    "U4.6": ("Part host / drawn width in 0.6-4.5", "[M]", "PROPS U4.6"),
    "U5.1": ("ZOffset ladder by role; no two roles at one Z", "[M]", "PROPS U5.1, section 3 #2"),
    "U5.2": ("Z steps about 1 between roles, 0.05-0.1 between twins", "[M]", "PROPS U5.2"),
    "U5.4": ("body rule: layers >= 0.1 H on a body at Z <= -1", "[M][S]", "PROPS U5.4"),
    "U5.5": ("a particle inside a solid needs Z >= the solid's reach toward the camera + 0.5 (the altar dice: 4.3 "
             "for any spectator camera, bob included)", "[E?][I]", "PROPS U5.5, E11"),
    "U6.1": ("LightInfluence 0", "[M]", "PROPS U6.1"),
    "U6.6": ("Candy light: colour LE <= 0.3; <= 2 layers at LE >= 0.5; no negative LE; no #000000; Br <= 25",
             "[Choice]", "PROPS U6.6, PLAYBOOK 6.5"),
    "U7.1": ("twins <= 1.35x at every key", "[S]", "PROPS U7.1"),
    "U7.2": ("no exact duplicate layers", "[M]", "PROPS U7.2"),
    # U7.3 [Choice], settled by the lead 2026-09-29 for PLAYBOOK L3 over PROPS U7.3's "opacity 0.2-0.5": the soft judge
    # measured every twin at opacity 0.2-0.5 at R1 outline 0.00 on the sky, and the library's working outline twins are
    # near-opaque (Love Aura sky contrast 1.5 -> 5.27). See TWIN_OPACITY / TWIN_WHY.
    "U7.3": ("Candy twins: peak opacity 0.5-0.8 (Transparency 0.2-0.5); ink #0B0820, the hue's darkest shade or grape; "
             "never #000000", "[Choice]", "PLAYBOOK L3 (lead decision 2026-09-29, replaces PROPS U7.3 opacity 0.2-0.5)"),
    "U8.1": ("the parent decides the birth; an attachment's parent is a BasePart", "[E]", "PROPS U8.1"),
    "U8.2": ("Disc or Sphere on an Attachment lists E3, or is re-hosted on a Part", "[E?]", "PROPS U8.2"),
    "U8.2b": ("SpreadAngle is {x, y}", "[E]", "PROPS U8.2b"),
    "U9.1": ("attachments use rotated-parent-safe placement (world: true under a rotated parent)", "[E]",
             "PROPS U9.1, ROLL-SPEC 5.2"),
    "U9.2": ("one attachment per beat group; no attachment re-aimed between emits", "[M]", "PROPS U9.2"),
    "U9.4": ("a named anchor rides what moves there: the altar dice bobs, spins and hops, so the anchor follows it",
             "[M]", "PROPS U9.4, ROLL-SPEC 5.3"),
    "U9.5": ("2-8 large sprites take fixed slots (one attachment per sprite); slots that overlap take a depth step "
             "of 0.05-0.1", "[S]", "PROPS U5.2, U9.2 (g2r1 b1, b2)"),
    "U9.3": ("beam geometry: sign rule, |CurveSize| = 0.67 x distance, Segments", "[M][E?]", "PROPS U9.3"),
    "U10.1": ("burst layers ship Enabled false with EmitCount/EmitDelay attributes", "[M]", "PROPS U10.1"),
    "U10.2": ("the runtime switches the editor preview off first", "[M]", "PROPS U10.2"),
    "U10.3": ("Candy: <= 2 beats, delays 50-120 ms, beat 2 at +300-500 ms", "[M]/[Choice]", "PROPS U10.3, TM2"),
    "TM2": (">= 80 % of a beat's layers fire on its first frame; a later look is a Size or Transparency window (the "
            "stepped slots of a glint tail are the one exception: TM3)", "[M]",
            "PLAYBOOK TM2 (library: 82 % of burst layers fire at 0)"),
    "TM3": ("a glint tail pops one by one, after the hero: its slots step their EmitDelay by 60-200 ms "
            "(EmitDelayStep) or its Lifetime is randomised 3-4x, and its last spike lands >= 100 ms after the hero "
            "starts to leave", "[S][M]", "PLAYBOOK TM3, 3.3 (g2r2 b1: three glints spiked inside 33 ms, beside the hero)"),
    "TM4": ("an anticipation builds to R: 300-800 ms, the second half carries at least the first half's mass, the "
            "last particle dies on R, <= 20 live", "[M]", "PLAYBOOK TM4, 3.3; PROPS 2.14"),
    "TM5": ("loops run out of step: motes and glints randomise Lifetime by >= +-30 %, copies of one layer are "
            "detuned", "[S][M]", "PLAYBOOK TM5"),
    "C1": ("the hero and every ring stay opaque (Transparency <= 0.1 at the peak; the sheet thins it); a ring never "
           "shrinks while it expands", "[M]", "PLAYBOOK C1, 2.6"),
    "C2": ("a loop glint twinkles: it holds >= 0.8 x its peak Size for <= 0.6 of its life", "[M]",
           "PLAYBOOK C2 (library loop glints: median 0.20, maximum 0.60)"),
    "L4": ("around a solid prize the effect frames it: a centred sprite is hollow past the silhouette by 200 ms, and "
           "pieces rest outside it under both Drag readings", "[M][S]", "PLAYBOOK L4"),
    "X5": ("the scene's free band: no layer reaches a tag, sign or HUD in any place its anchor takes", "[S][Choice]",
           "candy.md 3; the UI spacing rule (g2r1 b1, b2, b3)"),
    "K6": ("the tier shows: from Rare up the hero element is at least its tier's width, a reward carries its tier's "
           "elements and particles, and each tier steps up from the one below (the free band changes the shape, never "
           "the tier)",
           "[M][Choice]", "PLAYBOOK 3.3 ladder, 3.6; the restraint rule's second half: big effects for rare moments "
                          "(g2r2 b1, b4)"),
    "L4b": ("a hero drawn behind a solid shows >= 0.5 studs past its silhouette; a small sprite beside a spinning "
            "solid stands clear of its sweep or in front of it", "[S]", "PLAYBOOK L4 (g2r2 b1, b3, b4)"),
    "C5": ("an eroding OneShot sheet ends by its own frames: the engine holds it opaque and cuts it in one key; a "
           "colour-baked sheet keeps Color white; its copies run out of step", "[M][S]",
           "PLAYBOOK C1, 2.4 (g2r2 b2)"),
    "TM5b": ("a loop's sprites do not pile up: a slot holds one live twinkle or is two sprites wide, and two layers' "
             "spawn volumes do not share a column", "[S]", "PLAYBOOK TM5, 3.2 (g2r2 b3)"),
    "SIM": ("the sim's metrics meet the timing band, the tier's visible time, extent, coverage and white, the loop's "
            "steadiness and the keep-out gaps", "[S]", "PLAYBOOK TM1, K4, TM5, X4; checks.md 3"),
    "X1": ("default-look effects that already play at the anchor are removed, replaced or paused for the moment",
           "[Choice]", "PLAYBOOK X1, 5 #26"),
    "R4": ("the firing contract preloads the effect before its first play", "[I]", "PLAYBOOK R4"),
    "CO1": ("one colour per particle: a Candy Color sequence keeps one token over the particle's life", "[M]",
            "PLAYBOOK CO1"),
    "U10.4": ("loops: overlap and Candy Rate caps", "[M]", "PROPS U10.4"),
    "U10.5": ("OneShot fps = frames x TimeScale / Lifetime in 16-64, with FlipbookFramerate set to that fps (30 at "
              "most: the engine's cap), so the sheet plays alike under both E9 readings", "[M]", "PROPS U10.5 (g2r2 b2)"),
    "U11": ("flat cards, trail planes and beam planes >= 25 deg to the camera, else twin, trio or tilt",
            "[S][Choice]", "PROPS U11, PLAYBOOK R3"),
    "U12.1": ("exactly one hero per moment (kept layers included)", "[Choice]", "PROPS U12.1, PLAYBOOK X1"),
    "U12.2": ("Candy budget per tier", "[Choice]", "PROPS U12.2, PLAYBOOK 6.7"),
    "U12.3": ("Candy white budget per tier", "[Choice]", "PROPS U12.3, PLAYBOOK 6.7"),
    "X4": ("Legendary/Mythic world layers never play on the owner while CandyDim is up", "[Choice]",
           "PLAYBOOK 3.3, X4"),
    "V1": ("the rejected v1 pack is never reused (textures by path or pixels, recipes, props)", "[Choice]",
           "PLAYBOOK 5 #26"),
    "T.TIER": ("tier-less effects take the lowest tier's caps; a tier-marker layer lists its tiers", "[Choice]",
               "PROPS 6.7/6.8, PLAYBOOK 3.3"),
    "TRAIL": ("trail: Lifetime 0.1-0.7, WidthScale end <= 0.1, Color ends dark, TextureLength = width x aspect, "
              "stroke axis, Enabled window", "[M][I]", "PROPS 2.16"),
    "BEAM": ("beam: sign rule, 0.67 x distance, Segments, 1 % end ramp, farEnd known", "[M]", "PROPS U9.3, 3 #25/#26/#35"),
    "UI": ("UI hero: >= 2 layers or a secondary motion; rays over the dim hold 0.6-0.7 (the counter sheet <= 0.5), "
           "rays over the bright world <= 0.3; rays show >= 0.6 H past the hero; Mythic counter layer; numeric "
           "ZIndex, one per ray sheet; UI glints spike (C2)", "[I]",
           "PROPS 2.2, 2.18, PLAYBOOK 3.7, ROLL-SPEC 4.2"),
    "UNK": ("unknowns auto-derived from the settings are listed with a fallback", "[E?]", "PROPS 4.2"),
    "RESTRAINT": ("restraint caps from roblox-vfx-art vfxcheck (proxy copy)", "[Choice]", "ART vfxcheck R-gates"),
}


def rule_tag(rule_id):
    r = RULES.get(rule_id)
    return f"{rule_id} {r[1]}" if r else rule_id


# ---------------------------------------------------------------------------------------------
# Candy Night numbers
# ---------------------------------------------------------------------------------------------
TIERS = ["Common", "Rare", "Epic", "Legendary", "Mythic"]
MOMENTS = ["Press"] + TIERS
# U4.5 [Choice] 2026-10-03: the real CameraRoll captures showed every tier far too small next to the 5-stud dice (about
# 25 px per stud; the dice hid most of each effect); the user's decision: scale up, Rare / Epic about 1.4-1.5 x,
# Legendary / Mythic about 1.8 x (was Rare 3.75, Epic 5.0, Legendary 7.5, Mythic 10.0)
SIZE_CAP = {"Press": 2.5, "Common": 2.5, "Rare": 5.0, "Epic": 7.5, "Legendary": 12.0, "Mythic": 15.0}
BUDGET = {   # U12.2 [Choice]: (layers min, layers max, particles max)
    "Press": (1, 2, 12), "Common": (0, 2, 12), "Rare": (3, 3, 20), "Epic": (4, 5, 60),
    "Legendary": (6, 8, 150), "Mythic": (8, 10, 250),
}
STANDING_CAPS = {"ambient cluster": 15, "altar idle": 60, "pet aura": 60, "roller aura": 150,
                 "whole screen": 1500, "any effect": 300, "burst layer": 15, "bits layer": 25}
# U12.3 white budget; PLAYBOOK 6.7 caps Mythic at 10 % where PROPS U12.3 says 12 %: the stricter is used.
WHITE_BUDGET = {"Press": 0.0, "Common": 0.0, "Rare": 0.03, "Epic": 0.05, "Legendary": 0.08, "Mythic": 0.10}
VISIBLE_MS = {"Press": 350, "Common": 350, "Rare": 400, "Epic": 600, "Legendary": 1000, "Mythic": 1500}  # PLAYBOOK 6.4
INK = "#0B0820"
TIER_HUE = {"Common": "#9AA3B8", "Rare": "#4DA8FF", "Epic": "#B07CFF", "Legendary": "#FF9F1C", "Mythic": "#FF7AB6"}
# PLAYBOOK 6.2: the rim or twin (darkest shade) per tier. Common / Rare / Mythic are proposals that need the user's OK.
TIER_RIM = {"Common": INK, "Rare": "#1F4E8C", "Epic": "#33297A", "Legendary": "#5A3300", "Mythic": "#7A1F4E"}
TIER_RIM_STATUS = {"Common": "ink (slate #3D4458 proposed)", "Rare": "proposed", "Epic": "token", "Legendary": "token",
                   "Mythic": "proposed (PLAYBOOK 7 item 21)"}
# U7.3 Candy twins [Choice] (PLAYBOOK L3; lead decision 2026-09-29). Peak opacity 0.5-0.8 = peak Transparency 0.2-0.5.
TWIN_OPACITY = (0.5, 0.8)
TWIN_VIEW_OPACITY = 0.65          # the repair's target: the mid opacity the art side previews a twin at (core.TWIN_VIEW)
TWIN_WHY = ("PLAYBOOK L3 wins over PROPS U7.3 (opacity 0.2-0.5): every twin at opacity 0.2-0.5 scored R1 outline 0.00 on "
            "the sky (soft judge), and the library's working outline twins are near-opaque (Love Aura sky contrast "
            "1.5 -> 5.27)")
TWIN_SHADE_K = 0.33               # [Choice] a hue's darkest shade = body x 0.33 when it has no 6.2 token (art core.darkest_shade)
# PLAYBOOK 6.2: the twin colours of the style palette: ink, grape for neutral twins, and each hue's darkest-shade token
# (proposed tokens marked; they still need the user's OK, PLAYBOOK 7 item 21). Never #000000.
TWIN_DARKS = {INK: "ink (outline)", "#231C57": "grape (6.2 neutral twin, surface)",
              "#33297A": "grape light (6.2 neutral twin; Epic rim, surface-raised)", "#1F4E8C": "Rare rim (proposed)",
              "#5A3300": "Legendary / shop rim (secondary-outline)", "#7A1F4E": "Mythic rim (proposed)",
              "#9E1F5C": "Mythic berry (proposed alternative)", "#1D4508": "clover rim (primary-outline)",
              "#3D4458": "Common slate (proposed)"}
TWIN_BODY_RIM = {"#9AA3B8": INK, "#4DA8FF": "#1F4E8C", "#B07CFF": "#33297A", "#FF9F1C": "#5A3300", "#FF7AB6": "#7A1F4E",
                 "#FFC93C": "#5A3300", "#8BE22B": "#1D4508"}     # 6.2: a tier or palette body -> its darkest shade
ELEMENT_TIER_SCALE = {"Common": (1.0, 1.0), "Rare": (1.0, 1.0), "Epic": (1.2, 1.1), "Legendary": (1.5, 1.2),
                      "Mythic": (1.8, 1.3)}                                   # U12.5 (EmitCount x, Size x)
# K6 the tier floor [M][Choice]. PLAYBOOK 3.3: the ring's final Size is 2.0 at Rare, 2.4 at Epic, 3.5 at Legendary
# (drawn 0.8 / 0.96 / 1.4 H); 3.6: a build-up arc is 1.2-1.5 x the dice. Width = the hero element's drawn width in H
# (5 studs), its slots and parts included; Rare keeps 0.9 H (was 0.6 H, the widest centred sprite the free band
# holds; a wider Rare hero is a brief-band layer or a wide low shape, placement.md 12).
# Particles = under half of the 3.3 row (Epic 20, Legendary 36, Mythic about 70). Area = studs^2 of ink at the sim's
# peak (coverage x viewport / px-per-stud^2): the worked Rare pop draws 2.7, g2r2 b1's "Legendary" drew 7.2.
# [Choice] 2026-10-03 scale-up (the user's decision on the real captures; was reward Rare 0.6, Epic 0.95, Legendary
# 1.4, Mythic 1.6, anticipation Epic 0.95, Legendary 1.2, Mythic 1.2; area Rare 2.5, Epic 5, Legendary 10, Mythic 15)
TIER_FLOOR_WIDTH = {"reward": {"Rare": 0.9, "Epic": 1.4, "Legendary": 2.1, "Mythic": 2.4},
                    "anticipation": {"Epic": 1.4, "Legendary": 1.8, "Mythic": 1.9}}
TIER_FLOOR_PARTICLES = {"Epic": 10, "Legendary": 16, "Mythic": 30}
TIER_FLOOR_LAYERS = {"Epic": 2, "Legendary": 4, "Mythic": 6}     # elements: the BUDGET row's minimum less 2
TIER_FLOOR_AREA = {"Rare": 5.6, "Epic": 11.0, "Legendary": 22.0, "Mythic": 34.0}
TIER_STEP = {"width": 1.08, "particles": 1.2}     # U12.5: a higher tier adds an element, 8 % width or 20 % particles
TIER_EXTENT_H = {"Press": 1.0, "Common": 1.0, "Rare": 2.0, "Epic": 3.0, "Legendary": 5.0, "Mythic": 6.0}
# K4 (6.4) [Choice] 2026-10-03 scale-up (was Rare 1.5, Epic 2.0, Legendary 3.0, Mythic 4.0)
TM1_BANDS = {"hit": (120.0, 250.0, 400.0), "reward": (200.0, 400.0, 550.0)}      # peak, t50, t10 in ms (TM1)
LOOP_CV_MAX = 0.10             # TM5: coverage std / mean over the loop (pro loops 0.02-0.05)
GAP_PX = (12.0, 4.0)           # the UI spacing rule: px at 1080p, px on phone_small
SHOW_PAST_SOLID = 0.5          # L4b: studs of a hero behind a solid that show past its silhouette (11 px at gameplay)
TAIL_STEP = (0.06, 0.2)        # TM3: seconds between two slots of a stepped glint tail
TAIL_AFTER_HERO_MS = 100.0     # TM3: the last spike lands this long after the hero starts to leave
COPY_SPREAD_MIN = 1.25         # C5: Lifetime max / min of the copies of one eroding sheet (PLAYBOOK 2.4: 1.3-1.6)
FADE_SHARE_MAX = 0.13          # C5: share of the life an eroding sheet may be partly transparent (a cut over ~15 %)
FLIPBOOK_FPS_MAX = 30.0        # [E] the engine caps FlipbookFramerate at 30 (U10.5)
KIT_ERODES = {"kit.sugar_puff", "kit.frosting_ring", "kit.ribbon_swoosh"}   # C5: sheets that end by their own frames
# U4.1: the smallest peak Size at which roblox-vfx-art draws each piece with its colour showing inside its ink line
# (art gate PX.ink <= 0.45 with a 1-px line at gameplay). Under it the generator refuses: g2r2's smaller bits were
# 57-73 % ink and read as ink crumbs. [M: protex refusals, 2026-10-02]
KIT_MIN_SIZE = {"kit.candy_bits": 0.65, "kit.candy_bits.sprinkle": 0.7, "kit.candy_bits.confetti": 0.65,
                "kit.candy_bits.heart": 0.45, "kit.candy_bits.wrapped": 0.7, "kit.candy_star.2x2": 1.0}
SPECK_ROLE = "kit.sugar_dot"   # what a piece under its KIT_MIN_SIZE is drawn as: a tinted speck with no line

# Altar anchors (U9.4, ROLL-SPEC 5.1) in world studs. The altar faces +Z.
ALTAR_O = (-16.0, 0.61, -8.0)
ANCHORS = {
    "altar.origin": (-16.0, 0.61, -8.0),
    "altar.dice_centre": (-16.0, 10.81, -8.0),
    "altar.cap_top": (-16.0, 5.40, -8.0),
    "altar.glowring_centre": (-16.0, 5.48, -8.0),
    "altar.stage_anchor": (-16.0, 1.76, -8.0),
    "altar.ground": (-16.0, 0.11, -8.0),
    "altar.ground_fx": (-16.0, 0.16, -8.0),   # T1 GroundFx: ground rings sit here (the v1 ring Offset is retired)
}
CAMERAS = {   # named cameras: pos and lookAt in world studs, or relative to the anchor when "relative"
    "CameraRoll": {"pos": [-10.0, 7.11, 10.5], "lookAt": [-18.0, 6.11, -10.5], "fovDeg": 70, "relative": False,
                   "tag": "[M] ROLL-SPEC 5.1: O + (6, 6.5, 18.5) looking at O + (-2, 5.5, -2.5)"},
    "booth_wide": {"pos": [0.0, 5.77, 21.54], "lookAt": [0.0, 0.0, 0.0], "fovDeg": 70, "relative": True,
                   "tag": "[S] the booth's wide capture: 22.3 studs at a 15 deg pitch (PLAYBOOK 0.4, U11.1)"},
    "booth_close": {"pos": [0.0, 2.30, 8.60], "lookAt": [0.0, 0.0, 0.0], "fovDeg": 70, "relative": True,
                    "tag": "[S] the booth's close capture: 8.9 studs at a 15 deg pitch"},
}
FLAT_MIN_DEG = 25.0            # U11 [S][Choice]

# The Candy kit (PLAYBOOK 2.15): our own texture roles. A card names one of these, never a library id.
KIT = {
    "kit.sugar_dot": "#1 sugar dot (hard disc), 256 single: core, speck, sprinkle mote, dark hole",
    "kit.soft_halo": "#2 soft halo, colour-baked per tier, 512 single: behind the reveal icon only",
    "kit.needle_twinkle": "#3 needle twinkle sheet, 4x4 (about 10 frames used): glint tails, pedestal twinkles",
    "kit.candy_star": "#4 chubby candy star sticker, 256 single (+ 2x2 variant): focal, frame and UI glints",
    "kit.sugar_streak": "#5 sugar streak (spindle, cream core), 256 single, drawn along X: streaks, speed lines",
    "kit.sugar_puff": "#6 sugar puff sheet 4x4 (pop and decay versions, inside-out erosion): poofs, contact puffs",
    "kit.floss_boil": "#7 sugar-floss billow boil loop 4x4: aura body, flame body",
    "kit.frosting_ring": "#8 frosting ring 4x4 (scalloped, thinning into sprinkle arcs): shockwaves, rings",
    "kit.ribbon_swoosh": "#9 ribbon-candy swoosh 4x4 (12 sweep frames + 4 empty): slash, crescent, spin-up",
    "kit.stripe_rays": "#10 candy-stripe ray sheet 512-1024 single: reveal rays, flares",
    "kit.candy_bits": "#11 candy bits 2x2 variants (sprinkle, confetti, mini heart, wrapped candy): bursts",
    "kit.heart_sticker": "#12 heart sticker (hero symbol) 512 single: symbols, emblems",
    "kit.strand_strip": "#13 strand or ribbon strip, drawn along V (_v): beams and trails",
    "kit.sugar_crackle": "#14 sugar crackle 2x2 variants: lightning, Mythic only",
    # single-image variants of a kit sheet (G13: a layer that shows one image points here, never at the sheet)
    "kit.candy_bits.sprinkle": "#11 candy bits: the capsule sprinkle pose alone, 256 single",
    "kit.candy_bits.confetti": "#11 candy bits: the round confetti pose alone, 256 single",
    "kit.candy_bits.heart": "#11 candy bits: the mini heart pose alone, 256 single",
    "kit.candy_bits.wrapped": "#11 candy bits: the wrapped candy pose alone, 256 single",
    "kit.ribbon_swoosh.single": "#9 ribbon-candy swoosh: the full-sweep crescent alone, 256-512 single (Decal and UI cards)",
    "kit.needle_twinkle.single": "#3 needle twinkle: one thin-armed needle sprite alone, 256 single (ambience twinkles)",
    "kit.candy_star.2x2": "#4 chubby candy star: the 2x2 pose variant sheet (static, StartRandom)",
}
# G13: the layout each kit texture ships at (PLAYBOOK 2.15 table) and the FlipbookMode values a layer may play it with.
# layout "None" = a single image (FlipbookLayout None; any mode); "strip" = a Beam or Trail strip. variant = a set of
# poses: a Loop must be static (FlipbookFramerate 0 and FlipbookStartRandom true), or the particle morphs through them.
KIT_SHEETS = {
    "kit.sugar_dot": {"layout": "None"},
    "kit.soft_halo": {"layout": "None"},
    "kit.needle_twinkle": {"layout": "Grid4x4", "modes": ["OneShot"], "frames": 10},
    "kit.candy_star": {"layout": "None"},
    "kit.candy_star.2x2": {"layout": "Grid2x2", "modes": ["Loop"], "frames": 4, "variant": True},
    "kit.sugar_streak": {"layout": "None"},
    "kit.sugar_puff": {"layout": "Grid4x4", "modes": ["OneShot"], "frames": 16},
    "kit.floss_boil": {"layout": "Grid4x4", "modes": ["Loop", "OneShot"], "frames": 16},
    "kit.frosting_ring": {"layout": "Grid4x4", "modes": ["OneShot"], "frames": 16},
    "kit.ribbon_swoosh": {"layout": "Grid4x4", "modes": ["OneShot"], "frames": 12},
    "kit.ribbon_swoosh.single": {"layout": "None"},
    "kit.needle_twinkle.single": {"layout": "None"},
    "kit.stripe_rays": {"layout": "None"},
    "kit.candy_bits": {"layout": "Grid2x2", "modes": ["Loop"], "frames": 4, "variant": True},
    "kit.candy_bits.sprinkle": {"layout": "None"},
    "kit.candy_bits.confetti": {"layout": "None"},
    "kit.candy_bits.heart": {"layout": "None"},
    "kit.candy_bits.wrapped": {"layout": "None"},
    "kit.heart_sticker": {"layout": "None"},
    "kit.strand_strip": {"layout": "strip"},
    "kit.sugar_crackle": {"layout": "Grid2x2", "modes": ["Random", "Loop"], "frames": 4, "variant": True},
}
KIT_GRID_CELLS = {"None": 1, "Grid2x2": 4, "Grid4x4": 16, "Grid8x8": 64}

# The rejected v1 pack (PLAYBOOK 5 #26): matched by path and by pixel hash (v1_rejected.json), never by pattern.
V1_TEXTURES = ["fb_ring_orange.png", "fb_ring_pink.png", "fb_ring_violet.png", "fb_puff_4x4.png", "star_blue.png",
               "star_gold.png", "star_pink.png", "sparkle_soft.png", "sparkle_ink.png", "halo_legendary.png",
               "halo_mythic.png", "rays_mythic.png", "trail_streak.png", "trail_streak_h.png", "confetti_2x2.png",
               "confetti_ink_2x2.png", "heart_pink.png", "shine_ui.png"]

# ---------------------------------------------------------------------------------------------
# Role vocabulary and per-role templates
# ---------------------------------------------------------------------------------------------
ROLE_WORDS = [   # (canonical role, words matched against role + name, first match wins)
    ("twin", ["twin", "outline", "under-copy", "undercopy", "dark core", "darkcore", "ink card", "shadow"]),
    ("flash", ["flash", "flare cross", "core glow", "hot core", "light burst", "pop light"]),
    ("glint", ["glint", "twinkle", "sparkle", "star", "shine"]),
    ("streak", ["streak", "spark", "comet", "speed line", "line"]),
    ("bits", ["bits", "bit", "confetti", "sprinkle", "cube", "shard", "debris", "candy piece", "coin", "gumdrop"]),
    ("mote", ["mote", "speck", "dust", "ember", "dot", "specs"]),
    ("ring", ["ring", "shockwave", "shock wave", "wave", "ripple"]),
    ("puff", ["puff", "smoke", "cloud", "poof", "steam", "residue"]),
    ("crescent", ["slash", "crescent", "swoosh", "arc", "sweep", "cut"]),
    ("rays", ["ray", "flare", "beam card"]),
    ("glow", ["glow", "halo", "light", "aura", "orb", "wash"]),
    ("fire", ["fire", "flame", "floss", "billow", "wisp", "tongue"]),
    ("lightning", ["lightning", "bolt", "crackle", "electric"]),
    ("symbol", ["symbol", "heart", "emblem", "icon", "cross", "arrow", "sigil", "rune"]),
    ("ground", ["ground", "crack", "floor", "circle", "pad", "decal"]),
    ("wind", ["wind", "gust", "swirl", "tornado"]),
    ("water", ["water", "splash", "droplet", "bubble", "drop"]),
    ("body", ["body", "shell", "card", "disc", "hero", "burst", "pop"]),
]


def canonical_role(role, name="", explicit=None):
    """The role family a layer's templates are read from. `explicit` (the layer's roleClass) wins; otherwise
    whole words of the role text, then of the layer name (CamelCase split), are matched."""
    if explicit:
        return explicit
    name_words = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", name or "")
    for text in (str(role or "").lower(), name_words.lower()):
        for canon, words in ROLE_WORDS:
            for w in words:
                if re.search(r"(?<![a-z])" + re.escape(w) + r"(s|es)?(?![a-z])", text):
                    return canon
    return "other"


# U1.3 burst EmitCount medians [M] (per role); bits from bursts.md 3.2 (median 15)
EMITCOUNT_MEDIAN = {"flash": 1, "wind": 1, "fire": 1, "ring": 2, "ground": 2, "puff": 2, "lightning": 3,
                    "crescent": 4, "symbol": 5, "glint": 10, "streak": 12, "bits": 15, "mote": 15, "body": 1}
# U1.4 Lifetime bands [M] (seconds); loops use the aura card band for cards and rings
LIFETIME_BAND = {"flash": (0.125, 0.35), "crescent": (0.12, 0.45), "streak": (0.23, 0.58), "ring": (0.3, 0.85),
                 "puff": (0.4, 1.2), "glint": (0.17, 1.0), "bits": (0.6, 1.5), "mote": (0.25, 1.5)}
LOOP_LIFETIME_BAND = {"ring": (1.0, 2.2), "glow": (1.0, 2.2), "body": (1.0, 2.2), "fire": (0.5, 2.2),
                      "glint": (0.8, 2.5), "mote": (0.8, 3.0)}
# U4.1 + bursts.md 3 + PLAYBOOK 6.4 peak Size bands [M] (lo, hi); FAIL above 1.5 x hi or below lo / 2.
# K3 (PLAYBOOK): a tail glint is 0.10-0.19 H (Size 0.5-0.95) and a loop mote 0.01-0.03 H (Size 0.05-0.15). A glint
# that is the hero is a symbol: it takes the symbol band (the shape must read, Size >= 0.7).
SIZE_BAND = {
    "burst": {"glint": (0.5, 0.95), "bits": (0.5, 1.0), "mote": (0.15, 0.5), "ring": (2.4, 5.6),
              "flash": (1.0, 4.0), "streak": (0.3, 3.0), "puff": (0.8, 3.0), "symbol": (0.7, 2.0)},
    "loop": {"glint": (0.3, 0.625), "mote": (0.05, 0.15), "ring": (1.1, 5.6), "glow": (1.0, 4.5),
             "fire": (1.1, 1.44), "symbol": (0.5, 1.0)},
}
SIZE_BAND_IN = {("burst", "glint"), ("loop", "mote")}   # K3 bands: a repair lands inside the band, not on its edge
# U4.1 [Choice] 2026-10-03 scale-up (the user's decision on the real CameraRoll captures): in a Candy recipe the upper
# limit of the burst ring and flash bands grows with the recipe's lowest tier (Legendary ring 10.08, flash 7.2; FAIL
# above 1.5 x that). The lower limits and the other roles do not change; U4.5 SIZE_CAP still caps every layer
SIZE_BAND_TIER_SCALE = {"Rare": 1.4, "Epic": 1.5, "Legendary": 1.8, "Mythic": 1.8}
SIZE_BAND_TIER_ROLES = {("burst", "ring"), ("burst", "flash")}
# U5.1 Z medians front to back [M]
Z_MEDIAN = {"flash": 0.5, "glint": 1.16, "streak": 0.1, "bits": 1.0, "mote": 0.1, "ring": 0.0, "puff": 0.0,
            "ground": 0.0, "glow": -1.0, "symbol": 2.5, "crescent": 1.35, "wind": 2.0, "lightning": 2.0, "fire": 1.0}
TIER_MARKER_ROLES = {"glint": "Epic", "rays": "Legendary", "lightning": "Mythic"}   # PLAYBOOK 3.3 ladder [Choice]

# U2.6b: kit textures drawn with a light side, an upright pose or a one-way erosion. A layer that plays one keeps
# Rotation within +-20 and RotSpeed within +-20 (texture.directional true / false overrides this list).
KIT_DIRECTIONAL = {"kit.sugar_puff", "kit.sugar_dot", "kit.candy_star", "kit.candy_star.2x2", "kit.heart_sticker",
                   "kit.needle_twinkle", "kit.needle_twinkle.single", "kit.frosting_ring", "kit.x.ring_band"}
ROT_NARROW = 20.0
DIRECTIONAL_MIN_SIZE = 0.2     # under Size 0.2 (9 px drawn at gameplay) a lit side cannot be seen: any Rotation
# C1: kit sheets drawn as opaque stickers (the hero or a ring that plays one stays at Transparency <= 0.1)
KIT_OPAQUE = {"kit.frosting_ring", "kit.candy_star", "kit.candy_star.2x2", "kit.heart_sticker", "kit.ribbon_swoosh",
              "kit.ribbon_swoosh.single", "kit.sugar_puff", "kit.sugar_dot", "kit.candy_bits", "kit.x.ring_band"}
# L4: the clear centre of a kit sheet, as inner radius / half-width per frame (texture.hole overrides: a number or
# a per-frame list from the art sidecar's `placement.hole`). The frosting ring opens over its first frames: measured
# on sticker.frosting_ring sheets (three sizes, tiers and seeds; the lowest value per frame; frame 16 is empty).
KIT_HOLE = {"kit.frosting_ring": [0.01, 0.01, 0.08, 0.25, 0.39, 0.52, 0.60, 0.64, 0.66, 0.70, 0.73, 0.76, 0.76, 0.76,
                                  0.78, 1.0],
            "kit.x.ring_band": 0.46}     # the static band (sticker.frosting_ring layout=None): 0.46-0.63 by its band
HOLLOW_BY_MS = 200.0           # L4: a burst centred on the prize is hollow by 200 ms
SMALL_IN_FRONT_H = 0.1         # L4 / U5.4: only glints and motes <= 0.1 H may sit over the subject
ENVELOPE_MIN = 0.2             # U2.5: envelope / peak at the peak key (NEAR from 0.12)
GLINT_TAIL_SPREAD = (3.0, 4.0)  # TM3 Lifetime max / min (NEAR from 2.5)
TWINKLE_HOLD_MAX = 0.6         # C2: share of life a loop glint may hold >= 0.8 x its peak Size
SLOT_MAX = 8                   # U9.5: a slot layer (EmitCount 1 per attachment) may use up to 8 attachments
SLOT_BIG_SIZE = 1.0            # U9.5: Size >= 1.0 (0.4 H drawn) in a group of 2-8 needs slots (NEAR from 0.75)
GATHER_GAP_MAX = 120.0         # U3.4c: the largest empty sector between gather directions (FAIL above 150)

# Scenes (candy.md 3): what stands at a named anchor. fxlint applies the scene to every recipe placed there,
# declared or not; a starter card under templates/ is exempt until it is copied (the scene is the copy's job).
DICE_REACH_ANY = 4.3           # the bobbing dice toward any spectator camera: worst 4.22 studs (judge_tools dicereach)
SCENES = {
    "altar.dice_centre": {
        "name": "the altar dice",
        # screenHalf: half the dice's mean width on screen (6.3 x 5.9 studs); sweep: its largest half-width over one
        # turn (judge_tools spinhide); face: half a face (the 5-stud cube)
        "solid": {"name": "AltarDice", "kind": "altar_dice", "center": [0, 0, 0], "screenHalf": 3.15, "sweep": 3.45,
                  "face": 2.5, "tag": "[M] ROLL-SPEC 5.2: the scene's dice (added by fxlint: fxcommon.SCENES)"},
        # studs under / over the dice centre, at the dice's depth, with the 12 px margins taken off: the roller's
        # RollTag top edge sits 1.07-1.74 studs under the centre from every roll camera, the ROLL sign text 4.68 over
        "freeBand": (-0.5, 4.1),
        # [Choice] 2026-10-03 (the user's decision on the real captures): in a reward / cinematic burst, a layer whose
        # whole visible life ends by 600 ms of effect time (EmitDelay + Lifetime max / TimeScale) may cover the ROLL /
        # PET SHOP signs: its top is +8.5. Estimated (x1.8 grid, not yet measured on a capture frame) 60-100 px under
        # the top of the 774-px CameraRoll view, against a Roblox top bar of about 58 px. The lower bound (the
        # RollTag, the odds text) does not change
        "briefBand": (-0.5, 8.5),
        "briefMs": 600.0,
        # ROLL-SPEC 5.3: the dice hops +1.2 studs at R (Back Out, 300 ms) and overshoots to +1.32 at 167 ms. A reward
        # that fires at R rides it. An anticipation ends on R, before the hop: its band keeps the full +4.1
        "hop": 1.32,
        "moves": "the dice bobs +-0.45 studs, spins 36 deg/s and hops +1.2 studs at R (ROLL-SPEC 5.3)",
        "keepouts": ("RollTag (the roller's odds tag, from R + 60 ms)", "roll_sign_text", "avatar_face"),
        "defaultLook": ("SparkleShell", "DiceBurst"),
    },
    "PetPop": {
        "name": "the PetPop billboard",
        "canvas": (4.2, 4.2),      # studs at popScale 1; ScreenFit keeps only this box clear
        # studs of ink allowed past the canvas on a side a place puts against a tag or the top bar. ScreenFit builds
        # those places AT the minimum gap (12 px at 1080p, 4 px on a phone, in pixels at any camera), so nothing is
        # left for the effect (g2r2 b2: 0.35 studs was the whole gap at 22.5 studs, and more at a near camera)
        "margin": 0.0,
        "tiers": ("Legendary", "Mythic"),   # ROLL-SPEC 4.2: the PetPop exists only after a Legendary or Mythic dismiss
        # the side of the canvas each place puts against a tag or the top bar
        "modes": {"above": (), "lowered": ("up",), "shrunk": (), "beside": ("left", "right")},
        "keepouts": ("RollTag",),
        "defaultLook": (),
    },
}
# [Choice] 2026-10-03: a reward / cinematic burst may put ink over a sign (the ROLL sign text, the PET SHOP sign) in
# frames up to SIGN_BRIEF_MS of effect time (the user's "under about half a second"); never over the pet, the RollTag
# (the odds text) or the HUD. A keep-out whose name matches SIGN_KEEPOUT is a sign ("RollSign", "roll_sign_text",
# "PetShopSign"; not "PetShopEgg", "Design" or "Signal"). SIGN_ABOVE_BAND: the signs wholly over the free band (the
# ROLL sign); the PET SHOP sign stands beside the dice at about dice-top height, inside the band's height
SIGN_KEEPOUT = re.compile(r"(roll|pet.?shop).?sign", re.I)
SIGN_ABOVE_BAND = re.compile(r"roll.?sign", re.I)
SIGN_BRIEF_MS = 600.0
ANTICIPATION = re.compile(r"anticipat|build-?up|wind-?up|spin-?up|tease|charge", re.I)

# Engine questions (PROPS 4.2) + Q2: id -> (question, fallback)
ENGINE_QUESTIONS = {
    "E1": ("Drag model: exponential (v0/Drag) or half-life (1.44 v0/Drag)?", "size every mover under both models (U3.3)"),
    "E2": ("VelocityParallel: which texture axis aligns with the velocity?", "draw streaks along X and keep Rotation +-90"),
    "E3": ("Is Shape (Disc, Sphere) applied on an Attachment?", "if ignored the layer emits from the point: accept it or re-host on a Part"),
    "E4": ("ShapePartial > 1 behaviour", "keep the library value; check the rim on the capture"),
    "E5": ("Squash mapping", "keep the library keys"),
    "E6": ("TextureLength under TextureMode Stretch", "keep TextureLength 1 unless the library sets it"),
    "E7": ("negative LightEmission on bright backdrops", "pro: keep the library value; Candy bans it"),
    "E8": ("TimeScale x Rate", "treat TimeScale as slowing motion and life only"),
    "E9": ("OneShot fps = frames x TimeScale / Lifetime, FlipbookFramerate ignored?",
           "set FlipbookFramerate to frames x TimeScale / Lifetime (30 at most): both readings then play alike (U10.5)"),
    "E10": ("Does a low graphics quality cut a loop's Rate?",
            "keep Rate x Lifetime >= 2 on a loop's hero card, so a cut never blinks it out"),
    "E11": ("ZOffset units: studs toward the camera?", "Z >= the solid's reach toward the camera + margin (dice: 3.69)"),
    "E12": ("Does FlipbookBlendFrames exist?", "not sent to the engine (extra)"),
    "E13": ("EmissionDirection frame: the attachment's axes or the parent's?", "aim by turning the attachment"),
    "E16": ("negative Speed on a Box Surface: gather or leave through the far face?", "life ~ half-size / |v|; else Size -> 0 at the centre"),
    "E17": ("Inward on an Attachment: what does it do?", "treat it as a point burst with a tiny spread"),
    "E18": ("SpreadAngle (180, 180): a full sphere or a half cone?", "use the library pair (360,360 or -360,360)"),
    "E19": ("Beam P2 = P3 - A1.WorldAxis x CurveSize1?", "set both end axes as the table says and compare the arc"),
    "Q2": ("Trail/Beam texture orientation (read 2026-10-17): V (image Y) runs along a Beam and a moving Trail; V=0 sits at a Beam's Attachment0 and at a Trail's head, U=0 on a Trail's Attachment0 edge", "draw along V (axis v, stroke_axis V) with any lead end at the image top; check the strip on the first capture (Wrap phase on a moving Trail is unread)"),
    "S7.2": ("Is a particle drawn 2 x Size wide (the working reading) or 1 x Size?",
             "at 1 x the hero is half as wide: run the sim with --size-mult 1 and report what is left of it"),
    "S7.4": ("Does FlipbookFramerate 0 with FlipbookStartRandom hold one random cell per particle?",
             "if the cells animate, point the role at single-image variants (one layer per pose)"),
    "DRAW": ("Draw order of one emitter's copies on different attachments at one ZOffset",
             "step each slot 0.05-0.1 studs toward the camera (U9.5)"),
}

# ---------------------------------------------------------------------------------------------
# Value helpers
# ---------------------------------------------------------------------------------------------
HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")


def num(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def load_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def dump_json(obj, path):
    Path(path).write_text(json.dumps(obj, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")


def seq_keys(v, default=0.0):
    """A NumberSequence as [(t, value, envelope)], sorted; a number is a constant sequence."""
    if v is None:
        return [(0.0, default, 0.0), (1.0, default, 0.0)]
    if num(v):
        return [(0.0, float(v), 0.0), (1.0, float(v), 0.0)]
    out = []
    for k in v:
        if isinstance(k, (list, tuple)) and len(k) >= 2 and num(k[0]) and num(k[1]):
            out.append((float(k[0]), float(k[1]), float(k[2]) if len(k) > 2 and num(k[2]) else 0.0))
    return sorted(out) or [(0.0, default, 0.0), (1.0, default, 0.0)]


def seq_at(v, t, default=0.0):
    ks = seq_keys(v, default)
    if t <= ks[0][0]:
        return ks[0][1]
    for a, b in zip(ks, ks[1:]):
        if a[0] <= t <= b[0]:
            u = 0.0 if b[0] == a[0] else (t - a[0]) / (b[0] - a[0])
            return a[1] + (b[1] - a[1]) * u
    return ks[-1][1]


def seq_peak(v, default=0.0):
    return max(k[1] for k in seq_keys(v, default))


def seq_min(v, default=0.0):
    return min(k[1] for k in seq_keys(v, default))


def seq_is_constant(v, default=0.0):
    ks = seq_keys(v, default)
    return max(k[1] for k in ks) - min(k[1] for k in ks) < 1e-9


def opacity_keys(transp):
    return [(t, 1.0 - v) for t, v, _ in seq_keys(transp, 0.0)]


def peak_opacity(transp):
    return max(o for _, o in opacity_keys(transp))


def rng(v, default=(0.0, 0.0)):
    """A NumberRange as (min, max); a number is (n, n)."""
    if v is None:
        return tuple(default)
    if num(v):
        return (float(v), float(v))
    if isinstance(v, (list, tuple)) and len(v) == 2 and all(num(x) for x in v):
        return (float(v[0]), float(v[1]))
    return tuple(default)


def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def luma(h):
    r, g, b = hex_rgb(h)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def colour_keys(c):
    if c is None:
        return [(0.0, "#FFFFFF"), (1.0, "#FFFFFF")]
    if isinstance(c, str):
        return [(0.0, c), (1.0, c)]
    return [(float(k[0]), str(k[1])) for k in c if isinstance(k, (list, tuple)) and len(k) >= 2]


def hsv_value(h):
    return max(hex_rgb(h))


def rgb_to_hex(c):
    return "#" + "".join(f"{int(round(min(max(float(x), 0.0), 1.0) * 255)):02X}" for x in c)


def darkest_shade(h):
    """U7.3 / PLAYBOOK 6.2: a hue's darkest shade: the 6.2 token of a tier or palette body, else body x TWIN_SHADE_K
    (the art core's darkest_shade)."""
    h = str(h).upper()
    if h in TWIN_BODY_RIM:
        return TWIN_BODY_RIM[h]
    return rgb_to_hex([x * TWIN_SHADE_K for x in hex_rgb(h)])


def twin_colour_ok(col, base_cols=()):
    """U7.3: a Candy twin colour is ink, a 6.2 twin token (grape, a hue's darkest-shade token) or the darkest shade of
    one of its base layer's colours (+-2/255 per channel); never #000000."""
    c = str(col).upper()
    if not HEX.match(c) or c == "#000000":
        return False
    if c in TWIN_DARKS:
        return True
    rgb = hex_rgb(c)
    for b in base_cols:
        if HEX.match(str(b)) and all(abs(x - y) <= 2.0 / 255 + 1e-9 for x, y in zip(rgb, hex_rgb(darkest_shade(b)))):
            return True
    return False


def kit_layout_problem(L):
    """G13: why a layer does not play its kit texture at the texture's own layout, or None (also None for a role
    with no KIT_SHEETS entry: a kit.x.* role is drawn new at the layer's layout)."""
    spec = KIT_SHEETS.get((L.get("texture") or {}).get("role"))
    if not spec:
        return None
    cls, p, want = L.get("class"), L.get("props") or {}, spec["layout"]
    if cls in ("Beam", "Trail"):
        return None if want == "strip" else f"a {cls} plays a strip; {want} is a sprite layout"
    if want == "strip":
        return f"a {cls} cannot play a strip role (Beam or Trail only)"
    if cls in ("ImageLabel", "Part + Decal", "MeshPart"):
        return None if want == "None" else (f"a {cls} shows the whole image, and this texture is a {want} sheet: point "
                                            "the role at a single-image kit variant")
    if cls != "ParticleEmitter":
        return None
    lay = p.get("FlipbookLayout") or "None"
    if lay != want:
        return f"FlipbookLayout {lay}, the texture is {'a single image' if want == 'None' else 'a ' + want + ' sheet'}"
    if want == "None":
        return None
    mode = p.get("FlipbookMode") or "Loop"
    if mode not in spec["modes"]:
        return f"FlipbookMode {mode}; the sheet plays as {' or '.join(spec['modes'])}"
    if spec.get("variant") and mode == "Loop":
        fr = rng(p.get("FlipbookFramerate"), (1.0, 1.0))
        if max(abs(fr[0]), abs(fr[1])) > 1e-9 or p.get("FlipbookStartRandom") is not True:
            return (f"a variant sheet played as a Loop at {fr[0]:g}-{fr[1]:g} fps (StartRandom "
                    f"{p.get('FlipbookStartRandom')}): each particle morphs through the poses; play it static "
                    "(FlipbookFramerate 0, FlipbookStartRandom true)")
    return None


# ---------------------------------------------------------------------------------------------
# Geometry (Roblox conventions: +Y up, Front = -Z; Orientation = YXZ Euler degrees)
# ---------------------------------------------------------------------------------------------
def v_add(a, b):
    return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]


def v_sub(a, b):
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]


def v_scale(a, s):
    return [a[0] * s, a[1] * s, a[2] * s]


def v_dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def v_cross(a, b):
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


def v_len(a):
    return math.sqrt(v_dot(a, a))


def v_norm(a):
    n = v_len(a)
    return [a[0] / n, a[1] / n, a[2] / n] if n > 1e-12 else [0.0, 0.0, 0.0]


def m_mul(A, B):
    return [[sum(A[i][k] * B[k][j] for k in range(3)) for j in range(3)] for i in range(3)]


def m_vec(A, v):
    return [A[i][0] * v[0] + A[i][1] * v[1] + A[i][2] * v[2] for i in range(3)]


def rot_x(deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return [[1, 0, 0], [0, c, -s], [0, s, c]]


def rot_y(deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return [[c, 0, s], [0, 1, 0], [-s, 0, c]]


def rot_z(deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return [[c, -s, 0], [s, c, 0], [0, 0, 1]]


IDENTITY = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]


def from_orientation(rot):
    """CFrame.fromOrientation(rx, ry, rz) in degrees = Ry * Rx * Rz (the Part.Orientation convention)."""
    if not rot:
        return IDENTITY
    rx, ry, rz = (float(x) for x in rot)
    return m_mul(m_mul(rot_y(ry), rot_x(rx)), rot_z(rz))


def axes_matrix(axis):
    """Attachment rotation from {Axis, SecondaryAxis}: columns X = Axis, Y = SecondaryAxis (orthogonalised),
    Z = X x Y. Front = -Z = SecondaryAxis x Axis."""
    ax = v_norm((axis or {}).get("Axis", [1, 0, 0]))
    sec = (axis or {}).get("SecondaryAxis", [0, 1, 0])
    sec = v_norm(v_sub(sec, v_scale(ax, v_dot(sec, ax))))
    z = v_cross(ax, sec)
    return [[ax[0], sec[0], z[0]], [ax[1], sec[1], z[1]], [ax[2], sec[2], z[2]]]


NORMAL_VEC = {"Top": [0, 1, 0], "Bottom": [0, -1, 0], "Front": [0, 0, -1], "Back": [0, 0, 1],
              "Right": [1, 0, 0], "Left": [-1, 0, 0]}


def angle_to_plane_deg(view_dir, normal):
    """Camera-to-plane angle: 90 deg looks straight at the plane, 0 deg sees it edge-on."""
    d = abs(v_dot(v_norm(view_dir), v_norm(normal)))
    return math.degrees(math.asin(min(1.0, d)))


# ---------------------------------------------------------------------------------------------
# Drag (U3.3, E1): both readings
# ---------------------------------------------------------------------------------------------
def drag_numbers(speed_max, drag):
    """Returns dict(reach_exp, reach_half, t90_exp, t90_half) for a mover, or None when Drag <= 0."""
    if drag is None or drag <= 0:
        return None
    return {"reach_exp": speed_max / drag, "reach_half": 1.4427 * speed_max / drag,
            "t90_exp": 2.3026 / drag, "t90_half": 3.3219 / drag}


# ---------------------------------------------------------------------------------------------
# The altar dice reach toward a camera (U5.5, E11): a port of judge_tools/dicereach.py
# ---------------------------------------------------------------------------------------------
def dice_reach(cam_world, rest=ANCHORS["altar.dice_centre"], lift=0.0):
    """Max reach of the tilted, spinning 5-stud dice toward the camera over a full spin (studs from the rest
    centre along the camera ray). ROLL-SPEC 5.1/5.3: rounded cube (5 x 4.2 x 4.2 blocks, 0.8 corner balls at
    +-2.1), tilted 22 deg about X, spinning about the tilted Y."""
    u = v_norm(v_sub(list(cam_world), list(rest)))
    pts = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                s = (sx, sy, sz)
                pts.append(([2.1 * s[0], 2.1 * s[1], 2.1 * s[2]], 0.4))
                for perm in ((2.5, 2.1, 2.1), (2.1, 2.5, 2.1), (2.1, 2.1, 2.5)):
                    pts.append(([perm[0] * s[0], perm[1] * s[1], perm[2] * s[2]], 0.0))
    hi = -1e9
    tilt = rot_x(22.0)
    for step in range(720):
        R = m_mul(tilt, rot_y(step * 0.5))
        m = max(v_dot(v_add(m_vec(R, p), [0, lift, 0]), u) + r for p, r in pts)
        hi = max(hi, m)
    return hi


# ---------------------------------------------------------------------------------------------
# Placement: every part and attachment in the anchor (effect) frame, and the camera
# ---------------------------------------------------------------------------------------------
def look_at_matrix(pos, target):
    """Rotation of CFrame.lookAt(pos, target): columns right, up, back (-look)."""
    look = v_norm(v_sub(target, pos))
    right = v_norm(v_cross(look, [0.0, 1.0, 0.0]))
    if v_len(right) < 1e-9:
        right = [1.0, 0.0, 0.0]
    up = v_cross(right, look)
    back = v_scale(look, -1.0)
    return [[right[0], up[0], back[0]], [right[1], up[1], back[1]], [right[2], up[2], back[2]]]


def anchor_world(doc):
    """(world position, world rotation) of the effect's anchor; (0,0,0)/identity when unknown."""
    a = doc.get("anchor") or {}
    pos = a.get("pos")
    if pos is None and a.get("ref") in ANCHORS:
        pos = list(ANCHORS[a["ref"]])
    cf = a.get("cframe") or {}
    if pos is None and cf.get("pos"):
        pos = cf["pos"]
    return list(pos or [0.0, 0.0, 0.0]), from_orientation(cf.get("rot"))


def camera_world(doc, name=None):
    """(camera world pos, lookAt world pos) for the doc's camera or a named camera; None if unknown."""
    cam = dict(doc.get("camera") or {})
    if name:
        cam = dict(CAMERAS.get(name, {"name": name}))
    elif cam.get("name") in CAMERAS and "pos" not in cam:
        cam.update(CAMERAS[cam["name"]])
    if "pos" not in cam or "lookAt" not in cam:
        return None
    if cam.get("relative"):
        apos, arot = anchor_world(doc)
        return v_add(apos, m_vec(arot, cam["pos"])), v_add(apos, m_vec(arot, cam["lookAt"]))
    return list(cam["pos"]), list(cam["lookAt"])


def model_rotation(doc, camera=None):
    """The rotation the runtime gives the whole effect in the anchor frame: the camera's rotation when the
    host faces the camera (FxPlayer pivots the model to CFrame.new(anchor) * camera.CFrame.Rotation), else
    identity. camera False = the template frame (the builder)."""
    host = doc.get("host") or {}
    cam = camera if camera is not None else camera_world(doc)
    if host.get("facing") != "camera" or not cam:
        return IDENTITY
    _, arot = anchor_world(doc)
    At = [[arot[j][i] for j in range(3)] for i in range(3)]
    return m_mul(At, look_at_matrix(cam[0], cam[1]))


def part_frames(doc, camera=None):
    """name -> (pos, R) in the anchor frame for the host and every part. With the host `facing: camera`
    the whole template turns by the camera rotation (model_rotation); every part keeps its template offset
    inside that frame."""
    out = {}
    Rm = model_rotation(doc, camera)
    for p in [doc.get("host") or {}] + list(doc.get("parts") or []):
        cf = p.get("cframe") or {}
        R = m_mul(Rm, from_orientation(cf.get("rot")))
        out[p.get("name")] = (m_vec(Rm, list(cf.get("pos") or [0.0, 0.0, 0.0])), R)
    return out


def attachment_frames(doc, camera=None):
    """name -> (pos, R) in the anchor frame. `world: true` means pos and axes are in the template (model)
    frame, whatever the parent's rotation (the builder writes WorldCFrame in the template)."""
    parts = part_frames(doc, camera)
    Rm = model_rotation(doc, camera)
    out = {}
    for a in doc.get("attachments") or []:
        A = axes_matrix(a.get("axis"))
        if a.get("world"):
            out[a["name"]] = (m_vec(Rm, list(a.get("pos") or [0, 0, 0])), m_mul(Rm, A))
            continue
        P, R = parts.get(a.get("parent"), ([0.0, 0.0, 0.0], IDENTITY))
        out[a["name"]] = (v_add(P, m_vec(R, a.get("pos") or [0, 0, 0])), m_mul(R, A))
    return out


def to_world(doc, p):
    apos, arot = anchor_world(doc)
    return v_add(apos, m_vec(arot, p))


def layer_parents(L):
    par = L.get("parent")
    if L.get("class") in ("Beam", "Trail"):
        return [L.get("a0")]
    return list(par) if isinstance(par, list) else [par]


def layer_origin(doc, L, camera=None):
    """(pos, R) of a layer's first parent in the anchor frame (attachment or part), or None."""
    atts = attachment_frames(doc, camera)
    parts = part_frames(doc, camera)
    for p in layer_parents(L):
        if p in atts:
            return atts[p]
        if p in parts:
            return parts[p]
    return None


def instance_count(L):
    """How many engine instances a layer builds: one per parent in a list, times `copies`."""
    n = len(L["parent"]) if isinstance(L.get("parent"), list) else 1
    return n * int(L.get("copies") or 1)


def emit_delays(L):
    """EmitDelay (seconds) of each engine instance of a layer, in build order: the attribute plus EmitDelayStep per
    instance (TM3: the slots of a glint tail fire one after another; the builder writes each copy's own EmitDelay)."""
    a = L.get("attributes") or {}
    base = float(a.get("EmitDelay") or 0.0)
    step = float(a.get("EmitDelayStep") or 0.0)
    return [base + step * i for i in range(instance_count(L))]


def tier_view(doc, tier):
    """A copy of the doc resolved for one tier: tierProps / tierAttributes applied, layers whose `tiers`
    exclude the tier dropped. tier None returns the doc unchanged."""
    import copy
    if not tier:
        return doc
    d = copy.deepcopy(doc)
    keep = []
    for L in d.get("layers") or []:
        ts = L.get("tiers")
        if ts and "all" not in ts and tier not in ts:
            continue
        tp = (L.get("tierProps") or {}).get(tier)
        if isinstance(tp, dict):
            L.setdefault("props", {}).update(tp)
        ta = (L.get("tierAttributes") or {}).get(tier)
        if isinstance(ta, dict):
            L.setdefault("attributes", {}).update(ta)
        keep.append(L)
    d["layers"] = keep
    return d


def layer_live(L):
    """Particles alive at once from one layer (all instances): EmitCount + Rate x min(window, Lifetime)."""
    if L.get("class") != "ParticleEmitter":
        return 0.0
    p, a = L.get("props") or {}, L.get("attributes") or {}
    life = rng(p.get("Lifetime"), (1.0, 1.0))[1]
    rate = float(p.get("Rate") or 0.0) if num(p.get("Rate")) else 0.0
    win = a.get("EmitDuration") or a.get("Duration") or 0.0
    stream = rate * (min(float(win), life) if win else life) if rate > 0 else 0.0
    return (float(a.get("EmitCount") or 0.0) + stream) * instance_count(L)
