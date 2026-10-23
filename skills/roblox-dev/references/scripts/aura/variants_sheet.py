# Comparison sheet for size/count variants of A and B (one row per variant).
#   py -I variants_sheet.py <out_dir> <out_sheet.png> A_holo_glitch_hearts:vcurrent,vbig,vmore B_dream_bubbles:vcurrent,vbig,vmore
# Each <item>_<variant> is a style "name" that build.py wrote under <out_dir> (e.g. styles/A_holo_glitch_hearts_vmore.json).
# Rows = item x variant. Tiles = catalog, front, 3/4 (+ A: 3/4 frame 2, GAP003 fallback 3/4).
# Image checks -> <dir>/variants_checks.json (exit 1 on failure): renders non-empty; A frames show both z-fight colours.
import sys, os, json, glob
from PIL import Image, ImageDraw, ImageFont, ImageStat

if len(sys.argv) < 4:
    sys.exit("usage: py -I variants_sheet.py <out_dir> <out_sheet.png> <item>:<v1>,<v2> [...]")
FD, OUT, SPECS = sys.argv[1], sys.argv[2], sys.argv[3:]
TILE, PAD, HEAD, ROWHEAD, LAB, FOOT = 260, 10, 64, 58, 22, 50
LABEL = {"vcurrent": "v-current", "vbig": "v-big (same count, bigger)", "vmore": "v-more (bigger + more pieces)"}


def font(size, bold=False):
    for f in (("C:/Windows/Fonts/segoeuib.ttf" if bold else "C:/Windows/Fonts/segoeui.ttf"), "C:/Windows/Fonts/arial.ttf"):
        if os.path.exists(f):
            return ImageFont.truetype(f, size)
    return ImageFont.load_default()


def pixels(im):
    return im.get_flattened_data() if hasattr(im, "get_flattened_data") else im.getdata()


rows = []
for spec in SPECS:
    item, vs = spec.split(":")
    for v in vs.split(","):
        name = f"{item}_{v}"
        tiles = [(f"{name}/{name}_catalog.png", "Catalog"), (f"{name}/{name}_front.png", "Front"), (f"{name}/{name}_34.png", "3/4")]
        if item.startswith("A_"):
            gap = sorted(glob.glob(os.path.join(FD, name, f"{name}_GAP*_fallback_34.png")))
            tiles += [(f"{name}/{name}_34_frame2.png", "3/4 frame 2")] + \
                     [(f"{name}/{os.path.basename(g)}", "GAP fallback 3/4") for g in gap[:1]]
        rows.append((item, v, name, tiles))

checks, ok = {}, True
for item, v, name, tiles in rows:
    for fn, _ in tiles:
        im = Image.open(os.path.join(FD, fn)).convert("RGB")
        good = max(e[1] for e in im.getextrema()) > 10 and max(ImageStat.Stat(im).stddev) > 3
        checks[fn] = {"non_empty": good}
        ok &= good
    if item.startswith("A_"):
        for fn in (f"{name}/{name}_34.png", f"{name}/{name}_34_frame2.png"):
            im = Image.open(os.path.join(FD, fn)).convert("RGB").resize((400, 400))
            pink = cyan = 0
            for r, g, b in pixels(im):
                if r > 225 and g < 200 and b > 170:
                    pink += 1
                elif b > 225 and g > 200 and r < 200:
                    cyan += 1
            tot = max(pink + cyan, 1)
            res = {"pink_px": pink, "cyan_px": cyan, "pink_share": round(pink / tot, 2), "ok": min(pink, cyan) / tot >= 0.15}
            checks[fn]["zfight_both_colours"] = res
            ok &= res["ok"]

W = PAD + 5 * (TILE + PAD)
H = HEAD + len(rows) * (ROWHEAD + TILE + LAB + PAD) + FOOT
sheet = Image.new("RGB", (W, H), (246, 245, 250))
dr = ImageDraw.Draw(sheet)
dr.text((PAD, 10), "Aura variants  -  Blender previews, NOT uploaded", fill=(40, 36, 60), font=font(26, True))
dr.text((PAD, 42), "Each row: one variant. Backface culling ON (= DoubleSided=false). All fit Normal/Slender/Classic Shoulder bounds, "
        "clear the thick-hair envelope, 0 non-trick coplanar overlaps, watertight.", fill=(90, 86, 110), font=font(15))
y = HEAD
for item, v, name, tiles in rows:
    info = json.load(open(os.path.join(FD, name, f"{name}_info.json")))
    var = "main_true_coplanar" if item.startswith("A_") else "main"
    ch = info["variants"][var]["checks"]
    P = "hearts" if item.startswith("A_") else "bubbles"
    title = ("A Holo Glitch Hearts" if item.startswith("A_") else "B Dream Bubbles") + "  -  " + LABEL.get(v, v)
    dr.text((PAD, y + 4), title, fill=(60, 40, 120), font=font(19, True))
    dr.text((PAD, y + 30), f"{ch['tris']:,} tris  |  {ch['size_w_h_d'][0]} x {ch['size_w_h_d'][1]} x {ch['size_w_h_d'][2]} studs  |  "
            f"worst slack {ch['worst_slack']}  |  hair clearance {ch['hair_clearance_min_radius']} (need >= 1.01)  |  "
            f"gap to body {ch['min_gap_to_body']}  |  non-trick coplanar {ch['coplanar_overlap_pairs_non_trick']}",
            fill=(70, 70, 90), font=font(14))
    y += ROWHEAD
    for i, (fn, label) in enumerate(tiles):
        im = Image.open(os.path.join(FD, fn)).convert("RGB").resize((TILE, TILE), Image.LANCZOS)
        x = PAD + i * (TILE + PAD)
        sheet.paste(im, (x, y))
        hl = "GAP" in label
        dr.rectangle((x, y, x + TILE - 1, y + TILE - 1), outline=(200, 120, 40) if hl else (200, 196, 214), width=3 if hl else 1)
        dr.text((x + 3, y + TILE + 2), label, fill=(160, 80, 20) if hl else (50, 50, 60), font=font(14, hl))
    y += TILE + LAB + PAD
dr.text((PAD, y + 6), "A: stills can't show motion; the pink/cyan z-fight re-rolls as camera/avatar move. "
        "Orange = GAP fallback (use only if validation rejects the coplanar main).", fill=(150, 40, 80), font=font(15, True))
sheet.save(OUT)
with open(os.path.join(FD, "variants_checks.json"), "w") as fh:
    json.dump({"all_ok": ok, "checks": checks}, fh, indent=2)
print("SHEET", OUT, "ALL_OK", ok)
sys.exit(0 if ok else 1)
