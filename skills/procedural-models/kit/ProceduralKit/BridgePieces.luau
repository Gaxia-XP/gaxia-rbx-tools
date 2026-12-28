--!strict
-- ============================================================
-- BridgePieces (ModuleScript)
-- Location : ReplicatedStorage/ProceduralKit/BridgePieces
-- Purpose  : The 25 pieces of the arched garden bridge, sculpted once. BridgeGenerator puts them together.
-- API      : BridgePieces.build(tools, parent?) -> the folder "BridgeKit" (9,272 triangles)
-- Colours  : what the bridge recolours is white with soft shadows painted in; plants, rope and lamp keep theirs.
-- Cost     : about 0.2 s. Run it in Edit mode, never inside the generator.
-- ============================================================
const Pieces = require(script.Parent.Pieces)

const V3, RGB = Vector3.new, Color3.fromRGB
const X, Y, Z = Vector3.xAxis, Vector3.yAxis, Vector3.zAxis
const sin, cos, pi = math.sin, math.cos, math.pi
const WHITE, IRON = Color3.new(1, 1, 1), RGB(74, 56, 50)
const FACE, GROOVE = Color3.new(0.94, 0.93, 0.92), Color3.new(0.56, 0.47, 0.42) -- flat sides a touch darker than the worn edges
const LEAF, LEAF_TIP, STEM, PETAL, HEART = RGB(66, 138, 62), RGB(156, 206, 84), RGB(96, 160, 70), RGB(255, 246, 236), RGB(255, 190, 64)
const ROPE, ROPE_DARK, GLOW = RGB(238, 208, 152), RGB(188, 142, 86), RGB(255, 200, 118)
-- beam and rails are cut from a circle of this radius, so long from end to end. The generator stretches
-- them along their length only: that turns the arc into one of another radius
const BEND_RADIUS, BEND_LENGTH = 11.5, 2.4

--- One cut across a piece of timber: its middle, the two directions of its face and its size.
type Cut = { at: Vector3, right: Vector3, up: Vector3, w: number, h: number }
--- A line of wood grain on side 0 (+right), 1 (+up), 2 (-right) or 3 (-up). `from` and `to` are
--- shares of the length, `u` is how far from the middle of that side it runs (-1..1), `ink` how dark it is.
type Grain = { side: number, from: number, to: number, u: number, wave: number?, depth: number?, ink: number? }

const BridgePieces = {}

--- Makes the folder "BridgeKit" under `parent` (default: beside this module) and returns it.
function BridgePieces.build(tools: Pieces.Tools, parent: Instance?): Folder
	const Sculpt = tools.Sculpt
	const maker = Pieces.new(tools, parent or script.Parent :: Instance, "BridgeKit")
	const FLOOR = { -40, -40, -4, 40, 40, 0 }

	local step = 0
	const function vary(from: number, to: number): number -- spread evenly, and the same in every tool
		step += 1
		return from + (to - from) * (step * 0.618034 % 1)
	end

	-- a body from rings of points, with one tint per point. `open` leaves out the two end faces: use it
	-- where a neighbour hides them, because they would spoil the light of the last ring (a seam)
	const function body(s: any, list: { { Vector3 } }, color: Color3, tints: { Color3 }?, open: boolean?)
		const pts, faces = Sculpt.rings(list, false, not open)
		Sculpt.add(s, pts, faces, color, tints)
	end

	-- hand-cut timber: rounded edges of radius r, and grain lines that are real grooves
	const function timber(s: any, cuts: { Cut }, r: number, grain: { Grain }, open: boolean?)
		const bySide: { { Grain } } = { {}, {}, {}, {} }
		for _, g in grain do
			table.insert(bySide[g.side + 1], g)
		end
		for _, side in bySide do
			table.sort(side, function(a: Grain, b: Grain): boolean
				return a.u < b.u
			end)
		end
		const list, tints: { Color3 } = {}, {}
		for i, cut in cuts do
			const t = (i - 1) / (#cuts - 1)
			const ring: { Vector3 } = {}
			const rr = math.min(r, cut.w * 0.49, cut.h * 0.49)
			for q = 0, 3 do
				const turn = q * pi / 2
				const out = cut.right * math.round(cos(turn)) + cut.up * math.round(sin(turn))
				const along = cut.up * math.round(cos(turn)) - cut.right * math.round(sin(turn))
				const deep = (if q % 2 == 0 then cut.w else cut.h) / 2
				const wide = (if q % 2 == 0 then cut.h else cut.w) / 2 - rr
				for _, g in bySide[q + 1] do
					const k = Sculpt.smooth(0, 0.14, math.min(t - g.from, g.to - t))
					const u = g.u * wide + (g.wave or 0.05) * sin(t * 7 + g.u * 9)
					for j = -1, 1 do
						const cutIn = if j == 0 then (g.depth or 0.04) * k else 0
						table.insert(ring, cut.at + out * (deep - cutIn) + along * (u + j * (0.03 + 0.03 * k)))
						table.insert(tints, if j == 0 then FACE:Lerp(GROOVE, k * (g.ink or 1)) else FACE)
					end
				end
				for j = 0, 3 do
					const a = j * pi / 6
					table.insert(ring, cut.at + out * (deep - rr + rr * cos(a)) + along * (wide + rr * sin(a)))
					table.insert(tints, if j == 0 or j == 3 then FACE else WHITE)
				end
			end
			list[i] = ring
		end
		body(s, list, WHITE, tints, open)
	end

	-- deck: a plank lies across the bridge, 1.35 wide and 4.8 long; the origin is the middle of its top.
	-- It is a hair wider than its place, so neighbours overlap under their rounded edges
	const DECK = { { -9, 2.3, -0.8, 9, 3.2, 0.2 }, { -9, -3.2, -0.8, 9, -2.3, 0.2 }, { -2.1, -9, -0.5, -0.7, 9, -0.03 }, { 0.7, -9, -0.5, 2.1, 9, -0.03 } }
	const function plank(name: string, grain: { Grain })
		const p1, p2 = vary(0, 6), vary(0, 6)
		maker.piece(name, DECK, function(s)
			const cuts: { Cut } = {}
			for i = 0, 12 do
				const t = i / 12
				cuts[i + 1] = { at = V3(0.012 * sin(t * 8 + p1), (t - 0.5) * 4.8, -0.19), right = X, up = Z, w = 1.38 + 0.02 * sin(t * 11 + p2), h = 0.38 }
			end
			timber(s, cuts, 0.14, grain, true)
		end)
	end
	plank("PlankA", { { side = 1, from = 0.1, to = 0.6, u = -0.4, depth = 0.025, ink = 0.5 }, { side = 1, from = 0.42, to = 0.9, u = 0.35, depth = 0.025, ink = 0.5 } })
	plank("PlankB", { { side = 1, from = 0.3, to = 0.86, u = 0.45, depth = 0.025, ink = 0.45 }, { side = 1, from = 0.12, to = 0.52, u = -0.2, depth = 0.03, ink = 0.55 } })
	plank("PlankC", { { side = 1, from = 0.16, to = 0.8, u = 0, wave = 0.1, depth = 0.03, ink = 0.55 } })
	maker.piece("Peg", {}, function(s) -- a wooden nail, flush with the plank
		Sculpt.lathe(s, Vector3.zero, Z, { V3(0.11, -0.03, 0), V3(0.1, 0.02, 0), V3(0.07, 0.045, 0), V3(0, 0.055, 0) }, 14, WHITE)
	end)
	maker.piece("Joist", {}, function(s) -- 1 long: it carries the planks from beam to beam
		Sculpt.sweep(s, { V3(-0.5, 0, 0), V3(0.5, 0, 0) }, { V3(0.36, 0.34, 0), V3(0.36, 0.34, 0) }, Y, { n = 2, k = 2, cap = 0, round = 0.3, color = WHITE })
	end)

	-- the bent ones: the origin is the middle of the straight line between the ends. Each runs a
	-- little past its ends, so the next one always overlaps
	const half = BEND_LENGTH / 2
	const function arc(x: number): (Vector3, Vector3) -- a point of the arc and the direction away from its centre
		const a = x / BEND_RADIUS
		return V3(BEND_RADIUS * sin(a), 0, BEND_RADIUS * (cos(a) - cos(half / BEND_RADIUS))), V3(sin(a), 0, cos(a))
	end
	const function bent(name: string, w: number, h: number, r: number, around: { Pieces.Box }, grain: { Grain }, rows: number)
		maker.piece(name, around, function(s)
			const cuts: { Cut } = {}
			for i = 0, rows do
				const at, up = arc((half + 0.06) * (2 * i / rows - 1))
				cuts[i + 1] = { at = at, right = Y, up = up, w = w, h = h }
			end
			timber(s, cuts, r, grain, true)
		end)
	end
	-- grain keeps clear of the ends, or the light would jump from one piece to the next
	bent("Beam", 0.7, 1.06, 0.17, {}, {
		{ side = 0, from = 0.12, to = 0.66, u = 0.35, wave = 0.03 },
		{ side = 0, from = 0.36, to = 0.88, u = -0.4, wave = 0.03 },
		{ side = 2, from = 0.14, to = 0.86, u = 0.05, wave = 0.05 },
	}, 10)
	bent("RailTop", 0.5, 0.42, 0.18, {}, {}, 4)
	bent("RailLow", 0.3, 0.28, 0.12, { { -9, -0.25, 1.1, 9, 0.25, 1.5 } }, {}, 4)

	-- posts. The big one: 6.5 high without its cap, wide foot, slim waist, wide head
	const waist = { V3(1.74, 0, 0), V3(1.54, 0, 0), V3(1.38, 0, 0), V3(1.3, 0, 0), V3(1.32, 0, 0), V3(1.42, 0, 0), V3(1.52, 0, 0) }
	maker.piece("Post", { FLOOR, { -2, -2, 6.5, 2, 2, 7 }, { -9, -0.35, 0.2, -0.6, 0.35, 1.5 }, { -9, -0.25, 4, -0.6, 0.25, 4.5 } }, function(s)
		const cuts: { Cut } = {}
		for i = 0, 12 do
			const t = i / 12
			const w = Sculpt.curve(waist, t).X
			cuts[i + 1] = { at = V3(0.03 * sin(t * 5), 0.03 * sin(t * 4 + 2), 6.5 * t), right = X, up = Y, w = w, h = w }
		end
		const grain: { Grain } = {}
		for side = 0, 3 do
			const from = vary(0.03, 0.3)
			table.insert(grain, { side = side, from = from, to = from + vary(0.4, 0.62), u = vary(-0.6, -0.3), wave = 0.05, depth = 0.05 })
			const to = vary(0.72, 0.95)
			table.insert(grain, { side = side, from = to - vary(0.35, 0.6), to = to, u = vary(0.25, 0.6), wave = 0.05, depth = 0.05 })
		end
		timber(s, cuts, 0.3, grain)
	end)
	-- a cushion of wood on top, origin at its underside, 0.84 high; the small posts wear it scaled down
	maker.piece("PostCap", {}, function(s)
		const cuts: { Cut } = {}
		for i, q in { { 1.42, 0 }, { 1.66, 0.03 }, { 1.82, 0.12 }, { 1.88, 0.25 }, { 1.84, 0.38 }, { 1.7, 0.51 }, { 1.46, 0.63 }, { 1.12, 0.73 }, { 0.72, 0.8 }, { 0.3, 0.84 } } do
			cuts[i] = { at = V3(0, 0, q[2]), right = X, up = Y, w = q[1], h = q[1] }
		end
		timber(s, cuts, 0.5, {})
	end)
	maker.piece("MidPost", { { -9, -0.35, -9, 9, 0.35, 0 }, { -9, -0.25, 3, 9, 0.25, 3.4 } }, function(s) -- 3.6 high
		const cuts: { Cut } = {}
		for i = 0, 8 do
			const t = i / 8
			const w = 0.64 - 0.07 * sin(pi * t)
			cuts[i + 1] = { at = V3(0, 0, 3.6 * t), right = X, up = Y, w = w, h = w }
		end
		timber(s, cuts, 0.14, { { side = 1, from = 0.06, to = 0.6, u = -0.3, wave = 0.02 }, { side = 3, from = 0.3, to = 0.94, u = 0.3, wave = 0.02 } })
	end)
	maker.piece("Baluster", { { -9, -0.35, -9, 9, 0.35, 0 }, { -9, -0.25, 2.6, 9, 0.25, 3 } }, function(s) -- turned on a lathe, 2.6 high
		const profile: { Vector3 } = {}
		const shape = { V3(0.13, 0, 0), V3(0.17, 0.16, 0), V3(0.12, 0.42, 0), V3(0.17, 0.85, 0), V3(0.205, 1.3, 0), V3(0.17, 1.75, 0), V3(0.12, 2.18, 0), V3(0.17, 2.44, 0), V3(0.13, 2.6, 0) }
		for i = 0, 12 do
			profile[i + 1] = Sculpt.curve(shape, i / 12)
		end
		Sculpt.lathe(s, Vector3.zero, Z, profile, 10, WHITE)
	end)
	maker.piece("Pile", { FLOOR, { -9, -0.35, 2, 9, 0.35, 3 } }, function(s) -- a log that carries a long bridge, 2 high
		const profile: { Vector3 } = {}
		for i = 0, 7 do
			const t = i / 7
			profile[i + 1] = V3(0.5 - 0.08 * sin(pi * t) + 0.05 * (1 - t), 2 * t, 0)
		end
		Sculpt.lathe(s, Vector3.zero, Z, profile, 14, WHITE)
	end)

	-- stones: an uneven outline with soft corners, drawn in ring by ring towards the top
	const function stone(name: string, w: number, d: number, h: number, corners: number, rings: { { number } })
		const outer: { Vector3 }, outline: { Vector3 } = {}, {}
		for i = 1, corners do
			const a, r = (i + vary(-0.2, 0.2)) * 2 * pi / corners, vary(0.92, 1.08)
			const c, sn = cos(a), sin(a)
			-- pushed out towards a rectangle, as flagstones are
			const k = r / math.max(math.abs(c), math.abs(sn)) ^ 0.9
			outer[i] = V3(c * k * w / 2, sn * k * d / 2, 0)
		end
		for i, p in outer do
			const before, after = outer[(i - 2) % corners + 1], outer[i % corners + 1]
			const a, b = p:Lerp(before, 0.24), p:Lerp(after, 0.24)
			for _, t in { 0, 0.33, 0.67, 1 } do
				table.insert(outline, a:Lerp(p, t):Lerp(p:Lerp(b, t), t))
			end
		end
		maker.piece(name, { FLOOR }, function(s)
			const list, tints = {}, {}
			for i, q in rings do
				const ring = {}
				for j, p in outline do
					ring[j] = V3(p.X * q[1], p.Y * q[1], q[2] * h)
					table.insert(tints, FACE:Lerp(WHITE, q[2]))
				end
				list[i] = ring
			end
			body(s, list, WHITE, tints)
		end)
	end
	const FLAT = { { 0.95, 0 }, { 1, 0.35 }, { 1, 0.7 }, { 0.985, 0.86 }, { 0.955, 0.96 }, { 0.915, 1 }, { 0.5, 1.03 }, { 0.15, 1.04 } }
	const ROUND = { { 0.93, 0 }, { 1, 0.2 }, { 0.98, 0.42 }, { 0.88, 0.65 }, { 0.7, 0.84 }, { 0.44, 0.96 }, { 0.14, 1 } }
	stone("StoneA", 1.95, 1.12, 0.26, 6, FLAT) -- each lies on a place of 1.8 x 1
	stone("StoneB", 2, 1.18, 0.23, 5, FLAT)
	stone("StoneC", 1.9, 1.1, 0.28, 7, FLAT)
	stone("BoulderA", 1.15, 0.95, 0.72, 6, ROUND)
	stone("BoulderB", 0.8, 0.72, 0.48, 5, ROUND)

	-- plants
	maker.piece("Tuft", {}, function(s)
		for i = 1, 9 do
			const a, long, lean = i * 2.4 + vary(-0.3, 0.3), vary(0.55, 0.95), vary(0.2, 0.55)
			const out, side = V3(cos(a), sin(a), 0), V3(-sin(a), cos(a), 0)
			const list, tints = {}, {}
			for j = 0, 4 do
				const t = j / 4
				const at = out * (0.08 + lean * t * t) + Z * (long * t * (1 - 0.22 * t * t))
				const w = 0.085 * math.max(0.12, 1 - t ^ 1.8)
				list[j + 1] = { at - side * w, at + (out - Z * 0.3) * (w * 0.45), at + side * w, at - (out - Z * 0.3) * (w * 0.45) }
				for _ = 1, 4 do
					table.insert(tints, LEAF:Lerp(LEAF_TIP, t))
				end
			end
			body(s, list, LEAF, tints)
		end
	end)
	maker.piece("Flower", {}, function(s)
		for _, f in { { 0, 0, 0.78, 1 }, { 0.26, 0.14, 0.52, 0.8 } } do
			const top = V3(f[1] * 1.3, f[2] * 1.3 + 0.08, f[3])
			Sculpt.tube(s, { V3(f[1] * 0.4, f[2] * 0.4, 0), V3(f[1], f[2], f[3] * 0.5), top }, 0.028, 5, STEM, 5)
			for i = 1, 5 do
				const a = i * 2 * pi / 5
				Sculpt.ball(s, top + V3(cos(a) * 0.125, sin(a) * 0.125, 0.03 + 0.03 * sin(a)) * f[4], V3(0.092, 0.092, 0.04) * f[4], PETAL, 6, 3)
			end
			Sculpt.ball(s, top + Z * 0.06 * f[4], V3(0.07, 0.07, 0.05) * f[4], HEART, 8, 4)
		end
	end)

	-- rope round the neck of a big post: two turns, each twisted from two strands
	maker.piece("Rope", {}, function(s)
		for turn = 0, 1 do
			const loop: { Vector3 } = Sculpt.even(Sculpt.roundRect(1.6, 1.6, 0.42, 5), 32, 1)
			const list, tints = {}, {}
			for i, p in loop do
				const way = (loop[i % 32 + 1] - loop[(i - 2) % 32 + 1]).Unit
				const out = way:Cross(Z)
				const ring = {}
				for j = 0, 5 do
					const a = j * pi / 3
					const fat = cos(2 * a - i * pi / 2) -- 1 on a strand, -1 in the groove between two
					ring[j + 1] = p + (out * cos(a) + Z * sin(a)) * (0.125 + 0.02 * fat) + Z * (0.24 * turn)
					table.insert(tints, ROPE:Lerp(ROPE_DARK, 0.5 - 0.5 * fat))
				end
				list[i] = ring
			end
			const pts, faces = Sculpt.rings(list, true, false)
			Sculpt.add(s, pts, faces, ROPE, tints)
		end
	end)
	-- the lamp that hangs beside a big post, out along +X
	maker.piece("Lamp", {}, function(s)
		Sculpt.tube(s, { V3(-0.15, 0, 0), V3(0.3, 0, 0.16), V3(0.64, 0, 0.12), V3(0.74, 0, -0.08) }, 0.07, 9, IRON, 7)
		Sculpt.lathe(s, V3(0.74, 0, -0.1), -Z, { V3(0, 0.82, 0), V3(0.29, 0.82, 0), V3(0.33, 0.87, 0), V3(0.3, 0.93, 0), V3(0.1, 0.96, 0), V3(0.06, 1.03, 0), V3(0, 1.05, 0) }, 14, IRON)
		for i = 0, 3 do
			const a = (i + 0.5) * pi / 2
			const at = V3(0.74 + 0.28 * cos(a), 0.28 * sin(a), -0.44)
			Sculpt.tube(s, { at, at - Z * 0.5 }, 0.032, 2, IRON, 5)
		end
	end)
	maker.piece("LampRoof", {}, function(s)
		Sculpt.lathe(s, V3(0.74, 0, -0.1), -Z, { V3(0, -0.06, 0), V3(0.075, 0, 0), V3(0.09, 0.1, 0), V3(0.2, 0.2, 0), V3(0.37, 0.27, 0), V3(0.41, 0.33, 0), V3(0.36, 0.38, 0), V3(0, 0.38, 0) }, 14, WHITE)
	end)
	maker.piece("LampGlow", {}, function(s)
		Sculpt.lathe(s, V3(0.74, 0, -0.1), -Z, { V3(0, 0.34, 0), V3(0.18, 0.34, 0), V3(0.25, 0.44, 0), V3(0.265, 0.6, 0), V3(0.25, 0.75, 0), V3(0.18, 0.86, 0), V3(0, 0.86, 0) }, 12, GLOW)
	end)

	-- the shadow on the floor at ONE end (outwards = +X): two feet, and the deck that climbs inwards.
	-- The posts stand at x = 1.3
	maker.ground(6.6, 8, 1.4, {
		{ 0.45, 1.7, 0, 2.15, 3.4, 5 }, { 0.45, -3.4, 0, 2.15, -1.7, 5 },
		{ 0.4, -2.9, 0, 1.7, 2.9, 0.4 }, { -0.8, -2.9, 0.2, 0.4, 2.9, 1.2 }, { -2, -2.9, 0.9, -0.8, 2.9, 1.8 }, { -3.3, -2.9, 1.4, -2, 2.9, 2.3 },
	})
	return maker.finish()
end

return table.freeze(BridgePieces)
