-- Dragon part 1 of 5: DragonBody (SmoothPlastic; look ops after the run: cavity {strength: 0.45}, color_noise {amount: 0.03, scale: 0.8}).
-- This file is the whole `code` of the run op; see creatures.md section 9.
-- DragonBody: neck + torso + tail as one swept tube, the head, horns, teeth,
-- dorsal spikes and the tail spade. Local frame: ground y = 0, head toward -Z.
local V3, hex, smooth = Vector3.new, Color3.fromHex, kit.smoothstep
local m = kit.new(55)
-- The head pose: the same line in body.luau, eyes.luau and fire.luau.
local headXf = kit.pose(V3(0, 15.3, -10.3), V3(0.8, 15.45, -10.35), CFrame.fromOrientation(math.rad(-10), math.rad(-20), 0), 1.15)
local RED, DARK, BELLY, PLATE = hex("b3261e"), hex("6a1010"), hex("e3a948"), hex("a8742a")
local IVORY, BONE = hex("f3ead4"), hex("8f7a55")
local SPIKE_BASE, SPIKE_TIP = hex("3a1010"), hex("d9cdb0")
local MOUTH, TONGUE, NOSTRIL, TOOTH = hex("4a0c10"), hex("8a1e2a"), hex("200606"), hex("cdbf9c")

local function scales(smp, _, s)
	local base = RED:Lerp(DARK, smooth(0.3, 0.95, s))
	local b = smooth(-0.5, -0.82, s)
	if b > 0 then
		local band = (smp.s % 0.62) / 0.62
		base = base:Lerp(if band < 0.16 then PLATE else BELLY, b)
	end
	return base
end
local function skin(_, n)
	return RED:Lerp(DARK, smooth(0.2, 0.9, n.Y))
end

-- 1. Body: neck top (inside the skull) -> chest -> hips -> tail tip on the ground
local S, L = kit.tube(m, {
	{ p = headXf(V3(0, 15.55, -10.5)), w = 0.8, h = 0.86 },
	{ p = headXf(V3(0, 15.0, -9.5)), w = 0.9, h = 0.98 },
	{ p = V3(0.35, 13.9, -8.75), w = 0.98, h = 1.05 },
	{ p = V3(0, 12.4, -8.35), w = 1.1, h = 1.15 },
	{ p = V3(0, 10.8, -7.9), w = 1.35, h = 1.42 },
	{ p = V3(0, 9.35, -6.85), w = 1.75, h = 1.85 },
	{ p = V3(0, 8.35, -5.3), w = 2.3, h = 2.35 },
	{ p = V3(0, 7.7, -3.3), w = 2.75, h = 2.85 },
	{ p = V3(0, 7.5, -0.9), w = 2.7, h = 2.7 },
	{ p = V3(0, 7.2, 1.6), w = 2.45, h = 2.4 },
	{ p = V3(0, 6.85, 3.8), w = 2.25, h = 2.15 },
	{ p = V3(0, 6.0, 6.0), w = 1.8, h = 1.7 },
	{ p = V3(0, 4.55, 8.4), w = 1.35, h = 1.25 },
	{ p = V3(0.35, 2.7, 10.8), w = 1.0, h = 0.95 },
	{ p = V3(1.5, 1.2, 13.2), w = 0.78, h = 0.72 },
	{ p = V3(3.7, 0.55, 15.2), w = 0.6, h = 0.52 },
	{ p = V3(6.5, 0.42, 16.2), w = 0.46, h = 0.4 },
	{ p = V3(9.2, 0.36, 15.6), w = 0.34, h = 0.3 },
	{ p = V3(11.0, 0.3, 14.0), w = 0.22, h = 0.2 },
	{ p = V3(11.8, 0.28, 12.5), w = 0.08, h = 0.08 },
}, { sides = 20, step = 0.38, lockUp = true, color = scales, startCap = "flat", endCap = "point" })

-- 2. Dorsal spikes: along the top of the sweep, leaning toward the tail
do
	local s = 1.3
	while s < L - 1.4 do
		local i = 1
		while i < #S and S[i].s < s do
			i += 1
		end
		local smp = S[i]
		local height = math.clamp(0.3 + 0.55 * smp.h, 0.35, 1.85)
		local base = smp.p + smp.n * (smp.h * 0.8)
		local dir = (smp.n + smp.t * 0.65).Unit
		kit.spike(m, base, base + dir * (height + smp.h * 0.2), height * 0.3, 6, SPIKE_BASE, SPIKE_TIP)
		s += math.max(0.42, height * 0.78)
	end
end

-- 3. Tail spade: a flat barbed diamond at the tip, lying level on the ground;
-- red center, dark rim, bone-colored points like the dorsal spikes
do
	local e = S[#S]
	local t = V3(e.t.X, 0, e.t.Z).Unit
	local x, n = t:Cross(Vector3.yAxis), Vector3.yAxis
	local o = V3(e.p.X, 0.3, e.p.Z) - t * 0.5
	local rim = {
		o + t * 3.3, -- tip
		o + t * 0.6 + x * 1.3,
		o - t * 1.05 + x * 1.0, -- barb
		o - t * 0.2,
		o - t * 1.05 - x * 1.0, -- barb
		o + t * 0.6 - x * 1.3,
	}
	local rimCol = { SPIKE_TIP, SPIKE_BASE, SPIKE_TIP, DARK, SPIKE_TIP, SPIKE_BASE }
	table.insert(m.P, o + t * 0.8 + n * 0.28)
	table.insert(m.P, o + t * 0.8 - n * 0.28)
	local top, bot = #m.P - 1, #m.P
	local ids = {}
	for k, p in rim do
		table.insert(m.P, p)
		ids[k] = #m.P
	end
	for k = 1, #rim do
		local k2 = k % #rim + 1
		for _, cap in { { top, n }, { bot, -n } } do
			local f, cs = { cap[1], ids[k], ids[k2] }, { RED, rimCol[k], rimCol[k2] }
			if kit.faceNormal(m.P, f):Dot(cap[2]) < 0 then
				f, cs = { cap[1], ids[k2], ids[k] }, { RED, rimCol[k2], rimCol[k] }
			end
			kit.addFace(m, f, nil, cs)
		end
	end
end

-- 4. Head (built at rest, posed at the end with headXf): cranium, snout, nose, open jaw, mouth, brows
local headFirst = #m.P + 1
local HEADC, CRANIUM = V3(0, 15.95, -11.3), V3(2.3, 2.0, 2.5)
kit.blob(m, HEADC, CRANIUM, 10, skin)
kit.tube(m, {
	{ p = V3(0, 15.85, -11.4), w = 0.98, h = 0.78 },
	{ p = V3(0, 15.62, -12.8), w = 0.84, h = 0.62 },
	{ p = V3(0, 15.36, -14.2), w = 0.68, h = 0.5 },
}, { sides = 16, step = 0.22, color = function(_, _, s)
	if s < -0.35 then
		return RED:Lerp(MOUTH, smooth(-0.35, -0.7, s))
	end
	return RED:Lerp(DARK, smooth(0.3, 0.95, s))
end })
kit.blob(m, V3(0, 15.36, -14.35), V3(1.4, 1.0, 1.0), 7, skin)
for _, sx in { 1, -1 } do
	kit.blob(m, V3(0.34 * sx, 15.62, -14.7), V3(0.28, 0.2, 0.32), 3, NOSTRIL)
end
kit.tube(m, {
	{ p = V3(0, 15.2, -11.25), w = 0.86, h = 0.46 },
	{ p = V3(0, 14.45, -12.7), w = 0.72, h = 0.38 },
	{ p = V3(0, 13.72, -13.85), w = 0.56, h = 0.33 },
}, { sides = 14, step = 0.22, color = function(_, _, s)
	if s > 0.35 then
		return RED:Lerp(MOUTH, smooth(0.35, 0.7, s))
	elseif s < -0.4 then
		return RED:Lerp(BELLY, smooth(-0.4, -0.8, s))
	end
	return RED
end })
kit.blob(m, V3(0, 13.7, -13.95), V3(1.1, 0.64, 0.8), 6, function(_, n)
	return RED:Lerp(BELLY, smooth(-0.3, -0.8, n.Y))
end)
kit.blob(m, V3(0, 15.1, -11.9), V3(1.2, 0.9, 1.0), 5, MOUTH)
kit.tube(m, {
	{ p = V3(0, 14.95, -11.9), w = 0.36, h = 0.14 },
	{ p = V3(0, 14.62, -12.7), w = 0.32, h = 0.12 },
	{ p = V3(0, 14.3, -13.35), w = 0.22, h = 0.1 },
}, { sides = 10, step = 0.2, endCap = "flat", color = TONGUE })
for _, sx in { 1, -1 } do
	local brow = CFrame.new(0.66 * sx, 16.62, -12.05) * CFrame.fromOrientation(math.rad(-15), math.rad(12 * sx), 0)
	kit.blob(m, brow, V3(0.62, 0.46, 1.35), 6, DARK)
end

-- 5. Teeth: upper row points down from the snout's lower edge, lower row up.
-- y, w, h of the snout and the jaw at z, from their knots (z, y, w, h).
local function along(k, z: number)
	local a, b = k[1], k[2]
	if z < k[2][1] then
		a, b = k[2], k[3]
	end
	local t = (z - a[1]) / (b[1] - a[1])
	return a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t, a[4] + (b[4] - a[4]) * t
end
local SNOUT = { { -11.4, 15.85, 0.98, 0.78 }, { -12.8, 15.62, 0.84, 0.62 }, { -14.2, 15.36, 0.68, 0.5 } }
local JAW = { { -11.25, 15.2, 0.86, 0.46 }, { -12.7, 14.45, 0.72, 0.38 }, { -13.85, 13.72, 0.56, 0.33 } }
for _, sx in { 1, -1 } do
	for _, tooth in { { -12.35, 0.34, 0.1 }, { -12.9, 0.4, 0.11 }, { -13.45, 0.62, 0.14 }, { -13.95, 0.34, 0.1 } } do
		local z, len, r = tooth[1], tooth[2], tooth[3]
		local y, w, h = along(SNOUT, z)
		local base = V3(0.68 * w * sx, y - 0.6 * h, z)
		kit.spike(m, base, base + V3(0, -len, -0.05), r, 5, TOOTH, IVORY)
	end
	for _, tooth in { { -12.6, 0.3, 0.09 }, { -13.2, 0.46, 0.12 }, { -13.7, 0.3, 0.09 } } do
		local z, len, r = tooth[1], tooth[2], tooth[3]
		local y, w, h = along(JAW, z)
		local base = V3(0.62 * w * sx, y + 0.45 * h, z)
		kit.spike(m, base, base + V3(0, len, -0.12), r, 5, TOOTH, IVORY)
	end
end

-- 6. Horns (curved, bone to ivory), second horns, cheek frills, crest
local function horn(knots)
	kit.tube(m, knots, { sides = 10, step = 0.18, endCap = "point", tipColor = IVORY, color = function(smp)
		return BONE:Lerp(IVORY, smooth(0.05, 0.85, smp.u))
	end })
end
for _, sx in { 1, -1 } do
	horn({
		{ p = V3(0.5 * sx, 16.45, -10.95), w = 0.38 },
		{ p = V3(0.92 * sx, 17.2, -10.2), w = 0.33 },
		{ p = V3(1.3 * sx, 17.72, -9.05), w = 0.22 },
		{ p = V3(1.55 * sx, 17.92, -7.75), w = 0.1 },
		{ p = V3(1.62 * sx, 17.85, -7.1), w = 0.03 },
	})
	horn({
		{ p = V3(0.8 * sx, 15.95, -10.7), w = 0.25 },
		{ p = V3(1.45 * sx, 16.05, -9.7), w = 0.18 },
		{ p = V3(1.85 * sx, 16.35, -8.85), w = 0.08 },
		{ p = V3(1.95 * sx, 16.45, -8.5), w = 0.02 },
	})
	kit.spike(m, V3(0.88 * sx, 15.3, -10.8), V3(1.75 * sx, 15.0, -9.85), 0.22, 6, SPIKE_BASE, SPIKE_TIP)
	kit.spike(m, V3(0.95 * sx, 14.9, -11.2), V3(1.7 * sx, 14.45, -10.5), 0.17, 6, SPIKE_BASE, SPIKE_TIP)
end
kit.spike(m, V3(0, 16.75, -10.9), V3(0, 17.45, -10.0), 0.26, 6, SPIKE_BASE, SPIKE_TIP)
kit.transform(m, headXf, headFirst)
return m
