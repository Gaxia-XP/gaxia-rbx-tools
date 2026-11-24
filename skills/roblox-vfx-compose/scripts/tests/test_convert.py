"""Tests for fxconvert.py: v2 -> old proxies (always proxy: true, world and UI split, twins and parts grouped with
their base) and old -> v2 drafts that round-trip the layer values.

Run: python scripts/tests/test_convert.py   (or: python scripts/tests/run_all.py)
"""
import copy
import sys
from pathlib import Path

sys.dont_write_bytecode = True           # the skill folder syncs over Google Drive: no __pycache__
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import fxcommon as F  # noqa: E402
import fxconvert  # noqa: E402
import recipe2luau  # noqa: E402

FIX = HERE / "fixtures"


def fixture(name):
    return F.load_json(FIX / f"{name}.json")


def test_to_old_marks_every_proxy():
    for n in ("fixed_b1", "fixed_b2", "fixed_b3", "fixed_b4", "fixed_b4_ui", "red_b4"):
        for px in fxconvert.to_old(fixture(n), "Legendary"):
            assert px["proxy"] is True, n
            assert px["scene"] in ("bright", "ui"), (n, px["scene"])


def test_mixed_world_and_ui_split_into_two_proxies():
    scenes = sorted(px["scene"] for px in fxconvert.to_old(fixture("red_b4"), "Legendary") if px["layers"])
    assert scenes == ["bright", "ui"], scenes


def test_multi_parent_layer_becomes_one_group_of_instances():
    px = fxconvert.to_old(fixture("fixed_b1"), "Legendary")[0]
    bits = [L for L in px["layers"] if L["group"] == "CandyBits"]
    assert [L["name"] for L in bits] == ["CandyBits_1", "CandyBits_2"]
    assert all(L["EmitCount"] == 5 for L in bits)


def test_twins_and_parts_draw_with_their_base():
    d = fixture("fixed_b4_ui")
    ui = [px for px in fxconvert.to_old(d, "Mythic") if px["scene"] == "ui"][0]
    by = {L["name"]: L for L in ui["layers"]}
    twin = next(L for L in d["layers"] if L.get("twinOf"))
    assert by[twin["name"]]["group"] == twin["twinOf"]
    assert by[twin["name"]]["rank"] == by[twin["twinOf"]]["rank"]
    d2 = copy.deepcopy(fixture("fixed_b1"))
    g = copy.deepcopy(next(L for L in d2["layers"] if L["name"] == "GlintTail"))
    g["name"], g["partOf"], g["rank"] = "GlintTailB", "GlintTail", "support"
    d2["layers"].append(g)
    px = fxconvert.to_old(d2, "Legendary")[0]
    by = {L["name"]: L for L in px["layers"]}
    assert by["GlintTailB"]["group"] == "GlintTail"


def test_ray_bars_reach_the_proxy():
    d = fixture("fixed_b4_ui")
    ui = [px for px in fxconvert.to_old(d, "Mythic") if px["scene"] == "ui"][0]
    rays = [L for L in ui["layers"] if L.get("role") == "rays"]
    assert rays and all(L.get("bars") == 12 for L in rays)


def test_from_old_round_trip_keeps_the_values():
    old = fxconvert.to_old(fixture("fixed_b1"), "Legendary")[0]
    v2 = fxconvert.from_old(old)
    assert v2["schema"] == F.SCHEMA_ID
    back = fxconvert.to_old(v2)[0]
    a = {L["name"]: L for L in old["layers"]}
    b = {L["name"]: L for L in back["layers"]}
    assert set(a) == set(b), (sorted(a), sorted(b))
    for n, L in a.items():
        M = b[n]
        for k in ("Size", "Transparency", "Squash"):
            if k in L:
                assert [x[:2] for x in F.seq_keys(L[k])] == [x[:2] for x in F.seq_keys(M[k])], (n, k)
        assert F.colour_keys(L.get("Color")) == F.colour_keys(M.get("Color")) or \
            {c for _, c in F.colour_keys(L.get("Color"))} == {c for _, c in F.colour_keys(M.get("Color"))}, n
        for k in ("EmitCount", "LightEmission", "Drag", "ZOffset", "Orientation"):
            assert L.get(k) == M.get(k), (n, k, L.get(k), M.get(k))


def test_builder_refuses_a_proxy():
    px = fxconvert.to_old(fixture("fixed_b1"), "Legendary")[0]
    try:
        recipe2luau.build(px, {})
    except recipe2luau.Refused as e:
        assert "proxy" in str(e)
    else:
        raise AssertionError("a proxy was built")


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
