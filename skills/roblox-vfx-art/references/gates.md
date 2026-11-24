# Texture gates: every number, how it is measured, which tool checks it

Every threshold lives in `scripts/gates.py` (T, PX) or `scripts/protex/fxmeasure.py` (R1, R2). This file
quotes them. Never edit a threshold, a token or a plate to make a texture pass: fix the drawing, or stop
and report the gate, the value, the limit and the options.

Evidence tags come from the PLAYBOOK (the reference-library study): [M] catalog properties, [S] booth
captures, [A] flipbook atlases, [L] library meshes, [E] engine fact, **[I] inferred** and **[Choice] our
own choice**. [I] and [Choice] numbers are provisional: they hold until a Studio check
(`studio-checks.md`) or our own captures confirm them, and a report that leans on one says so.

## Contents
1. Reading results and exit codes
2. Which gates run on which texture
3. Hygiene gates T0-T17 (`vfxcheck.py textures`)
4. The PX group (PLAYBOOK T1-T7 on the texture's own pixels)
5. PX.rimPx and the dark-edge plan (T4)
6. T3 taper for strokes
7. R1 sky read, R1.frames, and R2 on the dim plate
8. LOOK.1-4 board questions
9. Hand-off gates H1-H8
10. Retired and superseded gates
11. What the tools cannot measure

## 1. Reading results and exit codes

- Each row prints `PASS`, `FAIL`, `NOT RUN` (an input it needs is missing) or `n/a` (with the reason).
  A `CHECK` row is a recipe-side fact the texture cannot prove (a decay sheet's Size-curve pin, a dark
  edge the tool could not find): copy it into the hand-off for roblox-vfx-compose.
- `NEAR <file> <gate> <value>/<limit>`: a passing value within 10 % of its limit. Copy every NEAR line.
- The last line is `<n> checked, <m> with failures, <k> near-misses`. Read failures from that line and
  from rows that start with `FAIL`; the limit text of a passing PX.rimPx row contains the word FAIL.
- Exit codes (`vfxcheck.py`, `vfxtex.py pack`): **0** pass; **1** a gate failed or nothing was checked;
  **2** a usage or input error (bad JSON, unknown generator or argument, a protex entry with `ramp` or
  `color`); **3** nothing failed but a row is NOT RUN. 3 is never a pass.
- After exit 2 from `pack`, no manifest is written: a `vfxcheck` run on that folder judges without the
  pack's `measure` values and its rows are not valid. Fix the pack first.
- `fxmeasure.py` exits 1 when any row fails. `recipe2luau.py` exits 3 when it refuses (H4).

## 2. Which gates run on which texture

| Texture | Gates |
|---|---|
| protex (manifest `gen` "protex:...") | T0-T17 with the notes below, plus the PX group |
| legacy `vfxtex.py` generator | T0-T17 only. Legacy generators made the rejected v1 look: never use one for new art |

The PX group judges the texture at the settings it ships at: the chunks the generator writes into the
PNG, overridden by the pack entry's `measure` object (`grid`, `kind`, `life`, `timescale`, `tint`,
`axis`, `cells`, `size`, `twin`). **Every pack entry sets three of them**:

- `life` = the card's Lifetime range, or PX.T6.fps judges the generator's default Lifetime;
- `size` = the card's peak Size, or PX.rimPx judges the generator's default (and prints `n/a: no
  declared Size` for line generators whose `size_studs` defaults to None);
- `twin` = the twin's SizeScale when the sidecar declares a twin, or PX.rimPx prints `CHECK: no dark
  edge found` (the pack writes no sidecar, so a declared twin is invisible to it).

## 3. Hygiene gates T0-T17 (`vfxcheck.py textures DIR`)

| Gate | Pass when | On protex textures |
|---|---|---|
| T0 manifest | the PNG's sha1 equals its manifest entry's; the manifest equals `vfxtex.py pack` output of its spec | runs |
| T1 size | every side a power of two 8-1024; sprites and flipbooks square | runs |
| T2 border | alpha 0 in a ring of max(2 px, 3 % of the side) per cell; strips only across their width | runs |
| T3 span | content bbox 0.45-0.90 of the canvas | the 0.90 cap is replaced by PX.margin <= 0.96 |
| T4 edges | <= 10 % of edge steps jump from <= 2/255 to >= 253/255 alpha in one pixel | runs |
| T5 fringe | at mips 2, 4, 8 ... cell/8, <= 1 % of edge blocks come out > 0.2 luma darker than a fully bled copy; straight alpha | runs, not recalibrated for ink bodies: `line.sugar_streak` spindle (grey) and lens fail it today (`family-line.md` 12) |
| T6 grey | tint textures: channel spread <= 6/255; colour textures list their hues | runs (the pack records the hues) |
| T7 flipbook | registration <= 0.08 of the cell, no empty frame, plus the v1 timeline rules | timeline part replaced by PX.T5 and PX.T6.fps |
| T8 seam | strips wrap: the wrap step <= 2 x the mean row step + 1/255 | runs (also PX.T8.seam) |
| T9 bytes | file <= 1 MiB | runs |
| T10 detail | prints the thinnest feature as a share of the side | printed, never counted |
| T11, T15, T16 | legacy families `sparkle`, `rays`, `ring` | n/a |
| T12 glow | opaque core <= 20 % of the radius; alpha 0 by 90 % of the half side | kind `glow` only |
| T13 magnify | display px / cell px <= 2.0 | recipe-side; retired in compose |
| T14 frame 0 | frame 0 >= 20 % of the largest frame | retired: PX.T5.frame0 |
| T17 ray fade | legacy family `rays` | retired: curved rays are legal |

## 4. The PX group (PLAYBOOK T1-T7 on the texture's own pixels)

`scripts/protex/measure.py` computes these; `vfxcheck.py textures` prints them as `PX.<id>`. Thresholds
were calibrated on 76 library atlases: all 12 pro crisp sheets pass T1, T2 and T5, all 8 weak ones fail.

| Row | Pass when | Tag |
|---|---|---|
| PX.settings | n/a row: the grid, kind, sheet type (pop, decay, loop, variant, single), used frames and Lifetime it judged at | - |
| PX.T1.edgeRise | 10-90 % alpha rise across the core edge <= 2 % of the span | [Choice] |
| PX.T1.solidCore | n(alpha >= 0.8) / n(alpha >= 0.5) >= 0.75 | [A] |
| PX.T1.haloExtent | kind haloed: the halo (alpha 0.1-0.5) reaches <= 20 % of the span past the core | [A] |
| PX.T2.bandTop | the modal value +- 0.06 holds >= 0.60 of the peak core | [A] |
| PX.T2.band3 | three bands hold >= 0.88 | [A] |
| PX.T2.nearWhite | all channels > 235 on <= 0.10 of the visible px (`tint` for a grey sheet) | [A] |
| PX.ink | ink (luma <= 0.35) holds <= **0.45** of the solid px (alpha >= 0.5) on **every used frame** whose area is >= 0.1 of the peak. N/A: kinds soft, ink, strip and edge files (`part` rim or outline) | [Choice, g2r2] |
| PX.T5.peakEarly | pop and decay: the peak by sheet fraction <= 0.5 and 80 % of the peak by <= 0.35 | [A] |
| PX.T5.frame0 | pop: frame 0 <= 0.20 of the peak area. Decay: CHECK row, the card's Size curve must pin it (first visible Size <= 1/3 of the peak, TM1). Neither: FAIL | [A] |
| PX.T5.erodeNotFade | at the first post-peak frame <= 30 % of the peak area, the covered px keep >= 0.75 of their peak value | [A] |
| PX.T5.decaySpan | the decay spans >= 0.45 of the used frames | [A] |
| PX.T5.iou | consecutive frames overlap by IoU 0.15-0.90 | [A] |
| PX.T5.lastSmall | the last used frame covers <= 0.30 of the peak | [A] |
| PX.T5.loopCV / loopMotion | loop: coverage CV <= 0.20; consecutive IoU <= 0.90 | [A]; 0.90 [Choice] |
| PX.T6.fps | frames / (Lifetime / TimeScale) within 16-60 at both Lifetime ends | 60 cap [Choice] |
| PX.T7.proxy | T1 and T2 pass and the extent is < 0.99 (no clipped edge) | [A] |
| PX.margin | largest frame's extent <= 0.96 of the half-cell | [Choice] |
| PX.T8.seam | strips wrap (factor 2.0) | - |
| PX.rimPx | section 5 | [Choice] |

**PX.ink** [Choice, from the four g2r2 look judgements]: the dark part is an edge, never the body. T2
alone passed sheets that were 0.65-0.81 ink (ink is a flat band too) and every judge read them as ink,
not candy. A FAIL names its three fixes: a thinner line (the generators hold it to `core.LINE_CAP` 0.30
of the local half-thickness), a bigger Size, or a twin. Targets by family: bits 0.30-0.36, glints and
streaks 0.20-0.28, swoosh 0.26-0.34, rings 0.34-0.41, puffs <= 0.36 on every frame.

Empty edge frames (first or last frame <= 0.02 of the peak area, compose U2.3) are printed as
`edgeFrames` for compose's birth and death check; they are not a texture fail.

**Kinds** (combine with commas): `crisp` all gates; `haloed` T1 on the core, halo extent checked; `ink`
dark-filled shapes by design (a hole, a silhouette, the crackle's black lightning: PX.ink n/a); `soft` T1,
T2 and rimPx n/a; `loop` T5 loop rule; `variant` T5 n/a, rimPx counts
the thinnest pose; `strip` seam and axis, rimPx n/a; `stroke` adds T3.taper. Each generator records its
kind; the family files list them.

## 5. PX.rimPx and the dark-edge plan (T4)

A sprite is drawn about **2 x Size** studs wide [S; Studio check S7.2]: 44.8 x Size px at gameplay
(22.4 px per stud), 22.8 x Size on phone_small. **Target: a dark edge >= 2 px at gameplay**
(rim >= max(2-3 % of the frame, 2 / (44.8 x Size))) [Choice]. `python $S/protex/cli.py rim SIZE` prints
the plan (mode, rim fraction, px at both distances, twin edge).

**PX.rimPx** [Choice, lead decision 2026-09-29] measures the edge the file really has:

- The edge is, in this order: an `X_rim.png` or `X_outline.png` file beside `X.png`; else the baked
  dark band (luma <= 0.35 inside alpha >= 0.5, joined to the outline, on >= 0.5 of it); else the twin
  declared by `measure.twin` or `--twin`.
- Width = 2 x mean(EDT - 0.5) over the band; screen px = texture px x 2 x Size x 22.4 / cell px.
- **FAIL under 1.0 px at gameplay** unless a 1.2-1.35x twin is declared. 1.0-2.0 px passes: write
  "under the 2 px target" beside it in the report. The phone value is printed, not judged.
- `n/a` without a declared Size, for kind soft and for strips. `CHECK` when no edge is found: either
  the layer is a support layer by design (say so) or the twin was not declared (fix the pack entry).

| Size | Drawn px gameplay / phone | Minimum baked rim | 1.3x twin edge gameplay / phone |
|---|---|---|---|
| 0.3 | 13 / 7 | 15 % (no bit fits: draw bits for Size >= 0.7) | 2.0 / 1.0 |
| 0.5 | 22 / 11 | 9 % | 3.4 / 1.7 |
| 0.8 | 36 / 18 | 5.6 % | 5.4 / 2.7 |
| 1.0 | 45 / 23 | 4.5 % | 6.7 / 3.4 |
| 1.5 | 67 / 34 | 3.0 % | 10 / 5.1 |
| 2.4 | 108 / 55 | 1.9 % | 16 / 8.2 |

**The line rule** (g2r2; `core.cap_line`, `core.INK_LINE_PX`, `core.LINE_CAP`): a baked ink line is
`min(the px the Size needs, 0.30 x the local half-thickness)`. A fat part keeps its full line; a thin
part (an arm, a tip, a neck, a small bit) keeps 0.70 of its width in colour. Where the held line would
be under about 1 texture px it stops, so no dark anti-aliasing bleeds into the mips (T5 fringe). The
generator **refuses** a shape the line would eat at the Size and names the Size that works.

**Mechanisms** (the generator picks from the Size; its sidecar says which):

1. **Baked ink line** where the Size allows it under PX.ink and the T2 cap (`dark_edge` in the sidecar).
   Bits (`edge.mode` `bit_line`): 1.12 drawn px at gameplay. Minimum Sizes: heart and gumdrop 0.5; dot,
   square, strip 0.6-0.65; sprinkle, curl, wrapped candy 0.7; the star piece 0.8; the star variant
   sheet 1.0. Bits spread at random, so they never take a twin: they take a bigger Size.
2. **Same-file twin**: the same texture, same frames, tinted dark, SizeScale 1.2-1.35, behind the lit
   layer, **peak opacity 0.5-0.8** (compose U7.3 [Choice]; previews use 0.65). Works on centred convex
   shapes (twinkles, the star). The lit-first twinkle and streak declare it wherever their line is under
   1 px: write its SizeScale into the pack entry as `measure.twin`, or PX.rimPx fails. On eroding sheets
   it reads as a lopsided drop shadow and fails R1.frames (section 7).
3. **Under-copy** (`line.ribbon_swoosh` only; sidecar `twin.role` under-copy): the same sheet in the
   darkest shade at SizeScale **1.04-1.08**, ZOffset -0.2, peak opacity 0.8, emitted with the lit arc. A
   1.2x copy of an arc is a detached second arc. It is not a rimPx twin; the baked line is the edge.
4. **Rim layer file**: a flat silhouette to tint ink, same Size, ZOffset -0.05 (only the grey
   `line.candy_star` with a baked rim: `part='rim'`).

**Dark bodies are retired** (bits, needle, streak, swoosh, wisp were ink round a colour core; measured
0.65-1.00 ink). Only `line.sugar_crackle style='ink'` stays one, by design (black lightning, Mythic,
<= 0.2 s): its kind carries `ink`.

Twin colour: ink **#0B0820**, the hue's darkest shade, or grape; never #000000. **Outline files are
retired** in the soft and line families (`edge='outline'`, `part='outline'` and `outline_px` are
refused): an outline under 1 px vanished and one around every strand read as clip art.

## 6. T3 taper for strokes

Rings, swirls, slashes, crackle and wisps taper: P90 stroke width >= **2.0 x** the median [L]. Run
`python $S/protex/measure.py png FILE --kind <its kind>,stroke` and read `T3.taper`. Measured at
defaults (2026-10-02): `line.swirl` 2.92, `line.wisp` 3.58, `line.ribbon_swoosh` 2.4,
`line.sugar_crackle` 2.93 (kind haloed,variant,stroke): all PASS.

T3.taper is **n/a** for three shapes; do not add `stroke` to their kind. Rays use their own spread
rule (widths vary >= 2.5 x, 3-4 length classes, coverage <= 0.20-0.25 at mid-radius). The sticker rings
are constant bands at their peak frame by design (`frosting_ring` 1.17, `pop_ring` 1.38): their taper
is their thinning over time (PX.T5).

Glint arms: <= 4 % of the span wide a quarter of the way out, tips to 1 px, the two axes 1.2-1.5 x
apart [S]. Streaks: aspect 15-30:1, lens lines >= 90:1, along +X [S; Studio check S7.5].

## 7. R1 sky read, R1.frames, and R2 on the dim plate

R1 is PLAYBOOK R1 as `fxmeasure.py` prints it. **Mode B**: the focal silhouette's perimeter lies within
2 px of a dark band >= 2 px wide (3:1 and >= 60 L under the plate) on **outline continuity >= 0.60**
[Choice; Studio check S7.19]; median saturation S >= 0.35 unless the focal is pale or neutral
(`neutral`); focal near-white <= 0.10. Mode A (dark bodies): dL >= 56 and darker >= 0.30. R2 on the dim
plate: dL >= 45.

- **Applies to** hero and symbol layers (Size >= 0.7). Support layers: report the value, no verdict.
  Twinkle dots under Size 0.7: n/a (only the blink reads).
- **R1** judges the peak frame. **R1.frames** [Choice, ours, from the round-3 judgement] judges every
  used frame whose area is >= 0.1 of the peak: each must reach outline >= 0.60. A sheet whose peak
  passes and whose frames fail is reported `R1 PASS, R1.frames FAIL n/m` with the two options: raise
  the Size to the sidecar's `dark_edge.baked_from`, or play the layer as support. Never hide it.

With `S` set as in SKILL.md: `SIZE` = the card's peak Size; `PPS` = 22.4 (gameplay) or 11.4 (phone_small);
each layer is `FILE[,COLOR[,OPACITY[,SCALE]]]`, bottom first, the lit layer last, `-` = no tint:

```
S="$S" python - SIZE PPS neutral|colour LAYER... <<'EOF'
import os, sys, numpy as np
from PIL import Image
sys.path.insert(0, os.environ["S"])
from protex import core as px, fxmeasure as fm
size, pps, neutral, layers = float(sys.argv[1]), float(sys.argv[2]), sys.argv[3] == "neutral", sys.argv[4:]
def cells(path):
    im = Image.open(path); g = {"2x2": 2, "4x4": 4, "8x8": 8}.get(im.text.get("vfx:layout", "None"), 1)
    a = np.asarray(im.convert("RGBA"), np.float32) / 255; h, w = a.shape[0] // g, a.shape[1] // g
    return [a[r*h:(r+1)*h, q*w:(q+1)*w] for r in range(g) for q in range(g)]
lit = cells(layers[-1].split(",")[0]); area = np.array([(c[..., 3] >= 0.1).sum() for c in lit], float)
used = [k for k in range(len(lit)) if area[k] >= 0.1 * area.max()]
frames = []
for k in used:
    plate = px.load_plate("sky").copy()
    for spec in layers:
        f, *rest = spec.split(","); col, op, sc = (rest + ["-", "1", "1"][len(rest):])[:3]
        c = cells(f)[k]
        px.composite(plate, px.Tex(c[..., :3], c[..., 3], {}), 2 * size * pps * float(sc), px.PLATE_FOCUS,
                     color=None if col == "-" else col, opacity=float(op))
    frames.append((plate * 255).astype(np.uint8))
rows, _ = fm.measure(frames, "sky", times=used)
ok = [r["outline"] >= 0.60 for r in rows]
for k, r, o in zip(used, rows, ok):
    print("frame %2d area %.2f outline %.2f S %.2f %s" % (k, area[k] / area.max(), r["outline"], r["S"], "PASS" if o else "FAIL"))
pk = int(area.argmax())
print("R1 peak frame %d: %s   R1.frames %d/%d PASS at %.0f px%s" % (pk, "PASS" if ok[used.index(pk)] else "FAIL",
      sum(ok), len(ok), 2 * size * pps, "   (pale focal: S not judged)" if neutral else ""))
EOF
```

Layer examples: a baked puff `puff.png,-`; a sheet over its ink twin `puff.png,#0B0820,0.65,1.2
puff.png,-`; a grey star `star_rim.png,#0B0820 star.png,#FF9F1C`.

Measured with it (2026-10-02, after the g2r2 ink cap): `soft.puff_pop` tease at Size 3.0 (baked band)
peak PASS, frames 6/12 (frames 0-5: 0.63-1.00; the thin late frames 0.05-0.56, where the band thins
with the pieces); at Size 2.0 (seed 5, heap) 6/11. `line.ribbon_swoosh` mythic at Size 2.3 over its
under-copy: 10/11 (0.59-0.75); alone 0/11 (0.31-0.43). Grey default at Size 3.0: 6-8/11.

**PX.ink and R1.frames pull against each other** on thin pieces: a 2 px band round a 6 px crescent is
0.67 ink. The generators keep PX.ink and let the late thin frames lose R1.frames; report `n/m`, never
thicken the band back.

## 8. LOOK.1-4 board questions

Put the proof sheet (`vfxpreview.py sheet DIR --out sheet.png --light sky`) beside the named board
(`boards/README.md`). Answer each yes or no; one "no" sends the texture back to step 3.

- **LOOK.1 Silhouette.** At the board's 64 px and 24 px columns, can you name the shape, is it hand-cut
  and lopsided rather than a mirror-symmetric stamp like `v1-rejected.png`, and does it read as the
  named object and not as another one (a paw, a gourd, a bird)?
- **LOOK.2 Values.** Two or three flat bands, a highlight on <= 10 % (the only cream), a dark edge that
  is still there at 24 px, and the tier colour the largest band at the declared Size (PX.ink <= 0.45:
  not an ink blob, not an ink body with a colour sliver)?
- **LOOK.3 Family match.** Does it sit in the same family as `all-defaults.png` (weight, taper, round
  candy tips), differ from every rejected v1 texture, and avoid the open issues its family file lists?
- **LOOK.4 Timeline.** In the frame strip: does a pop grow from a small seed, does every sheet erode
  instead of fading or holding, does a loop close on itself, are the last used frames specks, and do the
  late frames keep their colour instead of turning to ink-only crumbs?

## 9. Hand-off gates H1-H8

| Gate | Pass when |
|---|---|
| H1 no rbxthumb | no VFX texture is wired through `rbxthumb://` (not streamed; black under transparent px) |
| H2 image id | the card gets the **Image** id; when only a Decal id exists and cannot be resolved: record the decalId, set imageId null, report "not wired: image id unresolved" |
| H3 strip axis | a Beam or Trail strip is drawn `axis v` (image Y along the length: Q2, read on a Beam and on a Trail in motion 2026-10-17); `line.strand_strip` builds `axis` v by default (since 2026-10-17; pass `u` only for a non-strip use). The image top leads from a Beam's Attachment0 and from a Trail's head |
| H4 roles resolve | every card `texture.role` is claimed by exactly one pack entry `role` (a role claimed twice is refused); after approved uploads `python $SK/roblox-vfx-compose/scripts/recipe2luau.py CARD --manifest DIR/manifest.json` exits 0 (before uploads it exits 3: report as pending) |
| H5 layout, mode, Lifetime | each texture's layout and mode equal the card layer's FlipbookLayout and FlipbookMode (compose G13); `measure.life` equals the card's Lifetime; `vfxpreview.py sim3d` prints no "is a <layout> sheet but the layer plays FlipbookLayout ..." warning and no stand-in textures |
| H6 dark parts | every twin, rim layer or dark disc the sidecar declares is written in the hand-off with its SizeScale, Color, peak opacity, ZOffset and sync rule, and the card has a layer to play it (compose U7.1, U7.3) |
| H7 upload | nothing is uploaded without the user's explicit OK, one image at a time (S7.22); a rebuilt PNG whose sha1 changed moves its ids to `stale_ids` and needs a new OK |
| H8 placement facts | the sidecar's `placement` block is copied into the card layer's `texture` block, and its `settings.Rotation` / `RotSpeed` into the layer's props: `visibleFrac` (the art's reach, share of the half-cell), `ink` {left, right, down, up} (each side's reach as a share of `visibleFrac`: an upper arc has `down` 0), `hole` (the clear centre per frame, share of the half-cell), `directional` (true: Rotation and RotSpeed stay within +-20), `tint` (false: colour-baked, the layer's Color stays white) and `erodes` (true: a OneShot sheet erodes by itself, the layer never fades it; compose C5). The compose linter places the effect with them (L4 frames a solid by `hole`, X5 keeps ink out of tags and signs by `ink`, U2.6b keeps lit art upright); without them it assumes a full, filled, free-turning square |

## 10. Retired and superseded gates

| Gate | Status | Why |
|---|---|---|
| T14 frame 0 >= 20 % | retired on protex; `PX.T5.frame0` | pushed the baseline hero to a 0.58 frame 0: neither a pop nor a pin |
| T17 ray fade | retired on protex | its straight probe made the baseline drop curved rays and repeat the v1 layout |
| T10 detail | printed, never counted | replaced by PX.rimPx and R1 |
| T3 0.90 cap | superseded by PX.margin 0.96 | needles reach 0.90-0.96 |
| T7 timeline | superseded by PX.T5 and PX.T6.fps | |
| Old class caps, R0-R24 | recipe-side, owned by roblox-vfx-compose | R21 (dark mass) is not kept, so it never argues against ink |
| Outline files | retired (section 5) | under 1 px at use Size; clip-art read |
| Dark bodies | retired (section 5; g2r2) | 0.65-1.00 ink: read as ink, not candy. PX.ink replaces "judge it on the board" |

## 11. What the tools cannot measure

- **Colour on screen.** PX.ink caps the ink in the file. It does not see the recipe: a tint over a
  colour-baked sheet, or an opacity under 0.7, still turns the body to mud (compose C5, CO2). Judge the
  tier colour in the sim frames.
- **R1 on thin lit shapes.** A lit ribbon, streak or needle cannot hold a 2 px dark band and PX.ink at
  once. Their read is the declared twin or under-copy; R1.frames on the thin late frames is reported.
- **Phone read per frame.** PX.rimPx prints the phone px but does not judge it; run the section 7
  snippet at PPS 11.4 for hero sheets and report the count.
- **Silhouette meaning.** A puff that reads as a paw print passes every gate (LOOK.1).
- **Us against v1.** PX.ink now fails an ink-bodied sparkle, but a gate count still never proves the
  look.
- **Engine colour.** Tonemapper, bloom and Brightness differ from the plates; final colour is judged on
  Studio captures only (S7.7).
- **Trails and Beams in motion.** The strip is judged as a tile. Q2 fixed its axis and ends on a static
  Beam and a moving Trail (2026-10-17); a scrolling Beam (TextureSpeed) and Wrap phase on a Trail are
  still unseen.
- **The drawn width.** 2 x Size is [S] until S7.2; every px number here scales with it.
