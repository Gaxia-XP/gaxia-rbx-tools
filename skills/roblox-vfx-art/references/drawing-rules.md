# Drawing rules for every texture

What a pro VFX texture is made of, in numbers we can measure. Style-neutral: the Candy Night numbers
live in `candy.md`. The numbers come from the PLAYBOOK's study of the reference library; the gate ids in
brackets say which tool checks each rule (`gates.md`). [I] and [Choice] numbers are provisional.

## Contents
1. Units: how big a texture is on screen
2. Canvas, layout and frame budget
3. Value roles
4. The dark edge
5. Sheets are timelines
6. Line quality
7. Orientation
8. Silhouette language and restraint
9. Pipelines A and B
10. Lessons from our rejected first pack
11. Texture anti-patterns

## 1. Units: how big a texture is on screen

- A particle is drawn about **2 x Size** studs wide [S, 7 units; Studio check S7.2].
- At the gameplay camera (22.5 studs, 1280 x 706): **22.4 px per stud**; phone_small: **11.4** [E]. So
  a sprite is 44.8 x Size px at gameplay and 22.8 x Size on a small phone.
- Judge every edge, line and dot at those drawn px, never on the 256 px proof. A 2 % rim on a Size 0.8
  star is 0.7 px in the game (anti-pattern 28).
- Anything whose **shape** must read has Size >= 0.7. Below that it is a twinkle dot or a bit: only its
  blink or its colour matters.

## 2. Canvas, layout and frame budget

| Texture | Canvas | Cell |
|---|---|---|
| Single sprite (glint, dot, bit, streak) | 256 | - |
| Hero shape, halo | 512 | - |
| Ray sheet used large | 1024 | - |
| 2x2 sheet | 512 or 1024 | 256 or 512 |
| 4x4 sheet | 1024 | 256 |
| 8x8 sheet | 1024 | 128 |

- Uploads are capped at 1024 [E]. Square powers of two only (T1); strips may be 2:1.
- **Layout by Lifetime** (PX.T6.fps): 2x2 for 0.1-0.25 s, 4x4 for 0.27-1.0 s, 8x8 only for soft or slow
  sheets of 1.1-4 s. Effective fps = frames / (Lifetime / TimeScale) must sit in **16-60** at
  Lifetime.Min and at Lifetime.Max (60 cap [Choice]). `python $S/protex/cli.py layout MIN MAX` prints it.
- **The card's layout wins** (compose G13): a texture is drawn at the layout its card layer plays. When
  the generator cannot draw that layout, stop and report the gap; never ship a mismatched sheet.
- Visible time = Lifetime x used frames / frames. A ring that uses 7 of 16 frames shows for 44 % of its
  Lifetime: plan from the used frames (anti-pattern 17).
- FlipbookFramerate 0 + FlipbookStartRandom on a Loop sheet is a **variant set**: one static pose per
  particle (bits, star poses) [M; Studio check S7.4].
- Cell margin: the largest frame reaches <= 0.96 of the half-cell (PX.margin [Choice]); alpha is exactly
  0 in the border ring (T2).

## 3. Value roles

| Role | Share | Rule |
|---|---|---|
| Highlight | <= 10 % of the px | the only near-white part (PX.T2.nearWhite) |
| Body | 55-70 % | grey 0.88-0.92 for a tinted sheet, or a baked tint with one channel <= 230 |
| Shade band | 15-30 % | 0.85-0.90 of the body value, cast to one side |
| Dark edge | max(2-3 % of the frame, 2 / (44.8 x Size)) | ink or the hue's darkest shade (section 4) |

- Flat bands, no airbrush: the modal band holds >= 60 % of the core, three bands >= 88 % (PX.T2).
- **The body carries the colour.** A texture whose dominant value is its ink is a silhouette, not a
  candy: it passes PX.T2 and fails **PX.ink** (ink <= 0.45 of every used frame) and the look (LOOK.2).
  The dark part is an edge: a line no deeper than 0.30 of the local half-thickness.
- Tint **multiplies** [I; Studio check Q12]: a grey sheet takes any `Color`, and a baked near-black ink
  pixel stays dark under any tint. A baked colour rim needs `Color` white.
- Softness is its own layer: a crisp core (solid core >= 0.75, edge rise <= 2 % of the span, PX.T1) or a
  separate soft halo (kind soft). Never a blurred shape.

## 4. The dark edge

On a bright backdrop a mid-value body has almost no contrast (Candy: 1.0-1.4:1 on the pastel sky), so
every focal texture needs a dark edge of **>= 2 px at gameplay** (target; PX.rimPx fails under 1 px;
R1 judges the read), and that edge may hold at most 0.45 of the shape (PX.ink). The generator picks a
mechanism from the Size (`gates.md` 5):

1. **Baked ink band**, where the Size lets it reach 2 px under the T2 cap.
2. **Same-file twin**: the same texture tinted dark at 1.2-1.35x, peak opacity 0.5-0.8, behind the lit
   layer. Good on centred convex shapes (dots, stars). Weak on eroding sheets: it becomes a lopsided
   drop shadow, so draw those large enough to bake.
3. **Under-copy** (the ribbon swoosh): the same sheet in the darkest shade, 1.04-1.08x, behind the arc.
4. **Rim layer file**: a flat silhouette tinted ink behind a grey body.

A shape too thin or too small to hold its line under the cap is drawn for a bigger Size (bits: >= 0.7)
or leans on its twin. **Dark bodies are retired** (g2r2): ink round a colour core read as ink, not candy.

Dark means the style's ink or the hue's darkest shade, never #000000 (soot). Holes and cut-outs get
their edge too: the band is recomputed from the eroded mask on every frame. A thin rim that keeps the
colour beats a thick one that eats it.

## 5. Sheets are timelines

- **Pop** sheet: frame 0 is a small seed (<= 0.20 of the peak area); the sheet draws its own growth to
  a peak by sheet fraction <= 0.5.
- **Decay** sheet: frame 0 is the peak; the card's Size curve pins the growth (first visible Size
  <= 1/3 of the peak, TM1). The texture reports this as a CHECK row for compose.
- **Loop**: every frame is the whole shape; coverage CV <= 0.20, the silhouette churns (IoU <= 0.90),
  the last frame flows into the first, and frames half a loop apart differ.
- **Erode, don't fade**: pieces keep >= 0.75 of their value while the mask shrinks; the decay spans
  >= 0.45 of the used frames; the last used frame is <= 0.30 of the peak (specks); consecutive frames
  overlap by IoU 0.15-0.90 (PX.T5).
- **Late frames keep their colour.** Crumbs and arcs that are ink only read as debris (LOOK.4).
- Rings thin >= 5 x and break into arcs only in the last 2-3 frames [A].

## 6. Line quality

- Glint arms <= 4 % of the span wide a quarter of the way out, tips to 1 px, the two axes 1.2-1.5 x
  apart [S].
- Streaks are spindles of aspect 15:1-30:1; lens lines >= 90:1 [S].
- Stroke shapes (swirls, slashes, crackle, wisps) taper: P90 width >= 2 x the median (T3.taper [L]).
  Tubes at 1.0-1.15 read as default.
- Rays: widths vary >= 2.5 x, lengths in 3-4 classes in random order, coverage <= 0.20-0.25 of the
  circumference at mid-radius, an empty centre under the icon, and a tip that closes to a point.

## 7. Orientation

- Directional sprites (streaks, comets, wisps) are drawn long along **+X** [S; Studio check S7.5 / E2].
- Rings, slashes and swirls that lie flat are drawn face-on [S].
- Symbols and glints are drawn upright and never spin (anti-pattern 22). FacingCameraWorldUp keeps the
  texture's +Y up (resolved by the orientation read of 2026-09-29, compose `studio-checks.md` 6).
- Strips run along V (`axis v`): image Y follows the strip's length (Q2, read on a Beam 2026-10-17).
  `line.strand_strip` defaults to `axis v` (H3). A Trail in motion is the same; the image top sits at
  a Beam's Attachment0 and at a Trail's head (read 2026-10-17, `engine-facts.md` 3).
- Attachment and emission axes belong to roblox-vfx-compose.

## 8. Silhouette language and restraint

- Hand-cut, never stamped: unequal lobes or arms, a lean, an offset hub; no mirror symmetry, no two
  variants alike. The boards' OURS rows show the target and its current faults.
- The shape must read as the object the role names, at 64 px and at 24 px (LOOK.1).
- The user's restraint rule, as drawing rules: **one focal texture per moment**; big hero textures (rays,
  halos, crackle, large rings) only for rare moments; empty centres, hollow rings and halos behind the
  icon only, so nothing is drawn over the reward, the odds or the HUD.
- A soft blob is never the focal shape (anti-pattern 2); a halo wash that does nothing on the backdrop
  is cut.

## 9. Pipelines A and B

**A, SDF plus threshold erosion** [Choice] (dots, twinkles, puffs, floss, rings, bits, crackle):
1. Build the shape as a signed distance field on the frame grid (union of circles for lobes, an annulus
   for a ring, tapered capsules for a star).
2. Body = sdf < 0, anti-aliased over about 1 px at 256; shade band = an offset SDF; highlight <= 10 %.
3. Erosion per frame: a pixel stays while `noise(x) + k d(x) > e(t)`; values never fade, only the mask
   shrinks.
4. Recompute the dark edge from the eroded mask each frame.
5. Measure with the declared kind, Size and Lifetime; iterate until every row passes.

**B, drawing brief** [Choice] (stars, streaks, swooshes, rays, hearts, strips, or any sheet A makes
look mechanical): silhouette sketch, value shares, the dark edge from the rim plan, frame keys for the
sheet, the measure command.

The protex generators already encode both pipelines. **This skill documents and drives them; it does
not edit them.** Tune a generator's arguments first. When no argument can fix a fault, stop and report
it as a generator request (`studio-checks.md` 5) instead of writing new drawing code around it.

## 10. Lessons from our rejected first pack

The first pack was judged "basic, default-looking" and is kept only as a counter-example
(`boards/v1-rejected.png`; its file list is in compose's `candy.md` 9). Never reuse its files or the
legacy `vfxtex.py` generators that made it.

- Its puff, ring and star fail PX.T2 (bandTop 0.45, 0.50, 0.43); its ring reaches 0.996 of the half-cell.
- Its halos were round radial blurs; its rays equal bars at an even spacing; its stars symmetric
  sparkles.
- What its measurements still teach: outlines survive display size, fills do not; magnify a texture
  <= 2 x its cell px; tint only darkens; an additive white glow reached 1.55:1 on the sky where an ink
  sparkle reached 9.45:1; a halo must show outside the icon or it is invisible.
- The opposite failure is also real: round 3's strokes and bits read mostly as ink (section 3).

## 11. Texture anti-patterns

| # | Anti-pattern | Caught by |
|---|---|---|
| 1 | Roblox default particle textures (`rbxasset://textures/particles/`) | PX.T7.proxy; recipe2luau refuses them |
| 2 | A soft blob as the focal shape | PX.T1, PX.T2, LOOK.1 |
| 8 | An oversized twin (> 1.35x) or pure black | PX.rimPx twin range, compose U7.3 |
| 15 | Dissolving by fading | PX.T5.erodeNotFade |
| 16 | Broken flipbook timing (> 60 fps, a 0-fps loop without StartRandom, a layout unlike the card's) | PX.T6.fps, H5, compose G13 |
| 17 | Visible time planned from Lifetime alone | used frames in PX.settings |
| 20 | Specks with no shape, hairlines at distance | PX.rimPx, R1 |
| 22 | Spinning symbols, randomly rotated directional sprites | section 7, compose |
| 26 | Our own v1 textures | LOOK.3 |
| 28 | A rim too thin for the viewing distance | PX.rimPx, R1 |
| 29 | A cream or white body | PX.T2.nearWhite, R1 |
| ours | An ink blob or a dark body: the dark edge has eaten the colour (round 3, g2r2) | PX.ink, LOOK.2 |
| ours | A twin on an eroding sheet at small Size (round 3) | R1.frames |
