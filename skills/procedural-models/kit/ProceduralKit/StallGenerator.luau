--!strict
-- ============================================================
-- StallGenerator (ModuleScript, the Generator of a ProceduralModel)
-- Location : ReplicatedStorage/ProceduralKit/StallGenerator
-- Purpose  : A market stall in any size from 5 x 7 x 5 studs up. A wider stall gets MORE stripes,
--            bays, posts, goods and bulbs, not stretched ones. Copy this file to start your own.
-- Needs    : the folder "StallKit" beside it (StallPieces.build).
-- Options  : the attributes below, set on the ProceduralModel. Goods: Drinks, Fruit, Buns, Mix, None.
-- Cost     : 10 studs wide: about 130 pieces, 28,000 triangles, 0.1 s.
-- Axes     : y up, front = -Z, the floor at y = 0.
-- ============================================================
const Assembler = require(script.Parent.Assembler)

const V3, RGB, CF = Vector3.new, Color3.fromRGB, CFrame.new
const CREAM, DARK, BLACK, WHITE = RGB(255, 246, 228), RGB(62, 48, 44), Color3.new(), Color3.new(1, 1, 1)
const JUICES = { RGB(255, 150, 40), RGB(235, 70, 88), RGB(120, 200, 84), RGB(226, 112, 52), RGB(170, 96, 206), RGB(255, 208, 70) }
const FRUITS = { RGB(255, 146, 38), RGB(226, 58, 58), RGB(150, 200, 70), RGB(255, 204, 72) }
const GOODS = { "Drinks", "Fruit", "Buns" }

const StallGenerator = {}

--- The options and their defaults. Changing one on the model builds it again.
StallGenerator.Attributes = {
	Cloth = RGB(64, 190, 170),
	Wood = RGB(178, 128, 88),
	Paint = RGB(250, 236, 212),
	StripeWidth = 0.8,
	Goods = "Drinks",
	Bulbs = true,
	Sign = "JUICE",
	Seed = 1,
}

type Params = { Size: Vector3, Attributes: typeof(StallGenerator.Attributes), Pause: (any) -> () }

--- Roblox calls this whenever the size or an option changes.
function StallGenerator.OnGenerate(params: Params, target: Instance)
	const a = params.Attributes
	const kit = (script.Parent :: Instance):FindFirstChild("StallKit")
	if not kit then
		error("no StallKit beside StallGenerator: run StallPieces.build first", 0)
	end
	const build = Assembler.new(params, target, kit)
	const put, beam = build.put, build.beam
	const size = params.Size:Max(V3(4, 7, 4))
	const W, H, D = size.X, size.Y, size.Z
	const wood, woodDark, woodLight = a.Wood, a.Wood:Lerp(BLACK, 0.25), a.Wood:Lerp(WHITE, 0.18)
	const rng = Random.new(a.Seed)

	-- the plan: every number follows from the size
	const signH = if a.Sign ~= "" then math.clamp(H * 0.15, 1.2, 2) else 0
	const zBack = H - signH - 0.2
	const fall = math.clamp(D * 0.27, 0.9, 2.6)
	const zFront = zBack - fall
	const cH, cd = math.clamp(H * 0.31, 2.4, 3.6), math.clamp(D * 0.44, 1.8, 3.4)
	const yF = D / 2 - math.clamp(D * 0.17, 0.6, 1.3)
	const yC, cw = yF - cd / 2, W - 1.1
	const y0, y1, yPf, yPb = 0.1 - D / 2, D / 2 - 0.2, yF - 0.42, 0.5 - D / 2
	const deep = y1 - y0
	const function roof(y: number): number
		return zFront + fall * (1 - math.clamp((y - y0) / deep, 0, 1)) ^ 1.7
	end
	const gaps = math.max(1, math.ceil((W - 1.3) / 10))
	const posts: { number } = {}
	for i = 0, gaps do
		posts[i + 1] = (W / 2 - 0.65) * (2 * i / gaps - 1)
	end

	-- awning
	const ns, sw = Assembler.fit(W, math.clamp(a.StripeWidth, 0.4, 3), 3, true)
	const slope = V3(sw, fall / 1.9, deep / 6.7)
	const trim = a.Cloth:Lerp(BLACK, 0.16)
	for i = 0, ns - 1 do
		const x, color = -W / 2 + sw * (i + 0.5), if i % 2 == 0 then a.Cloth else CREAM
		put("RoofStripe", CF(x, zBack, -y0), slope, color)
		put("Scallop", CF(x, zFront, -y1), V3(sw, 1, 1), color)
		put("Hem", CF(x, zFront, -y1), V3(sw, 1, 1), trim)
	end
	beam("Bar", V3(-W / 2, zBack, -y0), V3(W / 2, zBack, -y0), 0.32, woodDark)

	-- timber
	const zPf = roof(yPf) - 0.2
	for _, x in posts do
		put("Post", CF(x, 0, -yPb), V3(1, (roof(yPb) - 0.2) / 8, 1), wood)
		put("Post", CF(x, cH - 0.05, -yPf), V3(0.92, (zPf - cH + 0.05) / 8, 0.92), wood)
		put("Rafter", CF(x, zBack, -y0), V3(1, fall / 1.9, deep / 6.7), woodDark)
		put("BracketFront", CF(x, zPf - 1.35, -yPf - 0.1), V3(1, (zFront - 0.3 - zPf + 1.35), (y1 - 0.28 - yPf) / 1.3), woodLight)
		for side = -1, 1, 2 do
			if math.abs(x + side * 1.3) < W / 2 then
				put("BracketSide", CF(x, zPf - 1.3, -yPf) * CFrame.Angles(0, if side < 0 then math.pi else 0, 0), nil, woodLight)
			end
		end
	end
	beam("Bar", V3(0.3 - W / 2, zPf, -yPf), V3(W / 2 - 0.3, zPf, -yPf), 0.26, wood)
	beam("Bar", V3(0.3 - W / 2, roof(yPb) - 0.42, -yPb), V3(W / 2 - 0.3, roof(yPb) - 0.42, -yPb), 0.26, wood)
	beam("Bar", V3(0.12 - W / 2, zFront - 0.2, 0.16 - y1), V3(W / 2 - 0.12, zFront - 0.2, 0.16 - y1), 0.2, wood)

	-- cabinet
	const nb, bw = Assembler.fit(cw, 3.1)
	const zb, zt = 0.36, cH - 0.24
	const hb, zc = zt - zb, (zt + zb) / 2
	const bay = V3(bw / 3.1, hb / 2.4, 1)
	for side = -1, 1, 2 do
		put("BayDoor", CF(side * cw / 2, zc, -yC) * CFrame.Angles(0, -side * math.pi / 2, 0), V3(cd / 3.1, hb / 2.4, 1), a.Paint)
		put("WorktopEnd", CF(side * (cw / 2 - 0.3), cH, -(yC + 0.05)) * CFrame.Angles(0, if side < 0 then math.pi else 0, 0), V3(1, 1, (cd + 0.55) / 3.5), wood)
	end
	put("BayDoor", CF(0, zc, cd - yF) * CFrame.Angles(0, math.pi, 0), V3(cw / 3.1, hb / 2.4, 1), a.Paint)
	put("Worktop", CF(0, cH, -(yC + 0.05)), V3(cw - 0.6, 1, (cd + 0.55) / 3.5), wood)
	put("Bar", CF(0, zb / 2, -yC), V3((cw - 0.35) / 2.1, zb / 0.26, (cd - 0.35) / 0.26), woodDark)
	for i = 1, nb do
		const cx = -cw / 2 + bw * (i - 0.5)
		if (i + a.Seed) % 2 == 0 or nb == 1 then
			put("BayNiche", CF(cx, zc, -yF), bay, a.Paint)
			const w = bw * 0.69
			const n = math.max(2, (w - 0.5) // 0.46)
			for j = 1, n do
				const at = CF(cx + (j - (n + 1) / 2) * 0.46, zc - 0.825 * hb / 2.4, 0.5 - yF)
				put("Bottle", at, nil, JUICES[rng:NextInteger(1, #JUICES)])
				put("Cap", at)
			end
		else
			put("BayDoor", CF(cx, zc, -yF), bay, a.Paint)
			put("Knob", CF(cx - bw * 0.28, zc + 0.1, -yF - 0.04))
		end
	end
	for i = 0, nb do
		const x = math.clamp(-cw / 2 + bw * i, 0.09 - cw / 2, cw / 2 - 0.09)
		beam("Bar", V3(x, zb, -(yF + 0.02)), V3(x, zt, -(yF + 0.02)), 0.2, wood)
	end

	-- goods
	const top, yG = cH, yF - math.min(cd * 0.45, 1.1)
	local k = 0
	for i = 1, #posts - 1 do
		const from, to = posts[i] + 0.35, posts[i + 1] - 0.35
		const n = (to - from) // (if a.Goods == "Drinks" then 1.35 else 1.8)
		for j = 1, n do
			k += 1
			const at = CF(from + (to - from) * (j - 0.5) / n, top, -yG)
			const kind = if a.Goods == "Mix" then GOODS[(k + a.Seed) % 3 + 1] else a.Goods
			if kind == "Drinks" then
				put("JarStand", at)
				put("JarJuice", at, nil, JUICES[(k - 1) % #JUICES + 1])
				const glass = put("JarGlass", at)
				glass.Transparency, glass.Material, glass.CastShadow = 0.7, Enum.Material.Glass, false
			elseif kind == "Fruit" then
				put("Crate", at, nil, a.Wood)
				put("Fruit", at, nil, FRUITS[(k + a.Seed) % #FRUITS + 1])
				put("Leaves", at)
			elseif kind == "Buns" then
				put("Steamer", at)
			end
		end
	end

	-- bulbs
	if a.Bulbs then
		const y, z = y1 - 0.42, zFront - 0.55
		for i = 1, #posts - 1 do
			const from, span = posts[i], posts[i + 1] - posts[i]
			const sag, n = math.clamp(span * 0.09, 0.3, 0.9), math.max(2, math.round(span / 1.05))
			local last = V3(from, z, -y)
			for j = 1, n * 2 do
				const q = j / n - 1
				const p = V3(from + span * j / (n * 2), z - sag * (1 - q * q), -y)
				beam("Bar", last, p, 0.07, DARK)
				last = p
				if j % 2 == 1 then
					put("Socket", CF(p))
					const bulb = put("Bulb", CF(p))
					bulb.Material, bulb.CastShadow = Enum.Material.Neon, false
					if j == n or j == n + 1 then
						const lamp = Instance.new("PointLight")
						lamp.Color, lamp.Range, lamp.Brightness, lamp.Shadows = RGB(255, 205, 130), 14, 0.8, false
						lamp.Parent = bulb
					end
				end
			end
		end
	end
	if a.Sign ~= "" then
		const w, zs, ys = math.min(W * 0.62, 6.6), H - signH / 2 - 0.02, y0 + 0.5
		for side = -1, 1, 2 do
			beam("Bar", V3(side * w * 0.33, roof(ys) - 0.1, 0.2 - ys), V3(side * w * 0.33, zs, 0.2 - ys), 0.2, woodDark)
		end
		put("SignBoard", CF(0, zs, -ys), V3(w / 6.2, signH / 1.6, 1), wood)
		const face = put("SignFace", CF(0, zs, -ys), V3(w / 6.2, signH / 1.6, 1))
		const gui = Instance.new("SurfaceGui")
		gui.Face, gui.SizingMode, gui.PixelsPerStud, gui.LightInfluence = Enum.NormalId.Front, Enum.SurfaceGuiSizingMode.PixelsPerStud, 60, 0.6
		const label = Instance.new("TextLabel")
		label.Size, label.Position, label.BackgroundTransparency, label.TextScaled = UDim2.fromScale(0.92, 0.84), UDim2.fromScale(0.04, 0.08), 1, true
		label.Text, label.TextColor3, label.FontFace = a.Sign, a.Cloth:Lerp(BLACK, 0.35), Font.fromEnum(Enum.Font.FredokaOne)
		label.Parent = gui
		gui.Parent = face
	end
	put("Ground", CF(), V3(W / 10, 1, D / 7))
	build.solid(CF(0, cH / 2, -yC), V3(cw, cH, cd))
	build.finish()
end

return StallGenerator
