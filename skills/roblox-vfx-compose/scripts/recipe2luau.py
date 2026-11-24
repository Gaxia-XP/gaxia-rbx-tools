#!/usr/bin/env python3
"""recipe2luau.py - builds one gaxia.vfx.recipe/2 effect as an idempotent Luau script.

  python recipe2luau.py RECIPE.json --manifest MANIFEST.json [--out build.luau] [--root VFX] [--check]

The script builds ReplicatedStorage.<root>.<meta.name> (root default VFX) off-tree, then swaps it in, so
running it twice gives the same tree. It creates the host and parts with every physics flag, attachments
with Axis/SecondaryAxis (WorldCFrame when `world: true`), every layer with every listed property
(NumberSequence envelopes included), the firing attributes, Enabled = false on every emitter, beam, trail
and light (the runtime switches them on), per-tier variants as `<Layer>@<Tier>` siblings, and mesh and UI
tween data as attributes FxPlayer.luau reads. FlipbookBlendFrames is never sent (E12).

It writes `<out>.readback.json` beside the script (every instance path, property and attribute as set) for a
Studio read-back diff, and with --check runs a Luau checker on the output (luau-lsp analyze with the
Roblox definitions; the result says which checker ran, or that none was found).

It refuses to build (exit 3, nothing written) when:
  - the file is not gaxia.vfx.recipe/2, or is an old-format proxy (`proxy: true`);
  - an attachment's parent is not a BasePart in the recipe (a Model, Folder or Attachment: red b4 M1);
  - a layer names a parent, a0 or a1 that is not in the tables;
  - a prop is not a property of its class (ShapeSize on a ParticleEmitter: red b2) or has the wrong encoding;
  - a texture or mesh role has no id in the manifest, or an id is an rbxasset:// built-in (fail loudly);
  - a mesh tween target is still prose;
  - world and UI layers are mixed in one recipe (one recipe builds one tree: split the UI into a kind ui recipe).
Manifest: {"schema": "gaxia.vfx.manifest/1", "textures": {role: {"id": "rbxassetid://N"} | "rbxassetid://N"},
"meshes": {role: ...}}, or a texture pack's manifest.json (roblox-vfx-art vfxtex.py pack: a `textures` list whose
entries name their `role` and, once uploaded with the user's OK, their `imageId`; a role two entries claim is refused).
Exit 0 built, 1 built but the Luau check failed, 2 usage/input error, 3 refused.
"""
from __future__ import annotations

import argparse
import glob
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import fxcommon as F  # noqa: E402
import fxschema  # noqa: E402
from robloxapi import API  # noqa: E402

ID_RE = re.compile(r"^rbxassetid://\d+$")
PE_LIKE = ("ParticleEmitter", "Beam", "Trail")
UI = ("ImageLabel", "Frame", "CanvasGroup")
NEVER_SENT = {"FlipbookBlendFrames"}
UNIT_PX = 100          # a UI template is authored for H = 100 px; FxPlayer scales it by H / 100
EASING = {"Linear": ("Linear", "InOut"), "Quad": "Quad", "Quint": "Quint", "Back": "Back", "Sine": "Sine",
          "Cubic": "Cubic", "Quart": "Quart", "Expo": "Exponential", "Exponential": "Exponential",
          "Elastic": "Elastic", "Bounce": "Bounce", "Circular": "Circular"}


class Refused(Exception):
    pass


# ---------------------------------------------------------------------------------------------
# Luau literals
# ---------------------------------------------------------------------------------------------
def n(x):
    x = float(x)
    if math.isfinite(x) and abs(x - round(x)) < 1e-9 and abs(x) < 1e12:
        return str(int(round(x)))
    return format(x, ".10g")


def v3(v):
    return f"Vector3.new({n(v[0])}, {n(v[1])}, {n(v[2])})"


def c3(h):
    return f'Color3.fromHex("{h.upper()}")'


def nseq(v):
    if F.num(v):
        return f"NumberSequence.new({n(v)})"
    kps = ", ".join(f"NumberSequenceKeypoint.new({n(k[0])}, {n(k[1])}, {n(k[2] if len(k) > 2 else 0)})" for k in v)
    return f"NumberSequence.new({{{kps}}})"


def cseq(v):
    if isinstance(v, str):
        return f"ColorSequence.new({c3(v)})"
    if len(v) == 1:
        return f"ColorSequence.new({c3(v[0][1])})"
    keys = [list(k) for k in v]
    if keys[0][0] != 0:
        keys.insert(0, [0, keys[0][1]])
    if keys[-1][0] != 1:
        keys.append([1, keys[-1][1]])
    kps = ", ".join(f"ColorSequenceKeypoint.new({n(k[0])}, {c3(k[1])})" for k in keys)
    return f"ColorSequence.new({{{kps}}})"


def udim2(v):
    s = v.get("scale", [0, 0])
    o = v.get("offset", [0, 0])
    return f"UDim2.new({n(s[0])}, {n(o[0])}, {n(s[1])}, {n(o[1])})"


def cframe_lit(pos, R=None):
    if R is None:
        return f"CFrame.new({n(pos[0])}, {n(pos[1])}, {n(pos[2])})"
    X = [R[0][0], R[1][0], R[2][0]]
    Y = [R[0][1], R[1][1], R[2][1]]
    return f"CFrame.fromMatrix({v3(pos)}, {v3([round(c, 9) for c in X])}, {v3([round(c, 9) for c in Y])})"


def luau_value(cls, prop, val, trail=False):
    """(luau literal, json value for the readback). Raises Refused on a type the builder cannot write."""
    typ = (API.prop_type(cls, prop) or "").rstrip("?")
    if typ == "NumberSequence":
        return nseq(val), val
    if typ == "NumberRange":
        if trail and prop == "Lifetime":
            return n(val), val
        if F.num(val):
            return f"NumberRange.new({n(val)})", [val, val]
        return f"NumberRange.new({n(val[0])}, {n(val[1])})", val
    if typ == "ColorSequence":
        return cseq(val), val
    if typ == "Color3":
        return c3(val), val
    if typ == "Vector2":
        return f"Vector2.new({n(val['x'])}, {n(val['y'])})", val
    if typ == "Vector3":
        return v3(val), val
    if typ == "number":
        return n(val), val
    if typ == "boolean":
        return ("true" if val else "false"), bool(val)
    if typ == "string":
        return json.dumps(str(val)), val
    if typ == "UDim2":
        return udim2(val), val
    if typ.startswith("Enum"):
        return f"Enum.{typ[4:]}.{val}", val
    raise Refused(f"{cls}.{prop}: type {typ or 'unknown'} is not writable by the builder")


def attr_value(v):
    if isinstance(v, tuple) and v and v[0] == "cframe":
        return cframe_lit(v[1], v[2])
    if isinstance(v, bool):
        return "true" if v else "false"
    if F.num(v):
        return n(v)
    if isinstance(v, str):
        return json.dumps(v)
    if isinstance(v, list) and len(v) == 3 and all(F.num(x) for x in v):
        return v3(v)
    raise Refused(f"attribute value {v!r} is not a number, string, boolean or vector")


# ---------------------------------------------------------------------------------------------
# Manifest
# ---------------------------------------------------------------------------------------------
def pack_entries(manifest, kind, role):
    """The entries of a texture pack manifest (vfxtex.py pack: `textures` is a list) that claim `role`; None for a
    gaxia.vfx.manifest/1 manifest (`textures` is a role -> id table)."""
    sect = (manifest or {}).get(kind)
    if not isinstance(sect, list):
        return None
    return [e for e in sect if isinstance(e, dict) and e.get("role") == role]


def manifest_id(manifest, kind, role):
    ents = pack_entries(manifest, kind, role)
    if ents is not None:                     # a pack manifest: the uploaded image id (never the Decal id)
        ent = ents[0].get("imageId") if len(ents) == 1 else None
        if isinstance(ent, int) or (isinstance(ent, str) and ent.isdigit()):
            ent = f"rbxassetid://{ent}"
        return ent
    ent = ((manifest or {}).get(kind) or {}).get(role)
    if isinstance(ent, dict):
        ent = ent.get("id")
    return ent


def needed_roles(doc):
    tex, mesh = set(), set()
    for L in doc.get("layers") or []:
        cls = L.get("class")
        t = L.get("texture") or {}
        if cls in PE_LIKE or cls in ("ImageLabel", "Part + Decal"):
            tex.add((L["name"], t.get("role")))
        if cls == "MeshPart":
            mesh.add((L["name"], (L.get("mesh") or {}).get("meshRole")))
            if t.get("role"):
                tex.add((L["name"], t.get("role")))
    return tex, mesh


def check_manifest(doc, manifest):
    probs = []
    tex, mesh = needed_roles(doc)
    for kind, pairs in (("textures", tex), ("meshes", mesh)):
        for lname, role in sorted(pairs, key=lambda p: (p[0], str(p[1]))):
            if not role:
                probs.append(f"{lname}: no {'texture.role' if kind == 'textures' else 'mesh.meshRole'} to look up")
                continue
            ents = pack_entries(manifest, kind, role)
            if ents is not None and len(ents) > 1:
                probs.append(f"{lname}: {kind[:-1]} role {role} is claimed by {len(ents)} pack entries "
                             f"({', '.join(str(e.get('file')) for e in ents)}): give each texture its own role")
                continue
            i = manifest_id(manifest, kind, role)
            if not i:
                probs.append(f"{lname}: {kind[:-1]} role {role} has no id in the manifest (upload it, with the user's OK, "
                             "then record the id)")
            elif str(i).lower().startswith("rbxasset://") or "rbxasset://" in str(i).lower():
                probs.append(f"{lname}: {role} -> {i} is a built-in rbxasset texture (forbidden: use our own upload)")
            elif not ID_RE.match(str(i)):
                probs.append(f"{lname}: {role} -> {i!r} is not an rbxassetid://N id")
    return probs


# ---------------------------------------------------------------------------------------------
# Refusals
# ---------------------------------------------------------------------------------------------
BUILD_GATES = ("S0", "G2", "G3")


def refusals(doc, manifest):
    if not isinstance(doc, dict) or doc.get("proxy"):
        return ["an old-format proxy (proxy: true) is a check input, never a hand-off: build from the v2 recipe"]
    if doc.get("schema") != F.SCHEMA_ID:
        return [f"not a {F.SCHEMA_ID} recipe (schema = {doc.get('schema')!r})"]
    out = []
    for f in fxschema.validate(doc):
        if f["gate"] in BUILD_GATES or (f["gate"] == "G1" and ("class" in f["msg"] or "no size" in f["msg"] or
                                                                "no cframe" in f["msg"] or "not a listed part" in f["msg"])):
            out.append(f"{f['gate']} {f['where']}: {f['msg']}")
        elif f["gate"] in ("G4", "G9") and ("not in the attachment table" in f["msg"] or "resolve to a number" in f["msg"]):
            out.append(f"{f['gate']} {f['where']}: {f['msg']}")
    is_ui = (doc.get("meta") or {}).get("kind") == "ui" or (doc.get("host") or {}).get("class") in UI
    for L in doc.get("layers") or []:
        if (L.get("class") in UI) != is_ui:
            out.append(f"{L.get('name')}: a {'world' if is_ui else 'UI'} layer in a {'UI' if is_ui else 'world'} recipe: "
                       "one recipe builds one tree (a Model in the world or a Folder of GUI): split the UI layers "
                       "into a meta.kind ui recipe")
    out += check_manifest(doc, manifest)
    return out


# ---------------------------------------------------------------------------------------------
# Generation
# ---------------------------------------------------------------------------------------------
class Gen:
    def __init__(self, doc, manifest, root_name):
        self.doc = doc
        self.manifest = manifest
        self.root = root_name
        self.meta = doc.get("meta") or {}
        self.name = self.meta["name"]
        self.lines = []
        self.readback = []
        self.ui_paths = {}   # GuiObject name -> its full path (UI layers can nest: a layer under a CanvasGroup layer)
        # layers that hold other layers: they take no derived Motion tag (see default_attrs)
        self.holders = {str(L.get("parent")) for L in doc.get("layers") or [] if L.get("parent")}
        self.parts = {p["name"]: p for p in [doc.get("host") or {}] + list(doc.get("parts") or [])}
        self.atts = {a["name"]: a for a in doc.get("attachments") or []}
        self.pframes = F.part_frames(doc, camera=False)
        self.aframes = F.attachment_frames(doc, camera=False)
        self.is_ui = self.meta.get("kind") == "ui" or (doc.get("host") or {}).get("class") in ("Frame", "CanvasGroup")
        self.focal = self.meta.get("focal")

    def w(self, s=""):
        self.lines.append(s)

    def path_of(self, *names):
        return ".".join(["ReplicatedStorage", self.root, self.name] + [x for x in names if x])

    def record(self, path, cls, props, attrs):
        self.readback.append({"path": path, "class": cls, "props": props, "attributes": attrs})

    # -- props ----------------------------------------------------------------------------
    def set_props(self, var, cls, props, trail=False, skip=()):
        rb = {}
        items = sorted(props.items(), key=lambda kv: (kv[0] != "Enabled", kv[0]))
        for k, v in items:
            if k in skip or k in NEVER_SENT:
                continue
            lit, js = luau_value(cls, k, v, trail)
            self.w(f"\t{var}.{k} = {lit}")
            rb[k] = js
        return rb

    def set_attrs(self, var, attrs, indent="\t"):
        rb = {}
        for k in sorted(attrs):
            v = attrs[k]
            if v is None:
                continue
            self.w(f"{indent}{var}:SetAttribute({json.dumps(k)}, {attr_value(v)})")
            rb[k] = v
        return rb

    def default_attrs(self, L):
        """Builder-owned attributes: the recipe's attributes plus Role, Viewers, Priority and the Fx* data
        FxPlayer reads (layer name, fire mode, tiers, focal)."""
        a = dict(L.get("attributes") or {})
        a.setdefault("Role", F.canonical_role(L.get("role"), L.get("name"), L.get("roleClass")))
        a.setdefault("Viewers", self.meta.get("viewers", "all"))
        if "Priority" not in a:
            rank = L.get("rank")
            a["Priority"] = 1 if L.get("name") == self.focal else (3 if rank in ("backdrop", "ambient") else 2)
        # a holder takes no derived Motion tag: under reduced motion FxPlayer drops a Motion layer with everything
        # inside it, and its children carry their own tags (a RayWindow holder took the static halo with it)
        if "Motion" not in a and L.get("name") not in self.holders:
            canon = a["Role"]
            if canon in ("flash", "rays"):
                a["Motion"] = canon
            elif canon == "bits":
                a["Motion"] = "confetti"
        a["FxLayer"] = L["name"]
        a["FxMode"] = (L.get("fire") or {}).get("mode", "burst")
        if L.get("name") == self.focal:
            a["FxFocal"] = True
        ts = L.get("tiers")
        if ts and "all" not in ts:
            a["FxTiers"] = ",".join(ts)
        if L.get("places"):
            a["FxPlaces"] = ",".join(L["places"])     # the anchor's places this layer plays in (X5; FxPlayer opts.place)
        return a

    @staticmethod
    def step_delay(attrs, idx):
        """TM3: the slots of a stepped glint tail fire one after another. EmitDelayStep is a recipe key only: each
        copy gets its own EmitDelay (base + step x its index), which is all FxPlayer reads."""
        step = attrs.pop("EmitDelayStep", None)
        if F.num(step) and step:
            attrs["EmitDelay"] = round(float(attrs.get("EmitDelay") or 0.0) + float(step) * idx, 4)
        return attrs

    # -- structure ------------------------------------------------------------------------
    def header(self, src_rel, sha):
        self.w("--!strict")
        self.w(f"-- VFX {self.name}: generated by recipe2luau.py from {src_rel} ({F.SCHEMA_ID}, sha1 {sha[:12]}).")
        self.w("-- Do not edit: change the recipe and rebuild. Run it in the Studio command bar or from a plugin")
        self.w("-- (MeshId needs plugin security). Idempotent: it builds the effect off-tree, then replaces")
        self.w(f"-- ReplicatedStorage.{self.root}.{self.name}. Every emitter, beam, trail and light ships Enabled = false.")
        self.w('local ReplicatedStorage = game:GetService("ReplicatedStorage")')
        self.w("")
        self.w(f'local rootFolder = ReplicatedStorage:FindFirstChild("{self.root}")')
        self.w("if rootFolder == nil then")
        self.w('\tlocal folder = Instance.new("Folder")')
        self.w(f'\tfolder.Name = "{self.root}"')
        self.w("\tfolder.Parent = ReplicatedStorage")
        self.w("\trootFolder = folder")
        self.w("end")
        self.w("local root = rootFolder :: Instance")
        cont = "Folder" if self.is_ui else "Model"
        self.w(f'local fx = Instance.new("{cont}")')
        self.w(f'fx.Name = "{self.name}"')
        if not self.is_ui:
            self.w("fx.WorldPivot = CFrame.new()")
        top = {"FxSchema": F.SCHEMA_ID, "FxType": self.meta.get("type"), "FxKind": self.meta.get("kind"),
               "FxClass": self.meta.get("class"), "FxViewers": self.meta.get("viewers"),
               "FxReducedMotion": self.meta.get("reduced_motion"), "FxFocalLayer": self.focal or "",
               "FxFacing": (self.doc.get("host") or {}).get("facing", "anchor"),
               "FxAnchorKind": (self.doc.get("anchor") or {}).get("kind"),
               "FxDim": bool(self.meta.get("dim", False))}
        cm = ((self.doc.get("firing") or {}).get("contract") or {}).get("cleanup_ms")
        if F.num(cm):
            top["FxCleanupMs"] = cm
        self.set_attrs("fx", {k: v for k, v in top.items() if v is not None}, indent="")
        self.record(self.path_of(), cont, {}, {k: v for k, v in top.items() if v is not None})
        if self.is_ui:
            self.w("local G: { [string]: GuiObject } = {}")
        else:
            self.w("local P: { [string]: BasePart } = {}")
            if self.doc.get("attachments"):
                self.w("local A: { [string]: Attachment } = {}")
        self.w("")

    def build_parts(self):
        host = self.doc.get("host") or {}
        if self.is_ui:
            self.build_gui_host(host)
            return
        order = [host] + list(self.doc.get("parts") or [])
        for p in order:
            name = p["name"]
            cls = p.get("class", "Part")
            pos, R = self.pframes[name]
            self.w("do")
            self.w(f'\tlocal part = Instance.new("{cls}")')
            self.w(f'\tpart.Name = "{name}"')
            props = {}
            if p.get("size"):
                props["Size"] = p["size"]
            for k in ("Transparency", "Anchored", "CanCollide", "CanQuery", "CanTouch", "CastShadow", "Massless",
                      "Material", "Shape", "Color"):
                if k in p and API.has(cls, k):
                    v = p[k]
                    if k == "Shape" and v not in API.enum_items("PartType"):
                        continue
                    props[k] = v
            if p.get("existing"):
                props.setdefault("Transparency", 1)
                props.update({"Anchored": True, "CanCollide": False, "CanQuery": False, "CanTouch": False})
            rb = self.set_props("part", cls, props)
            rot = (p.get("cframe") or {}).get("rot") or [0, 0, 0]
            self.w(f"\tpart.CFrame = CFrame.new({n(pos[0])}, {n(pos[1])}, {n(pos[2])}) * CFrame.fromOrientation("
                   f"math.rad({n(rot[0])}), math.rad({n(rot[1])}), math.rad({n(rot[2])}))")
            rb["CFrame"] = {"pos": pos, "rot": rot}
            attrs = {}
            if p.get("existing"):
                attrs["FxExisting"] = True
            if p.get("facing"):
                attrs["FxFacing"] = p["facing"]
            rba = self.set_attrs("part", attrs)
            self.w("\tpart.Parent = fx")
            self.w(f'\tP["{name}"] = part')
            self.w("end")
            self.record(self.path_of(name), cls, rb, rba)
        self.w(f'(fx :: Model).PrimaryPart = P["{host["name"]}"]')

    def build_gui_host(self, host):
        name = host["name"]
        cls = host.get("class", "Frame")
        sw, sh = (host.get("sizeH") or [1, 1])
        self.w("do")
        self.w(f'\tlocal frame = Instance.new("{cls}")')
        self.w(f'\tframe.Name = "{name}"')
        self.w("\tframe.BackgroundTransparency = 1")
        self.w("\tframe.AnchorPoint = Vector2.new(0.5, 0.5)")
        self.w("\tframe.Position = UDim2.fromScale(0.5, 0.5)")
        self.w(f"\tframe.Size = UDim2.fromOffset({n(sw * UNIT_PX)}, {n(sh * UNIT_PX)})")
        self.w(f"\tframe.ZIndex = {int(host.get('zindex', 1))}")
        self.w('\tlocal scale = Instance.new("UIScale")')
        self.w('\tscale.Name = "FxScale"')
        self.w("\tscale.Parent = frame")
        self.w(f'\tframe:SetAttribute("FxUnitPx", {UNIT_PX})')
        if host.get("displayOrder") is not None:
            self.w(f'\tframe:SetAttribute("FxDisplayOrder", {int(host["displayOrder"])})')
        self.w("\tframe.Parent = fx")
        self.w(f'\tG["{name}"] = frame')
        self.w("end")
        self.ui_paths[name] = self.path_of(name)
        self.record(self.path_of(name), cls, {"Size": [sw * UNIT_PX, sh * UNIT_PX], "ZIndex": host.get("zindex", 1)},
                    {"FxUnitPx": UNIT_PX})

    def build_attachments(self):
        for a in self.doc.get("attachments") or []:
            name = a["name"]
            par = a["parent"]
            A = F.axes_matrix(a.get("axis"))
            self.w("do")
            self.w('\tlocal att = Instance.new("Attachment")')
            self.w(f'\tatt.Name = "{name}"')
            self.w(f'\tatt.Parent = P["{par}"]')
            if a.get("world"):
                self.w(f"\tatt.WorldCFrame = {cframe_lit(a['pos'], A)}")
                rb = {"WorldCFrame": {"pos": a["pos"], "axis": a.get("axis")}}
            else:
                self.w(f"\tatt.CFrame = {cframe_lit(a['pos'], A)}")
                rb = {"CFrame": {"pos": a["pos"], "axis": a.get("axis")}}
            self.w(f'\tA["{name}"] = att')
            self.w("end")
            self.record(self.path_of(par, name), "Attachment", rb, {})

    def parent_expr(self, par):
        if par in self.ui_paths:
            return f'G["{par}"]', self.ui_paths[par]
        if par in self.atts:
            return f'A["{par}"]', self.path_of(self.atts[par]["parent"], par)
        if par in self.parts:
            if self.is_ui:
                return f'G["{par}"]', self.path_of(par)
            return f'P["{par}"]', self.path_of(par)
        return f'G["{par}"]', self.path_of(par)

    def tier_variants(self, var, L, cls, parent_expr, base_path, trail=False, iname=None, idx=0):
        """Per-tier siblings `<instance>@<Tier>` (tierProps, tierAttributes, tierCopies): FxPlayer keeps the
        variant of the tier being played and removes the base instance it replaces."""
        iname = iname or L["name"]
        base_attrs = L.get("attributes") or {}
        tiers = set((L.get("tierProps") or {})) | set((L.get("tierAttributes") or {})) | set((L.get("tierCopies") or {}))
        for T in sorted(tiers):
            copies = (L.get("tierCopies") or {}).get(T)
            specs = copies if isinstance(copies, list) and copies else [None]
            for i, extra in enumerate(specs):
                vname = f"{iname}@{T}" + (f"#{i + 1}" if copies else "")
                self.w("\tdo")
                self.w(f"\t\tlocal v = {var}:Clone()")
                self.w(f'\t\tv.Name = "{vname}"')
                props = dict((L.get("tierProps") or {}).get(T) or {})
                if isinstance(extra, dict):
                    props.update(extra)
                rb = {}
                for k, val in sorted(props.items()):
                    if k in NEVER_SENT or not API.has(cls, k):
                        continue
                    lit, js = luau_value(cls, k, val, trail)
                    self.w(f"\t\tv.{k} = {lit}")
                    rb[k] = js
                attrs = dict((L.get("tierAttributes") or {}).get(T) or {})
                if "EmitDelay" in attrs or "EmitDelayStep" in attrs or base_attrs.get("EmitDelayStep"):
                    attrs.setdefault("EmitDelay", base_attrs.get("EmitDelay") or 0.0)
                    attrs.setdefault("EmitDelayStep", base_attrs.get("EmitDelayStep") or 0.0)
                    self.step_delay(attrs, idx)
                attrs.update({"FxTierOf": iname, "FxTier": T})
                if copies:
                    attrs["FxCopy"] = i + 1
                for k in sorted(attrs):
                    self.w(f"\t\tv:SetAttribute({json.dumps(k)}, {attr_value(attrs[k])})")
                self.w(f"\t\tv.Parent = {parent_expr}")
                self.w("\tend")
                self.record(base_path.rsplit(".", 1)[0] + "." + vname, cls, rb, attrs)

    def build_layers(self):
        for L in self.doc.get("layers") or []:
            cls = L["class"]
            if cls == "ParticleEmitter":
                self.build_emitter(L)
            elif cls in ("Beam", "Trail"):
                self.build_strip(L)
            elif cls == "Lights":
                self.build_lights(L)
            elif cls in ("MeshPart", "Part + SpecialMesh", "Part + Decal"):
                self.build_mesh(L)
            elif cls == "Highlight":
                self.build_highlight(L)
            elif cls in UI:
                self.build_ui(L)

    def instances(self, L):
        pars = L.get("parent") if isinstance(L.get("parent"), list) else [L.get("parent")]
        copies = int(L.get("copies") or 1)
        for par in pars:
            for c in range(copies):
                yield par, (L["name"] if copies == 1 else f"{L['name']}_{c + 1}"), c + 1

    def tex_id(self, L):
        role = (L.get("texture") or {}).get("role")
        return manifest_id(self.manifest, "textures", role) if role else None

    def build_emitter(self, L):
        tex = self.tex_id(L)
        insts = list(self.instances(L))
        mode = (L.get("fire") or {}).get("mode")
        looping = mode in ("loop", "spurt") and not (L.get("attributes") or {}).get("EmitCount")
        for idx, (par, iname, ci) in enumerate(insts):
            pexpr, ppath = self.parent_expr(par)
            self.w("do")
            self.w('\tlocal e = Instance.new("ParticleEmitter")')
            self.w(f'\te.Name = "{iname}"')
            self.w("\te.Enabled = false")
            props = dict(L.get("props") or {})
            props.pop("Enabled", None)
            rb = self.set_props("e", "ParticleEmitter", props)
            rb["Enabled"] = False
            self.w(f'\te.Texture = "{tex}"')
            rb["Texture"] = tex
            attrs = self.step_delay(self.default_attrs(L), idx)
            if ci > 1 or int(L.get("copies") or 1) > 1:
                attrs["FxCopy"] = ci
            if looping and len(insts) > 1:
                # TM5: copies of one loop layer start out of step (FxPlayer waits FxPhase / Rate)
                attrs["FxPhase"] = round(idx / len(insts), 4)
            rba = self.set_attrs("e", attrs)
            self.w(f"\te.Parent = {pexpr}")
            path = f"{ppath}.{iname}"
            self.record(path, "ParticleEmitter", rb, rba)
            self.tier_variants("e", L, "ParticleEmitter", pexpr, path, iname=iname, idx=idx)
            self.w("end")

    def build_strip(self, L):
        cls = L["class"]
        tex = self.tex_id(L)
        a0, a1 = L["a0"], L["a1"]
        host_part = self.atts[a0]["parent"]
        self.w("do")
        self.w(f'\tlocal s = Instance.new("{cls}")')
        self.w(f'\ts.Name = "{L["name"]}"')
        self.w("\ts.Enabled = false")
        props = dict(L.get("props") or {})
        props.pop("Enabled", None)
        rb = self.set_props("s", cls, props, trail=(cls == "Trail"))
        rb["Enabled"] = False
        self.w(f'\ts.Texture = "{tex}"')
        self.w(f'\ts.Attachment0 = A["{a0}"]')
        self.w(f'\ts.Attachment1 = A["{a1}"]')
        rb.update({"Texture": tex, "Attachment0": a0, "Attachment1": a1})
        attrs = self.default_attrs(L)
        rba = self.set_attrs("s", attrs)
        self.w(f'\ts.Parent = P["{host_part}"]')
        path = self.path_of(host_part, L["name"])
        self.record(path, cls, rb, rba)
        self.tier_variants("s", L, cls, f'P["{host_part}"]', path, trail=(cls == "Trail"))
        self.w("end")

    def build_lights(self, L):
        for par, iname, _ in self.instances(L):
            pexpr, ppath = self.parent_expr(par)
            for lcls, lprops in sorted((L.get("props") or {}).items()):
                self.w("do")
                self.w(f'\tlocal light = Instance.new("{lcls}")')
                lname = iname if len(L.get("props") or {}) == 1 else f"{iname}{lcls}"
                self.w(f'\tlight.Name = "{lname}"')
                self.w("\tlight.Enabled = false")
                p = dict(lprops or {})
                p.pop("Enabled", None)
                rb = self.set_props("light", lcls, p)
                rb["Enabled"] = False
                rba = self.set_attrs("light", self.default_attrs(L))
                self.w(f"\tlight.Parent = {pexpr}")
                self.w("end")
                self.record(f"{ppath}.{lname}", lcls, rb, rba)

    def mesh_attrs(self, L, mb):
        a = self.default_attrs(L)
        for k, v in (mb.get("attributes") or {}).items():
            if F.num(v):
                a[k] = v
        a["FxRestSize"] = mb.get("size1") or (L.get("props") or {}).get("Size")
        a["FxSize0"] = mb.get("size0")
        a["FxTransparency0"] = mb.get("transparency0", 0)
        a["FxTransparency1"] = mb.get("transparency1", 1)
        tws = mb.get("tweens") or []
        pos, R = self.mesh_frame(L)
        a["FxFrame"] = ("cframe", pos, R)
        cf0 = mb.get("cframe0") or {}
        a["FxPos0"] = list(cf0.get("pos") or [0, 0, 0])
        a["FxRot0"] = list(cf0.get("rot") or [0, 0, 0])
        a["FxTweenCount"] = len(tws)
        for i, tw in enumerate(tws, 1):
            a[f"FxTween{i}Prop"] = tw["prop"]
            to = tw["to"]
            if isinstance(to, dict):          # {pos, rot} for a CFrame-like target
                to = to.get("rot") or to.get("pos")
            a[f"FxTween{i}To"] = to
            a[f"FxTween{i}Time"] = tw.get("time", 0)
            a[f"FxTween{i}Delay"] = tw.get("delay", 0)
            a[f"FxTween{i}Easing"] = tw.get("easing", "Linear")
            if tw.get("loop"):
                a[f"FxTween{i}Loop"] = True
        return {k: v for k, v in a.items() if v is not None}

    def mesh_frame(self, L):
        """The anchor-frame CFrame (pos, R) of the attachment or part a mesh layer sits on."""
        par = L.get("parent")
        par = par[0] if isinstance(par, list) else par
        if par in self.aframes:
            return self.aframes[par]
        return self.pframes.get(par, ([0.0, 0.0, 0.0], F.IDENTITY))

    def mesh_cframe(self, L, mb):
        P0, R0 = self.mesh_frame(L)
        cf0 = mb.get("cframe0") or {"pos": [0, 0, 0], "rot": [0, 0, 0]}
        R = F.m_mul(R0, F.from_orientation(cf0.get("rot")))
        pos = F.v_add(P0, F.m_vec(R0, cf0.get("pos") or [0, 0, 0]))
        return pos, R

    def build_mesh(self, L):
        cls = L["class"]
        mb = L.get("mesh") or {}
        pcls = "MeshPart" if cls == "MeshPart" else "Part"
        pos, R = self.mesh_cframe(L, mb)
        self.w("do")
        self.w(f'\tlocal m = Instance.new("{pcls}")')
        self.w(f'\tm.Name = "{L["name"]}"')
        rb = {}
        if cls == "MeshPart":
            mid = manifest_id(self.manifest, "meshes", mb.get("meshRole"))
            self.w(f'\tm.MeshId = "{mid}"')
            rb["MeshId"] = mid
            tid = self.tex_id(L)
            if tid:
                self.w(f'\tm.TextureID = "{tid}"')
                rb["TextureID"] = tid
        props = dict(L.get("props") or {})
        for k in ("Anchored", "CanCollide", "CanQuery", "CanTouch"):
            props.setdefault(k, k == "Anchored")
        props["CastShadow"] = bool(mb.get("castShadow", False))
        if mb.get("size0") is not None:
            props["Size"] = mb["size0"]
        if mb.get("transparency0") is not None:
            props["Transparency"] = mb["transparency0"]
        if mb.get("material"):
            props["Material"] = mb["material"]
        if mb.get("color"):
            props["Color"] = mb["color"]
        rb.update(self.set_props("m", pcls, props))
        self.w(f"\tm.CFrame = {cframe_lit(pos, R)}")
        rb["CFrame"] = {"pos": pos}
        if cls == "Part + SpecialMesh":
            sp = mb.get("special") or {"MeshType": "Sphere", "Scale": [1, 1, 1]}
            self.w('\tlocal sm = Instance.new("SpecialMesh")')
            self.set_props("sm", "SpecialMesh", {k: v for k, v in sp.items() if API.has("SpecialMesh", k)})
            self.w("\tsm.Parent = m")
        if cls == "Part + Decal":
            dec = mb.get("decal") or {}
            tid = self.tex_id(L)
            for face in dec.get("faces") or ["Top"]:
                self.w("\tdo")
                self.w('\t\tlocal d = Instance.new("Decal")')
                self.w(f"\t\td.Face = Enum.NormalId.{face}")
                self.w(f'\t\td.Texture = "{tid}"')
                col = dec.get("Color3")
                if isinstance(col, list):
                    self.w(f"\t\td.Color3 = Color3.new({n(col[0])}, {n(col[1])}, {n(col[2])})")
                self.w("\t\td.Parent = m")
                self.w("\tend")
            rb["Decals"] = {"faces": dec.get("faces") or ["Top"], "Texture": tid}
        rba = self.set_attrs("m", self.mesh_attrs(L, mb))
        self.w("\tm.Parent = fx")
        self.w(f'\tP["{L["name"]}"] = m')
        self.w("end")
        self.record(self.path_of(L["name"]), pcls, rb, rba)

    def build_highlight(self, L):
        mb = L.get("mesh") or {}
        props = dict(mb.get("props") or L.get("props") or {})
        props.pop("Enabled", None)
        self.w("do")
        self.w('\tlocal h = Instance.new("Highlight")')
        self.w(f'\th.Name = "{L["name"]}"')
        self.w("\th.Enabled = false")
        rb = self.set_props("h", "Highlight", props)
        ad = str(mb.get("Adornee") or "")
        target = next((p for p in self.parts if p and p in ad), None)
        self.w(f'\th.Adornee = {"P[" + json.dumps(target) + "]" if target else "fx"}')
        rb["Adornee"] = target or self.name
        a = self.default_attrs(L)
        tws = mb.get("tweens") or []
        a["FxTweenCount"] = len(tws)
        for i, tw in enumerate(tws, 1):
            a.update({f"FxTween{i}Prop": tw["prop"], f"FxTween{i}To": tw["to"], f"FxTween{i}Time": tw.get("time", 0),
                      f"FxTween{i}Delay": tw.get("delay", 0), f"FxTween{i}Easing": tw.get("easing", "Linear")})
        rba = self.set_attrs("h", a)
        self.w("\th.Parent = fx")
        self.w("end")
        self.record(self.path_of(L["name"]), "Highlight", rb, rba)

    def build_ui(self, L):
        cls = L["class"]
        par = L.get("parent")
        self.w("do")
        self.w(f'\tlocal g = Instance.new("{cls}")')
        self.w(f'\tg.Name = "{L["name"]}"')
        props = dict(L.get("props") or {})
        props.setdefault("BackgroundTransparency", 1)
        props.setdefault("AnchorPoint", {"x": 0.5, "y": 0.5})
        props.setdefault("Position", {"scale": [0.5, 0.5], "offset": [0, 0]})
        props.setdefault("Size", {"scale": [0, 0], "offset": [UNIT_PX, UNIT_PX]})
        rb = self.set_props("g", cls, props)
        if cls == "ImageLabel":
            tid = self.tex_id(L)
            self.w(f'\tg.Image = "{tid}"')
            rb["Image"] = tid
        self.w('\tlocal sc = Instance.new("UIScale")')
        self.w('\tsc.Name = "FxScale"')
        self.w("\tsc.Parent = g")
        u = L.get("ui") or {}
        grad = u.get("gradient")
        if isinstance(grad, dict):
            self.w('\tlocal gr = Instance.new("UIGradient")')
            self.set_props("gr", "UIGradient", {k: v for k, v in grad.items() if API.has("UIGradient", k)})
            self.w("\tgr.Parent = g")
        a = self.default_attrs(L)
        a.update({"FxUiLifetime": u.get("lifetime_s"), "FxUiDelay": u.get("delay_s", 0.0),
                  "FxUiSpin": u.get("spin_dps", 0.0), "FxUiHold": bool(u.get("hold", False))})
        if u.get("startRotation"):
            a["FxUiRotMin"], a["FxUiRotMax"] = u["startRotation"]
        if u.get("pulse_hz"):
            a["FxUiPulseHz"] = u["pulse_hz"]
        rba = self.set_attrs("g", {k: v for k, v in a.items() if v is not None})
        for key, attr in (("sizeKeysH", "FxUiSize"), ("transparencyKeys", "FxUiTransparency")):
            ks = u.get(key)
            if ks:
                self.w(f'\tg:SetAttribute("{attr}", {nseq([[k[0], k[1], 0] for k in ks])})')
                rba[attr] = ks
        pexpr, ppath = self.parent_expr(par)
        self.w(f"\tg.Parent = {pexpr}")
        self.w(f'\tG["{L["name"]}"] = g')
        self.w("end")
        self.ui_paths[L["name"]] = f"{ppath}.{L['name']}"
        self.record(f"{ppath}.{L['name']}", cls, rb, rba)

    def footer(self):
        self.w("")
        self.w(f'local previous = root:FindFirstChild("{self.name}")')
        self.w("if previous ~= nil then")
        self.w("\tprevious:Destroy()")
        self.w("end")
        self.w("fx.Parent = root")
        self.w(f'print("[recipe2luau] built {self.root}.{self.name}: {len(self.readback)} instances")')

    def text(self):
        return "\n".join(self.lines) + "\n"


def build(doc, manifest, src_rel="recipe.json", root="VFX"):
    """(luau text, readback list). Raises Refused with every reason."""
    why = refusals(doc, manifest)
    if why:
        raise Refused("\n".join(why))
    sha = hashlib.sha1(json.dumps(doc, sort_keys=True).encode("utf-8")).hexdigest()
    g = Gen(doc, manifest, root)
    g.header(src_rel, sha)
    g.build_parts()
    if not g.is_ui:
        g.build_attachments()
    g.build_layers()
    g.footer()
    return g.text(), g.readback


# ---------------------------------------------------------------------------------------------
# Luau check
# ---------------------------------------------------------------------------------------------
def find_defs():
    env = os.environ.get("LUAU_ROBLOX_DEFS")
    if env and Path(env).exists():
        return env
    appdata = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
    for cand in (Path(appdata) / "Code" / "User" / "globalStorage" / "johnnymorganz.luau-lsp" / "globalTypes.PluginSecurity.d.luau",
                 Path.home() / ".config" / "Code" / "User" / "globalStorage" / "johnnymorganz.luau-lsp" / "globalTypes.PluginSecurity.d.luau"):
        if cand.exists():
            return str(cand)
    return None


def find_checker():
    """(argv prefix, name) of the first Luau checker found, or (None, reason)."""
    env = os.environ.get("LUAU_LSP")
    cands = [env] if env else []
    for exe in ("luau-lsp", "luau-analyze", "luau-compile"):
        p = shutil.which(exe)
        if p:
            cands.append(p)
    cands += sorted(glob.glob(str(Path.home() / ".vscode" / "extensions" / "johnnymorganz.luau-lsp-*" / "bin" / "server*")))
    for c in cands:
        if not c or not Path(c).exists():
            continue
        base = Path(c).name.lower()
        if "luau-analyze" in base:
            return [c], "luau-analyze"
        if "luau-compile" in base:
            return [c], "luau-compile"
        defs = find_defs()
        if defs is None:
            return None, "luau-lsp found but no Roblox definitions file (set LUAU_ROBLOX_DEFS)"
        return [c, "analyze", "--platform", "roblox", "--definitions", f"@roblox={defs}"], "luau-lsp analyze (Roblox definitions)"
    return None, "no Luau checker found (luau-lsp, luau-analyze or luau-compile)"


ERR_RE = re.compile(r"\((\d+),(\d+)\): (\w*Error|SyntaxError|TypeError)\b[: ]?(.*)")


def luau_check(path):
    """{"checker", "ran", "ok", "errors": [...], "warnings": [...]} for one Luau file."""
    argv, name = find_checker()
    if argv is None:
        return {"checker": name, "ran": False, "ok": None, "errors": [], "warnings": []}
    try:
        r = subprocess.run(argv + [str(path)], capture_output=True, text=True, timeout=180)
    except (OSError, subprocess.TimeoutExpired) as e:
        return {"checker": name, "ran": False, "ok": None, "errors": [str(e)], "warnings": []}
    out = (r.stdout or "") + (r.stderr or "")
    errors, warnings = [], []
    for line in out.splitlines():
        if line.startswith("[INFO]"):
            continue
        m = ERR_RE.search(line)
        if m:
            errors.append(line.strip())
        elif re.search(r"\(\d+,\d+\): \w+:", line):
            warnings.append(line.strip())
        elif "error" in line.lower() and name != "luau-lsp analyze (Roblox definitions)":
            errors.append(line.strip())
    return {"checker": name, "ran": True, "ok": not errors, "errors": errors, "warnings": warnings}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("recipe")
    ap.add_argument("--manifest", help="texture/mesh role -> uploaded id (gaxia.vfx.manifest/1)")
    ap.add_argument("--out", help="the Luau file (default: <recipe>.build.luau beside the recipe)")
    ap.add_argument("--root", default="VFX", help="the ReplicatedStorage folder (default VFX)")
    ap.add_argument("--check", action="store_true", help="run the Luau checker on the output")
    a = ap.parse_args(argv)
    try:
        doc = F.load_json(a.recipe)
        manifest = F.load_json(a.manifest) if a.manifest else {}
    except (OSError, json.JSONDecodeError) as e:
        print(f"input error: {e}")
        return 2
    out = Path(a.out) if a.out else Path(a.recipe).with_suffix(".build.luau")
    try:
        text, rb = build(doc, manifest, Path(a.recipe).name, a.root)
    except Refused as e:
        print(f"REFUSED {a.recipe}: nothing written")
        for line in str(e).splitlines():
            print(f"  - {line}")
        return 3
    if manifest.get("test"):
        print("warning: the manifest is a test manifest (placeholder ids): never paste this build into a place")
    out.write_text(text, encoding="utf-8", newline="\n")
    rbp = out.with_name(out.stem + ".readback.json")
    F.dump_json({"effect": doc["meta"]["name"], "root": a.root, "recipe": str(a.recipe), "instances": rb}, rbp)
    print(f"wrote {out} ({len(rb)} instances) and {rbp}")
    if a.check:
        res = luau_check(out)
        if not res["ran"]:
            print(f"luau check: not run: {res['checker']}")
            return 0
        print(f"luau check ({res['checker']}): {'PASS' if res['ok'] else 'FAIL'}; {len(res['errors'])} errors, "
              f"{len(res['warnings'])} warnings")
        for e in res["errors"][:20]:
            print(f"  {e}")
        return 0 if res["ok"] else 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
