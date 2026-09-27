# Creatures with `run` and the creature kit

Dragons, animals, monsters, characters, snakes, tentacles: anything with a spine, a head, limbs, or wings. Props are built from op lists (SKILL.md). Creatures are written in Luau, one `run` op per part, with the creature functions of `kit` (section 4).

Two tested creatures come with this file:
- a snake in section 3;
- a five-part dragon in [dragon/](dragon/), described in section 9.

Start from the closer one and change its numbers instead of writing from nothing. Every rule below was learned by rebuilding the dragon until it looked right.

## 1. The call

One `mesh create` per part. Every part uses the same `position`:

```
mesh create {name: "DragonBody", parent: "Workspace.Dragon", shape: "box", size: 0.2,
  position: [x, 0, z], material: "SmoothPlastic",
  ops: [{op: "run", code: <the part's code>},
        {op: "cavity", strength: 0.45}, {op: "color_noise", amount: 0.03, scale: 0.8}]}
```

1. **`code`** starts with `local m = kit.new(55)`, adds every piece to `m` with the kit functions, and ends with `return m`. The box is replaced by what the code returns. The 55 is the smoothing angle: edges sharper than 55° stay hard.
2. **The frame.**
   - The code works in the part's local frame, whatever `space` says. The origin is the `position` point.
   - With `position` y = 0, local y = 0 is the ground.
   - Every part of one creature uses the same `position`, so the knots of all parts share one frame.
   - Front is −Z; +X is the creature's right.
3. **Change a part** with `mesh edit {path, ops: [{op: "run", code}, …the same look ops]}`. Send the whole code again: the run replaces everything.
4. **Look ops after the run:**
   - skin: `cavity {strength: 0.45}` and `color_noise {amount: 0.03, scale: 0.8}`;
   - wing membranes: `color_noise {amount: 0.025}` only (cavity darkens the whole thin sheet);
   - fire: `noise` (section 6.7);
   - eyes: nothing.
5. **What the code can use.**
   - Available: `mesh`, `kit`, Vector3, Vector2, Color3, CFrame, math, table, string, buffer, pairs, ipairs, next, select, type, typeof, tonumber, tostring, error, assert, pcall, unpack, and `print`. Printed output comes back in the result.
   - Not available: `game`, `Instance`, `task`, `require`, `setmetatable`.
6. **A failing run changes nothing.** The error names the line in your code.
7. **`attempt to call a nil value` on a `kit.tube` (or another kit function) line** means the Studio plugin is older than the server. Tell the user to run `roblox-mcp:setup` to update it, then reload the plugin.

## 2. Split into parts

| part | holds | material | the dragon's triangles |
|---|---|---|---|
| Body | neck, torso and tail as one sweep; head, horns, teeth, spikes, tail tip | SmoothPlastic | 12,378 |
| Legs | shoulder and haunch muscles, 4 limbs, paws, toes, claws | SmoothPlastic | 10,664 |
| Wings | arms, fingers, membranes | SmoothPlastic | 13,040 |
| Eyes | eyeballs, pupils | Neon | 1,080 |
| Fire | breath, plus a PointLight child | Neon | 5,924 |

- **When to start a new part:**
  - a second material (Neon eyes and fire);
  - more than 20,000 triangles;
  - a piece that moves.
- **Keep each part at or under 15,000 triangles**, so an edit has room to add detail.
- **Parent all the parts to one Folder or Model** named after the creature.
- **Paired pieces:** build the right side (+X) first, then finish with `kit.mirrorFaces` (section 4).

## 3. A complete first creature: a snake

This is the whole `code`. Create it as a SmoothPlastic box with `position [x, 0, z]`, then add the skin look ops from section 1. The result is 2,414 faces (4,784 triangles) and 13.2 studs long: an S-curve lying on the ground, the neck raised, gold eyes, and a forked tongue.

```luau
local V3, hex, smooth = Vector3.new, Color3.fromHex, kit.smoothstep
local m = kit.new(55)
local GREEN, DARKG, BELLY = hex("4a9a3c"), hex("1f4d24"), hex("e0d27a")
local GOLD, PUPIL, TONGUE = hex("ffd23a"), hex("111111"), hex("e8304a")
local function skin(smp, c, s) -- s = +1 on top of the body, -1 underneath
	local base = GREEN:Lerp(DARKG, smooth(0.1, 0.9, s))
	local band = math.abs((smp.s % 1.4) / 1.4 * 2 - 1)
	if s > 0.3 and math.abs(c) < band * 0.8 then
		base = base:Lerp(DARKG, 0.75) -- dark diamonds along the back
	end
	return base:Lerp(BELLY, smooth(-0.45, -0.8, s))
end
-- one sweep from inside the head to the tail tip; the body rests on the ground (y = h, section 5)
kit.tube(m, {
	{ p = V3(0, 2.7, -4.3), w = 0.5, h = 0.46 },
	{ p = V3(0, 1.8, -3.5), w = 0.6, h = 0.56 },
	{ p = V3(0.3, 0.76, -2.2), w = 0.68, h = 0.64 }, -- 0.12 above h: the curve dips after the steep neck
	{ p = V3(1.7, 0.66, -0.5), w = 0.72, h = 0.64 },
	{ p = V3(0.4, 0.6, 1.3), w = 0.68, h = 0.6 },
	{ p = V3(-1.4, 0.52, 2.9), w = 0.6, h = 0.52 },
	{ p = V3(-0.4, 0.42, 4.6), w = 0.46, h = 0.42 },
	{ p = V3(1.2, 0.28, 5.8), w = 0.3, h = 0.28 },
	{ p = V3(2.2, 0.1, 6.3), w = 0.08, h = 0.08 },
}, { sides = 16, step = 0.3, lockUp = true, color = skin, startCap = "flat", endCap = "point" })
-- head: skull and snout, dark on top, pale underneath
local HEADC, HALF = V3(0, 2.9, -4.75), V3(0.72, 0.5, 0.9)
local function headSkin(_, n)
	return GREEN:Lerp(DARKG, smooth(0.3, 0.9, n.Y)):Lerp(BELLY, smooth(-0.4, -0.8, n.Y))
end
kit.blob(m, HEADC, HALF * 2, 10, headSkin)
kit.blob(m, V3(0, 2.8, -5.55), V3(1.0, 0.7, 1.1), 8, headSkin)
-- eyes on the skull's surface (section 6.6), slit pupils in front
for _, sx in { 1, -1 } do
	local d = V3(0.7 * sx, 0.4, -0.6).Unit
	local k = 1 / math.sqrt((d.X / HALF.X) ^ 2 + (d.Y / HALF.Y) ^ 2 + (d.Z / HALF.Z) ^ 2)
	local cf = CFrame.lookAt(HEADC + d * k, HEADC + d * (k + 1))
	kit.blob(m, cf, V3(0.3, 0.26, 0.3), 5, GOLD)
	kit.blob(m, cf * CFrame.new(0, 0, -0.13), V3(0.05, 0.2, 0.06), 3, PUPIL)
end
-- forked tongue out of the mouth
kit.tube(m, { { p = V3(0, 2.62, -5.9), w = 0.07 }, { p = V3(0, 2.55, -6.5), w = 0.05 } }, { sides = 6, step = 0.1, color = TONGUE })
for _, sx in { 1, -1 } do
	kit.tube(m, { { p = V3(0, 2.55, -6.45), w = 0.045 }, { p = V3(0.16 * sx, 2.5, -6.85), w = 0.02 } },
		{ sides = 6, step = 0.08, endCap = "point", color = TONGUE })
end
return m
```

## 4. The kit

Every builder takes the mesh `m` first and appends faces with a color per corner. A **color** argument is a Color3, a function (its arguments are in the table), or nil for the part's color.

| function | does |
|---|---|
| `kit.new(55)` → `m` | an empty mesh with smoothing angle 55°; `m.P` holds the points, `m.F` the faces, `m.C` their corner colors |
| `kit.tube(m, knots, opts)` → `S, length` | sweeps an ellipse along a Catmull-Rom curve through the knots (see the next table): bodies, necks, tails, limbs, toes, claws, horns, tongues, fingers |
| `kit.blob(m, at, size, detail, color)` | an ellipsoid of full `size` at `at` (a Vector3, or a CFrame to turn it). `detail` from 3 (tiny) to 10 (a skull). color: Color3 or `function(point, normal)` |
| `kit.spike(m, base, tip, radius, sides, baseColor, tipColor)` | a cone from the base center to the tip, colored base to tip: spikes, teeth, frills |
| `kit.membrane(m, left, right, bottom, top, opts)` | a sheet between four boundaries (a Coons patch): wing membranes, fins, sails, ears (section 6.5) |
| `kit.curve(knots, step)` → `S, length` | the samples of a curve without a tube: a boundary for `membrane` |
| `kit.curveAt(S, u)` | the point at `u` (0 to 1 of the length) along samples |
| `kit.bow(a, b, offset)` | a boundary from `a` to `b` pushed by `offset` at its middle: a scalloped membrane edge |
| `kit.pose(pivot, to, rot, scale)` | a rigid move: `(p − pivot)·scale`, turned by `rot`, placed at `to` |
| `kit.transform(m, fn, first, last)` | moves the points `first..last` (default: all) through `fn`, for example a pose |
| `kit.mirrorFaces(m, first, last)` | adds mirrored copies of the faces `first..last` (default: to the last face) across x = 0, facing out, with their colors |
| `kit.smoothstep(e0, e1, x)` | 0 below `e0`, 1 above `e1`, a smooth ramp between (`e0 > e1` ramps down) |
| `kit.addFace(m, ids, nil, colors)` | adds one face of point ids with a color per corner, for hand-made faces (dragon/body.luau section 3) |
| `kit.faceNormal(m.P, face)` | a face's normal, to check which way a hand-made face points |
| `kit.rng(seed)` | a seeded random function returning 0 to 1 |

Blend colors with `a:Lerp(b, t)`; make them with `Color3.fromHex("b3261e")`.

`kit.tube` knots and options:

| name | meaning |
|---|---|
| `knots` | a list of `{p = Vector3, w = half width, h = half height}`; `h` defaults to `w` |
| `sides` | 8–20 around the ellipse (default 12) |
| `step` | 0.1–0.4 studs between rings (default 0.3) |
| `lockUp` | spines: keeps the ellipse's top on the top side (section 6.1) |
| `color` | a Color3, or `function(sample, cos, sin)` returning one per corner. `sin` is +1 at the section's top and −1 underneath; `sample.s` is the arc length and `sample.u` runs 0 to 1 along the curve. |
| `startCap = "flat"` | closes the start |
| `endCap = "flat"` or `"point"` | closes the end, flat or pointed |
| `tipColor` | the color of a pointed tip |

`kit.tube` returns the samples `S`: `p`, `w`, `h`, `s`, `u`, plus the frame `t` (along the curve), `x` (side), and `n` (the section's up). Use them to place things along the tube (spikes, section 6.2; a tail tip), or pass them to `kit.membrane` as a boundary.

## 5. The build sheet

Write these before the first call. Scale the dragon's numbers below to the brief. For scale: the dragon is 19 studs to the horn tips, 32 long, and 37 across the wings, and a 5-stud character reaches its knee.

1. **Spine:**
   - 12–20 knots from inside the skull to the tail tip, each with `p`, `w`, `h`;
   - one knot every 1.5–2.5 studs, closer where the spine bends;
   - on the ground, a knot's y equals its `h`;
   - after a steep drop (a raised neck coming down to the ground), the next ground knot sits 0.1 higher and the one after it 0.02 higher. The curve overshoots past a steep knot, and the snake's belly sank 0.09 into the ground without this.
2. **Limbs:** 5–7 knots each, from inside the shoulder or haunch muscle to inside the paw.
3. **Head at rest:**
   - the cranium's center and size;
   - the snout, jaw, and horn knots;
   - the pose: pivot, target, yaw, pitch, scale.
4. **Wings:** the root, elbow, and wrist; 4 finger tips; the body line the inner membrane ends on.
5. **Colors:** base, darker, lighter, belly, plates, bone or ivory, claws, mouth, eyes.

The dragon (local frame, studs):

| piece | numbers |
|---|---|
| torso | chest (0, 7.7, −3.3) w 2.75 h 2.85; middle (0, 7.5, −0.9) w 2.7; hips (0, 6.85, 3.8) w 2.25 h 2.15 |
| neck | from (0, 9.35, −6.85) w 1.75 up to the skull, (0, 15.55, −10.5) w 0.8 at rest (4 knots between) |
| tail | from (0, 6.0, 6.0) w 1.8, down to the ground by z 15, curling to (11.8, 0.28, 12.5) w 0.08 |
| head | cranium 2.3 × 2.0 × 2.5 at (0, 15.95, −11.3); snout 3 knots to z −14.2; pose: yaw −20°, pitch −10°, scale 1.15 |
| foreleg | shoulder muscle 2 × 3 × 2.6 at (2.2, 7.1, −3.3); limb w 1.02 → 0.5; paw 1.5 × 0.82 × 1.75 at x 3.25, z −4.05 |
| hind leg | haunch 2.3 × 3.5 × 3.8 at (2.15, 6.35, 3.5), tilted 20°; limb w 1.22 → 0.48; paw 1.6 × 0.84 × 1.85 at x 3.05, z 3.55 |
| wing | root (1.4, 9.8, −2.2), elbow (5.6, 13.6, −0.5), wrist (9.8, 17.4, −2.3); finger tips from (19.9, 11.6, 1.0) to (7.5, 7.7, 3.6); swept back 14°, tilted 10° |

## 6. Recipes

### 6.1 Spine: neck, torso, and tail in one sweep

- **One `kit.tube` from inside the skull to the tail tip**: `sides` 20, `step` 0.38, `lockUp = true`, `startCap = "flat"`, `endCap = "point"`. Separate neck, torso, and tail pieces show seams.
- **`lockUp` is required on a spine.** Without it the frames roll on a curve that bends in 3D: 18° along the dragon's back and 46° at the tail. The spikes and the belly stripe then drift to one side.
- **Colors by `sin`:**
  - back: `base:Lerp(darker, smooth(0.3, 0.95, sin))`;
  - belly weight: `smooth(-0.5, -0.82, sin)`;
  - belly plates are arc-length bands: `(sample.s % 0.62) / 0.62 < 0.16` gives the plate color, anything else the belly color.
- **The tail rests on the ground**: its last knots have y = h, and w narrows to 0.08.
- **Tail tip:** a flat barbed spade lying level at the tip (dragon/body.luau section 3). It is 4.4 long (the tip 3.3 ahead of its center, the barbs 1.05 behind) and 2.6 wide, with a red center, a dark rim, and bone-colored points.

### 6.2 Spikes along the back

Walk the samples that the spine's tube returned (`local S, L = kit.tube(m, …)`):

```luau
local s = 1.3
while s < L - 1.4 do
	local i = 1
	while i < #S and S[i].s < s do
		i += 1
	end
	local smp = S[i]
	local height = math.clamp(0.3 + 0.55 * smp.h, 0.35, 1.85)
	local base = smp.p + smp.n * (smp.h * 0.8)
	local dir = (smp.n + smp.t * 0.65).Unit -- leans toward the tail
	kit.spike(m, base, base + dir * (height + smp.h * 0.2), height * 0.3, 6, SPIKE_BASE, SPIKE_TIP)
	s += math.max(0.42, height * 0.78)
end
```

### 6.3 Head: build at rest, then pose

1. Write `local headFirst = #m.P + 1` before the head. Build every head piece looking straight ahead (−Z). End with `kit.transform(m, headXf, headFirst)`.
2. Make the pose: `local headXf = kit.pose(neckJoint, target, CFrame.fromOrientation(math.rad(pitch), math.rad(yaw), 0), scale)`. The dragon uses yaw −20° (turned toward +X), pitch −10°, and scale 1.15.
3. The spine's first two knots sit inside the skull. Pass them through the pose too (`p = headXf(V3(…))`), so the neck follows the head.
4. Every part that touches the head (body, eyes, fire) repeats the identical `headXf` line.
5. **Pieces:**
   - the cranium blob (detail 10);
   - a snout tube of 3 knots (w 0.98 → 0.68, h 0.78 → 0.5), a nose blob at its tip, and nostrils as dark blobs;
   - a lower-jaw tube whose tip sits 1.6 below the snout tip (an open mouth), a chin blob, a dark mouth blob inside, and a tongue tube;
   - brow-ridge blobs over the eyes;
   - horns: tubes of 4–5 knots curving back, w 0.38 → 0.03, `endCap = "point"`, bone to ivory;
   - cheek frills and a crest: spikes.
6. **Teeth** are spikes along the jaws' edges. Interpolate the snout's and the jaw's knots at each tooth's z (`along` in dragon/body.luau).
   - Upper row: the base at (0.68·w, y − 0.6·h), pointing down.
   - Lower row: the base at (0.62·w, y + 0.45·h), pointing up.
   - Lengths 0.3–0.46, plus one fang of 0.62 on each side.

### 6.4 Legs

1. **A muscle blob where the limb meets the body**: the shoulder 2 × 3 × 2.6, the haunch 2.3 × 3.5 × 3.8 tilted 20°.
2. **One continuous tube per limb**, from inside the muscle to inside the paw: `sides` 14, `step` 0.25, width 1.0–1.2 tapering to 0.5.
   - Foreleg: the elbow bends back, the wrist forward.
   - Hind leg: the knee bends forward, the hock back, the foot forward (a digitigrade leg).
3. **Splay**: each paw sits 0.9–1.05 studs further out than its shoulder or haunch.
4. **Paw:**
   - a pad blob resting on the ground (center y = half its height);
   - three toe tubes at −30°, 0°, and 30°;
   - on each toe, a claw tube curving down to y 0.1, `endCap = "point"`, colored claw base to ivory.
5. **Mirror**: build only the right side, then end with `kit.mirrorFaces(m, 1)`. When the part also holds unpaired pieces, write `local first = #m.F + 1` before the right side and mirror from `first`.

### 6.5 Wings

1. **Arm**: two tubes root → elbow → wrist (w 0.62 → 0.36), blobs at the root, elbow, and wrist, and a claw at the wrist.
2. **Fingers**: 4 tubes fanning out from the wrist, 4 knots each, w 0.3 → 0.05, `endCap = "point"`. Keep the samples each `kit.tube` returns: they are the membranes' boundaries.
3. **Membranes**: `kit.membrane(m, left, right, bottom, top, opts)`. A boundary is tube samples, a `kit.curve`, a function of 0 to 1 (`kit.bow`), or a Vector3 (a corner the sheet fans out from).
   - Between neighbouring fingers:
     - `left` finger A, `right` finger B, `bottom` the wrist (a point), `top` a scalloped trailing edge `kit.bow(tipA, tipB, inward * 0.22 * gap)`;
     - `ns = 8, nu = 12, sag = 0.45`.
   - The inner membrane:
     - `left` the last finger, `right` the body line (a `kit.curve` from the root to the hip), `bottom` the arm (a `kit.curve` from the wrist to the root), `top` a scalloped edge (18%);
     - `ns = 12, nu = 12, sag = 0.6`.
   - `toward = Vector3.new(0, -0.5, 1)` makes the billow sag toward the back and down.
   - `color = function(s, u, back)`: darker near the bones, lighter toward the free edge, a little lighter on the back sheet (`back` is true there).
4. **Double-sided**: `kit.membrane` builds two sheets 0.07 apart facing opposite ways, so the membrane shows from above and below (`thickness = 0` for one sheet).
5. **Pose the finished wing about its root**, swept back 14° and tilted 10° (`kit.transform(m, kit.pose(root, root, CFrame.fromOrientation(math.rad(10), math.rad(-14), 0)))`), then `kit.mirrorFaces(m, 1)`. An unposed wing is a flat board from the side.

### 6.6 Eyes (their own Neon part)

- **Place each eye on the cranium's ellipsoid** (center c, half-size hx, hy, hz):
  - `d = Vector3.new(0.62 * side, 0.32, -0.72).Unit`;
  - `k = 1 / math.sqrt((d.X / hx) ^ 2 + (d.Y / hy) ^ 2 + (d.Z / hz) ^ 2)`;
  - the center is `c + d * k`, so half the eye sinks in;
  - orient it with `CFrame.lookAt(center, center + d)`.
- **Sizes:**
  - eye blob 0.56 × 0.44 × 0.56, #ffcc33, detail 6;
  - slit pupil 0.09 × 0.34 × 0.12, #1a0800, 0.24 in front of the eye's center.
- **Pose** the eyes with `headXf`.

### 6.7 Fire breath (its own Neon part, plus a light)

- **The core** is a tube from inside the mouth along the jet: 12 studs, w 0.2 → 1.0 → 0.15.
- **14 flame tongues** wrap the core. Each one:
  - starts on the jet 0.8–8.3 studs out;
  - runs 2.8–6 studs;
  - spirals 1.1 rad outward;
  - ends in a point.
- **Colors along the jet**: #fff2b0 → #ffd23a (at 25%) → #ff7a1a (at 65%) → #d8321a.
- **Aim the jet 17° down** (direction (0, −0.3, −1)), and turn the head 20° so the jet leaves the face visible.
- **After the run**, add `noise {amount: 0.12, scale: 1.1, octaves: 2, seed: 4}`.
- **Add a light**: `instance create` a PointLight in the fire part (#ff9a3a, Brightness 4, Range 18). It lights the face, the chest, and the ground.

## 7. Check every part

After each `create` or `edit`, read the result, then look from four views: `view camera` with `front`, `right`, `top`, and `isometric`, each followed by `view screenshot`. Answer yes or no, fix the first no, and check again.

1. `triangles` ≤ 15,000 and `non_manifold_edges` = 0. `open_edges` from tube ends buried inside other pieces are fine (the dragon's wings have 736).
2. The lowest points touch the ground: every paw pad and the tail tip sit at y ≈ 0, and nothing goes below 0.
3. In the top view, the spikes run along the back's center line. The belly color shows only from below and the front.
4. Every limb is one bent tube, with no balls at the joints, and the paws splay outward.
5. In the isometric view the face shows: the eyes, teeth, and horns aren't hidden by the fire or a wing.
6. In the side view the wings are angled surfaces, not a vertical board. The membranes show from above and from below.
7. The left and right sides match, with no dark or see-through patches (inside-out faces).
8. The head, eyes, and fire line up, because each part uses the same `headXf`.

If a screenshot matches the previous one although the camera moved, Studio is in the background and its viewport stopped redrawing. Ask the user to bring the Studio window forward.

## 8. Mistakes that cost the dragon a rebuild

| looks like | cause | fix |
|---|---|---|
| a toy with balls at every joint | bones as separate tubes joined by spheres | one bent tube per limb; blobs only for muscles (6.4) |
| stiff, straight legs | knots in a straight line | bend at the elbow or knee and the wrist or hock; splay the paws (6.4) |
| spikes and the belly stripe drifting to one side | transported frames roll on a 3D curve | `lockUp = true` on the spine (6.1) |
| the neck breaking away from a turned head | the head posed without the neck | the neck's first two knots go through `headXf` (6.3) |
| a club or bat of fire | one fat tube | a thin core plus 14 swirling, pointed tongues (6.7) |
| the fire hiding the face | a jet aimed straight at the viewer | turn the head 20°, aim the jet 17° down (6.7) |
| wings like flat boards from the side | membranes left in one plane | pose the wing: swept back 14°, tilted 10° (6.5) |
| a hand-made face dark or invisible from one side | wrong winding | check it with `kit.faceNormal` and swap two corners (dragon/body.luau section 3); the kit's builders face out by themselves |
| eyes floating off the head or buried in it | placed by guess | the ellipsoid formula (6.6) |
| `run left mesh.C out of step with mesh.F` | a face added to `m.F` by hand | add hand-made faces with `kit.addFace(m, ids, nil, colors)` |
| a tail tip nobody sees | a small, dark spade | a level spade 4.4 × 2.6, red center, bone points (6.1) |

## 9. The dragon, part by part

Each file is the whole `code` of its part's `run` op.

| file | part | material and look ops | faces / triangles |
|---|---|---|---|
| [dragon/body.luau](dragon/body.luau) | DragonBody | SmoothPlastic; cavity 0.45, color_noise 0.03 | 6,694 / 12,378 |
| [dragon/legs.luau](dragon/legs.luau) | DragonLegs | SmoothPlastic; cavity 0.45, color_noise 0.03 | 5,428 / 10,664 |
| [dragon/wings.luau](dragon/wings.luau) | DragonWings | SmoothPlastic; color_noise 0.025 | 6,608 / 13,040 |
| [dragon/eyes.luau](dragon/eyes.luau) | DragonEyes | Neon | 540 / 1,080 |
| [dragon/fire.luau](dragon/fire.luau) | DragonFire | Neon; noise 0.12, plus a PointLight | 3,032 / 5,924 |

1. Create a Folder (for example `Workspace.Dragon`).
2. Make five `mesh create` calls, each with:
   - the same `position` on the ground (the dragon was built at [0, 0, 60]);
   - code = the file;
   - the file's material and look ops.
3. Add the PointLight to the fire part.

The body part measures 15.8 × 19.1 × 32.1 studs; the wings span 37.1.

## 10. Report

- **Parts**: each path, its material, and its triangles.
- **Checks**: each of section 7, yes or no.
- **Screenshots**: front and isometric.
- **Open items**: what differs from the brief, and what is left to do.
