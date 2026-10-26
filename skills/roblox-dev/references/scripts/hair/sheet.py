"""Compose technique_compare.png: best-seller refs on top, then one row per build (catalog view + dummy front / 3-4 /
side / back), then everything at 150 px.
py -I sheet.py [--rows rows.json] [--title "..."]
rows.json = [{"label": "A+C alpha\\n...", "dir": "renders", "prefix": "clump_card_alpha", "report": "clump_card_alpha"}, ...]
(dir relative to the work folder; report = folder holding report.json, optional). Default = the round-4 hybrid rows.
Every row must be rendered with the same render.py (same dummy + framing). Round-3 sheet: scripts/r3/sheet.py."""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
argv = sys.argv[1:]
def arg(k, d=None):
    return argv[argv.index(k) + 1] if k in argv else d
ROWS = [
    {"label": "Round 3  A clump\n(reference, opaque)", "dir": "renders/r3", "prefix": "clump", "report": "blends_r3/clump_report.json"},
    {"label": "A+C  clumps + cards\nALPHA cards\n(in-game only)", "dir": "renders", "prefix": "clump_card_alpha", "report": "clump_card_alpha"},
    {"label": "A+C  clumps + cards\nOPAQUE cut cards\n(publishable route)", "dir": "renders", "prefix": "clump_card_opaque", "report": "clump_card_opaque"},
    {"label": "B+C  strands + cards\nALPHA cards\n(in-game only)", "dir": "renders", "prefix": "strand_card_alpha", "report": "strand_card_alpha"},
    {"label": "B+C  strands + cards\nOPAQUE cut cards\n(publishable route)", "dir": "renders", "prefix": "strand_card_opaque", "report": "strand_card_opaque"},
]
if arg("--rows"): ROWS = json.load(open(arg("--rows"), encoding="utf-8"))
TITLE = arg("--title", "Hair technique test, round 4: hybrids (A or B base + C strand cards), alpha vs opaque cards, wolf-cut mullet. "
                       "Top: real Roblox best sellers, same framing as our catalog views.")
G = (199, 199, 201); INK = (30, 30, 34)
C = 250; LW = 250; PAD = 8
try:
    F = ImageFont.truetype("arial.ttf", 19); FS = ImageFont.truetype("arial.ttf", 14)
except OSError:
    F = FS = ImageFont.load_default()
REFS = ["07_black_messy_mullet", "08_wolfcut_messy_mullet_black", "09_layered_messy_mullet_black", "10_black_messy_wolfcut",
        "04_scene_bw_wolfcut", "01_black_messy_short_fringe", "02_gothic_black_messy_cross"]
refs = [os.path.join(ROOT, "refs", n + ".png") for n in REFS if os.path.exists(os.path.join(ROOT, "refs", n + ".png"))]
if not refs:   # a new hair: use whatever is in refs/ (sorted; name them 01_..., 02_... in the order to show)
    import glob
    refs = sorted(glob.glob(os.path.join(ROOT, "refs", "[0-9]*.png")))


def cell(p, s):
    im = Image.open(p).convert("RGBA"); bg = Image.new("RGBA", im.size, G + (255,)); bg.alpha_composite(im)
    return bg.convert("RGB").resize((s, s), Image.LANCZOS)


views = ["catalog", "front", "34", "side", "back"]; heads = ["catalog view", "front", "three-quarter", "side (profile)", "back"]
NREF = 5
W = LW + max(NREF, len(views)) * (C + PAD) + 280
H = 60 + (C + 50) * (1 + len(ROWS)) + 200
S = Image.new("RGB", (W, H), (236, 236, 238)); d = ImageDraw.Draw(S)
d.text((PAD, 14), TITLE, font=F, fill=INK)
y = 60
d.text((PAD, y + 10), "Best sellers\n(Roblox catalog,\nweek of 2026-10-23)\n\nfirst 4 = mullet /\nwolf-cut refs", font=F, fill=INK)
for k, p in enumerate(refs[:NREF]):
    S.paste(cell(p, C), (LW + k * (C + PAD), y))
    d.text((LW + k * (C + PAD) + 4, y + C + 4), os.path.basename(p)[3:-4].replace("_", " "), font=FS, fill=INK)
y += C + 50
for row in ROWS:
    d.text((PAD, y + 10), row["label"], font=F, fill=INK)
    rp = row.get("report")
    if rp:
        rp = os.path.join(ROOT, rp) if rp.endswith(".json") else os.path.join(ROOT, rp, "report.json")
    if rp and os.path.exists(rp):
        r = json.load(open(rp)); hs = r.get("hybrid_split")
        txt = f"{r['tris']} tris" + (f" = {hs['base_tris']} base\n+ {hs['card_tris']} cards" if hs else "") + f"\n{r['pieces']} pieces, {r['open_edges']} open edges"
        txt += f"\ntex {r['texture']['size']}px" + (" + alpha" if r['texture']['alpha'] else " opaque")
        txt += f"\nHair box slack {r['hair_box']['Normal']['worst_slack']}" + (f"\nlowest z {r['body']['lowest_z']}" if r.get("body") else "")
        d.text((PAD, y + 20 + 23 * (row["label"].count(chr(10)) + 1)), txt, font=FS, fill=INK)
    for k, v in enumerate(views):
        p = os.path.join(ROOT, row["dir"], f"{row['prefix']}_{v}.png")
        if os.path.exists(p): S.paste(cell(p, C), (LW + k * (C + PAD), y))
        d.text((LW + k * (C + PAD) + 4, y + C + 4), heads[k], font=FS, fill=INK)
    y += C + 50
d.text((PAD, y + 10), "Thumbnail size\n(150 px): refs,\nthen each row\nabove in order", font=F, fill=INK)
x = LW
for p in refs[:4]:
    S.paste(cell(p, 150), (x, y)); x += 150 + 6
x += 20
for row in ROWS:
    p = os.path.join(ROOT, row["dir"], f"{row['prefix']}_catalog.png")
    if os.path.exists(p):
        S.paste(cell(p, 150), (x, y)); d.text((x + 4, y + 152), row.get("short", row["prefix"].replace("_", " ") + (" (r3)" if "r3" in row["dir"] else "")), font=FS, fill=INK)
        x += 150 + 6
S = S.crop((0, 0, max(W, x + PAD), H))
out = os.path.join(ROOT, "technique_compare.png")
S.save(out); print(out, S.size)
