"""Render every SVG in a folder to a PNG with alpha, at the svg's own width and height.

    py render_assets.py [folder]        (default: this folder; needs Pillow and Chrome, Chromium or Edge)

All files go through one browser page and are cropped apart, because a headless window can't be
smaller than about 500 px. Set CHROME to use another browser binary.
"""
import re
import sys
import tempfile
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "mocking-up-game-ui" / "scripts"))
from render import browser, render  # noqa: E402

CELL = 256  # px per file on the shared page; also the largest size this script renders
COLS = 4


def main() -> None:
    folder = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parent).resolve()
    svgs = sorted(folder.glob("*.svg"))
    if not svgs:
        sys.exit(f"no .svg files in {folder}")
    cells, sizes = [], []
    for i, svg in enumerate(svgs):
        head = re.search(r"<svg[^>]*>", svg.read_text(encoding="utf-8")).group(0)
        w, h = (int(re.search(rf'\b{side}="(\d+)"', head).group(1)) for side in ("width", "height"))
        if max(w, h) > CELL:
            sys.exit(f"{svg.name} is {w}x{h}; at most {CELL}x{CELL}")
        sizes.append((w, h))
        cells.append(f'<img src="{svg.as_uri()}" style="position:absolute;left:{i % COLS * CELL}px;top:{i // COLS * CELL}px">')
    height = max(512, -(-len(svgs) // COLS) * CELL)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        page, shot = Path(tmp) / "page.html", Path(tmp) / "page.png"
        page.write_text("<!doctype html><body style='margin:0'>" + "".join(cells), encoding="utf-8")
        if not render(browser(), page, shot, COLS * CELL, height, True, str(Path(tmp) / "profile")):
            sys.exit("the browser render failed")
        sheet = Image.open(shot).convert("RGBA")
    for i, (svg, (w, h)) in enumerate(zip(svgs, sizes)):
        x, y = i % COLS * CELL, i // COLS * CELL
        sheet.crop((x, y, x + w, y + h)).save(svg.with_suffix(".png"))
        print(svg.with_suffix(".png").name, f"{w}x{h}")


if __name__ == "__main__":
    main()
