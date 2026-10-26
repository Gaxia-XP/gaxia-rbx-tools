"""internal contrast at thumbnail size: luminance (sRGB 0..1) of hair pixels in 150 px catalog images.
py -I lum.py img.png [img2.png ...]   -> p10 / p50 / p90 / p98, std, and fraction of 'highlight' pixels (> 0.25)
Hair pixels = alpha > 0.5 (transparent PNGs); refs from thumbnails.roblox.com are transparent too."""
import sys, numpy as np
from PIL import Image
for p in sys.argv[1:]:
    im = Image.open(p).convert("RGBA").resize((150, 150), Image.LANCZOS)
    a = np.asarray(im, float) / 255.0
    m = a[..., 3] > 0.5
    L = (0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2])[m]
    q = np.percentile(L, [10, 50, 90, 98])
    print(f"{p.split(chr(92))[-1].split('/')[-1]:42s} p10 {q[0]:.3f} p50 {q[1]:.3f} p90 {q[2]:.3f} p98 {q[3]:.3f} std {L.std():.3f} hi>0.25 {float((L > 0.25).mean()):.3f}")
