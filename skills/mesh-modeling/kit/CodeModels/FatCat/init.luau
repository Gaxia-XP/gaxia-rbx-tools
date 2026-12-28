--!strict
--!optimize 2
-- ============================================================
-- FatCat (ModuleScript)
-- Location : ServerStorage/CodeModels/FatCat, with its baked shadows in the child Shade
-- Purpose  : A worked example for soft bodies. A very fat sitting cat, pure geometry: Body (one seamless skin), Face (nose, mouth,
--            toes, whiskers), Eyes, Lids, Ears, Tail, Collar, Ground (its shadow on the floor).
-- Units    : studs, z up, +Y = the cat's front (Sculpt turns it into Roblox axes). Origin = the
--            floor under the cat. About 5.9 studs tall.
-- Reference: "Cartoon cute fat cat" by sanbianzi (cgtrader) for the neckless head on a wide
--            body, pushed-up cheeks and ringed tail; everything here is modelled from scratch.
-- ============================================================
const Sculpt = require(script.Parent.Sculpt)
const add, rings, curve, stick, melt, egg, limb, smooth = Sculpt.add, Sculpt.rings, Sculpt.curve, Sculpt.stick, Sculpt.melt, Sculpt.egg, Sculpt.limb, Sculpt.smooth
type Shape = Sculpt.Shape

const V3 = Vector3.new
const sin, cos, pi, abs = math.sin, math.cos, math.pi, math.abs

--- The coat: colours and markings. Another coat is another cat; the baked shadows stay valid.
export type Coat = {
	base: Color3, low: Color3, dark: Color3, pale: Color3, blush: Color3, ear: Color3, iris: Color3, irisDark: Color3, lid: Color3, lidLow: Color3, line: Color3, muzzle: Color3,
	--- "points": dark face, ears, socks and tail; "tabby": stripes and a pale bib.
	marks: "points" | "tabby",
}
const COATS: { [string]: Coat } = {
	-- the Thai cat (wichien maat): cream with seal-brown points and blue eyes
	Wichien = {
		base = Color3.new(1.000, 0.930, 0.810), low = Color3.new(0.945, 0.800, 0.620), dark = Color3.new(0.270, 0.170, 0.150),
		pale = Color3.new(1.000, 0.960, 0.880), blush = Color3.new(0.960, 0.640, 0.560), ear = Color3.new(0.930, 0.580, 0.540),
		iris = Color3.new(0.330, 0.720, 0.980), irisDark = Color3.new(0.090, 0.330, 0.700),
		lid = Color3.new(0.520, 0.370, 0.310), lidLow = Color3.new(0.440, 0.300, 0.250), line = Color3.new(0.130, 0.070, 0.070), muzzle = Color3.new(0.780, 0.620, 0.520), marks = "points",
	},
	Tabby = {
		base = Color3.new(0.640, 0.660, 0.710), low = Color3.new(0.500, 0.520, 0.580), dark = Color3.new(0.250, 0.260, 0.320),
		pale = Color3.new(0.970, 0.970, 0.980), blush = Color3.new(0.960, 0.640, 0.620), ear = Color3.new(0.930, 0.580, 0.580),
		iris = Color3.new(0.960, 0.760, 0.220), irisDark = Color3.new(0.700, 0.430, 0.080),
		lid = Color3.new(0.560, 0.580, 0.640), lidLow = Color3.new(0.860, 0.860, 0.880), line = Color3.new(0.240, 0.170, 0.200), muzzle = Color3.new(0.970, 0.970, 0.980), marks = "tabby",
	},
}
const PINK   = Color3.new(0.930, 0.420, 0.440)
const SLOT   = Color3.new(0.330, 0.140, 0.080)
const BLACK  = Color3.new(0.070, 0.050, 0.060)
const WHITE  = Color3.new(1, 1, 1)
const RED    = Color3.new(0.820, 0.100, 0.130)
const GOLD   = Color3.new(0.990, 0.760, 0.220)

-- ── The skin: soft masses melted together. x is mirrored, so one side is written. ──
-- Masses too far away to touch a point are skipped by height; that halves the cost.
const function field(px: number, y: number, z: number): number
	const x = abs(px)
	local d = 9
	if z < 4.4 then
		d = egg(x, y, z, 0, -0.30, 1.62, 2.38, 2.00, 1.68)                   -- seat of the body
		d = melt(d, egg(x, y, z, 0, 0.72, 1.62, 1.84, 1.52, 1.30), 0.6)     -- belly
		d = melt(d, egg(x, y, z, 0, 0.00, 2.95, 1.78, 1.50, 1.15), 0.7)     -- chest
	end
	if z > 2.4 then
		d = melt(d, egg(x, y, z, 0, 0.18, 4.45, 1.86, 1.55, 1.34), 0.42)    -- skull
		d = melt(d, egg(x, y, z, 0.90, 0.70, 3.95, 1.16, 1.00, 0.86), 0.45) -- cheeks
		d = melt(d, egg(x, y, z, 0.27, 1.80, 3.94, 0.43, 0.38, 0.30), 0.15) -- muzzle
		d = melt(d, egg(x, y, z, 0, 1.68, 3.62, 0.31, 0.25, 0.21), 0.14)    -- chin
		if z < 4.6 then
			-- jowls
			d = melt(d, limb(x, y, z, 1.45, 0.50, 3.78, 0.56, 1.96, 0.42, 3.54, 0.36), 0.40)
		end
	end
	if z < 2.8 then
		-- front legs and paws
		d = melt(d, limb(x, y, z, 0.62, 1.42, 1.95, 0.50, 0.50, 2.00, 0.48, 0.40), 0.24)
		d = melt(d, egg(x, y, z, 0.49, 2.30, 0.34, 0.46, 0.56, 0.36), 0.12)
		-- thighs and hind feet
		d = melt(d, egg(x, y, z, 1.82, 0.50, 1.00, 0.92, 1.28, 1.00), 0.30)
		d = melt(d, limb(x, y, z, 1.72, 1.15, 0.46, 0.46, 2.12, 2.06, 0.47, 0.51), 0.18)
	end
	return d
end

-- The head leans and turns a little; the neck follows softly.
const TILT, TURN = math.rad(5), math.rad(-9)
const function pose(p: Vector3): Vector3
	const w = smooth(2.75, 3.75, p.Z)
	if w == 0 then
		return p
	end
	const a, b = TILT * w, TURN * w
	const x, y, z = p.X, p.Y - 0.1, p.Z - 3.2
	const x1, z1 = x * cos(a) + z * sin(a), z * cos(a) - x * sin(a)
	return V3(x1 * cos(b) - y * sin(b), x1 * sin(b) + y * cos(b) + 0.1, z1 + 3.2)
end

const function points(c: Coat): (Vector3, Vector3) -> Color3
	return function(p: Vector3, n: Vector3): Color3
		const x, y, z = abs(p.X), p.Y, p.Z
		local tone = c.low:Lerp(c.base, smooth(-1.5, 1.3, y + 0.35 * (z - 2)))
		if z < 3.2 then
			tone = tone:Lerp(c.pale, 0.7 * smooth(1.5, 0.9, x) * smooth(0.6, 1.4, y))
			-- socks, darker towards the toes
			const front = smooth(1.05, 0.30, z) * smooth(1.45, 1.95, y) * smooth(1.25, 1.02, x)
			const hind = smooth(1.10, 0.50, z - 0.30 * (y - 1.5)) * smooth(1.05, 1.60, y) * smooth(1.05, 1.30, x)
			return tone:Lerp(c.dark, 0.96 * math.max(front, hind))
		end
		-- the mask: a soft patch around eyes, nose and mouth
		const r = V3(x * 0.74, 0, (z - 4.22) * (if z > 4.22 then 0.98 else 1.30)).Magnitude
		tone = tone:Lerp(c.dark, 0.95 * smooth(1.06, 0.50, r) * smooth(0.55, 1.05, y))
		tone = tone:Lerp(c.muzzle, 0.85 * smooth(0.62, 0.34, V3(x * 0.85, 0, (z - 3.84) * 1.25).Magnitude) * smooth(1.50, 1.85, y))
		tone = tone:Lerp(c.blush, 0.55 * smooth(0.34, 0.06, V3((x - 1.36) * 0.9, 0, (z - 3.86) * 1.2).Magnitude) * smooth(0.6, 0.9, y))
		-- dark around the ears, which are their own shape
		return tone:Lerp(c.dark, 0.95 * smooth(0.95, 0.50, V3(x - 1.20, (y + 0.05) * 0.9, z - 5.30).Magnitude))
	end
end

const function tabby(c: Coat): (Vector3, Vector3) -> Color3
	return function(p: Vector3, n: Vector3): Color3
		const x, y, z = abs(p.X), p.Y, p.Z
		local tone = c.low:Lerp(c.base, smooth(0.2, 2.6, z))
		if z < 3.35 then
			-- over the back and flanks, narrowing towards the belly
			const wave = z + 0.16 * sin(y * 2.3) + 0.10 * sin(p.X * 3.1)
			const stripe = smooth(0.36, 0.60, 0.5 + 0.5 * cos(wave * 2 * pi / 0.90) - 0.55 * smooth(0.0, 0.95, y))
			tone = tone:Lerp(c.dark, 0.85 * stripe * smooth(0.5, 1.1, z))
		else
			-- three bars on the forehead, two at each temple, bands down the nape
			const bar = smooth(0.17, 0.05, abs(x - 0.42) + 0.03 * (z - 5)) * smooth(4.98, 5.16, z) + smooth(0.18, 0.06, x) * smooth(4.90, 5.08, z)
			tone = tone:Lerp(c.dark, math.min(1, bar) * smooth(0.25, 0.70, y) * 0.9)
			const temple = 0.5 + 0.5 * cos((z - 0.22 * (x - 1.5) - 4.55) * 2 * pi / 0.54)
			tone = tone:Lerp(c.dark, 0.85 * smooth(0.45, 0.85, temple) * smooth(1.38, 1.66, x) * smooth(4.0, 4.2, z) * smooth(5.02, 4.82, z) * smooth(-0.35, 0.10, y))
			const nape = 0.5 + 0.5 * cos((z - 3.6) * 2 * pi / 0.70)
			tone = tone:Lerp(c.dark, 0.85 * smooth(0.4, 0.8, nape) * smooth(-0.1, -0.6, y) * smooth(1.45, 1.05, x))
			const blaze = smooth(0.32, 0.10, x - 0.10 * (4.6 - z)) * smooth(5.00, 4.62, z)
			const jaw = smooth(4.36, 4.08, z + 0.10 * x) * smooth(2.00, 1.60, x)
			tone = tone:Lerp(c.pale, math.max(blaze, jaw) * smooth(0.35, 0.80, y))
			tone = tone:Lerp(c.blush, 0.7 * smooth(0.42, 0.08, V3((x - 1.22) * 0.9, 0, (z - 3.94) * 1.25).Magnitude) * smooth(0.6, 0.9, y))
		end
		const bib = smooth(1.25, 0.90, x * (0.72 + 0.10 * z)) * smooth(0.70, 1.20, y) * smooth(3.75, 3.35, z)
		const sock = smooth(0.80, 0.52, z) * smooth(1.35, 1.70, y)
		return tone:Lerp(c.pale, math.max(bib, sock))
	end
end

const function body(c: Coat): Shape
	const s = Sculpt.newShape()
	Sculpt.blob(s, field, V3(-2.95, -2.52, -0.2), V3(2.95, 3.05, 6.05), 0.185, if c.marks == "tabby" then tabby(c) else points(c), pose)
	return s
end

-- ── Ears: cups with a rolled edge, so the pink inside has a crisp border ──
const function ears(c: Coat): Shape
	const s = Sculpt.newShape()
	const outer = if c.marks == "points" then c.dark else c.base
	const ROWS, BACK, CUP = 9, 9, 9
	for _, e in { -1, 1 } do
		const root, tip = V3(e * 0.98, 0.02, 4.86), V3(e * 1.66, -0.06, 6.34)
		const out = V3(e * 0.10, 1, 0).Unit
		const list, tones = {}, {}
		for i = 0, ROWS do
			const t = sin(pi / 2 * i / ROWS)
			const along = (tip - root).Unit
			const right = along:Cross(out).Unit
			const w = 0.74 * math.max(0, 1 - t ^ 2.1) ^ 0.58 + 0.03
			const d = 0.48 * math.max(0, 1 - t ^ 2.4) ^ 0.58 + 0.03
			const at = root:Lerp(tip, t) + out * (-0.10 * t * t) + right * (e * -0.10 * sin(pi * t))
			const ring = {}
			for j = 0, BACK - 1 do
				const a = pi * j / (BACK - 1)
				ring[#ring + 1] = pose(at + right * (w * cos(a)) - out * (d * sin(a)))
			end
			-- the rolled edge, the cup, the other edge
			const front = { V3(-0.93, 0.30), V3(-0.80, 0.38) }
			for j = 0, CUP - 1 do
				const x = 2 * j / (CUP - 1) - 1
				front[#front + 1] = V3(0.70 * x, 0.80 * x * x - 0.50)
			end
			front[#front + 1], front[#front + 2] = V3(0.80, 0.38), V3(0.93, 0.30)
			for _, q in front do
				ring[#ring + 1] = pose(at + right * (w * q.X) + out * (d * q.Y))
			end
			list[i + 1] = ring
		end
		const M = BACK + CUP + 4
		const pts, faces = rings(list, false, true)
		for i in faces do
			const row, col = (i - 1) // M, (i - 1) % M
			const pink = i <= ROWS * M and row < ROWS - 1 and col >= BACK + 1 and col <= BACK + CUP + 1
			tones[i] = if pink then c.ear else outer
		end
		add(s, pts, faces, tones)
	end
	return s
end

-- ── Face: nose, mouth, whiskers, toe lines ──
const function face(c: Coat): Shape
	const LINE = c.line
	const s = Sculpt.newShape()
	-- nose: a rounded triangle, domed
	const at, n = stick(field, V3(0, 2.3, 4.22))
	const list = {}
	for k = 0, 4 do
		const a = pi / 2 * k / 5
		const ring = {}
		for j = 0, 15 do
			const b = 2 * pi * j / 16
			const r = (1 + 0.16 * cos(3 * b + pi / 2 * 3)) * cos(a)
			ring[j + 1] = pose(at + V3(0.205 * r * cos(b), 0, 0.140 * r * sin(b)) + n * (0.17 * sin(a) - 0.05))
		end
		list[#list + 1] = ring
	end
	const pts, faces = rings(list, false, true)
	add(s, pts, faces, PINK)
	Sculpt.ribbon(s, field, { V3(0, 2.3, 4.10), V3(0, 2.3, 3.98), V3(0, 2.3, 3.85) }, 6, 0.055, 0.022, LINE, pose)
	for _, e in { -1, 1 } do
		-- a smirk: one corner climbs the cheek
		const lift = if e == 1 then 0.17 else 0.03
		const wide = if e == 1 then 1.15 else 1
		Sculpt.ribbon(s, field, { V3(0, 2.3, 3.83), V3(e * 0.13 * wide, 2.3, 3.74), V3(e * 0.32 * wide, 2.2, 3.73 + lift * 0.15), V3(e * 0.50 * wide, 2.0, 3.81 + lift * 0.7), V3(e * 0.60 * wide, 1.9, 3.92 + lift) }, 14, 0.055, 0.024, LINE, pose)
		for i = 0, 2 do
			const root = stick(field, V3(e * (0.52 + 0.03 * i), 2.1, 4.01 - 0.10 * i))
			const tip = V3(e * (2.35 - 0.12 * i), 1.75 - 0.05 * i, 4.10 - 0.34 * i)
			const middle = root:Lerp(tip, 0.55) + V3(0, 0.12, 0.06)
			Sculpt.tube(s, { pose(root), pose(middle), pose(tip) }, 0.026, 7, WHITE, 5, 0.007)
		end
		for _, t in { -0.15, 0.15 } do
			Sculpt.ribbon(s, field, { V3(e * 0.49 + t, 2.72, 0.66), V3(e * 0.49 + t * 1.1, 2.90, 0.46), V3(e * 0.49 + t * 1.1, 2.92, 0.24) }, 6, 0.05, 0.018, LINE)
			Sculpt.ribbon(s, field, { V3(e * (2.20 + t * 1.15), 2.42 - t * 0.4, 0.86), V3(e * (2.28 + t * 1.25), 2.62 - t * 0.5, 0.60), V3(e * (2.28 + t * 1.25), 2.62 - t * 0.5, 0.30) }, 6, 0.05, 0.018, LINE)
		end
	end
	return s
end

-- ── Eyes: each has its own frame (right, up, out) on the skin ──
const EYE = { x = 0.74, z = 4.53, r = 0.46, depth = 0.26 }
const function eyeFrame(e: number): (Vector3, Vector3, Vector3, Vector3)
	const at, n = stick(field, V3(e * EYE.x, 2.0, EYE.z))
	const out = (n + V3(0, 1.1, 0.05)).Unit -- look forward more than the skin does
	const right = out:Cross(V3(e * -0.07, 0, 1)).Unit
	return at - n * 0.13, right, right:Cross(out), out
end

const function eyes(c: Coat): Shape
	const s = Sculpt.newShape()
	const R, D = EYE.r, EYE.depth
	-- rings by angle from the pupil's middle: every colour border is an edge, so it stays crisp
	const ANGLES = { 130, 95, 66, 60, 53, 44, 34, 20 }
	const TONES = { WHITE, WHITE, WHITE, c.irisDark, c.irisDark:Lerp(c.iris, 0.5), c.iris, BLACK, BLACK }
	for _, e in { -1, 1 } do
		const at, right, up, out = eyeFrame(e)
		const pts, faces, tones = {}, {}, {}
		for _, deg in ANGLES do
			const a = math.rad(deg)
			for j = 0, 23 do
				const b = 2 * pi * j / 24
				pts[#pts + 1] = pose(at + (right * cos(b) + up * sin(b)) * (R * sin(a)) + out * (D * cos(a)))
			end
		end
		pts[#pts + 1] = pose(at + out * D)
		for i = 0, #ANGLES - 1 do
			for j = 0, 23 do
				const k = (j + 1) % 24
				faces[#faces + 1] = if i == #ANGLES - 1 then { i * 24 + j + 1, i * 24 + k + 1, #pts } else { i * 24 + j + 1, i * 24 + k + 1, (i + 1) * 24 + k + 1, (i + 1) * 24 + j + 1 }
				tones[#tones + 1] = TONES[i + 1]
			end
		end
		add(s, pts, faces, tones)
		-- highlights sit on the same side of both eyes
		for _, h in { V3(-0.36, 0.10, 0.085), V3(0.30, -0.42, 0.045) } do
			const spot = right * (h.X * R) + up * (h.Y * R)
			const depth = D * math.sqrt(1 - h.X * h.X - h.Y * h.Y)
			Sculpt.ball(s, pose(at + spot + out * (depth + 0.005)), V3(h.Z, h.Z * 0.5, h.Z), WHITE, 10, 6)
		end
	end
	return s
end

-- Upper and lower lids: shells that turn about the eye's left-right axis.
const function lids(c: Coat): Shape
	const s = Sculpt.newShape()
	const upper, lower = c.lid, c.lidLow
	for _, e in { -1, 1 } do
		const at, right, up, out = eyeFrame(e)
		for pass = 1, 2 do
			const from, to = if pass == 1 then (if e == 1 then 30 else 20) else -122, if pass == 1 then 125 else -46
			const R, D = EYE.r * 1.09, EYE.depth * 1.15
			Sculpt.sheet(s, function(u: number, v: number): Vector3
				const a = pi * 0.5 * (1 - u * (if pass == 1 then 0.985 else 0.80))
				const b = math.rad(from + (to - from) * (v + 1) / 2)
				return pose(at + right * (R * cos(a)) + (up * (R * sin(b)) + out * (D * cos(b))) * sin(a))
			end, 12, if pass == 1 then 6 else 4, 0.055, if pass == 1 then upper else lower)
		end
	end
	return s
end

-- ── Tail: lies on the floor beside the cat and curls up at the tip ──
const function tail(c: Coat): Shape
	const s = Sculpt.newShape()
	const PATH = { V3(0.5, -1.10, 0.75), V3(1.75, -2.00, 0.46), V3(2.90, -1.62, 0.44), V3(3.55, -0.62, 0.50), V3(3.62, 0.22, 1.02), V3(3.42, 0.42, 1.78), V3(3.58, 0.10, 2.46) }
	const N, M = 34, 14
	const p = {}
	for i = 0, N do
		p[i] = curve(PATH, i / N)
	end
	const list: { { Vector3 } }, faces, tones = {}, {}, {}
	local x = Vector3.zAxis
	for i = 0, N do
		const t = i / N
		const along = (p[math.min(i + 1, N)] - p[math.max(i - 1, 0)]).Unit
		x = (x - along * x:Dot(along)).Unit
		const y = along:Cross(x)
		const r = (0.37 + 0.07 * sin(t * pi)) * math.sqrt(1 - math.max(0, (t - 0.86) / 0.145) ^ 2)
		const ring = {}
		for j = 0, M - 1 do
			const a = 2 * pi * j / M
			ring[j + 1] = p[i] + (x * cos(a) + y * sin(a)) * math.max(r, 0.02)
		end
		list[i + 1] = ring
	end
	const pts, quads = rings(list, false, true)
	const fade = table.create(#pts)
	for i in pts do
		fade[i] = c.low:Lerp(c.dark, smooth(0.10, 0.50, ((i - 1) // M) / N))
	end
	for i, f in quads do
		const t = ((i - 1) // M) / N
		faces[i] = f
		const band = (t * 5.2 + 0.25) % 1
		tones[i] = if t > 0.86 or i > N * M or band > 0.60 then c.dark
			else c.base:Lerp(c.low, 0.3)
	end
	add(s, pts, faces, tones, if c.marks == "points" then fade else nil)
	return s
end

-- ── Collar with a bell ──
const function collar(): Shape
	const s = Sculpt.newShape()
	const N = 44
	const loop, loopUp = {}, {}
	for i = 0, N - 1 do
		const a = 2 * pi * i / N
		const guess = V3(1.75 * sin(a), 1.65 * cos(a), 2.99 - 0.16 * cos(a))
		local at, n = stick(field, guess)
		at, n = stick(field, V3(at.X, at.Y, guess.Z))
		loop[i + 1], loopUp[i + 1] = at + n * 0.04, n
	end
	for _ = 1, 6 do
		const p, q = table.clone(loop), table.clone(loopUp)
		for i = 1, N do
			loop[i] = (p[(i - 2) % N + 1] + p[i] * 2 + p[i % N + 1]) / 4
			loopUp[i] = (q[(i - 2) % N + 1] + q[i] * 2 + q[i % N + 1]).Unit
		end
	end
	for i = 1, N do
		loop[i] = pose(loop[i])
	end
	const list = {}
	for i = 1, N do
		const along = (loop[i % N + 1] - loop[(i - 2) % N + 1]).Unit
		const x = loopUp[i]
		const y = along:Cross(x).Unit
		const ring = {}
		for j, q in Sculpt.roundRect(0.22, 0.36, 0.11, 2) do
			ring[j] = loop[i] + x * q.X + y * q.Y
		end
		list[i] = ring
	end
	const pts, faces = rings(list, true, false)
	add(s, pts, faces, RED)
	const hang = loop[1] + V3(0, 0.20, -0.36)
	const R = 0.31
	const profile = {}
	for _, deg in { 0, 18, 40, 62, 80 } do
		profile[#profile + 1] = V3(R * sin(math.rad(deg)), R * cos(math.rad(deg)), 0)
	end
	-- the belt around the bell's middle
	profile[#profile + 1] = V3(R * 1.10, R * 0.10, 0)
	profile[#profile + 1] = V3(R * 1.10, -R * 0.10, 0)
	for _, deg in { 100, 118, 140, 162, 180 } do
		profile[#profile + 1] = V3(R * sin(math.rad(deg)), R * cos(math.rad(deg)), 0)
	end
	Sculpt.lathe(s, hang, Vector3.zAxis, profile, 16, GOLD)
	Sculpt.tube(s, { hang + V3(0, -0.16, 0.38), hang + V3(0, 0.03, 0.44), hang + V3(0, 0.05, 0.26) }, 0.055, 7, GOLD, 6)
	-- its slot, drawn on the ball
	const slot = {}
	for i = 0, 4 do
		const a, b = math.rad(-50 + 25 * i), math.rad(-20)
		slot[i + 1] = hang + V3(sin(a) * cos(b), cos(a) * cos(b), sin(b)) * (R + 0.008)
	end
	Sculpt.tube(s, slot, 0.026, 10, SLOT, 6)
	Sculpt.ball(s, slot[3] + V3(0, -0.02, -0.02), V3(0.072, 0.04, 0.072), SLOT, 10, 6)
	return s
end

const function coat(look: string?): Coat
	return COATS[look or "Wichien"] or error(`FatCat has no look "{look}"`)
end

const model: Sculpt.Model = {
	shapes = {
		Body   = function(look: string?): Shape return body(coat(look)) end, -- takes the longest to build
		Face   = function(look: string?): Shape return face(coat(look)) end,
		Eyes   = function(look: string?): Shape return eyes(coat(look)) end,
		Lids   = function(look: string?): Shape return lids(coat(look)) end,
		Ears   = function(look: string?): Shape return ears(coat(look)) end,
		Tail   = function(look: string?): Shape return tail(coat(look)) end,
		Collar = collar,
		Ground = function(): Shape return Sculpt.ground(-4.6, -4.4, 5.6, 4.6, 0.34) end,
	},
	looks = { "Wichien", "Tabby" },
	bake = {
		{ parts = { "Body", "Ears", "Tail", "Collar", "Eyes", "Lids", "Face" }, reach = 1.5, strength = 0.75, floor = true, soft = true },
	},
}
return table.freeze(model)
