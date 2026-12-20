"""Compare PNG images or 3 x 2 turnarounds without resampling the source images."""

import argparse
from base64 import b64encode
from html import escape
from pathlib import Path
from struct import unpack


def figure(path, label, sheet):
    data = path.read_bytes()
    if len(data) < 33 or data[:16] != b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR":
        raise ValueError(f"{path} is not a PNG")
    w, h = unpack(">II", data[16:24])
    if not w or not h:
        raise ValueError(f"{path} has invalid dimensions")
    if sheet and (w % 3 or h % 2):
        raise ValueError(f"{path} needs three equal columns and two equal rows")
    if sheet:
        w, h = w // 3, h // 2
    src = b64encode(data).decode("ascii")
    title = escape(f"{label} · {path.stem}")
    return (
        f"<figure><figcaption>{title}</figcaption>"
        f'<div style="aspect-ratio:{w}/{h}">'
        f'<img alt="{title}" src="data:image/png;base64,{src}"></div></figure>'
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference", type=Path)
    parser.add_argument("current", type=Path)
    parser.add_argument(
        "--sheet", action="store_true", help="all images use the same 3 x 2 grid"
    )
    parser.add_argument("--previous", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.out.suffix.lower() != ".html":
        parser.error("--out must end in .html")
    sheets = [(args.reference, "Reference")]
    if args.previous:
        sheets.append((args.previous, "Previous"))
    sheets.append((args.current, "Candidate"))
    try:
        cards = "".join(figure(path, label, args.sheet) for path, label in sheets)
        with args.out.open("x", encoding="utf-8") as file:
            file.write(
                PAGE.replace(
                    "<!--mode-->", "sheet" if args.sheet else "single"
                ).replace("<!--cards-->", cards)
            )
    except (ValueError, OSError) as error:
        parser.error(str(error))
    print(args.out.resolve())


PAGE = """<!doctype html><html lang="en" class="<!--mode-->">
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Reference comparison</title>
<style>
*{box-sizing:border-box}body{font:16px/1.5 "Leelawadee UI",sans-serif;background:#f9f9fc;color:#282631;margin:3vw}
nav,section{display:flex;gap:12px}nav{flex-wrap:wrap;margin-bottom:22px}
button{border-radius:24px;padding:7px 16px;background:white;color:inherit;font:inherit;border:1px solid #cdcbd5;cursor:pointer}
button[aria-pressed=true]{background:#77224b;color:white}figure{margin:0;flex:1;min-width:0}
figcaption{font-weight:bold;overflow-wrap:anywhere;margin-bottom:8px}
div{overflow:hidden;border-radius:12px;background:#e9ebf2}
img{display:block;width:100%}.single nav{display:none}.sheet img{width:300%;transform:translate(var(--x,0%),var(--y,0%))}
@media(max-width:720px){section{display:block}figure{margin-bottom:18px}}
</style>
<nav aria-label="Choose view"><button>Three-quarter</button><button>Side</button>
<button>Front</button><button>Top</button><button>Underside</button><button>Rear</button></nav>
<section><!--cards--></section>
<p>Original framing. Check scale and camera angle before comparing proportions.</p>
<script>
const views = document.querySelectorAll('button')
const panel = document.querySelector('section')
function show(i) {
  panel.style.setProperty('--x', -100 * (i % 3) / 3 + '%')
  panel.style.setProperty('--y', i >= 3 ? '-50%' : '0%')
  views.forEach((b, j) => b.setAttribute('aria-pressed', j === i))
}
views.forEach((b, i) => b.onclick = () => show(i))
show(0)
</script></html>"""


if __name__ == "__main__":
    main()
