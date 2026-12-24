---
name: roblox-vfx-compose
description: Use when a Roblox effect (ParticleEmitter, Beam, Trail, mesh or UI burst) must be set up, placed, fired or tuned; when an effect looks default, amateur, cluttered, flat or mistimed, flickers against a body, reads as a line from the camera, or covers the reward, the odds or the HUD; when a VFX brief or starter card must become a Studio build; or when reviewing an effect's properties and placement.
---

# Roblox VFX compose: setting up pro effects

**Core principle.** Pros set effects up, not just draw them: start from a measured starter card, set each property by its role, place every host and attachment on purpose, fire in at most two beats, and prove it with numbers. One focal effect per moment; big effects only for rare tiers; nothing covers the reward, the odds or the HUD.

Textures come from **roblox-vfx-art** (hand-drawn or protex) or, for pixelfx library effects and effects written in its style, from **pixel-fx** (a pixel-fx flipbook can be one layer: its `--compose-manifest` writes the texture manifest this skill reads. That carries only the texture id, so the layer copies grid, mode, framerate, Size, Lifetime and look from `PixelFxSheets.flipbooks.<Name>` (pixel-fx `SKILL.md` §4), and since `FlipbookBlendFrames` is never sent (E12), the client sets it false on the built emitter or the pixel cells cross-fade); style caps come from a style file (`references/candy.md`). [I] and [Choice] numbers are provisional but still gate. Never loosen a threshold or edit the scene to pass; report the conflict instead.

Setup: `SK` = the folder that holds this skill (the parent of the base directory shown when it loads). `export PYTHONDONTWRITEBYTECODE=1; C=$SK/roblox-vfx-compose; A=$SK/roblox-vfx-art`. Needs Python 3 with numpy, scipy and Pillow. LINT = `python $C/scripts/fxlint.py R.json --tier T`.

## Workflow

1. **Copy.** Pick the type (`types.md` 1). Copy `$C/templates/<type>/<style>.json` out of `templates/`, then fill in meta (a build-up's job says anticipation), anchor, camera, keepouts, solids and `existing`. *Exit: the card lints to exit 0 inside `templates/` (else report a card defect). The copy's FAIL rows are the to-do list of steps 2-5.*
2. **Fit the scene** (`placement.md` 12; the style's scene table, `candy.md` 3). A card is built in empty space. List what stands at the anchor and already plays there; follow an anchor that moves; fit the hero's height to the free band and keep its tier's width (change the shape, never shrink the tier); frame the solid and stay clear of its spin; give 2-8 large sprites slots; check every place and tier the anchor takes. *Exit: X1, U9.4, X5, K6, L4, L4b, U5.5 and U9.5 PASS. If no shape passes X5, K6 and L4 together, stop and report the conflict.*
3. **Place** (`placement.md`, `beams-trails.md`). Use an FxHost Part with identity attachments, one per beat group; turn the host to aim. Flat cards must face the camera at >= 25 deg. *Exit: U0.1, U4.6, U8, U9 and U11 PASS.*
4. **Set properties** (`properties.md`, `types/`). Make all seven decisions. Hide the birth and the death; keep the hero and rings opaque. Size movers under both Drag readings; apply the caps, Z ladder, envelopes and twins. An eroding sheet holds opaque and cuts; a colour-baked sheet keeps Color white (C5). Log every change in `fixes`. *Exit: U0-U7, C1, C5, CO1, G13, TRAIL and BEAM PASS.*
5. **Fire** (`firing-runtime.md`). Set Enabled false, the Emit attributes, at most 2 beats that fire on their first frame, `cleanup_ms` and `preload`. A glint tail steps its slots (`EmitDelayStep`, TM3). A build-up passes TM4 (it builds, it ends on R), not TM1. *Exit: U10, X4, R4 and TM1-TM5 PASS; C2 and TM5b for loops.*
6. **Restrain** (`composition.md`). Allow one hero, and count kept layers. Stay within the tier budgets. No v1 art. *Exit: U12.1, U12.2, V1 and RESTRAINT PASS; LINT `--write` exits 0.*
7. **Preview** (`checks.md` 3, 6). Run `python $A/scripts/vfxpreview.py sim3d R.json --out-dir sim --tier T` for every tier whose layers differ; add `--viewer owner --dim` when the owner sees it, `--place P` per place. Then run LINT `--metrics sim/NAME_metrics.json` (every metrics file of that tier): the timing, extent, coverage, white, loop-steadiness and gap gates print as `SIM[...]` rows. Look at the strip: the solid, the tags and the phone frame. *Exit: every SIM row PASS (a stand-in row is NOT RUN, not a pass).*
8. **Build** (`firing-runtime.md` 7). Run `mkdir -p build`, then `python $C/scripts/recipe2luau.py R.json --manifest $C/scripts/tests/fixtures/test_manifest.json --out build/N.luau --check`. *Exit: luau PASS, 0 errors. Real manifest: exit 0, or 3 while uploads await the user's OK.*
9. **Studio** (`checks.md` 7; the lead only, DEV place). Diff the readback, capture, then run `fxmeasure`. *Exit: 0 diffs and fxmeasure exits 0; otherwise NOT RUN.*

After any fix, re-run from step 1.

## Quick reference

| Need | File (in `$C/references/`) |
|---|---|
| Type, cards, digest notation | `types.md`, `types/*.md` |
| Value, range, curve and on-screen effect per role | `properties.md` |
| Hosts, attachments, slots, scene fit, beams, trails | `placement.md` (12 = scene fit), `beams-trails.md` |
| Firing, FxPlayer, build; slow-motion Studio capture | `firing-runtime.md`; `../scripts/capture/README.md` |
| Restraint; amateur vs pro | `composition.md`, `pro-vs-amateur.md` |
| Fields, checks, Studio unknowns | `recipe-format.md`, `checks.md`, `studio-checks.md` |
| Worked example; boards (never shipped) | `worked-example.md`, `boards/README.md` |

## Rationalizations (baseline run and two fresh-agent rounds)

| Excuse | Reality |
|---|---|
| "The card lints clean, so placement is done" | A card stands in empty space. The copy's scene rows are the job (step 2). |
| "The tier cap allows Size 5" | The free band limits its height first (X5); the cap is a ceiling, not a target. |
| "The band forced a small hero", "it is quieter, so it is tasteful" | The band limits height, never the tier. Keep the tier's width and elements (K6): wings, an arc, a hero in parts. No fit: report it. |
| "Legendary is the same layers in orange" | A tint is not a tier: each tier steps up in elements, particles or width (K6). |
| "Tinted toward the sky to reach 0 % white" | A baked sheet keeps Color white (C5). Declare the tiers the anchor plays at (X5); cut white in the sheet. |
| "A fade makes the puff softer" | An alpha fade on a toon sheet is grey ghosts. Hold opaque, cut once; shorten Lifetime (C5). |
| "Random Lifetime makes the tail" | Slots step by 60-200 ms (`EmitDelayStep`), and the last spike lands after the hero leaves (TM3). |
| "The loop CV has no gate", "white.json is enough" | `--metrics` gates CV <= 0.10, TM1, K4, K6 area, gaps and white (SIM rows). |
| "Bits at Size 0.5 are finer" | A kit bit is drawn from Size 0.65 (U4.1): fewer, bigger, or specks. |
| "The twinkles sit beside the dice" | Beside a spinning solid means past its sweep, or in front (L4b). |
| "The tag draws over it", "in 3D every layer is clear" | Ink in the band is clutter at any depth. X5 counts ink, not draw order. |
| "No centred burst can pass at the dice" | Then do not centre it: a hero in parts with wings, an arc, mass at the sides (`placement.md` 12). |
| "Transparency 0.2: a spectator's roll is quieter" | R22 is retired. Opaque (C1); quieter = smaller and fewer. |
| "It is classed reward, so TM1 shapes the build-up" | The job decides: a build-up builds and ends on R (TM4). |
| "The idle sparkles are ambient, so kept" | A default-look emitter is removed, replaced or paused (X1). |
| "Rays shrunk to clear the odds text" | Under the card they pass behind its text; the rim shows >= 0.6 H past the hero. |
| "A disc stand-in: no generator draws it" | A stand-in is not a hand-off. Ask roblox-vfx-art for the shape; report NOT RUN. |
| "The texture alone scores 1.00" | Judge the sim frame in the scene: the solid, the tags, the phone. |
| "The bits start 30 ms later" | The minimum delay is 50 ms, with at most 2 beats (U10.3). |
| "The dice is not a keep-out" | Declare it in `solids`; Z must exceed its reach (U5.5). |
| "Drag is -2.5, so the comets speed up" | Gathers use Size -> 0 (U3.4b). |
| "a particle cannot be mirrored" | The host frame sets handedness. |
| "the dim at 0.5 so the checker runs" | Never edit the scene to pass. |
| "passes every gate I ran" | Name every check that did not run. |

**Red flags:** equal Z across roles; one Drag reading; a Model as attachment parent; proxy keys; an undeclared twin; two heroes; world layers on the owner under the dim; clearances at 1 x Size; library ids; a hero under opacity 0.9; EmitDelay on most layers; a `kept` sparkle; pieces born inside the prize; random Rotation on lit art; a glint tail with no steps; one tier simmed; a rare tier no bigger than the one below; a tint on a baked sheet; a fade on an eroding sheet; sim metrics never passed to LINT; three copies of one sheet in step.

## Report

```
EFFECT <name> TYPE <type> TIER <t> JOB <job> VIEWERS <v> STYLE <s>
CARD <path>  FIXES <n> (<rules>)  WAIVERS <rule: why | none>
SCENE <anchor>: free band <a..b>; existing <name: status>; places <modes | none>
TIER <t>: hero <H wide, parts>; elements <n>; particles <n>; ink at the peak <studs^2> (K6)
LINT <command with --metrics>: <n> FAIL, <n> WAIVED, <n> NEAR (<rows>)
DRAWN 2x: <layer H>; movers: <reach exp/half, t90>
SIM <tier, camera>: peak/t50/t10 <ms>; coverage, white <%>; extent <H>; gaps <px>
BUILD test: <n> instances, luau <PASS|FAIL>; real: <exit, blocked roles>
UNKNOWNS <ids>  NOT RUN <check: reason>  CARD DEFECTS <list | none>
```
