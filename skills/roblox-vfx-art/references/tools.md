# Tools: every command this skill runs

The scripts are documented here, not edited: a maker never changes a file under `scripts/`. Run from
the repo root with:

```
export PYTHONDONTWRITEBYTECODE=1
S=$SK/roblox-vfx-art/scripts   # SK = the plugin's skills folder (see SKILL.md)
```

The workspace syncs over a cloud drive, so no `__pycache__` may land in it. Build into a folder of the
game or preset the textures belong to, never into the skill folder.

## Contents
1. Command table
2. The pack entry
3. The sidecar
4. Previews and the 3D sim
5. Plates
6. Known tool quirks
7. Tests
8. Legacy commands (not for new work)

## 1. Command table

| Step | Command | Reads / prints |
|---|---|---|
| list | `python $S/protex/cli.py list [--family soft\|line\|sticker] [--json]` | the 27 generators, their signatures, kinds and docs: the authority on arguments |
| plan fps | `python $S/protex/cli.py layout LMIN LMAX [--timescale T]` | grid, frames, cell px, fps at both Lifetime ends |
| plan edge | `python $S/protex/cli.py rim SIZE` | mode, rim fraction, rim px and twin edge px at gameplay and phone_small |
| plan (real) | `python $S/protex/cli.py build <family.name> --out F.png [--flag value ...] --sidecar` | the PNG and `F.json`: the dark-edge plan the generator really chose (section 3) |
| build | `python $S/vfxtex.py pack DIR/pack.json [--only a.png ...]` | builds every entry, writes `DIR/manifest.json`; exit 0, 1 or 2 |
| measure | `python $S/vfxcheck.py textures DIR` | T0-T17 and PX rows per file, NEAR lines, the totals line; exit 0, 1, 2 or 3 |
| measure one | `python $S/protex/measure.py png FILE [--kind K] [--life MIN MAX] [--size S] [--twin T] [--grid N] [--tint #hex] [--cells peak\|all] [--axis h\|v] [--json]` | the PX rows for one file; add `,stroke` to the kind for T3.taper |
| sky read | the heredoc in `gates.md` 7 | R1 and R1.frames per used frame |
| capture gates | `python $S/protex/fxmeasure.py --plate sky\|dim\|FILE --frames F... --capture gameplay\|phone_small --r1-mode A\|B [--neutral]` | R1, R2 and the capture rows on finished frames |
| proof sheet | `python $S/vfxpreview.py sheet DIR_OR_FILES --out sheet.png [--tint #hex] [--light sky\|dim\|#hex]` | every texture and frame on the plate, for the board comparison |
| hand-off sim | `python $S/vfxpreview.py sim3d CARD --out-dir OUT --textures DIR [--tier T] [--viewer owner --dim] [--place P] [--compare]` | frames of the card with our textures; layout warnings; stand-in list; `OUT/NAME_metrics.json`, which compose's `fxlint.py --metrics` gates (TM1, K4, K6 ink, white, loop CV, gaps) |
| wiring | `python $SK/roblox-vfx-compose/scripts/recipe2luau.py CARD --manifest DIR/manifest.json` | exit 0 when every role has an uploaded image id; exit 3 before that |

`protex/cli.py pack` is the same code as `vfxtex.py pack`: one pack command, one manifest.

## 2. The pack entry

```json
{"preset": "<name>", "textures": [
  {"file": "sugar_puff.png", "gen": "protex:soft.puff_pop",
   "args": {"studs": 3.0, "tier": "tease", "seed": 3},
   "role": "kit.sugar_puff",
   "measure": {"life": [0.5, 0.8], "size": 3.0}}
]}
```

- `file`: a bare file name (no folder), **named after the role**: `sugar_puff.png` for
  `kit.sugar_puff`, `x.swirl_ring.png` for `kit.x.swirl_ring`. The sim looks a role up as `<role>.png`
  or the role without its `kit.` prefix; any other name plays as a stand-in unless the card layer names
  `texture.file`. A rim layer keeps the `X_rim.png` name PX.rimPx needs and is named by `texture.file`.
- `gen`: always with the `protex:` prefix. `args`: the generator's own arguments (JSON `null` for
  None). `ramp` and `color` are refused on protex entries.
- `role`: the card's `texture.role`, claimed by exactly one entry.
- `measure`: `life` = the card's Lifetime range; `size` = the card's peak Size; `twin` = the sidecar's
  twin SizeScale when it declares one. Other keys: `grid`, `kind`, `timescale`, `tint`, `axis`
  (`h` = along image X), `cells`. Without `size` and `twin` PX.rimPx judges the wrong Size or finds no
  edge (`gates.md` 2).
- The manifest records per file: sha1, `lint` kind, `hues`, `role`, `decalId`, `imageId`,
  `stale_ids`. Ids stay while the sha1 matches; a rebuilt PNG moves them to `stale_ids`.

## 3. The sidecar

`cli.py build ... --sidecar` writes `F.json` = `{file, gen, size, sha1, meta}`. Read from `meta`:

| Family | Keys to copy into the hand-off |
|---|---|
| soft | `dark_edge.mode`, `dark_edge.baked_from`, `dark_edge.phone_from`, `dark_edge.twin` (SizeScale, Color, peakOpacity, ZOffsetDelta, sync), `settings`, `pin` |
| line | `dark_edge` (`Size_for_1px`, `Size_for_2px`), `twin` (kind outline or motion, SizeScale), `drawnFor.Size`, `min_size_studs`, `sky_read`, `rim_layer` |
| sticker | `edge` (`mode`, `twin`, `phoneRole`), `settings`, `shares` or `cell_shares`, `used`, `pin` |

The pack writes no sidecar. Build the sidecar once per texture at the card's Size (step 2 of the
workflow), then put what it says into the pack entry's `measure` and into the hand-off.

## 4. Previews and the 3D sim

- `vfxpreview.py sheet` composites each texture (and each flipbook frame) on the plate. `--light dim`
  for reveal textures; `--tint` for grey sheets.
- `vfxpreview.py sim3d` plays a compose card (schema v2) with the textures of `--textures DIR`, drawing
  particles 2 x Size wide (`--compare` shows 1x beside it; Studio check S7.2). It warns `<file> is a
  <layout> sheet but the layer plays FlipbookLayout ...` and lists every stand-in texture it had to use
  for a role the folder lacks: both must be zero at hand-off (H5).
- `--backdrop sky|dim` use the plates; `sky-model` and `dim-model` are the older drawn backdrops.
- The sim is for layout, timing and clutter. Final colour is judged on Studio captures only.

## 5. Plates

`scripts/plates/plate_sky.png` (median #DB9DF4) and `plate_dim.png` (#513C72, computed), both
1280 x 706 at the gameplay camera: 22.4 px per stud (a 5-stud character is 112 px), phone_small 11.4.
The HUD-free box is x 190-980, y 20-440 (`core.PLATE_CLEAN_BOX`); tiles centre on (585, 300)
(`core.PLATE_FOCUS`). They are Candy Night's; another style brings its own (`candy.md` 6).

## 6. Known tool quirks (work round them, report them, do not patch them)

1. **Declared Size.** `measure.py` reads a generator's `size_studs` argument only when its default is a
   number. `line.needle_twinkle`, `sugar_streak`, `sugar_crackle` and `wisp` default it to None, so
   PX.rimPx prints `n/a: no declared Size` unless the pack entry has `measure.size`.
2. **Declared twin.** The pack writes no sidecar. Line-family textures carry a declared 1.2-1.35x twin
   in the PNG (`vfx:measure`), so PX.rimPx finds it; for the other families write `measure.twin` in the
   entry, or PX.rimPx prints `CHECK: no dark edge found`. The swoosh's under-copy (1.04-1.08x) is not a
   rimPx twin: read it with `cli.py build ... --sidecar`.
3. **A failed pack.** Exit 2 writes no manifest; a later `vfxcheck` run then judges without `measure`.
4. **The word FAIL in passing rows.** The PX.rimPx limit text quotes "FAIL under 1 px": count failures
   from the totals line and from rows that start with `FAIL`.
5. **Line tiers.** `--tier grey`, `--tier None` and `--tier #hex` are refused by the line family; a tint
   sheet needs the flag left out or `"tier": null` in a pack entry.
6. **Canvas arguments differ.** soft `size` = canvas px; line `size` = cell px; sticker `res` = cell px
   and `size` = studs.
7. **No per-frame R1 row.** R1.frames is judged by the `gates.md` 7 snippet until the tools add it
   (`studio-checks.md` 5). The ink share is a tool row now: PX.ink.
8. **A refusal is an answer.** `size 0.6: an ink line would eat this piece ... Draw it for size >= 0.65`
   and `aspect 10: streaks are 14-400:1` name the value that works. Change the card, then rebuild.

## 7. Tests

`python $S/tests/run_all.py` runs the scripts' own tests (it sets PYTHONDONTWRITEBYTECODE itself). Run
it only to confirm the tools are intact before blaming a texture; a failing test is reported to the
lead, never fixed from this skill.

## 8. Legacy commands (not for new work)

The scripts still carry the first pack's tools. They stay for old files; new art never uses them.

| Command | What it was | Use instead |
|---|---|---|
| `vfxtex.py glow\|circle\|sparkle\|star\|heart\|ring\|puff\|rays\|confetti\|fb-ring\|fb-puff\|fb-twinkle ...` | the legacy generators that drew the rejected v1 look | a `protex:` generator through `vfxtex.py pack` |
| `vfxcheck.py recipe\|moment\|ladder\|metrics` | the old recipe and moment gates (R0-R24) | roblox-vfx-compose's lint on its cards |
| `vfxpreview.py sim\|composite\|r14\|measure` | the old 2D sim and its metrics | `vfxpreview.py sim3d`, `protex/fxmeasure.py` |
| `protex/measure.py atlas\|calibrate` | calibration of the PX thresholds on study atlases | nothing: thresholds are fixed in `gates.py` |

