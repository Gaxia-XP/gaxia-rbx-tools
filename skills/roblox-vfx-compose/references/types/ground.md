# Effect types: Ground: rings, sigils, circles, portals, pillars, ambience, twinkles, guides

Generated from the starter cards (`templates/<type>/<variant>.json`, the lint-clean values) and the props study's chapter notes. Key notation and column meanings: `types.md`. The card is the source of truth: copy the card, never these tables.

Attachment tags follow the Studio orientation read of 2026-09-29 (`placement.md` 3 and 11): a pro card's identity attachment is measured [M Studio]; a Candy card's identity is the same rule taken as [Choice]; "contradicted" marks a card value the read disproved (fix it in your copy). Chapter notes below that still say "[needs Studio read]" about an attachment's axes are superseded by that read; open engine questions are in `studio-checks.md`.

## Contents

- [`ground.T1`: Ground hit and shockwave ring](#ground-t1-ground-hit-and-shockwave-ring)
- [`ground.T2`: Ground ring loop and sigil](#ground-t2-ground-ring-loop-and-sigil)
- [`ground.T3`: Summoning circle](#ground-t3-summoning-circle)
- [`ground.T4`: Portal](#ground-t4-portal)
- [`ground.T5`: Pillar and column](#ground-t5-pillar-and-column)
- [`ground.T6`: Area ambience](#ground-t6-area-ambience)
- [`ground.T7`: Twinkles](#ground-t7-twinkles)
- [`ground.guide`: Pad, path and guide](#ground-guide-pad-path-and-guide)

## `ground.T1`: Ground hit and shockwave ring

Props chapter 2.6. Cards: `ground.T1/pro.json` (PASS), `ground.T1/candy.json` (WAIVED).

Stack, placement diagram and timeline: shared with `burst.ground`, see [burst.ground](bursts.md#burst-ground-ground-hit-and-shockwave-ring).

#### Card `templates/ground.T1/pro.json`: pro, 5 layers, PASS

- **Use:** A one-off ring that opens flat on the ground, with an optional crack or scorch decal and a radial dust fan along the floor. Job reward, class reward, kind burst, focal `DustFan`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; the hit point, host centre 0.05-0.65 studs above the floor [M loops]; the library showcase parts float 4.1 up. Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the hit point, host centre 0.05-0.65 studs above the floor [M loops]; the library showcase parts float 4.1 up.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Main | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Ring | expanding_ring | Main | VPerp Top | EC 2 | 0.65..0.85 | v 0.01 sp 0,0 | 1.8±0.3>5.5±0.8@0.1>6.9±1@0.2>7.8±1.2@0.3>8.6±1.3@0.5>9.4±1.4@0.7>10.4±1.6 (custom, nearest grow fast start) | 1>0.25@0.1>0.7@0.4>0.88@0.6>1 (custom, nearest flicker decay) | #FFFFFF | 0.4 / 1 | 0.1 | -360..360 / 0..30 | kit.frosting_ring 4x4 OneShot |
| RingFC | facing_twin | Main | FC Top | EC 2 | 0.65..0.85 | v 0.01 sp 0,0 | 1.692±0.282>5.17±0.752@0.1>6.486±0.94@0.2>7.332±1.128@0.3>8.084±1.222@0.5>8.836±1.316@0.7>9.776±1.504 (custom, nearest grow fast start) | 1>0.25@0.1>0.7@0.4>0.88@0.6>1 (custom, nearest flicker decay) | #FFFFFF | 0.4 / 1 | 0 | -360..360 / 0..30 | kit.frosting_ring 4x4 OneShot |
| GroundCard | held_ground_card | Main | VPerp Top | EC 1 +100 ms | 0.6 | v 0.001 sp 0,0 | 6.5 const (constant) | 1>0@0.15>0@0.7>1 (plateau) | #FFFFFF | 0 / 5 | 0 | -180..180 / 0 | kit.x.ground_crack 4x4 OneShot |
| DarkUnder | dark_underlay (optional) | Main | VPerp Top | EC 1 +100 ms | 0.6 | v 0.001 sp 0,0 | 6.5 const (constant) | 1>0@0.15>0@0.7>1 (plateau) | #0B0820 | 0 / 1 | -0.5 | -180..180 / 0 | kit.sugar_dot |
| DustFan | radial_ground_fan | Main | FC Front | EC 12 | 0.5..0.85 | v 45..70 sp 0,360 D 7.5 locked | 1.1±0.4>3.2±0.5@0.1>4.2±0.5@0.3>4.8±0.5@0.6>5.4±0.5 (custom, nearest gentle swell) | 1>0.42@0.1>0.57@0.4>0.82@0.7>1 (custom, nearest early-peak triangle) | #FFFFFF | 0.2 / 1 | 0.05 | -360..360 / -30..30 | kit.sugar_puff 4x4 OneShot |

- **Firing:** switch-off first (U10.2); **0 ms** Ring Emit(2), RingFC Emit(2), DustFan Emit(12); **100 ms** GroundCard Emit(1), DarkUnder Emit(1); cleanup 950 ms.
- **Budget:** all 5 layers, 18 burst + 0 live.
- **Scale:** reference 20.8 studs (the largest drawn layer: Ring at 20.8 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E9, E13, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Ring` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `RingFC` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `DarkUnder` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `DustFan` G13: G13: the kit's kit.sugar_puff is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N

#### Card `templates/ground.T1/candy.json`: candy, 4 layers, WAIVED (waivers U11)

- **Use:** reward ground ring at the reveal, Epic and above. Job reward, class reward, kind burst, focal `Ring`, viewers all, reduced motion hero_only, tiers Epic, Legendary, Mythic.
- **Anchor:** world `altar.ground_fx` at (-16, 0.16, -8). Camera `CameraRoll`.
- **Host `FxHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 0.16, -8); Anchored (the ground in front of the altar).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| GroundFx | FxHost | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| SugarDustSlot1 | FxHost | (-0.447, 4.059, -1.38) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| SugarDustSlot2 | FxHost | (-3.195, 2.893, 0.027) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| SugarDustSlot3 | FxHost | (-4.059, 0.047, 1.455) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| SugarDustSlot4 | FxHost | (-2.522, -2.799, 2.104) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| SugarDustSlot5 | FxHost | (0.529, -3.964, 1.63) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| SugarDustSlot6 | FxHost | (3.317, -2.752, 0.349) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| SugarDustSlot7 | FxHost | (4.222, 0.141, -0.953) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| SugarDustSlot8 | FxHost | (2.725, 3.035, -1.477) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Ring |  | GroundFx | VPerp Top | EC 1 | 0.6 | v 0.01 sp 0,0 | 4.635>7.112@0.12>8.07@0.4>8.39 (gentle swell) | 0>0@0.85>1 (custom, nearest hold then cut) | #FFFFFF | 0 / 1 | 0.1 | -180..180 / 0 | kit.frosting_ring 4x4 OneShot |
| RingFC |  | GroundFx | FC Top | EC 1 | 0.6 | v 0.01 sp 0,0 | 4.635>7.112@0.12>8.07@0.4>8.39 (gentle swell) | 0.4>0.4@0.7>1 (hold then cut) | #FFFFFF | 0 / 1 | 0 | -15..15 / 0 | kit.frosting_ring 4x4 OneShot |
| Ring2 |  | GroundFx | VPerp Top | EC 1 +120 ms | 0.6 | v 0.01 sp 0,0 | 3.944>6.052@0.12>6.868@0.4>7.14 (gentle swell) | 0>0@0.85>1 (custom, nearest hold then cut) | #FFFFFF | 0 / 1 | 0.1 | -180..180 / 0 | kit.frosting_ring 4x4 OneShot |
| SugarDust |  | SugarDustSlot1,SugarDustSlot2, | FC Front | EC 1 | 0.5..0.7 | v 0..3 sp 0,360 D 11.6 locked | 0.168±0.067>0.471±0.101@0.1>0.639±0.101@0.4>0.74±0.101 (custom, nearest gentle swell) | 1>0.15@0.1>0.4@0.6>1 (custom, nearest early-peak triangle) | #E4DBFF | 0 / 1 | 0.05 | -15..15 / -15..15 | kit.sugar_dot |

- **Firing:** switch-off first (U10.2); **0 ms** Ring Emit(1), RingFC Emit(1), SugarDust Emit(1); **120 ms** Ring2 Emit(1); cleanup 820 ms.
- **Budget:** Epic 1 layers, 2 burst + 0 live / cap 60 pass; Legendary 2 layers, 67 burst + 0 live / cap 150 pass; Mythic 2 layers, 83 burst + 0 live / cap 250 pass.
- **Scale:** reference 21 studs (the largest drawn layer: Ring at 21.0 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E9, E13, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Ring` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Ring` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `Ring` U4.1: to the edge of the role ladder 2.4-5.6 (ring, burst) (the smallest change; the curve's shape kept)
  - `Ring` U4.5: the Candy Epic cap; the higher tiers keep their own caps
  - `Ring` U4.5: the Candy Legendary cap; the higher tiers keep their own caps
  - `Ring` waiver U2.3-birth: U2.3 exception (flash and ink cards that must hit on frame 1): the rarity ring is the reveal frame [Choice]
  - `RingFC` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `RingFC` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `RingFC` U2.6b: the sheet has a lit side (or erodes one way): the sprites differ by a small tilt, never by a turn
  - `RingFC` U4.1: to the edge of the role ladder 2.4-5.6 (ring, burst) (the smallest change; the curve's shape kept)
  - `RingFC` U4.5: the Candy Epic cap; the higher tiers keep their own caps
  - `RingFC` U4.5: the Candy Legendary cap; the higher tiers keep their own caps
  - `RingFC` waiver U2.3-birth: U2.3 exception (flash and ink cards that must hit on frame 1): the camera-facing ring is the reveal frame (born at T 0.4) [Choice]
  - `Ring2` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - ... 12 more in the card
- **Per tier:** `Ring` Size: Epic 2.762>4.238@0.12>4.809@0.4>5, Legendary 4.143>6.357@0.12>7.214@0.4>7.5; `RingFC` Size: Epic 2.762>4.238@0.12>4.809@0.4>5, Legendary 4.143>6.357@0.12>7.214@0.4>7.5; `SugarDust` EmitCount: Legendary 8, Mythic 10.

## `ground.T2`: Ground ring loop and sigil

Props chapter 2.19. Cards: `ground.T2/pro.json` (PASS), `ground.T2/candy.json` (PASS).

**Stack** One flat loop on the floor, in one of three forms: a held sigil (constant size), a breathing ring (grows and fades) or a spinning ring. Optional underglow (LE 1, Br 0.15, 1.6–2.8× the ring) and a dark twin [M].:


**Placement.**

- **Attachment:** HRP + (0, −3, 0), or 0.05–0.65 studs above the floor on an invisible floor part [M]. Locked on 65% [M].
- **Held sigil** [M]:
  - Size 10 (4 H), Rate 5 × life 1 = 3.75 live;
  - plateau opacity;
  - LE 1 on 11 of 17 layers, Br 1.67, Z 0.48.
- **Breathing ring:** Rate 10, life 0.55, grows to 11 while fading out: 5 live [M].
- **Spinning ring:** Size 5.6, RotSpeed 500 [300–1000], Rate 10: 10 live [M].
- **Loops stay thin:** 3.75–10 live [M].

**Timeline.**

A loop (Enabled) on 100% of these layers.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** Pick one form; median 2 flat layers per group (max 5) [M].
- **Candy (Legendary and Mythic reel tease on the stage)** [Choice]:
  - TeaseRing Size 4.2 → 4.8 with a slow breath (Rate 1.5, life 1);
  - InkTwin 1.08× (not 1.25×: on a thin band 1.25× draws a second ring);
  - peak opacity 0.9 and 0.5;
  - tilted 10° toward CameraRoll (U11; Studio check CAM.2);
  - Enabled at reel start, disabled 600 ms before the reveal;
  - 3 live.

#### Card `templates/ground.T2/pro.json`: pro, 3 layers, PASS

- **Use:** A ring or sigil that stays on the floor while something is active: held (constant size), breathing (grows and fades) or spinning. Job reward, class reward, kind loop, focal `breathing_ring`, viewers all, reduced motion hero_only.
- **Anchor:** character `character.HumanoidRootPart`; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground. Camera `booth_wide`.
- **Host `HumanoidRootPart`:** Part, size (2, 2, 1), facing anchor; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Floor | HumanoidRootPart | (0, -3, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| held_sigil | alternative (pick one): held | Floor | VPerp Top | loop Rate 5 | 1 | v 0.001 sp 0,0 locked | 10 const (constant) | 1>0@0.2>0@0.8>1 (plateau) | #D174FF | 1 / 1.67 | 0.48 | -360..360 / 0 | kit.frosting_ring 4x4 OneShot |
| breathing_ring | alternative (pick one): brea | Floor | VPerp Top | loop Rate 10 | 0.55 | v 0.001 sp 0,0 | 0>4.5@0.1>6.2@0.2>7.8@0.3>9.4@0.5>11@0.7>13.2 (grow fast start) | 0>0.1@0.2>0.5@0.6>1 (linear fade) | #FFFFFF | 1 / 1 | 0 | -360..360 / 0 | kit.frosting_ring 4x4 OneShot |
| spinning_ring | alternative (pick one): spin | Floor | VPerp Top | loop Rate 10 | 1 | v 0.01 sp 0,0 | 5.6 const (constant) | 1>0@0.3>0@0.7>1 (plateau) | #FFFFFF | 1 / 5 | 0 | -180..180 / 400..750 | kit.frosting_ring 4x4 OneShot |

- **Firing:** switch-off first (U10.2); **0 ms** held_sigil Enabled = true (loop, Rate 5), breathing_ring Enabled = true (loop, Rate 10), spinning_ring Enabled = true (loop, Rate 10); cleanup on stop + 1100 ms; loop {"layers": ["held_sigil", "breathing_ring", "spinning_ring"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 1100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 3 layers, 0 burst + 20.5 live.
- **Scale:** reference 5 studs (the R6 character (H = 5 studs); the largest layer, breathing_ring, draws 26.4 studs).
- **Unknowns:** E9 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `held_sigil` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `breathing_ring` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `spinning_ring` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou

#### Card `templates/ground.T2/candy.json`: candy, 2 layers, PASS

- **Use:** build-up tease ring on the altar stage during the Legendary (2600 ms) and Mythic (3200 ms) reels. Job reward (cinematic), class cinematic, kind loop, focal `TeaseRing`, viewers all, reduced motion hero_only, tiers Legendary, Mythic.
- **Anchor:** world `altar.stage_anchor` at (-16, 1.76, -8). Camera `CameraRoll`.
- **Host `FxHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 1.76, -8); Anchored (stage centre).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Tease | FxHost | (0, 0, 0) | (0.951, 0, -0.309) / (0.054, 0.985, 0.165) | [Choice] 10 deg tilt; Studio check CAM.2 |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| TeaseRing |  | Tease | VPerp Top | loop Rate 1.5 | 1 | v 0.001 sp 0,0 locked | 4.2>4.8 (gentle swell) | 1>0.1@0.2>0.1@0.8>1 (plateau) | #FF9F1C | 0.2 / 1.5 | 0.5 | -180..180 / 20..30 | kit.x.ring_band |
| InkTwin |  | Tease | VPerp Top | loop Rate 1.5 | 1 | v 0.001 sp 0,0 locked | 4.536>5.184 (gentle swell) | 1>0.5@0.2>0.5@0.8>1 (plateau) | #0B0820 | 0 / 1 | 0.4 | -180..180 / 20..30 | kit.x.ring_band |

- **Firing:** switch-off first (U10.2); **0 ms** TeaseRing Enabled = true (loop, Rate 1.5), InkTwin Enabled = true (loop, Rate 1.5); cleanup on stop + 1100 ms; loop {"layers": ["TeaseRing", "InkTwin"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 1100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** Legendary 1 layers, 0 burst + 3 live / cap 60 pass; Mythic 1 layers, 0 burst + 3 live / cap 60 pass.
- **Scale:** reference 10.368 studs (the largest drawn layer: InkTwin at 10.368 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E13 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `TeaseRing` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note a
  - `InkTwin` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note a
- **Per tier:** `TeaseRing` Color: Legendary #FF9F1C, Mythic #FF7AB6.

## `ground.T3`: Summoning circle

Props chapter 2.20. Cards: `ground.T3/pro.json` (PASS), `ground.T3/candy.json` (PASS).

**Stack** - Floor rings (small and large, spinning, Z 1);
- rim pillars (VelocityParallel from a Disc Surface with ShapePartial 0);
- motes from the disc surface;
- arc beams (×4) and a column wisp beam;
- lights.

Library: 93 live [M].

**Placement.**

```
side view                          the plate: Part 0.001 x 7 x 7 (radius 0.7 H), thin axis X -> turned X-up [M Studio: Z 90]
     | ColumnWisp beam (7 -> 10 wide)
  |  |  |  RimPillars: Disc Surface, ShapePartial 0 -> on the rim; direction Right = the plate's up
 =(==*==)= FloorRingSmall 3.7 / FloorRingLarge 6.1, RotSpeed 750, shrinking (Size -> 0)
     Attachment#1 at the plate centre; RingArc1..4: Rim1 -> Rim2 -> Rim3 -> Rim4 -> Rim1 at radius 3.5,
     90 deg apart (4.95 = 3.5 x sqrt 2 = the catalog distance), CurveSize 0 / -3.5, Segments 100
```

- **The plate is the emitter.** Disc + Surface on the Part host puts the pillars on the rim with no script [M][S].
- **Direction "Right" is up** because the plate is turned X-up [M Studio: Z 90].
- **The PointLight at Brightness 555** is a CO4 fail; Candy uses ≤ 1 light at Br ≤ 2 [M][PLAYBOOK 3.9].
- **Four explicit arcs.** v1 wrote the arcs as one row "×4 on Attachment#1". The library distance 4.95 = 3.5·√2 says each arc runs rim to rim across a quarter; the recipe gives four rim attachments at radius 3.5 in plate coordinates and one beam per quarter, each curving one end (CurveSize0 0, CurveSize1 −3.5) [I from the distance].

**Timeline.**

A loop: everything Enabled, no EmitCount.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 10 layers (4 emitters, 4 arcs, the column wisp, the lights), 93 live on average (103 at Lifetime.max).
- **Candy (Mythic summon stage, the last 1200 ms of the 3200 ms reel, on top of the T2 tease ring)** [Choice]:
  - RimStreaks and StageMotes from 8 rim attachments at radius 4.6 around the stage centre;
  - a PointLight tweened 0 → 1.5 over 400 ms;
  - 19.6 live; RimStreaks now carry an explicit loop (Rate 2, Enabled);
  - no flash, no strobe.

#### Card `templates/ground.T3/pro.json`: pro, 10 layers, PASS

- **Use:** A floor circle with rising rim streaks, a column wisp and motes: a place where something is summoned or charged. Job reward, class reward, kind loop, focal `RimPillars`, viewers all, reduced motion hero_only.
- **Anchor:** part `Plate`; on the floor, thin axis X turned up (the plate lies flat) [I from the capture]. Camera `booth_wide`.
- **Host `Plate`:** Part, size (0.001, 7, 7), Transparency 1, facing anchor; on the floor, thin axis X turned up (the plate lies flat) [I from the capture].

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Attachment#1 | Plate | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | contradicted: card identity; measured (0, 0, -90) on a plate turned Z 90: placement.md 11 |
| Rim1 | Plate | (0, 3.5, 0) | (1, 0, 0) / (0, 1, 0) | contradicted: card identity; measured: turned so X runs along the tangent: placement.md 11 |
| Rim2 | Plate | (0, 0, 3.5) | (1, 0, 0) / (0, 1, 0) | contradicted: card identity; measured: turned so X runs along the tangent: placement.md 11 |
| Rim3 | Plate | (0, -3.5, 0) | (1, 0, 0) / (0, 1, 0) | contradicted: card identity; measured: turned so X runs along the tangent: placement.md 11 |
| Rim4 | Plate | (0, 0, -3.5) | (1, 0, 0) / (0, 1, 0) | contradicted: card identity; measured: turned so X runs along the tangent: placement.md 11 |
| ColumnTop | Plate | (7, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| FloorRingSmall | spinning_ring | Attachment#1 | VPerp Top | loop Rate 10 | 1 | v 0.001 sp 0,0 | 3.7>0 (linear shrink) | 1>0@0.196>0 (fade-in hold) | #8D60FF | 1 / 5 | 1 | -180..180 / 750 | kit.frosting_ring 4x4 OneShot |
| FloorRingLarge |  | Attachment#1 | VPerp Top | loop Rate 3 | 1 | v 0.001 sp 0,0 | 6.125>0 (linear shrink) | 1>0@0.196>0 (fade-in hold) | #8D60FF | 1 / 15 | 1 | -180..180 / 750 | kit.frosting_ring 4x4 OneShot |
| RimPillars | rim streaks | Plate | VPar Right | loop Rate 10 | 3 | v 0.001 sp 0,0 locked Disc Surface Outward | 3 const sq 0>-1.725@0.053>-1.613@0.13>0.337@0.154>1.012@0.237>-0.6@0.256>-1.65@0.314>1.087@0.405>2.025@0.52>-0.262@0.573>-1.275@0.69>0.225@0.754>1.313@0.836>0.262@0.902>0 (constant) | 1>0.551@0.015>0.368@0.047>0.092@0.101>0@0.148>0@0.755>0.092@0.812>0.341@0.907>0.605@0.963>1 (custom, nearest plateau) | #8D60FF | 0 / 5 | 0 | 90 / 0 | kit.sugar_streak |
| Motes |  | Plate | FC Right | loop Rate 40 | 1..1.5 | v 5 sp 15,15 Disc Surface Outward | 0.05>0 (linear shrink) | 0 const (constant) | #FFFFFF | 0 / 50 | 0 | 0 / 0 | kit.sugar_dot |

| Strip | Role | a0 > a1 (far end) | Geometry | Texture mode | Transparency | Color | LE / Br | Z | Fire | Texture, axis |
|---|---|---|---|---|---|---|---|---|---|---|
| RingArc1 |  | Rim1 > Rim2 ([I] 4 rim points at radi) | W 1>1, Curve 0/-3.5, Seg 100, FaceCam False | Stretch len 0.1 speed 4 | 0 const | #8D60FF>#8D60FF | 0 / 5 | 0 | loop | kit.strand_strip U |
| RingArc2 |  | Rim2 > Rim3 ([I] 4 rim points at radi) | W 1>1, Curve 0/-3.5, Seg 100, FaceCam False | Stretch len 0.1 speed 4 | 0 const | #8D60FF>#8D60FF | 0 / 5 | 0 | loop | kit.strand_strip U |
| RingArc3 |  | Rim3 > Rim4 ([I] 4 rim points at radi) | W 1>1, Curve 0/-3.5, Seg 100, FaceCam False | Stretch len 0.1 speed 4 | 0 const | #8D60FF>#8D60FF | 0 / 5 | 0 | loop | kit.strand_strip U |
| RingArc4 |  | Rim4 > Rim1 ([I] 4 rim points at radi) | W 1>1, Curve 0/-3.5, Seg 100, FaceCam False | Stretch len 0.1 speed 4 | 0 const | #8D60FF>#8D60FF | 0 / 5 | 0 | loop | kit.strand_strip U |
| ColumnWisp |  | Attachment#1 > ColumnTop ([I] 7 studs along the pl) | W 7>10, Curve 0/0, Seg 10, FaceCam True | Stretch len 0.5 speed 0.5 | 0>0@0.657>1 | #8D60FF>#8D60FF | 0 / 5 | 0 | loop | kit.strand_strip U |

- **Lights** (Lights) on `Plate`: {"SpotLight": {"Brightness": 5, "Range": 15, "Angle": 45, "Face": "Right", "Shadows": false, "Color": "#8D60FF"}, "PointLight": {"Brightness": 555, "Range": 6, "Shadows": true, "Color": "#A67DFF"}}; tiers all.

- **Firing:** switch-off first (U10.2); **0 ms** FloorRingSmall Enabled = true (loop, Rate 10), FloorRingLarge Enabled = true (loop, Rate 3), RimPillars Enabled = true (loop, Rate 10), Motes Enabled = true (loop, Rate 40), RingArc1 Enabled = true (loop), RingArc2 Enabled = true (loop), RingArc3 Enabled = true (loop), RingArc4 Enabled = true (loop), ColumnWisp Enabled = true (loop), Lights Enabled = true (loop); cleanup on stop + 3100 ms; loop {"layers": ["FloorRingSmall", "FloorRingLarge", "RimPillars", "Motes", "RingArc1", "RingArc2", "RingArc3", "RingArc4", "ColumnWisp", "Lights"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 3100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 4 layers, 0 burst + 103 live.
- **Scale:** reference 12.25 studs (the largest drawn layer: FloorRingLarge at 12.25 studs (2 x peak Size, beam width or mesh ).
- **Unknowns:** E2, E5, E6, E9, E13, E19, Q2 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `FloorRingSmall` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `FloorRingLarge` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
- **Placement notes:** Plate-local coordinates: X is the plate normal (up once the plate is turned), Y and Z span the plate.

#### Card `templates/ground.T3/candy.json`: candy, 3 layers, PASS

- **Use:** Mythic summon stage: the last 1200 ms of the 3200 ms Mythic reel, on top of the T2 tease ring. Job reward (cinematic), class cinematic, kind loop, focal `RimStreaks`, viewers all, reduced motion hero_only, tiers Mythic.
- **Anchor:** world `altar.stage_anchor` at (-16, 1.76, -8). Camera `CameraRoll`.
- **Host `FxHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 1.76, -8); Anchored (stage centre).
- **Part `StageBox`:** Part, size (6.6, 0.1, 6.6); world position (-16, 1.76, -8); Anchored.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Rim1 | FxHost | (4.6, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| Rim2 | FxHost | (3.253, 0, 3.253) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| Rim3 | FxHost | (0, 0, 4.6) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| Rim4 | FxHost | (-3.253, 0, 3.253) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| Rim5 | FxHost | (-4.6, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| Rim6 | FxHost | (-3.253, 0, -3.253) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| Rim7 | FxHost | (0, 0, -4.6) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| Rim8 | FxHost | (3.253, 0, -3.253) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| LightAtt | FxHost | (0, 2, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| RimStreaks |  | Rim1,Rim2,Rim3,Rim4,Rim5,Rim6, | VPar Top | loop Rate 2.2 x1 copies | 0.5..0.7 | v 20.1..30.15 sp 0,0 D 6.7 locked | 0.35 const (constant) | 1>0@0.15>0@0.7>1 (plateau) | #FF7AB6 | 0 / 1.2 | 0.3 | 0 / 0 | kit.sugar_streak |
| StageMotes |  | StageBox | FC Top | loop Rate 6 | 0.84..1.56 | v 8..16 sp 20,20 D 4 a (0,1,0) | 0>0.09@0.25>0 (early pop) | 0>0@0.8>1 (custom, nearest hold then cut) | #FFFFFF | 0 / 1 | 0.2 | -15..15 / -15..15 | kit.sugar_dot |

- **Light** (Lights) on `LightAtt`: {"PointLight": {"Color": "#FF7AB6", "Brightness": 1.5, "Range": 10}}; tiers ['Mythic'].

- **Firing:** switch-off first (U10.2); **0 ms** RimStreaks Enabled = true (loop, Rate 2.2), StageMotes Enabled = true (loop, Rate 6), Light Enabled = true (loop); cleanup on stop + 1500 ms; loop {"layers": ["RimStreaks", "StageMotes", "Light"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 1500 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** Mythic 2 layers, 0 burst + 21.68 live / cap 300 pass.
- **Scale:** reference 0.9 studs (the largest drawn layer: StageMotes at 0.9 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E2 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `RimStreaks` G3: the study's copies counts every instance; the schema's copies is per parent (instances = parents x copies)
  - `RimStreaks` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `RimStreaks` U3.3: Candy: Speed 9 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 0.50 s) inside Lifetime min 0.5 s
  - `RimStreaks` U3.3: reach kept at 4.50 studs (Speed / Drag): the piece stops sooner, not nearer
  - `RimStreaks` U10.4: section 3 #31: Rate x Lifetime >= 1.5 (2.2 x 0.7 s), so the loop never blinks empty
  - `StageMotes` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `StageMotes` U2.6b: the sheet has a lit side (or erodes one way): the sprites differ by a small tilt, never by a turn
  - `StageMotes` U2.6b: a slow sway keeps the lit side up
  - `StageMotes` U3.3: Candy: Speed 4 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 0.98 s) inside Lifetime min 1 s
  - `StageMotes` U3.3: reach kept at 4.00 studs (Speed / Drag): the piece stops sooner, not nearer
  - `StageMotes` U4.1: into the K3 band 0.05-0.15 (mote, loop) (the curve's shape kept)
  - `StageMotes` TM5: +-30 % about the mean: particles born together no longer die together (the loop does not pulse)
  - `StageMotes` R3: mass 1.7 vs hero 1.37: a support stays under 0.45 x the hero (Size x 0.60)
  - `StageMotes` U3.3: Candy: Speed 13.6 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 0.83 s) inside Lifetime min 0.84 s
  - ... 1 more in the card

## `ground.T4`: Portal

Props chapter 2.21. Cards: `ground.T4/pro.json` (PASS), `ground.T4/candy.json` (PASS).

**Stack** On one Front-facing attachment:
- rim (Z 1);
- dark core (Z 0.5);
- suck ring (Z 0);
- enter lines (Z 1);
- collapse ring (Z 1).

**Placement.**

- **Host:** a 1 × 1 × 1 part floating 4.45 studs up (0.9 H); the Main attachment's Front faces the viewer [M][I].
- **Vertical cards:** VelocityPerpendicular with **Front**, Speed 0.001 [M].
- **Z order:** rim (Z 1) > core (Z 0.5) > suck (Z 0) [M].
- **Weakness:** EmitCount 10 at Rotation 0 stacks ten identical copies that only add brightness [M].

**Timeline.**

Every layer fires EmitCount 10 at +100 ms. The ring shows at +0.26–0.27 s and peaks at +0.34–0.40 s; the collapse runs 0.57–1.10 s [S].

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 5 layers, one burst.
- **Candy (arrival or teleport portal)** [Choice]:
  - RimOpen: EmitCount 1, pops open in 150 ms with a 3% overshoot;
  - RimHold and CoreHold loops: Rate 1.5, random Rotation, core #231C57 (never black);
  - Swirl at RotSpeed 180–240;
  - Sprinkles falling into the core (negative Speed);
  - RimClose on close;
  - 9 live plus 2 burst;
  - the rim coloured by rarity when a pet arrives, or primary #8BE22B for doors (the `Door` tier in the JSON).

#### Card `templates/ground.T4/pro.json`: pro, 5 layers, PASS

- **Use:** A vertical ring that opens, holds a dark core, pulls lines inward and collapses. Job reward, class reward, kind burst, focal `Suck`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; portal centre 4.45 studs above the floor [M showcase]; Front faces the viewer [I]. Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 1, facing anchor; portal centre 4.45 studs above the floor [M showcase]; Front faces the viewer [I].

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Main | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Rim |  | Main | VPerp Front | EC 10 +100 ms | 1 | v 0.001 sp 1,1 locked | 3 const (constant) | 1>0@0.1>0 (fade-in hold) | #62FF7A | 1 / 1 | 1 | 0 / 1000 | kit.frosting_ring 4x4 OneShot |
| Core |  | Main | VPerp Front | EC 10 +100 ms | 1 | v 0.001 sp 0,0 locked | 2 const (constant) | 1>0@0.1>0 (fade-in hold) | #0B0820 | 0 / 1 | 0.5 | 0 / 1000 | kit.soft_halo |
| Suck |  | Main | VPerp Front | EC 10 +100 ms | 1 | v 0.001 sp 0,0 locked | 5.485>2.087 (partial shrink) | 1>0@0.499>1 (triangle) | #62FF7A | 1 / 10 | 0 | 0 / 500 | kit.x.swirl_ring |
| LinesEnter |  | Main | VPar Front | EC 10 +100 ms | 0.5 | v 15 sp 80,80 locked | 2.33>0 sq 0.5 const (linear shrink) | 1>1@0.198>0@0.5>1@0.799>1 (custom, nearest triangle) | #62FF7A | 1 / 1 | 1 | -90 / 0 | kit.sugar_streak |
| CollapseEnter |  | Main | VPerp Front | EC 10 +100 ms | 1 | v 0.001 sp 1,1 locked | 2.476>0 (linear shrink) | 1>0@0.1>0 (fade-in hold) | #62FF7A | 1 / 10 | 1 | 0 / 1000 | kit.frosting_ring 4x4 OneShot |

- **Firing:** switch-off first (U10.2); **100 ms** Rim Emit(10), Core Emit(10), Suck Emit(10), LinesEnter Emit(10), CollapseEnter Emit(10); cleanup 1200 ms.
- **Budget:** all 5 layers, 50 burst + 0 live.
- **Scale:** reference 10.97 studs (the largest drawn layer: Suck at 10.97 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E2, E5, E9, E13 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Rim` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `Suck` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note a
  - `CollapseEnter` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou

#### Card `templates/ground.T4/candy.json`: candy, 6 layers, PASS

- **Use:** arrival or teleport portal (a pad, a pet arriving, a zone door); tier-neutral, rim coloured by rarity when a pet arrives. Job reward, class reward, kind loop, focal `RimOpen`, viewers all, reduced motion hero_only, tiers Common, Rare, Epic, Legendary, Mythic.
- **Anchor:** part `PortalHost`; portal centre 3.2 studs above the floor, Front toward the player's approach. Camera `booth_wide`.
- **Host `PortalHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; portal centre 3.2 studs above the floor, Front toward the player's approach.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Portal | PortalHost | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| RimOpen |  | Portal | VPerp Front | EC 1 | 0.5 | v 0.001 sp 0,0 locked | 0>3.3@0.3>3.2@0.5>3.2 (custom, nearest grow fast start) | 0>0@0.8>1 (custom, nearest hold then cut) | #B07CFF | 0 / 1.2 | 1 | -180..180 / 60..90 | kit.x.ring_band |
| RimHold |  | Portal | VPerp Front | loop Rate 1.5 | 1.2 | v 0.001 sp 0,0 locked | 3.2 const (constant) | 1>0@0.2>0@0.8>1 (plateau) | #B07CFF | 0 / 1.2 | 1 | -180..180 / 60..90 | kit.x.ring_band |
| CoreHold |  | Portal | VPerp Front | loop Rate 1.5 | 1.2 | v 0.001 sp 0,0 locked | 2.3 const (constant) | 1>0@0.2>0@0.8>1 (plateau) | #231C57 | 0 / 1 | 0.5 | -180..180 / 0 | kit.soft_halo |
| Swirl |  | Portal | VPerp Front | loop Rate 2 | 1.2 | v 0.001 sp 0,0 locked | 3.255>1.266 (partial shrink) | 1>0.3@0.5>1 (triangle) | #E4DBFF | 0 / 1 | 0.8 | -180..180 / 180..240 | kit.x.swirl_ring |
| Sprinkles |  | Portal | FC Front | loop Rate 6 | 0.5 | v -6..-4 sp 80,80 locked | 0>0.35@0.1>0 (custom, nearest early pop) | 0 const (constant) | #FFFFFF | 0 / 1 | 1.2 | 0..360 / 0 | kit.candy_bits 2x2 Loop 0fps SR |
| RimClose |  | Portal | VPerp Front | EC 1 | 0.4 | v 0.001 sp 0,0 locked | 3.2>0 (linear shrink) | 1>0@0.1>0@0.75>1 (custom, nearest plateau) | #B07CFF | 0 / 1.2 | 1 | -180..180 / 60..90 | kit.x.ring_band |

- **Firing:** switch-off first (U10.2); **0 ms** RimOpen Emit(1), RimHold Enabled = true (loop, Rate 1.5), CoreHold Enabled = true (loop, Rate 1.5), Swirl Enabled = true (loop, Rate 2), Sprinkles Enabled = true (loop, Rate 6), RimClose Emit(1); cleanup 600 ms; loop {"layers": ["RimHold", "CoreHold", "Swirl", "Sprinkles"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 1300 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** Common 4 layers, 2 burst + 9 live / cap 300 pass; Rare 4 layers, 2 burst + 9 live / cap 300 pass; Epic 4 layers, 2 burst + 9 live / cap 300 pass; Legendary 4 layers, 2 burst + 9 live / cap 300 pass; Mythic 4 layers, 2 burst + 9 live / cap 300 pass.
- **Scale:** reference 7.2 studs (the largest drawn layer: Swirl at 7.2 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E13, E16 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `RimOpen` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note a
  - `RimOpen` U4.5: the Candy Common cap; the higher tiers keep their own caps
  - `RimHold` R3: a timed phase of the one rim (open, hold, close never overlap); R3, U1.1 and U12.2 weigh it with its base as one element
  - `RimHold` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note a
  - `RimHold` U4.5: the Candy Common cap; the higher tiers keep their own caps
  - `Swirl` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note a
  - `Swirl` U4.5: the Candy Common cap; the higher tiers keep their own caps
  - `Swirl` R3: mass 21.8 vs hero 39.6: a support stays under 0.45 x the hero (Size x 0.90)
  - `Sprinkles` U2.3: born at full size; a 10% grow-in hides the birth
  - `Sprinkles` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Sprinkles` G13: G13: the kit's kit.candy_bits is a Grid2x2 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N
  - `Sprinkles` U2.6: section 3 #13: the sprites of one emitter never share one angle
  - `RimClose` R3: a timed phase of the one rim (open, hold, close never overlap); R3, U1.1 and U12.2 weigh it with its base as one element
  - `RimClose` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note a
  - ... 3 more in the card
- **Per tier:** `RimOpen` Color: Common #9AA3B8, Rare #4DA8FF, Epic #B07CFF, Legendary #FF9F1C, Mythic #FF7AB6, Door #8BE22B; `RimOpen` Size: Common 0>2.5@0.3>2.424@0.5>2.424; `RimHold` Color: Common #9AA3B8, Rare #4DA8FF, Epic #B07CFF, Legendary #FF9F1C, Mythic #FF7AB6, Door #8BE22B; `RimHold` Size: Common 2.5 const; `Swirl` Size: Common 2.26>0.879; `RimClose` Color: Common #9AA3B8, Rare #4DA8FF, Epic #B07CFF, Legendary #FF9F1C, Mythic #FF7AB6, Door #8BE22B; `RimClose` Size: Common 2.5>0.

## `ground.T5`: Pillar and column

Props chapter 2.22. Cards: `ground.T5/pro.json` (PASS), `ground.T5/candy.json` (PASS).

**Stack** - **Particle column:** Body + Streaks + BaseFan + FloorGlow / FloorDark. This is 1,033 live in the library [M].
- **Beam column**, which does the same job with 2 beams and 24 live [M]: BeamColumn1 (width 7) and BeamColumn2 (width 8), each from ColTop (HRP + (0, 3, 0)) to ColBottom (HRP + (0, −3, 0)) (uncaptured).

**Placement.**

- **Particle column:** a Part 24 × 1 × 24, attachment A at (0, 0, 0), 0.5 studs above the floor [M].
- **Beam column:** BeamColumn1 width 7 and BeamColumn2 width 8, FaceCamera, TextureSpeed 3, Transparency 1 → 0.5 @0.1 … 0.5 @0.9 → 1 along the length, LE 1, Br 5, Z −1 [M]. The unit was never captured, so the read is [M] only.
- **Prefer the beam column:** the same read at 2% of the particles.

**Timeline.**

A loop. The campfire adds EmitCount 1 flourishes at EmitDelay 0.15.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** The beam column (24 live) over the particle column (1,033 live).
- **Candy (Legendary and Mythic light column at the altar)** [Choice]:
  - BodyBeam 6.4 → 4.0 (the GlowRing width, tapered), tier gradient, LE 0;
  - InkEdge 7 → 4.6 (#0B0820, opacity 0.25);
  - CoreStrand 1.2 → 0.8 (the only LE 1 layer);
  - Sprinkles (one emitter per colour);
  - a PointLight (Range 12 after the section 5 fix);
  - ColBottom at y 1.76, ColTop at y 26;
  - on at R, fading out from R + 1200 ms;
  - 18 live;
  - no smoke.
  - Mythic only when composed with the reveal (section 5, C15).

#### Card `templates/ground.T5/pro.json`: pro, 7 layers, PASS

- **Use:** A vertical column rising from a floor patch: fire, wind or light. Job reward, class reward, kind loop, focal `Body`, viewers all, reduced motion hero_only.
- **Anchor:** part `Plate`; on the floor, centre 0.5 above it. Camera `booth_wide`.
- **Host `Plate`:** Part, size (24, 1, 24), Transparency 1, facing anchor; on the floor, centre 0.5 above it.
- **Part `HumanoidRootPart`:** Part, size (2, 2, 1) (existing); character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| A | Plate | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| ColTop | HumanoidRootPart | (0, 3, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| ColBottom | HumanoidRootPart | (0, -3, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Body |  | A | FC Top | loop Rate 100 | 0.5..1 | v 100..125 sp 20,20 D 5 locked | 7.062>4.437@0.538>6 (custom, nearest partial shrink) | 1>0@0.071>0@0.83>1 (custom, nearest plateau) | #FF0000/#FF1100/#FF5500 | 0.55 / 1.905 | 1.2 | -360..360 / -360..360 | kit.floss_boil 4x4 Loop 1fps |
| Streaks |  | A | VPar Top | loop Rate 400 | 0.5..1 | v 5..85 sp 30,30 D 5 a (0,90,0) locked | 0>1.375±0.688@0.36>0.875±0.119@0.864>0 sq 0>3 (custom, nearest mid pop) | 1>0@0.071>0@0.83>1 (custom, nearest plateau) | #FF0000/#FF1100/#FF5500 | 1 / 3.57 | 1 | -90 / 0 | kit.sugar_streak |
| BaseFan |  | A | FC Front | loop Rate 100 | 0.5..1 | v 25..50 sp 0,360 D 5 | 10>0 (linear shrink) | 1>0.762@0.499>1 (triangle) | #434343 | 0 / 1 | 0 | -360..360 / -360..360 | kit.sugar_puff 4x4 OneShot |
| FloorGlow |  | A | VPerp Top | loop Rate 0.25 | 6..7 | v 0.01 sp 0,0 | 18 const (constant) | 1>0@0.202>0@0.813>1 (plateau) | #FF6600 | 1 / 1.665 | 1 | -360..360 / 0 | kit.x.ground_crack |
| FloorDark |  | A | VPerp Top | loop Rate 0.25 | 6..7 | v 0.01 sp 0,0 | 16 const (constant) | 1>0.575@0.408>0.644@0.758>1 (custom, nearest plateau) | #0B0820 | 0 / 1.665 | 0 | -360..360 / 0 | kit.x.ground_crack |

| Strip | Role | a0 > a1 (far end) | Geometry | Texture mode | Transparency | Color | LE / Br | Z | Fire | Texture, axis |
|---|---|---|---|---|---|---|---|---|---|---|
| BeamColumn1 |  | ColTop > ColBottom ([M] Bottom) | W 7>7, Curve 0/0, Seg 10, FaceCam True | Stretch len 1 speed 3 | 1>0.501@0.099>0.499@0.897>1 | #6EFF54>#6EFF54 | 1 / 5 | -1 | loop | kit.strand_strip U |
| BeamColumn2 |  | ColTop > ColBottom ([M] Bottom) | W 8>8, Curve 0/0, Seg 10, FaceCam True | Stretch len 1 speed 3 | 1>0.501@0.099>0.499@0.897>1 | #6EFF54>#6EFF54 | 1 / 5 | -1 | loop | kit.strand_strip U |

- **Firing:** switch-off first (U10.2); **0 ms** Body Enabled = true (loop, Rate 100), Streaks Enabled = true (loop, Rate 400), BaseFan Enabled = true (loop, Rate 100), FloorGlow Enabled = true (loop, Rate 0.25), FloorDark Enabled = true (loop, Rate 0.25), BeamColumn1 Enabled = true (loop), BeamColumn2 Enabled = true (loop); cleanup on stop + 7100 ms; loop {"layers": ["Body", "Streaks", "BaseFan", "FloorGlow", "FloorDark", "BeamColumn1", "BeamColumn2"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 7100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 5 layers, 0 burst + 603.5 live.
- **Scale:** reference 36 studs (the largest drawn layer: FloorGlow at 36 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E2, E5, E9, E13, E18, Q2 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Body` G13: G13: the kit's kit.floss_boil is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N
  - `BaseFan` G13: G13: the kit's kit.sugar_puff is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N

#### Card `templates/ground.T5/candy.json`: candy, 5 layers, PASS

- **Use:** rarity light column at the altar for Legendary and Mythic reveals, seen by the roller and by spectators. Job reward (cinematic), class cinematic, kind loop, focal `BodyBeam`, viewers all, reduced motion hero_only, tiers Mythic.
- **Anchor:** world `altar.stage_anchor` at (-16, 1.76, -8). Camera `CameraRoll`.
- **Host `FxHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 1.76, -8); Anchored (stage centre).
- **Part `SprinkleBox`:** Part, size (5, 0.1, 5); world position (-16, 1.76, -8); Anchored.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| ColBottom | FxHost | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| ColTop | FxHost | (0, 24.24, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| LightAtt | FxHost | (0, 4.24, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Sprinkles |  | SprinkleBox | VPar Top | loop Rate 10 | 0.6..0.9 | v 12..20 sp 5,5 D 5.6 locked | 0.35 const (constant) | 1>0@0.1>0@0.75>1 (custom, nearest plateau) | #FFE98A | 0 / 1.2 | 0.5 | 0 / 0 | kit.candy_bits 2x2 Loop 0fps SR |

| Strip | Role | a0 > a1 (far end) | Geometry | Texture mode | Transparency | Color | LE / Br | Z | Fire | Texture, axis |
|---|---|---|---|---|---|---|---|---|---|---|
| BodyBeam |  | ColBottom > ColTop ([Choice] world y 26.0: c) | W 6.4>4, Curve 0/0, Seg 10, FaceCam True | Stretch len 1 speed 1.5 | 1>0.7@0.1>0.7@0.8>1 | #FFE98A>#FFC93C>#FF9F1C | 0 / 1 | -1 | loop | kit.strand_strip U |
| InkEdge |  | ColBottom > ColTop ([Choice] world y 26.0: c) | W 7>4.6, Curve 0/0, Seg 10, FaceCam True | Stretch len 1 speed 1.5 | 1>0.75@0.1>0.75@0.8>1 | #0B0820>#0B0820 | 0 / 1 | -1.1 | loop | kit.strand_strip U |
| CoreStrand |  | ColBottom > ColTop ([Choice] world y 26.0: c) | W 1.2>0.8, Curve 0/0, Seg 10, FaceCam True | Stretch len 1 speed 3 | 1>0.7@0.1>0.7@0.8>1 | #FFFFFF>#FFFFFF | 0.3 / 2 | -0.9 | loop | kit.strand_strip U |

- **Light** (Lights) on `LightAtt`: {"PointLight": {"Color": "#FF9F1C", "Brightness": 2, "Range": 12}}; tiers ['Legendary', 'Mythic'].

- **Firing:** switch-off first (U10.2); **0 ms** BodyBeam Enabled = true (loop), InkEdge Enabled = true (loop), CoreStrand Enabled = true (loop), Sprinkles Enabled = true (loop, Rate 10), Light Enabled = true (loop); cleanup on stop + 1000 ms; loop {"layers": ["BodyBeam", "InkEdge", "CoreStrand", "Sprinkles", "Light"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 1000 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** Mythic 3 layers, 0 burst + 9 live / cap 60 pass.
- **Scale:** reference 7 studs (the largest drawn layer: InkEdge at 7.0 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E2, Q2 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `InkEdge` U12.1: the ink edge is the column body's ink twin (wider, behind)
  - `CoreStrand` U6.6: Candy in a bright scene: LightEmission <= 0.3 (R15, the judges' b1 glint value); it also keeps additive layers under R7
  - `Sprinkles` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Sprinkles` G13: G13: the kit's kit.candy_bits is a Grid2x2 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N
  - `Sprinkles` U3.3: Candy: Speed 20 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 0.59 s) inside Lifetime min 0.6 s
- **Per tier:** `BodyBeam` Color: Legendary #FF9F1C>#FFC93C>#FFE98A, Mythic #6FD3FF>#8BE22B>#B07CFF>#FF5C9E>#FFC93C.

## `ground.T6`: Area ambience

Props chapter 2.23. Cards: `ground.T6/pro.json` (PASS), `ground.T6/candy.json` (PASS).

**Stack** Particles that fill a zone: floor stars (plus an additive twin), volume streaks as a value stack, surface bubbles with a black twin.:


**Placement.**

- **Host = the area:** an invisible Part, Box Volume or Disc Volume; a 28 × 0.001 × 28 plate for a floor, 28 × 20 × 28 for a volume [M].
- **Density:** calm is 0.6–3.2 live per 100 studs²; a blanket (5.3–10.7) is the counter-example [M].
- **Value stack** on the volume streaks: LE 0.2 Br 10 Z 0 / LE 0 Br 3 Z −0.1 / LE 0 Br 0.1 Z −0.2 (Gravity) [M].
- **Path effects** use EmitDuration spurts (3 s, 8.5 s) after an EmitDelay [M].

**Timeline.**

A loop.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** Gravity: 2 floor-star layers + 3 streak layers.
- **Candy (lobby sugar motes)** [Choice]:
  - one layer on a 60 × 6 × 60 invisible Part, 3 studs above the plaza floor;
  - Rate 10, life 3–4 → 35 live on average, 40 at most (against the 300-per-effect standing cap; the density band is the real limit);
  - density about 1 per 100 studs², inside the calm band.

#### Card `templates/ground.T6/pro.json`: pro, 7 layers, PASS

- **Use:** Particles filling a large area: floor motes, falling snow, streaks over a zone. Job ambience, class ambient, kind ambient, focal `VolumeStreaks`, viewers all, reduced motion keep.
- **Anchor:** part `FloorPlate`; on the floor over the area. Camera `booth_wide`.
- **Host `FloorPlate`:** Part, size (28, 0.001, 28), Transparency 1, facing anchor; on the floor over the area.
- **Part `VolumeBox`:** Part, size (28, 20.19, 28); over the area, bottom on the floor.
- **Part `Strip`:** Part, size (6, 1, 18); the conveyor strip.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| StripAtt | Strip | (0, 0, -6.5) | (1, 0, 0) / (0, 1, 0) | contradicted: card identity; measured: pitched 20 deg: placement.md 11 |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| FloorStars |  | FloorPlate | FC Top | loop Rate 60 | 0.2..0.54 | v 5..130 sp -15,15 D 6 a (0,-50,0) Disc Volume Outward | 0.687±0.438>0@0.066>0.656±0.656@0.134>0@0.228>0.625±0.625@0.283>0@0.371>0.75±0.75@0.436>0@0.562>0.719±0.719@0.629>0@0.704>0.781±0.781@0.775>0@0.866>0.938±0.938@0.953>0 (custom, nearest linear grow) | 0 const (constant) | #644FFF | 0 / 5 | 0 | 0 / 0 | kit.candy_star |
| FloorStarsTwin |  twin | FloorPlate | FC Top | loop Rate 60 | 0.2..0.54 | v 5..130 sp -15,15 D 6 a (0,-50,0) Disc Volume Outward | 0.687±0.438>0@0.066>0.656±0.656@0.134>0@0.228>0.625±0.625@0.283>0@0.371>0.75±0.75@0.436>0@0.562>0.719±0.719@0.629>0@0.704>0.781±0.781@0.775>0@0.866>0.938±0.938@0.953>0 (custom, nearest linear grow) | 0 const (constant) | #644FFF | 1 / 15 | 1 | 0 / 0 | kit.candy_star |
| VolumeStreaks |  | VolumeBox | VPar Bottom | loop Rate 100 | 0.1..0.4 | v 40..60 sp 0,0 D -10 Disc Volume Outward | 3±1.505>0 sq 0.7>0.7±0.225 (linear shrink) | 0 const (constant) | #644FFF | 0.2 / 10 | 0 | 90 / 0 | kit.sugar_streak |
| VolumeStreaksV2 |  value-stack copy | VolumeBox | VPar Bottom | loop Rate 100 | 0.1..0.4 | v 40..60 sp 0,0 D -10 Disc Volume Outward | 3±1.505>0 sq 0.7>0.7±0.225 (linear shrink) | 0 const (constant) | #644FFF | 0 / 3 | -0.1 | 90 / 0 | kit.sugar_streak |
| VolumeStreaksV3 |  value-stack copy | VolumeBox | VPar Bottom | loop Rate 100 | 0.1..0.4 | v 40..60 sp 0,0 D -10 Disc Volume Outward | 3±1.505>0 sq 0.7>0.7±0.225 (linear shrink) | 0 const (constant) | #644FFF | 0 / 0.1 | -0.2 | 90 / 0 | kit.sugar_streak |
| SurfaceBubblesStrip |  | StripAtt | FC Top | loop Rate 40 | 2..3 | v 20 sp 45,45 a (0,-30,0) locked | 1.53>1.311@0.289>0.164@0.523>0 (custom, nearest early flicker) | 0 const (constant) | #C13638 | 0 / 10 | 0.25 | 45..360 / 0 | kit.x.bubble_pop 4x4 OneShot |
| SurfaceBubblesStripTwin |  twin | StripAtt | FC Top | loop Rate 40 | 2..3 | v 20 sp 45,45 a (0,-30,0) locked | 1.53>1.311@0.289>0.164@0.523>0 (custom, nearest early flicker) | 0 const (constant) | #0B0820 | 0 / 10 | 0.125 | 45..360 / 0 | kit.x.bubble_pop 4x4 OneShot |

- **Firing:** switch-off first (U10.2); **0 ms** FloorStars Enabled = true (loop, Rate 60), FloorStarsTwin Enabled = true (loop, Rate 60), VolumeStreaks Enabled = true (loop, Rate 100), VolumeStreaksV2 Enabled = true (loop, Rate 100), VolumeStreaksV3 Enabled = true (loop, Rate 100), SurfaceBubblesStrip Enabled = true (loop, Rate 40), SurfaceBubblesStripTwin Enabled = true (loop, Rate 40); cleanup on stop + 3100 ms; loop {"layers": ["FloorStars", "FloorStarsTwin", "VolumeStreaks", "VolumeStreaksV2", "VolumeStreaksV3", "SurfaceBubbles (strip)", "SurfaceBubbles (strip)Twin"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 3100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 7 layers, 0 burst + 424.8 live.
- **Scale:** reference 6 studs (the largest drawn layer: VolumeStreaks at 6 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E2, E5, E9, E13 (studio-checks.md).

#### Card `templates/ground.T6/candy.json`: candy, 1 layers, PASS

- **Use:** lobby sugar motes over the plaza. Job ambience, class ambient, kind ambient, focal `SugarMotes`, viewers all, reduced motion keep.
- **Anchor:** part `AreaBox`; plaza centre, 3 studs above the floor. Camera `booth_wide`.
- **Host `AreaBox`:** Part, size (60, 6, 60), Transparency 1, facing anchor; plaza centre, 3 studs above the floor.

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| SugarMotes |  | AreaBox | FC Top | loop Rate 10 | 1.615..3 | v 1.05..3.15 sp 180,180 D 2.1 a (0,0.3,0) | 0>0.15@0.2>0.15@0.8>0 (custom, nearest gentle swell) | 1>0.3@0.2>0.3@0.8>1 (plateau) | #FFFFFF | 0 / 1 | 0 | -15..15 / -20..20 | kit.sugar_dot |

- **Firing:** switch-off first (U10.2); **0 ms** SugarMotes Enabled = true (loop, Rate 10); cleanup on stop + 4100 ms; loop {"layers": ["SugarMotes"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 4100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** Common 1 layers, 0 burst + 30 live / cap 300 pass.
- **Scale:** reference 0.6 studs (the largest drawn layer: SugarMotes at 0.6 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `SugarMotes` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `SugarMotes` U1.4: into the role band 0.8-3.0 s (mote, loop) (scaled, the spread kept where the band allows)
  - `SugarMotes` U2.6b: the sheet has a lit side (or erodes one way): the sprites differ by a small tilt, never by a turn
  - `SugarMotes` U3.3: Candy: Speed 1.5 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 2.21 s) inside Lifetime min 2.25 s
  - `SugarMotes` U3.3: reach kept at 1.50 studs (Speed / Drag): the piece stops sooner, not nearer
  - `SugarMotes` U4.1: into the K3 band 0.05-0.15 (mote, loop) (the curve's shape kept)
  - `SugarMotes` TM5: +-30 % about the mean: particles born together no longer die together (the loop does not pulse)
  - `SugarMotes` U1.4: into the role band 0.8-3.0 s (mote, loop) (scaled, the spread kept where the band allows)
  - `SugarMotes` U3.3: Candy: Speed 2.25 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 1.58 s) inside Lifetime min 1.615 s
  - `SugarMotes` U3.3: reach kept at 1.50 studs (Speed / Drag): the piece stops sooner, not nearer

## `ground.T7`: Twinkles

Props chapter 2.24. Cards: `ground.T7/pro.json` (PASS), `ground.T7/candy.json` (PASS).

**Stack** Glints that pop on or near a surface: a fast glint layer and a slow twinkle layer.:


**Placement.**

- **Host:** 44% are Part-hosted, where a Box Volume spreads them; the rest sit on attachments [M].
- **Glint Size** 0.5–0.625 (0.2–0.25 H), a mid-pop or blink Size curve, LE 1, Br 5 [M].

**Timeline.**

A loop.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 2 layers.
- **Candy (stage twinkles while the Lucky Clover boost is active)** [Choice]:
  - a 6.6 × 0.1 × 6.6 invisible plate on the stage top (the square inside the 9.6 stage, so none is born off the stage);
  - Twinkle at Rate 2.5 plus a clover-green tint at Rate 1.2;
  - 8 live;
  - when the boost ends, Enabled goes false and the last twinkles finish their life.

#### Card `templates/ground.T7/pro.json`: pro, 2 layers, PASS

- **Use:** Small glints that pop and twinkle on or near a surface. Job ambience, class ambient, kind ambient, focal `Glint`, viewers all, reduced motion keep.
- **Anchor:** part `GlintBox`; over the spot to decorate. Camera `booth_wide`.
- **Host `GlintBox`:** Part, size (4, 1, 2), Transparency 1, facing anchor; over the spot to decorate.

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Glint |  | GlintBox | FC Top | loop Rate 50 | 0.5..0.75 | v 5..20 sp 45,35 D 3 | 0>0.26@0.1>0.5@0.2>0.51@0.3>0.5@0.4>0.42@0.5>0.33@0.6>0.27@0.7>0.18@0.8>0.09@0.9>0 (early pop) | 0 const (constant) | #FFFFFF | 1 / 5 | 0.1 | 0 / 0 | kit.candy_star |
| SlowTwinkle |  | GlintBox | FC Top | loop Rate 10 | 4..6 | v 1..10 sp 0,0 D 3 a (0,0.5,0) locked | 0.4±0.2>0.4±0.2@0.5>0.2±0.1@0.51>0.2±0.1 (custom, nearest partial shrink) | 0>0@0.228>1@0.23>1@0.523>0@0.6>0@0.611>1@0.667>1@0.681>0@0.746>0@0.755>1@0.846>1@0.856>0@0.923>0@0.93>1 (custom, nearest flicker decay) | #FFFFFF | 1 / 1 | 1 | 0 / 0 | kit.sugar_streak |

- **Firing:** switch-off first (U10.2); **0 ms** Glint Enabled = true (loop, Rate 50), SlowTwinkle Enabled = true (loop, Rate 10); cleanup on stop + 6100 ms; loop {"layers": ["Glint", "SlowTwinkle"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 6100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 2 layers, 0 burst + 97.5 live.
- **Scale:** reference 1.02 studs (the largest drawn layer: Glint at 1.02 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1 (studio-checks.md).

#### Card `templates/ground.T7/candy.json`: candy, 2 layers, PASS

- **Use:** stage twinkles while the Lucky Clover boost is active. Job ambience, class ambient, kind ambient, focal `Twinkle`, viewers all, reduced motion keep.
- **Anchor:** world `altar.stage_anchor` at (-16, 1.76, -8). Camera `CameraRoll`.
- **Host `StageBox`:** Part, size (6.6, 0.1, 6.6), Transparency 1, facing anchor; world position (-16, 1.76, -8); Anchored.

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Twinkle |  | StageBox | FC Top | loop Rate 2.5 | 1.33..2.47 | v 0.833..2.5 sp 20,20 D 2.5 a (0,0.4,0) locked | 0>0.301@0.08>0.301@0.3>0.051@0.34>0.32@0.4>0.301@0.85>0 (custom, nearest gentle swell) | 1>0@0.15>0@0.85>1 (custom, nearest plateau) | #FFFFFF | 0 / 1 | 0.2 | -15..15 / -15..15 | kit.needle_twinkle.single |
| CloverTint |  | StageBox | FC Top | loop Rate 1.2 | 1.6..2.2 | v 0.7..2.1 sp 20,20 D 2.1 a (0,0.4,0) locked | 0>0.32@0.15>0.26@0.5>0.32@0.85>0 (custom, nearest gentle swell) | 1>0@0.15>0@0.85>1 (custom, nearest plateau) | #8BE22B | 0 / 1 | 0.75 | -15..15 / -15..15 | kit.heart_sticker |

- **Firing:** switch-off first (U10.2); **0 ms** Twinkle Enabled = true (loop, Rate 2.5), CloverTint Enabled = true (loop, Rate 1.2); cleanup on stop + 2300 ms; loop {"layers": ["Twinkle", "CloverTint"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 2300 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** Common 2 layers, 0 burst + 8.815 live / cap 60 pass.
- **Scale:** reference 0.64 studs (the largest drawn layer: Twinkle at 0.64 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Twinkle` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Twinkle` G13: G13: the kit's kit.needle_twinkle is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: a ParticleEmitter
  - `Twinkle` U2.6b: the sheet has a lit side (or erodes one way): the sprites differ by a small tilt, never by a turn
  - `Twinkle` U2.6b: a slow sway keeps the lit side up
  - `Twinkle` U3.3: Candy: Speed 1.5 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 1.58 s) inside Lifetime min 1.6 s
  - `Twinkle` U3.3: reach kept at 1.00 studs (Speed / Drag): the piece stops sooner, not nearer
  - `Twinkle` C2: a glint that holds its size is a dot: the PLAYBOOK 3.4 sparkle curve blinks once per life
  - `Twinkle` TM5: +-30 % about the mean: particles born together no longer die together (the loop does not pulse)
  - `Twinkle` U3.3: Candy: Speed 2.1 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 1.33 s) inside Lifetime min 1.33 s
  - `Twinkle` U3.3: reach kept at 1.00 studs (Speed / Drag): the piece stops sooner, not nearer
  - `CloverTint` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `CloverTint` U2.6b: the sheet has a lit side (or erodes one way): the sprites differ by a small tilt, never by a turn
  - `CloverTint` U2.6b: a slow sway keeps the lit side up
  - `CloverTint` U3.3: Candy: Speed 1.5 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 1.58 s) inside Lifetime min 1.6 s
  - ... 2 more in the card

## `ground.guide`: Pad, path and guide

Props chapter 2.36. Cards: `ground.guide/pro.json` (PASS), `ground.guide/pro_path.json` (PASS).

**Stack** - **Pad** (`pro`, Oval Ring):
  - The host is a flat 9.75 × 1 × 9.75 pad.
  - Six loop emitters sit on one centre attachment. All have Speed 0 except Lightning (Speed 5, SpreadAngle (180, 180)). They are stacked spinning cards (Rotation 45–270, RotSpeed 30–60):
    - a red #C13638 wobble card;
    - a dark #0B0406 card, Size 7 with an envelope of 2.0–2.4, at Transparency 0.5;
    - a #481314 card;
    - a Smoke card, 20 → 5.25 studs at Transparency 0.99, Life 5–10;
    - a flickering Lines card.
  - Three beams run from Start to End:
    - Beam3: black, Width 15 → 8, Z 0;
    - Beam2: dark red, 5 → 3, Z 0.1;
    - Beam1: red, 3 → 1, Z 0.2.
- **Path** (`pro_path`, Steal-a-Thing pathway):
  - A 24 × 1 × 0.86 Spawn host.
  - A matteopathway part, 51.7 × 11.9 × 0.86.
  - Pixel-arrow cards along a line.
  - A big spawn burst of pixel blobs, stars and a Circle.

**Placement.**

- **The beam outline twin.** The three beams share Start and End and differ only in width and Z. A wide black beam sits under a medium dark-red one, under a thin bright one. This is the U7 dark-outline twin, made from beams.
  - Transparency is 1 for the first 8–10% of the length, then 0, so the beams start just off the pad.
  - TextureSpeed 2 scrolls the strip.
- **Beam far end.**
  - The catalog gives only the distance, 32.875 [M].
  - The wide capture (the library capture) shows the beams hanging below the ring and narrowing downward. The recipe therefore puts End at Start + (0, −32.875, 0) [M Studio].
- **Pixel arrows** (`pro_path`):
  - one PixelartTexture emitter on each of four attachments, thirdarrow1–4, spaced about 18 studs apart along −Y (−17.95, −35.95, −53.95, −70.95; the last is offset 1 stud in X);
  - VelocityPerpendicular, so the Size-15 arrows lie flat, facing the attachment axis;
  - Rate 1.44, Life 1;
  - Transparency 1 → 0 → 1, so each arrow fades in and out;
  - Brightness 15, #3502FF.
  - The arrows' parent, "Thing", has no Part in the catalog. The recipe uses a 1 × 1 × 1 placeholder; the Studio read found Thing is a template, not a BasePart, and the arrows lie flat at (90, 0, 0) (`placement.md` 11).
- **Negative LightEmission.** The pathway's pixel stars (EmitCount 0, Rate only) and the Circle use LE −1 / −3, which the library uses to darken [M] (E7). Candy bans it.
- **Capture** (the library capture): the magenta pathway band appears by +0.62 s and holds to 5.96 s.

**Timeline.**

- **Pad:** continuous. On stop, destroy 10.1 s later.
- **Path:**
  - Circle on at 0;
  - everything else on at 150 ms;
  - the spawn layers off at 3,000 / 3,150 ms;
  - the arrows off at 8,650 ms;
  - cleanup at 9.75 s.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro pad:** 6 emitters (380 live) plus 3 beams.
- **Pro path:** 12 spurt layers, about 202 particles.
- **Candy:** none yet.

---

#### Card `templates/ground.guide/pro.json`: pro, 9 layers, PASS

- **Use:** a glowing floor pad (Oval Ring) with a 3-beam tail. Job ambience, class ambient, kind loop, focal `ParticleEmitter3`, viewers all, reduced motion keep.
- **Anchor:** part `Host`; the effect centre (library host part of). Camera `booth_wide`.
- **Host `Host`:** Part, size (9.75, 1, 9.75), Transparency 0, facing anchor; the effect centre (library host part of).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Attachment | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Start | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| End | Host | (0, -32.875, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ParticleEmitter1 | card | Attachment | FC Top | loop Rate 20 | 1..2 | v 0 sp 0,0 locked | 1.628>4.141@0.213>2.592@0.481>3.724@0.735>2.445 (custom, nearest gentle swell) | 0 const (constant) | #C13638 | 0.5 / 10 | 3 | 45..270 / 30 | kit.sugar_dot |
| ParticleEmitter2 | card | Attachment | FC Top | loop Rate 20 | 1..2 | v 0 sp 0,0 locked | 7±2.025>7±2.419 (constant) | 0.5 const (constant) | #0B0406 | 0 / 1 | 0 | 45..270 / 30 | kit.sugar_dot |
| ParticleEmitter3 | card | Attachment | FC Top | loop Rate 20 | 1..2 | v 0 sp 0,0 locked | 5 const (constant) | 0 const (constant) | #481314 | 0.5 / 10 | 1 | 45..270 / 30 | kit.sugar_dot |
| Lightning | glow | Attachment | FC Top | loop Rate 20 | 0.5..2 | v 5 sp 180,180 locked | 5 const (constant) | 0>0@0.375>0.238@0.56>0.506@0.784>1 (hold then cut) | #FF5757 | 0.5 / 5 | 2 | 45..270 / 15 | kit.soft_halo |
| Smoke | smoke | Attachment | FC Top | loop Rate 20 | 5..10 | v 0 sp 0,0 locked | 20>19.12@0.255>15.587@0.575>5.253 (partial shrink) | 0.99 const (constant) | #271B1C | 0 / 5 | 0.5 | 45..270 / 60 | kit.sugar_puff 4x4 OneShot |
| Lines | streak | Attachment | FC Top | loop Rate 10 | 1..2 | v 0 sp 0,0 | 0>5.191@0.193>1.967@0.424>4.699@0.739>1.311 sq 5 const (custom, nearest early pop) | 1>0.731@0.1>0.344@0.236>0.094@0.6>0.494@0.799>1 (custom, nearest triangle) | #682727 | 0.5 / 10 | 0 | 45..360 / 30..60 | kit.sugar_streak |

| Strip | Role | a0 > a1 (far end) | Geometry | Texture mode | Transparency | Color | LE / Br | Z | Fire | Texture, axis |
|---|---|---|---|---|---|---|---|---|---|---|
| Beam1 | light strip | Start > End ([I] Start + (0, -32.875,) | W 3>1, Curve 0/0, Seg 10, FaceCam True | Stretch len 1 speed 2 | 1>1@0.079>0.675@0.094>0@0.105>0 | #C13638>#C13638 | 0.5 / 10 | 0.2 | loop | kit.strand_strip U |
| Beam2 | light strip | Start > End ([I] Start + (0, -32.875,) | W 5>3, Curve 0/0, Seg 10, FaceCam True | Stretch len 1 speed 2 | 1>1@0.079>0.675@0.094>0@0.105>0 | #3E1112>#3E1112 | 0.5 / 10 | 0.1 | loop | kit.strand_strip U |
| Beam3 | light strip | Start > End ([I] Start + (0, -32.875,) | W 15>8, Curve 0/0, Seg 10, FaceCam True | Stretch len 1 speed 2 | 1>1@0.079>0.675@0.094>0@0.105>0 | #0B0820>#0B0820 | 0 / 10 | 0 | loop | kit.strand_strip U |

- **Firing:** switch-off first (U10.2); **0 ms** ParticleEmitter1 Enabled = true (loop, Rate 20), ParticleEmitter2 Enabled = true (loop, Rate 20), ParticleEmitter3 Enabled = true (loop, Rate 20), Lightning Enabled = true (loop, Rate 20), Smoke Enabled = true (loop, Rate 20), Lines Enabled = true (loop, Rate 10), Beam1 Enabled = true (loop), Beam2 Enabled = true (loop), Beam3 Enabled = true (loop); cleanup on stop + 10100 ms; loop {"layers": ["ParticleEmitter1", "ParticleEmitter2", "ParticleEmitter3", "Lightning", "Smoke", "Lines", "Beam1", "Beam2", "Beam3"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 10100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 6 layers, 0 burst + 380 live.
- **Scale:** reference 40 studs (the largest drawn layer: Smoke at 40 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E5, E9, E18, Q2 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `ParticleEmitter1` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `ParticleEmitter2` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `ParticleEmitter3` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `Lightning` G13: G13: the kit's kit.soft_halo is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
- **Placement notes:** Built by the study tools straight from the catalog unit; captures: the library captures

#### Card `templates/ground.guide/pro_path.json`: pro, 12 layers, PASS

- **Use:** arrow cards spaced along a 51-stud pathway plus a spawn burst (steal-a-thing kit). Job ambience, class ambient, kind burst, focal `Circle`, viewers all, reduced motion keep.
- **Anchor:** part `Spawn`; the effect centre (library host part of). Camera `booth_wide`.
- **Host `Spawn`:** Part, size (24.003, 1, 0.864), Transparency 1, facing anchor; the effect centre (library host part of).
- **Part `matteopathway`:** Part, size (51.658, 11.893, 0.864); library part ReplicatedStorege/Thing/Spawn/matteopathway of (position not in the catalog; Thing is a template, `placement.md` 11).
- **Part `Thing`:** Part, size (1, 1, 1); library parent ReplicatedStorege/Thing of: the catalog records no Part here (a Model or an uncatalogued Part); size 1x1x1 is a placeholder (Thing is a template, not a BasePart [M Studio]).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| thirdarrow1 | Thing | (0, -17.95, 2.077) | (1, 0, 0) / (0, 1, 0) | contradicted: card identity; measured (90, 0, 0), laid flat: placement.md 11 |
| thirdarrow2 | Thing | (0, -35.95, 2.077) | (1, 0, 0) / (0, 1, 0) | contradicted: card identity; measured (90, 0, 0), laid flat: placement.md 11 |
| thirdarrow3 | Thing | (0, -53.95, 2.077) | (1, 0, 0) / (0, 1, 0) | contradicted: card identity; measured (90, 0, 0), laid flat: placement.md 11 |
| thirdarrow4 | Thing | (1, -70.95, 2.077) | (1, 0, 0) / (0, 1, 0) | contradicted: card identity; measured (90, 0, 0), laid flat: placement.md 11 |
| backgroundspawn | Spawn | (0, -1.583, -3.267) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| mainspan | Spawn | (0, 2.612, 2.566) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| SpawnAttachment | Spawn | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| PixelartTexture | pixel card | thirdarrow1,thirdarrow2,thirda | VPerp Top | spurt Rate 1.44 x 8.5 s +150 ms x1 copies | 1 | v 0.001 sp 0,0 locked | 15 const (constant) | 1>0@0.498>1 (triangle) | #3502FF | 0 / 15 | 0 | 0 / 0 | kit.sugar_dot |
| PixelBlob1 | pixel card | Spawn | FC Front | spurt Rate 5 x 3 s +150 ms | 0.2..1.65 | v 10..60 sp 15,15 D 3.049 TS 0.65 | 0>1.062±0.93@0.185>0 (early pop) | 1>0@0.15>0@0.7>1 (plateau) | #FFFFFF | 0 / 5 | 0.9 | 0..360 / -49.55..49.55 | kit.sugar_dot |
| PixelBlob2 | pixel card | Spawn | FC Front | spurt Rate 5 x 3 s +150 ms | 0.2..1.65 | v 10..60 sp 15,15 D 3 TS 0.65 | 0>1.062±0.93@0.185>0 (early pop) | 1>0@0.15>0@0.7>1 (plateau) | #FFFFFF | 0 / 5 | 0.9 | 0..360 / -48.75..48.75 | kit.sugar_dot |
| pixelburst57 | pixel card | backgroundspawn | VPerp Top | spurt Rate 4 x 3 s +150 ms | 0.85 | v 0.001 sp 0,0 | 25 const (constant) | 0 const (constant) | #3502FF | -1 / 6 | 0 | 125 / 0 | kit.sugar_dot |
| pixelburst57_2 | pixel card | mainspan | VPerp Top | spurt Rate 5 x 3 s +150 ms | 0.85 | v 0.001 sp 0,0 | 17 const (constant) | 0 const (constant) | #3502FF | 0 / 5 | 0 | 125 / 0 | kit.sugar_dot |
| Circle | ring | SpawnAttachment | VPerp Front | spurt Rate 8 x 3 s | 1..2.5 | v 0.006 sp 4,4 TS 0.5 | 0>21.595@0.1>28.699@0.2>33.383@0.3>36.794@0.4>39.375@0.5>41.349@0.6>42.843@0.7>43.935@0.8>44.662@0.9>45@1>45 (custom, nearest grow fast start) | 0.75 const (constant) | #3502FF | -3 / 75 | 0 | -360..360 / 0 | kit.frosting_ring 4x4 OneShot |
| PixelStar31 | glint / star | matteopathway | FC Front | spurt Rate 4 x 3 s +150 ms | 0.2..1.65 | v 10..60 sp 15,15 D 3.049 TS 0.65 | 0>1.062±0.93@0.185>0 (early pop) | 1>0@0.15>0@0.7>1 (plateau) | #C002FF | -1 / 6 | 0.9 | 0..360 / -49.55..49.55 | kit.candy_star |
| PixelStar32 | glint / star | matteopathway | FC Front | spurt Rate 4 x 3 s +150 ms | 0.2..1.65 | v 10..60 sp 15,15 D 3 TS 0.65 | 0>1.062±0.93@0.185>0 (early pop) | 1>0@0.15>0@0.7>1 (plateau) | #3502FF | -3 / 6 | 0.9 | 0..360 / -48.75..48.75 | kit.candy_star |
| PixelStar1 | glint / star | matteopathway | FC Front | spurt Rate 4 x 3 s +150 ms | 0.2..1.65 | v 10..60 sp 15,15 D 3.049 TS 0.65 | 0>2.75±0.93@0.18>0 (early pop) | 1>0@0.15>0@0.7>1 (plateau) | #3502FF | -1 / 6 | 0.9 | 0..360 / -49.55..49.55 | kit.candy_star |
| PixelStar33 | glint / star | matteopathway | FC Front | spurt Rate 4 x 3 s +150 ms | 0.2..1.65 | v 10..60 sp 15,15 D 3.049 TS 0.65 | 0>2.75±0.93@0.18>0 (early pop) | 1>0@0.15>0@0.7>1 (plateau) | #3502FF | -1 / 6 | 0.9 | 0..360 / -49.55..49.55 | kit.candy_star |
| PixelStar34 | glint / star | matteopathway | FC Front | spurt Rate 4 x 3 s +150 ms | 0.2..1.65 | v 10..60 sp 15,15 D 3 TS 0.65 | 0>2.75±0.93@0.18>0 (early pop) | 1>0@0.15>0@0.7>1 (plateau) | #3502FF | -3 / 6 | 0.9 | 0..360 / -48.75..48.75 | kit.candy_star |
| PixelStar2 | glint / star | matteopathway | FC Front | spurt Rate 4 x 3 s +150 ms | 0.2..1.65 | v 10..60 sp 15,15 D 3 TS 0.65 | 0>2.75±0.93@0.18>0 (early pop) | 1>0@0.15>0@0.7>1 (plateau) | #3502FF | -3 / 6 | 0.9 | 0..360 / -48.75..48.75 | kit.candy_star |

- **Firing:** switch-off first (U10.2); **0 ms** Circle Enabled = true (Rate 8); **150 ms** PixelartTexture Enabled = true (Rate 1.44), PixelBlob1 Enabled = true (Rate 5), PixelBlob2 Enabled = true (Rate 5), pixelburst57 Enabled = true (Rate 4), pixelburst57_2 Enabled = true (Rate 5), PixelStar31 Enabled = true (Rate 4), PixelStar32 Enabled = true (Rate 4), PixelStar1 Enabled = true (Rate 4), PixelStar33 Enabled = true (Rate 4), PixelStar34 Enabled = true (Rate 4), PixelStar2 Enabled = true (Rate 4); **3000 ms** Circle Enabled = false; **3150 ms** PixelBlob1 Enabled = false, PixelBlob2 Enabled = false, pixelburst57 Enabled = false, pixelburst57_2 Enabled = false, PixelStar31 Enabled = false, PixelStar32 Enabled = false, PixelStar1 Enabled = false, PixelStar33 Enabled = false, PixelStar34 Enabled = false, PixelStar2 Enabled = false; **8650 ms** PixelartTexture Enabled = false; cleanup 9750 ms.
- **Budget:** all 12 layers, 202 burst + 0 live.
- **Scale:** reference 90 studs (the largest drawn layer: Circle at 90 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E7, E8, E9, E13 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `PixelartTexture` G3: the study's copies counts every instance; the schema's copies is per parent (instances = parents x copies)
  - `PixelartTexture` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `PixelBlob1` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `PixelBlob2` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `pixelburst57` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `pixelburst57_2` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `PixelStar31` G13: G13: the kit's kit.candy_star is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gr
  - `PixelStar32` G13: G13: the kit's kit.candy_star is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gr
  - `PixelStar1` G13: G13: the kit's kit.candy_star is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gr
  - `PixelStar33` G13: G13: the kit's kit.candy_star is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gr
  - `PixelStar34` G13: G13: the kit's kit.candy_star is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gr
  - `PixelStar2` G13: G13: the kit's kit.candy_star is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gr
- **Placement notes:** Built by the study tools straight from the catalog unit; captures: the library captures
