#!/usr/bin/env python3
"""vfxpreview.py - look at VFX textures and effects before (and after) they go into Roblox.

  python vfxpreview.py sheet PNG|DIR [...] --out sheet.png [--tint #FFC93C] [--light sky|dim|#hex]
      Contact sheet: each texture on dark, tinted on light, on a checker, and at 64/32/16 px. The light
      panel is our own Candy lobby sky plate (scripts/plates/plate_sky.png, HUD-free crop) unless
      --light names another plate or a flat #hex colour.
  python vfxpreview.py composite TEX.png --frames frames.json --frame NAME --out out.png
         [--at X,Y] [--size PX | --units N] [--tint #hex] [--opacity A] [--light-emission E]
         [--rotation DEG] [--cell I]
      One sprite placed on a real game frame at gameplay scale, plus a 3x zoom and a phone_small
      (640x360) copy. Prints the R15 contrast (median over the sprite's silhouette band on phone).
  python vfxpreview.py sim RECIPE.json|MOMENT.json --frames frames.json --out-dir DIR [--gif] [--mp4]
         [--textures DIR] [--scratch [--fps N] [--seed N] [--duration S] [--frame NAME]]
      2D simulation of a recipe, or of a moment (every recipe that plays together, each at its own
      frame anchor, on the moment's frame). Writes NAME_busy.png (the busiest frame: the most
      counted alpha), NAME_busy_phone.png and NAME_squint.png (R14 is judged on these),
      NAME_peak.png and NAME_peak_phone.png (the widest coverage), a timeline strip, optional
      GIF/MP4 and NAME_metrics.json, and prints the measured gates R7, R8, R10-R13, R15, R17-R21
      and R23. The settings are locked (seed 1, 30 fps, the full duration, the recipe's own
      frame): --fps, --seed, --duration and --frame are refused unless --scratch, and a scratch
      run is recorded in the metrics and fails `vfxcheck.py metrics` (M1). Exit 1 if a gate
      fails, 3 if none fails but R14 is not recorded yet (or the recipe is blocked: status "not
      reviewed"), 0 when everything passed.
  python vfxpreview.py sim RECIPE_V2.json --out-dir DIR [--frames frames.json [--frame NAME]] [--mp4]
         [--textures DIR] [--fps N] [--seed N] [--duration S]
      A gaxia.vfx.recipe/2 recipe (roblox-vfx-compose) runs in the 3D simulator, protex/sim.py:
      --frames is optional there (without it the recipe's own camera over the sky plate). No gates
      and no R14: it writes NAME_strip.png, NAME_peak.png, NAME_phone.png, NAME_metrics.json (and
      NAME.mp4) and exits 0 (2 on bad input). The old format still needs --frames.
  python vfxpreview.py sim3d RECIPE_V2.json [...] --out-dir DIR [every protex/sim.py option]
      The 3D simulator with all its options (camera views, --size-mult / --compare, --assume
      engine readings, --viewer/--dim, --backdrop, --scene, --times, ...): `sim3d -h` lists them.
  python vfxpreview.py r14 METRICS.json --answer yes|no [--note TEXT] [--frames frames.json]
      Records the squint test (R14) after you looked at NAME_squint.png. Refused (exit 1) when
      the inputs changed since the sim: the answer belongs to the images it was given on. A
      later sim keeps the answer only while every input is unchanged (source_sha: the recipe and
      moment files, their textures, the frame entries and images, seed, fps, duration, frame).
  python vfxpreview.py measure --before B.png --after A.png [--frames frames.json --frame NAME]
         [--keepout X,Y,W,H[,STROKE] ...] [--center X,Y --radius R] [--additive]
  python vfxpreview.py measure --video CAPTURE.mp4 [--class cinematic] [--fps 30]
      Restraint numbers from real captures: two stills (without / at the peak), or a video for the
      R13 flash count. --frames/--frame takes the frame's keep-outs (stroke rings and ink masks
      included) and scales them from the frame's pixels to the capture's.

frames.json maps a frame name to {"image", "crop"?, "anchor", "px_per_stud"? | "H"?, "units",
"scene" ("bright" = pastel world behind the effect, so R15 applies; "dark"), "ground_squash"?,
"host"?: {"size": [x, y, z], "offset"?: [x, y, z]} (studs), "hero_r"? (px), "front"?: [region],
"occluders"?: [region], "above"?: [region], "on_screen": [effect names already running there],
"keepout": {name: [x, y, w, h] | [x, y, w, h, stroke_px] (a UI stroke ring) | {"rect": [x, y, w,
h], "mask": "ink"} (only the ink-outlined glyphs or shapes inside the rect: text an effect may pass
behind)}}; a region is {"rect": [x, y, w, h], "mask": "rect"|"round"|"ink", "radius"?} or
{"mask": "poly", "points": [[x, y], ...]}; paths are relative to the JSON file. `front` = world
objects in front of world effects (the avatar); `occluders` = objects standing at the anchor (the
altar dice) that hide the far half of a ground-plane particle (the part of the ellipse above its
centre on screen); `above` = UI that Roblox draws over the effects layer (cards, icons, text):
all three are pasted back over the simulated effects. The simulation approximates Roblox: an
orthographic camera pitched so a ground disc is squashed by ground_squash, Drag as a speed
half-life rate, LightEmission as a linear mix of normal and additive blending clipped at white,
GUI layers blended in sRGB values, UI shapes kept in the screen plane, Trails and PointLights not
drawn, particles inside or behind the host box hidden. A VelocityPerpendicular particle lies flat
on the ground (the frame's ground_squash; there is no tilt key). The scripted keys the sim
honours are the wiring table of references/recipes.md: SpawnAngles (+ AngleJitter) and SpawnAt
(+ SpawnJitter) fixed spawn slots, EmitAt, EmitDuration, LaunchAngle/LaunchMirror, Clip
[x, y, w, h, radius?] (a ClipsDescendants container), FadeY (a CanvasGroup with a vertical
UIGradient), image Start/Lifetime/Move, and a flash with a `texture` drawn at its Size (a local
burst) instead of a full-screen wash. Judge clutter, timing and placement with it; judge final
colour and brightness only from Studio captures.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
import zlib
from collections import deque
from pathlib import Path

sys.dont_write_bytecode = True       # the skill folder syncs over Google Drive: no __pycache__

import numpy as np  # noqa: E402
from PIL import Image, ImageDraw, ImageFilter, ImageFont  # noqa: E402
from scipy import ndimage  # noqa: E402

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
import gates as G  # noqa: E402
from gates import result as R  # noqa: E402
import vfxcheck  # noqa: E402

BACKDROP = (0x16, 0x12, 0x3A)
FFMPEG = shutil.which("ffmpeg") or r"C:\ffmpeg\bin\ffmpeg.exe"
PHONE = G.PHONE


class InputError(ValueError):
    """A usage or input problem (missing frame, bad file): the CLI prints it and exits 2."""


PROTEX_SIM = HERE / "protex" / "sim.py"
V2_SCHEMA = "gaxia.vfx.recipe/2"


def is_v2_recipe(path):
    """True when the JSON file is a schema-v2 recipe (roblox-vfx-compose): the 3D simulator reads it."""
    try:
        doc = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    return isinstance(doc, dict) and doc.get("schema") == V2_SCHEMA


def protex_sim():
    """protex/sim.py, imported by path (the protex package may have no __init__.py)."""
    import importlib.util
    mod = sys.modules.get("protex_sim")
    if mod is None:
        if not PROTEX_SIM.exists():
            raise InputError(f"the 3D simulator is missing: {PROTEX_SIM}")
        spec = importlib.util.spec_from_file_location("protex_sim", PROTEX_SIM)
        mod = importlib.util.module_from_spec(spec)
        sys.modules["protex_sim"] = mod
        spec.loader.exec_module(mod)
    return mod


def sim_v2(a):
    """vfxpreview sim on a v2 recipe: forwards the shared options to protex/sim.py."""
    argv = [a.recipe, "--out-dir", a.out_dir]
    if a.frames:
        argv += ["--frames", a.frames]
    if a.frame:
        argv += ["--frame", a.frame]
    if a.textures:
        argv += ["--textures", a.textures]
    if a.duration:
        argv += ["--duration", str(a.duration)]
    if a.mp4:
        argv.append("--mp4")
    argv += ["--fps", str(a.fps), "--seed", str(a.seed)]
    if a.gif:
        print("sim: --gif is not made for a v2 recipe (use --mp4)", file=sys.stderr)
    return protex_sim().main(argv)


def font(size=14):
    for name in ("arial.ttf", "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def hex_rgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255.0


def srgb_to_lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def rel_lum(rgb):
    lin = srgb_to_lin(np.asarray(rgb, np.float32))
    return lin[..., 0] * 0.2126 + lin[..., 1] * 0.7152 + lin[..., 2] * 0.0722


def contrast(l1, l2):
    hi, lo = max(l1, l2), min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)


def load_rgba(path):
    return np.asarray(Image.open(path).convert("RGBA"), np.float32) / 255.0


def to_img(rgb):
    return Image.fromarray(np.clip(np.round(rgb * 255), 0, 255).astype(np.uint8), "RGB")


def checker(w, h, s=12):
    yy, xx = np.indices((h, w))
    c = ((xx // s + yy // s) % 2).astype(np.float32)
    v = 0.78 + 0.14 * c
    return np.dstack([v, v, v])


def round_mask(w, h, r):
    """Alpha of a w x h rectangle with corner radius r (anti-aliased)."""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32) + 0.5
    dx = np.maximum(np.maximum(r - xx, xx - (w - r)), 0.0)
    dy = np.maximum(np.maximum(r - yy, yy - (h - r)), 0.0)
    return np.clip(r - np.sqrt(dx * dx + dy * dy) + 0.5, 0.0, 1.0) if r > 0 else np.ones((h, w), np.float32)


def over(dst, rgba, x0, y0, tint=None, opacity=1.0, e=0.0, clip=None, hide=None):
    """Composites straight-alpha rgba (float) onto dst (float RGB) at (x0, y0), optionally clipped
    to [x, y, w, h] or a rounded [x, y, w, h, radius], and hidden where `hide` (H x W alpha of
    objects in front) is 1. Returns the alpha drawn and its placement."""
    h, w = rgba.shape[:2]
    H, W = dst.shape[:2]
    xa, ya, xb, yb = max(0, x0), max(0, y0), min(W, x0 + w), min(H, y0 + h)
    if clip:
        cx, cy, cw, ch = clip[:4]
        xa, ya, xb, yb = max(xa, cx), max(ya, cy), min(xb, cx + cw), min(yb, cy + ch)
    if xa >= xb or ya >= yb:
        return None
    src = rgba[ya - y0:yb - y0, xa - x0:xb - x0]
    rgb = src[..., :3] * (tint if tint is not None else 1.0)
    a = src[..., 3] * opacity
    if clip and len(clip) > 4 and clip[4] > 0:
        a = a * round_mask(clip[2], clip[3], clip[4])[ya - clip[1]:yb - clip[1], xa - clip[0]:xb - clip[0]]
    if hide is not None:
        a = a * (1.0 - hide[ya:yb, xa:xb])
    a3 = a[..., None]
    d = dst[ya:yb, xa:xb]
    dst[ya:yb, xa:xb] = np.minimum(d * (1.0 - a3 * (1.0 - e)) + rgb * a3, 1.0)   # the display clips
    return a, (xa, ya, xb, yb)


def phone_arr(rgb):
    """phone_small copy (640x360) of a float RGB frame, as float RGB."""
    return np.asarray(to_img(rgb).resize(PHONE, Image.LANCZOS), np.float32) / 255.0


def phone_alpha(alpha):
    im = Image.fromarray(np.clip(alpha * 255, 0, 255).astype(np.uint8), "L").resize(PHONE, Image.BILINEAR)
    return np.asarray(im, np.float32) / 255.0


def band_contrast(before, after, alpha, above=None):
    """R15: on the phone_small copies, the median contrast between each pixel of the hero's
    silhouette band (hero alpha >= 0.5 within CONTRAST_BAND_PX of its edge) and the same pixel
    without the effect. Edges cut by UI drawn over the effect (`above`, the frame's cards and
    icons) are not the silhouette and are left out. Returns (median, band pixel count) or (None, 0)."""
    m = phone_alpha(alpha) >= 0.5
    if m.sum() < 4:
        return None, 0
    band = m & ~ndimage.binary_erosion(m, iterations=G.CONTRAST_BAND_PX)
    if above is not None and above.any():
        band &= ~ndimage.binary_dilation(phone_alpha(above) >= 0.5, iterations=G.CONTRAST_BAND_PX + 1)
    lb = rel_lum(phone_arr(before)[band])
    la = rel_lum(phone_arr(after)[band])
    c = (np.maximum(la, lb) + 0.05) / (np.minimum(la, lb) + 0.05)
    return float(np.median(c)), int(band.sum())


# ------------------------------------------------------------------------------------------
# sheet
# ------------------------------------------------------------------------------------------
def light_panel(light, side):
    """The light-panel backdrop: a flat colour for a #hex, else a HUD-free crop of scripts/plates/plate_<name>.png."""
    if str(light).startswith("#"):
        return np.ones((side, side, 3), np.float32) * hex_rgb(light)
    if not (HERE / "plates" / f"plate_{light}.png").is_file():
        raise InputError(f"no plate {light!r} in {HERE / 'plates'} (use sky, dim or a #hex colour)")
    from protex import core as px
    return px.plate_crop(light, side).astype(np.float32)


def sheet(paths, out, tint="#FFC93C", light="sky", tile=200):
    files = []
    for f, man in vfxcheck.iter_pngs(paths):
        files.append((Path(f), vfxcheck.load_manifest(man)))
    if not files:
        raise InputError("no PNGs found")
    f14, f12 = font(15), font(12)
    label_h = 22
    cols = ["dark, as is", f"{light}, tint {tint} (tint textures)", "alpha (checker)", "64 / 32 / 16 px"]
    W = 4 * tile + 5 * 8
    rows = []
    t_rgb, bd = hex_rgb(tint), np.array(BACKDROP, np.float32) / 255
    l_bg = light_panel(light, tile)
    for f, man in files:
        chk = vfxcheck.check_file(f, manifest=man)
        tex = load_rgba(f)
        meta = chk["meta"]
        g = G.FLIPBOOK_GRIDS.get(meta["layout"], 1)
        img = Image.fromarray((tex * 255).astype(np.uint8), "RGBA")
        th = img.copy()
        th.thumbnail((tile - 8, tile - 8), Image.LANCZOS)
        ta = np.asarray(th, np.float32) / 255.0
        panels = []
        tt = t_rgb if meta["tint"] else None          # colour textures keep Color white
        for bg, tn in ((np.ones((tile, tile, 3), np.float32) * bd, None),
                       (l_bg.copy(), tt),
                       (checker(tile, tile), None)):
            over(bg, ta, (tile - ta.shape[1]) // 2, (tile - ta.shape[0]) // 2, tint=tn)
            panels.append(bg)
        small = np.ones((tile, tile, 3), np.float32) * bd
        small[tile // 2:] = l_bg[tile // 2:]
        cell = img.crop((0, 0, img.width // g, img.height // g)) if g > 1 else img
        x = 6
        for s in (64, 32, 16):
            sm = np.asarray(cell.resize((s, s), Image.LANCZOS), np.float32) / 255.0
            over(small, sm, x, (tile // 2 - s) // 2)
            over(small, sm, x, tile // 2 + (tile // 2 - s) // 2, tint=tt)
            x += s + 12
        panels.append(small)
        row = Image.new("RGB", (W, tile + label_h + 6), (34, 32, 44))
        for i, p in enumerate(panels):
            row.paste(to_img(p), (8 + i * (tile + 8), label_h))
        d = ImageDraw.Draw(row)
        status = "PASS" if not chk["fail"] else "FAIL " + ",".join(chk["fail"])
        d.text((8, 3), f"{f.name}  {img.width}x{img.height}  {meta['kind']} {meta['layout']} "
                       f"{meta['mode']}  tint={meta['tint']}  vfxcheck {status}", fill=(235, 232, 255), font=f14)
        rows.append(row)
    head = Image.new("RGB", (W, 20), (34, 32, 44))
    d = ImageDraw.Draw(head)
    for i, c in enumerate(cols):
        d.text((8 + i * (tile + 8), 3), c, fill=(170, 165, 200), font=f12)
    total = Image.new("RGB", (W, 20 + sum(r.height for r in rows)), (34, 32, 44))
    total.paste(head, (0, 0))
    y = 20
    for r in rows:
        total.paste(r, (0, y))
        y += r.height
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    total.save(out)
    return out


# ------------------------------------------------------------------------------------------
# frames
# ------------------------------------------------------------------------------------------
def load_frames(path):
    if not Path(path).is_file():
        raise InputError(f"frames file not found: {path}")
    return vfxcheck.find_frames(None, path)


_IMG = {}


def frame_image(fr):
    p = str((Path(fr["_base"]) / fr["image"]).resolve())
    key = (p, tuple(fr.get("crop") or ()))
    if key not in _IMG:
        im = Image.open(p).convert("RGB")
        if fr.get("crop"):
            im = im.crop(tuple(fr["crop"]))
        _IMG[key] = np.asarray(im, np.float32) / 255.0
    return _IMG[key]


def unit_px(fr, units):
    return vfxcheck.frame_ppu(fr, units)


def region_mask(entries, base):
    """Alpha (H x W) of frame regions: {"rect", "mask": "rect"|"round"|"ink", "radius"?} or
    {"mask": "poly", "points": [[x, y], ...]}. An ink mask keeps the ink-outlined shapes inside the
    rect (outline plus what it encloses)."""
    H, W = base.shape[:2]
    mask = np.zeros((H, W), np.float32)
    for e in entries or []:
        kind = e.get("mask", "rect")
        if kind == "poly":
            im = Image.new("L", (W * 2, H * 2), 0)
            ImageDraw.Draw(im).polygon([(x * 2, y * 2) for x, y in e["points"]], fill=255)
            a = np.asarray(im.resize((W, H), Image.LANCZOS), np.float32) / 255.0
            mask = np.maximum(mask, a)
            continue
        x, y, w, h = e["rect"]
        xa, ya, xb, yb = max(0, x), max(0, y), min(W, x + w), min(H, y + h)
        if kind == "ink":
            ink = rel_lum(base[ya:yb, xa:xb]) <= G.INK_LUM
            a = ndimage.binary_dilation(ndimage.binary_fill_holes(ink), iterations=1).astype(np.float32)
        elif kind == "round":
            a = round_mask(w, h, float(e.get("radius", 0)))[ya - y:yb - y, xa - x:xb - x]
        else:
            a = np.ones((yb - ya, xb - xa), np.float32)
        mask[ya:yb, xa:xb] = np.maximum(mask[ya:yb, xa:xb], a)
    return mask


def keepout_masks(fr, shape, base=None):
    """{name: (slice_y, slice_x, bool mask)}; a 5-number entry is an outline ring of that width;
    {"rect", "mask": "ink"} keeps out only the ink-outlined glyphs inside the rect."""
    H, W = shape[:2]
    out = {}
    for name, k in (fr.get("keepout") or {}).items():
        if isinstance(k, dict):
            x, y, w, h = k["rect"]
            xa, ya, xb, yb = max(0, x), max(0, y), min(W, x + w), min(H, y + h)
            if xa >= xb or ya >= yb:
                continue
            if k.get("mask") == "ink":
                if base is None:
                    raise InputError(f"keep-out {name}: an ink keep-out needs the frame image")
                m = region_mask([{"rect": k["rect"], "mask": "ink"}], base)[ya:yb, xa:xb] >= 0.5
            else:
                m = np.ones((yb - ya, xb - xa), bool)
            out[name] = (slice(ya, yb), slice(xa, xb), m)
            continue
        x, y, w, h = k[:4]
        xa, ya, xb, yb = max(0, x), max(0, y), min(W, x + w), min(H, y + h)
        if xa >= xb or ya >= yb:
            continue
        m = np.ones((yb - ya, xb - xa), bool)
        if len(k) > 4:
            s = int(k[4])
            inner = np.zeros((h, w), bool)
            inner[s:h - s, s:w - s] = True
            m = ~inner[ya - y:yb - y, xa - x:xb - x]
        out[name] = (slice(ya, yb), slice(xa, xb), m)
    return out


# ------------------------------------------------------------------------------------------
# composite
# ------------------------------------------------------------------------------------------
def composite(tex_path, frames, frame, out, at=None, size=None, units=None, tint=None,
              opacity=1.0, e=0.0, rotation=0.0, cell=0):
    fr = frames[frame]
    base = frame_image(fr)
    img = Image.open(tex_path).convert("RGBA")
    meta = vfxcheck.resolve_meta(tex_path, Image.open(tex_path))
    g = G.FLIPBOOK_GRIDS.get(meta["layout"], 1)
    if g > 1:
        cw = img.width // g
        r, q = divmod(cell, g)
        img = img.crop((q * cw, r * cw, (q + 1) * cw, (r + 1) * cw))
    if size is None:
        size = (units or 1.0) * unit_px(fr, fr.get("units", "studs"))
    size = max(2, int(round(size)))
    sp = img.resize((size, size), Image.LANCZOS)
    if rotation:
        sp = sp.rotate(-rotation, resample=Image.BICUBIC, expand=True)
    arr = np.asarray(sp, np.float32) / 255.0
    x, y = at or fr["anchor"]
    x0, y0 = int(x - arr.shape[1] / 2), int(y - arr.shape[0] / 2)
    after = base.copy()
    drawn = over(after, arr, x0, y0, tint=hex_rgb(tint) if tint else None, opacity=opacity, e=e)
    alpha = np.zeros(base.shape[:2], np.float32)
    if drawn:
        a, (xa, ya, xb, yb) = drawn
        alpha[ya:yb, xa:xb] = a
    ratio, npx = band_contrast(base, after, alpha)
    bg = float(rel_lum(base[alpha >= 0.5]).mean()) if (alpha >= 0.5).any() else None
    zw = max(60, int(size * 1.6))
    zx0, zy0 = max(0, int(x - zw / 2)), max(0, int(y - zw / 2))
    crop = to_img(after).crop((zx0, zy0, zx0 + zw, zy0 + zw)).resize((zw * 3, zw * 3), Image.LANCZOS)
    full = to_img(after)
    ph = to_img(after).resize(PHONE, Image.LANCZOS)
    W = full.width + max(crop.width, ph.width) + 16
    H = max(full.height, crop.height + ph.height + 24)
    canvas = Image.new("RGB", (W, H), (34, 32, 44))
    canvas.paste(full, (0, 0))
    canvas.paste(crop, (full.width + 8, 0))
    canvas.paste(ph, (full.width + 8, crop.height + 16))
    d = ImageDraw.Draw(canvas)
    d.text((full.width + 12, crop.height + 2), "phone_small 640x360", fill=(220, 215, 250), font=font(12))
    canvas.save(out)
    return {"out": str(out), "size_px": size, "contrast_band_median": ratio, "band_px": npx, "bg_lum": bg,
            "gate_R15": None if ratio is None else ratio >= G.CONTRAST_MIN,
            "additive_ok": None if bg is None else (e < G.ADDITIVE_E or bg <= G.DARK_BG_LUM_MAX)}


# ------------------------------------------------------------------------------------------
# sim: particles
# ------------------------------------------------------------------------------------------
def seq_eval(seq, default, t, r=0.0):
    pts = vfxcheck.seq_points(seq, default)
    ts = [p[0] for p in pts]
    vs = [p[1] + r * p[2] for p in pts]
    return float(np.interp(t, ts, vs))


def col_eval(col, t):
    if col is None:
        return np.ones(3, np.float32)
    if isinstance(col, str):
        return hex_rgb(col)
    ts = [k[0] for k in col]
    cs = np.stack([hex_rgb(k[1]) for k in col])
    return np.array([np.interp(t, ts, cs[:, i]) for i in range(3)], np.float32)


def rng_pick(rng, v, default):
    if v is None:
        return default
    if isinstance(v, (int, float)):
        return float(v)
    return float(rng.uniform(v[0], v[1]))


AXES = {"Top": (0, 1, 0), "Bottom": (0, -1, 0), "Left": (-1, 0, 0), "Right": (1, 0, 0),
        "Front": (0, 0, 1), "Back": (0, 0, -1)}


def rot_x(v, a):
    c, s = math.cos(a), math.sin(a)
    return np.array([v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c])


def rot_z(v, a):
    c, s = math.cos(a), math.sin(a)
    return np.array([v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]])


def basis(axis):
    a = np.array(axis, float)
    u = np.array([1.0, 0.0, 0.0]) if abs(a[0]) < 0.9 else np.array([0.0, 0.0, 1.0])
    u = u - a * float(u @ a)
    u /= np.linalg.norm(u)
    return u, a, np.cross(a, u)


def vec3(v):
    v = list(v or [0, 0, 0])
    return np.array((v + [0, 0, 0])[:3], float)


class Sprites:
    """Texture cache: cells of a texture, resized/rotated copies cached by bucket."""

    def __init__(self):
        self.tex = {}
        self.cache = {}

    def frames(self, path):
        if path not in self.tex:
            im = Image.open(path).convert("RGBA")
            meta = vfxcheck.resolve_meta(path, Image.open(path))
            g = G.FLIPBOOK_GRIDS.get(meta["layout"], 1)
            cw, chh = im.width // g, im.height // g
            self.tex[path] = [im.crop((q * cw, r * chh, (q + 1) * cw, (r + 1) * chh))
                              for r in range(g) for q in range(g)]
        return self.tex[path]

    def get(self, path, idx, w, h, rot):
        w, h = max(1, int(round(w))), max(1, int(round(h)))
        rb = int(round(rot / 4.0)) * 4 % 360
        key = (path, idx, w, h, rb)
        if key not in self.cache:
            im = self.frames(path)[idx].resize((w, h), Image.LANCZOS if max(w, h) < 64 else Image.BILINEAR)
            if rb:
                im = im.rotate(-rb, resample=Image.BICUBIC, expand=True)
            self.cache[key] = np.asarray(im, np.float32) / 255.0
            if len(self.cache) > 6000:
                self.cache.clear()
        return self.cache[key]


def spawn(rng, L, flat=False, k=None):
    """New particle (studs or H, x right, y up, z toward the camera). flat=True (UI recipes) keeps
    Sphere and Disc shapes in the screen plane. ShapePartial: Sphere = the share of the full sphere
    angle around EmissionDirection; Disc = the inner radius share (Roblox default 1 = the rim). A
    Disc lies across EmissionDirection (Top: flat on the ground; Front: facing the camera, the
    emitter part turned toward the local camera before Emit). SpawnAngles: particle k sits at
    angle SpawnAngles[k % n] (degrees, 0 = right, 90 = up) +- AngleJitter on a Disc rim or a UI
    Sphere, the way scripted Emit(1) calls from attachments on the rim place them. SpawnAt:
    particle k starts at SpawnAt[k % n] ([x, y] or [x, y, z] in recipe units from Offset) +-
    SpawnJitter on each axis given (a UI controller's fixed slots, or attachments in the world).
    LaunchAngles (UI): particle k launches at LaunchAngles[k % n] (degrees from +x, 90 = up) +-
    AngleJitter instead of a random LaunchAngle, mirrored by LaunchMirror like it: a fan whose
    neighbours never cross."""
    shape = L.get("Shape", "Point")
    fixed = None
    if L.get("SpawnAngles") and k is not None:
        angs = L["SpawnAngles"]
        jit = float(L.get("AngleJitter", 0.0))
        fixed = math.radians(float(angs[k % len(angs)]) + rng.uniform(-jit, jit))
    ss = L.get("ShapeSize", [0, 0, 0])
    if isinstance(ss, (int, float)):
        ss = [ss, ss, ss]
    partial = float(L.get("ShapePartial", 1.0))
    surface = L.get("ShapeStyle") == "Surface"
    u, ax, w = basis(AXES.get(L.get("EmissionDirection", "Top"), (0, 1, 0)))
    if shape == "Sphere":
        ct = rng.uniform(math.cos(math.pi * partial), 1.0)
        st = math.sqrt(max(0.0, 1.0 - ct * ct))
        ph = rng.uniform(0, 2 * math.pi)
        d = u * st * math.cos(ph) + ax * ct + w * st * math.sin(ph)
        if fixed is not None and flat:
            d = np.array([math.cos(fixed), math.sin(fixed), 0.0])
        elif flat:
            d[2] = 0.0
            d /= np.linalg.norm(d) + 1e-9
        p = d * ss[0] / 2 * (1.0 if surface else rng.random() ** (1 / 3))
    elif shape == "Box":
        p = (rng.random(3) - 0.5) * np.array(ss, float)
    elif shape == "Disc":                     # the disc lies across EmissionDirection
        a = rng.uniform(0, 2 * math.pi) if fixed is None else fixed
        kr = math.sqrt(rng.uniform(min(partial, 1.0) ** 2, 1.0))
        if flat:
            p = np.array([ss[0] / 2 * kr * math.cos(a), ss[1] / 2 * kr * math.sin(a), 0.0])
        else:                                 # an ellipse when the part is not square
            sv = np.array(ss, float)
            ru, rw = float(np.abs(u) @ sv) / 2, float(np.abs(w) @ sv) / 2
            p = u * ru * kr * math.cos(a) + w * rw * kr * math.sin(a)
    else:
        p = np.zeros(3)
    if L.get("SpawnAt") and k is not None:
        slot = list(L["SpawnAt"][k % len(L["SpawnAt"])])
        jit = float(L.get("SpawnJitter", 0.0))
        p = vec3([float(v) + rng.uniform(-jit, jit) for v in slot])
    off = vec3(L.get("Offset"))
    spd = rng_pick(rng, L.get("Speed"), 5.0)
    if L.get("LaunchAngles") and k is not None:   # scripted UI sprites: one launch angle per spawn slot
        angs = L["LaunchAngles"]
        jit = float(L.get("AngleJitter", 0.0))
        ang = math.radians(float(angs[k % len(angs)]) + rng.uniform(-jit, jit))
    if L.get("LaunchAngle") is not None or (L.get("LaunchAngles") and k is not None):
        if not (L.get("LaunchAngles") and k is not None):  # degrees from +x, 90 = up
            ang = math.radians(rng_pick(rng, L["LaunchAngle"], 90.0))
        side = 1.0
        if L.get("LaunchMirror"):             # mirrored to the side the sprite spawned on
            side = -1.0 if (p[0] < 0 or (p[0] == 0 and rng.random() < 0.5)) else 1.0
        v = np.array([math.cos(ang) * side, math.sin(ang), 0.0])
    elif L.get("ShapeInOut") == "Outward" and shape != "Point" and np.linalg.norm(p) > 1e-9:
        v = p / np.linalg.norm(p)
    else:
        sp = L.get("SpreadAngle", [0, 0])
        v = ax.copy()
        v = rot_z(v, math.radians(rng.uniform(-sp[0], sp[0])))
        v = rot_x(v, math.radians(rng.uniform(-sp[1], sp[1])))
    return {"p": p + off, "v": v * spd, "age": 0.0, "life": rng_pick(rng, L.get("Lifetime"), 1.0),
            "rs": rng.uniform(-1, 1), "rt": rng.uniform(-1, 1),
            "rot": rng_pick(rng, L.get("Rotation"), 0.0), "rsp": rng_pick(rng, L.get("RotSpeed"), 0.0),
            "fps": rng_pick(rng, L.get("FlipbookFramerate"), 0.0 if flat else 1.0), "f0": rng.random(),
            "peaked": False, "left": False}


def flip_frames(L, part, n):
    """(index a, index b, blend) of the flipbook frame to show."""
    if n <= 1:
        return 0, 0, 0.0
    mode = L.get("FlipbookMode", "Loop")
    blend = L.get("FlipbookBlendFrames", True)
    start = part["f0"] * n if L.get("FlipbookStartRandom") else 0.0
    if mode == "OneShot":            # blended: the last frame is reached at the end of the life;
        u = min(part["age"] / part["life"], 0.9999)   # unblended: each frame shows for 1/n of it
        pos = u * (n - 1) if blend else u * n
    elif mode in ("Loop", "Random"):
        pos = (start + part["age"] * part["fps"]) % n
    elif mode == "PingPong":
        span = 2 * (n - 1)
        q = (start + part["age"] * part["fps"]) % span
        pos = q if q <= n - 1 else span - q
    else:
        pos = start
    if mode == "Random":
        k = int(start + part["age"] * part["fps"])
        a = int(np.random.default_rng(k * 7919 + int(part["f0"] * 1e6)).integers(n))
        return a, a, 0.0
    if part["fps"] == 0 and mode != "OneShot":
        a = int(start) % n
        return a, a, 0.0
    a = int(math.floor(pos)) % n
    b = (a + 1) % n if mode == "Loop" else min(a + 1, n - 1)
    return a, b, (pos - math.floor(pos)) if blend else 0.0


# ------------------------------------------------------------------------------------------
# sim: recipes and moments
# ------------------------------------------------------------------------------------------
def build_parts(path, frames, frame=None):
    """(kind, class, base frame, parts). A recipe is a moment of one part."""
    path = Path(path).resolve()
    data = json.loads(path.read_text(encoding="utf-8"))
    if "parts" in data:
        m, raw = vfxcheck.load_moment(path)
        fname = frame or m.get("frame")
        parts = [{"rc": p["rc"], "rpath": p["path"], "fname": p["frame"], "at": p["at"],
                  "demote": p["demote"], "tag": p["path"].stem} for p in raw]
        cls, kind, existing = m.get("class"), "moment", m.get("existing", [])
    else:
        fname = frame or data.get("frame")
        parts = [{"rc": data, "rpath": path, "fname": fname, "at": 0.0, "demote": {},
                  "tag": data.get("name", path.stem)}]
        cls, kind, existing = data.get("class"), "recipe", []
    if fname not in frames:
        raise InputError(f"frame {fname!r} not in the frames file")
    base_fr = dict(frames[fname], _name=fname)
    shape = frame_image(base_fr).shape
    for p in parts:
        if kind == "recipe":
            p["fname"] = fname
        if p["fname"] not in frames:
            raise InputError(f"{p['rpath'].name}: frame {p['fname']!r} not in the frames file")
        p["fr"] = frames[p["fname"]]
        if frame_image(p["fr"]).shape != shape:
            raise InputError(f"{p['rpath'].name}: frame {p['fname']} differs in size from {fname}")
    return kind, cls, base_fr, parts, existing


def texture_path(L, rpath, textures=None):
    if not L.get("texture"):
        return None
    return (Path(textures) if textures else Path(rpath).parent).joinpath(L["texture"]).resolve()


def source_sha(path, parts, base_fr, seed, fps, duration, frame, textures=None, scratch=False):
    """Everything the sim's images depend on: the recipe/moment file and every part file, the
    bytes of every texture they use, the frame entries (with crop and regions) and their image
    bytes, and the seed, fps, duration and --frame values. A recorded R14 answer is kept only
    while this is unchanged."""
    h = hashlib.sha1(Path(path).read_bytes())
    frs = {base_fr.get("_name"): base_fr}
    for p in parts:
        h.update(Path(p["rpath"]).read_bytes())
        for L in p["rc"].get("layers", []):
            tp = texture_path(L, p["rpath"], textures)
            if tp is not None:
                h.update(tp.name.encode())
                h.update(tp.read_bytes() if tp.exists() else b"missing")
        frs[p["fname"]] = p["fr"]
    for name in sorted(frs, key=str):
        fr = frs[name]
        h.update(json.dumps({k: v for k, v in fr.items() if not k.startswith("_")}, sort_keys=True).encode())
        h.update((Path(fr["_base"]) / fr["image"]).resolve().read_bytes())
    h.update(json.dumps([seed, fps, duration, frame] + (["scratch"] if scratch else [])).encode())
    return h.hexdigest()


def current_sha(metrics_path, src, frames_arg=None):
    """source_sha of the inputs a metrics file was made from, as they are now (for `r14` and
    `vfxcheck metrics`). `src` is the metrics' "source" record."""
    if not src.get("input"):
        raise InputError("the metrics file has no `source` record: re-run the sim")
    base = Path(metrics_path).resolve().parent
    path = (base / src["input"]).resolve()
    frames_path = Path(frames_arg) if frames_arg else (base / src["frames"]).resolve()
    frames = load_frames(frames_path)
    textures = str((base / src["textures"]).resolve()) if src.get("textures") else None
    _, _, base_fr, parts, _ = build_parts(path, frames, src.get("frame"))
    return source_sha(path, parts, base_fr, src.get("seed"), src.get("fps"), src.get("duration"),
                      src.get("frame"), textures, bool(src.get("scratch")))


def make_states(parts, seed, skip=(), textures=None, base=None):
    states = []
    for pt in parts:
        rc, fr = pt["rc"], pt["fr"]
        flat = rc.get("scene") == "ui"
        hide = region_mask(fr.get("front"), base) if (not flat and fr.get("front") and base is not None) else None
        occ = region_mask(fr.get("occluders"), base) if (not flat and fr.get("occluders") and base is not None) else None
        units = rc.get("units", "studs")
        ppu = unit_px(fr, units)
        sinp = 0.0 if flat else float(fr.get("ground_squash", 0.0))
        host = None
        if not flat and fr.get("host"):
            host = (np.array(fr["host"]["size"], float) / 2.0, vec3(fr["host"].get("offset")))
        for L0 in rc.get("layers", []):
            L = dict(L0)
            if "PlaneRatio" in L:
                raise InputError(f"{pt['rpath'].name}: {L.get('name')}: PlaneRatio is not a Roblox property; a "
                                 "VelocityPerpendicular particle lies flat on the ground (the frame's ground_squash)")
            new = pt["demote"].get(L.get("name")) or pt["demote"].get(vfxcheck.group_of(L))
            if new:
                L["rank"] = new
            elem = f"{pt['tag']}:{vfxcheck.group_of(L)}"
            if elem in skip:
                continue
            kind = L.get("type", "particles")
            tp = texture_path(L, pt["rpath"], textures)
            tex = str(tp) if tp is not None else None
            size_pts = vfxcheck.seq_points(L.get("Size"), 1.0)
            states.append({
                "L": L, "kind": kind, "tex": tex, "elem": elem, "part": pt["tag"], "scene": fr.get("scene"),
                "ppu": ppu, "anchor": fr["anchor"], "flat": flat, "sinp": sinp, "hide": hide, "occ": occ,
                "cosp": math.sqrt(1.0 - sinp * sinp), "host": host, "at": pt["at"],
                "rng": np.random.default_rng([seed, zlib.crc32(f"{pt['tag']}:{L.get('name')}".encode())]),
                "ps": [], "emitted": 0.0, "burst": False,
                "counted": L.get("rank") != "stage",
                "u_peak": vfxcheck.peak_time(size_pts, max),
                "confetti": L.get("role") == "confetti",
                "element": kind not in ("flash", "dim", "light", "existing") and L.get("rank") != "stage",
                "hidden": 0, "checked": 0, "spawned": 0, "left": 0, "clipped": 0, "cut": 0,
                "wash": kind == "dim" or (kind == "flash" and not L.get("texture"))})
    # world effects first (UI draws over the world), backdrops first within each
    return sorted(states, key=lambda s: (s["flat"], not s["L"].get("behind_hero")))


def screen_xy(s, p):
    ax, ay = s["anchor"]
    up = p[1] * s["cosp"] - p[2] * s["sinp"]         # a camera pitched down by asin(ground_squash)
    return ax + p[0] * s["ppu"], ay - up * s["ppu"]


def is_hidden(s, p):
    """Inside the host box, or behind its centre plane within its screen silhouette."""
    if s["host"] is None:
        return False
    half, off = s["host"]
    d = p - off
    if np.all(np.abs(d) < half):
        return True
    sil_y = half[1] * s["cosp"] + half[2] * s["sinp"]
    up = d[1] * s["cosp"] - d[2] * s["sinp"]
    depth = d[2] * s["cosp"] + d[1] * s["sinp"]
    return abs(d[0]) < half[0] and abs(up) < sil_y and depth < 0


def union_into(u, a, box):
    xa, ya, xb, yb = box
    u[ya:yb, xa:xb] = 1 - (1 - u[ya:yb, xa:xb]) * (1 - a)


def ring_samples(center, radius, shape):
    """Pixel coordinates of 720 points on a circle (clipped to the image)."""
    cx, cy = center
    ang = np.linspace(0, 2 * np.pi, 720, endpoint=False)
    xs = np.clip((cx + radius * np.cos(ang)).astype(int), 0, shape[1] - 1)
    ys = np.clip((cy + radius * np.sin(ang)).astype(int), 0, shape[0] - 1)
    return xs, ys


def swing_of(lum):
    """Max - min of a circular luminance profile after a 7-sample (3.5 deg) box blur."""
    lum = np.convolve(np.r_[lum[-3:], lum, lum[:3]], np.ones(7) / 7, mode="valid")
    return float(lum.max() - lum.min())


def pattern_contrast(img, center, radius, base=None):
    """Relative-luminance swing around a circle: the XAG 118 spatial-pattern check. With `base`
    (a capture with everything but the rays) only the change the rays make is measured."""
    xs, ys = ring_samples(center, radius, img.shape)
    lum = rel_lum(img[ys, xs])
    if base is not None:
        lum = lum - rel_lum(base[ys, xs])
    return swing_of(lum)


def fade_y(spr, fade, box):
    """CanvasGroup + vertical UIGradient: crop the (rotated, expanded) sprite to its unrotated
    box (a CanvasGroup clips its children) and multiply alpha by 1 - FadeY(v), v = 0 top .. 1
    bottom of the box."""
    h, w = spr.shape[:2]
    b = max(1, int(round(box)))
    y0, x0 = max(0, (h - b) // 2), max(0, (w - b) // 2)
    out = spr[y0:y0 + b, x0:x0 + b].copy()
    pts = vfxcheck.seq_points(fade, 0.0)
    v = (np.arange(out.shape[0]) + 0.5) / out.shape[0]
    out[..., 3] *= (1.0 - np.interp(v, [q[0] for q in pts], [q[1] for q in pts]))[:, None]
    return out, x0, y0


def hls_l(px):
    """HLS lightness of N x 3 RGB."""
    return (px.max(axis=1) + px.min(axis=1)) / 2.0


def hls_ok(px):
    """R20 per pixel: saturated (HLS S >= MUD_SAT_MIN), near-white or ink."""
    mx, mn = px.max(axis=1), px.min(axis=1)
    lum = (mx + mn) / 2.0
    d = mx - mn
    sat = np.where(lum <= 0.5, d / (mx + mn + 1e-9), d / (2.0 - mx - mn + 1e-9))
    return (sat >= G.MUD_SAT_MIN) | (lum >= G.MUD_WHITE_L) | (lum <= G.MUD_INK_L)


def simulate(parts, base_fr, fps=30, duration=None, seed=1, textures=None, skip=(), collect=True,
             sample_every=None):
    """Steps the parts on the base frame. With collect=True it also keeps every frame and
    measures R20 (mud) and R21 (dark mass, light) on every MUTE_SAMPLE_EVERY-th frame."""
    base = frame_image(base_fr)
    base_dark = base_clean = None
    H, W = base.shape[:2]
    states = make_states(parts, seed, skip, textures, base)
    sprites = Sprites()
    dur = float(duration or max(p["at"] + float(p["rc"].get("duration", 2.0)) for p in parts))
    n_steps = int(round(dur * fps)) + 1
    dt = 1.0 / fps
    above_m = region_mask(base_fr.get("above"), base)
    show = 1.0 - above_m
    kos = keepout_masks(base_fr, base.shape, base)
    rays = [s for s in states if s["L"].get("role") == "rays"]
    rxs = rys = None
    if rays:   # R13 pattern: rings from the focal object's edge out to 0.9 of the ray radius
        s0 = rays[0]
        ray_rad = max(vfxcheck.layer_peak_size(s["L"]) * s["ppu"] for s in rays) / 2
        off = vec3(s0["L"].get("Offset"))
        rc_xy = screen_xy(s0, off)
        r_in = float(base_fr.get("hero_r", 0.0))
        radii = [k * ray_rad for k in np.arange(0.2, 0.95, 0.05) if k * ray_rad > r_in]
        rings = [ring_samples(rc_xy, r, base.shape) for r in radii]
        if rings:
            rxs = np.concatenate([x for x, _ in rings])
            rys = np.concatenate([y for _, y in rings])
    bright_elems = {s["elem"] for s in states if s["counted"] and s["element"] and s["scene"] == "bright"}
    conf_elems = {s["elem"] for s in states if s["confetti"]}      # scattered pieces: dark mass only
    stats, frames_out, samples = [], [], {}
    best = {"mass": 0.0, "canvas": None, "hero": None, "t": None}
    for step in range(n_steps):
        t = step * dt
        measure_now = collect and step % G.MUTE_SAMPLE_EVERY == 0
        canvas = base.copy()
        union = np.zeros((H, W), np.float32)
        burst_u = np.zeros((H, W), np.float32)
        ko_u = np.zeros((H, W), np.float32)
        conf_u = np.zeros((H, W), np.float32)
        hero_u = np.zeros((H, W), np.float32)
        add_u = np.zeros((H, W), np.float32)
        elem_u = {}
        washes = []
        live, amass = 0, 0.0
        ray_lum0, ray_swing, ray_open = None, 0.0, False
        for s in states + [None]:
            if ray_open and (s is None or s not in rays):         # ray layers are drawn back to back
                dl = rel_lum(canvas[rys, rxs]) - ray_lum0
                ray_swing = max((swing_of(dl[k * 720:(k + 1) * 720]) for k in range(len(dl) // 720)), default=0.0)
                ray_open = False
            if s is None:
                break
            L, kind = s["L"], s["kind"]
            tl = t - s["at"]
            if s in rays and ray_lum0 is None and rxs is not None:
                ray_lum0 = rel_lum(canvas[rys, rxs])
                ray_open = True
            e = 0.0 if s["flat"] else float(L.get("LightEmission", 0.0))
            drawn = []
            if s["wash"]:                                          # a dim or an untextured flash
                st, life = float(L.get("Start", 0.0)), float(L.get("Lifetime", 0.3))
                if st <= tl <= st + life:
                    u = (tl - st) / life
                    op = 1.0 - seq_eval(L.get("Transparency"), 0.0, u)
                    col = col_eval(L.get("Color", "#FFFFFF"), u)
                    canvas[:] = canvas * (1 - op) + col * op
                    washes.append((kind, op, col))
                continue
            if kind in ("trail", "light", "existing"):
                continue                                          # not simulated (see the docstring)
            if kind in ("image", "flash"):                        # a textured flash is a local burst
                st, life = float(L.get("Start", 0.0)), float(L.get("Lifetime", 1.0))
                if not (st <= tl <= st + life):
                    continue
                u = (tl - st) / life
                size = seq_eval(L.get("Size"), 1.0, u) * s["ppu"]
                op = 1.0 - seq_eval(L.get("Transparency"), 0.0, u)
                rot = float(L.get("Rotation", 0.0)) + float(L.get("RotSpeed", 0.0)) * (tl - st)
                if size >= 1 and op > 0.003:
                    spr = sprites.get(s["tex"], 0, size, size, rot)
                    if L.get("FadeY") is not None:
                        spr, _, _ = fade_y(spr, L["FadeY"], size)
                    pos = vec3(L.get("Offset")) + vec3(L.get("Move")) * (tl - st)
                    cx, cy = screen_xy(s, pos)
                    d = over(canvas, spr, int(round(cx - spr.shape[1] / 2)), int(round(cy - spr.shape[0] / 2)),
                             tint=col_eval(L.get("Color"), u), opacity=op, e=0.0, clip=L.get("Clip"),
                             hide=s["hide"])
                    if d:
                        drawn.append(d)
            else:
                ps = s["ps"]
                at = float(L.get("EmitAt", 0.0))
                if not s["burst"] and tl >= at:
                    for i in range(int(L.get("EmitCount", 0))):
                        ps.append(spawn(s["rng"], L, s["flat"], i))
                        s["spawned"] += 1
                        s["clipped"] += bool(L.get("Clip") and s["flat"])
                    s["burst"] = True
                rate = float(vfxcheck.rng_max(L.get("Rate"), 0.0))
                edur = float(L.get("EmitDuration", dur))
                if rate > 0 and at <= tl < at + edur:
                    s["emitted"] += rate * dt
                    while s["emitted"] >= 1.0:
                        ps.append(spawn(s["rng"], L, s["flat"], s["spawned"]))
                        s["spawned"] += 1
                        s["clipped"] += bool(L.get("Clip") and s["flat"])
                        s["emitted"] -= 1.0
                acc = vec3(L.get("Acceleration"))
                drag = float(L.get("Drag", 0.0))
                n = len(sprites.frames(s["tex"]))
                ground = L.get("Orientation") == "VelocityPerpendicular" and not s["flat"]
                clip = L.get("Clip") if s["flat"] else None
                alive = []
                for pa in ps:
                    if pa["age"] > pa["life"]:
                        continue
                    alive.append(pa)
                    u = pa["age"] / pa["life"]
                    hidden = is_hidden(s, pa["p"])
                    if not pa["peaked"] and u >= s["u_peak"]:
                        pa["peaked"] = True
                        s["checked"] += 1
                        s["hidden"] += int(hidden)
                    cx, cy = screen_xy(s, pa["p"])
                    if s["confetti"] and pa["age"] <= G.ONSCREEN_S and not pa["left"] and \
                            not (0 <= cx < W and 0 <= cy < H):
                        pa["left"] = True
                        s["left"] += 1
                    size = max(0.0, seq_eval(L.get("Size"), 1.0, u, pa["rs"])) * s["ppu"]
                    op = 1.0 - seq_eval(L.get("Transparency"), 0.0, u, pa["rt"])
                    if size >= 1 and op > 0.003 and not hidden:
                        sq = seq_eval(L.get("Squash"), 0.0, u)
                        w_, h_ = size * (1 - 0.5 * sq), size * (1 + 0.5 * sq)
                        rot = pa["rot"] + pa["rsp"] * pa["age"]
                        hide = s["hide"]
                        if ground:                     # flat on the ground: seen squashed by ground_squash
                            h_ = max(1.0, h_ * max(s["sinp"], 0.05))
                            rot = 0.0
                            if s["occ"] is not None:   # its far half passes behind what stands at the anchor
                                far = s["occ"].copy()
                                far[max(0, int(round(cy))):] = 0.0
                                hide = far if hide is None else np.maximum(far, hide)
                        a_i, b_i, bl = flip_frames(L, pa, n)
                        spr = sprites.get(s["tex"], a_i, w_, h_, rot)
                        if bl > 0.01 and b_i != a_i:
                            spr2 = sprites.get(s["tex"], b_i, w_, h_, rot)
                            if spr2.shape == spr.shape:     # crossfade in premultiplied alpha
                                a1, a2 = spr[..., 3:] * (1 - bl), spr2[..., 3:] * bl
                                aa = a1 + a2
                                rgb = (spr[..., :3] * a1 + spr2[..., :3] * a2) / np.maximum(aa, 1e-6)
                                spr = np.concatenate([rgb, aa], axis=2)
                        d = over(canvas, spr, int(round(cx - spr.shape[1] / 2)), int(round(cy - spr.shape[0] / 2)),
                                 tint=col_eval(L.get("Color"), u), opacity=op, e=e, clip=clip, hide=hide)
                        if d:
                            drawn.append(d)
                        if clip and op >= G.KEEPOUT_ALPHA and not pa.get("cut"):
                            # R19 clip: the container slices a visible sprite (a cut-off piece looks like a bug)
                            full = float(spr[..., 3].sum()) * op
                            got = float(d[0].sum()) if d else 0.0
                            if full > 0 and got < (1.0 - G.CLIP_CUT_LOSS) * full:
                                pa["cut"] = True
                                s["cut"] += 1
                    pa["v"] = pa["v"] + acc * dt
                    if drag:
                        pa["v"] = pa["v"] * (2.0 ** (-drag * dt))
                    pa["p"] = pa["p"] + pa["v"] * dt
                    pa["age"] += dt
                s["ps"] = alive
                if s["counted"]:
                    live += len(alive)
            if not s["counted"]:
                for a, box in drawn:                              # a textured flash (a stage layer):
                    union_into(ko_u, a, box)                      # R10 keep-outs and R20 mud still see it
                    union_into(union, a, box)
                continue
            for a, box in drawn:
                amass += float(a.sum())
                union_into(union, a, box)
                if not L.get("hold"):
                    union_into(burst_u, a, box)
                union_into(conf_u if s["confetti"] else ko_u, a, box)    # backdrops count too (R10)
                if L.get("rank") == "hero":
                    union_into(hero_u, a, box)
                if e > 0:
                    union_into(add_u, a, box)
                if measure_now and s["elem"] in bright_elems:
                    union_into(elem_u.setdefault(s["elem"], np.zeros((H, W), np.float32)), a, box)
        # UI drawn over the effects layer (reveal card, icon, text)
        if above_m.any():
            canvas = canvas * show[..., None] + base * above_m[..., None]
            for u_ in [union, burst_u, ko_u, conf_u, hero_u, add_u] + list(elem_u.values()):
                u_ *= show
        mass = float(burst_u.sum())
        cov = float((union >= G.COVERAGE_ALPHA).mean())
        bcov = float((burst_u >= G.COVERAGE_ALPHA).mean())
        covered = add_u >= G.COVERAGE_ALPHA
        clip_share = float((canvas[covered] >= G.CLIP_LEVEL).all(axis=1).mean()) if covered.any() else None
        ko = {}
        for name, (sy, sx, m) in kos.items():
            ko[name] = [float((ko_u[sy, sx][m] >= G.KEEPOUT_ALPHA).mean()) if m.any() else 0.0,
                        float((conf_u[sy, sx][m] >= G.KEEPOUT_ALPHA).mean()) if m.any() else 0.0]
        hm = float(hero_u.sum())
        if hm > best["mass"]:
            best = {"mass": hm, "canvas": canvas.copy(), "hero": hero_u.copy(), "t": t}
        st_ = {"t": round(t, 4), "live": live, "coverage": cov, "burst_coverage": bcov,
               "mass": mass, "amass": amass, "clip": clip_share, "keepout": ko, "ray_swing": ray_swing}
        if collect and washes:
            # R20 stage: while a full-screen dim or flash is on, the screen outside the effects stays
            # clean (saturated, near-white or ink) or no lighter than under the dims alone
            exp = base.copy()
            for kind_, op_, col_ in washes:
                if kind_ == "dim":
                    exp = exp * (1 - op_) + col_ * op_
            if base_clean is None:
                base_clean = hls_ok(base.reshape(-1, 3)).reshape(H, W) & (above_m < 0.5)
            sm = base_clean & (union < G.COVERAGE_ALPHA)
            if sm.any():
                px = canvas[sm]
                ok_ = hls_ok(px) | (hls_l(px) <= hls_l(exp[sm]) + G.MUD_STAGE_L_TOL)
                st_["stage_mud"] = [float(ok_.mean()), int(sm.sum()), sorted({k for k, _, _ in washes})]
        if measure_now:
            mm = ko_u >= G.MUD_ALPHA                              # R20: non-confetti effect pixels
            if int(mm.sum()) >= G.MUD_MIN_PX:                     # grey areas, not the anti-aliased
                bad = np.zeros(mm.shape, bool)                    # seam of an ink outline
                bad[mm] = ~hls_ok(canvas[mm])
                bad = ndimage.binary_opening(bad, iterations=G.MUD_LINE_PX)
                st_["mud"] = [float(1.0 - bad.sum() / mm.sum()), int(mm.sum())]
            dark, light = {}, {}
            lum_c = rel_lum(canvas)
            if base_dark is None:
                base_dark = rel_lum(base) < G.DARK_LUM                    # the scene's own darks (dice pips)
            for el, eu in elem_u.items():                          # R21 on bright world scenes
                em = eu >= G.MUD_ALPHA
                if not em.any():
                    continue
                added = (lum_c < G.DARK_LUM) & ~base_dark & em          # near-black the element adds
                dm = ndimage.binary_opening(added, iterations=G.DARK_LINE_PX)
                dark[el] = float(dm.sum() / em.sum())
                cols = np.nonzero(em.any(axis=0))[0]
                if el not in conf_elems and cols[-1] - cols[0] + 1 > G.LIGHT_BIG_W * W:
                    light[el] = [float(lum_c[em].mean()), float(rel_lum(base[em]).mean())]
            st_["dark"], st_["light"] = dark, light
        stats.append(st_)
        if collect:
            frames_out.append(np.clip(np.round(canvas * 255), 0, 255).astype(np.uint8))
        if sample_every and step % sample_every == 0:
            samples[step] = np.asarray(to_img(canvas).resize(PHONE, Image.LANCZOS), np.int16)
    return {"stats": stats, "frames": frames_out, "samples": samples, "best": best, "states": states,
            "base": base, "dur": dur, "fps": fps, "above": above_m}


# ------------------------------------------------------------------------------------------
# sim gates
# ------------------------------------------------------------------------------------------
def time_above(ts, ms, thr):
    """Time a sampled curve spends at >= thr, with the crossings interpolated linearly between
    samples (a frame count would be exact only to 1/fps)."""
    tot = 0.0
    for i in range(len(ts) - 1):
        a, b, dt = ms[i], ms[i + 1], ts[i + 1] - ts[i]
        if a >= thr and b >= thr:
            tot += dt
        elif a >= thr or b >= thr:
            hi, lo = max(a, b), min(a, b)
            tot += dt * (hi - thr) / (hi - lo)
    if len(ts) == 1 and ms[0] >= thr:
        tot = 0.0
    return tot


def first_crossing(ts, ms, thr):
    """First time the sampled curve reaches thr, interpolated between the samples around it."""
    for i, m in enumerate(ms):
        if m >= thr:
            if i == 0:
                return ts[0]
            a = ms[i - 1]
            return ts[i - 1] + (ts[i] - ts[i - 1]) * (thr - a) / (m - a)
    return ts[-1]


def sim_gates(cls, base_fr, parts, sim):
    caps = G.CLASS_CAPS[cls]
    stats, fps, states = sim["stats"], sim["fps"], sim["states"]
    res = []
    peak_i = int(np.argmax([s["coverage"] for s in stats]))    # the widest coverage
    peak = stats[peak_i]
    res.append(R("R11 coverage", peak["coverage"] <= caps["coverage"], f"{peak['coverage']:.1%} at {peak['t']:.2f}s",
                 f"<= {caps['coverage']:.0%} ({cls})", near=[G.near("coverage", peak["coverage"], caps["coverage"])]))
    live = max(s["live"] for s in stats)
    res.append(R("R12 live", live <= caps["live"], live, caps["live"], near=[G.near("live", live, caps["live"])]))
    clips = [s["clip"] for s in stats if s["clip"] is not None]
    if clips:
        res.append(R("R7 clip", max(clips) <= G.CLIP_MAX, f"{max(clips):.1%}", f"<= {G.CLIP_MAX:.0%}",
                     near=[G.near("clip", max(clips), G.CLIP_MAX)]))
    else:
        res.append(R("R7 clip", None, note="no additive layer on screen (LightEmission 0)"))
    # R10: non-confetti layers never cover a keep-out; confetti may cross for KEEPOUT_PASS_S in total
    if not base_fr.get("keepout"):
        res.append(R("R10 keep-out", False, "no keep-out rects", "every frame lists its keep-outs",
                     "add the HUD, text and focal-object rects to frames.json"))
    else:
        other, conf = {}, {}
        for s in stats:
            for k, (o, c) in s["keepout"].items():
                if o > G.KEEPOUT_MAX:
                    other[k] = other.get(k, 0.0) + 1.0 / fps
                if c > G.KEEPOUT_MAX:
                    conf[k] = conf.get(k, 0.0) + 1.0 / fps
        worst = max(conf.values()) if conf else 0.0
        strokes = [k for k, v in base_fr["keepout"].items() if len(v) > 4 and peak["keepout"].get(k, [0, 0])[1] > 0]
        val = "; ".join([f"{k} covered {v:.2f}s" for k, v in other.items()] +
                        [f"{k} crossed by confetti {v:.2f}s" for k, v in conf.items()] +
                        [f"stroke {k} touched at the peak" for k in strokes]) or "clear"
        res.append(R("R10 keep-out", not other and not strokes and worst <= G.KEEPOUT_PASS_S + 1e-9, val,
                     f"0 s (confetti <= {G.KEEPOUT_PASS_S}s, never on a stroke at the peak)",
                     near=[G.near(f"confetti on {k} s", v, G.KEEPOUT_PASS_S) for k, v in conf.items()]))
    # R8
    active = [s["t"] for s in stats if s["burst_coverage"] > 0]
    trail_hero = any(s["L"].get("rank") == "hero" and s["kind"] == "trail" for s in states)
    end = max(active) if active else 0.0
    if caps["duration"] is not None:
        res.append(R("R8 duration", end <= caps["duration"] + 1e-9, f"{end:.2f}s", f"<= {caps['duration']}s",
                     near=[G.near("duration s", end, caps["duration"])]))
        if trail_hero:
            res.append(R("R8 busy/impact", None, note="the hero is a Trail, which the sim does not draw: "
                                                      "time it on a Studio capture"))
        else:
            ts = [s["t"] for s in stats]
            ms = [s["mass"] for s in stats]
            mpk = max(ms)
            busy = time_above(ts, ms, G.BUSY_FRAC * mpk) if mpk > 0 else 0.0
            res.append(R("R8 busy", busy <= G.BUSY_MAX_S + 1e-9, f"{busy:.3f}s at >= {G.BUSY_FRAC:.0%} of peak "
                         "alpha mass (crossings interpolated between frames)", f"<= {G.BUSY_MAX_S}s",
                         near=[G.near("busy s", busy, G.BUSY_MAX_S)]))
            t90 = first_crossing(ts, ms, G.IMPACT_FRAC * mpk) if mpk > 0 else 0.0
            lim = G.PEAK_TIME_MAX * end
            res.append(R("R8 impact", t90 <= lim + 1e-9, f"{G.IMPACT_FRAC:.0%} of peak alpha mass at {t90:.3f}s of "
                         f"{end:.2f}s",
                         f"<= {G.PEAK_TIME_MAX:.0%} of the effect", near=[G.near("impact s", t90, lim)]))
    # R13 pattern for ray layers
    rays = [s for s in states if s["L"].get("role") == "rays"]
    if rays:
        H, W = sim["base"].shape[:2]
        rad = max(vfxcheck.layer_peak_size(s["L"]) * s["ppu"] for s in rays) / 2
        area = min(1.0, math.pi * rad * rad / (H * W))
        swing = max(s["ray_swing"] for s in stats)
        ok = area < G.PATTERN_AREA or swing <= G.PATTERN_CONTRAST_MAX
        near = [G.near("ray swing", swing, G.PATTERN_CONTRAST_MAX)] if area >= G.PATTERN_AREA else []
        res.append(R("R13 pattern", ok, f"ray disc {area:.0%} of screen, worst ray/gap luminance swing {swing:.3f}",
                     f"disc < {G.PATTERN_AREA:.0%} or swing <= {G.PATTERN_CONTRAST_MAX}", near=near))
    # R15 contrast of the hero on the phone copy (bright world scenes)
    hero_parts = {s["part"] for s in states if s["L"].get("rank") == "hero"}
    hero_bright = any(p["fr"].get("scene") == "bright" for p in parts if p["tag"] in hero_parts)
    spectator = bool(hero_parts) and all(p["rc"].get("audience") == "spectator" for p in parts if p["tag"] in hero_parts)
    cmin, who = (G.SPECTATOR_CONTRAST_MIN, "spectator ") if spectator else (G.CONTRAST_MIN, "")
    if hero_bright and cls != "ambient":
        if trail_hero:
            res.append(R("R15 contrast", None, note="the hero is a Trail, which the sim does not draw: measure it in Studio"))
        elif sim["best"]["hero"] is None:
            res.append(R("R15 contrast", False, "hero never visible", f">= {cmin}:1"))
        else:
            ratio, npx = band_contrast(sim["base"], sim["best"]["canvas"], sim["best"]["hero"], sim.get("above"))
            res.append(R("R15 contrast", ratio is not None and ratio >= cmin - 1e-9,
                         "n/a" if ratio is None else f"{who}{ratio:.2f}:1 median over {npx} silhouette-band px "
                         f"at {sim['best']['t']:.2f}s", f">= {cmin:g}:1 on phone_small",
                         near=[G.near("contrast", ratio, cmin, "min")] if ratio else []))
    # R17 host
    hosted = [s for s in states if s["host"] is not None and s["kind"] == "particles" and s["checked"]]
    if hosted:
        probs, vals, nears = [], [], []
        for s in hosted:
            share = s["hidden"] / s["checked"]
            vals.append(f"{s['L']['name']} {share:.0%} of {s['checked']}")
            if share > G.HOST_HIDDEN_MAX + 1e-9:
                probs.append(f"{s['L']['name']} {share:.0%} hidden in or behind the host at its size peak")
            nears.append(G.near(f"{s['L']['name']} hidden", share, G.HOST_HIDDEN_MAX))
        res.append(R("R17 host", not probs, ", ".join(vals), f"<= {G.HOST_HIDDEN_MAX:.0%} hidden at the size peak",
                     "; ".join(probs), nears))
    # R19 on screen
    conf = [s for s in states if s["confetti"] and s["spawned"]]
    if conf:
        tot = sum(s["spawned"] for s in conf)
        stay = 1.0 - sum(s["left"] for s in conf) / tot
        res.append(R("R19 on screen", stay >= G.ONSCREEN_MIN - 1e-9, f"{stay:.0%} of {tot} confetti stay in frame "
                     f"for their first {G.ONSCREEN_S}s", f">= {G.ONSCREEN_MIN:.0%}",
                     near=[G.near("on screen", stay, G.ONSCREEN_MIN, "share")]))
    clipped = [s for s in states if s["clipped"]]
    if clipped:
        probs, vals, nears = [], [], []
        for s in clipped:
            share = s["cut"] / s["clipped"]
            vals.append(f"{s['L']['name']} {s['cut']} of {s['clipped']} cut")
            if share > G.CLIP_CUT_MAX + 1e-9:
                probs.append(f"{s['L']['name']}: {share:.0%} of its sprites are sliced by the Clip container while visible")
            nears.append(G.near(f"{s['L']['name']} cut", share, G.CLIP_CUT_MAX))
        res.append(R("R19 clip", not probs, ", ".join(vals), f"<= {G.CLIP_CUT_MAX:.0%} of a clipped layer's sprites lose "
                     f"> {G.CLIP_CUT_LOSS:.0%} of their alpha to the Clip while opacity >= {G.KEEPOUT_ALPHA}",
                     "; ".join(probs), nears))
    # R20 no mud: the non-confetti effect pixels stay saturated, near-white or ink
    muds = [(s["mud"][0], s["t"]) for s in stats if s.get("mud")]
    if muds:
        worst, wt = min(muds)
        res.append(R("R20 mud", worst >= G.MUD_SHARE_MIN - 1e-9, f"worst {worst:.1%} saturated/white/ink at {wt:.2f}s",
                     f">= {G.MUD_SHARE_MIN:.0%} of effect px (alpha >= {G.MUD_ALPHA}) with HLS S >= {G.MUD_SAT_MIN}, "
                     f"L >= {G.MUD_WHITE_L} or L <= {G.MUD_INK_L}",
                     near=[G.near("mud share", worst, G.MUD_SHARE_MIN, "share")]))
    else:
        res.append(R("R20 mud", None, note=f"fewer than {G.MUD_MIN_PX} opaque effect px in every sampled frame"))
    stage = [(s["stage_mud"][0], s["t"], s["stage_mud"][2]) for s in stats if s.get("stage_mud")]
    if stage:
        worst, wt, kinds = min(stage, key=lambda x: x[0])
        res.append(R("R20 stage", worst >= G.MUD_SHARE_MIN - 1e-9,
                     f"worst {worst:.1%} of the clean screen px outside the effects stay clean or dimmed at {wt:.2f}s "
                     f"({'+'.join(kinds)} on)", f">= {G.MUD_SHARE_MIN:.0%} in every frame a full-screen dim or flash is "
                     f"on (HLS lightness <= under the dims alone + {G.MUD_STAGE_L_TOL})",
                     "" if worst >= G.MUD_SHARE_MIN - 1e-9 else
                     "a colour wash lifts the dimmed screen into mud: use a textured local flash or none",
                     near=[G.near("stage share", worst, G.MUD_SHARE_MIN, "share")]))
    # R21 light, not dark: elements in bright world scenes (ink is line, not mass; big ones light)
    darks, lights = {}, {}
    for s in stats:
        for el, v in (s.get("dark") or {}).items():
            darks[el] = max(darks.get(el, 0.0), v)
        for el, (after, before) in (s.get("light") or {}).items():
            if el not in lights or after - before < lights[el][0] - lights[el][1]:
                lights[el] = (after, before, s["t"])
    if darks:
        probs, vals, nears = [], [], []
        for el, v in sorted(darks.items()):
            vals.append(f"{el} dark mass {v:.1%}")
            if v > G.DARK_MASS_MAX + 1e-9:
                probs.append(f"{el}: {v:.1%} of its px are near-black mass")
            nears.append(G.near(f"{el} dark mass", v, G.DARK_MASS_MAX))
        for el, (after, before, t) in sorted(lights.items()):
            vals.append(f"{el} mean luminance {after:.3f} vs {before:.3f} under it at {t:.2f}s")
            if after < before - 1e-9:
                probs.append(f"{el} darkens the scene under it ({after:.3f} < {before:.3f})")
        res.append(R("R21 light", not probs, "; ".join(vals), f"dark mass <= {G.DARK_MASS_MAX:.0%}; an element wider "
                     f"than {G.LIGHT_BIG_W:.0%} of the frame (confetti excepted) never lowers the mean luminance "
                     "under it",
                     "; ".join(probs), nears))
    else:
        res.append(R("R21 light", None, note="no element in a bright world scene"))
    busy_i = int(np.argmax([s["amass"] for s in stats]))
    return res, peak_i, busy_i


def overlap_gate(parts, base_fr, textures=None, fps=30):
    """R23: particles of a small burst (EmitCount 2..OVERLAP_MAX_N, no Rate, not confetti or dust)
    never touch: over OVERLAP_SEEDS seeds, while their mean Size is >= OVERLAP_SIZE_FRAC of its
    peak, no two centres come closer than OVERLAP_FRAC x their mean silhouette diameter (size x
    texture span). Passes when >= OVERLAP_PASS seeds have no such pair."""
    base = frame_image(base_fr)
    vals, probs, nears = [], [], []
    confetti_touch(parts, base_fr, base, textures, fps, vals, probs, nears)
    for pt in parts:
        flat = pt["rc"].get("scene") == "ui"
        for L in pt["rc"].get("layers", []):
            n = int(L.get("EmitCount", 0))
            if L.get("type", "particles") != "particles" or not 2 <= n <= G.OVERLAP_MAX_N or \
                    vfxcheck.rng_max(L.get("Rate"), 0) > 0 or L.get("role") in ("confetti", "dust"):
                continue
            tp = texture_path(L, pt["rpath"], textures)
            span = 0.9
            if tp is not None and tp.exists():
                span = vfxcheck.check_file(tp, manifest=vfxcheck.load_manifest(tp.parent / "manifest.json"))["info"]["span"]
            st = make_states([dict(pt, demote={})], 0, (), textures, base)
            s = next(x for x in st if x["L"].get("name") == L.get("name"))
            us = np.linspace(0, 1, 101)
            sz = np.array([seq_eval(L.get("Size"), 1.0, u) for u in us])
            ok_u = us[sz >= G.OVERLAP_SIZE_FRAC * sz.max() - 1e-9]
            u_lo, u_hi = float(ok_u.min()), float(ok_u.max())
            clean, worst = 0, 0
            for seed in range(1, G.OVERLAP_SEEDS + 1):
                rng = np.random.default_rng([seed, zlib.crc32(f"{pt['tag']}:{L.get('name')}".encode())])
                ps = [spawn(rng, L, flat, i) for i in range(n)]
                acc, drag = vec3(L.get("Acceleration")), float(L.get("Drag", 0.0))
                pairs = set()
                t, dt = 0.0, 1.0 / fps
                while any(p["age"] <= p["life"] for p in ps):
                    cur = []
                    for i, p in enumerate(ps):
                        u = p["age"] / p["life"]
                        if p["age"] <= p["life"] and u_lo <= u <= u_hi:
                            x, y = screen_xy(s, p["p"])
                            cur.append((i, x, y, seq_eval(L.get("Size"), 1.0, u) * s["ppu"] * span))
                    for a in range(len(cur)):
                        for b in range(a + 1, len(cur)):
                            i, xa, ya, da = cur[a]
                            j, xb, yb, db = cur[b]
                            if math.hypot(xa - xb, ya - yb) < G.OVERLAP_FRAC * (da + db) / 2:
                                pairs.add((i, j))
                    for p in ps:
                        p["v"] = p["v"] + acc * dt
                        if drag:
                            p["v"] = p["v"] * (2.0 ** (-drag * dt))
                        p["p"] = p["p"] + p["v"] * dt
                        p["age"] += dt
                    t += dt
                clean += not pairs
                worst = max(worst, len(pairs))
            tag = f"{pt['tag']}:{L.get('name')}"
            vals.append(f"{tag} {clean}/{G.OVERLAP_SEEDS} seeds clean (worst {worst} pairs)")
            if clean < G.OVERLAP_PASS:
                probs.append(f"{tag}: sprites touch in {G.OVERLAP_SEEDS - clean} of {G.OVERLAP_SEEDS} seeds")
            nears.append(G.near(f"{tag} clean seeds", clean, G.OVERLAP_PASS, "min"))
    if not vals:
        return R("R23 no touching", None, note=f"no burst of 2-{G.OVERLAP_MAX_N} particles and no confetti")
    return R("R23 no touching", not probs, "; ".join(vals), f">= {G.OVERLAP_PASS}/{G.OVERLAP_SEEDS} seeds with no "
             f"pair closer than {G.OVERLAP_FRAC} x the mean silhouette diameter (confetti: <= "
             f"{G.CONFETTI_TOUCH_MAX:.0%} of the pieces at >= {G.OVERLAP_SIZE_FRAC:.0%} of their peak Size touch, "
             "in every frame)", "; ".join(probs), nears)


def cell_spans(tp):
    """Silhouette span (bbox / cell side) of every cell of a texture (one entry for a single image)."""
    meta = vfxcheck.resolve_meta(tp, Image.open(tp), manifest=vfxcheck.load_manifest(Path(tp).parent / "manifest.json"))
    g = G.FLIPBOOK_GRIDS.get(meta["layout"], 1)
    a = np.asarray(Image.open(tp).convert("RGBA"))[..., 3]
    return [vfxcheck.span_of(a[sl]) for _, sl in vfxcheck.cells_of(a, g)]


def confetti_touch(parts, base_fr, base, textures, fps, vals, probs, nears):
    """R23 for confetti: per confetti element (a colour-split group plays together), over
    OVERLAP_SEEDS seeds, in every frame, the share of the element's pieces that are visible
    (opacity >= KEEPOUT_ALPHA, on screen, not under `above` UI or inside the host), at >=
    OVERLAP_SIZE_FRAC of their peak Size and closer than OVERLAP_FRAC x the mean silhouette
    diameter (size x the span of the piece's own variant cell) to another visible piece; a seed
    is clean when that share stays <= CONFETTI_TOUCH_MAX in every frame. Passes when >=
    OVERLAP_PASS seeds are clean."""
    above = region_mask(base_fr.get("above"), base) >= 0.5
    H, W = base.shape[:2]
    for pt in parts:
        groups = {}
        for L in pt["rc"].get("layers", []):
            if L.get("role") == "confetti" and L.get("type", "particles") == "particles":
                groups.setdefault(vfxcheck.group_of(L), []).append(L)
        if not groups:
            continue
        flat = pt["rc"].get("scene") == "ui"
        states = make_states([dict(pt, demote={})], 0, (), textures, base)
        for gname, members in groups.items():
            info = []
            for L in members:
                tp = texture_path(L, pt["rpath"], textures)
                spans = [0.9]
                if tp is not None and tp.exists():
                    spans = cell_spans(tp)
                s = next(x for x in states if x["L"].get("name") == L.get("name"))
                pk = max(v + abs(e) for _, v, e in vfxcheck.seq_points(L.get("Size"), 1.0))
                info.append((L, s, spans, pk))
            clean, worst_share = 0, 0.0
            for seed in range(1, G.OVERLAP_SEEDS + 1):
                pieces = []
                for L, s, spans, pk in info:
                    rng = np.random.default_rng([seed, zlib.crc32(f"{pt['tag']}:{L.get('name')}".encode())])
                    n = int(L.get("EmitCount", 0))
                    for i in range(n):
                        q = spawn(rng, L, flat, i)
                        cell = flip_frames(L, q, len(spans))[0] if len(spans) > 1 else 0
                        pieces.append((L, s, spans[cell], pk, q, float(L.get("EmitAt", 0.0))))
                if len(pieces) < 2:
                    continue
                dt = 1.0 / fps
                t, seed_worst = 0.0, 0.0
                t_end = max(at + q["life"] for _, _, _, _, q, at in pieces)
                while t <= t_end + 1e-9:
                    xs, ys, ds, grown = [], [], [], []
                    for L, s, span, pk, q, at in pieces:
                        if t < at or q["age"] > q["life"]:
                            continue
                        u = q["age"] / q["life"]
                        size = seq_eval(L.get("Size"), 1.0, u, q["rs"])
                        op = 1.0 - seq_eval(L.get("Transparency"), 0.0, u, q["rt"])
                        x, y = screen_xy(s, q["p"])
                        if op >= G.KEEPOUT_ALPHA and 0 <= x < W and 0 <= y < H and not above[int(y), int(x)] \
                                and not is_hidden(s, q["p"]):
                            xs.append(x)
                            ys.append(y)
                            ds.append(max(size, 0.0) * s["ppu"] * span)
                            grown.append(size >= G.OVERLAP_SIZE_FRAC * pk - 1e-9)
                    if len(xs) >= 2:
                        # share of the element's pieces that are visible, grown and touch another visible piece
                        X, Y, D = np.array(xs), np.array(ys), np.array(ds)
                        dist = np.hypot(X[:, None] - X[None, :], Y[:, None] - Y[None, :])
                        lim = G.OVERLAP_FRAC * (D[:, None] + D[None, :]) / 2.0
                        np.fill_diagonal(dist, np.inf)
                        touch = (dist < lim).any(axis=1) & np.array(grown)
                        seed_worst = max(seed_worst, float(touch.sum()) / len(pieces))
                    for L, s, span, pk, q, at in pieces:
                        if t < at:
                            continue
                        acc, drag = vec3(L.get("Acceleration")), float(L.get("Drag", 0.0))
                        q["v"] = q["v"] + acc * dt
                        if drag:
                            q["v"] = q["v"] * (2.0 ** (-drag * dt))
                        q["p"] = q["p"] + q["v"] * dt
                        q["age"] += dt
                    t += dt
                clean += seed_worst <= G.CONFETTI_TOUCH_MAX + 1e-9
                worst_share = max(worst_share, seed_worst)
            tag = f"{pt['tag']}:{gname} (confetti)"
            vals.append(f"{tag} {clean}/{G.OVERLAP_SEEDS} seeds clean (worst {worst_share:.0%} of pieces touching)")
            if clean < G.OVERLAP_PASS:
                probs.append(f"{tag}: more than {G.CONFETTI_TOUCH_MAX:.0%} of the pieces touch in "
                             f"{G.OVERLAP_SEEDS - clean} of {G.OVERLAP_SEEDS} seeds (a clump or a garland)")
            nears.append(G.near(f"{tag} clean seeds", clean, G.OVERLAP_PASS, "min"))


def mute_gate(parts, base_fr, fps, dur, seed, textures, base_samples, states):
    """R18: remove one element at a time; the phone copy must change >= MUTE_MIN_PHONE_PX pixels
    by > MUTE_DIFF in at least one sampled frame."""
    elems, trails = [], []
    for s in states:
        if not s["counted"] or not s["element"]:
            continue
        if s["kind"] == "trail":
            trails.append(s["elem"])
        elif s["elem"] not in elems:
            elems.append(s["elem"])
    out, probs, nears, vals = {}, [], [], []
    for el in elems:
        sim = simulate(parts, base_fr, fps, dur, seed, textures, skip={el}, collect=False,
                       sample_every=G.MUTE_SAMPLE_EVERY)
        best = 0
        for k, arr in sim["samples"].items():
            d = np.abs(arr - base_samples[k]).max(axis=2)
            best = max(best, int((d > G.MUTE_DIFF * 255).sum()))
        share = best / float(PHONE[0] * PHONE[1])
        out[el] = {"px": best, "share": round(share, 5)}
        vals.append(f"{el} {best} px ({share:.2%})")
        if best < G.MUTE_MIN_PHONE_PX:
            probs.append(f"removing {el} changes only {best} px")
        nears.append(G.near(f"{el} px", best, G.MUTE_MIN_PHONE_PX, "min"))
    note = "; ".join(probs + [f"{t} is a Trail: mute it on a Studio capture" for t in dict.fromkeys(trails)])
    r = R("R18 mute", not probs if elems else None, ", ".join(vals) or "no simulated element",
          f"each element changes >= {G.MUTE_MIN_PHONE_PX} phone px by > {round(G.MUTE_DIFF * 255)}/255", note, nears)
    return r, out


def label(img, text):
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, img.width, 20), fill=(20, 18, 40))
    d.text((6, 3), text, fill=(235, 232, 255), font=font(13))
    return img


R14_QUESTION = ("Looking only at NAME_squint.png (the phone copy of the busiest frame, t=Ts, blurred): "
                "is the hero element the first thing you see, and is the celebrated object (icon, text, "
                "pet) still readable? yes/no")


def r14_result(rec, blocked=None):
    if blocked:
        return R("R14 squint", None, "blocked", "yes", blocked)
    if not rec:
        return R("R14 squint", None, "not recorded (pending)", "yes",
                 "open NAME_squint.png, then run `vfxpreview.py r14 METRICS --answer yes|no`")
    return R("R14 squint", rec["answer"] == "yes", rec["answer"], "yes", rec.get("note", ""))


def blocked_note(parts):
    notes = [f"{Path(p['rpath']).stem}: {p['rc']['status']}" + (f" ({p['rc']['status_note']})"
             if p["rc"].get("status_note") else "") for p in parts if p["rc"].get("status")]
    return "; ".join(notes)


def rel(p, start):
    """p relative to start (portable metrics); absolute when they are on different drives."""
    try:
        return Path(os.path.relpath(Path(p).resolve(), Path(start).resolve())).as_posix()
    except ValueError:
        return Path(p).resolve().as_posix()


def own_frame_and_duration(path, parts):
    """(the recipe's or moment's own frame, its full simulated duration)."""
    data = vfxcheck.load_json_object(path, "recipe or moment")
    dur = max(p["at"] + float(p["rc"].get("duration", 2.0)) for p in parts)
    return data.get("frame"), dur


def settings_problems(path, parts, seed, fps, duration, frame):
    """The locked sim settings (M1): seed SIM_SEED, fps SIM_FPS, at least the full duration, the
    recipe's own frame. Returns what differs (empty when locked)."""
    own, dur = own_frame_and_duration(path, parts)
    out = []
    if seed != G.SIM_SEED:
        out.append(f"seed {seed} (locked at {G.SIM_SEED}: a re-seed picks a lucky run)")
    if fps != G.SIM_FPS:
        out.append(f"fps {fps} (locked at {G.SIM_FPS}: fewer frames skip the busy stretch and keep-out crossings)")
    if duration is not None and float(duration) < dur - 1e-9:
        out.append(f"duration {duration}s < the effect's {dur:g}s")
    if frame is not None and frame != own:
        out.append(f"frame {frame!r} instead of its own {own!r}")
    return out


def settings_problems_of(metrics_path, src, frames_arg=None):
    """settings_problems for a metrics file's `source` record (for `vfxcheck.py metrics`)."""
    base = Path(metrics_path).resolve().parent
    path = (base / src["input"]).resolve()
    frames = load_frames(Path(frames_arg) if frames_arg else (base / src["frames"]).resolve())
    _, _, _, parts, _ = build_parts(path, frames, src.get("frame"))
    return settings_problems(path, parts, src.get("seed"), src.get("fps"), src.get("duration"), src.get("frame"))


def sim_cmd(path, frames_path, frame, out_dir, fps, duration, gif, mp4, seed, textures, scratch=False):
    """Runs the sim and writes the images and metrics. Returns (results, status) where status is
    'fail', 'pending' (R14 not recorded), 'blocked' (a part is 'not reviewed') or 'pass'. Other
    than the locked settings are refused unless scratch=True, which is recorded in the metrics
    (M1 fails a scratch run)."""
    frames = load_frames(frames_path)
    kind, cls, base_fr, parts, existing = build_parts(path, frames, frame)
    if cls not in G.CLASSES:
        raise InputError(f"unknown class {cls!r}")
    unlocked = settings_problems(path, parts, seed, fps, duration, frame)
    if unlocked and not scratch:
        raise InputError("the sim settings are locked (" + "; ".join(unlocked) + "); drop the flags, or pass "
                         "--scratch for a look that `vfxcheck.py metrics` will not accept")
    sim = simulate(parts, base_fr, fps, duration, seed, textures, sample_every=G.MUTE_SAMPLE_EVERY)
    res, peak_i, busy_i = sim_gates(cls, base_fr, parts, sim)
    res.append(overlap_gate(parts, base_fr, textures, fps))
    mres, mute = mute_gate(parts, base_fr, fps, sim["dur"], seed, textures, sim["samples"], sim["states"])
    res.append(mres)
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    name = Path(path).stem
    stats, fo = sim["stats"], sim["frames"]
    mpath = out / f"{name}_metrics.json"
    sha = source_sha(path, parts, base_fr, seed, fps, duration, frame, textures, scratch or bool(unlocked))
    rec = None
    if mpath.exists():
        try:
            old = json.loads(mpath.read_text(encoding="utf-8"))
            if old.get("source_sha") == sha:
                rec = old.get("r14")
        except (ValueError, OSError):
            rec = None
    blocked = blocked_note(parts)
    res.append(r14_result(rec, blocked))
    pk = Image.fromarray(fo[peak_i])
    label(pk.copy(), f"{name}  widest coverage t={stats[peak_i]['t']:.2f}s  coverage {stats[peak_i]['coverage']:.1%}  "
                     f"live {stats[peak_i]['live']}").save(out / f"{name}_peak.png")
    pk.resize(PHONE, Image.LANCZOS).save(out / f"{name}_peak_phone.png")
    bz = Image.fromarray(fo[busy_i])
    label(bz.copy(), f"{name}  busiest t={stats[busy_i]['t']:.2f}s  coverage {stats[busy_i]['coverage']:.1%}  "
                     f"live {stats[busy_i]['live']}").save(out / f"{name}_busy.png")
    ph = bz.resize(PHONE, Image.LANCZOS)
    ph.save(out / f"{name}_busy_phone.png")
    ph.filter(ImageFilter.GaussianBlur(G.SQUINT_BLUR)).save(out / f"{name}_squint.png")
    n = len(fo)
    picks = sorted(set(min(n - 1, int(round(f * (n - 1)))) for f in (0.03, 0.08, 0.15, 0.3, 0.5, 0.8)))
    tw = 440
    th = int(tw * fo[0].shape[0] / fo[0].shape[1])
    strip = Image.new("RGB", (tw * 3 + 16, (th + 4) * 2 + 4), (34, 32, 44))
    for k, i in enumerate(picks[:6]):
        im = label(Image.fromarray(fo[i]).resize((tw, th), Image.LANCZOS),
                   f"t={stats[i]['t']:.2f}s  cov {stats[i]['coverage']:.1%}")
        strip.paste(im, (4 + (k % 3) * (tw + 4), 4 + (k // 3) * (th + 4)))
    strip.save(out / f"{name}_strip.png")
    if gif or mp4:
        tmp = Path(tempfile.mkdtemp(prefix="vfxsim", dir=str(out)))
        try:
            gw = 688
            gh = int(gw * fo[0].shape[0] / fo[0].shape[1]) // 2 * 2
            ims = [Image.fromarray(f).resize((gw, gh), Image.LANCZOS) for f in fo]
            if gif:
                ims[0].save(out / f"{name}.gif", save_all=True, append_images=ims[1:],
                            duration=int(1000 / fps), loop=0)
            if mp4:
                for i, im in enumerate(ims):
                    im.save(tmp / f"f_{i:04d}.png")
                subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-framerate", str(fps), "-i",
                                str(tmp / "f_%04d.png"), "-c:v", "libx264", "-pix_fmt", "yuv420p",
                                str(out / f"{name}.mp4")], check=True)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
    source = {"input": rel(path, out), "frames": rel(frames_path, out), "seed": seed, "fps": fps,
              "duration": duration, "frame": frame, "textures": rel(textures, out) if textures else None,
              "scratch": bool(scratch or unlocked)}
    metrics = {"file": Path(path).name, "kind": kind, "frame": base_fr["_name"],
               "class": cls, "seed": seed, "peak_t": stats[peak_i]["t"], "busy_t": stats[busy_i]["t"],
               "squint": f"{name}_squint.png", "source": source, "source_sha": sha,
               "existing": existing, "results": res, "near": G.near_misses(res, name),
               "r14": rec, "r14_question": R14_QUESTION.replace("NAME", name).replace("t=Ts", f"t={stats[busy_i]['t']:.2f}s"),
               "mute": mute,
               "host": {s["elem"]: [s["hidden"], s["checked"]] for s in sim["states"] if s["host"] is not None
                        and s["checked"]},
               "timeline": [{k: v for k, v in st.items() if k not in ("dark", "light")} for st in stats]}
    if blocked:
        metrics["status"], metrics["status_note"] = "not reviewed", blocked
    mpath.write_text(json.dumps(metrics, indent=1) + "\n", encoding="utf-8", newline="\n")
    if G.failed(res):
        return res, "fail"
    return res, ("blocked" if blocked else ("pending" if not rec else "pass"))


def r14_cmd(metrics_path, answer, note="", frames_arg=None):
    """Records the R14 answer. Refuses (InputError-free exit 1 via the return value) when the
    inputs changed since the sim: then the squint image is not the one the answer is about."""
    p = Path(metrics_path)
    m = json.loads(p.read_text(encoding="utf-8"))
    cur = current_sha(p, m.get("source") or {}, frames_arg)
    if cur != m.get("source_sha"):
        return None, (f"{p.name}: the inputs changed since this sim (source_sha differs); re-run "
                      "`vfxpreview.py sim`, look at the new squint image, then record R14")
    if m.get("status"):
        return None, f"{p.name}: blocked ({m.get('status_note', m['status'])}); R14 cannot be recorded"
    m["r14"] = {"answer": answer, "note": note, "busy_t": m.get("busy_t")}
    res = [r for r in m.get("results", []) if not r["gate"].startswith("R14")] + [r14_result(m["r14"])]
    m["results"] = res
    m["near"] = G.near_misses(res, p.stem.replace("_metrics", ""))
    p.write_text(json.dumps(m, indent=1) + "\n", encoding="utf-8", newline="\n")
    return res, f"{m.get('squint')} at t={m.get('busy_t')}s (the busiest frame)"


# ------------------------------------------------------------------------------------------
# measure (real captures)
# ------------------------------------------------------------------------------------------
def measure(before, after, center=None, radius=None, keepouts=(), additive=False, fr=None):
    """Capture pair gates. fr (a frames.json entry): its keep-outs (stroke rings and ink masks
    included) are used, scaled from the frame's pixels to the capture's: the capture is measured
    at the frame's size. --keepout rects are in the capture's pixels; a fifth number is a stroke
    ring of that width, like frames.json."""
    b_im = Image.open(before).convert("RGB")
    a_im = Image.open(after).convert("RGB")
    scale = 1.0
    if fr is not None:
        fw, fh = vfxcheck.frame_size(fr)
        scale = fw / float(b_im.width)
        if abs(fh / float(b_im.height) - scale) > 0.02:
            raise InputError(f"the capture {b_im.width}x{b_im.height} and the frame {fw}x{fh} differ in aspect: "
                             "crop the capture like the frame")
        b_im, a_im = b_im.resize((fw, fh), Image.LANCZOS), a_im.resize((fw, fh), Image.LANCZOS)
    b = np.asarray(b_im, np.float32) / 255.0
    a = np.asarray(a_im, np.float32) / 255.0
    if a.shape != b.shape:
        a = np.asarray(a_im.resize((b.shape[1], b.shape[0])), np.float32) / 255.0
    dl = np.abs(rel_lum(a) - rel_lum(b))
    changed = dl >= G.CALM_LUM
    res = []
    flash = float((dl >= G.FLASH_LUM_STEP).mean())
    res.append(R("R13 flash area", None, f"{flash:.1%} of the screen changed >= {G.FLASH_LUM_STEP:.0%} luminance",
                 f"a flash if >= {G.FLASH_AREA:.0%}", "count flashes on a video: measure --video"))
    calm = 1.0 - float(changed.mean())
    res.append(R("R11 calm", calm >= G.CALM_MIN, f"{calm:.1%} calm (changed < {G.CALM_LUM:.0%} luminance)",
                 f">= {G.CALM_MIN:.0%}", near=[G.near("calm", calm, G.CALM_MIN, "share")]))
    if additive:
        clip = float((a[changed] >= G.CLIP_LEVEL).all(axis=1).mean()) if changed.any() else 0.0
        res.append(R("R7 clip", clip <= G.CLIP_MAX, f"{clip:.1%} of changed px are pure white", f"<= {G.CLIP_MAX:.0%}",
                     near=[G.near("clip", clip, G.CLIP_MAX)]))
    else:
        res.append(R("R7 clip", None, note="pass --additive when the effect uses LightEmission > 0"))
    kos = {}
    if fr is not None:
        kos.update(keepout_masks(fr, b.shape, b))
    for k in keepouts:                    # capture pixels -> the measured size
        kk = [int(round(v * scale)) for v in k[:4]] + ([max(1, int(round(k[4] * scale)))] if len(k) > 4 else [])
        kos.update(keepout_masks({"keepout": {",".join(str(v) for v in k): kk}}, b.shape, b))
    if not kos:
        res.append(R("R10 keep-out", False, "no keep-outs", "every capture lists its keep-outs "
                     "(--frames/--frame, or --keepout)"))
    lim = G.KEEPOUT_MAX + G.KEEPOUT_CAPTURE_NOISE
    for name, (sy, sx, m) in kos.items():
        sub = changed[sy, sx][m]
        cov = float(sub.mean()) if sub.size else 0.0
        res.append(R(f"R10 keep-out {name}", cov <= lim + 1e-9, f"{cov:.1%} changed",
                     f"{G.KEEPOUT_MAX:.0%} + {G.KEEPOUT_CAPTURE_NOISE:.0%} capture noise (KEEPOUT_CAPTURE_NOISE)",
                     near=[G.near("keep-out changed", cov, lim)]))
    if center and radius:
        center, radius = (center[0] * scale, center[1] * scale), radius * scale
        area = min(1.0, math.pi * radius * radius / (b.shape[0] * b.shape[1]))
        swing = pattern_contrast(a, center, G.PATTERN_RING_FRAC * radius, b)
        res.append(R("R13 pattern", area < G.PATTERN_AREA or swing <= G.PATTERN_CONTRAST_MAX,
                     f"disc {area:.0%}, swing {swing:.3f}", f"disc < {G.PATTERN_AREA:.0%} or swing <= "
                     f"{G.PATTERN_CONTRAST_MAX}", near=[G.near("ray swing", swing, G.PATTERN_CONTRAST_MAX)]))
    return res


def measure_video(path, cls=None, fps=30):
    """R13 on a capture video: a change is >= FLASH_LUM_STEP relative luminance over >= FLASH_AREA of
    the phone_small frame, measured against the darkest (rise) or brightest (fall) value of each
    pixel in the last FLASH_WINDOW_S. A flash is a rise/fall pair: flashes = max(rises, falls)."""
    w, h = PHONE
    cmd = [FFMPEG, "-v", "error", "-i", str(path), "-vf", f"fps={fps},scale={w}:{h}",
           "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    k = max(1, int(round(G.FLASH_WINDOW_S * fps)))
    win = deque(maxlen=k)
    rises, falls, events, i = 0, 0, [], 0
    in_r = in_f = False
    peak_area = 0.0
    while True:
        buf = proc.stdout.read(w * h * 3)
        if len(buf) < w * h * 3:
            break
        lum = rel_lum(np.frombuffer(buf, np.uint8).reshape(h, w, 3).astype(np.float32) / 255.0)
        if win:
            st = np.stack(win)
            ra = float(((lum - st.min(axis=0)) >= G.FLASH_LUM_STEP).mean())
            fa = float(((st.max(axis=0) - lum) >= G.FLASH_LUM_STEP).mean())
            peak_area = max(peak_area, ra, fa)
            if ra >= G.FLASH_AREA and not in_r:
                rises += 1
                events.append(i / fps)
            if fa >= G.FLASH_AREA and not in_f:
                falls += 1
                events.append(i / fps)
            in_r, in_f = ra >= G.FLASH_AREA, fa >= G.FLASH_AREA
        win.append(lum)
        i += 1
    proc.wait()
    events.sort()
    per_s = max((sum(1 for e in events if t0 <= e < t0 + 1.0) for t0 in events), default=0) / 2.0
    res = [R("R13 flashes/s", per_s <= G.FLASH_PER_S_MAX, f"{per_s:g} per s (worst 1 s window; {rises} rises, "
             f"{falls} falls in {i / fps:.1f}s, peak changed area {peak_area:.0%})", f"<= {G.FLASH_PER_S_MAX}",
             near=[G.near("flashes/s", per_s, G.FLASH_PER_S_MAX)])]
    if cls:
        n = max(rises, falls)
        cap_ = G.CLASS_CAPS[cls]["flashes"]
        res.append(R("R13 flashes", n <= cap_, n, f"<= {cap_} ({cls})"))
    if i == 0:
        res.append(R("R13 video", False, "no frames decoded", "a readable video"))
    return res


# ------------------------------------------------------------------------------------------
# CLI
# ------------------------------------------------------------------------------------------
def xy(s):
    try:
        return tuple(int(float(v)) for v in s.split(","))
    except ValueError:
        raise argparse.ArgumentTypeError(f"{s!r}: expected numbers separated by commas") from None


def main(argv=None):
    argv = sys.argv[1:] if argv is None else list(argv)
    if argv and argv[0] == "sim3d":
        try:
            return protex_sim().main(argv[1:])
        except ValueError as e:              # InputError here or in protex/sim.py (a missing fxcommon, ...)
            print(f"vfxpreview.py sim3d: {e}", file=sys.stderr)
            return 2
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0],
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("sheet")
    s.add_argument("paths", nargs="+")
    s.add_argument("--out", required=True)
    s.add_argument("--tint", default="#FFC93C")
    s.add_argument("--light", default="sky", help="sky (default), dim or a flat #hex colour")
    c = sub.add_parser("composite")
    c.add_argument("texture")
    c.add_argument("--frames", required=True)
    c.add_argument("--frame", required=True)
    c.add_argument("--out", required=True)
    c.add_argument("--at", type=xy)
    c.add_argument("--size", type=float)
    c.add_argument("--units", type=float, help="size in the frame's units (studs or H)")
    c.add_argument("--tint")
    c.add_argument("--opacity", type=float, default=1.0)
    c.add_argument("--light-emission", type=float, default=0.0)
    c.add_argument("--rotation", type=float, default=0.0)
    c.add_argument("--cell", type=int, default=0)
    m = sub.add_parser("sim")
    m.add_argument("recipe", help="a recipe or a moment JSON")
    m.add_argument("--frames", help="frames.json (required for the old format; optional for a v2 recipe)")
    m.add_argument("--frame", help="--scratch only: another frame than the recipe's own")
    m.add_argument("--out-dir", required=True)
    m.add_argument("--fps", type=int, default=G.SIM_FPS, help="--scratch only")
    m.add_argument("--duration", type=float, help="--scratch only when shorter than the effect")
    m.add_argument("--gif", action="store_true")
    m.add_argument("--mp4", action="store_true")
    m.add_argument("--seed", type=int, default=G.SIM_SEED, help="--scratch only")
    m.add_argument("--textures", help="texture folder (default: each recipe's folder)")
    m.add_argument("--scratch", action="store_true",
                   help="allow other settings; the metrics are marked scratch and fail M1")
    sub.add_parser("sim3d", help="the 3D simulator for v2 recipes (protex/sim.py); `sim3d -h` for its options")
    r = sub.add_parser("r14")
    r.add_argument("metrics")
    r.add_argument("--answer", required=True, choices=("yes", "no"))
    r.add_argument("--note", default="")
    r.add_argument("--frames", help="frames file (default: the one the sim recorded)")
    me = sub.add_parser("measure")
    me.add_argument("--before")
    me.add_argument("--after")
    me.add_argument("--video")
    me.add_argument("--class", dest="cls", choices=G.CLASSES)
    me.add_argument("--fps", type=int, default=30)
    me.add_argument("--center", type=xy)
    me.add_argument("--radius", type=float)
    me.add_argument("--keepout", type=xy, nargs="*", default=[], help="X,Y,W,H[,STROKE] in capture px")
    me.add_argument("--frames", help="frames.json: take --frame's keep-outs (scaled to the capture)")
    me.add_argument("--frame")
    me.add_argument("--additive", action="store_true", help="the effect uses LightEmission > 0 (enables R7 clip)")
    a = ap.parse_args(argv)
    for attr in ("recipe", "texture", "metrics", "before", "after", "video", "frames"):
        v = getattr(a, attr, None)
        if v and not Path(v).exists():
            ap.error(f"{a.cmd}: not found: {v}")
    try:
        return _run(a, ap)
    except (InputError, OSError, ValueError, KeyError, TypeError, IndexError, AttributeError) as e:
        # one line, exit 2 (JSONDecodeError is a ValueError; a wrong JSON shape is a Key/Type/Index/
        # AttributeError)
        ap.error(f"{a.cmd}: {type(e).__name__}: {str(e).splitlines()[0] if str(e) else ''}")


def _run(a, ap):
    if a.cmd == "sheet":
        print(sheet(a.paths, a.out, a.tint, a.light))
        return 0
    if a.cmd == "composite":
        info = composite(a.texture, load_frames(a.frames), a.frame, a.out, a.at, a.size, a.units,
                         a.tint, a.opacity, a.light_emission, a.rotation, a.cell)
        print(json.dumps(info, indent=1))
        return 0 if info["gate_R15"] is not False else 1
    if a.cmd == "sim":
        if is_v2_recipe(a.recipe):
            return sim_v2(a)
        if not a.frames:
            ap.error("sim: --frames is required for this recipe (the old format; a gaxia.vfx.recipe/2 recipe "
                     "runs without it)")
        res, status = sim_cmd(a.recipe, a.frames, a.frame, a.out_dir, a.fps, a.duration,
                              a.gif, a.mp4, a.seed, a.textures, a.scratch)
        stem = Path(a.recipe).stem
        print(G.format_results(f"{Path(a.recipe).name} (simulated, {a.frame or 'its frame'}) [{status.upper()}]",
                               res, stem))
        return {"fail": 1, "pending": 3, "blocked": 3}.get(status, 0)
    if a.cmd == "r14":
        res, msg = r14_cmd(a.metrics, a.answer, a.note, a.frames)
        if res is None:
            print(f"REFUSED {msg}", file=sys.stderr)
            return 1
        print(G.format_results(f"{Path(a.metrics).name} ({msg})", [x for x in res if x["gate"].startswith("R14")]))
        return 0 if a.answer == "yes" else 1
    if a.video:
        res = measure_video(a.video, a.cls, a.fps)
    elif a.before and a.after:
        fr = None
        if a.frames or a.frame:
            if not (a.frames and a.frame):
                ap.error("measure: --frames and --frame go together")
            frames = load_frames(a.frames)
            if a.frame not in frames:
                raise InputError(f"frame {a.frame!r} not in {a.frames}")
            fr = frames[a.frame]
        res = measure(a.before, a.after, a.center, a.radius, a.keepout, a.additive, fr)
    else:
        ap.error("measure needs --video, or --before and --after")
    print(G.format_results("capture measurements", res))
    return 1 if G.failed(res) else 0


if __name__ == "__main__":
    sys.exit(main())
