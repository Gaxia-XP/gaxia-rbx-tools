---
name: roblox-vfx-art
description: Use when a Roblox effect needs its own texture (particle sprite, flipbook sheet, beam or trail strip, UI burst image), when a VFX card names a kit texture role that has no image yet, when a texture looks default, blurry, generic or clip-art, washes out, loses its edge or turns into a dark blob on a pastel sky, shows a dark fringe, or its flipbook holds, fades or pops, and before any VFX image is uploaded.
---

# Roblox VFX art: drawing our own textures

**Core principle.** A pro texture is a measured drawing: one nameable silhouette, 2-3 flat values that
keep the colour, a dark edge sized for its viewing distance, a sheet that erodes instead of fading. **The
dark part is an edge, never the body**: ink holds <= 0.45 of any used frame (PX.ink). We learn numbers
from the reference library; we never trace, copy or ship its pixels or ids.

This skill only draws; **roblox-vfx-compose** owns setup, placement, composition and the card each
texture serves. The user's restraint rule: one focal effect per moment, big textures only for rare
moments, nothing over the reward, the odds or the HUD.

Pixelfx library effects, and effects written in pixelfx's style, are not drawn here: they go to **pixel-fx** (sprite sheets and flipbooks, with their own checks). This skill is for hand-drawn and protex textures; multi-layer composed effects go to **roblox-vfx-compose**.

Every family is still **close, not pro**: report the open issues (end of its family file) you see.

Paths: `SK` = the folder that holds this skill (the parent of the base directory shown when it loads; roblox-vfx-compose sits beside it). `export PYTHONDONTWRITEBYTECODE=1; S=$SK/roblox-vfx-art/scripts`. Needs Python 3 with numpy, scipy and Pillow; previews also use ffmpeg and Chrome.

## Workflow

1. **Role.** From the card layer: role, layout, mode, peak Size, Lifetime, tier, hero or support.
   *Exit: 7 fields; no card: ask roblox-vfx-compose.*
2. **Plan.** `python $S/protex/cli.py layout LMIN LMAX`; `python $S/protex/cli.py build GEN --out F.png
   --sidecar` **with the card's Size** (`size`, `size_studs` or `studs`: the ink line is sized for it).
   *Exit: fps 16-60; layout = the card's; dark-edge mode and `twin` read from `F.json`. A refusal names
   the Size that works: take it to the card (compose), never shrink the line. A gap: stop, report.*
3. **Build.** One pack entry per file, named after its role, `gen` `protex:<family>.<name>`, `measure`
   life, size, twin. `python $S/vfxtex.py pack DIR/pack.json`. *Exit: code 0.*
4. **Measure.** `python $S/vfxcheck.py textures DIR`. *Exit: code 0; "0 with failures"; PX.rimPx >= 1.0
   px (target 2.0) or the sidecar's twin declared as `measure.twin`; **PX.ink <= 0.45 on every used
   frame**; CHECK and NEAR rows copied.*
5. **Sky read** (hero, symbol; Size >= 0.7): the heredoc in `references/gates.md` 7. *Exit: R1 outline >= 0.60;
   R1.frames n/m reported.*
6. **Board.** `python $S/vfxpreview.py sheet DIR --out sheet.png` beside `references/boards/<board>.png` (gaxia-rbx-tools ships only `ours-g2r2.png`: the other boards hold reference-library crops and stay on the owner's machine; without one, judge LOOK.1-4 against `ours-g2r2.png` and the family file's open issues, and say which board was missing).
   *Exit: LOOK.1-4 all yes.*
7. **Hand off.** `python $S/vfxpreview.py sim3d CARD --textures DIR --out-dir OUT`; copy each sidecar's
   `placement` and `settings` into its card layer (H8). *Exit: H1-H8 pass; 0 layout warnings; 0 stand-ins;
   every upload waits for the user's OK.*

Fix a failing gate in the art; never edit a threshold, token, plate or script. If it cannot pass:
stop; report gate, value, limit, options.

## Quick reference (`references/`)

| To draw | Read: role to generator, arguments, dark edge, gates, board |
|---|---|
| dot, halo, puff, floss, orb | `family-soft.md` |
| twinkle, glint, streak, swoosh, rays, crackle, swirl, wisp, strip | `family-line.md` |
| heart, star, bits, coin, rings, dissolve | `family-sticker.md` |

Also: `drawing-rules.md`, `gates.md`, `tools.md`, `candy.md` (Candy Night; other styles),
`engine-facts.md`, `studio-checks.md` (checks, gaps, approvals), `boards/README.md`.

## Rationalizations from the baseline run

| Excuse | Reality |
|---|---|
| "With ink the sim failed, so grape" | Retired gate. Ink stays; size the edge. |
| "#9060CC tripped it, so #9868DC" | A colour moved to pass is a fail. |
| "Frame 0 at 0.58 passed" | A pop starts <= 0.20; the Size curve pins a decay. |
| "Curved rays failed, so straight" | Retired check; straight bars repeat rejected v1. |
| "It reads on the proof sheet" | Judge at 2 x Size x 22.4 px. |
| "Passes every gate I ran" | Name each gate not run. |
| "LOOK.2 is no, but it is a listed open issue" | A no at step 6 stops the hand-off: report it with options. |
| "No generator draws it, so a disc stands in" | A stand-in is not a texture. Report the missing shape; do not hand off. |
| "The texture alone scores 1.00" | Judge it in the card's sim: on the solid, by the tags, on the phone. |
| "Any Rotation: it is a sticker" | Lit art keeps its up: copy `placement.directional` (H8). |
| "A dark body reads better at this Size" | Four judges read it as ink, not candy. PX.ink <= 0.45: raise the Size or declare the twin. |
| "T2 passes, so the values are fine" | T2 passes an ink blob (ink is a flat band). Read PX.ink and the colour share. |
| "The generator refused Size 0.6, so I drew it bigger and play it smaller" | The line is sized for the Size it is drawn for. Change the card's Size, then rebuild. |
| "The twin is optional, the file has a line" | Under 1 px the line is anti-aliasing. Ship the twin or under-copy the sidecar declares (H6). |

**Red flags:** v1 files or legacy generators; a cream body; an ink blob or a dark body (ink over 0.45
of a frame); bits under Size 0.65; a streak under 14:1; an edge under 1 px with no twin; a twin on an
eroding sheet; a sheet that holds or fades; a layout unlike the card's; no `measure.size`; library
pixels or ids.

## Report

```
VFX ART <role> for <card>/<layer>: tier <t>, Size <s>, Lifetime <a-b> s
Generator protex:<family.name> <args>; <layout> <mode>; fps <lo-hi>
Dark edge <baked line|twin|under-copy|rim layer>; rimPx <gameplay>/<phone> px; ink <worst frame> (<= 0.45)
vfxcheck <n> checked, <m> failures; CHECK <rows>; NEAR <lines>
R1 <v> <PASS|FAIL|n/a>; R1.frames <n/m>; LOOK.1-4 <y/n x4> on <board>
Open issues shown <list>; H1-H8 <results>; warnings <n>; stand-ins <n>
Not run <gates>; Studio checks <ids>; uploads waiting <files>
```
