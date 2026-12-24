#!/usr/bin/env python3
"""fxconvert.py - converts between gaxia.vfx.recipe/2 and the old roblox-vfx-art recipe format.

  python fxconvert.py to-old RECIPE.json --out DIR [--tier T]
      Writes the old-format proxy (or two proxies, `<name>.world.json` and `<name>.ui.json`, when the
      effect mixes world and UI layers) so roblox-vfx-art/scripts/vfxcheck.py can run its restraint
      gates. Every proxy carries `proxy: true`: it is a check input, never a hand-off, and
      recipe2luau.py refuses it.
  python fxconvert.py from-old OLD.json --out RECIPE.json
      Drafts a v2 recipe from an old-format recipe: proxy keys become real constructs (ShapeSize -> a
      host Part sized to the volume, Offset -> an attachment pos, SpawnAngles -> one aimed attachment per
      angle, SpawnAt -> one attachment per slot, AngleJitter -> SpreadAngle, EmitAt -> an EmitDelay
      attribute). The draft is tagged [I] from the old format and must pass fxlint before use.

Import: to_old(doc, tier=None) -> [proxy, ...]; from_old(old, name=None) -> v2 doc.
"""
from __future__ import annotations

import argparse
import copy
import math
import re
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import fxcommon as F  # noqa: E402

OLD_PE_KEYS = [
    "Rate", "Lifetime", "Speed", "EmissionDirection", "SpreadAngle", "Shape", "ShapeStyle", "ShapePartial",
    "ShapeInOut", "Acceleration", "Drag", "Size", "Squash", "Transparency", "Color", "LightEmission",
    "LightInfluence", "Brightness", "Rotation", "RotSpeed", "Orientation", "ZOffset", "FlipbookLayout",
    "FlipbookMode", "FlipbookFramerate", "FlipbookStartRandom", "VelocityInheritance", "LockedToPart",
    "TimeScale", "WindAffectsDrag"]
OLD_TRAIL_KEYS = ["Lifetime", "WidthScale", "TextureMode", "TextureLength", "Transparency", "Color", "LightEmission",
                  "LightInfluence", "MinLength", "MaxLength", "FaceCamera"]
OLD_ROLE = {"bits": "confetti", "glow": "glow", "rays": "rays", "glint": "glint"}
JOB_OF_CLASS = {"ambient": "ambience", "feedback": "feedback", "reward": "reward", "cinematic": "reward"}
MESH_CLASSES = ("MeshPart", "Part + SpecialMesh", "Part + Decal", "Highlight")
UI_CLASSES = ("ImageLabel", "Frame", "CanvasGroup")


# ---------------------------------------------------------------------------------------------
# v2 -> old (proxy)
# ---------------------------------------------------------------------------------------------
def _base(doc, L):
    """A twin (twinOf) or a part (partOf) draws with its base layer: one element for R3 (one group, the base's
    rank)."""
    b = L.get("twinOf") or L.get("partOf")
    return next((M for M in doc.get("layers") or [] if M.get("name") == b and M is not L), L) if b else L


def _rank(doc, L):
    meta = doc.get("meta") or {}
    if meta.get("class") == "ambient":
        return "ambient"
    if L.get("name") == meta.get("focal"):
        return "hero"
    r = L.get("rank")
    if r == "hero":            # a second hero is kept as written: R2 and U12.1 report it
        return "hero"
    return r if r in ("support", "accent", "backdrop", "ambient", "stage") else "support"


def _cleanup_s(doc):
    c = ((doc.get("firing") or {}).get("contract") or {}).get("cleanup_ms")
    return float(c) / 1000.0 if F.num(c) else None


def _last_end(doc):
    ends = [0.0]
    for L in doc.get("layers") or []:
        p, a = L.get("props") or {}, L.get("attributes") or {}
        life = F.rng(p.get("Lifetime"), (1.0, 1.0))[1] if not F.num(p.get("Lifetime")) else float(p["Lifetime"])
        ends.append(float(a.get("EmitDelay") or 0) + float(a.get("EmitDuration") or a.get("Duration") or 0) + life)
    return max(ends)


def _instances(L):
    pars = L.get("parent") if isinstance(L.get("parent"), list) else [L.get("parent")]
    copies = int(L.get("copies") or 1)
    out = []
    for i, par in enumerate(pars):
        for c in range(copies):
            suffix = "" if len(pars) * copies == 1 else f"_{i * copies + c + 1}"
            out.append((L["name"] + suffix, par))
    return out


def _particles(doc, L, name, par, atts, parts):
    p, a = L.get("props") or {}, L.get("attributes") or {}
    o = {"name": name, "group": _base(doc, L)["name"], "rank": _rank(doc, _base(doc, L)),
         "role": OLD_ROLE.get(F.canonical_role(L.get("role"), L.get("name"), L.get("roleClass")),
                              F.canonical_role(L.get("role"), L.get("name"), L.get("roleClass")))}
    for k in OLD_PE_KEYS:
        if k in p:
            v = p[k]
            if k == "SpreadAngle" and isinstance(v, dict):
                v = [v.get("x", 0), v.get("y", 0)]
            o[k] = copy.deepcopy(v)
    o["EmitCount"] = int(a.get("EmitCount") or 0)
    if a.get("EmitDelay"):
        o["EmitAt"] = float(a["EmitDelay"])
    win = a.get("EmitDuration") or a.get("Duration")
    if win:
        o["EmitDuration"] = float(win)
    elif F.num(p.get("Rate")) and p["Rate"] > 0 and (L.get("fire") or {}).get("mode") != "loop":
        o["EmitDuration"] = _last_end(doc)
    if o["rank"] == "backdrop" and _behind_focal(doc, L):
        o["behind_hero"] = True
    if o.get("role") == "rays" and (L.get("texture") or {}).get("bars"):
        o["bars"] = (L.get("texture") or {}).get("bars")
    if par in atts:
        o["Offset"] = [round(x, 4) for x in atts[par][0]]
        o["ShapeSize"] = [0, 0, 0]
    elif par in parts:
        o["Offset"] = [round(x, 4) for x in parts[par][0]]
        part = next((q for q in [doc.get("host") or {}] + list(doc.get("parts") or []) if q.get("name") == par), {})
        o["ShapeSize"] = list(part.get("size") or [0, 0, 0])
    return o


def _strip(doc, L, name, atts):
    p, a = L.get("props") or {}, L.get("attributes") or {}
    o = {"name": name, "group": _base(doc, L)["name"], "type": "trail", "rank": _rank(doc, _base(doc, L))}
    if L.get("class") == "Trail":
        for k in OLD_TRAIL_KEYS:
            if k in p:
                o[k] = copy.deepcopy(p[k])
    else:   # a Beam has no old-format type: drawn as a strip of its width between the two ends
        for k in ("Transparency", "Color", "LightEmission", "LightInfluence", "TextureMode", "TextureLength",
                  "FaceCamera"):
            if k in p:
                o[k] = copy.deepcopy(p[k])
        o["Lifetime"] = float(a.get("Duration") or a.get("EndDelay") or 1.0)
        o["note"] = "proxy of a Beam (no old-format beam type)"
    a0, a1 = atts.get(L.get("a0")), atts.get(L.get("a1"))
    if a0 and a1:
        dist = F.v_len(F.v_sub(a0[0], a1[0]))
        if L.get("class") == "Trail":
            o["Width"] = round(dist, 4)
            host = _att_part(doc, L.get("a0"))
            speed = ((host or {}).get("motion") or {}).get("speed")
            if F.num(speed) and F.num(p.get("Lifetime")):
                o["Length"] = round(float(speed) * float(p["Lifetime"]), 4)   # R3: width x (host speed x Lifetime)
        else:
            o["Width"] = max(F.num(p.get("Width0")) and p["Width0"] or 0, F.num(p.get("Width1")) and p["Width1"] or 0)
            o["Length"] = round(dist, 4)
    start = a.get("StartDelay", a.get("EmitDelay", 0.0)) or 0.0
    o["EmitAt"] = float(start)
    end = a.get("EndDelay")
    o["EmitDuration"] = float(end) - float(start) if F.num(end) else float(a.get("Duration") or 0.25)
    return o


def _att_part(doc, att_name):
    a = next((x for x in doc.get("attachments") or [] if x.get("name") == att_name), None)
    if not a:
        return None
    return next((q for q in [doc.get("host") or {}] + list(doc.get("parts") or []) if q.get("name") == a.get("parent")),
                None)


def _behind_focal(doc, L):
    """R3 `behind_hero`: the layer draws behind the focal layer (UI: a lower ZIndex; world: a lower ZOffset)."""
    focal = next((M for M in doc.get("layers") or [] if M.get("name") == (doc.get("meta") or {}).get("focal")), None)
    if not focal or focal is L:
        return False
    key = "ZIndex" if L.get("class") in UI_CLASSES else "ZOffset"
    a, b = (L.get("props") or {}).get(key), (focal.get("props") or {}).get(key)
    return F.num(a) and F.num(b) and a < b


def _ui(doc, L, name):
    p, u = L.get("props") or {}, L.get("ui") or {}
    a = L.get("attributes") or {}
    o = {"name": name, "group": _base(doc, L)["name"], "type": "image", "rank": _rank(doc, _base(doc, L)),
         "role": OLD_ROLE.get(F.canonical_role(L.get("role"), L.get("name"), L.get("roleClass")), None)}
    if o["role"] is None:
        o.pop("role")
    o["Start"] = float(a.get("EmitDelay") or u.get("delay_s") or 0.0)
    o["Lifetime"] = float(u.get("lifetime_s") or a.get("Duration") or 1.0)
    if u.get("sizeKeysH"):
        o["Size"] = [[k[0], k[1]] for k in u["sizeKeysH"]]
    tk = u.get("transparencyKeys")
    if tk:
        o["Transparency"] = [[k[0], k[1]] for k in tk]
    elif F.num(p.get("ImageTransparency")):
        o["Transparency"] = p["ImageTransparency"]
    if isinstance(p.get("ImageColor3"), str):
        o["Color"] = p["ImageColor3"]
    if u.get("spin_dps"):
        o["RotSpeed"] = u["spin_dps"]
    if F.num(p.get("Rotation")):
        o["Rotation"] = p["Rotation"]
    if u.get("hold"):
        o["hold"] = True
    if o.get("role") == "rays":
        bars = (L.get("texture") or {}).get("bars") or u.get("bars")
        if bars:
            o["bars"] = bars
    if o["rank"] == "backdrop" and _behind_focal(doc, L):
        o["behind_hero"] = True
    return o


def _light(doc, L, name):
    a = L.get("attributes") or {}
    blocks = L.get("props") or {}
    lp = next(iter(blocks.values())) if blocks else {}
    o = {"name": name, "group": L["name"], "type": "light", "rank": "stage",
         "Start": float(a.get("EmitDelay") or 0.0), "Lifetime": float(a.get("Duration") or 0.3)}
    for k in ("Brightness", "Range"):
        if F.num(lp.get(k)):
            o[k] = lp[k]
    if isinstance(lp.get("Color"), str):
        o["Color"] = lp["Color"]
    return o


def to_old(doc, tier=None):
    """The old-format proxies of a v2 recipe (a list: world, then UI when both exist)."""
    d = F.tier_view(doc, tier)
    meta = d.get("meta") or {}
    atts = F.attachment_frames(d, camera=False)   # the template frame: screen x, y for a camera-facing host
    parts = F.part_frames(d, camera=False)
    world, ui, skipped = [], [], []
    for L in d.get("layers") or []:
        cls = L.get("class")
        for name, par in _instances(L):
            if cls == "ParticleEmitter":
                world.append(_particles(d, L, name, par, atts, parts))
            elif cls in ("Trail", "Beam"):
                world.append(_strip(d, L, name, atts))
                break
            elif cls == "Lights":
                world.append(_light(d, L, name))
            elif cls in UI_CLASSES:
                if cls == "ImageLabel":
                    ui.append(_ui(d, L, name))
                else:
                    skipped.append(f"{name}: {cls} container (no drawn layer)")
            else:
                skipped.append(f"{name}: {cls} has no old-format type; fxlint's U-rules and the mesh gate cover it")
    rm = {"off": "off", "static": "static", "keep": "keep", "hero_only": "static"}.get(meta.get("reduced_motion"), "off")
    base = {
        "proxy": True,
        "proxy_note": "generated by fxconvert.py to-old for the vfxcheck restraint gates; never a hand-off",
        "source": meta.get("name"), "name": meta.get("name"), "class": meta.get("class"),
        "job": JOB_OF_CLASS.get(meta.get("class"), "reward"), "units": "studs",
        "frame": (d.get("camera") or {}).get("name"), "duration": _cleanup_s(d) or _last_end(d),
        "reduced_motion": rm, "audience": "spectator" if meta.get("viewers") == "spectators" else "local",
        "tier": tier, "proxy_skipped": skipped,
    }
    out = []
    if world or not ui:
        w = dict(base, scene="bright", layers=world)
        out.append(w)
    if ui:
        out.append(dict(base, scene="ui", layers=ui, name=f"{meta.get('name')}_ui"))
    return out


# ---------------------------------------------------------------------------------------------
# old -> v2 (draft)
# ---------------------------------------------------------------------------------------------
HOST_FLAGS = {"Transparency": 1, "Anchored": True, "CanCollide": False, "CanQuery": False, "CanTouch": False,
              "CastShadow": False, "Massless": True}


def _att(name, parent, pos, axis=None, tag="[I] from the old format"):
    axis = axis or {"Axis": [1, 0, 0], "SecondaryAxis": [0, 1, 0]}
    X, Y = axis["Axis"], axis["SecondaryAxis"]
    front = [round(c, 6) for c in F.v_cross(Y, X)]
    return {"name": name, "parent": parent, "pos": [round(float(c), 4) for c in pos], "axis": axis,
            "front": front, "up": list(Y), "axis_tag": tag, "tag": tag}


def _seq(v):
    if F.num(v):
        return [[0, float(v), 0], [1, float(v), 0]]
    if isinstance(v, list):
        return [[float(k[0]), float(k[1]), float(k[2]) if len(k) > 2 else 0.0] for k in v]
    return v


def _cseq(v):
    if isinstance(v, str):
        return [[0, v], [1, v]]
    return v


def from_old(old, name=None):
    nm = re.sub(r"[^A-Za-z0-9_]", "_", name or old.get("name") or "FromOld")
    if not nm[0].isalpha():
        nm = "Fx" + nm
    cls = old.get("class") if old.get("class") in ("ambient", "feedback", "reward", "cinematic") else "reward"
    host = dict({"name": "FxHost", "class": "Part", "size": [1, 1, 1], "cframe": {"pos": [0, 0, 0], "rot": [0, 0, 0]},
                 "facing": "camera" if old.get("scene") != "ui" else "world", "weld": "none: anchored at the anchor",
                 "where": "the old recipe's frame origin", "tag": "[I] from the old format"}, **HOST_FLAGS)
    parts, atts, layers, steps, unknowns = [], [], [], [], []
    hero = None
    for L in old.get("layers") or []:
        t = L.get("type", "particles")
        lname = re.sub(r"[^A-Za-z0-9_]", "", L.get("name") or "Layer") or "Layer"
        rank = L.get("rank") if L.get("rank") in ("hero", "support", "accent", "backdrop", "ambient", "stage") else "support"
        if rank == "hero" and hero is None:
            hero = lname
        if t == "particles":
            props = {}
            for k in OLD_PE_KEYS:
                if k in L:
                    props[k] = copy.deepcopy(L[k])
            if isinstance(props.get("SpreadAngle"), list):
                props["SpreadAngle"] = {"x": props["SpreadAngle"][0], "y": props["SpreadAngle"][1]}
            if L.get("AngleJitter"):
                j = float(L["AngleJitter"])
                props["SpreadAngle"] = {"x": j, "y": j}
            for k in ("Size", "Transparency", "Squash"):
                if k in props:
                    props[k] = _seq(props[k])
            for k in ("Lifetime", "Speed", "Rotation", "RotSpeed", "FlipbookFramerate"):
                if F.num(props.get(k)):
                    props[k] = [props[k], props[k]]
            if "Color" in props:
                props["Color"] = _cseq(props["Color"])
            props.setdefault("Enabled", False)
            off = list(L.get("Offset") or [0, 0, 0])
            ss = L.get("ShapeSize")
            ss = [ss] * 3 if F.num(ss) else ss
            parent = None
            if L.get("SpawnAngles"):
                pars = []
                for i, ang in enumerate(L["SpawnAngles"]):
                    r = math.radians(float(ang))
                    ax = {"Axis": [round(math.cos(r), 6), round(math.sin(r), 6), 0],
                          "SecondaryAxis": [round(-math.sin(r), 6), round(math.cos(r), 6), 0]}
                    rad = max(ss or [0, 0, 0]) / 2.0 if ss else 0.0
                    pos = [off[0] + rad * math.cos(r), off[1] + rad * math.sin(r), off[2]]
                    atts.append(_att(f"{lname}Att{i + 1}", "FxHost", pos, ax, "[I] from SpawnAngles: +X aimed at the angle"))
                    pars.append(f"{lname}Att{i + 1}")
                parent = pars
                props["EmissionDirection"] = "Right"
            elif L.get("SpawnAt"):
                parent = []
                for i, slot in enumerate(L["SpawnAt"]):
                    atts.append(_att(f"{lname}Slot{i + 1}", "FxHost", F.v_add(off, list(slot) + [0] * (3 - len(slot)))))
                    parent.append(f"{lname}Slot{i + 1}")
            elif ss and any(float(x) > 0 for x in ss) and L.get("Shape") in ("Box", "Sphere", "Cylinder", "Disc"):
                pname = f"{lname}Volume"
                parts.append(dict({"name": pname, "class": "Part", "parent": "FxHost", "size": [float(x) for x in ss],
                                   "cframe": {"pos": off, "rot": [0, 0, 0]}, "facing": "anchor",
                                   "weld": "WeldConstraint to FxHost", "where": "the old ShapeSize volume at Offset",
                                   "tag": "[I] from ShapeSize"}, **HOST_FLAGS))
                parent = pname
            else:
                atts.append(_att(f"{lname}Att", "FxHost", off))
                parent = f"{lname}Att"
            n_par = len(parent) if isinstance(parent, list) else 1
            ec = int(L.get("EmitCount") or 0)
            attrs = {}
            if ec:
                attrs["EmitCount"] = max(1, round(ec / n_par))
            if L.get("EmitAt"):
                attrs["EmitDelay"] = float(L["EmitAt"])
            if L.get("EmitDuration"):
                attrs["EmitDuration"] = float(L["EmitDuration"])
            rate = props.get("Rate") or 0
            mode = "burst" if ec and not rate else ("spurt" if rate and L.get("EmitDuration") else ("loop" if rate else "burst"))
            texture = {"role": None, "file": L.get("texture"), "kind": f"from the old recipe: {L.get('texture')}",
                       "grid": props.get("FlipbookLayout", "None")}
            layers.append({"name": lname, "role": L.get("role") or F.canonical_role("", lname), "class": "ParticleEmitter",
                           "rank": rank, "parent": parent, "props": props, "attributes": attrs, "fire": {"mode": mode},
                           "texture": texture, "tag": "[I] from the old format"})
            if ec:
                steps.append({"t_ms": round(float(L.get("EmitAt") or 0) * 1000), "layer": lname, "action": f"Emit({attrs['EmitCount']})"})
            if ss and F.num(ss[0]) and L.get("Shape") in ("Disc", "Sphere") and not isinstance(parent, str):
                unknowns.append({"id": "E3", "fallback": F.ENGINE_QUESTIONS["E3"][1], "layers": [lname]})
        elif t == "trail":
            w = float(L.get("Width") or 1.0)
            atts.append(_att(f"{lname}A0", "FxHost", [0, -w / 2, 0]))
            atts.append(_att(f"{lname}A1", "FxHost", [0, w / 2, 0]))
            props = {k: copy.deepcopy(L[k]) for k in OLD_TRAIL_KEYS if k in L}
            if "WidthScale" in props:
                props["WidthScale"] = _seq(props["WidthScale"])
            if "Transparency" in props:
                props["Transparency"] = _seq(props["Transparency"])
            if "Color" in props:
                props["Color"] = _cseq(props["Color"])
            props.setdefault("Enabled", False)
            attrs = {"StartDelay": float(L.get("EmitAt") or 0.0),
                     "EndDelay": float(L.get("EmitAt") or 0.0) + float(L.get("EmitDuration") or 0.25)}
            layers.append({"name": lname, "role": "trail", "class": "Trail", "rank": rank, "a0": f"{lname}A0",
                           "a1": f"{lname}A1", "farEnd": "[I] the old recipe's Width", "parent": "FxHost", "props": props,
                           "attributes": attrs, "fire": {"mode": "window"},
                           "texture": {"role": None, "file": L.get("texture"), "kind": "strip", "stroke_axis": "V"},
                           "tag": "[I] from the old format"})
        elif t == "image":
            ui = {"lifetime_s": float(L.get("Lifetime") or 1.0), "delay_s": float(L.get("Start") or 0.0)}
            if isinstance(L.get("Size"), list):
                ui["sizeKeysH"] = [[k[0], k[1]] for k in L["Size"]]
            if isinstance(L.get("Transparency"), list):
                ui["transparencyKeys"] = [[k[0], k[1]] for k in L["Transparency"]]
            if L.get("RotSpeed"):
                ui["spin_dps"] = L["RotSpeed"] if F.num(L["RotSpeed"]) else F.rng(L["RotSpeed"])[1]
            if L.get("hold"):
                ui["hold"] = True
            layers.append({"name": lname, "role": L.get("role") or "image", "class": "ImageLabel", "rank": rank,
                           "parent": "FxHost", "props": {"ZIndex": 1, "BackgroundTransparency": 1},
                           "attributes": {}, "fire": {"mode": "ui"}, "ui": ui,
                           "texture": {"role": None, "file": L.get("texture"), "kind": "UI image"},
                           "tag": "[I] from the old format"})
    steps.insert(0, {"t_ms": 0, "layer": "*", "action": "before the trigger: set Enabled = false on every burst layer (U10.2)"})
    doc = {
        "schema": F.SCHEMA_ID,
        "meta": {"name": nm, "type": old.get("type") or "draft.from_old", "kind": "ui" if old.get("scene") == "ui" else "burst",
                 "style": "candy", "job": str(old.get("job") or "reward"), "class": cls, "focal": hero,
                 "viewers": "spectators" if old.get("audience") == "spectator" else "all",
                 "event": {"name": "Trigger", "origin": "trigger"},
                 "reduced_motion": old.get("reduced_motion") if old.get("reduced_motion") in ("off", "static", "keep") else "off"},
        "anchor": {"kind": "world", "ref": str(old.get("frame") or "origin"), "pos": [0, 0, 0], "tag": "[I] from the old format"},
        "camera": {"name": "booth_wide", "tag": "[I] default camera for an old-format draft"},
        "host": host, "parts": parts, "attachments": atts, "layers": layers,
        "firing": {"contract": {"steps": steps, "cleanup_ms": round(float(old.get("duration") or 1.0) * 1000 + 200)}},
        "scale": {"referenceStuds": 5.0, "reference": "H (one R6 character); set the real reference"},
        "unknowns": unknowns,
        "verify": {"librarySheets": ["none: drafted from an old-format recipe"]},
        "provenance": {"from_old": True, "note": "draft: texture roles, axes and scale reference need the author"},
    }
    if host["facing"] == "world":
        doc["host"] = {"name": "FxHost", "class": "Frame", "sizeH": [1, 1], "zindex": 1, "where": "the UI centre",
                       "tag": "[I] from the old format"}
    return doc


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("to-old")
    a.add_argument("recipe")
    a.add_argument("--out", required=True, help="folder for the proxy file(s)")
    a.add_argument("--tier")
    b = sub.add_parser("from-old")
    b.add_argument("old")
    b.add_argument("--out", required=True)
    b.add_argument("--name")
    args = ap.parse_args(argv)
    if args.cmd == "to-old":
        doc = F.load_json(args.recipe)
        if doc.get("schema") != F.SCHEMA_ID:
            print(f"{args.recipe}: not a {F.SCHEMA_ID} recipe")
            return 2
        out = Path(args.out)
        out.mkdir(parents=True, exist_ok=True)
        proxies = to_old(doc, args.tier)
        for p in proxies:
            suffix = ".ui" if p.get("scene") == "ui" and len(proxies) > 1 else ""
            path = out / f"{doc['meta']['name']}{suffix}.proxy.json"
            F.dump_json(p, path)
            print(f"wrote {path} (proxy: true, {len(p['layers'])} layers, scene {p['scene']})")
        return 0
    old = F.load_json(args.old)
    if old.get("schema") == F.SCHEMA_ID:
        print(f"{args.old} is already {F.SCHEMA_ID}")
        return 2
    doc = from_old(old, args.name)
    F.dump_json(doc, args.out)
    print(f"wrote {args.out}: a draft; run fxschema.py and fxlint.py on it")
    return 0


if __name__ == "__main__":
    sys.exit(main())
