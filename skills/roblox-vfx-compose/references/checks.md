# Checks: what to run, in what order, and what passes

Every check here prints numbers. A check that was not run is reported as NOT RUN, never as a pass
(the red run's makers reported "0 failures" with half the checks never run: BASELINE PR-1). Paths:
`$C` = `$SK/roblox-vfx-compose`, `$A` = `$SK/roblox-vfx-art` (`$SK` as in SKILL.md). Run Python with
`PYTHONDONTWRITEBYTECODE=1`.

## Contents

1. The check ladder and the stop rule
2. fxlint: rows, statuses, exit codes
3. The sim preview: commands and metric gates
4. Caps: style tiers, the old class caps, the restraint rows
5. Moments and tier ladders
6. Phone, sky and cover checks
7. Studio captures (after the build)
8. What counts as run

## 1. The check ladder and the stop rule

| Stage | Command | Exit when |
|---|---|---|
| 1 Lint | `python $C/scripts/fxlint.py R.json --write` | exit 0: 0 FAIL (WAIVED only where the rule allows a waiver) |
| 2 Sim | `python $A/scripts/vfxpreview.py sim3d R.json --out-dir sim --tier T`, once per tier whose layers differ (at least the lowest and the highest), per place (`--place`) and per viewer | it writes `sim/NAME_metrics.json` |
| 3 Sim gates | `python $C/scripts/fxlint.py R.json --tier T --metrics sim/NAME_metrics.json [more.json ...]` | every `SIM[...]` row PASS (section 3); a "real textures" N/A row is NOT RUN |
| 4 Phone, sky, cover | read `NAME_phone.png`, `NAME_strip.png`, the keep-out gaps | section 6 |
| 5 Moment | sim every effect of the moment together | section 5 |
| 6 Build | `python $C/scripts/recipe2luau.py R.json --manifest M --out build/N.luau --check` | `firing-runtime.md` 7 |
| 7 Studio | captures and read-back, DEV place only, when the lead runs Studio | section 7 |

**Stop rule.** Fix the first failing stage before running the next; re-run from stage 1 after any
change (`--write` refreshes the derived block). Change a setting only toward the look the rule
protects, never just to cross a threshold (red run PR-2: a rim colour nudged from #944000 to
#8C3A12, the dim lowered from 0.7 to 0.5 "so the checker runs"). If a rule and the brief conflict,
stop and report the conflict with both numbers; do not edit the scene, the brief or the threshold.

## 2. fxlint: rows, statuses, exit codes

```
python $C/scripts/fxlint.py R.json [--tier T] [--camera C] [--metrics M.json ...] [--write] [--json]
```

- A row reads `GATE | VALUE | LIMIT | STATUS | RULE [tag]`.
- **PASS**: inside the limit.
- **NEAR**: inside, but within 10 % of a cap (U4.5 at 4.6 of 5), or a soft template rule missed
  by a pro layer that copies the library [M] (the library value is its own evidence, U0.2), or a
  soft rule on a non-Candy style. NEAR never blocks; name each NEAR in the report.
- **FAIL**: blocks (exit 1).
- **WAIVED**: a FAIL with a matching `waivers` entry (`{rule, why}`, why >= 8 characters). Only a
  waiver the rule itself allows counts: U2.3 for flash, ink and hit cards and for sheets with empty
  edge frames; U11 for a floor ring with a camera-facing twin; the U6.6 cross flare. A waiver never
  loosens a threshold and never covers a style cap, a budget or the restraint rule.
- **N/A**: the row does not apply; the note says why.
- **A starter card is not a scene.** A file under `templates/` is linted as a card: the scene rows
  (X5 free band and places, L4, U5.5 for the scene's solid, U9.4, X1) print as one N/A row "run on
  the copy". Any other path is a copy and gets them. So "the untouched copy lints clean" is false at
  a named scene: its FAIL rows are the fitting to-do list (`placement.md` 12), not a card defect.
- Exit 0 clean, 1 on any FAIL without a waiver, 2 on a usage or input error.
- Without `--tier`, every tier in `meta.tiers` is linted; a tier-less Candy effect takes the lowest
  tier's caps (T.TIER).
- The row groups: schema gates S0, G1-G13 (`recipe-format.md` 10); U0-U12 (`properties.md`); X4
  viewers; T.TIER; V1 (the rejected v1 pack, by path, pixel hash and props); TRAIL; BEAM; UI; S3 #1,
  #16, #17 (default texture, particle column, Enabled toggles); UNK (engine questions the settings
  touch, `studio-checks.md`); RESTRAINT (section 4).
- The rows added after the first fresh-agent round, by what they catch:

  | Rows | Catch | Where to read |
  |---|---|---|
  | X5 free band, X5 place, U9.4, X1, R4 | the effect ignores what stands at the anchor | `placement.md` 12, `candy.md` 3 |
  | L4 (3 rows), U5.5, U9.5 | the solid is covered; pieces rest on it; large sprites stack | `placement.md` 2, 12 |
  | C1 (2 rows), TM1 pin | a see-through or shrinking hero; a fade-in that hides the pin | `properties.md` 4 |
  | U2.5, U2.6b, U3.3, K3 bands in U4.1, CO1 | stamped pieces; upside-down art; movers cut off; glints as symbols | `properties.md` 4-6 |
  | TM2, TM3, TM4 (5 rows), U3.4c | delays instead of windows; a tail that pops at once; a build-up that decays | `firing-runtime.md` 3 |
  | C2, TM5 | loop glints that glow instead of blink; copies in step | `properties.md` 4, `firing-runtime.md` 4 |
  | UI ray opacity, UI rays show past the hero | rays hidden under the card or washed out | `placement.md` 6 |
- The rows added after the second fresh-agent round (every older row passed while the effect failed):

  | Rows | Catch | Where to read |
  |---|---|---|
  | K6 hero width, elements, particles, "steps up from", ink at the peak (sim) | a rare tier shrunk to an accent to fit the band; a tier that is a tint | `placement.md` 12, `candy.md` 2 |
  | X5 the anchor's tiers; X5 place with `places` | a tier-less effect on a tier-only anchor; one layout for every place | `placement.md` 12 step 5 |
  | L4b shows past the solid, clear of the spinning solid | a hero hidden by its subject; twinkles sliced by turning corners | `placement.md` 12 step 3 |
  | C5 (3 rows) | a fade on an eroding sheet; a tint on a baked sheet; copies in step | `properties.md` 4, 10 |
  | U4.1 the kit draws this piece from Size | bits too small to show their colour | `candy.md` 8 |
  | U10.5 FlipbookFramerate | a OneShot sheet that plays at 1 fps under one E9 reading | `properties.md` 10 |
  | TM3 steps, TM3 the tail follows the hero | glints that pop together, beside the hero | `firing-runtime.md` 3 |
  | TM4 sweeps overlap, static gather | a hole in the middle of a build-up; a gather hidden on the solid's face | `firing-runtime.md` 3 |
  | TM5b slot, column | twinkles merging in one slot; specks drifting through twinkles | `firing-runtime.md` 4 |
  | C2 UI glint, UI one ZIndex per ray sheet | UI glints that swell and fade; two ray sheets in an unknown order | `placement.md` 6 |
  | SIM[...] rows (with `--metrics`) | sim numbers read by eye, or not at all | section 3 |
- The report ends with the derived block (drawn widths at 1 x and 2 x, reach and t90 under both Drag
  readings, plane angles, OneShot fps, host / drawn ratios, the Z ladder, EmitCount totals) and the
  auto-derived unknowns. Copy the drawn widths in H and the reach numbers into the report.

## 3. The sim preview: commands and metric gates

```
python $A/scripts/vfxpreview.py sim3d R.json --out-dir sim --tier T                 # spectator, sky, 2 x Size
python $A/scripts/vfxpreview.py sim3d R.json --out-dir sim_cmp --tier T --compare   # 1 x beside 2 x
python $A/scripts/vfxpreview.py sim3d R.json --out-dir sim_own --tier T --viewer owner --dim
python $A/scripts/vfxpreview.py sim3d R.json --out-dir sim30 --tier T --engine-fps 30   # trails at 30 fps
python $A/scripts/vfxpreview.py sim3d R.json --out-dir simE1 --tier T --assume E1=exp  # the other Drag reading
```

It writes `NAME_strip.png` (12 timed tiles, the peak marked), `NAME_peak.png`, `NAME_phone.png`
(640 x 360) and `NAME_metrics.json`. It draws with stand-in textures until real ones exist
(`standIns` in the metrics): judge shape, placement and timing with stand-ins; judge colour and the
outline only with the real textures. It never draws a library texture.

**fxlint reads these gates from the metrics file** (`--metrics sim/NAME_metrics.json`, one or more
files; each is matched to its tier by `settings.tier`). They print as `SIM[<camera>, ...] <gate>@Tier`
rows and FAIL like any other row. Do not judge them by eye, and do not write a `white.json`.

| Metric (metrics JSON) | Row | Pass |
|---|---|---|
| `peakMs`, `t50Ms`, `t10Ms` | TM1 peak / t50 / t10 | hit band (presses, impacts) <= 120 / 250 / 400 ms; reward band (reveals, buys) <= 200 / 400 / 550 ms (+ one frame); a two-beat effect measures only the peak (read beat 2 on the strip) |
| last frame with coverage | visible time | Candy: <= `VISIBLE_MS` of the tier (`candy.md` 2) |
| `extentMax.H` | K4 extent | <= the tier's extent in 5-stud characters (Candy: Press, Common 1; Rare 1.5; Epic 2; Legendary 3; Mythic 4) |
| `peakCoverage`, `curve` | K4 peak coverage, K4 coverage after 500 ms | <= 8 % of the frame for Common-Epic, <= 25 % for Legendary and Mythic; <= 10 % after 500 ms |
| `peakCoverage` x frame / px per stud^2 | K6 ink at the peak | reward bursts: >= 5.6 / 11 / 22 / 34 studs^2 at Rare / Epic / Legendary / Mythic (raised 2026-10-03) (NEAR with stand-ins: re-run with real textures) |
| `whiteMax` | U12.3 white | <= the tier's white budget (real textures only) |
| `liveMax` | K1 live particles | <= the tier's particle cap |
| `loopCV` (loops) | TM5 loop steadiness | <= 0.10 |
| `curve` of an anticipation | TM4 builds, ends on R, no hole | second half >= first half; 0 after lead + 35 ms; never under 15 % of the peak between the first pixel and lead - 100 ms |
| `keepouts` | gap to NAME, keep-in NAME, no cover of NAME | no overlap; gap >= 12 px at 1080p, >= 4 px on phone_small. A keep-out with `gap: false` is a subject the effect frames (a pet inside its aura): 0 px inside, no margin |
| `warnings`, `notDrawn` | everything drawn | 0 lines (G13: "X is a Grid2x2 sheet but the layer plays ...") |
| `standIns` | real textures | N/A row: colour, white and the outline are NOT RUN until the real textures are in |
| `settings.sizeMult` 1 | every row above | NEAR only: the 1 x reading is information (S7.2) |

Read on the strip, with no row:

| Metric | Gate | Pass |
|---|---|---|
| `outlineAtPeak` | R1 mode B | report only with stand-ins; the >= 0.60 gate runs on real textures (section 7) |
| `vanishedMax` | U2.3 death pop | no threshold exists: read the frames at each layer's death on the strip; a growing ring scores high while it moves, which is not a pop |
| `curve` | TM3, beats | glints pop one by one in 80-700 ms; the beats on the strip match `beats_ms` |
| `curve` of an anticipation | TM4 | t = 0 is R - lead_ms. Coverage summed over the second half of the lead >= the first half; 0 by lead_ms + 35 ms. TM1's peak / t50 / t10 are not its gates: do not report them as PASS or FAIL |

What the sim does not draw is not checked by it: the scene's billboards and signs (the X5 rows
stand in for them), the anchor's own motion (the hop is inside the X5 band), and `existing`
emitters without a v2 recipe (X1 stands in). Name each under NOT RUN with the row that covers it.

What the sim does not model, and which row stands in: the dice does not spin in the sim (L4b's
sweep row); the arch posts are not drawn (read the capture); the scene's tags are boxes, not text.
Without `--metrics`, U12.3 prints N/A: that is NOT RUN, not a pass. (The old `white.json` shape
`{"T": {"near_white_max": x}}` is still read.)

Engine readings: the sim defaults to E1 half-life, E3 point, E9 life, E13 attachment, E18 sphere,
E19 minus (`settings.assume` in the metrics). Run the other reading of any question the effect
depends on (`--assume E1=exp`) and report both when the look changes.

## 4. Caps: style tiers, the old class caps, the restraint rows

- **Style tiers decide.** A Candy effect meets its tier row: layers, particles, Size cap, white
  budget, visible time, extent (`candy.md` 2). Another style writes its own rows in its style file
  (`candy.md` 10).
- **The old class caps** (roblox-vfx-art `gates.py` `CLASS_CAPS`, used by the restraint checker):

  | Class | Elements | Live | Coverage | Duration s | Flashes | Rays | Glows | Confetti |
  |---|---|---|---|---|---|---|---|---|
  | ambient | 2 | 20 | 3 % | - | 0 | 0 | 1 | 0 |
  | feedback | 2 | 30 | 5 % | 0.5 | 0 | 0 | 1 | 0 |
  | reward | 3 | 120 | 15 % | 1.5 | 0 | 1 | 1 | 30 |
  | cinematic | 4 | 300 | 50 % | 2.0 | 1 | 2 | 1 | 60 |

  They are a fallback for a style with no tier rows. `meta.class` names the class honestly by the
  job; never re-class an effect to escape a cap (a red-run maker re-classed a hatch poof as a reward
  to skip the 0.5 s feedback cap and the ladder).
- **RESTRAINT rows.** fxlint converts the recipe (`fxconvert.py to-old`) and runs the art checker's
  kept restraint gates on the proxy: R3 hierarchy (support mass <= 0.5 x hero), R6 colour families,
  R7 glows and additive layers, R13 photosafety, R15 blend on a bright scene, R16 reduced motion,
  R23 angles. Retired gates print "retired: use <rule>" and never block: R0, R1, R2, R5, R8, R9,
  R10, R12, R22 (a spectator hero capped at opacity 0.8: C1 keeps it opaque, size and count make it
  quieter), T7, T10, T13 (R21 dark mass is not kept, so it never argues against ink). R3's backdrop
  rows on UI rays print NEAR: the two UI ray rows judge them.
  The proxy is a check input only: never edit, ship or build it.

## 5. Moments and tier ladders

A moment is everything on screen at once: this effect, the kept `existing` effects, the other
effects of the same event.

1. List every effect of the moment in `existing` (kept, removed, replaced or paused, with rank). A
   kept effect counts toward one hero (U12.1) and the budgets. A default-look emitter (sparkles, a
   stock burst) is never kept through the moment (X1): "ambient" is not a reason.
2. Sim them together: `vfxpreview.py sim3d A.json B.json --at 0,60 --out-dir moment --tier T`
   (each recipe starts at its offset). Existing layers with a v2 `recipe` file are drawn too.
3. Gates on the moment: exactly one hero (U12.1, and the X1 proxy: each supporting effect <= 1/3 of
   the hero's peak coverage and <= its near-white share); summed particles and white inside the
   tier row; the per-viewer matrix holds (one flash per viewer, no world layer behind the owner's
   dim: X3, X4).
4. **Tier ladder.** Each tier's effect adds elements over the tier below and never removes the hero.
   `vfxcheck.py ladder` (R4) runs on old-format proxies (`fxconvert.py to-old R.json --out DIR
   --tier T` per tier, then `python $A/scripts/vfxcheck.py ladder DIR_rare/*.json DIR_epic/*.json ...
   --common none`). Known conflict: R4 fails steps the style ladder allows (Legendary adding 4
   elements over Epic, PLAYBOOK 3.3 / 6.7), and its frame half needs captures. Report its rows as
   information; the style's tier rows decide (BASELINE S5 item 7).

## 6. Phone, sky and cover checks

- **Drawn size.** Every clearance is judged at 2 x Size (U0.1). Run `--compare` once per effect and
  look at the 1 x tile too until Studio check S7.2 is read.
- **Phone** (`NAME_phone.png`, 11.4 px per stud at 22.5 studs): main strokes >= 2 px; symbols >= 16
  px (Size >= 0.7); a dark edge you can see on every focal shape; a flat card still reads.
- **Gameplay** (22.4 px per stud): strokes >= 4 px; each shape >= 3 studs drawn; rims >= 2 px (twins
  or baked rims per `properties.md` 6); hairline-only shapes need >= 20 stacked strands.
- **Sky** (the default backdrop, the pastel lobby sky): the focal element keeps a dark edge (R1
  mode B); nothing whites out (U12.3, CO3); pale bodies carry a twin or rim. The sim's outline
  number is a hint until the real textures exist.
- **Dim** (`--viewer owner --dim`): an owner-facing world layer must not play under the dim (X4);
  UI bodies read on the dim plate (R2, median contrast >= 45).
- **Cover** (X4, L4): nothing covers the reward, the pet, the odds text, a name tag or the HUD.
  Declare them as `keepouts` and read the sim's gaps: no overlap, >= 12 px at 1080p and >= 4 px on
  phone_small (the user's spacing rule; lint alone misses it). A burst centred on the prize hollows
  out by 200 ms and the prize is >= 70 % visible after 250 ms.
- **Flat planes** (U11): a card, trail or beam plane at < 25 deg to the camera needs a facing twin
  (0.94 x, opacity 0.6), the facing trio, or a tilt (10 deg for loops, 20 deg for mesh rings);
  fxlint prints the angle, the strip shows the result.

## 7. Studio captures (after the build)

Only in the DEV place, never the live one, and only when the lead runs Studio (this skill never
drives Studio itself). Per effect and tier:

1. Build (`firing-runtime.md` 7), read the tree back, diff against `NAME.readback.json`: 0
   differences.
2. Preload the textures and log that they loaded (R4); judge only loaded captures.
3. Capture at 30 fps from the effect's camera (a screenshot tool that cannot grab 30 frames a second
   plays the effect with `FxPlayer.timeScale` below 1 and names each frame by its effect time,
   `firing-runtime.md` 6): the gameplay sky frame at CameraRoll (or the recipe's
   camera), the empty plate from the same camera, a prize mask (the prize alone) and a focal mask (the
   hero alone); for UI, over the dim plate; for the phone, the gameplay capture at 640 x 360.
4. Measure:

   ```
   python $A/scripts/protex/fxmeasure.py --plate PLATE.png --frames "cap/NAME_t*.png" --ms-from-name \
     --capture gameplay --px-per-stud 22.4 --band reward --tier T --focal-mask focal.png \
     --prize-mask prize.png --mask-rect y0:y1,x0:x1 --r1-mode B --json NAME_capture.json
   ```

   Rows: TM1, CO3 (divided by 6.6 on a gameplay capture), K4, L4 / X4, R1 (mode B outline >= 0.60,
   S >= 0.45, focal near-white <= 10 %), R2, TM5 / TM6 for loops (`--loop`, `--hold`). Exit 1 on any
   FAIL. `vfxpreview.py measure --before PLATE --after FRAMES --class C` gives the old class rows.
5. Emit timing: `FxPlayer.setTestHook` samples within 1/30 s of the plan (Studio check S7.9).
6. Compare the capture with the sim strip; a difference is a finding (name the layer and the frame).

## 8. What counts as run

- A row counts only if its command ran on the final file and its output is in the report.
- The lint of the starter card is not the lint of the effect: only the copy's rows count, at every
  tier it plays and in every place its anchor takes.
- Checks that need Studio, real textures or captures are NOT RUN until they run; list them under
  "not run" with the reason, and list every `unknowns` entry with its fallback.
- Never write "passes" for a check with an N/A the rule did not allow (U12.3 N/A, R1 on stand-ins).
