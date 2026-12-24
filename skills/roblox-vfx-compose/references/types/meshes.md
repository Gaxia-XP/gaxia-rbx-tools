# Effect types: Mesh effects

Generated from the starter cards (`templates/<type>/<variant>.json`, the lint-clean values) and the props study's chapter notes. Key notation and column meanings: `types.md`. The card is the source of truth: copy the card, never these tables.

Attachment tags follow the Studio orientation read of 2026-09-29 (`placement.md` 3 and 11): a pro card's identity attachment is measured [M Studio]; a Candy card's identity is the same rule taken as [Choice]; "contradicted" marks a card value the read disproved (fix it in your copy). Chapter notes below that still say "[needs Studio read]" about an attachment's axes are superseded by that read; open engine questions are in `studio-checks.md`.

## Contents

- [`mesh.slash_arc`: Slash and crescent](#mesh-slash-arc-slash-and-crescent)
- [`mesh.shell_stack`: Mesh shells](#mesh-shell-stack-mesh-shells)
- [`mesh.ring_shockwave`: Mesh rings](#mesh-ring-shockwave-mesh-rings)
- [`mesh.swirl_pillar`: Mesh swirl and pillar](#mesh-swirl-pillar-mesh-swirl-and-pillar)
- [`mesh.crown_burst`: Mesh crown](#mesh-crown-burst-mesh-crown)

## `mesh.slash_arc`: Slash and crescent

Props chapter 2.7. Cards: `mesh.slash_arc/pro.json` (PASS), `mesh.slash_arc/candy.json` (PASS).

Stack, placement diagram and timeline: shared with `burst.slashhit`, see [burst.slashhit](bursts.md#burst-slashhit-slash-and-crescent).

#### Card `templates/mesh.slash_arc/pro.json`: pro, 4 layers, PASS

- **Use:** crescent slash made of coplanar mesh copies (core, white twin, larger dark and light outline copies), or a flat decal card. Job feedback, class feedback, kind burst, focal `Core`, viewers all, reduced motion hero_only.
- **Anchor:** part `Pivot`; the swing pivot at the attacker's chest [I]. Camera `booth_wide`.
- **Host `Pivot`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the swing pivot at the attacker's chest [I].

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Anchor | Pivot | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

- **Core** (MeshPart, core) on `Anchor`: serrated tapered crescent, one fat end (own asset); thin axis Y = the swing-plane normal; size (20.422,1.71,25.613) to (26.429,2.213,33.146); Transparency 0 to 1; Plastic #00FFFF; tweens: Orientation to (0,20,0) in 0.16 s Quad Out +0 s; Size to (26.429,2.213,33.146) in 0.16 s Quad Out +0 s; Transparency to 1 in 0.25 s Linear +0.08 s; reset: destroy at 0.33 s.
- **WhiteTwin** (MeshPart, white twin) on `Anchor`: the same crescent mesh as Core; size (20.422,1.71,25.613) to (26.429,2.213,33.146); Transparency 0 to 1; Plastic #F8F8F8; tweens: Orientation to (0,20,0) in 0.16 s Quad Out +0.03 s; Size to (26.429,2.213,33.146) in 0.16 s Quad Out +0.03 s; Transparency to 1 in 0.25 s Linear +0.11 s; reset: destroy at 0.36 s.
- **DarkOutline** (MeshPart, dark outline) on `Anchor`: the outline crescent (1.15 x 1.0 x 1.07 of the core); size (23.537,1.71,27.293) to (30.46,2.213,35.321); Transparency 0 to 1; Plastic #0010B0; tweens: Orientation to (0,20,0) in 0.16 s Quad Out +0 s; Size to (30.46,2.213,35.321) in 0.16 s Quad Out +0 s; Transparency to 1 in 0.25 s Linear +0.08 s; reset: destroy at 0.33 s.
- **LightOutline** (MeshPart, light outline) on `Anchor`: the outline crescent; size (23.537,1.71,27.293) to (30.46,2.213,35.321); Transparency 0 to 1; Plastic #E7E7EC; tweens: Orientation to (0,20,0) in 0.16 s Quad Out +0 s; Size to (30.46,2.213,35.321) in 0.16 s Quad Out +0 s; Transparency to 1 in 0.25 s Linear +0.08 s; reset: destroy at 0.33 s.

- **Firing:** switch-off first (U10.2); **0 ms** Core tween Orientation -> [0, 20, 0] over 160 ms Quad Out, Core tween Size -> size1 over 160 ms Quad Out, DarkOutline tween Orientation -> [0, 20, 0] over 160 ms Quad Out, DarkOutline tween Size -> size1 over 160 ms Quad Out, LightOutline tween Orientation -> [0, 20, 0] over 160 ms Quad Out, LightOutline tween Size -> size1 over 160 ms Quad Out; **30 ms** WhiteTwin tween Orientation -> [0, 20, 0] over 160 ms Quad Out, WhiteTwin tween Size -> size1 over 160 ms Quad Out; **80 ms** Core tween Transparency -> 1 over 250 ms Linear, DarkOutline tween Transparency -> 1 over 250 ms Linear, LightOutline tween Transparency -> 1 over 250 ms Linear; **110 ms** WhiteTwin tween Transparency -> 1 over 250 ms Linear; cleanup 460 ms.
- **Budget:** all 0 layers, 0 burst + 0 live.
- **Scale:** reference 35.321 studs (the largest drawn layer: DarkOutline at 35.321 studs (2 x peak Size, beam width or mesh si).
- **Fixes and waivers on the card:**
  - `Core` G9: Size: 'size1' -> [26.429, 2.213, 33.146]
  - `WhiteTwin` G9: Size: 'size1' -> [26.429, 2.213, 33.146]
  - `DarkOutline` G9: Size: 'size1' -> [30.46, 2.213, 35.321]
  - `LightOutline` G9: Size: 'size1' -> [30.46, 2.213, 35.321]

#### Card `templates/mesh.slash_arc/candy.json`: candy, 2 layers, PASS

- **Use:** No Candy moment needs a slash today. Keep this card as the template for a future swoosh (for example the dice hop at R); if it is used it REPLACES a layer of the tier recipe (for example Legendary Stars), it never adds one [Choice: restraint]. Job feedback, class feedback, kind burst, focal `SwooshCard`, viewers all, reduced motion hero_only.
- **Anchor:** world `altar.dice_centre` at (-16, 10.81, -8). Camera `CameraRoll`.
- **Host `FxHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 10.81, -8); Anchored = the dice centre O + (0, 10.2, 0).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Anchor | FxHost | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | [Choice] identity: card plane = XZ |

- **SwooshCard** (Part + Decal, swoosh card) on `Anchor`: Part 6 x 0.05 x 6, Transparency 1; Decal on Top and Bottom with our cream crescent (ink edge), Color3 (1, 1, 1); size (6,0.05,6) to (6,0.05,6); Transparency 0 to 1; SmoothPlastic #FFFFFF; tweens: Orientation to (0,45,0) in 0.16 s Quad Out +0 s; Decal.Transparency to 1 in 0.12 s Linear +0.16 s; reset: destroy at 0.28 s.
- **InkTwinCard** (Part + Decal, ink twin card) on `Anchor`: Part 6.6 x 0.05 x 6.6 (1.1 x the card), Transparency 1; Decal with the ink version of the same arc; size (6.6,0.05,6.6) to (6.6,0.05,6.6); Transparency 0 to 1; SmoothPlastic #FFFFFF; tweens: Orientation to (0,45,0) in 0.16 s Quad Out +0 s; Decal.Transparency to 1 in 0.12 s Linear +0.16 s; reset: destroy at 0.28 s.

- **Firing:** switch-off first (U10.2); **0 ms** SwooshCard tween Orientation -> [0, 45, 0] over 160 ms Quad Out, InkTwinCard tween Orientation -> [0, 45, 0] over 160 ms Quad Out; **160 ms** SwooshCard tween Decal.Transparency -> 1 over 120 ms Linear, InkTwinCard tween Decal.Transparency -> 1 over 120 ms Linear; cleanup 380 ms.
- **Budget:** Common 1 layers, 0 burst + 0 live / cap 12 pass.
- **Scale:** reference 6.6 studs (the largest drawn layer: InkTwinCard at 6.6 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E11 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `SwooshCard` G13: G13: the kit's kit.ribbon_swoosh is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: a Part + Decal sho
  - `InkTwinCard` G13: G13: the kit's kit.ribbon_swoosh is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: a Part + Decal sho

## `mesh.shell_stack`: Mesh shells

Props chapter 2.29. Cards: `mesh.shell_stack/pro.json` (PASS), `mesh.shell_stack/candy.json` (PASS).

**Stack** 3–4 concentric Neon shells on one centre C:
- a lit puff (Red Explosion) has light outermost and ink innermost;
- contained energy (Blue) is the reverse: dark outermost, white innermost.

Each shell is 2–4% smaller than the one outside it [M].

**Placement.**

- **D** = 11 studs (2.2 H, Red Explosion); the range is 1.55–3.35 H [M].
- **Shell sizes:** 0.97 / 0.958 / 0.932 / 0.917 of D [M].
- **Neon** on 67% of mesh VFX. The meshes are authored neutral (74%), Transparency 0 on 92%, CastShadow off [M].
- **No ZOffset on Parts:** a particle drawn inside a shell needs Z > the shell radius (U5.5).
- **Colours shift under Neon:** #A3A2A5 renders white, #DA8541 yellow, #6A3909 red [M][S]. Calibrate every Neon swatch (Studio check S7.11).
- **Motion (tween)** [S][I]:
  - scale from 0.25 to 0.7 by 25% of life (Quint Out), then linear to 1.0;
  - life 0.35–0.6 s;
  - adjacent shells counter-rotate 30–60°;
  - light shells hold Transparency 0 until 0.83 of life, then scale ×0.9 and fade in ≤ 120 ms;
  - the ink shell ends 60–120 ms after them.

- **Reading the mesh table.** Each mesh layer is a block: class, mesh kind, size0 → size1, CFrame0 → CFrame1 relative to its anchor attachment, Transparency0 → 1, Material, Colour, the tweens (property, target, time, easing, delay) and the reset. Its `attributes` use the pack 28 names (EmitDelay, Duration, Size, Transparency, CFrame, Rotation, TimeBeforeReset; the library spells Rotation "Roation"), so one tween script can drive library-style and our meshes alike. The firing contract lists every tween by start time.

**Timeline.**

Stagger the shells by EmitDelay: core 0, body +20–40, outer +60 ms. The ink shell exits last.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 4 shells (outer, 2 mid, ink).
- **Candy `candy_poof`** (Mythic spectator moment only; it replaces reward_mythic's ring) [Choice]:
  - pearl / Mythic / berry / ink shells at 1.0 / 0.96 / 0.93 / 0.92;
  - one own "poof shell" mesh turned 0 / 90 / 180 / 270° so the lumps never line up;
  - D 11;
  - grow to 0.7 by 75 ms, to 1.0 by 300 ms; hold to 420 ms; exit Back In 120 ms, the ink 60 ms later.
  - Gates: no Neon layer between T 0.3 and 0.9 for > 200 ms, and ink ≥ 5% of the effect's pixels.

#### Card `templates/mesh.shell_stack/pro.json`: pro, 4 layers, PASS

- **Use:** cel-shaded explosion, fireball or energy orb made of nested Neon shells. Job reward, class reward, kind burst, focal `OuterShell`, viewers all, reduced motion hero_only.
- **Anchor:** part `Pivot`; C = the effect centre (impact point or orb centre). Camera `booth_wide`.
- **Host `Pivot`:** Part, size (1, 1, 1), Transparency 1, facing anchor; C = the effect centre (impact point or orb centre).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Anchor | Pivot | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

- **OuterShell** (MeshPart, outer shell) on `Anchor`: lumpy perforated shell, fill 0.3-0.45, 3-5 holes (own asset; a different lump layout per shell); size (2.688,2.678,2.77) to (10.75,10.71,11.079); Transparency 0 to 1; Neon #A3A2A5; tweens: Size to (7.525,7.497,7.755) in 0.125 s Quint Out +0.06 s; Size to (10.75,10.71,11.079) in 0.375 s Linear +0.185 s; Orientation to (0,45,0) in 0.5 s Linear +0.06 s; Size to (9.675,9.639,9.971) in 0.085 s Linear +0.475 s; Transparency to 1 in 0.085 s Linear +0.475 s; reset: destroy at 0.66 s.
- **MidShell1** (MeshPart, mid shell 1) on `Anchor`: lumpy perforated shell, fill 0.3-0.45, 3-5 holes (own asset; a different lump layout per shell); size (2.527,2.6,2.654) to (10.11,10.401,10.616); Transparency 0 to 1; Neon #DA8541; tweens: Size to (7.077,7.281,7.431) in 0.125 s Quint Out +0.04 s; Size to (10.11,10.401,10.616) in 0.375 s Linear +0.165 s; Orientation to (0,-45,0) in 0.5 s Linear +0.04 s; Size to (9.099,9.361,9.554) in 0.085 s Linear +0.455 s; Transparency to 1 in 0.085 s Linear +0.455 s; reset: destroy at 0.64 s.
- **MidShell2** (MeshPart, mid shell 2) on `Anchor`: lumpy perforated shell, fill 0.3-0.45, 3-5 holes (own asset; a different lump layout per shell); size (2.472,2.547,2.583) to (9.889,10.188,10.331); Transparency 0 to 1; Neon #6A3909; tweens: Size to (6.922,7.132,7.232) in 0.125 s Quint Out +0.02 s; Size to (9.889,10.188,10.331) in 0.375 s Linear +0.145 s; Orientation to (0,45,0) in 0.5 s Linear +0.02 s; Size to (8.9,9.169,9.298) in 0.085 s Linear +0.435 s; Transparency to 1 in 0.085 s Linear +0.435 s; reset: destroy at 0.62 s.
- **InkShell** (MeshPart, ink shell) on `Anchor`: lumpy perforated shell, fill 0.3-0.45, 3-5 holes (own asset; a different lump layout per shell); size (2.397,2.51,2.541) to (9.588,10.041,10.162); Transparency 0 to 1; Neon #111111; tweens: Size to (6.712,7.029,7.113) in 0.125 s Quint Out +0 s; Size to (9.588,10.041,10.162) in 0.375 s Linear +0.125 s; Orientation to (0,-45,0) in 0.5 s Linear +0 s; Size to (8.629,9.037,9.146) in 0.085 s Linear +0.505 s; Transparency to 1 in 0.085 s Linear +0.505 s; reset: destroy at 0.69 s.

- **Firing:** switch-off first (U10.2); **0 ms** InkShell tween Size -> 0.7 x size1 over 125 ms Quint Out, InkShell tween Orientation -> [0, -45, 0] over 500 ms Linear; **20 ms** MidShell2 tween Size -> 0.7 x size1 over 125 ms Quint Out, MidShell2 tween Orientation -> [0, 45, 0] over 500 ms Linear; **40 ms** MidShell1 tween Size -> 0.7 x size1 over 125 ms Quint Out, MidShell1 tween Orientation -> [0, -45, 0] over 500 ms Linear; **60 ms** OuterShell tween Size -> 0.7 x size1 over 125 ms Quint Out, OuterShell tween Orientation -> [0, 45, 0] over 500 ms Linear; **125 ms** InkShell tween Size -> size1 over 375 ms Linear; **145 ms** MidShell2 tween Size -> size1 over 375 ms Linear; **165 ms** MidShell1 tween Size -> size1 over 375 ms Linear; **185 ms** OuterShell tween Size -> size1 over 375 ms Linear; **435 ms** MidShell2 tween Size -> 0.9 x size1 over 85 ms Linear, MidShell2 tween Transparency -> 1 over 85 ms Linear; **455 ms** MidShell1 tween Size -> 0.9 x size1 over 85 ms Linear, MidShell1 tween Transparency -> 1 over 85 ms Linear; **475 ms** OuterShell tween Size -> 0.9 x size1 over 85 ms Linear, OuterShell tween Transparency -> 1 over 85 ms Linear; **505 ms** InkShell tween Size -> 0.9 x size1 over 85 ms Linear, InkShell tween Transparency -> 1 over 85 ms Linear; cleanup 690 ms.
- **Budget:** all 0 layers, 0 burst + 0 live.
- **Scale:** reference 11.079 studs (the largest drawn layer: OuterShell at 11.079 studs (2 x peak Size, beam width or mesh siz).
- **Fixes and waivers on the card:**
  - `OuterShell` G9: Size: '0.7 x size1' -> [7.525, 7.497, 7.7553]; Size: 'size1' -> [10.75, 10.71, 11.079]; Size: '0.9 x size1' -> [9.675, 9.639, 9.9711]
  - `MidShell1` G9: Size: '0.7 x size1' -> [7.077, 7.2807, 7.4312]; Size: 'size1' -> [10.11, 10.401, 10.616]; Size: '0.9 x size1' -> [9.099, 9.3609, 9.5544]
  - `MidShell2` G9: Size: '0.7 x size1' -> [6.9223, 7.1316, 7.2317]; Size: 'size1' -> [9.889, 10.188, 10.331]; Size: '0.9 x size1' -> [8.9001, 9.1692, 9.2979]
  - `InkShell` G9: Size: '0.7 x size1' -> [6.7116, 7.0287, 7.1134]; Size: 'size1' -> [9.588, 10.041, 10.162]; Size: '0.9 x size1' -> [8.6292, 9.0369, 9.1458]

#### Card `templates/mesh.shell_stack/candy.json`: candy, 4 layers, PASS

- **Use:** Mythic spectator moment only: replaces reward_mythic's Ring layer (keeps its Stars and Glints) [Choice: one hero per moment]. Job reward (cinematic), class cinematic, kind burst, focal `OuterShell`, viewers spectators, reduced motion hero_only, tiers Mythic.
- **Anchor:** world `altar` at (-16, 11.41, -8); world position (-16, 11.41, -8); Anchored = O + (0, 10.8, 0): the dice centre raised by half the 1.2-stud hop. Camera `CameraRoll`.
- **Host `Pivot`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 11.41, -8); Anchored = O + (0, 10.8, 0): the dice centre raised by half the 1.2-stud hop.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Anchor | Pivot | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | [Choice] identity |

- **OuterShell** (MeshPart, outer shell) on `Anchor`: our one 'poof shell' mesh, reused 4 times, each copy turned 0 deg about Y so the lumps never line up; size (2.75,2.75,2.75) to (11,11,11); Transparency 0 to 1; Neon #F6F3FF; tweens: Size to (7.7,7.7,7.7) in 0.075 s Quint Out +0.06 s; Size to (11,11,11) in 0.225 s Linear +0.135 s; Orientation to (0,40,0) in 0.42 s Linear +0.06 s; Size to (0,0,0) in 0.12 s Back In +0.42 s; Transparency to 1 in 0.12 s Linear +0.42 s; reset: destroy at 0.60 s.
- **MidShell** (MeshPart, mid shell) on `Anchor`: our one 'poof shell' mesh, reused 4 times, each copy turned 90 deg about Y so the lumps never line up; size (2.64,2.64,2.64) to (10.56,10.56,10.56); Transparency 0 to 1; Neon #FF7AB6; tweens: Size to (7.392,7.392,7.392) in 0.075 s Quint Out +0.04 s; Size to (10.56,10.56,10.56) in 0.225 s Linear +0.115 s; Orientation to (0,50,0) in 0.42 s Linear +0.04 s; Size to (0,0,0) in 0.12 s Back In +0.42 s; Transparency to 1 in 0.12 s Linear +0.42 s; reset: destroy at 0.60 s.
- **DeepShell** (MeshPart, deep shell) on `Anchor`: our one 'poof shell' mesh, reused 4 times, each copy turned 180 deg about Y so the lumps never line up; size (2.558,2.558,2.558) to (10.23,10.23,10.23); Transparency 0 to 1; Neon #9E1F5C; tweens: Size to (7.161,7.161,7.161) in 0.075 s Quint Out +0.02 s; Size to (10.23,10.23,10.23) in 0.225 s Linear +0.095 s; Orientation to (0,180,0) in 0.42 s Linear +0.02 s; Size to (0,0,0) in 0.12 s Back In +0.42 s; Transparency to 1 in 0.12 s Linear +0.42 s; reset: destroy at 0.60 s.
- **InkShell** (MeshPart, ink shell) on `Anchor`: our one 'poof shell' mesh, reused 4 times, each copy turned 270 deg about Y so the lumps never line up; size (2.53,2.53,2.53) to (10.12,10.12,10.12); Transparency 0 to 1; Neon #0B0820; tweens: Size to (7.084,7.084,7.084) in 0.075 s Quint Out +0 s; Size to (10.12,10.12,10.12) in 0.225 s Linear +0.075 s; Orientation to (0,270,0) in 0.42 s Linear +0 s; Size to (0,0,0) in 0.12 s Back In +0.48 s; Transparency to 1 in 0.12 s Linear +0.48 s; reset: destroy at 0.60 s.

- **Firing:** switch-off first (U10.2); **0 ms** InkShell tween Size -> 0.7 x size1 over 75 ms Quint Out, InkShell tween Orientation -> [0, 270, 0] over 420 ms Linear; **20 ms** DeepShell tween Size -> 0.7 x size1 over 75 ms Quint Out, DeepShell tween Orientation -> [0, 180, 0] over 420 ms Linear; **40 ms** MidShell tween Size -> 0.7 x size1 over 75 ms Quint Out, MidShell tween Orientation -> [0, 50, 0] over 420 ms Linear; **60 ms** OuterShell tween Size -> 0.7 x size1 over 75 ms Quint Out, OuterShell tween Orientation -> [0, 40, 0] over 420 ms Linear; **75 ms** InkShell tween Size -> size1 over 225 ms Linear; **95 ms** DeepShell tween Size -> size1 over 225 ms Linear; **115 ms** MidShell tween Size -> size1 over 225 ms Linear; **135 ms** OuterShell tween Size -> size1 over 225 ms Linear; **420 ms** OuterShell tween Size -> [0, 0, 0] over 120 ms Back In, OuterShell tween Transparency -> 1 over 120 ms Linear, MidShell tween Size -> [0, 0, 0] over 120 ms Back In, MidShell tween Transparency -> 1 over 120 ms Linear, DeepShell tween Size -> [0, 0, 0] over 120 ms Back In, DeepShell tween Transparency -> 1 over 120 ms Linear; **480 ms** InkShell tween Size -> [0, 0, 0] over 120 ms Back In, InkShell tween Transparency -> 1 over 120 ms Linear; cleanup 700 ms.
- **Budget:** Mythic 4 layers, 0 burst + 0 live / cap 250 pass.
- **Scale:** reference 11 studs (the largest drawn layer: OuterShell at 11.0 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E14 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `OuterShell` G9: Size: '0.7 x size1' -> [7.7, 7.7, 7.7]; Size: 'size1' -> [11.0, 11.0, 11.0]
  - `MidShell` G9: Size: '0.7 x size1' -> [7.392, 7.392, 7.392]; Size: 'size1' -> [10.56, 10.56, 10.56]
  - `DeepShell` G9: Size: '0.7 x size1' -> [7.161, 7.161, 7.161]; Size: 'size1' -> [10.23, 10.23, 10.23]
  - `InkShell` G9: Size: '0.7 x size1' -> [7.084, 7.084, 7.084]; Size: 'size1' -> [10.12, 10.12, 10.12]

## `mesh.ring_shockwave`: Mesh rings

Props chapter 2.30. Cards: `mesh.ring_shockwave/pro.json` (PASS), `mesh.ring_shockwave/candy.json` (PASS).

**Stack** A hero strand ring, an inner copy (0.926×, turned 45° in-plane, darker, +20 ms), and a particle contact ring under it.:


**Placement.**

- **The ring centre** sits on the contact plane P + 0.05 (HRP − 3 for R6); the 0.05 lift avoids ground z-fighting [M][I].
- **Size:** the ring family median is 1.76 H [1.2–2.0], flatness 0.10 [M].
- **Copies step 0.926 / 0.922 / 0.979 / 0.848,** with in-plane turns of 90 / 90 / 15 / −45 / −45° and light and dark alternating [M skill2].
- **Motion** [S][I]:
  - scale from 0.4 to 0.7 by 25% of life (Quint Out), then linear;
  - life 0.35–0.5 s;
  - in-plane spin 20–40°;
  - hold, then fade or flatten (Y × 0.1) in 50–100 ms.
- **Variants** [M]:
  - rising pair: two rings 0.95 H apart;
  - soft ring: a Plastic mesh with an alpha-ramp texture;
  - wall ring: the thin axis X or Z.

- **Reading the mesh table.** Each mesh layer is a block: class, mesh kind, size0 → size1, CFrame0 → CFrame1 relative to its anchor attachment, Transparency0 → 1, Material, Colour, the tweens (property, target, time, easing, delay) and the reset. Its `attributes` use the pack 28 names (EmitDelay, Duration, Size, Transparency, CFrame, Rotation, TimeBeforeReset; the library spells Rotation "Roation"), so one tween script can drive library-style and our meshes alike. The firing contract lists every tween by start time.

**Timeline.**

Hero at 0; inner copy at +20 ms; exit by 350–500 ms.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 2 meshes + 1 particle contact ring.
- **Candy `ribbon_ring`** (Legendary and Mythic spectator moments; it replaces the particle ring of reward_legendary / reward_mythic) [Choice]:
  - D 6.4 → 9.0 on the GlowRing (O + 4.87);
  - a tier copy at 0.93×, turned 45°;
  - an ink under-ring at 1.08×, 0.02 below;
  - tilted 20° toward the camera (U11);
  - life 450 / 550 ms.

#### Card `templates/mesh.ring_shockwave/pro.json`: pro, 3 layers, PASS

- **Use:** ground or wall shockwave ring made of flat strand-ring meshes. Job reward, class reward, kind burst, focal `HeroRing`, viewers all, reduced motion hero_only.
- **Anchor:** part `Pivot`; P = the contact plane under the subject (ground: HRP - 3 for R6); ring centre 0.05 above it [I]. Camera `booth_wide`.
- **Host `Pivot`:** Part, size (1, 1, 1), Transparency 1, facing anchor; P = the contact plane under the subject (ground: HRP - 3 for R6); ring centre 0.05 above it [I].

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Anchor | Pivot | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | [M] thin axis Y on 63% of rings: identity lies flat |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ContactRing | contact ring (particle) | Anchor | VPerp Top | EC 1 | 0.3..0.4 | v 0.01 sp 0,0 | 0.1>0.66@0.35>1 (grow fast start) | 1>0@0.1>0@0.8>1 (custom, nearest plateau) | #FFFFFF | 0.5 / 3 | 1 | -180..180 / 0 | kit.frosting_ring 4x4 OneShot |

- **HeroRing** (MeshPart, hero ring) on `Anchor`: strand ring: 2-5 tapered strokes in a band 20-23% of the radius (own asset); thin axis Y; size (3.52,0.352,3.52) to (8.8,0.88,8.8); Transparency 0 to 1; Neon #A3A2A5; tweens: Size to (6.16,0.616,6.16) in 0.113 s Quint Out +0 s; Size to (8.8,0.88,8.8) in 0.338 s Linear +0.113 s; Orientation to (0,30,0) in 0.45 s Linear +0 s; Size to (8.8,0.088,8.8) in 0.075 s Linear +0.373 s; Transparency to 1 in 0.075 s Linear +0.373 s; reset: destroy at 0.50 s.
- **InnerCopy** (MeshPart, inner copy) on `Anchor`: the same ring mesh; size (3.26,0.326,3.26) to (8.149,0.815,8.149); Transparency 0 to 1; Neon #6D6C6E; tweens: Size to (5.704,0.571,5.704) in 0.113 s Quint Out +0.02 s; Size to (8.149,0.815,8.149) in 0.338 s Linear +0.133 s; Orientation to (0,15,0) in 0.45 s Linear +0.02 s; Size to (8.149,0.082,8.149) in 0.075 s Linear +0.394 s; Transparency to 1 in 0.075 s Linear +0.394 s; reset: destroy at 0.52 s.

- **Firing:** switch-off first (U10.2); **0 ms** HeroRing tween Size -> 0.7 x size1 over 113 ms Quint Out, HeroRing tween Orientation -> [0, 30, 0] over 450 ms Linear, ContactRing Emit(1); **20 ms** InnerCopy tween Size -> 0.7 x size1 over 113 ms Quint Out, InnerCopy tween Orientation -> [0, 15, 0] over 450 ms Linear; **113 ms** HeroRing tween Size -> size1 over 338 ms Linear; **133 ms** InnerCopy tween Size -> size1 over 338 ms Linear; **373 ms** HeroRing tween Size -> size1 with Y x0.1 over 75 ms Linear, HeroRing tween Transparency -> 1 over 75 ms Linear; **394 ms** InnerCopy tween Size -> size1 with Y x0.1 over 75 ms Linear, InnerCopy tween Transparency -> 1 over 75 ms Linear; cleanup 571 ms.
- **Budget:** all 1 layers, 1 burst + 0 live.
- **Scale:** reference 8.8 studs (the largest drawn layer: HeroRing at 8.8 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E9 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `HeroRing` G9: Size: '0.7 x size1' -> [6.16, 0.616, 6.16]; Size: 'size1' -> [8.8, 0.88, 8.8]; Size: 'size1 with Y x0.1' -> [8.8, 0.088, 8.8]
  - `InnerCopy` G9: Size: '0.7 x size1' -> [5.7043, 0.5705, 5.7043]; Size: 'size1' -> [8.149, 0.815, 8.149]; Size: 'size1 with Y x0.1' -> [8.149, 0.0815, 8.149]
  - `ContactRing` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou

#### Card `templates/mesh.ring_shockwave/candy.json`: candy, 3 layers, PASS

- **Use:** Legendary and Mythic spectator moments only, replacing the particle Ring layer of reward_legendary / reward_mythic; never on Common-Epic (the cut shockwave_ring read as Epic on every roll) [Choice]. Job reward (cinematic), class cinematic, kind burst, focal `InkUnderRing`, viewers spectators, reduced motion hero_only, tiers Mythic.
- **Anchor:** world `altar.glowring_centre` at (-16, 5.48, -8). Camera `CameraRoll`.
- **Host `Pivot`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 5.48, -8); Anchored = the GlowRing centre O + (0, 4.87, 0).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Anchor | Pivot | (0, 0, 0) | (0.951, 0, -0.309) / (0.106, 0.94, 0.325) | [Choice] 20 deg tilt (U11.2) |

- **HeroRing** (MeshPart, hero ring) on `Anchor`: our ribbon ring: 2-3 fat tapered ribbons with round caps (stroke 4-8% of the diameter); size (6.4,0.64,6.4) to (9,0.9,9); Transparency 0 to 1; Neon #F6F3FF; tweens: Size to (6.3,0.63,6.3) in 0.113 s Quint Out +0 s; Size to (9,0.9,9) in 0.338 s Linear +0.113 s; Orientation to (0,30,0) in 0.45 s Linear +0 s; Size to (9,0.09,9) in 0.1 s Linear +0.35 s; Transparency to 1 in 0.1 s Linear +0.35 s; reset: destroy at 0.45 s (Legendary); Mythic stretches every time by 550/450.
- **TierCopy** (MeshPart, tier copy) on `Anchor`: the same ribbon ring; size (5.952,0.595,5.952) to (8.37,0.837,8.37); Transparency 0 to 1; Neon #FF9F1C; tweens: Size to (5.86,0.586,5.86) in 0.113 s Quint Out +0.02 s; Size to (8.37,0.837,8.37) in 0.338 s Linear +0.133 s; Orientation to (0,15,0) in 0.45 s Linear +0.02 s; Transparency to 1 in 0.1 s Linear +0.37 s; reset: destroy at 0.47 s.
- **InkUnderRing** (MeshPart, ink under-ring) on `Anchor`: the same ribbon ring; size (6.912,0.691,6.912) to (9.72,0.972,9.72); Transparency 0 to 1; Neon #0B0820; tweens: Size to (6.8,0.68,6.8) in 0.113 s Quint Out +0 s; Size to (9.72,0.972,9.72) in 0.338 s Linear +0.113 s; Orientation to (0,30,0) in 0.45 s Linear +0 s; Transparency to 1 in 0.1 s Linear +0.41 s; reset: destroy at 0.51 s.

- **Firing:** switch-off first (U10.2); **0 ms** HeroRing tween Size -> [6.3, 0.63, 6.3] over 113 ms Quint Out, HeroRing tween Orientation -> [0, 30, 0] over 450 ms Linear, InkUnderRing tween Size -> [6.8, 0.68, 6.8] over 113 ms Quint Out, InkUnderRing tween Orientation -> [0, 30, 0] over 450 ms Linear; **20 ms** TierCopy tween Size -> [5.86, 0.586, 5.86] over 113 ms Quint Out, TierCopy tween Orientation -> [0, 15, 0] over 450 ms Linear; **113 ms** HeroRing tween Size -> size1 over 338 ms Linear, InkUnderRing tween Size -> size1 over 338 ms Linear; **133 ms** TierCopy tween Size -> size1 over 338 ms Linear; **350 ms** HeroRing tween Size -> size1 with Y x0.1 over 100 ms Linear, HeroRing tween Transparency -> 1 over 100 ms Linear; **370 ms** TierCopy tween Transparency -> 1 over 100 ms Linear; **410 ms** InkUnderRing tween Transparency -> 1 over 100 ms Linear; cleanup 610 ms.
- **Budget:** Mythic 3 layers, 0 burst + 0 live / cap 250 pass.
- **Scale:** reference 9.72 studs (the largest drawn layer: InkUnderRing at 9.72 studs (2 x peak Size, beam width or mesh siz).
- **Unknowns:** E14 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `HeroRing` G9: Size: 'size1' -> [9.0, 0.9, 9.0]; Size: 'size1 with Y x0.1' -> [9.0, 0.09, 9.0]
  - `TierCopy` G9: Size: 'size1' -> [8.37, 0.837, 8.37]
  - `InkUnderRing` G9: Size: 'size1' -> [9.72, 0.972, 9.72]

## `mesh.swirl_pillar`: Mesh swirl and pillar

Props chapter 2.31. Cards: `mesh.swirl_pillar/pro.json` (PASS), `mesh.swirl_pillar/candy.json` (WAIVED).

**Stack** - a strand cone over a solid core cone (0.936× the strands);
- a particle contact ring at the tip;
- specks.

**Placement.**

- **The cone tip** sits on the ground point G under the subject. The contact ring is at host centre + (0, −3.25, 0) [M].
- **Core colour:** darker and more saturated than the strands (#0000FF inside #04AFEC) [M].
- **Library particles are amateur-grade** [M]:
  - the specks use the Roblox default sparkle texture at Rate 100;
  - the contact ring runs at Rate 75.

  The pro fixes: EmitCount 1–2 per beat or Rate ≤ 15, own sparkle texture, LI 0, and specks at Z > the cone radius (3.8) so they draw over the opaque cone [I].
- **Motion:**
  - spin the strands 180–360°/s, with the core counter-rotating at ≤ 1/3 of that;
  - ease in over 150 ms, out over 200 ms [I][S].
- **Pillar variant** (skill8) [M]:
  - 3 pillars on a circle of radius 4.3–5.2 (0.9–1.0 H), 120° apart;
  - each has a Neon cylinder core, two sleeves at 1.28× / 1.2× and a base crown at 2.4×.

- **Reading the mesh table.** Each mesh layer is a block: class, mesh kind, size0 → size1, CFrame0 → CFrame1 relative to its anchor attachment, Transparency0 → 1, Material, Colour, the tweens (property, target, time, easing, delay) and the reset. Its `attributes` use the pack 28 names (EmitDelay, Duration, Size, Transparency, CFrame, Rotation, TimeBeforeReset; the library spells Rotation "Roation"), so one tween script can drive library-style and our meshes alike. The firing contract lists every tween by start time.

**Timeline.**

Static loop plus spin; or a rise and fall for a moment. In the candy contract the times are relative to the reveal R, so the rise starts at −800 ms.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 2 meshes + 2 particle layers (with the fixes).
- **Candy `ribbon_tornado`** (Mythic build-up, the alternative to candy_poof, never both) [Choice]:
  - ribbons 6.4 wide at the GlowRing, 11 wide at the top, 9.6 tall, around the resting dice;
  - ribbons spin 180°/s, the core −60°/s;
  - rises (Y 0.2 → 1 in 200 ms, Back Out) at R − 800 ms, gone at R.
  - ContactRing: Lifetime 0.4, Size 1.6 → 2.8 @0.25 → 3.2 (written in v2).

#### Card `templates/mesh.swirl_pillar/pro.json`: pro, 4 layers, PASS

- **Use:** tornado cone or energy pillar: a solid core inside a striped or strand sleeve, a crown at the base and a contact ring at the tip. Job reward, class reward, kind loop, focal `ContactRing`, viewers all, reduced motion hero_only.
- **Anchor:** part `Pivot`; G = the ground point under the subject; the cone tip sits on G. Camera `booth_wide`.
- **Host `Pivot`:** Part, size (1, 1, 1), Transparency 1, facing anchor; G = the ground point under the subject; the cone tip sits on G.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Anchor | Pivot | (0, 3.25, 0) | (1, 0, 0) / (0, 1, 0) | [M] upright cone |
| ContactAtt | Pivot | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| SparksAtt | Pivot | (0, 3.25, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ContactRing | contact ring (particle) | ContactAtt | VPerp Top | loop Rate 75 | 1 | v 0.5 sp -15,15 | 2 const (constant) | 0.5 const (constant) | #0000FF | 1 / 1 | 1 | -180..180 / 1000 | kit.frosting_ring 4x4 OneShot |
| Specks | specks (particle) | SparksAtt | FC Top | loop Rate 100 | 0.25 | v 20 sp -360,360 | 1>0 (linear shrink) | 0 const (constant) | #0055FF | 1 / 1 | 0 | 0 / 0 | kit.sugar_streak |

- **StrandCone** (MeshPart, strand cone) on `Anchor`: open strand cone (own asset), tip down; size (7.61,6.327,7.473) to (7.61,6.327,7.473); Transparency 0 to 0; Neon #04AFEC; tweens: Orientation to (0,270,0) in 1 s Linear +0 s; reset: loop while active; on stop spin down over 0.2 s and destroy.
- **SolidCoreCone** (MeshPart, solid core cone) on `Anchor`: solid cone (own asset), tip down; size (7.124,6.455,6.953) to (7.124,6.455,6.953); Transparency 0 to 0; Neon #0000FF; tweens: Orientation to (0,-90,0) in 1 s Linear +0 s; reset: as StrandCone.

- **Firing:** switch-off first (U10.2); **0 ms** StrandCone tween Orientation -> +270 deg/s about Y (loop) over 1000 ms Linear, SolidCoreCone tween Orientation -> -90 deg/s about Y (loop) over 1000 ms Linear, ContactRing Enabled = true (loop, Rate 75), Specks Enabled = true (loop, Rate 100); cleanup 1100 ms; loop {"layers": ["ContactRing", "Specks"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 1100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 2 layers, 0 burst + 100 live.
- **Scale:** reference 7.61 studs (the largest drawn layer: StrandCone at 7.61 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E9, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `StrandCone` G9: Orientation: '+270 deg/s about Y' -> [0.0, 270.0, 0.0] over 1.0 s (loop)
  - `SolidCoreCone` G9: Orientation: '-90 deg/s about Y' -> [0.0, -90.0, 0.0] over 1.0 s (loop)
  - `ContactRing` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou

#### Card `templates/mesh.swirl_pillar/candy.json`: candy, 3 layers, WAIVED (waivers U11)

- **Use:** Mythic spectator build-up, the alternative to candy_poof (never both): it runs during the last 800 ms of the Mythic reel and is gone at R, before the dice hop [Choice]. Job reward (cinematic), class cinematic, kind burst, focal `RibbonCone`, viewers spectators, reduced motion hero_only, tiers Mythic.
- **Anchor:** world `altar.glowring_centre` at (-16, 5.48, -8). Camera `CameraRoll`.
- **Host `Pivot`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 5.48, -8); Anchored = the GlowRing centre; narrow end here, wide end at O + (0, 14.5, 0).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Anchor | Pivot | (0, 4.8, 0) | (1, 0, 0) / (0, 1, 0) | [Choice] upright |
| ContactAtt | Pivot | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ContactRing | contact ring (particle) | ContactAtt | VPerp Top | EC 1 | 0.4 | v 0.01 sp 0,0 | 1.6>2.8@0.25>3.2 (gentle swell) | 0>0@0.8>1 (custom, nearest hold then cut) | #FFFFFF | 0 / 1 | 1 | 0 / 0 | kit.frosting_ring 4x4 OneShot |

- **RibbonCone** (MeshPart, ribbon cone) on `Anchor`: our truncated ribbon swirl: 6.4 wide at the bottom (the GlowRing), 11 at the top, 9.6 tall; 2-4 fat ribbons; size (11,1.92,11) to (11,9.6,11); Transparency 0 to 0; Neon #F6F3FF; tweens: Size to (11,9.6,11) in 0.2 s Back Out +-0.8 s; Orientation to (0,144,0) in 0.8 s Linear +-0.8 s; Size to (0,0,0) in 0.15 s Back In +-0.15 s; reset: destroy at R.
- **CoreCone** (MeshPart, core cone) on `Anchor`: our solid inner cone (0.93 x the ribbons); size (10.23,1.92,10.23) to (10.23,9.6,10.23); Transparency 0 to 0; Neon #33297A; tweens: Size to (10.23,9.6,10.23) in 0.2 s Back Out +-0.8 s; Orientation to (0,-48,0) in 0.8 s Linear +-0.8 s; Size to (0,0,0) in 0.15 s Back In +-0.15 s; reset: destroy at R.

- **Firing:** switch-off first (U10.2); **-800 ms** RibbonCone tween Size -> size1 over 200 ms Back Out, RibbonCone tween Orientation -> +180 deg/s about Y over 800 ms Linear, CoreCone tween Size -> size1 over 200 ms Back Out, CoreCone tween Orientation -> -60 deg/s about Y over 800 ms Linear; **-150 ms** RibbonCone tween Size -> [0, 0, 0] over 150 ms Back In, CoreCone tween Size -> [0, 0, 0] over 150 ms Back In; **0 ms** ContactRing Emit(1); cleanup 500 ms.
- **Budget:** Mythic 3 layers, 1 burst + 0 live / cap 250 pass.
- **Scale:** reference 11 studs (the largest drawn layer: RibbonCone at 11 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E9, E14 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `RibbonCone` G9: Size: 'size1' -> [11, 9.6, 11]; Orientation: '+180 deg/s about Y' -> [0.0, 144.0, 0.0] over 0.8 s
  - `CoreCone` G9: Size: 'size1' -> [10.23, 9.6, 10.23]; Orientation: '-60 deg/s about Y' -> [0.0, -48.0, 0.0] over 0.8 s
  - `ContactRing` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `ContactRing` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `ContactRing` waiver U2.3-birth: U2.3 exception (flash and ink cards that must hit on frame 1): the contact ring marks the frame the pillar lands [Choice]
  - variant waiver U11: the contact ring circles the pillar's foot, seen 4.8 deg from CameraRoll (< 25): a band at the base by design; the pillar's mesh carries the

## `mesh.crown_burst`: Mesh crown

Props chapter 2.32. Cards: `mesh.crown_burst/pro.json` (PASS), `mesh.crown_burst/candy.json` (PASS).

**Stack** A spike crown rising from a contact point, an optional flat spike wave, and an echo crown for loops.:


**Placement.**

- **The crown foot** sits on the contact point, or at the foot of a pillar. Orb crowns sit inside the orb's vertical band [M].
- **Shape:** Size 10 × 4.6 × 10 (2 H wide), height 0.46 of the width. It is irregular: spike heights vary by ≥ 25% (min ÷ max ≤ 0.75), with ≥ 2 lean angles [M].
- **Echo crown** (loops) [M]:
  - 1.88× the inner crown, height 0.15 of its width;
  - Transparency 0.75;
  - spins at 1/3 of the inner crown's rate, turned about 110°.
- **Motion** [S]:
  - pop: scale 0 → 1.12 → 1, Back Out 120 ms;
  - hold 150–250 ms;
  - exit: flatten Y → 0.1 and widen XZ ×1.08 while fading, over 110–200 ms.

- **Reading the mesh table.** Each mesh layer is a block: class, mesh kind, size0 → size1, CFrame0 → CFrame1 relative to its anchor attachment, Transparency0 → 1, Material, Colour, the tweens (property, target, time, easing, delay) and the reset. Its `attributes` use the pack 28 names (EmitDelay, Duration, Size, Transparency, CFrame, Rotation, TimeBeforeReset; the library spells Rotation "Roation"), so one tween script can drive library-style and our meshes alike. The firing contract lists every tween by start time.

**Timeline.**

Pop 0–120 ms, hold to about 370 ms, exit by about 570 ms.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 1 crown (+ an optional wave and echo).
- **Candy `gumdrop_crown`** (Legendary spectator hero; it replaces reward_legendary's ring and keeps the stars) [Choice]:
  - 8 SmoothPlastic sphere-mesh drops, GumdropDrop1..8, each on its own rim attachment Drop1..8 at radius 3.6, 45° apart (feet at world y 5.40), heights 1.6 / 2.2 / 1.9 repeating;
  - leaning 15–25° outward;
  - popping 15 ms apart (Back Out 120 ms to 1.12);
  - an ink Highlight outline (the Highlight limit is 31; Studio check S7.8).

#### Card `templates/mesh.crown_burst/pro.json`: pro, 3 layers, PASS

- **Use:** spike crown or flat spike wave rising from a contact point, or petal crowns orbiting an orb. Job reward, class reward, kind burst, focal `EchoCrown`, viewers all, reduced motion hero_only.
- **Anchor:** part `Pivot`; the crown foot on the contact point (ground) or at a pillar foot. Camera `booth_wide`.
- **Host `Pivot`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the crown foot on the contact point (ground) or at a pillar foot.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Anchor | Pivot | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | [M] crowns stand upright (bbox Y = height) |

- **SpikeCrown** (MeshPart, spike crown) on `Anchor`: irregular crown: spike heights min/max <= 0.75, >= 2 lean angles (own asset); size (0,0,0) to (10,4.6,10); Transparency 0 to 1; Neon #FFFFFF; tweens: Size to (11.2,5.152,11.2) in 0.08 s Back Out +0 s; Size to (10,4.6,10) in 0.04 s Linear +0.08 s; Size to (10.8,0.46,10.8) in 0.15 s Linear +0.32 s; Transparency to 1 in 0.15 s Linear +0.32 s; reset: destroy at 0.47 s.
- **FlatSpikeWave** (MeshPart, flat spike wave (optional)) on `Anchor`: flat spike wave (5-17 points, own asset), optional; size (0,0,0) to (15.746,5.23,15.478); Transparency 0 to 1; Neon #FF0000; tweens: Size to (17.636,5.858,17.335) in 0.08 s Back Out +0.02 s; Size to (15.746,5.23,15.478) in 0.04 s Linear +0.1 s; Size to (17.006,0.523,16.716) in 0.15 s Linear +0.34 s; Transparency to 1 in 0.15 s Linear +0.34 s; reset: destroy at 0.49 s.
- **EchoCrown** (MeshPart, echo crown (loops)) on `Anchor`: the crown mesh flattened (height 0.15 of the width), 1.88 x the inner crown; size (18.8,2.82,18.8) to (18.8,2.82,18.8); Transparency 0.75 to 0.75; Neon #04AFEC; tweens: Orientation to (0,196,0) in 1 s Linear +0 s; reset: loop version only.

- **Firing:** switch-off first (U10.2); **0 ms** SpikeCrown tween Size -> 1.12 x size1 over 80 ms Back Out, EchoCrown tween Orientation -> +86 deg/s about Y (1/3 of the inner crown) over 1000 ms Linear; **20 ms** FlatSpikeWave tween Size -> 1.12 x size1 over 80 ms Back Out; **80 ms** SpikeCrown tween Size -> size1 over 40 ms Linear; **100 ms** FlatSpikeWave tween Size -> size1 over 40 ms Linear; **320 ms** SpikeCrown tween Size -> size1 with Y x0.1 and XZ x1.08 over 150 ms Linear, SpikeCrown tween Transparency -> 1 over 150 ms Linear; **340 ms** FlatSpikeWave tween Size -> size1 with Y x0.1 and XZ x1.08 over 150 ms Linear, FlatSpikeWave tween Transparency -> 1 over 150 ms Linear; cleanup 1100 ms.
- **Budget:** all 0 layers, 0 burst + 0 live.
- **Scale:** reference 18.8 studs (the largest drawn layer: EchoCrown at 18.8 studs (2 x peak Size, beam width or mesh size)).
- **Fixes and waivers on the card:**
  - `SpikeCrown` G9: Size: '1.12 x size1' -> [11.2, 5.152, 11.2]; Size: 'size1' -> [10, 4.6, 10]; Size: 'size1 with Y x0.1 and XZ x1.08' -> [10.8, 0.46, 10.8]
  - `FlatSpikeWave` G9: Size: '1.12 x size1' -> [17.6355, 5.8576, 17.3354]; Size: 'size1' -> [15.746, 5.23, 15.478]; Size: 'size1 with Y x0.1 and XZ x1.08' -> [17.0
  - `EchoCrown` G9: Orientation: '+86 deg/s about Y' -> [0.0, 196.0, 0.0] over 1.0 s

#### Card `templates/mesh.crown_burst/candy.json`: candy, 9 layers, PASS

- **Use:** Legendary spectator hero, replacing reward_legendary's Ring layer (keeps Stars) [Choice]. Job reward (cinematic), class cinematic, kind burst, focal `GumdropDrop2`, viewers spectators, reduced motion hero_only, tiers Legendary.
- **Anchor:** world `altar.cap_top` at (-16, 5.4, -8). Camera `CameraRoll`.
- **Host `Pivot`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 5.4, -8); Anchored = the cap top O + (0, 4.79, 0).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Anchor | Pivot | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| Drop1 | Pivot | (3.6, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| Drop2 | Pivot | (2.546, 0, 2.546) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| Drop3 | Pivot | (0, 0, 3.6) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| Drop4 | Pivot | (-2.546, 0, 2.546) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| Drop5 | Pivot | (-3.6, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| Drop6 | Pivot | (-2.546, 0, -2.546) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| Drop7 | Pivot | (0, 0, -3.6) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| Drop8 | Pivot | (2.546, 0, -2.546) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

- **GumdropDrop1** (Part + SpecialMesh, gumdrop drop x8) on `Drop1`: Part with SpecialMesh MeshType Sphere, Scale (1, 1, 1): an ellipsoid gumdrop; size (0,0,0) to (0.7,1.6,0.7); Transparency 0 to 1; SmoothPlastic #FF9F1C; tweens: Size to (0.784,1.792,0.784) in 0.12 s Back Out +0 s; Size to (0.7,1.6,0.7) in 0.08 s Linear +0.12 s; Size to (0.7,0.16,0.7) in 0.11 s Linear +0.35 s; Transparency to 1 in 0.11 s Linear +0.35 s; reset: destroy at 0.60 s.
- **GumdropDrop2** (Part + SpecialMesh, gumdrop drop x8) on `Drop2`: Part with SpecialMesh MeshType Sphere, Scale (1, 1, 1): an ellipsoid gumdrop; size (0,0,0) to (0.7,2.2,0.7); Transparency 0 to 1; SmoothPlastic #F6F3FF; tweens: Size to (0.784,2.464,0.784) in 0.12 s Back Out +0.015 s; Size to (0.7,2.2,0.7) in 0.08 s Linear +0.135 s; Size to (0.7,0.22,0.7) in 0.11 s Linear +0.365 s; Transparency to 1 in 0.11 s Linear +0.365 s; reset: destroy at 0.60 s.
- **GumdropDrop3** (Part + SpecialMesh, gumdrop drop x8) on `Drop3`: Part with SpecialMesh MeshType Sphere, Scale (1, 1, 1): an ellipsoid gumdrop; size (0,0,0) to (0.7,1.9,0.7); Transparency 0 to 1; SmoothPlastic #FF9F1C; tweens: Size to (0.784,2.128,0.784) in 0.12 s Back Out +0.03 s; Size to (0.7,1.9,0.7) in 0.08 s Linear +0.15 s; Size to (0.7,0.19,0.7) in 0.11 s Linear +0.38 s; Transparency to 1 in 0.11 s Linear +0.38 s; reset: destroy at 0.60 s.
- **GumdropDrop4** (Part + SpecialMesh, gumdrop drop x8) on `Drop4`: Part with SpecialMesh MeshType Sphere, Scale (1, 1, 1): an ellipsoid gumdrop; size (0,0,0) to (0.7,1.6,0.7); Transparency 0 to 1; SmoothPlastic #F6F3FF; tweens: Size to (0.784,1.792,0.784) in 0.12 s Back Out +0.045 s; Size to (0.7,1.6,0.7) in 0.08 s Linear +0.165 s; Size to (0.7,0.16,0.7) in 0.11 s Linear +0.395 s; Transparency to 1 in 0.11 s Linear +0.395 s; reset: destroy at 0.60 s.
- **GumdropDrop5** (Part + SpecialMesh, gumdrop drop x8) on `Drop5`: Part with SpecialMesh MeshType Sphere, Scale (1, 1, 1): an ellipsoid gumdrop; size (0,0,0) to (0.7,2.2,0.7); Transparency 0 to 1; SmoothPlastic #FF9F1C; tweens: Size to (0.784,2.464,0.784) in 0.12 s Back Out +0.06 s; Size to (0.7,2.2,0.7) in 0.08 s Linear +0.18 s; Size to (0.7,0.22,0.7) in 0.11 s Linear +0.41 s; Transparency to 1 in 0.11 s Linear +0.41 s; reset: destroy at 0.60 s.
- **GumdropDrop6** (Part + SpecialMesh, gumdrop drop x8) on `Drop6`: Part with SpecialMesh MeshType Sphere, Scale (1, 1, 1): an ellipsoid gumdrop; size (0,0,0) to (0.7,1.9,0.7); Transparency 0 to 1; SmoothPlastic #F6F3FF; tweens: Size to (0.784,2.128,0.784) in 0.12 s Back Out +0.075 s; Size to (0.7,1.9,0.7) in 0.08 s Linear +0.195 s; Size to (0.7,0.19,0.7) in 0.11 s Linear +0.425 s; Transparency to 1 in 0.11 s Linear +0.425 s; reset: destroy at 0.60 s.
- **GumdropDrop7** (Part + SpecialMesh, gumdrop drop x8) on `Drop7`: Part with SpecialMesh MeshType Sphere, Scale (1, 1, 1): an ellipsoid gumdrop; size (0,0,0) to (0.7,1.6,0.7); Transparency 0 to 1; SmoothPlastic #FF9F1C; tweens: Size to (0.784,1.792,0.784) in 0.12 s Back Out +0.09 s; Size to (0.7,1.6,0.7) in 0.08 s Linear +0.21 s; Size to (0.7,0.16,0.7) in 0.11 s Linear +0.44 s; Transparency to 1 in 0.11 s Linear +0.44 s; reset: destroy at 0.60 s.
- **GumdropDrop8** (Part + SpecialMesh, gumdrop drop x8) on `Drop8`: Part with SpecialMesh MeshType Sphere, Scale (1, 1, 1): an ellipsoid gumdrop; size (0,0,0) to (0.7,2.2,0.7); Transparency 0 to 1; SmoothPlastic #F6F3FF; tweens: Size to (0.784,2.464,0.784) in 0.12 s Back Out +0.105 s; Size to (0.7,2.2,0.7) in 0.08 s Linear +0.225 s; Size to (0.7,0.22,0.7) in 0.11 s Linear +0.455 s; Transparency to 1 in 0.11 s Linear +0.455 s; reset: destroy at 0.60 s.
- **InkOutline** (Highlight, ink outline) on `Anchor`: a Highlight on the crown model; size None to None; Transparency  to ;  ; tweens: OutlineTransparency to 1 in 0.11 s Linear +0.35 s; reset: destroy with the crown at 0.60 s.

- **Firing:** switch-off first (U10.2); **0 ms** GumdropDrop1 tween Size -> 1.12 x size1 over 120 ms Back Out; **15 ms** GumdropDrop2 tween Size -> 1.12 x size1 over 120 ms Back Out; **30 ms** GumdropDrop3 tween Size -> 1.12 x size1 over 120 ms Back Out; **45 ms** GumdropDrop4 tween Size -> 1.12 x size1 over 120 ms Back Out; **60 ms** GumdropDrop5 tween Size -> 1.12 x size1 over 120 ms Back Out; **75 ms** GumdropDrop6 tween Size -> 1.12 x size1 over 120 ms Back Out; **90 ms** GumdropDrop7 tween Size -> 1.12 x size1 over 120 ms Back Out; **105 ms** GumdropDrop8 tween Size -> 1.12 x size1 over 120 ms Back Out; **120 ms** GumdropDrop1 tween Size -> size1 over 80 ms Linear; **135 ms** GumdropDrop2 tween Size -> size1 over 80 ms Linear; **150 ms** GumdropDrop3 tween Size -> size1 over 80 ms Linear; **165 ms** GumdropDrop4 tween Size -> size1 over 80 ms Linear; **180 ms** GumdropDrop5 tween Size -> size1 over 80 ms Linear; **195 ms** GumdropDrop6 tween Size -> size1 over 80 ms Linear; **210 ms** GumdropDrop7 tween Size -> size1 over 80 ms Linear; **225 ms** GumdropDrop8 tween Size -> size1 over 80 ms Linear; **350 ms** GumdropDrop1 tween Size -> size1 with Y x0.1 over 110 ms Linear, GumdropDrop1 tween Transparency -> 1 over 110 ms Linear, InkOutline tween OutlineTransparency -> 1 over 110 ms Linear; **365 ms** GumdropDrop2 tween Size -> size1 with Y x0.1 over 110 ms Linear, GumdropDrop2 tween Transparency -> 1 over 110 ms Linear; **380 ms** GumdropDrop3 tween Size -> size1 with Y x0.1 over 110 ms Linear, GumdropDrop3 tween Transparency -> 1 over 110 ms Linear; **395 ms** GumdropDrop4 tween Size -> size1 with Y x0.1 over 110 ms Linear, GumdropDrop4 tween Transparency -> 1 over 110 ms Linear; **410 ms** GumdropDrop5 tween Size -> size1 with Y x0.1 over 110 ms Linear, GumdropDrop5 tween Transparency -> 1 over 110 ms Linear; **425 ms** GumdropDrop6 tween Size -> size1 with Y x0.1 over 110 ms Linear, GumdropDrop6 tween Transparency -> 1 over 110 ms Linear; **440 ms** GumdropDrop7 tween Size -> size1 with Y x0.1 over 110 ms Linear, GumdropDrop7 tween Transparency -> 1 over 110 ms Linear; **455 ms** GumdropDrop8 tween Size -> size1 with Y x0.1 over 110 ms Linear, GumdropDrop8 tween Transparency -> 1 over 110 ms Linear; cleanup 666 ms.
- **Budget:** Legendary 8 layers, 0 burst + 0 live / cap 150 pass.
- **Scale:** reference 2.2 studs (the largest drawn layer: GumdropDrop2 at 2.2 studs (2 x peak Size, beam width or mesh size).
- **Unknowns:** E15 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `GumdropDrop1` G9: Size: '1.12 x size1' -> [0.784, 1.792, 0.784]; Size: 'size1' -> [0.7, 1.6, 0.7]; Size: 'size1 with Y x0.1' -> [0.7, 0.16, 0.7]
  - `GumdropDrop2` G9: Size: '1.12 x size1' -> [0.784, 2.464, 0.784]; Size: 'size1' -> [0.7, 2.2, 0.7]; Size: 'size1 with Y x0.1' -> [0.7, 0.22, 0.7]
  - `GumdropDrop3` G9: Size: '1.12 x size1' -> [0.784, 2.128, 0.784]; Size: 'size1' -> [0.7, 1.9, 0.7]; Size: 'size1 with Y x0.1' -> [0.7, 0.19, 0.7]
  - `GumdropDrop4` G9: Size: '1.12 x size1' -> [0.784, 1.792, 0.784]; Size: 'size1' -> [0.7, 1.6, 0.7]; Size: 'size1 with Y x0.1' -> [0.7, 0.16, 0.7]
  - `GumdropDrop5` G9: Size: '1.12 x size1' -> [0.784, 2.464, 0.784]; Size: 'size1' -> [0.7, 2.2, 0.7]; Size: 'size1 with Y x0.1' -> [0.7, 0.22, 0.7]
  - `GumdropDrop6` G9: Size: '1.12 x size1' -> [0.784, 2.128, 0.784]; Size: 'size1' -> [0.7, 1.9, 0.7]; Size: 'size1 with Y x0.1' -> [0.7, 0.19, 0.7]
  - `GumdropDrop7` G9: Size: '1.12 x size1' -> [0.784, 1.792, 0.784]; Size: 'size1' -> [0.7, 1.6, 0.7]; Size: 'size1 with Y x0.1' -> [0.7, 0.16, 0.7]
  - `GumdropDrop8` G9: Size: '1.12 x size1' -> [0.784, 2.464, 0.784]; Size: 'size1' -> [0.7, 2.2, 0.7]; Size: 'size1 with Y x0.1' -> [0.7, 0.22, 0.7]
