--!strict
--!optimize 2
-- ============================================================
-- TukTuk (ModuleScript)
-- Location : ServerStorage/CodeModels/TukTuk, with its baked shadows in the child Shade
-- Purpose  : A worked example for hard surfaces. A Bangkok tuk-tuk, pure geometry: Body (paint),
--            Trim (black rubber and canopy), Chrome, Seats, Glass, Lamps, Garland, Plate, Fork,
--            Wheel and Ground (its shadow on the floor). Wheel is made once at its own origin and
--            placed three times; Fork is made at its own origin, so it can turn there.
-- Units    : studs, z up, +Y = the front (Sculpt turns it into Roblox axes). Origin = the floor
--            under the middle. About 5 wide, 9.2 long, 8 tall: an R15 driver fits.
-- Reference: "Little Thai Tuk Tuk" by indigoblue (cgtrader) for the layout of the real thing
--            (tall cowl, three lamps, bowed canopy on chrome posts, bench over the rear wheels);
--            everything here is modelled from scratch.
-- ============================================================
const Sculpt = require(script.Parent.Sculpt)
const spow, smooth, roundRect = Sculpt.spow, Sculpt.smooth, Sculpt.roundRect
type Shape = Sculpt.Shape

const V3 = Vector3.new
const sin, cos, pi, abs, sqrt = math.sin, math.cos, math.pi, math.abs, math.sqrt

-- the paint: change these for another car
const BODY    = Color3.new(0.030, 0.520, 0.530)
const DEEP    = Color3.new(0.020, 0.300, 0.330)
const CAB     = Color3.new(1.000, 0.925, 0.780)
const CANVAS  = Color3.new(0.760, 0.200, 0.160)
const HEM     = Color3.new(1.000, 0.740, 0.130)
const SEAT    = Color3.new(1.000, 0.700, 0.140)
const PIPE    = Color3.new(1.000, 0.955, 0.860)
const HUB     = Color3.new(1.000, 0.900, 0.700)
const FORKS   = Color3.new(1.000, 0.740, 0.130)
const LINING  = Color3.new(0.560, 0.350, 0.310)
const RUBBER  = Color3.new(0.130, 0.130, 0.150)
const CHROME  = Color3.new(0.900, 0.915, 0.940)
const STEEL   = Color3.new(0.560, 0.580, 0.620)
const RED     = Color3.new(0.860, 0.130, 0.130)
const LEAF    = Color3.new(0.220, 0.520, 0.200)
const PEARL   = Color3.new(1.000, 0.960, 0.860)
const LENS    = Color3.new(1.000, 0.975, 0.850)
const GLOW    = Color3.new(1.000, 0.860, 0.480)
const AMBER   = Color3.new(1.000, 0.560, 0.100)
const WHITE   = Color3.new(0.970, 0.970, 0.970)
const FLOOR   = Color3.new(0.270, 0.290, 0.340)

const BELT = 3.30 -- height of the black belt between the two colours

--- Where the wheels sit, Roblox axes (y up, front = -Z).
const WHEEL_R = 0.86
const WHEELS = { V3(0, WHEEL_R, -3.05), V3(-2.02, WHEEL_R, 2.72), V3(2.02, WHEEL_R, 2.72) }

-- ── The cowl: one curved wall around the driver. u = -1..1 around it, v = height. ──
const function wall(u: number, z: number): Vector3
	const a = u * math.rad(112)
	const up = z - BELT
	const lean = if up > 0 then -0.13 * up else 0
	-- below the belt the front tucks in towards the wheel
	const tuck = if up < 0 then 0.36 * up * up * 0.52 else 0
	const w = 2.06 - 0.055 * math.max(up, 0) - 0.05 * up * up * (if up < 0 then 1 else 0.10)
	const front = cos(a)
	return V3(w * spow(sin(a), 0.72), 1.32 + (1.98 - tuck + lean * 0.7) * spow(front, 0.80) + lean * 0.3, z)
end
-- outside of the map: du x dv points inwards for this direction of u, so u is flipped
const function cowl(u: number, z: number): Vector3
	return wall(-u, z)
end

-- A loop of n points given by its corners' rounding, in (u, z).
const function window(n: number, u: number, z0: number, z1: number, crown: number, p: number): { Vector3 }
	const out = table.create(n)
	for i = 0, n - 1 do
		const a = 2 * pi * (i + 0.5) / n
		const x, y = spow(cos(a), p), spow(sin(a), p)
		out[i + 1] = V3(x * u * (1 - 0.10 * (y + 1) / 2), (z0 + z1) / 2 + y * (z1 - z0) / 2 + (if y > 0 then crown * (1 - x * x) * y else 0), 0)
	end
	return out
end

const N, AROUND = 48, 4.1 -- points of the windscreen loop; studs per unit of u
const HOLE = Sculpt.even(window(160, 0.46, 3.98, 5.92, 0.16, 0.42), N, AROUND)
-- The canopy; the cab is cut to meet it from below.
const ROOF_W, ROOF_L, ROOF_Y, ROWS = 2.36, 3.92, -0.40, 24
const function roof(u: number, v: number): Vector3
	-- a rounded rectangle, bowed across, with a soft rib on every fourth row of the sheet
	const corner = 1 - 0.075 * abs(u * v) ^ 5
	const cu, cv = u * corner, v * corner
	const x = cu * ROOF_W
	const step = abs((v + 1) / 2 * ROWS % 4 - 2)
	const rib = 0.05 * math.max(0, 1 - step) + 0.012 * math.max(0, 2 - step)
	return V3(x, ROOF_Y + cv * ROOF_L, 7.12 - 0.92 * cu * cu - 0.20 * cv * cv + rib)
end

const function cowlTop(u: number): number
	const p = wall(u, 6.45)
	return roof(p.X / ROOF_W, (p.Y - ROOF_Y) / ROOF_L).Z - 0.07
end

const function body(): Shape
	const s = Sculpt.newShape()
	-- upper cowl with the windscreen opening
	-- its outline, side by side: a power curve would leave the long edges without points
	const rim = {}
	const low = BELT + 0.02
	for i = 0, 9 do
		rim[#rim + 1] = V3(1, (low + cowlTop(1)) / 2 + (cowlTop(1) - low) * i / 20, 0)
	end
	for i = 0, 39 do
		rim[#rim + 1] = V3(1 - i / 20, cowlTop(1 - i / 20), 0)
	end
	for i = 0, 19 do
		rim[#rim + 1] = V3(-1, cowlTop(1) + (low - cowlTop(1)) * i / 20, 0)
	end
	for i = 0, 39 do
		rim[#rim + 1] = V3(-1 + i / 20, low, 0)
	end
	for i = 0, 9 do
		rim[#rim + 1] = V3(1, low + (cowlTop(1) - low) * i / 20, 0)
	end
	Sculpt.panel(s, cowl, Sculpt.even(rim, N, AROUND), HOLE, 0.13, 0.045, 4, CAB, CAB)
	-- lower cowl, arched over the wheel
	const function apron(u: number, v: number): Vector3
		const arch = 1.02 + 0.98 * (1 - smooth(0.12, 0.42, abs(u)))
		return cowl(u, arch + (BELT + 0.02 - arch) * (v + 1) / 2)
	end
	Sculpt.sheet(s, apron, 32, 6, 0.13, BODY, DEEP)
	-- the nose: a pod that carries the middle lamp
	const list = {}
	for i = 0, 7 do
		const t = i / 7
		const k = sqrt(math.max(0, 1 - (t * 0.97) ^ 2.6))
		const ring = {}
		for j, q in roundRect(1.16 * (0.55 + 0.45 * k), 1.06 * (0.50 + 0.50 * k), 0.42 * k + 0.05, 4) do
			ring[j] = V3(q.X, 2.72 + 0.98 * t, 2.74 + q.Y - 0.10 * t)
		end
		list[i + 1] = ring
	end
	const pts, faces = Sculpt.rings(list, false, true)
	Sculpt.add(s, pts, faces, CAB)

	-- floor pan and step
	const x, y, z = Vector3.xAxis, Vector3.yAxis, Vector3.zAxis
	Sculpt.slab(s, V3(0, -0.02, 1.22), x, y, roundRect(4.02, 3.10, 0.25, 2), V3(0, 0, 0), 0.24, 0.06, 3, BODY)
	Sculpt.slab(s, V3(0, -0.02, 1.245), x, y, roundRect(3.70, 2.80, 0.16, 2), V3(0, 0, 0), 0.06, 0.02, 3, FLOOR)
	-- rear tub: two side panels with wheel arches, front, back and deck
	const function side(): { Vector3 }
		const out = {}
		const function push(px: number, pz: number)
			out[#out + 1] = V3(px, pz, 0)
		end
		-- along the bottom from the front, round the arch, up the back, along the top
		push(-1.42, 1.02)
		push(-1.62, 1.00)
		for i = 0, 12 do
			const a = pi * (1 - i / 12)
			push(-2.72 - 1.02 * cos(a), 1.10 + 0.98 * sin(a))
		end
		push(-3.92, 1.04)
		push(-4.06, 1.20)
		for i = 0, 4 do
			push(-4.10, 1.45 + 0.30 * i)
		end
		push(-4.06, 2.86)
		push(-3.92, 2.96)
		for i = 1, 5 do
			push(-3.92 + 2.44 * i / 6, 2.96)
		end
		push(-1.46, 2.94)
		push(-1.34, 2.82)
		for i = 0, 3 do
			push(-1.32, 2.55 - 0.40 * i)
		end
		return out
	end
	const outline = side()
	for _, e in { -1, 1 } do
		-- u runs backwards on the left, so that du x dv points out on both sides
		const loop = table.create(#outline)
		for i, q in outline do
			loop[i] = V3(q.X * e, q.Y, 0)
		end
		Sculpt.panel(s, function(u: number, v: number): Vector3
			return V3(e * (2.06 - 0.05 * (v - 2.4) ^ 2), u * e, v)
		end, loop, V3(-2.70 * e, 2.56, 0), 0.14, 0.05, 3, BODY, DEEP)
	end
	Sculpt.slab(s, V3(0, -4.12, 1.98), -x, z, roundRect(4.06, 1.92, 0.20, 3), V3(0, 0, 0), 0.14, 0.05, 6, BODY)
	Sculpt.slab(s, V3(0, -1.30, 1.98), x, z, roundRect(3.96, 1.86, 0.10, 2), V3(0, 0, 0), 0.14, 0.05, 4, BODY)
	Sculpt.slab(s, V3(0, -2.70, 2.94), x, y, roundRect(3.98, 2.74, 0.12, 2), V3(0, 0, 0), 0.16, 0.05, 4, DEEP)
	-- a line along the tub
	for _, e in { -1, 1 } do
		Sculpt.sweep(s, { V3(e * 2.07, -1.36, 2.66), V3(e * 2.07, -2.7, 2.66), V3(e * 2.07, -4.06, 2.66) }, { V3(0.06, 0.13), V3(0.06, 0.13), V3(0.06, 0.13) }, x, { n = 8, k = 1, cap = 0.02, color = HEM })
	end
	-- driver's pedestal and dashboard
	Sculpt.slab(s, V3(0, 0.62, 2.16), x, y, roundRect(1.30, 1.10, 0.20, 3), V3(0, 0, 0), 0.92, 0.06, 2, DEEP)
	Sculpt.slab(s, V3(0, 2.30, 3.72), x, y, roundRect(2.90, 0.80, 0.36, 3), V3(0, 0, 0), 0.34, 0.08, 2, DEEP)
	return s
end

-- ── Canopy and rubber ──
const function trim(): Shape
	const s = Sculpt.newShape()
	Sculpt.sheet(s, function(u: number, v: number): Vector3
		return roof(u, v)
	end, 14, ROWS, 0.09, CANVAS, LINING)
	-- hem around the canopy
	const hem = {}
	for i = 0, 13 do
		hem[#hem + 1] = roof(-1 + i / 7, 1)
	end
	for i = 0, ROWS - 1 do
		hem[#hem + 1] = roof(1, 1 - 2 * i / ROWS)
	end
	for i = 0, 13 do
		hem[#hem + 1] = roof(1 - i / 7, -1)
	end
	for i = 0, ROWS - 1 do
		hem[#hem + 1] = roof(-1, -1 + 2 * i / ROWS)
	end
	Sculpt.cord(s, hem, 0.085, HEM, 5, Vector3.zAxis)
	-- black belt between the two halves of the cowl
	const belt = {}
	for i = 0, 28 do
		belt[i + 1] = wall(-0.995 + 1.99 * i / 28, BELT + 0.02)
	end
	Sculpt.sweep(s, belt, { V3(0.20, 0.17), V3(0.20, 0.17) }, Vector3.zAxis, { n = 29, k = 1, cap = 0.03, color = RUBBER })
	-- rubber seal around the windscreen
	const seal = table.create(N)
	for i, q in HOLE do
		seal[i] = cowl(q.X, q.Y)
	end
	Sculpt.cord(s, seal, 0.075, RUBBER, 5, Vector3.yAxis)
	-- mats, bumper feet, wiper
	Sculpt.tube(s, { cowl(-0.02, 5.98) + V3(0, 0.10, 0), cowl(-0.13, 5.40) + V3(0, 0.13, 0), cowl(-0.25, 4.80) + V3(0, 0.08, 0) }, 0.035, 8, RUBBER, 6)
	Sculpt.ball(s, cowl(-0.02, 6.02) + V3(0, 0.05, 0), V3(0.11, 0.08, 0.11), RUBBER, 10, 6)
	-- mirrors
	for _, e in { -1, 1 } do
		Sculpt.lathe(s, V3(e * 2.62, 2.22, 4.52), V3(e * 0.12, 1, 0), { V3(0, 0.12, 0), V3(0.17, 0.09, 0), V3(0.26, 0.02, 0), V3(0.27, -0.05, 0), V3(0.23, -0.08, 0), V3(0, -0.08, 0) }, 18, { CAB, CAB, CAB, RUBBER, CHROME })
	end
	return s
end

-- A mudguard round a wheel: arched along it, with a lip that turns down beside the tyre.
const function guard(s: Shape, at: Vector3, w: number, r: number, from: number, to: number, lipLeft: number, lipRight: number, color: Color3)
	Sculpt.sheet(s, function(u: number, v: number): Vector3
		const a = math.rad(from + (to - from) * (v + 1) / 2)
		const lip = (if u < 0 then lipLeft else lipRight) * abs(u) ^ 3.5
		const reach = r + 0.03 * (1 - u * u) - lip
		return at + V3(u * w / 2 * (1 - 0.20 * abs(v) ^ 9), reach * cos(a), reach * sin(a))
	end, 8, 16, 0.075, color)
end

-- ── Chrome ──
const function chrome(): Shape
	const s = Sculpt.newShape()
	const R = 0.075
	const function roofAt(x: number, y: number): Vector3
		return roof(x / ROOF_W, (y - ROOF_Y) / ROOF_L) - V3(0, 0, 0.08)
	end
	for _, e in { -1, 1 } do
		-- posts
		Sculpt.tube(s, { V3(e * 1.98, -1.40, 2.85), V3(e * 2.02, -1.25, 4.6), roofAt(e * 2.04, -1.05) }, R, 6, CHROME, 7)
		Sculpt.tube(s, { V3(e * 1.98, -4.02, 2.85), V3(e * 2.03, -4.04, 4.6), roofAt(e * 2.06, -4.02) }, R, 6, CHROME, 7)
		-- arm rail with a scroll
		Sculpt.tube(s, { V3(e * 2.00, -1.38, 3.15), V3(e * 2.03, -1.40, 3.72), V3(e * 2.04, -1.72, 4.02), V3(e * 2.04, -2.7, 4.05), V3(e * 2.04, -3.6, 4.05), V3(e * 2.04, -4.02, 4.05) }, 0.055, 14, CHROME, 5)
		const scroll = {}
		for i = 0, 12 do
			const a = -pi / 2 + i / 12 * 2.6 * pi
			const r = 0.40 * (1 - 0.68 * i / 12)
			scroll[i + 1] = V3(e * 2.04, -2.10 - 0.40 + r * cos(a), 3.42 + r * sin(a))
		end
		Sculpt.tube(s, scroll, 0.045, 20, CHROME, 5)
		const back = {}
		for i = 0, 12 do
			const a = -pi / 2 - i / 12 * 2.6 * pi
			const r = 0.40 * (1 - 0.68 * i / 12)
			back[i + 1] = V3(e * 2.04, -2.90 - 0.40 + r * cos(a), 3.42 + r * sin(a))
		end
		Sculpt.tube(s, back, 0.045, 20, CHROME, 5)
		Sculpt.tube(s, { V3(e * 2.04, -1.40, 3.02), V3(e * 2.04, -2.7, 3.02), V3(e * 2.04, -4.02, 3.02) }, 0.05, 4, CHROME, 5)
		guard(s, V3(e * 2.22, -2.72, 1.00), 0.52, 1.10, 186, -6, if e < 0 then 0.20 else 0, if e > 0 then 0.20 else 0, CHROME)
		-- mirror arms
		Sculpt.tube(s, { cowl(-e * 0.86, 3.75), V3(e * 2.45, 2.05, 3.85), V3(e * 2.60, 2.14, 4.30) }, 0.045, 7, CHROME, 5)
		-- grab handles behind the cowl
		Sculpt.tube(s, { V3(e * 1.93, 0.62, 3.6), V3(e * 1.96, 0.46, 3.72), V3(e * 1.95, 0.42, 4.5), V3(e * 1.92, 0.46, 5.28), V3(e * 1.88, 0.60, 5.40) }, 0.05, 10, CHROME, 5)
	end
	-- hoops under the canopy and the rail behind the bench
	for _, y in { -1.05, -4.02 } do
		const hoop = {}
		for i = 0, 8 do
			hoop[i + 1] = roofAt(-2.06 + 4.12 * i / 8, y)
		end
		Sculpt.tube(s, hoop, R * 0.9, 9, CHROME, 5)
	end
	Sculpt.tube(s, { V3(-2.03, -4.04, 4.62), V3(-1.4, -4.20, 4.72), V3(0, -4.24, 4.74), V3(1.4, -4.20, 4.72), V3(2.03, -4.04, 4.62) }, 0.055, 11, CHROME, 5)
	-- rear bumper
	Sculpt.sweep(s, { V3(-1.98, -4.12, 1.12), V3(-1.5, -4.36, 1.12), V3(0, -4.40, 1.12), V3(1.5, -4.36, 1.12), V3(1.98, -4.12, 1.12) }, { V3(0.26, 0.14), V3(0.26, 0.14) }, Vector3.zAxis, { n = 11, k = 1, cap = 0.05, round = 0.45, color = CHROME })
	-- lamp shells: one on the nose, two teardrops on the cheeks
	const function lamp(at: Vector3, axis: Vector3, r: number, len: number)
		Sculpt.lathe(s, at, axis, { V3(0, -len, 0), V3(0.34 * r, -0.90 * len, 0), V3(0.68 * r, -0.62 * len, 0), V3(0.92 * r, -0.28 * len, 0), V3(r, 0, 0), V3(1.10 * r, 0.03, 0), V3(1.13 * r, 0.10, 0), V3(1.06 * r, 0.16, 0), V3(0.94 * r, 0.14, 0), V3(0.90 * r, 0.02, 0), V3(0, -0.02, 0) }, 18, CHROME)
	end
	lamp(V3(0, 3.70, 2.72), V3(0, 1, -0.04), 0.40, 0.5)
	for _, e in { -1, 1 } do
		lamp(V3(e * 1.52, 3.30, 2.70), V3(e * 0.16, 1, -0.03), 0.37, 0.95)
	end
	-- feet of the roof sign
	for _, e in { -1, 1 } do
		Sculpt.tube(s, { V3(e * 0.55, 2.55, 6.86), V3(e * 0.55, 2.55, 7.20) }, 0.05, 3, CHROME, 6)
	end
	Sculpt.metal(s, WHITE, Color3.new(0.500, 0.545, 0.620), Color3.new(0.800, 0.810, 0.830))
	return s
end

-- ── Seats: channels sewn into soft pads ──
const function pad(s: Shape, at: Vector3, right: Vector3, fwd: Vector3, w: number, d: number, h: number, channels: number, tone: (number) -> Color3)
	const up = right:Cross(fwd)
	Sculpt.sheet(s, function(u: number, v: number): Vector3
		const cu, cv = u * sqrt(1 - 0.12 * v ^ 6), v * sqrt(1 - 0.12 * u ^ 6)
		const puff = (math.max(0, 1 - abs(u) ^ 7) * math.max(0, 1 - abs(v) ^ 5)) ^ 0.45
		const groove = 1 - 0.30 * (1 - abs(sin((u + 1) / 2 * channels * pi)) ^ 0.45)
		return at + right * (cu * w / 2) + fwd * (cv * d / 2) + up * (h * puff * groove)
	end, channels * 5, 7, h * 0.35, function(u: number, _: number): Color3
		return tone((u + 1) / 2 * channels // 1)
	end)
end

const function seats(): Shape
	const s = Sculpt.newShape()
	const x, y, z = Vector3.xAxis, Vector3.yAxis, Vector3.zAxis
	const function stripe(i: number): Color3
		return if i % 2 == 1 then PIPE else SEAT
	end
	pad(s, V3(0, -2.52, 3.02), x, y, 3.86, 2.10, 0.52, 7, stripe)
	pad(s, V3(0, -3.80, 4.00), x, (y * 0.13 - z).Unit, 3.80, 1.75, 0.46, 7, stripe)
	-- its back is padded too (it is what a follower sees), with piping over the seam
	const rise = (z - y * 0.13).Unit
	pad(s, V3(0, -3.92, 4.00), x, rise, 3.80, 1.75, 0.16, 7, stripe)
	const seam = {}
	for i, q in roundRect(3.80, 1.74, 0.20, 3) do
		seam[i] = V3(0, -3.88, 4.00) + x * q.X + rise * q.Y
	end
	Sculpt.cord(s, seam, 0.055, DEEP, 5, y)
	pad(s, V3(0, 0.62, 2.18), x, y, 1.42, 1.22, 0.36, 3, stripe)
	pad(s, V3(0, -0.02, 3.18), x, (y * 0.12 - z).Unit, 1.36, 1.10, 0.28, 3, stripe)
	-- the driver's back rest post
	Sculpt.sweep(s, { V3(0, 0.02, 2.0), V3(0, -0.10, 2.6), V3(0, -0.12, 3.5) }, { V3(0.5, 0.10), V3(0.5, 0.10) }, x, { n = 6, k = 1, cap = 0.03, color = STEEL })
	return s
end

const function glass(): Shape
	const s = Sculpt.newShape()
	const inset = table.create(N)
	for i, q in HOLE do
		inset[i] = V3(q.X, q.Y, 0)
	end
	Sculpt.panel(s, function(u: number, v: number): Vector3
		return cowl(u, v) + V3(0, -0.06, 0)
	end, inset, V3(0, 4.95, 0), 0.03, 0.008, 5, Color3.new(0.55, 0.85, 0.88))
	return s
end

-- ── A flower garland on the nose lamp: jasmine beads, two tails, roses ──
const function garland(): Shape
	const s = Sculpt.newShape()
	const function beads(path: { Vector3 }, count: number, r: number, closed: boolean)
		const list = {}
		-- four rings a bead: the thread, then the bead's round belly
		const PLACE, SIZE = { 0, 0.20, 0.50, 0.80 }, { 0.35, 0.84, 1, 0.84 }
		for i = 0, count * 4 - 1 do
			const t = (i // 4 + PLACE[i % 4 + 1]) / count
			const at = Sculpt.curve(path, t)
			const along = (Sculpt.curve(path, math.min(1, t + 0.01)) - Sculpt.curve(path, math.max(0, t - 0.01))).Unit
			const a = along:Cross(Vector3.yAxis).Unit
			const b = a:Cross(along)
			const ring = {}
			for j = 0, 9 do
				const angle = 2 * pi * j / 10
				ring[j + 1] = at + (a * cos(angle) + b * sin(angle)) * (r * SIZE[i % 4 + 1])
			end
			list[#list + 1] = ring
		end
		const pts, faces = Sculpt.rings(list, closed, not closed)
		Sculpt.add(s, pts, faces, PEARL)
	end
	const loop = {}
	for i = 0, 12 do
		const a = 2 * pi * i / 12 - pi / 2
		loop[i + 1] = V3(0.52 * cos(a), 3.60 + 0.03 * sin(a), 2.70 + 0.52 * sin(a) - (if i == 0 or i == 12 then 0.06 else 0))
	end
	beads(loop, 18, 0.105, true)
	const knot = V3(0, 3.72, 2.14)
	Sculpt.ball(s, knot, V3(0.13, 0.12, 0.13), RED, 10, 6)
	for _, e in { -1, 1 } do
		beads({ knot, knot + V3(e * 0.16, 0.05, -0.12), knot + V3(e * 0.27, 0.05, -0.38) }, 4, 0.085, false)
		Sculpt.ball(s, knot + V3(e * 0.29, 0.05, -0.50), V3(0.10, 0.10, 0.11), RED, 9, 6)
		Sculpt.ball(s, knot + V3(e * 0.275, 0.05, -0.41), V3(0.085, 0.085, 0.035), LEAF, 8, 4)
	end
	return s
end

-- ── Lamps, sign and plates (what lights up) ──
const LETTERS: { [string]: { { Vector3 } } } = {
	T = { { V3(-0.5, 0.5), V3(0.5, 0.5) }, { V3(0, 0.5), V3(0, -0.5) } },
	U = { { V3(-0.42, 0.5), V3(-0.42, -0.10), V3(-0.28, -0.42), V3(0, -0.5), V3(0.28, -0.42), V3(0.42, -0.10), V3(0.42, 0.5) } },
	K = { { V3(-0.38, 0.5), V3(-0.38, -0.5) }, { V3(0.42, 0.5), V3(-0.30, -0.04) }, { V3(-0.12, 0.10), V3(0.44, -0.5) } },
	["8"] = { { V3(0, 0.02), V3(-0.34, 0.20), V3(-0.20, 0.5), V3(0.20, 0.5), V3(0.34, 0.20), V3(0, 0.02), V3(-0.40, -0.22), V3(-0.22, -0.5), V3(0.22, -0.5), V3(0.40, -0.22), V3(0, 0.02) } },
}
const function text(s: Shape, word: string, at: Vector3, right: Vector3, up: Vector3, h: number, thick: number, color: Color3)
	const step = h * 0.93
	const out = right:Cross(up)
	for i = 1, #word do
		const strokes = LETTERS[string.sub(word, i, i)]
		if strokes then
			const middle = at + right * ((i - (#word + 1) / 2) * step)
			for _, stroke in strokes do
				const path = {}
				for j, q in stroke do
					path[j] = middle + right * (q.X * h * 0.72) + up * (q.Y * h)
				end
				Sculpt.sweep(s, path, { V3(h / 6, thick), V3(h / 6, thick) }, out, { n = if #path > 8 then #path + 5 elseif #path > 2 then 8 else 2, k = 1, cap = 0, round = 0.2, color = color })
			end
		end
	end
end

const function lamps(): Shape
	const s = Sculpt.newShape()
	const function lens(at: Vector3, axis: Vector3, r: number, color: Color3)
		Sculpt.lathe(s, at, axis, { V3(0, 0.15 + r * 0.50, 0), V3(0.36 * r, 0.15 + r * 0.43, 0), V3(0.70 * r, 0.15 + r * 0.24, 0), V3(0.95 * r, 0.12, 0), V3(0.95 * r, 0, 0) }, 18, { WHITE, color, GLOW, GLOW })
	end
	lens(V3(0, 3.70, 2.72), V3(0, 1, -0.04), 0.40, LENS)
	for _, e in { -1, 1 } do
		lens(V3(e * 1.52, 3.30, 2.70), V3(e * 0.16, 1, -0.03), 0.37, LENS)
		-- indicators in front, red and amber behind
		const at = cowl(-e * 0.66, 3.02)
		Sculpt.ball(s, at, V3(0.11, 0.17, 0.10), AMBER, 12, 7)
		Sculpt.slab(s, V3(e * 1.62, -4.22, 2.36), -Vector3.xAxis, Vector3.zAxis, roundRect(0.40, 0.44, 0.12, 3), V3(0, 0, 0), 0.14, 0.05, 2, RED)
		Sculpt.slab(s, V3(e * 1.62, -4.21, 1.92), -Vector3.xAxis, Vector3.zAxis, roundRect(0.40, 0.30, 0.10, 3), V3(0, 0, 0), 0.12, 0.04, 2, AMBER)
	end
	-- roof sign: a rounded box, narrower at the top
	const list = {}
	for i, q in { V3(0.90, 0.0), V3(1.0, 0.05), V3(1.0, 0.14), V3(0.93, 0.18), V3(0.86, 0.62), V3(0.80, 0.80), V3(0.66, 0.90), V3(0.44, 0.94) } do
		const ring = {}
		for j, c in roundRect(2.50 * q.X, 0.86 * (if i > 3 then q.X * 0.86 else q.X), 0.24 * q.X, 4) do
			ring[j] = V3(c.X, 2.55 + c.Y, 7.10 + q.Y)
		end
		list[i] = ring
	end
	const pts, faces = Sculpt.rings(list, false, true)
	Sculpt.add(s, pts, faces, WHITE)
	const lean = V3(0, -0.145, 1).Unit
	text(s, "TUK TUK", V3(0, 2.55 + 0.352, 7.10 + 0.43), -Vector3.xAxis, lean, 0.30, 0.075, RED)
	text(s, "TUK TUK", V3(0, 2.55 - 0.352, 7.10 + 0.43), Vector3.xAxis, V3(0, 0.145, 1).Unit, 0.30, 0.075, RED)
	return s
end

-- The rear plate, kept out of the shadow bake: so close to the body it would only leave smudges.
const function plate(): Shape
	const s = Sculpt.newShape()
	Sculpt.slab(s, V3(0, -4.26, 2.05), -Vector3.xAxis, Vector3.zAxis, roundRect(1.34, 0.62, 0.08, 2), V3(0, 0, 0), 0.05, 0.015, 2, CHROME)
	Sculpt.slab(s, V3(0, -4.295, 2.05), -Vector3.xAxis, Vector3.zAxis, roundRect(1.22, 0.50, 0.06, 2), V3(0, 0, 0), 0.04, 0.012, 2, WHITE)
	text(s, "TUK 88", V3(0, -4.345, 2.05), Vector3.xAxis, Vector3.zAxis, 0.20, 0.03, DEEP)
	return s
end

-- ── Fork with the handlebar; origin = the floor under the front wheel ──
const FORK = V3(0, 0, -3.05)
const function fork(): Shape
	const s = Sculpt.newShape()
	const top = V3(0, -0.62, 2.30)
	for _, e in { -1, 1 } do
		Sculpt.tube(s, { V3(e * 0.46, 0, WHEEL_R), V3(e * 0.46, -0.20, 1.45), V3(e * 0.44, -0.36, 1.90) }, 0.10, 6, CHROME, 10)
		Sculpt.tube(s, { V3(e * 0.455, -0.16, 1.36), V3(e * 0.44, -0.30, 1.75), V3(e * 0.42, -0.46, 2.15) }, 0.15, 6, FORKS, 12)
		Sculpt.lathe(s, V3(e * 0.52, 0, WHEEL_R), V3(e, 0, 0), { V3(0.17, -0.06, 0), V3(0.17, 0.08, 0), V3(0.10, 0.13, 0), V3(0, 0.14, 0) }, 12, CHROME)
	end
	guard(s, V3(0, 0, WHEEL_R), 0.80, 1.06, 166, 6, 0.19, 0.19, BODY)
	-- steering column and bar
	Sculpt.tube(s, { V3(0, -0.40, 2.0), top, V3(0, -1.28, 3.80) }, 0.09, 6, STEEL, 8)
	Sculpt.tube(s, { V3(-1.02, -1.72, 3.92), V3(-0.70, -1.40, 3.98), V3(0, -1.28, 3.82), V3(0.70, -1.40, 3.98), V3(1.02, -1.72, 3.92) }, 0.06, 13, CHROME, 6)
	for _, e in { -1, 1 } do
		Sculpt.tube(s, { V3(e * 0.93, -1.62, 3.94), V3(e * 1.02, -1.72, 3.92), V3(e * 1.16, -1.90, 3.88) }, 0.095, 5, RUBBER, 10)
	end
	return s
end

-- ── Wheel: origin = its middle, the axle along x ──
const function wheel(): Shape
	const s = Sculpt.newShape()
	const R, W, BLOCKS = WHEEL_R, 0.30, 18
	-- tyre: chunky tread blocks, staggered left and right
	const PROFILE = { V3(0.50, 0.80), V3(0.60, 0.98), V3(0.82, 1.05), V3(0.97, 0.86), V3(1.0, 0.36), V3(0.985, 0) }
	for _, e in { -1, 1 } do
		const list = {}
		for i = 0, BLOCKS * 4 - 1 do
			const step = i % 4
			const a = 2 * pi * (i // 4 + ({ 0, 0.12, 0.60, 0.72 })[step + 1] + (if e > 0 then 0.5 else 0)) / BLOCKS
			const raised = step == 1 or step == 2
			const ring = {}
			for j, q in PROFILE do
				const r = R * q.X - (if j >= 4 and j <= 5 and not raised then 0.040 else 0)
				ring[j] = V3(e * W * q.Y, r * cos(a), r * sin(a))
			end
			list[i + 1] = ring
		end
		const pts, faces = Sculpt.rings(list, true, false, true)
		-- each half is open, so it can't be turned by its volume: do it by its outside
		const flip = e > 0
		const turned = table.create(#faces)
		for i, f in faces do
			turned[i] = if flip then { f[4], f[3], f[2], f[1] } else f
		end
		Sculpt.add(s, pts, turned, RUBBER)
		-- rim, hub cap and bolts
		Sculpt.lathe(s, Vector3.zero, V3(e, 0, 0), {
			V3(0.45, 0.02, 0), V3(0.455, 0.215, 0), V3(0.44, 0.26, 0), V3(0.40, 0.25, 0), V3(0.36, 0.16, 0), V3(0.24, 0.12, 0), V3(0.17, 0.16, 0), V3(0.16, 0.25, 0), V3(0.10, 0.30, 0), V3(0, 0.31, 0),
		}, 18, { HUB, HUB, HUB, HUB, HUB, HUB, CHROME, CHROME, CHROME })
		for i = 0, 4 do
			const a = 2 * pi * i / 5
			Sculpt.ball(s, V3(e * 0.15, 0.30 * cos(a), 0.30 * sin(a)), V3(0.05, 0.05, 0.05), RED, 6, 4)
		end
	end
	return s
end

const model: Sculpt.Model = {
	shapes = {
		Body = body, Trim = trim, Chrome = chrome, Seats = seats, Glass = glass, Lamps = lamps, Fork = fork, Wheel = wheel, Garland = garland, Plate = plate,
		Ground = function(): Shape return Sculpt.ground(-4.4, -6.4, 4.4, 6.2, 0.36) end,
	},
	places = { Wheel = WHEELS, Fork = { FORK } },
	dress = {
		Glass = { transparency = 0.55, material = "Glass", castShadow = false },
		Chrome = { reflectance = 0.2 },
	},
	-- not the glass (it lets light through) and not the plate (so close to the body it would only leave smudges)
	bake = {
		{ parts = { "Body", "Trim", "Chrome", "Seats", "Lamps", "Garland", "Fork", "Wheel" }, reach = 1.7, strength = 0.72, floor = true },
	},
}
return table.freeze(model)
