#!/usr/bin/env python3
"""protex CLI: list and build our registered texture generators.

    python scripts/protex/cli.py list [--family soft] [--json]
    python scripts/protex/cli.py build soft.puff_pop --out puff.png [--seed 3 --size 256 ...] [--sidecar]
    python scripts/protex/cli.py pack path/to/pack.json [--only a.png b.png]
    python scripts/protex/cli.py rim 0.8                     (PLAYBOOK 0.6 rim plan for a Size in studs)
    python scripts/protex/cli.py layout 0.5 0.8 [--timescale 1] (T6 grid and fps for a Lifetime range)

Every command takes --load FILE.py (repeatable) to register generators from a module outside the
package (a family under development). Generator parameters become typed flags from their defaults
(tuples, lists and dicts as JSON). `pack` is vfxtex.py pack (one code path, one manifest.json): a spec
entry names "gen": "protex:<family>.<name>" (or a vfxtex generator), and the manifest keeps decalId /
imageId while the sha1 matches, stale_ids otherwise.
"""
from __future__ import annotations

import argparse
import inspect
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True       # the skill folder syncs over Google Drive: no __pycache__

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from protex import core  # noqa: E402
else:
    from . import core  # noqa: E402

def _value(text, default):
    if isinstance(default, bool):
        return text
    if isinstance(default, (int, float)) and not isinstance(default, bool):
        return type(default)(text)
    if isinstance(default, str):
        return text
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return text


def _gen_parser(g):
    p = argparse.ArgumentParser(prog=f"cli.py build {g.key}", description=g.doc)
    for name, prm in g.params.items():
        if prm.kind in (prm.VAR_KEYWORD, prm.VAR_POSITIONAL):
            continue
        flag = "--" + name.replace("_", "-")
        d = prm.default
        if d is inspect.Parameter.empty:
            p.add_argument(flag, dest=name, required=True, help="required (JSON for lists and dicts)")
        elif isinstance(d, bool):
            p.add_argument(flag, dest=name, default=d, action=argparse.BooleanOptionalAction)
        else:
            p.add_argument(flag, dest=name, default=d, type=lambda s, d=d: _value(s, d), help=f"default {d!r}")
    return p


def cmd_list(args):
    rows = core.generators(args.family)
    if args.json:
        print(json.dumps([{"key": g.key, "family": g.family, "lint": g.lint, "layout": g.layout, "mode": g.mode,
                           "roles": list(g.roles), "signature": str(inspect.signature(g.fn)),
                           "doc": g.doc.splitlines()[0] if g.doc else ""} for g in rows], indent=1))
        return 0
    if not rows:
        print("no generators registered" + (f" for family {args.family}" if args.family else ""))
        return 0
    for g in rows:
        print(f"{g.key}{inspect.signature(g.fn)}  [{g.lint}, {g.layout}, {g.mode}]"
              + (f"  roles: {', '.join(g.roles)}" if g.roles else ""))
        if g.doc:
            print("    " + g.doc.splitlines()[0])
    return 0


def cmd_build(args, rest):
    g = core.get(args.key)
    kw = vars(_gen_parser(g).parse_args(rest))
    tex = g(**kw)
    meta = core.save(tex, args.out, gen=tex.meta.get("gen"), sidecar=args.sidecar)
    w, h = meta["size"]
    print(f"{args.out}: {w}x{h} {meta['kind']} layout {meta['layout']} mode {meta['mode']} "
          f"tint {meta['tint']} lint {meta['lint']}")
    return 0 if meta["border_ok"] else 1


def build_pack(spec_path, only=None):
    """vfxtex.py pack, the one pack command (lead decision 2026-09-29): the same code path, so both commands write
    the same manifest.json (gen "protex:<family>.<name>", size, bytes, sha1, kind, layout, mode, tint, lint, hues,
    check, decalId/imageId kept while the sha1 matches, stale_ids otherwise). Generators registered with --load are
    in the shared protex registry, so the pack sees them. Returns (manifest, number of textures that fail vfxcheck
    or reach the border ring)."""
    scripts = str(Path(__file__).resolve().parents[1])
    if scripts not in sys.path:
        sys.path.insert(0, scripts)
    import vfxtex
    return vfxtex.build_pack(spec_path, only)


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0], formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--load", action="append", default=[], help="register generators from this .py file")
    sub = ap.add_subparsers(dest="cmd", required=True)
    ls = sub.add_parser("list", help="registered generators and their parameters")
    ls.add_argument("--family")
    ls.add_argument("--json", action="store_true")
    ls.add_argument("--load", action="append", default=[], dest="load2")
    b = sub.add_parser("build", help="build one texture: build KEY --out FILE [generator flags]")
    b.add_argument("key")
    b.add_argument("--out", required=True)
    b.add_argument("--sidecar", action="store_true", help="also write <out>.json")
    b.add_argument("--load", action="append", default=[], dest="load2")
    pk = sub.add_parser("pack", help="build a pack spec and its manifest.json")
    pk.add_argument("spec")
    pk.add_argument("--only", nargs="*", default=None)
    pk.add_argument("--load", action="append", default=[], dest="load2")
    rp = sub.add_parser("rim", help="PLAYBOOK 0.6 rim plan for a particle Size (studs)")
    rp.add_argument("size", type=float)
    lp = sub.add_parser("layout", help="T6 flipbook grid and fps for a Lifetime range")
    lp.add_argument("life", type=float, nargs="+")
    lp.add_argument("--timescale", type=float, default=1.0)
    args, rest = ap.parse_known_args(argv)
    if rest and args.cmd != "build":
        ap.error(f"unrecognized arguments: {' '.join(rest)}")
    try:
        if args.cmd == "rim":
            print(json.dumps(core.rim_plan(args.size), indent=1))
            return 0
        if args.cmd == "layout":
            print(json.dumps(core.layout_for(args.life[0], args.life[-1], args.timescale), indent=1))
            return 0
        core.load_families(args.load + getattr(args, "load2", []))
        if args.cmd == "list":
            return cmd_list(args)
        if args.cmd == "build":
            return cmd_build(args, rest)
        if not Path(args.spec).is_file():
            raise ValueError(f"pack spec not found: {args.spec}")
        _, bad = build_pack(args.spec, args.only)
        if bad:
            print(f"{bad} texture(s) fail vfxcheck or reach the border ring", file=sys.stderr)
        return 1 if bad else 0
    except (ValueError, KeyError, TypeError, OSError, core.MarginError) as e:
        msg = str(e).strip("'\"").splitlines()
        ap.error(f"{type(e).__name__}: {msg[0] if msg else ''}")


if __name__ == "__main__":
    sys.exit(main())
