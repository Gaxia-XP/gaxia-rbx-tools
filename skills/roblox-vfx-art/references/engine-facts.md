# Roblox texture facts for VFX

What the engine does with a texture file. Emitter properties, curves and placement are in
roblox-vfx-compose (`references/properties.md`); this file keeps only what changes how a texture is
drawn, saved, uploaded and wired. Researched 2026-09-27.

Tags here are source tags: **DOC** Roblox Creator Docs, **API** the API dump defaults, **STAFF** a
Roblox staff DevForum post, **COMM** a community post (unverified), **MEAS** measured by us, **INF**
inferred. Anything not DOC, API or STAFF is provisional and has a Studio check in `studio-checks.md`.

## Contents
1. How a particle uses its texture
2. Flipbooks
3. Beam and Trail strips
4. Upload, resolution and memory
5. Alpha, filtering and fringes
6. Tint, additive blending and brightness
7. 2D UI
8. Decal id, Image id, loading and moderation
9. Performance notes that shape a texture
10. Folklore to ignore
11. Sources

## 1. How a particle uses its texture

- Texture is a ContentId; transparent PNGs work best. The default texture is
  `rbxasset://textures/particles/sparkles_main.dds`: never ship it. [DOC, API]
- Color and Transparency are sequences over the particle's life, one per **emitter**: a multi-colour
  burst needs one emitter per colour, or a colour-baked variant sheet. [DOC]
- **LightEmission** 0 = normal blending, 1 = additive; one value per emitter. At > 0 dark pixels turn
  transparent: an ink edge needs LE 0, so a dark edge and a glow are two layers. [DOC, COMM]
- **Size** is in studs; a particle is drawn about 2 x Size wide (MEAS on 7 library units; Studio check
  S7.2). Squash > 0 makes it narrower and taller. [DOC, MEAS]
- **Rotation** and RotSpeed: degrees, positive clockwise. [DOC]
- **Orientation**: FacingCamera, FacingCameraWorldUp (texture +Y stays up: read 2026-09-29),
  VelocityParallel (which texture axis follows the velocity is Studio check S7.5; we draw along +X),
  VelocityPerpendicular. [DOC, MEAS]
- **ZOffset** changes draw order without changing screen size: a twin or rim layer sits behind its lit
  layer by ZOffset. Particles of different emitters sort by emitter, not per particle. [DOC, COMM]

## 2. Flipbooks

- FlipbookLayout None, Grid2x2, Grid4x4, Grid8x8, Custom. We use square powers of two up to 1024,
  which every engine version accepts. [DOC, API, STAFF]
- Modes: Loop, OneShot (ignores FlipbookFramerate and spreads the frames over the particle's life),
  PingPong, Random. FlipbookFramerate is a range per particle, <= 30 fps. [DOC, API]
- So a OneShot sheet's fps = frames x TimeScale / Lifetime: PX.T6.fps judges exactly that (Studio check
  S7.4 / E9 confirms it).
- FlipbookFramerate 0 + FlipbookStartRandom = one static cell per particle: the **variant set**.
  [STAFF; Studio check S7.4]
- FlipbookBlendFrames (cross-fade) is reported to default to true [STAFF]; whether the property exists
  to switch off is Studio check S7.3 / E12. Cross-fading two frames of different sizes ghosts a rim, so
  sheets are drawn so that neighbouring frames overlap (PX.T5.iou >= 0.15).
- "Include spacing between each of the particle frames" [DOC]: the border ring (T2) and the 0.96
  margin are that spacing. Mip padding per frame is check Q9.
- Clients may deactivate flipbooks when low on memory [DOC]: a pop sheet's frame 0 is a seed, so what
  shows then is check Q5.
- A 1024 sheet with mips is about 5.3 MiB uncompressed. [INF]

## 3. Beam and Trail strips

- TextureMode Stretch (repeats TextureLength times over the beam), Wrap (every TextureLength studs),
  Static. TextureSpeed in cycles per second, from Attachment0 to Attachment1. [DOC]
- **Texture axis: image Y (V) runs along the length, X (U) across the width** (Studio check Q2, read
  on a Beam 2026-10-17 [MEAS]). This matches the official tutorial's portrait texture with a vertical
  streak [MEAS] and the community report of horizontal textures rendering sideways [COMM]. Draw strips
  with `line.strand_strip axis=v`. A Trail in motion (read in Play 2026-10-17 [MEAS]) is the same:
  V along the length. Ends (Q2, read 2026-10-17 [MEAS]): a Beam has the image top (V=0) at
  Attachment0 and V=1 at Attachment1; a Trail has V=0 at its head (the newest point, at the
  attachments) and V=1 at the tail, with U=0 on its Attachment0 edge. So a strip drawn with its
  "start" at the image top leads from Attachment0 on a Beam and from the head on a Trail.
- Beam.TextureSpeed defaults to 1 (the texture scrolls). Setting it to 0 freezes the current offset
  rather than resetting it; a Beam created with TextureSpeed 0 starts at offset 0. [MEAS]
- A 2:1 strip on a Trail: TextureLength = band width x 2 keeps the texels square. [INF]
- A strip that scrolls or repeats must tile along its length (T8, PX.T8.seam) and fade to alpha 0 at
  both edges across its width (T2). [INF]
- Beam segments drop with graphics quality and distance: draw end fades into the texture. [COMM, STAFF]

## 4. Upload, resolution and memory

- Formats: png, jpg, tga, bmp. An uploaded image cannot be updated: a rebuilt texture is a new asset
  (the manifest moves old ids to `stale_ids`). [DOC]
- Treat **1024** as the cap (T1): larger uploads are stored but the Creator Hub decal page still
  downscales, and Trail and UI images are probably not streamed. [STAFF, COMM, INF]
- Docs sizing: 256 for a 5-stud object, 512 for 10, 1024 for 20. GPU memory follows the pixel count;
  removing the alpha channel saves nothing. [DOC]
- Texture streaming picks a mip from the screen footprint; `rbxthumb://` is not streamed. [STAFF]

## 5. Alpha, filtering and fringes

- **Straight (non-premultiplied) alpha, bilinear filtering.** A premultiplied PNG gets multiplied
  again and shows dark edges. [STAFF, COMM]
- Fringes come from the RGB under transparent pixels leaking into filtered and mipped edges. The fix is
  **colour bleeding**: every alpha-0 pixel takes the colour of the nearest visible pixel. The generators
  bleed on save; hygiene gate T5 measures what is left at mips 2, 4, 8. [STAFF, INF]
- T5 is not recalibrated for ink bodies. Grey ink-bodied streaks fail it today while their
  colour-baked versions pass (`family-line.md` 12); the cause is not diagnosed, so treat the fail as real.
- Whether upload blackens alpha-0 pixels is contested (check Q1); bleeding costs nothing either way.
- Particles have no ResampleMode; ImageLabels have Default (bilinear) or Pixelated. [STAFF]

## 6. Tint, additive blending and brightness

- Color and ImageColor3 tint the texture; the docs say to draw greyscale for full control. [DOC] That
  the tint **multiplies** (white shows the Color, black stays black) is inferred and matches every
  capture so far (check Q12). So a grey sheet takes any tier colour, a baked near-black ink pixel stays
  dark under any tint, and a baked colour rim needs Color white. [INF]
- Additive blending cannot add past white: it vanishes on bright pastel scenes and burns stacked
  glows to white. [INF, DOC]
- Brightness > 1 blooms only with a BloomEffect; saturated colours pushed high drift toward white. The
  tonemapper also shifts LightInfluence 0 colours: judge colour on Studio captures (S7.7). [STAFF, COMM]

## 7. 2D UI

- GuiObjects have no additive or blend modes: a UI glow is a normal-blended image, so UI burst
  textures are drawn opaque, like world textures at LE 0. [COMM]
- UIGradient multiplies its parent; radial and conical gradients are still Studio beta, so halos and
  sunbursts stay images. [DOC, STAFF]
- A UI silhouette to tint is `sticker.dissolve style=mask`; several animated UI sheets on a phone have
  no measured cost yet (S7.12).

## 8. Decal id, Image id, loading and moderation

- A Decal asset wraps an Image asset. Texture and Image properties need the **Image id**; a Decal id
  set from a script fails. Open Cloud upload returns a Decal id and has no Decal-to-Image endpoint.
  [STAFF, COMM] Hence H2: record the decalId, leave imageId null until it is resolved.
- `rbxthumb://` works where image ContentIds work but is not streamed and re-encodes with black under
  transparent pixels: never for VFX (H1). [DOC, STAFF, MEAS]
- An unapproved or private texture fails silently: the particles are invisible, or another account's
  place shows a grey placeholder while PreloadAsync still reports success [MEAS, 2026-09-29]. After an
  approved upload, look at the render in the place that will use it.
- PreloadAsync before first use removes soft first views (S7.10). [STAFF]

## 9. Performance notes that shape a texture

- Screen pixels and overlapping transparent layers cost GPU time; particles do not batch. Put the idea
  in one strong shape, not in particle count or stacked soft layers. [DOC]
- One effect uses at most 3 flipbook sheets and 5 textures (compose K5): prefer a variant sheet over
  four files, and a twin (the same file re-tinted) over an extra file.
- Soft-particle and distance behaviour changes with graphics quality: judge at phone_small too. [COMM]

## 10. Folklore to ignore

"Everything is downscaled to 1024" (now only some paths); "flipbooks must be 1024 x 1024" (outdated
since 2022); "subtract 1 from the Decal id" (dead); "removing alpha saves memory" (false); "premultiply
your PNG" (wrong for Roblox); "rbxthumb works for particles" (unverified, and banned here by H1).

## 11. Sources

Roblox Creator Docs: the ParticleEmitter, Beam, Trail, UIGradient and TextureMode reference pages; the
particle-emitters, beams, trails and custom-particle-effects guides; texture specifications;
performance-optimization (design, improve); the Studio importer; Open Cloud assets usage; asset
privacy. DevForum staff posts: particle flipbooks beta and release; custom flipbook layouts beta;
texture streaming; 4K texture rendering; non-sequential asset ids; converting Decal ids to Image ids;
image upload outlines fix; ResampleMode. Community threads: beam texture rendering sideways; particles
have black outlines; Pixelfix. Our own measurements are in the family files and `studio-checks.md`.
