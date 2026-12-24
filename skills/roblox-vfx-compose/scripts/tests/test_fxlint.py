"""Tests for fxlint.py: every BASELINE S1.4 "Must flag" case on the red fixtures, and the judges' fixed values
of that round clear every rule of that round, with the numbers the judges set. The rules added after the first
fresh-agent round (g2r1) are tested one by one in test_g2r1.py; here the old fixed fixtures must fail exactly the
g2r1 rules listed for them (the lint now catches what that round's judges found by hand).

Run: python scripts/tests/test_fxlint.py   (or: python scripts/tests/run_all.py)
"""
import sys
from pathlib import Path

sys.dont_write_bytecode = True           # the skill folder syncs over Google Drive: no __pycache__
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import fxcommon as F  # noqa: E402
import fxlint  # noqa: E402

FIX = HERE / "fixtures"
_CACHE = {}


def lint(name):
    if name not in _CACHE:
        p = FIX / f"{name}.json"
        _CACHE[name] = fxlint.lint(F.load_json(p), p)
    return _CACHE[name]


def flagged(name, rule, where=None, text=None, status="FAIL"):
    """True when a row of `rule` has `status`, on layer `where` (None: any), with `text` in gate/value/note."""
    for r in lint(name)["rows"]:
        blob = f"{r['gate']} | {r['value']} | {r['note']}"
        if r["rule"] == rule and r["status"] == status and (where is None or r["where"] == where) \
                and (text is None or text in blob):
            return True
    return False


def must(name, rule, where=None, text=None, status="FAIL"):
    assert flagged(name, rule, where, text, status), f"{name}: expected {status} {rule} <{where}> {text!r}"


def layer(doc, name):
    return next(L for L in doc["layers"] if L["name"] == name)


# ---------------------------------------------------------------------------------------------
# red fixtures: the "Must flag" column
# ---------------------------------------------------------------------------------------------
def test_red_b1_must_flags():
    n = "red_b1"
    must(n, "G1", text="B1_Rig")                                   # schema: b1 host
    must(n, "U0.1", text="derived block")                          # derived block missing
    must(n, "U1.1", text="10 layers share role bits")              # 10 bit emitters
    must(n, "U1.3", "GlintTail", "3 (1 x 3 copies)")               # glints 3 against 10
    must(n, "U2.3", "CandyBits01", "0.263")                        # bits born at 0.26 x peak
    must(n, "U2.3", "GlintTail", "frame area 0.48")                # glint frame 0 at 48 %
    must(n, "U3.3", "CandyBits01", "1.04")                         # bits t90 1.04 > 0.95
    must(n, "U3.5", "CandyBits01", "-11")                          # bits fall at -11
    must(n, "U4.5", "Burst", "14.8")                               # Size cap
    must(n, "U4.1", "GlintTail", "3.1")
    must(n, "U4.1", "CandyBits01", "1.9")
    must(n, "U5.1", "CandyBits01", "at Z 4")                       # 4 / 4 / 4
    must(n, "U8.2b", "Burst")                                      # SpreadAngle as a list
    must(n, "U9.2", text="10 for bits")                            # 10 slots in one beat
    must(n, "U10.3", text="+30 ms")                                # 5 times, 30 ms apart
    must(n, "UNK", text="missing")


def test_red_b2_must_flags():
    n = "red_b2"
    must(n, "G2", text="axis")                                     # schema: b2 attachment table
    must(n, "U0.2", "Twinkles", "Transparency 0 constant")         # T 0 with no reason
    must(n, "U2.3", "HatchPuffs", "death hidden")                  # b2 death
    must(n, "U3.3", "Twinkles")
    must(n, "U4.5", "HatchPuffs", "3.05")
    must(n, "U8.2", "HatchPuffs", "Disc")                          # Disc on clones
    must(n, "U10.1", "HatchPuffs", "= 16")                         # the 16-puff risk
    must(n, "G5", text="cleanup_ms missing")                       # no cleanup
    must(n, "U10.3")                                               # 4 times
    must(n, "U10.5", "Twinkles", "9.52-10.5")
    must(n, "U12.3", text="0.57%")                                 # white budget at Common
    must(n, "T.TIER", "Twinkles")                                  # tier-less: lowest caps; marker needs tiers
    must(n, "UNK", text="missing")


def test_red_b3_must_flags():
    n = "red_b3"
    must(n, "G2", text="axis")                                     # schema: b3 axes
    must(n, "U1.4", "AuraRing", "3.2")                             # ring 3.2 (band 1-2.2)
    must(n, "U3.3", "SugarMotesL", "4.19 / 6.04")                  # motes t90
    must(n, "U4.1", "SugarMotesL", "0.9")
    must(n, "U4.1", "IdleGlints", "1.85")
    must(n, "U4.6", "AuraRing", "0.0253")
    must(n, "U4.6", "IdleGlints", "0.0541")
    must(n, "U5.1", text="every layer at Z 0")                     # 0 / 0 / 0
    must(n, "U5.4", "SugarMotesL")                                 # body rule: motes
    must(n, "U8.2b", "AuraRing")
    must(n, "U11", "AuraRing", "14.4")                             # the ring plane angle
    must(n, "U12.1", text="heroes none")                           # no hero named
    must(n, "V1", text="twinkle_ambience")                         # the kept v1 recipe
    must(n, "V1", "IdleGlints", "9 of 12", status="NEAR")
    must(n, "UNK", text="missing")


def test_red_b4_must_flags():
    n = "red_b4"
    must(n, "G2", text="RollAltar is a Model")                     # M1
    must(n, "U1.4", "Comets", "0.2-0.3")                           # beat-4 comets 0.20 (0.23-0.58)
    must(n, "U2.3", "Comets", "0.333")
    must(n, "U2.3", "SugarPop", "0.34")
    must(n, "U3.4", "Comets", "-2.5")                              # negative Drag on a converging layer
    must(n, "U9.2", "Comets", "re-aim")                            # M3
    must(n, "TM4", text="lead_ms missing")                         # a spin-up is an anticipation: TM4, not U10.3
    must(n, "U10.1", "Comets", "step at -460 ms")                  # 4 times, scripted per beat
    must(n, "U12.1", text="existing HaloMythic")                   # halo + SugarPop
    must(n, "X4", text="Comets")                                   # B1: world layers on the owner under the dim
    must(n, "V1", text="halo_mythic")
    must(n, "TRAIL", "SpinTrail", "0.45")                          # WidthScale end
    must(n, "TRAIL", "SpinTrail", "#FFFFFF")                       # white end
    must(n, "TRAIL", "SpinTrail", "2 vs 1.9 x 2 = 3.8")            # TextureLength
    must(n, "UI", "SugarPop", "hero stack")                        # A1
    must(n, "UI", "CandyRays", "0.92")                             # A2
    must(n, "UI", "SugarPop", "ZIndex")                            # M2
    must(n, "UI", text="counter")
    must(n, "UNK", text="missing")


def test_every_red_fixture_exits_nonzero():
    for n in ("red_b1", "red_b2", "red_b3", "red_b4"):
        assert fxlint.fails(lint(n)), f"{n} lints clean"


# ---------------------------------------------------------------------------------------------
# the judges' fixed values
# ---------------------------------------------------------------------------------------------
# the g2r1 rules each red-round fixture still fails (nothing else may fail)
FIXED = {
    # g2r2 added: K6 (3 elements at Legendary), U10.5 (FlipbookFramerate 1), C5 (a faded, in-step puff), UNK (S7.2,
    # S7.4, E10, DRAW not listed), and the UI row "one ZIndex per ray sheet"
    "fixed_b1": {"C1", "K6", "L4", "R4", "TM1", "TM3", "U10.5", "U2.5", "U4.1", "U5.5", "U9.4", "U9.5", "UNK", "X1", "X5"},
    "fixed_b2": {"C5", "R4", "TM2", "TM3", "U10.5", "U9.5", "UNK", "X5"},
    "fixed_b3": {"R4", "TM5", "U2.6b", "U3.3", "U4.1", "UNK"},
    "fixed_b3_idle": {"C2", "L4b", "R4", "TM5", "U9.4", "UNK", "X1", "X5"},     # L4b: twinkles in the dice's sweep
    "fixed_b4": {"R4", "TM4", "U2.5", "U9.4", "UNK", "X1", "X5"},
    "fixed_b4_ui": {"R4", "UI"},
}


def test_fixed_fixtures_fail_only_the_g2r1_and_g2r2_rules():
    for n, want in FIXED.items():
        got = {r["rule"] for r in fxlint.fails(lint(n))}
        assert got == want, f"{n}: unexpected {sorted(got - want)}, missing {sorted(want - got)}"


def test_fixed_b1_as_a_card_skips_the_scene_rules():
    """card=True (make_cards) leaves the scene rules to the copy: no X1, X5 or U9.4 FAIL; one N/A row says so. (L4
    and U5.5 still run here: this fixture declares the dice as a solid itself.)"""
    d = F.load_json(FIX / "fixed_b1.json")
    res = fxlint.lint(d, FIX / "fixed_b1.json", card=True)
    got = {r["rule"] for r in fxlint.fails(res)}
    assert not got & {"X1", "X5", "U9.4"}, got
    assert any(r["rule"] == "X5" and r["status"] == "N/A" for r in res["rows"])


def test_fixed_b1_values():
    d = F.load_json(FIX / "fixed_b1.json")
    z = {L["name"]: L["props"].get("ZOffset") for L in d["layers"]}
    assert z["Burst"] == 4.4 and z["GlintTail"] == 5.0, z
    bits = [L for L in d["layers"] if F.canonical_role(L.get("role"), L["name"], L.get("roleClass")) == "bits"]
    assert len(bits) == 1 and F.instance_count(bits[0]) == 2, bits      # one layer, 2 fan emitters (one per aim)
    for L in bits:
        p, a = L["props"], L["attributes"]
        assert p["ZOffset"] == 3.8
        assert a["EmitCount"] == 5
        assert F.rng(p["Speed"]) == (18.0, 24.0)
        assert p["Drag"] == 6
        assert list(p["Acceleration"]) == [0, 4, 0]
        keys = [(k[0], k[1]) for k in F.seq_keys(p["Size"])]
        assert keys == [(0.0, 0.05), (0.12, 0.8), (0.3, 0.74), (1.0, 0.0)], keys


def test_fixed_b3_motes():
    d = F.load_json(FIX / "fixed_b3.json")
    L = layer(d, "SugarMotes")
    p = L["props"]
    assert F.seq_peak(p["Size"]) == 0.45
    assert p["ZOffset"] == -1
    assert 1.0 <= p["Drag"] <= 1.5


def test_fixed_b4_trail_plane_is_written():
    planes = lint("fixed_b4")["derived"]["planes"]
    assert abs(planes["SpinTrail"]["deg"] - 26.4) < 0.1, planes      # "b4 26.4 deg must be written"


def test_waiver_turns_a_fail_into_waived():
    import copy
    d = copy.deepcopy(F.load_json(FIX / "red_b4.json"))
    d["waivers"] = [{"rule": "U3.4", "why": "test"}]
    res = fxlint.lint(d, FIX / "red_b4.json")
    assert any(r["rule"] == "U3.4" and r["status"] == "WAIVED" for r in res["rows"])
    assert not any(r["rule"] == "U3.4" and r["status"] == "FAIL" for r in res["rows"])


def test_parts_and_twins_are_one_element():
    """partOf / twinOf: U1.1 treats the pair as declared and U12.2 counts one layer."""
    import copy
    d = copy.deepcopy(F.load_json(FIX / "fixed_b1.json"))
    base = layer(d, "Burst")
    half = copy.deepcopy(base)
    half["name"] = "BurstHalf"
    half["rank"] = "support"
    half["props"]["Rotation"] = [90, 90]
    d["layers"].append(half)
    res = fxlint.lint(d, FIX / "fixed_b1.json")
    assert any(r["rule"] == "U1.1" and r["status"] == "FAIL" for r in res["rows"])
    n_before = res["budget"]
    half["partOf"] = "Burst"
    res2 = fxlint.lint(d, FIX / "fixed_b1.json")
    assert not any(r["rule"] == "U1.1" and r["status"] == "FAIL" for r in res2["rows"])
    t = next(iter(n_before))
    assert res2["budget"][t]["layers"] == n_before[t]["layers"] - 1


def _rule_rows(doc, rule, where=None):
    return [r for r in fxlint.lint(doc, FIX / "fixed_b1.json")["rows"]
            if r["rule"] == rule and (where is None or r["where"] == where)]


def test_candy_twin_is_dark_at_opacity_half_to_most():
    """U7.3 (lead decision 2026-09-29): a Candy twin peaks at opacity 0.5-0.8 (Transparency 0.2-0.5) in ink #0B0820,
    the hue's darkest shade or grape; never #000000. The soft judge read every 0.2-0.5 opacity twin as R1 0.00."""
    import copy
    d = copy.deepcopy(F.load_json(FIX / "fixed_b1.json"))
    base = layer(d, "Burst")
    base["props"]["Color"] = [[0, "#FF7AB6"], [1, "#FF7AB6"]]
    tw = copy.deepcopy(base)
    tw.update(name="BurstInk", role="ink twin of the burst", twinOf="Burst", rank="support")
    tw["props"]["Size"] = [[t, round(v * 1.3, 4)] for t, v, *_ in base["props"]["Size"]]
    tw["props"]["ZOffset"] = base["props"]["ZOffset"] - 0.2
    d["layers"].append(tw)

    def u73(color, transparency):
        tw["props"]["Color"] = [[0, color], [1, color]]
        tw["props"]["Transparency"] = [[0, transparency], [0.85, transparency], [1, 1]]
        rows = _rule_rows(d, "U7.3", "BurstInk")
        assert len(rows) == 1, rows
        return rows[0]

    r = u73(F.INK, 0.6)                                                     # opacity 0.4: the old PROPS band
    assert r["status"] == "FAIL" and "opacity 0.4 outside 0.5-0.8" in r["note"], r
    assert u73(F.INK, 0.35)["status"] == "PASS"                            # opacity 0.65 (the view value)
    assert u73(F.INK, 0.2)["status"] == "PASS" and u73(F.INK, 0.5)["status"] == "PASS"      # the band's two ends
    assert u73(F.INK, 0.1)["status"] == "FAIL"                             # opacity 0.9: too heavy
    assert u73(F.darkest_shade("#FF7AB6"), 0.35)["status"] == "PASS"      # pink's darkest shade (#7A1F4E)
    assert u73("#33297A", 0.35)["status"] == "PASS"                         # grape
    r = u73("#000000", 0.35)
    assert r["status"] == "FAIL" and "#000000 is not ink" in r["note"], r
    assert u73("#FF7AB6", 0.35)["status"] == "FAIL"                        # the lit hue itself is no twin
    base["props"]["Color"] = [[0, "#40C0A0"], [1, "#40C0A0"]]              # a hue outside the tier tokens
    assert u73(F.darkest_shade("#40C0A0"), 0.35)["status"] == "PASS"      # rgb x 0.33


def test_kit_textures_play_at_their_own_layout():
    """G13 (lead decision 2026-09-29): a layer plays its kit texture at the texture's own layout (PLAYBOOK 2.15); a
    variant sheet plays as that static sheet, or the role points at a single-image kit variant."""
    import copy
    d = copy.deepcopy(F.load_json(FIX / "fixed_b1.json"))
    bits, glint = layer(d, "CandyBits"), layer(d, "GlintTail")

    def g13(name):
        rows = _rule_rows(d, "G13", name)
        assert len(rows) == 1, rows
        return rows[0]

    assert g13("CandyBits")["status"] == "PASS" and g13("GlintTail")["status"] == "PASS"   # 2x2 static; single star
    assert not _rule_rows(d, "G13", "Burst")                               # kit.x.* is drawn at its own layout
    p = bits["props"]
    p.update(FlipbookLayout="None")
    assert g13("CandyBits")["status"] == "FAIL" and "Grid2x2" in g13("CandyBits")["note"]  # the 2x2 shown whole
    bits["texture"]["role"] = "kit.candy_bits.wrapped"
    assert g13("CandyBits")["status"] == "PASS"                            # a single-image variant
    bits["texture"]["role"] = "kit.candy_bits"
    p.update(FlipbookLayout="Grid2x2", FlipbookMode="OneShot")
    assert g13("CandyBits")["status"] == "FAIL"                            # a variant set never morphs
    p.update(FlipbookMode="Loop", FlipbookFramerate=[4, 4])
    assert g13("CandyBits")["status"] == "FAIL" and "static" in g13("CandyBits")["note"]
    glint["texture"]["role"] = "kit.needle_twinkle"                        # a 4x4 sheet shown as one image
    assert g13("GlintTail")["status"] == "FAIL"
    glint["texture"]["role"] = "kit.needle_twinkle.single"
    assert g13("GlintTail")["status"] == "PASS"
    decal = {"name": "Card", "class": "Part + Decal", "texture": {"role": "kit.ribbon_swoosh"}}
    assert F.kit_layout_problem(decal) and "single-image" in F.kit_layout_problem(decal)
    decal["texture"]["role"] = "kit.ribbon_swoosh.single"
    assert F.kit_layout_problem(decal) is None
    assert F.kit_layout_problem({"class": "ParticleEmitter", "texture": {"role": "kit.x.floss_wisp"},
                                 "props": {"FlipbookLayout": "Grid8x8"}}) is None


def _run():
    import traceback
    failed = 0
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            try:
                fn()
                print(f"ok    {name}")
            except Exception:                      # noqa: BLE001
                failed += 1
                print(f"FAIL  {name}")
                traceback.print_exc()
    print(f"{__file__}: {'all passed' if not failed else f'{failed} failed'}")
    return failed


if __name__ == "__main__":
    sys.exit(1 if _run() else 0)
