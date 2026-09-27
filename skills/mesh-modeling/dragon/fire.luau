-- Dragon part 5 of 5: DragonFire (Neon; look ops after the run: noise {amount: 0.12, scale: 1.1, octaves: 2, seed: 4}; then a PointLight child (#ff9a3a, Brightness 4, Range 18)).
-- Code = creature-kit.luau + this file + "return out"; see creatures.md section 9.
-- DragonFire (Neon): breath from inside the mouth. A slim core plus swirling
-- flame tongues that start along the jet, spiral outward and end in points.
-- Built in the head's rest frame (jet along -Z, tilted down), posed with headXf.
-- The head pose: the same line in body.luau, eyes.luau and fire.luau.
local headXf = pose(V3(0, 15.3, -10.3), V3(0.8, 15.45, -10.35), CFrame.fromOrientation(math.rad(-10), math.rad(-20), 0), 1.15)
local HOT, YELLOW, ORANGE, RED = col("fff2b0"), col("ffd23a"), col("ff7a1a"), col("d8321a")
local function fireAt(u: number): Color3
	if u < 0.25 then
		return mix(HOT, YELLOW, u / 0.25)
	elseif u < 0.65 then
		return mix(YELLOW, ORANGE, (u - 0.25) / 0.4)
	end
	return mix(ORANGE, RED, (u - 0.65) / 0.35)
end
local M = V3(0, 14.6, -13.0) -- inside the mouth
local D = V3(0, -0.3, -1).Unit -- jet direction
local SX = V3(1, 0, 0)
local SY = D:Cross(SX).Unit
local LEN = 12
-- core
tube({
	{ p = M, w = 0.2 },
	{ p = M + D * 2, w = 0.45 },
	{ p = M + D * 5, w = 0.8 },
	{ p = M + D * 8.5, w = 1.0 },
	{ p = M + D * 11, w = 0.75 },
	{ p = M + D * LEN, w = 0.15 },
}, { sides = 14, step = 0.3, startCap = "flat", endCap = "point", tipColor = ORANGE, color = function(smp)
	return fireAt(smp.u * 0.8)
end })
-- tongues
local rng = kit.rng(11)
local N = 14
for i = 1, N do
	local a0 = i / N * 2 * math.pi + rng() * 0.35
	local d0 = 0.8 + 7.5 * rng()
	local len = 2.8 + 3.2 * rng()
	local w0 = 0.3 + 0.05 * d0
	local K = {}
	for k = 0, 4 do
		local t = k / 4
		local d = d0 + len * t
		local ang = a0 + 1.1 * t
		local rr = (0.25 + 0.11 * d) * (0.55 + 0.75 * t)
		table.insert(K, { p = M + D * d + (SX * math.cos(ang) + SY * math.sin(ang)) * rr, w = math.max(w0 * (1 - t) ^ 0.85, 0.02) })
	end
	local u0 = d0 / (LEN + 4)
	tube(K, { sides = 8, step = 0.25, endCap = "point", tipColor = RED, color = function(smp)
		return fireAt(math.clamp(u0 + smp.u * 0.55, 0, 1))
	end })
end
transformVerts(1, #P, headXf)
