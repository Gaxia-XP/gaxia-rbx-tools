--!strict
--!optimize 2
-- ============================================================
-- Sculpt (ModuleScript)
-- Location : beside the shape modules (ServerStorage/CodeModels/Sculpt)
-- Purpose  : Modelling helpers for meshes written as code. Pure Luau (Vector3 and Color3 only), so a
--            shape module runs in Studio, in the game, and outside Studio for the Blender bake.
-- API      : pipes and turned parts: tube · sweep · cord · lathe · ball
--            boxes and plates: shell · sheet · panel · slab, with even and roundRect for their outlines
--            soft bodies: blob over a field of egg, limb and melt; ribbon and stick on its skin
--            finish: metal · ground. Building blocks: newShape · add · rings · curve · smooth · spow
-- Units    : studs. Shapes are written with z up and +Y = front; add() converts to Roblox axes
--            (y up, front = -Z).
-- ============================================================

--- One mesh as plain lists. `tints` (sparse) overrides the face colour at single points.
--- `normals` (sparse) are exact directions from a soft body's field: smoother light than its faces give.
--- `shadow`: the shape is the shadow on the floor; its baked light sets how see-through it is.
export type Shape = {
	points: { Vector3 },
	faces: { { number } },
	colors: { Color3 },
	tints: { [number]: Color3 },
	normals: { [number]: Vector3 },
	shadow: boolean?,
}
--- How a part looks beyond its colours. `material` is a name in Enum.Material.
export type Dress = { transparency: number?, reflectance: number?, material: string?, castShadow: boolean? }
--- Parts that darken each other in the bake: how far they reach (studs) and how dark it gets (0..1).
--- `floor`: the ground darkens them too. `soft`: evens the shadow out once more, for soft bodies.
export type BakeGroup = { parts: { string }, reach: number, strength: number, floor: boolean?, soft: boolean? }
--- What a model module returns.
export type Model = {
	--- The maker of every part, by name. `look` is one of `looks` (another coat, another paint).
	shapes: { [string]: (look: string?) -> Shape },
	looks: { string }?,
	--- Where a part goes when that isn't the origin, in Roblox axes. Several places = that many copies.
	places: { [string]: { Vector3 } }?,
	dress: { [string]: Dress }?,
	--- Left out: one group of every part. A part in no group stays fully lit. "Ground" is added by the bake.
	bake: { BakeGroup }?,
}
export type Field = (x: number, y: number, z: number) -> number
export type Map = (u: number, v: number) -> Vector3
type SweepOptions = { n: number, k: number?, cap: number?, round: number?, color: Color3 }

const Sculpt = {}

const V3 = Vector3.new
const sin, cos, pi, abs, min, max, floor, sqrt = math.sin, math.cos, math.pi, math.abs, math.min, math.max, math.floor, math.sqrt

--- An empty shape.
function Sculpt.newShape(): Shape
	return { points = {}, faces = {}, colors = {}, tints = {}, normals = {} }
end

--- |x|^p with x's sign: turns circles into rounded squares.
const function spow(x: number, p: number): number
	return if x < 0 then -((-x) ^ p) else x ^ p
end
Sculpt.spow = spow

--- 0 below a, 1 above b, smooth between (a > b ramps down).
const function smooth(a: number, b: number, x: number): number
	const t = math.clamp((x - a) / (b - a), 0, 1)
	return t * t * (3 - 2 * t)
end
Sculpt.smooth = smooth

--- Adds one piece. `color` is one colour or one per face; `tints` colours single points (gaps are fine).
--- Pieces are turned outwards by the sign of their volume, so make an inside wall (a slot, a cup)
--- part of one closed piece: on its own it would be turned to face away.
const function add(s: Shape, pts: { Vector3 }, faces: { { number } }, color: Color3 | { Color3 }, tints: { [number]: Color3 }?)
	const base = #s.points
	local mid = Vector3.zero
	for _, p in pts do
		mid += p
	end
	mid /= #pts
	local volume = 0
	for _, f in faces do
		const a = pts[f[1]] - mid
		for i = 2, #f - 1 do
			volume += a:Dot((pts[f[i]] - mid):Cross(pts[f[i + 1]] - mid))
		end
	end
	for i, p in pts do
		s.points[base + i] = V3(p.X, p.Z, -p.Y)
		if tints then
			s.tints[base + i] = tints[i]
		end
	end
	for index, f in faces do
		const n = #f
		const out = table.create(n, 0)
		for i = 1, n do
			out[if volume < 0 then n + 1 - i else i] = f[i] + base
		end
		s.faces[#s.faces + 1] = out
		s.colors[#s.colors + 1] = if type(color) == "table" then (color :: { Color3 })[index] else color :: Color3
	end
end
Sculpt.add = add

--- Point u (0..1) of a Catmull-Rom curve through `c`.
const function curve(c: { Vector3 }, u: number): Vector3
	const segments = #c - 1
	const i = min(floor(u * segments), segments - 1)
	const t = u * segments - i
	const p1, p2 = c[i + 1], c[i + 2]
	const p0 = c[i] or p1 * 2 - p2
	const p3 = c[i + 3] or p2 * 2 - p1
	return (p1 * 2 + (p2 - p0) * t + (p0 * 2 - p1 * 5 + p2 * 4 - p3) * (t * t) + (p1 * 3 - p0 - p2 * 3 + p3) * (t * t * t)) * 0.5
end
Sculpt.curve = curve

--- Outline of a rounded w x d rectangle, k + 1 points per corner, counter-clockwise.
const function roundRect(w: number, d: number, r: number, k: number): { Vector3 }
	const rr = min(r, w * 0.4995, d * 0.4995)
	const out = {}
	for q = 0, 3 do
		const cx = if q == 0 or q == 3 then w / 2 - rr else rr - w / 2
		const cy = if q < 2 then d / 2 - rr else rr - d / 2
		for i = 0, k do
			const a = (q + i / k) * pi / 2
			out[#out + 1] = V3(cx + rr * cos(a), cy + rr * sin(a), 0)
		end
	end
	return out
end
Sculpt.roundRect = roundRect

--- `n` points spaced evenly along a closed outline, starting at its first point. `stretch`: how many
--- studs one unit of X is worth (1 for a flat outline, more for one in a map's units). Uneven points are what makes a
--- curved panel cave in between them.
function Sculpt.even(outline: { Vector3 }, n: number, stretch: number): { Vector3 }
	const m = #outline
	const function gap(i: number): number
		const d = outline[i % m + 1] - outline[i]
		return sqrt((d.X * stretch) ^ 2 + d.Y ^ 2 + d.Z ^ 2)
	end
	local total = 0
	for i = 1, m do
		total += gap(i)
	end
	const out = table.create(n)
	local i, walked = 1, 0
	for k = 0, n - 1 do
		const want = total * k / n
		while i < m and walked + gap(i) < want do
			walked += gap(i)
			i += 1
		end
		out[k + 1] = outline[i]:Lerp(outline[i % m + 1], math.clamp((want - walked) / max(gap(i), 1e-9), 0, 1))
	end
	return out
end

--- Joins equal rings of points into quads. `closed`: the last ring meets the first.
--- `caps`: closes both ends with one face each. `open`: the rings themselves don't close.
const function rings(list: { { Vector3 } }, closed: boolean, caps: boolean, open: boolean?): ({ Vector3 }, { { number } })
	const m = #list[1]
	const pts: { Vector3 }, faces: { { number } } = {}, {}
	for _, ring in list do
		table.move(ring, 1, m, #pts + 1, pts)
	end
	const n = #list
	for i = 0, if closed then n - 1 else n - 2 do
		const next = (i + 1) % n
		for j = 0, if open then m - 2 else m - 1 do
			const k = (j + 1) % m
			faces[#faces + 1] = { i * m + j + 1, i * m + k + 1, next * m + k + 1, next * m + j + 1 }
		end
	end
	if caps then
		const a, b = table.create(m, 0), table.create(m, 0)
		for j = 1, m do
			a[j] = m + 1 - j
			b[j] = (n - 1) * m + j
		end
		faces[#faces + 1] = a
		faces[#faces + 1] = b
	end
	return pts, faces
end
Sculpt.rings = rings

--- A rounded bar along `path`; `sizes` = (width, depth) at each control point, `right` = the direction
--- of the width. Its ends are flat: a knob is better as a `lathe`.
const function sweep(s: Shape, path: { Vector3 }, sizes: { Vector3 }, right: Vector3, o: SweepOptions)
	const n, k, cap, round = o.n, o.k or 2, o.cap or 0.1, o.round or 0.42
	const p: { Vector3 }, t: { Vector3 } = table.create(n), table.create(n)
	for i = 1, n do
		p[i] = curve(path, (i - 1) / (n - 1))
	end
	for i = 1, n do
		t[i] = (p[min(i + 1, n)] - p[max(i - 1, 1)]).Unit
	end
	const list: { { Vector3 } } = {}
	const function ring(at: Vector3, along: Vector3, w: number, d: number)
		const x = (right - along * right:Dot(along)).Unit
		const y = along:Cross(x)
		const out = {}
		for i, q in roundRect(w, d, round * min(w, d), k) do
			out[i] = at + x * q.X + y * q.Y
		end
		list[#list + 1] = out
	end
	const CAP = { { 0, 0.55 }, { 0.35, 0.82 }, { 1, 1 } }
	for i = 1, n do
		const size = curve(sizes, (i - 1) / (n - 1))
		if (i == 1 or i == n) and cap > 0 then
			for c = 1, 3 do
				const e = CAP[if i == 1 then c else 4 - c]
				const shrink = 2 * cap * (1 - e[2])
				ring(p[i] + t[i] * (cap * (1 - e[1]) * (if i == 1 then -1 else 1)), t[i], size.X - shrink, size.Y - shrink)
			end
		else
			ring(p[i], t[i], size.X, size.Y)
		end
	end
	const pts, faces = rings(list, false, true)
	add(s, pts, faces, o.color)
end
Sculpt.sweep = sweep

--- A round pipe of radius r through `path`. The frame is carried along the curve, so it can
--- turn any way without twisting. `r2`: radius at the far end. `sides` defaults to 8.
function Sculpt.tube(s: Shape, path: { Vector3 }, r: number, n: number, color: Color3, sides: number?, r2: number?)
	const m = sides or 8
	const p: { Vector3 }, list: { { Vector3 } } = table.create(n), {}
	for i = 1, n do
		p[i] = curve(path, (i - 1) / (n - 1))
	end
	local x = Vector3.zero
	for i = 1, n do
		const along = (p[min(i + 1, n)] - p[max(i - 1, 1)]).Unit
		if i == 1 then
			x = if abs(along.Z) < 0.9 then Vector3.zAxis else Vector3.xAxis
		end
		x = (x - along * x:Dot(along)).Unit
		const y = along:Cross(x)
		const radius = r + ((r2 or r) - r) * (i - 1) / (n - 1)
		const function ring(shift: number, scale: number)
			const out = table.create(m)
			for j = 0, m - 1 do
				const a = 2 * pi * j / m
				out[j + 1] = p[i] + along * shift + (x * cos(a) + y * sin(a)) * (radius * scale)
			end
			list[#list + 1] = out
		end
		if i == 1 then
			ring(-radius * 0.5, 0.6)
		end
		ring(0, 1)
		if i == n then
			ring(radius * 0.5, 0.6)
		end
	end
	const pts, faces = rings(list, false, true)
	add(s, pts, faces, color)
end

--- An ellipsoid of half-size r.
const function ball(s: Shape, c: Vector3, r: Vector3, color: Color3, nu: number, nv: number)
	const pts, faces = {}, {}
	for i = 1, nv - 1 do
		const th = pi * i / nv
		for j = 0, nu - 1 do
			const a = 2 * pi * j / nu
			pts[#pts + 1] = c + r * V3(sin(th) * cos(a), sin(th) * sin(a), cos(th))
		end
	end
	pts[#pts + 1] = c + V3(0, 0, r.Z)
	pts[#pts + 1] = c - V3(0, 0, r.Z)
	const top, bottom, last = #pts - 1, #pts, (nv - 2) * nu
	for j = 0, nu - 1 do
		const k = (j + 1) % nu
		for i = 0, nv - 3 do
			faces[#faces + 1] = { i * nu + j + 1, (i + 1) * nu + j + 1, (i + 1) * nu + k + 1, i * nu + k + 1 }
		end
		faces[#faces + 1] = { top, j + 1, k + 1 }
		faces[#faces + 1] = { bottom, last + k + 1, last + j + 1 }
	end
	add(s, pts, faces, color)
end
Sculpt.ball = ball

--- Turns a profile around an axis: lamps, wheels, bells. `profile` = V3(radius, height, 0) from
--- one end to the other; `colors` = one per band (or one for all). An end with radius 0 closes itself.
function Sculpt.lathe(s: Shape, at: Vector3, axis: Vector3, profile: { Vector3 }, sides: number, colors: Color3 | { Color3 })
	const w = axis.Unit
	const x = (if abs(w.Z) < 0.9 then Vector3.zAxis else Vector3.xAxis):Cross(w).Unit
	const y = w:Cross(x)
	const pts, faces, tones = {}, {}, {}
	const starts: { number } = {}
	for i, q in profile do
		starts[i] = #pts
		if q.X < 1e-6 then
			pts[#pts + 1] = at + w * q.Y
		else
			for j = 0, sides - 1 do
				const a = 2 * pi * j / sides
				pts[#pts + 1] = at + w * q.Y + (x * cos(a) + y * sin(a)) * q.X
			end
		end
	end
	for i = 1, #profile - 1 do
		const a, b = starts[i], starts[i + 1]
		const pointA, pointB = profile[i].X < 1e-6, profile[i + 1].X < 1e-6
		for j = 0, sides - 1 do
			const k = (j + 1) % sides
			if pointA and pointB then
				break
			end
			faces[#faces + 1] = if pointA then { a + 1, b + k + 1, b + j + 1 }
				elseif pointB then { a + j + 1, a + k + 1, b + 1 }
				else { a + j + 1, a + k + 1, b + k + 1, b + j + 1 }
			tones[#tones + 1] = if type(colors) == "table" then (colors :: { Color3 })[i] else colors :: Color3
		end
	end
	add(s, pts, faces, tones)
end

--- A cord along a closed loop of points; `up` keeps its cross-section level.
function Sculpt.cord(s: Shape, p: { Vector3 }, r: number, color: Color3, k: number, up: Vector3)
	const n = #p
	const list = table.create(n)
	for i = 1, n do
		const along = (p[i % n + 1] - p[(i - 2) % n + 1]).Unit
		const x = along:Cross(up).Unit
		const y = x:Cross(along)
		const ring = table.create(k)
		for j = 0, k - 1 do
			const a = 2 * pi * j / k
			ring[j + 1] = p[i] + (x * cos(a) + y * sin(a)) * r
		end
		list[i] = ring
	end
	const pts, faces = rings(list, true, false)
	add(s, pts, faces, color)
end

-- Unit normal of a mapped surface, du x dv.
const function mapNormal(map: Map, u: number, v: number): Vector3
	const e = 0.004
	return (map(u + e, v) - map(u - e, v)):Cross(map(u, v + e) - map(u, v - e)).Unit
end

--- A curved plate with thickness and rounded edges, for bodywork, windows and boards.
--- `map(u, v)` places it (outside = du x dv); `outline` is a loop of V3(u, v, 0).
--- `inner` is a hole (a loop with as many points, starting at the same corner) or one V3(u, v, 0) the
--- plate is filled towards. One hole per panel: for two, make two halves.
--- `rows` = rings between the two; more rows give the shadow bake more points to work with.
function Sculpt.panel(s: Shape, map: Map, outline: { Vector3 }, inner: { Vector3 } | Vector3, thick: number, bevel: number, rows: number, color: Color3, back: Color3?)
	const m = #outline
	const hole = type(inner) == "table"
	const list: { { Vector3 } } = {}
	const tones: { Color3 } = {}
	const inside = back or color
	-- one ring: t = 0 at the hole/centre, 1 at the outline; `inset` is in the map's units
	const function ring(t: number, inset: number, depth: number, tone: Color3)
		const out = table.create(m)
		for j = 1, m do
			const a = if hole then (inner :: { Vector3 })[j] else inner :: Vector3
			const b = outline[j]
			const span = (b - a).Magnitude
			const q = a:Lerp(b, math.clamp(t + inset / max(span, 1e-6), 0, 1))
			out[j] = map(q.X, q.Y) - mapNormal(map, q.X, q.Y) * depth
		end
		list[#list + 1] = out
		tones[#list] = tone
	end
	const c = bevel * 0.3
	const first = if hole then 0 else 1
	if hole then
		ring(0, 0, thick - bevel, color)
		ring(0, 0, bevel, color)
		ring(0, c, c, color)
		ring(0, bevel, 0, color)
	end
	for r = 1, rows - 1 do
		ring(r / rows, 0, 0, color)
	end
	ring(1, -bevel, 0, color)
	ring(1, -c, c, color)
	ring(1, 0, bevel, color)
	ring(1, 0, thick - bevel, color)
	ring(1, -c, thick - c, inside)
	ring(1, -bevel, thick, inside)
	for r = rows - 1, 1, -1 do
		ring(r / rows, 0, thick, inside)
	end
	if hole then
		ring(0, bevel, thick, inside)
		ring(0, c, thick - c, inside)
	end
	const pts, faces = rings(list, hole, first == 1)
	const colors = table.create(#faces, color)
	for i in faces do
		const row = (i - 1) // m + 1
		colors[i] = tones[min(row, #tones)]
	end
	if not hole then
		colors[#faces - 1], colors[#faces] = color, inside
	end
	add(s, pts, faces, colors)
end

--- A flat rounded plate: `outline` in the plane at `at` spanned by `x` and `y`; it grows by
--- `thick` towards -(x cross y). Facing the front: x = -xAxis, y = zAxis. Back: xAxis, zAxis.
--- Right (+X): yAxis, zAxis. Left: -yAxis, zAxis. Top: xAxis, yAxis.
function Sculpt.slab(s: Shape, at: Vector3, x: Vector3, y: Vector3, outline: { Vector3 }, centre: Vector3, thick: number, bevel: number, rows: number, color: Color3)
	Sculpt.panel(s, function(u: number, v: number): Vector3
		return at + x * u + y * v
	end, outline, centre, thick, bevel, rows, color)
end

--- A box with soft corners: appliances, cases, cushions, car bodies. From above it is w x d with corners
--- of radius r. `profile` = V3(how far in, height, 0) from the bottom up, at most r in: that rounds the
--- edges and waists. `n` points around; `colors` = one per band, or one for all. Both ends are closed.
function Sculpt.shell(s: Shape, at: Vector3, w: number, d: number, r: number, profile: { Vector3 }, n: number, colors: Color3 | { Color3 })
	const list: { { Vector3 } } = {}
	const outline = Sculpt.even(roundRect(w, d, r, 8), n, 1)
	for i, q in profile do
		const ring = table.create(n)
		for j, p in outline do
			const c = V3(math.clamp(p.X, r - w / 2, w / 2 - r), math.clamp(p.Y, r - d / 2, d / 2 - r), 0)
			ring[j] = at + c + (p - c).Unit * (r - q.X) + Vector3.zAxis * q.Y
		end
		list[i] = ring
	end
	const pts, faces = rings(list, false, true)
	const tones = table.create(#faces)
	for f in faces do
		const band = if f == #faces - 1 then 1 else min((f - 1) // n + 1, #profile - 1) -- the last two are the ends
		tones[f] = if type(colors) == "table" then (colors :: { Color3 })[band] else colors :: Color3
	end
	add(s, pts, faces, tones)
end

--- A two-sided sheet over u, v = -1..1 (canopies, cushions). `color` may depend on (u, v).
function Sculpt.sheet(s: Shape, map: Map, nu: number, nv: number, thick: number, color: Color3 | ((number, number) -> Color3), under: Color3?)
	const pts, faces, tones = {}, {}, {}
	for side = 0, 1 do
		for i = 0, nu do
			for j = 0, nv do
				const u, v = -1 + 2 * i / nu, -1 + 2 * j / nv
				const p = map(u, v)
				if side == 0 then
					pts[#pts + 1] = p
				else
					const cu, cv = math.clamp(u, -0.98, 0.98), math.clamp(v, -0.98, 0.98)
					pts[#pts + 1] = p - mapNormal(map, cu, cv) * thick
				end
			end
		end
	end
	const half = (nu + 1) * (nv + 1)
	const function id(i: number, j: number): number
		return i * (nv + 1) + j + 1
	end
	const function tone(i: number, j: number): Color3
		return if type(color) == "function" then (color :: any)(-1 + 2 * (i + 0.5) / nu, -1 + 2 * (j + 0.5) / nv) else color :: any
	end
	for i = 0, nu - 1 do
		for j = 0, nv - 1 do
			faces[#faces + 1] = { id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1) }
			tones[#tones + 1] = tone(i, j)
			faces[#faces + 1] = { half + id(i, j), half + id(i, j + 1), half + id(i + 1, j + 1), half + id(i + 1, j) }
			tones[#tones + 1] = under or tone(i, j)
		end
	end
	const function edge(a: number, b: number, c: Color3)
		faces[#faces + 1] = { b, a, half + a, half + b }
		tones[#tones + 1] = c
	end
	for i = 0, nu - 1 do
		edge(id(i, 0), id(i + 1, 0), tone(i, 0))
		edge(id(i + 1, nv), id(i, nv), tone(i, nv - 1))
	end
	for j = 0, nv - 1 do
		edge(id(nu, j), id(nu, j + 1), tone(nu - 1, j))
		edge(id(0, j + 1), id(0, j), tone(0, j))
	end
	add(s, pts, faces, tones)
end

-- ── Soft bodies: a distance field turned into one seamless skin ──

--- Smallest of a and b with a soft joint of width k: melts two masses into each other.
const function melt(a: number, b: number, k: number): number
	const h = max(k - abs(a - b), 0) / k
	return min(a, b) - h * h * k * 0.25
end
Sculpt.melt = melt

--- Distance-like value of an ellipsoid with centre c and half-size r.
function Sculpt.egg(x: number, y: number, z: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): number
	const px, py, pz = (x - cx) / rx, (y - cy) / ry, (z - cz) / rz
	const k0 = sqrt(px * px + py * py + pz * pz)
	const gx, gy, gz = px / rx, py / ry, pz / rz
	const k1 = sqrt(gx * gx + gy * gy + gz * gz)
	return if k1 < 1e-9 then -min(rx, ry, rz) else k0 * (k0 - 1) / k1
end

--- Distance to a limb from a (radius ra) to b (radius rb).
function Sculpt.limb(x: number, y: number, z: number, ax: number, ay: number, az: number, ra: number, bx: number, by: number, bz: number, rb: number): number
	const vx, vy, vz = bx - ax, by - ay, bz - az
	const px, py, pz = x - ax, y - ay, z - az
	const t = math.clamp((px * vx + py * vy + pz * vz) / (vx * vx + vy * vy + vz * vz), 0, 1)
	const dx, dy, dz = px - vx * t, py - vy * t, pz - vz * t
	return sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * t)
end

-- Gradient of a field (not normalised), 4 samples.
const function slope(field: Field, p: Vector3): Vector3
	const e = 0.006
	const a, b = field(p.X + e, p.Y - e, p.Z - e), field(p.X - e, p.Y - e, p.Z + e)
	const c, d = field(p.X - e, p.Y + e, p.Z - e), field(p.X + e, p.Y + e, p.Z + e)
	return V3(a - b - c + d, -a - b + c + d, -a + b - c + d) / (4 * e)
end

--- Moves p onto the field's surface in `steps` (default 3); returns the point and its outward normal.
const function stick(field: Field, p: Vector3, steps: number?): (Vector3, Vector3)
	local g = Vector3.zAxis
	for _ = 1, steps or 3 do
		g = slope(field, p)
		p -= g * (field(p.X, p.Y, p.Z) / max(g:Dot(g), 0.05))
	end
	return p, g.Unit
end
Sculpt.stick = stick

--- Skins `field` (negative inside) between lo and hi with cells of `cell` studs: one closed mesh
--- with even quads (surface nets, relaxed and stuck to the surface). `paint(p, n)` colours each
--- point; `pose` moves the finished points. Cost: about 25 field calls per point of the result.
function Sculpt.blob(s: Shape, field: Field, lo: Vector3, hi: Vector3, cell: number, paint: (Vector3, Vector3) -> Color3, pose: ((Vector3) -> Vector3)?)
	const nx, ny, nz = math.ceil((hi.X - lo.X) / cell), math.ceil((hi.Y - lo.Y) / cell), math.ceil((hi.Z - lo.Z) / cell)
	const sy, sx = nz + 1, (ny + 1) * (nz + 1)
	const value = table.create((nx + 1) * sx, 1)
	-- blocks of 4 x 4 x 4 nodes; a block far from the surface keeps one value
	const reach = cell * 5.5
	for bi = 0, nx, 4 do
		for bj = 0, ny, 4 do
			for bk = 0, nz, 4 do
				const middle = field(lo.X + (bi + 1.5) * cell, lo.Y + (bj + 1.5) * cell, lo.Z + (bk + 1.5) * cell)
				const far = abs(middle) > reach
				for i = bi, min(bi + 3, nx) do
					for j = bj, min(bj + 3, ny) do
						for k = bk, min(bk + 3, nz) do
							value[i * sx + j * sy + k + 1] = if far then middle else field(lo.X + i * cell, lo.Y + j * cell, lo.Z + k * cell)
						end
					end
				end
			end
		end
	end
	const pts: { Vector3 }, faces: { { number } } = {}, {}
	const cellPoint: { [number]: number } = {}
	const CORNERS = { V3(0, 0, 0), V3(0, 0, 1), V3(0, 1, 0), V3(0, 1, 1), V3(1, 0, 0), V3(1, 0, 1), V3(1, 1, 0), V3(1, 1, 1) }
	const EDGES = { { 1, 2 }, { 3, 4 }, { 5, 6 }, { 7, 8 }, { 1, 3 }, { 2, 4 }, { 5, 7 }, { 6, 8 }, { 1, 5 }, { 2, 6 }, { 3, 7 }, { 4, 8 } }
	const v = table.create(8, 0)
	for i = 0, nx - 1 do
		for j = 0, ny - 1 do
			for k = 0, nz - 1 do
				const at = i * sx + j * sy + k + 1
				v[1], v[2], v[3], v[4] = value[at], value[at + 1], value[at + sy], value[at + sy + 1]
				v[5], v[6], v[7], v[8] = value[at + sx], value[at + sx + 1], value[at + sx + sy], value[at + sx + sy + 1]
				local inside = 0
				for c = 1, 8 do
					if v[c] < 0 then
						inside += 1
					end
				end
				if inside > 0 and inside < 8 then
					local sum, count = Vector3.zero, 0
					for _, e in EDGES do
						const a, b = v[e[1]], v[e[2]]
						if (a < 0) ~= (b < 0) then
							sum += CORNERS[e[1]]:Lerp(CORNERS[e[2]], a / (a - b))
							count += 1
						end
					end
					pts[#pts + 1] = lo + (V3(i, j, k) + sum / count) * cell
					cellPoint[at] = #pts
				end
			end
		end
	end
	for i = 1, nx - 1 do
		for j = 1, ny - 1 do
			for k = 1, nz - 1 do
				const at = i * sx + j * sy + k + 1
				const here = value[at] < 0
				for axis, step in { sx, sy, 1 } do
					if here ~= (value[at + step] < 0) then
						const p, q = if axis == 1 then sy else sx, if axis == 3 then sy else 1
						const a, b, c, d = cellPoint[at - p - q], cellPoint[at - q], cellPoint[at], cellPoint[at - p]
						if a and b and c and d then
							-- axis 2 spans (x, z), which is left-handed
							const flip = here ~= (axis == 2)
							faces[#faces + 1] = if flip then { a, b, c, d } else { d, c, b, a }
						end
					end
				end
			end
		end
	end
	-- even out the quads, then stick every point to the surface
	const n = #pts
	for _ = 1, 3 do
		const sum, count = table.create(n, Vector3.zero), table.create(n, 0)
		for _, f in faces do
			for c = 1, 4 do
				const a, b = f[c], f[c % 4 + 1]
				sum[a] += pts[b]
				count[a] += 1
				sum[b] += pts[a]
				count[b] += 1
			end
		end
		for i = 1, n do
			pts[i] = stick(field, pts[i]:Lerp(sum[i] / max(count[i], 1), 0.6), 1)
		end
	end
	const tints, base = table.create(n), #s.points
	for i = 1, n do
		const p, normal = stick(field, pts[i], 2)
		tints[i] = paint(p, normal)
		pts[i] = if pose then pose(p) else p
		const out = if pose then (pose(p + normal * 0.01) - pts[i]).Unit else normal
		s.normals[base + i] = V3(out.X, out.Z, -out.Y)
	end
	add(s, pts, faces, Color3.new(1, 1, 1), tints)
end

--- A thin raised line drawn on a field's surface (mouths, toes, seams): `path` is stuck to the
--- skin, `w` wide and `h` high, thinner towards both ends.
function Sculpt.ribbon(s: Shape, field: Field, path: { Vector3 }, n: number, w: number, h: number, color: Color3, pose: ((Vector3) -> Vector3)?)
	const p, up = table.create(n), table.create(n)
	for i = 1, n do
		p[i], up[i] = stick(field, curve(path, (i - 1) / (n - 1)))
	end
	const list = table.create(n)
	for i = 1, n do
		const along = (p[min(i + 1, n)] - p[max(i - 1, 1)]).Unit
		const x = along:Cross(up[i]).Unit
		const taper = 0.35 + 0.65 * sin(pi * (i - 0.5) / n) ^ 0.6
		const ring = table.create(6)
		for j, q in { V3(-1, -0.6), V3(-0.8, 0.5), V3(-0.35, 1), V3(0.35, 1), V3(0.8, 0.5), V3(1, -0.6) } do
			const at = p[i] + x * (q.X * w / 2 * taper) + up[i] * (q.Y * h)
			ring[j] = if pose then pose(at) else at
		end
		list[i] = ring
	end
	const pts, faces = rings(list, false, true)
	add(s, pts, faces, color)
end

--- Paints every point like polished metal: bright towards the sky, a dark band at the horizon,
--- mid grey below. Real reflections are weak on phones; this reads as chrome in any light.
function Sculpt.metal(s: Shape, sky: Color3, band: Color3, ground: Color3)
	const sum = table.create(#s.points, Vector3.zero)
	for _, f in s.faces do
		const a = s.points[f[1]]
		for i = 2, #f - 1 do
			const n = (s.points[f[i]] - a):Cross(s.points[f[i + 1]] - a)
			for _, v in { f[1], f[i], f[i + 1] } do
				sum[v] += n
			end
		end
	end
	const light = V3(0.35, 0.80, -0.50).Unit
	for i, n in sum do
		const d = if n.Magnitude > 1e-9 then n.Unit:Dot(light) else 0
		s.tints[i] = if d > 0 then band:Lerp(sky, smooth(0, 0.55, d)) else band:Lerp(ground, smooth(0, -0.6, d))
	end
end

--- The model's soft shadow on the floor: a grid from (x0, y0) to (x1, y1), just above z = 0.
--- Leave 1.5 studs around the model. Bake it as "Ground" in a group of its own, last.
function Sculpt.ground(x0: number, y0: number, x1: number, y1: number, cell: number): Shape
	const s = Sculpt.newShape()
	s.shadow = true
	const nx, ny = math.ceil((x1 - x0) / cell), math.ceil((y1 - y0) / cell)
	for j = 0, ny do
		for i = 0, nx do
			s.points[#s.points + 1] = V3(x0 + (x1 - x0) * i / nx, 0.03, -(y0 + (y1 - y0) * j / ny))
		end
	end
	for j = 0, ny - 1 do
		for i = 1, nx do
			const a = j * (nx + 1) + i
			s.faces[#s.faces + 1] = { a, a + 1, a + nx + 2, a + nx + 1 }
			s.colors[#s.colors + 1] = Color3.new(0, 0, 0)
		end
	end
	return s
end

return table.freeze(Sculpt)
