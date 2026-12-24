# Worked example: the Rare reveal pop at the altar

One effect taken from brief to a lint-clean recipe and a build script, with every command and
number from the real run (2026-10-02, re-run after the second fresh-agent round). The final recipe
is `references/examples/rare_pop_altar.json`. The point of the example is step 2: the card is clean,
and the copy still fails eleven rows, because a card is built in empty space and the altar is not.
It is a **Rare**: section 9 says why the same ring is not an Epic or a Legendary.
`$C` = `$SK/roblox-vfx-compose`, `$A` = `$SK/roblox-vfx-art` (`$SK` as in SKILL.md).

> **Older numbers (read first).** This run predates the user's 2026-10-03 scale-up (`candy.md` 2).
> Its caps, floors and bands are the old ones: Rare cap 3.75 (now 5), K6 Rare width 0.6 H (now 0.9 H),
> K4 Rare extent 1.5 H (now 2 H), area floors 2.5 / 5 / 10 / 15 studs^2 (now 5.6 / 11 / 22 / 34), and
> only the free band -0.5 .. +4.1 (a reward layer gone by 600 ms now takes the brief band -0.5 .. +8.5).
> Today fxlint fails the final recipe on one row, K6 Rare width (0.62 H against 0.9 H), and the tests
> expect that fail. The method is unchanged. For today's numbers use `fxcommon.py` and `candy.md`, and
> about 1.45x the ring Size.

## Contents

1. The brief
2. Step 1: copy the card, read the to-do list
3. Step 2: fit the scene
4. Steps 3-4: place, set the properties
5. Steps 5-6: fire, restrain
6. Step 7: preview
7. Step 8: build
8. The report
9. What this example does not settle

## 1. The brief

"A Rare roll lands at the altar: one pop at the dice, seen by everyone from the roll camera, one
beat, inside the Rare row." Candy Night style.

## 2. Step 1: copy the card, read the to-do list

- `meta`: type `burst.pop`, kind burst, job reward, class reward, style candy, tiers [Rare], viewers
  all, event `Rolled` at R, reduced motion `hero_only`. Anchor `altar.dice_centre`, camera
  `CameraRoll`. The heroes table (`candy.md` 6) names `burst.pop` candy as the Rare hero.
- Copy `templates/burst.pop/candy.json` out of `templates/`; rename to `rare_pop_altar`.
- The card in `templates/`: `fxlint.py --tier Rare` -> `0 FAIL, 0 WAIVED, 4 NEAR: exit 0`, with one
  N/A row "X5 scene rules: run on the copy".
- The same file as a copy: `11 FAIL, 0 WAIVED, 4 NEAR: exit 1`. These rows are the to-do list:

| Row | Value | Limit |
|---|---|---|
| X5 free band, JellyRing | ink from -3.75 to +3.75 studs of the anchor | -0.5 .. +4.1 |
| X5 free band, SugarSparks | ink from -3.49 to +3.81 | -0.5 .. +4.1 |
| L4 the solid stays visible, JellyRing | covers 38 % of AltarDice after 200 ms | <= 30 % |
| L4 pieces rest outside the solid, SugarSparks | rest 1.33 studs from AltarDice | >= 4.29 (silhouette 3.69 + half a sprite) |
| U5.5 Z over a solid, 3 rows | Z 4, 3.9 and 2 inside AltarDice | >= 4.3 |
| U9.4 the anchor rides the scene | kind world, host facing anchor | kind follow, host facing world or camera |
| X1 the scene's SparkleShell, DiceBurst | not listed | removed, replaced or paused |
| UNK auto-derived unknowns | S7.2 missing (a copy with a focal sprite: is it drawn 2 x Size wide?) | all listed with a fallback |

The card at Rare: `JellyRing` (the hero shape, 4x4 frosting ring), `InkRing` (its ink ring, role
"dark companion"), `SugarSparks` (Epic and up only: it does not play at Rare, but its rows still
run, because the same file plays every tier).

## 3. Step 2: fit the scene

`placement.md` 12, with the altar's row of facts from `candy.md` 3.

1. **What stands there.** The dice is a solid that bobs, spins and hops +1.2 studs at R; the
   roller's RollTag sits under it and the ROLL sign text over it; `SparkleShell.Sparkles` idles round
   it and `DiceBurst` fires `Emit(25)` at R.
   - `anchor`: `{kind: "follow", ref: "altar.dice_centre", follows: "Dice", freeBand: [-0.5, 4.1]}`;
     `host.facing: "camera"` (the effect rides the dice's position and ignores its spin). U9.4 PASS.
   - `existing`: `SparkleShell.Sparkles: paused`, `DiceBurst: replaced`, and a contract step that
     names the pause. X1 PASS.
   - `solids`: `[{name: "AltarDice", kind: "altar_dice", center: [0, 0, 0]}]`.
2. **The free band limits the hero's height; the tier keeps its width.** The effect fires at R on a
   follow anchor, so it rides the hop (+1.32 at its overshoot): the band is -0.5 .. +2.78 studs,
   3.28 tall. The Rare cap (3.75) would allow a 7.5-stud ring. fxlint measures ink, not Size: Size
   x `texture.visibleFrac` (the ring's art fills 0.93 of its half-width).
   - `PopAtt` moves to (0, 1.2, 0), the middle of the band; JellyRing peaks at Size **1.55**, its
     ink twin at 1.674. X5 row: "ink from -0.351 to 2.75 studs" PASS.
   - **K6**: `hero width@Rare | 0.62 H (3.1 studs) | >= 0.6 H` PASS. A centred ring is a legal
     shape here only because Rare's floor is 0.6 H. One tier up it is not (section 9).
   - The choice is logged in `reasons.Size`: "sized from the free band, not from the ring ladder".
3. **Frame the solid.** A ring this small sits over the dice's upper face and covers 6 % of it
   after 200 ms (L4 PASS). Pieces cannot start at the centre: the sparks become four stars in slots
   beside the dice (step 4 below), and the bits two fans that start at its edges.
4. **Slots.** `GlintSlot1-4` at (+-4.3, 0.3) and (+-4.0, 1.9), each 0.07 studs deeper than the last:
   outside the silhouette + a sprite (4.24), inside the band, 9.1 studs wide in all (Epic's extent
   is 2 H = 10 studs). One star per slot, `EmitCount` 1.
5. **Places.** The altar has one place. (A PetPop effect lists `anchor.modes` here.)

Exit: X1, U9.4, X5, L4, U5.5 and U9.5 rows PASS.

## 4. Steps 3-4: place, set the properties

Attachments (host frame = the camera's: +X screen right, +Y up):

| Attachment | pos | Aim | For |
|---|---|---|---|
| `PopAtt` | (0, 1.2, 0) | identity | both rings |
| `FanR`, `FanL` | (+-2.6, 1.0, 0) | FanL: Axis (-1, 0, 0), so the same emitter is mirrored by the attachment | the bits |
| `GlintSlot1-4` | (4.3, 0.3, 0), (4.0, 1.9, 0.07), (-4.3, 0.3, 0.14), (-4.0, 1.9, 0.21) | identity | one star each |

The fixes, each a `fixes` entry `{prop, from, to, rule, why}`:

| # | Layer | From | To | Rule | Why |
|---|---|---|---|---|---|
| 1 | JellyRing | Size peak 3.75 at the dice centre | `0.5 -> 1.36 @0.12 -> 1.45 @0.3 -> 1.47 @0.5 -> 1.55` on PopAtt | X5 | the free band sizes the hero |
| 2 | JellyRing | the jelly wobble, shrinking to 0.04 | the curve above: 88 % of the peak by 12 % of the life, +5 % in the second half | C1 | a ring that expands never shrinks; the sheet thins it |
| 3 | JellyRing | Transparency `1 -> 0 @0.1 -> 0 @0.75 -> 1` | `0 -> 0 @0.75 -> 1` | TM1 | the sheet's seed frame is the pin; a fade-in hides it |
| 4 | JellyRing, InkRing | ZOffset 4 / 3.9 | 4.4 / 4.3 | U5.5 | born inside the dice: Z >= 4.3 |
| 5 | InkRing | role "dark companion", rank hero, the 3.75 ring's twin | role "ink outline twin (thin band)", `twinOf` JellyRing, 1.08 x the new hero, opacity 0.65 | U7.1, U7.3 | "dark companion" matched no twin word, so the twin rules never ran |
| 6 | meta | `focal` InkRing | `focal` JellyRing | U12.1 | the colour ring owns the silhouette |
| 7 | SugarSparks -> SugarGlints | PopAtt, `Emit(6)`, SpreadAngle 360, Speed 8-12 | 4 slots, `Emit(1)` each, Speed 0 | U9.5, L4 | thrown from inside the dice they rest on it, and chance stacks them |
| 8 | SugarGlints | Lifetime 0.4-0.6, no step | Lifetime 0.3-0.45, `attributes.EmitDelayStep` 0.08 | TM3 | a tail on slots pops one by one in a set order: slot i fires at i x 80 ms. Its last spike lands at 532 ms; the hero starts to leave at 270 ms (>= 100 ms later: PASS) |
| 9 | SugarGlints | Rotation 0-360 | Rotation and RotSpeed +-15 | U2.6b | the star has a lit side |
| 10 | SugarGlints | `kit.sugar_streak` | `kit.candy_star`, Size `0 -> 0.55 @0.2 -> 0.2 @0.5 -> 0.55 @0.65 -> 0`, envelope 0.14 | G13, U2.5 | a glint is the kit's star; it blinks once and no two are one size |
| 11 | CandyBits (new, Legendary and up) | - | two fans from the dice's edges: `Emit(3)` each, Speed 10.4-13, Drag 5.2, SpreadAngle 10, Size 0.46 with envelope 0.1, Lifetime 0.66-0.9 | L4, U3.3, U2.5 | pieces rest 4.79 studs out (>= 4.15); t90 0.44 / 0.64 s is under the shortest Lifetime |
| 12 | anchor, host | world anchor, host facing the anchor | follow, host facing the camera | U9.4 | the dice hops and spins |
| 13 | existing | none | SparkleShell paused, DiceBurst replaced | X1 | one effect in the moment |
| 14 | JellyRing, InkRing | FlipbookFramerate `[1, 1]` | `[30, 30]` | U10.5 | the sheet's real fps is 35.6; the engine caps the property at 30. Both E9 readings then play alike |
| 15 | JellyRing, InkRing | Transparency `0 -> 0 @0.75 -> 1` | `0 -> 0 @0.88 -> 1` | C5 | the sheet ends the ring: opaque, then one cut (partly transparent for 9 % of the life) |
| 16 | CandyBits | `kit.candy_bits` at Size 0.46 | `kit.sugar_dot` (specks), Rotation and RotSpeed +-15 | U4.1 | a kit bit is drawn from Size 0.65; at that Size R3 would leave one per fan |

Two written reasons, not waivers: SugarGlints `EmitCount` 4 against the role's 10, and CandyBits
`Emit(6)` at Size 0.46 against the bits ladder's 0.5: the hero is small, and a support stays under
half its mass (R3). The U4.1 row for the crumbs prints NEAR.

Why the bits wait for Legendary: their role band is 0.6-1.5 s and Rare is gone by 400 ms. A role
longer than the tier's time is left off the tier, not cut below its band (`candy.md` 7).

Final JellyRing props (abridged):

```json
"role": "hero shape", "rank": "hero", "parent": "PopAtt",
"props": {"Size": [[0, 0.5, 0], [0.12, 1.36, 0], [0.3, 1.45, 0], [0.5, 1.47, 0], [1, 1.55, 0]],
  "Transparency": [[0, 0, 0], [0.88, 0, 0], [1, 1, 0]],
  "LightEmission": 0, "ZOffset": 4.4, "Rotation": [0, 0], "RotSpeed": [0, 0],
  "Orientation": "FacingCamera", "FlipbookLayout": "Grid4x4", "FlipbookMode": "OneShot",
  "FlipbookFramerate": [30, 30],
  "Lifetime": [0.45, 0.45], "LightInfluence": 0, "LockedToPart": true, "Enabled": false},
"attributes": {"EmitCount": 1},
"reasons": {"Size": "sized from the free band (3.28 studs tall at R), not from the ring ladder: ..."}
```

Exit: U0-U7, C1, C5, CO1, G13 rows PASS; the OneShot fps is 35.6 (16 frames / 0.45 s, U10.5).

## 5. Steps 5-6: fire, restrain

- One beat at 0 ms. Contract: step 1 switches every burst layer off; step 2 says the game pauses
  `SparkleShell.Sparkles` from the press to R + 1,000 ms and does not fire `DiceBurst`; then
  `Emit(1)` JellyRing, `Emit(1)` InkRing, `Emit(3)` CandyBits, `Emit(1)` SugarGlints; `cleanup_ms`
  1300; `preload` set (R4).
- `TM2 beat 1 fires on its first frame | 2 of 2 elements (100%) | PASS`. The glint tail's slots step
  by 80 ms (TM3): a stepped tail is not a beat and not a delayed layer.
- One hero (U12.1 PASS: focal JellyRing). Budget at Rare: 1 element (the ring and its twin), 2
  particles (cap 3 layers, 20 particles).

## 6. Step 7: preview

```
python $A/scripts/vfxpreview.py sim3d rare_pop_altar.json --out-dir sim --tier Rare
python $C/scripts/fxlint.py rare_pop_altar.json --tier Rare --metrics sim/rare_pop_altar_metrics.json --write
```

fxlint reads the sim's own metrics and prints them as rows (no file to write by hand):

| SIM[CameraRoll] row @Rare | Value | Limit | Result |
|---|---|---|---|
| TM1 peak / t50 / t10 | 200 / 367 / 433 ms | reward band <= 200 / 400 / 550 | PASS |
| visible time | last pixel at 400 ms | <= 400 ms (Rare) | PASS |
| K4 peak coverage; after 500 ms | 0.21 %; 0 % | <= 8 %; <= 10 % | PASS |
| K4 extent | 0.6 H | <= 1.5 H | PASS |
| K6 tier floor: ink at the peak | 2.71 studs^2 | >= 2.5 at Rare | PASS (stand-in textures: re-run with the real ring) |
| K1 live particles | 2 | <= 20 | PASS |
| everything drawn | 0 notes | 0 | PASS |
| real textures | 2 stand-ins | 0 | N/A: white and the outline are NOT RUN |

On the strip the ring pops on the upper face of the dice; nothing reaches the sign or the tag
line. Final lint at Rare: `0 FAIL, 0 WAIVED, 1 NEAR: exit 0`, 116 PASS rows.

**The same file at Epic, Legendary or Mythic exits 1**, and that is the K6 lesson:
`hero width@Legendary | 0.62 H | >= 1.4 H | FAIL`, `elements | 3 | >= 4`, `particles | 12 | >= 16`.
A ring sized for the band is a Rare. A Legendary at this anchor is another shape (section 9), not
this recipe with a tier label.

## 7. Step 8: build

```
python $C/scripts/recipe2luau.py rare_pop_altar.json --manifest $C/scripts/tests/fixtures/test_manifest.json \
  --out build/rare_pop_altar.luau --check      # the build folder must exist first (known gap)
python $C/scripts/recipe2luau.py rare_pop_altar.json --manifest $C/templates/manifest.json --out build/real.luau
```

- Test manifest: `wrote build\rare_pop_altar.luau (52 instances) and build\rare_pop_altar.readback.json`;
  `luau check (luau-lsp analyze (Roblox definitions)): PASS; 0 errors, 0 warnings`; exit 0. It warns
  that placeholder ids never ship.
- Real manifest: exit 3, "texture role kit.frosting_ring has no id in the manifest" (and
  kit.candy_star, kit.sugar_dot): **blocked, uploads waiting for the user's OK**.

The client plays it on the dice, not at a fixed point, and passes its camera:

```lua
FxPlayer.preload({ "rare_pop_altar" })                       -- once at client start (R4)
sparkles.Enabled = false                                     -- at the press (X1: the contract's step 2)
FxPlayer.play("rare_pop_altar", dicePart, { tier = "Rare", isOwner = isOwner, follow = true,
	camera = workspace.CurrentCamera })                      -- at R; DiceBurst is not fired
task.delay(1, function() sparkles.Enabled = true end)
```

## 8. The report

```
EFFECT rare_pop_altar  TYPE burst.pop  TIER Rare  JOB reward  VIEWERS all  STYLE candy
CARD templates/burst.pop/candy.json   FIXES 16 (X5, C1, TM1, U5.5, U7.1/U7.3, U12.1, U9.5/L4, TM3, U2.6b, G13/U2.5, L4/U3.3, U9.4, X1, U10.5, C5, U4.1)   WAIVERS none
SCENE altar.dice_centre: free band -0.5 .. +2.78 at R; existing SparkleShell.Sparkles: paused, DiceBurst: replaced; places none
TIER Rare: hero 0.62 H wide (JellyRing, one part); elements 1; particles 2; ink at the peak 2.71 studs^2 (K6 floor 0.6 H, 2.5 studs^2; stand-ins)
LINT fxlint --tier Rare --metrics sim/rare_pop_altar_metrics.json: 0 FAIL, 0 WAIVED, 1 NEAR (U4.1 CandyBits 0.46 of 0.5-1.0, reason: R3)
DRAWN at 2x: JellyRing 0.62 H, InkRing 0.67 H, SugarGlints 0.22 H, CandyBits 0.18 H; movers: CandyBits reach 2.5 / 3.61 studs, t90 0.44 / 0.64 s
SIM Rare, CameraRoll, sky, 2x: peak 200 / t50 367 / t10 433 ms; last pixel 400 ms; coverage 0.21 %; white NOT RUN (stand-ins); extent 0.6 H; live 2
BUILD test manifest: 52 instances, luau-lsp PASS; real manifest: exit 3 (blocked: uploads need the user's OK)
UNKNOWNS E1, E13 (CandyBits), E9 (both rings), E11 (rings, crumbs), S7.2 (JellyRing): fallbacks in the recipe
NOT RUN R1 outline and U12.3 white on real textures; the sign and the tag are not drawn by the sim (X5 stands in); the dice does not spin in the sim (L4b stands in); Studio captures and read-back (S7.2, S7.9, S7.10); phone capture; the tiers above Rare (this recipe is a Rare: K6)
CARD DEFECTS for the lead: burst.pop/candy focal is the twin; the twin's role skips U7.3
```

## 9. What this example does not settle

- **A centred ring at the dice is a Rare, and only a Rare.** At R the band is 3.28 studs tall and
  lies wholly over the dice's face, so a centred ring peaks at Size 1.55 (0.62 H) and every support
  stays under half its mass. K6 asks 0.95 H at Epic, 1.4 H at Legendary and 1.6 H at Mythic, with
  more elements and particles: the size goes **sideways** (`placement.md` 12): a hero in parts with
  mirrored wings beside the dice (`partOf`), a wide low sheet drawn new by roblox-vfx-art
  (`kit.x.*`, `texture.ink.up` / `.down` under 1), or a flat ring tilted to the view, plus fans and
  slots at the sides. Shrinking the Legendary to this ring is the failure of the second fresh-agent
  round. If no shape passes X5, K6 and L4 together, report the conflict; do not shrink the hero or
  a keep-out.
- The Legendary and Mythic layers that ride along from the card (the crumbs, the glint tail) lint
  clean as layers; the recipe as a whole fails K6 above Rare. `candy.md` 6 names other cards as the
  Epic, Legendary and Mythic heroes.
