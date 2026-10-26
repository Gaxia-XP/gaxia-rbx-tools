# Combine the concept renders into concepts_sheet.png and run image checks.
#   py -I concepts_sheet.py <renders_dir> <out_sheet.png>   (after concepts_render.py ... all)
# Checks (written to <renders_dir>/checks.json, non-zero exit if any fail):
#   - every render is non-empty (max channel > 10, std > 3)
#   - A frames: both z-fight colours visible (each >= 15% of the heart pixels)
#   - B/C: the culling-ON and culling-OFF front views really differ (> 0.5% of pixels change by > 30)
import sys, os, json, glob
from PIL import Image, ImageDraw, ImageFont, ImageStat, ImageChops

RD, OUT = sys.argv[1], sys.argv[2]
TILE, PAD, HEAD, ROWHEAD, FOOT = 400, 16, 70, 46, 60
ROWS = [
    ("A", "A  Holo Glitch Hearts  |  FLICKER trick (coplanar z-fight)  |  Shoulder / NeckAttachment",
     [("A_flicker_frame1.png", None, "Frame 1"),
      ("A_flicker_frame2.png", None, "Frame 2: camera + aura moved 1.5 deg"),
      ("A_flicker_frame2.png", (100, 170, 500, 570), "Zoom of frame 2: per-triangle z-fight")]),
    ("B", "B  Dream Bubbles  |  SEE-THROUGH trick (inverted shells)  |  Shoulder / NeckAttachment",
     [("B_seethrough_front.png", None, "Front, culling ON (= Roblox)"),
      ("B_seethrough_backside.png", None, "Back-side: still see into every bubble"),
      ("B_seethrough_front_nocull.png", None, "Same mesh, culling OFF (DoubleSided=true)")]),
    ("C", "C  Phantom Crystal Wings  |  SEE-THROUGH trick (half-flipped crystals)  |  Back / BodyBackAttachment",
     [("C_seethrough_back.png", None, "From behind: solid ice crystal"),
      ("C_seethrough_frontside.png", None, "Front-side: crystals open, cores show"),
      ("C_seethrough_frontside_nocull.png", None, "Same view, culling OFF")]),
]


def font(size, bold=False):
    for f in (("C:/Windows/Fonts/segoeuib.ttf" if bold else "C:/Windows/Fonts/segoeui.ttf"), "C:/Windows/Fonts/arial.ttf"):
        if os.path.exists(f):
            return ImageFont.truetype(f, size)
    return ImageFont.load_default()


stats = {}
for p in glob.glob(os.path.join(RD, "stats_*.json")):
    with open(p) as fh:
        stats.update(json.load(fh))
tris = {k[0]: v["tris"] for k, v in stats.items()}

checks, ok = {}, True
for p in sorted(glob.glob(os.path.join(RD, "*.png"))):
    im = Image.open(p).convert("RGB")
    st = ImageStat.Stat(im)
    good = max(e[1] for e in im.getextrema()) > 10 and max(st.stddev) > 3
    checks[os.path.basename(p)] = {"non_empty": good}
    ok &= good


def holo_mix(path):
    im = Image.open(path).convert("RGB").resize((400, 400))
    pink = cyan = 0
    for r, g, b in (im.get_flattened_data() if hasattr(im, 'get_flattened_data') else im.getdata()):
        if r > 225 and g < 190 and b > 170:
            pink += 1
        elif b > 225 and g > 200 and r < 190:
            cyan += 1
    tot = max(pink + cyan, 1)
    return {"pink_px": pink, "cyan_px": cyan, "pink_share": round(pink / tot, 2), "ok": min(pink, cyan) / tot >= 0.15}


for f in ("A_flicker_frame1.png", "A_flicker_frame2.png"):
    if os.path.exists(os.path.join(RD, f)):
        checks[f]["zfight_both_colours"] = holo_mix(os.path.join(RD, f))
        ok &= checks[f]["zfight_both_colours"]["ok"]
for on, off in (("B_seethrough_front.png", "B_seethrough_front_nocull.png"),
                ("C_seethrough_frontside.png", "C_seethrough_frontside_nocull.png")):
    a, b = Image.open(os.path.join(RD, on)).convert("RGB"), Image.open(os.path.join(RD, off)).convert("RGB")
    diff = ImageChops.difference(a, b).convert("L").point(lambda v: 255 if v > 30 else 0)
    share = ImageStat.Stat(diff).mean[0] / 255
    checks[on]["changed_px_share_vs_nocull"] = round(share, 4)
    ok &= share > 0.005

W = PAD + 3 * (TILE + PAD)
H = HEAD + len(ROWS) * (ROWHEAD + TILE + 24 + PAD) + FOOT
sheet = Image.new("RGB", (W, H), (246, 245, 250))
dr = ImageDraw.Draw(sheet)
dr.text((PAD, 14), "UGC aura concepts: rendering tricks (2026-10-23)  -  concept renders, not final models", fill=(40, 36, 60), font=font(26, True))
dr.text((PAD, 46), "Grey block = R15 stand-in (5.2 studs). Eevee, backface culling ON for see-through items to match Roblox MeshParts.",
        fill=(90, 86, 110), font=font(16))
y = HEAD
for key, title, tiles in ROWS:
    dr.text((PAD, y + 10), f"{title}  |  ~{tris.get(key, '?'):,} tris", fill=(60, 40, 120), font=font(19, True))
    y += ROWHEAD
    for i, (fn, crop, label) in enumerate(tiles):
        im = Image.open(os.path.join(RD, fn)).convert("RGB")
        if crop:
            im = im.crop(crop)
        im = im.resize((TILE, TILE), Image.LANCZOS)
        x = PAD + i * (TILE + PAD)
        sheet.paste(im, (x, y))
        dr.rectangle((x, y, x + TILE - 1, y + TILE - 1), outline=(200, 196, 214))
        dr.text((x + 4, y + TILE + 3), label, fill=(50, 50, 60), font=font(16))
    y += TILE + 24 + PAD
dr.text((PAD, y + 4), "A still cannot show motion: in game concept A's pink/cyan pattern re-rolls whenever the camera or avatar moves",
        fill=(150, 40, 80), font=font(16, True))
dr.text((PAD, y + 28), "(that motion is the shimmer). Colours here are placeholders for painted textures.", fill=(150, 40, 80), font=font(16, True))
sheet.save(OUT)
with open(os.path.join(RD, "checks.json"), "w") as fh:
    json.dump({"all_ok": ok, "checks": checks}, fh, indent=2)
print("SHEET", OUT, "ALL_OK", ok)
print(json.dumps(checks, indent=1))
sys.exit(0 if ok else 1)
