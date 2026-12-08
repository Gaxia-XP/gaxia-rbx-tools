# Anime-style combat VFX

Load for impacts, slashes, explosions, landing smoke and character auras in an anime look. Start from `SKILL.md` (its cue sheet, presets, budgets and §8 sync rules); this file covers only what the anime style changes.

Principles learned from lef's VFX guide (github.com/Wongsakorn-krub/SKILL_AI_VFXROBLOX); text rewritten by Gaxia.

Shorthand: CAM FacingCamera, UP FacingCameraWorldUp, PARA VelocityParallel, PERP VelocityPerpendicular; LE LightEmission, Br Brightness, tr Transparency, d EmitDelay in seconds, ×n EmitCount. Codes such as C-04 or A-26 name templates in the studied packs (A and B: auras, C: combat bursts); they are not asset ids. Texture ids live only in §14.

## 1. The look in ten rules

1. Draw textures in white or grey and tint them with `Color`. In pack C, 1,949 of 2,073 emitters keep one color for their whole life.
2. Give each layer one job. An effect holds 5–121 emitters (about 21 on average): flash, shock ring, crescent, sparks, debris, smoke, floor mark, black twin.
3. Keep it short. Four in ten pack-C emitters die before 0.3 s; a flash lasts 0.03–0.1 s; only smoke and floor marks stay 1–4 s.
4. Glow comes from HDR: Br 15–120 (the highest seen was 1222) under Bloom Threshold 2.
5. Negative LE (about 300 emitters) buys opacity and dark rims; Br then picks dark, saturated or white (§3).
6. Black is `Brightness 0` or `Color #000000`. It makes shadows, outlines and impact frames.
7. Copy a colored layer into a black one with the same texture. The black copy gives manga weight and keeps the shape readable by day.
8. Size grows on an 11-key ease-out (fast, then settling), never a straight line. A flash does the reverse and implodes to 0.
9. Gradients mostly go bright to dark (435 of 769). An aura sticks to one hue.
10. Three beats: a flash of up to 0.1 s, then the impact from 0.1 to 0.4 s, then a residue lasting 0.5–4 s. A multi-hit replays the impact group with `EmitDelay`.

## 2. What the packs showed

- Study size: A 52 auras / 544 emitters, B 31 / 244, C 96 bursts / 2,073 emitters plus 27 Beams and 12 Trails. 2,861 emitters and 941 distinct textures in all.
- Pack C ships white (attributes `recolorable`, `NoColor`) so a game tints it. Pure white is hard to see by day; C-04, C-16 and C-40 fix that with black layers or hard lines.
- Effects with their own color pair a strong color with black, never pastel: the C-31 fire ring, dark red C-56, red-and-black C-25.
- Character comes from shapes: needles, crescents, cartoon smoke puffs, thin rings. No effect leans on a soft round glow alone.
- The auras that read best by day (A-26, A-28, B-19) all have black silhouettes. A-07 is mostly additive (LE 1), so its purple bleaches toward white.
- A-41, A-48 and B-01, the awakening auras, spill onto the floor with rings, dust and vortices; their rings or columns tower over the character.
- Textures have hard edges, tapered tips and strong contrast. Many are flipbook sheets (Grid2x2, 4x4, 8x8) whose frames already grow or dissolve, so they need less Transparency work.

## 3. Light: LE and Br together

Judge every effect in the studied scene: a Bloom with Threshold 2, Size 24 and Intensity 1; Atmosphere Density 0.3; Lighting.Brightness 3, Ambient #464646, ClockTime 14.5. With weaker bloom the hot core won't glow.

One glow texture, Color #FF7C10, seen against the sky:

| Br | LE | What shows | Good for |
|---|---|---|---|
| 0 | 0 | flat black | black twins, impact frames |
| 1 | 0 | true color, dim and small | smoke, debris |
| 1 | 1 | bleached nearly white, hue lost | never alone in daylight |
| 1 | −1 | dark brown with a dark rim | embers, tinted shadows, dark borders |
| 8 | −1 | opaque, rich orange-yellow | main color layers |
| 20 | −5 | very saturated, own dark rim | sparks, rings, slashes |
| 1222 | −12 | white core, huge bloom | the core flash |

With LE held at −1 over grey ground, raising Br through 1, 4, 8, 14, 40, 100 walks the color from brown to orange to yellow to white.

- Negative LE alone neither brightens nor darkens. It makes the particle opaque with a dark rim, and Br decides the result: low is dark, 8–20 saturated, 40 and up white.
- Rich color sits at Br 8–14. Layers at Br 40+ go yellow-white anyway, so keep them to one or two core layers.
- Orange pushed hot reads yellow-white: a fireball can look yellow with an orange `Color`.
- `LightInfluence` is 0 almost everywhere (1,835 of 2,073), so scene light never shifts the effect.
- Studio (2026-11-14) accepted LE −1, −2, −5 and −12 and Br 1222 and read each back unchanged.

## 4. Black layers

A-26's hand fire is a blue layer plus a black copy on the same texture, and the flame looks crisp and solid. With the black copy switched off, only a soft blue haze remains and the flame seems smaller. The black twin draws the silhouette; the colored layer is the glowing core inside it.

Three ways the packs make black:

- `Brightness 0` with any `Color`: solid black (A-26, C-04).
- `Color #000000` with LE 0: opaque ink. B-19 is black on every layer, at Br 6–25.
- `Color #000000` at about 1.5× the colored layer's size: a black outline (B-01 uses 43.5 against 27.8).

## 5. Orientation per job

| Orientation | Pack C | Packs A+B | Job |
|---|---|---|---|
| PERP | 951 | 205 | rings, crescents, floor marks; `EmissionDirection Top` lies flat, `Front` stands up facing forward |
| PARA | 557 | 239 | sparks, speed lines, lightning, flames along their velocity |
| CAM | 541 | 328 | flashes, glow, smoke, debris |
| UP | 24 | 16 | smoke or dust that must stay upright |

C-04 splits like this: 20 PERP layers (shock rings, crescents spinning at RotSpeed 600–1200) carry the shape; 11 CAM layers (big flashes and stars) give the punch; 9 PARA layers (sparks at Speed 115–520, Drag 100) give speed; 3 black crescents blink for 0.04 s as the impact frame. PERP is close to half the effect, so build it first.

## 6. Color

- Auras: one hue, varied only in saturation and value (purples A385FF, 7050FF, 6C32FF, 8555FF).
- One structure, many elements: keep the layers and change only `Color`.
- Gradient kinds (769): bright→dark 435, hue shift 104, slight same-hue shift 102, color→white 73, dark→bright 52.
- Fire FF6738→FF0000 or FF7C10→FF2F05; embers FF8453→860000; sparks FF4D07.
- Smoke and dust 7D7D7D, 9E9E9E, A7A7A7; dark smoke 141414; earthy dust 9C968F.
- A-48 runs black speed lines (#181818, Br 1) beside its colored ones, so the column has depth instead of one flat mass.

## 7. Curves

Size:
- Ease-out, 11 keys: 0, 9, 14, 17, 19, 21, 22, 23, 23.3, 23.7, 24. The packs hold 519 twelve-key and 368 eleven-key curves of this kind.
- Implode, for flashes: 111, 29, 14 and on down to 0 inside 0.1 s.
- Shrink ring (A-41): 16.9 to 0 over 0.25 s, emitted nonstop, so energy keeps collapsing into the body.
- Puff: 0, a peak at mid-life, 0 (sparks, aura flames).

Transparency:
- Ground smoke: 1, then 0.5 at t 0.06, 0.55 at t 0.23, then 1 (in fast, hold, fade).
- Faint rings and sparks: 1, 0.88, 0.89, 1.
- Flashes: 0 throughout; they are too short to need a fade.
- Solid, then gone: 0, 0, 0, 0, 0.01, 0.03, 0.06, 0.13, 0.25, 0.51, 1.

Squash (258 emitters curve it): fire sparks wobble through −1.61, −0.26, 0.49, 0.15, −0.56, −1.24, −1.46.

## 8. Timing

Bursts: pack C leaves `Enabled` false on 2,028 of 2,073 emitters and fires them from attributes. `EmitCount` sets the number, `EmitDelay` the wait, `EmitDuration` spreads the emit over time, `TimeScale_Start` / `_End` / `_Duration` add slow motion, and `recolorable` / `NoColor` / `customColor` mark which layers take a new color.

| Beat | When | Layers |
|---|---|---|
| Flash | 0–0.1 s | implode flash, stars, black frame |
| Impact | 0.1–0.4 s | shock rings, crescents, sparks |
| Residue | 0.5–4 s | smoke, dust, floor marks, falling debris |

- A pack-C hit, frame by frame: at 0.03 s a huge flash with black crescents; at 0.10 s rings, stars and sparks; at 0.25 s only spinning crescents, gone by 0.42 s.
- Big effects: a flash that nearly fills the screen for an instant, cartoon smoke rolling outward, a little debris left over. Scale comes from smoke and flash, not from long lives.
- Multi-hit slash: three copies of one crescent plus sparks group, delayed 0, 0.2 and 0.3 s, then debris and dust at d 0.43 that live 2–3.5 s.
- Explosion: fire and sparks at d 0, black smoke and scorch at d 0.1.
- `TimeScale` 0.5–0.95 on one layer makes it feel heavier without touching anything else.
- Auras run continuously: `Enabled` true, Rate 15–150, Lifetime 0.2–1 s, Acceleration Y +15 to +150. About half use `LockedToPart`; the rest leave a trail behind a moving body.

## 9. Motion

- Punch: Speed 100–500 with Drag 10–100, a hard launch that stops dead.
- Falling debris and sparks: Acceleration Y −12 to −195. Rising flame: +150 (A-48), so it shoots up and dies fast.
- All directions: `SpreadAngle` 360 with Shape Box. A ring around the feet: Shape Disc.
- Rotation −360 to 360 per particle; RotSpeed 600–1200 for spinning rings. `VelocityInheritance` near 0.

## 10. Reference builds

**Hit, white, about 0.4 s (C-04)**

| Layer | Orient. | Size | Life (s) | Light | Other |
|---|---|---|---|---|---|
| implode flash | CAM | 112 → 0 | 0.11 | Br 1 | ×1 |
| core flash | CAM | 1.7 → 35, ease-out | 0.19 | Br 100 (LE −2) | ×1 |
| burst glow | CAM | 22 | 0.07 | Br 40 (LE 1) | tr 0.47 → 1 |
| shock ring, Grid2x2 | PERP Top | 1 → 37, ease-out | 0.04–0.08 | Br 16 | ×2 |
| radial streaks, 3 textures | PARA | | 0.1–0.15 | Br 6 | Speed 115–520, Drag 100, ×3 per texture |
| spinning crescent | PERP | 0 → 29–117 | 0.1–0.2 | Br 20–30 (LE −5) | RotSpeed 600–1200 |
| spark debris | CAM | | 0.15–0.3 | | Speed 160–400, Drag 26–30, squash 0.26 → −0.37 |
| black crescents | | | ~0.05 | Br 0 | |

**Fire explosion**
- Fire sparks: PARA, FF7C10→FF2F05, LE 0.8, Br 15–40, Acceleration −40, wobbling squash, ×55, at d 0.
- Core glints: ×21 on CAM, Drag 7 with Speed 7–55, Br 8 at LE −1, FF4D07 fading to white.
- Smoke twins on one texture, at d 0.1: #141414 with LE 0.4, Br 2, tr 0.11, and #FFFFFF with LE 1, tr 0.86. Together they give the smoke volume.
- Scorch: PERP Top, #000000, life 2.3–4 s, ease-out size, at d 0.1.
- Rocks: CAM, Grid4x4 Random, #A7A7A7, Acceleration −12, Shape Surface, ×55.

**Landing smoke**
- Flat smoke: 5 PERP Top layers (one black, the rest greys from 6D6D6D to D5D5D5) living 1.2–2.6 s, growing from 0 to 24–37 on an ease-out, turning at RotSpeed ±12–155, with the ground-smoke Transparency of §7.
- Dust: a 4x4 OneShot flipbook on CAM, emitted toward Back at Speed 2–100 with Drag 4, LE −2.

**Hand fire with a black twin (A-26):** one Attachment per hand. Two layers share a cartoon flame texture: color #287EFE at Br 6, black #000000 at LE 0, Br 0. A few high-Br sparks at a low Rate add flickering glints.

**Awakening rings (A-41)**
- Body center: 7 PERP layers locked to the part (`LockedToPart`), Rate 15–45, life 0.13–0.45, recorded at Speed 0 (see §12 trap 1). Three rings shrink to 0 from 16.9 (at LE 1), from 9.6 (at Br 5) and from 14.8; a white ring holds at 14.1; one ring grows from 0.7 to 8.7.
- Hands: 8 layers. Large PARA needles, Br 25 at LE −2, shrinking from 7.7 to 0, emitted at Rate 2, beat slowly over a fine spray (Drag 15, Speed 31–75, Rate 100).
- The trick: rings 3–4 times the character's size, emitted nonstop with short lives, pulse like energy.

**Fire column with floor work (A-48: 41 layers, 6 groups)**
- StartUp: rising flames and glints, CAM, Br 15, LE −2, Acceleration +150, Rate 39–90; a core at Br 121 on Shape Disc with ZOffset −2.
- StartUp black: #181818 speed lines on PARA, living 0.02–0.05 s, Speed 107–149, Br 1.
- GrndFx: floor flicker, PERP, Br 10, life 0.04–0.3; a black ring at Br 0 growing 0 → 24.6 over a life of 0.05–0.08.
- Attachment: floor vortex in white on PERP, growing from 0 to 8.7–18.5, Rate 5–14.
- Dust: grey #7D7D7D, UP or CAM, Acceleration −28, Speed 25–75.
- Fx: two big CAM fire rings, one growing from 0 to 33.8 at Br 5 (LE 1), one from 0 to 16.7 at Br 15 (LE −1).

**Floor vortex (B-01, 25 layers, white):** nearly all PERP, size 15–44, Rate 104–210, life 0.12–0.24, so the floor seems to keep turning. A black copy at size 43.5 under a white one at 27.8 (same texture) outlines the wind. Debris flies out on CAM at Speed 142–453, Drag 16.

**Ink aura (B-19):** every layer #000000 at Br 6–25, all PARA, throwing ink drops and black streaks. A wide Speed range (7–283) and life 0.03–0.5 make the splashes uneven. It shows an aura needs no bright color when its shapes are sharp.

**Beams and Trails**
- Beam: Segments 20–100. `CurveSize0`/`CurveSize1` at −1.8/+1.8 bend it into an S; Width 1 → 20 or 40 makes a cone of energy. TextureSpeed −6 to 4.5; TextureMode Stretch with length 0.25–0.5. Transparency faded at both ends and opaque in the middle. Stack two beams on one texture, one at LE 0 and one at LE 1.
- Trail: Lifetime 0.04–0.5, FaceCamera true; WidthScale tapers 1 → 0 or swells 0 → 0.27 → 0. Stack 2–3: a core at Br 55–100, a colored edge, a soft streak.

## 11. Designing a new effect

1. Say what happens in one sentence before picking any texture ("the floor rips open, then stitches shut").
2. Split it into the three beats and give each a time.
3. Hand out jobs: flash, core, main shape (PERP), speed (PARA), debris, smoke, floor mark, black twins.
4. Pick 1–2 signature shapes for the element: licking flames for fire, zigzags for lightning, a blob beam for water, thin crescents for wind, heavy black for darkness.
5. Light it: Br 40–120 on the one or two core layers, Br 8–14 at LE −1 on the color layers, Br 0 on the black ones.
6. Look at it by day under Bloom Threshold 2. If the color bleaches, add black or lower LE.
7. Set `EmitCount` / `EmitDelay` / `EmitDuration`, and tag black layers and white flashes `NoColor` so a recolor skips them.

Ideas the source tried on its own effects, and some it didn't:

| Idea | How | Tried |
|---|---|---|
| Chromatic split | main crescent plus cyan and pink copies nudged left and right | yes (EclipseRift) |
| Echo rings | 3 rings at d 0.1, 0.22, 0.34, each smaller and fainter | yes (EclipseRift) |
| Floating debris | black debris with Acceleration +8 | yes (EclipseRift) |
| Second bloom | impact at d 0.3, another swell at d 0.65 | yes (SolarBloom) |
| Black-rimmed column | a Br 0 needle layer bigger than the colored one | yes (SolarBloom) |
| Counter-motion | flames rise while ink drips fall | yes (InkfireAura) |
| Heartbeat | a ring at the feet at Rate 1.25 | yes (InkfireAura) |
| In-hue dark rim | a darker value of the same hue instead of #000000 | no |
| Whole-effect implode | shrinking rings (as A-41) as the main move | no |
| Black first, light second | open in pure ink (as B-19), release a glowing core at impact | no |

Pass/fail before handing over:
1. Each color group has a black layer or a layer at LE ≤ 0.
2. Flash ≤ 0.1 s; the main impact is over by 0.4 s.
3. Size curves ease out.
4. At most two layers at Br ≥ 40.
5. Checked by day under Bloom Threshold 2.
6. Black layers and flashes carry `NoColor`, and a recolored copy still reads.
7. Each beat checked on a frozen frame (§13), not only in real time.
8. Under about 300 live particles (`SKILL.md` §7). Many layers are fine when each emits few.

The reference builds break some of these (C-04's implode lasts 0.11 s and its core 0.19 s; several builds run more than two hot layers). When reproducing a build, keep its values; use the checks for new designs, and report every value you changed.

## 12. Traps

1. PERP at Speed 0 may draw nothing; use 0.01. A-41 was recorded at 0, so trust what Studio shows.
2. Needle textures on PARA need `Rotation` 90, or they lie sideways.
3. No negative `ZOffset` on floor layers: they sink into the ground. Lift the Attachment 0.15 studs instead.
4. Know whether a texture is a flipbook. A sheet without its `FlipbookLayout` shows all its cells at once.
5. A color layer at Br 40+ goes white; for color use LE −1 at Br 8–14. At Br 1–4, LE −1 gives brown instead of color.
6. `EmitCount` on a continuous emitter makes the attribute-driven player fire it once and stop.
7. In auras, keep the black layer sparser than the color: black Rate 30 against color Rate 48 balanced well.
8. The floor cuts big rings. A PERP ring centered 3 studs up loses its bottom once it is wider than 6 studs; at size 12 a third was gone. Fixes: emit from higher up, use a smaller ring, or turn it flat with `EmissionDirection Top`. (Studio, 2026-11-14.)
9. Hot flashes bury the character. With Bloom Threshold 2, CAM flashes at Br 40–100 and size 14–20 turned a 5-stud character white. Br 8 on the implode (size 14, tr 0.4) and Br 60 on the core star (1.7 → 8) kept it visible. (Studio, 2026-11-14.)

## 13. Building and checking with gaxia-rbx-tools

Tried on 2026-11-14 with an orange 11-layer hit (49 particles).

- Look at the existing hierarchy and any emit system first. Build the preview apart from combat code unless the user asks for the wiring.
- Make all the layers in a single call (`script run`, or `instance create`) and give each its `EmitCount` / `EmitDelay` attributes. A `vfx` preset is scaffolding only: its built-in textures are soft.
- Play a template: for each emitter, `task.delay` its `EmitDelay`, then `:Emit` its `EmitCount`.
- Real-time shots miss short layers. An unfocused Studio draws about 28 frames a second, and a 0.1 s flash was still visible 0.21 s after the emit. Freeze the frame instead, all inside one `script run`, since starting another run kills the earlier run's threads:
  1. Note the camera and scene values you will change. Set `Camera.CameraType` to `Scriptable` with a `CFrame` and `Focus`, or Studio swings the camera back.
  2. Set `TimeScale` 0.05 on every emitter, then emit, waiting each `EmitDelay` ÷ 0.05.
  3. Wait the moment you want ÷ 0.05, set `TimeScale` 0 everywhere, and cancel emits still pending.
  4. `view screenshot` (it captures Studio even when covered or unfocused).
  5. Put the camera back to `Fixed` and restore every value you noted.
- To isolate one group, clone the template to an empty spot, delete every emitter outside the group (CAM, PERP, PARA or black), and emit.
- Check the flash, the main shape, the residue, the daylight read and a recolor one at a time. Report only what you built and saw; never claim an exact match to a pack effect from this file alone, and never invent emitter values it doesn't give.
- To see a texture, WebFetch `https://thumbnails.roblox.com/v1/assets?assetIds=<ids>&size=150x150&format=Png`; view it on black. State `Completed` means the image exists.

## 14. Preview-only ids (others' uploads: use for look-dev previews in Studio, never ship them in a game; replace with the user's own textures)

They come from the packs studied above. For a game that ships, the textures come from the user, from your own sprites (`SKILL.md` §6), or from the Creator Store after `asset-vetting`. 30 of these ids answered `Completed` on 2026-11-14; check any other before use.

| Shape | Orient. | Ids | Note |
|---|---|---|---|
| star or lens flare | CAM | 17391818367, 9710916533, 18118762332, 14367067724 | short flashes, glints |
| soft glow | CAM | 77024587778878, 6679618752, 9589703753, 17061556158 | around the core, high tr |
| cartoon smoke, 4x4 | CAM | 87819339804153, 124496681233800, 14683477626 | thick edge that dissolves |
| wispy smoke, 4x4 | CAM | 13712007292, 15820980502 | thin vapor |
| rock debris, 2x2 | CAM | 16070964921 | FlipbookMode Random |
| bubble ring | CAM | 8196169974 | shields |
| spindle needle | PARA | 13943284807, 7016382152, 6967099425, 10439119562, 13828261486 | Rotation 90 |
| flames, 4x4 | PARA | 76457005038833, 13734332372, 117899608714187 | LE −4 for rich color |
| directional smoke, 4x4 | PARA | 16860471393, 16860466525, 11858203067 | dust along its path |
| jagged comic burst | PARA | 15134750202 | |
| diamond | PARA | 9563725311 | angular glints |
| thin crescent | PERP | 13417315210, 15269685466, 78217717322704, 124446745740915 | slashes, spinning rings |
| opening crescent, flipbook | PERP | 13350500478 (8x8), 15028417355, 13805841956 | |
| ring | PERP | 12356382511, 132258859821606, 73781423701221 | shock rings |
| spiked ring | PERP | 10176632695, 10039693328, 8048608283 | energy bursts |
| forked lightning, 2x2 | PERP | 15347950119 | |
| floor mark, spreading dust | PERP | 132462744152797, 127940423551603 | EmissionDirection Top |
| scorch, 4x4 | | 13783882492 | needs Grid4x4 |
