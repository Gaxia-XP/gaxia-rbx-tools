"""Grab frames of the Roblox Studio window for VFX look-dev captures (no mouse, no keyboard, no focus change).

The window is read with Win32 PrintWindow(PW_RENDERFULLCONTENT), the same call the Gaxia RBX Tools view tool uses,
so a covered Studio window still captures. A minimized window or a sleeping display gives blank frames: the
script reports that and stops. Frames are saved as PNG with their wall time in ms since the grab started.

    python grab.py --title "Tools Development" --seconds 12 --fps 12 --out DIR [--crop x0,y0,x1,y1] [--once] [--jpg]

--once saves a single full-window frame (to pick the viewport crop). --jpg writes JPEG (quality 90) instead of PNG:
about a tenth of the disk for long real-speed play tests; keep PNG for slow-motion look-dev frames. The timing of the effect comes from a
marker the Studio harness shows when it calls FxPlayer.play (see marker.py), not from this script.
"""
import argparse
import concurrent.futures
import ctypes
import json
import os
import sys
import time

import win32con
import win32gui
import win32ui
from PIL import Image

PW_RENDERFULLCONTENT = 2


def find_window(title: str) -> int:
    hits = []

    def cb(hwnd, _):
        if win32gui.IsWindowVisible(hwnd):
            t = win32gui.GetWindowText(hwnd)
            if t.startswith(title) and "Roblox Studio" in t:
                hits.append((hwnd, t))
        return True

    win32gui.EnumWindows(cb, None)
    if not hits:
        sys.exit(f"no visible window titled '{title} ... Roblox Studio' (is the place open?)")
    return hits[0][0]


def grab(hwnd: int) -> Image.Image:
    left, top, right, bottom = win32gui.GetWindowRect(hwnd)
    w, h = right - left, bottom - top
    hdc = win32gui.GetWindowDC(hwnd)
    src = win32ui.CreateDCFromHandle(hdc)
    mem = src.CreateCompatibleDC()
    bmp = win32ui.CreateBitmap()
    bmp.CreateCompatibleBitmap(src, w, h)
    mem.SelectObject(bmp)
    ok = ctypes.windll.user32.PrintWindow(hwnd, mem.GetSafeHdc(), PW_RENDERFULLCONTENT)
    info = bmp.GetInfo()
    raw = bmp.GetBitmapBits(True)
    img = Image.frombuffer("RGB", (info["bmWidth"], info["bmHeight"]), raw, "raw", "BGRX", 0, 1)
    win32gui.DeleteObject(bmp.GetHandle())
    mem.DeleteDC()
    src.DeleteDC()
    win32gui.ReleaseDC(hwnd, hdc)
    if not ok:
        raise RuntimeError("PrintWindow failed")
    return img


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--title", default="Tools Development")
    ap.add_argument("--seconds", type=float, default=10.0)
    ap.add_argument("--fps", type=float, default=12.0)
    ap.add_argument("--out", required=True)
    ap.add_argument("--crop", default=None, help="x0,y0,x1,y1 in window pixels")
    ap.add_argument("--once", action="store_true")
    ap.add_argument("--jpg", action="store_true")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    hwnd = find_window(a.title)
    if win32gui.IsIconic(hwnd):
        sys.exit("the Studio window is minimized: PrintWindow would give blank frames (ask the user to restore it)")
    crop = tuple(int(v) for v in a.crop.split(",")) if a.crop else None
    if a.once:
        img = grab(hwnd)
        p = os.path.join(a.out, "full.png")
        img.save(p)
        print(json.dumps({"saved": p, "size": img.size, "title": win32gui.GetWindowText(hwnd)}))
        return
    frames = []
    # PNG writing is most of a frame's cost: two writer threads at a light compression keep the grab loop on PrintWindow
    pool = concurrent.futures.ThreadPoolExecutor(max_workers=2)
    pending = []
    t0 = time.perf_counter()
    period = 1.0 / a.fps
    n = 0
    blank = 0
    while True:
        now = time.perf_counter() - t0
        if now > a.seconds:
            break
        img = grab(hwnd)
        if crop:
            img = img.crop(crop)
        ext = img.getextrema()
        if all(lo == hi for lo, hi in ext):
            blank += 1
        ms = int(round(now * 1000))
        if a.jpg:
            name = f"w{ms:06d}.jpg"
            pending.append(pool.submit(img.save, os.path.join(a.out, name), quality=90))
        else:
            name = f"w{ms:06d}.png"
            pending.append(pool.submit(img.save, os.path.join(a.out, name), compress_level=1))
        frames.append({"file": name, "wall_ms": ms})
        n += 1
        wait = (n * period) - (time.perf_counter() - t0)
        if wait > 0:
            time.sleep(wait)
    for f in pending:
        f.result()
    pool.shutdown()
    with open(os.path.join(a.out, "frames.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump({"title": win32gui.GetWindowText(hwnd), "crop": crop, "fps_target": a.fps, "frames": frames, "blank": blank}, f, indent=1)
    rate = n / max(a.seconds, 1e-6)
    print(json.dumps({"frames": n, "fps_real": round(rate, 1), "blank": blank, "out": a.out}))
    if blank == n:
        sys.exit("every frame is one flat colour: the display may be asleep (Studio stops drawing)")


if __name__ == "__main__":
    main()
