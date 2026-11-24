"""Tests for the starter cards (templates/<type>/<variant>.json, written by make_cards.py): every one of the 88
study variants plus the 4 UI cards is schema-valid and lints PASS or WAIVED (each waiver documented); texture slots
name our kit roles, never a library id or a rejected v1 texture; every card carries its camera, viewers, tiers,
scale reference and moment row; the known card defects of BUILD SPEC S1.5 item 2 are fixed.

Run: python scripts/tests/test_cards.py   (or: python scripts/tests/run_all.py)
With FX_RECIPES_ALL set to the props study's recipes_all.json, it also rebuilds the cards into a temp folder and
checks they equal the committed ones (make_cards.py is deterministic).
"""
import json
import os
import re
import shutil
import sys
import tempfile
from pathlib import Path

sys.dont_write_bytecode = True           # the skill folder syncs over Google Drive: no __pycache__
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import fxcommon as F  # noqa: E402
import fxlint  # noqa: E402
import make_cards  # noqa: E402

T = F.TEMPLATES
INDEX = F.load_json(T / "INDEX.json")
CARDS = {c["card"]: F.load_json(T / c["card"]) for c in INDEX["cards"]}
V1_NAMES = sorted({n.replace(".png", "") for n in F.V1_TEXTURES})


def lint_rows(card):
    return fxlint.lint(CARDS[card], T / card)["rows"]


def test_index_covers_every_variant():
    assert len(CARDS) == 92, len(CARDS)                                  # 88 study variants + 4 UI cards
    assert INDEX["summary"] == {"PASS": INDEX["summary"]["PASS"], "WAIVED": INDEX["summary"]["WAIVED"], "FAIL": 0}
    for c in INDEX["cards"]:
        d = CARDS[c["card"]]
        assert d["meta"]["type"] == c["type"] and d["meta"]["variant"] == c["variant"], c["card"]
        assert c["card"] == f"{c['type']}/{c['variant']}.json"
        assert d["meta"]["name"] == f"{c['type'].replace('.', '_')}_{c['variant']}"
    on_disk = {f"{p.parent.name}/{p.name}" for p in T.glob("*/*.json")}
    assert on_disk == set(CARDS), sorted(on_disk ^ set(CARDS))


def test_every_card_lints_pass_or_waived():
    for card in CARDS:
        rows = lint_rows(card)
        bad = [f"{r['rule']} {r['gate']} <{r['where']}>" for r in rows if r["status"] == "FAIL"]
        assert not bad, f"{card}: {bad[:6]}"
        st = "WAIVED" if any(r["status"] == "WAIVED" for r in rows) else "PASS"
        assert st == next(c["status"] for c in INDEX["cards"] if c["card"] == card), card


def test_every_waiver_is_documented():
    for card, d in CARDS.items():
        pool = list(d.get("waivers") or []) + [w for L in d["layers"] for w in L.get("waivers") or []]
        for w in pool:
            assert re.match(r"^(RESTRAINT )?[A-Z][A-Z0-9.\-]*[a-z0-9\-]*", str(w.get("rule", ""))), (card, w)
            assert len(str(w.get("why", ""))) >= 25, (card, w)


def test_no_library_ids_or_builtin_textures():
    for card, d in CARDS.items():
        blob = json.dumps(d)
        assert not re.search(r"rbxassetid://\d", blob), card
        assert "rbxasset://" not in blob, card
        assert not re.search(r"\b\d{9,}\b", json.dumps([L.get("texture") for L in d["layers"]])), card


def test_texture_slots_name_our_roles():
    for card, d in CARDS.items():
        for L in d["layers"]:
            t = L.get("texture")
            if t:
                role = t.get("role")
                assert role in F.KIT or str(role).startswith("kit.x."), (card, L["name"], role)
                txt = json.dumps(t)
                hit = [n for n in V1_NAMES if n in txt]
                assert not hit, (card, L["name"], hit)
            mr = (L.get("mesh") or {}).get("meshRole")
            if L.get("class") == "MeshPart":
                assert str(mr).startswith("mesh."), (card, L["name"], mr)


def test_every_card_carries_camera_viewers_scale_and_focal():
    for card, d in CARDS.items():
        m = d["meta"]
        assert (d.get("camera") or {}).get("name"), card
        assert m.get("viewers") in ("all", "owner", "spectators", "owner_ui"), card
        assert float((d.get("scale") or {}).get("referenceStuds") or 0) > 0, card
        assert m.get("focal") in {L["name"] for L in d["layers"]}, card
        assert m.get("reduced_motion") in ("off", "static", "keep", "hero_only"), card
        if m.get("reduced_motion") == "keep":
            assert m.get("class") == "ambient", card                    # R16: only ambient keeps


def test_candy_cards_carry_tiers_and_the_moment_row():
    for typ, row in make_cards.MOMENT_ROWS.items():
        d = CARDS[f"{typ}/candy.json"]
        assert d["meta"]["tiers"] == [t for t in F.TIERS if t in row], typ
        assert d["meta"]["momentRow"]["tiers"] == row, typ
    for card, d in CARDS.items():
        if d["meta"]["style"] == "candy" and d["meta"].get("tiers"):
            assert all(t in F.TIERS for t in d["meta"]["tiers"]), card


def test_baseline_types_have_both_styles():
    need = ["burst.reward", "burst.pop", "burst.hit", "burst.explosion", "element.smoke.impact_puff", "body.pet_aura",
            "ground.T2", "ground.T6", "ground.T7", "energy.charge", "body.hold", "energy.trail", "energy.slash",
            "energy.ray_flare", "ui.pop", "ui.rays"]
    for typ in need:
        assert f"{typ}/candy.json" in CARDS and f"{typ}/pro.json" in CARDS, typ
    for typ in ("ui.pop", "ui.rays"):
        for v in ("candy", "pro"):
            d = CARDS[f"{typ}/{v}.json"]
            assert d["meta"]["kind"] == "ui" and all(L["class"] == "ImageLabel" for L in d["layers"])
            assert all(str(L.get("tag", "")).startswith("[I]") for L in d["layers"]), typ


def test_known_card_defects_are_fixed():
    removed = {("burst.reward", "CandyRing"), ("burst.reward", "SugarStars"), ("burst.reward", "Twinkles"),
               ("body.pet_aura", "Halo"), ("body.pet_aura", "PulseRing"), ("ground.T6", "SugarMotes"),
               ("ground.T7", "Twinkle"), ("element.smoke.impact_puff", "Puff")}
    for typ, name in removed:
        L = next(x for x in CARDS[f"{typ}/candy.json"]["layers"] if x["name"] == name)
        assert any(fx.get("rule") == "V1" for fx in L.get("fixes") or []), (typ, name)
        assert L["texture"]["role"] in F.KIT, (typ, name)
    puff = next(x for x in CARDS["element.smoke.impact_puff/candy.json"]["layers"] if x["name"] == "Puff")
    assert F.seq_peak(puff["props"]["Size"]) <= 2.5 + 1e-9                  # 2.25: the Common cap
    for v in ("candy", "pro"):
        assert CARDS[f"energy.trail/{v}.json"]["scale"]["referenceStuds"] > 0   # 2.16: no "reference 0 studs"
    for typ in ("ground.T1", "burst.ground"):
        assert "altar.ground_fx" in CARDS[f"{typ}/candy.json"]["provenance"]["groundAnchor"]
    assert CARDS["ground.T1/candy.json"]["anchor"]["ref"] == "altar.ground_fx"


def test_manifest_lists_every_role_with_null_ids():
    man = F.load_json(T / "manifest.json")
    for card, d in CARDS.items():
        for L in d["layers"]:
            r = (L.get("texture") or {}).get("role")
            if r:
                assert r in man["textures"] and d["meta"]["name"] in man["textures"][r]["cards"], (card, r)
            mr = (L.get("mesh") or {}).get("meshRole")
            if mr:
                assert mr in man["meshes"], (card, mr)
    assert all(v["id"] is None for v in list(man["textures"].values()) + list(man["meshes"].values()))


def test_ink_is_never_black():
    for card, d in CARDS.items():
        assert not re.search("#000000", json.dumps(d["layers"]), re.I), card


def test_rebuild_is_deterministic():
    src = os.environ.get("FX_RECIPES_ALL")
    if not src or not Path(src).exists():
        print("      skipped: set FX_RECIPES_ALL to the props study's recipes_all.json to rebuild the cards")
        return
    out = Path(tempfile.mkdtemp(prefix="fxcards_test_"))
    try:
        assert make_cards.main(["--source", src, "--out", str(out), "--quiet"]) == 0
        for card in CARDS:
            assert F.load_json(out / card) == CARDS[card], card
    finally:
        shutil.rmtree(out, ignore_errors=True)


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
