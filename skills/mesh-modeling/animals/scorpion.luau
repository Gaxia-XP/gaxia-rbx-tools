-- An arthropod: a desert scorpion (one part, SmoothPlastic; look ops after the
-- run: cavity {strength: 0.5}, color_noise {amount: 0.03, scale: 0.8}).
-- This file is the whole `code` of the run op; see creatures.md section 6.10.
-- 14 studs from the pincer tips to the back of the body, the stinger 7 above
-- the ground. Front is -Z.
local V3, hex, smooth = Vector3.new, Color3.fromHex, kit.smoothstep
local m = kit.new(55)
local SAND, BROWN, BLACK = hex("d9a441"), hex("8a5a22"), hex("1a1410")

-- a plate: sand on top, a brown rim along its sides and (given zBack) its back edge
local function plate(zBack: number?)
	return function(p, n)
		local rim = smooth(0.35, -0.2, n.Y)
		if zBack then
			rim = math.max(rim, smooth(zBack - 0.3, zBack, p.Z))
		end
		return SAND:Lerp(BROWN, rim)
	end
end

-- 1. body: 7 overlapping flat plates
local PLATES = { -- center z, width, length
	{ -2.5, 3.9, 1.7 }, -- the head plate (carapace)
	{ -1.45, 4.3, 1.25 },
	{ -0.55, 4.5, 1.25 },
	{ 0.35, 4.5, 1.25 },
	{ 1.25, 4.35, 1.25 },
	{ 2.1, 4.0, 1.2 },
	{ 2.85, 3.4, 1.1 },
}
for i, pl in PLATES do
	local z, w, len = pl[1], pl[2], pl[3]
	local y = 1.3 + i * 0.015 -- each plate a little higher than the one in front
	kit.blob(m, V3(0, y, z), V3(w, 1.05, len), 6, plate(z + len / 2))
end

-- 2. tail: 5 segments along one curve that rises behind the body and curls
-- forward over the back; each segment is an elongated blob along the curve,
-- overlapping the next by a third
local S = kit.curve({
	{ p = V3(0, 1.45, 3.0) }, -- inside the last plate
	{ p = V3(0, 2.3, 4.25) },
	{ p = V3(0, 3.9, 4.75) },
	{ p = V3(0, 5.6, 4.1) },
	{ p = V3(0, 6.4, 2.8) },
}, 0.1)
local SEG = 5
for i = 1, SEG do
	local u0, u1 = (i - 1) / SEG, i / SEG
	local a, b = kit.curveAt(S, u0), kit.curveAt(S, u1)
	local mid = (a + b) / 2
	local r = 0.78 - i * 0.06
	kit.blob(m, CFrame.lookAt(mid, b), V3(r, r * 0.9, (b - a).Magnitude * 1.35), 6, plate())
	-- a brown joint ring at the segment's back end: a flat blob across the curve
	kit.blob(m, CFrame.lookAt(b, b + (b - a)), V3(r * 0.8, r * 0.72, 0.22), 4, BROWN)
end
-- the bulb and a curved stinger pointing forward and down
local tip = S[#S].p
kit.blob(m, CFrame.lookAt(tip + V3(0, 0.05, -0.35), tip + V3(0, 0.05, -1.35)), V3(0.85, 0.78, 1.2), 7, SAND:Lerp(BROWN, 0.25))
kit.tube(m, {
	{ p = tip + V3(0, 0.1, -0.6), w = 0.2 },
	{ p = tip + V3(0, 0.55, -1.05), w = 0.13 },
	{ p = tip + V3(0, 0.45, -1.55), w = 0.07 },
	{ p = tip + V3(0, 0.05, -1.8), w = 0.02 },
}, { sides = 8, step = 0.1, endCap = "point", tipColor = BLACK, color = function(smp)
	return SAND:Lerp(BLACK, smooth(0.2, 0.9, smp.u))
end })

-- 3. two small black eyes on top of the head plate (right one, mirrored below)
local first = #m.F + 1
kit.blob(m, V3(0.32, 1.84, -2.75), V3(0.3, 0.3, 0.3), 4, BLACK)

-- 4. legs: 4 per side, each one thin tube from inside the body, up to the
-- knee (the arch's top), then down to the foot on the ground
local function jointed(smp)
	-- dark rings at the joints: the brown band where u is near 1/3 and 2/3
	local j = math.min(math.abs(smp.u - 0.36), math.abs(smp.u - 0.68))
	return SAND:Lerp(BROWN, smooth(0.06, 0.0, j))
end
for i, z in { -1.55, -0.6, 0.35, 1.3 } do
	local sweep = ({ -0.85, -0.3, 0.3, 0.85 })[i] -- front legs reach forward, back legs back
	kit.tube(m, {
		{ p = V3(1.3, 1.15, z), w = 0.24 },
		{ p = V3(2.6, 2.05, z + sweep * 0.4), w = 0.2 }, -- knee
		{ p = V3(3.7, 1.35, z + sweep * 0.8), w = 0.15 },
		{ p = V3(4.2, 0.07, z + sweep), w = 0.07 }, -- foot, resting on the ground (y = w)
	}, { sides = 8, step = 0.2, endCap = "flat", color = jointed })
end

-- 5. pincer: a jointed arm from inside the head plate, a bulb-shaped hand,
-- two fingers from inside the hand, their tips a little apart (slightly open)
kit.tube(m, {
	{ p = V3(1.0, 1.3, -2.6), w = 0.38 },
	{ p = V3(2.2, 1.55, -3.6), w = 0.34 },
	{ p = V3(2.75, 1.7, -5.0), w = 0.32 }, -- elbow
	{ p = V3(2.35, 1.7, -6.3), w = 0.36 },
	{ p = V3(2.1, 1.7, -6.9), w = 0.4 },
}, { sides = 12, step = 0.25, color = jointed })
kit.blob(m, CFrame.lookAt(V3(2.0, 1.72, -7.5), V3(1.9, 1.72, -8.5)), V3(1.35, 1.05, 2.1), 8, function(_, n)
	return SAND:Lerp(BROWN, smooth(0.2, -0.6, n.Y) * 0.6)
end)
local function finger(knots)
	kit.tube(m, knots, { sides = 10, step = 0.15, endCap = "point", tipColor = BLACK, color = function(smp)
		return SAND:Lerp(BLACK, smooth(0.45, 1, smp.u))
	end })
end
finger({ -- the fixed finger, outside
	{ p = V3(2.25, 1.75, -8.0), w = 0.3, h = 0.26 },
	{ p = V3(2.4, 1.78, -9.2), w = 0.22, h = 0.2 },
	{ p = V3(2.1, 1.75, -10.3), w = 0.1, h = 0.09 },
	{ p = V3(1.85, 1.72, -10.55), w = 0.05 },
})
finger({ -- the moving finger, inside, curved toward the other
	{ p = V3(1.75, 1.68, -8.0), w = 0.28, h = 0.24 },
	{ p = V3(1.35, 1.66, -9.1), w = 0.2, h = 0.18 },
	{ p = V3(1.35, 1.66, -10.0), w = 0.1, h = 0.09 },
	{ p = V3(1.55, 1.68, -10.4), w = 0.05 },
})
kit.mirrorFaces(m, first)
return m
