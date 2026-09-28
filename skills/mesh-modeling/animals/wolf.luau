-- A four-legged mammal: a gray wolf (one part, SmoothPlastic; look ops after the
-- run: cavity {strength: 0.45}, color_noise {amount: 0.03, scale: 0.8}).
-- This file is the whole `code` of the run op; see creatures.md section 6.9.
-- 11 studs from the nose tip to the tail tip, 6.5 tall at the ear tips,
-- shoulders 4.5 above the ground. Front is -Z.
local V3, hex, smooth = Vector3.new, Color3.fromHex, kit.smoothstep
local m = kit.new(55)
local BACK, SIDE, CREAM = hex("5d6168"), hex("8a9098"), hex("e6dcc8")
local BLACK, AMBER = hex("1c1c1e"), hex("f0a020")

-- fur by the section angle: darker back, gray sides, cream underneath
local function fur(_, _, s)
	return SIDE:Lerp(BACK, smooth(0.35, 0.9, s)):Lerp(CREAM, smooth(-0.3, -0.7, s))
end
-- the same by a blob's normal
local function furN(_, n)
	return fur(nil, nil, n.Y)
end

-- 1. spine: head -> neck -> chest -> waist -> hips -> a bushy tail hanging low, one sweep
kit.tube(m, {
	{ p = V3(0, 5.05, -3.4), w = 0.45, h = 0.45 }, -- inside the skull
	{ p = V3(0, 4.55, -2.9), w = 0.6, h = 0.68 },
	{ p = V3(0, 3.7, -1.95), w = 0.88, h = 0.92 }, -- chest: the deepest point
	{ p = V3(0, 3.78, -0.3), w = 0.74, h = 0.72 }, -- waist: slimmer, the belly tucked up
	{ p = V3(0, 3.8, 1.35), w = 0.8, h = 0.78 }, -- hips
	{ p = V3(0, 3.6, 2.35), w = 0.48, h = 0.5 },
	{ p = V3(0, 3.2, 3.05), w = 0.3, h = 0.32 }, -- tail root
	{ p = V3(0, 2.55, 3.95), w = 0.5, h = 0.5 }, -- the bushy middle
	{ p = V3(0, 1.95, 4.95), w = 0.44, h = 0.44 },
	{ p = V3(0, 1.62, 5.65), w = 0.12, h = 0.12 },
}, {
	sides = 18, step = 0.25, lockUp = true, startCap = "flat", endCap = "point", tipColor = BACK,
	color = function(smp, c, s)
		local col = fur(smp, c, s)
		if smp.p.Z > 3.1 then -- the tail: no cream underside, a dark tip
			col = SIDE:Lerp(BACK, smooth(0.2, 0.9, s)):Lerp(BACK, smooth(5.0, 5.6, smp.p.Z))
		end
		return col
	end,
})

-- 2. a thick ruff: one blob around the neck, following its slope
kit.blob(m, CFrame.new(0, 4.3, -2.6) * CFrame.fromOrientation(math.rad(-35), 0, 0), V3(1.95, 1.9, 1.35), 10, furN)

-- 3. head: skull, then a snout tube that starts inside it, a black nose at its tip
local HEADC, HALF = V3(0, 5.2, -3.55), V3(0.78, 0.66, 0.78)
kit.blob(m, HEADC, HALF * 2, 10, furN)
kit.tube(m, {
	{ p = V3(0, 5.0, -3.85), w = 0.5, h = 0.44 },
	{ p = V3(0, 4.86, -4.5), w = 0.38, h = 0.32 },
	{ p = V3(0, 4.76, -5.05), w = 0.25, h = 0.22 },
}, {
	sides = 14, step = 0.12, endCap = "flat",
	color = function(_, _, s) -- the muzzle: gray on top, cream on the sides and below
		return CREAM:Lerp(BACK, smooth(0.55, 0.95, s))
	end,
})
kit.blob(m, V3(0, 4.84, -5.1), V3(0.36, 0.26, 0.26), 6, BLACK)

local first = #m.F + 1 -- right side (+X) from here, mirrored at the end
-- 4. ears: flat tubes (w across, h thin front to back) from inside the skull to a point
kit.tube(m, {
	{ p = V3(0.4, 5.55, -3.38), w = 0.26, h = 0.12 },
	{ p = V3(0.52, 6.08, -3.3), w = 0.18, h = 0.09 },
	{ p = V3(0.6, 6.42, -3.26), w = 0.05, h = 0.04 },
}, {
	sides = 10, step = 0.1, up = V3(0, 0, -1), endCap = "point",
	color = function(_, _, s) -- n points to the front: a pale inside, a dark back
		return BACK:Lerp(CREAM, smooth(0.2, 0.8, s))
	end,
})
-- 5. eyes on the skull's surface (6.6), large enough to read: a quarter of the head's width
local d = V3(0.5, 0.3, -0.81).Unit
local k = 1 / math.sqrt((d.X / HALF.X) ^ 2 + (d.Y / HALF.Y) ^ 2 + (d.Z / HALF.Z) ^ 2)
local eye = CFrame.lookAt(HEADC + d * k, HEADC + d * (k + 1))
kit.blob(m, eye, V3(0.36, 0.28, 0.3), 6, AMBER)
kit.blob(m, eye * CFrame.new(0, 0, -0.12), V3(0.13, 0.15, 0.1), 4, BLACK)

-- 6. legs: slim, one tube each from inside the body to inside the paw. An
-- upright tube has no top of its own: up = -Z puts sin = +1 on every leg's front
local function legFur(_, _, s) -- a darker front, cream behind
	return SIDE:Lerp(BACK, smooth(0.3, 0.9, s)):Lerp(CREAM, smooth(-0.35, -0.8, s))
end
local function leg(knots, paw: Vector3)
	kit.tube(m, knots, { sides = 12, step = 0.2, up = V3(0, 0, -1), color = legFur })
	kit.blob(m, V3(paw.X, 0.17, paw.Z), V3(0.46, 0.34, 0.6), 6, function(_, n)
		return if n.Y < -0.55 then BLACK else SIDE:Lerp(CREAM, 0.35) -- black pads underneath
	end)
end
-- foreleg: straight under the chest, the wrist a little back, the paw forward
leg({
	{ p = V3(0.48, 3.45, -1.85), w = 0.4 },
	{ p = V3(0.6, 2.45, -1.75), w = 0.3 },
	{ p = V3(0.63, 1.35, -1.9), w = 0.22 },
	{ p = V3(0.64, 0.55, -1.98), w = 0.19 },
	{ p = V3(0.64, 0.25, -2.12), w = 0.18 },
}, V3(0.64, 0, -2.2))
-- hind leg: a thigh muscle, the knee forward, the hock back, the paw under it
kit.blob(m, CFrame.new(0.5, 3.25, 1.45) * CFrame.fromOrientation(math.rad(-15), 0, 0), V3(0.78, 1.55, 1.25), 8, furN)
leg({
	{ p = V3(0.52, 3.4, 1.5), w = 0.44 },
	{ p = V3(0.62, 2.45, 1.1), w = 0.34 },
	{ p = V3(0.65, 1.45, 1.72), w = 0.22 },
	{ p = V3(0.65, 0.6, 1.58), w = 0.19 },
	{ p = V3(0.65, 0.25, 1.45), w = 0.18 },
}, V3(0.65, 0, 1.38))
kit.mirrorFaces(m, first)
return m
