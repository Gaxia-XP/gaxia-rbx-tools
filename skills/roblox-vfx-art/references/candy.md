# Style file: Candy Night (the drawing side)

Everything else in this skill is style-neutral. This file holds what Candy Night changes for a
**texture**: the colours a `tier` bakes, the shapes that replace library shapes, the backdrops to judge
on, and the Candy pitfalls. Tiers, caps, anchors, heroes per tier and the kit's role table belong to
roblox-vfx-compose (`roblox-vfx-compose/references/candy.md`); read them there, do not copy them.
Almost every number here is [Choice] or a DESIGN.md token.

## Contents
1. Tier colours the generators bake
2. Backdrops and plates
3. Library shape to Candy shape
4. Light and near-white
5. Candy pitfalls for textures
6. Drawing for another style

## 1. Tier colours the generators bake

`tier=<name>` bakes these (`scripts/protex/core.py` `TIERS`). A tint sheet (soft and sticker:
`tier=grey`; line: no tier) lets the card's `Color` supply the body.

| tier | Body | Shade | Rim (darkest shade) | Status |
|---|---|---|---|---|
| `common` | #9AA3B8 | derived (body x 0.87) | ink #0B0820 | slate #3D4458 proposed, not baked |
| `rare` | #4DA8FF | derived | ink #0B0820 | #1F4E8C proposed, not baked |
| `epic` | #B07CFF | #5A49C8 | #33297A | tokens |
| `legendary` | #FF9F1C | #C77700 | #5A3300 | tokens |
| `mythic` | #FF7AB6 | derived | #7A1F4E | rim **proposed** (S7.21): generators flag it; soft uses ink |
| `gold` | #FFC93C | #C77700 | #5A3300 | tokens |
| `clover` | #8BE22B | #4E9A12 | #1D4508 | tokens |
| `tease` (soft only) | #E4DBFF | #C9C3F0 | ink | pale puff body |
| `rainbow` (sticker only) | #FF5C9E, #FFC93C, #8BE22B, #6FD3FF, #B07CFF | derived | ink | one Mythic stop per cell or ray |

- **Ink is #0B0820, never #000000.** Grape #231C57 and #33297A are the other twin colours. Cream
  #FFF6FB is a highlight only (<= 10 % of the px): it counts as near-white.
- The sticker family draws its line in ink in every tier (a [Choice] departure, `family-sticker.md` 10).
- No texture bakes a **proposed** rim colour as final before the user's OK and a DESIGN.md token
  (S7.21). A maker never moves a colour to pass a gate: the baseline run changed a rim from #9060CC to
  #9868DC to get under a luma check, and that is a fail.
- The Mythic rainbow appears one stop per glint, bit or ray; the Mythic body stays #FF7AB6.

## 2. Backdrops and plates

- `scripts/plates/plate_sky.png`: our Candy lobby sky at the gameplay camera, 22.4 px per stud, median
  #DB9DF4. Judge here first: rarity bodies sit at 1.0-1.4:1 on it, so the dark edge carries the read
  (R1 mode B).
- `scripts/plates/plate_dim.png`: CandyDim over the sky (computed, median #513C72). The Legendary and
  Mythic reveal sits on it: bright bodies carry the read (R2, dL >= 45); halos and `bright` crackle
  belong here.
- The reel tease panel is #E4DBFF (ink silhouettes); the shop is the grape panel.
- Previews: `vfxpreview.py sheet ... --light sky|dim|#hex`; `fxmeasure.py --plate sky|dim`.

## 3. Library shape to Candy shape

| Library shape | Candy texture | Generator |
|---|---|---|
| hot core, speck | sugar dot | soft.sugar_dot |
| glow | cel halo behind the icon only | soft.halo |
| needle glint | needle twinkle | line.needle_twinkle |
| ink star | chubby candy star | line.candy_star, sticker.candy_star |
| spark | sugar streak | line.sugar_streak |
| smoke | sugar puff (pale body, never grey) | soft.puff_pop, soft.puff_decay |
| flame | floss billow (never amber, orange or peach: that is fire) | soft.floss_loop, soft.floss_tongue |
| thorny shockwave | frosting ring with scallops | sticker.frosting_ring, sticker.pop_ring |
| slash | ribbon swoosh (the dice spin-up only) | line.ribbon_swoosh |
| lightning | sugar crackle (Mythic only, <= 0.2 s, <= 2 bursts) | line.sugar_crackle |
| shard, crack, rock, debris | **removed**: sprinkles, rounded confetti, mini hearts, gumdrops, wrapped candy | sticker bits |
| black twin, impact frame | a darkest-shade twin; no impact frame | sidecar `twin` |
| wind | a faint rising swirl, or nothing | line.swirl |

Rounded tips, round lobes, jelly weight. Bits never crack. `sticker.shard` is not for Candy.

## 4. Light and near-white

- Colour-carrying textures are drawn for LightEmission 0-0.3. Only tiny glints, a highlight twin and a
  hot core take LE 0.5-1 (compose U6.6). A halo ships LE 0.5-0.7.
- A cream or white **body** is near-white on the sky: pale bodies keep one channel <= 230.
- Gold or pink drawn for LE >= 1 turns white on the sky; draw the colour opaque instead.

## 5. Candy pitfalls for textures

1. Hue-only contrast fails on the pastel sky: add the dark edge.
2. Grey puffs are mud; a black twin is soot.
3. A rim that reads on the proof sheet vanishes in the game: size it (PX.rimPx).
4. **Soot the other way**: a stroke or bit that is mostly ink loses its tier colour (round 3:
   `family-line.md` 12, `family-sticker.md` 10).
5. A halo wash does nothing on pastel: halos go behind the icon, over the dim.
6. A rainbow across one particle's life breaks the one-stop rule.
7. Anything that resembles the rejected v1 pack (`boards/v1-rejected.png`) is replaced.

## 6. Drawing for another style

Every family builds tint sheets, and the soft family also takes any `#RRGGBB` as `tier`, so the
families work outside Candy. For a new style:

1. Take its tokens from its own DESIGN.md (source and licence kept). Build tint sheets and tint in the
   card (the baked ink stays dark under any tint); soft textures may bake a body as `#RRGGBB`. The
   line and sticker families refuse `#RRGGBB`: a colour-baked rim in a new style is a generator
   request.
2. Name its ink (its darkest neutral, not #000000 unless the style is black-inked on purpose) and tint
   twins and rim layers with it.
3. Capture its own backdrop plates at the gameplay camera and judge R1 and R2 on them
   (`fxmeasure.py --plate` takes a file). Until then report "plates: Candy stand-in".
4. Pick shapes from its own vocabulary: `sticker.shard` exists for styles that break things.
5. List every Candy-only choice you changed in the report.
