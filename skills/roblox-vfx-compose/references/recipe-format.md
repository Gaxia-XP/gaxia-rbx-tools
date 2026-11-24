# Recipe format: `gaxia.vfx.recipe/2`

One JSON file describes one effect: its host, attachments, layers, firing and paperwork. The
schema is `scripts/recipe.schema.json`. `fxlint.py` validates it (rows S0 and G1-G13), and
`recipe2luau.py` builds it. Start from a starter card in `templates/`, never from an empty file.

## Contents

1. Top-level blocks
2. `meta`
3. `anchor`, `camera`, `host`, `parts`, `attachments`
4. Layers
5. Value encodings
6. Forbidden proxy keys
7. The firing contract
8. Paperwork blocks: `solids`, `keepouts`, `existing`, `fixes`, `waivers`, `unknowns`
9. Derived blocks: written by the linter, never typed
10. The 13 schema gates (G1-G13)
11. Texture manifests (the build input)

## 1. Top-level blocks

| Block | Required | Content |
|---|---|---|
| `schema` | yes | `"gaxia.vfx.recipe/2"` |
| `meta` | yes | name, type, kind, style, job, class, focal, viewers, event, reduced_motion (section 2) |
| `anchor` | yes | where the effect plays (section 3) |
| `camera` | yes | the named camera it is judged from (`fxcommon.CAMERAS`: CameraRoll, booth_wide, booth_close; `screen` for UI) |
| `host`, `parts` | host yes | the Part (or Frame for UI) that carries the attachments; extra parts |
| `attachments` | yes | numeric position and axes per attachment |
| `layers` | yes | one entry per emitter, beam, trail, mesh, light or UI element |
| `firing` | yes | `{source, contract}`; the contract is section 7 |
| `beats_ms` | cards | the sorted start times in the contract |
| `budget` | cards | `computed` per tier (fxlint `--write` fills it) |
| `scale` | yes | U4.3: `referenceStuds`, `reference`, `s`, `scaleBy_s`, `fixed` |
| `unknowns` | yes | the engine questions the effect depends on, each with a fallback |
| `verify` | yes | capture angles, expected beats, pass thresholds |
| `tiers`, `referenceTier`, `palette` | Candy | per-tier notes, the tier `props` are written for, resolved hex per tier |
| `solids`, `keepouts`, `existing` | when present in the scene | section 8 |
| `fixes`, `waivers` | per variant or per layer | section 8 |
| `derived` | written by fxlint | section 9 |
| `omitted`, `siblingPick`, `placementNotes`, `tierNote`, `extra`, `provenance`, `notes` | optional | notes; nothing in `extra` goes to the engine |

## 2. `meta`

| Field | Values |
|---|---|
| `name` | `^[A-Za-z][A-Za-z0-9_]*$`; the built folder is `ReplicatedStorage.VFX.<name>` |
| `type` | the effect type id, e.g. `burst.reward` (index: `types.md`) |
| `kind` | `burst`, `loop`, `hold`, `ambient`, `ui`, `mesh` |
| `style` | `pro` (library rules only) or `candy` (library rules plus the Candy Night caps, `candy.md`); the schema allows only these two, so another style lints as `pro` and checks its own style rows by hand (`candy.md` 10) |
| `job`, `class` | job: feedback, reward, focal or ambience; class: `ambient`, `feedback`, `reward`, `cinematic` (the class caps, `checks.md` 4). A job that holds anticipation, build-up, wind-up, spin-up, tease or charge is judged by TM4, not TM1: name a build-up as one, whatever its class |
| `focal` | the one hero layer name (U12.1); `null` only for ambience |
| `tiers` | the tiers it plays on; absent = every tier, and the lowest tier's caps apply (T.TIER) |
| `viewers` | `all`, `owner`, `spectators`, `owner_ui` (the per-viewer matrix, `firing-runtime.md` 5) |
| `dim` | true only when the effect is built to play while the dim is up (X4) |
| `event` | `{name, origin, lead_ms?, tierLead_ms?}`; origin `R`, `Rolled`, `hatch`, `loop`, `press`, `trigger`, `reveal`. An anticipation plays at the event - `lead_ms` (300-800); `tierLead_ms` `{Epic: 300, ...}` when the tiers differ (TM4 runs per tier) |
| `reduced_motion` | `off`, `static`, `keep`, `hero_only` |

## 3. `anchor`, `camera`, `host`, `parts`, `attachments`

- **`anchor`** `{kind, ref, pos?, cframe?, follows?, scaleFrom?, modes?, freeBand?}`. Kinds: `world`
  (a named point filled from `fxcommon.ANCHORS`), `part`, `attachment`, `gui`, `follow` (a moving
  anchor such as the altar dice, a pet or a billboard; `scaleFrom: popScale`), `character`.
  - `ref` naming a scene (`altar.dice_centre`, `PetPop`; `fxcommon.SCENES`) switches the scene rows
    on for a copy: the scene's solid, free band, motion and default-look effects (`candy.md` 3).
  - `freeBand` `[down, up]`: studs under and over the anchor that hold no tag, sign or HUD (X5). A
    named scene fills it; write it for any other anchor with something over or under it.
  - `modes`: the places the anchor takes on different screens (PetPop: `above`, `lowered`, `shrunk`,
    `beside`). X5 checks every listed place; a missing list FAILs.
- **`camera`** `{name}` or `{name, pos, lookAt, fovDeg, relative}`. The linter computes every flat
  card's camera-to-plane angle from it (U11).
- **`host`** and each **`parts`** entry: `name`, `class`, `size` (or `sizeH` for UI), `cframe {pos, rot}`
  relative to the anchor, `facing` (`world`, `anchor` or `camera`), Transparency, Anchored,
  CanCollide, CanQuery, CanTouch, CastShadow, Massless, `weld`, `where`, `existing` (a part found by
  name at play time), `motion` (a moving rig).
- **`attachments`**: `name`, `parent` (must be a BasePart in the recipe: G2), `pos [x, y, z]` in the
  parent's frame, `axis {Axis, SecondaryAxis}`, `front` (= SecondaryAxis x Axis), `up`, `axis_tag`,
  `tag`, optional `world: true` (pos is in the anchor frame; the builder sets WorldCFrame: use it
  under a rotated parent), `beat` (its beat group), `tiltDeg`, `note`.

Placement rules and diagrams: `placement.md`.

## 4. Layers

| Key | Content |
|---|---|
| `name`, `role`, `class` | unique name; role text (`properties.md` 2 maps it to a role family; `roleClass` forces one); class `ParticleEmitter`, `Beam`, `Trail`, `MeshPart`, `Part + SpecialMesh`, `Part + Decal`, `Lights`, `Highlight`, `ImageLabel`, `Frame`, `CanvasGroup` |
| `parent` / `a0`, `a1`, `farEnd` | an attachment or part from the tables; beams and trails name both ends and how the far end is known |
| `copies` | identical instances (EmitCount is per copy; the linter prints the total) |
| `places` | `["above", "shrunk"]`: the places of `anchor.modes` this layer plays in (absent = all). X5 checks the layer only there; the builder writes `FxPlaces`, and FxPlayer plays it when `opts.place` is listed |
| `props` | Roblox property names only, encoded as in section 5; a candy layer lists what it left at the Roblox default in `defaults_filled` |
| `attributes` | `EmitCount`, `EmitDelay`, `EmitDelayStep` (a glint tail's slots, TM3), `EmitDuration`, `Duration`, `StartDelay`, `EndDelay`, `Role`, `Viewers`, `Motion`, `Priority` (`firing-runtime.md` 2) |
| `fire` | `{mode}`: `burst`, `loop`, `spurt`, `window`, `tween`, `light`, `ui`, `off` |
| `texture` | `{role, grid, frames, mode, edgeFrames, stroke, stroke_axis, lead_edge, aspect, pivot, edge, readsUnder, visibleFrac, hole, directional, ink}`: what to draw, by kit role, never an id. The last four are placement facts the linter reads; a kit role has them built in (`candy.md` 8), a new sheet copies them from the art sidecar's `placement` block: `visibleFrac` = the share of the half-width the art fills; `hole` = the clear centre as inner radius / half-width, one number or one per frame (L4); `directional` = the art has a lit side, an upright pose or a one-way erosion (U2.6b); `ink` `{left, right, down, up}` = the share of the half-width with ink on each side, 1 to the edge and 0 none (X5: an upper arc has `down: 0`). Two more from the same block: `tint` (false = colour-baked: Color stays white, C5) and `erodes` (true = a OneShot sheet that ends the particle: hold and cut, C5; a kit ring, puff or swoosh has it built in) |
| `rank` | `hero`, `support`, `accent`, `backdrop`, `ambient`, `stage` |
| `twinOf`, `partOf` | a twin or a split part draws with its base layer: one element for U1.1, U12.2 and R3 |
| `tiers`, `tierProps`, `tierAttributes`, `tierCopies`, `ramp`, `propsTier` | per-tier overrides, all numeric and hex |
| `fixes`, `waivers` | section 8 |
| `mesh`, `ui` | a mesh block (class, meshKind, size0/1, cframe0/1, transparency0/1, material, color, tweens, reset, attributes) or a UI track (lifetime_s, sizeKeysH, transparencyKeys, startRotation, spin, delay_s, hold, pulse) |
| `basis`, `src`, `changed`, `tag` | pro cards: the library copy's trace (`changed[]` lists every difference) |
| `extra` | notes; never sent to the engine (FlipbookBlendFrames lives here: E12) |

## 5. Value encodings

| Kind | Encoding |
|---|---|
| NumberSequence (Size, Transparency, Squash, WidthScale) | `[[t, value, envelope], ...]`, t 0..1, first key at 0 and last at 1, at most 20 keys |
| NumberRange (Lifetime, Speed, Rotation, RotSpeed, FlipbookFramerate) | `[min, max]`; a Trail's Lifetime is a number |
| Vector2 (SpreadAngle) | `{"x": X, "y": Y}`: two cone half-angles, copied as authored, never sorted (U8.2b) |
| ColorSequence | `[[t, "#RRGGBB"], ...]` |
| Vector3 (Acceleration, sizes) | `[x, y, z]` |
| CFrame | `{pos: [x, y, z], rot: [rx, ry, rz]}`, degrees, YXZ (the Part.Orientation order) |
| Enums | the exact Roblox item name: `VelocityPerpendicular`, `Grid4x4`, `OneShot` |

## 6. Forbidden proxy keys

The old recipe format used script proxies. The validator and the builder refuse them in `props`:

| Proxy key | The real construct |
|---|---|
| `ShapeSize` | the size of the host Part the emitter sits on (Shape fills its box) |
| `Offset` | an attachment `pos` |
| `SpawnAngles`, `AngleJitter`, `LaunchAngle` | one attachment per aim direction, turned by its axes; SpreadAngle for jitter |
| `SpawnAt`, `EmitAt` | a firing contract step (`t_ms`, layer, action) or an EmitDelay attribute |
| `PlaneRatio` | Orientation `VelocityPerpendicular` plus the attachment's axes |

An old-format file (a `proxy: true` file written by `fxconvert.py to-old`) exists only so the old
restraint checker can read it. Never edit, ship or build one.

## 7. The firing contract

`firing.contract = {steps, cleanup_ms, preload, loop?}`:
- `steps` = ordered `[{t_ms, layer, action, viewers?}]`. Step 1 is always `layer: "*"`, "before the
  trigger: set Enabled = false on every burst layer" (U10.2). Actions: `Emit(n)`, `Enabled = true
  (loop, Rate r)`, a spurt's on and off, a timed beam's on and off, a tween, `stays off`, the pause
  and resume of a `paused` existing effect. A step's `t_ms` equals its layer's EmitDelay (U10.1),
  so it is never negative: an anticipation counts from its own play time, R - `meta.event.lead_ms`.
- `preload` = how the effect is loaded before its first play (R4).
- `cleanup_ms` = max(start + Lifetime.max, tween end, EndDelay) + a margin (the runtime uses 0.2 s).
- `loop` = `{layers, start, stop}` for loops.

## 8. Paperwork blocks

- **`solids`** `[{name, kind: altar_dice | sphere | box, center, radius?, reach?, silhouette?,
  screenHalf?, sweep?, face?}]` (the last three feed L4b and TM4: half its mean width on screen;
  its largest half-width over one turn, for a solid that spins; half a face. A named scene fills
  them): opaque objects the effect sits in or near. U5.5 requires every layer born inside to draw at a
  ZOffset >= the solid's reach toward the camera + 0.5 (the altar dice: 4.3); L4 requires the
  effect to frame it (`silhouette` = the radius it shows on screen; default `radius`, then `reach`).
  Both run only when the solid is declared; a named scene declares its own.
- **`keepouts`** `[{name, kind: box | sphere | disc, center, size | radius, contain?, gap?,
  layers?}]`: regions a layer must stay out of (or inside, `contain: true`). The linter checks them
  at 2 x Size (drawn width, U0.1); the sim measures the gap in px (>= 12 at 1080p, >= 4 on a
  phone). `gap: false` marks a subject the effect frames (the pet inside its aura): the effect may
  touch it and never covers it. A tag, text or HUD never takes `gap: false`.
- **`existing`** `[{name, status: kept | removed | replaced | paused, rank, recipe?}]`: effects
  already on screen in the moment. Kept ones count toward one-hero (U12.1) and the budgets; with a
  `recipe` file the sim draws them. `paused` = off for the moment and back on after it, with a
  contract step that names it. A scene's default-look emitters must be listed, and never kept (X1).
- **`fixes`** `[{prop, from, to, rule, why}]`: every change from the starter card, with the rule it
  serves. A layer's `fixes` sit on the layer; variant-level ones at the top.
- **`waivers`** `[{rule, why}]` (why >= 8 characters): a named exception a rule itself allows (U2.3
  flash, ink and hit cards; a U11 floor ring with a camera-facing twin; the U6.6 cross flare). A
  waiver never loosens a threshold and never covers a Candy cap, a budget or the restraint rule.
- **`unknowns`** `[{id, question, layers, fallback, studioRead?}]`: every engine question the
  settings touch (fxlint derives the needed ids; a missing one FAILs UNK). The list is in
  `studio-checks.md`.

## 9. Derived blocks: written by the linter, never typed

`fxlint.py RECIPE --write` stores in `derived`: drawn widths at 1 x and 2 x Size in studs and H
(U0.1), reach and t90 under both Drag readings per mover (U3.3), camera-to-plane angles (U11),
OneShot fps (U10.5), host / drawn ratios (U4.6), the Z ladder, EmitCount totals; and it refreshes
`budget.computed` and adds any missing auto-derived unknowns. Re-run `--write` after every change.

## 10. The 13 schema gates (G1-G13)

| Gate | Pass when |
|---|---|
| G1 host | the host block is complete |
| G2 attachments | numeric pos, axes, front, up and a tag; every parent is a BasePart in the recipe |
| G3 props | typed as section 5, Roblox names only, no proxy key, required props present |
| G4 strips | beams and trails name `a0`, `a1`, `farEnd`, widths, segments, texture mode, colour, transparency |
| G5 firing | step 1 is the switch-off; `cleanup_ms` set; every step names a real layer |
| G6 scale | `scale.referenceStuds` is a number |
| G7 texture | every particle, beam and trail layer has a texture spec with a kit role |
| G8 tiers | no open rule failure without a fix or waiver; every `budget.computed` row passes |
| G9 mesh | every mesh layer has the full mesh block |
| G10 verify | `verify` is present |
| G11 unknowns | `unknowns` present, each with a fallback |
| G12 trace | pro layers carry `src` and `changed[]` |
| G13 kit layout [Choice] | a layer plays its kit texture at the texture's own layout and a mode the sheet allows (`properties.md` 10; the table is `fxcommon.KIT_SHEETS`, `candy.md` 8); a `kit.x.<name>` role is new art and passes |

## 11. Texture manifests (the build input)

`recipe2luau.py --manifest` takes either:
- `{"schema": "gaxia.vfx.manifest/1", "textures": {role: {"id": ID}}, "meshes": {...}}`, where ID is
  the string `rbxassetid://` plus the number of an image the user uploaded (a bare number in a pack
  `imageId` is prefixed; anything else is refused); or
- a texture pack's `manifest.json` from `vfxtex.py pack` (roblox-vfx-art; `protex/cli.py pack` writes
  the same file): a `textures` list whose entries name their `role` and, once uploaded with the
  user's OK, their `imageId` (the image id, never the Decal id). A role two entries claim is refused.

A role with no id stops the build (exit 3). The test manifest
`scripts/tests/fixtures/test_manifest.json` fills every role with a placeholder so the Luau can be
checked; the builder warns when it is used, and a build made with it never ships.
