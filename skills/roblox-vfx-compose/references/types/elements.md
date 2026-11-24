# Effect types: Elements: smoke, fire, water, wind, style siblings

Generated from the starter cards (`templates/<type>/<variant>.json`, the lint-clean values) and the props study's chapter notes. Key notation and column meanings: `types.md`. The card is the source of truth: copy the card, never these tables.

Attachment tags follow the Studio orientation read of 2026-09-29 (`placement.md` 3 and 11): a pro card's identity attachment is measured [M Studio]; a Candy card's identity is the same rule taken as [Choice]; "contradicted" marks a card value the read disproved (fix it in your copy). Chapter notes below that still say "[needs Studio read]" about an attachment's axes are superseded by that read; open engine questions are in `studio-checks.md`.

## Contents

- [`element.smoke.impact_puff`: Smoke and puffs](#element-smoke-impact-puff-smoke-and-puffs)
- [`element.fire.flame_source`: Fire](#element-fire-flame-source-fire)
- [`element.water.splash`: Water](#element-water-splash-water)
- [`element.wind.gust`: Wind](#element-wind-gust-wind)
- [`style.siblings`: One motion, three looks (style siblings)](#style-siblings-one-motion-three-looks-style-siblings)

## `element.smoke.impact_puff`: Smoke and puffs

Props chapter 2.25. Cards: `element.smoke.impact_puff/pro.json` (PASS), `element.smoke.impact_puff/candy.json` (WAIVED).

**Stack** - a toon Puff sheet (Z 1);
- a DustFan of radial puffs (Z 1.03);
- a flat GroundRing dust sheet (Z 0).

All three sit on one attachment at the contact point and fire together at +100 ms.

**Placement.**

```
        @@@@      Puff: 10 copies of a 4x4 OneShot toon sheet, Size 3 constant (1.2 H), Speed 0.001, random Rotation
      @@@@@@@@    DustFan: FC Front, v 30, Drag 9, Size 4.06 constant -> puffs slide out and stop
   ====(Main)====  GroundRing: VPerp Top, 0 -> 7.15 @0.44 -> 7.46, LE 1 Br 0.3 (dim), opacity fades 1 -> 0
   host 1x1x1 at the contact point (feet for a landing, hit point for an impact)
```

- **The kit rule.** Style lives in the texture; the motion card is shared. The Contrast sibling sheets lower LE by 0.15–0.3, set LI 0.05 and raise Br ×1.4–7.6 for bright scenes [M].
- **The puff does not move or grow:** Size 3 constant with T 1 → 0 @0.1 → 0. The sheet draws the billow and the erosion [M].
- **Other smoke forms** [M]:
  - a spray (Drag 15.3);
  - a cloud (life 2–4 s);
  - flat dust;
  - fog behind everything at Z −1 to −5.

**Timeline.**

The trigger fires at 0 ms, the emit at 100 ms. The puff is first visible at 170 ms, peaks at 210 ms and erodes over 420–580 ms. It is gone by about 900 ms (the sky sheet shows it gone at 970) [M][S].

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 3 layers, 24 particles. DustFan keeps one documented fix against the library (Rotation, [M*]).
- **Candy** [Choice]:
  - Puff: Color #FFFFFF → #C9C3F0 at LE 0 (grey read muddy on the pastel sky; LE 0.5 faded into it).
  - GroundRing: the tier accent at Br 1.
  - DustFan: EmitCount 10 × the tier emitScale, resolved to 12 / 15 / 18 at Epic / Legendary / Mythic.
  - GroundRing at LE 0.3 (a U6.6 fix from 0.5); GroundRing and DustFan Lifetime 0.5–1 (a U2.4 fix from 0.3–1).

  | Tier | Layers |
  |---|---|
  | Common | Puff |
  | Rare | + GroundRing |
  | Epic and up | + DustFan |

#### Card `templates/element.smoke.impact_puff/pro.json`: pro, 3 layers, PASS

- **Use:** landing, dash start, spawn or despawn poof, footstep dust. Job feedback, class feedback, kind burst, focal `Puff`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; the contact point (feet for a landing, the hit point for an impact); for a ground fire lift the host so the sheet's base sits on the fuel (+1.752 over a 4x4x0.5. Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the contact point (feet for a landing, the hit point for an impact); for a ground fire lift the host so the sheet's base sits on the fuel (+1.752 over a 4x4x0.5 plate [M campfire]).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Main | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Puff | puff burst (toon sheet) | Main | FC Front | EC 10 +100 ms | 0.8 | v 0.001 sp 0,360 | 3 const (constant) | 1>0@0.1>0 (fade-in hold) | #B6B6B6 | 0.1 / 1 | 1 | -360..360 / -50..50 | kit.ribbon_swoosh 4x4 OneShot |
| DustFan | dust puffs (radial fan) | Main | FC Front | EC 10 +100 ms | 0.3..1 | v 30 sp 0,360 D 9 | 4.061 const (constant) | 1>0.864@0.247>1 (early-peak triangle) | #FFFFFF | 0 / 2 | 1.028 | -360..360 / 0 | kit.sugar_puff 4x4 OneShot |
| GroundRing | ground dust sheet (flat) | Main | VPerp Top | EC 4 +100 ms | 0.3..1 | v 0..9.585 sp 14,14 D 9 locked | 0>7.153@0.438>7.456 (custom, nearest grow fast start) | 0>1 (linear fade) | #535353 | 1 / 0.3 | 0 | -360..360 / -60..60 | kit.x.swirl_ring |

- **Firing:** switch-off first (U10.2); **100 ms** Puff Emit(10), DustFan Emit(10), GroundRing Emit(4); cleanup 1200 ms.
- **Budget:** all 3 layers, 24 burst + 0 live.
- **Scale:** reference 14.912 studs (the largest drawn layer: GroundRing at 14.912 studs (2 x peak Size, beam width or mesh siz).
- **Unknowns:** E1, E9, E13, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Puff` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `GroundRing` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note a

#### Card `templates/element.smoke.impact_puff/candy.json`: candy, 3 layers, WAIVED (waivers U11)

- **Use:** smoke / puffs / dust. Job feedback, class feedback, kind burst, focal `Puff`, viewers all, reduced motion hero_only, tiers Common, Rare, Epic, Legendary, Mythic.
- **Anchor:** part `Host`; the contact point (feet for a landing, the hit point for an impact); for a ground fire lift the host so the sheet's base sits on the fuel (+1.752 over a 4x4x0.5. Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the contact point (feet for a landing, the hit point for an impact); for a ground fire lift the host so the sheet's base sits on the fuel (+1.752 over a 4x4x0.5 plate [M campfire]).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Main | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Puff | puff burst (toon sheet) | Main | FC Front | EC 10 +100 ms | 0.8 | v 0.001 sp 0,360 | 2.5 const (constant) | 0>0@0.1>0@0.75>1 (hold then cut) | #C9C3F0/#FFFFFF | 0 / 1 | 1 | -360..360 / -50..50 | kit.sugar_puff 4x4 OneShot |
| DustFan | dust puffs (radial fan) | Main | FC Front | EC 4 +100 ms | 0.5..1 | v 30 sp 0,360 D 9 | 3.339 const (constant) | 1>0.86@0.25>1 (early-peak triangle) | #FFFFFF | 0 / 2 | 1.528 | -15..15 / 0 | kit.sugar_puff 4x4 OneShot |
| GroundRing | ground dust sheet (flat) | Main | VPerp Top | EC 8 +100 ms | 0.5..1 | v 0.01 sp 14,14 D 9 locked | 0>0.425@0.44>0.444 (custom, nearest grow fast start) | 0>1 (linear fade) | #B07CFF | 0.3 / 1 | 0 | -360..360 / -60..60 | kit.x.swirl_ring |

- **Firing:** switch-off first (U10.2); **100 ms** Puff Emit(10), DustFan Emit(4), GroundRing Emit(8); cleanup 1200 ms.
- **Budget:** Common 1 layers, 10 burst + 0 live / cap 12 pass; Rare 2 layers, 18 burst + 0 live / cap 20 pass; Epic 3 layers, 30 burst + 0 live / cap 60 pass; Legendary 3 layers, 33 burst + 0 live / cap 150 pass; Mythic 3 layers, 36 burst + 0 live / cap 250 pass.
- **Scale:** reference 14.92 studs (the largest drawn layer: GroundRing at 14.92 studs (2 x peak Size, beam width or mesh size).
- **Unknowns:** E1, E9, E13, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Puff` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Puff` U4.5: 2.25: the Candy cap at Common is 2.5 (1 H); the whole curve is scaled so its shape stays
  - `Puff` U1.3: the focal element keeps its count
  - `Puff` TM1: no fade-in on the hero: a fade hides the pin (the seed frame, or the small first frame) and the first frame seen is already large
  - `Puff` U0.2: a fade in and out (U2.3)
  - `Puff` TM1: no fade-in on the hero: a fade hides the pin (the seed frame, or the small first frame) and the first frame seen is already large
  - `Puff` waiver U2.3-death: hidden by the sheet: a OneShot flipbook whose frame 1 and last frame are drawn empty (texture.edgeFrames); the Transparency and Size keys st
  - `DustFan` U2.4: max / min 3.3 -> 2
  - `DustFan` U2.6b: the sheet has a lit side (or erodes one way): the sprites differ by a small tilt, never by a turn
  - `DustFan` U4.1: the texture role kit.sugar_puff draws a puff; the study's words read as mote
  - `DustFan` U5.1: section 3 #2: two roles never share one Z (a role step)
  - `DustFan` R3: mass 34.6 vs hero 62.5: a support stays under 0.45 x the hero (Size x 0.90)
  - `DustFan` U1.3: within x2 of the puff median 2 (4 x 1 copies)
  - `DustFan` R3: mass 33.8 vs hero 62.5: a support stays under 0.45 x the hero (Size x 0.91)
  - ... 8 more in the card
- **Per tier:** `DustFan` EmitCount: Epic 12, Legendary 15, Mythic 18; `GroundRing` Color: Rare #4DA8FF, Epic #B07CFF, Legendary #FF9F1C>#FFC93C>#FFE98A, Mythic #6FD3FF>#8BE22B>#B07CFF>#FF5C9E>#FFC93C.

## `element.fire.flame_source`: Fire

Props chapter 2.26. Cards: `element.fire.flame_source/pro.json` (PASS), `element.fire.flame_source/candy.json` (WAIVED).

**Stack** - Glow (Z −2);
- DarkTwin (Z −1);
- Specks (Z 0);
- the flame Body (Z 1).

The Body and DarkTwin loop. The library ships Glow (Rate 50) and Specks (Rate 100) Enabled next to an EmitCount (5 and 25): the U10.2 preview pattern. The recipe reads them as ignition-only and fires each once when the fire starts [I].

**Placement.**

- **The attachment** sits at the base of the flame. For a ground fire, lift it so the sheet's base sits on the fuel: the campfire lifts fire_main to +1.752 (0.35 H) over its 4 × 4 × 0.5 plate [M].
- **Body** [M]:
  - LE 0, Br 4.2, Z 1: a self-lit body that covers (U6.3);
  - Size 2 constant;
  - opaque until 0.69 of life, then the tongue is cut: T 0.54 @0.77 → 0.84 @0.86 → 1.
- **DarkTwin:** a growing outline twin, 0.97× → 1.25× the body (1.94 → 2.5 against a constant 2) at Z −1, #000 at Br 0: the flame gets a dark edge on a bright sky [M]; the rim shows all the way to 0.97 s on the sky capture [S].
- **Limb-aura fire** (Fire-Aura-01) uses one emitter per limb, Z −2 on head and torso, −1 on limbs [M].
- **Optional scorch:** a flat VelocityPerpendicular card, Size 8, life 2, a Loop flipbook at framerate 0, EmitCount 1 [M].

**Timeline.**

Each tongue cycles in 500 ms and is cut at 345–500 ms. Glow lives 500–1,000 ms; specks 375–625 ms [M].

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 4 layers, Yona Fire-03: 10 live plus the 30-particle ignition.
- **Candy** [Choice]:
  - Body: a LegendaryShine-style gradient #FFE98A → #FFC93C @0.35 → #FF9F1C @0.7 → #D42F48;
  - DarkTwin: ink #0B0820 at Br 1;
  - LE 0 on Body and Glow (the pastel haze washes additive fire out);
  - Specks take the tier accent; the flame body never changes colour by tier.
  - Specks EmitCount 25 × emitScale, resolved to 10 / 30 / 38 / 45 at Rare / Epic / Legendary / Mythic. Rare is cut from 25 to 10 so the moment stays under the Rare cap of 20 (10 live + 10) (U12.2).

  | Tier | Layers |
  |---|---|
  | Common | Body + DarkTwin |
  | Rare | + Specks |
  | Epic and up | + Glow |

#### Card `templates/element.fire.flame_source/pro.json`: pro, 4 layers, PASS

- **Use:** torch, brazier, burning object, fire-element hit (loop); switch the body to a burst for a one-shot hit. Job ambience, class ambient, kind loop, focal `Body`, viewers all, reduced motion keep.
- **Anchor:** part `Host`; the contact point (feet for a landing, the hit point for an impact); for a ground fire lift the host so the sheet's base sits on the fuel (+1.752 over a 4x4x0.5. Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the contact point (feet for a landing, the hit point for an impact); for a ground fire lift the host so the sheet's base sits on the fuel (+1.752 over a 4x4x0.5 plate [M campfire]).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Main | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Body | flame body (tongue sheet) | Main | FC Top | loop Rate 10 | 0.5 | v 1.5 sp -360,360 D 5 | 2 const sq 0>-0.12±0.24 (constant) | 0>0@0.695>0.538@0.769>0.844@0.862>0.95@0.933>1 (custom, nearest hold then cut) | #FF7D5C | 0 / 4.2 | 1 | -360..360 / -30..30 | kit.floss_boil 4x4 OneShot |
| DarkTwin | flame body dark twin | Main | FC Top | loop Rate 10 | 0.5 | v 1.5 sp -360,360 D 5 | 1.937>2.5 sq 0>-0.12±0.24 (gentle swell) | 0>0@0.695>0.538@0.769>0.844@0.862>0.95@0.933>1 (custom, nearest hold then cut) | #0B0820 | 0 / 0 | -1 | -360..360 / -30..30 | kit.floss_boil 4x4 OneShot |
| Glow | glow / core | Main | FC Top | EC 5 | 0.5..1 | v 0 sp 0,0 a (0,5,0) | 2.125±1>1±1 (partial shrink) | 1>0.95@0.5>1 (triangle) | #FF5A0E | 0 / 6.605 | -2 | -360..360 / 0 | kit.soft_halo |
| Specks | embers / specks | Main | FC Top | EC 25 | 0.375..0.625 | v 11 sp 100,100 D 5 a (0,-15,0) | 0.125±0.025>0 sq 0±1>0±1 (linear shrink) | 1>0.2@0.25>1 (early-peak triangle) | #FF8113 | 0 / 4.2 | 0 | -360..360 / -45..45 | kit.sugar_streak |

- **Firing:** switch-off first (U10.2); **0 ms** Body Enabled = true (loop, Rate 10), DarkTwin Enabled = true (loop, Rate 10), Glow Emit(5), Specks Emit(25); cleanup 1100 ms; loop {"layers": ["Body", "DarkTwin"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 600 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 4 layers, 30 burst + 10 live.
- **Scale:** reference 5 studs (the largest drawn layer: DarkTwin at 5.0 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E5, E9, E18 (studio-checks.md).

#### Card `templates/element.fire.flame_source/candy.json`: candy, 4 layers, WAIVED (waivers U2.3)

- **Use:** fire / flames. Job ambience, class ambient, kind loop, focal `Body`, viewers all, reduced motion keep, tiers Common, Rare, Epic, Legendary, Mythic.
- **Anchor:** part `Host`; the contact point (feet for a landing, the hit point for an impact); for a ground fire lift the host so the sheet's base sits on the fuel (+1.752 over a 4x4x0.5. Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the contact point (feet for a landing, the hit point for an impact); for a ground fire lift the host so the sheet's base sits on the fuel (+1.752 over a 4x4x0.5 plate [M campfire]).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Main | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Body | flame body (tongue sheet) | Main | FC Top | loop Rate 10 | 0.5 | v 2.01 sp -360,360 D 6.7 | 2 const sq 0>-0.12±0.24 (constant) | 0>0@0.69>0.54@0.77>0.84@0.86>0.95@0.93>1 (custom, nearest hold then cut) | #F2711C/#FF9F1C/#FFC93C | 0 / 4.2 | 1 | -360..360 / -30..30 | kit.floss_boil 4x4 OneShot |
| DarkTwin | flame body dark twin | Main | FC Top | loop Rate 10 | 0.5 | v 2.01 sp -360,360 D 6.7 | 1.94>2.5 sq 0>-0.12±0.24 (gentle swell) | 0.35>0.35@0.69>0.701@0.77>0.896@0.86>0.968@0.93>1 (custom, nearest hold then cut) | #0B0820 | 0 / 1 | -1 | -360..360 / -30..30 | kit.floss_boil 4x4 OneShot |
| Glow | glow / core | Main | FC Top | EC 5 | 1..2 | v 0 sp 0,0 a (0,5,0) | 2.12±1>1±1 (partial shrink) | 1>0.95@0.5>1 (triangle) | #FF9F1C | 0 / 6.605 | -2 | -360..360 / 0 | kit.soft_halo |
| Specks | embers / specks | Main | FC Top | EC 15 | 0.375..0.625 | v 19.58 sp 100,100 D 8.9 a (0,-15,0) | 0.12±0.03>0 (linear shrink) | 1>0.2@0.25>1 (early-peak triangle) | #B07CFF | 0 / 4.2 | 0 | -360..360 / -45..45 | kit.sugar_streak |

- **Firing:** switch-off first (U10.2); **0 ms** Body Enabled = true (loop, Rate 10), DarkTwin Enabled = true (loop, Rate 10), Glow Emit(5), Specks Emit(15); cleanup 1100 ms; loop {"layers": ["Body", "DarkTwin"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 600 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** Common 1 layers, 0 burst + 10 live / cap 300 pass; Rare 2 layers, 10 burst + 10 live / cap 300 pass; Epic 3 layers, 35 burst + 10 live / cap 300 pass; Legendary 3 layers, 43 burst + 10 live / cap 300 pass; Mythic 3 layers, 50 burst + 10 live / cap 300 pass.
- **Scale:** reference 5 studs (the largest drawn layer: DarkTwin at 5.0 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E5, E9, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Body` R6: the body's red end (#D42F48, hue 351) made the flame two hue families before the tier-coloured specks (a third); a deep-orange end (hue 24) 
  - `Body` U3.3: Candy: Speed 1.5 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 0.50 s) inside Lifetime min 0.5 s
  - `Body` U3.3: reach kept at 0.30 studs (Speed / Drag): the piece stops sooner, not nearer
  - `Body` waiver U2.3-birth: hidden by the sheet: a OneShot flipbook whose frame 1 and last frame are drawn empty (texture.edgeFrames); the Transparency and Size keys st
  - `DarkTwin` U3.3: Candy: Speed 1.5 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 0.50 s) inside Lifetime min 0.5 s
  - `DarkTwin` U3.3: reach kept at 0.30 studs (Speed / Drag): the piece stops sooner, not nearer
  - `DarkTwin` U7.3: a Candy twin peaks at opacity 0.5-0.8 in ink, the hue's darkest shade or grape (PLAYBOOK L3 wins over PROPS U7.3 (opacity 0.2-0.5): every tw
  - `DarkTwin` waiver U2.3-birth: hidden by the sheet: a OneShot flipbook whose frame 1 and last frame are drawn empty (texture.edgeFrames); the Transparency and Size keys st
  - `Glow` U1.4: into the role band 1.0-2.2 s (glow, loop) (scaled, the spread kept where the band allows)
  - `Specks` U12.2: 25 specks + the 10 live Body/DarkTwin particles = 35 > the Rare cap 20
  - `Specks` U4.1: the texture role kit.sugar_streak draws a streak; the study's words read as mote
  - `Specks` U3.3: Candy: Speed 11 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 0.37 s) inside Lifetime min 0.375 s
  - `Specks` U3.3: reach kept at 2.20 studs (Speed / Drag): the piece stops sooner, not nearer
  - `Specks` U10.1: X2: <= 15 per burst layer (15 x 1 copies)
- **Per tier:** `Specks` Color: Rare #4DA8FF, Epic #B07CFF, Legendary #FF9F1C>#FFC93C>#FFE98A, Mythic #6FD3FF>#8BE22B>#B07CFF>#FF5C9E>#FFC93C; `Specks` EmitCount: Rare 10, Epic 30, Legendary 38, Mythic 45.

## `element.water.splash`: Water

Props chapter 2.27. Cards: `element.water.splash/pro.json` (PASS), `element.water.splash/candy.json` (WAIVED).

**Stack** - the Crown splash sheet (Z 1);
- Droplets (Z 1.1);
- a flat Ripple (Z 0.5), 50 ms later on the surface.

**Placement.**

- **Host:** every library water unit uses a 1 × 1 × 1 host, and 92% of water layers sit on an attachment at the host origin [M].
- **Crown** (composite, [M] composite): the shape and timing of Blood-Punch-01 Blood1 with the Color, LightEmission, Brightness and Orientation (FacingCamera) of Water1. It fades in over 11% of 0.5 s and holds until 250 ms [M]. Its Rotation is a documented [Choice].
- **Droplets** (composite): Blood-02 Blood1 with the Water1 Color, LightEmission and Brightness [M]:
  - VelocityParallel, Rotation −90, Squash −0.5;
  - Speed 10, SpreadAngle 20,20, Acceleration (0, −15, 0);
  - life 2 s with the opacity peak at the middle, so each drop is seen for about 1 s of its arc.
- **Ripple** (composite): Splash-01 ParticleEmitter#2 with the Transparency of Ripple1. VelocityPerpendicular Top on the surface attachment, 0.5 below the splash [Choice], 50 ms after it [Choice]. It grows 1 → 2.96 (scaled, [M*]) at LE 1 in the library [M].

**Timeline.**

Crown in 0–55 ms, hold 55–250, out 250–500. Droplets visible about 0.5–1.5 s of their 2 s life. Ripple 50–1,050 ms [M].

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 3 layers, 14 particles.
- **Candy** [Choice]:
  - Crown and Droplets #6FD3FF → #4DA8FF at LE 0.3;
  - Ripple: the tier accent at LE 0.3 (a U6.6 fix from 0.5).
  - Droplets EmitCount 12 × emitScale, resolved to 11 / 12 / 14 / 18 / 22; Common is cut to 11 so Crown + Droplets stay within the Common cap of 12 (U12.2).

  | Tier | Layers |
  |---|---|
  | Common | Crown + Droplets |
  | Rare and up | + Ripple |

#### Card `templates/element.water.splash/pro.json`: pro, 3 layers, PASS

- **Use:** water hit, puddle step, drop landing, potion splash. Job feedback, class feedback, kind burst, focal `Crown`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; the contact point. Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the contact point.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Main | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Surface | Host | (0, -0.5, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Crown | splash sheet | Main | FC Front | EC 1 | 0.5 | v 0.01 sp 10,10 locked | 2.188>3.563 (custom, nearest gentle swell) | 1>0@0.106>0@0.502>1 (custom, nearest early-peak triangle) | #0099FF | 0.3 / 2 | 0.5 | -15..15 / 0 | kit.x.syrup_splash 4x4 OneShot |
| Droplets | droplets (moving, gravity) | Main | VPar Top | EC 12 | 2 | v 10 sp 20,20 a (0,-15,0) | 0.03>0.388@0.524>0 sq -0.5 const (mid pop) | 1>0@0.504>1 (triangle) | #0099FF | 0.3 / 2 | 0 | -90 / 0 | kit.x.syrup_splash |
| Ripple | ripple ring (flat) | Surface | VPerp Top | EC 1 +50 ms | 1 | v 0.001 sp 0,0 | 1>1.8@0.2>2.96 (grow fast start) | 0>1 (linear fade) | #499BFF | 1 / 1 | 0 | -360..360 / 0 | kit.frosting_ring 4x4 OneShot |

- **Firing:** switch-off first (U10.2); **0 ms** Crown Emit(1), Droplets Emit(12); **50 ms** Ripple Emit(1); cleanup 2100 ms.
- **Budget:** all 3 layers, 14 burst + 0 live.
- **Scale:** reference 7.126 studs (the largest drawn layer: Crown at 7.126 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E2, E5, E9, E13 (studio-checks.md).

#### Card `templates/element.water.splash/candy.json`: candy, 3 layers, WAIVED (waivers U11)

- **Use:** water / liquids. Job feedback, class feedback, kind burst, focal `Crown`, viewers all, reduced motion hero_only, tiers Common, Rare, Epic, Legendary, Mythic.
- **Anchor:** part `Host`; the contact point. Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the contact point.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Main | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| Surface | Host | (0, -0.5, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Crown | splash sheet | Main | FC Top | EC 1 | 0.5 | v 0.01 sp 10,10 locked | 0.356>2.327@0.1>3.56 (custom, nearest grow fast start) | 0>0@0.11>0@0.5>1 (hold then cut) | #4DA8FF/#6FD3FF | 0.3 / 2 | 1 | -15..15 / 0 | kit.x.syrup_splash 4x4 OneShot |
| Droplets | droplets (moving, gravity) | Main | VPar Top | EC 14 | 0.6..0.9 | v 10 sp 40,40 D 5.6 a (0,-30,0) | 0.03>0.39@0.52>0 sq -0.5 const (mid pop) | 1>0@0.1>0@0.8>1 (custom, nearest plateau) | #4DA8FF/#6FD3FF | 0 / 2 | 1.1 | -90 / 0 | kit.x.syrup_splash |
| Ripple | ripple ring (flat) | Surface | VPerp Top | EC 1 | 0.65..0.85 | v 0.001 sp 0,0 | 0.808>0.808@0.067>1.454@0.253>2.391 (grow fast start) | 1>1@0.057>0@0.067>1 (custom, nearest early-peak triangle) | #B07CFF | 0.3 / 1 | 0.5 | -360..360 / 0 | kit.frosting_ring 4x4 OneShot |

- **Firing:** switch-off first (U10.2); **0 ms** Crown Emit(1), Droplets Emit(14), Ripple Emit(1); cleanup 1000 ms.
- **Budget:** Common 2 layers, 12 burst + 0 live / cap 12 pass; Rare 3 layers, 14 burst + 0 live / cap 20 pass; Epic 3 layers, 16 burst + 0 live / cap 60 pass; Legendary 3 layers, 20 burst + 0 live / cap 150 pass; Mythic 3 layers, 24 burst + 0 live / cap 250 pass.
- **Scale:** reference 7.12 studs (the largest drawn layer: Crown at 7.12 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E2, E5, E9 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Crown` TM1: no fade-in on the hero: a fade hides the pin (the seed frame, or the small first frame) and the first frame seen is already large
  - `Crown` TM1: the pin: 0.1 x the peak at birth, the old size by 10 % of the life
  - `Crown` U4.5: the Candy Common cap; the higher tiers keep their own caps
  - `Droplets` U12.2: 12 droplets + 1 Crown = 13 > the Common cap 12
  - `Droplets` U3.3: Candy: Speed 10 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 0.59 s) inside Lifetime min 0.6 s
  - `Ripple` U6.6: a colour-carrying ripple ring
  - `Ripple` TM2: it fires with its beat and stays hidden for the first 7% of its life (50 ms): a Transparency window, not a delay (the sheet's first frames p
  - `Ripple` R3: mass 8.76 vs hero 12.7: a support stays under 0.45 x the hero (Size x 0.81)
  - `Ripple` waiver U2.3-birth: hidden by the sheet: a OneShot flipbook whose frame 1 and last frame are drawn empty (texture.edgeFrames); the Transparency and Size keys st
  - variant waiver U11: a floor ring lies flat and reads 16.2 deg from booth_wide (< 25): an ellipse about 0.28 as tall as wide. The U11 remedy (a FacingCamera twin
- **Per tier:** `Crown` Size: Common 0.25>1.634@0.1>2.5; `Droplets` EmitCount: Common 11, Rare 12, Epic 14, Legendary 18, Mythic 22; `Ripple` Color: Rare #4DA8FF, Epic #B07CFF, Legendary #FF9F1C>#FFC93C>#FFE98A, Mythic #6FD3FF>#8BE22B>#B07CFF>#FF5C9E>#FFC93C.

## `element.wind.gust`: Wind

Props chapter 2.28. Cards: `element.wind.gust/pro.json` (PASS), `element.wind.gust/candy.json` (WAIVED).

**Stack** A flat SwirlRing at the feet (Z 0) and a faint Whoosh billboard at the body (Z 0), fired together.:


**Placement.**

- **SwirlRing.** In Wind-01 both layers sit on the host centre (0, 0, 0), and the capture shows the swirl centred on the host [M][S]. The candy card moves it to a Feet attachment at (0, −2.5, 0) [Choice], as other library ground swirls sit 0.12–0.74 H below their host centre [M]:
  - Tornado −0.6;
  - Specimen 8 −2.44;
  - spinjitzu −3.25;
  - Slashes-01 −3.7.
- **Whoosh** at the Body (0, 0, 0): FacingCamera Left, Speed 15, Drag 5 [M].
- **Faint by design:** peak opacity 0.19–0.22 [M]. On the pastel sky that vanishes (sky coverage 0.23 → 0 by 0.30 s) [S].
- **Tornado variant** [M][S]:
  - rings rise and widen into a cone: VelocityPerpendicular, Inward + Bottom, Speed 17.5, Rate 100, Size 0 → 14, RotSpeed 250;
  - why Bottom + Inward travels upward needs a Studio read.
- **Charge variant:** Size 4.81 → 0 at Z −1, RotSpeed 500 [M].

**Timeline.**

Emit at 0 ms, peak 70–170 ms, gone by about 300–460 ms [M][S].

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 2 layers, 10 particles.
- **Candy** [Choice]:
  - peak opacity raised to 0.45 (SwirlRing) and 0.4 (Whoosh);
  - LE 0.3, Br 1.5 (the Kit Contrast pattern);
  - Color #FFFFFF → #E4DBFF;
  - SwirlRing takes the tier accent from Epic up;
  - Whoosh EmitCount 5 × emitScale, resolved to 5 / 5 / 6 / 8 / 9.

  | Tier | Layers |
  |---|---|
  | Common | Whoosh |
  | Rare and up | + SwirlRing |

#### Card `templates/element.wind.gust/pro.json`: pro, 2 layers, PASS

- **Use:** dash, jump pad, spin attack, gust hit. Job feedback, class feedback, kind burst, focal `SwirlRing`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; the gust centre. Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the gust centre.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Main | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| SwirlRing | flat swirl ring (VelocityPer | Main | VPerp Top | EC 5 | 0.4..0.8 | v 0.001 sp 10,10 D 3 | 0>2.286@0.1>3.942@0.2>5.226@0.3>6.25@0.4>7.076@0.5>7.739@0.6>8.26@0.7>8.649@0.8>8.903@0.9>9 (grow fast start) | 1>0.806@0.087>1 (custom, nearest linear fade) | #FFFFFF | 1 / 1 | 0 | -360..360 / -30..30 | kit.x.swirl_ring |
| Whoosh | whoosh billboard (faint) | Main | FC Left | EC 5 | 0.3 | v 15 sp 0,360 D 5 | 0>2.54@0.1>4.38@0.2>5.806@0.3>6.944@0.4>7.862@0.5>8.599@0.6>9.178@0.7>9.609@0.8>9.892@0.9>10 (grow fast start) | 1>0.784±0.031@0.125>1 (custom, nearest early-peak triangle) | #FFFFFF | 1 / 1 | 0 | -360..360 / -20..20 | kit.ribbon_swoosh.single |

- **Firing:** switch-off first (U10.2); **0 ms** SwirlRing Emit(5), Whoosh Emit(5); cleanup 900 ms.
- **Budget:** all 2 layers, 10 burst + 0 live.
- **Scale:** reference 20 studs (the largest drawn layer: Whoosh at 20 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E13, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `SwirlRing` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note a
  - `Whoosh` G13: G13: the kit's kit.ribbon_swoosh is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: a ParticleEmitter 

#### Card `templates/element.wind.gust/candy.json`: candy, 2 layers, WAIVED (waivers U11)

- **Use:** wind / swirls. Job feedback, class feedback, kind burst, focal `Whoosh`, viewers all, reduced motion hero_only, tiers Common, Rare, Epic, Legendary, Mythic.
- **Anchor:** part `Host`; the character's centre. Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the character's centre.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Feet | Host | (0, -2.5, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| Body | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| SwirlRing | flat swirl ring (VelocityPer | Feet | VPerp Top | EC 4 | 0.4..0.8 | v 0.001 sp 10,10 D 3 | 0>1.163@0.1>2.001@0.2>2.656@0.3>3.174@0.4>3.595@0.5>3.93@0.6>4.194@0.7>4.392@0.8>4.519@0.9>4.57 (grow fast start) | 1>0.55@0.09>1 (custom, nearest linear fade) | #E4DBFF/#FFFFFF | 0.3 / 1.5 | 0 | -360..360 / -30..30 | kit.x.swirl_ring |
| Whoosh | whoosh billboard (faint) | Body | FC Left | EC 6 | 0.3 | v 33.3 sp 0,360 D 11.1 | 0>2.54@0.1>4.38@0.2>5.81@0.3>6.94@0.4>7.86@0.5>8.6@0.6>9.18@0.7>9.61@0.8>9.89@0.9>10 (grow fast start) | 1>0.6@0.12>1 (custom, nearest early-peak triangle) | #E4DBFF/#FFFFFF | 0.3 / 1.5 | 0.5 | -360..360 / -20..20 | kit.ribbon_swoosh.single |

- **Firing:** switch-off first (U10.2); **0 ms** SwirlRing Emit(4), Whoosh Emit(6); cleanup 900 ms.
- **Budget:** Common 1 layers, 5 burst + 0 live / cap 12 pass; Rare 2 layers, 9 burst + 0 live / cap 20 pass; Epic 2 layers, 10 burst + 0 live / cap 60 pass; Legendary 2 layers, 12 burst + 0 live / cap 150 pass; Mythic 2 layers, 13 burst + 0 live / cap 250 pass.
- **Scale:** reference 20 studs (the largest drawn layer: Whoosh at 20 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E13, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `SwirlRing` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note a
  - `SwirlRing` U1.3: within x2 of the ring median 2 (4 x 1 copies)
  - `SwirlRing` U4.1: to the edge of the role ladder 2.4-5.6 (ring, burst) (the smallest change; the curve's shape kept)
  - `SwirlRing` U4.5: the Candy Rare cap; the higher tiers keep their own caps
  - `SwirlRing` R3: mass 182 vs hero 200: a support stays under 0.45 x the hero (Size x 0.70)
  - `SwirlRing` U4.5: the Candy Epic cap; the higher tiers keep their own caps
  - `SwirlRing` R3: mass 45 vs hero 60: a support stays under 0.45 x the hero (Size x 0.77)
  - `Whoosh` C1: the faint whoosh is a wind layer: a soft hero fades by design (L5); C1's opaque rule is for stickers and rings
  - `Whoosh` G13: G13: the kit's kit.ribbon_swoosh is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: a ParticleEmitter 
  - `Whoosh` U1.3: the focal element keeps its count
  - `Whoosh` U3.3: Candy: Speed 15 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 0.30 s) inside Lifetime min 0.3 s
  - `Whoosh` U3.3: reach kept at 3.00 studs (Speed / Drag): the piece stops sooner, not nearer
  - `Whoosh` U5.1: section 3 #2: two roles never share one Z (a role step)
  - `Whoosh` U4.5: the Candy Common cap; the higher tiers keep their own caps
  - ... 4 more in the card
- **Per tier:** `SwirlRing` Size: Rare 0>0.52@0.1>0.894@0.2>1.187@0.3>1.419@0.4>1.607@0.5>1.757@0.6>1.875@0.7>1.963@0.8>2.02@0.9>2.043, Epic 0>0.985@0.1>1.696@0.2>2.251@0.3>2.69@0.4>3.047@0.5>3.331@0.6>3.555@0.7>3.722@0.8>3.83@0.9>3.873; `Whoosh` Size: Common 0>0.635@0.1>1.095@0.2>1.452@0.3>1.735@0.4>1.965@0.5>2.15@0.6>2.295@0.7>2.402@0.8>2.473@0.9>2.5, Rare 0>0.953@0.1>1.643@0.2>2.179@0.3>2.603@0.4>2.947@0.5>3.225@0.6>3.442@0.7>3.604@0.8>3.709@0.9>3.75, Epic 0>1.27@0.1>2.19@0.2>2.905@0.3>3.47@0.4>3.93@0.5>4.3@0.6>4.59@0.7>4.805@0.8>4.945@0.9>5, Legendary 0>1.905@0.1>3.285@0.2>4.357@0.3>5.205@0.4>5.895@0.5>6.45@0.6>6.885@0.7>7.207@0.8>7.418@0.9>7.5; `Whoosh` EmitCount: Common 5, Rare 5, Epic 6, Legendary 8, Mythic 9.

## `style.siblings`: One motion, three looks (style siblings)

Props chapter 2.38. Cards: `style.siblings/pro_fire.json` (PASS), `style.siblings/pro_smoke.json` (PASS), `style.siblings/pro_water.json` (PASS).

**Stack** Three units of the pack 28 Kit (uncaptured). Each holds 3–4 emitters on one centre attachment. Within a unit, every emitter has the same motion:
- Lifetime 1, Speed 0.1, Rate 1;
- one Grid4x4 OneShot flipbook.
They differ only in texture and in Color / Brightness / LightEmission / LightInfluence.
- **Fire** (Fire_Dissipate_1): Size 8, 32 fps, LE 0.5.
  - Realistic: ramp #FF8C27 → #FF0E0E @0.792 → #150101 @0.849 → black.
  - Toon and Toon_Contrast: both use #FF8C27 → #CF1E11 @0.424 → #150101 @0.706 → black. They differ only in texture.
  - The library enables Fire_1_Toon only.
- **Smoke** (Smoke_Dissolve_2): 16 fps.
  - Realistic: 3 puffs, Size 3.6 → 5.4, fading 0 → 0.4 → 0.86, Brightness 2, LI 0.1.
  - Toon: 1 card, Size 4 constant, LI 0.6, Z 0.
  - RealisticContrast: LE 0.3, LI 0.75.
  - Pixel: LE 0.4, LI 0.
  - The library enables none of the four.
- **Water** (Water_Dissolve_3): VelocityPerpendicular, Size 4.25 → 8.9 (envelope 0.69 → 1.06), Drag 5, 32 fps.
  - Realistic: white, Brightness 1, LE 0.4.
  - Contrast and BlackPatches: purple ramp #240E7C → #7452E0 → #A760EE, Brightness 7.645, LE 0.45.
  - The library enables Realistic.

**Placement.**

- **A style switch is a texture plus a colour/light swap on a fixed motion.**
  - Keep Lifetime, Speed, Size and fps.
  - Change the sheet, the ramp, and the Brightness / LE / LI.
  - The "Contrast" versions raise Brightness (water, 1 → 7.645) or LE and LI (smoke); the two Toon fires differ by texture alone. The "Realistic" smoke is the only sibling that fades.
- **Fire exactly one sibling.** `siblingPick` names the fired one:
  - the library-enabled sibling for fire and water;
  - RealisticSmoke for smoke, a [Choice] because the library enables none.
  The others stay off. To switch looks, fire another sibling instead, never two together.
- **Frame rate.** 16 frames at 32 fps finish in 0.5 s of a 1 s life. Keep the library FlipbookFramerate (E9) and compare it in Studio.
- **No capture exists** for these units (capture them before copying: Studio check S7.15).

**Timeline.**

One Emit at 0, gone by 1 s, cleanup at 1.1 s.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro:** 1 fired layer per look (1–3 particles).
- **Candy:** none yet.

---

#### Card `templates/style.siblings/pro_fire.json`: pro, 3 layers, PASS

- **Use:** Fire_Dissipate_1: Realistic vs Toon vs Toon_Contrast (colour timing). Job feedback, class feedback, kind burst, focal `Fire1Toon`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; the effect centre (library host part of). Camera `booth_wide`.
- **Host `Host`:** Part, size (2, 2, 2), Transparency 1, facing anchor; the effect centre (library host part of).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Attachment | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Fire1Realistic | fire body | Attachment | FC Top | off Rate 1 | 1 | v 0.1 sp 0,0 | 8 const (constant) | 0 const (constant) | #0B0820/#150101/#FF0E0E | 0.5 / 7.45 | 1 | 0 / 0 | kit.floss_boil 4x4 OneShot |
| Fire1ToonContrast | fire body | Attachment | FC Top | off Rate 1 | 1 | v 0.1 sp 0,0 | 8 const (constant) | 0 const (constant) | #0B0820/#150101/#CF1E11 | 0.5 / 7.45 | 1 | 0 / 0 | kit.floss_boil 4x4 OneShot |
| Fire1Toon | fire body | Attachment | FC Top | EC 1 | 1 | v 0.1 sp 0,0 | 8 const (constant) | 0 const (constant) | #0B0820/#150101/#CF1E11 | 0.5 / 7.45 | 1 | 0 / 0 | kit.floss_boil 4x4 OneShot |

- **Firing:** switch-off first (U10.2); **0 ms** Fire1Realistic stays off (a library opt-in sibling); Emit(1) only if this style is picked, Fire1ToonContrast stays off (a library opt-in sibling); Emit(1) only if this style is picked, Fire1Toon Emit(1); cleanup 1100 ms.
- **Budget:** all 3 layers, 1 burst + 0 live.
- **Scale:** reference 16 studs (the largest drawn layer: Fire1Realistic at 16 studs (2 x peak Size, beam width or mesh siz).
- **Unknowns:** E9 (studio-checks.md).
- **Placement notes:** Built by the study tools straight from the catalog unit; captures: none

#### Card `templates/style.siblings/pro_smoke.json`: pro, 4 layers, PASS

- **Use:** Smoke_Dissolve_2: Realistic, Toon, RealisticContrast and Pixel (LE, LI, Br, Size ramp, EmitCount). Job feedback, class feedback, kind burst, focal `RealisticSmoke`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; the effect centre (library host part of). Camera `booth_wide`.
- **Host `Host`:** Part, size (2, 2, 2), Transparency 1, facing anchor; the effect centre (library host part of).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Attachment | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| RealisticSmoke | smoke | Attachment | FC Top | EC 3 | 1 | v 0.1 sp 0,0 | 3.625>5.437 (gentle swell) | 0>0.4@0.587>0.863 (linear fade) | #FFFFFF | 0.2 / 2 | 1 | 0 / 0 | kit.sugar_puff 4x4 OneShot |
| ToonSmoke | smoke | Attachment | FC Top | off Rate 1 | 1 | v 0.1 sp 0,0 | 4 const (constant) | 0 const (constant) | #FFFFFF | 0.2 / 1 | 0 | 0 / 0 | kit.sugar_puff 4x4 OneShot |
| RealisticSmokeContrast | smoke | Attachment | FC Top | off Rate 1 | 1 | v 0.1 sp 0,0 | 3.625>5.437 (gentle swell) | 0 const (constant) | #FFFFFF | 0.3 / 2 | 1 | 0 / 0 | kit.sugar_puff 4x4 OneShot |
| PixelSmoke | smoke | Attachment | FC Top | off Rate 1 | 1 | v 0.1 sp 0,0 | 3.625>5.437 (gentle swell) | 0 const (constant) | #FFFFFF | 0.4 / 1 | 1 | 0 / 0 | kit.sugar_puff 4x4 OneShot |

- **Firing:** switch-off first (U10.2); **0 ms** RealisticSmoke Emit(3), ToonSmoke stays off (a library opt-in sibling); Emit(1) only if this style is picked, RealisticSmokeContrast stays off (a library opt-in sibling); Emit(3) only if this style is picked, PixelSmoke stays off (a library opt-in sibling); Emit(3) only if this style is picked; cleanup 1100 ms.
- **Budget:** all 4 layers, 3 burst + 0 live.
- **Scale:** reference 10.874 studs (the largest drawn layer: RealisticSmoke at 10.874 studs (2 x peak Size, beam width or mesh).
- **Unknowns:** E9 (studio-checks.md).
- **Placement notes:** Built by the study tools straight from the catalog unit; captures: none

#### Card `templates/style.siblings/pro_water.json`: pro, 3 layers, PASS

- **Use:** Water_Dissolve_3: Realistic, Realistic_Contrast and BlackPatches (a dark two-tone at Br 7.6). Job feedback, class feedback, kind burst, focal `Realistic`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; the effect centre (library host part of). Camera `booth_wide`.
- **Host `Host`:** Part, size (2, 2, 2), Transparency 1, facing anchor; the effect centre (library host part of).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Attachment | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Realistic | flat card | Attachment | VPerp Top | EC 1 | 1 | v 0.1 sp 0,0 D 5 | 4.25±0.687>8.875±1.062 (custom, nearest grow fast start) | 0>0@0.315>0@0.866>1 (custom, nearest hold then cut) | #FFFFFF | 0.4 / 1 | 1 | 0..360 / 0 | kit.sugar_dot |
| RealisticContrast | flat card | Attachment | VPerp Top | off Rate 1 | 1 | v 0.1 sp 0,0 D 5 | 4.25±0.687>8.875±1.062 (custom, nearest grow fast start) | 0>0@0.315>0@0.866>1 (custom, nearest hold then cut) | #240E7C/#7452E0/#A760EE | 0.45 / 7.645 | 1 | 0..360 / 0 | kit.sugar_dot |
| BlackPatches | dark layer | Attachment | VPerp Top | off Rate 1 | 1 | v 0.1 sp 0,0 D 5 | 4.25±0.687>8.875±1.062 (custom, nearest grow fast start) | 0>0@0.315>0@0.866>1 (custom, nearest hold then cut) | #240E7C/#7452E0/#A760EE | 0.45 / 7.645 | 1 | 0..360 / 0 | kit.sugar_dot |

- **Firing:** switch-off first (U10.2); **0 ms** Realistic Emit(1), RealisticContrast stays off (a library opt-in sibling); Emit(1) only if this style is picked, BlackPatches stays off (a library opt-in sibling); Emit(1) only if this style is picked; cleanup 1100 ms.
- **Budget:** all 3 layers, 1 burst + 0 live.
- **Scale:** reference 17.75 studs (the largest drawn layer: Realistic at 17.75 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E9 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Realistic` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `RealisticContrast` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `BlackPatches` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
- **Placement notes:** Built by the study tools straight from the catalog unit; captures: none
