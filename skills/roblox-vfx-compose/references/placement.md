# Placement: hosts, attachments, orientations, anchors and the camera

Where the particles are born and which way they face. Placement is written as numbers in the
recipe (`host`, `parts`, `attachments`), never as prose or proxy keys. Rule ids are fxlint's.
Tags: [M] measured in the library's saved properties, [M Studio] read in Studio on 2026-09-29,
[S] seen on a capture, [E] engine fact, [I] inferred, [Choice] our decision ([I] and [Choice] are
provisional).

## Contents

1. Host patterns
2. Attachments
3. Orientations: how pros aim (Studio read)
4. Character and object anchors
5. Diagrams
6. Rules per effect family
7. Part volumes and area effects
8. The camera and flat cards (U11)
9. Solids, keep-outs and clearances
10. Scale and moving anchors
11. Starter cards the orientation read contradicts
12. Fitting a scene: what stands there, the free band, slots and places

## 1. Host patterns

| Pattern | When | How |
|---|---|---|
| **FxHost Part** | an effect at a world point (a prop, the altar dice, a pickup) | an invisible Part 1 x 1 x 1, Anchored, Transparency 1, CanCollide / CanQuery / CanTouch false, CastShadow false, Massless, at the anchor (`host.cframe` relative to it); pre-aimed attachments on it |
| **Rig part** | a character or pet effect | the existing Torso, HumanoidRootPart, Head or PetRoot (`existing: true`, `bind` at play time); layers LockedToPart |
| **Emission volume Part** | particles born over an area or a rim | an invisible Part sized to the volume (U4.6: host / drawn width 0.6-4.5); the Shape fills it |
| **Camera-facing rig** | a flat arrangement that must face the viewer (a crown of glints, a UI-like fan in the world) | `host.facing: "camera"`: the host takes `CFrame.new(anchor) * camera.CFrame.Rotation` at fire time, so local +X is screen right, +Y screen up and +Z toward the camera. Never `CFrame.lookAt(anchor, cameraPos)`: its +X is screen left and mirrors every angle (red run b2) |
| **Follow anchor** | a moving target (a pet billboard, a running character, an enemy a shot just hit: `audio-vfx/references/projectile-hits.md`) | `anchor.kind: "follow"` with `scaleFrom: popScale` and `modes`; FxPlayer follows it from one RenderStepped connection and scales by `popScale`. With `host.facing` `"camera"` or `"world"` it copies the anchor's position only, so a spinning anchor does not spin the effect (U9.4) |
| **UI host** | a 2D burst | a Frame or CanvasGroup sized in H (`sizeH`), ZIndex numeric against the other UI (`types/ui.md`) |

## 2. Attachments

- **G2**: every attachment has a numeric `pos` in its parent's frame, `axis {Axis, SecondaryAxis}`,
  `front` (= SecondaryAxis x Axis), `up` (= SecondaryAxis) and a tag. The parent is a BasePart in the
  recipe. A Model (no PrimaryPart, no position), a Folder or another Attachment is refused by the
  builder (exit 3; red run b4).
- **Identity** is Axis +X, SecondaryAxis +Y, so Front -Z and Up +Y. The Studio read (section 3) shows
  identity is the pro default: write it on purpose, tagged `[M Studio] identity`, not as a fallback.
- **U9.1 rotated parents**: under a rotated parent (the Candy altar base is a cylinder at Orientation
  (0, 0, 90)) a local position lands somewhere else (red run b1 landed 10 studs off). Write
  `world: true` and give `pos` in the anchor frame; the builder sets WorldCFrame. G2 flags a rotated
  parent without it.
- **U9.2 one attachment per beat group**: layers that fire together share one attachment (a median
  of 2 layers per group) [M]. Aim by turning the attachment or the host, not the emitter (U8.5, E13).
  Never re-aim or move one attachment between `:Emit` calls in the same frame: use fixed, pre-aimed
  attachments (red run b4 re-aimed one attachment 12 times).
- **U9.5 slots for a few large sprites**: 2-8 sprites of Size >= 1.0 (0.4 H drawn) are placed, not
  thrown. Each gets its own attachment (`parent: [Slot1, Slot2, ...]`, `EmitCount` 1, Speed 0-3,
  SpreadAngle 0): chance stacks thrown sprites or drops one on the subject. Slots sit at even
  angles round the subject (360 / n), at the radius the throw would have rested at (Speed / Drag),
  outside the solid's silhouette + half a sprite. Two slots whose sprites overlap on screen take
  different depths: step the attachment's z (or ZOffset) by 0.05-0.1 per slot, so the draw order
  never flips. Nine or more sprites, or sprites under Size 0.75, may stay thrown.
- **Handedness**: the host frame decides left and right. Library names count from the viewer: the
  frame aura's `Left` sits at +X [M Studio]. A mirrored pair is two attachments whose axes are mirrored
  in the host frame; "a particle cannot be mirrored" is never a reason.

## 3. Orientations: how pros aim (Studio read)

Read in Studio on 2026-09-29 over the 71 units the props study lists: 134 VFX attachments (an
attachment counts when it holds an emitter, beam, trail, decal or light, or a beam or trail uses it)
[M Studio].

**O1. Author at identity; turn the host or the whole effect to aim.** 99 of 134 attachments (74 %)
have local Orientation (0, 0, 0). The 35 turned ones sit in 9 units, each for one of the jobs in O3.
27 of 71 unit roots are turned as a whole instead: 13 exactly 180 deg about Y (plus one at
(90, 180, 0)), 4 kit units 90 deg, the rest single cases. So: emitters sit on unrotated attachments;
the effect is authored facing -Z (the character's front) and the placement (host `cframe`, anchor,
`facing`) turns it.

**O2. A vertical version is the horizontal one rolled 90 deg**, not a re-authored effect (a pro
slash unit ships as (0, 180, 0) and its vertical sibling as (0, 180, -90)) [M Studio].

**O3. The only reasons to turn an attachment** [M Studio]:

| Job | Measured setup | Rule |
|---|---|---|
| Beam crescent, method 1 | end A (0, 90, 0), Axis (0, 0, -1); end B (0, -90, 0), Axis (0, 0, +1); CurveSize (9.14, 9.14) both ends; FaceCamera true | antiparallel end Axes, one CurveSize sign (`beams-trails.md` 1) |
| Beam crescent, method 2 | both ends (0, -90, 0), Axis (0, 0, +1), 14.04 apart; CurveSize (-9.83, 8.43) and (-9.13, 9.83) | parallel end Axes, opposite signs; both methods appear in one pro unit |
| Beam ring from two arcs | two identity attachments at (0, -2.5, +-3.75) under the root; beam 1 runs 1 -> 2 at (-5, 5), beam 2 runs 2 -> 1 at (5, -5); FaceCamera false | two beams between the same two points close an oval ring at the feet |
| Circle from quarter arcs | a plate Part 0 x 7 x 7 turned Z 90 in the world (it lies flat); 4 rim beams between attachments 3.5 from the centre, 90 deg apart, each end turned so its X runs along the tangent; CurveSize (0, -3.5); FaceCamera false | a ring from 4 beams needs tangent Axes and CurveSize1 = -radius on one end; a light column is one straight FaceCamera beam from the centre along the plate normal |
| Card laid flat | attachment (-90, 0, 0) or (90, 0, 0): Look points down or up | a floor card turns its attachment +-90 about X, or turns the host plate |
| Hit faces back at the strike | hit attachment (0, 180, 0) at z -4.54 while the swing attachment is identity at z +0.13 | the impact point sits 4.5 studs (0.9 H) down the strike line, turned 180 deg to face the swing |
| Toe-in of a pair | side pairs yaw +12.3 / -9.8 deg (at x -5.59 / +6.11) and -21.2 / +21.2 deg (at x 6.61 / 8.00) | paired side elements turn 10-21 deg toward the centre line; never parallel |
| Aimed strip end | an attachment pitched 20 deg at z -6.5 on an 18-stud strip | a spray at a strip end tilts 20 deg up |
| Hand-placed lightning | a hub attachment at the feet, six fork ends at 4-7 studs each turned by hand; CurveSize pairs of mixed sign, e.g. (2.87, -3.69), (-2.05, -6.14), (0.41, 0) | bolts fork from one hub; uneven CurveSizes of mixed sign make the kinks; the rotations are artistic, not a rule |

**O4. Anchor offsets** [M Studio]:
- **Ground**: a flat particle card's attachment floats **0.5 above the floor surface** (two units,
  0.53 each), or sits at the feet line; three units put it 0.1 under a 1-stud host's bottom face.
- **Chest**: 0.2-0.3 in front of the torso surface (0.22 and 0.27).
- **Face**: 0.1 in front of the face (a 1-deep head, attachment at z -0.6).
- **Sphere or object**: on the surface (z -3.4 on a 3.4 sphere) and 1.25 in front of it; top and
  bottom poles (+-2 on a 4-stud sphere); a crown 0.09 under the top.
- **Twinkle plates** carry no attachment: the emitters sit on a 4 x 1 x 2 part, so the part's volume
  is the emission volume.
- **Trail width** runs along the attachment pair: a projectile trail's two attachments at x +-2.58
  make a 5.16-stud horizontal ribbon.
- **Upright facing** (FacingCameraWorldUp) uses world +Y on every unit read; all such attachments
  are identity.

Still open after the read (`studio-checks.md`): the sign in P2 = P3 - A1.WorldAxis x CurveSize1
(E19, needs a render) and why Inward + Bottom rings rise in the tornado unit (needs a capture).

## 4. Character and object anchors

Offsets from the HumanoidRootPart or Torso centre (3 studs above the ground for R6) [M]:

| Anchor | Offset | Notes |
|---|---|---|
| ground | y -2.5 to -3.25 (-3 = the floor for R6) | flat cards 0.5 above the floor surface (O4) |
| body centre | (0, 0, 0) | 59 % of library attachments |
| chest-front hit | z -0.72 to -0.77, y 0 to 0.26 | 0.2-0.3 in front of the chest face; -Z is the torso's front |
| head accent | Head z -0.6 | 0.1 in front of the face, at the head's upper corner |
| crown | y +3 to +5 | frame pieces over the head |
| flanks | x +-4.5, y +0.5 | frame pieces beside the body (>= 0.9 H to the side, L4); straight FaceCamera beams from each flank to (0, 5, 0) make an inverted V around the body |
| swing / hit | swing z +0.128; hit z -4.54 (0.9 H ahead), turned (0, 180, 0) | a slash split by position plus one 100 ms delay |
| follow-through | z -10.143 (2 H ahead), EmitDelay 0.05 | |
| side crescents | x -5.593 / +6.113, toed in 10-21 deg | |
| object crown | (0, 1.66, 0) on a 3.5-stud object | pet and object auras |
| blade host | a 1.37 x 13.631 x 1.37 rod Part along the slash chord, unrotated | glints born along the blade |

Style anchors (the Candy altar, its cameras, billboards and the pet pop modes) are in `candy.md` 3.

## 5. Diagrams

**Character: where each role sits** (side view, the character faces -Z).

```
                 * glint (Z +2..+4, <= 0.1 H)        crown y +3..+5
        .-.  <-- head accent, Head z -0.6 (0.1 in front of the face)
       ( o )
  [flank]  |=====|  back glow Z <= -1 (0.6-0.9 H)     flanks x +-4.5, y +0.5
  x -4.5   |#####|--* hit att z -0.77 (0.27 in front of the chest)
           |#####|  body layers >= 0.1 H at Z <= -1 (U5.4)
            |   |
  ====[ ground card 0.5 above the floor; flat only if the camera is >= 25 deg above ]====
```

**A world burst at a point** (FxHost at the anchor; one attachment per beat group).

```
      camera ---->                    FxHost (1x1x1, invisible, anchored) at the anchor
                        ring (hero)   RewardAtt (0,0,0) identity: Front -Z, Up +Y
                     .-~~~~~~~-.         layers: ring EC 1 @0 ms, bits EC 8 @100 ms, glints EC 5 @300 ms
          bits  *   (  ( dice )  )  *   Z ladder: bits < ring < glints, steps of 1 (U5.2),
                     '-._____.-'          all above the solid's reach toward the camera (U5.5)
```

**A slash: swing, then a hit that faces back** (top view, the strike runs along -Z).

```
   swing att (0,0,+0.13) identity          hit att (0,0,-4.54) turned (0,180,0)
        |====== crescent sweep ======>  *  <- faces back toward the swing
        side crescents at x -5.6 / +6.1, toed in 10-21 deg toward the centre line
```

**A Part volume with a Disc rim** (streaks rising from a ring, no script).

```
   plate Part 5 x 0.5 x 5, Transparency 1        |  |  |  |       VelocityParallel, Speed 50
   Shape Disc, ShapeStyle Surface,            |  ||  |  ||  |
   ShapePartial 1, EmissionDirection Top     (================)   <- rim radius 2.5 (half the plate)
```

**A flat card against the camera** (U11).

```
  camera                       angle >= 25 deg: a VelocityPerpendicular ring reads as a ring
     \  pitch                   angle <  25 deg: it reads as a line: add a FacingCamera twin at 0.94x
      \                          (opacity 0.6), use the facing trio, tilt a loop 10 deg or a mesh ring
       \__________              20 deg, or make it FacingCamera
   ====(===ring===)====  ground plane
```

## 6. Rules per effect family

| Family | Placement rules |
|---|---|
| Bursts at a contact (`burst.hit`, `burst.slashhit`) | an attachment 0.2-0.3 studs in front of the contact face, never the body centre; a hit down a strike line turned 180 deg to face back (O3); one beat group per attachment |
| Reward and pop bursts (`burst.reward`, `burst.pop`, `burst.explosion`) | one attachment at the reward point on an FxHost (or the Torso for a player buff); centred on a prize, the burst hollows out by 200 ms (a ring, a donut, a puff eroding from the centre) and the prize is >= 70 % visible after 250 ms (L4). Pieces thrown from a point inside a solid can never rest outside it: start them at its edge (two side fans, or a shell Part with Surface + Outward) so rest >= silhouette + half a sprite. On a named scene, fit it first (section 12) |
| Ground (`burst.ground`, `ground.T1`-`T7`) | the attachment at the ground anchor: pro cards 0.5 above the floor surface (O4), the Candy altar's `altar.ground_fx` 0.05 above its ground (`candy.md` 3); flat only where the camera is >= 25 deg above the plane; ring inner radius >= 1.2 x the footprint it surrounds |
| Body loops (`body.*`) | one emitter per body part (Box volume = the limb), Z <= -1 for >= 0.1 H layers; frame pieces beside (>= 0.9 H), above (>= 0.5 H over the head) or at the feet; enclosures are rims or hairlines <= 4 % of the diameter with >= 70 % of the interior clear |
| Object and pet auras (`body.pet_aura`) | a centre attachment on the object's root, the crown at (0, 1.66, 0) for a 3.5-stud object; ring behind the object (FacingCamera, Z -0.5), never a flat ring on a pedestal seen at a low pitch (red run b3: 14.5 deg, a 2.5 px band) |
| Charge and gathers (`energy.charge`, `body.hold`) | Size -> 0 at the core point, or a negative-Speed Part surface (U3.4b); the core <= 1 stud drawn and it ends exactly on the hit frame. Gates (the attachments the movers start from) stand all round the core, outside the solid: the largest empty sector between two gates is <= 120 deg, and each mover travels 0.8-1.3 x its way to the core under both Drag readings (U3.4c). Three gates on one side read as a spray, not a gather |
| Beams and trails | both end attachments with axes set first (O3 and the sign rule, `beams-trails.md`); trails on two attachments whose gap is the width |
| Elements (`element.*`) | fire bodies upright (FacingCameraWorldUp or FacingCamera); smoke puffs at the contact with an outward Speed and Drag; water crowns on a Disc at the surface |
| Meshes (`mesh.*`) | the mesh frame on one anchor attachment; tilt a flat mesh ring 20 deg toward a low camera; a covering shell is gone before the reward shows (M12, `composition.md` 6) |
| UI (`ui.*`) | a Frame centred on the icon; every element behind the card and outside the odds text, HUD and buttons (gap >= 12 px at 1080p, >= 4 px on a phone: the UI spacing rule). A layer under the card (ZIndex below it) may pass behind the card's own text: the card covers it. Rays are sized from the hero, not from the text: their rim shows >= 0.6 H past the hero's edge, inside the 3.2 H holder (the counter sheet >= 0.45 H). Over the dim the first ray sheet holds opacity 0.6-0.7 and the counter sheet <= 0.5; over the bright world a held ray stays <= 0.3 (card `ui.rays/candy`) |

The per-type stacks, diagrams and timelines are in `types/*.md`.

## 7. Part volumes and area effects

| Setup | Result |
|---|---|
| Box, Volume on a Part (88.7 % of shapes) | uniform birth inside the box; the part's rotation turns the shape |
| Disc, Surface, ShapePartial 1 on a 5 x 0.5 x 5 plate | streaks rising from a rim ring of radius 2.5 [S] |
| Disc, Surface, ShapePartial 0 | rim pillars |
| Disc, Volume, ShapePartial 1 | a filled disc |
| Disc or Sphere on an Attachment | E3 open: list E3 in `unknowns`, or re-host on a Part (U8.2) |
| Emitters on a small plate part, no attachment | the part's volume is the emission volume (twinkle plates, O4) |

- **U8.7 area effects**: an invisible Part with Box Volume sized to the area (28 x 0.001 x 28 for a
  floor, 28 x 20 x 28 for a volume) [M]; keep calm density at 0.6-3.2 live per 100 studs^2.
- Which Part axis a Disc lies across is still a Studio check (`studio-checks.md` SC.3); the 5 x 0.5 x
  5 plate shows the thin axis as the disc normal on its capture [S].

## 8. The camera and flat cards (U11)

- Name the camera the effect is judged from in `camera` (CameraRoll, booth_wide, booth_close, or a
  full `{pos, lookAt, fovDeg}`). `fxlint --write` stores every flat card's, trail plane's and beam
  plane's camera-to-plane angle in `derived.planes`.
- A flat card shows sin(pitch) of its height: at 15 deg, 0.26 [S]. A flat shape reads only when the
  camera is >= 25 deg above its plane [S][Choice].
- Below 25 deg, never a pure flat card: a burst keeps a FacingCamera twin at 0.94x and opacity 0.6,
  or the facing trio; a loop tilts the ring 10 deg [Choice, Studio check CAM.2]; a mesh ring tilts
  20 deg; otherwise use FacingCamera. A card that keeps its flat ring with a twin carries a U11
  waiver naming the twin.
- Pixel scale: 504 / distance px per stud at 1280 x 706 and FOV 70; 257 / distance on phone_small
  (640 x 360). At 22.5 studs that is 22.4 px per stud desktop, 11.4 on phone_small [E].

## 9. Solids, keep-outs and clearances

- **Solids** (`solids` block): an opaque object the effect is born in or around (a dice, a prop, a
  pet body). U5.5: every layer born inside draws at Z >= the solid's reach toward the camera + 0.5,
  or its particles hide inside (the altar dice: 4.3). L4: the effect frames the solid (section 12).
  fxlint runs both only when the block exists: declare every solid the brief names. A named scene
  (`candy.md` 3) adds its own solid. The sim draws declared solids.
- **Keep-outs** (`keepouts` block): regions a layer must stay out of (the reward, a sign, a
  billboard) or inside (`contain: true`, a stage top). fxlint checks them at 2 x Size (U0.1).
- **Clearances** are always judged at the drawn width (2 x Size), in H, next to the recipe.
- On screen, nothing covers the reward, the odds text or the HUD: a keep-out plus the capture check
  (`checks.md` 6).

## 10. Scale and moving anchors

- **U4.3**: one factor s scales Size keys, Speed, Acceleration, attachment and mesh offsets, mesh
  sizes, beam widths and CurveSize; Lifetime, Drag, Rotation, RotSpeed, Rate, key times, colour,
  LightEmission and Brightness stay. `scale.referenceStuds` names the reference (the character H = 5,
  or the largest drawn layer).
- FxPlayer's `popScale` option applies s at play time (a billboard shrunk to 0.6 plays its effect at
  0.6).
- A moving anchor: `anchor.kind: "follow"` (or `play(..., {follow = true})`); layers on it are
  LockedToPart (U3.6). An anchor that also spins or tumbles takes `host.facing` `"camera"` or
  `"world"`, so the effect rides its position and keeps its own up (U9.4). A world host at the
  anchor's rest position is left behind when the anchor hops.

## 11. Starter cards the orientation read contradicts

The cards were built before the read and still tag 154 attachments "[needs Studio read] fallback:
identity". Read those tags as `[M Studio] identity`, except where the read measured a turn. Until the
cards are rebuilt, a copy of one of these fixes the axes itself (a `fixes` entry, rule U9.3 or U11)
and checks the look in the sim against the named board:

| Card | Attachment | Card value | Measured |
|---|---|---|---|
| `energy.beam/pro_crescent` | Left, Right | Axis +X and -X (antiparallel along X) | (0, 90, 0) Axis (0, 0, -1) and (0, -90, 0) Axis (0, 0, +1): antiparallel along Z (board `02-slash-beam-crescents.png`) |
| `energy.beam/pro_crescent_timed` | Attach_0A, Attach_1A | identity | both (0, -90, 0), Axis (0, 0, +1) |
| `burst.slashhit/pro`, `energy.slash/pro` | Hit | identity | (0, 180, 0): faces back at the swing (board `08-slash-swing-then-hit.png`) |
| `ground.T3/pro` | host Plate; Attachment#1; Rim1-4 | plate unrotated; identity | plate turned Z 90 in the world; centre (0, 0, -90); rim ends turned to tangent Axes |
| `ground.guide/pro_path` | thirdarrow1-4; part Thing | identity; Thing a 1 x 1 x 1 placeholder Part | (90, 0, 0), laid flat; Thing is a template, not a BasePart (the arrows only count once cloned into a part) |
| `ground.T6/pro` | StripAtt | identity | pitched 20 deg |

Confirmed by the read (tag them [M Studio]): the frame-aura flanks and top (`body.anchor_aura/pro`),
the ring beam ends (`energy.beam/pro_ring`), the column ends (`ground.T5/pro`) and the pad beam's far
end 32.875 under its start (`ground.guide/pro`).

## 12. Fitting a scene: what stands there, the free band, slots and places

A starter card is built in empty space, so it lints clean in `templates/` and prints its scene rows
as N/A. The copy is fitted to what stands at the anchor **before** any property is tuned. Five
steps, in order; each ends on lint rows.

1. **List what stands at the anchor** (from the brief and the style file's scene table, `candy.md`
   3). Write it into the recipe: the solid (`solids`), how the anchor moves (`anchor.kind: "follow"`,
   `host.facing`), the tags, signs and HUD round it (`keepouts`, `anchor.freeBand`), and every effect
   that already plays there (`existing`, each `removed`, `replaced` or `paused`; a pause is a step
   in the firing contract). *Rows: U9.4, X1.*
2. **The free band limits the hero's height. It never shrinks the tier** (X5, K6). The free band
   is the room under and over the anchor that holds no tag, sign or HUD. fxlint measures each
   layer's ink as its attachment's y minus / plus (peak Size x `texture.visibleFrac` x
   `texture.ink.down` / `.up`), plus its movers' reach, and prints "ink from a to b studs of the
   anchor". A flat card (`VelocityPerpendicular`) is measured as the ellipse it shows.
   **K6**: from Rare up the hero element keeps its tier's width, measured from its leftmost to its
   rightmost ink over every part and slot (the style's floors: `candy.md` 2). A hero taller than
   the band keeps that width by changing its shape, in this order:
   - **a hero in parts**: a centre piece that fits the band (Size <= half the band's height, / 1.08
     with a 1.08 x twin) plus mirrored wings beside the solid. Each wing is its own layer with
     `partOf: "<hero>"`, on a side attachment mirrored by the attachment's Axis; K6, U12.1, U12.2
     and R3 count the element once. Where the band lies wholly over the solid's face (the altar
     dice), the sides are the only free room: the tier's size goes sideways;
   - **a wide low sheet**: ink on one side or in a low arc (`texture.ink.up` / `.down` under 1,
     copied from the art sidecar's `placement` block): an upper arc or a crown over the solid. The
     kit has none: ask roblox-vfx-art for a `kit.x.*` shape, and report NOT RUN until it exists;
   - **a flat ring tilted to the view**: `Orientation: VelocityPerpendicular` on an attachment
     tilted until U11 reads 25-30 deg. It draws 2 x Size wide and 2 x Size x sin(angle) tall. Round
     a solid that turns, its radius clears the solid's sweep, or the corners slice it;
   - **supports sent sideways**: side fans and slots add ink and extent; they are not hero width.

   A smaller sprite on a raised attachment is the whole answer only where K6 has no floor (Press,
   Common) or the floor is met (Rare: 0.9 H). **If no shape passes X5, K6 and L4 together, stop and
   report the conflict with the three numbers.** Never: a smaller hero at a rarer tier, a smaller
   keep-out, "the tag draws over it", or the tier cap as the reason for a size.
   A style may give a scene a **brief band** for a layer whose whole visible life ends early (the
   altar dice: in the reward burst at R only, gone by 600 ms of effect time with Lifetime max /
   TimeScale, top +8.5 over the signs; `candy.md` 3): a short burst may stand tall, a lasting layer
   or a build-up may not. The band's floor never moves.
   *Rows: X5 free band, per layer (each names its band); K6 hero width, elements, particles, each
   tier steps up; with `--metrics`, K6 ink at the peak.*
3. **Frame the solid** (L4). After 200 ms a centred sprite covers <= 30 % of the solid: its hole
   (`texture.hole` x Size) reaches the silhouette, or it sits clear of the solid, or it is behind
   (Z <= 0). Thrown pieces rest at silhouette + half a sprite or further under the shorter Drag
   reading: no Speed does that from a point inside the solid, so start them at its edge (fans) or on
   a shell Part round it. A loop never sits on the solid's faces: put it on the edges or round it.
   Layers born inside the solid take the scene's Z ladder (U5.5). **L4b**: a hero drawn behind the
   solid (Z <= 0) shows >= 0.5 studs past its silhouette on a side (the band that shows is what
   counts, not the Size); a sprite of Size <= 1 that stays put beside a solid that turns stands at
   >= the solid's `sweep` + the sprite's half width from its centre, or in front of it (Z >= the
   U5.5 limit). The altar dice sweeps 3.45 studs: twinkles "beside" it at 3.2 are sliced by its
   corners every turn. *Rows: L4, L4b, U5.5.*
4. **Place the few, throw the many** (U9.5, section 2). 2-8 large sprites take slots beside the
   solid and inside the band; overlapping slots take a depth step. *Row: U9.5.*
5. **Check every place and tier the anchor takes** (X5 places). A billboard anchor that each
   screen may move or shrink (`candy.md` 3: PetPop `above`, `lowered`, `shrunk`, `beside`) lists its
   places in `anchor.modes`; fxlint checks the reach past the canvas per place and side. A side
   that a place puts against a tag or the top bar has **no room at all** (<= 0 studs past the
   canvas): the screen builds that place at the minimum gap already. Three ways to fit:
   - keep that side inside the canvas in every place;
   - give a layer `places: ["above", "shrunk"]` and add a second layer (or slot set) for the tight
     places; the caller passes `opts.place`, and FxPlayer plays only the layers of that place
     (`firing-runtime.md` 6). Sim each place: `--place lowered`;
   - drop a place from `modes` and say in the report that the effect does not play there.

   An anchor that exists only at some tiers says so (`meta.tiers`: the PetPop is Legendary and
   Mythic only). A tier-less recipe takes the lowest tier's caps (350 ms, 0 % white), which force
   cuts and tints the effect does not need. The runtime anchor may be the BillboardGui itself.
   *Rows: X5 place, X5 the anchor's tiers.*

Then tune properties (`properties.md`). A property fix that breaks a scene row is undone, not
waived: the scene does not move.

```
   free band of the altar dice at R (follow anchor)        slots and fans round a solid

  +7.18 ------------------------   brief band top (burst, gone by 600 ms; covers the sign)
        ROLL sign text                                         s2        s5
  +2.78 ------------------------   band top               s1    +------+    s4
        wing ( centre piece ) wing                        fan <-| dice |-> fan
        <---- K6: the tier's width ---->                   s3   +------+    s6
    0   - - - - dice centre - - -                          slots: outside the sweep + half a
   -0.5 ------------------------   band bottom            sprite, inside the band, each at its
        RollTag (the roller's odds)                        own depth step
```
