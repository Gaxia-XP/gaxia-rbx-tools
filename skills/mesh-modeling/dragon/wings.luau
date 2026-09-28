-- Dragon part 3 of 5: DragonWings (SmoothPlastic; look ops after the run: color_noise {amount: 0.025, scale: 0.8}).
-- This file is the whole `code` of the run op; see creatures.md section 9.
-- DragonWings: arm bones, four fingers, thumb claw, and double-sided membranes
-- stretched between them with scalloped trailing edges.
-- Built on the right (+X), mirrored to the left.
local V3, hex, smooth = Vector3.new, Color3.fromHex, kit.smoothstep
local m = kit.new(55)
local RED, DARK = hex("b3261e"), hex("6a1010")
local IVORY, CLAWBASE = hex("f3ead4"), hex("9c8a66")
local MEM_IN, MEM_OUT = hex("5c1422"), hex("9e3a30")
local MEM_IN_B, MEM_OUT_B = hex("6e1d28"), hex("b04a3a")
local BILLOW = V3(0, -0.5, 1) -- membranes sag toward the back and down

local function limb(_, _, s)
	return RED:Lerp(DARK, smooth(-0.2, 1, s))
end
local function skin(_, n)
	return RED:Lerp(DARK, smooth(0.2, 0.9, n.Y))
end
-- membrane color: darker near the bones, lighter toward the free edge (t),
-- a little lighter on the back sheet
local function membraneColor(t: number, back: boolean): Color3
	if back then
		return MEM_IN_B:Lerp(MEM_OUT_B, t ^ 1.4)
	end
	return MEM_IN:Lerp(MEM_OUT, t ^ 1.4)
end
-- a trailing edge from a to b that curves toward `toward` by depth at its middle
local function scallop(a: Vector3, b: Vector3, toward: Vector3, depth: number)
	return kit.bow(a, b, (toward - (a + b) / 2).Unit * depth)
end

-- arm: root on the back -> elbow -> wrist
local R0, A1, E, A2, W = V3(1.4, 9.8, -2.2), V3(3.5, 11.8, -1.35), V3(5.6, 13.6, -0.5), V3(7.8, 15.6, -1.4), V3(9.8, 17.4, -2.3)
kit.blob(m, V3(1.7, 9.95, -2.2), V3(1.5, 1.2, 1.9), 6, skin)
kit.tube(m, { { p = R0, w = 0.62 }, { p = A1, w = 0.54 }, { p = E, w = 0.46 } }, { sides = 10, step = 0.3, color = limb })
kit.blob(m, E, V3(0.95, 0.95, 0.95), 5, skin)
kit.tube(m, { { p = E, w = 0.44 }, { p = A2, w = 0.4 }, { p = W, w = 0.36 } }, { sides = 10, step = 0.3, color = limb })
kit.blob(m, W, V3(0.85, 0.85, 0.85), 5, skin)
-- thumb claw
kit.tube(m, { { p = W + V3(0.1, 0.2, -0.1), w = 0.2 }, { p = V3(10.2, 18.2, -2.9), w = 0.15 }, { p = V3(10.15, 18.75, -3.35), w = 0.03 } },
	{ sides = 8, step = 0.12, endCap = "point", tipColor = IVORY, color = function(smp)
		return CLAWBASE:Lerp(IVORY, smp.u)
	end })
-- fingers from the wrist; each keeps its samples as a membrane boundary
local fingerKnots = {
	{ W, V3(14.2, 16.6, -1.3), V3(17.6, 14.4, 0.1), V3(19.9, 11.6, 1.0) },
	{ W, V3(13.1, 14.5, 0.3), V3(15.0, 11.3, 1.9), V3(15.8, 8.3, 2.9) },
	{ W, V3(11.4, 13.3, 1.2), V3(12.1, 9.9, 2.7), V3(12.1, 7.1, 3.5) },
	{ W, V3(9.3, 13.1, 1.5), V3(8.5, 10.1, 2.9), V3(7.5, 7.7, 3.6) },
}
local fingers = {}
for i, ks in fingerKnots do
	local knots = {}
	for k, p in ks do
		knots[k] = { p = p, w = 0.3 - 0.25 * (k - 1) / (#ks - 1) }
	end
	fingers[i] = { S = kit.tube(m, knots, { sides = 8, step = 0.3, endCap = "point", color = limb }), tip = ks[#ks] }
end
-- membranes between fingers: fan from the wrist (a point), scalloped free edge;
-- the color runs from the wrist (u = 0) to the edge (u = 1)
for i = 1, 3 do
	local a, b = fingers[i], fingers[i + 1]
	kit.membrane(m, a.S, b.S, W, scallop(a.tip, b.tip, W, 0.22 * (a.tip - b.tip).Magnitude), {
		ns = 8, nu = 12, sag = 0.45, toward = BILLOW,
		color = function(_, u, back)
			return membraneColor(u, back)
		end,
	})
end
-- inner membrane: finger 4 (s = 0), the body line (s = 1), the arm (u = 0),
-- a scalloped trailing edge (u = 1); the color runs from the finger to the body
local H = V3(1.45, 8.7, 2.9)
local arm = kit.curve({ { p = W }, { p = A2 }, { p = E }, { p = A1 }, { p = R0 } }, 0.15)
local bodyLine = kit.curve({ { p = R0 }, { p = V3(1.8, 9.4, 0.3) }, { p = H } }, 0.15)
local T4 = fingers[4].tip
kit.membrane(m, fingers[4].S, bodyLine, arm, scallop(T4, H, E, 0.18 * (H - T4).Magnitude), {
	ns = 12, nu = 12, sag = 0.6, toward = BILLOW,
	color = function(s, _, back)
		return membraneColor(s, back)
	end,
})
-- sweep the whole wing back and tilt it about its root, then mirror
kit.transform(m, kit.pose(R0, R0, CFrame.fromOrientation(math.rad(10), math.rad(-14), 0)))
kit.mirrorFaces(m, 1)
return m
