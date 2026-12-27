--!strict
-- ============================================================
-- BridgeGenerator (ModuleScript, the Generator of a ProceduralModel)
-- Location : ReplicatedStorage/ProceduralKit/BridgeGenerator
-- Purpose  : An arched garden bridge in any size from 8 x 5 x 5 studs up. A longer bridge gets MORE
--            planks, railing posts, supports and stones, not stretched ones.
-- Needs    : the folder "BridgeKit" beside it (BridgePieces.build).
-- Size     : X = length with the stones at both ends, Y = height of the end posts, Z = width.
-- Options  : the attributes below, set on the ProceduralModel.
-- Cost     : 16 studs long: about 130 pieces, 42,000 triangles, under 0.1 s.
-- Axes     : y up, the bridge runs along X, the floor at y = 0.
-- ============================================================
const Assembler = require(script.Parent.Assembler)

const V3, RGB, CF, turned = Vector3.new, Color3.fromRGB, CFrame.new, CFrame.Angles
const BLACK, WHITE, STONE = Color3.new(), Color3.new(1, 1, 1), RGB(180, 170, 156)
const GOLD = RGB(236, 184, 112) -- planks lean towards it, each by its own amount
const BEND_RADIUS, BEND_LENGTH = 11.5, 2.4 -- the arc the bent pieces are cut from, as in BridgePieces
const CHORD = 2 * BEND_RADIUS * math.sin(BEND_LENGTH / 2 / BEND_RADIUS) -- the same arc, measured straight from end to end

const BridgeGenerator = {}

--- The options and their defaults. Changing one on the model builds it again.
BridgeGenerator.Attributes = {
	Wood = RGB(188, 126, 78),
	Rail = RGB(214, 98, 72),
	Lamps = true,
	Plants = true,
	Seed = 1,
}

type Params = { Size: Vector3, Attributes: typeof(BridgeGenerator.Attributes), Pause: (any) -> () }

--- Part of a circle that stands upright: its radius, the height of its centre and how far it
--- turns to each side of the top.
type Arc = { radius: number, centre: number, turn: number }

-- the arc through (-half, low), (0, low + rise) and (half, low)
const function arcOver(half: number, low: number, rise: number): Arc
	const radius = (half * half + rise * rise) / (2 * rise)
	return { radius = radius, centre = low + rise - radius, turn = math.asin(half / radius) }
end

-- t = 0 to 1 along an arc: the place, and how far it leans
const function along(arc: Arc, t: number): (Vector3, number)
	const a = (2 * t - 1) * arc.turn
	return V3(arc.radius * math.sin(a), arc.centre + arc.radius * math.cos(a), 0), -a
end

-- the height of an arc above x
const function over(arc: Arc, x: number): number
	return arc.centre + math.sqrt(math.max(0, arc.radius * arc.radius - x * x))
end

--- Roblox calls this whenever the size or an option changes.
function BridgeGenerator.OnGenerate(params: Params, target: Instance)
	const a = params.Attributes
	const kit = (script.Parent :: Instance):FindFirstChild("BridgeKit")
	if not kit then
		error("no BridgeKit beside BridgeGenerator: run BridgePieces.build first", 0)
	end
	const build = Assembler.new(params, target, kit)
	const put = build.put
	const size = params.Size:Max(V3(8, 5, 5))
	const L, H, W = size.X, size.Y, size.Z
	const wood, woodDark, woodPale = a.Wood, a.Wood:Lerp(BLACK, 0.16), a.Wood:Lerp(GOLD, 0.6):Lerp(WHITE, 0.12)
	const rail, railDark = a.Rail, a.Rail:Lerp(BLACK, 0.1)
	const rng = Random.new(a.Seed)

	-- the plan: every number follows from the size
	const k = math.clamp(math.min(H, W) / 7, 0.75, 1.3) -- how thick the timber is
	const xP, zP = L / 2 - math.clamp(L * 0.1 + 1, 1.8, 4.5), W / 2 - 0.94 * k -- middle of the end posts
	const xD, low = xP + 0.45, 0.24 * math.max(k, 1) -- where the deck touches the ground
	const rise = math.min(H * 0.36, xD * 0.38) -- never steeper than 42 degrees at its foot
	const deck = arcOver(xD, low, rise)
	const beam: Arc = { radius = deck.radius - 0.34 * k, centre = deck.centre, turn = math.asin((xP - 0.45 * k) / deck.radius) } -- it ends inside the big posts
	const top = arcOver(xP, H * 0.6, rise * 0.6)
	const yFoot, yHead = over(deck, xP), H * 0.6
	const middle = arcOver(xP, yFoot + (yHead - yFoot) * 0.5, rise * 0.8)
	const nb, bay = Assembler.fit(2 * xP, 3.7, 2)

	-- a rail or a beam: bent pieces in a row. Stretched along its length only, an arc of radius r
	-- becomes one of radius r * stretch², so the right stretch gives exactly the arc we need
	const function run(piece: string, arc: Arc, z: number, color: Color3, flip: boolean?)
		const want = BEND_LENGTH * math.sqrt(arc.radius * k / BEND_RADIUS)
		const n, each = Assembler.fit(2 * arc.radius * arc.turn, want)
		const chord = 2 * arc.radius * math.sin(each / 2 / arc.radius)
		for i = 1, n do
			const from = along(arc, (i - 1) / n)
			const to = along(arc, i / n)
			const _, lean = along(arc, (i - 0.5) / n)
			const turn = turned(0, 0, lean) * turned(0, if (i % 2 == 0) == (flip == true) then 0 else math.pi, 0)
			put(piece, CF((from + to) / 2 + V3(0, 0, z)) * turn, V3(chord / CHORD, k, k), color)
		end
	end

	-- deck: planks between the two beams, a joist under every railing post
	const np, pw = Assembler.fit(2 * deck.radius * deck.turn, 1.35, 3)
	const inner = zP - 0.35 * k -- the beams' inner faces
	local last = 0
	for i = 1, np do
		local kind = rng:NextInteger(1, 3)
		if kind == last then
			kind = kind % 3 + 1
		end
		last = kind
		const at, lean = along(deck, (i - 0.5) / np)
		const tone = a.Wood:Lerp(if rng:NextNumber() < 0.3 then BLACK else WHITE, rng:NextNumber(0.03, 0.2)):Lerp(GOLD, rng:NextNumber(0, 0.45))
		const lying = CF(at + V3(0, rng:NextNumber(-0.03, 0.02), 0)) * turned(0, 0, lean) * turned(0, rng:NextNumber(-0.012, 0.012) + rng:NextInteger(0, 1) * math.pi, 0)
		put(if kind == 1 then "PlankA" elseif kind == 2 then "PlankB" else "PlankC", lying, V3(pw / 1.35, 1, (2 * inner + 0.3) / 4.8), tone)
		if i > 1 and i < np then -- the big posts stand on the first and the last one
			for side = -1, 1, 2 do
				put("Peg", lying * CF(rng:NextNumber(-0.08, 0.08), 0, side * (inner - 0.3)), nil, woodDark)
			end
		end
	end
	for side = -1, 1, 2 do
		run("Beam", beam, side * zP, wood, side < 0)
		run("RailTop", top, side * zP, rail)
		run("RailLow", middle, side * zP, railDark)
	end

	-- railing: small posts between the bays, turned balusters inside them. They fan out a little with the arch
	const function stand(x: number, sink: number): (CFrame, number) -- its foot, and how far it is up to the top rail
		const lean = 0.35 * math.asin(x / deck.radius)
		const foot = V3(x, over(deck, x) + 0.15 * k - sink, 0)
		local high = over(top, x) - foot.Y
		for _ = 1, 4 do
			high = (over(top, x + high * math.sin(lean)) - foot.Y) / math.cos(lean)
		end
		return CF(foot) * turned(0, 0, -lean), high
	end
	for side = -1, 1, 2 do
		const at = CF(0, 0, side * zP) * turned(0, if side > 0 then math.pi else 0, 0)
		for i = 1, nb do
			const x = -xP + bay * i
			if i < nb then
				const foot, high = stand(x, 0.4)
				const tall = high + 0.42 * k
				put("MidPost", at * foot, V3(k, tall / 3.6, k), wood)
				put("PostCap", at * foot * CF(0, tall - 0.04, 0), Vector3.one * (0.5 * k), rail)
			end
			const n = math.max(1, math.round(bay / 1.35) - 1)
			-- the end posts are thick: the balusters beside them move over
			const from, to = x - bay + (if i == 1 then 0.6 * k else 0.1), x - (if i == nb then 0.6 * k else 0.1)
			for j = 1, n do
				const foot, high = stand(from + (to - from) * j / (n + 1), 0.06)
				put("Baluster", at * foot, V3(k, high / 2.6, k), woodPale)
			end
		end
	end
	for i = 1, nb - 1 do
		const x = -xP + bay * i
		const at, lean = V3(x, over(deck, x) - 0.5, 0), -math.asin(x / deck.radius)
		put("Joist", CF(at) * turned(0, 0, lean) * turned(0, math.pi / 2, 0), V3(2 * zP, 1, 1), woodDark)
	end

	-- the four big posts, and what hangs on them
	const cap = 0.8 * k
	for sx = -1, 1, 2 do
		const out = turned(0, if sx < 0 then math.pi else 0, 0)
		for sz = -1, 1, 2 do
			const at = CF(sx * xP, 0, sz * zP) * out
			put("Post", at, V3(k, (H - cap) / 6.5, k), wood)
			put("PostCap", at * CF(0, H - 0.84 * k, 0), Vector3.one * k, rail)
			put("Rope", at * CF(0, H * 0.77, 0), Vector3.one * k)
			if a.Lamps then
				const hook = at * CF(0.6 * k, H * 0.74, 0)
				put("Lamp", hook, Vector3.one * k)
				put("LampRoof", hook, Vector3.one * k, rail)
				const glow = put("LampGlow", hook, Vector3.one * k)
				glow.Material, glow.CastShadow = Enum.Material.Neon, false
				const light = Instance.new("PointLight")
				light.Color, light.Range, light.Brightness, light.Shadows = RGB(255, 205, 130), 9, 0.3, false
				light.Parent = glow
			end
		end
		put("Ground", CF(sx * (xP - 1.3), 0, 0) * out, V3(1, 1, (W + 1) / 8))
	end

	-- a long bridge stands on logs: one pair for every 12 studs
	const supports: { number } = {}
	const ns, span = Assembler.fit(2 * xD, 12)
	for i = 1, ns - 1 do
		const x = -xD + span * i
		table.insert(supports, x)
		for side = -1, 1, 2 do
			put("Pile", CF(x, 0, side * zP), V3(k, (over(deck, x) - 0.75 * k) / 2, k), woodDark)
		end
	end

	-- stones: rows of flags in front of the deck, boulders and plants at the feet
	const flags = { "StoneA", "StoneB", "StoneC" }
	const function grey(): Color3
		return STONE:Lerp(if rng:NextNumber() < 0.5 then RGB(148, 140, 136) else RGB(204, 188, 162), rng:NextNumber(0, 0.8))
	end
	const front = L / 2 - xD
	const rows, deep = Assembler.fit(front, 1.05)
	for sx = -1, 1, 2 do
		for i = 1, rows do
			const width = 2 * zP - (if i % 2 == 0 then 1.4 else 0.2)
			const n, each = Assembler.fit(width, 1.8)
			for j = 1, n do
				const x, z = xD + deep * (i - 0.5), -width / 2 + each * (j - 0.5) + rng:NextNumber(-0.06, 0.06)
				const turn = turned(0, math.pi / 2 + rng:NextInteger(0, 1) * math.pi + rng:NextNumber(-0.09, 0.09), 0)
				put(flags[rng:NextInteger(1, 3)], CF(sx * x, 0, z) * turn, V3(each / 1.8, rng:NextNumber(0.8, 1.1), deep), grey())
			end
		end
	end
	-- stones that lie against a post, on its side `way`. `out` = +1 or -1: where the plants stand clear of the beam
	const function heap(x: number, z: number, way: number, out: number, count: number)
		for i = 1, count do
			const big = i == 1
			const s = rng:NextNumber(0.85, 1.1) * k
			const at = CF(x + way * (0.5 * (i - 1) + 0.1) * k, 0, z + out * rng:NextNumber(-0.2, 0.15)) * turned(0, rng:NextNumber(0, 6.2), 0)
			put(if big then "BoulderA" else "BoulderB", at, V3(s, s, s), grey())
		end
		if a.Plants then
			put("Tuft", CF(x + way * 0.75 * k, 0, z + out * 0.35 * k) * turned(0, rng:NextNumber(0, 6.2), 0), Vector3.one * (k * rng:NextNumber(0.9, 1.15)))
			if rng:NextNumber() < 0.6 then
				put("Flower", CF(x + way * 1.15 * k, 0, z + out * 0.35 * k) * turned(0, rng:NextNumber(0, 6.2), 0), Vector3.one * (k * rng:NextNumber(0.95, 1.2)))
			end
		end
	end
	for sx = -1, 1, 2 do
		for sz = -1, 1, 2 do
			heap(sx * (xP - 1.05 * k), sz * (zP + 0.2), -sx, sz, 1 + math.min(2, L // 14))
			put("BoulderB", CF(sx * (xP + 0.95 * k), 0, sz * (zP + 0.35 * k)) * turned(0, rng:NextNumber(0, 6.2), 0), Vector3.one * (k * rng:NextNumber(0.85, 1.2)), grey())
		end
	end
	for _, x in supports do
		for side = -1, 1, 2 do
			heap(x + 0.75 * k, side * (zP + 0.1), 1, side, 2)
			heap(x - 0.75 * k, side * (zP + 0.1), -1, side, 1)
		end
	end

	-- what players walk on and bump into
	const steps = Assembler.fit(2 * deck.radius * deck.turn, 1.6, 4)
	for i = 1, steps do
		const from, to = along(deck, (i - 1) / steps), (along(deck, i / steps))
		const _, lean = along(deck, (i - 0.5) / steps)
		build.solid(CF((from + to) / 2) * turned(0, 0, lean) * CF(0, -0.25, 0), V3((to - from).Magnitude, 0.5, 2 * zP + 0.7 * k))
	end
	for side = -1, 1, 2 do
		for i = 1, nb do
			const x0, x1 = -xP + bay * (i - 1), -xP + bay * i
			const y0, y1 = over(top, x0), over(top, x1)
			const high = (y0 + y1 - over(deck, x0) - over(deck, x1)) / 2
			const way = V3(x1 - x0, y1 - y0, 0)
			build.solid(CF((x0 + x1) / 2, (y0 + y1) / 2, side * zP) * turned(0, 0, math.atan2(way.Y, way.X)) * CF(0, 0.2 - high / 2, 0), V3(way.Magnitude, high, 0.5 * k))
		end
		for sx = -1, 1, 2 do
			build.solid(CF(sx * xP, H / 2, side * zP), V3(1.35 * k, H, 1.35 * k))
		end
	end
	build.finish()
end

return BridgeGenerator
