-- Dragon part 3 of 5: DragonWings (SmoothPlastic; look ops after the run: color_noise {amount: 0.025, scale: 0.8}).
-- Code = creature-kit.luau + this file + "return out"; see creatures.md section 9.
-- DragonWings: arm bones, four fingers, thumb claw, and double-sided membranes
-- stretched between them as Coons patches with scalloped trailing edges.
-- Built on the right (+X), mirrored to the left.
local RED, DARK = col("b3261e"), col("6a1010")
local IVORY, CLAWBASE = col("f3ead4"), col("9c8a66")
local MEM_IN, MEM_OUT = col("5c1422"), col("9e3a30")
local MEM_IN_B, MEM_OUT_B = col("6e1d28"), col("b04a3a")

local function limb(_, _, s)
	return mix(RED, DARK, smoothstep(-0.2, 1, s))
end
local function skin(_, n)
	return mix(RED, DARK, smoothstep(0.2, 0.9, n.Y))
end
-- position along sampled curve S at normalized arc length u
local function curveFn(S)
	return function(u: number): Vector3
		local n = #S
		if u <= 0 then
			return S[1].p
		elseif u >= 1 then
			return S[n].p
		end
		local lo, hi = 1, n
		while hi - lo > 1 do
			local mid = (lo + hi) // 2
			if S[mid].u < u then
				lo = mid
			else
				hi = mid
			end
		end
		local a, b = S[lo], S[hi]
		return a.p:Lerp(b.p, (u - a.u) / math.max(b.u - a.u, 1e-9))
	end
end
local function curveOf(K)
	local S = sampleCurve(K, 0.15)
	return curveFn(S)
end
local function scallop(a: Vector3, b: Vector3, toward: Vector3, depth: number)
	local inward = (toward - (a + b) / 2).Unit
	return function(s: number): Vector3
		return a:Lerp(b, s) + inward * (depth * math.sin(math.pi * s))
	end
end
-- Coons patch over boundary curves: Lc(u) at s = 0, Rc(u) at s = 1, Bc(s) at
-- u = 0, Tc(s) at u = 1. Two faces per cell, one per side, 0.07 apart.
local function membrane(Lc, Rc, Bc, Tc, ns: number, nu: number, sag: number, edgeIsU: boolean)
	local P00, P10, P01, P11 = Bc(0), Bc(1), Tc(0), Tc(1)
	local nrm = ((P10 - P00) + (P11 - P01)):Cross((P01 - P00) + (P11 - P10))
	nrm = if nrm.Magnitude > 1e-6 then nrm.Unit else Vector3.zAxis
	if nrm:Dot(V3(0, -0.5, 1).Unit) < 0 then
		nrm = -nrm
	end
	local grid, tw = {}, {}
	for j = 0, nu do
		local u = j / nu
		for i = 0, ns do
			local s = i / ns
			local p = Lc(u) * (1 - s) + Rc(u) * s + Bc(s) * (1 - u) + Tc(s) * u
				- (P00 * ((1 - s) * (1 - u)) + P10 * (s * (1 - u)) + P01 * ((1 - s) * u) + P11 * (s * u))
			p += nrm * (sag * math.sin(math.pi * s) * math.sin(math.pi * u))
			local k = j * (ns + 1) + i + 1
			grid[k] = p
			tw[k] = if edgeIsU then u else s
		end
	end
	for side = 1, 2 do
		local off = nrm * (if side == 1 then 0.035 else -0.035)
		local cin, cout = if side == 1 then MEM_IN else MEM_IN_B, if side == 1 then MEM_OUT else MEM_OUT_B
		local ids = {}
		for k, p in grid do
			ids[k] = vert(p + off)
		end
		local f0 = #F + 1
		for j = 0, nu - 1 do
			for i = 0, ns - 1 do
				local ks = {
					j * (ns + 1) + i + 1,
					j * (ns + 1) + i + 2,
					(j + 1) * (ns + 1) + i + 2,
					(j + 1) * (ns + 1) + i + 1,
				}
				local fi, cs = {}, {}
				for q, k in ks do
					fi[q] = ids[k]
					cs[q] = mix(cin, cout, tw[k] ^ 1.4)
				end
				face(fi, cs)
			end
		end
		local probe = F[f0 + (nu // 2) * ns + ns // 2]
		local want = if side == 1 then nrm else -nrm
		if faceNormal(probe):Dot(want) < 0 then
			reverseFaces(f0, #F)
		end
	end
end

local first, v0 = #F + 1, #P + 1
-- arm: root on the back -> elbow -> wrist
local R0, A1, E, A2, W = V3(1.4, 9.8, -2.2), V3(3.5, 11.8, -1.35), V3(5.6, 13.6, -0.5), V3(7.8, 15.6, -1.4), V3(9.8, 17.4, -2.3)
blob(CFrame.new(1.7, 9.95, -2.2), V3(1.5, 1.2, 1.9), 6, skin)
tube({ { p = R0, w = 0.62 }, { p = A1, w = 0.54 }, { p = E, w = 0.46 } }, { sides = 10, step = 0.3, color = limb })
blob(CFrame.new(E), V3(0.95, 0.95, 0.95), 5, skin)
tube({ { p = E, w = 0.44 }, { p = A2, w = 0.4 }, { p = W, w = 0.36 } }, { sides = 10, step = 0.3, color = limb })
blob(CFrame.new(W), V3(0.85, 0.85, 0.85), 5, skin)
-- thumb claw
tube({ { p = W + V3(0.1, 0.2, -0.1), w = 0.2 }, { p = V3(10.2, 18.2, -2.9), w = 0.15 }, { p = V3(10.15, 18.75, -3.35), w = 0.03 } },
	{ sides = 8, step = 0.12, endCap = "point", tipColor = IVORY, color = function(smp)
		return mix(CLAWBASE, IVORY, smp.u)
	end })
-- fingers from the wrist
local fingerKnots = {
	{ W, V3(14.2, 16.6, -1.3), V3(17.6, 14.4, 0.1), V3(19.9, 11.6, 1.0) },
	{ W, V3(13.1, 14.5, 0.3), V3(15.0, 11.3, 1.9), V3(15.8, 8.3, 2.9) },
	{ W, V3(11.4, 13.3, 1.2), V3(12.1, 9.9, 2.7), V3(12.1, 7.1, 3.5) },
	{ W, V3(9.3, 13.1, 1.5), V3(8.5, 10.1, 2.9), V3(7.5, 7.7, 3.6) },
}
local fingers = {}
for i, ks in fingerKnots do
	local K = {}
	for k, p in ks do
		K[k] = { p = p, w = 0.3 - 0.25 * (k - 1) / (#ks - 1) }
	end
	local S = tube(K, { sides = 8, step = 0.3, endCap = "point", color = limb })
	fingers[i] = { fn = curveFn(S), tip = ks[#ks] }
end
-- membranes between fingers: fan from the wrist, scalloped free edge
for i = 1, 3 do
	local a, b = fingers[i], fingers[i + 1]
	local edge = scallop(a.tip, b.tip, W, 0.22 * (a.tip - b.tip).Magnitude)
	membrane(a.fn, b.fn, function()
		return W
	end, edge, 8, 12, 0.45, true)
end
-- inner membrane: arm (u = 0), finger 4 (s = 0), body line (s = 1), trailing edge (u = 1)
local H = V3(1.45, 8.7, 2.9)
local arm = curveOf({ { p = W, w = 1 }, { p = A2, w = 1 }, { p = E, w = 1 }, { p = A1, w = 1 }, { p = R0, w = 1 } })
local bodyLine = curveOf({ { p = R0, w = 1 }, { p = V3(1.8, 9.4, 0.3), w = 1 }, { p = H, w = 1 } })
local T4 = fingers[4].tip
local trailing = scallop(T4, H, E, 0.18 * (H - T4).Magnitude)
membrane(fingers[4].fn, bodyLine, arm, trailing, 12, 12, 0.6, false)
-- sweep the whole wing back and tilt it about its root, then mirror
transformVerts(v0, #P, pose(R0, R0, CFrame.fromOrientation(math.rad(10), math.rad(-14), 0)))
mirrorX(first, #F)
