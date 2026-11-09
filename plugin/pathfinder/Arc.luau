--!strict
-- Jump checks: does the real character make a candidate jump (or walk-off drop)? The take-off and landing
-- edges are measured on the floors, the jump is judged against the real limits (Physics), and the body box
-- is flown along the arc under a few horizontal speed profiles, sweeping for solids and touching for hazards.
-- A jump every profile of which hits a solid is retried lower (less height) to duck under it.
local World = require("./World")
local Mover = require("./Mover")
local Physics = require("./Physics")
local Geometry = require("./Geometry")
local Surfaces = require("./Surfaces")
local Graph = require("./Graph")

type World = World.World
type Ref = World.Ref
type Mover = Mover.Mover
type Spot = Surfaces.Spot
type Scan = Surfaces.Scan
type Edge = Graph.Edge
type EdgeKind = Graph.EdgeKind

local Arc = {}

export type Why = {
	kind: "far" | "high" | "blocked" | "hazard" | "nojump",
	gap: number?,
	dh: number?,
	limit: number?,
	percent: number?,
	by: Ref?,
}

local LOWER = { 0.75, 0.55, 0.40 } -- fractions of the jump's height energy (v0 * sqrt(f))
local ARC_DT = 0.02
local EDGE_STEP = 0.25
local EDGE_BISECT = 0.05
local PROBE = vector.create(0.1, 0.1, 0.1)

-- Does the floor continue at height y0 under (x, z)? The probe sits stepHeight + 0.5 above y0: inside a
-- solid there means a wall (a cast from inside would pass through it), else the floor below must be within
-- stepHeight of y0, with no hazard touching a body standing there (Surfaces' hazard box: a kill strip
-- lying on the floor ends it). `floorOk`, when given, says which refs count as floor (the course-first pass:
-- the course's, so a floor off the course doesn't bridge a gap on it).
local function floorAt(world: World, m: Mover, x: number, z: number, y0: number, floorOk: ((Ref) -> boolean)?): boolean
	local origin = vector.create(x, y0 + m.stepHeight + 0.5, z)
	if world:clear(origin, PROBE) ~= nil then
		return false
	end
	local hit = world:castDown(origin, 2 * m.stepHeight + 0.5)
	if hit == nil or hit.water or math.abs(hit.position.y - y0) > m.stepHeight then
		return false
	end
	if floorOk and not floorOk(hit.ref) then
		return false
	end
	local height = m.bodyHeight + 0.05
	return world:hazardAt(vector.create(x, y0 - 0.05 + height / 2, z), vector.create(m.bodyWidth, height, m.bodyWidth))
		== nil
end

-- The last point from p along u (at most `limit` studs) where the floor continues at y0, to EDGE_BISECT,
-- and whether the floor ended within the limit (false: it runs on at least as far as the other spot).
local function edgeFrom(
	world: World,
	m: Mover,
	p: vector,
	u: vector,
	limit: number,
	y0: number,
	floorOk: ((Ref) -> boolean)?
): (vector, boolean)
	local good, bad = 0, nil :: number?
	local d = EDGE_STEP
	while bad == nil and good < limit do
		d = math.min(d, limit)
		if floorAt(world, m, p.x + u.x * d, p.z + u.z * d, y0, floorOk) then
			good = d
			d += EDGE_STEP
		else
			bad = d
		end
	end
	if bad then
		local hi = bad
		while hi - good > EDGE_BISECT do
			local mid = (good + hi) / 2
			if floorAt(world, m, p.x + u.x * mid, p.z + u.z * mid, y0, floorOk) then
				good = mid
			else
				hi = mid
			end
		end
	end
	return vector.create(p.x + u.x * good, y0, p.z + u.z * good), bad ~= nil
end

local function toward(a: Spot, b: Spot): (vector, number)
	local flat = Geometry.flat(b.pos - a.pos)
	local dist = vector.magnitude(flat)
	if dist < 1e-6 then
		return vector.create(1, 0, 0), 0
	end
	return flat / dist, dist
end

-- The take-off edge e1 (where a's floor ends toward b), the landing edge e2 (where b's floor ends toward a),
-- the gap between them along the jump, and whether each floor ended before reaching the other spot.
function Arc.edges(
	world: World,
	m: Mover,
	a: Spot,
	b: Spot,
	floorOk: ((Ref) -> boolean)?
): (vector, vector, number, boolean, boolean)
	local u, dist = toward(a, b)
	local e1, ended1 = edgeFrom(world, m, a.pos, u, dist, a.pos.y, floorOk)
	local e2, ended2 = edgeFrom(world, m, b.pos, -u, dist, b.pos.y, floorOk)
	return e1, e2, math.max(0, vector.dot(Geometry.flat(e2 - e1), u)), ended1, ended2
end

local function bodyCenter(m: Mover, p: vector, feet: number): vector
	return vector.create(p.x, feet + (m.bodyBottom + m.bodyHeight) / 2, p.z)
end

local function hazardCenter(m: Mover, p: vector, feet: number): vector
	return vector.create(p.x, feet - 0.05 + (m.bodyHeight + 0.05) / 2, p.z)
end

-- A horizontal speed profile: constant `speed`, or a window from `ts`: start speed, speed up at acc to
-- peak, cruise, brake to a stop. `index` is its place in the order tried (1 constant, 2 running window,
-- 3-5 standing windows starting at s/3, 2s/3, s).
type Profile = {
	index: number,
	speed: number?,
	ts: number,
	start: number,
	peak: number,
	up: number,
	cruise: number,
	down: number,
	acc: number,
}

local function along(p: Profile, t: number): number
	local speed = p.speed
	if speed then
		return speed * t
	end
	if t <= p.ts then
		return 0
	end
	local tt = t - p.ts
	if tt <= p.up then
		return p.start * tt + 0.5 * p.acc * tt * tt
	end
	local x = p.start * p.up + 0.5 * p.acc * p.up * p.up
	tt -= p.up
	if tt <= p.cruise then
		return x + p.peak * tt
	end
	x += p.peak * p.cruise
	tt -= p.cruise
	local brake = math.min(tt, p.down)
	return x + p.peak * brake - 0.5 * p.acc * brake * brake
end

-- The profiles that cover D in tf, in the order tried. In the air the speed changes at acc (F3), except
-- that a running take-off already has full speed.
local function profiles(D: number, tf: number, V: number, acc: number): { Profile }
	local list: { Profile } = {
		{ index = 1, speed = D / tf, ts = 0, start = 0, peak = 0, up = 0, cruise = 0, down = 0, acc = acc },
	}
	if D < 1e-6 then
		return list
	end
	local brake = V / acc
	local cruise0 = (D - V * brake / 2) / V
	if cruise0 >= 0 and cruise0 + brake <= tf then
		table.insert(list, { index = 2, ts = 0, start = V, peak = V, up = 0, cruise = cruise0, down = brake, acc = acc })
	end
	local peak = math.min(V, math.sqrt(acc * D))
	local ramp = peak / acc
	local cruise = math.max(0, (D - peak * ramp) / peak)
	local s = tf - (2 * ramp + cruise)
	if s > 0 then
		for k = 1, 3 do
			table.insert(list, {
				index = 2 + k,
				ts = s * k / 3,
				start = 0,
				peak = peak,
				up = ramp,
				cruise = cruise,
				down = ramp,
				acc = acc,
			})
		end
	end
	return list
end

-- Fly the body box along one profile: "clear", or "solid"/"hazard" and what it met first.
local function fly(
	world: World,
	m: Mover,
	ignore: { Ref },
	T: vector,
	dir: vector,
	feet0: number,
	v0: number,
	tf: number,
	prof: Profile
): (string, Ref?)
	local size = vector.create(m.bodyWidth, m.bodyHeight - m.bodyBottom, m.bodyWidth)
	local hsize = vector.create(m.bodyWidth, m.bodyHeight + 0.05, m.bodyWidth)
	local n = math.max(1, math.ceil(tf / ARC_DT))
	local prev = bodyCenter(m, T, feet0)
	for i = 1, n do
		local t = tf * i / n
		local p = T + dir * along(prof, t)
		local feet = feet0 + v0 * t - 0.5 * m.gravity * t * t
		local c = bodyCenter(m, p, feet)
		local hit = world:sweep(prev, size, c - prev, ignore)
		if hit then
			return "solid", hit.ref
		end
		local hz = world:hazardAt(hazardCenter(m, p, feet), hsize)
		if hz then
			return "hazard", hz
		end
		prev = c
	end
	return "clear", nil
end

-- The first point whose body box is clear, else the fallback (a spot, clear when it was scanned).
local function firstClear(world: World, m: Mover, points: { vector }, fallback: vector, feet: number): vector
	local size = vector.create(m.bodyWidth, m.bodyHeight - m.bodyBottom, m.bodyWidth)
	for _, p in points do
		if world:clear(bodyCenter(m, p, feet), size) == nil then
			return p
		end
	end
	return fallback
end

type Try = {
	status: "ok" | "why" | "solid" | "hazard",
	why: Why?,
	by: Ref?,
	profile: number?,
	tf: number?,
	v0: number?,
	L: vector?,
}

-- One jump speed v0: the limits (steps 3), the take-off and landing points (4), then the profiles (5, 6).
local function attempt(
	world: World,
	m: Mover,
	a: Spot,
	b: Spot,
	e1: vector,
	e2: vector,
	u: vector,
	gap: number,
	dh: number,
	v0: number
): Try
	local realRise = Physics.realRise(m, v0)
	if dh > realRise then
		return { status = "why", why = { kind = "high", dh = dh, limit = realRise, percent = 100 * dh / realRise } }
	end
	local limit = Physics.realLimit(m, dh, v0) or 0
	if gap > limit then
		local _, percent = Physics.band(m, gap, dh, v0)
		return { status = "why", why = { kind = "far", gap = gap, dh = dh, limit = limit, percent = percent } }
	end
	local tf = Physics.airtime(m, dh, v0) or v0 / m.gravity
	local half = m.bodyWidth / 2 + 0.05
	local T = firstClear(world, m, { e1 - u * 0.25, e1 - u * half }, a.pos, a.pos.y)
	local L = firstClear(world, m, { e2 + u * 0.75, e2 + u * half }, b.pos, b.pos.y)
	local D = vector.magnitude(Geometry.flat(L - T))
	if D / tf > m.walkSpeed then
		-- near the limit the body hangs over both edges (the measured overhang)
		T = e1 + u * (m.overhang / 2)
		L = e2 - u * (m.overhang / 2)
		D = vector.magnitude(Geometry.flat(L - T))
	end
	local dir = u
	if vector.dot(Geometry.flat(L - T), u) <= 0 then
		D = 0 -- the landing isn't ahead: jump in place
	elseif D > 1e-6 then
		dir = Geometry.flat(L - T) / D
	end
	-- A plain block floor may be grazed (a ledge's side, as the real character lands it). Any other ref is many
	-- shapes at once (Terrain, a union, a mesh): ignoring it would ignore its walls on the way too.
	local ignore = {}
	if world:isBox(a.ref) then
		table.insert(ignore, a.ref)
	end
	if b.ref ~= a.ref and world:isBox(b.ref) then
		table.insert(ignore, b.ref)
	end
	-- a Blockcast misses what it starts inside (F10), so the start box is checked on its own
	local start = world:clear(bodyCenter(m, T, a.pos.y), vector.create(m.bodyWidth, m.bodyHeight - m.bodyBottom, m.bodyWidth), ignore)
	if start ~= nil then
		return { status = "solid", by = start }
	end
	local hz = world:hazardAt(hazardCenter(m, T, a.pos.y), vector.create(m.bodyWidth, m.bodyHeight + 0.05, m.bodyWidth))
	if hz ~= nil then
		return { status = "hazard", by = hz }
	end
	local solid, hazard = nil, nil
	for _, prof in profiles(D, tf, m.walkSpeed, m.airAccel) do
		local result, by = fly(world, m, ignore, T, dir, a.pos.y, v0, tf, prof)
		if result == "clear" then
			return { status = "ok", profile = prof.index, tf = tf, v0 = v0, L = L }
		elseif result == "solid" then
			solid = solid or by
		else
			hazard = hazard or by
		end
	end
	if hazard ~= nil then
		return { status = "hazard", by = hazard }
	end
	return { status = "solid", by = solid }
end

-- Less than a body width of floor past the landing edge?
local function narrowLanding(
	world: World,
	m: Mover,
	e2: vector,
	u: vector,
	y0: number,
	floorOk: ((Ref) -> boolean)?
): boolean
	local length = 0
	for k = 1, 12 do
		local d = 0.25 * k
		if not floorAt(world, m, e2.x + u.x * d, e2.z + u.z * d, y0, floorOk) then
			break
		end
		length = d
	end
	return length < m.bodyWidth
end

-- Verify a candidate edge: a verified jump or drop with its band and cost, or nil and why not. `floorOk`,
-- when given, says which floors count (besides the two the jump leaves and lands on).
function Arc.check(world: World, m: Mover, scan: Scan, edge: Edge, floorOk: ((Ref) -> boolean)?): (Edge?, Why?)
	local a, b = scan.spots[edge.from], scan.spots[edge.to]
	local dh = b.pos.y - a.pos.y
	local onFloor: ((Ref) -> boolean)? = nil
	if floorOk then
		local only = floorOk
		onFloor = function(ref: Ref): boolean
			return ref == a.ref or ref == b.ref or only(ref)
		end
	end
	local e1, e2, gap, ended1, ended2 = Arc.edges(world, m, a, b, onFloor)
	-- The sweeps ignore both floors (grazing a ledge's side is how the real character lands it), so a floor
	-- that runs on over the other spot is checked here: going up, b's floor overhead; going down, a's floor
	-- under the feet. The body would pass through it.
	if dh > m.stepHeight and not ended2 then
		return nil, { kind = "blocked", by = b.ref }
	elseif dh < -m.stepHeight and not ended1 then
		return nil, { kind = "blocked", by = a.ref }
	end
	local u = toward(a, b)
	local kind: EdgeKind = "jump"
	local v0 = m.jumpSpeed
	if dh < -m.stepHeight then
		local dropLimit = Physics.realLimit(m, dh, 0)
		if dropLimit and gap <= dropLimit then
			kind, v0 = "drop", 0
		end
	end
	if kind == "jump" and v0 <= 0 then
		-- jumping is off (JumpPower or JumpHeight 0): only a walk-off drop crosses
		return nil, { kind = "nojump", gap = gap, dh = dh }
	end
	local try = attempt(world, m, a, b, e1, e2, u, gap, dh, v0)
	local low, under = nil, nil
	if try.status == "solid" and kind == "jump" then
		local blocker = try.by
		local lower: Try? = nil
		for _, f in LOWER do
			local t = attempt(world, m, a, b, e1, e2, u, gap, dh, v0 * math.sqrt(f))
			if t.status == "ok" then
				lower, low, under = t, f, blocker
				break
			end
		end
		if not lower then
			return nil, { kind = "blocked", by = blocker }
		end
		try = lower
	end
	if try.status == "why" then
		return nil, try.why
	elseif try.status == "hazard" then
		return nil, { kind = "hazard", by = try.by }
	elseif try.status == "solid" then
		return nil, { kind = "blocked", by = try.by }
	end
	local used = try.v0 or v0
	local tf = try.tf or 0
	local band: Physics.Band, percent: number = Physics.band(m, gap, dh, used)
	local risk = 0
	if band == "hard" then
		local crew = Physics.crewLine(m, dh, used)
		local limit = Physics.realLimit(m, dh, used) or 1
		local crewPct = if crew
			then 100 * crew / limit
			else 100 * 0.8 * Physics.rise(m, used) / Physics.realRise(m, used)
		risk += 1 + 4 * math.max(0, percent - crewPct) / math.max(1e-6, 100 - crewPct)
	end
	if low then
		risk += 0.5
	end
	if narrowLanding(world, m, e2, u, b.pos.y, onFloor) then
		risk += 1
	end
	local L = try.L or b.pos
	local near = world:hazardAt(
		hazardCenter(m, L, b.pos.y),
		vector.create(m.bodyWidth + 2, m.bodyHeight + 0.05, m.bodyWidth + 2)
	)
	if near ~= nil then
		risk += 0.5
	end
	local out: Edge = {
		from = edge.from,
		to = edge.to,
		kind = kind,
		cost = tf + Graph.JUMP_SETUP + risk,
		verified = true,
		gap = gap,
		dh = dh,
		band = band,
		percent = percent,
		low = low,
		under = under,
		profile = try.profile,
	}
	return out, nil
end

return Arc
