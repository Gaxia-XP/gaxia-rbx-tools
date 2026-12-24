#!/usr/bin/env python3
"""make_cards.py - converts every variant of the props study (refstudy/props/recipes_all.json, 42 recipes,
88 variants) into a gaxia.vfx.recipe/2 starter card, plus the two UI cards (ui.pop, ui.rays).

  python make_cards.py --source PATH/recipes_all.json [--out TEMPLATES_DIR] [--only TYPE]

Writes templates/<type>/<variant>.json (meta.name = <type with dots as _>_<variant>), templates/manifest.json
(every texture and mesh role a card names, ids null until the user OKs an upload) and templates/INDEX.json
(every card with its fxlint status). Deterministic; no network.

What the conversion does (BUILD SPEC S1.5):
  - rig parts become existing Parts at their R6 offsets; hosts get cframe {pos, rot} and facing; string
    physics flags of an existing part are dropped (the part keeps its own);
  - the anchor comes from the host's `where` (a U9.4 altar anchor by name when the world position matches);
    altar cards are judged from CameraRoll, the others from the booth's wide capture;
  - texture slots name our texture roles (the PLAYBOOK 2.15 Candy kit, kit.x.* for the few roles the kit
    lacks), never a library id; rejected v1 textures are removed (V1) and the removal is recorded in `fixes`;
  - mesh tween targets written as prose are resolved to numbers; every mesh names a meshRole;
  - lights keep one peak Brightness (the ramp goes to extra) and a real colour;
  - the study's `copies` (every instance) becomes the schema's per-parent count; twins named only by their role
    text get `twinOf`; a loop whose Rate sat only in its fire block gets it in props;
  - the known card defects are fixed (FIXES) and the remaining documented departures get waivers (WAIVERS);
  - every card (pro and candy) plays each kit texture at the texture's own layout (G13, fxcommon.KIT_SHEETS): a
    layer whose texture note names another shape (a floss wisp, a swirl ring, a static ring band) points at a
    kit.x.* role at its own layout (KIT_X_BY_KIND); a Decal, a UI image or a particle layer shown as one image
    (FlipbookLayout None) points at the single-image kit variant (KIT_SINGLE); any other particle layer takes the
    sheet's FlipbookLayout and a mode it allows (a variant sheet static); a pro layer records it in changed[];
  - meta (kind, class, focal, viewers, event, reduced_motion, tiers from PROPS 5.2, momentRow) is filled;
  - Candy cards then go through the repair pass (REPAIRS): lint, apply the rule's own remedy to each FAIL row
    (LightEmission <= 0.3 in a bright scene, Drag for t90 and 5.2 x Drag, random Rotation, the kit's flipbook
    grid, role-band Lifetime and Size, tier caps as tierProps, EmitCount medians and totals, EmitDelay, loop
    overlap, the body rule, twins at opacity 0.65 in a dark twin colour (U7.3), tier markers, R3 support mass,
    kit layouts; and the g2r1 rules: a directional sheet's Rotation within +-15 (U2.6b), Drag for t90 inside
    Lifetime min with the reach kept (U3.3), a Size envelope on pieces (U2.5), a late layer as a hidden window at
    EmitDelay 0 (TM2), the glint tail's 3x Lifetime (TM3), +-30 % Lifetime on loop motes and glints (TM5), a blink
    on a loop glint (C2), the hero's pin (TM1), slots for 2-8 large sprites (U9.5)), lint again; every repair is
    written to the layer's `fixes` and provenance.fixes; every Candy card's contract carries `preload` (R4);
  - fxlint.write_back stores the derived block, budget.computed and the auto-derived unknowns.
"""
from __future__ import annotations

import argparse
import copy
import json
import math
import os
import re
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import fxcommon as F  # noqa: E402
import fxlint  # noqa: E402

DEFAULT_SOURCE = os.environ.get("FX_RECIPES_ALL", "")
R6 = {"HumanoidRootPart": (0, 0, 0), "Torso": (0, 0, 0), "Head": (0, 1.5, 0), "Left Arm": (-1.5, 0, 0),
      "Right Arm": (1.5, 0, 0), "Left Leg": (-0.5, -2, 0), "Right Leg": (0.5, -2, 0)}
FLAG_DEFAULTS = {"Transparency": 1, "Anchored": True, "CanCollide": False, "CanQuery": False, "CanTouch": False,
                 "CastShadow": False}
V1_NAMES = sorted({n.replace(".png", "") for n in F.V1_TEXTURES}, key=len, reverse=True)
V1_RE = re.compile(r"(" + "|".join(re.escape(n) for n in V1_NAMES) + r"|fb_ring_<tier>|star_<hue>)(\.png)?")

# PROPS 5.2 C15: the moment composition at R (Candy): type -> {tier: part of the moment}
MOMENT_ROWS = {
    "burst.hit": {"Common": "hero (if asked)"},
    "burst.pop": {"Rare": "hero"},
    "burst.reward": {"Epic": "hero"},
    "burst.explosion": {"Legendary": "hero", "Mythic": "hero (Mythic palette)"},
    "mesh.crown_burst": {"Legendary": "hero part (may replace the JellyRing)"},
    "ground.T1": {"Epic": "support ring", "Legendary": "support ring + Ring2", "Mythic": "support ring"},
    "energy.ray_flare": {"Legendary": "support cards (the cross flare is the one flash)"},
    "ground.T2": {"Legendary": "before R: tease ring", "Mythic": "before R: tease ring"},
    "energy.charge": {"Epic": "before R: tease 300 ms", "Legendary": "before R: tease 600 ms",
                      "Mythic": "before R: tease 800 ms"},
    "body.hold": {"Legendary": "before R: tease 600 ms", "Mythic": "before R: tease 800 ms"},
    "mesh.ring_shockwave": {"Mythic": "hero part (replaces the explosion's ring)"},
    "mesh.shell_stack": {"Mythic": "hero (alternative: candy_poof)"},
    "ground.T5": {"Mythic": "support column (instead of the ray cards)"},
    "energy.lightning": {"Mythic": "support: sugar crackle (2 bolts)"},
    "ground.T3": {"Mythic": "before R: summon for the last 1,200 ms"},
    "mesh.swirl_pillar": {"Mythic": "before R: ribbon tornado (never with candy_poof)"},
}
AMBIENT = ("body.limb_aura", "body.anchor_aura", "body.pet_aura", "body.head_accent", "body.heal_buff",
           "body.shield", "body.freeze", "body.entity", "ground.T6", "ground.T7", "element.fire.flame_source",
           "energy.orb", "ground.guide")
FEEDBACK = ("burst.hit", "burst.slashhit", "burst.ink", "element.smoke.impact_puff", "element.water.splash",
            "element.wind.gust", "energy.projectile", "energy.slash", "mesh.slash_arc", "energy.trail",
            "energy.beam", "style.siblings")
MODE_MAP = {"trail (Enabled while moving)": "window", "timed beam": "window", None: "light"}

# texture roles: first matching keyword wins; the kind text is read first, then the role, then the name
ROLE_KEYS = [
    ("kit.x.ground_crack", ["crack", "fissure"]),
    ("kit.x.bubble_pop", ["bubble"]),
    ("kit.x.syrup_splash", ["droplet", "splash", "water", "drip", "drop "]),
    ("kit.sugar_crackle", ["lightning", "bolt", "crackle", "electric", "zap"]),
    ("kit.stripe_rays", ["ray", "flare", "beam card", "god ray", "light shaft", "column"]),
    ("kit.frosting_ring", ["ring", "shockwave", "shock wave", "ripple", "wave", "circle"]),
    ("kit.ribbon_swoosh", ["slash", "crescent", "swoosh", "arc", "sweep", "swirl", "gust", "wind", "tornado"]),
    ("kit.sugar_streak", ["streak", "spark", "comet", "speed line", "line", "needle", "spike"]),
    ("kit.needle_twinkle", ["twinkle", "glint tail"]),
    ("kit.candy_star", ["star", "glint", "sparkle", "shine", "cross flare", "pin"]),
    ("kit.heart_sticker", ["heart", "symbol", "emblem", "icon", "emote", "arrow", "rune", "sigil", "clover"]),
    ("kit.candy_bits", ["confetti", "bits", "shard", "debris", "cube", "gumdrop", "candy piece", "coin", "sprinkle",
                        "crumb", "chunk", "rock", "pebble", "petal", "leaf"]),
    ("kit.sugar_puff", ["smoke", "puff", "cloud", "poof", "steam", "dust cloud", "cream", "residue", "fog", "mist"]),
    ("kit.floss_boil", ["fire", "flame", "billow", "floss", "wisp", "tongue", "boil", "aura body", "ember glow"]),
    ("kit.soft_halo", ["glow", "halo", "orb", "radial", "light", "wash", "core", "flash", "bloom"]),
    ("kit.sugar_dot", ["dot", "mote", "speck", "dust", "ember", "spec", "particle"]),
]
MESH_ROLE_KEYS = [
    ("mesh.crescent", ["crescent"]), ("mesh.poof_shell", ["shell"]), ("mesh.ribbon_ring", ["ribbon ring"]),
    ("mesh.strand_ring", ["ring"]), ("mesh.ribbon_swirl", ["ribbon swirl", "swirl"]),
    ("mesh.strand_cone", ["strand cone"]), ("mesh.solid_cone", ["cone"]), ("mesh.spike_wave", ["spike wave"]),
    ("mesh.spike_crown", ["crown"]),
]

# R4: every Candy card's firing contract says how it is preloaded
PRELOAD = 'FxPlayer.preload({{ "{name}" }}) once at client start, before the first play (R4)'

# known card defects (BUILD SPEC S1.5 item 2), applied after the conversion: (type, variant) -> fn(doc)
FIXES = {}
# documented departures that stay (rule, why), by (type, variant) and layer (None = the whole card)
WAIVERS = {}


def fix(key):
    def deco(fn):
        FIXES.setdefault(key, []).append(fn)
        return fn
    return deco


# ---------------------------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------------------------
def num3(v):
    return [round(float(x), 4) for x in v]


def parse_vec(text, prefix):
    m = re.search(re.escape(prefix) + r"\s*\(\s*([-\d.]+),\s*([-\d.]+),\s*([-\d.]+)\s*\)", text or "")
    return [float(m.group(i)) for i in (1, 2, 3)] if m else None


def anchor_for(host, typ, vn):
    """(anchor block, anchor world pos or None, altar?)"""
    where = host.get("where") or ""
    wp = parse_vec(where, "world position")
    if wp:
        for name, pos in F.ANCHORS.items():
            if all(abs(a - b) < 0.011 for a, b in zip(wp, pos)):
                return {"kind": "world", "ref": name, "pos": wp, "tag": "[M] U9.4 altar anchor"}, wp, True
        return ({"kind": "world", "ref": "altar", "pos": wp, "note": where[:160], "tag": "[Choice] from the host where"},
                wp, True)
    cls = str(host.get("class", ""))
    if cls.startswith("rig part"):
        return ({"kind": "character", "ref": f"character.{host['name']}", "note": where[:160],
                 "tag": "[M] R6 rig part (FxPlayer opts.bind)"}, None, False)
    if host.get("name") == "PetRoot":
        return ({"kind": "follow", "ref": "PetRoot", "follows": "PetRoot", "scaleFrom": "s", "note": where[:160],
                 "tag": "[Choice] the pet's root part"}, None, False)
    if host.get("name") == "Dice":
        return ({"kind": "follow", "ref": "altar.dice", "follows": "Dice", "note": where[:160],
                 "tag": "[Choice] the rolling dice (FxPlayer opts.bind)"}, None, True)
    return {"kind": "part", "ref": host.get("name", "Host"), "note": where[:160], "tag": "[I] from the host where"}, None, False


def conv_part(p, host, apos, is_host=False):
    q = copy.deepcopy(p)
    cls = str(q.get("class", "Part"))
    where = q.get("where") or ""
    existing = cls.startswith("rig part") or cls.startswith("the rolling dice")
    if existing:
        q["class"] = "Part"
        q["existing"] = True
        for k in ("Transparency", "Anchored", "CanCollide", "CanQuery", "CanTouch", "CastShadow", "Massless"):
            if isinstance(q.get(k), str):
                q.pop(k)
    if is_host:
        pos = [0.0, 0.0, 0.0]
        pos_tag = "[Choice] the host is the effect's origin (the anchor)"
    elif cls.startswith("rig part") and q.get("name") in R6:
        base = R6.get(host.get("name"), (0, 0, 0)) if str(host.get("class", "")).startswith("rig part") else (0, 0, 0)
        pos = [a - b for a, b in zip(R6[q["name"]], base)]
        pos_tag = "[M] R6 rig offset"
    else:
        wp = parse_vec(where, "world position")
        rel = parse_vec(where, "HRP +")
        if wp and apos:
            pos = [a - b for a, b in zip(wp, apos)]
            pos_tag = "[Choice] world position minus the anchor"
        elif rel:
            base = R6.get(host.get("name"), (0, 0, 0))
            pos = [a - b for a, b in zip(rel, base)]
            pos_tag = "[I] HRP offset from the where text"
        else:
            pos = [0.0, 0.0, 0.0]
            pos_tag = "[needs Studio read] centred on the host (the where text gives no offset)"
    q["cframe"] = {"pos": num3(pos), "rot": [0, 0, 0]}
    q["pos_tag"] = pos_tag
    q["facing"] = "anchor"
    if not existing:
        for k, v in FLAG_DEFAULTS.items():
            if k not in q or isinstance(q.get(k), str):
                q[k] = v
        q.setdefault("weld", "none: anchored template part")
    q.setdefault("tag", "[I]")
    q.setdefault("where", where or "the effect origin")
    return q


def pick_role(L):
    cls = L.get("class")
    if cls in ("Beam", "Trail"):
        return "kit.strand_strip"
    t = L.get("texture") or {}
    for text in (str(t.get("kind", "")), str(L.get("role", "")), re.sub(r"(?<=[a-z])(?=[A-Z])", " ", L.get("name", ""))):
        low = V1_RE.sub(" ", text.lower())
        for role, words in ROLE_KEYS:
            if any(w in low for w in words):
                return role
    return "kit.sugar_dot"


def scrub_v1(obj):
    """Removes rejected v1 texture names from free text (the card names our roles instead)."""
    if isinstance(obj, str):
        return V1_RE.sub("our kit texture", obj)
    if isinstance(obj, list):
        return [scrub_v1(x) for x in obj]
    if isinstance(obj, dict):
        return {k: scrub_v1(v) for k, v in obj.items()}
    return obj


def resolve_to(to, mb, prop):
    """A mesh tween target written as prose -> a number or a vector ([] when it cannot be resolved)."""
    if not isinstance(to, str):
        return to, False
    s1 = mb.get("size1") or [1, 1, 1]
    t = to.strip()
    if t == "size1":
        return list(s1), False
    m = re.match(r"^([\d.]+) x size1$", t)
    if m:
        k = float(m.group(1))
        return num3([x * k for x in s1]), False
    m = re.match(r"^size1 with Y x([\d.]+)(?: and XZ x([\d.]+))?$", t)
    if m:
        ky = float(m.group(1))
        kxz = float(m.group(2)) if m.group(2) else 1.0
        return num3([s1[0] * kxz, s1[1] * ky, s1[2] * kxz]), False
    m = re.match(r"^([+-]?[\d.]+) deg/s about Y(.*)$", t)
    if m:
        dps = float(m.group(1))
        loop = "loop" in m.group(2)
        return ("dps", dps), loop
    return None, False


def conv_mesh(L, name):
    mb = copy.deepcopy(L.get("mesh") or {})
    if not mb:
        return None, []
    notes = []
    r0 = ((mb.get("cframe0") or {}).get("rot")) or [0, 0, 0]
    for tw in mb.get("tweens") or []:
        to, loop = resolve_to(tw.get("to"), mb, tw.get("prop"))
        if isinstance(to, tuple):
            dps = to[1]
            tw["to"] = num3([r0[0], r0[1] + dps * float(tw.get("time") or 1.0), r0[2]])
            if loop:
                tw["loop"] = True
            notes.append(f"{tw.get('prop')}: '{dps:+g} deg/s about Y' -> {tw['to']} over {tw.get('time')} s"
                         f"{' (loop)' if loop else ''}")
        elif to is not None and isinstance(tw.get("to"), str):
            notes.append(f"{tw.get('prop')}: '{tw['to']}' -> {to}")
            tw["to"] = to
    if L.get("class") == "MeshPart":
        kind = str(mb.get("meshKind", "")).lower()
        mb["meshRole"] = next((r for r, ws in MESH_ROLE_KEYS if any(w in kind for w in ws)), "mesh.effect_shape")
    if L.get("class") == "Part + SpecialMesh" and not mb.get("special"):
        mb["special"] = {"MeshType": "Sphere", "Scale": [1, 1, 1]}
    return mb, notes


def clean_name(name):
    """A Roblox-safe layer name: 'Lines (enter)' -> 'LinesEnter'."""
    words = re.findall(r"[A-Za-z0-9]+", name)
    out = "".join(w[:1].upper() + w[1:] for w in words) or "Layer"
    return out if out[0].isalpha() else "L" + out


def rename_refs(doc, rmap):
    """Applies a layer rename everywhere a layer is named (steps, twins, tiers, unknowns, waivers)."""
    if not rmap:
        return
    for L in doc["layers"]:
        for k in ("twinOf", "copy_of"):
            if L.get(k) in rmap:
                L[k] = rmap[L[k]]
        if isinstance(L.get("parent"), str) and L["parent"] in rmap:
            L["parent"] = rmap[L["parent"]]
    for st in doc["firing"]["contract"].get("steps") or []:
        if st.get("layer") in rmap:
            st["layer"] = rmap[st["layer"]]
    for u in doc.get("unknowns") or []:
        u["layers"] = [rmap.get(x, x) for x in u.get("layers") or []]
    for w in doc.get("waivers") or []:
        if w.get("layers"):
            w["layers"] = [rmap.get(x, x) for x in w["layers"]]
    tv = doc.get("tiers")
    if isinstance(tv, dict):
        for t in tv.values():
            if isinstance(t, dict) and isinstance(t.get("layers"), list):
                t["layers"] = [rmap.get(x, x) for x in t["layers"]]


def conv_lights(L, ref_tier):
    props = copy.deepcopy(L.get("props") or {})
    extra = dict(L.get("extra") or {})
    for lcls, lp in props.items():
        if not isinstance(lp, dict):
            continue
        b = lp.get("Brightness")
        if isinstance(b, list):
            extra.setdefault("brightnessRamp", {})[lcls] = b
            lp["Brightness"] = max(b)
        c = lp.get("Color")
        if isinstance(c, str) and not F.HEX.match(c):
            extra.setdefault("colourText", {})[lcls] = c
            lp["Color"] = F.TIER_HUE.get(ref_tier or "Legendary", "#FF9F1C")
        if "position" in lp:
            extra.setdefault("position", {})[lcls] = lp.pop("position")
        lp.pop("Enabled", None)
    return props, extra


def mass(L):
    p = L.get("props") or {}
    a = L.get("attributes") or {}
    if L.get("class") == "ParticleEmitter":
        s = F.seq_peak(p.get("Size"), 1.0)
        n = max(1.0, float(a.get("EmitCount") or 0) * F.instance_count(L) + F.layer_live(L))
        return s * s * F.peak_opacity(p.get("Transparency")) * n
    if L.get("class") in ("Beam",):
        return max(float(p.get("Width0") or 0), float(p.get("Width1") or 0)) ** 2
    if L.get("class") in ("Trail",):
        return 1.0
    mb = L.get("mesh") or {}
    sz = mb.get("size1") or p.get("Size")
    if isinstance(sz, list):
        return max(sz) ** 2
    return 0.0


def pick_focal(layers):
    drawn = [L for L in layers if L.get("class") not in ("Lights", "Highlight") and
             (L.get("fire") or {}).get("mode") != "off"]
    main = [L for L in drawn if F.canonical_role(L.get("role"), L.get("name"), L.get("roleClass")) not in
            ("glow", "twin", "mote")] or drawn or layers
    return max(main, key=mass)["name"]


TWIN_TXT = re.compile(r"twin|outline|under-?copy|companion|dark core|FC\b", re.I)
TWIN_AFFIX = re.compile(r"Dark|Twin|Outline|UnderCopy|Under|Copy|Ink|FC|White|Light|Black|Card|Facing")


def infer_twins(layers):
    """The study names a twin by its role text ('dark twin', 'facing_twin', 'under-copy') but never says whose;
    twinOf is set when one base matches by name stem, else by texture role (one candidate only)."""
    log = []
    for L in layers:
        if L.get("twinOf") or not TWIN_TXT.search(f"{L.get('role') or ''} {L['name']}"):
            continue
        stem = TWIN_AFFIX.sub("", L["name"])
        cands = [M for M in layers if M is not L and M.get("class") == L.get("class")
                 and not TWIN_TXT.search(f"{M.get('role') or ''} {M['name']}")]
        by_stem = [M for M in cands if stem and M["name"] == stem] or \
            [M for M in cands if stem and M["name"].startswith(stem)]
        by_tex = [M for M in cands if (M.get("texture") or {}).get("role") == (L.get("texture") or {}).get("role")]
        pick = by_stem if len(by_stem) == 1 else (by_tex if len(by_tex) == 1 else [])
        if pick:
            L["twinOf"] = pick[0]["name"]
            L.setdefault("notes", []).append(f"twinOf {pick[0]['name']}: inferred from the study's role text "
                                             f"'{L.get('role')}' ({'name stem' if by_stem else 'same texture role'})")
            log.append(f"{L['name']}: twinOf {pick[0]['name']} (inferred)")
    return log


def meta_kind(typ, v, layers):
    if typ in ("ground.T6", "ground.T7"):
        return "ambient"
    if typ == "body.hold":
        return "hold"
    modes = [(L.get("fire") or {}).get("mode") for L in layers]
    if "loop" in (v["firing"]["contract"] or {}) or (modes and all(m in ("loop", "light", "window") for m in modes)):
        return "loop"
    return "burst"


def meta_class(typ, style, tiers):
    if typ in AMBIENT:
        return "ambient"
    if typ in FEEDBACK:
        return "feedback"
    if style == "candy" and tiers and set(tiers) <= {"Legendary", "Mythic"}:
        return "cinematic"
    return "reward"


def card_tiers(typ, vn, v):
    if vn != "candy":
        return None, None
    if typ in MOMENT_ROWS:
        row = MOMENT_ROWS[typ]
        return [t for t in F.TIERS if t in row], {"source": "PROPS 5.2 C15 (the moment composition at R)", "tiers": row}
    tv = v.get("tiers") or {}
    ts = [t for t in F.TIERS if isinstance(tv.get(t), dict) and (tv[t].get("layers") or [])]
    if ts:
        return ts, {"source": "the variant's tier table (not a PROPS 5.2 row)", "tiers": {t: "plays" for t in ts}}
    return None, {"source": "not in PROPS 5.2: tier-less (the lowest tier's caps apply, 6.7)"}


# ---------------------------------------------------------------------------------------------
# one card
# ---------------------------------------------------------------------------------------------
def convert(r, vn, v):
    typ = r["id"]
    style = "candy" if vn == "candy" else "pro"
    name = f"{typ.replace('.', '_')}_{vn}"
    src = copy.deepcopy(v)
    anchor, apos, altar = anchor_for(src["host"], typ, vn)
    host = conv_part(src["host"], src["host"], apos, is_host=True)
    parts = [conv_part(p, src["host"], apos) for p in src.get("parts") or []]
    ref_tier = src.get("referenceTier")
    layers, fixes_log = [], []
    rmap = {}
    for L0 in src["layers"]:
        L = copy.deepcopy(L0)
        cls = L["class"]
        if not re.match(r"^[A-Za-z][A-Za-z0-9_]*$", L["name"]):
            rmap[L["name"]] = clean_name(L["name"])
            L.setdefault("notes", []).append(f"study layer name: {L['name']}")
            L["name"] = rmap[L["name"]]
        L["attributes"] = {k: v for k, v in (L.get("attributes") or {}).items() if v is not None}
        pars = L.get("parent")
        if isinstance(pars, list) and len(pars) > 1 and F.num(L.get("copies")) and L["copies"] >= len(pars):
            per = max(1, int(L["copies"]) // len(pars))
            if per != L["copies"]:
                L.setdefault("fixes", []).append({"prop": "copies", "from": L["copies"], "to": per, "rule": "G3",
                                                  "why": "the study's copies counts every instance; the schema's "
                                                         "copies is per parent (instances = parents x copies)"})
                fixes_log.append(f"{L['name']}: copies {L['copies']} -> {per} per parent")
                L["copies"] = per
        if L.get("tiers"):
            bad = [t for t in L["tiers"] if t not in F.TIERS + ["all", "Press"]]
            if bad:
                L["tiers"] = [t for t in L["tiers"] if t not in bad]
                L.setdefault("notes", []).append(f"not a tier, dropped from tiers: {', '.join(bad)} (a variant of the "
                                                  "effect, not a rarity tier)")
        if (L.get("props") or {}).get("FlipbookMode") == "-":
            L["props"].pop("FlipbookMode")
        if (L.get("fire") or {}).get("mode") in ("burst", "spurt") and (L.get("props") or {}).get("Enabled") is True:
            L["props"]["Enabled"] = False
            L.setdefault("changed", []).append({"prop": "Enabled", "library": True, "recipe": False, "kind": "runtime",
                                                "why": "U10.1/U10.2: a burst layer ships Enabled false; the runtime "
                                                       "fires it by attributes"})
        mode = (L.get("fire") or {}).get("mode")
        if mode in MODE_MAP or mode is None:
            L["fire"] = {"mode": MODE_MAP.get(mode, "light"), "note": str(mode)}
        elif str(mode).startswith("off"):
            L["fire"] = {"mode": "off", "note": mode}
        t = L.get("texture")
        if cls in ("ParticleEmitter", "Beam", "Trail", "Part + Decal") or (cls == "MeshPart" and t):
            t = dict(t or {})
            f = t.pop("file", None)
            role = pick_role(L)
            if f and V1_RE.search(str(f)):
                L.setdefault("fixes", []).append({"prop": "texture.file", "from": f, "to": role, "rule": "V1",
                                                  "why": "the rejected v1 pack is never reused (PLAYBOOK 5 #26): the "
                                                         "slot names our kit role; the art is drawn new"})
                fixes_log.append(f"{L['name']}: v1 texture -> {role}")
            elif f:
                t["note"] = (t.get("note", "") + " " if t.get("note") else "") + f"study note: {scrub_v1(f)}"
            t = scrub_v1(t)
            t["role"] = role
            t.setdefault("kind", role)
            if cls == "ParticleEmitter":
                t.setdefault("grid", "1x1")
            if cls in ("Beam", "Trail"):
                t.setdefault("stroke_axis", "V")
                t.setdefault("grid", "1x1")
            L["texture"] = t
        if cls in ("MeshPart", "Part + SpecialMesh", "Part + Decal"):
            for blk in (L["attributes"], (L.get("mesh") or {}).get("attributes") or {}):
                for k, v in list(blk.items()):
                    if not F.num(v):
                        blk[k] = 0
                        L.setdefault("notes", []).append(f"pack-28 attribute {k} = {v!r} written as 0 (the "
                                                          "attribute is a number; the text is the study's note)")
        if cls in ("MeshPart", "Part + SpecialMesh", "Part + Decal", "Highlight"):
            mb, notes = conv_mesh(L, name)
            if mb is not None:
                L["mesh"] = mb
                if notes:
                    L.setdefault("fixes", []).append({"prop": "mesh.tweens[].to", "from": "prose", "to": "numbers",
                                                      "rule": "G9", "why": "; ".join(notes)[:600]})
        if cls == "Lights":
            L["props"], L["extra"] = conv_lights(L, ref_tier)
        if cls in ("Beam", "Trail"):
            L.pop("parent", None)
        layers.append(L)
    fixes_log += infer_twins(layers)
    tiers, row = card_tiers(typ, vn, src)
    focal = pick_focal(layers)
    for L in layers:
        if L["name"] == focal:
            L["rank"] = "hero"
    kind = meta_kind(typ, src, layers)
    cls_ = meta_class(typ, style, tiers)
    loopish = kind in ("loop", "ambient", "hold")
    meta = {"name": name, "type": typ, "variant": vn, "chapter": r.get("chapter", ""), "family": r.get("family", ""),
            "kind": kind, "style": style, "job": {"ambient": "ambience", "feedback": "feedback", "reward": "reward",
                                                   "cinematic": "reward (cinematic)"}[cls_],
            "class": cls_, "focal": focal,
            "viewers": "spectators" if (style == "candy" and typ.startswith("mesh.") and tiers) else "all",
            "event": ({"name": "loop", "origin": "loop"} if loopish else
                      {"name": "Rolled", "origin": "R"} if (style == "candy" and altar) else
                      {"name": "trigger", "origin": "trigger"}),
            # R16: only an ambient loop may keep playing under reduced motion; a moment keeps its hero only
            "reduced_motion": "keep" if cls_ == "ambient" else "hero_only",
            "tag": src.get("tag", ""), "use": src.get("use") or "",
            "about": (r.get("about") or "")[:400]}
    if style == "candy":
        meta["dim"] = False
    if tiers:
        meta["tiers"] = tiers
    if row:
        meta["momentRow"] = row
    camera = {"name": "CameraRoll"} if (style == "candy" and altar) else {"name": "booth_wide"}
    doc = {"schema": F.SCHEMA_ID, "meta": meta, "anchor": anchor, "camera": camera, "host": host}
    if parts:
        doc["parts"] = parts
    doc["attachments"] = src.get("attachments") or []
    doc["layers"] = layers
    doc["firing"] = src["firing"]
    if style == "candy" and isinstance(doc["firing"].get("contract"), dict):
        doc["firing"]["contract"]["preload"] = PRELOAD.format(name=name)
    if src.get("beats_ms") is not None:
        doc["beats_ms"] = src["beats_ms"]
    for k in ("budget", "scale", "unknowns", "verify", "tiers", "referenceTier", "palette", "waivers", "omitted",
              "siblingPick", "placementNotes", "tierNote", "extra"):
        if k in src:
            doc[k] = scrub_v1(src[k]) if k in ("palette", "placementNotes", "tierNote", "extra") else src[k]
    doc.setdefault("waivers", [])
    rename_refs(doc, rmap)
    blob = json.dumps(doc["layers"])
    if re.search("#000000", blob, re.I):
        doc["layers"] = json.loads(re.sub("#000000", F.INK, blob, flags=re.I))
        fixes_log.append(f"colours #000000 -> {F.INK} (our ink, never pure black)")
    doc["provenance"] = {"source": "refstudy/props/recipes_all.json", "recipe": typ, "variant": vn,
                         "chapter": r.get("chapter"), "family": r.get("family"),
                         "converted_by": "make_cards.py", "fixes": fixes_log}
    for fn in FIXES.get((typ, vn), []) + FIXES.get((typ, "*"), []) + FIXES.get(("*", style), []):
        fn(doc)
    for (rule, why, layer) in WAIVERS.get((typ, vn), []):
        w = {"rule": rule, "why": why}
        if layer:
            w["layers"] = [layer]
        doc["waivers"].append(w)
    if not doc["waivers"]:
        doc.pop("waivers")
    return doc


# ---------------------------------------------------------------------------------------------
# the known card defects (BUILD SPEC S1.5 item 2)
# ---------------------------------------------------------------------------------------------
def layer(doc, name):
    return next(L for L in doc["layers"] if L["name"] == name)


def record(doc, L, prop, frm, to, rule, why):
    (L if L is not None else doc).setdefault("fixes", []).append(
        {"prop": prop, "from": frm, "to": to, "rule": rule, "why": why})
    doc.setdefault("provenance", {}).setdefault("fixes", []).append(f"{(L or {}).get('name', 'card')}: {prop} {frm!r} -> {to!r} ({rule})")


def scale_size(L, peak):
    ks = L["props"]["Size"]
    old = F.seq_peak(ks)
    k = peak / old
    L["props"]["Size"] = [[x[0], round(x[1] * k, 4)] + ([round(x[2] * k, 4)] if len(x) > 2 else []) for x in ks]
    return old


@fix(("energy.trail", "candy"))
def _trail_ref_candy(doc):
    old = doc["scale"]["referenceStuds"]
    doc["scale"].update({"referenceStuds": 5.0, "reference": "the 5-stud dice the trails ride (their band is set by "
                                                             "the corner attachments)", "s": "dice size / 5"})
    record(doc, None, "scale.referenceStuds", old, 5.0, "G6", "2.16: a trail has no Size; the reference is the dice "
                                                              "width the corner attachments sit on")


@fix(("energy.trail", "pro"))
def _trail_ref_pro(doc):
    old = doc["scale"]["referenceStuds"]
    a = {x["name"]: x for x in doc["attachments"]}
    band = F.v_len(F.v_sub(a["T0"]["pos"], a["T1"]["pos"]))
    doc["scale"].update({"referenceStuds": round(band, 3), "reference": "the rig band T0-T1 (the blade length)",
                         "s": "blade length / 5.164"})
    record(doc, None, "scale.referenceStuds", old, round(band, 3), "G6",
           "2.16: a trail has no Size; the reference is the band between T0 and T1")


@fix(("element.smoke.impact_puff", "candy"))
def _puff_cap(doc):
    L = layer(doc, "Puff")
    old = scale_size(L, 2.5)
    record(doc, L, "props.Size (peak)", old, 2.5, "U4.5", "2.25: the Candy cap at Common is 2.5 (1 H); the whole "
                                                          "curve is scaled so its shape stays")


def _ground_anchor_note(doc):
    for a in doc["attachments"]:
        if "reward_epic" in str(a.get("note", "")):
            a["note"] = ("decision: the v1 reward_epic ring Offset (0, -5.5, 0) is retired with the v1 pack; ground "
                         "rings anchor at altar.ground_fx (-16, 0.16, -8)")
    doc["provenance"]["groundAnchor"] = ("reward_epic's v1 ring sat at Offset (0, -5.5, 0) from the dice (world y 5.31, "
                                         "near the cap top); it is retired with the v1 pack. T1 GroundFx anchors at "
                                         "altar.ground_fx (-16, 0.16, -8); burst.ground candy (host 0.66, FloorAtt "
                                         "-0.5) and ground.T1 candy (host 0.16) both land there.")


fix(("ground.T1", "candy"))(_ground_anchor_note)
fix(("burst.ground", "candy"))(_ground_anchor_note)


@fix(("*", "candy"))
@fix(("*", "pro"))
def _loop_rate(doc):
    """A loop whose study Rate sits only in its fire block (props Rate 0) never emits: the Rate moves to props."""
    for L in doc["layers"]:
        fire, p = L.get("fire") or {}, L.get("props") or {}
        fr = fire.get("Rate")
        if L.get("class") == "ParticleEmitter" and fire.get("mode") == "loop" and F.num(fr) and fr > 0 \
                and not (F.num(p.get("Rate")) and p["Rate"] > 0):
            record(doc, L, "props.Rate", p.get("Rate"), fr, "U0.2", "decision 7: the loop's Rate was only in the "
                                                                   "study's fire block; at Rate 0 the loop never emits")
            p["Rate"] = fr
            for st in doc["firing"]["contract"].get("steps") or []:
                if st.get("layer") == L["name"]:
                    st["action"] = re.sub(r"Rate 0\b", f"Rate {fr:g}", str(st.get("action", "")))


KIT_SINGLE = {"kit.ribbon_swoosh": "kit.ribbon_swoosh.single", "kit.candy_star.2x2": "kit.candy_star",
              "kit.needle_twinkle": "kit.needle_twinkle.single"}
# G13: a layer whose texture note names a shape the kit sheet is not (a floss wisp on a puff or boil sheet, a swirl
# ring or a static ring band on the thinning frosting-ring sheet) points at a kit.x role, drawn new at the layer's own
# layout, instead of playing a sheet it was never written for: (pattern in texture.kind, kit.x role, from roles).
KIT_X_BY_KIND = ((r"\bwisp", "kit.x.floss_wisp", ("kit.sugar_puff", "kit.floss_boil")),
                 (r"swirl[ _]ring", "kit.x.swirl_ring", ("kit.frosting_ring",)),
                 (r"static candy ring band", "kit.x.ring_band", ("kit.frosting_ring",)))


def _kit_role(doc, L, role, new, why, pro):
    record(doc, L, "texture.role", role, new, "G13", why)
    L["texture"]["role"] = new
    if pro:
        L.setdefault("changed", []).append({"prop": "texture.role", "library": role, "recipe": new, "kind": "kit",
                                            "why": why})
    return True


def kit_layout_fix(doc, L):
    """G13: a layer plays its kit texture at the texture's own layout (fxcommon.KIT_SHEETS, PLAYBOOK 2.15). In order:
    a layer whose texture note names another shape (KIT_X_BY_KIND) points at that kit.x role at its own layout; a
    Decal, UI image or a particle layer that shows one image (FlipbookLayout None) points at the sheet's single-image
    kit variant (KIT_SINGLE); any other particle layer takes the sheet's layout (a 4x4 sheet as Grid4x4 in a mode the
    sheet allows, a single image as None, a variant sheet as that sheet played static). A pro layer records the change
    in changed[] (G12). Returns True when the layer changed."""
    why = F.kit_layout_problem(L)
    if not why:
        return False
    t, cls = L.setdefault("texture", {}), L.get("class")
    role = t.get("role")
    spec = F.KIT_SHEETS[role]
    pro = doc["meta"].get("style") == "pro"
    note = (f"G13: the kit's {role} is {'a single image' if spec['layout'] == 'None' else 'a ' + spec['layout'] + ' sheet'}"
            " (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout")
    kind = str(t.get("kind") or "")
    for pat, xrole, frm in KIT_X_BY_KIND:
        if role in frm and re.search(pat, kind, re.I):
            return _kit_role(doc, L, role, xrole, note + f": the texture note asks for another shape ({kind[:60]!r}), a "
                                                         f"role the kit lacks, drawn new at the layer's layout", pro)
    single = KIT_SINGLE.get(role)
    if cls != "ParticleEmitter" or (single and ((L.get("props") or {}).get("FlipbookLayout") or "None") == "None"):
        if not single:
            return False
        return _kit_role(doc, L, role, single, note + f": a {cls} showing one image takes the single-image variant", pro)
    p = L.setdefault("props", {})
    keys = ("FlipbookLayout", "FlipbookMode", "FlipbookFramerate", "FlipbookStartRandom")
    old = {k: p.get(k) for k in keys if k in p}
    want = spec["layout"]
    p["FlipbookLayout"] = want
    if want == "None":
        t["grid"] = "single image"
        t.pop("frames", None)
    else:
        mode = p.get("FlipbookMode") or "Loop"
        if mode not in spec["modes"]:
            mode = spec["modes"][0]
        p["FlipbookMode"] = mode
        if spec.get("variant") and mode == "Loop":
            p["FlipbookFramerate"] = [0, 0]
            p["FlipbookStartRandom"] = True
        t["grid"] = want
        t["frames"] = spec["frames"]
        t["mode"] = mode
    new = {k: p.get(k) for k in keys if k in p}
    record(doc, L, "props.Flipbook*", old, new, "G13", note + f" (was: {why})")
    if pro:
        L.setdefault("changed", []).append({"prop": "Flipbook*", "library": old, "recipe": new, "kind": "kit",
                                            "why": note})
    return True


@fix(("*", "candy"))
@fix(("*", "pro"))
def _kit_layouts(doc):
    for L in doc["layers"]:
        kit_layout_fix(doc, L)


def _part(doc, name, base, why):
    L = layer(doc, name)
    L["partOf"] = base
    record(doc, L, "partOf", None, base, "R3", why + "; R3, U1.1 and U12.2 weigh it with its base as one element")


@fix(("energy.beam", "candy"))
def _beam_halves(doc):
    for a, b in (("RingHalfB", "RingHalfA"), ("HighlightHalfB", "HighlightHalfA")):
        _part(doc, a, b, "the two halves of one ring around the beam (front and back half at their own Z)")


@fix(("energy.trail", "candy"))
def _corner_trails(doc):
    _part(doc, "CornerTrailB", "CornerTrailA", "the same trail on the dice's opposite corner")


@fix(("ground.T4", "candy"))
def _rim_phases(doc):
    for n in ("RimHold", "RimClose"):
        _part(doc, n, "RimOpen", "a timed phase of the one rim (open, hold, close never overlap)")


def _set_focal(doc, name, why):
    old = doc["meta"]["focal"]
    for L in doc["layers"]:
        if L.get("rank") == "hero":
            L.pop("rank")
    layer(doc, name)["rank"] = "hero"
    doc["meta"]["focal"] = name
    record(doc, None, "meta.focal", old, name, "U12.1", why)


@fix(("burst.explosion", "candy"))
def _explosion_hero(doc):
    _set_focal(doc, "JellyRing", "PROPS 5.2: the jelly ring is the explosion's hero part (mesh.crown_burst and "
                                 "mesh.ring_shockwave replace it)")


@fix(("ground.T5", "candy"))
def _column_hero(doc):
    L = layer(doc, "InkEdge")
    L["twinOf"] = "BodyBeam"
    record(doc, L, "twinOf", None, "BodyBeam", "U12.1", "the ink edge is the column body's ink twin (wider, behind)")
    _set_focal(doc, "BodyBeam", "the light column's body is the hero; its ink edge is a twin")


def _set_role(doc, L, role, rule, why):
    t = L.setdefault("texture", {})
    record(doc, L, "texture.role", t.get("role"), role, rule, why)
    t["role"] = role
    t["kind"] = role


def _set_z(doc, L, z, rule, why):
    p = L["props"]
    record(doc, L, "props.ZOffset", p.get("ZOffset", 0), z, rule, why)
    p["ZOffset"] = z


def _set_delay(doc, name, sec, rule, why):
    L = layer(doc, name)
    record(doc, L, "attributes.EmitDelay", L["attributes"].get("EmitDelay", 0), sec, rule, why)
    L["attributes"]["EmitDelay"] = sec


@fix(("energy.slash", "candy"))
def _slash_one_swipe(doc):
    steps = doc["firing"]["contract"]["steps"]
    keep = [s for s in steps if not (s.get("t_ms") == 150 and s.get("layer") in ("SwooshUnderCopy", "SwooshBody"))]
    if len(keep) != len(steps):
        doc["firing"]["contract"]["steps"] = keep
        record(doc, None, "firing.contract.steps", "swoosh re-emitted at 150 ms", "one swipe at 0 ms", "U10.1",
               "section 3 #18: a second Emit of the same layer is a script per beat; the specks and glints are the hit")
    for s in keep:
        if s.get("t_ms") == 150:
            s["t_ms"] = 80
    for n in ("SugarSpecks", "Glints"):
        _set_delay(doc, n, 0.08, "U10.3", "the hit rides the swipe at +80 ms (a delay inside beat 1 is 50-120 ms); "
                                          "a second beat at +150 ms was too early for beat 2 (300-500 ms)")


@fix(("energy.ray_flare", "candy"))
def _ray_flare(doc):
    for s in doc["firing"]["contract"]["steps"]:
        if s.get("layer") == "Glints" and s.get("t_ms") == 150:
            s["t_ms"] = 100
    _set_delay(doc, "Glints", 0.1, "U10.3", "the glints ride the flare at +100 ms (inside beat 1, 50-120 ms); +150 ms "
                                            "was neither a delay nor a beat 2 (300-500 ms)")
    _part(doc, "CrossFlareV", "CrossFlareH", "the vertical bar of the one cross flare")
    L = layer(doc, "RayCard")
    t = L["texture"]
    record(doc, L, "texture.bars", None, 18, "R13", "the study's ray card has 18-24 wedges; R13 reads the bar count")
    t["bars"] = 18
    C = layer(doc, "CounterCard")
    C["texture"]["bars"] = 18
    record(doc, C, "texture.bars", None, 18, "R13", "the same ray card")


@fix(("body.anchor_aura", "candy"))
def _flank_twinkle(doc):
    _set_role(doc, layer(doc, "FlankTwinkle"), "kit.needle_twinkle", "U1.1",
              "a pedestal twinkle is the kit's #3 needle twinkle, not a second candy-star emitter at the same Z")


@fix(("body.limb_aura", "candy"))
def _limb_sparkles(doc):
    L = layer(doc, "Sparkles")
    old = L["parent"]
    L["parent"] = ["Head", "Torso", "Left Arm", "Right Arm"]
    record(doc, L, "parent", old, L["parent"], "U9.2", "six limbs emitting at one beat is 6 attachments for one role (> 4 "
                                                       "fails); the legs stay plain (the aura body still covers them)")


@fix(("element.fire.flame_source", "candy"))
def _flame_body(doc):
    L = layer(doc, "Body")
    old = copy.deepcopy(L["props"]["Color"])
    L["props"]["Color"][-1][1] = "#F2711C"
    record(doc, L, "props.Color", old, L["props"]["Color"], "R6", "the body's red end (#D42F48, hue 351) made the "
                                                                  "flame two hue families before the tier-coloured "
                                                                  "specks (a third); a deep-orange end (hue 24) keeps "
                                                                  "the flame one warm family")


@fix(("burst.hit", "candy"))
def _hit_pin(doc):
    L = layer(doc, "Pin")
    record(doc, L, "roleClass", canon(L), "flash", "T.TIER", "the hit's hero pin is its impact flash (one sprite, "
                                                             "0.22 s), not a tier-marker glint")
    L["roleClass"] = "flash"


@fix(("energy.lightning", "candy"))
def _two_bolts(doc):
    L = layer(doc, "SugarCrackle")
    steps = doc["firing"]["contract"]["steps"]
    doc["firing"]["contract"]["steps"] = [x for x in steps if not (x.get("layer") == "SugarCrackle" and x.get("t_ms") == 60)]
    for x in doc["firing"]["contract"]["steps"]:
        if x.get("layer") == "SugarCrackle":
            x["action"] = "Emit(2)"
    record(doc, L, "attributes.EmitCount", L["attributes"].get("EmitCount"), 2, "U10.1",
           "the two bolts leave in one Emit(2) (the static 2x2 sheet gives each its own shape); a re-emit at 60 ms is "
           "a script per beat (section 3 #18)")
    L["attributes"]["EmitCount"] = 2


@fix(("ground.T1", "candy"))
def _echo_ring(doc):
    R2 = layer(doc, "Ring2")
    _part(doc, "Ring2", "Ring", "the Legendary echo ring is the ring's second pulse (PROPS 5.2: 'support ring + Ring2')")
    old = F.seq_peak(R2["props"]["Size"], 1.0)
    R2["props"]["Size"] = scaled(R2["props"]["Size"], 0.85)
    record(doc, R2, "props.Size (peak)", old, round(old * 0.85, 3), "U7.2", "the echo is smaller than the ring it "
                                                                            "follows (never an exact duplicate)")


EPIC_UP = ["Epic", "Legendary", "Mythic"]


@fix(("burst.ink", "candy"))
def _ink_star(doc):
    L = layer(doc, "InkStar")
    record(doc, L, "roleClass", canon(L), "flash", "U4.1", "the ink hit's blunt starburst is its impact flash (one "
                                                           "sprite, 0.17 s), not a tail glint (K3: 0.5-0.95); it "
                                                           "stays an Epic+ accent (a Common moment has 2 layers)")
    L["roleClass"] = "flash"
    L["tiers"] = EPIC_UP


@fix(("burst.slashhit", "candy"))
def _slashhit_pin(doc):
    L = layer(doc, "HitPin")
    record(doc, L, "roleClass", canon(L), "flash", "U4.1", "the hit pin is the hit's impact flash (one sprite, 0.2 s), "
                                                           "not a tail glint (K3: 0.5-0.95); it stays an Epic+ "
                                                           "accent (a Common moment has 2 layers)")
    L["roleClass"] = "flash"
    L["tiers"] = EPIC_UP


@fix(("element.wind.gust", "candy"))
def _gust_whoosh(doc):
    L = layer(doc, "Whoosh")
    record(doc, L, "roleClass", canon(L), "wind", "C1", "the faint whoosh is a wind layer: a soft hero fades by design "
                                                        "(L5); C1's opaque rule is for stickers and rings")
    L["roleClass"] = "wind"


@fix(("energy.charge", "candy"))
def _charge_builds(doc):
    """TM4: the tease is an anticipation. It fires at R - lead, builds (the ring collapses over the whole lead, the
    strands fill its second half) and its last particle dies on R, at each tier's own lead."""
    m = doc["meta"]
    lead = {"Epic": 300, "Legendary": 600, "Mythic": 800}
    record(doc, None, "meta.job / kind / event", {"job": m.get("job"), "kind": m.get("kind"), "event": m.get("event")},
           {"job": "anticipation", "kind": "burst", "event.lead_ms": 600, "event.tierLead_ms": lead}, "TM4",
           "the tease plays before R: it is fired at R - lead_ms and judged as a build-up (TM4), not as a reward")
    m["job"] = "anticipation (the tease before R)"
    m["kind"] = "burst"
    m["event"] = {"name": "Rolled", "origin": "R", "lead_ms": 600, "tierLead_ms": lead,
                  "note": "fire at R - lead_ms: PROPS 5.2 C15 (Epic 300, Legendary 600, Mythic 800 ms)"}
    S = layer(doc, "TeaseStrands")
    _set_role(doc, S, "kit.sugar_streak", "G13", "a strand is the kit's streak (a line drawn along X, no lit side); "
                                                 "the spokes take their angle from Rotation")
    S["fire"] = {"mode": "spurt", "note": "Rate for EmitDuration after EmitDelay (FxPlayer): no script"}
    S["props"]["Enabled"] = False
    S["attributes"].update({"EmitDelay": 0.15, "EmitDuration": 0.2})
    S["tierAttributes"] = {"Epic": {"EmitDelay": 0.06, "EmitDuration": 0.05},
                           "Mythic": {"EmitDelay": 0.25, "EmitDuration": 0.3}}
    S.setdefault("tierProps", {}).setdefault("Epic", {})["Lifetime"] = [0.15, 0.2]
    record(doc, S, "fire / attributes", "loop for the tease length", "spurt: EmitDelay 0.15, EmitDuration 0.2 "
           "(Epic 0.06 / 0.05, Mythic 0.25 / 0.3)", "TM4", "the strands fill the second half of the lead and stop at "
           "R - Lifetime max, so the last strand dies on R")
    C = layer(doc, "CollapseRing")
    C["props"]["Lifetime"] = [0.6, 0.6]
    C.setdefault("tierProps", {}).setdefault("Mythic", {})["Lifetime"] = [0.8, 0.8]
    record(doc, C, "tierProps.Mythic.Lifetime", None, [0.8, 0.8], "TM4", "the ring collapses over the whole lead and "
                                                                         "closes on R: 0.6 s, Mythic 0.8 s")
    con = doc["firing"]["contract"]
    con.pop("loop", None)
    con["steps"] = [s for s in con["steps"] if s.get("layer") != "TeaseStrands"]
    con["steps"].append({"t_ms": 150, "layer": "TeaseStrands", "action": "Rate 40 for EmitDuration 0.2 s after "
                                                                         "EmitDelay 0.15 s (FxPlayer; times from R - 600 ms)"})


# ---------------------------------------------------------------------------------------------
# documented departures that stay (S1.5 item 2): (type, variant) -> [(rule, why, layer or None)]
# ---------------------------------------------------------------------------------------------
def waive(key, rule, why, *layers):
    for L in layers or (None,):
        WAIVERS.setdefault(key, []).append((rule, why, L))


FLOOR_RING = ("a floor ring lies flat and reads {deg} deg from {cam} (< 25): an ellipse about {k} as tall as wide. The "
              "U11 remedy (a FacingCamera twin or a 10 deg tilt of its attachment) is judged in the sim (S2) with the "
              "drawn ring; the card keeps the study's flat read")
for key, lay, deg, cam in [(("burst.ground", "candy"), "Ring", 19.7, "CameraRoll"),
                           (("ground.T1", "candy"), "Ring2", 19.7, "CameraRoll"),
                           (("body.limb_aura", "candy"), "FloorSwirl", 22, "booth_wide"),
                           (("body.anchor_aura", "candy"), "FloorRing", 22, "booth_wide"),
                           (("body.heal_buff", "candy"), "LuckRing", 21.7, "booth_wide"),
                           (("element.smoke.impact_puff", "candy"), "GroundRing", 15, "booth_wide"),
                           (("element.water.splash", "candy"), "Ripple", 16.2, "booth_wide"),
                           (("element.wind.gust", "candy"), "SwirlRing", 21, "booth_wide")]:
    waive(key, "U11", FLOOR_RING.format(deg=deg, cam=cam, k=f"{math.sin(math.radians(deg)):.2f}"), lay)
waive(("burst.slashhit", "candy"), "U11", "the swipe arc is a flat card in the slash plane, read 15.1 deg from "
      "booth_wide (< 25): the slash reads as a thin arc on purpose; a tilt toward the camera is judged in the sim (S2)",
      "SwipeArc")
waive(("energy.beam", "candy"), "U11", "the ring halves wrap the beam horizontally and are seen 2.1 deg from "
      "CameraRoll (< 25): a band across the beam by design (front and back half at their own Z)",
      "RingHalfA", "RingHalfB", "HighlightHalfA", "HighlightHalfB")
waive(("mesh.swirl_pillar", "candy"), "U11", "the contact ring circles the pillar's foot, seen 4.8 deg from "
      "CameraRoll (< 25): a band at the base by design; the pillar's mesh carries the read", "ContactRing")
SLOW_RING = ("a slow ambient ring: its 16 kit frames (a slow thinning) spread over {life} s = {fps} fps (< 16). "
             "Reaching 16 fps would cut the life to 1 s and double the pulse rate, which the restraint rule rejects; "
             "the frame steps are judged in the sim (S2) with the drawn sheet")
waive(("body.limb_aura", "candy"), "U10.5", SLOW_RING.format(life=1.2, fps=13.3), "FloorSwirl")
waive(("body.anchor_aura", "candy"), "U10.5", SLOW_RING.format(life=1.5, fps=10.7), "FloorRing")
waive(("body.pet_aura", "candy"), "U10.5", SLOW_RING.format(life=2.0, fps=8), "PulseRing")
waive(("body.hold", "candy"), "U1.4", "InMotes gather into the hold point: 0.3 s at negative Speed from the "
      "GatherBox (a converging mote, Size -> 0 at the point); the mote loop band 0.8-3.0 s would overshoot the point",
      "InMotes")
waive(("body.hold", "candy"), "TM5", "InMotes gather into the hold point: every mote must arrive, so its Lifetime is "
      "the way / Speed (0.3 s), not a +-30 % range; the box they start from puts them out of step", "InMotes")
waive(("energy.charge", "candy"), "U1.4", "the collapse ring lives exactly the lead (0.6 s, Mythic 0.8 s) so it "
      "closes on R (TM4); a ring's own band would run past R", "CollapseRing")


# ---------------------------------------------------------------------------------------------
# Candy repairs: fxlint FAIL rows a rule can repair without an artist (S1.5 item 2). make_cards lints the card,
# applies the repair of each FAIL row, and lints again (a few passes). Every repair is recorded in `fixes`;
# what no rule can repair stays for a documented waiver (WAIVERS).
# ---------------------------------------------------------------------------------------------
REPAIRS = {}
VARIANT_SHEETS = ("kit.candy_bits", "kit.sugar_crackle")      # 2x2 variants: a static flipbook (C: texture specs 2)
KIT_FRAMES = {"kit.frosting_ring": 16, "kit.sugar_puff": 16, "kit.ribbon_swoosh": 12, "kit.floss_boil": 16,
              "kit.needle_twinkle": 10}
KIT_GRID = {"kit.frosting_ring": "Grid4x4", "kit.sugar_puff": "Grid4x4", "kit.ribbon_swoosh": "Grid4x4",
            "kit.floss_boil": "Grid4x4", "kit.needle_twinkle": "Grid4x4"}   # the PLAYBOOK 2.15 kit sheets


def repairs(*rules):
    def deco(fn):
        for r in rules:
            REPAIRS.setdefault(r, []).append(fn)
        return fn
    return deco


def row_tier(r):
    return r["gate"].rsplit("@", 1)[1] if "@" in r["gate"] else None


def scaled(v, k):
    if F.num(v):
        return round(float(v) * k, 4)
    return [[x[0], round(x[1] * k, 4)] + ([round(x[2] * k, 4)] if len(x) > 2 else []) for x in v]


def life(L):
    lt = (L.get("props") or {}).get("Lifetime")
    return (float(lt), float(lt)) if F.num(lt) else F.rng(lt, (5.0, 10.0))


def canon(L):
    return F.canonical_role(L.get("role"), L.get("name"), L.get("roleClass"))


TEX_CANON = {"kit.frosting_ring": "ring", "kit.sugar_puff": "puff", "kit.sugar_dot": "mote", "kit.candy_star": "glint",
             "kit.needle_twinkle": "glint", "kit.sugar_streak": "streak", "kit.candy_bits": "bits",
             "kit.ribbon_swoosh": "crescent", "kit.stripe_rays": "rays", "kit.soft_halo": "glow",
             "kit.floss_boil": "fire", "kit.sugar_crackle": "lightning", "kit.heart_sticker": "symbol"}


def _align_role(doc, L):
    """The role family is read from the study's words ('dust ring' -> mote); when the texture role names another
    family, the layer's roleClass follows the texture (the band and median of what is drawn)."""
    fam = TEX_CANON.get((L.get("texture") or {}).get("role"))
    if not fam or fam == canon(L) or L.get("roleClass"):
        return False
    record(doc, L, "roleClass", canon(L), fam, "U4.1", f"the texture role {L['texture']['role']} draws a {fam}; the "
                                                       f"study's words read as {canon(L)}")
    L["roleClass"] = fam
    return True


def converging(L):
    p = L.get("props") or {}
    return L.get("motion") == "converge" or F.rng(p.get("Speed"), (0, 0))[1] < 0 or p.get("ShapeInOut") == "Inward" \
        or bool(fxlint.CONVERGE.search(f"{L.get('role')} {L['name']}"))


@repairs("R15", "R7", "U6.6")
def _light_emission(doc, L, r):
    if "#000000" in r["gate"]:
        blob = json.dumps({k: doc.get(k) for k in ("layers", "host", "parts")})
        if not re.search("#000000", blob, re.I):
            return False
        new = json.loads(re.sub("#000000", F.INK, blob, flags=re.I))
        doc.update({k: v for k, v in new.items() if v is not None})
        record(doc, None, "colours", "#000000", F.INK, "U6.6", "ink is #0B0820, never #000000")
        return True
    targets = [L] if (L is not None and r["rule"] == "U6.6") else doc["layers"]
    changed = False
    for M in targets:
        if M.get("class") not in ("ParticleEmitter", "Trail", "Beam"):
            continue
        blocks = [("props", M.get("props") or {})] + [(f"tierProps.{t}", b) for t, b in (M.get("tierProps") or {}).items()
                                                      if isinstance(b, dict)]
        for where, b in blocks:
            le = b.get("LightEmission")
            if F.num(le) and le > 0.3 + 1e-9:
                record(doc, M, f"{where}.LightEmission", le, 0.3, r["rule"], "Candy in a bright scene: LightEmission "
                       "<= 0.3 (R15, the judges' b1 glint value); it also keeps additive layers under R7")
                b["LightEmission"] = 0.3
                changed = True
    return changed


@repairs("R16")
def _reduced(doc, L, r):
    m = doc["meta"]
    if m.get("class") == "ambient" or m.get("reduced_motion") in ("off", "static", "hero_only"):
        return False
    record(doc, None, "meta.reduced_motion", m.get("reduced_motion"), "hero_only", "R16",
           "only an ambient loop may keep playing under reduced motion")
    m["reduced_motion"] = "hero_only"
    return True


def directional(L):
    """U2.6b: the layer's sheet has a lit side, an upright pose or a one-way erosion (fxlint.Linter.directional)."""
    t = L.get("texture") or {}
    if isinstance(t.get("directional"), bool):
        return t["directional"]
    return t.get("role") in F.KIT_DIRECTIONAL


ROT_SAFE = 15.0          # inside U2.6b's +-20


@repairs("U2.6", "U2.6b")
def _rotation(doc, L, r):
    if L is None:
        return False
    p = L["props"]
    if not directional(L):
        if r["rule"] == "U2.6b":
            return False
        record(doc, L, "props.Rotation", p.get("Rotation"), [0, 360], "U2.6", "section 3 #13: the sprites of one "
                                                                              "emitter never share one angle")
        p["Rotation"] = [0, 360]
        return True
    rot, spin = F.rng(p.get("Rotation"), (0, 0)), F.rng(p.get("RotSpeed"), (0, 0))
    changed = False
    if max(abs(rot[0]), abs(rot[1])) > F.ROT_NARROW or (rot[1] - rot[0] < 1e-6 and max(abs(spin[0]), abs(spin[1])) < 1e-6):
        record(doc, L, "props.Rotation", p.get("Rotation"), [-ROT_SAFE, ROT_SAFE], r["rule"],
               "the sheet has a lit side (or erodes one way): the sprites differ by a small tilt, never by a turn")
        p["Rotation"] = [-ROT_SAFE, ROT_SAFE]
        changed = True
    if max(abs(spin[0]), abs(spin[1])) > F.ROT_NARROW:
        new = [max(-ROT_SAFE, min(ROT_SAFE, spin[0])), max(-ROT_SAFE, min(ROT_SAFE, spin[1]))]
        record(doc, L, "props.RotSpeed", p.get("RotSpeed"), new, r["rule"], "a slow sway keeps the lit side up")
        p["RotSpeed"] = new
        changed = True
    return changed


@repairs("U0.2")
def _defaults(doc, L, r):
    if L is None or "Transparency 0 constant" not in r["note"]:
        return False
    p = L["props"]
    sz, pk = p.get("Size"), F.seq_peak(p.get("Size"), 1.0)
    if pk > 0 and F.seq_at(sz, 0.0, 1.0) <= 0.1 * pk + 1e-9 and F.seq_at(sz, 1.0, 1.0) <= 0.1 * pk + 1e-9:
        L.setdefault("reasons", {})["Transparency"] = ("opaque on purpose: a Candy sticker stays solid; the Size curve "
                                                       "(0 at birth and death) hides both ends (U2.3)")
        record(doc, L, "reasons.Transparency", None, "opaque sticker", "U0.2", "the constant 0 is a decision, now written")
    else:
        old = p.get("Transparency")
        p["Transparency"] = [[0, 1, 0], [0.1, 0, 0], [0.75, 0, 0], [1, 1, 0]]
        record(doc, L, "props.Transparency", old, p["Transparency"], "U0.2", "a fade in and out (U2.3)")
    return True


@repairs("U3.3")
def _drag(doc, L, r):
    if L is None or converging(L):
        return False
    p = L["props"]
    sp = F.rng(p.get("Speed"), (5, 5))
    vmax = max(abs(sp[0]), abs(sp[1]))
    lo = life(L)[0]
    old = float(p.get("Drag") or 0)
    new = math.ceil(max(3.3219 / lo if lo > 0 else 0, vmax / 5.2) * 10 - 1e-6) / 10
    if new <= old + 1e-9:
        return False
    record(doc, L, "props.Drag", old, new, "U3.3", f"Candy: Speed {vmax:g} <= 5.2 x Drag, and the half-life t90 "
                                                    f"(3.32 / Drag = {3.3219 / new:.2f} s) inside Lifetime min {lo:g} s")
    p["Drag"] = new
    # the reach (Speed / Drag) is the design: a higher Drag for t90 takes the Speed with it, as far as C3 allows
    k = min(new / old, 5.2 * new / vmax) if old > 0 and vmax > 0 else 1.0
    if k > 1.0 + 1e-6 and vmax <= 5.2 * old + 1e-9:
        ns = [round(sp[0] * k, 3), round(sp[1] * k, 3)]
        record(doc, L, "props.Speed", p.get("Speed"), ns, "U3.3", f"reach kept at {vmax / old:.2f} studs (Speed / "
                                                                   "Drag): the piece stops sooner, not nearer")
        p["Speed"] = ns
    return True


@repairs("U10.5")
def _flipbook(doc, L, r):
    if L is None or "FlipbookFramerate" in r["gate"]:
        return False
    t, p = L.setdefault("texture", {}), L["props"]
    if t.get("role") == "kit.sugar_streak" and "sprinkle" in f"{L['name']} {L.get('role')}".lower():
        _set_role(doc, L, "kit.candy_bits", "U10.5", "sprinkles are the candy-bits sheet's sprinkle variant")
    if t.get("role") in VARIANT_SHEETS:
        old = {k: p.get(k) for k in ("FlipbookLayout", "FlipbookMode", "FlipbookFramerate", "FlipbookStartRandom")}
        p.update({"FlipbookLayout": "Grid2x2", "FlipbookMode": "Loop", "FlipbookFramerate": [0, 0],
                  "FlipbookStartRandom": True})
        t["grid"] = "Grid2x2"
        record(doc, L, "props.Flipbook*", old, "static 2x2 (StartRandom, 0 fps)", "U10.5",
               "a 2x2 variant sheet is a static flipbook (one shape per particle); a OneShot would morph each piece "
               "through four shapes at 4 frames per life")
        return True
    g = KIT_GRID.get(t.get("role"))
    if g and p.get("FlipbookLayout") != g:
        record(doc, L, "props.FlipbookLayout", p.get("FlipbookLayout"), g, "U10.5",
               f"the kit's {t.get('role')} sheet is {g[4:]}: more frames per life")
        p["FlipbookLayout"] = g
        t["grid"] = g
        if t.get("frames"):
            t["frames"] = KIT_FRAMES[t["role"]]
        return True
    return False


@repairs("U1.4")
def _lifetime(doc, L, r):
    m = re.match(r"([\d.]+)-([\d.]+) s", r["limit"])
    if L is None or not m or converging(L):
        return False
    if _align_role(doc, L):
        return True
    blo, bhi = float(m.group(1)), float(m.group(2))
    lo, hi = life(L)
    nlo, nhi = lo, hi
    if nhi > bhi:
        k = bhi / nhi
        nlo, nhi = nlo * k, bhi
    if nlo < blo:
        k = blo / max(nlo, 1e-6)
        nlo, nhi = blo, min(nhi * k, bhi)
    nlo, nhi = round(nlo, 3), round(max(nhi, nlo), 3)
    if (nlo, nhi) == (lo, hi):
        return False
    record(doc, L, "props.Lifetime", [lo, hi], [nlo, nhi], "U1.4", f"into the role band {r['limit']} (scaled, the "
                                                                   "spread kept where the band allows)")
    L["props"]["Lifetime"] = [nlo, nhi]
    return True


@repairs("U4.1")
def _size_band(doc, L, r):
    m = re.match(r"([\d.]+)-([\d.]+)", r["limit"])
    if L is None or not m:
        return False
    if _align_role(doc, L):
        return True
    lo, hi = float(m.group(1)), float(m.group(2))
    p = L["props"]
    pk = F.seq_peak(p.get("Size"), 1.0)
    fm = re.search(r"\((\w+), (\w+)\)", r["limit"])
    inband = bool(fm) and (fm.group(2), fm.group(1)) in F.SIZE_BAND_IN
    if inband:                         # K3: a tail glint and a loop mote land inside their band
        target = hi if pk > hi else lo
    else:
        target = round(1.5 * hi - 0.01, 3) if pk > hi else round(lo / 2 + 0.01, 3)
    if pk <= 0:
        return False
    old = p["Size"]
    p["Size"] = scaled(old, target / pk)
    record(doc, L, "props.Size (peak)", round(pk, 3), target, "U4.1",
           f"into the K3 band {r['limit']} (the curve's shape kept)" if inband else
           f"to the edge of the role ladder {r['limit']} (the smallest change; the curve's shape kept)")
    return True


@repairs("U4.1")
def _kit_min(doc, L, r):
    """A kit bit under the Size its colour shows at: fewer, bigger pieces at the same mass (count x Size^2); where
    that leaves under half the role's median count (or under 3 live in a loop), the layer becomes specks."""
    if L is None or "the kit draws" not in r["gate"]:
        return False
    role = L["texture"]["role"]
    need = F.KIT_MIN_SIZE[role]
    p, a = L["props"], L.setdefault("attributes", {})
    pk = F.seq_peak(p.get("Size"), 1.0)
    if pk <= 0:
        return False
    k = (pk / need) ** 2
    n, ec, rate = F.instance_count(L), a.get("EmitCount"), float(p.get("Rate") or 0)
    med = F.EMITCOUNT_MEDIAN.get(canon(L), 15)
    why = f"{role} is drawn from Size {need}: under it an ink line is most of the piece (art gate PX.ink)"
    if F.num(ec) and ec > 0 and math.floor(ec * k) * n >= math.ceil(med / 2):
        new = math.floor(ec * k)
        p["Size"] = scaled(p["Size"], need / pk)
        for tp in (L.get("tierProps") or {}).values():
            if isinstance(tp, dict) and "Size" in tp:
                tp["Size"] = scaled(tp["Size"], need / pk)
        record(doc, L, "props.Size (peak) / attributes.EmitCount", [round(pk, 3), ec], [need, new], "U4.1",
               why + f"; fewer, bigger pieces at the same mass ({new} x {n} copies)")
        a["EmitCount"] = new
        _sync_emit(doc, L, new)
        return True
    if not F.num(ec) and rate * k * life(L)[1] >= 3.0:
        new = round(rate * k, 2)
        p["Size"] = scaled(p["Size"], need / pk)
        record(doc, L, "props.Size (peak) / props.Rate", [round(pk, 3), rate], [need, new], "U4.1",
               why + "; fewer, bigger pieces at the same mass")
        p["Rate"] = new
        return True
    was = canon(L)
    _kit_role(doc, L, role, F.SPECK_ROLE, why + f"; too few pieces would be left at Size {need}, so the layer plays "
              "specks (a tinted dot with no line) in the same role", False)
    for key in ("grid", "frames", "mode"):
        L["texture"].pop(key, None)
    L["roleClass"] = L.get("roleClass") or was        # the layer keeps its role's bands: only the drawing changes
    return True


@repairs("U4.5")
def _size_cap(doc, L, r):
    T = row_tier(r)
    if L is None or T not in F.SIZE_CAP:
        return False
    cap = F.SIZE_CAP[T]
    tp = (L.get("tierProps") or {}).get(T) or {}
    base = tp.get("Size", L["props"].get("Size"))
    pk = F.seq_peak(base, 1.0)
    if pk <= cap + 1e-9:
        return False
    if not doc["meta"].get("tiers"):
        L["props"]["Size"] = scaled(L["props"]["Size"], cap / pk)
        record(doc, L, "props.Size (peak)", round(pk, 3), cap, "U4.5", f"the Candy cap for a tier-less card is the "
                                                                       f"lowest tier's ({T} {cap})")
    else:
        L.setdefault("tierProps", {}).setdefault(T, {})["Size"] = scaled(base, cap / pk)
        record(doc, L, f"tierProps.{T}.Size (peak)", round(pk, 3), cap, "U4.5", f"the Candy {T} cap; the higher tiers "
                                                                                 "keep their own caps")
    return True


@repairs("U1.3")
def _emit_median(doc, L, r):
    if L is None:
        return False
    a = L["attributes"]
    ec = a.get("EmitCount")
    m = re.search(r"of (\d+)", r["limit"])
    if not F.num(ec) or not m:
        return False
    if _align_role(doc, L):
        return True
    med, n = int(m.group(1)), F.instance_count(L)
    tot = ec * n
    if L["name"] == doc["meta"].get("focal"):
        L.setdefault("reasons", {})["EmitCount"] = (f"the hero's count: {tot} {canon(L)}s are the focal element (the "
                                                    f"role median {med} is for a support)")
        record(doc, L, "reasons.EmitCount", None, "the hero's count", "U1.3", "the focal element keeps its count")
        return True
    if tot == 1:
        L.setdefault("reasons", {})["EmitCount"] = (f"one on purpose: a single {canon(L)} marks the moment (the role "
                                                    f"median {med} is for showers)")
        record(doc, L, "reasons.EmitCount", None, "one on purpose", "U1.3", "the single sprite is the design")
        return True
    new = max(1, math.ceil(med / 2 / n)) if tot < med / 2 else max(1, math.floor(2 * med / n))
    record(doc, L, "attributes.EmitCount", ec, new, "U1.3", f"within x2 of the {canon(L)} median {med} "
                                                            f"({new} x {n} copies)")
    a["EmitCount"] = new
    _sync_emit(doc, L, new)
    return True


def _sync_emit(doc, L, n):
    for s in doc["firing"]["contract"].get("steps") or []:
        if s.get("layer") == L["name"]:
            s["action"] = re.sub(r"Emit\(\d+\)", f"Emit({n})", str(s.get("action", "")))


@repairs("U10.1")
def _emit_total(doc, L, r):
    if L is None:
        return False
    a = L["attributes"]
    if "EmitCount total" in r["gate"]:
        cap = int(re.search(r"<= (\d+)", r["limit"]).group(1))
        n = F.instance_count(L)
        new = max(1, cap // n)
        if new >= a.get("EmitCount", 0):
            return False
        record(doc, L, "attributes.EmitCount", a.get("EmitCount"), new, "U10.1", f"X2: <= {cap} per burst layer "
                                                                                  f"({new} x {n} copies)")
        a["EmitCount"] = new
        _sync_emit(doc, L, new)
        return True
    if "delays live in EmitDelay" in r["gate"]:
        ts = [s.get("t_ms") for s in doc["firing"]["contract"]["steps"] if s.get("layer") == L["name"]
              and fxlint.EMIT_RE.search(str(s.get("action", "")))]
        if len(ts) != 1:
            return False
        record(doc, L, "attributes.EmitDelay", a.get("EmitDelay", 0), ts[0] / 1000.0, "U10.1",
               "section 3 #18: the contract's delay lives in EmitDelay (FxPlayer fires it; no script per beat)")
        a["EmitDelay"] = ts[0] / 1000.0
        return True
    return False


@repairs("U10.4")
def _overlap(doc, L, r):
    if L is None or "overlap" not in r["gate"]:
        return False
    hi = life(L)[1]
    old = float(L["props"].get("Rate") or 0)
    if old <= 0:
        return False
    new = math.ceil(1.5 / hi * 10 - 1e-6) / 10
    record(doc, L, "props.Rate", old, new, "U10.4", f"section 3 #31: Rate x Lifetime >= 1.5 ({new:g} x {hi:g} s), so "
                                                    "the loop never blinks empty")
    L["props"]["Rate"] = new
    for s in doc["firing"]["contract"].get("steps") or []:
        if s.get("layer") == L["name"]:
            s["action"] = re.sub(r"Rate [\d.]+", f"Rate {new:g}", str(s.get("action", "")))
    return True


@repairs("U3.6")
def _locked(doc, L, r):
    if L is None:
        return False
    if canon(L) in ("mote", "glint", "bits", "streak", "puff"):
        L.setdefault("reasons", {})["LockedToPart"] = ("left behind on purpose: a moving host sheds its "
                                                       f"{canon(L)}s as a short wake")
        record(doc, L, "reasons.LockedToPart", None, "a wake", "U3.6", "the free particles are the wake")
    else:
        record(doc, L, "props.LockedToPart", L["props"].get("LockedToPart"), True, "U3.6",
               "a ring, glow or core rides its moving host")
        L["props"]["LockedToPart"] = True
    return True


@repairs("U5.4")
def _body_rule(doc, L, r):
    """Body rule, the smallest change per layer: a glint or mote just over 0.1 H shrinks to 0.1 H and stays in
    front; any other sprite >= 0.1 H in front moves to Z -1 (the offenders keep their order: -1, -1.1, ...,
    stepping past a Z another role already holds)."""
    sym = [M for M in doc["layers"] if M.get("class") == "ParticleEmitter" and canon(M) != "symbol"
           and TEX_CANON.get((M.get("texture") or {}).get("role")) == "symbol"]
    if any([_align_role(doc, M) for M in sym]):
        return True   # a heart / emote sticker is a symbol: symbols may sit in front
    pes = [M for M in doc["layers"] if M.get("class") == "ParticleEmitter" and canon(M) != "symbol"]
    z_of = {M["name"]: float(M["props"].get("ZOffset", 0) or 0) for M in pes}
    off = [M for M in pes if z_of[M["name"]] > -1 + 1e-9 and 2 * F.seq_peak(M["props"].get("Size"), 1.0) / F.H > 0.1 + 1e-9]
    if not off:
        return False
    z = -1.0
    for M in sorted(off, key=lambda x: -z_of[x["name"]]):
        drawn = 2 * F.seq_peak(M["props"].get("Size"), 1.0) / F.H
        if canon(M) in ("glint", "mote") and drawn <= 0.2 + 1e-9:
            k = 0.099 / drawn
            old = F.seq_peak(M["props"]["Size"], 1.0)
            M["props"]["Size"] = scaled(M["props"]["Size"], k)
            record(doc, M, "props.Size (peak)", round(old, 3), round(old * k, 3), "U5.4", "body rule: a glint or mote "
                   "<= 0.1 H may sit in front of the body; this one was just over, so it shrinks and keeps its Z")
            continue
        taken = [z_of[x["name"]] for x in pes if x not in off and canon(x) != canon(M)]
        while any(abs(z - t) < 0.05 for t in taken):
            z -= 0.1
        _set_z(doc, M, round(z, 3), "U5.4", "body rule: a sprite >= 0.1 H sits behind the body (Z <= -1)")
        z_of[M["name"]] = z
        z -= 0.1
    return True


@repairs("U5.1")
def _role_z(doc, L, r):
    if L is None or "no two roles" not in r["gate"]:
        return False
    z = float(L["props"].get("ZOffset", 0) or 0)
    _set_z(doc, L, round(z + 0.5, 3), "U5.1", "section 3 #2: two roles never share one Z (a role step)")
    return True


@repairs("U3.5")
def _bits_rise(doc, L, r):
    if L is None or r.get("where") is None or "bits rise" not in r["gate"]:
        return False
    old = L["props"].get("Acceleration")
    L["props"]["Acceleration"] = [0, 4, 0]
    record(doc, L, "props.Acceleration", old, [0, 4, 0], "U3.5", "Candy bits float up (+3..+6); only coins fall")
    return True


@repairs("U3.1")
def _flat_speed(doc, L, r):
    if L is None:
        return False
    old = L["props"].get("Speed")
    L["props"]["Speed"] = [0.01, 0.01]
    record(doc, L, "props.Speed", old, [0.01, 0.01], "U3.1", "a flat card (VelocityPerpendicular) takes its facing from "
                                                             "a tiny Speed; it grows by Size, it does not travel")
    return True


@repairs("U4.6")
def _host_ratio(doc, L, r):
    if L is None:
        return False
    ratio = float(r["value"])
    if ratio >= 0.6:
        return False
    k = ratio / 0.62
    old = F.seq_peak(L["props"]["Size"], 1.0)
    L["props"]["Size"] = scaled(L["props"]["Size"], k)
    record(doc, L, "props.Size (peak)", round(old, 3), round(old * k, 3), "U4.6", "host / drawn width >= 0.6 (the "
                                                                                  "sprite no larger than its host)")
    return True


_SCALED = set()


@repairs("R3")
def _hierarchy(doc, L, r):
    """Scales an over-heavy support (or backdrop) toward 0.45 x (0.9 x) the hero's mass, by Size (mass goes with
    Size^2), never below 0.6 x its size in one step; what stays heavy gets a documented waiver."""
    changed = False
    names = {x["name"]: x for x in doc["layers"]}
    for m in re.finditer(r"(\w+?)(?:_\d+)? (backdrop )?mass ([\d.e+-]+) > ([\d.]+) x hero ([\d.e+-]+)", r["note"]):
        nm, back, ms, ratio, hm = m.group(1), m.group(2), float(m.group(3)), float(m.group(4)), float(m.group(5))
        M = names.get(nm)
        if M is None or M.get("class") not in ("ParticleEmitter", "ImageLabel") or nm in _SCALED:
            continue
        k = max(0.6, math.sqrt((0.9 if back else 0.45) * hm / ms)) if ms > 0 else 1.0
        if k >= 0.999:
            continue
        _SCALED.add(nm)
        need = F.KIT_MIN_SIZE.get((M.get("texture") or {}).get("role")) if M["class"] == "ParticleEmitter" else None
        ec = (M.get("attributes") or {}).get("EmitCount")
        if need and F.num(ec) and ec > 1 and F.seq_peak(M["props"]["Size"], 1.0) * k < need:
            # a kit bit never shrinks under the Size it is drawn for (U4.1): the count carries the cut instead
            new = max(1, math.floor(ec * k * k))
            record(doc, M, "attributes.EmitCount", ec, new, "R3", f"mass {ms:g} vs hero {hm:g}: a support stays under "
                   f"0.45 x the hero; the bits keep their Size ({need} is the smallest the kit draws), so fewer play")
            M["attributes"]["EmitCount"] = new
            _sync_emit(doc, M, new)
            changed = True
            continue
        if M["class"] == "ParticleEmitter":
            old = F.seq_peak(M["props"]["Size"], 1.0)
            M["props"]["Size"] = scaled(M["props"]["Size"], k)
            for tp in (M.get("tierProps") or {}).values():
                if isinstance(tp, dict) and "Size" in tp:
                    tp["Size"] = scaled(tp["Size"], k)
        else:
            u = M["ui"]
            old = max(x[1] for x in u["sizeKeysH"])
            u["sizeKeysH"] = [[x[0], round(x[1] * k, 4)] for x in u["sizeKeysH"]]
        record(doc, M, "Size (peak)", round(old, 3), round(old * k, 3), "R3", f"mass {ms:g} vs hero {hm:g}: a "
               f"{'backdrop' if back else 'support'} stays under {'0.9' if back else '0.45'} x the hero (Size x {k:.2f})")
        changed = True
    return changed


@repairs("U7.3")
def _ink_twin(doc, L, r):
    """U7.3 (PLAYBOOK L3, lead decision 2026-09-29): a Candy twin peaks at opacity 0.5-0.8 in ink, the hue's darkest
    shade or grape. A colour that is already one of those stays; any other becomes ink. The opacity curve is scaled
    to peak at TWIN_VIEW_OPACITY (0.65), keeping its shape."""
    if L is None:
        return False
    p = L["props"]
    base = next((x for x in doc["layers"] if x["name"] == L.get("twinOf")), {})
    base_cols = [c for _, c in F.colour_keys((base.get("props") or {}).get("Color"))]
    oc, ot = copy.deepcopy(p.get("Color")), copy.deepcopy(p.get("Transparency"))
    if not all(F.twin_colour_ok(c, base_cols) for _, c in F.colour_keys(oc)):
        p["Color"] = [[0, F.INK], [1, F.INK]]
    target = F.TWIN_VIEW_OPACITY
    op = F.peak_opacity(ot) if ot is not None else 1.0
    k = target / op if op > 0 else 1.0
    p["Transparency"] = [[x[0], round(1 - (1 - x[1]) * k, 4)] + list(x[2:]) for x in F.seq_keys(ot)] if ot is not None \
        else [[0, round(1 - target, 4)], [1, round(1 - target, 4)]]
    record(doc, L, "props.Color/Transparency", {"Color": oc, "Transparency": ot},
           {"Color": p["Color"], "peakOpacity": target}, "U7.3",
           f"a Candy twin peaks at opacity {F.TWIN_OPACITY[0]}-{F.TWIN_OPACITY[1]} in ink, the hue's darkest shade or "
           f"grape ({F.TWIN_WHY})")
    return True


@repairs("G13")
def _kit_layout(doc, L, r):
    return L is not None and kit_layout_fix(doc, L)


@repairs("T.TIER")
def _tier_marker(doc, L, r):
    if L is None or L["name"] == doc["meta"].get("focal"):
        return False
    need = F.TIER_MARKER_ROLES.get(canon(L))
    if not need:
        return False
    plays = [t for t in (L.get("tiers") or doc["meta"].get("tiers") or F.TIERS) if t in F.TIERS]
    ts = [t for t in plays if F.TIERS.index(t) >= F.TIERS.index(need)]
    if not ts:
        return False
    record(doc, L, "tiers", L.get("tiers"), ts, "T.TIER", f"a {canon(L)} is a tier marker: {need}+ only (PLAYBOOK 3.3)")
    L["tiers"] = ts
    return True


# ---- the g2r1 repairs ------------------------------------------------------------------------
@repairs("U2.5")
def _envelope(doc, L, r):
    """Pieces differ in size by the envelope (the third number of each Size key): 0.25 x the key's value."""
    if L is None:
        return False
    p = L["props"]
    old = copy.deepcopy(p.get("Size"))
    ks = F.seq_keys(old, 1.0)
    new = [[k[0], k[1], round(max(k[2], 0.25 * k[1]), 4)] for k in ks]
    if new == [[k[0], k[1], k[2]] for k in ks]:
        return False
    p["Size"] = new
    record(doc, L, "props.Size (envelope)", old, new, "U2.5", "every piece was one size: each Size key carries an "
                                                              "envelope of 0.25 x its value (library pieces 0.56-1.0)")
    return True


def _beat_start(doc, d_ms):
    """The first emit time (ms) of the beat a delay belongs to (a beat = emits within 120 ms of its first)."""
    times = sorted({1000.0 * float((M.get("attributes") or {}).get("EmitDelay") or 0) for M in doc["layers"]
                    if M.get("class") == "ParticleEmitter" and (M.get("attributes") or {}).get("EmitCount")})
    start = None
    for t in times:
        if start is None or t - start > 120 + 1e-9:
            start = t
        if abs(t - d_ms) < 1e-6:
            return start
    return d_ms


def _remap(seq, f, default, hide=None):
    """A sequence squeezed into the last (1 - f) of the life; the first f holds its first value (or `hide`)."""
    ks = F.seq_keys(seq, default)
    first = ks[0]
    out = [[0, first[1] if hide is None else hide, first[2] if hide is None else 0]]
    if hide is not None and abs(first[1] - hide) > 1e-9:
        out.append([round(max(f - min(0.01, f / 2), 0.001), 4), hide, 0])
    out.append([round(f, 4), first[1], first[2]])
    for t, v, e in ks[1:]:
        out.append([round(f + (1 - f) * t, 4), v, e])
    return out


@repairs("TM2")
def _window(doc, L, r):
    """TM2: a late layer fires on its beat's first frame and waits inside its own life: Lifetime grows by the
    delay and the first share of the life is hidden (Transparency 1), so the look starts when it did."""
    if L is None or L.get("class") != "ParticleEmitter":
        return False
    a, p = L["attributes"], L["props"]
    d = float(a.get("EmitDelay") or 0)
    b0 = _beat_start(doc, 1000.0 * d) / 1000.0
    off = d - b0
    if off <= 1e-9:
        return False
    lo, hi = life(L)
    f = off / ((lo + hi) / 2 + off)
    old = {"EmitDelay": d, "Lifetime": [lo, hi]}
    p["Lifetime"] = [round(lo + off, 3), round(hi + off, 3)]
    p["Size"] = _remap(p.get("Size"), f, 1.0)
    p["Transparency"] = _remap(p.get("Transparency"), f, 0.0, hide=1)
    if isinstance(p.get("Squash"), list):
        p["Squash"] = _remap(p["Squash"], f, 0.0)
    if isinstance(p.get("Color"), list):
        p["Color"] = [[0, p["Color"][0][1]]] + [[round(f + (1 - f) * k[0], 4), k[1]] for k in p["Color"] if k[0] > 0]
    a["EmitDelay"] = round(b0, 4)
    for s in doc["firing"]["contract"].get("steps") or []:
        if s.get("layer") == L["name"] and fxlint.EMIT_RE.search(str(s.get("action", ""))):
            s["t_ms"] = round(1000.0 * b0)
    sheet = p.get("FlipbookMode") == "OneShot" and p.get("FlipbookLayout") not in (None, "None")
    record(doc, L, "attributes.EmitDelay / props.Lifetime", old,
           {"EmitDelay": a["EmitDelay"], "Lifetime": p["Lifetime"], "hidden": round(f, 3)}, "TM2",
           f"it fires with its beat and stays hidden for the first {f:.0%} of its life ({1000 * off:.0f} ms): a "
           "Transparency window, not a delay" + (" (the sheet's first frames play hidden)" if sheet else ""))
    return True


@repairs("TM3")
def _tail(doc, L, r):
    """TM3: a glint tail pops one by one: Lifetime max / min = 3 (the max kept)."""
    if L is None or "Lifetime spread" not in r["gate"]:
        return False
    p = L["props"]
    lo, hi = life(L)
    nlo = round(hi / 3.0, 3)
    frames = KIT_FRAMES.get((L.get("texture") or {}).get("role"))
    if frames and p.get("FlipbookMode") == "OneShot" and p.get("FlipbookLayout") not in (None, "None"):
        nlo = max(nlo, round(frames / 64.0 + 0.001, 3))          # U10.5: <= 64 fps
    if nlo >= lo - 1e-9:
        return False
    record(doc, L, "props.Lifetime", [lo, hi], [nlo, hi], "TM3", "a glint tail: Lifetime randomised 3x, so the glints "
                                                                  "die one by one instead of together")
    p["Lifetime"] = [nlo, hi]
    return True


@repairs("TM5")
def _detune(doc, L, r):
    """TM5: a loop's motes and glints run out of step: Lifetime +-30 % about its mean."""
    if L is None or "Lifetime randomised" not in r["gate"] or converging(L):
        return False
    lo, hi = life(L)
    m = (lo + hi) / 2.0
    new = [round(0.7 * m, 3), round(1.3 * m, 3)]
    if new == [lo, hi]:
        return False
    record(doc, L, "props.Lifetime", [lo, hi], new, "TM5", "+-30 % about the mean: particles born together no longer "
                                                           "die together (the loop does not pulse)")
    L["props"]["Lifetime"] = new
    return True


@repairs("C2")
def _blink(doc, L, r):
    """C2: a loop glint twinkles. The PLAYBOOK 3.4 sparkle curve (a hold, a blink down to 0.16 x, a flash), scaled
    to the layer's own peak."""
    if L is None:
        return False
    p = L["props"]
    pk = F.seq_peak(p.get("Size"), 1.0)
    old = copy.deepcopy(p.get("Size"))
    p["Size"] = [[0, 0, 0], [0.08, round(0.94 * pk, 4), 0], [0.3, round(0.94 * pk, 4), 0], [0.34, round(0.16 * pk, 4), 0],
                 [0.4, round(pk, 4), 0], [0.85, round(0.94 * pk, 4), 0], [1, 0, 0]]
    record(doc, L, "props.Size", old, p["Size"], "C2", "a glint that holds its size is a dot: the PLAYBOOK 3.4 sparkle "
                                                       "curve blinks once per life")
    return True


@repairs("TM1")
def _pin(doc, L, r):
    """TM1: the hero's first visible frame is small. A pop sheet shows its seed frame (opaque at birth); any other
    hero starts at 0.1 x its peak (U2.3: the birth is hidden) and reaches its old size by 10 % of its life."""
    if L is None:
        return False
    p = L["props"]
    tr = F.seq_keys(p.get("Transparency"), 0.0)
    plateau = min(k[1] for k in tr)
    old_t = copy.deepcopy(p.get("Transparency"))
    changed = False
    if tr[0][1] > plateau + 1e-9:
        p["Transparency"] = [[0, plateau, 0]] + [[k[0], k[1], k[2]] for k in tr if k[0] > 0]
        record(doc, L, "props.Transparency", old_t, p["Transparency"], "TM1", "no fade-in on the hero: a fade hides "
               "the pin (the seed frame, or the small first frame) and the first frame seen is already large")
        changed = True
    if "first visible Size" in r["gate"]:
        ks = F.seq_keys(p.get("Size"), 1.0)
        pk = max(k[1] for k in ks)
        if ks[0][1] > 0.1 * pk + 1e-9:
            old = copy.deepcopy(p.get("Size"))
            new = [[0, round(0.1 * pk, 4), 0]]
            if not any(0 < k[0] <= 0.1 + 1e-9 for k in ks):
                new.append([0.1, round(F.seq_at(old, 0.1, 1.0), 4), 0])
            new += [[k[0], k[1], k[2]] for k in ks if k[0] > 0]
            p["Size"] = new
            record(doc, L, "props.Size", old, new, "TM1", "the pin: 0.1 x the peak at birth, the old size by 10 % of "
                                                          "the life")
            changed = True
    return changed


SLOT_STEP = 0.07         # U9.5: the depth step between slots that overlap (0.05-0.1)


@repairs("U9.5")
def _slots(doc, L, r):
    """U9.5: 2-8 large sprites are placed. A tail glint shrinks into its K3 band (it is no longer large); any other
    role gets one attachment per sprite at even angles round its old attachment, at the radius the throw came to
    rest, stepped in depth, with EmitCount 1 each and a small jitter Speed."""
    if L is None or "take slots" not in r["gate"]:
        return False
    p, a = L["props"], L["attributes"]
    pk = F.seq_peak(p.get("Size"), 1.0)
    if canon(L) == "glint":
        hi = F.SIZE_BAND["burst"]["glint"][1]
        p["Size"] = scaled(p["Size"], hi / pk)
        record(doc, L, "props.Size (peak)", round(pk, 3), hi, "U9.5", "a tail glint is 0.10-0.19 H (K3): at that size "
                                                                      "a thrown pair no longer reads as two heroes")
        return True
    pars = F.layer_parents(L)
    base = next((x for x in doc.get("attachments") or [] if x.get("name") == pars[0]), None)
    n = int(round(float(a.get("EmitCount") or 0) * F.instance_count(L)))
    if base is None or len(pars) != 1 or not (2 <= n <= F.SLOT_MAX):
        return False
    u = fxlint.Linter(doc).view_axis()
    right = F.v_norm(F.v_cross([0.0, 1.0, 0.0], u)) if abs(u[1]) < 0.99 else [1.0, 0.0, 0.0]
    up = F.v_cross(u, right)
    sp = F.rng(p.get("Speed"), (0, 0))
    drag = float(p.get("Drag") or 0)
    mean = (abs(sp[0]) + abs(sp[1])) / 2.0
    rad = round(mean / drag if drag > 0 else mean * life(L)[1], 2)
    names = []
    for i in range(n):
        th = math.radians(90.0 + 360.0 * i / n)
        off = F.v_add(F.v_add(F.v_scale(right, rad * math.cos(th)), F.v_scale(up, rad * math.sin(th))),
                      F.v_scale(u, SLOT_STEP * i))
        s = copy.deepcopy(base)
        s["name"] = f"{L['name']}Slot{i + 1}"
        s["pos"] = [round(x + y, 3) for x, y in zip(base.get("pos") or [0, 0, 0], off)]
        s["tag"] = "[Choice] U9.5 slot"
        s["note"] = (f"slot {i + 1} of {n} for {L['name']}: {90 + 360 * i // n} deg round {base['name']} at {rad:g} "
                     f"studs in the view plane, {SLOT_STEP * i:.2f} studs toward the camera (the draw order)")
        doc["attachments"].append(s)
        names.append(s["name"])
    old = {"parent": L.get("parent"), "EmitCount": a.get("EmitCount"), "Speed": p.get("Speed")}
    L["parent"] = names
    a["EmitCount"] = 1
    p["Speed"] = [0, round(min(3.0, max(abs(sp[0]), abs(sp[1]))), 3)]
    _sync_emit(doc, L, 1)
    record(doc, L, "parent / EmitCount / Speed", old, {"parent": names, "EmitCount": 1, "Speed": p["Speed"]}, "U9.5",
           f"{n} sprites of Size {pk:g} are placed, not thrown: one attachment each (chance stacked them or dropped "
           "them on the subject), a depth step between neighbours, a small jitter Speed")
    return True


# ---- the g2r2 repairs ------------------------------------------------------------------------
@repairs("U10.5")
def _framerate(doc, L, r):
    """U10.5: FlipbookFramerate = the sheet's real fps (30 at most), so the sheet plays alike under both E9 readings."""
    if L is None or "FlipbookFramerate" not in r["gate"]:
        return False
    fps = fxlint.Linter(doc).oneshot_fps(L)
    if not fps:
        return False
    cap = F.FLIPBOOK_FPS_MAX
    new = [round(min(fps[0], cap), 1), round(min(fps[1], cap), 1)]
    old = L["props"].get("FlipbookFramerate")
    if old == new:
        return False
    L["props"]["FlipbookFramerate"] = new
    record(doc, L, "props.FlipbookFramerate", old, new, "U10.5", "frames x TimeScale / Lifetime (the engine caps it at "
                                                                  "30): the same play whether OneShot reads it or not (E9)")
    return True


@repairs("C5")
def _sheet_end(doc, L, r):
    """C5: an eroding sheet is opaque until its last frames and is cut over the last 12 % of its life; copies of one
    sheet take a Lifetime spread of 1.3 so they do not erode in step."""
    if L is None:
        return False
    p = L["props"]
    if "not a fade" in r["gate"]:
        old = copy.deepcopy(p.get("Transparency"))
        ks = F.seq_keys(old, 0.0)
        plateau = min(k[1] for k in ks)
        first = next((k[0] for k in ks if k[1] <= plateau + 1e-9), 0.0)
        first = first if first < 0.5 else 0.0
        new = [[k[0], k[1], 0] for k in ks if k[0] < first] + [[first, plateau, 0], [0.88, plateau, 0], [1, 1, 0]]
        if new == [[k[0], k[1], k[2]] for k in ks]:
            return False
        p["Transparency"] = new
        record(doc, L, "props.Transparency", old, new, "C5", "the sheet's own frames end the shape: opaque to 88 % of "
                                                             "the life, then one cut (an engine fade over eroding "
                                                             "frames leaves grey ghosts of the ink)")
        return True
    if "out of step" in r["gate"]:
        lo, hi = life(L)
        frames = KIT_FRAMES.get((L.get("texture") or {}).get("role"), 16)
        nlo = round(max(hi / 1.3, frames / 64.0 + 0.001), 3)
        nhi = hi if hi / nlo >= F.COPY_SPREAD_MIN else round(nlo * 1.3, 3)
        if (nlo, nhi) == (lo, hi):
            return False
        p["Lifetime"] = [nlo, nhi]
        record(doc, L, "props.Lifetime", [lo, hi], [nlo, nhi], "C5", "copies of one sheet run out of step: Lifetime "
                                                                     "max / min 1.3 (PLAYBOOK 2.4)")
        return True
    return False


TAIL_RE = re.compile(r"last spike at ([0-9.]+) ms; the hero starts to leave at ([0-9.]+) ms")


@repairs("TM3")
def _tail_steps(doc, L, r):
    """TM3: the slots of a placed glint tail fire one after another (EmitDelayStep 80 ms), with Lifetime max / min
    <= 2; a tail's last spike lands after the hero starts to leave (the look moves later inside the life, or the life
    grows by the missing time and its first share is hidden)."""
    if L is None:
        return False
    p, a = L["props"], L["attributes"]
    lo, hi = life(L)
    if "steps its slots" in r["gate"]:
        old = {"EmitDelayStep": a.get("EmitDelayStep"), "Lifetime": [lo, hi]}
        a["EmitDelayStep"] = 0.08
        if lo > 0 and hi / lo > 2 + 1e-9:
            p["Lifetime"] = [round(hi / 2.0, 3), hi]
        record(doc, L, "attributes.EmitDelayStep / props.Lifetime", old,
               {"EmitDelayStep": 0.08, "Lifetime": p["Lifetime"]}, "TM3",
               "placed glints pop in a set order: slot i fires 80 ms after slot i - 1 (a random Lifetime left the "
               "order to chance)")
        return True
    m = TAIL_RE.search(str(r["value"]))
    if "follows the hero" not in r["gate"] or not m:
        return False
    need = (float(m.group(2)) + F.TAIL_AFTER_HERO_MS + 5.0 - float(m.group(1))) / 1000.0
    ks = F.seq_keys(p.get("Size"), 1.0)
    pk = max(k[1] for k in ks)
    high = max((k[0] for k in ks if k[1] >= 0.8 * pk), default=0.0)
    if need <= 0 or high >= 1.0:
        return False
    old = {"Lifetime": [lo, hi], "Size": copy.deepcopy(p.get("Size"))}
    f = need / (hi * (1.0 - high))
    if f > 0.5:                                      # the life is too short to hold the wait: it grows by it
        lo, hi = round(lo + need, 3), round(hi + need, 3)
        p["Lifetime"] = [lo, hi]
        f = need / hi
    f = round(min(f + 0.005, 0.9), 4)
    p["Size"] = _remap(p.get("Size"), f, 1.0)
    p["Transparency"] = _remap(p.get("Transparency"), f, 0.0, hide=1)
    if isinstance(p.get("Squash"), list):
        p["Squash"] = _remap(p["Squash"], f, 0.0)
    if isinstance(p.get("Color"), list):
        p["Color"] = [[0, p["Color"][0][1]]] + [[round(f + (1 - f) * k[0], 4), k[1]] for k in p["Color"] if k[0] > 0]
    record(doc, L, "props.Size / Transparency (window)", old, {"Lifetime": p["Lifetime"], "hidden": f}, "TM3",
           f"the tail follows the hero: hidden for the first {f:.0%} of its life, so its last spike lands 100 ms after "
           "the hero starts to leave (it fires with its beat: a window, not a delay)")
    return True


@repairs("TM5b")
def _one_per_slot(doc, L, r):
    """TM5b: a slot holds one live twinkle: Rate = 1 / Lifetime max per slot (the layer keeps its overlap over all its
    slots, U10.4)."""
    if L is None or "per slot" not in r["gate"] or F.instance_count(L) < 2:
        return False
    p = L["props"]
    hi = life(L)[1]
    new = math.floor(1000.0 / hi) / 1000.0
    old = p.get("Rate")
    if not F.num(old) or new >= old:
        return False
    p["Rate"] = new
    record(doc, L, "props.Rate", old, new, "TM5b", "one live twinkle per slot: two born in one small slot merge into "
                                                   "one blob")
    return True


def repair_card(doc, path, passes=8):
    if doc["meta"].get("style") != "candy":
        return
    for _ in range(passes):
        _SCALED.clear()
        res = fxlint.lint(doc, path, card=True)
        changed = False
        done = set()
        for r in res["rows"]:
            if r["status"] != "FAIL":
                continue
            L = next((x for x in doc["layers"] if x["name"] == r["where"]), None)
            key = (r["rule"], r["where"], r["gate"])
            if key in done and L is not None:
                continue
            done.add(key)
            for fn in REPAIRS.get(r["rule"], []):
                changed = fn(doc, L, r) or changed
        if not changed:
            return


# ---------------------------------------------------------------------------------------------
# the UI cards (ui.pop, ui.rays): ImageLabel stacks [I] (PROPS 2.2 p02u0055, 2.18 p02u0201, ROLL-SPEC 4.2)
# ---------------------------------------------------------------------------------------------
def ui_card(typ, vn):
    style = "candy" if vn == "candy" else "pro"
    name = f"{typ.replace('.', '_')}_{vn}"

    def img(nm, role, z, u, trole, rank="support", color="#FFFFFF", **kw):
        L = {"name": nm, "role": role, "class": "ImageLabel", "parent": "FxRoot",
             "props": {"ZIndex": z, "ImageColor3": color}, "attributes": {}, "fire": {"mode": "ui"},
             "texture": {"role": trole, "kind": role}, "rank": rank, "ui": u,
             "tag": "[I] from PROPS 2.2 / 2.18 and ROLL-SPEC 4.2 (no UI layer is in the catalog)"}
        L.update(kw)
        return L
    if typ == "ui.pop":
        keys = [[0, 0.6], [0.15, 1.78], [0.3, 1.62], [0.42, 1.72], [1, 0.5]]
        hero = "#FFFFFF"
        layers = [
            img("PopInk", "ink ring (hero twin)", 3, {"lifetime_s": 0.4, "stackOf": "Pop",
                                                        "sizeKeysH": [[k[0], round(k[1] * 1.08, 4)] for k in keys],
                                                        "transparencyKeys": [[0, 1], [0.04, 0.6], [0.92, 0.6], [1, 1]]},
                "kit.candy_star" if style == "candy" else "kit.soft_halo", color=F.INK, twinOf="Pop"),
            img("Pop", "hero pop sticker", 4, {"lifetime_s": 0.4, "sizeKeysH": keys,
                                               "transparencyKeys": [[0, 1], [0.04, 0], [0.92, 0], [1, 1]],
                                               "startRotation": [-20, 20], "spin_dps": 25},
                "kit.candy_star", rank="hero", color=hero),
            img("PopSparks", "glints around the pop", 5, {"lifetime_s": 0.5, "delay_s": 0.06,
                                                          # C2: a spike in the middle of the life
                                                          "sizeKeysH": [[0, 0], [0.3, 0.04], [0.5, 0.35], [0.7, 0.04],
                                                                        [1, 0]],
                                                          "transparencyKeys": [[0, 0], [0.9, 0], [1, 1]],
                                                          "startRotation": [0, 90]},
                "kit.candy_star", color="#FFE98A"),
        ]
        focal, cls_, tiers = "Pop", "reward", (["Rare", "Epic", "Legendary", "Mythic"] if style == "candy" else None)
        steps = [{"t_ms": 0, "layer": "Pop", "action": "play: FxPlayer runs the UI track (FxUi attributes)"},
                 {"t_ms": 60, "layer": "PopSparks", "action": "play"}]
        cleanup = 700
    else:
        layers = [
            # PLAYBOOK 3.7: the rays show >= 0.6 H past the icon (the card covers their middle): a 2.6 H box at
            # T 0.35 and a 2.2 H counter sheet at T 0.55, inside the 3.2 H holder
            img("Rays", "rays", 2, {"lifetime_s": 3.0, "delay_s": 0.03, "hold": True, "spin_dps": 14,
                                    "sizeKeysH": [[0, 0.6], [0.16, 2.7], [0.3, 2.6], [1, 2.6]],
                                    "transparencyKeys": [[0, 1], [0.02, 0.35], [1, 0.35]]},
                "kit.stripe_rays", rank="backdrop", color="#FFD27A", attributes={"Motion": "rays"},
                texture={"role": "kit.stripe_rays", "kind": "12-bar candy-stripe ray sheet", "bars": 12}),
            img("RaysCounter", "rays (counter layer)", 3, {"lifetime_s": 3.0, "delay_s": 0.03, "hold": True,
                                                            "spin_dps": -20,
                                                            "sizeKeysH": [[0, 0.5], [0.16, 2.3], [1, 2.2]],
                                                            "transparencyKeys": [[0, 1], [0.03, 0.55], [1, 0.55]]},
                "kit.stripe_rays", rank="backdrop", color="#FF9BCB", attributes={"Motion": "rays"},
                texture={"role": "kit.stripe_rays", "kind": "12-bar candy-stripe ray sheet", "bars": 12},
                **({"tiers": ["Mythic"]} if style == "candy" else {})),
            img("Icon", "the reward icon slot (the game's own image)", 4,
                {"lifetime_s": 3.0, "hold": True, "sizeKeysH": [[0, 0.6], [0.15, 1.15], [0.3, 1.0], [1, 1.0]],
                 "transparencyKeys": [[0, 1], [0.05, 0], [1, 0]], "startRotation": [-8, 8], "pulse_hz": 0.5},
                "kit.heart_sticker", rank="hero"),
        ]
        focal, cls_, tiers = "Icon", "cinematic", (["Legendary", "Mythic"] if style == "candy" else None)
        steps = [{"t_ms": 0, "layer": "Icon", "action": "play, held until the dismiss"},
                 {"t_ms": 30, "layer": "Rays", "action": "play, held until the dismiss"}]
        cleanup = 3200
    meta = {"name": name, "type": typ, "variant": vn, "chapter": "2.2 / 2.18 (UI)", "kind": "ui", "style": style,
            "job": "reward" if cls_ == "reward" else "reward (cinematic)", "class": cls_, "focal": focal,
            "viewers": "owner_ui", "event": {"name": "Reveal", "origin": "reveal"}, "reduced_motion": "static",
            "tag": "[I]", "use": "UI stack on the reveal icon (ScreenGui)"}
    if tiers:
        meta["tiers"] = tiers
    host = {"name": "FxRoot", "class": "Frame", "sizeH": [4, 4], "zindex": 1, "displayOrder": 7,
            "where": "a ScreenGui Frame centred on the reveal icon", "tag": "[M] ROLL-SPEC 4.2"}
    return {"schema": F.SCHEMA_ID, "meta": meta, "anchor": {"kind": "gui", "ref": "RevealIcon", "tag": "[M] ROLL-SPEC 4.2"},
            "camera": {"name": "screen", "note": "UI: judged on the 1377 x 775 reveal capture"}, "host": host,
            "attachments": [], "layers": layers,
            "firing": {"contract": {"steps": [{"t_ms": 0, "layer": "*", "action": "before the trigger: the "
                                                                                 "template is a hidden Folder; "
                                                                                 "FxPlayer clones it into the "
                                                                                 "ScreenGui"}] + steps,
                                    "cleanup_ms": cleanup,
                                    **({"preload": PRELOAD.format(name=name)} if style == "candy" else {})}},
            "scale": {"referenceStuds": 1, "reference": "H = the reveal icon height (UNIT_PX 100 px)",
                      "s": "FxScale = H / 100 x popScale"},
            "unknowns": [], "verify": {"librarySheets": ["PROPS 2.2 (p02u0055), 2.18 (p02u0201); ROLL-SPEC 4.2"],
                                       "captureAngles": ["the reveal capture"]},
            "provenance": {"source": "PROPS 2.2 / 2.18, ROLL-SPEC 4.2 (no UI layer in recipes_all.json)",
                           "converted_by": "make_cards.py"}}


UI_CARDS = [("ui.pop", "pro"), ("ui.pop", "candy"), ("ui.rays", "pro"), ("ui.rays", "candy")]


# ---------------------------------------------------------------------------------------------
# driver
# ---------------------------------------------------------------------------------------------
def lint_status(doc, path):
    res = fxlint.lint(doc, path, card=True)
    fl = [r for r in res["rows"] if r["status"] == "FAIL"]
    wv = [r for r in res["rows"] if r["status"] == "WAIVED"]
    nr = [r for r in res["rows"] if r["status"] == "NEAR"]
    return res, {"status": "FAIL" if fl else ("WAIVED" if wv else "PASS"), "fail": len(fl), "waived": len(wv),
                 "near": len(nr), "fails": [f"{r['rule']} {r['gate']} <{r['where']}>" for r in fl][:12],
                 "waivers": sorted({f"{r['rule']}" for r in wv})}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--source", default=DEFAULT_SOURCE, help="refstudy/props/recipes_all.json")
    ap.add_argument("--out", default=str(F.TEMPLATES))
    ap.add_argument("--only", help="convert one type (e.g. burst.reward)")
    ap.add_argument("--quiet", action="store_true")
    a = ap.parse_args(argv)
    if not a.source or not Path(a.source).exists():
        print("--source: the props study's recipes_all.json is required (or set FX_RECIPES_ALL)")
        return 2
    data = F.load_json(a.source)
    out = Path(a.out)
    index, roles, meshes = [], {}, {}
    jobs = [(r, vn, v) for r in data["recipes"] for vn, v in r["variants"].items()]
    cards = [(r["id"], vn, lambda r=r, vn=vn, v=v: convert(r, vn, v)) for r, vn, v in jobs]
    cards += [(t, vn, lambda t=t, vn=vn: ui_card(t, vn)) for t, vn in UI_CARDS]
    for typ, vn, make in cards:
        if a.only and typ != a.only:
            continue
        doc = make()
        path = out / typ / f"{vn}.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        repair_card(doc, path)
        res = fxlint.lint(doc, path, card=True)
        fxlint.write_back(doc, res)
        res, st = lint_status(doc, path)
        F.dump_json(doc, path)
        for L in doc["layers"]:
            role = (L.get("texture") or {}).get("role")
            if role:
                roles.setdefault(role, set()).add(doc["meta"]["name"])
            mr = (L.get("mesh") or {}).get("meshRole")
            if mr:
                meshes.setdefault(mr, set()).add(doc["meta"]["name"])
        index.append({"card": f"{typ}/{vn}.json", "name": doc["meta"]["name"], "type": typ, "variant": vn,
                      "style": doc["meta"]["style"], "layers": len(doc["layers"]), **st})
        if not a.quiet:
            print(f"{st['status']:6} {typ}/{vn} ({len(doc['layers'])} layers, {st['fail']} FAIL, {st['waived']} "
                  f"WAIVED, {st['near']} NEAR){': ' + '; '.join(st['fails'][:4]) if st['fails'] else ''}")
    if not a.only:
        man = {"schema": "gaxia.vfx.manifest/1",
               "note": "our texture and mesh roles -> uploaded ids. Every id is null until the art is drawn and the "
                       "user OKs the upload; recipe2luau.py refuses a card whose role has no id.",
               "textures": {r: {"id": None, "about": F.KIT.get(r, "a role the Candy kit lacks (kit.x.*): draw it new"),
                                "cards": sorted(c)} for r, c in sorted(roles.items())},
               "meshes": {r: {"id": None, "cards": sorted(c)} for r, c in sorted(meshes.items())}}
        F.dump_json(man, out / "manifest.json")
        F.dump_json({"schema": "gaxia.vfx.cards/1", "source": "refstudy/props/recipes_all.json + the UI cards",
                     "cards": index,
                     "summary": {s: sum(1 for c in index if c["status"] == s) for s in ("PASS", "WAIVED", "FAIL")}},
                    out / "INDEX.json")
        print(f"{len(index)} cards: " + ", ".join(f"{s} {sum(1 for c in index if c['status'] == s)}"
                                                 for s in ("PASS", "WAIVED", "FAIL")))
    return 0 if all(c["status"] != "FAIL" for c in index) else 1


if __name__ == "__main__":
    sys.exit(main())
