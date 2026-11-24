#!/usr/bin/env python3
"""make_fixtures.py - writes the regression fixtures in tests/fixtures/ (deterministic; no network).

  python make_fixtures.py

red_b1 .. red_b4: the baseline's red layers (vfxskills/red/b*/recipe.json), hand-converted into
gaxia.vfx.recipe/2 with the red values kept (BASELINE S1.4 "Regression fixtures"). fxlint must report every
"Must flag" case on them, and recipe2luau must refuse red_b4 (an attachment under the Model RollAltar: M1).

fixed_b1, fixed_b2, fixed_b3 (+ fixed_b3_idle), fixed_b4 (+ fixed_b4_ui): the judges' fixed values
(judgements/red-b*-props.md section 6). fxlint must pass them (exit 0) and recipe2luau must build them.
The derived block, budget.computed and the auto-derived unknowns of the fixed files are written by
fxlint.write_back, exactly as `fxlint.py --write` does.
"""
from __future__ import annotations

import copy
import json
import math
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
SCRIPTS = HERE.parent
sys.path.insert(0, str(SCRIPTS))

import fxcommon as F  # noqa: E402
import fxlint  # noqa: E402

OUT = HERE / "fixtures"
FLAGS = {"Transparency": 1, "Anchored": True, "CanCollide": False, "CanQuery": False, "CanTouch": False,
         "CastShadow": False}
JOB = {"reward": "reward", "cinematic": "reward (cinematic)", "ambient": "ambience", "feedback": "feedback"}
PE_BASE = {
    "Enabled": False, "Rate": 0, "Shape": "Box", "ShapeStyle": "Volume", "ShapeInOut": "Outward",
    "ShapePartial": 1, "EmissionDirection": "Top", "Speed": [0, 0], "SpreadAngle": {"x": 0, "y": 0}, "Drag": 0,
    "Acceleration": [0, 0, 0], "LockedToPart": False, "TimeScale": 1, "VelocityInheritance": 0,
    "WindAffectsDrag": False, "Orientation": "FacingCamera", "Rotation": [0, 0], "RotSpeed": [0, 0],
    "Squash": [[0, 0], [1, 0]], "Color": "#FFFFFF", "LightEmission": 0, "LightInfluence": 0, "Brightness": 1,
    "ZOffset": 0, "FlipbookLayout": "None",
}
FIRST_STEP = {"t_ms": 0, "layer": "*", "action": "before the trigger: the template ships every emitter, beam, trail "
                                                   "and light Enabled false (the editor preview is off); FxPlayer "
                                                   "clones it and never enables a burst layer"}


def r4(v):
    return [round(float(x), 4) for x in v]


def cross(a, b):
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


def att(name, parent, pos, axis=(1, 0, 0), sec=(0, 1, 0), tag="[Choice] fixture", axis_tag="[Choice] default axes",
        **kw):
    d = {"name": name, "parent": parent, "pos": r4(pos), "axis": {"Axis": r4(axis), "SecondaryAxis": r4(sec)},
         "front": r4(cross(sec, axis)), "up": r4(sec), "axis_tag": axis_tag, "tag": tag}
    d.update(kw)
    return d


def aimed(name, parent, pos, deg, **kw):
    """An attachment whose +X (Axis) points at `deg` in its parent's XY plane: EmissionDirection Right throws
    along it (U9.2: pre-aimed, never re-aimed)."""
    a = math.radians(deg)
    return att(name, parent, pos, (math.cos(a), math.sin(a), 0), (-math.sin(a), math.cos(a), 0),
               axis_tag=f"[Choice] Axis at {deg} deg in the parent's XY plane", **kw)


def part(name, size, pos=(0, 0, 0), rot=(0, 0, 0), facing="anchor", cls="Part", where="", tag="[Choice] fixture",
         **kw):
    d = {"name": name, "class": cls, "size": r4(size), "cframe": {"pos": r4(pos), "rot": r4(rot)}, "facing": facing}
    d.update(FLAGS)
    d.update({"weld": "none: an anchored template part (FxPlayer pivots the model)", "where": where or
              f"ReplicatedStorage.VFX.<effect>.{name}", "tag": tag})
    d.update(kw)
    return d


def pe(name, role, parent, props, attrs=None, mode="burst", tex=None, tag="[Choice] fixture", **kw):
    p = copy.deepcopy(PE_BASE)
    p.update(props)
    L = {"name": name, "role": role, "class": "ParticleEmitter", "parent": parent, "props": p,
         "attributes": attrs or {}, "fire": {"mode": mode}, "texture": tex, "tag": tag}
    L.update(kw)
    return L


def tex(role, grid="1x1", kind="our kit texture", **kw):
    d = {"role": role, "kind": kind, "grid": grid}
    d.update(kw)
    return d


def meta(name, typ, kind, cls, focal, viewers, event, rm, tiers=None, **kw):
    m = {"name": name, "type": typ, "kind": kind, "style": "candy", "job": JOB[cls], "class": cls, "focal": focal,
         "viewers": viewers, "event": event, "reduced_motion": rm}
    if tiers:
        m["tiers"] = tiers
    m.update(kw)
    return m


def recipe(m, anchor, camera, host, atts, layers, steps, cleanup_ms, parts=None, scale=None, verify=None, **extra):
    d = {"schema": F.SCHEMA_ID, "meta": m, "anchor": anchor, "camera": camera, "host": host}
    if parts:
        d["parts"] = parts
    contract = {"steps": [FIRST_STEP] + steps}
    if cleanup_ms is not None:
        contract["cleanup_ms"] = cleanup_ms
    d.update({"attachments": atts, "layers": layers, "firing": {"contract": contract},
              "scale": scale or {"referenceStuds": 5, "reference": "the 5-stud altar dice", "s": 1},
              "unknowns": [], "verify": verify or {"librarySheets": ["refstudy/props (PROPS chapter 2 sheets)"],
                                                   "captureAngles": [camera.get("name")]}})
    d.update(extra)
    return d


DICE = {"name": "Dice", "kind": "altar_dice", "center": [0, 0, 0], "tag": "[M] ROLL-SPEC 5.1/5.3: the 5-stud dice"}
ANCHOR_DICE = {"kind": "world", "ref": "altar.dice_centre", "tag": "[M] U9.4: world (-16, 10.81, -8)"}


# ---------------------------------------------------------------------------------------------
# red fixtures (the red values, hand-converted)
# ---------------------------------------------------------------------------------------------
def red_b1():
    slots = [4, 27, 49, 140, 162, 185, 213, 238, 310, 333]
    atts = [att("B1_Hero", "RollAltar_Base", (0, 10.2, 0), tag="[I] red: 'Attachment B1_Hero in RollAltar.Base'")]
    for i, a in enumerate(slots, 1):
        r = math.radians(a)
        atts.append(aimed(f"B1_Bit{i:02d}", "B1_Rig", (3.2 * math.cos(r), 3.2 * math.sin(r), 0), a,
                          tag="[I] red slot"))
    for i, a in enumerate((20, 150, 290), 1):
        r = math.radians(a)
        atts.append(aimed(f"B1_Glint{i}", "B1_Rig", (4 * math.cos(r), 4 * math.sin(r), 0), a, tag="[I] red slot"))
    host = {"name": "B1_Rig", "class": "Part", "facing": "camera", "where": "an attachment frame at the dice centre",
            "tag": "[I] red: a frame turned to the local camera when it fires"}
    parts = [{"name": "RollAltar_Base", "class": "Part", "existing": True,
              "cframe": {"pos": [0, -10.2, 0], "rot": [0, 0, 90]}, "where": "workspace.RollAltar.Base",
              "tag": "[M] ROLL-SPEC 5.1: the base is a cylinder turned (0, 0, 90)"}]
    burst = pe("Burst", "hero: Legendary candy starburst", "B1_Hero", {
        "Size": [[0, 11.2, 0], [0.06, 14.8, 0], [0.16, 14.0, 0], [1, 14.8, 0]],
        "Transparency": [[0, 0.2, 0], [0.88, 0.2, 0], [1, 1, 0]], "Lifetime": [0.48, 0.48], "Speed": [0, 0],
        "SpreadAngle": [0, 0], "ZOffset": 4.0, "FlipbookLayout": "Grid4x4", "FlipbookMode": "OneShot",
        "FlipbookFramerate": [1, 1], "FlipbookStartRandom": False, "FlipbookBlendFrames": False},
        {"EmitCount": 1}, tex=tex("red.burst_legendary", "4x4", "red: burst_legendary_4x4.png", frames=16),
        rank="hero", tag="[I] red b1")
    layers = [burst]
    for i in range(1, 11):
        layers.append(pe(f"CandyBits{i:02d}", "candy bits (debris)", f"B1_Bit{i:02d}", {
            "Size": [[0, 0.5, 0], [0.07, 1.9, 0], [0.2, 1.75, 0], [0.5, 1.5, 0], [0.8, 1.1, 0], [1, 0, 0]],
            "Transparency": [[0, 0, 0], [0.9, 0, 0], [1, 1, 0]], "Lifetime": [0.8, 0.95], "Speed": [11, 14],
            "SpreadAngle": [3, 3], "EmissionDirection": "Right", "Acceleration": [0, -11, 0], "Drag": 3.2,
            "Rotation": [0, 360], "RotSpeed": [-220, 220], "ZOffset": 4.0, "FlipbookLayout": "Grid2x2",
            "FlipbookMode": "Loop", "FlipbookFramerate": [0, 0], "FlipbookStartRandom": True},
            {"EmitCount": 1, "EmitDelay": 0.03}, tex=tex("red.candy_bits", "2x2", "red: candy_bits_2x2.png"),
            rank="support", tag="[I] red b1 (10 emitters, identical properties)"))
    layers.append(pe("GlintTail", "glint tail", ["B1_Glint1", "B1_Glint2", "B1_Glint3"], {
        "Size": [[0, 2.7, 0], [0.15, 3.1, 0], [0.6, 2.6, 0], [1, 0, 0]],
        "Transparency": [[0, 0, 0], [0.86, 0, 0], [1, 1, 0]], "Lifetime": [0.75, 0.75], "SpreadAngle": [0, 0],
        "ZOffset": 4.0, "Rotation": [0, 45], "RotSpeed": [-30, 30], "FlipbookLayout": "Grid4x4",
        "FlipbookMode": "OneShot"},
        {"EmitCount": 1, "EmitDelay": 0.365},
        tex=tex("red.glint_legendary", "4x4", "red: glint_legendary_4x4.png", frames=16,
                edgeFrames={"first": 0.48, "last": 0.0}), rank="support", tag="[I] red b1 (3 emitters)"))
    steps = [{"t_ms": 0, "layer": "Burst", "action": "Emit(1)"}]
    steps += [{"t_ms": 30, "layer": f"CandyBits{i:02d}", "action": "Emit(1)"} for i in range(1, 11)]
    steps += [{"t_ms": t, "layer": "GlintTail", "action": "Emit(1) on the next slot"} for t in (365, 490, 615)]
    m = meta("red_b1_legendary_burst", "burst.explosion", "burst", "cinematic", "Burst", "spectators",
             {"name": "Rolled", "origin": "R"}, "off", ["Legendary"])
    return recipe(m, ANCHOR_DICE, {"name": "CameraRoll"}, host, atts, layers, steps, 1300, parts=parts,
                  verify={"librarySheets": ["none: the baseline run had no library study"]}, solids=[DICE])


def red_b2():
    puffs = []
    for i, a in enumerate((-22, 50, 124, 200), 1):
        r = math.radians(a)
        puffs.append({"name": f"Puff_{i}", "parent": "PoofRig",
                      "pos": r4((1.5 * math.cos(r), 1.5 * math.sin(r) - 0.1, 0)), "tag": "[I] red: SpawnAngles slot"})
    tws = [{"name": f"Tw_{i}", "parent": "PoofRig", "pos": p, "tag": "[I] red: SpawnAt slot"}
           for i, p in enumerate(([0.4, 2.26, 0], [-2.69, 1.09, 0], [3.07, 0.43, 0]), 1)]
    host = part("PoofRig", (0.2, 0.2, 0.2), facing="camera", tag="[I] red: a camera-facing plane at the pet")
    puff = pe("HatchPuffs", "whipped-cream candy clouds", [a["name"] for a in puffs], {
        "Lifetime": [0.54, 0.66], "Speed": [6.0, 6.6], "Drag": 10, "Acceleration": [0, 1.5, 0],
        "EmissionDirection": "Front", "Shape": "Disc", "ShapeStyle": "Surface", "ShapeSize": [3.0, 3.0, 0.2],
        "SpreadAngle": [0, 0], "Size": [[0, 2.1], [0.07, 2.75], [0.15, 3.05], [0.5, 2.95], [0.8, 2.75], [1, 2.35]],
        "Transparency": [[0, 0], [1, 0]], "Rotation": [-18, 18], "RotSpeed": [-20, 20], "ZOffset": -1.5,
        "FlipbookLayout": "Grid4x4", "FlipbookMode": "OneShot"},
        {"EmitCount": 4}, tex=tex("red.hatch_puff", "4x4", "red: hatch_puff_4x4.png", frames=16), rank="hero",
        tag="[I] red b2")
    tw = pe("Twinkles", "twinkles", [a["name"] for a in tws], {
        "Lifetime": [0.38, 0.42], "Speed": [1.0, 1.2], "Drag": 3, "EmissionDirection": "Front", "Shape": "Sphere",
        "ShapeStyle": "Surface", "ShapeSize": [0.1, 0.1, 0.1], "SpreadAngle": [0, 0],
        "Size": [[0, 0.35], [0.2, 1.45], [0.45, 1.5], [0.75, 1.1], [1, 0.4]], "Transparency": [[0, 0], [1, 0]],
        "Rotation": [-10, 10], "RotSpeed": [35, 60], "ZOffset": 0.5, "FlipbookLayout": "Grid2x2",
        "FlipbookMode": "OneShot"},
        {"EmitCount": 1, "EmitDelay": 0.1}, tex=tex("red.twinkle", "2x2", "red: twinkle_2x2.png", frames=4),
        rank="support", tag="[I] red b2")
    steps = [{"t_ms": 0, "layer": "HatchPuffs", "action": "Emit(1) on each of the 4 rim attachments, same frame"}]
    steps += [{"t_ms": t, "layer": "Twinkles", "action": "Emit(1) on the next slot attachment"} for t in (100, 167, 233)]
    m = meta("red_b2_hatch_poof", "hatch.poof", "burst", "reward", "HatchPuffs", "all",
             {"name": "HatchPop", "origin": "hatch"}, "off")
    return recipe(m, {"kind": "world", "ref": "pet_visual_centre", "tag": "[I] red: a fixed point, not the PetPop"},
                  {"name": "booth_close"}, host, puffs + tws, [puff, tw], steps, None,
                  verify={"librarySheets": ["none: the baseline run had no library study"],
                          "metrics": {"near_white_max": 0.0057, "note": "red sim: 0.33-0.57 % near-white at Common"}})


def red_b3():
    host = {"name": "AuraHost", "class": "Part", "size": [0.2, 0.2, 0.2], "cframe": {"pos": [0, 0.05, 0]},
            "facing": "anchor", **FLAGS, "weld": "none", "where": "the pedestal top centre", "tag": "[I] red"}
    parts = [
        {"name": "MotesL", "class": "Part", "size": [0.2, 0.2, 0.2], "cframe": {"pos": [-2.025, 0.15, -0.025]},
         "facing": "anchor", **FLAGS, "weld": "none", "where": "left of the pet", "tag": "[I] red"},
        {"name": "MotesR", "class": "Part", "size": [0.2, 0.2, 0.2], "cframe": {"pos": [1.8, 0.15, 0.025]},
         "facing": "anchor", **FLAGS, "weld": "none", "where": "right of the pet", "tag": "[I] red"},
        {"name": "GlintHost", "class": "Part", "size": [0.2, 0.2, 0.2], "cframe": {"pos": [0, 2.5, 0.5]},
         "facing": "anchor", **FLAGS, "weld": "none", "where": "above the pet", "tag": "[I] red"},
    ]
    atts = [{"name": "PetFeet", "parent": "AuraHost", "pos": [0, 0, 0], "tag": "[I] red: no axes written"}]
    ring = pe("AuraRing", "aura ring", "AuraHost", {
        "Enabled": True, "Rate": 0.5, "Lifetime": [3.2, 3.2], "Speed": [0.01, 0.01], "SpreadAngle": [0, 0],
        "EmissionDirection": "Top", "Orientation": "VelocityPerpendicular",
        "Size": [[0, 2.7, 0], [0.3, 3.45, 0], [0.65, 3.8, 0], [1, 3.95, 0]],
        "Transparency": [[0, 1, 0], [0.18, 0.4, 0], [0.5, 0.46, 0], [0.8, 0.76, 0], [1, 1, 0]],
        "Rotation": [0, 360], "RotSpeed": [12, 12], "ZOffset": 0, "Color": [[0, "#FFFFFF"], [1, "#FFFFFF"]]},
        mode="loop", tex=tex("red.aura_ring", "1x1", "red: aura_ring.png", visibleFrac=0.856), tag="[I] red b3")
    motes = []
    for side, rate in (("L", 1.6), ("R", 1.4)):
        motes.append(pe(f"SugarMotes{side}", "sugar motes", f"Motes{side}", {
            "Enabled": True, "Rate": rate, "Lifetime": [2.2, 2.8], "Speed": [0.8, 1.15], "SpreadAngle": [4, 4],
            "EmissionDirection": "Top", "Acceleration": [0, 0.15, 0], "Drag": 0.55,
            "Size": [[0, 0, 0], [0.14, 0.9, 0.12], [0.45, 0.76, 0.1], [0.8, 0.55, 0.08], [1, 0, 0]],
            "Transparency": [[0, 1, 0], [0.12, 0.42, 0], [0.7, 0.46, 0], [1, 1, 0]], "Rotation": [-25, 25],
            "RotSpeed": [-40, 40], "ZOffset": 0}, mode="loop", tex=tex("red.sugar_mote", "1x1", "red: sugar_mote.png"),
            tag="[I] red b3"))
    glints = pe("IdleGlints", "idle glints", "GlintHost", {
        "Enabled": True, "Rate": 0, "Lifetime": [1.8, 2.2], "Speed": [0, 0], "SpreadAngle": [0, 0],
        "EmissionDirection": "Front",
        "Size": [[0, 0, 0], [0.1, 1.85, 0], [0.22, 1.5, 0], [0.7, 1.38, 0], [0.88, 0.9, 0], [1, 0, 0]],
        "Transparency": [[0, 1, 0], [0.07, 0.4, 0], [0.78, 0.4, 0], [1, 1, 0]], "Rotation": [-15, 15],
        "RotSpeed": [-20, 20], "ZOffset": 0},
        mode="burst", tex=tex("red.idle_glint", "1x1", "red: idle_glint.png"), tag="[I] red b3")
    steps = [{"t_ms": 0, "layer": "AuraRing", "action": "Enabled = true while the pet is out"},
             {"t_ms": 0, "layer": "SugarMotesL", "action": "Enabled = true while the pet is out"},
             {"t_ms": 0, "layer": "SugarMotesR", "action": "Enabled = true while the pet is out"},
             {"t_ms": 1000, "layer": "IdleGlints", "action": "every 1.0 s: GlintHost.CFrame = the next slot; Emit(1)"}]
    m = meta("red_b3_pet_aura", "body.pet_aura", "loop", "ambient", None, "all", {"name": "loop", "origin": "loop"},
             "keep", ["Epic"])
    cam = {"name": "altar_play", "pos": [0, 5.63, 21.78], "lookAt": [0, 0, 0], "relative": True, "fovDeg": 70,
           "tag": "[I] red: the pet capture at a 14.5 deg pitch"}
    return recipe(m, {"kind": "part", "ref": "Pedestal.Top", "tag": "[I] red: a stand-in pedestal"}, cam, host, atts,
                  [ring] + motes + [glints], steps, 3000, parts=parts,
                  verify={"librarySheets": ["none: the baseline run had no library study"]},
                  existing=[{"name": "twinkle_ambience", "status": "kept", "rank": "ambient",
                             "recipe": "gaxia-ui/design/presets/candy-night/vfx/recipes/twinkle_ambience.json",
                             "note": "[I] red: the v1 altar twinkles stay on"}],
                  keepouts=[{"name": "pedestal_top", "kind": "disc", "center": [0, 0, 0], "radius": 1.98,
                             "contain": True, "layers": ["AuraRing"], "tag": "[I] the 1.98-stud cream top"}])


def red_b4():
    host = part("FxHost", (1, 1, 1), facing="camera", tag="[I] red")
    parts = [{"name": "RollAltar", "class": "Model", "existing": True, "cframe": {"pos": [0, -10.2, 0]},
              "where": "workspace.RollAltar", "tag": "[I] red: 'one emitter on Attachment StreakPoint in "
                                                     "SwooshRig's parent'"},
             part("TrailRig", (0.2, 0.2, 0.2), tag="[I] red: the orbit rig (no axis written)"),
             {"name": "RevealGui", "class": "Frame", "sizeH": [6, 6], "zindex": 1,
              "where": "PlayerGui.CandyRollFx", "tag": "[I] red"}]
    atts = [att("StreakPoint", "RollAltar", (0, 10.2, 3), tag="[I] red: re-aimed per comet"),
            att("CometA0", "TrailRig", (3.4, -0.95, 0), tag="[I] red"),
            att("CometA1", "TrailRig", (3.4, 0.95, 0), tag="[I] red")]
    comets = pe("Comets", "sugar comets converging into the dice", "StreakPoint", {
        "Lifetime": [0.2, 0.3], "Speed": [14, 18], "Drag": -2.5, "EmissionDirection": "Front",
        "Orientation": "VelocityParallel", "Size": [[0, 0.8], [1, 2.4]], "Transparency": [[0, 0], [0.8, 0], [1, 1]],
        "ZOffset": 3.9}, {"EmitCount": 3},
        tex=tex("kit.sugar_streak", "1x1", "sugar streak", lead_edge="+X"), rank="support", tag="[I] red b4")
    trail = {"name": "SpinTrail", "role": "candy ribbon swoosh", "class": "Trail", "a0": "CometA0", "a1": "CometA1",
             "farEnd": "[I] the rig's second attachment",
             "props": {"Lifetime": 0.35, "MinLength": 0.1, "WidthScale": [[0, 1], [1, 0.45]],
                       "Transparency": [[0, 0], [1, 1]], "Color": [[0, "#FFFFFF"], [1, "#FFFFFF"]],
                       "LightEmission": 0.2, "LightInfluence": 0, "FaceCamera": False, "TextureMode": "Static",
                       "TextureLength": 2.0},
             "attributes": {}, "fire": {"mode": "window"},
             "texture": {"role": "kit.strand_strip", "kind": "ribbon strip", "stroke_axis": "V", "aspect": 2.0},
             "tag": "[I] red b4"}
    pop = {"name": "SugarPop", "role": "hero pop sticker", "class": "ImageLabel", "parent": "RevealGui",
           "props": {"ImageColor3": "#FFFFFF"}, "attributes": {}, "fire": {"mode": "ui"},
           "texture": {"role": "kit.candy_star", "kind": "pop sticker"}, "rank": "hero",
           "ui": {"lifetime_s": 1.2, "sizeKeysH": [[0, 0.34], [0.2, 1.0], [1, 1.0]], "transparencyKeys": [[0, 0], [1, 0]]},
           "tag": "[I] red b4"}
    rays = {"name": "CandyRays", "role": "rays", "class": "ImageLabel", "parent": "RevealGui",
            "props": {"ZIndex": 2}, "attributes": {}, "fire": {"mode": "ui"},
            "texture": {"role": "kit.stripe_rays", "kind": "ray sheet"}, "rank": "backdrop",
            "ui": {"lifetime_s": 2.0, "hold": True, "spin_dps": 20, "sizeKeysH": [[0, 4], [1, 4]],
                   "transparencyKeys": [[0, 0.08], [1, 0.08]]}, "tag": "[I] red b4"}
    steps = []
    for i, t in enumerate((-460, -370, -280, -200), 1):
        steps.append({"t_ms": t, "layer": "Comets", "action": f"StreakPoint.WorldCFrame = aim(slot {i}); "
                                                             f"Lifetime = L{i}; Emit(3)"})
    steps += [{"t_ms": -600, "layer": "SpinTrail", "action": "Enabled = true"},
              {"t_ms": 300, "layer": "SpinTrail", "action": "Enabled = false"}]
    m = meta("red_b4_spin_up", "energy.charge", "burst", "cinematic", "SugarPop", "all",
             {"name": "Rolled", "origin": "R"}, "off", ["Legendary", "Mythic"])
    return recipe(m, ANCHOR_DICE, {"name": "CameraRoll"}, host, atts, [comets, trail, pop, rays], steps, 1500,
                  parts=parts, verify={"librarySheets": ["none: the baseline run had no library study"]},
                  existing=[{"name": "HaloMythic", "status": "kept", "rank": "hero", "texture": "halo_mythic.png",
                             "note": "[I] red: the v1 reveal halo stays"}], solids=[DICE])


# ---------------------------------------------------------------------------------------------
# fixed fixtures (the judges' fixed values)
# ---------------------------------------------------------------------------------------------
def fixed_b1():
    host = part("FxHost", (1, 1, 1), facing="camera", tag="[I] judge b1: an FxHost at the dice centre, turned to "
                                                        "the camera at fire time")
    parts = [part("GlintArea", (7.0, 5.0, 0.2), (0, 0.3, 0), tag="[Choice] the glint spawn area (an area volume)")]
    atts = [att("HeroAtt", "FxHost", (0, 0, 0), tag="[M] the dice centre"),
            aimed("BitsR", "FxHost", (0.4, 0.1, 0), 0, tag="[I] judge b1: fan emitter 1"),
            aimed("BitsL", "FxHost", (-0.4, -0.05, 0), 189, tag="[I] judge b1: fan emitter 2 (not a mirror)")]
    burst = pe("Burst", "hero: Legendary candy starburst", "HeroAtt", {
        "Size": [[0, 5.68], [0.06, 7.5], [0.16, 7.09], [1, 7.5]],
        "Transparency": [[0, 0.2], [0.85, 0.2], [1, 1]], "Lifetime": [0.48, 0.48], "ZOffset": 4.4,
        "FlipbookLayout": "Grid4x4", "FlipbookMode": "OneShot", "FlipbookFramerate": [1, 1],
        "FlipbookStartRandom": False},
        {"EmitCount": 1}, tex=tex("kit.x.starburst", "4x4", "Legendary starburst sheet: frame 1 and 16 empty (the "
                                  "kit's candy star is a single sticker, so a 4x4 starburst is a kit.x role: G13)",
                                  frames=16, edgeFrames={"first": 0.01, "last": 0.0}),
        roleClass="body", rank="hero", tag="[I] judge b1: Size 5.68 -> 7.5 @0.06 -> 7.09 @0.16 -> 7.5 (cap 7.5)",
        extra={"FlipbookBlendFrames_unverified": False})
    bits = pe("CandyBits", "candy bits (debris)", ["BitsR", "BitsL"], {
        "Size": [[0, 0.05], [0.12, 0.8], [0.3, 0.74], [1, 0]], "Transparency": [[0, 0], [0.9, 0], [1, 1]],
        "Lifetime": [0.8, 1.0], "Speed": [18, 24], "SpreadAngle": {"x": 50, "y": 50}, "EmissionDirection": "Right",
        "Acceleration": [0, 4, 0], "Drag": 6, "Rotation": [0, 360], "RotSpeed": [-220, 220], "ZOffset": 3.8,
        "FlipbookLayout": "Grid2x2", "FlipbookMode": "Loop", "FlipbookFramerate": [0, 0],
        "FlipbookStartRandom": True},
        {"EmitCount": 5}, tex=tex("kit.candy_bits", "2x2", "candy bits variants"), rank="support",
        tag="[I] judge b1: 2 fan emitters, EmitCount 5 each, Speed 18-24, Drag 6, Acc +4")
    glint = pe("GlintTail", "glint tail", "GlintArea", {
        "Size": [[0, 0], [0.15, 1.8], [0.5, 1.2], [1, 0]], "Transparency": [[0, 0], [0.8, 0], [1, 1]],
        "Lifetime": [0.5, 0.75], "Rotation": [0, 90], "RotSpeed": [-30, 30], "ZOffset": 5.0,
        "Color": "#FFE3A6", "LightEmission": 0.3, "Brightness": 2},
        {"EmitCount": 6, "EmitDelay": 0.4}, tex=tex("kit.candy_star", "1x1", "candy star sticker"), rank="support",
        tag="[I] judge b1: glints peak <= 1.8, one beat at +400 ms")
    steps = [{"t_ms": 0, "layer": "Burst", "action": "Emit(1)"},
             {"t_ms": 0, "layer": "CandyBits", "action": "Emit(5) on each copy"},
             {"t_ms": 400, "layer": "GlintTail", "action": "Emit(6)"}]
    m = meta("fixed_b1_legendary_burst", "burst.explosion", "burst", "cinematic", "Burst", "spectators",
             {"name": "Rolled", "origin": "R"}, "off", ["Legendary"])
    return recipe(m, ANCHOR_DICE, {"name": "CameraRoll"}, host, atts, [burst, bits, glint], steps, 1350,
                  parts=parts, solids=[DICE])


def fixed_b2():
    host = part("PoofRig", (0.2, 0.2, 0.2), facing="camera", tag="[I] judge b2: CFrame.new(anchor) * the camera "
                                                                 "rotation at fire time")
    atts = []
    for i, a in enumerate((-22, 50, 124, 200), 1):
        r = math.radians(a)
        atts.append(att(f"Puff_{i}", "PoofRig", (1.5 * math.cos(r), 1.5 * math.sin(r) - 0.1, 0),
                        (math.cos(r), math.sin(r), 0), (0, 0, 1), axis_tag=f"[I] judge b2: Axis (cos {a}, sin {a}, 0)",
                        tag="[I] judge b2: rim slot"))
    for i, p in enumerate(([0.4, 2.26, 0], [-2.69, 1.09, 0], [3.07, 0.43, 0]), 1):
        atts.append(att(f"Tw_{i}", "PoofRig", p, tag="[I] judge b2: gap slot"))
    puff = pe("HatchPuffs", "whipped-cream candy clouds", [f"Puff_{i}" for i in range(1, 5)], {
        "Lifetime": [0.54, 0.66], "Speed": [6.0, 6.6], "Drag": 10, "Acceleration": [0, 1.5, 0],
        "EmissionDirection": "Right", "Size": [[0, 0.2], [0.12, 2.4], [0.5, 2.3], [1, 1.9]],
        "Transparency": [[0, 0], [0.8, 0], [1, 1]], "Rotation": [-18, 18], "RotSpeed": [-20, 20], "ZOffset": -1.5,
        "Color": "#FFF0D8", "FlipbookLayout": "Grid4x4", "FlipbookMode": "OneShot"},
        {"EmitCount": 1}, tex=tex("kit.sugar_puff", "4x4", "sugar puff pop sheet", frames=16), rank="hero",
        reasons={"LockedToPart": "the clouds stay where the egg was while the pet pops"},
        tag="[I] judge b2: per-copy EmitCount 1, T 0@0 -> 0@0.8 -> 1@1, colour #FFF0D8")
    tw = pe("Twinkles", "twinkles", [f"Tw_{i}" for i in range(1, 4)], {
        "Lifetime": [0.2, 0.25], "Size": [[0, 0], [0.2, 1.2], [0.6, 1.0], [1, 0]],
        "Transparency": [[0, 0], [0.7, 0], [1, 1]], "Rotation": [-10, 10], "RotSpeed": [35, 60], "ZOffset": 0.5,
        "Color": "#FFF0D8", "LightEmission": 0.3, "LockedToPart": True, "FlipbookLayout": "Grid2x2",
        "FlipbookMode": "OneShot"},
        {"EmitCount": 1, "EmitDelay": 0.1}, tex=tex("kit.x.star_twinkle", "2x2", "candy star 2x2 twinkle, played "
                                                    "OneShot (the kit's 2x2 star is a static variant set: G13)", frames=4),
        tiers=["Epic", "Legendary", "Mythic"], rank="support",
        reasons={"EmitCount": "one twinkle per gap of the crown (3 gaps): the pieces are placed, not sprayed"},
        tag="[I] judge b2: Lifetime 0.2-0.25 (OneShot 16-20 fps), EmitDelay 0.1 on every copy")
    steps = [{"t_ms": 0, "layer": "HatchPuffs", "action": "Emit(1) on each copy"},
             {"t_ms": 100, "layer": "Twinkles", "action": "Emit(1) on each copy"}]
    m = meta("fixed_b2_hatch_poof", "hatch.poof", "burst", "reward", "HatchPuffs", "all",
             {"name": "HatchPop", "origin": "hatch"}, "off")
    anchor = {"kind": "follow", "ref": "PetPop", "follows": "PetPop", "scaleFrom": "popScale",
              "modes": ["above", "lowered", "shrunk", "beside"], "tag": "[M] ROLL-SPEC 5.2 PetPop"}
    return recipe(m, anchor, {"name": "booth_close"}, host, atts, [puff, tw], steps, 860,
                  scale={"referenceStuds": 3.5, "reference": "pet height", "s": "popScale",
                         "scaleBy_s": ["Size", "Speed", "Acceleration", "attachment pos"]})


def fixed_b3():
    host = {"name": "PetRoot", "class": "Part", "existing": True, "cframe": {"pos": [0, 0, 0], "rot": [0, 0, 0]},
            "where": "the pet model's root part (FxPlayer opts.bind)", "tag": "[Choice] the aura rides the pet"}
    parts = [part("MoteVolume", (2.6, 0.2, 1.4), (0, -1.5, 0), tag="[I] judge b3: the motes' spawn area at the "
                                                                   "pet's feet (an area volume)")]
    atts = [att("AuraCentre", "PetRoot", (0, 0, 0), tag="[I] judge b3: the pet's centre")]
    ring = pe("AuraRing", "aura ring (behind the pet)", "AuraCentre", {
        "Rate": 0.8, "Lifetime": [2, 2], "Size": [[0, 2.25], [1, 3.25]],
        "Transparency": [[0, 1], [0.25, 0.45], [0.75, 0.5], [1, 1]], "Rotation": [0, 360], "RotSpeed": [12, 12],
        "ZOffset": -2, "Color": "#B07CFF", "LightEmission": 0.2, "LockedToPart": True,
        "FlipbookLayout": "Grid4x4", "FlipbookMode": "Loop", "FlipbookFramerate": [8, 8]},
        mode="loop", tex=tex("kit.x.ring_loop", "4x4", "frosting ring loop (the kit's frosting ring is a OneShot "
                             "thinning sheet, so a looping ring is a kit.x role: G13)", frames=16), rank="hero",
        tag="[I] judge b3: a FacingCamera card behind the pet, Size 2.25 -> 3.25, Life 2, plateau 0.5-0.55")
    motes = pe("SugarMotes", "sugar motes", "MoteVolume", {
        "Rate": 1.1, "Lifetime": [2.0, 2.4], "Speed": [0.8, 1.15], "SpreadAngle": {"x": 4, "y": 4},
        "Acceleration": [0, 0.15, 0], "Drag": 1.5,
        "Size": [[0, 0, 0], [0.14, 0.45, 0.06], [0.45, 0.38, 0.05], [0.8, 0.28, 0.04], [1, 0, 0]],
        "Transparency": [[0, 1], [0.12, 0.42], [0.7, 0.46], [1, 1]], "Rotation": [-25, 25], "RotSpeed": [-40, 40],
        "ZOffset": -1, "Color": "#E9DCFF"},
        mode="loop", tex=tex("kit.sugar_dot", "1x1", "sugar dot"), rank="support",
        reasons={"LockedToPart": "the sugar dust stays in the air behind a walking pet"},
        tag="[I] judge b3: Size 0.45, Z -1, Drag 1.5, total Rate 1.1/s")
    steps = [{"t_ms": 0, "layer": "AuraRing", "action": "Enabled = true while the pet is equipped"},
             {"t_ms": 0, "layer": "SugarMotes", "action": "Enabled = true while the pet is equipped"}]
    m = meta("fixed_b3_pet_aura", "body.pet_aura", "loop", "ambient", "AuraRing", "all",
             {"name": "PetEquipped", "origin": "loop"}, "keep", ["Epic"])
    anchor = {"kind": "follow", "ref": "PetRoot", "follows": "PetRoot", "scaleFrom": "s",
              "tag": "[Choice] the pet's root part"}
    d = recipe(m, anchor, {"name": "booth_wide"}, host, atts, [ring, motes], steps, 2600, parts=parts,
               scale={"referenceStuds": 3.5, "reference": "pet height", "s": "pet height / 3.5",
                      "scaleBy_s": ["Size", "Speed", "Acceleration", "part size", "attachment pos"]})
    d["firing"]["contract"]["loop"] = {"stop": "Enabled = false; FxPlayer destroys the clone after cleanup_ms"}
    return d


def fixed_b3_idle():
    host = part("FxHost", (1, 1, 1), facing="camera", tag="[Choice] turned to the camera at fire time")
    parts = [part("GlintRingArea", (7.8, 7.8, 0.2), (0, 0.7, 4.0), tag="[I] judge b3: the glint ring in front of "
                                                                       "the dice (an area volume)")]
    glints = pe("IdleGlints", "idle glints", "GlintRingArea", {
        "Rate": 1.0, "Lifetime": [1.8, 2.2], "Shape": "Disc", "ShapeStyle": "Surface", "EmissionDirection": "Front",
        "Size": [[0, 0], [0.15, 0.62], [0.5, 0.5], [0.85, 0.62], [1, 0]],
        "Transparency": [[0, 1], [0.1, 0.35], [0.8, 0.35], [1, 1]], "Rotation": [-15, 15], "RotSpeed": [-20, 20],
        "Color": "#FFE9B8", "LightEmission": 0.3},
        mode="loop", tex=tex("kit.candy_star", "1x1", "candy star sticker"), rank="hero",
        tag="[I] judge b3: peak 0.62 with a twinkle beat (T7 Candy two-beat)")
    steps = [{"t_ms": 0, "layer": "IdleGlints", "action": "Enabled = true while the altar is idle; false from the "
                                                          "press until the result tag lands + 1 s"}]
    m = meta("fixed_b3_altar_idle", "ambient.altar_idle", "ambient", "ambient", "IdleGlints", "all",
             {"name": "AltarIdle", "origin": "loop"}, "keep", use="altar idle sparkle")
    d = recipe(m, ANCHOR_DICE, {"name": "CameraRoll"}, host, [], [glints], steps, 2400, parts=parts, solids=[DICE])
    d["firing"]["contract"]["loop"] = {"stop": "Enabled = false at the press"}
    return d


def fixed_b4():
    host = part("FxHost", (1, 1, 1), tag="[I] judge b4: an FxHost Part at the dice centre (world axes)")
    parts = [part("SwooshRig", (1, 1, 1), (0, 0, 0), (36, 0, -10),
                  tag="[M] red b4 rig: dice centre x Angles(36, 0, 0) x Angles(0, 0, -10)",
                  motion={"axis": [0, 1, 0], "speed": 64,
                          "note": "the ribbon orbits in the rig's XZ plane at up to 1080 deg/s x r 3.4 = 64 studs/s; "
                                  "the spin-up controller drives the orbit angle (not FxPlayer)"})]
    atts = [att("RibbonA0", "SwooshRig", (3.4, -0.95, 0), tag="[M] ribbon lower edge"),
            att("RibbonA1", "SwooshRig", (3.4, 0.95, 0), tag="[M] ribbon upper edge (band 1.9)")]
    comets = []
    for layer, delay, z, slots in (("CometsA", 0.0, 4.0, (7, 197)), ("CometsB", 0.4, 4.1, (144, 334))):
        names = []
        for a in slots:
            r = math.radians(a)
            nm = f"Comet{a:03d}"
            names.append(nm)
            atts.append(aimed(nm, "FxHost", (4.5 * math.cos(r), 4.5 * math.sin(r), 0), a + 180,
                              tag="[I] judge b4: pre-aimed at the dice centre (never re-aimed)"))
        comets.append(pe(layer, "sugar comets converging into the dice", names, {
            "Lifetime": [0.42, 0.45], "Speed": [30, 30], "Drag": 8, "EmissionDirection": "Right",
            "Orientation": "VelocityParallel", "Size": [[0, 0], [0.15, 2.4], [0.7, 2.25], [1, 0]],
            "Transparency": [[0, 0], [0.88, 0], [1, 1]], "ZOffset": z, "Color": "#FFD27A", "LightEmission": 0.3},
            {"EmitCount": 3, "EmitDelay": delay} if delay else {"EmitCount": 3},
            tex=tex("kit.sugar_streak", "1x1", "sugar streak drawn along X", lead_edge="+X"), rank="support",
            tierProps={"Mythic": {"Color": "#FF9BCB"}},
            tag="[I] judge b4: a gather by Size -> 0 at the centre (U3.4b), Drag >= 0"))
    trail = {"name": "SpinTrail", "role": "candy ribbon swoosh", "class": "Trail", "a0": "RibbonA0",
             "a1": "RibbonA1", "farEnd": "[M] the rig's second attachment (band 1.9 studs)", "rank": "hero",
             "props": {"Lifetime": 0.16, "MinLength": 0.05, "MaxLength": 0,
                       "WidthScale": [[0, 1], [0.5, 0.6], [1, 0.05]], "Transparency": [[0, 0], [0.9, 0], [1, 1]],
                       "Color": [[0, "#FFFFFF"], [0.55, "#FFFFFF"], [1, "#C25A00"]], "LightEmission": 0.2,
                       "LightInfluence": 0, "Brightness": 1, "FaceCamera": False, "TextureMode": "Static",
                       "TextureLength": 3.8},
             "tierProps": {"Mythic": {"Color": [[0, "#FFFFFF"], [0.55, "#FFFFFF"], [1, "#A8437A"]]}},
             "attributes": {"StartDelay": 0, "EndDelay": 0.57}, "fire": {"mode": "window"},
             "texture": {"role": "kit.strand_strip", "kind": "candy ribbon strip drawn along V", "grid": "1x1",
                         "stroke_axis": "V", "aspect": 2.0},
             "tag": "[I] judge b4: Color to the tier dark, TextureLength 3.8 = 1.9 x 2"}
    steps = [{"t_ms": 0, "layer": "CometsA", "action": "Emit(3) on each copy"},
             {"t_ms": 400, "layer": "CometsB", "action": "Emit(3) on each copy"},
             {"t_ms": 0, "layer": "SpinTrail", "action": "window: StartDelay 0 -> EndDelay 0.57 (R + 70 ms)"}]
    m = meta("fixed_b4_spin_up", "energy.charge", "burst", "cinematic", "SpinTrail", "all",
             {"name": "SpinUp", "origin": "trigger", "note": "R - 500 ms: before the reveal dims the screen"},
             "off", ["Legendary", "Mythic"], dim=False)
    return recipe(m, ANCHOR_DICE, {"name": "CameraRoll"}, host, atts, comets + [trail], steps, 770, parts=parts,
                  solids=[DICE], existing=[{"name": "HaloMythic", "status": "removed",
                                             "note": "the rejected v1 halo is dropped (V1)"}],
                  waivers=[{"rule": "RESTRAINT R3", "why": "the proxy weighs each comet as a full 2.4-stud square "
                            "(no texture yet, fill 1); kit.sugar_streak is a spindle drawn along X with a fill of "
                            "about 0.2, so a 6-comet group weighs about 6.9 against the ribbon's 19.5 (<= 0.5 x hero). "
                            "Re-run vfxcheck on the kit texture before shipping"}])


def fixed_b4_ui():
    host = {"name": "RevealFx", "class": "Frame", "sizeH": [4, 4], "zindex": 1, "displayOrder": 7,
            "where": "the CandyRollFx ScreenGui (DisplayOrder 7), centred on the RevealIcon", "tag": "[M] ROLL-SPEC 4.2"}

    def img(name, role, z, u, trole, rank="support", color="#FFFFFF", **kw):
        L = {"name": name, "role": role, "class": "ImageLabel", "parent": "RevealFx",
             "props": {"ZIndex": z, "ImageColor3": color}, "attributes": {}, "fire": {"mode": "ui"},
             "texture": {"role": trole, "kind": role}, "rank": rank, "ui": u, "tag": "[I] judge b4 UI fix"}
        L.update(kw)
        return L
    pop_keys = [[0, 0.6], [0.15, 1.78], [0.3, 1.62], [0.42, 1.72], [1, 0.5]]
    layers = [
        img("CandyRays", "rays", 2, {"lifetime_s": 3.0, "delay_s": 0.03, "hold": True, "spin_dps": 14,
                                     "sizeKeysH": [[0, 0.6], [0.16, 1.48], [0.3, 1.44], [1, 1.44]],
                                     "transparencyKeys": [[0, 1], [0.02, 0.5], [1, 0.5]]},
            "kit.stripe_rays", rank="backdrop", color="#FFD27A", attributes={"Motion": "rays"},
            texture={"role": "kit.stripe_rays", "kind": "12-bar candy-stripe ray sheet", "bars": 12}),
        img("CandyRaysCounter", "rays (counter layer)", 2,
            {"lifetime_s": 3.0, "delay_s": 0.03, "hold": True, "spin_dps": -20,
             "sizeKeysH": [[0, 0.5], [0.16, 1.3], [1, 1.3]], "transparencyKeys": [[0, 1], [0.03, 0.5], [1, 0.5]]},
            "kit.stripe_rays", rank="backdrop", color="#FF9BCB", tiers=["Mythic"], attributes={"Motion": "rays"},
            texture={"role": "kit.stripe_rays", "kind": "12-bar candy-stripe ray sheet", "bars": 12}),
        img("SugarPopInk", "ink ring (hero twin)", 3,
            {"lifetime_s": 0.4, "stackOf": "SugarPop", "sizeKeysH": [[k[0], round(k[1] * 1.08, 4)] for k in pop_keys],
             "transparencyKeys": [[0, 1], [0.04, 0.6], [0.92, 0.6], [1, 1]]},
            "kit.candy_star", color=F.INK, twinOf="SugarPop"),
        img("SugarPop", "hero pop sticker", 4,
            {"lifetime_s": 0.4, "sizeKeysH": pop_keys, "transparencyKeys": [[0, 1], [0.04, 0], [0.92, 0], [1, 1]],
             "startRotation": [-20, 20], "spin_dps": 25}, "kit.candy_star", rank="hero"),
    ]
    steps = [{"t_ms": 0, "layer": "SugarPop", "action": "play: FxPlayer runs the UI track (FxUi attributes)"},
             {"t_ms": 30, "layer": "CandyRays", "action": "play, held until the dismiss"}]
    m = meta("fixed_b4_reveal_ui", "ui.pop", "ui", "cinematic", "SugarPop", "owner_ui",
             {"name": "Reveal", "origin": "reveal"}, "static", ["Legendary", "Mythic"])
    return recipe(m, {"kind": "gui", "ref": "RevealIcon", "tag": "[M] ROLL-SPEC 4.2"},
                  {"name": "screen", "note": "UI: judged on the 1377 x 775 reveal capture"}, host, [], layers, steps,
                  3200, scale={"referenceStuds": 1, "reference": "H = the reveal icon height (UNIT_PX 100 px)",
                               "s": "FxScale = H / 100 x popScale"})


RED = {"red_b1": red_b1, "red_b2": red_b2, "red_b3": red_b3, "red_b4": red_b4}
FIXED = {"fixed_b1": fixed_b1, "fixed_b2": fixed_b2, "fixed_b3": fixed_b3, "fixed_b3_idle": fixed_b3_idle,
         "fixed_b4": fixed_b4, "fixed_b4_ui": fixed_b4_ui}
def _card_roles():
    """Every texture and mesh role the starter cards name (templates/manifest.json), so the CLI can smoke-build a
    card with the test manifest too."""
    man = F.TEMPLATES / "manifest.json"
    if not man.exists():
        return set(), set()
    m = F.load_json(man)
    return set(m.get("textures") or {}), set(m.get("meshes") or {})


def _fixture_x_roles():
    """The kit.x.* roles the fixed fixtures name (shapes the Candy kit lacks), so the builder tests build them too."""
    return {r for fn in FIXED.values() for L in fn()["layers"]
            for r in [(L.get("texture") or {}).get("role")] if str(r).startswith("kit.x.")}


_TEX, _MESH = _card_roles()
TEST_MANIFEST = {"schema": "gaxia.vfx.manifest/1", "test": True,
                 "note": "placeholder ids for the builder tests only: never paste a build made with it into a place",
                 "textures": {role: {"id": f"rbxassetid://{900000000 + i}"}
                              for i, role in enumerate(sorted(set(F.KIT) | _TEX | _fixture_x_roles()))},
                 "meshes": {role: {"id": f"rbxassetid://{910000000 + i}"} for i, role in enumerate(sorted(_MESH))}}


def main():
    OUT.mkdir(exist_ok=True)
    for name, fn in RED.items():
        F.dump_json(fn(), OUT / f"{name}.json")
    for name, fn in FIXED.items():
        doc = fn()
        res = fxlint.lint(doc, OUT / f"{name}.json")
        fxlint.write_back(doc, res)
        F.dump_json(doc, OUT / f"{name}.json")
    F.dump_json(TEST_MANIFEST, OUT / "test_manifest.json")
    print(f"wrote {len(RED)} red and {len(FIXED)} fixed fixtures and test_manifest.json to {OUT}")


if __name__ == "__main__":
    main()
