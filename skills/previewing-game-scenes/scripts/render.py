#!/usr/bin/env python3
"""Renders the pictures of a scene file made with kit.py.

  python render.py scene.py                      every picture, quick draft -> out/draft.jpg (one sheet to look at)
  python render.py scene.py arrival cave         only these
  python render.py scene.py --final              full size -> out/<picture>.png
  python render.py scene.py --size 1688x780      another shape (a phone); default 1600x900
  python render.py scene.py cave --view="90,-60,80>0,0,10"   the same scene from a free camera: what overlaps, floats, has a gap?
  python render.py --sheet sheet.json            captioned sheet for the owner -> sheet.png beside the JSON

sheet.json: {"title": "...", "pictures": [{"file": "out/arrival.png", "title": "...", "text": "..."}]}
Needs Python with Pillow and numpy, Blender 4.2+ (or BLENDER=path), and Chrome or Edge (or CHROME=path) for labels and sheets.
"""
import argparse, glob, html, json, os, shutil, subprocess, sys, tempfile, time
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
FONT = "'Leelawadee UI','Noto Sans Thai',Thonburi,'Segoe UI',Tahoma,sans-serif"


def find(env, names, globs):
    hit = os.environ.get(env) or next((p for p in map(shutil.which, names) if p), None)
    hit = hit or next((p for g in globs for p in sorted(glob.glob(g), reverse=True)), None)
    return hit or sys.exit(f'{names[0]} not found: set {env}=<path to the program>')


def blender():
    return find('BLENDER', ['blender'], ['C:/Program Files/Blender Foundation/Blender*/blender.exe', '/Applications/Blender*.app/Contents/MacOS/Blender'])


def chrome():
    return find('CHROME', ['google-chrome', 'chromium', 'chrome', 'msedge'], [
        'C:/Program Files*/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        'C:/Program Files*/Microsoft/Edge/Application/msedge.exe'])


def shoot(body, w, h, out, base):
    """HTML -> PNG. Chrome places Thai and other scripts correctly; Pillow often does not."""
    page = os.path.join(base, '_page.html')
    with open(page, 'w', encoding='utf-8') as f:
        f.write(f'<!doctype html><meta charset=utf-8><style>body{{margin:0;font-family:{FONT}}}</style>{body}')
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        subprocess.run([chrome(), '--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', f'--user-data-dir={tmp}',
                        f'--window-size={w},{h + 200}', '--virtual-time-budget=4000', f'--screenshot={out}',
                        'file:///' + page.replace('\\', '/').lstrip('/')], check=True, capture_output=True)
    os.remove(page)
    Image.open(out).convert('RGB').crop((0, 0, w, h)).save(out)


def finish(raw, out):
    """Soft bloom on the bright, coloured spots, then the labels."""
    im = Image.open(raw).convert('RGB'); k = im.width / 1600
    a = np.asarray(im, float) / 255; mx, mn = a.max(2, keepdims=True), a.min(2, keepdims=True)
    hot = Image.fromarray((a * np.clip((mx - .8) / .2, 0, 1) * np.clip((mx - mn) * 2, 0, 1) * 255).astype('uint8'))
    g = sum(w * np.asarray(hot.filter(ImageFilter.GaussianBlur(r * k)), float) / 255 for r, w in ((6, .16), (20, .14)))
    Image.fromarray(((1 - (1 - a) * (1 - g)) * 255).astype('uint8')).save(out)
    with open(raw + '.json', encoding='utf-8') as f: tags = json.load(f)
    if not tags:
        return
    f = max(13, 26 * k)
    px = lambda p: (p[0] * im.width, p[1] * im.height)
    pins = ''.join('<line x1="{}" y1="{}" x2="{}" y2="{}" stroke="#fff" stroke-width="{}"/><circle cx="{}" cy="{}" r="{}" fill="{}" stroke="#fff" stroke-width="{}"/>'.format(
        *px(t['at']), *px(t['pin']), f * .12, *px(t['pin']), f * .3, t['color'], f * .12) for t in tags if 'pin' in t)
    spans = f'<svg style="position:absolute;inset:0" width="{im.width}" height="{im.height}">{pins}</svg>' + ''.join(
        f'<div style="position:absolute;left:{t["at"][0] * 100}%;top:{t["at"][1] * 100}%;transform:translate(-50%,calc(-50% + {t["shift"] * f * 1.3}px));background:{t["color"]};color:#fff;font-weight:700;'
        f'font-size:{f}px;padding:{f * .25}px {f * .5}px;border:2px solid #fff;border-radius:{f * .4}px;white-space:nowrap">{html.escape(t["text"])}</div>' for t in tags)
    shoot(f'<div style="position:relative;width:{im.width}px;height:{im.height}px;overflow:hidden"><img src="{os.path.basename(out)}" style="width:100%">{spans}</div>',
          im.width, im.height, out, os.path.dirname(out))


def render(scene, names, size, final, view=''):
    out = os.path.join(os.path.dirname(os.path.abspath(scene)), 'out'); os.makedirs(out, exist_ok=True)
    exe, env = blender(), {**os.environ, 'PYTHONPATH': HERE, 'PYTHONDONTWRITEBYTECODE': '1'}

    def blend(*args):
        r = subprocess.run([exe, '-b', '--factory-startup', '--python-use-system-env', '--python-exit-code', '1', '-P', os.path.abspath(scene), '--', *map(str, args)],
                           env=env, capture_output=True, text=True, encoding='utf-8', errors='replace')
        if r.returncode:
            sys.exit(f'{args[0]}: Blender stopped\n' + '\n'.join((r.stdout + r.stderr).splitlines()[-18:]))
        return r.stdout

    every = json.loads(next(l for l in blend('?', '', 1, 1, *size, '').splitlines() if l.startswith('PICTURES '))[9:])
    bad = [n for n in names if n not in every]
    if bad:
        sys.exit(f'no picture {bad}; the file has {every}')
    done = []
    for n in names or every:
        t = time.time(); raw = os.path.join(out, f'_{n}.png'); png = os.path.join(out, f'{n}.png' if final else f'_{n}.draft.png')
        log = blend(n, raw, 1 if final else .5, 64 if final else 16, *size, view)
        finish(raw, png); os.remove(raw); os.remove(raw + '.json'); done.append((n, png))
        print(f'{n}: {time.time() - t:.0f} s', *[l[5:] for l in log.splitlines() if l.startswith('INFO ')], flush=True)
    if final:
        print('wrote', *[p for _, p in done], sep='\n  ')
        return
    w, h, bar = 800, round(800 * size[1] / size[0]), 22; cols = min(2, len(done))
    s = Image.new('RGB', (w * cols, (h + bar) * -(-len(done) // cols))); d = ImageDraw.Draw(s)
    for i, (n, p) in enumerate(done):
        x, y = i % cols * w, i // cols * (h + bar)
        with Image.open(p) as im: s.paste(im.convert('RGB').resize((w, h)), (x, y + bar))
        d.text((x + 6, y + 5), n, fill='white'); os.remove(p)
    s.save(os.path.join(out, 'draft.jpg')); print('look at', os.path.join(out, 'draft.jpg'))


def sheet(path):
    with open(path, encoding='utf-8') as f: j = json.load(f)
    base = os.path.dirname(os.path.abspath(path)); cells = ''; ratio = []
    for i, p in enumerate(j['pictures']):
        wide = i == len(j['pictures']) - 1 and i % 2 == 0          # an odd last one spans the sheet
        with Image.open(os.path.join(base, p['file'])) as im: ratio.append(im.height / im.width * (2 if wide else 1))
        cells += (f'<div style="{"grid-column:1/-1" if wide else ""}"><img src="{html.escape(p["file"])}" style="width:100%;display:block;border-radius:16px"><p style="margin:14px 4px 0;font-size:34px;font-weight:700">'
                  f'{html.escape(p["title"])} <span style="font-weight:400;font-size:25px;color:#d4ddf5">{html.escape(p.get("text", ""))}</span></p></div>')
    w, h = 2000, 160 + sum(round(960 * max(ratio[i:i + 2])) + 170 for i in range(0, len(ratio), 2)); out = os.path.join(base, 'sheet.png')
    shoot(f'<body style="background:#16203f;color:#fff;width:{w}px"><h1 style="margin:0;padding:28px 28px 0;font-size:52px">{html.escape(j.get("title", ""))}</h1>'
          f'<div style="display:grid;grid-template-columns:1fr 1fr;gap:28px;padding:28px">{cells}</div>', w, h, out, base)
    im = Image.open(out).convert('RGB'); a = np.asarray(im); last = int(np.where((a != a[-1, -1]).any(2).any(1))[0][-1])
    im.crop((0, 0, w, min(h, last + 29))).save(out); print('wrote', out)


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('scene', nargs='?'); ap.add_argument('pictures', nargs='*'); ap.add_argument('--final', action='store_true')
    ap.add_argument('--size', default='1600x900'); ap.add_argument('--view', default=''); ap.add_argument('--sheet')
    a = ap.parse_args()
    if a.sheet: sheet(a.sheet)
    elif a.scene: render(a.scene, a.pictures, [int(v) for v in a.size.lower().split('x')], a.final, a.view)
    else: ap.error('give a scene file or --sheet')
