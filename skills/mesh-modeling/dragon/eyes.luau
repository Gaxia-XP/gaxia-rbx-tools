-- Dragon part 4 of 5: DragonEyes (Neon; look ops after the run: none).
-- Code = creature-kit.luau + this file + "return out"; see creatures.md section 9.
-- DragonEyes (Neon): glowing eyes on the cranium surface with slit pupils.
-- The head pose: the same line in body.luau, eyes.luau and fire.luau.
local headXf = pose(V3(0, 15.3, -10.3), V3(0.8, 15.45, -10.35), CFrame.fromOrientation(math.rad(-10), math.rad(-20), 0), 1.15)
local GLOW, PUPIL = col("ffcc33"), col("1a0800")
local HEADC, HALF = V3(0, 15.95, -11.3), V3(1.15, 1.0, 1.25) -- the cranium ellipsoid in body.lua
for _, sx in { 1, -1 } do
	local d = V3(0.62 * sx, 0.32, -0.72).Unit
	local k = 1 / math.sqrt((d.X / HALF.X) ^ 2 + (d.Y / HALF.Y) ^ 2 + (d.Z / HALF.Z) ^ 2)
	local center = HEADC + d * k -- on the surface: half the eye sinks in
	local cf = CFrame.lookAt(center, center + d)
	blob(cf, V3(0.56, 0.44, 0.56), 6, function()
		return GLOW
	end)
	blob(cf * CFrame.new(0, 0, -0.24), V3(0.09, 0.34, 0.12), 3, function()
		return PUPIL
	end)
end
transformVerts(1, #P, headXf)
