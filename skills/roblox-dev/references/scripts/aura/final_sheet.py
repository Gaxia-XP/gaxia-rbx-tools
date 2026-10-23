# Combine the build.py renders into one owner sheet and run the image checks.
#   py -I final_sheet.py <out_dir> <out_sheet.png> [A=<name>] [B=<name>] [C=<name>]
# <name> is the style's "name" (the folder build.py wrote under <out_dir>). Items whose folder is missing are skipped.
# Defaults: A_holo_glitch_hearts, B_dream_bubbles, C_phantom_crystal_wings (build.py's built-in PARAMS).
# Image checks (written to <out_dir>/final_checks.json; exit 1 if any fail):
#   - every render is non-empty (max channel > 10, std > 3)
#   - A main 3/4 frame 1 and frame 2: both z-fight colours visible (each >= 15% of the holo pixels)
#   - A main vs gap fallback 3/4: they differ (> 0.5% of pixels change by > 30)
# Mesh checks (tris, bounds, coplanar, watertight, body, hair) come from each <name>_info.json.
import sys, os, json, glob
from PIL import Image, ImageDraw, ImageFont, ImageStat, ImageChops

if len(sys.argv) < 3:
    sys.exit("usage: py -I final_sheet.py <out_dir> <out_sheet.png> [A=<name>] [B=<name>] [C=<name>]")
FD, OUT = sys.argv[1], sys.argv[2]
NAMES = {"A": "A_holo_glitch_hearts", "B": "B_dream_bubbles", "C": "C_phantom_crystal_wings"}
NAMES.update(dict(a.split("=", 1) for a in sys.argv[3:]))
TILE, PAD, HEAD, ROWHEAD, LAB, FOOT = 270, 10, 64, 64, 22, 70
A, B, C = NAMES["A"], NAMES["B"], NAMES["C"]
VIEWS = [("catalog", "Catalog"), ("front", "Front"), ("34", "3/4"), ("side", "Side"), ("back", "Back")]
GAP = [os.path.relpath(p, FD).replace(os.sep, "/") for p in glob.glob(os.path.join(FD, A, f"{A}_GAP*_fallback_34.png"))]
ROWS = []
if os.path.isdir(os.path.join(FD, A)):
    ROWS.append((A, "A  Holo Glitch Hearts  |  FLICKER: true coplanar z-fight  |  Shoulder / NeckAttachment",
                 [(f"{A}/{A}_{v}.png", l) for v, l in VIEWS] +
                 [(f"{A}/{A}_34_frame2.png", "3/4 frame 2 (moved 1.5 deg)")] +
                 [(g, "FALLBACK gap, 3/4") for g in GAP[:1]] +
                 [(f"{A}/{A}_texture.png", "Texture 1024")], "main_true_coplanar"))
if os.path.isdir(os.path.join(FD, B)):
    ROWS.append((B, "B  Dream Bubbles  |  SEE-THROUGH: inverted shells  |  Shoulder / NeckAttachment",
                 [(f"{B}/{B}_{v}.png", l) for v, l in VIEWS] + [(f"{B}/{B}_texture.png", "Texture 1024")], "main"))
if os.path.isdir(os.path.join(FD, C)):
    ROWS.append((C, "C  Phantom Crystal Wings  |  SEE-THROUGH: body-facing half flipped  |  Back / BodyBackAttachment",
                 [(f"{C}/{C}_{v}.png", l) for v, l in VIEWS] +
                 [(f, l) for f, l in ((f"{C}/{C}_OPTIONAL_solid_outline_front.png", "OPTIONAL 3 solid shards, front"),
                                      (f"{C}/{C}_OPTIONAL_solid_outline_34.png", "OPTIONAL 3 solid shards, 3/4"))
                  if os.path.exists(os.path.join(FD, f))] +
                 [(f"{C}/{C}_texture.png", "Texture 1024")], "main"))
if not ROWS:
    sys.exit(f"no item folders found in {FD}")


def font(size, bold=False):
    for f in (("C:/Windows/Fonts/segoeuib.ttf" if bold else "C:/Windows/Fonts/segoeui.ttf"), "C:/Windows/Fonts/arial.ttf"):
        if os.path.exists(f):
            return ImageFont.truetype(f, size)
    return ImageFont.load_default()


def pixels(im):
    return im.get_flattened_data() if hasattr(im, "get_flattened_data") else im.getdata()


checks, ok = {}, True
for _, _, tiles, _ in ROWS:
    for fn, _ in tiles:
        im = Image.open(os.path.join(FD, fn)).convert("RGB")
        good = max(e[1] for e in im.getextrema()) > 10 and max(ImageStat.Stat(im).stddev) > 3
        checks[fn] = {"non_empty": good}
        ok &= good


def holo_mix(fn):
    im = Image.open(os.path.join(FD, fn)).convert("RGB").resize((400, 400))
    pink = cyan = 0
    for r, g, b in pixels(im):
        if r > 225 and g < 200 and b > 170:
            pink += 1
        elif b > 225 and g > 200 and r < 200:
            cyan += 1
    tot = max(pink + cyan, 1)
    return {"pink_px": pink, "cyan_px": cyan, "pink_share": round(pink / tot, 2), "ok": min(pink, cyan) / tot >= 0.15}


if os.path.isdir(os.path.join(FD, A)):
    for fn in (f"{A}/{A}_34.png", f"{A}/{A}_34_frame2.png"):
        checks[fn]["zfight_both_colours"] = holo_mix(fn)
        ok &= checks[fn]["zfight_both_colours"]["ok"]
    if GAP:
        a = Image.open(os.path.join(FD, f"{A}/{A}_34.png")).convert("RGB")
        g = Image.open(os.path.join(FD, GAP[0])).convert("RGB")
        share = ImageStat.Stat(ImageChops.difference(a, g).convert("L").point(lambda v: 255 if v > 30 else 0)).mean[0] / 255
        checks[GAP[0]]["changed_px_share_vs_main"] = round(share, 4)
        ok &= share > 0.005

maxt = max(len(t) for _, _, t, _ in ROWS)
W = PAD + maxt * (TILE + PAD)
H = HEAD + len(ROWS) * (ROWHEAD + TILE + LAB + PAD) + FOOT
sheet = Image.new("RGB", (W, H), (246, 245, 250))
dr = ImageDraw.Draw(sheet)
dr.text((PAD, 10), "UGC aura builds: rendering tricks  -  Blender previews, NOT uploaded", fill=(40, 36, 60), font=font(26, True))
dr.text((PAD, 42), "Grey block = R15 stand-in (5.2 studs). Eevee, backface culling ON for every item (= Roblox MeshPart DoubleSided=false). "
        "Painted texture, no emissive.", fill=(90, 86, 110), font=font(15))
y = HEAD
for item, title, tiles, variant in ROWS:
    info = json.load(open(os.path.join(FD, item, f"{item}_info.json")))
    ch = info["variants"][variant]["checks"]
    dr.text((PAD, y + 6), title, fill=(60, 40, 120), font=font(19, True))
    dr.text((PAD, y + 32), f"{ch['tris']:,} tris  |  size {ch['size_w_h_d'][0]} x {ch['size_w_h_d'][1]} x {ch['size_w_h_d'][2]} studs  |  "
            f"worst bounds slack {ch['worst_slack']} (Normal/Slender/Classic)  |  watertight: {ch['boundary_edges'] == 0}  |  "
            f"non-trick coplanar overlaps: {ch['coplanar_overlap_pairs_non_trick']}  |  trick z-fight pairs: {ch['coplanar_overlap_pairs_trick']}",
            fill=(70, 70, 90), font=font(14))
    y += ROWHEAD
    for i, (fn, label) in enumerate(tiles):
        im = Image.open(os.path.join(FD, fn)).convert("RGB").resize((TILE, TILE), Image.LANCZOS)
        x = PAD + i * (TILE + PAD)
        sheet.paste(im, (x, y))
        hl = "FALLBACK" in label or "OPTIONAL" in label
        dr.rectangle((x, y, x + TILE - 1, y + TILE - 1), outline=(200, 120, 40) if hl else (200, 196, 214), width=3 if hl else 1)
        dr.text((x + 3, y + TILE + 2), label, fill=(160, 80, 20) if hl else (50, 50, 60), font=font(14, hl))
    y += TILE + LAB + PAD
dr.text((PAD, y + 4), "A: a still cannot show motion. In game the pink/cyan pattern re-rolls whenever the camera or avatar moves (that is the shimmer). "
        "The orange-framed FALLBACK has a tiny gap (GAP003 = 0.003 stud): static striped holo up close, flicker only far away (maybe never).",
        fill=(150, 40, 80), font=font(15, True))
dr.text((PAD, y + 28), "B/C: the see-through look exists only while the Handle's DoubleSided = false (Studio's importer sets it true). "
        "C's orange-framed OPTIONAL variant keeps 3 shards per wing solid so the outline shows from the front.",
        fill=(150, 40, 80), font=font(15, True))
sheet.save(OUT)
with open(os.path.join(FD, "final_checks.json"), "w") as fh:
    json.dump({"all_ok": ok, "checks": checks}, fh, indent=2)
print("SHEET", OUT, "ALL_OK", ok)
print(json.dumps({k: v for k, v in checks.items() if len(v) > 1}, indent=1))
sys.exit(0 if ok else 1)
