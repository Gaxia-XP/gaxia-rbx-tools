#!/usr/bin/env python3
"""fxlint.py - lints one gaxia.vfx.recipe/2 effect against the props study's rules.

  python fxlint.py RECIPE.json [--type T] [--tier X] [--camera C] [--metrics M.json [M2.json ...]] [--write] [--json]

Rows: `GATE | VALUE | LIMIT | STATUS | RULE [tag]` with STATUS PASS, NEAR, FAIL, WAIVED (a FAIL with a
matching `waivers` entry: {rule, why}) or N/A. Every threshold names its rule and evidence tag (fxcommon.RULES).
The report ends with the derived blocks (drawn widths at 1x and 2x, reach and t90 under both Drag readings,
camera-to-plane angles, OneShot fps, host / drawn ratios, the Z ladder, EmitCount totals) and the unknowns
derived from the settings.

Checks: the schema gates S0, G1-G12 (fxschema.py, a port of props/_tools/audit_recipes.py); G13 kit texture
layouts (ours, the next schema-gate number: a layer plays its kit texture at the texture's own FlipbookLayout and a
mode the sheet allows, fxcommon.KIT_SHEETS from PLAYBOOK 2.15: a 4x4 sheet as Grid4x4, a single image as None, a
variant sheet such as kit.candy_bits as that 2x2 sheet played static, or the role points at a single-image kit
variant such as kit.candy_bits.wrapped; a Decal or UI image only takes a single image); U0.1 derived block
and keep-outs at 2x; U0.2 no silent defaults; U1.1-U1.4; U2.3, U2.4, U2.6-U2.8; U3.1, U3.3-U3.6; U4.1, U4.2,
U4.4-U4.6; U5.1, U5.2, U5.4, U5.5; U6.1, U6.6; U7.1, U7.2; U7.3 Candy twins (peak opacity 0.5-0.8, ink, the hue's
darkest shade or grape; PLAYBOOK L3 as the lead settled it over PROPS U7.3, fxcommon.TWIN_WHY); U8.2, U8.2b; U9.2;
U10.1, U10.3-U10.5; U11; U12.1-U12.3;
the g2r1 rules: U2.5 size envelope, U2.6b directional sheets, U3.4c gathers arrive from all round, U9.4 moving
anchors, U9.5 slots, TM1 pin, TM2 frame-0 share, TM3 glint tail, TM4 anticipation, TM5 loops out of step, C1 opaque
hero and growing ring, C2 twinkle, CO1 one colour per piece, L4 around a solid, X5 the scene's free band, X1
default-look effects of the scene, R4 preload (a scene is what stands at a named anchor, fxcommon.SCENES; scene rules
run on every recipe placed there except the starter cards under templates/);
X4 viewers; T.TIER; V1 (the rejected v1 pack, by path, pixel hash, recipe and props); TRAIL; BEAM; UI; the
section 3 patterns that are not covered by a U-rule (#1, #16, #17); UNK; and the restraint gates of
roblox-vfx-art/scripts/vfxcheck.py, run on the fxconvert.py proxy (never duplicated here).

A pro layer tagged [M] copies the library: a template rule it misses is NEAR, not FAIL (U0.2: "a pro layer that
copies the library passes by construction"); the gates, V1, UNK and the Candy rules still apply. On a pro card
whose drawn layers are all [M] copies, a card-level restraint FAIL (vfxcheck R3/R6/R7/R13/R15/R16) is NEAR too:
those caps are the Candy style's, and the card is the library's own composition.

Elements: a twin (`twinOf`) or a part (`partOf`: the other half of a split ring, the second bar of a cross, a
corner copy of a trail, a timed phase of one rim, an echo pulse) draws with its base layer. The proxy gives it the
base's group and rank (R3 weighs them as one element), U1.1 treats it as declared, and U12.2 counts one layer.

the g2r2 rules: K6 the tier floor (hero width, particles, a step up per tier, ink at the sim's peak), L4b a hero
behind a solid shows past it and small sprites keep clear of its sweep, C5 eroding and colour-baked sheets, TM3 stepped
slots (EmitDelayStep) and "the tail follows the hero", TM4 hero sweeps overlap and a static gather reaches past the
solid, TM5b loop piles, C2 for UI glints, one ZIndex per ray sheet, X5 the anchor's tiers, and the SIM rows;

--tier lints one tier; without it every tier in meta.tiers is linted (a tier-less Candy effect takes the
lowest tier's caps: T.TIER). --camera names a camera from fxcommon.CAMERAS. --metrics takes the sim's own files
(vfxpreview.py sim3d writes NAME_metrics.json; pass one per tier, camera and viewer): each prints SIM rows for the
timing band (TM1, or TM4 for a build-up), visible time, extent, coverage, white (U12.3), live particles, the K6 ink
floor, loop steadiness (TM5) and the keep-out gaps. The old {tier: {near_white_max: share}} file is still read;
verify.metrics is used otherwise. --write stores the derived block, budget.computed and the missing auto-derived unknowns in the file.
Exit 0 clean, 1 on any FAIL without a waiver, 2 on a usage or input error.
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import math
import re
import sys
import tempfile
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import fxcommon as F  # noqa: E402
import fxconvert  # noqa: E402
import fxschema  # noqa: E402

V1_PATH = HERE / "v1_rejected.json"
PE_LIKE = ("ParticleEmitter", "Beam", "Trail")
UI = ("ImageLabel", "Frame", "CanvasGroup")
MESHY = ("MeshPart", "Part + SpecialMesh", "Part + Decal", "Highlight")
# rules a pro [M] library copy only NEARs (the library value is the evidence)
SOFT_FOR_PRO = {"U1.1", "U1.2", "U1.3", "U1.4", "U2.3", "U2.4", "U2.6", "U2.7", "U2.8", "U3.1", "U3.3", "U3.5",
                "U3.6", "U4.1", "U4.2", "U4.4", "U4.6", "U5.1", "U5.2", "U5.4", "U6.1", "U7.1", "U7.2", "U9.2", "U10.3",
                "U10.4", "U10.5", "U11", "BEAM", "TRAIL", "U0.2", "S3",
                "U2.5", "U2.6b", "U3.4c", "U9.5", "TM2", "TM3", "TM5", "C1", "C2", "CO1", "L4", "TM1",
                "L4b", "C5", "TM5b"}
# g2r1 rules that are the Candy style's or the Candy scenes': a pro card only NEARs them
CANDY_ONLY = {"U2.5", "U2.6b", "U3.4c", "U9.4", "U9.5", "TM1", "TM2", "TM3", "TM4", "TM5", "C1", "C2", "CO1", "L4",
              "X5", "X1", "R4", "K6", "L4b", "C5", "TM5b"}
PIECES = ("bits", "streak")           # U2.5: roles that exist as many pieces
POP_SHEETS = ("kit.frosting_ring", "kit.sugar_puff", "kit.ribbon_swoosh", "kit.needle_twinkle")   # frame 0 is a seed
SOFT_HERO = ("glow", "rays", "wind", "fire")    # C1: soft heroes fade by design (L5)
DEFAULT_LOOK = re.compile(r"SparkleShell|DiceBurst", re.I)
V1_CORE = ["Rate", "Lifetime", "Speed", "EmissionDirection", "Size", "Transparency", "Color", "LightEmission",
           "LightInfluence", "Rotation", "RotSpeed", "Orientation"]
PE_DEFAULTS = {"Orientation": "FacingCamera", "EmissionDirection": "Top", "Color": "#FFFFFF", "LightEmission": 0,
               "LightInfluence": 1, "Rotation": [0, 0], "RotSpeed": [0, 0], "Speed": [5, 5], "Lifetime": [5, 10],
               "Rate": 20, "ZOffset": 0, "Drag": 0}
SEVEN = {  # U0.2 the seven decisions of a ParticleEmitter
    "1 birth": ["Shape"], "2 launch": ["EmissionDirection", "Speed", "SpreadAngle"],
    "3 motion": ["Drag", "Acceleration", "LockedToPart", "TimeScale"],
    "4 facing": ["Orientation", "Rotation", "RotSpeed", "Squash"],
    "5 life": ["Lifetime", "Size", "Transparency", "Color"],
    "6 blend": ["LightEmission", "LightInfluence", "Brightness", "ZOffset"],
}
ACTION_SETS = re.compile(r"(WorldCFrame|\.CFrame|re-?aim|lookAt|WorldPosition|\b(Lifetime|Speed|Size|Rate|"
                         r"EmissionDirection|SpreadAngle|Acceleration)\s*=)", re.I)
CONVERGE = re.compile(r"converg|gather|inward|into the (dice|centre|center)|suck", re.I)
EMIT_RE = re.compile(r"\bEmit\((\d+)\)")
ENABLED_OFF = re.compile(r"Enabled\s*=\s*false")
ENABLED_ON = re.compile(r"Enabled\s*=\s*true")


def r3(x):
    return round(float(x), 3)


def fmt(x):
    if isinstance(x, float):
        return f"{x:.3g}" if abs(x) < 1000 else f"{x:.0f}"
    return str(x)


def pixel_sha1(path):
    try:
        from PIL import Image
        with Image.open(path) as im:
            return hashlib.sha1(im.convert("RGBA").tobytes()).hexdigest()
    except Exception:
        return None


def seq_equalish(a, b):
    """V1 prop match: equal values, or sequences with the same key count and the same min and max."""
    if F.num(a) and F.num(b):
        return abs(float(a) - float(b)) < 1e-6
    if isinstance(a, str) or isinstance(b, str):
        ca = F.colour_keys(a) if isinstance(a, (str, list)) else a
        cb = F.colour_keys(b) if isinstance(b, (str, list)) else b
        if isinstance(a, str) and isinstance(b, str):
            return a.upper() == b.upper()
        try:
            return {c[1].upper() for c in ca} == {c[1].upper() for c in cb}
        except Exception:
            return a == b
    if isinstance(a, list) and isinstance(b, list):
        if len(a) == 2 and all(F.num(x) for x in a) and len(b) == 2 and all(F.num(x) for x in b):
            return abs(a[0] - b[0]) < 1e-6 and abs(a[1] - b[1]) < 1e-6
        if a and isinstance(a[0], list) and b and isinstance(b[0], list):
            if isinstance(a[0][1], str) or isinstance(b[0][1], str):
                return {str(k[1]).upper() for k in a} == {str(k[1]).upper() for k in b}
            ka, kb = F.seq_keys(a), F.seq_keys(b)
            return len(ka) == len(kb) and abs(max(k[1] for k in ka) - max(k[1] for k in kb)) < 1e-6 and \
                abs(min(k[1] for k in ka) - min(k[1] for k in kb)) < 1e-6
    return a == b


def refresh_v1():
    """Rebuilds v1_rejected.json from the v1 Candy pack: pixel sha1 of every rejected texture and the core props
    of every v1 recipe layer (so the lint can match by pixels and props, not by name)."""
    out = {"note": "the rejected v1 Candy pack (PLAYBOOK 5 #26): texture pixel hashes and recipe layers",
           "textures": {}, "recipes": {}}
    for name in F.V1_TEXTURES:
        p = F.CANDY_VFX / name
        if p.exists():
            out["textures"][name] = pixel_sha1(p)
    for rp in sorted((F.CANDY_VFX / "recipes").glob("*.json")):
        try:
            rc = F.load_json(rp)
        except Exception:
            continue
        out["recipes"][rp.stem] = [{"name": L.get("name"), **{k: L[k] for k in V1_CORE if k in L}}
                                   for L in rc.get("layers") or [] if L.get("type", "particles") == "particles"]
    F.dump_json(out, V1_PATH)
    return out


def load_v1():
    try:
        return F.load_json(V1_PATH)
    except Exception:
        return {"textures": {}, "recipes": {}}


# ---------------------------------------------------------------------------------------------
class Linter:
    def __init__(self, doc, path=None, rtype=None, tier=None, camera=None, metrics=None, card=None):
        self.doc = doc
        self.path = Path(path) if path else None
        self.meta = doc.get("meta") or {}
        self.style = self.meta.get("style")
        self.type = rtype or self.meta.get("type") or ""
        self.camera_name = camera or (doc.get("camera") or {}).get("name")
        self.cam = F.camera_world(doc, camera) if camera else F.camera_world(doc)
        # --metrics: one object or a list. A sim file (vfxpreview.py sim3d NAME_metrics.json: it has `curve` and
        # `settings`) feeds the SIM rows; the old {tier: {near_white_max}} shape still feeds U12.3
        ms = metrics if isinstance(metrics, list) else ([metrics] if metrics else [])
        self.sims = [m for m in ms if isinstance(m, dict) and "curve" in m and "settings" in m]
        old = [m for m in ms if isinstance(m, dict) and m not in self.sims]
        self.metrics = old[0] if old else None
        self.budget_now = None
        self.rows = []
        self.layers = [L for L in doc.get("layers") or [] if isinstance(L, dict)]
        self.by_name = {L.get("name"): L for L in self.layers}
        self.parts = {p.get("name"): p for p in [doc.get("host") or {}] + list(doc.get("parts") or [])}
        self.atts = {a.get("name"): a for a in doc.get("attachments") or []}
        try:
            self.aframes = F.attachment_frames(doc, self.cam)
            self.pframes = F.part_frames(doc, self.cam)
        except Exception:
            self.aframes, self.pframes = {}, {}
        self.is_ui = self.meta.get("kind") == "ui"
        tiers = [t for t in (self.meta.get("tiers") or []) if t != "all"]
        if tier:
            tiers = [tier]
        elif not tiers and self.meta.get("tier"):
            tiers = [self.meta["tier"]]
        self.tierless = not tiers
        if not tiers and self.style == "candy":
            tiers = ["Common"]            # T.TIER: a tier-less effect takes the lowest tier's caps
        self.tiers = tiers
        self.v1 = load_v1()
        self.derived_now = None
        # a starter card (a file under templates/) is not placed yet: the scene rules run on its copy
        self.is_card = card is True
        if card is None and self.path is not None:
            try:
                self.is_card = F.TEMPLATES.resolve() in self.path.resolve().parents
            except OSError:
                self.is_card = False
        anchor = doc.get("anchor") or {}
        self.scene = F.SCENES.get(anchor.get("ref")) if self.style == "candy" and not self.is_card else None
        job = f"{self.meta.get('job', '')} {self.type}"
        self.is_antic = bool(F.ANTICIPATION.search(job)) and self.meta.get("kind") != "hold"

    # -- helpers --------------------------------------------------------------------------
    def canon(self, L):
        return F.canonical_role(L.get("role"), L.get("name"), L.get("roleClass"))

    def lib_copy(self, L):
        return self.style == "pro" and str(L.get("tag", "")).startswith("[M")

    def lib_card(self):
        """A pro card whose drawn layers are all library copies ([M] tags)."""
        drawn = [L for L in self.layers if L.get("class") not in ("Lights",)]
        return self.style == "pro" and bool(drawn) and all(self.lib_copy(L) for L in drawn)

    def props(self, L):
        return L.get("props") or {}

    def attrs(self, L):
        return L.get("attributes") or {}

    def is_burst(self, L):
        a = self.attrs(L)
        mode = (L.get("fire") or {}).get("mode")
        return mode in ("burst", "spurt") or bool(a.get("EmitCount")) or bool(a.get("EmitDuration"))

    def is_loop(self, L):
        mode = (L.get("fire") or {}).get("mode")
        rate = self.props(L).get("Rate")
        return not self.is_burst(L) and (mode == "loop" or (F.num(rate) and rate > 0))

    def family(self, L):
        if self.meta.get("kind") in ("loop", "ambient", "hold") or self.is_loop(L):
            return "loop"
        return "burst"

    def peak(self, L):
        return F.seq_peak(self.props(L).get("Size"), 1.0)

    def life(self, L):
        lt = self.props(L).get("Lifetime")
        if F.num(lt):
            return (float(lt), float(lt))
        return F.rng(lt, (5.0, 10.0))

    def instances(self, L):
        return F.instance_count(L)

    def reasons(self, L):
        return L.get("reasons") or {}

    def has_reason(self, L, prop):
        if prop in self.reasons(L):
            return True
        ch = L.get("choice")
        text = json.dumps(ch) if ch else ""
        return bool(text) and prop.lower() in text.lower()

    def waiver_for(self, rule, sub, L):
        pool = list((L or {}).get("waivers") or []) + [w for w in self.doc.get("waivers") or []
                                                       if not w.get("layers") or (L and L.get("name") in w["layers"])]
        keys = {rule, f"{rule}-{sub}" if sub else rule, f"RESTRAINT {rule}"}
        for w in pool:
            r = str(w.get("rule", ""))
            if r in keys or r.split(" ")[0] in keys or (sub is None and r.startswith(rule + "-")):
                return w
        return None

    def add(self, gate, value, limit, status, rule, layer=None, note="", sub=None, tier=None):
        L = layer if isinstance(layer, dict) else self.by_name.get(layer) if layer else None
        where = (L or {}).get("name") or (layer if isinstance(layer, str) else "")
        if status == "FAIL" and rule in CANDY_ONLY and self.style != "candy":
            status = "NEAR"
            note = (note + "; " if note else "") + "a Candy rule: a pro card only notes it"
        elif status == "FAIL" and L is not None and self.lib_copy(L) and rule in SOFT_FOR_PRO:
            status = "NEAR"
            note = (note + "; " if note else "") + "library copy [M]: the library value is the evidence (U0.2)"
        elif status == "FAIL" and L is None and gate.startswith("RESTRAINT") and self.lib_card():
            status = "NEAR"
            note = (note + "; " if note else "") + ("library copy [M]: the restraint caps are the Candy style's; a pro "
                                                    "card is the library's own composition (U0.2)")
        if status == "FAIL":
            w = self.waiver_for(rule, sub, L)
            if w:
                status = "WAIVED"
                note = (note + "; " if note else "") + f"waiver {w.get('rule')}: {w.get('why')}"
        self.rows.append({"gate": gate + (f"@{tier}" if tier else ""), "value": value, "limit": limit,
                          "status": status, "rule": rule, "tag": F.RULES.get(rule, ("", "", ""))[1],
                          "where": where, "note": note})

    def origin(self, L):
        for p in F.layer_parents(L):
            if p in self.aframes:
                return self.aframes[p]
            if p in self.pframes:
                return self.pframes[p]
        return None

    def world(self, p):
        return F.to_world(self.doc, p)

    # -- derived (S1.1 item 9) ------------------------------------------------------------
    def plane(self, L):
        """(origin, normal) in the anchor frame of a flat layer, or (None, reason)."""
        cls, p = L.get("class"), self.props(L)
        if cls == "ParticleEmitter":
            if p.get("Orientation") != "VelocityPerpendicular":
                return None, "faces the camera"
            sa = p.get("SpreadAngle") or {}
            if isinstance(sa, dict) and max(abs(sa.get("x", 0)), abs(sa.get("y", 0))) >= 180:
                return None, "random planes (SpreadAngle >= 180)"
            o = self.origin(L)
            if not o:
                return None, "no origin"
            n = F.m_vec(o[1], F.NORMAL_VEC.get(p.get("EmissionDirection", "Top"), [0, 1, 0]))
            return (o[0], n), ""
        if cls == "Trail":
            if p.get("FaceCamera"):
                return None, "FaceCamera"
            a0 = self.atts.get(L.get("a0")) or {}
            part = self.parts.get(a0.get("parent")) or {}
            mo = (part.get("motion") or {}).get("axis")
            if not mo:
                return None, "trail plane unknown: set the host's motion.axis (the orbit normal)"
            P, R = self.pframes.get(part.get("name"), ([0, 0, 0], F.IDENTITY))
            return (P, F.m_vec(R, mo)), ""
        if cls == "Beam":
            if p.get("FaceCamera"):
                return None, "FaceCamera"
            c0, c1 = p.get("CurveSize0", 0) or 0, p.get("CurveSize1", 0) or 0
            if not (c0 or c1):
                return None, "straight beam"
            f0, f1 = self.aframes.get(L.get("a0")), self.aframes.get(L.get("a1"))
            if not (f0 and f1):
                return None, "no ends"
            ax = [f0[1][0][0], f0[1][1][0], f0[1][2][0]]
            n = F.v_cross(F.v_sub(f1[0], f0[0]), ax)
            if F.v_len(n) < 1e-9:
                return None, "degenerate"
            return (F.v_scale(F.v_add(f0[0], f1[0]), 0.5), n), ""
        return None, "not flat"

    def plane_angle(self, L):
        pl, why = self.plane(L)
        if pl is None:
            return None, why
        if not self.cam:
            return None, "no camera"
        o, n = pl
        _, arot = F.anchor_world(self.doc)
        view = F.v_sub(self.world(o), self.cam[0])
        return F.angle_to_plane_deg(view, F.m_vec(arot, n)), ""

    def oneshot_fps(self, L):
        p = self.props(L)
        if p.get("FlipbookMode") != "OneShot" or p.get("FlipbookLayout") in (None, "None"):
            return None
        g = {"Grid2x1": 2, "Grid2x2": 4, "Grid4x4": 16, "Grid8x8": 64}.get(p.get("FlipbookLayout"), 16)
        frames = (L.get("texture") or {}).get("frames") or g
        ts = float(p.get("TimeScale", 1) or 1)
        lo, hi = self.life(L)
        return (frames * ts / hi, frames * ts / lo if lo > 0 else float("inf"))

    def host_ratio(self, L):
        for par in F.layer_parents(L):
            if par in self.parts:
                part = self.parts[par]
                size = part.get("size")
                if not size:
                    return None
                return max(size) / max(2 * self.peak(L), 1e-9), part
        return None

    def compute_derived(self):
        d = {"note": "written by fxlint.py (S1.1 item 9); do not edit", "drawn": {}, "movers": {}, "planes": {},
             "fps": {}, "hostRatio": {}, "zLadder": [], "emitTotals": {}}
        for L in self.layers:
            cls, name, p = L.get("class"), L.get("name"), self.props(L)
            if cls == "ParticleEmitter":
                s = self.peak(L)
                d["drawn"][name] = {"sizePeak": r3(s), "studs1x": r3(s), "studs2x": r3(2 * s), "H1x": r3(s / F.H),
                                    "H2x": r3(2 * s / F.H)}
                vmax = F.rng(p.get("Speed"), (5, 5))[1]
                if vmax > 0.1 and p.get("Orientation") != "VelocityPerpendicular":
                    dn = F.drag_numbers(vmax, float(p.get("Drag") or 0))
                    lo, hi = self.life(L)
                    if dn:
                        d["movers"][name] = {k: r3(v) for k, v in dn.items()}
                    else:
                        d["movers"][name] = {"drag": r3(float(p.get("Drag") or 0)), "travel_noDrag": r3(vmax * hi)}
                    d["movers"][name]["lifetimeMax"] = r3(hi)
                fps = self.oneshot_fps(L)
                if fps:
                    d["fps"][name] = [r3(fps[0]), r3(min(fps[1], 9999))]
                hr = self.host_ratio(L)
                if hr:
                    d["hostRatio"][name] = r3(hr[0])
                d["zLadder"].append([r3(float(p.get("ZOffset", 0) or 0)), name, self.canon(L)])
                ec = self.attrs(L).get("EmitCount")
                if F.num(ec):
                    n = self.instances(L)
                    d["emitTotals"][name] = {"perCopy": ec, "instances": n, "total": ec * n}
            elif cls == "Beam":
                w = max(float(p.get("Width0") or 0), float(p.get("Width1") or 0))
                d["drawn"][name] = {"width": r3(w), "H": r3(w / F.H)}
            elif cls == "Trail":
                f0, f1 = self.aframes.get(L.get("a0")), self.aframes.get(L.get("a1"))
                if f0 and f1:
                    w = F.v_len(F.v_sub(f0[0], f1[0])) * F.seq_peak(p.get("WidthScale"), 1.0)
                    d["drawn"][name] = {"width": r3(w), "H": r3(w / F.H)}
            elif cls in ("MeshPart", "Part + SpecialMesh", "Part + Decal"):
                mb = L.get("mesh") or {}
                sz = mb.get("size1") or p.get("Size")
                if isinstance(sz, list):
                    d["drawn"][name] = {"size": [r3(x) for x in sz], "H": r3(max(sz) / F.H)}
            ang, why = self.plane_angle(L)
            if ang is not None:
                d["planes"][name] = {"deg": r3(ang), "camera": self.camera_name}
        d["zLadder"].sort(key=lambda z: (-z[0], z[1]))
        self.derived_now = d
        return d

    def compute_budget(self):
        rows = {}
        for T in self.tiers or [None]:
            view = F.tier_view(self.doc, T) if T else self.doc
            lay = [L for L in view.get("layers") or [] if L.get("class") not in ("Lights", "Highlight")]
            burst = sum(float((L.get("attributes") or {}).get("EmitCount") or 0) * F.instance_count(L)
                        for L in lay if L.get("class") == "ParticleEmitter" and
                        (L.get("fire") or {}).get("mode") != "loop")
            loop = sum(F.layer_live(L) for L in lay if L.get("class") == "ParticleEmitter" and
                       ((L.get("fire") or {}).get("mode") == "loop" or not (L.get("attributes") or {}).get("EmitCount")))
            cap, lmax, which = self.cap_for(T)
            # a twin or a part draws with its base: one element
            names = {L.get("twinOf") or L.get("partOf") or L["name"] for L in lay}
            rows[T or "all"] = {"layers": len(names), "burstParticles": r3(burst), "liveLoop": r3(loop), "cap": cap,
                                "layerMax": lmax, "which": which,
                                "pass": burst + loop <= cap + 1e-9 and (lmax is None or len(names) <= lmax)}
        return rows

    def cap_for(self, T):
        kind = self.meta.get("kind")
        if self.meta.get("budgetCap"):
            return float(self.meta["budgetCap"]), None, "meta.budgetCap"
        if kind in ("loop", "ambient", "hold"):
            t = self.type
            if t == "body.pet_aura":
                return F.STANDING_CAPS["pet aura"], None, "pet aura (U12.2 standing cap)"
            if t in ("body.anchor_aura", "body.limb_aura"):
                return F.STANDING_CAPS["roller aura"], None, "roller aura (U12.2 standing cap)"
            if t in ("ground.T7",) or "altar" in str(self.meta.get("use", "")).lower():
                return F.STANDING_CAPS["altar idle"], None, "altar idle (U12.2 standing cap)"
            return F.STANDING_CAPS["any effect"], None, "any effect (U12.2 standing cap)"
        if T in F.BUDGET:
            b = F.BUDGET[T]
            return b[2], b[1], f"{T} moment (U12.2)"
        return F.STANDING_CAPS["any effect"], None, "any effect"

    def needed_unknowns(self):
        need = {}

        def put(i, L):
            need.setdefault(i, []).append(L["name"])
        solids = self.solids()
        for L in self.layers:
            cls, p = L.get("class"), self.props(L)
            if cls == "ParticleEmitter":
                vmax = F.rng(p.get("Speed"), (5, 5))[1]
                if F.num(p.get("Drag")) and p["Drag"] != 0:
                    put("E1", L)
                if p.get("Orientation") == "VelocityParallel":
                    put("E2", L)
                if p.get("Shape") in ("Disc", "Sphere") and any(x in self.atts for x in F.layer_parents(L)):
                    put("E3", L)
                if p.get("FlipbookMode") == "OneShot" and p.get("FlipbookLayout") not in (None, "None"):
                    put("E9", L)
                o = self.origin(L)
                if o and any(self.inside(o[0], s) for s in solids):
                    put("E11", L)
                for par in F.layer_parents(L):
                    a = self.atts.get(par)
                    if a and (vmax > 0.1 or p.get("Orientation") == "VelocityPerpendicular"):
                        ax = a.get("axis") or {}
                        if ax.get("Axis", [1, 0, 0]) != [1, 0, 0] or ax.get("SecondaryAxis", [0, 1, 0]) != [0, 1, 0]:
                            put("E13", L)
                            break
                if F.rng(p.get("Speed"), (0, 0))[0] < 0 and any(x in self.parts for x in F.layer_parents(L)):
                    put("E16", L)
                sa = p.get("SpreadAngle")
                if isinstance(sa, dict) and max(abs(sa.get("x", 0)), abs(sa.get("y", 0))) >= 180:
                    put("E18", L)
            if cls == "Beam" and ((p.get("CurveSize0") or 0) or (p.get("CurveSize1") or 0)):
                put("E19", L)
            if cls in ("Beam", "Trail"):
                put("Q2", L)
        if self.style == "candy" and not self.is_card:
            focal = self.by_name.get(self.meta.get("focal"))
            if focal is not None and focal.get("class") == "ParticleEmitter":
                put("S7.2", focal)                 # every clearance and the hero's size rest on the 2 x reading
            for L in self.layers:
                if L.get("class") != "ParticleEmitter":
                    continue
                p = self.props(L)
                spec = F.KIT_SHEETS.get((L.get("texture") or {}).get("role")) or {}
                if spec.get("variant") and p.get("FlipbookMode", "Loop") == "Loop":
                    put("S7.4", L)
                if self.is_loop(L) and (L is focal or L.get("rank") == "hero"):
                    put("E10", L)
                if len([x for x in F.layer_parents(L) if x in self.atts]) >= 2 and self.peak(L) >= 0.75 - 1e-9:
                    put("DRAW", L)
        return need

    # -- solids and keep-outs -------------------------------------------------------------
    def solids(self):
        """The recipe's solids plus the scene's own (fxcommon.SCENES), each with `radius` (its silhouette) and
        `limit` (U5.5: the Z a layer born inside needs: reach + 0.5; the altar dice 4.3 for any camera)."""
        out = []
        listed = list(self.doc.get("solids") or [])
        sc = (self.scene or {}).get("solid")
        if sc and not any(s.get("kind") == sc.get("kind") for s in listed):
            listed.append(dict(sc, auto=True))
        for s in listed:
            s = dict(s)
            if sc and s.get("kind") == sc.get("kind"):
                for k in ("screenHalf", "sweep", "face"):       # L4b, TM4: how the scene's solid shows on screen
                    if k in sc:
                        s.setdefault(k, sc[k])
            if s.get("reach") is None and s.get("kind") == "altar_dice" and self.cam:
                s["reach"] = F.dice_reach(self.cam[0], self.world(s.get("center") or [0, 0, 0]))
            if s.get("reach") is None and s.get("kind") == "altar_dice":
                s["reach"] = 3.69
            s.setdefault("radius", s.get("reach") or 2.5)
            reach = float(s.get("reach") or s.get("radius") or 0)
            s["limit"] = max(reach + 0.5, F.DICE_REACH_ANY) if s.get("kind") == "altar_dice" else reach + 0.5
            out.append(s)
        return out

    # -- g2r1 helpers ---------------------------------------------------------------------
    def view_axis(self):
        """Unit vector from the anchor toward the camera, in the anchor frame ((0, 0, 1) without a camera)."""
        if not self.cam:
            return [0.0, 0.0, 1.0]
        apos, arot = F.anchor_world(self.doc)
        d = F.v_sub(self.cam[0], apos)
        At = [[arot[j][i] for j in range(3)] for i in range(3)]
        u = F.v_norm(F.m_vec(At, d))
        return u if F.v_len(u) > 1e-9 else [0.0, 0.0, 1.0]

    def parent_frames(self, L):
        """[(name, pos, R, part or None)] of every parent of a layer, in the anchor frame."""
        out = []
        for par in F.layer_parents(L):
            if par in self.aframes:
                out.append((par, self.aframes[par][0], self.aframes[par][1], None))
            elif par in self.pframes:
                out.append((par, self.pframes[par][0], self.pframes[par][1], self.parts.get(par)))
        return out

    def directional(self, L):
        t = L.get("texture") or {}
        if isinstance(t.get("directional"), bool):
            return t["directional"]
        return t.get("role") in F.KIT_DIRECTIONAL

    def hole_at(self, L, tfrac):
        """Inner clear radius / half-width of a layer's sprite at a share of its life (0 = a filled sprite)."""
        t = L.get("texture") or {}
        h = t.get("hole", F.KIT_HOLE.get(t.get("role")))
        if F.num(h):
            return float(h)
        if isinstance(h, list) and h:
            return float(h[min(len(h) - 1, max(0, int(tfrac * len(h))))])
        return 0.0

    def visible_span(self, L):
        """(first, last) share of life a particle shows (Size > 0.1 x peak and opacity > 0.05), or None."""
        p = self.props(L)
        peak = self.peak(L)
        ts = [i / 200.0 for i in range(201)]
        vis = [t for t in ts if (peak <= 0 or F.seq_at(p.get("Size"), t, 1.0) > 0.1 * peak)
               and 1.0 - F.seq_at(p.get("Transparency"), t, 0.0) > 0.05]
        return (vis[0], vis[-1]) if vis else None

    def held_share(self, L):
        """Share of life a particle holds >= 0.8 x its peak Size while it is >= 0.8 x its peak opacity."""
        p = self.props(L)
        peak, pop = self.peak(L), F.peak_opacity(p.get("Transparency"))
        if peak <= 0 or pop <= 0:
            return 0.0
        n = sum(1 for i in range(201) if F.seq_at(p.get("Size"), i / 200.0, 1.0) >= 0.8 * peak
                and 1.0 - F.seq_at(p.get("Transparency"), i / 200.0, 0.0) >= 0.8 * pop)
        return n / 201.0

    def envelope_share(self, L):
        """Envelope / value at the peak key of the Size sequence."""
        ks = F.seq_keys(self.props(L).get("Size"), 1.0)
        pk = max(ks, key=lambda k: k[1])
        return pk[2] / pk[1] if pk[1] > 0 else 0.0

    def dir_reach(self, L, k=2):
        """How far a layer's ink reaches left, right, down and up of the anchor (studs, anchor frame x / y):
        origin + spawn volume + travel inside its emission cone (half-life reading) + rise + half the drawn width.
        A flat card (VelocityPerpendicular) lies in the plane across its emission axis n, so along a screen
        direction e it shows only sqrt(1 - (n.e)^2) of its half width: a ring whose plane is 30 deg to the view is
        half as tall as it is wide (e = the direction with its part along the view taken off)."""
        p = self.props(L)
        t = L.get("texture") or {}
        frac = float(t.get("visibleFrac") or 1.0)
        half = self.peak(L) * k / 2.0 * frac
        ink = t.get("ink") or {}                     # {left, right, down, up}: share of the half-width with ink
        sp = F.rng(p.get("Speed"), (0, 0))
        vmax = max(abs(sp[0]), abs(sp[1]))
        lo, hi = self.life(L)
        drag = float(p.get("Drag") or 0)
        travel = 0.0
        flat = p.get("Orientation") == "VelocityPerpendicular"
        if vmax > 0.1 and not flat:
            travel = min(vmax * hi, 1.4427 * vmax / drag) if drag > 0 else vmax * hi
        acc = (p.get("Acceleration") or [0, 0, 0])[1]
        rise = min(0.5 * abs(acc) * hi * hi, abs(acc) / drag * hi) if drag > 0 else 0.5 * abs(acc) * hi * hi
        sa = p.get("SpreadAngle") or {}
        spread = max(abs(sa.get("x", 0)), abs(sa.get("y", 0))) if isinstance(sa, dict) else 180.0
        out = {"left": -1e9, "right": -1e9, "down": -1e9, "up": -1e9}
        dirs = {"left": [-1, 0, 0], "right": [1, 0, 0], "down": [0, -1, 0], "up": [0, 1, 0]}
        u = self.view_axis()
        screen = {k: F.v_norm(F.v_sub(d, F.v_scale(u, F.v_dot(d, u)))) for k, d in dirs.items()}
        for _, pos, R, part in self.parent_frames(L):
            axis = F.m_vec(R, F.NORMAL_VEC.get(p.get("EmissionDirection", "Top"), [0, 1, 0]))
            if sp[1] < 0 or p.get("ShapeInOut") == "Inward":
                axis = F.v_scale(axis, -1.0)
            size = (part or {}).get("size") or [0, 0, 0]
            vol = F.m_vec([[abs(x) for x in row] for row in R], [s / 2.0 for s in size])
            for name, d in dirs.items():
                th = math.degrees(math.acos(max(-1.0, min(1.0, F.v_dot(F.v_norm(axis), d)))))
                eff = max(0.0, th - spread)
                comp = math.cos(math.radians(eff)) if eff < 90 else 0.0
                i, sgn = (0, d[0]) if d[0] else (1, d[1])
                seen = math.sqrt(max(0.0, 1.0 - F.v_dot(F.v_norm(axis), screen[name]) ** 2)) if flat else 1.0
                r = sgn * pos[i] + abs(vol[i]) + travel * comp + half * seen * float(ink.get(name, 1.0))
                if name == "up" and acc > 0:
                    r += rise
                if name == "down" and acc < 0:
                    r += rise
                out[name] = max(out[name], r)
        return out if out["up"] > -1e8 else None

    def inside(self, p, s):
        return F.v_len(F.v_sub(p, s.get("center") or [0, 0, 0])) <= float(s.get("radius") or 0) + 1e-6

    def layer_extent(self, L, k):
        """Radius (studs) a layer reaches around its origin with the drawn width at k x Size: spawn volume +
        travel (half-life reading) + half the drawn width x the texture's visible fraction."""
        p = self.props(L)
        frac = float((L.get("texture") or {}).get("visibleFrac") or 1.0)
        size = self.peak(L) * k / 2.0 * frac
        vmax = F.rng(p.get("Speed"), (0, 0))[1]
        hi = self.life(L)[1]
        drag = float(p.get("Drag") or 0)
        travel = 0.0
        if vmax > 0.1 and p.get("Orientation") != "VelocityPerpendicular":
            travel = min(vmax * hi, 1.4427 * vmax / drag) if drag > 0 else vmax * hi
        spawn = 0.0
        for par in F.layer_parents(L):
            if par in self.parts and self.parts[par].get("size"):
                spawn = max(spawn, max(self.parts[par]["size"]) / 2.0)
        return spawn + travel + size

    # ---------------------------------------------------------------------------------------------
    # the checks
    # ---------------------------------------------------------------------------------------------
    def check_schema(self):
        fs = fxschema.validate(self.doc)
        for g in fxschema.GATES:
            got = [f for f in fs if f["gate"] == g]
            text = F.RULES.get(g, ("recipe.schema.json",))[0] if g != "S0" else "recipe.schema.json"
            if got:
                note = "; ".join(f"{f['where']}: {f['msg']}" for f in got[:4]) + (f" (+{len(got) - 4})" if len(got) > 4 else "")
                self.add(f"{g} {text[:40]}", f"{len(got)} findings", "0", "FAIL", g, note=note)
            else:
                self.add(f"{g} {text[:40]}", "0 findings", "0", "PASS", g)

    def check_derived(self):
        d = self.derived_now
        have = self.doc.get("derived")
        if not have:
            self.add("U0.1 derived block", "missing", "written (fxlint --write)", "FAIL", "U0.1",
                     note="drawn widths in H at 1x and 2x, reach/t90 under both Drag readings and the plane angles "
                          "are not written in the recipe")
        else:
            stale = [k for k in ("drawn", "movers", "planes", "fps", "hostRatio", "emitTotals")
                     if json.dumps(have.get(k), sort_keys=True) != json.dumps(d.get(k), sort_keys=True)]
            self.add("U0.1 derived block", "stale: " + ",".join(stale) if stale else "current", "current",
                     "FAIL" if stale else "PASS", "U0.1", note="rerun fxlint --write" if stale else "")
        for k in self.doc.get("keepouts") or []:
            names = k.get("layers") or [L["name"] for L in self.layers if L.get("class") == "ParticleEmitter"]
            for nm in names:
                L = self.by_name.get(nm)
                if not L or L.get("class") != "ParticleEmitter":
                    continue
                o = self.origin(L)
                if not o:
                    continue
                vals = {}
                for kk in (1, 2):
                    r = self.layer_extent(L, kk)
                    c = k.get("center") or [0, 0, 0]
                    if k.get("kind") == "box":
                        half = [s / 2.0 for s in k.get("size") or [0, 0, 0]]
                        dvec = [max(abs(o[0][i] - c[i]) - half[i], 0.0) for i in range(3)]
                        dist = F.v_len(dvec)
                        over = r - dist if not k.get("contain") else None
                    else:
                        if k.get("kind") == "disc":
                            dist = math.hypot(o[0][0] - c[0], o[0][2] - c[2])
                        else:
                            dist = F.v_len(F.v_sub(o[0], c))
                        rad = float(k.get("radius") or 0)
                        over = (dist + r - rad) if k.get("contain") else (r - (dist - rad))
                    vals[kk] = over
                ov2, ov1 = vals[2], vals[1]
                bad = ov2 is not None and ov2 > 0
                st, note = "FAIL" if bad else "PASS", k.get("note", "")
                end = self.life_end_ms(L) if bad else None
                if bad and self.sign_cover_ok() and not k.get("contain") and \
                        F.SIGN_KEEPOUT.search(str(k.get("name"))) and end is not None and end <= F.SIGN_BRIEF_MS + 1e-6:
                    st = "NEAR"           # candy.md 3 [Choice] 2026-10-03: a reward burst may cover a sign to 600 ms
                    note = "; ".join(x for x in (f"a sign: the layer is gone by {fmt(end)} ms (<= "
                                                 f"{F.SIGN_BRIEF_MS:g} ms), a brief cover", note) if x)
                self.add(f"U0.1 keepout {k.get('name')}", f"{'overhang' if k.get('contain') else 'intrusion'} "
                         f"{fmt(ov2)} at 2x ({fmt(ov1)} at 1x)", "<= 0 at 2x", st, "U0.1", layer=L, note=note)

    def check_defaults(self):
        for L in self.layers:
            if L.get("class") != "ParticleEmitter":
                continue
            p = self.props(L)
            filled = set(L.get("defaults_filled") or [])
            probs = []
            for dec, keys in SEVEN.items():
                miss = [k for k in keys if k not in p and k not in filled]
                if miss:
                    probs.append(f"decision {dec}: {','.join(miss)} not set")
            a = self.attrs(L)
            if not (a.get("EmitCount") or a.get("EmitDuration") or (F.num(p.get("Rate")) and p.get("Rate", 0) > 0)):
                probs.append("decision 7 firing: no EmitCount/EmitDuration attribute and no Rate")
            silent = []
            if F.num(p.get("Size")) and p["Size"] == 1 or (isinstance(p.get("Size"), list) and F.seq_is_constant(p["Size"])
                                                           and abs(F.seq_peak(p["Size"]) - 1) < 1e-9):
                silent.append("Size 1 constant")
            tr = p.get("Transparency")
            if tr is not None and F.seq_is_constant(tr) and abs(F.seq_peak(tr)) < 1e-9:
                silent.append("Transparency 0 constant")
            if F.rng(p.get("Speed"), (0, 0)) == (5.0, 5.0):
                silent.append("Speed 5")
            if F.rng(p.get("Lifetime"), (0, 0)) == (5.0, 10.0):
                silent.append("Lifetime 5-10")
            if p.get("Rate") == 20 and p.get("Enabled") is True:
                silent.append("Rate 20 Enabled")
            unexplained = [s for s in silent if not self.has_reason(L, s.split()[0]) and s.split()[0] not in filled]
            if unexplained:
                probs.append("Roblox default kept without a reason: " + ", ".join(unexplained))
            self.add("U0.2 seven decisions", "ok" if not probs else f"{len(probs)} gaps", "all set, no silent default",
                     "FAIL" if probs else "PASS", "U0.2", layer=L, note="; ".join(probs))

    def check_roles(self):
        # U1.1 / U7.2: role + texture + Z duplicates; exact duplicates
        seen = {}
        for L in self.layers:
            if L.get("class") != "ParticleEmitter":
                continue
            key = (self.canon(L), (L.get("texture") or {}).get("role"), r3(float(self.props(L).get("ZOffset", 0) or 0)))
            seen.setdefault(key, []).append(L)
        for key, group in seen.items():
            if len(group) > 1:
                twins = [L for L in group if L.get("twinOf") or L.get("partOf")]
                bad = len(group) - len(twins) > 1
                self.add("U1.1 one emitter per role", f"{len(group)} layers share role {key[0]}, texture {key[1]}, "
                         f"Z {key[2]}", "1 (or declared twins / parts)", "FAIL" if bad else "PASS", "U1.1", layer=group[1],
                         note=", ".join(L["name"] for L in group))
        props_seen = {}
        for L in self.layers:
            # a Beam or Trail is placed by its a0/a1 attachments (it has no parent)
            k = json.dumps([L.get("class"), L.get("parent"), L.get("a0"), L.get("a1"), self.props(L),
                            (L.get("texture") or {}).get("role")], sort_keys=True)
            if k in props_seen:
                self.add("U7.2 no exact duplicates", f"{L['name']} = {props_seen[k]}", "differ in Size, Z, Color or "
                         "Rotation", "FAIL", "U7.2", layer=L)
            props_seen[k] = L["name"]
        for L in self.layers:
            if L.get("class") != "ParticleEmitter":
                continue
            c, p = self.canon(L), self.props(L)
            ori = p.get("Orientation", "FacingCamera")
            # U1.2
            want = {"streak": "VelocityParallel"}.get(c)
            if want and ori != want and not self.has_reason(L, "Orientation"):
                self.add("U1.2 role picks the Orientation", ori, want, "NEAR", "U1.2", layer=L,
                         note="streaks as FacingCamera dots (section 3 #23)")
            # U1.3
            ec = self.attrs(L).get("EmitCount")
            med = F.EMITCOUNT_MEDIAN.get(c)
            if self.is_burst(L) and F.num(ec) and ec > 0 and med:
                tot = ec * self.instances(L)
                ratio = max(tot / med, med / tot)
                ok = ratio <= 2.0 + 1e-9 or self.has_reason(L, "EmitCount")
                self.add("U1.3 EmitCount vs role median", f"{fmt(tot)} ({fmt(ec)} x {self.instances(L)} copies)",
                         f"x2 of {med} ({c})",
                         "PASS" if ok else "FAIL", "U1.3", layer=L,
                         note="reason: " + str(self.reasons(L).get("EmitCount")) if self.has_reason(L, "EmitCount") and ratio > 2 else "")
            # U1.4
            fam = self.family(L)
            band = (F.LOOP_LIFETIME_BAND if fam == "loop" else F.LIFETIME_BAND).get(c)
            if band:
                lo, hi = self.life(L)
                ok = lo >= band[0] - 1e-9 and hi <= band[1] + 1e-9
                near = ok and (lo < band[0] * 1.1 or hi > band[1] * 0.9)
                self.add("U1.4 Lifetime in the role band", f"{fmt(lo)}-{fmt(hi)} s", f"{band[0]}-{band[1]} s ({c}, {fam})",
                         "PASS" if ok and not near else ("NEAR" if ok else "FAIL"), "U1.4", layer=L,
                         note=self.reasons(L).get("Lifetime", ""))

    def check_curves(self):
        for L in self.layers:
            cls = L.get("class")
            if cls == "ParticleEmitter":
                p = self.props(L)
                tr, sz = p.get("Transparency"), p.get("Size")
                peak = F.seq_peak(sz, 1.0)
                edge = (L.get("texture") or {}).get("edgeFrames")
                for sub, t in (("birth", 0.0), ("death", 1.0)):
                    op = 1.0 - F.seq_at(tr, t, 0.0)
                    sfrac = F.seq_at(sz, t, 1.0) / peak if peak > 0 else 0
                    ef = None
                    if isinstance(edge, dict):
                        ef = edge.get("first" if sub == "birth" else "last")
                    elif F.num(edge):
                        ef = edge
                    # a pop sheet's seed frame (<= 0.11 of the peak area = 1/3 of its width) is the birth: the pin
                    trole = (L.get("texture") or {}).get("role")
                    seed = sub == "birth" and p.get("FlipbookMode") == "OneShot" and \
                        p.get("FlipbookLayout") not in (None, "None") and \
                        ((F.num(ef) and ef <= 0.11 + 1e-9) or (not F.num(ef) and trole in POP_SHEETS))
                    hidden = op <= 1e-6 or sfrac <= 0.1 + 1e-9 or (F.num(ef) and ef <= 0.02 + 1e-9) or seed
                    val = f"opacity {fmt(op)}, Size {fmt(sfrac)} x peak" + (f", frame area {fmt(ef)}" if F.num(ef) else "")
                    self.add(f"U2.3 {sub} hidden", val, "opacity 0, Size <= 0.1 x peak, an empty edge frame, or a seed "
                             "frame at birth", "PASS" if hidden else "FAIL", "U2.3", layer=L, sub=sub)
                lo, hi = self.life(L)
                if lo > 0:
                    ratio = hi / lo
                    # TM3: a glint tail takes 3-4x, unless its slots are stepped (EmitDelayStep sets the order)
                    tail = self.canon(L) == "glint" and self.family(L) == "burst" and not self.stepped_tail(L)
                    cap = F.GLINT_TAIL_SPREAD[1] if tail else 2.0
                    self.add("U2.4 Lifetime max/min", fmt(ratio), f"<= {cap:g}" + (" (a glint tail, TM3)" if tail else ""),
                             "PASS" if ratio <= cap + 1e-9 else ("FAIL" if self.style == "candy" else "NEAR"), "U2.4",
                             layer=L)
                ec = self.attrs(L).get("EmitCount") or 0
                rot, spin = F.rng(p.get("Rotation"), (0, 0)), F.rng(p.get("RotSpeed"), (0, 0))
                facing = p.get("Orientation", "FacingCamera") in ("FacingCamera", "FacingCameraWorldUp")
                pile = self.is_burst(L) and ec >= 4 and F.rng(p.get("Speed"), (0, 0))[1] <= 0.1
                if facing and self.directional(L) and not pile and peak >= F.DIRECTIONAL_MIN_SIZE - 1e-9:
                    # U2.6b: a baked light side or a one-way erosion turns with the sprite (a pile of >= 4 copies
                    # at one point builds its cloud from the turns; a speck shows no side)
                    wide = max(abs(rot[0]), abs(rot[1])) > F.ROT_NARROW + 1e-9
                    fast = max(abs(spin[0]), abs(spin[1])) > F.ROT_NARROW + 1e-9
                    self.add("U2.6b directional sheet keeps its up", f"Rotation {fmt(rot[0])}..{fmt(rot[1])}, RotSpeed "
                             f"{fmt(spin[0])}..{fmt(spin[1])}", f"within +-{F.ROT_NARROW:g} (the sheet has a light side "
                             "or a one-way erosion)", "FAIL" if wide or fast else "PASS", "U2.6b", layer=L,
                             note="texture.directional false if the art is drawn with no lit side and erodes from the "
                                  "centre" if wide or fast else "")
                if (ec > 1 or self.is_loop(L)) and facing:
                    varied = (rot[1] - rot[0]) > 1e-6 or abs(spin[0]) > 1e-6 or abs(spin[1]) > 1e-6
                    self.add("U2.6 rotation or spin", f"Rotation {fmt(rot[0])}..{fmt(rot[1])}, RotSpeed {fmt(spin[0])}.."
                             f"{fmt(spin[1])}", "random Rotation or spin when EmitCount > 1", "PASS" if varied else "FAIL",
                             "U2.6", layer=L, note="section 3 #13" if not varied else "")
                le = float(p.get("LightEmission", 0) or 0)
                if le >= 1:
                    vals = [F.hsv_value(c) for _, c in F.colour_keys(p.get("Color"))]
                    ok = min(vals) >= 0.98
                    self.add("U2.7 LE 1 tint V = 1", fmt(min(vals)), ">= 0.98", "PASS" if ok else "FAIL", "U2.7", layer=L)
                sq = p.get("Squash")
                if sq is not None and max(abs(k[1]) for k in F.seq_keys(sq)) > 1e-6:
                    c = self.canon(L)
                    ok = c in ("streak", "glint", "rays", "flash") or L.get("twinOf") or "trio" in json.dumps(L.get("choice") or "")
                    self.add("U2.8 Squash only on streaks, glints, flares", c, "streak/glint/flare/trio",
                             "PASS" if ok else "NEAR", "U2.8", layer=L)
            elif cls in UI and cls == "ImageLabel":
                u = L.get("ui") or {}
                sk = u.get("sizeKeysH")
                tk = u.get("transparencyKeys")
                if sk:
                    peak = max(k[1] for k in sk) or 1.0
                    for sub, t in (("birth", 0.0), ("death", 1.0)):
                        sfrac = F.seq_at([[k[0], k[1]] for k in sk], t) / peak
                        op = 1.0 - (F.seq_at([[k[0], k[1]] for k in tk], t) if tk else float(self.props(L).get("ImageTransparency", 0) or 0))
                        if sub == "death" and u.get("hold"):
                            continue
                        hidden = op <= 1e-6 or sfrac <= 0.1 + 1e-9
                        self.add(f"U2.3 {sub} hidden", f"opacity {fmt(op)}, size {fmt(sfrac)} x peak", "opacity 0 or "
                                 "<= 0.1 x peak", "PASS" if hidden else "FAIL", "U2.3", layer=L, sub=sub)

    def check_motion(self):
        moving = (self.doc.get("anchor") or {}).get("kind") in ("follow", "character") or \
            bool((self.doc.get("host") or {}).get("motion"))
        for L in self.layers:
            if L.get("class") != "ParticleEmitter":
                continue
            p, c = self.props(L), self.canon(L)
            sp = F.rng(p.get("Speed"), (5, 5))
            vmax = max(abs(sp[0]), abs(sp[1]))
            drag = float(p.get("Drag") or 0)
            lo, hi = self.life(L)
            ori = p.get("Orientation", "FacingCamera")
            if ori == "VelocityPerpendicular":
                ok = 0.001 - 1e-9 <= vmax <= 0.1 + 1e-9
                self.add("U3.1 flat card Speed", fmt(vmax), "0.001-0.1", "PASS" if ok else "FAIL", "U3.1", layer=L)
            elif vmax > 0.1:
                dn = F.drag_numbers(vmax, drag)
                if dn:
                    ok = dn["t90_half"] <= lo + 1e-9
                    self.add("U3.3 t90 under both Drag readings", f"{fmt(dn['t90_exp'])} / {fmt(dn['t90_half'])} s "
                             f"(reach {fmt(dn['reach_exp'])} / {fmt(dn['reach_half'])})", f"<= Lifetime min {fmt(lo)} s",
                             "PASS" if ok else ("FAIL" if self.style == "candy" or not self.lib_copy(L) else "NEAR"),
                             "U3.3", layer=L)
                    if self.style == "candy":
                        ok2 = vmax <= 5.2 * drag + 1e-9
                        self.add("U3.3 Candy Speed <= 5.2 x Drag", fmt(vmax), f"<= {fmt(5.2 * drag)}",
                                 "PASS" if ok2 else "FAIL", "U3.3", layer=L, sub="c3")
                elif drag == 0:
                    travel = vmax * hi
                    bad = self.style == "candy" and travel > 1.5 * F.H
                    self.add("U3.3 mover without Drag", f"travel {fmt(travel)} studs", "Drag set (section 3 #4); Candy "
                             f"travel <= {1.5 * F.H}", "FAIL" if bad else "NEAR", "U3.3", layer=L)
            text = " ".join(str(x) for x in (L.get("role"), L.get("name"), L.get("about", ""), json.dumps(L.get("choice") or "")))
            # a converging mover: the words or Inward, on a layer that moves (a flat card at Speed 0.001 does not)
            converging = L.get("motion") == "converge" or (vmax > 0.1 and (bool(CONVERGE.search(text)) or
                                                                             p.get("ShapeInOut") == "Inward"))
            if drag < 0:
                self.add("U3.4 negative Drag", fmt(drag), "never on a converging layer" if converging else "outward only",
                         "FAIL" if converging else ("NEAR" if self.style == "candy" else "PASS"), "U3.4", layer=L)
            if converging:
                sfrac = F.seq_at(p.get("Size"), 1.0, 1.0) / max(self.peak(L), 1e-9)
                on_part = any(x in self.parts for x in F.layer_parents(L))
                ok = sfrac <= 0.1 + 1e-9 or (sp[1] < 0 and on_part)
                self.add("U3.4b gather setup", f"Size end {fmt(sfrac)} x peak, Speed {fmt(sp[0])}..{fmt(sp[1])}"
                         f"{' on a Part' if on_part else ' on an Attachment'}", "Size -> 0 at a point, or negative Speed "
                         "on a Part", "PASS" if ok else "FAIL", "U3.4b", layer=L)
            acc = p.get("Acceleration") or [0, 0, 0]
            if any(abs(x) > 1e-9 for x in acc):
                yonly = abs(acc[0]) < 1e-9 and abs(acc[2]) < 1e-9
                if not yonly:
                    self.add("U3.5 Acceleration Y only", str(acc), "(0, y, 0)", "FAIL", "U3.5", layer=L)
                if c == "bits" and self.style == "candy":
                    coin = "coin" in text.lower()
                    y = acc[1]
                    st = "PASS" if 3 - 1e-9 <= y <= 6 + 1e-9 or coin else ("FAIL" if y < 0 else "NEAR")
                    self.add("U3.5 Candy bits rise", fmt(y), "+3..+6 (only coins fall)", st, "U3.5", layer=L, sub="bits")
            if moving:
                ok = p.get("LockedToPart") is True or self.has_reason(L, "LockedToPart")
                self.add("U3.6 locked to a moving host", str(p.get("LockedToPart")), "true (or a reason)",
                         "PASS" if ok else ("FAIL" if self.style == "candy" else "NEAR"), "U3.6", layer=L)

    def size_band_scale(self, fam, c):
        """U4.1 [Choice] 2026-10-03 scale-up: a Candy burst ring's and flash's upper limit grows with the tier (the
        user's decision on the real CameraRoll captures). The lowest tier the recipe plays at decides (a tier-less
        effect: Common, x 1). Returns (factor, label)."""
        if self.style != "candy" or (fam, c) not in F.SIZE_BAND_TIER_ROLES:
            return 1.0, ""
        order = {t: i for i, t in enumerate(F.TIERS)}
        own = sorted((t for t in self.tiers or [] if t in order), key=order.get)
        T = own[0] if own else None
        up = F.SIZE_BAND_TIER_SCALE.get(T, 1.0)
        return up, (f", upper limit x {up:g} at {T}" if up != 1.0 else "")

    def check_sizes(self):
        biggest, big_layer = 0.0, None
        for L in self.layers:
            cls = L.get("class")
            if cls != "ParticleEmitter":
                if cls == "Beam":
                    p = self.props(L)
                    w = max(float(p.get("Width0") or 0), float(p.get("Width1") or 0))
                    if w > biggest:
                        biggest, big_layer = w, L
                continue
            p, c = self.props(L), self.canon(L)
            s = self.peak(L)
            if 2 * s > biggest:
                biggest, big_layer = 2 * s, L
            fam = self.family(L)
            band = F.SIZE_BAND.get(fam, {}).get(c)
            if c == "glint" and (L.get("rank") == "hero" or L.get("name") == self.meta.get("focal")):
                band = F.SIZE_BAND.get(fam, {}).get("symbol") or band      # K3: the focal glint's shape must read
            if band:
                lo, hi = band
                up, at = self.size_band_scale(fam, c)
                hi = round(hi * up, 3)
                st = "PASS" if lo <= s <= hi else ("FAIL" if s > 1.5 * hi or s < lo / 2 else "NEAR")
                self.add("U4.1 peak Size in the role ladder", fmt(s), f"{lo}-{hi:g} ({c}, {fam}{at})", st, "U4.1",
                         layer=L,
                         note=self.reasons(L).get("Size", ""))
            trole = (L.get("texture") or {}).get("role")
            need = F.KIT_MIN_SIZE.get(trole) if self.style == "candy" and not L.get("twinOf") else None
            if need:
                ok = s >= need - 1e-9
                self.add("U4.1 the kit draws this piece from Size", fmt(s), f">= {need} ({trole})", "PASS" if ok else
                         "FAIL", "U4.1", layer=L, sub="kitmin",
                         note="" if ok else "under this Size an ink line is most of the piece (art gate PX.ink) and "
                              "the generator refuses it: play fewer, bigger pieces (EmitCount x (old / new Size)^2 "
                              f"keeps the mass, R3), or draw them as specks ({F.SPECK_ROLE}: a tinted dot, no line)")
            drawn = 2 * s
            if drawn >= 10:
                br = float(p.get("Brightness", 1) or 1)
                op = F.peak_opacity(p.get("Transparency"))
                lim = 2.0 if drawn >= 20 else 2.2
                self.add("U4.4 big means dim", f"Br x opacity {fmt(br * op)} at {fmt(drawn)} studs drawn", f"<= {lim}",
                         "PASS" if br * op <= lim + 1e-9 else "FAIL", "U4.4", layer=L)
            hr = self.host_ratio(L)
            if hr:
                ratio, part = hr
                area = bool(re.search(r"(Area|Volume|Box|Plate|Floor|Stage|Strip)", part.get("name", ""))) or part.get("volume")
                if area:
                    self.add("U4.6 host / drawn width", fmt(ratio), "0.6-4.5", "N/A", "U4.6", layer=L,
                             note=f"{part.get('name')} is an area volume (U8.7): judged by density")
                else:
                    speck = c == "mote" and s <= F.SIZE_BAND["loop"]["mote"][1] + 1e-9     # K3: 0.01-0.03 H
                    ok = 0.6 - 1e-9 <= ratio <= 4.5 + 1e-9 or (speck and ratio >= 0.6 - 1e-9)
                    self.add("U4.6 host / drawn width", fmt(ratio), "0.6-4.5 (a K3 speck: >= 0.6)", "PASS" if ok else
                             "FAIL", "U4.6", layer=L, note=f"host {part.get('name')} {part.get('size')}")
        self.add("U4.2 largest drawn width", f"{fmt(biggest)} studs ({fmt(biggest / F.H)} H)", "<= 10 H",
                 "PASS" if biggest <= 10 * F.H + 1e-9 else "FAIL", "U4.2", layer=big_layer)

    def check_size_caps(self, T):
        if self.style != "candy" or T not in F.SIZE_CAP:
            return
        view = F.tier_view(self.doc, T)
        cap = F.SIZE_CAP[T]
        for L in view.get("layers") or []:
            if L.get("class") != "ParticleEmitter":
                continue
            s = F.seq_peak((L.get("props") or {}).get("Size"), 1.0)
            st = "PASS" if s <= cap + 1e-9 else "FAIL"
            if st == "PASS" and s > 0.9 * cap:
                st = "NEAR"
            self.add("U4.5 Candy Size cap", fmt(s), f"<= {cap} ({T}{', tier-less: lowest tier' if self.tierless else ''})",
                     st, "U4.5", layer=self.by_name.get(L["name"]), tier=T)

    def check_z(self):
        pes = [L for L in self.layers if L.get("class") == "ParticleEmitter"]
        zs = [(float(self.props(L).get("ZOffset", 0) or 0), L) for L in pes]
        # U5.1: two roles at one Z
        for i, (za, La) in enumerate(zs):
            for zb, Lb in zs[i + 1:]:
                if abs(za - zb) < 0.05 and self.canon(La) != self.canon(Lb) and not (La.get("twinOf") == Lb["name"] or
                                                                                     Lb.get("twinOf") == La["name"]):
                    self.add("U5.1 no two roles at one Z", f"{La['name']} ({self.canon(La)}) and {Lb['name']} "
                             f"({self.canon(Lb)}) at Z {fmt(za)}", "a role ladder (section 3 #2)", "FAIL", "U5.1", layer=Lb)
        if len(zs) >= 3 and all(abs(z) < 1e-9 for z, _ in zs):
            self.add("U5.1 every layer at Z 0", f"{len(zs)} layers", "a role ladder", "FAIL", "U5.1", note="section 3 #2")
        # U5.2 steps
        order = sorted(zs, key=lambda x: x[0])
        for (za, La), (zb, Lb) in zip(order, order[1:]):
            step = zb - za
            twins = La.get("twinOf") == Lb["name"] or Lb.get("twinOf") == La["name"]
            if twins:
                ok = 0.04 <= step <= 0.3 or step < 1e-9
                if not ok:
                    self.add("U5.2 twin Z step", fmt(step), "0.05-0.1", "NEAR", "U5.2", layer=Lb)
            elif self.canon(La) != self.canon(Lb) and 0.05 <= step < 0.3:
                self.add("U5.2 role Z step", f"{La['name']} -> {Lb['name']} {fmt(step)}", "about 1 between roles",
                         "NEAR", "U5.2", layer=Lb)
        # U5.4 body rule
        body = self.type.startswith("body.") or (self.doc.get("anchor") or {}).get("kind") == "character"
        if body:
            for z, L in zs:
                drawnH = 2 * self.peak(L) / F.H
                c = self.canon(L)
                if z > -1 + 1e-9 and drawnH > 0.1 + 1e-9 and c != "symbol":
                    self.add("U5.4 body rule", f"Z {fmt(z)}, drawn {fmt(drawnH)} H", "Z <= -1 for >= 0.1 H (dots, glints "
                             "<= 0.1 H and symbols may sit in front)", "FAIL", "U5.4", layer=L)
        # U5.5 over a solid
        for s in self.solids():
            for z, L in zs:
                o = self.origin(L)
                if o and self.inside(o[0], s):
                    reach = float(s.get("reach") or s.get("radius") or 0)
                    lim = float(s.get("limit") or reach + 0.5)
                    ok = z >= lim - 1e-9 or z <= 1e-9
                    self.add("U5.5 Z over a solid", f"Z {fmt(z)} inside {s.get('name')}", f">= {fmt(lim)} (reach "
                             f"{fmt(reach)} + margin), or <= 0 (the solid hides its middle)", "PASS" if ok else "FAIL",
                             "U5.5", layer=L, note="" if ok else "between 0 and the reach the solid cuts the sprite")

    def check_light(self):
        pes = [L for L in self.layers if L.get("class") in PE_LIKE]
        for L in pes:
            p = self.props(L)
            li = float(p.get("LightInfluence", 0) or 0)
            if li > 0 and not self.has_reason(L, "LightInfluence"):
                self.add("U6.1 LightInfluence 0", fmt(li), "0 (or a reason)", "NEAR", "U6.1", layer=L,
                         note="section 3 #19")
        if self.style != "candy":
            return
        hot = []
        for L in pes:
            p, c = self.props(L), self.canon(L)
            le = float(p.get("LightEmission", 0) or 0)
            br = float(p.get("Brightness", 1) or 1)
            if le < 0:
                self.add("U6.6 no negative LE", fmt(le), ">= 0", "FAIL", "U6.6", layer=L, sub="neg")
            if le >= 0.5:
                hot.append(L)
                if c not in ("glint", "flash") or br > 3 + 1e-9:
                    self.add("U6.6 LE >= 0.5 only on glints and cores at Br <= 3", f"{c}, LE {fmt(le)}, Br {fmt(br)}",
                             "glint/core, Br <= 3", "FAIL", "U6.6", layer=L, sub="hot")
            elif le > 0.3 + 1e-9:
                self.add("U6.6 colour layer LE", fmt(le), "<= 0.3", "FAIL", "U6.6", layer=L, sub="colour")
            if br > 25:
                self.add("U6.6 Brightness", fmt(br), "<= 25", "FAIL", "U6.6", layer=L, sub="br")
        self.add("U6.6 layers at LE >= 0.5", str(len(hot)), "<= 2", "PASS" if len(hot) <= 2 else "FAIL", "U6.6",
                 note=", ".join(L["name"] for L in hot), sub="count")
        blob = json.dumps({"layers": self.doc.get("layers"), "host": self.doc.get("host"), "parts": self.doc.get("parts")})
        black = len(re.findall(r"#000000", blob, re.I))
        self.add("U6.6 no #000000", f"{black} uses", "0 (ink is #0B0820)", "PASS" if not black else "FAIL", "U6.6",
                 sub="black")

    def check_twins(self):
        for L in self.layers:
            base = self.by_name.get(L.get("twinOf"))
            if not base or L.get("class") != "ParticleEmitter" or base.get("class") != "ParticleEmitter":
                continue
            ks = F.seq_keys(self.props(L).get("Size"))
            worst = 0.0
            for t, v, _ in ks:
                b = F.seq_at(self.props(base).get("Size"), t, 1.0)
                if b > 1e-6:
                    worst = max(worst, v / b)
            self.add("U7.1 twin <= 1.35x", fmt(worst), "<= 1.35 at every key", "PASS" if worst <= 1.35 + 1e-9 else
                     "FAIL", "U7.1", layer=L)
            if self.style == "candy" and (self.canon(L) == "twin" or "ink" in str(L.get("role", "")).lower()):
                cols = sorted({c.upper() for _, c in F.colour_keys(self.props(L).get("Color"))})
                base_cols = [c for _, c in F.colour_keys(self.props(base).get("Color"))]
                bad = [c for c in cols if not F.twin_colour_ok(c, base_cols)]
                op = F.peak_opacity(self.props(L).get("Transparency"))
                lo, hi = F.TWIN_OPACITY
                probs = ([f"opacity {fmt(op)} outside {lo}-{hi}"] if not lo - 1e-9 <= op <= hi + 1e-9 else []) + \
                    [f"{c} is not ink, grape or a darkest shade of {', '.join(sorted(set(base_cols)))}" for c in bad]
                self.add("U7.3 Candy twin: dark colour at opacity 0.5-0.8", f"{','.join(cols)} at opacity {fmt(op)}",
                         f"peak opacity {lo}-{hi}; ink {F.INK}, the hue's darkest shade or grape; never #000000",
                         "FAIL" if probs else "PASS", "U7.3", layer=L, note="; ".join(probs) if probs else "")

    def check_kit_layouts(self):
        """G13: every layer that plays a kit texture plays it at the texture's own layout (fxcommon.KIT_SHEETS): a
        4x4 sheet as Grid4x4, a single image with FlipbookLayout None, a variant sheet as that sheet (static), or
        the role points at a single-image kit variant. A kit.x.* role is drawn new at the layer's layout."""
        for L in self.layers:
            role = (L.get("texture") or {}).get("role")
            spec = F.KIT_SHEETS.get(role)
            if not spec:
                continue
            why = F.kit_layout_problem(L)
            p = self.props(L)
            val = (f"{L.get('class')}" if L.get("class") != "ParticleEmitter" else
                   f"{p.get('FlipbookLayout') or 'None'} {p.get('FlipbookMode') or 'Loop'}")
            want = spec["layout"] + (f" {'/'.join(spec['modes'])}" if spec.get("modes") else "") + \
                (" static" if spec.get("variant") else "")
            self.add("G13 kit texture layout", f"{role}: {val}", want, "FAIL" if why else "PASS", "G13", layer=L,
                     note=why or "")

    def check_shapes(self):
        unk = {u.get("id"): u for u in self.doc.get("unknowns") or []}
        for L in self.layers:
            if L.get("class") != "ParticleEmitter":
                continue
            p = self.props(L)
            sa = p.get("SpreadAngle")
            if sa is not None:
                ok = isinstance(sa, dict) and set(sa) == {"x", "y"}
                self.add("U8.2b SpreadAngle {x, y}", json.dumps(sa), "{x, y} as authored", "PASS" if ok else "FAIL",
                         "U8.2b", layer=L, note="section 3 #33" if not ok else "")
            on_att = [x for x in F.layer_parents(L) if x in self.atts]
            if p.get("Shape") in ("Disc", "Sphere") and on_att:
                e3 = unk.get("E3")
                listed = bool(e3) and (not e3.get("layers") or L["name"] in e3.get("layers"))
                self.add("U8.2 Disc/Sphere on an Attachment", f"{p['Shape']} on {on_att[0]}", "E3 listed, or re-hosted on "
                         "a Part", "PASS" if listed else "FAIL", "U8.2", layer=L)

    def stepped_tail(self, L):
        """TM3: a glint tail whose slots fire one after another (attributes.EmitDelayStep)."""
        return L.get("class") == "ParticleEmitter" and float(self.attrs(L).get("EmitDelayStep") or 0) > 0

    def beats_of(self):
        """(ms, layer) emit times: attribute EmitDelay of burst layers and the contract's Emit steps. A stepped
        glint tail is not a beat: TM3 judges its steps."""
        times = []
        for L in self.layers:
            if L.get("class") == "ParticleEmitter" and self.is_burst(L) and not self.stepped_tail(L):
                times.append((1000.0 * float(self.attrs(L).get("EmitDelay") or 0.0), L["name"]))
        for s in ((self.doc.get("firing") or {}).get("contract") or {}).get("steps") or []:
            if EMIT_RE.search(str(s.get("action", ""))) and s.get("layer") in self.by_name and \
                    not self.stepped_tail(self.by_name[s["layer"]]):
                times.append((float(s.get("t_ms", 0)), s["layer"]))
        return sorted(set(times))

    def check_firing(self):
        steps = ((self.doc.get("firing") or {}).get("contract") or {}).get("steps") or []
        # U9.2: one attachment per role per beat (the library median is 2)
        groups = {}
        for L in self.layers:
            if L.get("class") == "ParticleEmitter" and self.is_burst(L):
                key = (self.canon(L), r3(float(self.attrs(L).get("EmitDelay") or 0)))
                for par in F.layer_parents(L):
                    groups.setdefault(key, {}).setdefault(par, L)
        for (role, delay), pars in sorted(groups.items()):
            n = len(pars)
            slot = all((self.attrs(L).get("EmitCount") or 0) == 1 for L in pars.values())
            if slot and 2 < n <= F.SLOT_MAX:
                continue          # U9.5: one sprite per attachment is placement by slots, not a fan of emitters
            if n > 2:
                self.add("U9.2 attachments per role per beat", f"{n} for {role} at {fmt(delay * 1000)} ms",
                         "<= 2 (the library median); > 4 fails", "FAIL" if n > 4 else "NEAR", "U9.2",
                         layer=next(iter(pars.values())), sub="count",
                         note="one fan emitter per aim with EmitCount per copy (U1.1)")
        # U9.2 M3: no attachment re-aimed and no props set between emits
        for s in steps[1:]:
            act = str(s.get("action", ""))
            if ACTION_SETS.search(act) and "Enabled" not in act.split("=")[0]:
                self.add("U9.2 no re-aim between emits", act[:60], "fixed, pre-aimed attachments; props set in the "
                         "template", "FAIL", "U9.2", layer=s.get("layer") if s.get("layer") in self.by_name else None,
                         sub="m3")
        # #17 a burst by toggling Enabled for a frame
        ons = {}
        for s in steps:
            act = str(s.get("action", ""))
            if re.search(r"Enabled\s*=\s*true", act):
                ons[s.get("layer")] = float(s.get("t_ms", 0))
            elif re.search(r"Enabled\s*=\s*false", act) and s.get("layer") in ons:
                if float(s.get("t_ms", 0)) - ons[s["layer"]] <= 50:
                    self.add("S3 #17 burst by toggling Enabled", f"{s['layer']} on for "
                             f"{fmt(float(s.get('t_ms', 0)) - ons[s['layer']])} ms", "one :Emit(n)", "FAIL", "S3",
                             layer=s.get("layer") if s.get("layer") in self.by_name else None)
        # contract Emit(n) vs attributes
        attr_delay = {}
        for L in self.layers:
            if L.get("class") != "ParticleEmitter":
                continue
            p, a = self.props(L), self.attrs(L)
            if self.is_burst(L):
                en = p.get("Enabled")
                self.add("U10.1 burst ships Enabled false", str(en), "false (or absent)", "PASS" if en is not True else
                         "FAIL", "U10.1", layer=L, sub="enabled")
                if not (a.get("EmitCount") or a.get("EmitDuration")):
                    self.add("U10.1 EmitCount attribute", "none", "EmitCount or EmitDuration", "FAIL", "U10.1", layer=L,
                             sub="attr")
                ec = a.get("EmitCount")
                n = self.instances(L)
                if F.num(ec) and ec > 0:
                    total = ec * n
                    cap = 25 if self.canon(L) == "bits" else 15
                    if self.style == "candy":
                        self.add("U10.1 EmitCount total", f"{fmt(ec)} per copy x {n} = {fmt(total)}", f"<= {cap} per "
                                 "burst layer (X2)", "PASS" if total <= cap else "FAIL", "U10.1", layer=L, sub="total")
                    for s in steps:
                        m = EMIT_RE.search(str(s.get("action", "")))
                        if s.get("layer") == L["name"] and m:
                            k = int(m.group(1))
                            if k != ec and k != total:
                                self.add("U10.1 contract Emit(n) = EmitCount", f"Emit({k}) vs EmitCount {fmt(ec)} per copy "
                                         f"x {n} = {fmt(total)}", "equal", "FAIL", "U10.1", layer=L, sub="contract")
                            elif n > 1 and k == total and k != ec:
                                self.add("U10.1 contract Emit(n) = EmitCount", f"Emit({k}) is the total of {n} copies",
                                         "per-copy EmitCount", "NEAR", "U10.1", layer=L, sub="contract")
                attr_delay[L["name"]] = 1000.0 * float(a.get("EmitDelay") or 0)
            if self.is_loop(L):
                rate = float(p.get("Rate") or 0)
                lo, hi = self.life(L)
                ov = rate * hi
                # a twinkle or a mote is not a steady card: its layer keeps the overlap over all its slots, so one
                # slot may hold a single live sprite (TM5b)
                n = self.instances(L) if self.canon(L) in ("glint", "mote") else 1
                st = "PASS" if ov * n >= 1.5 - 1e-9 else "FAIL"
                self.add("U10.4 loop overlap Rate x Lifetime", fmt(ov * n) + (f" ({fmt(ov)} x {n} slots)" if n > 1 else ""),
                         ">= 1.5 (>= 3 with a triangle); twinkles and motes: over all slots", st, "U10.4",
                         layer=L, note="section 3 #31" if st == "FAIL" else "")
                if self.style == "candy" and rate > 60:
                    self.add("U10.4 Candy loop Rate", fmt(rate), "<= 60", "FAIL", "U10.4", layer=L, sub="rate")
                if rate >= 200:
                    self.add("S3 #16 particle column", fmt(rate), "a beam column (2.22)", "NEAR", "S3", layer=L)
            fps = self.oneshot_fps(L)
            if fps:
                ok = 16 - 1e-9 <= fps[0] and fps[1] <= 64 + 1e-9
                self.add("U10.5 OneShot fps", f"{fmt(fps[0])}-{fmt(fps[1])}", "16-64", "PASS" if ok else "FAIL", "U10.5",
                         layer=L, note="section 3 #14" if not ok else "")
                if self.style == "candy" and ok:
                    # E9 is open: with FlipbookFramerate = the sheet's real fps both readings play the same frames
                    fr = F.rng(p.get("FlipbookFramerate"), (1.0, 1.0))
                    cap = F.FLIPBOOK_FPS_MAX
                    want = (min(fps[0], cap), min(fps[1], cap))
                    hit = fr[0] >= 0.85 * want[0] - 1e-9 and fr[1] <= min(1.15 * want[1], cap) + 1e-9
                    self.add("U10.5 FlipbookFramerate = the sheet's fps", f"{fmt(fr[0])}-{fmt(fr[1])}",
                             f"{fmt(want[0])}-{fmt(want[1])} (frames x TimeScale / Lifetime; the engine caps it at "
                             f"{cap:g})", "PASS" if hit else "FAIL", "U10.5", layer=L, sub="framerate",
                             note="" if hit else "if the engine reads FlipbookFramerate (E9), this value cuts the sheet "
                                  "short or freezes it; the real fps is safe under both readings")
            if p.get("Texture") and "rbxasset" in str(p.get("Texture")):
                self.add("S3 #1 default texture", str(p.get("Texture")), "our own texture", "FAIL", "S3", layer=L)
        for s in steps:
            m = EMIT_RE.search(str(s.get("action", "")))
            if m and s.get("layer") in attr_delay and abs(float(s.get("t_ms", 0)) - attr_delay[s["layer"]]) > 1:
                self.add("U10.1 delays live in EmitDelay", f"step at {fmt(float(s.get('t_ms', 0)))} ms vs EmitDelay "
                         f"{fmt(attr_delay[s['layer']])} ms", "equal (section 3 #18: no script per beat)", "FAIL", "U10.1",
                         layer=s["layer"], sub="delay")
        # U10.3 beats (an anticipation is a build of waves: TM4 judges it instead)
        times = self.beats_of() if not self.is_antic else []
        if times:
            beats, probs = [], []
            for t, name in times:
                if not beats or t - beats[-1][0] > 120 + 1e-9:
                    beats.append([t, [(t, name)]])
                else:
                    beats[-1][1].append((t, name))
            for b in beats:
                for t, name in b[1]:
                    d = t - b[0]
                    if 1e-9 < d < 50 - 1e-9:
                        probs.append(f"{name} at +{fmt(d)} ms in its beat (a delay is 0 or 50-120 ms)")
            if len(beats) > 2:
                probs.append(f"{len(beats)} beats at {', '.join(fmt(b[0]) for b in beats)} ms")
            if len(beats) >= 2:
                gap = beats[1][0] - beats[0][0]
                if not (300 - 1e-9 <= gap <= 500 + 1e-9):
                    probs.append(f"beat 2 at +{fmt(gap)} ms")
            st = "PASS" if not probs else ("FAIL" if self.style == "candy" else "NEAR")
            self.add("U10.3 beats", f"{len(beats)} beats: " + ", ".join(fmt(t) for t, _ in times) + " ms",
                     "<= 2 beats, delays 50-120 ms, beat 2 at +300-500 ms", st, "U10.3", note="; ".join(probs))
            # TM2: >= 80 % of a beat's elements fire on its first frame (twins and parts count with their base)
            for i, b in enumerate(beats[:2]):
                els = {}
                for t, name in b[1]:
                    L = self.by_name.get(name) or {}
                    base = L.get("twinOf") or L.get("partOf") or name
                    els[base] = min(els.get(base, 1e9), t - b[0])
                late = sorted(n for n, d in els.items() if d > 1e-9)
                if len(els) >= 2:
                    share = 1.0 - len(late) / len(els)
                    self.add(f"TM2 beat {i + 1} fires on its first frame", f"{len(els) - len(late)} of {len(els)} "
                             f"elements ({share:.0%})", ">= 80 %", "PASS" if share >= 0.8 - 1e-9 else "FAIL", "TM2",
                             layer=late[0] if late else None,
                             note=("late: " + ", ".join(late) + ". Set EmitDelay 0 and hold Size 0 (or Transparency 1) "
                                   "over the first part of the life; only a sheet that must start late keeps a delay")
                             if late else "")

    def check_camera(self):
        for L in self.layers:
            ang, why = self.plane_angle(L)
            if ang is None:
                if L.get("class") in ("Trail",) and "unknown" in why:
                    self.add("U11 trail plane angle", "unknown", ">= 25 deg", "FAIL", "U11", layer=L, note=why)
                continue
            ok = ang >= F.FLAT_MIN_DEG - 1e-9
            cover = ""
            if not ok:
                for M in self.layers:
                    if M.get("twinOf") == L["name"] and self.props(M).get("Orientation", "FacingCamera").startswith("FacingCamera"):
                        cover = f"FacingCamera twin {M['name']}"
                for par in F.layer_parents(L):
                    if abs(float((self.atts.get(par) or {}).get("tiltDeg") or 0)) >= 10:
                        cover = cover or f"tilted {self.atts[par]['tiltDeg']} deg"
            self.add("U11 camera-to-plane angle", f"{fmt(ang)} deg from {self.camera_name}", f">= {F.FLAT_MIN_DEG} deg "
                     "(else a twin, trio or tilt)", "PASS" if ok or cover else "FAIL", "U11", layer=L, note=cover)

    def check_focal(self):
        heroic = {L["name"] for L in self.layers if L.get("rank") == "hero" or L.get("name") == self.meta.get("focal")}
        # a part of the hero (wings beside a solid: `partOf`) draws with its base: one element, one hero (K6)
        heroes = [n for n in heroic if (self.by_name.get(n) or {}).get("partOf") not in heroic]
        heroes += [f"existing {e['name']}" for e in self.doc.get("existing") or []
                   if e.get("status") == "kept" and e.get("rank") == "hero"]
        heroes = sorted(set(heroes))
        focal = self.meta.get("focal")
        ok = bool(focal) and len(heroes) == 1
        self.add("U12.1 one hero per moment", f"focal {focal}; heroes {', '.join(heroes) or 'none'}", "exactly 1, named",
                 "PASS" if ok else "FAIL", "U12.1")

    def check_budget(self, rows):
        if self.style != "candy":
            return
        for T, row in rows.items():
            total = row["burstParticles"] + row["liveLoop"]
            probs = []
            if total > row["cap"] + 1e-9:
                probs.append(f"{fmt(total)} particles > {row['cap']}")
            if row.get("layerMax") is not None and row["layers"] > row["layerMax"]:
                probs.append(f"{row['layers']} layers > {row['layerMax']}")
            self.add("U12.2 Candy budget", f"{row['layers']} layers, {fmt(total)} particles", f"{row['which']}: <= "
                     f"{row['cap']}" + (f", <= {row['layerMax']} layers" if row.get("layerMax") else ""),
                     "FAIL" if probs else "PASS", "U12.2", note="; ".join(probs), tier=None if T == "all" else T)

    def check_white(self, T):
        if self.style != "candy":
            return
        m = self.metrics if self.metrics is not None else (self.doc.get("verify") or {}).get("metrics")
        lim = F.WHITE_BUDGET.get(T or "Common", 0.0)
        if not m and self.sims_for(T):
            return                                             # the SIM rows carry the white share of each sim file
        if not m:
            self.add("U12.3 white budget", "no sim metrics", f"<= {lim:.0%} of the frame", "N/A", "U12.3", tier=T,
                     note="not run: pass the sim's own file(s), --metrics sim/NAME_metrics.json [more ...]")
            return
        row = m.get(T, m) if isinstance(m, dict) else {}
        v = row.get("near_white_max") if isinstance(row, dict) else None
        if not F.num(v):
            self.add("U12.3 white budget", "no near_white_max", f"<= {lim:.0%}", "N/A", "U12.3", tier=T)
            return
        self.add("U12.3 white budget", f"{v:.2%}", f"<= {lim:.0%} of the frame ({T})", "PASS" if v <= lim + 1e-12 else
                 "FAIL", "U12.3", tier=T)

    def check_viewers(self, T):
        if T not in ("Legendary", "Mythic") or self.is_ui:
            return
        view = F.tier_view(self.doc, T)
        mv = self.meta.get("viewers", "all")
        bad = []
        for L in view.get("layers") or []:
            if L.get("class") in UI:
                continue
            v = (L.get("attributes") or {}).get("Viewers", mv)
            if v in ("all", "owner") and self.meta.get("dim") is not False:
                bad.append(L["name"])
        self.add("X4 no world layer on the owner under CandyDim", f"viewers {mv}; {len(bad)} world layers play on the "
                 "owner", "spectators (or meta.dim false: never while the dim is up)", "FAIL" if bad else "PASS", "X4",
                 tier=T, note=", ".join(bad[:6]))

    def check_tier_markers(self):
        if self.style != "candy" or self.meta.get("class") == "ambient":
            return   # the tier ladder marks reward moments; an ambient loop is not a tier moment
        order = F.TIERS
        for L in self.layers:
            c = self.canon(L)
            need = F.TIER_MARKER_ROLES.get(c)
            if not need:
                continue
            lts = [t for t in (L.get("tiers") or []) if t != "all"]
            plays = lts or self.tiers
            low = [t for t in plays if t in order and order.index(t) < order.index(need)]
            if self.tierless and not lts:
                low = low or ["every tier (tier-less)"]
            self.add("T.TIER tier-marker layer", f"{c} plays on {', '.join(plays) or 'every tier'}",
                     f"{need}+ only (a `tiers` list)", "FAIL" if low else "PASS", "T.TIER", layer=L,
                     note=f"below {need}: {', '.join(low)}" if low else "")

    def check_v1(self):
        v1 = self.v1
        names = set(F.V1_TEXTURES)
        hashes = {h: n for n, h in (v1.get("textures") or {}).items() if h}
        for L in self.layers:
            t = L.get("texture") or {}
            blob = json.dumps(t)
            hit = sorted(n for n in names if n in blob or n.replace(".png", "") == str(t.get("role", "")))
            f = t.get("file")
            if f and self.path and not hit:
                fp = (self.path.parent / f)
                if fp.exists():
                    h = pixel_sha1(fp)
                    if h in hashes:
                        hit = [f"{f} = pixels of {hashes[h]}"]
            if hit:
                self.add("V1 rejected v1 texture", ", ".join(hit), "never reused", "FAIL", "V1", layer=L, sub="texture")
            if L.get("class") == "ParticleEmitter":
                best, which = 0, None
                for rname, rl in (v1.get("recipes") or {}).items():
                    for vl in rl:
                        n = sum(1 for k in V1_CORE if seq_equalish(self.props(L).get(k, PE_DEFAULTS.get(k)),
                                                                   vl.get(k, PE_DEFAULTS.get(k))))
                        if n > best:
                            best, which = n, f"{rname}/{vl.get('name')}"
                if best >= 8:
                    self.add("V1 props equal a v1 layer", f"{best} of 12 = {which}", "< 8 of 12", "NEAR", "V1", layer=L,
                             sub="props")
        for e in self.doc.get("existing") or []:
            if e.get("status") != "kept":
                continue
            rec = str(e.get("recipe") or "")
            tex = str(e.get("texture") or "")
            if Path(rec).stem in (v1.get("recipes") or {}) or any(n in tex for n in names):
                self.add("V1 kept v1 layer in the moment", f"{e.get('name')} ({rec or tex})", "replaced or removed",
                         "FAIL", "V1", sub="existing")

    def check_strips(self):
        for L in self.layers:
            cls, p, a = L.get("class"), self.props(L), self.attrs(L)
            if cls == "Trail":
                lt = float(p.get("Lifetime") or 0)
                self.add("TRAIL Lifetime", fmt(lt), "0.1-0.7 s", "PASS" if 0.1 - 1e-9 <= lt <= 0.7 + 1e-9 else "FAIL",
                         "TRAIL", layer=L, sub="life")
                ws = F.seq_at(p.get("WidthScale"), 1.0, 1.0)
                ok = ws <= 0.1 + 1e-9 or self.has_reason(L, "WidthScale")
                self.add("TRAIL WidthScale end", fmt(ws), "<= 0.1 (or a reason)", "PASS" if ok else "FAIL", "TRAIL",
                         layer=L, sub="width")
                cols = F.colour_keys(p.get("Color"))
                end = cols[-1][1] if cols else "#FFFFFF"
                top = max(F.luma(c) for _, c in cols) if cols else 1.0
                ok = (F.luma(end) <= 0.45 and F.luma(end) <= 0.6 * top + 1e-9) or self.has_reason(L, "Color")
                self.add("TRAIL Color ends dark", f"{end} (luma {fmt(F.luma(end))})", "the tier dark: luma <= 0.45 and "
                         "<= 0.6 x the brightest key", "PASS" if ok else "FAIL", "TRAIL", layer=L, sub="colour")
                f0, f1 = self.aframes.get(L.get("a0")), self.aframes.get(L.get("a1"))
                aspect = (L.get("texture") or {}).get("aspect")
                tl = p.get("TextureLength")
                if f0 and f1 and F.num(aspect) and F.num(tl) and p.get("TextureMode", "Stretch") in ("Static", "Wrap"):
                    band = F.v_len(F.v_sub(f0[0], f1[0]))
                    want = band * float(aspect)
                    ok = abs(tl - want) <= 0.15 * want + 1e-9
                    self.add("TRAIL TextureLength = band x aspect", f"{fmt(tl)} vs {fmt(band)} x {fmt(aspect)} = "
                             f"{fmt(want)}", "+-15 %", "PASS" if ok else "FAIL", "TRAIL", layer=L, sub="length")
                elif p.get("TextureMode", "Stretch") in ("Static", "Wrap"):
                    self.add("TRAIL TextureLength = band x aspect", "texture.aspect unknown", "+-15 %", "N/A", "TRAIL",
                             layer=L, sub="length", note="set texture.aspect (art length / width)")
                win = ("StartDelay" in a or "EndDelay" in a or "Duration" in a)
                steps = ((self.doc.get("firing") or {}).get("contract") or {}).get("steps") or []
                win = win or any(s.get("layer") == L["name"] and "Enabled" in str(s.get("action")) for s in steps)
                self.add("TRAIL Enabled window", "set" if win else "none", "StartDelay/EndDelay (or steps)",
                         "PASS" if win else "FAIL", "TRAIL", layer=L, sub="window")
            elif cls == "Beam":
                c0, c1 = float(p.get("CurveSize0") or 0), float(p.get("CurveSize1") or 0)
                f0, f1 = self.aframes.get(L.get("a0")), self.aframes.get(L.get("a1"))
                seg = p.get("Segments")
                curved = abs(c0) > 1e-9 or abs(c1) > 1e-9
                if curved and f0 and f1:
                    ax0 = [f0[1][0][0], f0[1][1][0], f0[1][2][0]]
                    ax1 = [f1[1][0][0], f1[1][1][0], f1[1][2][0]]
                    dot = F.v_dot(ax0, ax1)
                    dist = F.v_len(F.v_sub(f0[0], f1[0]))
                    if abs(c0) > 1e-9 and abs(c1) > 1e-9:
                        same = (c0 > 0) == (c1 > 0)
                        arc = (not same and dot > 0.5) or (same and dot < -0.5)
                        s_ok = arc or self.has_reason(L, "CurveSize")
                        self.add("BEAM curve sign vs end axes", f"CurveSize {fmt(c0)} / {fmt(c1)}, axes "
                                 f"{'parallel' if dot > 0.5 else 'antiparallel' if dot < -0.5 else 'crossed'}",
                                 "a C-arc: opposite signs on parallel axes, the same sign on antiparallel axes",
                                 "PASS" if s_ok else "FAIL", "BEAM", layer=L, sub="sign", note="section 3 #35")
                    if dist > 1e-6:
                        ratio = max(abs(c0), abs(c1)) / dist
                        self.add("BEAM |CurveSize| vs distance", f"{fmt(ratio)} x {fmt(dist)} studs", "0.67 x for a "
                                 "semicircle", "PASS" if 0.5 <= ratio <= 0.85 or self.has_reason(L, "CurveSize") else
                                 "NEAR", "BEAM", layer=L, sub="curve", note="section 3 #25")
                if F.num(seg):
                    if curved:
                        st = "PASS" if seg >= 50 else ("NEAR" if seg >= 18 else "FAIL")
                        lim = "50-100 curved (>= 18)"
                    else:
                        st = "PASS" if 2 <= seg <= 20 else "NEAR"
                        lim = "10 straight"
                    self.add("BEAM Segments", fmt(seg), lim, st, "BEAM", layer=L, sub="segments")
                tr = F.seq_keys(p.get("Transparency"))
                ends = tr[0][1] >= 0.99 and tr[-1][1] >= 0.99 and len(tr) >= 3
                self.add("BEAM end ramp", f"T {fmt(tr[0][1])} .. {fmt(tr[-1][1])}", "1 at both ends (a 1 % ramp)",
                         "PASS" if ends or self.has_reason(L, "Transparency") else "NEAR", "BEAM", layer=L, sub="ramp",
                         note="section 3 #26")

    def check_ui(self):
        uis = [L for L in self.layers if L.get("class") in UI]
        if not uis:
            return
        for L in uis:
            if L.get("class") == "ImageLabel" or L.get("class") == "Frame":
                z = self.props(L).get("ZIndex")
                self.add("UI numeric ZIndex", str(z), "a number", "PASS" if F.num(z) else "FAIL", "UI", layer=L, sub="z")
        focal = self.meta.get("focal")
        for L in uis:
            if L.get("class") != "ImageLabel":
                continue
            u = L.get("ui") or {}
            c = self.canon(L)
            if L.get("name") == focal or L.get("rank") == "hero":
                # the hero's own stack: its twins, layers declared ui.stackOf it, or its children
                stack = [M for M in uis if M is not L and M.get("class") == "ImageLabel" and
                         (M.get("twinOf") == L["name"] or (M.get("ui") or {}).get("stackOf") == L["name"] or
                          M.get("parent") == L["name"])]
                sr = u.get("startRotation") or [0, 0]
                wob = False
                sk = [k[:2] for k in (u.get("sizeKeysH") or [])][:-1]   # the final shrink is not a wobble
                for (_, a1), (_, b1), (_, c1) in zip(sk, sk[1:], sk[2:]):
                    if b1 > a1 and c1 < b1 and (b1 - c1) / b1 >= 0.1:
                        wob = True
                    if b1 < a1 and c1 > b1 and (c1 - b1) / max(c1, 1e-9) >= 0.1:
                        wob = True
                second = abs(sr[1] - sr[0]) >= 30 or abs(float(u.get("spin_dps") or 0)) > 0 or wob
                ok = len(stack) >= 1 or second
                self.add("UI hero stack", f"{1 + len(stack)} layers; secondary motion {'yes' if second else 'no'}",
                         ">= 2 layers or a random start Rotation, spin or jelly wobble >= 10 %", "PASS" if ok else "FAIL",
                         "UI", layer=L, sub="hero")
            if c == "rays":
                tk = u.get("transparencyKeys")
                op = 1.0 - (min(k[1] for k in tk) if tk else float(self.props(L).get("ImageTransparency", 0) or 0))
                held = 1.0 - (tk[-1][1] if tk else float(self.props(L).get("ImageTransparency", 0) or 0))
                counter = float(u.get("spin_dps") or 0) < 0 or "counter" in f"{L.get('role')} {L.get('name')}".lower()
                over_dim = self.meta.get("dim") is True or self.meta.get("class") == "cinematic"
                if over_dim and u.get("hold"):
                    # PLAYBOOK 3.7: over CandyDim the bright parts carry the read: sheet 1 at T 0.35, sheet 2 at T 0.55
                    if counter:
                        ok, lim = held <= 0.5 + 1e-9 and op <= 0.7 + 1e-9, "the counter sheet holds <= 0.5 (T 0.55)"
                    else:
                        ok, lim = 0.6 - 1e-9 <= held <= 0.7 + 1e-9 and op <= 0.7 + 1e-9, \
                            "over the dim the first sheet holds 0.6-0.7 (T 0.35)"
                    st = "PASS" if ok else "FAIL"
                else:
                    st = "PASS" if op <= 0.7 + 1e-9 else "FAIL"
                    lim = "peak <= 0.7 (over the bright world a held ray above 0.3 is NEAR)"
                    if st == "PASS" and u.get("hold") and op > 0.3 + 1e-9:
                        st = "NEAR"
                self.add("UI ray opacity", f"peak {fmt(op)}, held {fmt(held)}" if u.get("hold") else fmt(op), lim, st,
                         "UI", layer=L, sub="rays")
                sk = u.get("sizeKeysH")
                hero = next((M for M in uis if M.get("name") == focal or M.get("rank") == "hero"), None)
                if sk and self.style == "candy":
                    # the card and its icon cover the middle: what shows is the rim past the hero
                    hk = ((hero or {}).get("ui") or {}).get("sizeKeysH")
                    hero_half = (hk[-1][1] if hk else 1.0) / 2.0
                    frac = float((L.get("texture") or {}).get("visibleFrac") or 0.88)
                    rim = sk[-1][1] / 2.0 * frac - hero_half
                    big = max(k[1] for k in sk)
                    need = 0.45 if counter else 0.6
                    st = "PASS" if rim >= need - 1e-9 and big <= 3.2 + 1e-9 else "FAIL"
                    self.add("UI rays show past the hero", f"rim {fmt(rim)} H past the hero (box {fmt(sk[-1][1])} H, "
                             f"peak {fmt(big)} H)", f">= {need} H past the hero's edge, inside the 3.2 H holder", st,
                             "UI", layer=L, sub="raysize",
                             note="a layer in the FX gui under the card passes behind the card's own text: the 12 px "
                                  "rule does not cap its size (placement.md 6)" if st == "FAIL" else "")
        if "Mythic" in self.tiers:
            rays = [L for L in uis if self.canon(L) == "rays"]
            spins = [float((L.get("ui") or {}).get("spin_dps") or 0) for L in rays if not L.get("tiers") or "Mythic" in L["tiers"]]
            counter = any(s > 0 for s in spins) and any(s < 0 for s in spins)
            if rays:
                self.add("UI Mythic counter layer", f"{len(rays)} ray layers, spins {spins}", "a counter-spinning layer "
                         "(ROLL-SPEC 4.2)", "PASS" if counter else "FAIL", "UI", sub="counter", tier="Mythic")
        if self.style == "candy" and any(self.canon(L) == "rays" for L in uis) and \
                (self.meta.get("dim") is True or self.meta.get("class") == "cinematic"):
            glints = [L for L in uis if self.canon(L) == "glint"]
            kept = [e for e in self.doc.get("existing") or [] if re.search(r"glint|star|twinkle", str(e.get("name")), re.I)]
            self.add("TM3 UI glint tail", f"{len(glints)} glint layers" + (f", existing {kept[0].get('name')}" if kept else ""),
                     "4-6 candy stars blooming 0.9-1.4 H out between 150 and 700 ms (PLAYBOOK 3.7)",
                     "PASS" if glints or kept else "NEAR", "TM3", sub="ui")

    # ---------------------------------------------------------------------------------------------
    # the g2r1 checks: properties and placement the first fresh-agent round got wrong
    # ---------------------------------------------------------------------------------------------
    def pes(self):
        return [L for L in self.layers if L.get("class") == "ParticleEmitter"]

    def check_pieces(self):
        """U2.5 size envelope, TM3 glint tail, CO1 one colour per piece."""
        for L in self.pes():
            c, p, fam = self.canon(L), self.props(L), self.family(L)
            if L.get("twinOf") or L.get("rank") == "hero" or L.get("name") == self.meta.get("focal"):
                continue
            tot = float(self.attrs(L).get("EmitCount") or 0) * self.instances(L)
            many = (fam == "burst" and tot >= 4) or (fam == "loop" and c == "glint")
            if many and (c in PIECES or c == "glint" or (c == "mote" and fam == "burst")):
                env = self.envelope_share(L)
                hard = c in PIECES                         # pieces and streaks FAIL; glints and motes NEAR
                st = "PASS" if env >= F.ENVELOPE_MIN - 1e-9 else ("NEAR" if env >= 0.12 - 1e-9 or not hard else "FAIL")
                self.add("U2.5 Size envelope at the peak key", f"{fmt(env)} x peak", f">= {F.ENVELOPE_MIN} x peak "
                         "(third number of the peak key)", st, "U2.5", layer=L,
                         note="every piece is the same size: write the peak key as [t, Size, envelope]; the rim is "
                              "sized for peak - envelope" if st != "PASS" else "")
            step = float(self.attrs(L).get("EmitDelayStep") or 0)
            if step > 0 and not (c == "glint" and fam == "burst" and float(self.attrs(L).get("EmitCount") or 0) == 1
                                 and self.instances(L) >= 2):
                self.add("TM3 EmitDelayStep is for a glint tail's slots", f"{c}, EmitCount "
                         f"{fmt(self.attrs(L).get('EmitCount') or 0)} x {self.instances(L)}", "a burst glint layer "
                         "with EmitCount 1 on 2-8 slots; every other late look is a Size or Transparency window (TM2)",
                         "FAIL", "TM3", layer=L, sub="stepuse")
            if c == "glint" and fam == "burst" and 3 <= tot <= 12:
                lo, hi = self.life(L)
                ratio = hi / lo if lo > 0 else 0.0
                a, b = F.GLINT_TAIL_SPREAD
                slots = float(self.attrs(L).get("EmitCount") or 0) == 1 and self.instances(L) >= 3
                if step > 0:
                    s0, s1 = F.TAIL_STEP
                    ok = s0 - 1e-9 <= step <= s1 + 1e-9
                    self.add("TM3 glint tail steps its slots", f"EmitDelayStep {fmt(step * 1000)} ms x "
                             f"{self.instances(L)} slots", f"{s0 * 1000:g}-{s1 * 1000:g} ms between two slots, so the "
                             "glints pop one by one in a set order", "PASS" if ok else "FAIL", "TM3", layer=L)
                elif slots:
                    # placed glints: a random Lifetime leaves the order to chance (3 glints land in order in 1 play
                    # of 7) and breaks U2.4; the slots fire in steps instead
                    self.add("TM3 glint tail steps its slots", f"no EmitDelayStep; Lifetime {fmt(ratio)}x "
                             f"({fmt(lo)}-{fmt(hi)} s) on {self.instances(L)} slots", "attributes.EmitDelayStep "
                             f"{F.TAIL_STEP[0]:g}-{F.TAIL_STEP[1]:g} s with Lifetime max / min <= 2",
                             "FAIL" if self.style == "candy" else "NEAR", "TM3", layer=L,
                             note="slot i fires at EmitDelay + i x EmitDelayStep (the builder writes each copy's own "
                                  "EmitDelay); a random Lifetime leaves the order to chance")
                else:
                    st = "PASS" if ratio >= a - 1e-9 else ("NEAR" if ratio >= 2.5 - 1e-9 else "FAIL")
                    self.add("TM3 glint tail Lifetime spread", f"{fmt(ratio)}x ({fmt(lo)}-{fmt(hi)} s)", f"{a:g}-{b:g}x "
                             "(for example 0.27-0.9 s) on a thrown tail, so the glints pop one by one", st, "TM3",
                             layer=L)
                self.tail_follows_hero(L)
            if self.style == "candy" and c in ("glint", "mote", "bits", "streak"):
                cols = sorted({k[1].upper() for k in F.colour_keys(p.get("Color"))})
                rainbow = "rainbow" in f"{L.get('role')} {L.get('name')}".lower()
                if len(cols) > 1 and not rainbow:
                    self.add("CO1 one colour per piece", " -> ".join(k[1] for k in F.colour_keys(p.get("Color"))),
                             "one token over the life (a tier ramp belongs to a label, not to a particle)", "FAIL",
                             "CO1", layer=L)

    def check_hero(self):
        """C1 opaque hero and rings, a ring keeps growing; TM1 the hero's pin."""
        for L in self.pes():
            c, p, fam = self.canon(L), self.props(L), self.family(L)
            hero = L.get("rank") == "hero" or L.get("name") == self.meta.get("focal")
            if L.get("twinOf") or fam != "burst":
                continue
            le = float(p.get("LightEmission", 0) or 0)
            trole = str((L.get("texture") or {}).get("role") or "")
            sticker = trole in F.KIT_OPAQUE or (hero and not trole.startswith("kit.") and c not in SOFT_HERO) or \
                (hero and trole.startswith("kit.x.") and c not in SOFT_HERO and c != "other")
            if (hero or c == "ring") and sticker and c not in SOFT_HERO and le <= 0.3 + 1e-9 and not self.is_ui:
                op = F.peak_opacity(p.get("Transparency"))
                self.add("C1 hero and ring opaque", f"peak opacity {fmt(op)}", ">= 0.9 (Transparency <= 0.1; the "
                         "sheet thins the shape, the engine does not fade it)", "PASS" if op >= 0.9 - 1e-9 else "FAIL",
                         "C1", layer=L, sub="opaque")
            if c == "ring" and p.get("Orientation") != "VelocityPerpendicular":
                ks = F.seq_keys(p.get("Size"), 1.0)
                run, dip = 0.0, 0.0
                for _, v, _e in ks[:-1]:
                    run = max(run, v)
                    if run > 0:
                        dip = max(dip, (run - v) / run)
                last = ks[-1][1] if ks[-1][1] > 0.5 * max(k[1] for k in ks) else ks[-2][1]
                half = F.seq_at(p.get("Size"), 0.5, 1.0)
                grow = last / half - 1.0 if half > 0 else 0.0
                ok = dip <= 0.05 + 1e-9 and grow >= 0.05 - 1e-9
                self.add("C1 ring keeps growing", f"largest dip {dip:.0%}, second half {grow:+.0%}", "dip <= 5 %, "
                         "still growing 5-26 % in the second half", "PASS" if ok else "NEAR", "C1", layer=L, sub="grow")
            if hero and self.style == "candy" and not self.is_antic and c not in ("flash", "lightning"):
                t = L.get("texture") or {}
                edge = t.get("edgeFrames")
                ef = edge.get("first") if isinstance(edge, dict) else None
                sheet = p.get("FlipbookMode") == "OneShot" and p.get("FlipbookLayout") not in (None, "None")
                seed = sheet and ((F.num(ef) and ef <= 0.11 + 1e-9) or (ef is None and t.get("role") in POP_SHEETS))
                op0 = 1.0 - F.seq_at(p.get("Transparency"), 0.0, 0.0)
                span = self.visible_span(L)
                peak = self.peak(L)
                if seed:
                    self.add("TM1 pin: the sheet's seed frame shows", f"opacity {fmt(op0)} at birth", ">= 0.9: a fade-in "
                             "hides the seed and the first visible frame is already large", "PASS" if op0 >= 0.9 - 1e-9
                             else "FAIL", "TM1", layer=L, sub="pin")
                elif span and peak > 0:
                    first = F.seq_at(p.get("Size"), span[0], 1.0) / peak
                    self.add("TM1 pin: first visible Size", f"{fmt(first)} x peak", "<= 1/3 of the peak", "PASS" if
                             first <= 1 / 3 + 0.02 else "FAIL", "TM1", layer=L, sub="pin")

    def check_slots(self):
        """U9.5: few large sprites are placed, not thrown; overlapping slots take a depth step."""
        u = self.view_axis()
        for L in self.pes():
            p, a = self.props(L), self.attrs(L)
            if L.get("twinOf") or not self.is_burst(L):
                continue
            ec = float(a.get("EmitCount") or 0)
            n = self.instances(L)
            tot = ec * n
            s = self.peak(L)
            sp = F.rng(p.get("Speed"), (0, 0))
            vmax = max(abs(sp[0]), abs(sp[1]))
            sa = p.get("SpreadAngle") or {}
            spread = max(abs(sa.get("x", 0)), abs(sa.get("y", 0))) if isinstance(sa, dict) else 0.0
            on_volume = any(part is not None and max(part.get("size") or [0]) > 2 * s for _, _, _, part in
                            self.parent_frames(L))
            faint = F.peak_opacity(p.get("Transparency")) <= 0.5 + 1e-9
            chance = ec >= 2 and not faint and ((vmax > 0.1 and spread >= 45) or on_volume)
            if chance and 2 <= tot <= F.SLOT_MAX and s >= 0.75 - 1e-9 and p.get("Orientation") != "VelocityPerpendicular":
                st = "FAIL" if s >= F.SLOT_BIG_SIZE - 1e-9 else "NEAR"
                self.add("U9.5 few large sprites take slots", f"{fmt(tot)} sprites of Size {fmt(s)} thrown by "
                         f"{'SpreadAngle ' + fmt(spread) if vmax > 0.1 else 'a volume'}", "one attachment per sprite "
                         f"(EmitCount 1 each) from Size {F.SLOT_BIG_SIZE:g}", st, "U9.5", layer=L, sub="slots",
                         note="set the places: attachments at angular steps round the subject with a small jitter "
                              "(Speed 0-3); chance stacks them or drops them on the prize")
            fr = [(nm, pos) for nm, pos, _, part in self.parent_frames(L) if part is None]
            if len(fr) >= 2:
                worst = None
                for i, (na, pa) in enumerate(fr):
                    for nb, pb in fr[i + 1:]:
                        d = F.v_sub(pb, pa)
                        depth = F.v_dot(d, u)
                        flat = F.v_len(F.v_sub(d, F.v_scale(u, depth)))
                        if flat < 1.5 * s and abs(depth) < 0.04:
                            worst = worst or (na, nb, flat)
                if worst:
                    self.add("U9.5 overlapping slots take a depth step", f"{worst[0]} and {worst[1]} are {fmt(worst[2])} "
                             f"studs apart at one depth (drawn {fmt(2 * s)} wide)", "0.05-0.1 studs toward the camera "
                             "between copies that overlap", "FAIL", "U9.5", layer=L, sub="depth",
                             note="one emitter draws its copies in an order the engine picks: set it by the "
                                  "attachment's offset along the view axis")

    def check_loops(self):
        """C2 twinkle shape, TM5 out of step."""
        loops = [L for L in self.pes() if self.is_loop(L) and not L.get("twinOf")]
        if not loops or self.is_antic:
            return
        for L in loops:
            c, p = self.canon(L), self.props(L)
            lo, hi = self.life(L)
            if c == "glint":
                held = self.held_share(L)
                ks = F.seq_keys(p.get("Size"), 1.0)
                pk = max(k[1] for k in ks)
                blink = any(k[1] <= 0.4 * pk + 1e-9 and any(a[1] >= 0.8 * pk for a in ks[:i]) and
                            any(b[1] >= 0.8 * pk for b in ks[i + 1:]) for i, k in enumerate(ks))
                sq = p.get("Squash")
                blink = blink or (sq is not None and max(abs(k[1]) for k in F.seq_keys(sq)) >= 1.0)
                st = "PASS" if blink or held <= 0.4 + 1e-9 else ("NEAR" if held <= F.TWINKLE_HOLD_MAX + 1e-9 else "FAIL")
                self.add("C2 a loop glint twinkles", f"holds >= 0.8 x peak for {held:.2f} of its life"
                         f"{', with a blink' if blink else ''}", f"<= {F.TWINKLE_HOLD_MAX} (library median 0.20), or a "
                         "blink: a dip to <= 0.4 x peak between two highs, or a Squash blink", st, "C2", layer=L)
            if c in ("glint", "mote") and lo > 0:
                ratio = hi / lo
                st = "PASS" if ratio >= 1.85 - 1e-9 else ("NEAR" if ratio >= 1.5 - 1e-9 else "FAIL")
                self.add("TM5 Lifetime randomised", f"max / min {fmt(ratio)} ({fmt(lo)}-{fmt(hi)} s)", ">= 1.85 "
                         "(+-30 %; U2.4 caps it at 2)", st, "TM5", layer=L, sub="spread")
        if len(loops) >= 2:
            clocks = {(self.life(L), float(self.props(L).get("TimeScale", 1) or 1)) for L in loops}
            self.add("TM5 two clocks", f"{len(clocks)} different Lifetime / TimeScale pairs", ">= 2", "PASS" if
                     len(clocks) >= 2 else "NEAR", "TM5", sub="clocks")

    def check_gather(self):
        """U3.4c: a converging mover arrives at the core, and the gather comes from all round."""
        u = self.view_axis()
        solids = self.solids()
        angles = []
        for L in self.pes():
            p = self.props(L)
            sp = F.rng(p.get("Speed"), (5, 5))
            vmax = max(abs(sp[0]), abs(sp[1]))
            text = " ".join(str(x) for x in (L.get("role"), L.get("name"), L.get("about", "")))
            conv = L.get("motion") == "converge" or (vmax > 0.1 and (bool(CONVERGE.search(text)) or
                                                                      p.get("ShapeInOut") == "Inward"))
            if not conv or vmax <= 0.1:
                continue
            on_part = any(part is not None for _, _, _, part in self.parent_frames(L))
            if sp[1] < 0 and on_part:
                angles.append(None)           # negative Speed on a Part surface: every face gathers
                continue
            lo, hi = self.life(L)
            drag = float(p.get("Drag") or 0)
            vmin = min(abs(sp[0]), abs(sp[1]))

            def travel(v, t, model):
                if drag <= 1e-9:
                    return v * t
                if model == "exp":
                    return v / drag * (1 - math.exp(-drag * t))
                return v / (drag * math.log(2)) * (1 - 2 ** (-drag * t))
            for nm, pos, _, part in self.parent_frames(L):
                dist = F.v_len(pos)
                core = max((float(s.get("radius") or 0) for s in solids if F.v_len(F.v_sub(s.get("center") or [0, 0, 0],
                                                                                         [0, 0, 0])) < 1e-6), default=0.0)
                way = max(dist - core, 0.0)
                if way < 0.5:
                    continue
                short = min(travel(vmin, lo, "exp"), travel(vmin, lo, "half"))
                far = max(travel(vmax, hi, "exp"), travel(vmax, hi, "half"))
                ok = short >= 0.8 * way - 1e-9
                st = "PASS" if ok and far <= 1.3 * dist + 1e-9 else ("FAIL" if not ok else "NEAR")
                self.add("U3.4c the gather arrives", f"{nm}: travels {fmt(short)}-{fmt(far)} of {fmt(way)} studs to "
                         f"the core (Drag {fmt(drag)})", "0.8 x the way (shortest) to 1.3 x the distance (longest), "
                         "both Drag readings", st, "U3.4c", layer=L, sub="arrive",
                         note="it parks short of the core: lower the Drag (a gather does not brake) or lengthen the "
                              "life, and let Size reach 0 at the core" if not ok else "")
                flat = F.v_sub(pos, F.v_scale(u, F.v_dot(pos, u)))
                if F.v_len(flat) > 1e-6:
                    right = F.v_norm(F.v_cross([0.0, 1.0, 0.0], u)) if abs(u[1]) < 0.99 else [1.0, 0.0, 0.0]
                    up = F.v_cross(u, right)
                    angles.append(math.degrees(math.atan2(F.v_dot(flat, up), F.v_dot(flat, right))) % 360.0)
        if not angles or None in angles:
            return
        a = sorted(angles)
        gaps = [(b - c) % 360.0 for c, b in zip(a, a[1:] + [a[0] + 360.0])]
        gap = max(gaps) if len(a) > 1 else 360.0
        st = "PASS" if gap <= F.GATHER_GAP_MAX + 1e-9 else ("NEAR" if gap <= 150 + 1e-9 else "FAIL")
        self.add("U3.4c the gather comes from all round", f"{len(a)} directions, largest empty sector {fmt(gap)} deg",
                 f"<= {F.GATHER_GAP_MAX:g} deg", st, "U3.4c", sub="round",
                 note="two facing fans read as two bundles on one line: add gates in the empty sectors, or gather "
                      "from a Part surface with negative Speed" if st != "PASS" else "")

    def check_anticipation(self):
        """TM4: an anticipation builds to R (the reward band TM1 and the beat rule U10.3 do not apply to it)."""
        if not self.is_antic or self.is_ui:
            return
        ev = self.meta.get("event") or {}
        lead = ev.get("lead_ms")
        if not F.num(lead):
            self.add("TM4 lead time", "meta.event.lead_ms missing", "300-800 ms: the effect fires at R - lead_ms",
                     "FAIL", "TM4", sub="lead")
            return
        per = ev.get("tierLead_ms") if isinstance(ev.get("tierLead_ms"), dict) else {}
        runs = [(T, float(per[T])) for T in self.tiers if F.num(per.get(T))] or [(None, float(lead))]
        for T, ms in runs:
            self.anticipation_at(ms, T)

    def anticipation_at(self, lead, T):
        """TM4 for one lead time (a tier's own lead from meta.event.tierLead_ms, with that tier's props)."""
        view = F.tier_view(self.doc, T) if T else self.doc
        layers = [L for L in view.get("layers") or [] if isinstance(L, dict) and L.get("class") == "ParticleEmitter"]
        self.add("TM4 lead time", f"{fmt(lead)} ms", "300-800 ms (TM4 300-600; the Candy tease 600 / 800)",
                 "PASS" if 300 - 1e-9 <= lead <= 800 + 1e-9 else "FAIL", "TM4", sub="lead", tier=T)
        steps = ((self.doc.get("firing") or {}).get("contract") or {}).get("steps") or []
        half = lead / 2.0
        mass2 = [0.0, 0.0]                       # count x Size^2 whose middle of life falls before / after lead / 2
        ends, live = [], 0.0

        def stream(rate, a0, a1, mass):
            mass2[0] += rate * max(0.0, min(a1, half) - min(a0, half)) / 1000.0 * mass
            mass2[1] += rate * max(0.0, max(a1, half) - max(a0, half)) / 1000.0 * mass
        for L in layers:
            if L.get("twinOf"):
                continue
            p, a = self.props(L), self.attrs(L)
            lo, hi = self.life(L)
            span = self.visible_span(L) or (0.0, 1.0)
            mass = self.peak(L) ** 2
            shift = 500.0 * (lo + hi) / 2 * (span[0] + span[1])
            rate = float(p.get("Rate") or 0) * self.instances(L)
            if self.is_burst(L):
                d = 1000.0 * float(a.get("EmitDelay") or 0)
                n = float(a.get("EmitCount") or 0) * self.instances(L)
                dur = 1000.0 * float(a.get("EmitDuration") or 0)
                if n > 0:
                    mass2[0 if d + shift < half else 1] += n * mass
                    ends.append((d + 1000.0 * hi * span[1], L["name"]))
                    live += n
                if dur > 0 and rate > 0:             # a spurt: Rate on for EmitDuration after EmitDelay
                    stream(rate, d + shift, d + dur + shift, mass)
                    ends.append((d + dur + 1000.0 * hi * span[1], L["name"]))
                    live += rate * min(dur / 1000.0, hi)
            elif self.is_loop(L):
                on = [float(s.get("t_ms", 0)) for s in steps if s.get("layer") == L["name"] and
                      re.search(r"Enabled\s*=\s*true", str(s.get("action")))]
                off = [float(s.get("t_ms", 0)) for s in steps if s.get("layer") == L["name"] and
                       re.search(r"Enabled\s*=\s*false", str(s.get("action")))]
                t0 = min(on) if on else 0.0
                if not off:
                    self.add("TM4 the loop stops before R", "no stop time", "a spurt (fire.mode spurt: Rate for "
                             f"EmitDuration after EmitDelay) that ends at R - Lifetime ({fmt(lead - 1000.0 * hi)} ms), "
                             "so the last particle dies on R", "FAIL", "TM4", layer=L, sub="stop", tier=T)
                    continue
                t1 = max(off)
                stream(rate, t0 + shift, t1 + shift, mass)
                ends.append((t1 + 1000.0 * hi * span[1], L["name"]))
                live += rate * hi
        if ends:
            last = max(ends)
            over = [f"{n} at {fmt(t)}" for t, n in ends if t > lead + 35]
            ok = not over and last[0] >= lead - 35 - 1e-9
            self.add("TM4 ends on R", f"last particle dies at {fmt(last[0])} ms ({last[1]})", f"{fmt(lead)} +- 35 ms; "
                     "no layer past R", "PASS" if ok else "FAIL", "TM4", sub="end", tier=T,
                     note=("past R: " + ", ".join(over)) if over else ("the build-up is empty before R: fire the last "
                                                                       "wave later" if not ok else ""))
        first, second = mass2
        ok = second >= first - 1e-9 and second > 0
        self.add("TM4 the build-up builds", f"first half mass {fmt(first)}, second half {fmt(second)} (count x Size^2)",
                 "second half >= first half: the hero last, the waves growing", "PASS" if ok else "FAIL", "TM4",
                 sub="build", tier=T, note="" if ok else "a burst at the trigger that fades is a reward shape (TM1); "
                                                         "an anticipation rises to R")
        self.add("TM4 live particles", fmt(live), "<= 20", "PASS" if live <= 20 + 1e-9 else "FAIL", "TM4", sub="live",
                 tier=T)

    def check_solid_cover(self):
        """L4: around a solid prize the effect frames it."""
        for s in self.solids():
            rs = float(s.get("silhouette") or s.get("radius") or 0)
            c0 = s.get("center") or [0, 0, 0]
            for L in self.pes():
                p, c = self.props(L), self.canon(L)
                o = self.origin(L)
                if not o or not self.inside(o[0], s) or L.get("twinOf"):
                    continue
                size = self.peak(L)
                z = float(p.get("ZOffset", 0) or 0)
                if 2 * size / F.H <= F.SMALL_IN_FRONT_H + 1e-9 and c in ("glint", "mote"):
                    continue
                sp = F.rng(p.get("Speed"), (0, 0))
                vmin, vmax = min(abs(sp[0]), abs(sp[1])), max(abs(sp[0]), abs(sp[1]))
                lo, hi = self.life(L)
                if vmax > 0.1 and p.get("Orientation") != "VelocityPerpendicular":
                    drag = float(p.get("Drag") or 0)
                    spawn = 0.0
                    for _, pos, _, part in self.parent_frames(L):
                        if part is not None and p.get("ShapeStyle") == "Surface" and part.get("size"):
                            spawn = min(part["size"]) / 2.0
                        spawn += F.v_len(F.v_sub(pos, c0))
                        break
                    rest = spawn + (vmin / drag if drag > 0 else vmin * lo)
                    need = rs + size
                    self.add("L4 pieces rest outside the solid", f"rest {fmt(rest)} studs from {s.get('name')} "
                             "(shortest reading)", f">= {fmt(need)} (silhouette {fmt(rs)} + half a sprite)",
                             "PASS" if rest >= need - 1e-9 else "FAIL", "L4", layer=L, sub="rest",
                             note="" if rest >= need - 1e-9 else "no Speed fixes this from a point inside the solid: "
                                  "emit from a shell Part round it (Shape Box or Sphere, Surface, Outward)")
                    continue
                if z <= 1e-9:
                    continue                                   # behind: the solid hides its middle
                if self.is_loop(L):
                    self.add("L4 in front of the solid", f"{fmt(2 * size / F.H)} H drawn at Z {fmt(z)} on "
                             f"{s.get('name')}", f"only glints and motes <= {F.SMALL_IN_FRONT_H} H sit over the subject; "
                             "a loop sits beside or round it", "FAIL", "L4", layer=L, sub="front",
                             note="put the host on the solid's edges or round it (a shell or edge boxes, Z 0.6-1, "
                                  "LockedToPart), never on its faces")
                    continue
                if 1000.0 * hi <= F.HOLLOW_BY_MS + 1e-9:
                    continue                                   # a pin or flash: gone by 200 ms
                frac = float((L.get("texture") or {}).get("visibleFrac") or 0.9)
                off = F.v_len(F.v_sub(o[0], c0))
                worst = 0.0
                for t in (max(F.HOLLOW_BY_MS / (1000.0 * hi), 0.0), 0.5, 0.8):
                    if 1.0 - F.seq_at(p.get("Transparency"), t, 0.0) <= 0.05:
                        continue
                    sz = F.seq_at(p.get("Size"), t, 1.0)
                    inner, outer = self.hole_at(L, t) * sz, frac * sz
                    hit = n = 0
                    for i in range(-10, 11):
                        for j in range(-10, 11):
                            x, y = rs * i / 10.0, rs * j / 10.0
                            if x * x + y * y > rs * rs:
                                continue
                            n += 1
                            r = math.hypot(x, y - off)
                            hit += inner <= r <= outer
                    worst = max(worst, hit / n if n else 0.0)
                self.add("L4 the solid stays visible", f"covers {worst:.0%} of {s.get('name')} after "
                         f"{F.HOLLOW_BY_MS:g} ms", "<= 30 % (a sprite hollow past the silhouette, a place clear of the "
                         "solid, or Z <= 0)", "PASS" if worst <= 0.30 + 1e-9 else "FAIL", "L4", layer=L, sub="cover",
                         note="" if worst <= 0.30 + 1e-9 else f"texture.hole x Size must reach the silhouette "
                              f"({fmt(rs)} studs): a hero round a prize is drawn outside it, not on its faces")

    def check_scene(self):
        """X5 free band and places, U9.4 moving anchor, X1 default-look effects of the scene, R4 preload."""
        contract = (self.doc.get("firing") or {}).get("contract") or {}
        steps = contract.get("steps") or []
        if self.style == "candy":
            pre = bool(contract.get("preload")) or any("preload" in str(s.get("action", "")).lower() for s in steps)
            self.add("R4 preload in the firing contract", "set" if pre else "missing", "contract.preload "
                     "(FxPlayer.preload({name}) once at start)", "PASS" if pre else "FAIL", "R4")
        for e in self.doc.get("existing") or []:
            if not self.scene and e.get("status") == "kept" and DEFAULT_LOOK.search(str(e.get("name"))):
                self.add("X1 default-look effect kept in the moment", str(e.get("name")), "removed, replaced, or "
                         "paused with a contract step", "FAIL", "X1", sub="kept")
        anchor = self.doc.get("anchor") or {}
        base = F.SCENES.get(anchor.get("ref")) if self.style == "candy" else None
        if base and self.is_card:
            self.add("X5 scene rules", f"a starter card at {anchor.get('ref')}", "run on the copy (free band, solid, "
                     "moving anchor, the scene's own effects)", "N/A", "X5", note="copy the card out of templates/ "
                     "and fit it to the scene: placement.md 12")
        sc = self.scene
        if not sc or self.is_ui:
            return
        ex = self.doc.get("existing") or []
        for name in sc.get("defaultLook") or ():
            hit = [e for e in ex if name.lower() in str(e.get("name", "")).lower()]
            paused = [e for e in hit if e.get("status") == "paused"]
            st, note = "PASS", ""
            if not hit:
                st, note = "FAIL", "list it in `existing` as removed, replaced or paused"
            elif any(e.get("status") == "kept" for e in hit):
                st, note = "FAIL", "a kept default-look emitter is a second effect in the moment"
            elif paused and not any(name.lower() in str(s.get("action", "")).lower() or
                                    name.lower() in str(s.get("layer", "")).lower() for s in steps):
                st, note = "FAIL", "paused needs a contract step that names it (pause at the trigger, resume after)"
            self.add(f"X1 the scene's {name}", ", ".join(f"{e.get('name')}: {e.get('status')}" for e in hit) or
                     "not listed", "removed, replaced or paused", st, "X1", sub=name, note=note)
        if sc.get("moves"):
            rides = anchor.get("kind") == "follow" or bool(anchor.get("follows"))
            facing = (self.doc.get("host") or {}).get("facing")
            ok = rides and facing in ("world", "camera")
            self.add("U9.4 the anchor rides the scene", f"anchor kind {anchor.get('kind')}, follows "
                     f"{anchor.get('follows')}, host facing {facing}", "kind follow (or `follows`) with the host facing "
                     "world or camera", "PASS" if ok else "FAIL", "U9.4",
                     note="" if ok else sc["moves"] + ": a world host at the rest centre is left behind; a host "
                          "facing the anchor would spin with it")
        if anchor.get("freeBand") or sc.get("freeBand"):
            for L in self.pes():
                r = self.dir_reach(L)
                if not r or L.get("twinOf"):
                    continue
                lo_b, hi_b, end, brief = self.band_of(L)
                down, up = -r["down"], r["up"]
                ok = down >= lo_b - 0.05 and up <= hi_b + 0.05
                if brief:
                    which = (f"the brief band: gone by {fmt(end)} ms <= {fmt(self.brief_ms())} ms, so it may cover the "
                             "ROLL / PET SHOP signs; the roller's tag under it, the top bar over it")
                else:
                    which = (f"the free band, {sc['name']}: the roller's tag under it, the sign over it" +
                             (f"; alive to {fmt(end)} ms" if end is not None else "; a loop"))
                note = ""
                if not ok:
                    note = ("the band limits height, not width: keep the tier's size with a wide low shape (a hollow "
                            "hero behind the solid whose texture.ink up / down are under 1, side wings, pieces sent "
                            "sideways); a smaller sprite is the answer at Press and Common only (K6, placement.md 12)")
                    if down < lo_b - 0.05:
                        note = "under the band's floor (the roller's RollTag, the odds text): no layer goes there; " + note
                    elif not brief and self.brief_band() and up <= float(self.brief_band()[1]) + 0.05:
                        note = (f"or end the layer's whole life by {fmt(self.brief_ms())} ms (EmitDelay + Lifetime "
                                "max / TimeScale): the brief band then holds it; " + note)
                self.add("X5 free band", f"ink from {fmt(down)} to {fmt(up)} studs of the anchor", f"{fmt(lo_b)} .. "
                         f"+{fmt(hi_b)} ({which})", "PASS" if ok else "FAIL", "X5", layer=L, sub="band", note=note)
        modes = sc.get("modes")
        if modes:
            listed = anchor.get("modes")
            if not listed:
                self.add("X5 places of the anchor", "anchor.modes missing", "the places the effect plays in: " +
                         ", ".join(modes), "FAIL", "X5", sub="modes")
                listed = []
            half = [c / 2.0 for c in sc["canvas"]]
            margin = float(sc["margin"])
            for m in listed:
                for side in modes.get(m, ()):
                    worst, who = -1e9, None
                    for L in self.pes():
                        r = self.dir_reach(L)
                        if not r or L.get("twinOf") or (L.get("places") and m not in L["places"]):
                            continue
                        past = r[side] - (half[0] if side in ("left", "right") else half[1])
                        if past > worst:
                            worst, who = past, L
                    if who is not None:
                        self.add(f"X5 place `{m}`: reach past the canvas, {side}", f"{fmt(worst)} studs",
                                 f"<= {margin:g} (the place is built at the minimum gap: 12 px at 1080p, 4 px on a "
                                 "phone, at any camera)", "PASS" if worst <= margin + 1e-9 else "FAIL", "X5", layer=who,
                                 sub=f"{m}-{side}",
                                 note="" if worst <= margin + 1e-9 else "ScreenFit leaves no room on this side: give "
                                      f"the layer `places` without `{m}` and a second layer (or slot set) that keeps "
                                      f"this side clear, or drop `{m}` from anchor.modes and say the effect does not "
                                      "play there")
            if sc.get("tiers"):
                own = [t for t in (self.meta.get("tiers") or []) if t != "all"] or \
                    ([self.meta["tier"]] if self.meta.get("tier") else [])
                ok = bool(own) and set(own) <= set(sc["tiers"])
                self.add("X5 the anchor's tiers", ", ".join(own) or "tier-less (the lowest tier's caps)",
                         f"{' / '.join(sc['tiers'])}: {sc['name']} exists only at these tiers", "PASS" if ok else "FAIL",
                         "X5", sub="tiers",
                         note="" if ok else "declare the tiers the anchor plays at: the Common caps (350 ms visible, "
                              "0 % white) do not apply there, and they force cuts and tints the effect does not need")

    def stop_ms(self, L):
        """ms of effect time when the contract stops a layer for good: its last Enabled step (by t_ms) sets
        Enabled = false and an Enabled = true step comes before it. None when it is never stopped: no off step, an
        on step after the last off, or a reset to false with no start before it (never counted as a stop)."""
        steps = ((self.doc.get("firing") or {}).get("contract") or {}).get("steps") or []
        mine = [s for s in steps if s.get("layer") == L.get("name")]
        mine = sorted((s for s in mine if ENABLED_OFF.search(str(s.get("action", ""))) or
                       ENABLED_ON.search(str(s.get("action", "")))), key=lambda s: float(s.get("t_ms", 0)))
        if not mine or not ENABLED_OFF.search(str(mine[-1].get("action", ""))):
            return None
        if not any(ENABLED_ON.search(str(s.get("action", ""))) for s in mine[:-1]):
            return None
        return float(mine[-1].get("t_ms", 0))

    def life_end_ms(self, L):
        """ms of effect time when a ParticleEmitter's last particle is gone: its last emission (EmitDelay, its
        stepped slots, a spurt's EmitDuration, the contract's Emit steps, a loop's stop: stop_ms) + Lifetime max /
        TimeScale (particles age in particle time: Lifetime 0.45 at TimeScale 0.5 lives 900 ms on the clock). None
        for a loop that never stops, a frozen layer (TimeScale <= 0) or another class."""
        if L.get("class") != "ParticleEmitter":
            return None
        a = self.attrs(L)
        ts = self.props(L).get("TimeScale", 1)
        ts = float(ts) if F.num(ts) else 1.0
        if ts <= 0:
            return None
        hi = 1000.0 * self.life(L)[1] / ts
        steps = ((self.doc.get("firing") or {}).get("contract") or {}).get("steps") or []
        mine = [s for s in steps if s.get("layer") == L.get("name")]
        ends = [float(s.get("t_ms", 0)) + hi for s in mine if EMIT_RE.search(str(s.get("action", "")))]
        if self.is_burst(L):
            d = 1000.0 * (float(a.get("EmitDelay") or 0) + float(a.get("EmitDuration") or 0) +
                          float(a.get("EmitDelayStep") or 0) * max(0, self.instances(L) - 1))
            ends.append(d + hi)
        elif self.is_loop(L):
            off = self.stop_ms(L)
            if off is None:
                return None
            ends.append(off + hi)
        return max(ends) if ends else None

    def drawn_end_ms(self, L):
        """ms of effect time when a drawn layer of any class is gone: a ParticleEmitter by life_end_ms, a Beam at its
        stop (stop_ms), a Trail at its stop + its Lifetime (default 2 s). None (unknown, so alive) for every other
        drawn class; Lights draw no ink (0)."""
        cls = L.get("class")
        if cls == "Lights":
            return 0.0
        if cls == "ParticleEmitter":
            return self.life_end_ms(L)
        if cls not in ("Beam", "Trail"):
            return None
        off = self.stop_ms(L)
        if off is None:
            return None
        lt = self.props(L).get("Lifetime", 2.0) if cls == "Trail" else 0.0
        return off + 1000.0 * (float(lt) if F.num(lt) else 2.0)

    def sign_cover_ok(self):
        """candy.md 3 [Choice] 2026-10-03: the user allowed a short BURST to cover the ROLL / PET SHOP signs. Only a
        reward or cinematic burst at R may (floor_kind 'reward'); a build-up, a loop, a card or UI never does, so a
        roll covers the signs once, for at most briefMs."""
        return self.style == "candy" and self.floor_kind() == "reward"

    def brief_band(self):
        if not self.scene or not self.sign_cover_ok():
            return None
        return self.scene.get("briefBand")

    def brief_ms(self):
        return float((self.scene or {}).get("briefMs") or F.SIGN_BRIEF_MS)

    def band_of(self, L):
        """X5 (lo, hi, end_ms, brief): the band a layer is held to. In a reward / cinematic burst (sign_cover_ok), a
        layer whose whole visible life ends by the scene's briefMs takes its briefBand (candy.md 3); the hop of a
        reward at R comes off either top."""
        sc, anchor = self.scene or {}, self.doc.get("anchor") or {}
        band = anchor.get("freeBand") or sc.get("freeBand")
        end = self.life_end_ms(L)
        brief = bool(self.brief_band()) and end is not None and end <= self.brief_ms() + 1e-6
        if brief:
            band = self.brief_band()
        lo_b, hi_b = float(band[0]), float(band[1])
        origin = (self.meta.get("event") or {}).get("origin")
        if sc.get("hop") and origin in ("R", "Rolled") and not self.is_antic and \
                (anchor.get("kind") == "follow" or anchor.get("follows")):
            hi_b -= float(sc["hop"])            # a reward at R rides the hop: that much less room under the sign.
                                                # An anticipation ends on R, before the hop: it keeps the whole band
        return lo_b, hi_b, end, brief

    def sign_brief(self, curve, name=""):
        """candy.md 3 [Choice] 2026-10-03: why ink over the sign keep-out `name` is the allowed brief cover, or None.
        Only a reward / cinematic burst may cover a sign (sign_cover_ok). The sim reports a keep-out's worst frame
        only, so the cover counts as early (1) when no frame after SIGN_BRIEF_MS has ink, or (2) for a sign wholly
        over the free band (the ROLL sign: SIGN_ABOVE_BAND) when every layer of every class alive after it holds the
        free band, which clears that sign by the 12 px margin. The band limits height only, so (2) never clears a
        sign beside the dice (the PET SHOP sign): there the sim's last ink must be by SIGN_BRIEF_MS."""
        if not self.sign_cover_ok():
            return None
        lim = F.SIGN_BRIEF_MS
        seen = [c["t_ms"] for c in curve or [] if c.get("coverage", 0) > 0]
        if seen and max(seen) <= lim + 1e-6:
            return f"early only: the last ink is at {fmt(max(seen))} ms (<= {lim:g} ms), a brief cover of a sign"
        if not self.brief_band() or not F.SIGN_ABOVE_BAND.search(str(name)):
            return None
        ends = []
        for L in self.layers:
            if L.get("twinOf") or L.get("class") == "Lights":
                continue
            if L.get("class") != "ParticleEmitter":
                end = self.drawn_end_ms(L)          # no reach model for this class: it must be gone in time
                if end is None or end > lim + 1e-6:
                    return None
                ends.append(end)
                continue
            r = self.dir_reach(L)
            if not r:
                continue
            lo_b, hi_b, end, brief = self.band_of(L)
            if brief:
                ends.append(end)
            elif r["up"] > hi_b + 0.05 or -r["down"] < lo_b - 0.05:
                return None
        if not ends:
            return None
        return (f"early only: every layer alive after {lim:g} ms holds the free band under the sign; the cover comes "
                f"from layers gone by {fmt(max(ends))} ms (at most {fmt(max(ends))} ms of cover)")

    def check_unknowns(self):
        need = self.needed_unknowns()
        have = {u.get("id"): u for u in self.doc.get("unknowns") or []}
        missing = sorted(i for i in need if i not in have)
        self.add("UNK auto-derived unknowns listed", f"{len(need)} needed, {len(missing)} missing", "all listed with a "
                 "fallback", "FAIL" if missing else "PASS", "UNK", note="missing " + ", ".join(missing) if missing else "")
        return need

    def check_restraint(self, T):
        try:
            if str(F.ART_SCRIPTS) not in sys.path:
                sys.path.insert(0, str(F.ART_SCRIPTS))
            import vfxcheck  # noqa: E402
        except Exception as e:
            self.add("RESTRAINT vfxcheck", "not run", "", "N/A", "RESTRAINT", note=f"cannot import vfxcheck: {e}")
            return
        keep = {"R3": "R3 hierarchy", "R6": "R6 colour", "R7": "R7 glow", "R13": "R13 photosafe", "R15": "R15 blend",
                "R16": "R16 reduced motion", "R23": "R23 lint"}
        retired = {"R1": "use meta.job", "R2": "use U12.1", "R5": "use U12.2 (PLAYBOOK budget, S5 item 7)",
                   "R8": "use U10.3 and PLAYBOOK 6.4 visible times", "R9": "use U10.4", "R12": "use U12.2",
                   "R0": "proxy internals", "T10": "texture gates run on the kit PNGs", "T13": "texture gates run on the "
                   "kit PNGs", "T7": "texture gates run on the kit PNGs", "R10": "no dim layer here",
                   "R22": "retired 2026-10-02: a spectator hero capped at opacity 0.8 contradicts PLAYBOOK C1 / 2.6 "
                          "(a see-through sticker); a spectator burst is quieter by size and count, and C1 keeps the "
                          "hero opaque"}
        with tempfile.TemporaryDirectory(prefix="fxlint_") as td:
            for i, proxy in enumerate(fxconvert.to_old(self.doc, T if self.style == "candy" else None)):
                if not proxy.get("layers"):
                    continue
                pp = Path(td) / f"proxy{i}.json"
                F.dump_json(proxy, pp)
                try:
                    res = vfxcheck.check_recipe(pp, frames={})
                except Exception as e:
                    self.add("RESTRAINT vfxcheck", "error", "", "N/A", "RESTRAINT", note=f"{type(e).__name__}: {e}", tier=T)
                    continue
                for r in res["results"]:
                    gid = r["gate"].split()[0]
                    label = f"RESTRAINT {r['gate']} ({proxy.get('scene')})"
                    if gid in retired:
                        continue
                    if gid not in keep and not gid.startswith("R6"):
                        continue
                    st = "N/A" if r["ok"] is None else ("PASS" if r["ok"] else "FAIL")
                    if st == "PASS" and r.get("near"):
                        st = "NEAR"
                    note = (r.get("note") or "")[:160]
                    if gid == "R3" and st == "FAIL" and proxy.get("scene") == "ui":
                        rays = {L["name"] for L in self.layers if self.canon(L) == "rays"}
                        probs = [x for x in str(r.get("note") or "").split("; ") if x]
                        ms = [re.match(r"(\w+?)(?:_\d+)? (?:tint-texture backdrop opacity|backdrop mass)", x)
                              for x in probs]
                        if probs and all(m and m.group(1) in rays for m in ms):
                            st = "NEAR"
                            note = ("rays under the card are judged by the `UI ray opacity` and `UI rays show past "
                                    "the hero` rows (PLAYBOOK 3.7), not by backdrop mass: " + note)[:240]
                    self.add(label, str(r.get("value", ""))[:70], str(r.get("limit", ""))[:70], st, gid,
                             note=note, tier=T if self.style == "candy" else None)

    # ---------------------------------------------------------------------------------------------
    # the g2r2 checks: what the second fresh-agent round got wrong while every older row passed
    # ---------------------------------------------------------------------------------------------
    def hero_parts(self, view=None):
        """The hero element: the focal particle layer and every layer declared partOf it."""
        focal = self.meta.get("focal")
        layers = (view or self.doc).get("layers") or []
        return [L for L in layers if isinstance(L, dict) and L.get("class") == "ParticleEmitter" and
                (L.get("name") == focal or L.get("partOf") == focal)]

    def element_width(self, layers):
        """Drawn width (studs) of an element: from its leftmost to its rightmost ink over every slot and part."""
        left = right = None
        for L in layers:
            r = self.dir_reach(L)
            if r:
                left = r["left"] if left is None else max(left, r["left"])
                right = r["right"] if right is None else max(right, r["right"])
        return None if left is None else max(left + right, 0.0)

    def floor_kind(self):
        """Which K6 floor a recipe takes: 'anticipation', 'reward', or None (cards, loops, UI, feedback)."""
        if self.style != "candy" or self.is_card or self.is_ui or self.meta.get("kind") != "burst":
            return None
        if self.is_antic:
            return "anticipation"
        return "reward" if self.meta.get("class") in ("reward", "cinematic") else None

    def check_tier_floor(self, T):
        """K6: the tier shows. The free band and the mass cap change a hero's shape; they never shrink its tier."""
        kind = self.floor_kind()
        if not kind or not T:
            return
        view = F.tier_view(self.doc, T)
        floor = F.TIER_FLOOR_WIDTH[kind].get(T)
        hero = self.hero_parts(view)
        w = self.element_width(hero) if hero else None
        if floor and w is not None:
            ok = w / F.H >= floor - 1e-9
            self.add("K6 tier floor: hero width", f"{fmt(w / F.H)} H ({fmt(w)} studs: "
                     f"{', '.join(L['name'] for L in hero)})", f">= {floor} H at {T} ({kind})", "PASS" if ok else "FAIL",
                     "K6", layer=self.by_name.get(hero[0]["name"]), sub="width", tier=T,
                     note="" if ok else "an accent-sized hero at a rare tier: keep the size and change the shape (a "
                          "wide hollow hero behind the solid, side wings as partOf layers or slots, an upper arc: "
                          "placement.md 12); if the scene cannot hold the tier, say so and stop, do not shrink it")
        need = F.TIER_FLOOR_PARTICLES.get(T) if kind == "reward" else None
        row = (self.budget_now or {}).get(T)
        lmin = F.TIER_FLOOR_LAYERS.get(T) if kind == "reward" else None
        if lmin and row:
            ok = row["layers"] >= lmin
            self.add("K6 tier floor: elements", f"{row['layers']} elements (a twin or a part counts with its base)",
                     f">= {lmin} at {T} (candy.md 2: {F.BUDGET[T][0]}-{F.BUDGET[T][1]} layers)", "PASS" if ok else
                     "FAIL", "K6", sub="layers", tier=T,
                     note="" if ok else "a hero and two supports is a Rare: add the tier's own elements (PLAYBOOK 3.3: "
                          "the glint tail from Epic, bits and a second ring or wings from Legendary), each inside the "
                          "restraint rows")
        if need and row:
            total = row["burstParticles"] + row["liveLoop"]
            ok = total >= need - 1e-9
            self.add("K6 tier floor: particles", f"{fmt(total)} particles in {row['layers']} elements",
                     f">= {need} at {T} (PLAYBOOK 3.3 plays {2 * need}-{round(2.3 * need)})", "PASS" if ok else "FAIL",
                     "K6", sub="particles", tier=T,
                     note="" if ok else "escalate by adding: more pieces and a longer tail before a bigger sprite "
                          "(R3 weighs them against the hero, so the hero's own size comes first)")

    def check_tier_ladder(self):
        """K6: in one recipe each tier steps up from the tier below it."""
        if not self.floor_kind() or len(self.tiers) < 2:
            return
        rows = []
        for T in [t for t in F.TIERS if t in self.tiers]:
            row = (self.budget_now or {}).get(T)
            hero = self.hero_parts(F.tier_view(self.doc, T))
            if row:
                rows.append((T, row["layers"], row["burstParticles"] + row["liveLoop"], self.element_width(hero) or 0.0))
        for (Ta, la, pa, wa), (Tb, lb, pb, wb) in zip(rows, rows[1:]):
            up = lb > la or wb >= F.TIER_STEP["width"] * wa - 1e-9 or pb >= F.TIER_STEP["particles"] * pa - 1e-9
            self.add(f"K6 {Tb} steps up from {Ta}", f"elements {la} -> {lb}, particles {fmt(pa)} -> {fmt(pb)}, hero "
                     f"width {fmt(wa)} -> {fmt(wb)} studs", f"one more element, >= {F.TIER_STEP['particles']:g} x the "
                     f"particles or >= {F.TIER_STEP['width']:g} x the hero width", "PASS" if up else "FAIL", "K6",
                     sub="ladder", tier=Tb, note="" if up else "a tint is not a tier: the two look the same on screen")

    def leave_ms(self, L):
        """ms after the trigger when a burst layer starts to leave: the end of its hold at >= 0.8 x its peak Size
        and opacity (an eroding sheet thins over its last 40 %, so it leaves from 0.6 of its life at the latest)."""
        p = self.props(L)
        peak, pop = self.peak(L), F.peak_opacity(p.get("Transparency"))
        last = 0.0
        for i in range(201):
            t = i / 200.0
            if F.seq_at(p.get("Size"), t, 1.0) >= 0.8 * peak and 1.0 - F.seq_at(p.get("Transparency"), t, 0.0) >= 0.8 * pop:
                last = t
        if self.erodes(L):
            last = min(last, 0.6)
        return 1000.0 * (float(self.attrs(L).get("EmitDelay") or 0.0) + last * self.life(L)[1])

    def erodes(self, L):
        t = L.get("texture") or {}
        if isinstance(t.get("erodes"), bool):
            return t["erodes"]
        p = self.props(L)
        return t.get("role") in F.KIT_ERODES and p.get("FlipbookMode") == "OneShot" and \
            p.get("FlipbookLayout") not in (None, "None")

    def tail_follows_hero(self, L):
        """TM3: the tail is what is left when the hero goes: its last spike lands after the hero starts to leave."""
        hero = [h for h in self.hero_parts() if h is not L and self.is_burst(h)]
        if not hero or self.is_antic:
            return
        leave = max(self.leave_ms(h) for h in hero)
        ks = F.seq_keys(self.props(L).get("Size"), 1.0)
        pk = max(k[1] for k in ks)
        high = max((k[0] for k in ks if k[1] >= 0.8 * pk), default=0.0)       # the last high key: the last spike
        last = 1000.0 * (max(F.emit_delays(L)) + high * self.life(L)[1])
        ok = last >= leave + F.TAIL_AFTER_HERO_MS - 1e-6
        self.add("TM3 the tail follows the hero", f"last spike at {fmt(last)} ms; the hero starts to leave at "
                 f"{fmt(leave)} ms", f">= {F.TAIL_AFTER_HERO_MS:g} ms after the hero starts to leave", "PASS" if ok else
                 "FAIL", "TM3", layer=L, sub="after",
                 note="" if ok else "glints that spike while the hero is at full size blink beside it and are gone "
                      "with it: start the steps later (EmitDelay) or lengthen the life, inside the tier's visible time")

    def check_hero_shows(self):
        """L4b: a hero drawn behind a solid shows past its silhouette; small sprites keep clear of a spinning solid."""
        hero = self.hero_parts()
        for s in self.solids():
            c0 = s.get("center") or [0, 0, 0]
            rs = float(s.get("screenHalf") or s.get("silhouette") or s.get("radius") or 0)
            behind = [L for L in hero if (self.origin(L) and self.inside(self.origin(L)[0], s) and
                                         float(self.props(L).get("ZOffset", 0) or 0) <= 1e-9)]
            if behind and rs > 0:
                shown = -1e9
                for L in behind:
                    r = self.dir_reach(L) or {}
                    for side, i, sgn in (("left", 0, -1), ("right", 0, 1), ("down", 1, -1), ("up", 1, 1)):
                        if side in r:
                            shown = max(shown, r[side] - sgn * c0[i] - rs)
                ok = shown >= F.SHOW_PAST_SOLID - 1e-9
                self.add("L4b the hero shows past the solid", f"{fmt(max(shown, 0.0))} studs past {s.get('name')}'s "
                         f"silhouette ({fmt(rs)})", f">= {F.SHOW_PAST_SOLID} studs on a side (11 px at gameplay "
                         "distance, 6 px on a phone)", "PASS" if ok else "FAIL", "L4b", layer=behind[0], sub="shows",
                         note="" if ok else "the solid hides the hero: widen it (the visible band is what counts, not "
                              "the Size) or move its mass to the sides")
            sweep = float(s.get("sweep") or 0)
            if not sweep:
                continue
            u = self.view_axis()
            lim = float(s.get("limit") or 0)
            for L in self.pes():
                p = self.props(L)
                sp = F.rng(p.get("Speed"), (0, 0))
                size = self.peak(L)
                z = float(p.get("ZOffset", 0) or 0)
                if L.get("twinOf") or size > 1.0 + 1e-9 or z >= lim - 1e-9 or max(abs(sp[0]), abs(sp[1])) > 2.0:
                    continue                             # movers are L4's ("pieces rest outside the solid")
                frac = float((L.get("texture") or {}).get("visibleFrac") or 1.0)
                need = sweep + size * frac
                worst = None
                for nm, pos, R, part in self.parent_frames(L):
                    d = F.v_sub(pos, c0)
                    fv = F.v_sub(d, F.v_scale(u, F.v_dot(d, u)))
                    flat = F.v_len(fv)
                    if part is not None and part.get("size") and flat > 1e-9:
                        dn = F.v_norm(fv)                    # the spawn volume's half-extent toward the solid
                        flat -= sum(abs(dn[0] * R[0][i] + dn[1] * R[1][i] + dn[2] * R[2][i]) * part["size"][i] / 2.0
                                    for i in range(3))
                    if worst is None or flat < worst[0]:
                        worst = (flat, nm)
                if worst is None:
                    continue
                ok = worst[0] >= need - 1e-9
                self.add("L4b clear of the spinning solid", f"{worst[1]} is {fmt(worst[0])} studs from "
                         f"{s.get('name')}'s centre at Z {fmt(z)}", f">= {fmt(need)} (its sweep {fmt(sweep)} + the "
                         f"sprite's half width), or in front of it at Z >= {fmt(lim)}", "PASS" if ok else "FAIL", "L4b",
                         layer=L, sub="sweep",
                         note="" if ok else "the turning corners slice the sprite: move the slot out, put it in front, "
                              "or weld small twinkles to the solid's own edges")

    def check_sheets(self):
        """C5: an eroding sheet ends by its own frames; a colour-baked sheet keeps Color white; copies run out of
        step."""
        if self.style != "candy":
            return
        for L in self.pes():
            p, t = self.props(L), L.get("texture") or {}
            if L.get("twinOf"):
                continue
            if t.get("tint") is False:
                cols = sorted({k[1].upper() for k in F.colour_keys(p.get("Color"))})
                ok = cols == ["#FFFFFF"]
                self.add("C5 a colour-baked sheet keeps Color white", " -> ".join(cols), "#FFFFFF (the colours are in "
                         "the sheet)", "PASS" if ok else "FAIL", "C5", layer=L, sub="white",
                         note="" if ok else "a tint multiplies every pixel: it pulls the body toward the backdrop and "
                              "turns the ink grey. To cut near-white, lower the highlight in the sheet")
            pop = F.peak_opacity(p.get("Transparency"))
            if not self.erodes(L) or self.is_loop(L) or pop <= 0.5 + 1e-9:
                continue                  # a faint wash (peak opacity <= 0.5) is not a sticker: U2.3 judges its ends
            n, seen = 0, False
            for i in range(201):          # counted from the first frame at full opacity: a fade-in is TM1's business
                op = 1.0 - F.seq_at(p.get("Transparency"), i / 200.0, 0.0)
                seen = seen or op >= pop - 1e-9
                n += seen and 0.1 < op < 0.9
            share = n / 201.0
            ok = share <= F.FADE_SHARE_MAX + 1e-9
            self.add("C5 the sheet ends the shape, not a fade", f"partly transparent for {share:.0%} of the life",
                     f"<= {F.FADE_SHARE_MAX:.0%} (opaque from the seed frame, then one cut over the last 12-15 %)",
                     "PASS" if ok else "FAIL", "C5", layer=L,
                     sub="fade",
                     note="" if ok else "an alpha fade on a toon sheet turns its ink into grey ghosts: hold "
                          "Transparency 0 to the last drawn frame; shorten Lifetime (or the sheet's used frames) for a "
                          "shorter effect")
            copies = float(self.attrs(L).get("EmitCount") or 0) * self.instances(L)
            if copies >= 3 and self.peak(L) >= 0.75 - 1e-9:        # a mirrored pair is in step by design
                lo, hi = self.life(L)
                ratio = hi / lo if lo > 0 else 1.0
                stepped = float(self.attrs(L).get("EmitDelayStep") or 0) > 0
                ok = ratio >= F.COPY_SPREAD_MIN - 1e-9 or stepped
                self.add("C5 copies of one sheet run out of step", f"{fmt(copies)} copies, Lifetime max / min "
                         f"{fmt(ratio)}", f">= {F.COPY_SPREAD_MIN} (PLAYBOOK 2.4: 1.3-1.6), with a Size envelope",
                         "PASS" if ok else "FAIL", "C5", layer=L, sub="step",
                         note="" if ok else "every copy shows the same frame at the same time: three stamps of one "
                              "drawing")

    def parent_boxes(self, L):
        """[(name, x0, x1, y0, y1)] per parent in the anchor frame: the spawn volume, the travel (longer Drag reading)
        and half the drawn sprite."""
        p = self.props(L)
        half = self.peak(L) * float((L.get("texture") or {}).get("visibleFrac") or 1.0)
        sp = F.rng(p.get("Speed"), (0, 0))
        vmax = max(abs(sp[0]), abs(sp[1]))
        hi = self.life(L)[1]
        drag = float(p.get("Drag") or 0)
        travel = 0.0
        if vmax > 0.1 and p.get("Orientation") != "VelocityPerpendicular":
            travel = min(vmax * hi, 1.4427 * vmax / drag) if drag > 0 else vmax * hi
        acc = (p.get("Acceleration") or [0, 0, 0])[1]
        rise = min(0.5 * abs(acc) * hi * hi, abs(acc) / drag * hi) if drag > 0 else 0.5 * abs(acc) * hi * hi
        out = []
        for nm, pos, R, part in self.parent_frames(L):
            axis = F.v_norm(F.m_vec(R, F.NORMAL_VEC.get(p.get("EmissionDirection", "Top"), [0, 1, 0])))
            size = (part or {}).get("size") or [0, 0, 0]
            vol = F.m_vec([[abs(x) for x in row] for row in R], [s / 2.0 for s in size])
            x0, x1 = pos[0] - vol[0] - half, pos[0] + vol[0] + half
            y0, y1 = pos[1] - vol[1] - half, pos[1] + vol[1] + half
            dx, dy = axis[0] * travel, axis[1] * travel + (rise if acc > 0 else -rise)
            out.append((nm, min(x0, x0 + dx), max(x1, x1 + dx), min(y0, y0 + dy), max(y1, y1 + dy)))
        return out

    def check_loop_piles(self):
        """TM5b: a loop's sprites do not pile up in one slot, and two layers do not share a column."""
        loops = [L for L in self.pes() if self.is_loop(L) and not L.get("twinOf")]
        if not loops or self.is_antic or self.style != "candy":
            return
        for L in loops:
            if self.canon(L) != "glint":
                continue
            p = self.props(L)
            live = float(p.get("Rate") or 0) * self.life(L)[1]
            wide = 2.0 * self.peak(L) * float((L.get("texture") or {}).get("visibleFrac") or 1.0)
            for nm, pos, R, part in self.parent_frames(L):
                room = max((part or {}).get("size") or [0.0])
                if live > 1.0 + 1e-9 and room < 2.0 * wide - 1e-9:
                    self.add("TM5b one live twinkle per slot", f"{fmt(live)} live in {nm} ({fmt(room)} studs; the "
                             f"sprite is {fmt(wide)} wide)", "Rate x Lifetime <= 1 per slot, or a volume >= 2 sprites "
                             "wide", "FAIL", "TM5b", layer=L, sub="slot",
                             note="two twinkles born in one small slot merge into one blob: use more slots with one "
                                  "twinkle each (U10.4 counts the overlap over all slots)")
                    break
        for i, A in enumerate(loops):
            for B in loops[i + 1:]:
                if self.canon(A) == self.canon(B) or A.get("partOf") == B["name"] or B.get("partOf") == A["name"]:
                    continue
                small = [X for X in (A, B) if self.canon(X) in ("glint", "mote")]
                if len(small) < 2:
                    continue
                worst = 0.0
                for _, ax0, ax1, ay0, ay1 in self.parent_boxes(A):
                    for _, bx0, bx1, by0, by1 in self.parent_boxes(B):
                        w, h = min(ax1, bx1) - max(ax0, bx0), min(ay1, by1) - max(ay0, by0)
                        if w > 0 and h > 0:
                            area = min((ax1 - ax0) * (ay1 - ay0), (bx1 - bx0) * (by1 - by0))
                            worst = max(worst, w * h / area if area > 0 else 0.0)
                if worst > 0.25 + 1e-9:
                    self.add("TM5b two layers do not share a column", f"{A['name']} and {B['name']} overlap by "
                             f"{worst:.0%} of the smaller box", "<= 25 % (spawn volume + travel + half a sprite)", "FAIL",
                             "TM5b", layer=B, sub="column",
                             note="specks drift through the twinkles and read as dirt on them: move one layer inward "
                                  "or to the other side")

    def check_antic_hero(self):
        """TM4: the hero of a build-up has no hole between its sweeps, and a static gather reaches past the solid."""
        if not self.is_antic or self.is_ui or self.style != "candy":
            return
        for T in self.tiers or [None]:
            view = F.tier_view(self.doc, T) if T else self.doc
            wins = []
            for L in self.hero_parts(view):
                span = self.visible_span(L) or (0.0, 1.0)
                lo, hi = F.rng((L.get("props") or {}).get("Lifetime"), (1.0, 1.0))
                dur = float((L.get("attributes") or {}).get("EmitDuration") or 0.0)      # a spurt emits this long
                for d in F.emit_delays(L):
                    wins.append((1000.0 * (d + span[0] * lo), 1000.0 * (d + dur + span[1] * lo), L["name"]))
            wins.sort()
            for (a0, a1, an), (b0, b1, bn) in zip(wins, wins[1:]):
                if b0 <= a0 + 1e-6 or an == bn:
                    continue
                need = 0.2 * (a1 - a0)
                ok = a1 - b0 >= need - 1e-6
                self.add("TM4 the hero's sweeps overlap", f"{an} shows {fmt(a0)}-{fmt(a1)} ms, {bn} starts at "
                         f"{fmt(b0)} ms", f"the next part starts >= {fmt(need)} ms before the last one ends (20 % of "
                         "its visible time)", "PASS" if ok else "FAIL", "TM4", layer=self.by_name.get(bn), sub="hole",
                         tier=T, note="" if ok else "a sheet's last frames are thin: with no overlap the hero is gone "
                                                    "for a moment in the middle of the build-up")
        for s in self.solids():
            face = float(s.get("face") or 0)
            if not face:
                continue
            c0 = s.get("center") or [0, 0, 0]
            for L in self.pes():
                p = self.props(L)
                sp = F.rng(p.get("Speed"), (0, 0))
                text = " ".join(str(x) for x in (L.get("role"), L.get("name"), L.get("about", "")))
                gather = L.get("motion") == "converge" or bool(CONVERGE.search(text)) or self.canon(L) == "streak"
                o = self.origin(L)
                if not gather or max(abs(sp[0]), abs(sp[1])) > 0.1 or not o or not self.inside(o[0], s) or L.get("twinOf"):
                    continue
                frac = float((L.get("texture") or {}).get("visibleFrac") or 1.0)
                tip = F.v_len(F.v_sub(o[0], c0)) + self.peak(L) * frac
                ok = tip >= face + 0.3 - 1e-9
                self.add("TM4 a static gather reaches past the solid", f"tips {fmt(tip)} studs from {s.get('name')}'s "
                         f"centre (Size {fmt(self.peak(L))})", f">= {fmt(face + 0.3)} (its face {fmt(face)} + 0.3)",
                         "PASS" if ok else "FAIL", "TM4", layer=L, sub="gather",
                         note="" if ok else "lines that shrink about their own centres on a face read as a twinkle: "
                              "centre the gather on the solid and size it so the tips show round it, or use real "
                              "movers from gates outside it (U3.4c)")

    def check_ui_g2r2(self):
        """UI: a glint blinks (C2), and two ray sheets take two ZIndex values."""
        uis = [L for L in self.layers if L.get("class") == "ImageLabel"]
        if not uis or self.style != "candy":
            return
        for L in uis:
            u = L.get("ui") or {}
            sk = [k[:2] for k in (u.get("sizeKeysH") or [])]
            if self.canon(L) != "glint" or u.get("hold") or len(sk) < 2 or L.get("name") == self.meta.get("focal"):
                continue
            pk = max(k[1] for k in sk)
            t_pk = next(k[0] for k in sk if k[1] >= pk - 1e-9)
            blink = any(k[1] <= 0.4 * pk + 1e-9 and any(a[1] >= 0.8 * pk for a in sk[:i]) and
                        any(b[1] >= 0.8 * pk for b in sk[i + 1:]) for i, k in enumerate(sk))
            ok = blink or 0.35 - 1e-9 <= t_pk <= 0.65 + 1e-9
            self.add("C2 a UI glint spikes in the middle of its life", f"Size peak at {t_pk:.0%} of the life"
                     f"{', with a blink' if blink else ''}", "a spike peaking at 40-60 % of the life (0 -> 0.1 @0.3 -> 1 "
                     "@0.5 -> 0.1 @0.7 -> 0), or a blink", "PASS" if ok else "FAIL", "C2", layer=L, sub="ui")
        rays = [L for L in uis if self.canon(L) == "rays"]
        zs = {}
        for L in rays:
            zs.setdefault(self.props(L).get("ZIndex"), []).append(L)
        for z, group in zs.items():
            if len(group) > 1:
                self.add("UI one ZIndex per ray sheet", f"{', '.join(L['name'] for L in group)} at ZIndex {z}",
                         "the counter sheet one step above or below the first", "FAIL", "UI", layer=group[1], sub="rayz",
                         note="two sheets at one ZIndex draw in an order the engine picks")

    def sims_for(self, T):
        out = []
        for m in self.sims:
            st = (m.get("settings") or {}).get("tier")
            if st is None or T is None or st == T:
                out.append(m)
        return out

    def check_sim(self, T):
        """SIM: the gates of checks.md 3 on the sim's own metrics (vfxpreview.py sim3d writes NAME_metrics.json;
        pass each file with --metrics)."""
        if not self.sims:
            return
        mine = self.sims_for(T)
        if not mine:
            self.add("SIM metrics for this tier", "none of the --metrics files", f"a sim run with --tier {T}", "N/A",
                     "SIM", tier=T)
            return
        loopy = self.meta.get("kind") in ("loop", "ambient", "hold")
        for m in mine:
            s = m.get("settings") or {}
            vw, vh = (s.get("viewport") or [1280, 720])[:2]
            phone = vw <= 700
            tag = f"SIM[{s.get('camera')}{', phone' if phone else ''}{', dim' if s.get('dim') else ''}" \
                  f"{', x' + fmt(float(s.get('sizeMult'))) if s.get('sizeMult') not in (None, 2, 2.0) else ''}]"
            alt = s.get("sizeMult") not in (None, 2, 2.0)        # the 1 x reading is information, not a gate

            def row(gate, value, limit, ok, rule="SIM", note="", sub=None):
                st = "PASS" if ok else ("NEAR" if alt else "FAIL")
                self.add(f"{tag} {gate}", value, limit, st, rule, sub=sub, tier=T, note=note)
            probs = list(m.get("notDrawn") or []) + list(m.get("warnings") or [])
            row("everything drawn", f"{len(probs)} notes", "0 notDrawn / warnings", not probs, note="; ".join(probs)[:200],
                sub="drawn")
            if m.get("standIns"):
                self.add(f"{tag} real textures", f"{len(m['standIns'])} stand-ins", "0: colour, white and the outline "
                         "are judged on the real textures only", "N/A", "SIM", tier=T, sub="standins")
            if s.get("viewer") == "owner" and m.get("skipped") and not float(m.get("peakCoverage") or 0):
                self.add(f"{tag} nothing plays on the owner", f"{len(m['skipped'])} layers skipped", "X4: the owner's "
                         "screen is dimmed", "PASS", "X4", tier=T, sub="simowner")
                continue
            cov = float(m.get("peakCoverage") or 0)
            curve = m.get("curve") or []
            if loopy:
                cv = m.get("loopCV")
                if F.num(cv):
                    row("TM5 loop steadiness", f"coverage CV {fmt(cv)}", f"<= {F.LOOP_CV_MAX} (std / mean over the loop)",
                        cv <= F.LOOP_CV_MAX + 1e-9, "TM5", sub="cv",
                        note="" if cv <= F.LOOP_CV_MAX + 1e-9 else "the loop pulses: a smaller breath on the hero, more "
                             "of it showing, or a second steadier layer under the twinkles")
            elif self.is_antic:
                lead = (self.meta.get("event") or {}).get("lead_ms")
                per = (self.meta.get("event") or {}).get("tierLead_ms") or {}
                lead = per.get(T, lead) if isinstance(per, dict) else lead
                if F.num(lead) and curve:
                    half = [c for c in curve if 0 <= c["t_ms"] <= lead]
                    a = sum(c["coverage"] for c in half if c["t_ms"] < lead / 2.0)
                    b = sum(c["coverage"] for c in half if c["t_ms"] >= lead / 2.0)
                    row("TM4 the build-up builds", f"coverage sum {fmt(a)} then {fmt(b)}", "second half >= first half",
                        b >= a - 1e-9, "TM4", sub="simbuild")
                    after = max((c["coverage"] for c in curve if c["t_ms"] > lead + 35), default=0.0)
                    row("TM4 ends on R", f"coverage {after:.3%} after R + 35 ms", "0", after <= 1e-6, "TM4", sub="simend")
                    pk = max((c["coverage"] for c in half), default=0.0)
                    seen = [c for c in half if c["coverage"] > 0]
                    if seen and pk > 0:
                        t0, t1 = seen[0]["t_ms"], lead - 100.0
                        low = min((c["coverage"] for c in half if t0 < c["t_ms"] < t1), default=pk)
                        row("TM4 no hole in the build-up", f"lowest {low / pk:.0%} of the peak between {fmt(t0)} and "
                            f"{fmt(t1)} ms", ">= 15 %", low >= 0.15 * pk - 1e-12, "TM4", sub="simhole")
            elif not self.is_ui or not any((L.get("ui") or {}).get("hold") for L in self.layers):
                band = "hit" if self.meta.get("class") == "feedback" else "reward"
                lim = F.TM1_BANDS[band]
                beats = len({round(t / 150.0) for t, _ in self.beats_of()})
                for key, cap, name in (("peakMs", lim[0], "peak"), ("t50Ms", lim[1], "t50"), ("t10Ms", lim[2], "t10")):
                    v = m.get(key)
                    if key != "peakMs" and beats >= 2:
                        continue                   # a two-beat effect measures beat 1 up to beat 2: read the strip
                    if v is None:
                        row(f"TM1 {name}", "never", f"<= {cap:g} ms ({band} band)", False, "TM1", sub=f"sim{name}",
                            note="the energy never falls that far in the run: a lingering glow")
                    else:
                        row(f"TM1 {name}", f"{fmt(float(v))} ms", f"<= {cap:g} ms ({band} band)", v <= cap + 17, "TM1",
                            sub=f"sim{name}")
                vis = F.VISIBLE_MS.get(T or "Common")
                seen = [c["t_ms"] for c in curve if c.get("coverage", 0) > 0]
                if vis and seen:
                    row("visible time", f"last pixel at {fmt(max(seen))} ms", f"<= {vis} ms ({T or 'tier-less'})",
                        max(seen) <= vis + 35, "SIM", sub="visible")
                late = max((c["coverage"] for c in curve if c["t_ms"] > 500), default=0.0)
                row("K4 coverage after 500 ms", f"{late:.2%}", "<= 10 %", late <= 0.10 + 1e-9, sub="late")
            ext = (m.get("extentMax") or {}).get("H")
            cap = F.TIER_EXTENT_H.get(T or "Common")
            if ext and cap and not loopy and not self.is_ui:
                row("K4 extent", f"{fmt(max(ext))} H", f"<= {cap:g} H ({T or 'tier-less'})", max(ext) <= cap + 0.02,
                    sub="extent")
            ccap = 0.25 if T in ("Legendary", "Mythic") else 0.08
            if not self.is_ui:
                row("K4 peak coverage", f"{cov:.2%}", f"<= {ccap:.0%} of the frame", cov <= ccap + 1e-9, sub="cover")
            pps = m.get("pxPerStudAtAnchor")
            floor = F.TIER_FLOOR_AREA.get(T) if self.floor_kind() == "reward" else None
            if floor and F.num(pps) and pps > 0 and not phone and not alt:
                area = cov * vw * vh / (pps * pps)
                ok = area >= floor - 1e-9
                if ok or not m.get("standIns"):
                    row("K6 tier floor: ink at the peak", f"{fmt(area)} studs^2 ({cov:.2%} of the frame)",
                        f">= {floor:g} studs^2 at {T}", ok, "K6", sub="area",
                        note="" if ok else "smaller than the tier below would be: the moment is rare, the effect is "
                             "not")
                else:                                   # a stand-in's fill is not the real sheet's: a hint only
                    self.add(f"{tag} K6 tier floor: ink at the peak", f"{fmt(area)} studs^2 with stand-in textures",
                             f">= {floor:g} studs^2 at {T}", "NEAR", "K6", sub="area", tier=T,
                             note="re-run with the real textures: the row gates then")
            wb = F.WHITE_BUDGET.get(T or "Common", 0.0)
            wm = float(m.get("whiteMax") or 0)
            if not m.get("standIns"):
                row("U12.3 white", f"{wm:.2%}", f"<= {wb:.0%} of the frame", wm <= wb + 5e-4, "U12.3", sub="simwhite")
            lcap = self.cap_for(T)[0]
            row("K1 live particles", fmt(float(m.get("liveMax") or 0)), f"<= {fmt(float(lcap))}",
                float(m.get("liveMax") or 0) <= lcap + 1e-9, sub="live")
            declared = {k.get("name"): k for k in self.doc.get("keepouts") or [] if isinstance(k, dict)}
            for nm, k in sorted((m.get("keepouts") or {}).items()):
                inside = int(k.get("pxWorst") or 0)
                if k.get("contain"):
                    row(f"keep-in {nm}", f"{inside} px outside", "0", inside == 0, "X5", sub=f"in-{nm}")
                    continue
                if (declared.get(nm) or {}).get("gap") is False:
                    # a subject the effect frames (a pet inside its aura): it may touch it, it never covers it
                    gate, val, lim, ok = (f"no cover of {nm}", f"{inside} px inside",
                                          "0 (keepout gap: false: no spacing margin)", inside == 0)
                    sub = f"cover-{nm}"
                else:
                    g10, gph = k.get("gapPx1080"), k.get("gapPxPhone")
                    ok = inside == 0 and (g10 is None or g10 >= F.GAP_PX[0] - 1e-9) and \
                        (gph is None or gph >= F.GAP_PX[1] - 1e-9)
                    gate = f"gap to {nm}"
                    val = f"{inside} px inside" if inside else f"gap {g10} px at 1080p, {gph} px on phone"
                    lim, sub = f">= {F.GAP_PX[0]:g} px at 1080p and >= {F.GAP_PX[1]:g} px on phone", f"gap-{nm}"
                sign = self.sign_cover_ok() and bool(F.SIGN_KEEPOUT.search(nm))
                above = bool(F.SIGN_ABOVE_BAND.search(nm))
                if sign:
                    # candy.md 3 [Choice] 2026-10-03: a reward burst may cover a sign in frames up to 600 ms
                    lim += f", after {F.SIGN_BRIEF_MS:g} ms (a sign: a cover before that is allowed)"
                    why = None if ok else self.sign_brief(curve, nm)
                    if why:
                        self.add(f"{tag} {gate}", val, lim, "NEAR", "X5", sub=sub, tier=T, note=why)
                        continue
                row(gate, val, lim, ok, "X5", sub=sub,
                    note="" if ok or not sign else f"not early only: ink shows after {F.SIGN_BRIEF_MS:g} ms" + (
                        " and a layer alive then leaves the free band or has no known end (X5 free band rows)"
                        if above else ": a sign beside the dice is cleared only by a sim whose last ink is by then "
                        "(the free band limits height, not width)"))

    # ---------------------------------------------------------------------------------------------
    def safe(self, fn, *args):
        """Runs one check; a crash on malformed input becomes a FAIL row (never swallowed)."""
        try:
            return fn(*args)
        except Exception as e:  # noqa: BLE001
            self.rows.append({"gate": f"INTERNAL {fn.__name__}", "value": f"{type(e).__name__}: {e}"[:120],
                              "limit": "", "status": "FAIL", "rule": "G3", "tag": "", "where": "",
                              "note": "the recipe is malformed where this check reads it (fix the schema rows first)"})
            return None

    def run(self):
        if self.safe(self.compute_derived) is None:
            self.derived_now = {"drawn": {}, "movers": {}, "planes": {}, "fps": {}, "hostRatio": {}, "zLadder": [],
                                "emitTotals": {}}
        for fn in (self.check_schema, self.check_derived, self.check_defaults, self.check_roles, self.check_curves,
                   self.check_motion, self.check_sizes, self.check_z, self.check_light, self.check_twins,
                   self.check_kit_layouts, self.check_shapes, self.check_firing, self.check_camera, self.check_focal, self.check_tier_markers,
                   self.check_v1, self.check_strips, self.check_ui, self.check_pieces, self.check_hero,
                   self.check_slots, self.check_loops, self.check_gather, self.check_anticipation,
                   self.check_solid_cover, self.check_scene, self.check_hero_shows, self.check_sheets,
                   self.check_loop_piles, self.check_antic_hero, self.check_ui_g2r2):
            self.safe(fn)
        need = self.safe(self.check_unknowns) or {}
        budget = self.safe(self.compute_budget) or {}
        self.budget_now = budget
        self.safe(self.check_budget, budget)
        self.safe(self.check_tier_ladder)
        for T in self.tiers or [None]:
            for fn in (self.check_size_caps, self.check_tier_floor, self.check_white, self.check_viewers,
                       self.check_restraint, self.check_sim):
                self.safe(fn, T)
        return {"rows": self.rows, "derived": self.derived_now, "budget": budget, "unknowns": need}


# ---------------------------------------------------------------------------------------------
def lint(doc, path=None, rtype=None, tier=None, camera=None, metrics=None, card=None):
    """card: True lints a starter card being built (scene rules wait for its copy), False forces the scene rules;
    None decides by the path (a file under templates/ is a card)."""
    return Linter(doc, path, rtype, tier, camera, metrics, card).run()


def fails(result):
    return [r for r in result["rows"] if r["status"] == "FAIL"]


def write_back(doc, result):
    """Stores the derived block, budget.computed (Candy) and the missing auto-derived unknowns."""
    doc["derived"] = result["derived"]
    if (doc.get("meta") or {}).get("style") == "candy":
        doc.setdefault("budget", {})["computed"] = result["budget"]
    have = {u.get("id"): u for u in doc.get("unknowns") or []}
    for i, layers in sorted(result["unknowns"].items()):
        if i in have:
            u = have[i]
            u["layers"] = sorted(set(u.get("layers") or []) | set(layers))
            continue
        q, fb = F.ENGINE_QUESTIONS.get(i, (i, "read it in Studio before shipping"))
        doc.setdefault("unknowns", []).append({"id": i, "question": q, "layers": sorted(set(layers)), "fallback": fb})
    return doc


def report(path, doc, result):
    meta = doc.get("meta") or {}
    lines = [f"== fxlint {path} ({meta.get('name')}, {meta.get('type')}, style {meta.get('style')}, "
             f"camera {(doc.get('camera') or {}).get('name')})",
             "GATE | VALUE | LIMIT | STATUS | RULE [tag]"]
    for r in result["rows"]:
        where = f" <{r['where']}>" if r["where"] else ""
        note = f"  -- {r['note']}" if r["note"] else ""
        lines.append(f"{r['gate']}{where} | {r['value']} | {r['limit']} | {r['status']} | {r['rule']} {r['tag']}{note}")
    d = result["derived"]
    lines.append("-- derived (S1.1 item 9; --write stores it) --")
    for name, v in d["drawn"].items():
        if "studs2x" in v:
            lines.append(f"drawn {name}: Size {v['sizePeak']} -> {v['studs1x']} studs ({v['H1x']} H) at 1x, "
                         f"{v['studs2x']} studs ({v['H2x']} H) at 2x")
        else:
            lines.append(f"drawn {name}: {json.dumps(v)}")
    for name, v in d["movers"].items():
        lines.append(f"mover {name}: {json.dumps(v)}")
    for name, v in d["planes"].items():
        lines.append(f"plane {name}: {v['deg']} deg from {v['camera']}")
    for name, v in d["fps"].items():
        lines.append(f"OneShot fps {name}: {v[0]}-{v[1]}")
    for name, v in d["hostRatio"].items():
        lines.append(f"host/drawn {name}: {v}")
    lines.append("Z ladder: " + ", ".join(f"{z[1]} {z[0]} ({z[2]})" for z in d["zLadder"]))
    for name, v in d["emitTotals"].items():
        lines.append(f"EmitCount {name}: {v['perCopy']} per copy x {v['instances']} = {v['total']}")
    lines.append("-- unknowns (auto-derived from the settings) --")
    have = {u.get("id") for u in doc.get("unknowns") or []}
    for i, layers in sorted(result["unknowns"].items()):
        q, fb = F.ENGINE_QUESTIONS.get(i, (i, ""))
        lines.append(f"{i} {'listed' if i in have else 'MISSING'}: {q} layers {', '.join(sorted(set(layers)))}; "
                     f"fallback: {fb}")
    fl = fails(result)
    wv = [r for r in result["rows"] if r["status"] == "WAIVED"]
    nr = [r for r in result["rows"] if r["status"] == "NEAR"]
    lines.append(f"-- {len(fl)} FAIL, {len(wv)} WAIVED, {len(nr)} NEAR: exit {1 if fl else 0}")
    return "\n".join(lines)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("recipe", nargs="?")
    ap.add_argument("--type")
    ap.add_argument("--tier")
    ap.add_argument("--camera")
    ap.add_argument("--metrics", nargs="+", help="sim metrics files (vfxpreview.py sim3d NAME_metrics.json), one per "
                    "tier / camera / viewer; or the old {tier: {near_white_max}} file")
    ap.add_argument("--write", action="store_true")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--refresh-v1", action="store_true", help="rebuild v1_rejected.json from the v1 Candy pack")
    a = ap.parse_args(argv)
    if a.refresh_v1:
        out = refresh_v1()
        print(f"wrote {V1_PATH.name}: {len(out['textures'])} textures, {len(out['recipes'])} recipes")
        if not a.recipe:
            return 0
    if not a.recipe:
        ap.print_usage()
        return 2
    if a.camera and a.camera not in F.CAMERAS:
        print(f"unknown camera {a.camera}; known: {', '.join(F.CAMERAS)}")
        return 2
    try:
        doc = F.load_json(a.recipe)
        metrics = [F.load_json(m) for m in a.metrics] if a.metrics else None
    except (OSError, json.JSONDecodeError) as e:
        print(f"input error: {e}")
        return 2
    if doc.get("proxy"):
        print(f"{a.recipe} is an old-format proxy (proxy: true): lint the v2 recipe it came from")
        return 2
    res = lint(doc, a.recipe, a.type, a.tier, a.camera, metrics)
    if a.write:
        write_back(doc, res)
        F.dump_json(doc, a.recipe)
        res = lint(doc, a.recipe, a.type, a.tier, a.camera, metrics)
    if a.json:
        print(json.dumps({"rows": res["rows"], "derived": res["derived"], "budget": res["budget"],
                          "unknowns": res["unknowns"]}, indent=1))
    else:
        print(report(a.recipe, doc, res))
    return 1 if fails(res) else 0


if __name__ == "__main__":
    sys.exit(main())
