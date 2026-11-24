"""protex: our own VFX textures, drawn from signed distance fields (PLAYBOOK 2).

    import protex                         # with scripts/ on sys.path
    from protex import core as px         # the drawing layer: Canvas, SDFs, toon(), erosion, sheet(), save()
    protex.load_families()                # imports the family modules (soft, line, sticker, ...)
    tex = protex.build("soft.puff_pop", seed=3)

Family modules register generators with @protex.generator; `python scripts/protex/cli.py list`
shows them. Never trace or ship library pixels or ids: learn from the numbers only.
"""
import sys

sys.dont_write_bytecode = True       # the skill folder syncs over Google Drive: no __pycache__

from . import core  # noqa: E402
from .core import (  # noqa: E402,F401
    Canvas, Tex, Toon, Key, Generator, MarginError,
    generator, build, get, generators, load_families,
    toon, palette, rim_fraction, rim_plan, twin_spec, silhouette,
    plan, sheet, cells, layout_for, save, preview, strip, load_plate,
    darkest_shade, thickness, hero_toon, weighted_share, t2_fit, t2_estimate, outline_frame, outline_file,
    union_exact, clean, drop_moons, stroke, win_min, win_slices, share_solver, lo_shift, solve_area, drawn_px,
    rim_px, convex_polygon, plate_crop, baked_hues,
)

__all__ = ["core", "Canvas", "Tex", "Toon", "Key", "Generator", "MarginError", "generator", "build", "get",
           "generators", "load_families", "toon", "palette", "rim_fraction", "rim_plan", "twin_spec", "silhouette",
           "plan", "sheet", "cells", "layout_for", "save", "preview", "strip", "load_plate",
           "darkest_shade", "thickness", "hero_toon", "weighted_share", "t2_fit", "t2_estimate", "outline_frame",
           "outline_file", "union_exact", "clean", "drop_moons", "stroke", "win_min", "win_slices", "share_solver",
           "lo_shift", "solve_area", "drawn_px", "rim_px", "convex_polygon", "plate_crop", "baked_hues"]
