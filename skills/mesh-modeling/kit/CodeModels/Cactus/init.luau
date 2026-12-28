--!strict
--!optimize 2
-- ============================================================
-- Cactus (ModuleScript): the template. Copy this folder for a new model
-- Location : ServerStorage/CodeModels/Cactus, with its baked shadows in the child Shade
-- Purpose  : A potted cactus, pure geometry: Pot (turned), Plant (one soft skin with ribs), Spines,
--            Flower, Ground (its shadow on the floor). Small enough to read in one go, and it uses
--            a helper of each kind.
-- Units    : studs, z up, +Y = the front (Sculpt turns it into Roblox axes). Origin = the floor
--            under the middle. About 4.8 studs tall.
-- Reference: potted cactus models on cgtrader, for the ribs, the upturned arms and the thick rim of
--            the clay pot; everything here is modelled from scratch.
-- ============================================================
const Sculpt = require(script.Parent.Sculpt)
const melt, limb, stick = Sculpt.melt, Sculpt.limb, Sculpt.stick
type Shape = Sculpt.Shape

const V3 = Vector3.new
const sin, cos, pi = math.sin, math.cos, math.pi

-- 1. Colours first, by name. Another paint needs no new bake.
type Paint = { clay: Color3, rim: Color3, soil: Color3, ridge: Color3, groove: Color3, spine: Color3, petal: Color3, heart: Color3 }
const PAINTS: { [string]: Paint } = {
	Clay = {
		clay = Color3.fromHex("d9713f"), rim = Color3.fromHex("ee8b55"), soil = Color3.fromHex("5a3a2a"),
		ridge = Color3.fromHex("7cc95a"), groove = Color3.fromHex("2f8a4a"), spine = Color3.fromHex("fff3cf"),
		petal = Color3.fromHex("ff6fa5"), heart = Color3.fromHex("ffd451"),
	},
	Night = {
		clay = Color3.fromHex("4a4f8f"), rim = Color3.fromHex("6b72bd"), soil = Color3.fromHex("37304a"),
		ridge = Color3.fromHex("58c7b2"), groove = Color3.fromHex("1f7480"), spine = Color3.fromHex("e8f4ff"),
		petal = Color3.fromHex("ffb14a"), heart = Color3.fromHex("fff0a8"),
	},
}
const function paint(look: string?): Paint
	return PAINTS[look or "Clay"] or error(`Cactus has no look "{look}"`)
end

-- 2. Numbers that more than one part needs.
const POT_TOP = 1.70
type Stem = { x: number, y: number, z0: number, z1: number, r: number, ribs: number, turn: number }
const TRUNK: Stem = { x = 0, y = 0, z0 = 1.50, z1 = 3.75, r = 0.74, ribs = 9, turn = 0.2 }
-- a groove needs about 2.5 cells of the skin to show, so the thin arms get fewer ribs
const LEFT: Stem = { x = -1.32, y = 0.10, z0 = 2.55, z1 = 3.30, r = 0.36, ribs = 6, turn = 0.5 }
const RIGHT: Stem = { x = 1.24, y = -0.06, z0 = 2.95, z1 = 3.95, r = 0.33, ribs = 6, turn = 0.1 }

-- 3. A soft body is a function: negative inside, 0 on the skin.
-- How far round the ribs a point is: 1 on a ridge, -1 in a groove.
const function rib(s: Stem, x: number, y: number): number
	return cos(s.ribs * (math.atan2(y - s.y, x - s.x) + s.turn))
end
const function stem(s: Stem, x: number, y: number, z: number): number
	const top = Sculpt.smooth(s.z1 + s.r, s.z1 - 0.2, z) -- the ribs run out at the tip
	return limb(x, y, z, s.x, s.y, s.z0, s.r, s.x, s.y, s.z1, s.r * 0.86) - 0.065 * s.r / 0.74 * rib(s, x, y) * top
end
const function skin(x: number, y: number, z: number): number
	local d = stem(TRUNK, x, y, z)
	for _, arm in { LEFT, RIGHT } do
		const elbow = limb(x, y, z, 0, 0, arm.z0 - 0.15, 0.30, arm.x, arm.y, arm.z0, arm.r)
		d = melt(d, melt(elbow, stem(arm, x, y, z), 0.16), 0.22)
	end
	return d
end

const function plant(c: Paint): Shape
	const s = Sculpt.newShape()
	Sculpt.blob(s, skin, V3(-2.0, -1.1, 1.2), V3(2.0, 1.1, 4.7), 0.135, function(p: Vector3): Color3
		const near = if p.X < -0.95 then LEFT elseif p.X > 0.90 then RIGHT else TRUNK
		return c.groove:Lerp(c.ridge, Sculpt.smooth(-0.9, 0.8, rib(near, p.X, p.Y)))
	end)
	return s
end

-- 4. Hard parts: a turned profile, one colour per band.
const function pot(c: Paint): Shape
	const s = Sculpt.newShape()
	Sculpt.lathe(s, Vector3.zero, Vector3.zAxis, {
		V3(0, 0, 0), V3(0.72, 0, 0), V3(0.80, 0.06, 0), V3(0.92, 0.62, 0), V3(1.03, 1.18, 0), V3(1.04, 1.24, 0),
		V3(1.20, 1.26, 0), V3(1.26, 1.33, 0), V3(1.29, 1.62, 0), V3(1.24, POT_TOP, 0), V3(1.12, POT_TOP, 0), V3(1.07, 1.63, 0), V3(1.05, 1.48, 0),
		V3(0.70, 1.55, 0), V3(0, 1.58, 0),
	}, 32, { c.clay, c.clay, c.clay, c.clay, c.clay, c.clay, c.rim, c.rim, c.rim, c.rim, c.rim, c.clay, c.soil, c.soil })
	return s
end

-- 5. Small things sit on the skin: `stick` finds the surface and which way is out.
const function spines(c: Paint): Shape
	const s = Sculpt.newShape()
	for _, at in { TRUNK, LEFT, RIGHT } do
		const rows = if at == TRUNK then 6 else 3
		for k = 0, at.ribs - 1 do
			for row = 1, rows do
				const a = 2 * pi * k / at.ribs - at.turn
				const z = at.z0 + 0.25 + (at.z1 - at.z0 - 0.1) * (row - 0.5 + 0.5 * (k % 2)) / rows
				const p, out = stick(skin, V3(at.x + cos(a) * at.r, at.y + sin(a) * at.r, z), 4)
				if p.Z > POT_TOP + 0.1 and (p - V3(at.x, at.y, z)).Magnitude < at.r * 1.35 then
					Sculpt.lathe(s, p, out, { V3(0.035, -0.03, 0), V3(0, 0.15, 0) }, 4, c.spine)
				end
			end
		end
	end
	return s
end

const function flower(c: Paint): Shape
	const s = Sculpt.newShape()
	const p = stick(skin, V3(0.10, 0.12, 4.5), 4)
	const at = p - Vector3.zAxis * 0.04
	for ring = 0, 1 do
		for k = 0, 6 do
			const a = 2 * pi * (k + ring * 0.5) / 7
			const out, side = V3(cos(a), sin(a), 0), V3(-sin(a), cos(a), 0)
			const reach, rise = 0.52 - ring * 0.14, 0.16 + ring * 0.16
			Sculpt.sweep(s, { at, at + out * reach * 0.6 + Vector3.zAxis * rise, at + out * reach + Vector3.zAxis * (rise + 0.10) },
				{ V3(0.10, 0.06, 0), V3(0.30, 0.07, 0), V3(0.17, 0.05, 0) }, side, { n = 6, k = 2, cap = 0.03, color = c.petal })
		end
	end
	Sculpt.ball(s, at + Vector3.zAxis * 0.17, V3(0.15, 0.15, 0.12), c.heart, 10, 6)
	return s
end

-- 6. The module: a maker per part, the looks, and which parts shade each other.
const model: Sculpt.Model = {
	shapes = {
		Pot = function(look: string?): Shape return pot(paint(look)) end,
		Plant = function(look: string?): Shape return plant(paint(look)) end,
		Spines = function(look: string?): Shape return spines(paint(look)) end,
		Flower = function(look: string?): Shape return flower(paint(look)) end,
		Ground = function(): Shape return Sculpt.ground(-2.9, -2.8, 2.9, 2.8, 0.28) end,
	},
	looks = { "Clay", "Night" },
	-- Spines are left out: so small that a shadow only makes them dirty.
	bake = {
		{ parts = { "Pot", "Plant", "Flower" }, reach = 1.1, strength = 0.75, floor = true },
	},
}
return table.freeze(model)
