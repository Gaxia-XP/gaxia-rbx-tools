---
name: mesh-modeling
description: Use before building or reshaping a prop or a creature with the `mesh` tool (rocks, trees, chests, crates, huts, wells, campfires, anything with a door, window, lid, roof, spots, or a ring of parts; dragons, animals, monsters, snakes, anything with a spine, limbs, wings, or a tail), effects made with one-sided faces (cutaway rooms and dioramas, cartoon outlines, one-way walls, crystals), models sculpted as Luau code with baked soft shadows, and when a mesh prop comes out with floating or gapped pieces, parts facing the wrong way, a prop you can see into, details hidden or out of place, blotchy colors, or shapes that look like raw primitives. The roblox-builder agent preloads it.
user-invocable: false
---

# Mesh modeling

## Vertex-painted preview

For an existing Blender bake package use [the preview procedure](references/vertex-preview.md) and skip the procedural construction rules. Preserve the supplied mesh and corner order. Use the rules below when authoring geometry in Studio.

## Procedural construction

Build every prop from a written **build sheet** in **world coordinates**, then fix it by checking the preview against a fixed list. Every number comes from the rules and tables here or in [blueprints.md](blueprints.md), not from a guess. Tool mechanics are in `studio-tools` §11; the design gate and styles in `modeling`.

**Creatures** (dragons, animals, monsters, characters, snakes: anything with a spine, a head, limbs, or wings) are built another way: Luau in a `run` op with the kit's creature functions (`kit.tube`, `kit.blob`, `kit.membrane`, …), from a tested snake, wolf, scorpion, or dragon. Read [creatures.md](creatures.md) before the first call.

**Models sculpted in code** (soft bodies, curvy vehicles, colour versions, a hero prop with soft shadows painted in and on the floor) don't use the `mesh` tool: Luau modules, a bake in Blender, then an upload as meshes. Helpers, a template, two finished models and the playbook are in [code-models/playbook.md](code-models/playbook.md) (kit `code-models`). The bake needs Lune and Blender's Python package: ask the user before you install them. For simple hard shapes the rules below are as good.

**Inside-out effects** (a room whose near walls vanish, a cartoon outline, a wall seen from one side only, a crystal with depth) come from faces turned around with `flip`: tested recipes and their rules are in [inside-out.md](inside-out.md).

## 1. Rules for every call

1. **`"space": "world"` in every `mesh create` and `mesh edit`.** Then every number in the call is a world position or height: `position`, the `position` of each `add`, `about`, `where` boxes and spheres, `above`/`below`, a `flatten` `value`, `gradient` `from`/`to`.
2. **The ground is y = 0. Front is -Z**: doors, faces, locks, and signs go on the -Z side. +X is the prop's right. In a front view, +X shows on the viewer's left. **Build every prop around x = 0, z = 0**: every formula and blueprint here assumes it. Move the finished part afterwards (`instance set` its `Pivot`).
3. **`position` is the center of the shape.** A piece of height h standing on a surface at height y0 has center y = y0 + h/2.
4. **Touching pieces overlap.** Sink each piece into what it sits on by 15% of its own height (or thickness): a piece of height h on top of something whose top is at y0 has center y = y0 + 0.35·h. Pieces that only touch, or have space between them, show gaps; pieces sunk deeper merge into one blob.
5. **Every piece that isn't upright goes in with `span`**: logs, beams, rafters, roof boards, legs, arms, ropes, noses, anything tilted or lying down. `span: [end 1, end 2]` replaces `position` and `rotation`; the tool works out the length, center, and turn. A support reaches into what it holds: a post's top end is at the height of the beam or ridge it carries (the beam's center line, so the joint is inside the beam). Without `span`, `size` is measured before the turn: a cylinder's length is always its `size` y.
6. **Deformers change every piece already in the part**: `taper`, `bend`, `twist`, `noise`, `jitter`, `smooth`, `scale`, `flatten`, `inflate`, `spherify`, `rotate`, `move`, `delete`. So: shape the first mass with its deformers, then `add` the pieces that sit on it. A later mass that needs its own deformers becomes its own part (another `create`), or its ops get a `where` box that holds only that mass.
7. **One part per prop**, built with `create` + `add`. Use more parts only for rule 6, for more than 20,000 triangles, for a second material, or for a piece that moves (a door that opens).
8. **Color every piece**: `color` on the `create` and on every `add`. Hard color regions come from colored pieces; soft ones from `gradient` and `paint {mode: "verts"}` (section 6).
9. **Put the whole piece list in one call** (the `create` with all its `add` ops), then look at the preview. Fix with `edit`, or with `delete` + `create` when a mass itself is wrong.

## 2. The build sheet (write it before the first call)

One row per piece; every column is required:

| piece | shape | size [x, y, z] | center [x, y, z], or span [end 1], [end 2] | rotation | color | sits on / sinks |
|---|---|---|---|---|---|---|

- **Sizes** from the brief; anything the brief doesn't give, from the scale table.
- **Centers** from rules 3 and 4; things on a curved surface from section 4; repeated pieces from the patterns in section 5. **Spans** (rule 5) from the points they join: write those points first (the ridge, the beam's ends, the top of the log pile), then every span that ends there uses the same numbers.
- **Check each row before you call**: its bottom (center y − height/2) is at 0 or sunk into the piece below, never above it. A post's top end equals the height of what it holds. A hanging piece (bucket, lantern, sign) hangs below its rope and above anything that would hide it.

Scale (a character is 5 studs tall): door 4.5–5 tall × 2–2.5 wide · window 1.5–2 · table top 3 · chair seat 1.8 · crate 3 · chest 4 × 3 × 2.5 · barrel 2.5 × 3.5 · lamp post 8–10 · tree 12–20 · rock 1–8 · one-story wall 10–12.

Details must read at a glance (cartoon scale): eyes, buttons, rivets, and spots 12–15% of the width of what they sit on; a nose or beak half the head's width long; arms, branches, and handles about as long as the body is wide.

Example, the pine in [blueprints.md](blueprints.md) (14 studs, tiers overlap by about a third):

| piece | shape | size | center | rotation | color | sits on / sinks |
|---|---|---|---|---|---|---|
| trunk | cylinder, sides 8 | [1.2, 3.5, 1.2] | [0, 1.75, 0] | – | #6b4a2b | ground |
| tier 1 | cone, sides 8 | [7, 4.6, 7] | [0, 4.8, 0] | – | #1f5a2e | trunk, bottom 2.5 |
| tier 2 | cone | [5.6, 4, 5.6] | [0, 7.4, 0] | [0, 22.5, 0] | #2a6e35 | tier 1, bottom 5.4 |
| tier 3 | cone | [4.2, 3.5, 4.2] | [0, 9.8, 0] | [0, 45, 0] | #3a8540 | tier 2, bottom 8.05 |
| tier 4 | cone | [2.8, 3, 2.8] | [0, 12.4, 0] | [0, 67.5, 0] | #55a24c | tier 3, bottom 10.9 |

## 3. Shape facts

| shape | as created | turn it with `rotation` |
|---|---|---|
| `cylinder`, `cone`, `capsule` | upright, axis along Y; cone tip up | anything long and not upright: `span` (a cone's tip is at the second point) · a flat disc facing front (wheel, clock, window glass, keyhole): size `[d, thickness, d]`, `rotation [90, 0, 0]` |
| `torus` | lying flat, hole pointing up | `[90, 0, 0]` stands it up facing front (round window frame, ring, tire) |
| `wedge` | slope facing front (-Z) and up; tall side at the back | `[0, 180, 0]` slope to the back |
| `plane` | flat, facing up, no thickness | use a thin `box` for anything with thickness |
| `box` | axis-aligned | `bevel` 0.04–0.12 rounds hard-surface edges |
| `sphere` | `size` makes an ellipsoid | `detail` 6–8 faceted, 12–16 smooth |

- **Half shapes**: make the shape the `create` (before any `add`), `rotate` it, then `delete` with `where: {below: <center y>}`. A half-cylinder lid: `cylinder` size `[depth, width, depth]`, `rotate [0, 0, 90]` about its center, `delete` below its center (blueprints.md, chest).
- **Faceted** (low-poly, crystals, flames): `"smooth": "flat"` on the create, `sides` 6–8. **Smooth** (organic, cartoon): the default shading, `sides` 16–24.

## 4. Things on curved surfaces

Angles go around the vertical axis: a = 0 is the front (-Z), 90 the right (+X), 180 the back, 270 the left.

| a | 0 | 30 | 45 | 60 | 90 | 120 | 135 | 150 | 180 | 210 | 225 | 240 | 270 | 300 | 315 | 330 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| sin a | 0 | 0.5 | 0.707 | 0.866 | 1 | 0.866 | 0.707 | 0.5 | 0 | −0.5 | −0.707 | −0.866 | −1 | −0.866 | −0.707 | −0.5 |
| cos a | 1 | 0.866 | 0.707 | 0.5 | 0 | −0.5 | −0.707 | −0.866 | −1 | −0.866 | −0.707 | −0.5 | 0 | 0.5 | 0.707 | 0.866 |

- **On a round wall** (radius r, axis at x = cx, z = cz): `x = cx + r·sin a`, `z = cz − r·cos a`, `rotation: [0, −a, 0]` turns a piece built to face the front so it faces out. For a torus or disc, use `[90, −a, 0]`.
- **A flat piece on a round wall** (a door): r is half the wall's width from the result's `size`. First make a flat patch on the wall: `flatten {axis: "z", value: −0.9·r, where: {box: {min: [−w/2, 0, −r − 2], max: [w/2, door height + 0.3, −r/2]}, blend: 0.6}}`, where w is the door's width plus its frame. Then add the door with its center at z = −0.9·r − 0.35 × its thickness.
- **On a dome or ellipsoid** (center c, size [W, H, D]) at angle a and height fraction t (0 = its widest ring, 1 = its top): `x = cx + (W/2)·k·sin a`, `y = cy + (H/2)·t`, `z = cz − (D/2)·k·cos a`, with k from t: 0 → 1 · 0.3 → 0.95 · 0.5 → 0.87 · 0.6 → 0.8 · 0.8 → 0.6 · 0.9 → 0.44 · 1 → 0. Put the decoration's center exactly there (half of it sinks in).
- **Spots, rivets, studs, warts**: 5–9 small spheres or cylinders at those points, sizes 0.7–1.3× of each other, angles and heights uneven (not every 45°).

## 5. Patterns

Full, tested examples of each are in [blueprints.md](blueprints.md).

| need | do this |
|---|---|
| N pieces in a ring (stones around a fire, posts, petals, planters) | angle a = i·360/N; center `(R·sin a, y, −R·cos a)`; `rotation [0, −a, 0]`; vary size 10–30% and add `[tilt, −a, 0]` 5–15° for natural pieces |
| rounded stones, pebbles, rubble | sphere `detail` 4, size `[w, 0.6·w, 0.8·w]` (w = 0.8–1.1), center y = 0.4 × its height, `"smooth": "flat"` on the create, three grays; after the last stone and before anything else, `jitter {amount: 0.05}` |
| pieces leaning together (teepee logs, tent poles, a tripod), H high, feet on radius R | each piece `span: [foot, top]`: foot `(R·sin a, 0, −R·cos a)`, top `(−0.15·sin a, H, 0.15·cos a)` (the tops cross just past the center) |
| pitched (gable) roof on walls: top height Hw, half-depth d, ridge along X | 45° roof: ridge height Hr = Hw + d. Boards `{shape: "box", size: [length, 1, 0.25], span: [[0, Hr + 0.15, 0], [0, Hw − o + 0.15, −(d + o)]]}` and the same to `+(d + o)`, overhang o = 0.3–0.5. Gable ends: two wedges `size [wall length, d, d]`, centers `(0, Hw + d/2, ∓d/2)`, the back one `rotation [0, 180, 0]` |
| roof on two posts (well, stall, gate), ridge along X at Hr, roof half-depth w | both posts on the X axis, left and right: `span` from the ground (or a wall top) at `[±p, 0, 0]` up to `[±p, Hr, 0]`; everything between them runs along X, and the roof slopes to the front and back; a ridge beam `span` from `[−x, Hr, 0]` to `[x, Hr, 0]`; boards `span` from `[0, Hr + 0.25, 0]` to `[0, Hr − rise, ∓w]` (rise 1–1.6); a cross beam `span` between the posts; a rope `span` straight down from the beam to the hanging piece's top |
| round wall with an open top (well, barrel, pot, planter) | the wall cylinder as the `create`, then `delete {where: {side: "top"}}` and `solidify {thickness: 0.5–0.7}` before anything else; water or soil: a thin cylinder inside, 0.7 of the way up |
| glass in a frame (lantern, window, display case) | the glass is a box of its own color, the outside surface; the frame is thin dark bars on its vertical edges (`[0.14, h + 0.1, 0.14]` at `(±w/2, y, ±w/2)`) and plates above and below (`[w + 0.25, 0.14, w + 0.25]`); a 4-sided cone turned `[0, 45, 0]` as a pointed roof |
| stone or brick blocks on a wall | the wall as a low-segment shape (`sides` 10–14, `segments [1, 3, 1]`, `smooth: "flat"`), then `inset {amount: 0.07, depth: 0.06, individual: true, where: {side: "sides"}}` and `paint` a second gray `where: {random: 0.5, side: "sides"}` |
| bulge (barrel, belly, pot, hut) | `scale {factor: [1.2, 1, 1.2], about: <center>, where: {sphere: {center: <center>, radius: <height·0.7>}, falloff: "smooth"}}` |
| narrower top (tree trunk, tower, bottle) | `taper {axis: "y", factor: 0.5–0.9}` |
| lumpy organic (rock, bush, cloud) | sphere `detail` 10–12, `noise {amount: 0.06–0.1 × its smallest size, scale: half its smallest size, octaves: 3}`, `smooth {iterations: 1, factor: 0.4}` |
| flames, flame height F above the pile's base | 4–5 cones `sides` 6, each `span` from inside the pile (y 0.3) upward: one orange at the center to `[0, F, 0]` (base width 1–1.3), two darker oranges leaning 0.25–0.4 out to 0.75·F, one or two yellow in front to 0.65·F (width 0.7–0.8); every base narrower than the log pile |

## 6. Colors and shading

| material | base | darker | lighter |
|---|---|---|---|
| stone | #8a8a8f | #57565c | #a9a7a0 |
| moss / grass | #6f9a3f | #3f6b2a | #8fc05a |
| wood | #8a5530 | #5b3517 | #b07040 |
| bark | #6b4a2b | #4a3220 | #8a6440 |
| leaves / pine | #2a6e35 | #1f5a2e | #55a24c |
| metal (never pure black) | #3b3a40 | #241f24 | #6a6a72 |
| gold | #f0c040 | #b8862a | #ffe08a |
| cream / plaster | #efe3c6 | #d9c7a0 | #f7efdc |
| red cap / red tiles | #d23a2e | #a82222 | #e3443a |
| fire | #ff7a1a | #d24a10 | #ffd23a |
| water | #3d7fb8 | #2a5a85 | #7ab8e0 |

- The brief's material decides the color: a wooden roof, beam, or bucket is wood, whatever it holds up.
- 3–5 materials per prop. Each organic mass: `gradient` from its darker color at the bottom to its lighter at the top, `cavity {strength: 0.5–0.7}`, `color_noise {amount: 0.04–0.06}`. Hard surface: each piece its own flat color, `bevel` on boxes, `color_noise {amount: 0.03–0.04}` at most.
- **Moss, snow, sand on top**: `paint {mode: "verts", color: …, where: {side: "top", angle: 40}}` on a mesh with `detail` 12 or more.
- **`where.random` picks whole faces.** Right for blocks, tiles, and planks on a low-segment shape (each face is one block). Wrong for spots, moss, or any pattern on a dense mesh: it gives pixel noise. Spots are pieces placed with section 4.
- **`side: "front"` takes the whole front half of a round shape.** For a colored region (glass, a label, a stripe, a patch), add a thin piece on the surface, sunk 15%. A `paint` with a `where` box colors only the faces inside the box: the box must contain the surface itself, not the inside of the piece.
- **Variety**: repeated pieces (rocks, tiers, logs, spots) differ by 10–30% in size, 10–25° in tilt, 20–45° in spin, and a different `seed`. Identical copies look generated.

## 7. Check the preview after every call

Look at the render (every view) and the result's `size`. Answer each with yes or no. Fix the first "no", then check again. Done when all eight are yes.

1. Every element of the brief is there. Count them from the brief.
2. The overall size is within 10% of the brief (result `size`), and it looks right next to the 5-stud character.
3. No gaps: the result has no "piece(s) float" or "the main body … floats" warning, in the front and side views no background shows between pieces that should touch, and the lowest pieces touch the ground line. The warning gives each floating piece's (or group's) center and height range, then the move that sinks it 15% into what can hold it (`[0.0, 4.0, 0.0] y 3.5 to 4.5 move [0.00, -1.65, 0.00]`). Put `{op: "settle"}` after the pieces (before the look ops): it makes these moves. Or add the move to that piece's `position` (both ends of a `span`) and run again, until no warning is left. An entry without a move says why ("make them meet in the code" with the studs to add, "they stand outside it", "no move"): change those pieces' sizes or places in the code. Never delete a piece of the brief to clear a warning.
4. Pieces that should meet end at each other: posts stop at the roof (not above it, not below it), the two roof halves meet at the ridge, a rope reaches what hangs from it.
5. Nothing faces the wrong way: lids, roofs, doors, windows as the brief says; front details show in the front view.
6. Nothing that should show is hidden inside another piece (a door inside the wall, spots under the surface, a bucket inside the well).
7. The main masses aren't raw primitives: each has taper, bulge, bend, lean, noise, or size variety.
8. 3–5 distinct colors with clear contrast between regions, and no pixel noise.

## 8. Mistakes these rules prevent

| looks like | cause | fix |
|---|---|---|
| a roof or cap around the middle of the stem | center y guessed | the cap's bottom sits 15% of the cap's height below the stem's top (rules 3–4) |
| a flat disc or a spindle where a lid, log, or beam should be | the length put in `size` x or z, or the cylinder left upright | logs and beams: `span` (rule 5); a lid: section 3 |
| posts sticking out above a roof, or a roof hanging down its posts | post and roof heights guessed separately | posts `span` up to the ridge height, and the boards start at that ridge point (section 5) |
| a gap between the two roof halves | each board placed on its own | both boards `span` from the same ridge point |
| QR-code or pixel pattern | `where.random` on a dense mesh | pieces at surface points (section 4) |
| half the building a different color | `side: "front"` on a round shape | `flatten` + a door piece, or a `where` box |
| bands like shelves or scaffolding | band boxes bigger than the body in every direction | a band is thin along its length axis and 3–5% bigger than the body in the other two |
| a canopy, roof, bench, or rock floating (the result warns "piece(s) float") | no overlap, or a span that stops short | `settle` after the pieces (check 3); sink 15% (rule 4); span ends on the point of what holds it (rule 5) |
| a deformed door, or a lid bent with the body | deformer after `add` | rule 6 |
| flames swallowing the logs, or sitting on top of them like a rocket | flame placed above the pile, or sized by guess | flame cones `span` up from inside the pile, narrower than it (section 5) |
| smooth balls where stones should be | spheres with the default detail | the stones pattern (section 5) |
| glass, a label, or a window that doesn't show | painted with a `where` box inside the piece, or enclosed by its frame | a glass piece as the outer surface, the frame as bars (section 5) |
| stacked balls merged into one blob | sunk far deeper than 15% | center y = top of the one below + 0.35 × its height (rule 4) |
| a prop you can see into, showing the color of its far side | its faces wound inward (often mesh data typed by hand) | `{op: "flip"}` on those faces; check from two opposite sides ([inside-out.md](inside-out.md), rule 5) |
