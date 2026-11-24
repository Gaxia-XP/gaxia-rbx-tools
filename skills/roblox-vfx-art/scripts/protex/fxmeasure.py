"""protex.fxmeasure: capture metrics and gate rows for ONE effect against ONE plate (PLAYBOOK TM1, CO3, K4, L4/X4,
R1, R2, TM5, TM6). Works on Studio captures and on preview-sim frames alike.

Port of refstudy/_playbook/fxmeasure.py (2026-09-28). Metric definitions, gate ids and thresholds are unchanged. It has
no built-in HUD masks or booth paths: masks come from --mask-rect / --mask, plates from a path or a name in the skill's
plates folder (scripts/plates/plate_<name>.png).

Usage
  python fxmeasure.py [--plate sky|dim|<plate.png>] --frames "cap/epic_sky_t*.png" [--ms-from-name] [--dt 33.3]
                      [--plate-kind sky|dim|dark] [--capture close|gameplay|phone_small]
                      [--mask-rect y0:y1,x0:x1 ...] [--mask hud.png ...] [--prize-mask prize.png] [--focal-mask focal.png]
                      [--px-per-stud 22.4] [--band reward|hit] [--tier Epic] [--loop | --hold] [--neutral]
                      [--r1-mode A|B|any] [--json out.json]
From Python: measure(frames, plate, times=..., ...) with frames and plate as paths or HxWx3 arrays; gate_rows(...);
report(...). The CLI exits 1 when any row FAILs.

Inputs
  Frames: all the same size as the plate (the same camera with the effect absent). --ms-from-name reads the number after
    "_t" in each file name (ms after the trigger); otherwise the frames are sorted by name and spaced --dt ms apart from 0.
    A folder is read as its *.png files.
  Plate kind: sky -> R1 (the pastel world); dim or dark -> R2 (CandyDim, grape panels). Inferred from the plate name
    (sky, dim or dark in it), else from its brightness (mean L >= 128 -> sky), unless --plate-kind is given.
  Masks: --mask-rect and --mask (white = ignore) remove screen areas from every metric (HUD, UI); --prize-mask (white =
    the prize, pet, odds text or HUD element that must stay visible) is checked for coverage (L4, X4); --focal-mask
    (white = the hero element at the peak) scopes the R1 focal metrics, otherwise the whole changed area is used.
    The report names the masks it used (they change the answer).
  Capture: which distance the frames are (PLAYBOOK 0.6). CO3's shares are close-capture numbers; on a gameplay or
    phone_small capture they are divided by 6.6. Default close.

Metric definitions (L = mean of R, G, B in 0-255, as in PLAYBOOK 0.4)
  changed    |frame - plate| summed over RGB > 40 (the booth threshold), after masks
  coverage   changed / whole frame area (masked areas count as unchanged, as in the booth numbers)
  nearWhite  share of the whole frame with all channels > 235, masked areas excluded (CO3 counts frame share)
  dL         median |L - L_plate| over changed (focal) pixels
  darker     share of changed (focal) pixels with L < L_plate - 10 (the library studies' measure)
  dark3      share of changed (focal) pixels darker than the plate by a WCAG contrast >= 3:1 (mean-RGB L overrates
             saturated oranges: #FF9F1C sits 60 L under the sky but at 1.01:1, so the R1 outline band uses dark3)
  S          median HSV saturation of changed (focal) pixels
  CR         median WCAG contrast of changed (focal) pixels against the plate pixel behind them
  energy     mean over the unmasked frame of |frame - plate| summed over RGB; excess = energy - min(energy)
  peak/t50/t10  time of max excess; first later frames under 50 % and 10 % of it
  extent     bounding box of changed pixels in studs (needs --px-per-stud) and as x character height (5 studs)
  outline    R1 outline continuity: the share of the focal silhouette's perimeter pixels that lie within 2 px of a
             dark band >= 2 px wide (dark3 and L <= L_plate - 60)
  loopCV     coefficient of variation of coverage over all frames (--loop, --hold)
Nothing here talks to Studio.
"""
import sys

sys.dont_write_bytecode = True       # the skill folder syncs over Google Drive: no __pycache__

import argparse  # noqa: E402
import colorsys  # noqa: E402
import glob  # noqa: E402
import json  # noqa: E402
import os  # noqa: E402
import re  # noqa: E402
from pathlib import Path  # noqa: E402

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402
from scipy import ndimage  # noqa: E402

PLATES_DIR = Path(__file__).resolve().parents[1] / "plates"   # scripts/plates: plate_sky.png, plate_dim.png (1280x706)

# ---- Thresholds (PLAYBOOK section 1; unchanged from refstudy/_playbook/fxmeasure.py) ------------------------------
CHANGED_SUM = 40                                         # 0.4: |delta| summed over RGB > 40 = changed
NEAR_WHITE_RGB = 235                                     # 0.5: near-white = all channels > 235
BANDS = {"hit": (120, 250, 400), "reward": (200, 400, 550)}   # TM1 [S]: peak / t50 / t10 ms
EXTENT = {"Press": 1, "Common": 1, "Rare": 1.5, "Epic": 2, "Legendary": 3, "Mythic": 4}   # K4: x a 5-stud character
PEAKCOV = {"Press": 0.08, "Common": 0.08, "Rare": 0.08, "Epic": 0.08, "Legendary": 0.25, "Mythic": 0.25}   # K4
CHAR_STUDS = 5.0                                         # 0.3: H, the character height
K4_AFTER = (500, 0.10)                                   # K4: coverage <= 10 % after 500 ms
CO3 = {"hot": 0.05, "hotFrames": 3, "t1": 170, "lim1": 0.03, "t2": 370, "lim2": 0.01}   # CO3 burst white budget [S]
CO3_LOOP = {"steady": 0.03, "swell": 0.08}               # CO3: loops <= 3 % steady (median), <= 8 % at a swell (max)
CO3_SCALE = {"close": 1.0, "gameplay": 6.6, "phone_small": 6.6}   # 0.6: (57 / 22.4)^2 ~ 6.6
PRIZE = (250, 0.30)                                      # L4/X4: prize covered <= 30 % after 250 ms
R1 = {"dL": 56, "darker": 0.30, "outline": 0.60, "S": 0.35, "focalWhite": 0.10}   # R1 modes A and B
R1_DARK_L = 60                                           # R1 mode B: the dark band is >= 60 L darker than the plate
R2_DL = 45                                               # R2: median contrast on the dim plate
TM5_CV = 0.10                                            # TM5: loop coverage CV over 2 s
TM6 = {"silCV": 0.05, "swell1": (600, 800), "swell2Win": (1500, 1900), "swell2Max": 0.50, "settle": 3000}
MIN_SERIES = 3                                           # TM1 / CO3 (burst) need a frame series
LIGHT_PLATE_L = 128                                      # a plate named neither sky nor dim/dark: light -> R1, dark -> R2

RULES = {
    "TM1": "PLAYBOOK TM1 [S]", "CO3": "PLAYBOOK CO3 [S] (0.6 scaling)", "K4.coverage": "PLAYBOOK K4 [S]",
    "K4.extent": "PLAYBOOK K4 [S]", "L4/X4": "PLAYBOOK L4, X4", "R1": "PLAYBOOK R1 (mode B [Choice])",
    "R2": "PLAYBOOK R2", "TM5": "PLAYBOOK TM5 [S]", "TM6": "PLAYBOOK TM6 [S]",
}


def load(src):
    """A path or an HxWx3/HxWx4 array -> int32 HxWx3 in 0-255."""
    if isinstance(src, np.ndarray):
        a = src[..., :3]
        if a.dtype != np.uint8 and a.max() <= 1.0:
            a = np.round(a * 255)
        return a.astype(np.int32)
    return np.asarray(Image.open(src).convert("RGB")).astype(np.int32)


def resolve_plate(plate, plates_dir=None):
    """A plate path, or a name ('sky', 'dim', 'dark', ...) looked up as <plates_dir>/plate_<name>.png."""
    if isinstance(plate, np.ndarray):
        return plate
    p = Path(plate)
    if p.is_file():
        return p
    d = Path(plates_dir) if plates_dir else PLATES_DIR
    for cand in (d / ("plate_%s.png" % plate), d / str(plate), d / ("%s.png" % plate)):
        if cand.is_file():
            return cand
    raise FileNotFoundError("plate %r: not a file, and no plate_%s.png in %s (the skill ships plate_sky.png and "
                            "plate_dim.png there; pass a plate path otherwise)" % (str(plate), plate, d))


def infer_plate_kind(plate):
    """'sky' / 'dim' / 'dark' from the plate's name; otherwise by brightness (mean L >= LIGHT_PLATE_L -> 'sky', judged
    by R1 like the pastel world; darker -> 'dim', judged by R2)."""
    name = os.path.basename(str(plate)).lower() if not isinstance(plate, np.ndarray) else ""
    for k in ("sky", "dim", "dark"):
        if k in name:
            return k
    return "sky" if float(load(plate).mean()) >= LIGHT_PLATE_L else "dim"


def wcag(rgb):
    a = rgb / 255.0
    a = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
    return 0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]


def _mask(src, shape):
    m = load(src).mean(2) > 127
    if m.shape != shape:
        raise ValueError("mask is %s, frames are %s" % (m.shape, shape))
    return m


def keep_mask(shape, rects=(), masks=()):
    """True = measured. rects: 'y0:y1,x0:x1' strings (empty ends allowed); masks: images, white = ignore."""
    keep = np.ones(shape, bool)
    for r in rects:
        ys, xs = r.split(",")
        y0, y1 = [int(x) if x else None for x in ys.split(":")]
        x0, x1 = [int(x) if x else None for x in xs.split(":")]
        keep[y0:y1, x0:x1] = False
    for m in masks:
        keep &= ~_mask(m, shape)
    return keep


def frame_metrics(f, plate, keep, pxs, prize, focal):
    d = np.abs(f - plate).sum(2)
    ch = (d > CHANGED_SUM) & keep
    n = int(ch.sum())
    area = keep.size  # whole-frame denominator, as in the booth numbers
    m = {"coverage": n / area, "nearWhite": float(((f > NEAR_WHITE_RGB).all(2) & keep).sum() / area), "energy": float(d[keep].mean())}
    if prize is not None:
        pz = prize & keep
        m["prizeCovered"] = float((ch & pz).sum() / max(pz.sum(), 1))
    if n == 0:
        m.update(dL=0.0, darker=0.0, dark3=0.0, S=0.0, CR=1.0, outline=0.0, extentStuds=None)
        return m
    L, Lp = f.mean(2), plate.mean(2)
    sel = ch if focal is None else (ch & focal)
    if sel.sum() == 0:
        sel = ch
    m["dL"] = float(np.median(np.abs(L[sel] - Lp[sel])))
    m["darker"] = float((L[sel] < Lp[sel] - 10).mean())
    px = f[sel]
    step = max(1, len(px) // 5000)
    m["S"] = float(np.median([colorsys.rgb_to_hsv(*(c / 255.0))[1] for c in px[::step]]))
    Lw, Lpw = wcag(f[sel]), wcag(plate[sel])
    m["CR"] = float(np.median((np.maximum(Lw, Lpw) + 0.05) / (np.minimum(Lw, Lpw) + 0.05)))
    m["nearWhiteFocal"] = float((f[sel] > NEAR_WHITE_RGB).all(1).mean())
    Lwf, Lwp = wcag(f), wcag(plate)
    crf = (np.maximum(Lwf, Lwp) + 0.05) / (np.minimum(Lwf, Lwp) + 0.05)
    dark3 = ch & (Lwf < Lwp) & (crf >= 3.0)                        # darker than the plate by WCAG >= 3:1
    m["dark3"] = float(dark3[sel].mean())
    fill = ndimage.binary_closing(sel, np.ones((3, 3)), iterations=2)
    perim = fill & ~ndimage.binary_erosion(fill, np.ones((3, 3)))
    dark = dark3 & (L <= Lp - R1_DARK_L)
    darkW = ndimage.binary_opening(dark, np.ones((2, 2)))
    near = ndimage.binary_dilation(darkW, np.ones((3, 3)), iterations=2)
    m["outline"] = float((perim & near).sum() / max(perim.sum(), 1))
    if pxs:
        ys, xs = np.nonzero(ch)
        m["extentStuds"] = [round((xs.max() - xs.min()) / pxs, 2), round((ys.max() - ys.min()) / pxs, 2)]
    return m


def frame_time(path):
    mt = re.search(r"_t(-?\d+(?:\.\d+)?)", os.path.basename(str(path)))
    if not mt:
        raise ValueError("--ms-from-name: no _t<ms> in %s" % os.path.basename(str(path)))
    return float(mt.group(1))


def expand_frames(patterns):
    """Globs, files and folders (a folder = its *.png) -> sorted unique paths."""
    out = set()
    for pat in patterns:
        if os.path.isdir(pat):
            out.update(glob.glob(os.path.join(pat, "*.png")))
        else:
            out.update(glob.glob(pat) or ([pat] if os.path.isfile(pat) else []))
    return sorted(out)


def measure(frames, plate, times=None, dt=33.3, ms_from_name=False, keep=None, px_per_stud=None, prize=None,
            focal=None, loop=False):
    """frames: paths or arrays. Returns (rows, summary). rows are per frame, sorted by time."""
    P = load(plate if isinstance(plate, np.ndarray) else resolve_plate(plate))
    if keep is None:
        keep = np.ones(P.shape[:2], bool)
    pz = prize if (prize is None or (isinstance(prize, np.ndarray) and prize.dtype == bool)) else _mask(prize, P.shape[:2])
    fc = focal if (focal is None or (isinstance(focal, np.ndarray) and focal.dtype == bool)) else _mask(focal, P.shape[:2])
    rows = []
    for i, fp in enumerate(frames):
        f = load(fp)
        if f.shape != P.shape:
            raise ValueError("frame %s is %s, plate is %s" % (fp if not isinstance(fp, np.ndarray) else i, f.shape, P.shape))
        if times is not None:
            t = float(times[i])
        elif ms_from_name:
            t = frame_time(fp)
        else:
            t = i * dt
        m = frame_metrics(f, P, keep, px_per_stud, pz, fc)
        m["t"] = t
        m["file"] = os.path.basename(str(fp)) if not isinstance(fp, np.ndarray) else "frame%03d" % i
        rows.append(m)
    if not rows:
        raise ValueError("no frames")
    rows.sort(key=lambda r: r["t"])
    return rows, summarize(rows, loop)


def summarize(rows, loop=False):
    E = np.array([r["energy"] for r in rows])
    ex = E - E.min()
    k = int(np.argmax(ex))
    tp = rows[k]["t"]
    t50 = next((r["t"] for r, e in zip(rows[k:], ex[k:]) if e < 0.5 * ex[k]), None)
    t10 = next((r["t"] for r, e in zip(rows[k:], ex[k:]) if e < 0.1 * ex[k]), None)
    pk = rows[k]
    S = {"frames": len(rows), "peakMs": tp, "t50Ms": t50, "t10Ms": t10, "peakCoverage": round(max(r["coverage"] for r in rows), 4),
         "coverageAfter500": round(max([r["coverage"] for r in rows if r["t"] >= K4_AFTER[0]] or [0]), 4),
         "nearWhite": [(r["t"], round(r["nearWhite"], 4)) for r in rows],
         "peak": {q: (round(v, 3) if isinstance(v, float) else v) for q, v in pk.items() if q != "file"}}
    if loop:
        c = np.array([r["coverage"] for r in rows])
        S["loopCV"] = round(float(c.std() / max(c.mean(), 1e-9)), 4)
    return S


def _g(gate, value, limit, status):
    return {"gate": gate, "value": value, "limit": limit, "status": status, "rule": RULES.get(gate, "")}


def gate_rows(rows, S, band="reward", tier=None, px_per_stud=None, has_prize=False, plate_kind="sky", r1_mode="any",
              neutral=False, loop=False, hold=False, capture="close", focal_given=False):
    """The fixed gate rows (PLAYBOOK 1.9 order): TM1, CO3, K4.coverage, K4.extent, L4/X4, R1 or R2, TM5, TM6."""
    G = []
    looping = loop or hold
    pk = S["peak"]
    # TM1
    if looping:
        G.append(_g("TM1", "--", "loop/hold: TM1 does not apply (1.8)", "N/A"))
    elif len(rows) < MIN_SERIES:
        G.append(_g("TM1", "--", "needs a frame series (>= %d frames)" % MIN_SERIES, "N/A"))
    else:
        b = BANDS[band]
        tp, t50, t10 = S["peakMs"], S["t50Ms"], S["t10Ms"]
        G.append(_g("TM1", "peak %s / t50 %s / t10 %s ms" % (tp, t50, t10), "%s band <= %d / %d / %d" % (band, *b),
                    "PASS" if tp <= b[0] and t50 is not None and t50 <= b[1] and t10 is not None and t10 <= b[2] else "FAIL"))
    # CO3
    sc = CO3_SCALE[capture]
    nw = [r["nearWhite"] for r in rows if r["t"] >= 0]
    ts_ = [r["t"] for r in rows if r["t"] >= 0]
    if looping:
        med, mx = (float(np.median(nw)), max(nw)) if nw else (0.0, 0.0)
        st, sw = CO3_LOOP["steady"] / sc, CO3_LOOP["swell"] / sc
        G.append(_g("CO3", "median %.4f, max %.4f (%s capture)" % (med, mx, capture), "loop: median <= %.4f steady, max <= %.4f at a swell" % (st, sw),
                    "PASS" if med <= st and mx <= sw else "FAIL"))
    elif len(rows) < MIN_SERIES:
        G.append(_g("CO3", "--", "needs a frame series (>= %d frames)" % MIN_SERIES, "N/A"))
    else:
        hot_l, l1, l2 = CO3["hot"] / sc, CO3["lim1"] / sc, CO3["lim2"] / sc
        hot = sum(1 for x in nw if x >= hot_l)
        late1 = max([x for t_, x in zip(ts_, nw) if t_ >= CO3["t1"]] or [0])
        late2 = max([x for t_, x in zip(ts_, nw) if t_ >= CO3["t2"]] or [0])
        G.append(_g("CO3", "frames >= %.4f white: %d; max after %d ms %.4f; after %d ms %.4f (%s capture)" % (hot_l, hot, CO3["t1"], late1, CO3["t2"], late2, capture),
                    ">= %.4f in <= %d frames; < %.4f by %d ms; < %.4f by %d ms" % (hot_l, CO3["hotFrames"], l1, CO3["t1"], l2, CO3["t2"]),
                    "PASS" if hot <= CO3["hotFrames"] and late1 < l1 and late2 < l2 else "FAIL"))
    # K4
    if tier:
        G.append(_g("K4.coverage", "peak %.3f, after %d ms %.3f" % (S["peakCoverage"], K4_AFTER[0], S["coverageAfter500"]),
                    "<= %.2f peak, <= %.2f after %d ms" % (PEAKCOV[tier], K4_AFTER[1], K4_AFTER[0]),
                    "PASS" if S["peakCoverage"] <= PEAKCOV[tier] and S["coverageAfter500"] <= K4_AFTER[1] else "FAIL"))
        ext_rows = [max(r["extentStuds"]) for r in rows if r.get("extentStuds")]
        if px_per_stud and ext_rows:
            ext = max(ext_rows)
            G.append(_g("K4.extent", "%.1f studs = %.2f x char" % (ext, ext / CHAR_STUDS), "<= %s x char (%s)" % (EXTENT[tier], tier),
                        "PASS" if ext / CHAR_STUDS <= EXTENT[tier] else "FAIL"))
        else:
            G.append(_g("K4.extent", "--", "pass --px-per-stud (gameplay 22.4)" if not px_per_stud else "nothing changed", "N/A"))
    else:
        G.append(_g("K4.coverage", "--", "pass --tier", "N/A"))
        G.append(_g("K4.extent", "--", "pass --tier and --px-per-stud", "N/A"))
    # L4 / X4
    if has_prize:
        late = [r["prizeCovered"] for r in rows if r["t"] >= PRIZE[0]]
        G.append(_g("L4/X4", "prize covered max %.3f after %d ms" % (max(late) if late else 0, PRIZE[0]),
                    "<= %.2f (prize >= %d %% visible)" % (PRIZE[1], round(100 * (1 - PRIZE[1]))), "PASS" if not late or max(late) <= PRIZE[1] else "FAIL"))
    else:
        G.append(_g("L4/X4", "--", "pass --prize-mask (the prize captured alone, thresholded against the plate)", "N/A"))
    # R1 (sky) or R2 (dim, dark)
    if plate_kind == "sky":
        body_ok = pk["dL"] >= R1["dL"] and pk["darker"] >= R1["darker"]      # mode A: dark-bodied (the library measure)
        rim_ok = pk.get("outline", 0) >= R1["outline"]                        # mode B: light shape carried by its rim/twin
        ok = {"A": body_ok, "B": rim_ok, "any": body_ok or rim_ok}[r1_mode]
        s_ok = neutral or pk["S"] >= R1["S"]
        G.append(_g("R1", "dL %.0f, darker %.2f, dark3 %.2f, outline %.2f, S %.2f, CR %.2f, focal near-white %.2f; focal mask %s" % (
                    pk["dL"], pk["darker"], pk["dark3"], pk.get("outline", 0), pk["S"], pk["CR"], pk.get("nearWhiteFocal", 0),
                    "yes" if focal_given else "none (whole changed area)"),
                    "mode %s: (A) dL >= %d and darker >= %.2f, (B) outline >= %.2f; S >= %.2f unless --neutral; focal near-white <= %.2f" % (
                    r1_mode, R1["dL"], R1["darker"], R1["outline"], R1["S"], R1["focalWhite"]),
                    "PASS" if ok and s_ok and pk.get("nearWhiteFocal", 0) <= R1["focalWhite"] else "FAIL"))
    else:
        G.append(_g("R2", "dL %.0f" % pk["dL"], "median contrast (dL) >= %d on the %s plate" % (R2_DL, plate_kind), "PASS" if pk["dL"] >= R2_DL else "FAIL"))
    # TM5
    if looping:
        G.append(_g("TM5", "loop CV %.3f" % S["loopCV"], "<= %.2f" % TM5_CV, "PASS" if S["loopCV"] <= TM5_CV else "FAIL"))
    else:
        G.append(_g("TM5", "--", "burst: TM5 applies to loops and holds (--loop, --hold)", "N/A"))
    # TM6
    if hold:
        G.append(tm6_row(rows))
    else:
        G.append(_g("TM6", "--", "applies to a reveal hold only (--hold)", "N/A"))
    return G


def tm6_row(rows):
    """TM6: silhouette area CV <= 0.05; the core's near-white swell peaks at 600-800 ms; a second swell near 1.6-1.8 s
    is <= 50 % of the first (the PLAYBOOK's 30-50 %, and a hold may swell once only); the level after 3 s is reported."""
    R = [r for r in rows if r["t"] >= 0]
    if len(R) < MIN_SERIES:
        return _g("TM6", "--", "needs a frame series from 0 to >= 3,000 ms", "N/A")
    cov = np.array([r["coverage"] for r in R])
    cv = float(cov.std() / max(cov.mean(), 1e-9))
    nw = np.array([r["nearWhite"] for r in R])
    ts = np.array([r["t"] for r in R])
    k = int(np.argmax(nw))
    t1, p1 = float(ts[k]), float(nw[k])
    win = (ts >= TM6["swell2Win"][0]) & (ts <= TM6["swell2Win"][1])
    p2 = float(nw[win].max()) if win.any() else 0.0
    ratio = p2 / p1 if p1 > 0 else 0.0
    late = nw[ts >= TM6["settle"]]
    settle = float(late.max()) if len(late) else None
    ok = cv <= TM6["silCV"] and TM6["swell1"][0] <= t1 <= TM6["swell1"][1] and ratio <= TM6["swell2Max"]
    return _g("TM6", "silhouette CV %.3f; swell 1 %.4f at %.0f ms; swell 2 %.2f of it in %d-%d ms; white after %d ms %s" % (
              cv, p1, t1, ratio, TM6["swell2Win"][0], TM6["swell2Win"][1], TM6["settle"], "%.4f" % settle if settle is not None else "not captured"),
              "CV <= %.2f; swell 1 at %d-%d ms; swell 2 <= %.2f of swell 1; settled by %d ms (reported)" % (
              TM6["silCV"], TM6["swell1"][0], TM6["swell1"][1], TM6["swell2Max"], TM6["settle"]), "PASS" if ok else "FAIL")


def failures(G):
    return [g["gate"] for g in G if g["status"] == "FAIL"]


def report(rows, S, G, header=None):
    out = []
    if header:
        out.append(header)
    out.append("frames %d  peak %s ms  t50 %s  t10 %s  peakCov %.3f" % (len(rows), S["peakMs"], S["t50Ms"], S["t10Ms"], S["peakCoverage"]))
    for r in rows:
        out.append("  t=%6.0f cov %.3f white %.3f dL %5.1f darker %.2f dark3 %.2f outline %.2f S %.2f CR %.2f%s" % (
            r["t"], r["coverage"], r["nearWhite"], r.get("dL", 0), r.get("darker", 0), r.get("dark3", 0), r.get("outline", 0),
            r.get("S", 0), r.get("CR", 1), ("  prize %.2f" % r["prizeCovered"]) if "prizeCovered" in r else ""))
    out.append("GATE | VALUE MEASURED | LIMIT | PASS/FAIL")
    for g in G:
        out.append("%s | %s | %s | %s" % (g["gate"], g["value"], g["limit"], g["status"]))
    app = [g for g in G if g["status"] != "N/A"]
    fails = failures(G)
    out.append("RESULT: %s  %d of %d applicable pass%s" % ("PASS" if not fails else "FAIL", sum(1 for g in app if g["status"] == "PASS"),
                                                            len(app), ("; FAIL: " + ", ".join(fails)) if fails else ""))
    return "\n".join(out)


def main(argv=None):
    ap = argparse.ArgumentParser(description="PLAYBOOK capture gates for one effect against one plate.")
    ap.add_argument("--plate", default="sky", help="a plate path, or a name in scripts/plates (sky = our Candy lobby sky "
                    "at CameraRoll, the default; dim = CandyDim over it)")
    ap.add_argument("--plates-dir", help="where plate names are looked up (default scripts/plates)")
    ap.add_argument("--plate-kind", choices=["sky", "dim", "dark"], help="default: from the plate name, else its brightness")
    ap.add_argument("--frames", required=True, nargs="+", help="globs, files or folders")
    ap.add_argument("--ms-from-name", action="store_true")
    ap.add_argument("--dt", type=float, default=33.3)
    ap.add_argument("--capture", choices=list(CO3_SCALE), default="close", help="the capture distance (CO3 scaling, PLAYBOOK 0.6)")
    ap.add_argument("--mask-rect", nargs="*", default=[])
    ap.add_argument("--mask", nargs="*", default=[], help="mask images, white = ignore (HUD, UI)")
    ap.add_argument("--prize-mask")
    ap.add_argument("--focal-mask")
    ap.add_argument("--px-per-stud", type=float)
    ap.add_argument("--band", choices=list(BANDS), default="reward")
    ap.add_argument("--tier", choices=list(EXTENT))
    grp = ap.add_mutually_exclusive_group()
    grp.add_argument("--loop", action="store_true")
    grp.add_argument("--hold", action="store_true", help="a reveal hold loop: TM5 and TM6")
    ap.add_argument("--neutral", action="store_true", help="the focal element is meant to be pale or neutral: skip the R1 saturation check")
    ap.add_argument("--r1-mode", choices=["A", "B", "any"], default="any", help="Candy focal elements use B (rim or twin); A scores dark-bodied library effects")
    ap.add_argument("--json")
    A = ap.parse_args(argv)
    files = expand_frames(A.frames)
    if not files:
        ap.error("no frames match %s" % A.frames)
    plate = resolve_plate(A.plate, A.plates_dir)
    kind = A.plate_kind or infer_plate_kind(plate)
    shape = load(plate).shape[:2]
    keep = keep_mask(shape, A.mask_rect, A.mask)
    rows, S = measure(files, plate, dt=A.dt, ms_from_name=A.ms_from_name, keep=keep, px_per_stud=A.px_per_stud,
                      prize=A.prize_mask, focal=A.focal_mask, loop=A.loop or A.hold)
    G = gate_rows(rows, S, A.band, A.tier, A.px_per_stud, A.prize_mask is not None, kind, A.r1_mode, A.neutral,
                  A.loop, A.hold, A.capture, A.focal_mask is not None)
    S["gates"] = G
    masks = ["rect " + r for r in A.mask_rect] + ["image " + os.path.basename(m) for m in A.mask]
    header = "PLATE %s (kind %s)  CAPTURE %s  MASKS %s  PRIZE %s  FOCAL %s" % (
        os.path.basename(str(plate)), kind, A.capture, "; ".join(masks) or "none",
        os.path.basename(A.prize_mask) if A.prize_mask else "none", os.path.basename(A.focal_mask) if A.focal_mask else "none")
    print(report(rows, S, G, header))
    if A.json:
        json.dump({"summary": S, "rows": rows, "plate": str(plate), "plateKind": kind, "capture": A.capture, "masks": masks},
                  open(A.json, "w", encoding="utf-8"), indent=1)
    return 1 if failures(G) else 0


if __name__ == "__main__":
    sys.exit(main())
