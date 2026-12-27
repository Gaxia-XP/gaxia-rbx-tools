"""A 2D character from its parts, step by step. Start with a copy of your own:
  python make.py new <folder> <Name>   copies this template and its kit; run it from the skill's own source/, then work in the folder
  python make.py pack    parts/ + character.py -> checks them, out/<Name>.png (the one picture to upload), place/src/Rig2D/<Name>.luau, out/look.jpg
  python make.py clip <Clip>           out/<Clip>.jpg: 18 larger moments of one clip
  python make.py place   <Name>.rbxl, the review place: open it with place/open.ps1 (nothing is uploaded)
  python make.py all     both
Needs: rojo, and pip install numpy pillow opencv-python; for parts drawn as .svg also pip install playwright and Google Chrome."""
import os, re, shutil, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE = "RedDragon"                                    # `new` puts your character's name here and in place/


def new(folder, name):
    if not re.fullmatch(r"[A-Z][A-Za-z0-9]+", name) or name in ("Types", "Solver", "Demo", "Rig2D"): sys.exit("make.py new: the name is one word that starts with a capital letter, like SwampFrog")
    if os.path.exists(folder) and os.listdir(folder): sys.exit(f"make.py new: {folder} is not empty")
    skill = os.path.dirname(HERE); kit = os.path.join(skill, "kit", "Rig2D")
    if not os.path.isdir(kit): sys.exit("make.py new: this is a copy already. Run `new` from skills/animation-2d/source in the gaxia-rbx-tools plugin")
    if (os.path.normcase(os.path.realpath(folder)) + os.sep).startswith(os.path.normcase(os.path.realpath(skill)) + os.sep): sys.exit("make.py new: never build inside the skill. Give a folder of your own")
    shutil.copytree(HERE, folder, ignore=shutil.ignore_patterns("__pycache__", "out", "*.rbxl*"), dirs_exist_ok=True)
    shutil.copytree(kit, os.path.join(folder, "place", "src", "Rig2D"), ignore=shutil.ignore_patterns(TEMPLATE + ".luau"))
    for f in ("make.py", "place/open.ps1", "place/src/Demo.client.luau", "place/default.project.json"):
        p = os.path.join(folder, f); s = open(p, encoding="utf8").read()
        open(p, "w", encoding="utf8", newline="\n").write(s.replace(TEMPLATE, name).replace(TEMPLATE.lower(), name.lower()))
    print(f"{name} is in {folder}. It still looks like the red dragon: change parts/ and character.py, then `python make.py all` there.")


def pack(*clip):
    if not os.path.isdir(os.path.join(HERE, "place", "src", "Rig2D")): sys.exit("make.py: make a copy first: python make.py new <folder> <Name>")
    subprocess.run([sys.executable, "pack.py", TEMPLATE, *clip], cwd=HERE, check=True)


def place():
    if not shutil.which("rojo"): sys.exit("make.py: rojo was not found. Install it with aftman or rokit")
    subprocess.run(["rojo", "build", "default.project.json", "-o", os.path.join(HERE, TEMPLATE + ".rbxl")], cwd=os.path.join(HERE, "place"), check=True)


if __name__ == "__main__":
    a = sys.argv[1:]
    try:
        if a[:1] == ["new"] and len(a) == 3: new(*a[1:])
        elif a == ["pack"]: pack()
        elif a[:1] == ["clip"] and len(a) == 2: pack(a[1])
        elif a == ["place"]: place()
        elif a == ["all"]: pack(); place()
        else: sys.exit(__doc__)
    except subprocess.CalledProcessError as e: sys.exit(e.returncode)   # the step has said what is wrong
