# Effect types: the index and how to read the digests

44 effect types, 92 starter cards in `templates/<type>/<variant>.json` (lint summary at the last card build, 2026-10-02: PASS 74, WAIVED 18, FAIL 0; the per-card status is in `templates/INDEX.json`). Copy a card; never start from nothing and never copy a digest table (the card is the source of truth, the digests are generated from the cards). Digests: `types/<file>.md`.

**The digests in `types/` predate the second fresh-agent round** (only `types/ui.md` was brought up to date). Since then the cards changed in five ways, and the card wins wherever a digest differs: OneShot sheets carry `FlipbookFramerate` = their real fps, 30 at most (U10.5); eroding sheets hold opaque and cut over the last 12 % (C5); glint tails on slots carry `EmitDelayStep` (TM3); loop twinkles keep one live sprite per slot (TM5b); kit bits play at Size >= 0.65 or became `kit.sugar_dot` specks (U4.1).

## Contents

1. Pick the type
2. The index
3. Reading a digest

## 1. Pick the type

Name the job in one line, then take the first row that fits. A moment that needs two jobs gets two effects and one hero (U12.1). The `candy` card is the Candy Night style; the `pro*` cards are the library's measured setups, the start for any other style (`candy.md` 10).

| The brief is ... | Type |
|---|---|
| a press, hit or contact on a character or object | burst.hit |
| a reveal, a shell or bubble that breaks | burst.pop |
| a prize, buy or reward landing | burst.reward |
| a blast (a finisher; gameplay uses s = 0.25-0.35) | burst.explosion |
| a comic impact frame | burst.ink |
| a slam or landing on the floor | burst.ground, ground.T1 |
| a slash that lands | burst.slashhit, energy.slash, mesh.slash_arc |
| a loop on a body, pet or object | body.limb_aura, body.anchor_aura, body.pet_aura, body.head_accent, body.shield |
| a heal, buff, freeze or other status | body.heal_buff, body.freeze |
| a build-up, wind-up, spin-up or tease that ends on a reveal or a hit (an anticipation: its job says so, and TM4 judges it, not TM1) | energy.charge |
| a build-up held until a release | body.hold |
| a creature made of particles | body.entity |
| a column, tether or ring between two points | energy.beam |
| a streak behind something that moves | energy.trail |
| a crackle or a strike | energy.lightning |
| rays or a flare behind a reveal | energy.ray_flare (world), ui.rays (UI) |
| a cast, muzzle, travel and impact | energy.projectile |
| a floating energy ball | energy.orb |
| a floor ring, sigil, circle, portal or pillar | ground.T2, ground.T3, ground.T4, ground.T5 |
| an area mood or idle twinkles | ground.T6, ground.T7 |
| a pad, path or arrow guide | ground.guide |
| smoke, fire, water or wind | element.smoke.impact_puff, element.fire.flame_source, element.water.splash, element.wind.gust |
| one motion in fire, smoke and water looks | style.siblings |
| a solid shell, ring, swirl or crown | mesh.shell_stack, mesh.ring_shockwave, mesh.swirl_pillar, mesh.crown_burst |
| a pop or rays on a UI icon | ui.pop, ui.rays |

## 2. The index

Kind: burst (one shot, `:Emit`), loop (Enabled while it lasts), hold, ambient or ui. Job and class come from the card's `meta` (`checks.md` 4). A WAIVED card names the rules it waives; each is a waiver its rule allows (`checks.md` 2).

| Type | What | Props ch. | Kind / job | Cards: variant (layers) lint | Digest |
|---|---|---|---|---|---|
| `burst.hit` | Hit (contact burst) | 2.1 | burst / feedback | `pro` (6) PASS; `candy` (2) WAIVED U2.3 | `types/bursts.md` |
| `burst.pop` | Pop (shield or bubble break) | 2.2 | burst / reward | `pro` (5) PASS; `candy` (3) PASS | `types/bursts.md` |
| `burst.reward` | Reward burst | 2.3 | burst / reward | `pro` (6) PASS; `candy` (3) PASS | `types/bursts.md` |
| `burst.explosion` | Explosion | 2.4 | burst / reward | `pro` (14) PASS; `candy` (7) WAIVED U2.3 | `types/bursts.md` |
| `burst.ink` | Ink impact frame | 2.5 | burst / feedback | `pro` (7) PASS; `candy` (3) WAIVED U2.3 | `types/bursts.md` |
| `burst.ground` | Ground hit and shockwave ring | 2.6 | burst / reward | `pro` (6) PASS; `candy` (2) WAIVED U11 | `types/bursts.md` |
| `ground.T1` | Ground hit and shockwave ring | 2.6 | burst / reward | `pro` (5) PASS; `candy` (4) WAIVED U11 | `types/ground.md` |
| `burst.slashhit` | Slash and crescent | 2.7 | burst / feedback | `pro` (5) PASS; `candy` (3) WAIVED U11 | `types/bursts.md` |
| `energy.slash` | Slash and crescent | 2.7 | burst / feedback | `pro` (8) PASS; `candy` (4) PASS | `types/energy.md` |
| `mesh.slash_arc` | Slash and crescent | 2.7 | burst / feedback | `pro` (4) PASS; `candy` (2) PASS | `types/meshes.md` |
| `body.limb_aura` | Limb aura | 2.8 | loop / ambience | `pro` (4) PASS; `candy` (5) WAIVED U10.5, U11 | `types/body.md` |
| `body.anchor_aura` | Frame aura (RNG style) | 2.9 | loop / ambience | `pro` (16) PASS; `candy` (3) WAIVED U10.5, U11 | `types/body.md` |
| `body.pet_aura` | Object and pet aura | 2.10 | loop / ambience | `pro` (8) PASS; `candy` (3) WAIVED U10.5 | `types/body.md` |
| `body.head_accent` | Head accent | 2.11 | loop / ambience | `pro` (1) PASS; `candy` (1) PASS | `types/body.md` |
| `body.heal_buff` | Heal and buff | 2.12 | loop / ambience | `pro` (7) PASS; `candy` (4) WAIVED U11 | `types/body.md` |
| `body.shield` | Shield | 2.13 | loop / ambience | `pro` (4) PASS; `candy` (2) PASS | `types/body.md` |
| `body.hold` | Charge and hold | 2.14 | hold / reward | `pro` (4) PASS; `candy` (3) WAIVED TM5, U1.4 | `types/body.md` |
| `energy.charge` | Charge and hold | 2.14 | loop / reward | `pro` (6) PASS; `candy` (2) PASS | `types/energy.md` |
| `energy.beam` | Beam (column, tether, ring) | 2.15 | loop / feedback | `pro` (5) PASS; `pro_ring` (2) PASS; `candy` (4) WAIVED U11; `pro_crescent` (4) PASS; `pro_crescent_timed` (5) PASS | `types/energy.md` |
| `energy.trail` | Trail | 2.16 | loop / feedback | `pro` (1) PASS; `candy` (2) PASS | `types/energy.md` |
| `energy.lightning` | Lightning (crackle and strike) | 2.17 | loop / reward | `pro` (7) PASS; `candy` (1) PASS | `types/energy.md` |
| `energy.ray_flare` | Rays and flares | 2.18 | loop / reward | `pro` (7) PASS; `candy` (5) WAIVED U2.3 | `types/energy.md` |
| `ground.T2` | Ground ring loop and sigil | 2.19 | loop / reward | `pro` (3) PASS; `candy` (2) PASS | `types/ground.md` |
| `ground.T3` | Summoning circle | 2.20 | loop / reward | `pro` (10) PASS; `candy` (3) PASS | `types/ground.md` |
| `ground.T4` | Portal | 2.21 | burst / reward | `pro` (5) PASS; `candy` (6) PASS | `types/ground.md` |
| `ground.T5` | Pillar and column | 2.22 | loop / reward | `pro` (7) PASS; `candy` (5) PASS | `types/ground.md` |
| `ground.T6` | Area ambience | 2.23 | ambient / ambience | `pro` (7) PASS; `candy` (1) PASS | `types/ground.md` |
| `ground.T7` | Twinkles | 2.24 | ambient / ambience | `pro` (2) PASS; `candy` (2) PASS | `types/ground.md` |
| `element.smoke.impact_puff` | Smoke and puffs | 2.25 | burst / feedback | `pro` (3) PASS; `candy` (3) WAIVED U11 | `types/elements.md` |
| `element.fire.flame_source` | Fire | 2.26 | loop / ambience | `pro` (4) PASS; `candy` (4) WAIVED U2.3 | `types/elements.md` |
| `element.water.splash` | Water | 2.27 | burst / feedback | `pro` (3) PASS; `candy` (3) WAIVED U11 | `types/elements.md` |
| `element.wind.gust` | Wind | 2.28 | burst / feedback | `pro` (2) PASS; `candy` (2) WAIVED U11 | `types/elements.md` |
| `mesh.shell_stack` | Mesh shells | 2.29 | burst / reward | `pro` (4) PASS; `candy` (4) PASS | `types/meshes.md` |
| `mesh.ring_shockwave` | Mesh rings | 2.30 | burst / reward | `pro` (3) PASS; `candy` (3) PASS | `types/meshes.md` |
| `mesh.swirl_pillar` | Mesh swirl and pillar | 2.31 | loop / reward | `pro` (4) PASS; `candy` (3) WAIVED U11 | `types/meshes.md` |
| `mesh.crown_burst` | Mesh crown | 2.32 | burst / reward | `pro` (3) PASS; `candy` (9) PASS | `types/meshes.md` |
| `energy.projectile` | Projectile: cast, muzzle, travel, impact | 2.33 | loop / feedback | `pro` (5) PASS; `pro_cast` (2) PASS; `pro_muzzle` (1) PASS; `pro_impact` (3) PASS | `types/energy.md` |
| `body.entity` | Particle-built entity | 2.34 | loop / ambience | `pro` (13) PASS | `types/body.md` |
| `body.freeze` | Freeze and frost status | 2.35 | loop / ambience | `pro` (9) PASS | `types/body.md` |
| `ground.guide` | Pad, path and guide | 2.36 | loop / ambience | `pro` (9) PASS; `pro_path` (12) PASS | `types/ground.md` |
| `energy.orb` | Energy orb | 2.37 | loop / ambience | `pro` (4) PASS; `pro_large` (20) PASS | `types/energy.md` |
| `style.siblings` | One motion, three looks (style siblings) | 2.38 | burst / feedback | `pro_fire` (3) PASS; `pro_smoke` (4) PASS; `pro_water` (3) PASS | `types/elements.md` |
| `ui.pop` | UI pop on the reveal icon | 2.2 / 2.18 (UI) | ui / reward | `pro` (3) PASS; `candy` (3) PASS | `types/ui.md` |
| `ui.rays` | UI rays behind the reveal icon (cinematic) | 2.2 / 2.18 (UI) | ui / reward (cinematic) | `pro` (3) PASS; `candy` (3) PASS | `types/ui.md` |

## 3. Reading a digest

Each type section holds the stack (back to front), the placement diagram, the firing timeline and the study's recipe notes, then one block per card: use, anchor and camera, host, the attachment table, the layer table, firing, budget, scale, unknowns, fixes and waivers, and the per-tier values.

**Attachment tags.** `[M Studio]` measured by the orientation read (`placement.md` 3); `[Choice]` the same identity rule taken on a Candy card; `contradicted` means the read disproved the card's value: fix it in your copy (`placement.md` 11).

**Particle layer table** (one row per ParticleEmitter):

| Column | Meaning |
|---|---|
| Facing Dir | Orientation (FC FacingCamera, FCUp FacingCameraWorldUp, VPar VelocityParallel, VPerp VelocityPerpendicular), then EmissionDirection |
| Fire | `EC n` = the EmitCount attribute, `+N ms` = EmitDelay; `spurt Rate r x d s` = Rate for EmitDuration; `loop Rate r` or `ambient Rate r`; `xN copies` = one layer cloned N times (EmitCount is per copy) |
| Life s | Lifetime; `a..b` is a range |
| Motion | `v` Speed; `sp x,y` SpreadAngle; `D` Drag; `a (x,y,z)` Acceleration; `TS` TimeScale; `locked` LockedToPart; Shape, ShapeStyle and ShapeInOut appear only when not Box / Volume / Outward |
| Size (family) | keys `v0>v@t>...>v1` (the first key is at t 0, the last at t 1), `±e` an envelope, `sq` the Squash keys; the family is the nearest named curve of `properties.md` 4 (`custom, nearest X` when the fit is off by more than 0.12 RMS) |
| Transparency (opacity family) | Transparency keys as above; the family is fitted on opacity = 1 - Transparency; `0 const` = opaque |
| Color | the key colours (up to 3) |
| LE / Br | LightEmission / Brightness |
| Z | ZOffset |
| Rot / Spin | the Rotation range / the RotSpeed range, deg and deg/s |
| Texture | our texture role (never a library id), the grid (`4x4`), FlipbookMode, the fps for Loop, PingPong or Random, `SR` = FlipbookStartRandom |

**Strip table** (Beams and Trails):

| Column | Meaning |
|---|---|
| a0 > a1 (far end) | Attachment0 > Attachment1, and where the far end sits |
| Geometry | Beam: `W` Width0>Width1, `Curve` CurveSize0/CurveSize1, `Seg` Segments, `FaceCam` FaceCamera. Trail: `Life`, the `WidthScale` keys, `MinLength`, `FaceCam` |
| Texture mode | TextureMode, `len` TextureLength, `speed` TextureSpeed |
| Fire | the firing mode; `on a-b s` = the StartDelay-EndDelay window |
| Texture, axis | the texture role and its stroke axis (U or V, Q2) |

**Mesh lines**: size and Transparency from start to end, material and colour, then each tween as `prop to value in t s easing +delay s`, and how the mesh resets (`types/meshes.md`).

**UI lines**: life, the size keys in H as `v@t`, the Transparency keys, spin in deg/s, the start Rotation, the delay and the ZIndex (`types/ui.md`).

Where a digest's study notes and its card disagree, the card wins; where a note says "[needs Studio read]" about an attachment axis, the orientation read superseded it (`placement.md` 3). Open engine questions are in `studio-checks.md`.
