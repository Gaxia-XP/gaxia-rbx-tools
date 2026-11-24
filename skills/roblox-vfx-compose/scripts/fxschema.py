#!/usr/bin/env python3
"""fxschema.py - validates gaxia.vfx.recipe/2 effect files: the JSON schema plus the semantic gates.

  python fxschema.py RECIPE.json [...] [--json]

Checks, per file:
  S0  recipe.schema.json (structure, types, enums)
  G1  host block (and parts): class, size, cframe {pos, rot}, facing, physics flags, weld, where, tag
  G2  attachment table: numeric pos, orthogonal axes, front = SecondaryAxis x Axis, up = SecondaryAxis, tags;
      the parent exists and is a BasePart (never a Model, Folder or Attachment); a rotated existing parent
      needs world: true (U9.1); every layer parent / a0 / a1 is in the tables
  G3  typed props: Roblox property names of the layer's class only (robloxapi.json), value encodings of
      PROPS 6.5, no proxy keys (ShapeSize, Offset, SpawnAngles, ...), no ContentId in props (use texture.role),
      FlipbookBlendFrames only in extra (C12, E12); numeric attributes; a fire mode on particle-like layers
  G4  beam and trail blocks        G5  firing contract       G6  scale rule        G7  texture spec (role)
  G8  tiers and budgets            G9  mesh block            G10 verify block      G11 unknowns
  G12 pro-layer traceability (src, changed[])
Exit 0 when every gate passes, 1 when one fails, 2 on a usage or input error.
Import: validate(doc) -> list of findings {gate, where, msg}.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import fxcommon as F  # noqa: E402
from robloxapi import API  # noqa: E402

SCHEMA_PATH = HERE / "recipe.schema.json"

# Proxy keys of the old ART format and what to write instead (BUILD SPEC S1.1 item 5).
FORBIDDEN = {
    "ShapeSize": "a host Part `size` (Box/Disc/Sphere volumes come from the parent Part)",
    "Offset": "an attachment `pos` (or the host `cframe`)",
    "SpawnAngles": "one aimed attachment per angle (axis), or one emitter with SpreadAngle",
    "SpawnAt": "one attachment per slot `pos`",
    "SpawnJitter": "SpreadAngle or a Part volume",
    "AngleJitter": "SpreadAngle {x, y}",
    "PlaneRatio": "the real camera angle (U11): a FacingCamera twin, a trio or a tilt",
    "EmitAt": "an EmitDelay attribute and a firing step",
    "EmitCount": "an EmitCount attribute (attributes, not props)",
    "EmitDelay": "an EmitDelay attribute (attributes, not props)",
    "EmitDuration": "an EmitDuration attribute (attributes, not props)",
    "LaunchAngle": "an aimed attachment (axis) and EmissionDirection",
    "LaunchMirror": "a second aimed attachment",
    "Clip": "a ClipsDescendants Frame layer",
    "FadeY": "a CanvasGroup layer with ui.gradient",
    "FlipbookBlendFrames": "extra.FlipbookBlendFrames_unverified (C12, E12: not sent to the engine)",
    "Texture": "texture.role (resolved through the manifest to an uploaded id)",
    "Image": "texture.role (resolved through the manifest to an uploaded id)",
    "MeshId": "mesh.meshRole (resolved through the manifest)",
    "TextureID": "texture.role (resolved through the manifest)",
    "Attachment0": "a0", "Attachment1": "a1", "Parent": "parent", "Name": "name",
}
ALWAYS_FORBIDDEN = {"Texture", "Image", "MeshId", "TextureID", "FlipbookBlendFrames", "Attachment0", "Attachment1",
                    "Parent", "Name"}
PE_LIKE = ("ParticleEmitter", "Beam", "Trail")
MESH = ("MeshPart", "Part + SpecialMesh", "Part + Decal", "Highlight", "Lights")
UI = ("ImageLabel", "Frame", "CanvasGroup")
PART_PROP_CLASS = {"MeshPart": "MeshPart", "Part + SpecialMesh": "Part", "Part + Decal": "Part", "Highlight": "Highlight"}
ATTR_NUMERIC = {"EmitCount", "EmitDelay", "EmitDelayStep", "EmitDuration", "Duration", "StartDelay", "EndDelay", "Width0",
                "Width1", "Priority", "Size", "Transparency", "CFrame", "Rotation", "TimeBeforeReset"}
ATTR_STRING = {"Role", "Viewers", "Motion"}
MESH_ATTRS = {"EmitDelay", "Duration", "Size", "Transparency", "CFrame", "Rotation", "TimeBeforeReset"}
PART_CLASSES_OK = ("Part", "MeshPart")
GUI_HOSTS = ("Frame", "CanvasGroup")


def finding(gate, where, msg):
    return {"gate": gate, "where": where, "msg": msg}


def structural(doc):
    try:
        import jsonschema
    except ImportError:
        return [finding("S0", "schema", "jsonschema is not installed: structure not checked (semantic gates still run)")]
    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    v = jsonschema.Draft202012Validator(schema)
    out = []
    for e in sorted(v.iter_errors(doc), key=lambda e: list(e.absolute_path)):
        path = "/".join(str(p) for p in e.absolute_path) or "(root)"
        out.append(finding("S0", path, e.message[:300]))
    return out


# ---- value encodings (PROPS 6.5) -----------------------------------------------------------
def check_value(cls, prop, val, where, out, trail=False):
    typ = API.prop_type(cls, prop)
    if typ is None:
        return
    t = typ.rstrip("?")
    bad = None
    if t == "NumberSequence":
        if not (isinstance(val, list) and len(val) >= 2 and all(isinstance(k, list) and 2 <= len(k) <= 3 and
                                                               all(F.num(x) for x in k) for k in val)):
            bad = "a NumberSequence is [[time, value, envelope], ...] numbers only"
        elif not (val[0][0] == 0 and val[-1][0] == 1 and len(val) <= 20 and
                  all(val[i][0] <= val[i + 1][0] for i in range(len(val) - 1))):
            bad = "NumberSequence keys run from time 0 to time 1, sorted, <= 20 keys"
    elif t == "NumberRange":
        if trail and prop == "Lifetime":
            if not F.num(val):
                bad = "a Trail Lifetime is a number"
        elif not (isinstance(val, list) and len(val) == 2 and all(F.num(x) for x in val) and val[0] <= val[1]):
            bad = "a NumberRange is [min, max] with min <= max"
    elif t == "number" and trail and prop == "Lifetime":
        if not F.num(val):
            bad = "a Trail Lifetime is a number"
    elif t == "ColorSequence":
        ok = isinstance(val, str) and F.HEX.match(val)
        ok = ok or (isinstance(val, list) and val and all(isinstance(k, list) and len(k) == 2 and F.num(k[0]) and
                                                         isinstance(k[1], str) and F.HEX.match(k[1]) for k in val))
        if not ok:
            bad = "a ColorSequence is [[time, '#RRGGBB'], ...]"
    elif t == "Color3":
        if not (isinstance(val, str) and F.HEX.match(val)):
            bad = "a Color3 is '#RRGGBB'"
    elif t == "Vector2":
        if not (isinstance(val, dict) and set(val) == {"x", "y"} and all(F.num(val[k]) for k in val)):
            bad = "a Vector2 is {\"x\": X, \"y\": Y} (SpreadAngle: two cone half-angles as authored, U8.2b)"
    elif t == "Vector3":
        if not (isinstance(val, list) and len(val) == 3 and all(F.num(x) for x in val)):
            bad = "a Vector3 is [x, y, z]"
    elif t == "number":
        if not F.num(val):
            bad = "a number"
    elif t == "boolean":
        if not isinstance(val, bool):
            bad = "true or false"
    elif t == "string":
        if not isinstance(val, str):
            bad = "a string"
    elif t == "UDim2":
        if not (isinstance(val, dict) and set(val) <= {"scale", "offset"}):
            bad = "a UDim2 is {\"scale\": [x, y], \"offset\": [x, y]}"
    elif t.startswith("Enum"):
        items = API.enum_items(t[4:])
        if not (isinstance(val, str) and val in items):
            bad = f"one of {', '.join(items[:12])}{' ...' if len(items) > 12 else ''}"
    elif t == "ContentId":
        bad = "a texture slot: use texture.role"
    if bad:
        out.append(finding("G3", where, f"{prop} = {json.dumps(val)[:60]}: expected {bad}"))


def check_props(L, where, out):
    cls = L.get("class")
    props = L.get("props") or {}
    if cls in PE_LIKE or cls in UI:
        api_cls = cls
    elif cls in PART_PROP_CLASS:
        api_cls = PART_PROP_CLASS[cls]
    elif cls == "Lights":
        for lk, lv in props.items():
            if lk not in ("PointLight", "SpotLight", "SurfaceLight"):
                out.append(finding("G3", where, f"Lights props hold PointLight/SpotLight/SurfaceLight blocks, not {lk}"))
                continue
            for k, v in (lv or {}).items():
                if not API.has(lk, k):
                    out.append(finding("G3", where, f"{lk}.{k} is not a {lk} property"))
                else:
                    check_value(lk, k, v, f"{where}/{lk}", out)
        return
    else:
        return
    for k, v in props.items():
        if k in FORBIDDEN and (k in ALWAYS_FORBIDDEN or not API.has(api_cls, k)):
            out.append(finding("G3", where, f"{k} is not allowed in props: use {FORBIDDEN[k]}"))
            continue
        if not API.has(api_cls, k):
            out.append(finding("G3", where, f"{k} is not a property of {api_cls} (robloxapi.json)"))
            continue
        check_value(api_cls, k, v, where, out, trail=(cls == "Trail"))
        if isinstance(v, str) and len(v) > 40:
            out.append(finding("G3", where, f"{k}: prose is not a value"))


def rotated(rot):
    return bool(rot) and any(abs(float(x)) > 1e-6 for x in rot)


def validate(doc):
    out = structural(doc)
    if not isinstance(doc, dict):
        return out
    meta = doc.get("meta") or {}
    style = meta.get("style")
    host = doc.get("host") or {}
    parts = [host] + list(doc.get("parts") or [])
    part_by = {}
    for p in parts:
        if p.get("name") in part_by:
            out.append(finding("G1", f"parts/{p.get('name')}", "duplicate part name"))
        part_by[p.get("name")] = p
    atts = {}
    for a in doc.get("attachments") or []:
        if a.get("name") in atts:
            out.append(finding("G2", f"attachments/{a.get('name')}", "duplicate attachment name"))
        atts[a.get("name")] = a
    layers = doc.get("layers") or []
    names = [L.get("name") for L in layers]
    for n in {x for x in names if names.count(x) > 1}:
        out.append(finding("G3", f"layers/{n}", "duplicate layer name"))

    # G1 host and parts
    is_ui = meta.get("kind") == "ui" or host.get("class") in GUI_HOSTS
    for p in parts:
        W = f"{'host' if p is host else 'parts'}/{p.get('name')}"
        cls = p.get("class")
        if not API.known(str(cls)):
            out.append(finding("G1", W, f"class {cls!r} is not a Roblox class (robloxapi.json)"))
            continue
        need = ["where", "tag"]
        if p.get("existing"):
            need += ["cframe"]
        elif cls in GUI_HOSTS:
            need += ["sizeH", "zindex"]
        elif API.is_a(cls, "BasePart"):
            need += ["size", "cframe", "facing", "Transparency", "Anchored", "CanCollide", "CanQuery", "CanTouch",
                     "CastShadow", "weld"]
        for k in need:
            if k not in p:
                out.append(finding("G1", W, f"no {k}"))
        cf = p.get("cframe")
        if isinstance(cf, dict) and "rot" not in cf and not p.get("existing") and cls not in GUI_HOSTS:
            out.append(finding("G1", W, "cframe has no rot: write the orientation (degrees, Part.Orientation order)"))
        if p is not host and p.get("parent") and p.get("parent") not in part_by:
            out.append(finding("G1", W, f"parent {p.get('parent')} is not a listed part"))
    if is_ui and host.get("class") not in GUI_HOSTS:
        out.append(finding("G1", "host", "a UI effect is hosted by a Frame or CanvasGroup sized in H (sizeH)"))

    # G2 attachments
    for a in atts.values():
        W = f"attachments/{a.get('name')}"
        par = part_by.get(a.get("parent"))
        if par is None:
            out.append(finding("G2", W, f"parent {a.get('parent')} is not the host or a listed part"))
        else:
            pc = par.get("class")
            if not (API.known(str(pc)) and API.is_a(pc, "BasePart")):
                out.append(finding("G2", W, f"parent {par.get('name')} is a {pc}: an Attachment needs a BasePart parent "
                                            "(a Model has no position; U8.1). Host it on an FxHost Part"))
            if par.get("existing") and rotated((par.get("cframe") or {}).get("rot")) and not a.get("world"):
                R = F.from_orientation(par["cframe"]["rot"])
                land = F.v_add(par["cframe"]["pos"], F.m_vec(R, a.get("pos") or [0, 0, 0]))
                out.append(finding("G2", W, f"U9.1: parent {par.get('name')} is rotated {par['cframe']['rot']}: the local "
                                            f"pos {a.get('pos')} lands at {[round(x, 2) for x in land]} in the anchor frame; "
                                            "set world: true (the builder then writes WorldCFrame)"))
        ax = a.get("axis") or {}
        try:
            X, Y = ax["Axis"], ax["SecondaryAxis"]
            if F.v_len(F.v_cross(X, Y)) < 1e-6:
                out.append(finding("G2", W, "Axis and SecondaryAxis are parallel"))
            else:
                fr = F.v_norm(F.v_cross(F.v_norm(Y), F.v_norm(X)))
                if a.get("front") and F.v_len(F.v_sub(F.v_norm(a["front"]), fr)) > 1e-2:
                    out.append(finding("G2", W, f"front {a.get('front')} != SecondaryAxis x Axis {[round(x, 3) for x in fr]}"))
                if a.get("up") and F.v_len(F.v_sub(F.v_norm(a["up"]), F.v_norm(Y))) > 1e-2 and abs(F.v_dot(X, Y)) < 1e-6:
                    out.append(finding("G2", W, f"up {a.get('up')} != SecondaryAxis {Y}"))
        except (KeyError, TypeError):
            out.append(finding("G2", W, "axis {Axis, SecondaryAxis} missing"))

    # layers: parents, props, texture, fire, beam/trail, mesh
    pro = style == "pro"
    for L in layers:
        W = f"layers/{L.get('name')}"
        cls = L.get("class")
        if cls in ("Beam", "Trail"):
            for k in ("a0", "a1"):
                if L.get(k) not in atts:
                    out.append(finding("G4", W, f"{k} = {L.get(k)} is not in the attachment table"))
            if not L.get("farEnd"):
                out.append(finding("G4", W, "farEnd: say how the far end's position is known ([M], [I], [Choice])"))
        elif cls in UI:
            par = L.get("parent")
            if par not in part_by and par not in names:
                out.append(finding("G2", W, f"parent {par} is not the UI host or another UI layer"))
        else:
            par = L.get("parent")
            pars = par if isinstance(par, list) else [par]
            for x in pars:
                if x not in atts and x not in part_by:
                    out.append(finding("G2", W, f"parent {x} is not in the attachment or part table"))
        check_props(L, W, out)
        attrs = L.get("attributes") or {}
        for k, v in attrs.items():
            if k in ATTR_NUMERIC and not F.num(v):
                out.append(finding("G3", W, f"attribute {k} = {v!r} must be a number"))
            elif k in ATTR_STRING and not isinstance(v, str):
                out.append(finding("G3", W, f"attribute {k} must be a string"))
            elif k not in ATTR_NUMERIC and k not in ATTR_STRING:
                out.append(finding("G3", W, f"attribute {k} is not in the firing convention (U10.1, PLAYBOOK 3.8, 6.6)"))
        if cls in PE_LIKE:
            p = L.get("props") or {}
            if not (L.get("fire") or {}).get("mode"):
                out.append(finding("G3", W, "no fire mode"))
            if cls == "ParticleEmitter":
                for k in ("Lifetime", "Size", "Transparency"):
                    if k not in p:
                        out.append(finding("G3", W, f"required prop {k} missing"))
            if cls == "Beam":
                for k in ("Width0", "Width1", "Segments", "TextureMode", "FaceCamera", "LightEmission", "Transparency",
                          "Color", "CurveSize0", "CurveSize1"):
                    if k not in p:
                        out.append(finding("G4", W, f"beam block: {k} missing"))
            if cls == "Trail":
                for k in ("Lifetime", "MinLength", "WidthScale", "Transparency", "Color", "LightEmission", "FaceCamera",
                          "TextureMode", "TextureLength"):
                    if k not in p:
                        out.append(finding("G4", W, f"trail block: {k} missing"))
            t = L.get("texture") or {}
            if not t.get("role"):
                out.append(finding("G7", W, "texture.role missing: name our texture role (PLAYBOOK 2.15 kit)"))
            if not t.get("kind"):
                out.append(finding("G7", W, "texture.kind missing (what to draw)"))
            if cls == "ParticleEmitter" and "grid" not in t:
                out.append(finding("G7", W, "texture.grid missing"))
            if cls in ("Beam", "Trail") and t.get("stroke_axis") not in ("U", "V"):
                out.append(finding("G7", W, "texture.stroke_axis (U or V) missing: the strip's length axis (Q2)"))
        if cls in UI and cls == "ImageLabel":
            if not (L.get("texture") or {}).get("role"):
                out.append(finding("G7", W, "texture.role missing for an ImageLabel"))
            if not F.num((L.get("props") or {}).get("ZIndex")):
                out.append(finding("G3", W, "ZIndex must be a number (UI draw order, M2)"))
        if cls in MESH and cls != "Lights":
            mb = L.get("mesh")
            if not isinstance(mb, dict):
                out.append(finding("G9", W, "mesh block missing"))
            else:
                need = ["class", "tweens", "reset", "tag"] + (["size0", "size1", "cframe0", "cframe1", "transparency0",
                                                               "transparency1", "material", "color"]
                                                              if cls != "Highlight" else ["props"])
                for k in need:
                    if k not in mb or mb[k] is None:
                        out.append(finding("G9", W, f"mesh.{k} missing"))
                if cls != "Highlight" and set((mb.get("attributes") or {})) != MESH_ATTRS:
                    out.append(finding("G9", W, f"mesh.attributes must be exactly {sorted(MESH_ATTRS)}"))
                for i, tw in enumerate(mb.get("tweens") or []):
                    to = tw.get("to")
                    if isinstance(to, str):
                        out.append(finding("G9", W, f"mesh.tweens[{i}].to = {to!r}: resolve to a number or a vector"))
                    for k in ("prop", "time", "easing", "delay"):
                        if k not in tw:
                            out.append(finding("G9", W, f"mesh.tweens[{i}].{k} missing"))
        if pro and cls in PE_LIKE:
            if not L.get("src"):
                out.append(finding("G12", W, "pro layer without src"))
            if "changed" not in L:
                out.append(finding("G12", W, "pro layer without changed[]"))

    # focal
    focal = meta.get("focal")
    ex_names = [e.get("name") for e in doc.get("existing") or []]
    if focal is not None and focal not in names and focal not in ex_names:
        out.append(finding("G1", "meta/focal", f"focal {focal} is not a layer or an existing entry"))

    # G5 firing contract
    fc = ((doc.get("firing") or {}).get("contract")) or {}
    st = fc.get("steps") or []
    if not st or st[0].get("layer") != "*" or not str(st[0].get("action", "")).startswith("before the trigger"):
        out.append(finding("G5", "firing", "step 1 must be {layer: '*', action: 'before the trigger: ...'} (U10.2)"))
    if fc.get("cleanup_ms") is None:
        out.append(finding("G5", "firing", "cleanup_ms missing"))
    for s in st:
        if s.get("layer") != "*" and s.get("layer") not in names:
            out.append(finding("G5", "firing", f"step names {s.get('layer')}, which is not a layer"))
    # G6
    if not F.num((doc.get("scale") or {}).get("referenceStuds")):
        out.append(finding("G6", "scale", "referenceStuds must be a number"))
    # G8
    if style == "candy":
        comp = (doc.get("budget") or {}).get("computed")
        if not comp:
            out.append(finding("G8", "budget", "budget.computed missing (fxlint --write fills it)"))
    # G10, G11
    if not (doc.get("verify") or {}).get("librarySheets"):
        out.append(finding("G10", "verify", "librarySheets missing"))
    for u in doc.get("unknowns") or []:
        if not u.get("fallback"):
            out.append(finding("G11", f"unknowns/{u.get('id')}", "no fallback"))
    return out


GATES = ["S0", "G1", "G2", "G3", "G4", "G5", "G6", "G7", "G8", "G9", "G10", "G11", "G12"]


def report(path, findings):
    lines = [f"== {path}"]
    for g in GATES:
        fs = [f for f in findings if f["gate"] == g]
        lines.append(f"{g:4} | {'FAIL' if fs else 'PASS'} | {F.RULES.get(g, ('schema',))[0] if g != 'S0' else 'recipe.schema.json'}")
        for f in fs[:12]:
            lines.append(f"       {f['where']}: {f['msg']}")
        if len(fs) > 12:
            lines.append(f"       ... {len(fs) - 12} more")
    return "\n".join(lines)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("paths", nargs="+")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    bad, allres = False, {}
    for p in a.paths:
        try:
            doc = F.load_json(p)
        except (OSError, json.JSONDecodeError) as e:
            print(f"{p}: {e}")
            return 2
        fs = validate(doc)
        allres[p] = fs
        bad = bad or bool(fs)
        if not a.json:
            print(report(p, fs))
    if a.json:
        print(json.dumps(allres, indent=1))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
