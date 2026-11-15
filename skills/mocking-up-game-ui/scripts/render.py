"""Render HTML mockups to PNG with headless Chrome (or Edge).

    py render.py <page.html | folder>... [--size 1280x720] [--transparent] [--out DIR]

Each page is rendered twice and accepted only when both renders are identical: headless Chrome
sometimes leaves unpainted tiles or misses a web font. Up to 5 tries per page. The PNG lands next
to the page unless --out is given. Set CHROME to use another browser binary.
"""
import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

CANDIDATES = [
    os.environ.get("CHROME"),
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    shutil.which("google-chrome"),
    shutil.which("chromium"),
    shutil.which("chrome"),
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
]


def browser() -> str:
    for c in CANDIDATES:
        if c and Path(c).exists():
            return c
    sys.exit("No Chrome/Chromium/Edge found. Set the CHROME environment variable to the browser binary.")


def shot(exe: str, page: Path, out: Path, w: int, h: int, transparent: bool, profile: str) -> bool:
    if out.exists():
        out.unlink()
    args = [exe, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--user-data-dir=" + profile,
            f"--window-size={w},{h}", f"--screenshot={out}"]
    if transparent:
        args.append("--default-background-color=00000000")
    # --virtual-time-budget waits for web fonts; on some pages it hangs, so fall back to --timeout
    for wait in ("--virtual-time-budget=6000", "--timeout=6000"):
        try:
            subprocess.run(args + [wait, page.resolve().as_uri()], capture_output=True, timeout=60)
        except subprocess.TimeoutExpired:
            continue
        if out.exists():
            return True
    return False


def digest(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def render(exe: str, page: Path, out: Path, w: int, h: int, transparent: bool, profile: str) -> bool:
    probe = out.with_name(out.stem + ".probe.png")
    try:
        for _ in range(5):
            if shot(exe, page, out, w, h, transparent, profile) and shot(exe, page, probe, w, h, transparent, profile):
                if digest(out) == digest(probe):
                    return True
        return False
    finally:
        if probe.exists():
            probe.unlink()


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("targets", nargs="+", help="HTML files, or folders whose *.html are all rendered")
    ap.add_argument("--size", default="1280x720", help="viewport WxH (default 1280x720; headless windows are at least ~500 px wide)")
    ap.add_argument("--transparent", action="store_true", help="transparent page background (for kit images)")
    ap.add_argument("--out", help="output folder (default: next to each page)")
    a = ap.parse_args()
    w, h = (int(v) for v in a.size.lower().split("x"))
    pages = []
    for t in a.targets:
        p = Path(t)
        pages += sorted(p.glob("*.html")) if p.is_dir() else [p]
    if not pages:
        sys.exit("no HTML pages found")
    exe = browser()
    profile = os.path.join(tempfile.gettempdir(), "mockup-render-profile")
    failed = 0
    for page in pages:
        out = (Path(a.out) if a.out else page.parent).resolve() / (page.stem + ".png")
        out.parent.mkdir(parents=True, exist_ok=True)
        ok = render(exe, page, out, w, h, a.transparent, profile)
        failed += not ok
        print(("ok   " if ok else "FAIL ") + str(out))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
