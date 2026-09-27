-- Creature kit for `mesh` run code (skills/mesh-modeling/creatures.md): tubes
-- swept along curves, blobs, cones, posing, mirroring, per-corner colors.
-- Paste this whole file at the top of a `run` op's code, write the part after
-- it, and end the code with `return out`. Points are in the part's local frame:
-- origin = the part's pivot (y = 0 is the ground when the part's `position` has
-- y = 0), front is -Z, +X is the creature's right.
local V3 = Vector3.new
local out = kit.new(55)
local P, F = out.P, out.F
local C = {}
out.C = C

local function col(h: string): Color3
	return Color3.fromHex(h)
end
local function mix(a: Color3, b: Color3, t: number): Color3
	return a:Lerp(b, math.clamp(t, 0, 1))
end
local function smoothstep(e0: number, e1: number, x: number): number
	local t = math.clamp((x - e0) / (e1 - e0), 0, 1)
	return t * t * (3 - 2 * t)
end
local function vert(p: Vector3): number
	table.insert(P, p)
	return #P
end
local function face(ids, cols)
	table.insert(F, ids)
	table.insert(C, cols)
end
-- Reverses faces first..last (winding and colors together).
local function reverseFaces(first: number, last: number)
	for i = first, last do
		local f, c = F[i], C[i]
		local nf, nc = {}, {}
		for k = #f, 1, -1 do
			table.insert(nf, f[k])
			table.insert(nc, c[k])
		end
		F[i], C[i] = nf, nc
	end
end
local function faceNormal(f): Vector3
	local a, b, c = P[f[1]], P[f[2]], P[f[3]]
	return (b - a):Cross(c - a)
end
local function faceCenter(f): Vector3
	local s = Vector3.zero
	for _, v in f do
		s += P[v]
	end
	return s / #f
end

-- Catmull-Rom through knots {p = Vector3, w = half width, h = half height}.
local function crv(a, b, c, d, t: number)
	local t2, t3 = t * t, t * t * t
	return (b * 2 + (c - a) * t + (a * 2 - b * 5 + c * 4 - d) * t2 + (b * 3 - a - c * 3 + d) * t3) * 0.5
end
local function sampleCurve(K, step: number)
	local n = #K
	local S = {}
	for i = 1, n - 1 do
		local k0, k1, k2, k3 = K[math.max(i - 1, 1)], K[i], K[i + 1], K[math.min(i + 2, n)]
		local m = math.max(2, math.ceil((k2.p - k1.p).Magnitude / step))
		for j = 0, m - 1 do
			local t = j / m
			table.insert(S, {
				p = crv(k0.p, k1.p, k2.p, k3.p, t),
				w = math.max(crv(k0.w, k1.w, k2.w, k3.w, t), 0.02),
				h = math.max(crv(k0.h or k0.w, k1.h or k1.w, k2.h or k2.w, k3.h or k3.w, t), 0.02),
			})
		end
	end
	table.insert(S, { p = K[n].p, w = math.max(K[n].w, 0.02), h = math.max(K[n].h or K[n].w, 0.02) })
	local s = 0
	S[1].s = 0
	for i = 2, #S do
		s += (S[i].p - S[i - 1].p).Magnitude
		S[i].s = s
	end
	for i = 1, #S do
		S[i].u = if s > 0 then S[i].s / s else 0
	end
	return S, s
end
-- Rotation-minimizing frames: t along the curve, x = side (+X for a curve that
-- runs toward +Z), n = t x side = the cross-section's up. Transported frames
-- roll on a curve that bends in 3D (a neck that drops, then a tail that curls);
-- `lock` keeps n on the `up` side wherever the curve isn't near vertical, for
-- spines whose top (dorsal spikes, belly plates) must stay on top.
local function frames(S, up: Vector3, lock: boolean?)
	local n = #S
	for i = 1, n do
		local a, b = S[math.max(i - 1, 1)].p, S[math.min(i + 1, n)].p
		S[i].t = (b - a).Unit
	end
	local side = up:Cross(S[1].t)
	if side.Magnitude < 1e-3 then
		side = Vector3.xAxis
	end
	for i = 1, n do
		local T = S[i].t
		if lock then
			local sd = up:Cross(T)
			if sd.Magnitude > 0.2 then
				side = sd
			end
		end
		side -= T * side:Dot(T)
		if side.Magnitude < 1e-6 then
			side = T:Cross(Vector3.yAxis)
		end
		side = side.Unit
		S[i].x = side
		S[i].n = T:Cross(side)
	end
end

-- Sweeps an elliptical cross-section along knots. opts: sides, step, up, lockUp,
-- color(sample, cos, sin) -> Color3 (sin = +1 on the cross-section's top),
-- startCap: "flat" | nil, endCap: "point" | "flat" | nil. Returns the samples.
local function tube(K, opts)
	local S, len = sampleCurve(K, opts.step or 0.3)
	frames(S, opts.up or Vector3.yAxis, opts.lockUp)
	local sides = opts.sides or 12
	local colorAt = opts.color
	local rings = {}
	local first = #F + 1
	for i, smp in S do
		local ring = {}
		for j = 0, sides - 1 do
			local th = j / sides * 2 * math.pi
			local c, s = math.cos(th), math.sin(th)
			local p = smp.p + smp.x * (smp.w * c) + smp.n * (smp.h * s)
			ring[j + 1] = { id = vert(p), col = colorAt(smp, c, s) }
		end
		rings[i] = ring
	end
	for i = 1, #S - 1 do
		local r0, r1 = rings[i], rings[i + 1]
		for j = 1, sides do
			local j2 = j % sides + 1
			local a, b, c, d = r0[j], r0[j2], r1[j2], r1[j]
			face({ a.id, b.id, c.id, d.id }, { a.col, b.col, c.col, d.col })
		end
	end
	-- outward winding: test one face of the middle ring
	local mid = math.max(1, math.floor(#S / 2))
	local fi = first + (mid - 1) * sides
	if fi <= #F and faceNormal(F[fi]):Dot(faceCenter(F[fi]) - S[mid].p) < 0 then
		reverseFaces(first, #F)
	end
	local function cap(ring, center: Vector3, outward: Vector3, colr: Color3)
		local c0 = #F + 1
		local cid = vert(center)
		for j = 1, sides do
			local j2 = j % sides + 1
			face({ ring[j].id, ring[j2].id, cid }, { ring[j].col, ring[j2].col, colr })
		end
		if faceNormal(F[c0]):Dot(outward) < 0 then
			reverseFaces(c0, #F)
		end
	end
	if opts.startCap then
		local s1 = S[1]
		cap(rings[1], s1.p, -s1.t, rings[1][1].col)
	end
	if opts.endCap then
		local sn = S[#S]
		local tip = if opts.endCap == "point" then sn.p + sn.t * math.min(sn.w, sn.h) * 1.2 else sn.p
		cap(rings[#S], tip, sn.t, if opts.tipColor then opts.tipColor else rings[#S][1].col)
	end
	return S, len
end

-- An ellipsoid from kit.sphere placed by `cf`, colored by
-- colorFn(worldPoint, worldNormal).
local function blob(cf: CFrame, size: Vector3, detail: number, colorFn)
	local s = kit.sphere(size, "quad", detail)
	local base = #P
	for _, p in s.P do
		vert(cf * p)
	end
	for _, f in s.F do
		local g, cs = {}, {}
		for k, v in f do
			g[k] = v + base
			local lp = s.P[v]
			local n = V3(lp.X / (size.X * size.X), lp.Y / (size.Y * size.Y), lp.Z / (size.Z * size.Z)).Unit
			cs[k] = colorFn(cf * lp, cf:VectorToWorldSpace(n))
		end
		face(g, cs)
	end
end

-- Frame whose Y runs from a to b with X kept level (as the tool's `span`).
local function spanFrame(a: Vector3, b: Vector3): CFrame
	local dir = (b - a).Unit
	local right = dir:Cross(Vector3.yAxis)
	if right.Magnitude < 1e-3 then
		right = Vector3.xAxis - dir * Vector3.xAxis:Dot(dir)
	end
	return CFrame.fromMatrix((a + b) / 2, right.Unit, dir)
end

-- A cone from base center a to tip b; corner colors blend from base to tip color.
local function cone(a: Vector3, b: Vector3, radius: number, sides: number, baseCol: Color3, tipCol: Color3)
	local len = (b - a).Magnitude
	local m = kit.cylinder(V3(radius * 2, len, radius * 2), sides, 1, 0, true)
	local cf = spanFrame(a, b)
	local base = #P
	for _, p in m.P do
		vert(cf * p)
	end
	for _, f in m.F do
		local g, cs = {}, {}
		for k, v in f do
			g[k] = v + base
			local t = (m.P[v].Y + len / 2) / len
			cs[k] = mix(baseCol, tipCol, t ^ 1.6)
		end
		face(g, cs)
	end
end

-- Posing: build a sub-assembly (head, wing) in its rest position, then move its
-- vertices with a rigid transform about a pivot. Knots of a sweep that must
-- follow it (the neck's top) go through the same function.
local function transformVerts(first: number, last: number, fn)
	for i = first, last do
		P[i] = fn(P[i])
	end
end
local function pose(pivot: Vector3, to: Vector3, rot: CFrame, scale: number?)
	local k = scale or 1
	return function(p: Vector3): Vector3
		return to + rot:VectorToWorldSpace((p - pivot) * k)
	end
end

-- Mirrors faces first..last across x = 0 into new faces (for the left side).
local function mirrorX(first: number, last: number)
	local map = {}
	local f0 = #F + 1
	for i = first, last do
		local g = {}
		for k, v in F[i] do
			local nv = map[v]
			if not nv then
				local p = P[v]
				nv = vert(V3(-p.X, p.Y, p.Z))
				map[v] = nv
			end
			g[k] = nv
		end
		face(g, table.clone(C[i]))
	end
	reverseFaces(f0, #F)
end
