"""The whole creature from its scripts, step by step. Start with a copy of your own:
  python make.py new <folder> [Name]   copies this template, renamed from IceDragon to Name; work there
  python make.py mesh    body.py, build.py  -> build/dragon.blend, mesh, rig, texture     (about 1 min)
  python make.py clips   anim.py, check.py  -> build/clips.json and the floor check       (seconds)
  python make.py fx      fxart.py, sfx.py   -> tex/*.png, sfx/*.ogg
  python make.py look    renders/look.jpg: the poses that went wrong before, from the reference cameras
  python make.py place   the preview .rbxm, the clips .rbxm, the .fbx, and <Name>.rbxl to open with place/open.ps1
  python make.py all     everything above, in order
Needs: Blender 4.5+ (BLENDER = its path if it isn't found), rojo, lune, ffmpeg, and
  pip install numpy scipy scikit-image pillow zstandard"""
import glob, json, os, re, shutil, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE = "IceDragon"                                           # `new` renames this with everything else
TEXT = (".py", ".lua", ".luau", ".json", ".ps1")

def tool(name, hint):
    path = os.environ.get(name.upper())
    if not path and name == "lune":                              # aftman's and rokit's own lune refuse to run in a folder without their .toml
        path = next(iter(sorted(glob.glob(os.path.expanduser("~/.*/tool-storage/lune-org/lune/*/lune*")), reverse=True)), None)
    path = path or shutil.which(name)
    if not path and name == "blender": path = next(iter(sorted(glob.glob("C:/Program Files/Blender Foundation/Blender */blender.exe"), reverse=True)), None)
    if not path: sys.exit(f"make.py: {name} was not found. {hint}")
    return path
def run(*cmd, keep=None, cwd=HERE):
    """Runs one command and stops the build on an error. keep: print only the lines that match."""
    r = subprocess.run([str(c) for c in cmd], cwd=cwd, capture_output=True, text=True, encoding="utf8", errors="replace", env={**os.environ, "PYTHONUTF8": "1"}); text = r.stdout + r.stderr
    if r.returncode or "Traceback" in text: sys.exit(f"{' '.join(map(str, cmd[:6]))}\n{text[-3000:]}")
    print("\n".join(l for l in text.splitlines() if l.strip() and (not keep or re.search(keep, l))), flush=True)
def blender(script, *args, blend=None, keep="TRIS|cover|wrote"):
    run(tool("blender", "Install Blender or set BLENDER to blender.exe."), "-b", *([blend] if blend else ["--factory-startup"]), "-P", script, "--", *args, keep=keep)
def python(script, **k): run(sys.executable, script, **k)

def new(folder, name=TEMPLATE):
    if not re.fullmatch(r"[A-Z][A-Za-z0-9]+", name): sys.exit("make.py new: the name is one word that starts with a capital letter, like EmberDragon")
    if os.path.exists(folder) and os.listdir(folder): sys.exit(f"make.py new: {folder} is not empty")
    skill = os.path.dirname(os.path.dirname(HERE)); skip = shutil.ignore_patterns("__pycache__", "build", "renders", "tex", "sfx", "data", "*.rbxl*")
    shutil.copytree(HERE, folder, ignore=skip, dirs_exist_ok=True)
    shutil.copytree(os.path.join(skill, "kit", TEMPLATE), os.path.join(folder, "place", "src", name)); shutil.copytree(os.path.join(skill, "ice-dragon", "ref"), os.path.join(folder, "ref"))
    shutil.copy(os.path.join(skill, "..", "..", "server", "assets", "gaxia", "payload.rbxm"), os.path.join(folder, "place", "gaxia.rbxm"))
    for d, _, files in os.walk(folder):
        for f in files:
            if f.endswith(TEXT):
                p = os.path.join(d, f); s = open(p, encoding="utf8", newline="").read(); t = s.replace(TEMPLATE, name).replace(TEMPLATE.lower(), name.lower())
                if t != s: open(p, "w", encoding="utf8", newline="").write(t)
    print(f"{name} is in {folder}. Next: put your pictures in ref/, then `python make.py all` there.")
def mesh(): python("body.py"); blender("build.py", 1024)
def clips(): python("anim.py"); python("check.py")
def fx(): tool("ffmpeg", "sfx.py writes .ogg with it."); python("fxart.py"); python("sfx.py")
#        name  view (from the dragon's middle)  width  looks at     clip:moments
LOOK = [("a", "1,-.12,.12", 26, "0,.8,5", "Idle:0"), ("b", ".62,-1,.16", 24, ".6,-.5,5.6", "Idle:0"), ("c", ".8,-1,.12", 9, ".3,-6.4,10.8", "Idle:0"),
        ("d", "-.93,-.36,.13", 36, "0,1.0,8.4", "Fly:0,.25,.5,.75"), ("e", "1,-.42,.42", 24, "0,1,3", "Sleep:0 Death:1"), ("f", "1,-.2,.2", 28, "0,.5,5", "Run:0,.5 Claw:.32,.46"), ("g", "1,-.25,.2", 30, "0,2,5", "TailSwipe:.3,.46,.52")]
def look():
    have = json.load(open(os.path.join(HERE, "build", "clips.json")))["clips"]; views = [(*v[:4], q) for v in LOOK if (q := " ".join(c for c in v[4].split() if c.split(":")[0] in have))]
    for f in glob.glob(os.path.join(HERE, "renders", "look_*")): os.remove(f)
    with ThreadPoolExecutor(3) as pool: list(pool.map(lambda v: blender("render.py", f"renders/look_{v[0]}", 700, v[1], v[2], v[3], *v[4].split(), blend="build/dragon.blend", keep="Error"), views))
    run(sys.executable, "sheet.py", "renders/look.jpg", 4, 640, *[os.path.relpath(f, HERE) for f in sorted(glob.glob(os.path.join(HERE, "renders", "look_*.jpg")))]); print("renders/look.jpg")
def place():
    python("export.py"); rojo, lune = tool("rojo", "Install it with aftman or rokit."), tool("lune", "Install it with aftman or rokit."); P = os.path.join(HERE, "place"); out = os.path.join(HERE, "build")
    run(rojo, "build", "preview.project.json", "-o", os.path.join(out, TEMPLATE + "Preview.rbxm"), cwd=P); run(lune, "run", "clips", os.path.join(out, "clips_rbx.json"), os.path.join(out, TEMPLATE + "Clips.rbxm"), cwd=P)
    run(rojo, "build", "default.project.json", "-o", os.path.join(out, "raw.rbxl"), cwd=P); run(lune, "run", "merge", os.path.join(out, "raw.rbxl"), "gaxia.rbxm", os.path.join(HERE, TEMPLATE + ".rbxl"), cwd=P, keep="error")
    blender("fbx.py", TEMPLATE, blend="build/dragon.blend"); print(f"{TEMPLATE}.rbxl: open it with place/open.ps1")

if __name__ == "__main__":
    if sys.argv[1:2] != ["new"]:
        for d in ("build", "renders"): os.makedirs(os.path.join(HERE, d), exist_ok=True)
    a = sys.argv[1:]; steps = dict(mesh=mesh, clips=clips, fx=fx, look=look, place=place)
    if a[:1] == ["new"] and len(a) in (2, 3): new(*a[1:])
    elif a == ["all"]:
        for f in steps.values(): f()
    elif len(a) == 1 and a[0] in steps: steps[a[0]]()
    else: sys.exit(__doc__)
