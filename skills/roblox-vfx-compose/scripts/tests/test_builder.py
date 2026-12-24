"""Tests for recipe2luau.py: it builds every starter card and every fixed fixture (with placeholder ids from a test
manifest), refuses the red fixtures (red_b4: the attachment under the Model RollAltar, M1), refuses a role with no
id, and the generated Luau passes the Luau checker (luau-lsp with the Roblox definitions) when one is installed.

Run: python scripts/tests/test_builder.py   (or: python scripts/tests/run_all.py)
"""
import copy
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

sys.dont_write_bytecode = True           # the skill folder syncs over Google Drive: no __pycache__
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import fxcommon as F  # noqa: E402
import recipe2luau as B  # noqa: E402

FIX = HERE / "fixtures"
FIXED = ("fixed_b1", "fixed_b2", "fixed_b3", "fixed_b3_idle", "fixed_b4", "fixed_b4_ui")
REDS = ("red_b1", "red_b2", "red_b3", "red_b4")


def card_test_manifest():
    """Placeholder ids for every role the starter cards name (textures, kit.x.*, mesh roles). Test only."""
    man = F.load_json(F.TEMPLATES / "manifest.json")
    return {"schema": "gaxia.vfx.manifest/1", "test": True,
            "textures": {r: {"id": f"rbxassetid://{900000000 + i}"} for i, r in enumerate(sorted(man["textures"]))},
            "meshes": {r: {"id": f"rbxassetid://{910000000 + i}"} for i, r in enumerate(sorted(man["meshes"]))}}


def refused(doc, manifest):
    try:
        B.build(doc, manifest)
    except B.Refused as e:
        return str(e)
    return None


def test_test_manifest_covers_every_card_role():
    man = F.load_json(F.TEMPLATES / "manifest.json")
    assert all(v["id"] is None for v in man["textures"].values())       # real ids wait for the user's OK
    assert all(v["id"] is None for v in man["meshes"].values())
    tm = card_test_manifest()
    for c in F.load_json(F.TEMPLATES / "INDEX.json")["cards"]:
        tex, mesh = B.needed_roles(F.load_json(F.TEMPLATES / c["card"]))
        for _, r in tex:
            assert r in tm["textures"], (c["card"], r)
        for _, r in mesh:
            assert r in tm["meshes"], (c["card"], r)


def test_cards_refused_without_ids():
    man = F.load_json(F.TEMPLATES / "manifest.json")
    why = refused(F.load_json(F.TEMPLATES / "burst.reward" / "candy.json"), man)
    assert why and "has no id in the manifest" in why


def test_texture_pack_manifest_gives_the_image_ids():
    """A roblox-vfx-art pack manifest (a `textures` list with role + imageId) works as the manifest: the uploaded
    image id per role, refused while a role has no upload or two entries claim it. Placeholder ids: test only."""
    doc = F.load_json(F.TEMPLATES / "burst.reward" / "candy.json")
    tex, _ = B.needed_roles(doc)
    roles = sorted({r for _, r in tex})
    pack = {"textures": [{"file": f"{r}.png", "role": r, "decalId": 800000000 + i, "imageId": 900000000 + i}
                         for i, r in enumerate(roles)]}
    text, _ = B.build(doc, pack)
    assert 'rbxassetid://900000000' in text and 'rbxassetid://800000000' not in text
    pack["textures"][0]["imageId"] = None                              # not uploaded yet
    assert "has no id in the manifest" in refused(doc, pack)
    pack["textures"][0]["imageId"] = 900000000
    pack["textures"].append(dict(pack["textures"][0], file="other.png"))
    assert "claimed by 2 pack entries" in refused(doc, pack)


def test_red_fixtures_are_refused():
    tm = F.load_json(FIX / "test_manifest.json")
    for n in REDS:
        assert refused(F.load_json(FIX / f"{n}.json"), tm), f"{n} was built"
    why = refused(F.load_json(FIX / "red_b4.json"), tm)
    assert "RollAltar is a Model" in why                                   # M1
    assert "split the UI layers" in why                                    # one recipe builds one tree


def test_rbxasset_ids_are_refused():
    tm = F.load_json(FIX / "test_manifest.json")
    bad = {**tm, "textures": {**tm["textures"], "kit.candy_star": {"id": "rbxasset://textures/particles/sparkles_main.dds"}}}
    why = refused(F.load_json(FIX / "fixed_b1.json"), bad)
    assert why and "rbxasset" in why


def test_builds_and_luau_check():
    out = Path(tempfile.mkdtemp(prefix="fxbuild_test_"))
    try:
        tm = F.load_json(FIX / "test_manifest.json")
        n = 0
        for name in FIXED:
            text, rb = B.build(F.load_json(FIX / f"{name}.json"), tm, f"{name}.json")
            assert rb, name
            (out / f"{name}.luau").write_text(text, encoding="utf-8", newline="\n")
            n += 1
        cm = card_test_manifest()
        for c in F.load_json(F.TEMPLATES / "INDEX.json")["cards"]:
            doc = F.load_json(F.TEMPLATES / c["card"])
            text, rb = B.build(doc, cm, c["card"])
            assert rb, c["card"]
            (out / f"{doc['meta']['name']}.luau").write_text(text, encoding="utf-8", newline="\n")
            n += 1
        assert n >= 98, n
        res = B.luau_check(out)                       # one luau-lsp run over the whole folder
        if not res["ran"]:
            print(f"      luau check not run: {res['checker']} (no checker installed: syntax unchecked)")
            return
        assert res["ok"], res["errors"][:10]
        assert not res["warnings"], res["warnings"][:10]
        print(f"      {n} builds, {res['checker']}: 0 errors, 0 warnings")
    finally:
        shutil.rmtree(out, ignore_errors=True)


def test_nested_ui_layers_read_back_under_their_parents():
    # a UI layer parented to another UI layer (a CanvasGroup window under the host) reads back at its real path
    doc = F.load_json(FIX / "fixed_b4_ui.json")
    host = doc["host"]["name"]
    doc["layers"].insert(0, {"name": "Window", "role": "clip holder: no art", "class": "CanvasGroup", "parent": host,
                             "props": {"GroupTransparency": 0}, "attributes": {}, "fire": {"mode": "ui"},
                             "ui": {"lifetime_s": 1.0, "hold": True}, "tag": "[Choice] test"})
    doc["layers"][1]["parent"] = "Window"
    nested = doc["layers"][1]["name"]
    _, rb = B.build(doc, F.load_json(FIX / "test_manifest.json"), "nested_ui.json")
    paths = {r["path"] for r in rb}
    base = f"ReplicatedStorage.VFX.{doc['meta']['name']}.{host}"
    assert f"{base}.Window" in paths, sorted(paths)
    assert f"{base}.Window.{nested}" in paths, sorted(paths)


def test_a_holder_layer_takes_no_motion_tag():
    # under reduced motion FxPlayer drops a Motion layer with everything inside it: the reveal's RayWindow holder took
    # Motion=rays from its name and took the static halo inside it along (Studio play test, 2026-10-04)
    doc = F.load_json(FIX / "fixed_b4_ui.json")
    host = doc["host"]["name"]
    rays = copy.deepcopy(next(L for L in doc["layers"] if L["name"] == "CandyRays"))
    rays["name"], rays["parent"] = "GlowRays", "RayWindow"
    rays["attributes"] = {k: v for k, v in (rays.get("attributes") or {}).items() if k != "Motion"}
    doc["layers"][:0] = [{"name": "RayWindow", "role": "clip and fade holder: no art", "class": "CanvasGroup",
                          "parent": host, "props": {"GroupTransparency": 0}, "attributes": {}, "fire": {"mode": "ui"},
                          "ui": {"lifetime_s": 1.0, "hold": True}, "tag": "[Choice] test"}, rays]
    _, rb = B.build(doc, F.load_json(FIX / "test_manifest.json"), "holder_motion.json")
    base = f"ReplicatedStorage.VFX.{doc['meta']['name']}.{host}"
    attrs = {r["path"]: r["attributes"] for r in rb}
    assert "Motion" not in attrs[f"{base}.RayWindow"], attrs[f"{base}.RayWindow"]
    assert attrs[f"{base}.RayWindow.GlowRays"].get("Motion") == "rays", attrs[f"{base}.RayWindow.GlowRays"]


def test_cli_exit_codes():
    out = Path(tempfile.mkdtemp(prefix="fxbuild_cli_"))
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
    try:
        script = str(HERE.parent / "recipe2luau.py")
        r = subprocess.run([sys.executable, script, str(FIX / "red_b4.json"), "--manifest", str(FIX / "test_manifest.json"),
                            "--out", str(out / "red_b4.luau")], capture_output=True, text=True, env=env)
        assert r.returncode == 3 and "REFUSED" in r.stdout, r.stdout
        assert not (out / "red_b4.luau").exists()
        r = subprocess.run([sys.executable, script, str(FIX / "fixed_b1.json"), "--manifest",
                            str(FIX / "test_manifest.json"), "--out", str(out / "fixed_b1.luau")],
                           capture_output=True, text=True, env=env)
        assert r.returncode == 0, r.stdout + r.stderr
        assert (out / "fixed_b1.luau").exists() and (out / "fixed_b1.readback.json").exists()
        assert "test manifest" in r.stdout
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
