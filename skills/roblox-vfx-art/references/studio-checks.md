# Studio checks, approvals and open items (texture side)

Everything this skill believes but has not seen in the engine, with the fallback to use until it is
read; then the approvals only the user gives; then what is still open in the tools and the kit.
**This skill never drives Studio and never uploads.** The lead runs these reads in a test place. A
report lists the ids its texture leans on under `Open items`.

Ids: `S7.n`, `E n` and `Q2` are the same checks as in roblox-vfx-compose
(`roblox-vfx-compose/references/studio-checks.md`), so one read answers both skills. `Q1`, `Q3`-`Q12`
are texture-only checks kept from our engine research. `O.n`, `GAP.n`, `TR.n` and `D.n` are this
file's own lists (compose's `G13` is a gate, not a gap).

## Contents
1. Checks shared with roblox-vfx-compose
2. Orientations still to be read
3. Texture-only checks
4. Approvals the user gives
5. Open items: generator gaps, tool requests, decisions waiting
6. What nobody has seen yet

## 1. Checks shared with roblox-vfx-compose

| Id | Check | What it changes here | Fallback until read |
|---|---|---|---|
| S7.2 | Drawn width = 2 x Size (a Size-1 square beside a 1-stud part) | every px number: rim plan, PX.rimPx, R1 scale | judge at 2 x |
| S7.3 / E12 | Frame cross-fade; does a frame-blend switch exist? | how much neighbouring frames must overlap | draw for cross-fade (PX.T5.iou >= 0.15) |
| S7.4 / E9 | FlipbookFramerate 0 + StartRandom = one static cell per particle; OneShot ignores FlipbookFramerate | variant sheets (bits, star poses); PX.T6.fps | the variant set-up as written |
| S7.7 | Brightness on LE 0 coloured layers, per tier tint | whether baked bodies keep their saturation | bodies drawn for Br 1-2 |
| S7.10 | Loaded textures: PreloadAsync removes soft first views | which captures may be judged | judge only captures logged as loaded |
| S7.12 | Cost of several animated UI sheets on phone_small | UI burst sheets | list the animated UI sheets in the report |
| S7.14-S7.18 | Captures still missing, among them close atlases at >= 256 px per cell | PX.T1.edgeRise 2 % is [Choice] until they exist | the gate stands as written |
| S7.19 | R1 mode B outline >= 0.60 on our own first captures | R1 and R1.frames | the gate stands as written |
| S7.20 | A 2 px dark edge at gameplay still reads on phone_small | the rim plan; phone px is printed, not judged | report the phone px |

## 2. Orientations still to be read

| Id | Orientation question | We draw | Fallback until read |
|---|---|---|---|
| S7.5 / E2 | VelocityParallel: which texture axis follows the velocity? | streaks, comets and wisps long along **+X**; the comet's belly leads toward +X | keep Rotation +-90 available in the card |
| Q2 | Trail and Beam: does U run along the length, and which end is Attachment0? | **Read 2026-10-17: no, V (image Y) runs along the length** of a Beam and of a Trail in motion; V=0 (image top) at a Beam's Attachment0 and at a Trail's head, U=0 on a Trail's Attachment0 edge; strips `axis v` | none: read |
| S7.13 | Flat rings and swirls from the gameplay camera and a typical player camera | rings and swirls face-on | FacingCamera at the altar; VelocityPerpendicular only where the camera is >= 25 deg above the plane |
| O.1 | Rotation sign against the swoosh's sweep (Rotation is positive clockwise [DOC]; the swoosh sweeps counter-clockwise) | sweep CCW, face-on | compose sets the rotation window; check the first capture |
| O.2 | A twin scaled about the particle centre: does a 1.2-1.35x copy ring an off-centre frame evenly? | star centroids on the frame centre | twins only on centred convex shapes |

Resolved (compose `studio-checks.md` 6): FacingCameraWorldUp keeps the texture's +Y up.

## 3. Texture-only checks

| Id | Check | Fallback until read |
|---|---|---|
| Q1 | Transparent-pixel colour: does upload blacken alpha-0 pixels? (one 256 PNG three ways, on a particle and an ImageLabel at 25 %) | always bleed (the generators do); T5 stands |
| Q3 | Effective resolution: does a 2048 or 4096 image render sharper than 1024 on a particle, Beam, Trail, ImageLabel? | 1024 cap (T1) |
| Q4 | Custom flipbook layouts in published clients; crisp frames with blending off | square 2x2, 4x4, 8x8 only |
| Q5 | Low memory: what shows when a client deactivates a flipbook, frame 0 or the whole sheet? | unknown: a pop sheet's frame 0 is a seed; report it for hero sheets |
| Q6 | Loading paths: does a pasted Decal id convert on Texture? Why does a new image id not load in an unpublished place? | H2: decalId recorded, imageId null |
| Q9 | Mip padding: the minimum padding per frame for an 8x8 sheet of 128 px cells at gameplay distance | border ring (T2) and margin 0.96 |
| Q10 | Intermediate LightEmission (0.5): how it blends over an ink edge | dark edges at LE 0 on their own layer |
| Q12 | Tint math: white, 50 % grey and black swatches under one Color at LightInfluence 0 | multiply (matches every capture so far) |

## 4. Approvals the user gives

- **S7.22 Every upload**, one image at a time, each with explicit OK. A rebuilt PNG (new sha1) needs a
  new OK. Until then the report says "uploads waiting for the user's OK" and `recipe2luau.py` exits 3.
- **S7.21 Rarity rim tokens**: Rare #1F4E8C, Mythic #7A1F4E and Common slate #3D4458 are proposals. No
  texture bakes one as final before a DESIGN.md token and the user's OK.
- **[Choice] numbers the lead holds**: the 2 px edge target and PX.rimPx's 1 px floor, twin opacity
  0.5-0.8 (compose U7.3), kit layouts (compose G13), the 60 fps cap, PX.margin 0.96, R1.frames. A maker
  never changes one to pass.

## 5. Open items: generator gaps, tool requests, decisions waiting

**Generator gaps** (a card role no generator can serve as the card plays it; report, do not improvise)

| Id | Role | Gap |
|---|---|---|
| GAP.1 | `kit.ribbon_swoosh.single` | `line.ribbon_swoosh` draws 4x4 only |
| GAP.2 | `kit.candy_bits.sprinkle`, `kit.candy_bits.confetti` | sprinkles and confetti draw 2x2 only |
| GAP.3 | `kit.x.floss_wisp` | cards play 8x8 at Size 1.44-1.61; `line.wisp` draws 4x4 with a minimum Size of 2.75 |
| GAP.4 | `kit.sugar_crackle` | the card's Size 1.5 is under the generator's minimum (about 1.9) |
| GAP.5 | `kit.floss_boil` OneShot at Size 2.0-2.5 | `soft.floss_tongue` is twin-edged there (bakes from about 3.2-3.9) |
| GAP.6 | `kit.needle_twinkle` and `.single` at Size 0.25-0.32 | pass PX.rimPx only with the declared 1.3x twin |
| GAP.7 | `kit.x.bubble_pop`, `kit.x.syrup_splash` | no generator (`sticker.pop_ring` is the nearest shape). `kit.x.ring_band` is drawn by `sticker.frosting_ring layout=None` since 2026-10-02 |
| GAP.8 | `kit.x.ground_crack` | not Candy; no generator |
| GAP.9 | colour-baked rims in a non-Candy style | line and sticker refuse `#RRGGBB` |

**Tool requests** (for whoever owns `scripts/`; this skill only documents them)

| Id | Request |
|---|---|
| TR.1 | `line.sugar_streak` on a tint sheet fails old T5 fringe (spindle 1.69 %, comet 2.50 %); `lens` fails T5 and PX.rimPx. Fix the drawing or decide the gate |
| TR.2 | `measure.py` should read `size_studs` when its default is None, and the pack should carry the sidecar's twin, so `measure.size` and `measure.twin` stop being manual |
| TR.3 | R1.frames (the `gates.md` 7 heredoc) as a tool row; a lower bound on loop motion; a judged phone_small row. (The ink-share row exists since g2r2: PX.ink) |
| TR.4 | Script docstrings still name the temporary study folders as provenance: reword them to PLAYBOOK section ids |
| TR.5 | Twin sidecars in the soft family name a random Lifetime beside a sync rule |

**Decisions waiting for the lead**

| Id | Decision |
|---|---|
| D.1 | soft: erosion sheets under `baked_from`: judge a declared ink band apart from T2, or set a minimum Size for erosion sheets |
| D.2 | line: redraw strokes with thin rims, or accept ink bodies as support only |
| D.3 | line: rays need a pointed tip and a hot core before they can be a hero |
| D.4 | sticker: the round-4 ink-share condition for bits and pop rings (`family-sticker.md` 10) |
| D.5 | all: R1.frames as a gate ([Choice], proposed here) |

## 6. What nobody has seen yet

No texture of any family has been uploaded, seen in Studio, or seen in motion. Every "PASS" in this
skill is a file measurement or a composite on our plates. The first Studio session should read S7.2,
S7.5 and Q2 before anything else: they scale or rotate everything else.
