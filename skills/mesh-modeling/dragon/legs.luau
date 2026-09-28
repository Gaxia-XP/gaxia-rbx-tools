-- Dragon part 2 of 5: DragonLegs (SmoothPlastic; look ops after the run: cavity {strength: 0.45}, color_noise {amount: 0.03, scale: 0.8}).
-- This file is the whole `code` of the run op; see creatures.md section 9.
-- DragonLegs: shoulder and haunch muscles, bones as tapered tubes, paws, toes
-- and curved claws. Built on the right (+X), mirrored to the left.
local V3, hex, smooth = Vector3.new, Color3.fromHex, kit.smoothstep
local m = kit.new(55)
local RED, DARK, LIGHT = hex("b3261e"), hex("6a1010"), hex("c8402a")
local IVORY, CLAWBASE = hex("f3ead4"), hex("9c8a66")

local function limb(_, _, s)
	if s > 0 then
		return RED:Lerp(DARK, smooth(0.2, 1, s))
	end
	return RED:Lerp(LIGHT, smooth(-0.2, -1, s))
end
local function skin(_, n)
	return RED:Lerp(DARK, smooth(0.2, 0.9, n.Y))
end
local function bone(knots) -- up = -Z: every limb's darker (sin > 0) side is its front
	kit.tube(m, knots, { sides = 14, step = 0.25, up = V3(0, 0, -1), color = limb })
end

-- paw at (fx, fz): pad, three toes spread over angles, curved claws
local function paw(fx: number, fz: number, size: Vector3)
	kit.blob(m, V3(fx, size.Y / 2, fz), size, 6, skin)
	for _, deg in { -30, 0, 30 } do
		local a = math.rad(deg)
		local s, c = math.sin(a), math.cos(a)
		kit.tube(m, {
			{ p = V3(fx + 0.35 * s, 0.46, fz - 0.35 * c), w = 0.3 },
			{ p = V3(fx + 0.78 * s, 0.4, fz - 0.95 * c), w = 0.26 },
			{ p = V3(fx + 1.02 * s, 0.33, fz - 1.3 * c), w = 0.22 },
		}, { sides = 8, step = 0.2, endCap = "flat", color = limb })
		kit.tube(m, {
			{ p = V3(fx + 0.98 * s, 0.36, fz - 1.25 * c), w = 0.2 },
			{ p = V3(fx + 1.3 * s, 0.3, fz - 1.62 * c), w = 0.13 },
			{ p = V3(fx + 1.5 * s, 0.1, fz - 1.8 * c), w = 0.03 },
		}, { sides = 8, step = 0.12, endCap = "point", tipColor = IVORY, color = function(smp)
			return CLAWBASE:Lerp(IVORY, smp.u)
		end })
	end
end

-- foreleg: one continuous tube shoulder -> elbow -> wrist -> into the paw (no joint balls)
kit.blob(m, V3(2.2, 7.1, -3.3), V3(2.0, 3.0, 2.6), 8, skin)
bone({
	{ p = V3(2.5, 6.6, -3.1), w = 1.02 },
	{ p = V3(2.95, 5.0, -2.7), w = 0.9 },
	{ p = V3(3.3, 3.6, -2.4), w = 0.76 },
	{ p = V3(3.3, 2.3, -3.05), w = 0.62 },
	{ p = V3(3.25, 1.1, -3.7), w = 0.54 },
	{ p = V3(3.25, 0.6, -4.0), w = 0.5 },
})
paw(3.25, -4.05, V3(1.5, 0.82, 1.75))
-- hind leg: haunch, then hip -> knee -> hock -> foot as one tube
kit.blob(m, CFrame.new(2.15, 6.35, 3.5) * CFrame.fromOrientation(math.rad(20), 0, 0), V3(2.3, 3.5, 3.8), 8, skin)
bone({
	{ p = V3(2.55, 6.1, 3.6), w = 1.22 },
	{ p = V3(3.0, 4.85, 2.9), w = 1.05 },
	{ p = V3(3.25, 3.7, 2.4), w = 0.84 },
	{ p = V3(3.2, 2.8, 3.45), w = 0.64 },
	{ p = V3(3.15, 2.0, 4.4), w = 0.54 },
	{ p = V3(3.1, 1.2, 4.2), w = 0.48 },
	{ p = V3(3.05, 0.62, 3.85), w = 0.48 },
})
paw(3.05, 3.55, V3(1.6, 0.84, 1.85))
kit.mirrorFaces(m, 1)
return m
