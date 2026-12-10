# Creatures with `run` and the creature kit

Dragons, animals, monsters, characters, snakes, tentacles: anything with a spine, a head, limbs, or wings. Props are built from op lists (SKILL.md). Creatures are written in Luau, one `run` op per part, with the creature functions of `kit` (section 4).

Four tested creatures come with this file:
- a snake in section 3;
- a wolf, for four-legged mammals: [animals/wolf.luau](animals/wolf.luau) (section 6.9);
- a scorpion, for insects, spiders, crabs and other jointed animals: [animals/scorpion.luau](animals/scorpion.luau) (section 6.10);
- a five-part dragon in [dragon/](dragon/), described in section 9.

Start from the closest one and change its numbers instead of writing from nothing. Every rule below was learned by rebuilding these until they looked right, and by watching other agents build new creatures from this file.

**You are done only when the last `create` or `edit` result of every part has no float warning (`piece(s) float` or `the main body … floats`), and every check in section 7 is yes.** Every part's ops are `run`, then `settle`, then the look ops (section 1): `settle` moves each floating piece into what holds it. A result with a float warning is never your last call: fix what it names (section 7 item 1) and run again, as many times as it takes. Never delete, shrink, or leave out an element of the brief to clear a warning: move it. Your final report copies the last result's `warnings` of every part word for word, or says `none`.

## 1. The call

One `mesh create` per part. Every part uses the same `position`:

```
mesh create {name: "DragonBody", parent: "Workspace.Dragon", shape: "box", size: 0.2,
  position: [x, 0, z], material: "SmoothPlastic",
  ops: [{op: "run", code: <the part's code>}, {op: "settle"},
        {op: "cavity", strength: 0.45}, {op: "color_noise", amount: 0.03, scale: 0.8}]}
```

1. **`code`** starts with `local m = kit.new(55)`, adds every piece to `m` with the kit functions, and ends with `return m`. The box is replaced by what the code returns. The 55 is the smoothing angle: edges sharper than 55° stay hard.
2. **The frame.**
   - The code works in the part's local frame, whatever `space` says. The origin is the `position` point.
   - With `position` y = 0, local y = 0 is the ground.
   - Every part of one creature uses the same `position`, so the knots of all parts share one frame.
   - Front is −Z; +X is the creature's right.
3. **Change a part** with `mesh edit {path, ops: [{op: "run", code}, {op: "settle"}, …the same look ops]}`. Send the whole code again: the run replaces everything.
4. **After the run, `settle`, in every part and every edit.** It moves each floating piece by the move the float check gives it (section 7 item 1), into the nearest piece that can hold it, sunk 15%, and checks again. The result's `ops` entry lists what it moved: `{op: "settle", moved: 1, pieces: ["[0.3, 3.4, -2.0] by [-0.06, -0.04, 0.16]"]}` (each center and move in the part's frame, the numbers your code uses). A piece that rode on another moving piece shows its own part of the move: `[0.0, 5.4, -4.2] by [0.00, -1.21, 1.20] (its own move [0.00, -0.58, 0.38], the rest with what holds it)`. A piece whose own move (the whole move when none is shown) is more than a third of its size was placed wrong: fix what holds it first, then its own numbers in the code (section 7 item 1).
5. **Look ops after `settle`:**
   - skin: `cavity {strength: 0.45}` and `color_noise {amount: 0.03, scale: 0.8}`;
   - wing membranes: `color_noise {amount: 0.025}` only (cavity darkens the whole thin sheet);
   - fire: `noise` (section 6.7);
   - eyes: nothing.
6. **What the code can use.**
   - Available: `mesh`, `kit`, Vector3, Vector2, Color3, CFrame, math, table, string, buffer, pairs, ipairs, next, select, type, typeof, tonumber, tostring, error, assert, pcall, unpack, and `print`. Printed output comes back in the result.
   - Not available: `game`, `Instance`, `task`, `require`, `setmetatable`.
7. **A failing run changes nothing.** The error names the line in your code: `[string "MeshRun"]:12:` for an error in your own lines, `(called from line 12 of your code)` for one raised inside a kit function.
8. **`attempt to call a nil value` on a kit line:**
   1. Check the function's name against section 4. Older pasted code used other names, and every kit builder takes `m` first:
      - `cone(a, b, r, n, c0, c1)` → `kit.spike(m, a, b, r, n, c0, c1)`;
      - `mirrorX(f, l)` → `kit.mirrorFaces(m, f, l)`;
      - `transformVerts(f, l, fn)` → `kit.transform(m, fn, f, l)` (the function comes first);
      - `sampleCurve(K, step)` → `kit.curve(K, step)`;
      - `face(ids, cols)` → `kit.addFace(m, ids, nil, cols)`;
      - `tube(K, o)` → `kit.tube(m, K, o)`; `blob(cf, size, d, fn)` → `kit.blob(m, cf, size, d, fn)`;
      - `col(h)` → `Color3.fromHex(h)`; `smoothstep` → `kit.smoothstep`; `mix(a, b, t)` → `a:Lerp(b, t)`; `out` → `m`.
   2. If the name is right, run the code `error("kit.tube is " .. tostring(kit.tube))`. The error reads `kit.tube is nil` when the Studio plugin is older than the server: tell the user to run `gaxia-rbx-tools:setup`, then reload the plugin.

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
- **Parent all the parts to one Folder or Model** named after the creature, and nothing else: a rock or post sunk into the ground beside it in the same Folder lowers the ground the float check measures from, and the creature then warns that it floats.
- **Make the Body part first**, then the parts that sit on it, then **edit the Body part once more** (its whole code, `settle`, the look ops): the check of each part looks at the parts already in the Folder, so only this last edit sees a Body part that hangs above its Legs part. When its `settle` moves the body, add that move (its `settle` entry gives it) to the points of the parts that sit on it (wings, eyes) and edit them again. A piece that touches another part counts as held when that part is held up: it stands on the ground, touches a part that does, or touches a piece of this part that does. Eyes set in the head, a leg whose shoulder is inside the body, and wings rooted in a body that stands on its legs are held. Parts that float don't hold each other up: a body above its Legs part warns even with the wings on it, and the wings' result says `it rests on another part that floats itself` until the body is fixed. Eyes off the head warn: up to about 1.5 studs away, `settle` sinks each into the head; farther, place them again from their recipe. Invisible parts and the HumanoidRootPart hold nothing.
- **Paired pieces:** build the right side (+X) first, then finish with `kit.mirrorFaces` (section 4).

## 3. A complete first creature: a snake

This is the whole `code`. Create it as a SmoothPlastic box with `position [x, 0, z]`, then add `settle` and the skin look ops from section 1. The result is 2,414 faces (4,784 triangles) and 13.2 studs long: an S-curve lying on the ground, the neck raised, gold eyes, and a forked tongue.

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

Every builder takes the mesh `m` first and appends faces with a color per corner. A **color** argument is one of:
- a Color3;
- a function that returns a Color3 (its arguments are in the table). Returning anything else, or a NaN color from a 0/0 in its math, raises an error that names your line;
- nil: the part's color. On `mesh create` that is the create's `color`; a later `mesh edit` of a colored mesh uses the color the mesh was first colored from (the part keeps it as `McpMeshFill`; parts made before plugin 7.7 give white there).

| function | does |
|---|---|
| `kit.new(55)` → `m` | an empty mesh with smoothing angle 55°; `m.P` holds the points, `m.F` the faces, `m.C` their corner colors |
| `kit.tube(m, knots, opts)` → `S, length` | sweeps an ellipse along a Catmull-Rom curve through the knots (see the next table): bodies, necks, tails, limbs, toes, claws, horns, tongues, fingers |
| `kit.blob(m, at, size, detail, color)` | an ellipsoid of full `size` at `at` (a Vector3, or a CFrame to turn it). `detail` from 3 (tiny) to 10 (a skull); a blob costs 12·detail² triangles (detail 4: 192, 6: 432, 8: 768, 10: 1,200). color: Color3 or `function(point, normal)` |
| `kit.spike(m, base, tip, radius, sides, baseColor, tipColor)` | a cone from the base center to the tip: spikes, teeth, frills. Colored from `baseColor` (nil: the part's color) to `tipColor` (nil: the base color). A function color is called with no arguments, so a blob's `function(point, normal)` fails here: pass a Color3 |
| `kit.membrane(m, left, right, bottom, top, opts)` | a sheet between four boundaries (a Coons patch): wing membranes, fins, sails, ears. `left` and `right` run from bottom to top, `bottom` and `top` from left to right, and the four meet at the corners (section 6.5). A boundary made of samples can be a slice of them (a fin along part of a body tube): it runs over the slice alone. A list of knots must go through `kit.curve` first |
| `kit.curve(knots, step)` → `S, length` | the samples of a curve without a tube: a boundary for `membrane` |
| `kit.curveAt(S, u)` | the point at `u` (0 to 1 of the length) along samples |
| `kit.bow(a, b, offset)` | a boundary from `a` to `b` pushed by `offset` at its middle: a scalloped membrane edge |
| `kit.pose(pivot, to, rot, scale)` | a rigid move: `(p − pivot)·scale`, turned by `rot`, placed at `to` |
| `kit.transform(m, fn, first, last)` | moves the points `first..last` (default: all) through `fn`, for example a pose |
| `kit.mirrorFaces(m, first, last)` | adds mirrored copies of the faces `first..last` (default: to the last face) across x = 0, facing out, with their colors |
| `kit.smoothstep(e0, e1, x)` | 0 below `e0`, 1 above `e1`, a smooth ramp between (`e0 > e1` ramps down) |
| `kit.addFace(m, ids, nil, colors)` | adds one face of 3 or 4 point ids with a color per corner, for hand-made faces (dragon/body.luau section 3). Repeated ids are dropped; with fewer than 3 or more than 4 left it adds nothing and returns nil |
| `kit.faceNormal(m.P, face)` | a face's normal, to check which way a hand-made face points |
| `kit.rng(seed)` | a seeded random function returning 0 to 1 |

**Sizes:** `kit.blob` takes the whole size, like a Part's `Size`: a shell 5 wide, 1.2 tall, and 3.5 long is `Vector3.new(5, 1.2, 3.5)`. A tube's `w` and `h` are half sizes: a leg 0.4 thick is `w = 0.2`.

Blend colors with `a:Lerp(b, t)`; make them with `Color3.fromHex("b3261e")`.

`kit.tube` knots and options:

| name | meaning |
|---|---|
| `knots` | a list of `{p = Vector3, w = half width, h = half height}`; `h` defaults to `w` |
| `sides` | 8–20 around the ellipse (default 12) |
| `step` | 0.1–0.4 studs between rings (default 0.3) |
| `lockUp` | spines: keeps the ellipse's top on the top side (section 6.1). Where the curve turns back over itself (a tail curled up and over the back), the top stays on the inside of the curl and the underside shows on the outside: a spike that must point out there uses `-smp.n` |
| `color` | a Color3, or `function(sample, cos, sin)` returning one per corner. `sin` is +1 at the section's top and −1 underneath; `sample.s` is the arc length and `sample.u` runs 0 to 1 along the curve. |
| `up` | the direction the section's top faces (default +Y). An upright tube (a leg, an ear) has no top of its own, so without `up` its `sin` side points a different way on every leg: pass `up = Vector3.new(0, 0, -1)` to put the top (`sin` = +1) on the front, `w` across and `h` front to back (a flat ear), or color it by height (`smp.p.Y`) |
| `startCap`, `endCap` | `"flat"` or `"point"`: closes that end, flat or pointed (nil leaves it open) |
| `tipColor` | the color of a pointed end (`startCap` or `endCap` = `"point"`; a flat end keeps the tube's color): a Color3, or a function of that end's sample |

`kit.tube` returns the samples `S`: `p`, `w`, `h`, `s`, `u`, plus the frame `t` (along the curve), `x` (side), and `n` (the section's up). Use them to place things along the tube (spikes, section 6.2; a tail tip), or pass them to `kit.membrane` as a boundary.

## 5. The build sheet

Write these before the first call. Scale the closest template's numbers to the brief. For scale: the dragon is 19 studs to the horn tips, 32 long, and 37 across the wings, and a 5-stud character reaches its knee; the wolf is 11 long and 6.5 tall at the ears.

0. **The brief checklist:**
   - every element the brief names, with its count: 8 legs, 7 body segments, 5 tail segments, 2 fingers per claw, 2 eyes, suckers, a ruff, a lighter underside;
   - every size the brief gives (length, height, width, span), each with the axis of the result's `size` it matches;
   - how each whole size splits into pieces: a crab 5 long from the claw tips to the back, with a shell 3.5 long, has 1.5 left for the claws ahead of the shell; a stag 9 tall at the antler tips with its shoulders at 5 has 4 left for the neck, head, and antlers.

   Section 7 checks each line.
1. **Where pieces join.** Every piece that grows out of another starts inside it: the first knot of a neck, leg, snout, tail, ear, finger, or horn tube lies inside the body or head it grows from, and a blob on a surface sinks half into it. A piece that only touches, or ends a little short, shows a seam or a gap. The float warning (section 7) catches every gap wider than about 0.3 studs, smaller ones only sometimes (straight above or beside a piece from 0.05), so start every piece inside and look at the joins in the screenshots.
2. **Spine:**
   - 9–20 knots from inside the skull to the tail tip, each with `p`, `w`, `h`;
   - one knot every 4–18% of the creature's length, closer where the spine bends (the dragon: 20 knots 1.3–3 apart over 32 studs; the wolf: 10 knots 0.7–1.7 apart over 11; the snake: 9 knots up to 2.4 apart over 13);
   - on the ground, a knot's y equals its `h`;
   - after a steep drop (a raised neck coming down to the ground), the next ground knot sits 0.1 higher and the one after it 0.02 higher. The curve overshoots past a steep knot, and the snake's belly sank 0.09 into the ground without this.
3. **Limbs:** 5–7 knots for a mammal's or a dragon's leg, from inside the shoulder or haunch muscle to inside the paw; 4 for a jointed animal's leg (6.10).
4. **Head at rest:**
   - the cranium's center and size;
   - the snout, jaw, and horn knots;
   - the pose: pivot, target, yaw, pitch, scale.
5. **Wings:** the root, elbow, and wrist; 4 finger tips; the body line the inner membrane ends on.
6. **Colors:** base, darker, lighter, belly, plates, bone or ivory, claws, mouth, eyes.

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
local SPIKE_BASE, SPIKE_TIP = Color3.fromHex("3a1010"), Color3.fromHex("d9cdb0")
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
2. **One continuous tube per limb**, from inside the muscle to inside the paw: `sides` 14, `step` 0.25, width 1.0–1.2 tapering to 0.5, `up = Vector3.new(0, 0, -1)` so every limb's `sin` = +1 side is its front.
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
   - **Directions:** `left` and `right` run from bottom to top; `bottom` and `top` run from left to right. So `left` starts where `bottom` starts, `right` starts where `bottom` ends, and `left` ends where `top` starts. A finger tube runs from the wrist to its tip, so it is a left or right boundary as it is. A boundary that runs the other way raises `the boundaries don't meet at the corners`: list its knots in reverse.
   - Between neighbouring fingers:
     - `left` finger A, `right` finger B, `bottom` the wrist (a point), `top` a scalloped trailing edge that curves toward the wrist by 22% of the gap between the tips: `kit.bow(tipA, tipB, (wrist - (tipA + tipB) / 2).Unit * 0.22 * (tipA - tipB).Magnitude)`;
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
  - an eye is 20–25% of the head's width (the dragon's 0.56 on a 2.6-wide head, the wolf's 0.36 on 1.56), and 30–40% on a cartoon face. Smaller eyes don't read in game;
  - the dragon: eye blob 0.56 × 0.44 × 0.56, #ffcc33, detail 6; slit pupil 0.09 × 0.34 × 0.12, #1a0800, 0.24 in front of the eye's center;
  - a round pupil is 0.4 of the eye. Put its center (eye depth − pupil depth) / 2 + 0.02 in front of the eye's center, so its front pokes 0.02 out: the wolf's 0.12 for a 0.1-deep pupil on a 0.3-deep eye (`eye * CFrame.new(0, 0, -0.12)` in animals/wolf.luau), the dragon's 0.24 for 0.12 on 0.56.
- **Cartoon eyes on the front** (an octopus, a fish): use a `d` whose Z part is the largest, for example `Vector3.new(0.35 * side, 0.2, -0.9).Unit`; a white eye, a black pupil, and a small white highlight blob up and to the side on the pupil.
- **A frog's eyes sit on top of its head**: a `d` whose Y part is the largest, for example `Vector3.new(0.45 * side, 0.8, -0.4).Unit`, half out of the skull.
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

### 6.8 Things along a tube's surface: suckers, spots, scales, an underside

- **The surface point** at angle θ on the section of sample `smp` (from the samples `kit.tube` returns): `smp.p + smp.x * (smp.w * cos θ) + smp.n * (smp.h * sin θ)`. θ = 90° is the section's top, −90° its underside, 0° its +x side.
- **The outward normal** there: `(smp.x * (cos θ / smp.w) + smp.n * (sin θ / smp.h)).Unit`.
- **Place the piece's center exactly on the point**, turned with `CFrame.lookAt(point, point + normal)`: half of it sinks in.
- **Rows**: walk the samples, one piece (or one pair) every 2–3 samples, sized from the tube's width there.
- **A lighter underside is a color, not pieces**: `color = function(smp, c, s) return BASE:Lerp(BELLY, smooth(-0.2, -0.6, s)) end`.

Suckers in two rows under a tentacle (`S` is what its `kit.tube` returned):

```luau
local SUCKER = Color3.fromHex("f2c6b0")
for i = 3, #S - 4, 3 do
	local smp = S[i]
	for _, deg in { -130, -50 } do -- off the bottom line, so a resting tentacle keeps them above the ground
		local th = math.rad(deg)
		local c, s = math.cos(th), math.sin(th)
		local at = smp.p + smp.x * (smp.w * c) + smp.n * (smp.h * s)
		local out = (smp.x * (c / smp.w) + smp.n * (s / smp.h)).Unit
		local r = 0.5 * math.min(smp.w, smp.h)
		kit.blob(m, CFrame.lookAt(at, at + out), Vector3.new(r, r, r * 0.5), 3, SUCKER)
	end
end
```

A sucker costs 108 triangles (detail 3), and each tentacle tube about 1,000–1,200 more: 8 tentacles with 30 suckers each come to about 35,000, so put them in three parts, or in two with at most about 20 suckers per tentacle (section 2: 15,000 per part).

A tentacle that curls up at its tip shows its suckers there; end it with `endCap = "point"` and knots that rise and turn back over the last 1.5 studs.

### 6.9 Four-legged mammals ([animals/wolf.luau](animals/wolf.luau))

Dogs, wolves, foxes, cats, deer, horses, bears: start from the wolf and change its numbers.

0. **Scale the wolf first.** Its shoulders are 4.5 above the ground. With `local s = shoulder / 4.5`, multiply every length in the file by `s` exactly once: every point (in `V3(…)` and in `CFrame.new(…)`), `w`, `h`, blob size, the paw's height, and the numbers compared with `smp.p` in the color functions (the tail's `smp.p.Z > 3.1`). A helper `local function P(x, y, z) return Vector3.new(x, y, z) * s end` keeps the file's numbers (`CFrame.new(P(0.5, 3.25, 1.45))`); a point already made with `P` isn't scaled again inside `leg()`. Then stretch z if the brief's length differs, and only then change what the brief and the table below change. Numbers made up from nothing came out as a thin body on stilts.
   - **The shoulder height is the top of the back**, not the spine's center: the chest knot sits about its `h` below the shoulder height (the wolf: y 3.7, h 0.92, the back at 4.62 over shoulders at 4.5). The chest is 0.4 of the shoulder height deep (the wolf: 1.84), and the legs show below it.
   - What changes from the wolf (a stag built this way: the neck rises 55°, the skull's center at 6.75 over shoulders at 5):

     | animal | neck and head | tail | legs |
     |---|---|---|---|
     | deer, horse, goat, llama | the neck rises 45–60° from the chest's front: 3 knots from the chest up into the skull. The skull's center at 1.3–1.4 × the shoulder height (a llama's 1.8), 0.15–0.2 × the body's length ahead of the chest. A longer, narrower skull; the snout as long as the skull | a deer's or a goat's is a stub: replace the wolf's knots after the hips with two, w 0.4 at 0.45 × s past the hips knot and w 0.12 at 0.85 × s past it, `endCap = "point"` with a white `tipColor`. A horse's hangs from the rump to 0.35 × the shoulder height | `w` × 0.7; a small dark hoof blob (0.35 × 0.3 × 0.4, times s) in place of the paw |
     | cat | the skull 0.8 × the wolf's; the snout 0.4 × the skull's length | long and thin (w 0.15 × s), curving up at its end | `w` × 0.8 |
     | bear | a short, thick neck; the head no higher than the shoulders | a stub | `w` × 1.4; paws × 1.4 |

1. **Spine: one tube** from inside the skull through the neck, chest, waist, and hips into the tail, `lockUp = true`. Give it a body's shape, not one width:
   - the chest is the deepest point (the wolf's h 0.92);
   - the waist is 15–20% slimmer, the belly tucked up;
   - the hips are a little wider than the waist.
2. **Tail**: the spine's last 4 knots. Thin at the root (w 0.3), widest in its middle (a bushy tail: 0.5), `endCap = "point"`. It hangs low behind; a dog's curls up, a deer's is a short stub.
3. **Neck ruff or mane**: one blob around the neck, wider than the neck, sunk into it and turned to follow its slope (`CFrame.fromOrientation(math.rad(-35), 0, 0)`). Not two balls on its sides.
4. **Snout**: a tube that starts inside the skull and tapers forward (w 0.5 → 0.25) until its nose tip is about one skull length ahead of the skull's center (the wolf: a skull 1.56 long centered at z −3.55, the nose tip at z −5.23), with a nose blob at its tip. Color its sides and underside with the muzzle color by `sin`.
5. **Ears**: flat tubes from inside the skull to a point: `w` across, `h` front to back and under half of `w` (flat, not a cone), `up = Vector3.new(0, 0, -1)`. About 0.6 × the skull's length long (1.0 for a rabbit), `w` at the root 0.3 × that length. Pale inside (the front, `sin` > 0), dark behind.
6. **Legs**: slim tubes from inside the body, w 0.4 tapering to 0.18, with `up = Vector3.new(0, 0, -1)` so every leg's `sin` = +1 side is its front (the wolf: a darker front, cream behind).
   - A frog or a toad: each hind leg one tube folded in a Z (the hip, the knee forward, the ankle back, a long foot forward), and webbed toes: toe tubes with a `kit.membrane` between neighbors.
   - Foreleg: straight down under the chest; the wrist a little back; the paw forward.
   - Hind leg: a thigh blob; the knee forward, the hock back, the paw under the hock. The knee knot sits at the thigh blob's lowest point, so below the body only the hock bends (the wolf: the hips knot at y 3.8, the thigh blob down to 2.47, the knee at 2.45, the hock at 1.45). A knee below the thigh blob shows as an S-shaped kink.
   - Paw: a blob resting on the ground (center y = half its height), black pads underneath by normal (`n.Y < -0.55`).
7. **Antlers or horns** (a deer, a goat): a tube per branch, each branch starting inside the one it grows from; build the right antler, then mirror it with the legs.
   - Wide antlers: each beam leaves the top of the skull outward, reaches x = 1–1.3 × the head's width at its widest, then curves up and back. Beams that rise straight up read as a gazelle's horns.
   - Tines: `kit.spike` from points on the beam (`kit.curveAt(beamSamples, u)` returns a Vector3), pointing forward and up, 0.3 × the beam's length.

### 6.10 Jointed animals: scorpions, spiders, insects, crabs ([animals/scorpion.luau](animals/scorpion.luau))

1. **Segments that show**: one flat blob per segment, overlapping the next by a quarter of its length, each 0.015 higher than the one in front of it. Color each with a darker rim by normal and near its back edge.
2. **A tail of segments**: blobs along a `kit.curve`. Each segment's blob is `CFrame.lookAt(middle, end)` and 1.35 times its share of the curve long, with a flat dark ring blob at each joint. A curled tail's curve rises behind the body and turns forward over the back.
3. **Legs**: one thin tube per leg (w 0.24 → 0.07, `sides` 8) with 4 knots:
   1. inside the body;
   2. the knee, the arch's highest point, out to the side;
   3. down and further out;
   4. the foot on the ground at y = w, `endCap = "flat"`.

   The front legs sweep forward, the back legs back. Dark joint bands come from `smp.u` in the color function. Build one side's legs and mirror them.

   **Joints that show** (a crab's legs with 3 bends, an insect's): with one knot per joint the curve rounds every bend into one smooth arc. Give each bend two knots, 0.12 before and 0.12 after it along the leg, so the leg runs straight between the joints and turns at them:

   ```luau
   -- J: the joints (inside the body, each bend, the foot); W: the half widths there
   local function jointedLeg(J: { Vector3 }, W: { number }, color: Color3, dark: Color3)
   	local knots = { { p = J[1], w = W[1] } }
   	for i = 2, #J - 1 do
   		table.insert(knots, { p = J[i] - (J[i] - J[i - 1]).Unit * 0.12, w = W[i] })
   		table.insert(knots, { p = J[i] + (J[i + 1] - J[i]).Unit * 0.12, w = W[i] })
   	end
   	table.insert(knots, { p = J[#J], w = W[#J] })
   	kit.tube(m, knots, { sides = 8, step = 0.2, endCap = "point", color = function(smp)
   		for i = 2, #J - 1 do
   			if (smp.p - J[i]).Magnitude < 0.13 then
   				return dark -- a dark band at each joint
   			end
   		end
   		return color
   	end })
   end
   ```
4. **Pincers**: an arm tube from inside the body, bent at the elbow; a hand blob; and **two finger tubes that start inside the hand**. The outer finger is fixed; the inner one curves toward it. Their tips are 0.3–0.5 apart (slightly open), `endCap = "point"`, with a dark `tipColor`.
   - Sizes, from the claw's reach (from the body's edge to the finger tips; the scorpion's: 7.2): the hand blob about 0.3 of the reach long (the scorpion's 2.1) and 1.7 × the wrist's width (2 × the last arm knot's `w`); each finger 1–1.3 × the hand's length (2.5–2.7), `w` at its root 0.3 × the hand's height. Shorter fingers read as a ball with two spikes.
   - Reach: the whole claw ends where the brief's length allows (section 5 item 0). When the brief leaves little length ahead of the body (a crab: 1.5 ahead of the shell), fold the claw: the elbow out to the side, the hand across the front of the face, the fingers pointing forward and in. The sizes above still hold, measured along the folded claw.
5. **A spider**: a round abdomen blob behind a smaller head-chest blob, the two overlapping; 8 legs, all starting inside the head-chest blob and fanned from its sides (none from the abdomen), whose knees rise 1.5–2 times the body's height; eyes as a cluster of small black blobs on the head's front. **An ant or a beetle**: three blobs in a row and 6 legs.

### 6.11 Birds and perches

1. **Body**: an egg blob, 0.75 × its height wide, leaning back 10–15°; a pale belly by its normal (`GOLD:Lerp(PALE, kit.smoothstep(-0.1, -0.5, n.Z))`).
2. **Head**: a blob sunk a quarter of its height into the body's top, not balanced on it (an owl's head is as wide as its body).
3. **A face disc** (an owl) is the head's own front, colored by normal: pale where `n.Z < -0.45`, a darker rim where `n.Z < -0.3`. A heart shape: the pale part stops at `n.Y < 0.3 + 0.9 * math.abs(n.X)`, which dips in the middle. A flattened blob in front of the head shows as a plate from the side.
4. **Eyes and beak**: eye blobs half sunk into the face; a hooked beak is a 3-knot tube from inside the face forward and then down, `endCap = "point"`.
5. **Folded wings**: a flattened blob per side (0.25 × its length thick), its center on the body's side so half of it sinks in, leaning back 15°. Feather tips: 3 flat tubes (`h` a third of `w`) from inside the wing's lower back end, pointing back and down.
6. **Tail**: 5 flat tubes fanned 15° apart, from inside the body's back down to what the bird sits on. Not a ball.
7. **Feet**: 3 toe tubes from inside a small foot blob on the perch's top, fanned −20°, 0°, 20°, curving down over the perch's front; a dark `kit.spike` claw at each toe's end. The body's bottom sits on the feet and 0.05 into the perch.
8. **The perch** is in the same frame, as a tube: a log 5 long and 1.2 thick lying along X is `kit.tube(m, {{p = Vector3.new(-2.5, 0.6, 0), w = 0.6}, {p = Vector3.new(2.5, 0.6, 0), w = 0.6}}, {sides = 16, startCap = "flat", endCap = "flat", color = WOOD})`. Built as its own `cylinder` part instead, a cylinder's length is its `size` y, so a lying log needs `span` (SKILL.md rule 5); `size [5, 1.2, 1.2]` with a turn made a standing column.

## 7. Check every part

After each `create` or `edit`, read the result, then look from four views: `view camera` with `front`, `right`, `top`, and `isometric`, each followed by `view screenshot`. Answer yes or no, fix the first no, and check again. Done when every line is yes.

- Checks 2 and 3 are about the whole creature: answer them after its last part, with the size of all its parts together (the Folder's bounding box, not one result's `size`), leaving out effect parts such as fire or a glow.
- A check about something the creature doesn't have (spikes, wings, fire, paws, a posed head) is a yes.

1. **No float warning.** The last result of every part has no `piece(s) float` and no `the main body … floats` warning. A float warning names each floating piece, or group of touching pieces (`(3 pieces)`), by its center in the part's frame (the numbers your code uses) and its height range, followed by the move that sinks it 15% into the nearest piece that can hold it: `[0.3, 3.4, -2.0] y 3.2 to 3.5 move [-0.06, -0.04, 0.16]`. `settle` makes these moves for you. A warning that is left after it (it says `The settle op could not move these`), or a part without it, needs the moves in the code, in four steps:
   1. Find the calls that made each entry: the blob, spike, or tube whose position is nearest its center; for a group, every call of that group.
   2. Add the move to those calls' points: a blob's position (`V3(x, y, z) + V3(dx, dy, dz)`), a spike's base and its tip, every knot of a tube.
      - A piece that `kit.mirrorFaces` made (its x < 0, a copy of a +X piece): change only the +X piece, by the +X piece's own move. The copy follows.
      - A piece built at rest and posed with `kit.pose`: add the move to the pose's `to` point only when every piece of the posed group is named with that one move. Otherwise add `rot:VectorToObjectSpace(move) / scale` (the pose's turn and scale) to that piece's own points.
   3. `the main body … floats`: move the main body by the move it names, and each piece that floats too by its own. What stands on the ground stays. When it names no move for the main body, it says why, and you change the pieces in the code:
      - `make them meet in the code`: the body's lowest piece reaches the ground before the body reaches its legs. The note gives two amounts: make what it stands on (the legs) the first amount taller, and they reach 15% into the body; or, when that lowest piece hangs below the rest (a tail), raise it by the second amount, and `settle` then brings the body down onto the legs.
      - `they stand outside it` or `it stands outside it`: the legs stand outside the body's width. Move them in under it, or widen it, until they reach into it.

      An entry of another piece can say `no move` too, with the fix:
      - `(no move: what can hold it stands only to its sides …)`: move those pieces in the code until they meet it.
      - `(no move yet: run again after the main body moves)`: move the main body first, then run the call again.
      - `(no move: it rests on another part that floats itself …)`: edit the part it rests on first (for the Body part, the last Body edit of section 2, with its `settle`), then edit this part again.
      - `(no move found …)`: the piece is far from what should hold it. Place it again from its recipe (the eyes: section 6.6), sunk 15% into what should hold it.
   4. Run the same call again and read the new result. Repeat until no float warning is left.

   A leg or claw that stands on the ground by itself touches the ground, so no warning names it, and a Legs part never warns about the body above it (the last Body edit does, section 2). In the front and side views, check that the top of every leg, and every wing root and tail base, reaches into the body with no background between them; in the top view, that none stands outside it; in the front view, that the eyes and other small parts sit in the head, not in front of it. A `float check skipped` note (more than 2,000 separate pieces) means: look at every join in the screenshots yourself.
2. **Every element of the brief is there**, counted against the brief checklist (section 5 item 0) in the screenshots: 8 legs means 8, 7 segments means 7.
3. **Every size is within 10% of the brief**: compare the whole creature's size (x, y, z) with the checklist's sizes.
4. `triangles` ≤ 15,000 and `non_manifold_edges` = 0. `open_edges` from tube ends buried inside other pieces are fine (the dragon's wings have 736).
5. The lowest points touch the ground: every paw, foot, and resting tail sits at y ≈ 0, and nothing goes below 0.
6. In the top view, the spikes run along the back's center line. The belly color shows only from below and the front.
7. Every limb is one bent tube, with no balls at the joints, and the paws splay outward.
8. In the isometric view the face shows: the eyes, teeth, and horns aren't hidden by the fire or a wing. Each eye is 20–25% of the head's width on a mammal, a reptile, or a bird, 30–40% on a cartoon face (6.6); a scorpion's, spider's, or insect's eyes are small beads, whatever their size.
9. In the side view the wings are angled surfaces, not a vertical board. The membranes show from above and from below.
10. The left and right sides match, with no dark or see-through patches (inside-out faces).
11. The head, eyes, and fire line up, because each part uses the same `headXf`.

If a screenshot matches the previous one although the camera moved, Studio is in the background and its viewport stopped redrawing. Ask the user to bring the Studio window forward.

## 8. Mistakes and their fixes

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
| a head, leg, ear, or snout hanging beside the body, or a `piece(s) float` or `the main body … floats` warning | a tube that starts on (or just off) the surface of what it grows from; no `settle` | `settle` after the run (section 1 item 4); a tube's first knot starts inside what it grows from (section 5 item 1) |
| an element of the brief missing after the float warnings cleared | pieces deleted to clear a warning | put it back and move it into what holds it (section 7 item 1) |
| a body like a sausage | one width along the whole spine | a deep chest, a slimmer waist, wider hips (6.9) |
| a ruff or mane of two balls | blobs stuck on the neck's sides | one blob around the neck, turned to its slope (6.9) |
| a snout like a cone stuck on a ball | a spike on the skull's surface | a tapering tube that starts inside the skull (6.9) |
| a body or tail whose segments don't show | one smooth tube | a blob per segment with dark rims and joint rings (6.10) |
| claws that are single spikes | the brief's two fingers skipped | two finger tubes from inside the hand, slightly open (6.10) |
| eyes too small to read | eyes sized like details | 20–25% of the head's width (6.6) |
| a model half again the brief's size | sizes guessed, not checked | the size gate (section 7 item 3) |
| a shell or body half its size, legs starting outside it | half sizes passed to `kit.blob` | a blob takes the whole size (section 4) |
| a stag with a level neck, a fox's tail, and stilts for legs | the wolf's numbers kept, or new ones made up | scale the wolf, then the table in 6.9 |
| an S-shaped kink in a hind leg | the knee below the thigh blob | the knee at the thigh blob's lowest point (6.9) |
| ears like cones or horns | `h` as big as `w` | `h` under half of `w`, 0.6 × the skull's length (6.9) |
| legs that should bend 3 times drawn as one smooth arc | one knot per joint | two knots at each bend (6.10) |
| a pincer like a ball with two spikes | fingers shorter than the hand | fingers as long as the hand (6.10) |
| an owl's face as a plate standing off the head | a flat blob in front of the head | color the head's front by normal (6.11) |
| a log standing up like a column | a cylinder's length put in `size` x | a tube along X, or `span` (6.11) |

## 9. The templates

The wolf and the scorpion are one part each. Each file is the whole `code` of the part's `run` op; build it with `position [x, 0, z]`, `settle`, and the look ops. The counts are what Studio reports: it drops a few faces of no area, so a count up to 1% lower is the same model.

| file | part | material and look ops | faces / triangles | size (x × y × z) |
|---|---|---|---|---|
| [animals/wolf.luau](animals/wolf.luau) | Wolf | SmoothPlastic; cavity 0.45, color_noise 0.03 | 5,836 / 11,602 | 1.95 × 6.47 × 11.01 |
| [animals/scorpion.luau](animals/scorpion.luau) | Scorpion | SmoothPlastic; cavity 0.5, color_noise 0.03 | 7,314 / 14,516 | 8.53 × 7.04 × 15.52 |

### The dragon, part by part

Each file is the whole `code` of its part's `run` op.

| file | part | material and look ops | faces / triangles |
|---|---|---|---|
| [dragon/body.luau](dragon/body.luau) | DragonBody | SmoothPlastic; cavity 0.45, color_noise 0.03 | 6,694 / 12,378 |
| [dragon/legs.luau](dragon/legs.luau) | DragonLegs | SmoothPlastic; cavity 0.45, color_noise 0.03 | 5,428 / 10,664 |
| [dragon/wings.luau](dragon/wings.luau) | DragonWings | SmoothPlastic; color_noise 0.025 | 6,608 / 13,040 |
| [dragon/eyes.luau](dragon/eyes.luau) | DragonEyes | Neon | 540 / 1,080 |
| [dragon/fire.luau](dragon/fire.luau) | DragonFire | Neon; noise 0.12, plus a PointLight | 3,032 / 5,924 |

1. Create a Folder (for example `Workspace.Dragon`).
2. Make five `mesh create` calls, the body first, each with:
   - the same `position` on the ground (the dragon was built at [0, 0, 60]);
   - code = the file, then `settle`;
   - the file's material and look ops.
3. Add the PointLight to the fire part.

The body part measures 15.8 × 19.1 × 32.1 studs; the wings span 37.1.

## 10. Report

- **Parts**: each path, its material, and its triangles.
- **Warnings**: the last result's `warnings` of every part, word for word, or `none`.
- **Checks**: each of section 7, yes or no.
- **Screenshots**: front and isometric.
- **Open items**: what differs from the brief, and what is left to do.
