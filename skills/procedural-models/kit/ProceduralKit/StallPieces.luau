--!strict
-- ============================================================
-- StallPieces (ModuleScript)
-- Location : ReplicatedStorage/ProceduralKit/StallPieces
-- Purpose  : The 27 pieces of the market stall, sculpted once. StallGenerator puts them together.
-- API      : StallPieces.build(tools, parent?) -> the folder "StallKit" (11,838 triangles)
-- Colours  : pieces the stall recolours are white with soft shadows painted in; the rest keep theirs.
-- Cost     : about 0.4 s. Run it in Edit mode, never inside the generator.
-- ============================================================
const Pieces = require(script.Parent.Pieces)

const V3, RGB = Vector3.new, Color3.fromRGB
const X, Y, Z = Vector3.xAxis, Vector3.yAxis, Vector3.zAxis
const sin, cos, pi, sqrt = math.sin, math.cos, math.pi, math.sqrt
const WHITE, CREAM, ACCENT, DARK = Color3.new(1, 1, 1), RGB(255, 246, 228), RGB(247, 186, 62), RGB(62, 48, 44)
const WOOD, LEAF, BAMBOO, BAND, BUN = RGB(134, 96, 66), RGB(86, 160, 70), RGB(226, 184, 116), RGB(186, 134, 72), RGB(255, 247, 234)

const StallPieces = {}

--- Makes the folder "StallKit" under `parent` (default: beside this module) and returns it.
function StallPieces.build(tools: Pieces.Tools, parent: Instance?): Folder
	const Sculpt = tools.Sculpt
	const maker = Pieces.new(tools, parent or script.Parent :: Instance, "StallKit")
	const function bar(s: any, path: { Vector3 }, w: number, d: number, right: Vector3, n: number, color: Color3)
		Sculpt.sweep(s, path, { V3(w, d, 0), V3(w, d, 0) }, right, { n = n, k = 2, cap = 0.05, round = 0.28, color = color })
	end
	const function board(s: any, at: Vector3, right: Vector3, w: number, h: number, r: number, thick: number, color: Color3, rows: number)
		Sculpt.slab(s, at, right, Z, Sculpt.roundRect(w, h, r, 3), Vector3.zero, thick, math.min(0.05, thick * 0.3), rows, color)
	end
	const FLOOR = { -40, -40, -4, 40, 40, 0 }

	-- awning: one stripe 1 wide, 6.7 deep, falling 1.9; its scallop; the piping under it
	const function fall(t: number): number
		return -1.9 + 1.9 * (1 - t) ^ 1.7
	end
	maker.piece("RoofStripe", {}, function(s)
		Sculpt.sheet(s, function(u: number, v: number): Vector3
			const t = (v + 1) / 2
			return V3(u / 2, 6.7 * t, fall(t) + 0.09 * (1 - u * u))
		end, 6, 9, 0.07, WHITE)
	end)
	const function scallop(u: number, t: number): Vector3
		const puff, drop = 0.09 * (1 - u * u), 0.44 + 0.42 * sqrt(math.max(0, 1 - u * u))
		return V3(u / 2, puff * t + 0.1 * sin(pi * t / 2), puff * (1 - t) - drop * t)
	end
	maker.piece("Scallop", { { -9, -6.7, -0.1, 9, -0.2, 0 } }, function(s)
		Sculpt.sheet(s, function(u: number, v: number): Vector3
			return scallop(u, (v + 1) / 2)
		end, 6, 4, 0.07, WHITE)
	end)
	maker.piece("Hem", {}, function(s)
		for _, t in { 0, 1 } do
			const path = {}
			for i = 0, 6 do
				path[i + 1] = scallop(i / 3 - 1, t)
			end
			Sculpt.tube(s, path, 0.05, 7, WHITE, 5)
		end
	end)

	-- timber: a post with shadow at its foot and head, a plain bar, a rafter, two brackets
	maker.piece("Post", { FLOOR, { -3, -3, 8, 3, 3, 8.2 } }, function(s)
		bar(s, { V3(0, 0, 0), V3(0, 0, 8) }, 0.44, 0.44, X, 14, WHITE)
	end)
	maker.piece("Bar", {}, function(s)
		bar(s, { V3(-1, 0, 0), V3(1, 0, 0) }, 0.26, 0.26, Y, 2, WHITE)
	end)
	maker.piece("Rafter", {}, function(s)
		const path = {}
		for i = 0, 5 do
			const t = 0.02 + 0.94 * i / 5
			path[i + 1] = V3(0, 6.7 * t, fall(t) - 0.17)
		end
		bar(s, path, 0.22, 0.24, X, 11, WHITE)
	end)
	maker.piece("BracketFront", {}, function(s) -- from the post's face to the front beam: 1.3 out, 1 up
		bar(s, { V3(0, 0, 0), V3(0, 0.22, 0.65), V3(0, 1.3, 1) }, 0.2, 0.2, X, 8, WHITE)
	end)
	maker.piece("BracketSide", {}, function(s)
		bar(s, { V3(0.1, 0, 0), V3(0.42, 0, 0.8), V3(1.2, 0, 1.2) }, 0.2, 0.2, Y, 8, WHITE)
	end)

	-- cabinet: 3.1 wide bays, 2.4 high; the worktop is two round ends and a middle that stretches
	const LID = { -9, -9, 1.2, 9, 0.32, 1.46 }
	const GROUND = { -40, -40, -6, 40, 40, -1.56 }
	maker.piece("BayNiche", { LID, GROUND }, function(s)
		Sculpt.panel(s, function(u: number, v: number): Vector3
			return V3(-u, 0, v)
		end, Sculpt.roundRect(3.1, 2.4, 0.05, 4), Sculpt.roundRect(2.15, 1.65, 0.42, 4), 0.2, 0.05, 3, WHITE)
		const list, tints = {}, {}
		for _, r in { { 0.1, 1.3, 1 }, { 0.1, 0.12, 1 }, { 0.02, 0.12, 0.86 }, { 0.02, 0.6, 0.66 }, { 0.02, 1.2, 0.54 } } do
			const ring = {}
			for j, q in Sculpt.roundRect(2.15 + r[1], 1.65 + r[1], 0.44, 4) do
				ring[j] = V3(-q.X, -r[2], q.Y)
				table.insert(tints, Color3.new(r[3], r[3] ^ 1.25, r[3] ^ 1.6))
			end
			table.insert(list, ring)
		end
		const pts, faces = Sculpt.rings(list, false, true)
		Sculpt.add(s, pts, faces, WHITE, tints)
	end)
	maker.piece("BayDoor", { LID, GROUND }, function(s)
		board(s, Vector3.zero, -X, 3.1, 2.4, 0.05, 0.2, WHITE, 5)
		board(s, V3(0, 0.06, 0), -X, 2.25, 1.7, 0.38, 0.14, WHITE, 4)
	end)
	maker.piece("Knob", {}, function(s)
		Sculpt.lathe(s, Vector3.zero, Y, { V3(0.05, 0, 0), V3(0.05, 0.07, 0), V3(0.12, 0.1, 0), V3(0.13, 0.17, 0), V3(0.07, 0.22, 0), V3(0, 0.23, 0) }, 10, ACCENT)
	end)
	maker.piece("WorktopEnd", {}, function(s) -- the right-hand end, 0.6 wide, 3.5 deep
		const outline = {}
		for i, q in Sculpt.roundRect(1.2, 3.5, 0.3, 4) do
			outline[i] = V3(math.max(q.X, 0), q.Y, 0)
		end
		Sculpt.slab(s, Vector3.zero, X, Y, outline, V3(0.2, 0, 0), 0.26, 0.09, 2, WHITE)
	end)
	maker.piece("Worktop", {}, function(s)
		const ring = {}
		for i, q in Sculpt.roundRect(3.5, 0.26, 0.09, 2) do
			ring[i] = V3(-0.5, q.X, q.Y - 0.13)
		end
		const other = {}
		for i, q in ring do
			other[i] = q + X
		end
		const pts, faces = Sculpt.rings({ ring, other }, false, true)
		Sculpt.add(s, pts, faces, WHITE)
	end)

	-- goods
	const TABLE = { -9, -9, -1, 9, 9, 0 }
	maker.piece("Bottle", { TABLE }, function(s)
		Sculpt.lathe(s, Vector3.zero, Z, { V3(0, 0, 0), V3(0.15, 0, 0), V3(0.17, 0.05, 0), V3(0.17, 0.52, 0), V3(0.07, 0.72, 0), V3(0.07, 0.86, 0), V3(0, 0.86, 0) }, 10, WHITE)
	end)
	maker.piece("Cap", {}, function(s)
		Sculpt.lathe(s, V3(0, 0, 0.84), Z, { V3(0, 0, 0), V3(0.09, 0, 0), V3(0.09, 0.12, 0), V3(0, 0.12, 0) }, 10, CREAM)
	end)
	maker.piece("JarStand", { TABLE }, function(s)
		Sculpt.lathe(s, Vector3.zero, Z, { V3(0, 0, 0), V3(0.5, 0, 0), V3(0.54, 0.05, 0), V3(0.5, 0.12, 0), V3(0, 0.12, 0) }, 16, WOOD)
		Sculpt.lathe(s, Vector3.zero, Z, { V3(0, 1.43, 0), V3(0.45, 1.43, 0), V3(0.48, 1.49, 0), V3(0.44, 1.57, 0), V3(0.12, 1.63, 0), V3(0.08, 1.7, 0), V3(0.13, 1.78, 0), V3(0.08, 1.87, 0), V3(0, 1.88, 0) }, 16, ACCENT)
		Sculpt.lathe(s, V3(0, 0.49, 0.78), Y, { V3(0.26, 0, 0), V3(0.26, 0.05, 0), V3(0, 0.055, 0) }, 14, CREAM)
		Sculpt.tube(s, { V3(0, 0.46, 0.33), V3(0, 0.66, 0.33), V3(0, 0.74, 0.24) }, 0.055, 5, ACCENT, 7)
		Sculpt.ball(s, V3(0, 0.64, 0.43), V3(0.12, 0.045, 0.045), ACCENT, 8, 5)
	end)
	maker.piece("JarJuice", { TABLE }, function(s)
		Sculpt.lathe(s, Vector3.zero, Z, { V3(0, 0.15, 0), V3(0.4, 0.15, 0), V3(0.455, 0.23, 0), V3(0.455, 1.02, 0), V3(0, 1.02, 0) }, 16, WHITE)
		Sculpt.lathe(s, V3(0, 0.53, 0.78), Y, { V3(0.17, 0, 0), V3(0.17, 0.035, 0), V3(0, 0.035, 0) }, 14, WHITE)
	end)
	maker.piece("JarGlass", {}, function(s)
		Sculpt.lathe(s, Vector3.zero, Z, { V3(0, 0.125, 0), V3(0.43, 0.125, 0), V3(0.51, 0.22, 0), V3(0.51, 1.2, 0), V3(0.42, 1.36, 0), V3(0.42, 1.45, 0), V3(0, 1.45, 0) }, 16, WHITE)
	end)
	const c, sn = cos(math.rad(17)), sin(math.rad(17))
	const function tipped(px: number, py: number, pz: number): Vector3
		return V3(px, py * c + pz * sn, 0.27 - py * sn + pz * c)
	end
	maker.piece("Crate", { TABLE }, function(s)
		const lean = V3(0, c, -sn)
		for i = 0, 1 do
			const z, tone = 0.13 + 0.27 * i, if i == 0 then RGB(225, 225, 225) else WHITE
			for e = -1, 1, 2 do
				bar(s, { tipped(-0.76, e * 0.6, z), tipped(0.76, e * 0.6, z) }, 0.08, 0.22, lean, 3, tone)
				bar(s, { tipped(e * 0.76, -0.6, z), tipped(e * 0.76, 0.6, z) }, 0.08, 0.22, X, 3, tone)
			end
		end
		bar(s, { tipped(-0.76, 0, 0.02), tipped(0.76, 0, 0.02) }, 1.2, 0.06, lean, 3, RGB(190, 190, 190))
		bar(s, { V3(-0.76, -0.42, 0.18), V3(0.76, -0.42, 0.18) }, 0.2, 0.34, Y, 2, RGB(190, 190, 190))
	end)
	local step = 0
	const function vary(from: number, to: number): number -- spread evenly, and the same in every tool
		step += 1
		return from + (to - from) * (step * 0.618034 % 1)
	end
	const leaves: { Vector3 } = {}
	maker.piece("Fruit", { { -0.76, -0.6, -0.2, 0.76, 0.6, 0.35 } }, function(s)
		for layer = 0, 1 do
			const cols, rows = 4 - layer, 3 - layer
			for i = 1, cols do
				for j = 1, rows do
					const p, r = tipped((i - (cols + 1) / 2) * 0.365, (j - (rows + 1) / 2) * 0.37, 0.34 + layer * 0.24), vary(0.185, 0.21)
					const k = vary(0.88, 1)
					Sculpt.ball(s, p, V3(r, r, r * 0.94), Color3.new(k, k, k), 10, 6)
					if layer == 1 or vary(0, 1) < 0.3 then
						table.insert(leaves, p + V3(0.05, 0.02, r * 0.95))
					end
				end
			end
		end
	end)
	maker.piece("Leaves", {}, function(s)
		for _, p in leaves do
			Sculpt.ball(s, p, V3(0.1, 0.05, 0.02), LEAF, 6, 3)
		end
	end)
	maker.piece("Steamer", { TABLE }, function(s)
		for i = 0, 1 do
			Sculpt.lathe(s, V3(0, 0, i * 0.36), Z, { V3(0, 0, 0), V3(0.68, 0, 0), V3(0.7, 0.03, 0), V3(0.7, 0.09, 0), V3(0.67, 0.1, 0), V3(0.67, 0.27, 0), V3(0.7, 0.28, 0), V3(0.7, 0.34, 0), V3(0.67, 0.37, 0), V3(0.59, 0.37, 0), V3(0.59, 0.25, 0), V3(0, 0.25, 0) }, 20, { BAND, BAND, BAND, BAND, BAMBOO, BAND, BAND, BAND, BAMBOO, BAMBOO, BAMBOO })
		end
		for i = 0, 5 do
			const a, r = i * 2 * pi / 5, if i == 0 then 0 else 0.37
			Sculpt.lathe(s, V3(r * cos(a), r * sin(a), 0.61), Z, { V3(0, 0, 0), V3(0.15, 0, 0), V3(0.2, 0.08, 0), V3(0.185, 0.17, 0), V3(0.11, 0.25, 0), V3(0.05, 0.27, 0), V3(0.04, 0.31, 0), V3(0, 0.32, 0) }, 10, { BUN, BUN, BUN, BUN, BUN, RGB(247, 192, 185), RGB(240, 150, 150) })
		end
	end)

	-- bulbs, sign, the shadow on the floor
	maker.piece("Socket", {}, function(s)
		Sculpt.lathe(s, Vector3.zero, -Z, { V3(0, -0.06, 0), V3(0.06, -0.05, 0), V3(0.085, 0.02, 0), V3(0.085, 0.14, 0), V3(0, 0.15, 0) }, 8, DARK)
	end)
	maker.piece("Bulb", {}, function(s)
		Sculpt.lathe(s, Vector3.zero, -Z, { V3(0.07, 0.13, 0), V3(0.13, 0.22, 0), V3(0.155, 0.32, 0), V3(0.12, 0.42, 0), V3(0.05, 0.47, 0), V3(0, 0.475, 0) }, 10, RGB(255, 226, 176))
	end)
	maker.piece("SignBoard", {}, function(s)
		board(s, Vector3.zero, -X, 6.2, 1.6, 0.34, 0.24, WHITE, 2)
	end)
	maker.piece("SignFace", {}, function(s)
		board(s, V3(0, 0.05, 0), -X, 5.9, 1.3, 0.24, 0.12, CREAM, 2)
	end)
	-- what stands on the floor (the cabinet) and what hangs over it (the awning)
	maker.ground(10, 7, 1.1, { { -4.45, -0.7, 0, 4.45, 2.3, 3.2 }, { -5, -3.4, 6.5, 5, 3.4, 7 } })
	return maker.finish()
end

return table.freeze(StallPieces)
