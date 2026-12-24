"""Build, bake and render one Soft Facet creature.

    python run.py <creature.py> <out_dir> [--blender PATH] [--view x,y,z] [--ortho studs]

<creature.py> builds parts with kit.py; run.py bakes each part's edge lines (bake_edge_style.py), then render.py
paints the marks, rounds the facets, writes <out_dir>/<name>_softfacet.glb and six renders in <out_dir>/renders/.
"""
import argparse, glob, json, os, shutil, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
# Edge-line presets (bake_edge_style.py options). "body" is softer than the obby lobby preset in
# roblox-dev/references/soft-facet.md: these sheets show faint edges.
BAKE = {
    "body": "--min-bend 12 --full 40 --ridge 0.42 --valley 0.12 --glow 0.5 --spread 2.5 --min-face 6 --width 0.016 --max-width 0.17",
    "leaves": "--min-bend 38 --full 75 --ridge 0.30 --valley 0.15 --glow 0.5 --spread 2.5 --min-face 4 --width 0.008 --max-width 0.08",
    "pleats": "--min-bend 30 --full 80 --ridge 0.30 --valley 0.22 --glow 0.5 --spread 2 --min-face 3 --width 0.0025 --max-width 0.045",
    "plain": "--smooth --ridge 0 --valley 0",
}


def find_blender(given):
    if given: return given
    found = shutil.which("blender")
    if found: return found
    paths = sorted(glob.glob(r"C:\Program Files\Blender Foundation\Blender *\blender.exe")) + sorted(glob.glob("/Applications/Blender.app/Contents/MacOS/Blender"))
    if not paths: sys.exit("Blender not found: pass --blender PATH")
    return paths[-1]


def blender(exe, *args):
    r = subprocess.run([exe, *args], capture_output=True, text=True)
    for line in (r.stdout + r.stderr).splitlines():
        if line.startswith(("BUILT", "BAKED", "PART", "TOTAL", "SIZE")) or "Error" in line: print(line[:240])
    if r.returncode: sys.exit(f"Blender failed ({r.returncode}): {' '.join(args[:4])}")


a = argparse.ArgumentParser(); a.add_argument("creature"); a.add_argument("out")
a.add_argument("--blender"); a.add_argument("--view", default="-0.6,-1,0.5"); a.add_argument("--ortho", default="19.5")
a = a.parse_args()
exe, out = find_blender(a.blender), os.path.abspath(a.out); name = os.path.splitext(os.path.basename(a.creature))[0]
for d in ("raw", "baked", "renders"): os.makedirs(os.path.join(out, d), exist_ok=True)
blender(exe, "-b", "--factory-startup", "--python-exit-code", "1", "-P", os.path.abspath(a.creature), "--", out)
J = json.load(open(os.path.join(out, "raw", name + ".json")))
for part in J["parts"]:
    blender(exe, "-b", "--python-exit-code", "1", "--python", os.path.join(HERE, "bake_edge_style.py"), "--", os.path.join(out, "baked"), "--res", "1024",
            *BAKE[J["bake"][part]].split(), os.path.join(out, "raw", f"{name}_{part}.glb"))
blender(exe, "-b", "--factory-startup", "--python-exit-code", "1", "-P", os.path.join(HERE, "render.py"), "--", out, name, a.view, a.ortho)
