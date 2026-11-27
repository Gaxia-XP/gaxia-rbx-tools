--!strict
-- Jump checks: does the real character make a candidate jump (or walk-off drop)? The take-off and landing
-- edges are measured on the floors, the jump is judged against the real limits (Physics), and the body box
-- is flown along the arc under a few horizontal speed profiles, sweeping for solids and touching for hazards.
-- A jump every profile of which hits a solid is flown again as what the real character does under a ceiling
-- (F12): the full jump, cut short where the body top meets it.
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
	under: Ref?, -- far: the ceiling that cut the jump short
	cap: number?, -- ... and the rise it left
	ledge: Physics.Ledge?, -- high: the landing edge's shape, when it was read (above the apex)
}

local ARC_DT = 0.02
local LEDGE_INSET = 0.35 -- behind the landing edge's face: where the column under it is read
local LEDGE_PROBE = vector.create(0.6, 0.02, 0.6)
local LEDGE_DEPTH = 6 -- how far under the top the column is read (a climb's scan reaches about 4.8, F15)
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

-- Is the column at c solid `depth` under `top`?
local function solidAt(world: World, c: vector, top: number, depth: number): boolean
	return world:clear(vector.create(c.x, top - depth, c.z), LEDGE_PROBE) ~= nil
end

-- Is the column at c free of solids from d0 to d1 under `top`?
local function airBetween(world: World, c: vector, top: number, d0: number, d1: number): boolean
	if d1 - d0 <= 0.05 then
		return true
	end
	return world:clear(vector.create(c.x, top - (d0 + d1) / 2, c.z), vector.create(LEDGE_PROBE.x, d1 - d0, LEDGE_PROBE.z)) == nil
end

-- The shape of the landing edge e2 (its top at `top`), jumped at along u from a floor at `floor` (F15), and
-- a thin slab's thickness (to 0.01). The column just behind the face is read from the
-- top down to the take-off floor, at most LEDGE_DEPTH:
--   thin   solid for at most LEDGE_THIN_MAX, then nothing but air;
--   wall   solid for LEDGE_WALL_MIN or more, and nothing but air under its first air;
--   other  everything else: a thicker slab, a slab with something solid under it, an edge with no flat top.
function Arc.ledge(world: World, e2: vector, u: vector, top: number, floor: number): (Physics.Ledge, number?)
	local c = e2 + u * LEDGE_INSET
	local deep = math.min(LEDGE_DEPTH, top - floor - 0.1)
	local thinMax, wallMin = Physics.LEDGE_THIN_MAX, Physics.LEDGE_WALL_MIN
	if not solidAt(world, c, top, 0.05) then
		return "other", nil
	end
	if not solidAt(world, c, top, thinMax + 0.05) then
		local lo, hi = 0.05, thinMax + 0.05
		while hi - lo > 0.02 do
			local mid = (lo + hi) / 2
			if solidAt(world, c, top, mid) then
				lo = mid
			else
				hi = mid
			end
		end
		if airBetween(world, c, top, hi + 0.05, deep) then
			return "thin", lo
		end
		return "other", nil
	end
	if not solidAt(world, c, top, wallMin) then
		return "other", nil
	end
	local d = wallMin + 0.5
	while d < deep do
		if not solidAt(world, c, top, d) then
			return if airBetween(world, c, top, d + 0.05, deep) then "wall" else "other", nil
		end
		d += 0.5
	end
	return "wall", nil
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

-- Where a close up-jump leaves from: back along the jump from the ledge's face (from `start` before it, in
-- quarter studs), the first point with floor to stand on (and a little behind it) and a column the body's
-- height up to the ledge's top, `clear` to each side, free of anything. A body with any part under a ledge
-- doesn't rise at all (F16), so the column is square: the body may stand there turned any way.
local function clearPoint(world: World, m: Mover, a: Spot, e2: vector, u: vector, top: number, start: number, clear: number): vector?
	local lo, hi = a.pos.y + m.bodyBottom, math.max(top, a.pos.y + m.bodyHeight)
	for k = 0, 8 do
		local p = e2 - u * (start + 0.25 * k)
		local at = vector.create(p.x, a.pos.y, p.z)
		if
			floorAt(world, m, at.x, at.z, a.pos.y)
			and floorAt(world, m, at.x - u.x * 0.3, at.z - u.z * 0.3, a.pos.y)
			and world:clear(vector.create(at.x, (lo + hi) / 2, at.z), vector.create(2 * clear, hi - lo, 2 * clear)) == nil
		then
			return at
		end
	end
	return nil
end

type Try = {
	status: "ok" | "why" | "solid" | "hazard",
	why: Why?,
	by: Ref?,
	profile: number?,
	tf: number?,
	v0: number?,
	L: vector?,
	T: vector?,
	cap: number?, -- a jump cut short under a ceiling: the rise it got, what it met, and its limit edge to edge
	under: Ref?,
	limit: number?,
	ledge: Physics.Ledge?, -- above the apex: the landing edge's shape and its bonus over the apex (F15)
	bonus: number?,
	clear: boolean?, -- T is a take-off point clear of the ledge on every side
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
	-- above the apex the landing edge's shape decides how high it can be (F15)
	local shape: Physics.Ledge? = nil
	local bonus: number? = nil
	local close = gap <= Physics.LEDGE_CLOSE
	if dh > Physics.rise(m, v0) and m.ledgeThin ~= nil and m.ledgeOther ~= nil then
		local thick
		shape, thick = Arc.ledge(world, e2, u, b.pos.y, a.pos.y)
		bonus = Physics.ledgeBonus(m, shape :: Physics.Ledge, thick)
	end
	-- A close edge that isn't climbed is jumped at from a step back, clear of it on every side (F15); with no
	-- such point it is reached only to the apex. (The other close up-jumps get their clear take-off point
	-- when a route uses them: Arc.takeoff.)
	local half = m.bodyWidth / 2 + 0.05
	local clearAt: vector? = nil
	if shape == "other" and dh > m.stepHeight and close then
		clearAt = clearPoint(world, m, a, e2, u, b.pos.y, Physics.LEDGE_STAND, Physics.LEDGE_STAND_CLEAR)
		if clearAt == nil then
			bonus = 0
		end
	end
	local realRise = Physics.realRise(m, v0, bonus)
	if dh > realRise then
		return { status = "why", why = { kind = "high", gap = gap, dh = dh, limit = realRise, percent = 100 * dh / realRise, ledge = shape } }
	end
	local limit = Physics.realLimit(m, dh, v0, bonus) or 0
	if gap > limit then
		local _, percent = Physics.band(m, gap, dh, v0, bonus)
		return { status = "why", why = { kind = "far", gap = gap, dh = dh, limit = limit, percent = percent } }
	end
	local tf = Physics.airtime(m, dh, v0) or v0 / m.gravity
	local T: vector = clearAt or firstClear(world, m, { e1 - u * 0.25, e1 - u * half }, a.pos, a.pos.y)
	if clearAt == nil and T == a.pos and dh > m.stepHeight and close then
		-- neither point by the edge is clear (the ledge hangs low over the take-off floor): the nearest point back
		-- along the jump that is, not the spot itself, which may lie far back and make the jump look like a long one
		T = clearPoint(world, m, a, e2, u, b.pos.y, half + 0.05, half) or T
	end
	local L = firstClear(world, m, { e2 + u * 0.75, e2 + u * half }, b.pos, b.pos.y)
	local D = vector.magnitude(Geometry.flat(L - T))
	if D / tf > m.walkSpeed then
		-- near the limit the body hangs over both edges (the measured overhang); over a gap narrower than that, by
		-- as much as leaves the landing ahead of the take-off
		local over = math.min(m.overhang, math.max(0, gap - 0.1)) / 2
		-- Not onto a floor that stands in front of the body: from that take-off point an up-jump close ahead would
		-- have the body against its face (it doesn't rise there, F16) and its landing point in front of the face.
		-- It rises in front of the floor from its own take-off point and lands on the floor (F12, F14); at a low
		-- WalkSpeed those two points need more than the walk speed, and the jump is flown at the walk speed.
		if dh <= m.stepHeight or (not close and over + half < gap) then
			T = e1 + u * over
			L = e2 - u * over
			D = vector.magnitude(Geometry.flat(L - T))
		end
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
	if shape == "thin" then
		-- a climb goes higher than the jump's arc: the body's box in front of the face, from the apex up to
		-- where it stands level with the ledge, must be free
		local p = clearAt or (e2 - u * half)
		local lo = a.pos.y + Physics.rise(m, v0) + m.bodyBottom
		local hi = b.pos.y + m.bodyHeight
		local way = world:clear(vector.create(p.x, (lo + hi) / 2, p.z), vector.create(m.bodyWidth, hi - lo, m.bodyWidth), ignore)
		if way ~= nil then
			return { status = "solid", by = way }
		end
	end
	local solid, hazard = nil, nil
	for _, prof in profiles(D, tf, m.walkSpeed, m.airAccel) do
		local result, by = fly(world, m, ignore, T, dir, a.pos.y, v0, tf, prof)
		if result == "clear" then
			return { status = "ok", profile = prof.index, tf = tf, v0 = v0, L = L, T = T, ledge = shape, bonus = bonus, clear = clearAt ~= nil }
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

-- The full jump under a ceiling (F12), flown step by step at a running take-off: up at v0 until the body top
-- meets a surface it can still slide along (a ceiling; anything else is a wall and blocks), then the bounce
-- down with most of the horizontal speed lost and building up again. The centre takes off at the edge and
-- must come down CAPPED_MARGIN past the landing edge; past that point it holds (it brakes in the air).
local function attemptCapped(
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
	local size = vector.create(m.bodyWidth, m.bodyHeight - m.bodyBottom, m.bodyWidth)
	local hsize = vector.create(m.bodyWidth, m.bodyHeight + 0.05, m.bodyWidth)
	local T = firstClear(world, m, { e1, e1 - u * 0.25 }, a.pos, a.pos.y)
	local L = e2 + u * Physics.CAPPED_MARGIN
	local D = vector.magnitude(Geometry.flat(L - T))
	local dir = u
	if vector.dot(Geometry.flat(L - T), u) <= 0 then
		D = 0
	elseif D > 1e-6 then
		dir = Geometry.flat(L - T) / D
	end
	local ignore = {}
	if world:isBox(a.ref) then
		table.insert(ignore, a.ref)
	end
	if b.ref ~= a.ref and world:isBox(b.ref) then
		table.insert(ignore, b.ref)
	end
	local feet0, land = a.pos.y, a.pos.y + dh
	local g, V = m.gravity, m.walkSpeed
	local feet, vy, h, reach, t = feet0, v0, V, 0, 0
	local cap: number? = nil
	local under: Ref? = nil
	local prev = bodyCenter(m, T, feet0)
	for _ = 1, 600 do
		local dt = ARC_DT
		local nvy = vy - g * dt
		local nfeet = feet + vy * dt - 0.5 * g * dt * dt
		local nh = if cap then math.min(V, h + m.airAccel * dt) else h
		local nreach = reach + (h + nh) / 2 * dt
		if nvy < 0 and feet < land then
			-- cut short below the landing: it can only fall from here
			return { status = "solid", by = under }
		end
		local landed = nvy < 0 and nfeet <= land
		if landed then
			local f = math.clamp((feet - land) / math.max(1e-6, feet - nfeet), 0, 1)
			nfeet, nreach, dt = land, reach + (nreach - reach) * f, dt * f
		end
		local p = T + dir * math.min(D, nreach)
		local c = bodyCenter(m, p, nfeet)
		local hit = world:sweep(prev, size, c - prev, ignore)
		if hit then
			local flatStep = vector.create(c.x - prev.x, 0, c.z - prev.z)
			local slides = vector.magnitude(flatStep) < 1e-6 or world:sweep(prev, size, flatStep, ignore) == nil
			if cap ~= nil or vy <= 0 or not slides then
				return { status = "solid", by = hit.ref }
			end
			-- the ceiling: how much of this step's rise is free, to 0.05
			local lo, hi = 0, nfeet - feet
			local at = T + dir * math.min(D, reach)
			while hi - lo > 0.05 do
				local mid = (lo + hi) / 2
				if world:clear(bodyCenter(m, at, feet + mid), size, ignore) == nil then
					lo = mid
				else
					hi = mid
				end
			end
			local part = lo / math.max(1e-6, nfeet - feet)
			cap, under = feet + lo - feet0, hit.ref
			vy = -Physics.CEILING_BOUNCE * math.max(0, vy - g * dt * part)
			reach += h * dt * part
			h *= Physics.CEILING_KEEP
			feet += lo
			t += dt * part
			prev = bodyCenter(m, T + dir * math.min(D, reach), feet)
		else
			local hz = world:hazardAt(hazardCenter(m, p, nfeet), hsize)
			if hz then
				return { status = "hazard", by = hz }
			end
			feet, vy, h, reach, t, prev = nfeet, nvy, nh, nreach, t + dt, c
			if landed then
				break
			end
		end
	end
	if cap == nil or under == nil or feet > land + 1e-6 then
		return { status = "solid", by = under }
	end
	local limit = math.max(0, gap + (reach - D))
	if reach + 1e-6 < D then
		return {
			status = "why",
			why = { kind = "far", gap = gap, dh = dh, limit = limit, percent = 100 * gap / math.max(limit, 1e-6), under = under, cap = cap },
		}
	end
	return { status = "ok", tf = t, v0 = v0, L = L, T = T, cap = cap, under = under, limit = limit }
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
	if dh > m.stepHeight and not ended1 then
		-- b's floor hangs over a's, which runs on under it: the jump leaves from in front of b's face, so the
		-- face is its take-off edge (from under the ledge the body would meet it rising)
		e1 = vector.create(e2.x, a.pos.y, e2.z)
		gap = 0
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
	if try.status == "solid" and kind == "jump" then
		local blocker = try.by
		try = attemptCapped(world, m, a, b, e1, e2, u, gap, dh, v0)
		if try.status == "solid" then
			return nil, { kind = "blocked", by = try.by or blocker }
		end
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
	local bonus = try.bonus
	local band: Physics.Band, percent: number = Physics.band(m, gap, dh, used, bonus)
	local low: number? = nil
	local cap, capLimit = try.cap, try.limit
	local risk = 0
	if cap and capLimit then
		-- under a ceiling the limit is the cut-short jump's; the Crew line stays 80 % of it
		low = cap / Physics.rise(m, used)
		percent = 100 * gap / math.max(capLimit, 1e-6)
		if percent <= 80 then
			band = "safe"
		else
			band = "hard"
			risk += 1 + 4 * (percent - 80) / 20
		end
	elseif band == "hard" then
		local crew = Physics.crewLine(m, dh, used)
		local limit = Physics.realLimit(m, dh, used, bonus) or 1
		local crewPct = if crew
			then 100 * crew / limit
			else 100 * 0.8 * Physics.rise(m, used) / Physics.realRise(m, used, bonus)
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
		cap = cap,
		under = try.under,
		profile = try.profile,
		ledge = try.ledge,
		bonus = bonus,
		clear = if try.clear then true else nil,
		e2 = e2,
		T = try.T or a.pos,
		L = L,
		e1 = e1,
		tf = tf,
	}
	return out, nil
end

-- The take-off point of a verified close up-jump, for a route that uses it: clear of the ledge on every side
-- (a body with any part under a ledge doesn't rise, F16). nil when the jump isn't one that rises in front of
-- its ledge, when the check already chose its point (an edge that isn't climbed), or when there is no such
-- point (the jump then leaves from the edge's own T).
function Arc.takeoff(world: World, m: Mover, a: Spot, b: Spot, edge: Edge): vector?
	local e2 = edge.e2
	if edge.kind ~= "jump" or edge.clear or e2 == nil or (edge.dh or 0) <= m.stepHeight or (edge.gap or math.huge) > Physics.LEDGE_CLOSE then
		return nil
	end
	local half = m.bodyWidth / 2 + 0.05
	return clearPoint(world, m, a, e2, (toward(a, b)), b.pos.y, half + 0.05, half)
end

return Arc
