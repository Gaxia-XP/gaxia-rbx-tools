# Studio checks: open questions, their fallbacks, and approvals

Every engine belief the skill has not verified, with the fallback to use until it is read. A recipe
lists the ones its settings touch in `unknowns` (fxlint derives the E and Q ids and FAILs UNK when
one is missing). These reads run in a small test place or the DEV place, never the live one, and
only when the lead runs Studio: this skill never drives Studio. Ids: E and Q are fxlint's engine
questions; S7.n is PLAYBOOK section 7 item n; SC.n are other checks; CAM.n are Candy camera checks.

## Contents

1. Engine questions (E1-E19, Q2)
2. PLAYBOOK section 7 items (S7.1-S7.20; S7.21-S7.22 are approvals, section 5)
3. Other checks (SC.1-SC.4)
4. Candy camera checks (CAM.1-CAM.6)
5. Approvals the user gives
6. Resolved by the orientation read of 2026-09-29

## 1. Engine questions

| Id | Question | Fallback until read | One test that answers it |
|---|---|---|---|
| E1 | Drag: exponential (reach v0 / Drag) or half-life (1.44 v0 / Drag)? | size every mover under both (U3.3) | one emitter, Speed 20, Drag 5, one particle, capture at 30 fps: stops 4.0 studs out (exp) or 5.8 (half-life) = S7.1 |
| E2 | VelocityParallel: which texture axis follows the velocity? | draw streaks along X, keep Rotation +-90 | one test streak = S7.5 |
| E3 | Is Shape (Disc, Sphere) applied on an Attachment? | if ignored the layer emits from the point: accept it or re-host on a Part | a Disc on an attachment vs on a Part |
| E4 | ShapePartial above 1 | keep the library value; check the rim on the capture | - |
| E5 | Squash mapping (which axis, what scale) | keep the library keys | Squash +1 and -1 on a square texture |
| E6 | TextureLength under TextureMode Stretch | keep TextureLength 1 unless the library sets it | a numbered strip at 1, 2, 0.5 |
| E7 | Negative LightEmission on bright backdrops | pro: keep the library value; Candy bans it | = S7.6 |
| E8 | TimeScale x Rate: does TimeScale slow emission too? | treat TimeScale as slowing motion and life only | Rate 10 at TimeScale 0.5, count births |
| E9 | OneShot fps = frames x TimeScale / Lifetime, FlipbookFramerate ignored? | set FlipbookFramerate to frames x TimeScale / Lifetime, 30 at most: both readings then play alike (U10.5) | = S7.4 |
| E11 | ZOffset units: studs toward the camera? | Z >= the solid's reach toward the camera + 0.5 (the dice: 4.3) | a particle inside a 5-stud cube at Z 2, 3, 4 |
| E12 | Does FlipbookBlendFrames exist? | never sent to the engine (kept in `extra`) | = S7.3 |
| E13 | EmissionDirection frame: the attachment's axes or the parent's? | aim by turning the attachment | Front on a turned attachment under an unturned part |
| E16 | Negative Speed on a Box Surface: gather or leave through the far face? | life ~ half-size / abs(v); else Size -> 0 at the centre | v -40 on a 6.8-stud cube |
| E17 | Inward on an Attachment | treat it as a point burst with a tiny spread | Inward vs Outward on a point |
| E18 | SpreadAngle (180, 180): full sphere or half cone? | the library pair (360, 360) or (-360, 360) | Top at (180, 180), capture from the side |
| E19 | Beam P2 = P3 - A1.WorldAxis x CurveSize1? | set both end axes as the card says and compare the arc | parallel ends at (+5, +5): an S if the minus is right; render, not a property read |
| Q2 | Trail / Beam texture: does U run along the length? | **Read 2026-10-17: no, V runs along a Beam and a moving Trail**; V=0 at a Beam's Attachment0 and a Trail's head; draw along V (`axis v`, art gate H3) | read (below); still unread: Wrap phase on a moving Trail |

(E10 graphics-quality cuts: budget at full quality. E14 Neon swatches = S7.11. E15 the Highlight
limit = S7.8.)

## 2. PLAYBOOK section 7 items

| Id | Check | Fallback until read |
|---|---|---|
| S7.1 | The Drag model (E1) | both readings |
| S7.2 | Drawn width = 2 x Size: a Size-1 square next to a 1-stud part | judge at 2 x; the sim's `--compare` shows 1 x too |
| S7.3 | Frame cross-fade and whether a frame-blend switch exists (E12) | the sim cross-fades; nothing sent |
| S7.4 | FlipbookFramerate 0 + StartRandom shows one random static cell per particle (Loop and PingPong); OneShot ignores FlipbookFramerate (E9) | the variant-sheet setup of `properties.md` 10 |
| S7.5 | The streak axis for VelocityParallel (E2) | along X |
| S7.6 | Negative LightEmission (E7) | not used in Candy |
| S7.7 | Brightness on LE 0 coloured layers: a grid of Br 1-15 x the tier tints on one sheet | bodies at Br 1-2; raise Br only while the sky capture keeps S >= 0.45 |
| S7.8 | `Highlight` outlines (31 at once): look and cost | ink Neon copies 1.1x behind each part |
| S7.9 | Script-timed attributes: FxPlayer emits within one frame (1/30 s) of the plan, cleans up, and costs little with 4 effects at once on phone_small (`FxPlayer.setTestHook`) | the plan as written; report NOT RUN |
| S7.10 | Loaded textures: PreloadAsync removes soft first views; log load status in every capture | judge only captures whose log says loaded (R4) |
| S7.11 | Neon colours in Candy Lighting (E14): a swatch capture per colour (M10) | no Neon colour ships without its swatch |
| S7.12 | UI flipbook cost: several animated ImageLabels on phone_small | no number yet: list the animated UI sheets in the report |
| S7.13 | Flat shapes from the other cameras and a typical player camera (the Mythic hold sigil) | stand it up (FacingCamera) if it reads as a line |
| S7.14-S7.18 | Captures still missing: the style-variant study sheets, the RNG auras on a character, the reveal-ray and sparkle units, close atlases at >= 256 px per cell, the Candy plates at phone_small | reference only; nothing drawn from an uncaptured unit carries [S] |
| S7.19 | R1 mode B's outline >= 0.60 on our own first captures | the gate stands as written |
| S7.20 | The rim sizing: a 2 px dark edge at gameplay still reads on phone_small | the `properties.md` 6 table |

## 3. Other checks

| Id | Check | Fallback until read |
|---|---|---|
| SC.1 | A same-frame `:Emit` after changing an attachment's WorldCFrame (a red-run rig re-aimed one attachment 12 times per frame) | never re-aim between emits: one fixed attachment per beat group (U9.2) |
| SC.2 | The plane of a FaceCamera-false beam: is its normal the attachments' SecondaryAxis? | the sim draws both readings (`BEAMN`); the measured ring at the feet uses identity ends (`beams-trails.md` 2) |
| SC.3 | Which Part axis a Disc lies across (Disc Volume and Surface on a Part) | the sim's reading; check the rim on the capture (`placement.md` 7) |
| SC.4 | Why Inward + Bottom rings rise in the tornado reference | a capture; until then copy the card as authored |

## 4. Candy camera checks

Run on the CameraRoll capture (`candy.md` 3):

| Id | Check |
|---|---|
| CAM.1 | The dice spin plane (about 11 deg to the camera): the spin-up swoosh is FacingCamera |
| CAM.2 | The loop ring tilted 10 deg (the `ground.T2` tease ring) reads as a ring and does not look like it floats |
| CAM.3 | The mesh ring tilted 20 deg |
| CAM.4 | The `ground.T1` facing ring twin at opacity 0.6 |
| CAM.5 | The beam glow ring's plane under the dice |
| CAM.6 | A Disc on the twinkle plate (E3) |

## 5. Approvals the user gives

- **Every image or mesh upload**, one at a time, with explicit OK (S7.22). Until then a build with
  the real manifest exits 3: report "blocked: uploads waiting for the user's OK".
- **Rarity rim tokens** (S7.21): Rare #1F4E8C, Mythic #7A1F4E, Common slate #3D4458 are proposals;
  no texture bakes them before a DESIGN.md token and the user's OK.
- **[Choice] decisions the lead holds**: the Candy caps, U7.3, G13, the heroes per tier (C15); a
  maker never changes them to pass.

## 6. Resolved by the orientation read of 2026-09-29

A read-only property read of the reference library answered these; they are no longer checks
(`placement.md` 3 and 11):

- The axes of the pro cards' attachments: identity [M Studio], except the measured turns listed in
  `placement.md` 11 (crescent beam ends, the slash hit point, the summoning plate and rim ends, the
  path arrows, the aimed strip end).
- Beam crescents (both sign methods), the closed ring at the feet, the quarter-arc circle, the light
  column, the frame V, the column, the pillars, the forked bolt (`beams-trails.md` 2).
- Anchor heights: ground attachments 0.5 above the floor, chest 0.2-0.3 in front, face 0.1 in front;
  the pad beam's far end 32.875 under its start; the path "Thing" is a template, not a BasePart;
  FacingCameraWorldUp up axis +Y; twinkle plates emit from the part's volume.
- Still open from that list: E19 (needs a render) and SC.4 (needs a capture).

**Q2, read 2026-10-17** (a Studio read in the obby place "Free UGC Obby + AFK", plugin 7.13, by the
roblox-dev session):
- Setup: a static horizontal Beam (8 studs, Width 3, FaceCamera, Stretch, TextureLength 1) carrying
  `sugar_streak`, a horizontal streak along image X.
- What showed: the streak rendered as a vertical spindle *across* the beam. Two `line.strand_strip
  axis=v` strips (strands, ribbon) then read along the length.
- So V (image Y) runs along a Beam's length and U across it.

**Q2 ends and Trail, read 2026-10-17** (Tools Development, by the vfx&sfx session; rig and notes in
`vfx&sfx/studio-checks/q2-axis/`):
- Setup: Roblox-owned `rbxasset://textures/rotationArrow.png` (asymmetric) and
  `ui/MenuBar/arrow_up.png` chevrons (tip = image top). Beam: static, FaceCamera, Stretch or Wrap,
  TextureSpeed 0. Trail: in Play, host moved 6 studs/s along +X and then -X, Lifetime 2, Attachment0
  above, Attachment1 below. Captures matched by IoU against all four flips.
- Beam: V=0 (image top) at Attachment0, V=1 at Attachment1 (IoU 0.96); swapping the attachments
  turned the image 180 deg (IoU 0.96).
- Trail in motion: V also runs along the length; V=0 at the head (the newest point), V=1 at the
  tail; U=0 on the Attachment0 edge. Same in both directions (IoU 0.86 / 0.84).
- The sim (`protex/sim.py`) already maps both this way.
- Side fact: Beam.TextureSpeed defaults to 1; setting it to 0 freezes the current offset.
