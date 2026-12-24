# Style file: Candy Night

Everything in this skill outside this file is style-neutral. This file holds the Candy Night numbers:
tiers, caps, anchors, palette, twins, the per-viewer matrix, temperament and the kit. Its tokens come
from `gaxia-ui/design/presets/candy-night/DESIGN.md` and the roll spec `.../candy-night/roll/ROLL-SPEC.md`.
fxlint applies these rules when `meta.style` is `candy` (constants in `scripts/fxcommon.py`). Almost
every number here is [Choice]: provisional until our own captures calibrate it, and a gate until then
(never loosened to pass).

## Contents

1. What changes from the library, and what stays
2. Tiers, caps and budgets
3. Anchors, cameras and billboards
4. Palette, rims and light
5. Twins and dark edges
6. The reveal: heroes per tier and who sees what
7. Temperament: motion and timing
8. The kit: texture roles and layouts
9. Shapes, the rejected v1 pack and the pitfalls
10. Writing a style file for another style

## 1. What changes from the library, and what stays

Keep every mechanic: crisp edges, a small hot core, dark edges, front-loaded sheets that erode, one
hero, role curves, drag stops, steady out-of-step loops, budgets, the pastel-sky test. Change four
things:

| What | Library | Candy |
|---|---|---|
| Shapes | anime shapes, shards | candy shapes (section 9) |
| Darkness | black | ink #0B0820 or each hue's darkest shade, never #000000 |
| Temperament | crackle and shatter | jelly, pop and float (section 7) |
| Light | additive glow | opaque candy colour; glow only on tiny highlights (section 4) |

DESIGN.md's outline rule becomes the VFX rule: every focal sprite carries its tier's darkest shade as
a twin, a dark core, or a rim sized for the distance.

## 2. Tiers, caps and budgets

Moments: Press (the altar roll press), then the tiers Common, Rare, Epic, Legendary, Mythic.

**2026-10-03: scale up; the reward burst may cover the ROLL and PET SHOP signs for 600 ms of effect time
(the user's "under about half a second"); never the pet, the odds text or the HUD** (the user's decision on the real CameraRoll captures: the 5-stud dice
fills about 180 of 774 px, about 25 px per stud, and hid most of every tier; Legendary at 1.8 x read).
Peak Size, extent and the floors below carry it [Choice]: Rare and Epic about 1.4-1.5 x, Legendary
and Mythic about 1.8 x. Particle and layer floors, white budgets, timing and the step rule stay. The burst ring and flash
bands (U4.1) grow the same way: their upper limit is x 1.4 at Rare, x 1.5 at Epic, x 1.8 at
Legendary and Mythic (ring 10.08, flash 7.2; `fxcommon.SIZE_BAND_TIER_SCALE`).

| Moment | Layers (U12.2) | Particles | Peak Size (U4.5) | White (U12.3) | Visible ms | Extent (x 5-stud char) | TM1 t10 | Beats |
|---|---|---|---|---|---|---|---|---|
| Press | 1-2 | <= 12 + 2 trails | 2.5 | 0 % | 350 | 1 | <= 250 (hit band) | 1 |
| Common | 0, or <= 2 | <= 12 | 2.5 | 0 % | 350 | 1 | <= 350 | 1 |
| Rare | 3 | <= 20 | 5 | 3 % | 400 | 2 | <= 400 | 1 |
| Epic | 4-5 | <= 60 | 7.5 | 5 % | 600 | 3 | <= 500, tail to 600 | 1 + tail |
| Legendary | 6-8 | <= 150 | 12 | 8 % | 1,000 | 5 | <= 550, tail to 1,000 | 1 + tail |
| Mythic | 8-10 | <= 250 | 15 | 10 % | 1,500 | 6 | beat 1 <= 550, beat 2 at +300 | 2 + tail |

Peak Size and Extent [Choice, 2026-10-03; were Rare 3.75 / 1.5, Epic 5 / 2, Legendary 7.5 / 3,
Mythic 10 / 4].

- A tier-less effect takes the lowest tier's caps (T.TIER). Common plays no effect by default; a 1-2
  layer pop only when asked.
- The white budget is the near-white share of the frame (PLAYBOOK 6.7 caps Mythic at 10 % where the
  props study said 12 %: the stricter is used). Peak coverage: <= 8 % Common-Epic, <= 25 % above.
- Per-element scale by tier (`ELEMENT_TIER_SCALE`, emit x size): Epic 1.2 / 1.1, Legendary 1.5 / 1.2,
  Mythic 1.8 / 1.3.
- **The tier floors (K6)** [M: PLAYBOOK 3.3; the numbers are Choice, 2026-10-03]. The caps above are ceilings; a
  rare moment also has a floor, so a Legendary is never an accent. A reward or cinematic burst:

  | Tier | Hero element width | Elements | Particles | Ink at the peak (sim, real textures) |
  |---|---|---|---|---|
  | Rare | >= 0.9 H (4.5 studs) | - | - | >= 5.6 studs^2 |
  | Epic | >= 1.4 H (7 studs) | >= 2 | >= 10 | >= 11 |
  | Legendary | >= 2.1 H (10.5 studs) | >= 4 | >= 16 | >= 22 |
  | Mythic | >= 2.4 H (12 studs) | >= 6 | >= 30 | >= 34 |

  (Were Rare 0.6 H / 2.5, Epic 0.95 / 5, Legendary 1.4 / 10, Mythic 1.6 / 15.) The worked example
  `examples/rare_pop_altar.json` (a 0.62 H ring) predates them and now fails the Rare width floor.
  A build-up (anticipation): hero width >= 1.4 H at Epic, 1.8 H at Legendary, 1.9 H at Mythic. In one
  recipe each tier steps up from the one below: one more element, or >= 1.2 x the particles, or
  >= 1.08 x the hero width. The width is the hero element's, over all its parts (`partOf`) and
  slots. A scene that cannot hold the floor is reported, not answered with a smaller effect.
- Standing caps (live particles): an ambient cluster 15 (Rate <= 3/s), altar idle 60, pet aura 60,
  roller aura 150, all ambience 150, any effect 300, the whole screen 1,500; <= 15 per burst layer,
  <= 25 per bits layer. Loops: Rate <= 60.
- Holds and UI: the Mythic hold <= 5 roles, <= 200 live, swells at ~700 and ~1,700 ms; the
  Legendary / Mythic cinematic (UI) <= 6 layers, <= 60 / 110 elements; the shop buy (UI) <= 5
  layers, <= 40 elements, <= 600 ms.

## 3. Anchors, cameras and billboards

**The altar** [M, ROLL-SPEC 5.1-5.3], world coordinates (`fxcommon.ANCHORS`):

| Anchor | Position | What it is |
|---|---|---|
| `altar.origin` O | (-16, 0.61, -8), facing +Z | the altar base, 11 studs across |
| `altar.dice_centre` | O + (0, 10.2, 0) = (-16, 10.81, -8) | the 5-stud dice; it spins and bobs |
| `altar.cap_top` | y 5.40 | the pillar cap |
| `altar.glowring_centre` | y 5.48 | the GlowRing, 6.4 across |
| `altar.stage_anchor` | y 1.76 | 0.05 over the stage top (y 1.71) |
| `altar.ground` / `altar.ground_fx` | y 0.11 / 0.16 | the ground; ground effects 0.05 above it |

- A ring that surrounds the base keeps its inner radius >= 1.2 x the footprint.

**The dice is a scene, not a point** (`fxcommon.SCENES`). fxlint adds the solid and runs the scene
rows on every recipe anchored at `altar.dice_centre`; a starter card in `templates/` prints them as
one N/A row, so they are the first to-do list of a copy (`placement.md` 12).

| Fact [M, ROLL-SPEC 5.1-5.3] | Rule | What the recipe does |
|---|---|---|
| A 5-stud solid dice; its corners reach 3.69 studs toward CameraRoll, 4.22 toward any spectator camera with the bob | U5.5 | a layer born inside it draws at **Z >= 4.3**. The ladder there: dark twin 4.3, hero 4.4, pieces 5.3, glints 6.3 |
| It bobs +-0.45 studs, spins 36 deg/s and hops +1.2 studs at R (overshooting to +1.32) | U9.4 | `anchor.kind: "follow"`; `host.facing: "camera"` or `"world"` (FxPlayer then copies its position, not its spin) |
| The roller's RollTag sits under it, the ROLL sign text over it | X5 | ink stays between **-0.5 and +4.1 studs** of the dice centre (the free band). **The brief band** [Choice, 2026-10-03]: in a reward or cinematic burst (the one at R), a layer whose whole visible life ends by **600 ms** of effect time (EmitDelay + its stepped slots + a spurt's EmitDuration + Lifetime max / TimeScale; a loop: its stop, the last Enabled step when it sets false after an Enabled = true step, + Lifetime max / TimeScale) may reach **+8.5** (it may cover the signs; +8.5 is estimated 60-100 px under the top of the 774-px CameraRoll view, against a top bar of about 58 px: to check on a capture frame). A build-up (spin-up), a loop, a card or UI never takes it: a roll covers the signs once, after R. The floor -0.5 (the RollTag, the odds text) holds for both. A reward that fires at R on the follow anchor rides the hop: its tops are **+2.78** and **+7.18**. A build-up ends on R, before the hop: +4.1. Each X5 row names the band it held the layer to. The free band lies wholly over the dice's face (5.9 studs tall on screen), so a long-lived layer's size goes sideways (K6, `placement.md` 12) |
| It turns: its widest half-width over a turn is 3.45 studs; it shows 6.3 x 5.9 studs on screen | L4b | a hero behind it shows >= 0.5 studs past 3.15; a sprite of Size <= 1 beside it stands at >= 3.45 + its half width, or in front (Z >= 4.3) |
| The arch posts stand 4.1-5.6 studs left and right of it | - | no lint row: read the strip and the capture; pieces thrown sideways may rest on them (a Studio check) |
| It is the thing that just rolled | L4 | a centred sprite is hollow past its silhouette by 200 ms; pieces start at its edge and rest outside it; only glints and motes <= 0.1 H sit over it |
| It carries two default-look emitters: `SparkleShell.Sparkles` (idle, on a 10-stud ball) and `DiceBurst` (`Emit(25)` at R) | X1 | both listed in `existing` as `removed`, `replaced` or `paused`; a pause is a step in the firing contract |

**Cameras** (`fxcommon.CAMERAS`): `CameraRoll` at (-10, 7.11, 10.5) looking at (-18, 6.11, -10.5),
FOV 70 [M, ROLL-SPEC 5.1]: 22.5 studs from the dice, 22.4 px per stud at 1280 x 706, 11.4 on
phone_small. It sees the stage top at about 15 deg, so a flat ring at the altar reads as a line:
use FacingCamera there, or a twin, trio or tilt (U11). `booth_wide` (22.3 studs at a 15 deg pitch)
and `booth_close` (8.9 studs) judge effects away from the altar [S]. Studio checks CAM.1-CAM.6 list
the camera checks still open.

**Billboards** (AlwaysOnTop BillboardGuis, ROLL-SPEC 3.3 and 5.2): nothing 3D covers them, but an
effect under them still clutters, so declare each as a keep-out.
- **The signs** (the ROLL sign text, the PET SHOP sign; a keep-out whose name matches
  `(roll|pet shop) sign`, `fxcommon.SIGN_KEEPOUT`: not `PetShopEgg`, `Design` or `Signal`) [Choice,
  2026-10-03]: the reward or cinematic burst at R may put ink over a sign in frames up to **600 ms**
  of effect time (the user's "under about half a second"); after that the gap rule holds. A build-up,
  a loop, a card or UI never covers a sign. The sim reports a keep-out's worst frame only, so its
  `gap to` / `no cover of` row for a sign is **NEAR** (the note says why and for how long) when no
  frame after 600 ms has ink; for the ROLL sign only, which sits wholly over the free band
  (`fxcommon.SIGN_ABOVE_BAND`), also when every layer of every class alive after 600 ms passes the
  free band (which clears that sign by 12 px; a Beam or Trail with no known stop by 600 ms fails
  this). The PET SHOP sign stands beside the dice at about dice-top height, inside the band's height,
  so it is NEAR only when the sim's last ink is by 600 ms; otherwise FAIL. A declared sign keep-out
  (U0.1) is NEAR for a layer of the burst gone by 600 ms. The RollTag, the pet and the HUD rows do not change: never covered.
- **RollTag** over every roller: 7 x 2.2 studs, raised over the head to max(2.4, head or hat top -
  head centre + 1.8) studs; it pops in at R + 60 ms for everyone. A spectator burst that lands on it
  is a fail (a red-run blocker covered 24-33 % of it).
- **PetPop** over the roller after a Legendary or Mythic dismiss: 4.2 x 4.2 studs at (0, 7, 0) over
  the head. Each screen shows it in one of four places (`popMode`): `above`, `lowered`, `shrunk`
  (`popScale` 0.6) or `beside` the tag. An effect bound to it is a follow anchor that scales by
  `popScale` (FxPlayer) and stays behind the canvas. It lists every place it plays in under
  `anchor.modes`, and X5 checks each one: `lowered` has **no room over the canvas** (the tag is
  there: ink <= 0 studs past it), `beside` none to its left and right; ScreenFit builds those
  places at the minimum gap already. A layout that fits only `above` is a fail, not a note: give
  the layers `places`, or keep the tight sides inside the canvas (`placement.md` 12 step 5).
  The PetPop exists at Legendary and Mythic only: the recipe's `meta.tiers` say so (X5).

## 4. Palette, rims and light

| Tier | Body (token) | Darkest shade (rim or twin) | Status |
|---|---|---|---|
| Common | #9AA3B8 `rarity-common` | ink #0B0820 (slate #3D4458 proposed) | slate needs a token and the user's OK |
| Rare | #4DA8FF `rarity-rare` | #1F4E8C | proposed: needs a token and the user's OK |
| Epic | #B07CFF `rarity-epic` | #33297A `surface-raised` | token |
| Legendary | #FF9F1C `rarity-legendary` | #5A3300 `secondary-outline` | token |
| Mythic | #FF7AB6 `rarity-mythic-solid` | #7A1F4E (or berry #9E1F5C) | proposed: needs a token and the user's OK |
| Shop, gold | #FFC93C `secondary` | #5A3300 | token |
| Clover, luck | #8BE22B `primary` | #1D4508 `primary-outline` | token |
| Neutral | cream #FFF6FB (a highlight only) | ink #0B0820; grape #231C57, #33297A | - |

- Rarity bodies sit at only 1.0-1.4:1 against the pastel sky (#DB9DF4), so every focal element needs
  a dark edge (R1 mode B), and bright bodies read on the dim (3.2-4.6:1).
- The Mythic rainbow (#FF5C9E, #FFC93C, #8BE22B, #6FD3FF, #B07CFF) appears only one stop per glint
  or bit layer, baked one stop per ray, or in UI text; the Mythic body stays #FF7AB6 (CO1).
- `Color` multiplies the texture: a baked near-black pixel stays dark under any tint; a baked colour
  rim needs Color white.
- **Light (U6.6)**: colour-carrying layers LE 0-0.3, bodies from Br 1-2; LE 0.5-1 only on tiny
  glints, the highlight twin and the hot core (<= 2 such layers per effect, Br <= 3 in the world, up
  to 12 for a core over the dim); LightInfluence 0; no negative LE; never #000000; Br <= 25. Halos
  over Size 4.5 are left out (they do nothing on pastel). At most one PointLight per reveal,
  Legendary and Mythic only, tier colour, Br <= 2, Range <= 12, gone by t10.
- **Backdrops**: the lobby, pedestals and altar sit on the pastel sky (judge here first: the dark
  edge carries the read); toasts sit over the bright world; the Legendary / Mythic cinematic sits on
  CandyDim (#16123A at 0.3 over the world, about #513C72 over the sky: bright bodies carry it); the
  shop on the grape panel; the reel tease on #E4DBFF (ink silhouettes).

## 5. Twins and dark edges

- **U7.3 [Choice]** (lead decision 2026-09-29; PLAYBOOK L3 over the props study's opacity 0.2-0.5):
  a twin peaks at opacity 0.5-0.8 (Transparency 0.2-0.5), in ink #0B0820, the hue's darkest shade
  (section 4) or grape (#231C57, #33297A); never #000000. Every twin at opacity 0.2-0.5 scored an
  outline of 0.00 on the sky, and the library's working outline twins are near-opaque (one lifted
  its sky contrast from 1.5 to 5.27). The art side previews twins at 0.65.
- Ratios as `properties.md` 9: outline 1.2-1.35x (1.25-1.33 measured), thin bands 1.08x, dark core
  0.6-0.74x, motion twin 1.0x; Z 0.1 behind the base (auras 1.1).
- Declare every twin (`twinOf` + a twin word in `role`), or U7.1 and U7.3 never run.
- Rim or twin by Size (`properties.md` 6, art gates PX.rimPx and PX.ink): baked rims only from Size
  1.5 (2-3 % of the frame), 3-4.5 % at Size 1.0-1.5, a twin below 1.0. The dark part is an edge,
  never the body: ink holds <= 45 % of any sprite. Bits carry a thin ink line and play at Size
  0.65-1.0 (U4.1); smaller pieces are specks.
- Hand the art side each layer's peak Size and its twin (ratio, opacity, Z, colour).

## 6. The reveal: heroes per tier and who sees what

**Heroes per tier** (C15, one focal effect per moment) [Choice; the lead confirms]. 2026-10-03: scale
up (Rare / Epic about 1.4-1.5 x, Legendary / Mythic about 1.8 x: section 2); the reward burst may cover the
ROLL and PET SHOP signs for 600 ms of effect time, the user's "under about half a second" (section 3); never the pet, the odds text or the HUD;
still one focal effect per moment:

| Tier | Hero | Supports (faint, behind) | Before R (their own effects, TM4) |
|---|---|---|---|
| Common | none (`burst.hit` candy if asked) | - | - |
| Rare | `burst.pop` candy | - | - |
| Epic | `burst.reward` candy | `ground.T1` ring | `energy.charge` tease 300 ms |
| Legendary | `burst.explosion` candy (a `mesh.crown_burst` crown may replace its ring) | `ground.T1` rings; `energy.ray_flare` cards (the cross flare is the one flash) | `ground.T2` tease ring; tease 600 ms |
| Mythic | `burst.explosion` candy in the Mythic palette (`mesh.ring_shockwave` or `mesh.shell_stack` as the hero) | `ground.T1` ring; `ground.T5` column instead of the ray cards; `energy.lightning` sugar crackle (2 bolts) | T2 tease ring; `ground.T3` for the last 1,200 ms; tease 800 ms |

**Who sees what** (PLAYBOOK 3.3, ROLL-SPEC 4; the server fires `Rolled {owner, tier, source, at}`; spectators play
at `at + REEL_MS[tier] / 1000`, the owner at its own reel end R):

| Moment | Owner (the roller) | Spectators | Flashes each |
|---|---|---|---|
| Press (altar roll) | the swoosh | the swoosh | 0 |
| Common, Rare, Epic | world burst + toast (UI) | world burst | 0 |
| Legendary | the cinematic (UI: CandyDim, halo, rays, CandyFlash, confetti); no world build-up, burst or flare while the dim is up; after the dismiss the roller aura | build-up, world burst with the capped cross flare, the roller aura on the roller | 1 each |
| Mythic | as Legendary, the Mythic cinematic | build-up, beats 1 and 2, then the Mythic hold | 1 each |
| Reduced motion | no CandyFlash, rays or confetti | no cross flare; the burst keeps its hero ring and <= 8 bits | 0 |

- Each "Before R" effect is an anticipation: it carries `meta.event.lead_ms` (or `tierLead_ms`
  300 / 600 / 800) and passes TM4 (`firing-runtime.md` 3). TM1 (peak <= 200 ms) is not its rule.
- Another player's roll is made quieter by size and count, never by opacity: the hero and every ring
  stay opaque for every viewer (C1). The old spectator opacity cap (R22) is retired.
- The altar burst plays only for altar rolls (`source == "altar"`); button rolls show the RollTag and
  PetPop, no altar burst.
- The spectators' cross flare: Emit 1, life 0.35 s, peak opacity 70 %, gone by 350 ms, LE 1, Br 3.

## 7. Temperament: motion and timing

- **Jelly, not shatter**: hero Size curves may overshoot 2-4 keys of +-5-15 % between 30 % and 60 %
  of life. Bits never crack.
- **Float up**: bits burst out at Speed 15-25 with Drag 6-9 (<= 4.2 studs exponential, <= 6.0
  half-life), then rise (Acceleration +3 to +6; flakes up to +15). Only coins and gold fall (-10 to
  -15). Bits live 0.6-1.5 s with an early Size pop.
- **Fast out, hard stop**: travel <= 1.5 H under the half-life reading (Speed <= 5.2 x Drag); every
  mover stops within 100-550 ms under both readings, and before its shortest Lifetime (U3.3).
- **The tier's time beats the role band**: a role whose Lifetime band is longer than the tier's
  visible time (bits 0.6-1.5 s against Rare's 400 ms) is left off that tier (`tiers`); it is not
  cut below its band.
- **Calm loops**: body layers live 0.8-1.2 s; motes and glints randomise >= +-30 % (TM5); a loop
  glint blinks (C2); a loop mote is a speck of Size 0.05-0.15 (K3); nothing ambient
  that is not round turns faster than 45 deg/s; inside a reveal a continuous layer keeps Rate x
  Lifetime <= 20 and peak opacity <= 0.3.
- **Two beats at most** (U10.3): delays 50-120 ms; beat 2 only for Mythic, the shop buy and a
  health-style confetti, at +300-500 ms and <= 75 % of beat 1. Inside a beat >= 80 % of the layers
  fire on its first frame (TM2): a look that comes later is a hidden Size or Transparency window, not
  an EmitDelay. The one exception is the glint tail (TM3): its slots step by `EmitDelayStep`
  60-200 ms, so the glints pop one by one in a set order, and its last spike lands >= 100 ms after
  the hero starts to leave. A stepped tail is not a beat.
- Lifetime max / min <= 2 on every layer (U2.4). A random Lifetime is not a tail: with 3-4 glints it
  pops them together about half the time.
- **Sheets end themselves (C5)**: an eroding OneShot sheet (puff, ring, swoosh) holds Transparency 0
  and cuts over its last 12-15 %; three or more copies of one sheet run out of step (Lifetime max /
  min >= 1.25, or stepped); a colour-baked sheet keeps Color #FFFFFF.
- **Loops do not pile up (TM5b)**: one live twinkle per slot (Rate x Lifetime <= 1), or a spawn
  volume two sprites wide; a mote layer and a glint layer do not share a column. A loop's coverage
  CV stays <= 0.10 (sim row).

## 8. The kit: texture roles and layouts

A card names a kit role, never an id. Twins re-tint the same texture. One effect uses <= 3 flipbook
sheets and <= 5 textures (K5). G13 plays each texture at its own layout (`properties.md` 10).

| Role | Primitive | Layout (G13) | Used for | Dark edge |
|---|---|---|---|---|
| `kit.sugar_dot` | hard disc | single | core, speck, mote, dark hole | twin or ink tint |
| `kit.soft_halo` | soft halo, colour-baked per tier | single | behind the reveal icon only | none |
| `kit.needle_twinkle` | needle twinkle: a lit star, thin ink line | 4x4 OneShot (10 frames) | glint tails, pedestal twinkles | a 1.3x ink twin under Size 0.75 |
| `kit.candy_star` | chubby candy star sticker | single | focal, frame and UI glints | twin at 0.7-1.0; baked ink from 1.5 |
| `kit.sugar_streak` | spindle streak 14:1 or longer, lit body, drawn along X | single | streaks, speed lines | a 1.2x ink motion twin |
| `kit.sugar_puff` | puff that erodes inside-out | 4x4 OneShot | poofs, contact puffs | twin below Size 1.5 |
| `kit.floss_boil` | sugar-floss billow loop | 4x4 Loop or OneShot | aura and flame bodies | twin 1.3x |
| `kit.frosting_ring` | scalloped ring breaking into sprinkle arcs | 4x4 OneShot | shockwaves, rarity rings | baked grape inner edge (Size >= 2) |
| `kit.ribbon_swoosh` | ribbon swoosh (12 sweep + 4 empty frames), lit strands | 4x4 OneShot | the dice spin-up | under-copy: the same sheet in the darkest shade, 1.04-1.08x, Z -0.2, opacity 0.8 |
| `kit.stripe_rays` | candy-stripe rays | single | reveal rays, flares | baked rim |
| `kit.candy_bits` | sprinkle, confetti, mini heart, wrapped candy | 2x2 variants, Loop at 0 fps + StartRandom | bursts, confetti, at Size 0.65-1.0 | a thin ink line (ink 30-36 % of the piece) |
| `kit.heart_sticker` | heart (hero symbol) | single | symbols, emblems | baked outline (Size >= 1.5) |
| `kit.strand_strip` | strand or ribbon strip, drawn along V | strip | beams and trails | a dark strand in the strip |
| `kit.sugar_crackle` | sugar crackle | 2x2 variants (Random or Loop) | lightning, Mythic only | deep rim |

- **Directional art** (a lit side, an upright pose or a one-way erosion): `kit.frosting_ring`,
  `kit.x.ring_band`, `kit.candy_star` (+ `.2x2`), `kit.heart_sticker`, `kit.sugar_puff`,
  `kit.sugar_dot`, `kit.needle_twinkle` (+ `.single`). From Size 0.2 their Rotation and RotSpeed
  stay within +-20 (U2.6b; a flat floor card that spins is exempt). Bits, streaks and crackle may
  turn freely.
- **Opaque art** (C1: Transparency <= 0.1 at the peak; the sheet thins it, the emitter does not):
  the ring, star, heart, puff, dot, bits and swoosh roles. Halos, rays and floss are tinted.
- **The ring's hole** grows with the sheet (inner radius / half-width per frame, `KIT_HOLE`,
  measured on the art sidecar): 0.01 at frames 1-2, 0.25 at frame 4, 0.52 at frame 6, 0.78 at
  frame 15; the static `kit.x.ring_band` has 0.46-0.63. L4 reads it: over a solid the Size must
  put the hole past the silhouette by 200 ms.
- A new sheet (`kit.x.*`) states the same three facts in its `texture` block: `directional`,
  `hole` and `ink` (`recipe-format.md` 4), copied from the art sidecar.
- **A bit plays at the Size it is drawn for (U4.1)**: `kit.candy_bits` >= 0.65, `.sprinkle` and
  `.wrapped` >= 0.7, `.confetti` >= 0.65, `.heart` >= 0.45, `kit.candy_star.2x2` >= 1.0. Under it an
  ink line would be most of the piece (ink crumbs), and the art generator refuses to draw it. Play
  fewer, bigger bits (EmitCount x (old / new Size)^2 keeps the mass for R3), or make the layer
  specks: `kit.sugar_dot` in the tier colour, no line. At most 12 hearts or wrapped candies.
- Single-image variants for a layer that shows one image: `kit.candy_bits.sprinkle`, `.confetti`,
  `.heart`, `.wrapped`; `kit.ribbon_swoosh.single` (Decal and UI cards); `kit.needle_twinkle.single`
  (ambience twinkles); `kit.candy_star.2x2` is the star's pose sheet (static, StartRandom).
- A shape the kit lacks takes a `kit.x.<name>` role drawn new at the layer's layout
  (`kit.x.floss_wisp`, `kit.x.swirl_ring`, `kit.x.ring_band`). New art is roblox-vfx-art's job:
  `kit.x.ring_band` (a static scalloped ring with a clear centre, for loop and held rings from Size
  1.5) has a generator; a disc or a bead is never a stand-in for a ring.

## 9. Shapes, the rejected v1 pack and the pitfalls

- **Shapes**: hot core -> sugar dot; needle glint -> needle twinkle; ink star -> chubby star with a
  twin; spark -> sugar streak; shard, crack, rock, debris -> **removed** (sprinkles, rounded
  confetti, mini hearts, gumdrops, wrapped candy); smoke -> sugar puff (pale body, grape twin);
  flame -> floss billow; thorny shockwave -> frosting ring; slash -> ribbon swoosh (spin-up only);
  lightning -> sugar crackle (Mythic only, <= 0.2 s, <= 2 bursts); wind -> a faint rising ribbon or
  nothing; black twin or impact frame -> a darkest-shade twin, the "impact" a scale pop 1 -> 1.12 -> 1
  in <= 120 ms.
- **The rejected v1 pack** (the user's verdict: basic; V1 FAILs any reuse by path, pixels or props):
  `fb_ring_orange`, `fb_ring_pink`, `fb_ring_violet`, `fb_puff_4x4`, `star_blue`, `star_gold`,
  `star_pink`, `sparkle_soft`, `sparkle_ink`, `halo_legendary`, `halo_mythic`, `rays_mythic`,
  `trail_streak`, `trail_streak_h`, `confetti_2x2`, `confetti_ink_2x2`, `heart_pink`, `shine_ui`
  (all `.png`). A kept v1 layer in the scene is replaced, whatever a cap allows.
- **Pitfalls to check first**: gold or pink at LE >= 1 turns white on the sky; hue-only contrast
  fails (add the dark edge); grey puffs are mud; a black twin is soot; a halo wash does nothing; a
  rainbow over one particle's life breaks CO1; pastel Neon renders white; a 3D effect behind the dim
  is wasted (play the UI burst); a rim that reads on the proof sheet vanishes in the game (size it);
  a cream body is near-white (cream is a highlight, <= 10 %); flat rings at the altar read as lines;
  two flashes in one reveal.

## 10. Writing a style file for another style

A new style copies this file's sections and fills each with its own numbers, sources and tags:

1. the tokens it comes from (a DESIGN.md with its licence kept, per the user's UI rule);
2. what changes from the library (section 1's four rows);
3. the tier or class rows (layers, particles, Size cap, white, visible time, extent);
4. anchors and cameras, with the solids and billboards to keep clear;
5. palette, darkest shades, light limits and backdrops;
6. twin colour and opacity (the style's U7.3);
7. heroes per tier and the per-viewer matrix;
8. temperament (speeds, falls or rises, beats, loop calm);
9. its kit roles and layouts, and any rejected assets.

Until fxlint has the new style's constants, lint with `meta.style` `pro` (library rules only), check
the style rows by hand, and report them as "style rows: manual".
