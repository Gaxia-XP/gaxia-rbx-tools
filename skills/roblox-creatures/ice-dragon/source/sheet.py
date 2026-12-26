"""sheet.py <out> <cols> <cell width> files... : contact sheet with file names."""
import os, sys; from PIL import Image, ImageDraw
out, cols, cw, *f = sys.argv[1:]; c, cw = int(cols), int(cw); I = []
for x in f: i = Image.open(x).convert("RGB"); i.thumbnail((cw, cw), 1); I.append(i)
h = max(i.height for i in I); s = Image.new("RGB", (cw * c, h * -(-len(I) // c)), "white"); d = ImageDraw.Draw(s)
for k, (i, x) in enumerate(zip(I, f)): s.paste(i, (k % c * cw, k // c * h)); d.text((k % c * cw + 6, k // c * h + 4), os.path.basename(x)[:-4], fill=(60, 70, 110))
s.save(out, quality=88)
