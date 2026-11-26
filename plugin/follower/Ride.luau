--!strict
-- Riding a moving platform (M4; fact F23). A platform is a part with a flat top that shuttles between two
-- ends. An anchored platform moved by a tween does not carry the character: standing still on it, the character
-- is left behind and falls. Walking toward a point on the platform on every step keeps it there, on a platform
-- that carries (one moved by forces, or with a velocity set) just the same. So a ride is: wait on the floor
-- beside the end the platform comes to, walk on when it is there, hold a point near the edge it will be left
-- over, and walk off onto the floor at the other end when that floor is in reach.
--
-- This module is the ride's logic without the engine: the two ends from positions seen (Ride.path), where to
-- stand beside an end (Ride.docks, on the planner's World, which must not hold the platform itself), and the
-- ride step by step (Ride.new, Ride.step, Ride.outcome), fed with the body and the platform's centre.
local World = require("../pathfinder/World")
local Mover = require("../pathfinder/Mover")

type World = World.World
type Mover = Mover.Mover

local Ride = {}

Ride.MIN_SPAN = 2 -- a part whose centre moved less than this between its ends is not a platform to ride
Ride.OUT = { 0.2, 1.2, 2.2 } -- gaps tried between the platform's edge and the body beside it (F23: 2 was crossed)
Ride.DROP = 4 -- a floor this far under the platform's top is still stepped down onto, and the other way round
local EDGE = 1.25 -- the point held on the platform is this far inside its edge
local BOARD_GAP = 1 -- a platform that leaves while the body is farther than this from its edge is let go
local NEAR = 0.75 -- the platform is "at" an end within this, and a moving one LEAD seconds of its way more
local LEAD = 0.15
local OFF_SLACK = 0.5 -- it walks off from this much farther than the held point is from the floor's point at the end
local LEVEL = 0.6 -- getting off, the platform's top is at most this far under the floor's (and DROP over it)
local FELL = 8 -- under the lowest of the two floors and the platform's ends by this: it fell
local ARRIVE = 1 -- standing within this of the floor's point: the ride is done

export type Path = { a: vector, b: vector, span: number }
-- A standing point beside the platform at one of its ends: the feet's place on a floor, and the flat unit from
-- the platform's centre toward it.
export type Dock = { point: vector, dir: vector, out: number }
export type Obs = { pos: vector, vel: vector, grounded: boolean, health: number }
export type Cmd = { move: vector, jump: boolean }
export type Outcome = { result: "rode" | "failed", detail: string?, at: vector }
export type Options = {
	from: Dock, -- where the body waits, beside the platform's end `a`
	to: Dock, -- where it gets off, beside the end `b`
	a: vector, -- the platform's centre at the end it is boarded at
	b: vector, -- ... and at the end it is left at
	half: vector, -- the platform's half size: x along `right`, y up, z along `back`
	right: vector, -- the platform's flat axes (units)
	back: vector,
	timeout: number, -- seconds for the whole ride, the wait included
}
type Phase = "wait" | "board" | "ride" | "off" | "done"
export type Ride = {
	m: Mover,
	opts: Options,
	phase: Phase,
	t: number,
	last: vector?, -- the platform's centre on the step before
	speed: number, -- the platform's speed, from its last two centres
	out: Outcome?,
}

local function flat(v: vector): vector
	return vector.create(v.x, 0, v.z)
end
local function unit(v: vector): vector
	local n = vector.magnitude(v)
	return if n > 1e-6 then v / n else vector.zero
end

-- The two ends of a part's way, from the positions of its centre seen over time: the two that lie farthest
-- apart (the one farthest from the first seen, and the one farthest from that). nil when it hardly moved.
function Ride.path(samples: { vector }): Path?
	if #samples == 0 then
		return nil
	end
	local first = samples[1]
	local a = first
	for _, p in samples do
		if vector.magnitude(p - first) > vector.magnitude(a - first) then
			a = p
		end
	end
	local b = a
	for _, p in samples do
		if vector.magnitude(p - a) > vector.magnitude(b - a) then
			b = p
		end
	end
	local span = vector.magnitude(b - a)
	if span < Ride.MIN_SPAN then
		return nil
	end
	return { a = a, b = b, span = span }
end

-- Where a body can stand beside the platform when its centre is at `at`: out from each of its four sides (three
-- points along a side, the nearest gap first), on a floor whose top is at most the step height over the
-- platform's top and at most DROP under it, with room for the body. `world` must not hold the platform.
function Ride.docks(world: World, m: Mover, at: vector, half: vector, right: vector, back: vector): { Dock }
	local out: { Dock } = {}
	local top = at.y + half.y
	local body = vector.create(m.bodyWidth, m.bodyHeight - m.bodyBottom, m.bodyWidth)
	type Side = { dir: vector, reach: number, along: vector, width: number }
	local sides: { Side } = {
		{ dir = right, reach = half.x, along = back, width = half.z },
		{ dir = -right, reach = half.x, along = back, width = half.z },
		{ dir = back, reach = half.z, along = right, width = half.x },
		{ dir = -back, reach = half.z, along = right, width = half.x },
	}
	for _, s in sides do
		local dir, reach, along, width = s.dir, s.reach, s.along, s.width
		local found: Dock? = nil
		for _, gap in Ride.OUT do
			for _, slide in { 0, -1, 1 } do
				local shift = slide * math.max(0, width - m.bodyWidth / 2)
				local p = at + dir * (reach + gap + m.bodyWidth / 2) + along * shift
				local hit = world:castDown(vector.create(p.x, top + m.stepHeight + 0.5, p.z), m.stepHeight + 0.5 + Ride.DROP)
				if hit and not hit.water and hit.normal.y > 0.9 then
					local feet = hit.position
					local centre = vector.create(feet.x, feet.y + (m.bodyBottom + m.bodyHeight) / 2, feet.z)
					-- a kill part is looked for over the whole body, down to the feet
					local whole = vector.create(feet.x, feet.y + m.bodyHeight / 2, feet.z)
					local tall = vector.create(m.bodyWidth, m.bodyHeight, m.bodyWidth)
					if world:clear(centre, body) == nil and world:hazardAt(whole, tall) == nil then
						found = { point = feet, dir = unit(flat(feet - at)), out = gap }
						break
					end
				end
			end
			if found then
				break
			end
		end
		if found then
			table.insert(out, found)
		end
	end
	return out
end

function Ride.new(m: Mover, opts: Options): Ride
	return { m = m, opts = opts, phase = "wait", t = 0, last = nil, speed = 0, out = nil }
end

function Ride.outcome(r: Ride): Outcome?
	return r.out
end

-- Is the body over the platform's top (its centre at `plat`), within `slack` of its sides?
local function over(r: Ride, pos: vector, plat: vector, slack: number): boolean
	local o = r.opts
	local d = pos - plat
	return math.abs(vector.dot(d, o.right)) <= o.half.x + slack
		and math.abs(vector.dot(d, o.back)) <= o.half.z + slack
		and pos.y >= plat.y + o.half.y - 0.75
end

-- The point held on the platform: EDGE inside the edge it is left over (the middle of a platform too small).
local function hold(r: Ride, plat: vector): vector
	local o = r.opts
	local dir = o.to.dir
	local reach = math.abs(vector.dot(dir, o.right)) * o.half.x + math.abs(vector.dot(dir, o.back)) * o.half.z
	local p = plat + dir * math.max(0, reach - EDGE)
	return vector.create(p.x, plat.y + o.half.y, p.z)
end

local function toward(obs: Obs, point: vector, full: number): Cmd
	local d = flat(point) - flat(obs.pos)
	local dist = vector.magnitude(d)
	if dist < 0.05 then
		return { move = vector.zero, jump = false }
	end
	return { move = unit(d) * math.min(1, dist / full), jump = false }
end

-- One step: the body as it is, the platform's centre as it is, and the seconds since the step before.
function Ride.step(r: Ride, obs: Obs, plat: vector, dt: number): Cmd
	local o, m = r.opts, r.m
	local still: Cmd = { move = vector.zero, jump = false }
	if r.out then
		return still
	end
	r.t += dt
	if r.last and dt > 1e-4 then
		r.speed = vector.magnitude(plat - r.last) / dt
	end
	local coming = r.last ~= nil and vector.magnitude(plat - o.a) < vector.magnitude(r.last - o.a) - 1e-4
	local going = r.last ~= nil and vector.magnitude(plat - o.b) < vector.magnitude(r.last - o.b) - 1e-4
	local leaving = r.last ~= nil and vector.magnitude(plat - o.a) > vector.magnitude(r.last - o.a) + 1e-4
	r.last = plat
	local top = plat.y + o.half.y
	local lowest = math.min(o.from.point.y, o.to.point.y, o.a.y + o.half.y, o.b.y + o.half.y)
	if obs.health <= 0 then
		r.out = { result = "failed", detail = "died", at = obs.pos }
		return still
	elseif obs.pos.y < lowest - FELL then
		local where = if r.phase == "ride" then "off it" elseif r.phase == "off" then "getting off it" else "getting on it"
		r.out = { result = "failed", detail = "fell " .. where, at = obs.pos }
		return still
	elseif r.t > o.timeout then
		local where = if r.phase == "wait" or r.phase == "board" then "waiting for it" else "on it"
		r.out = { result = "failed", detail = string.format("%.0f s passed %s", r.t, where), at = obs.pos }
		return still
	end

	if r.phase == "wait" or r.phase == "board" then
		local near = vector.magnitude(plat - o.a) <= NEAR + (if coming then r.speed * LEAD else 0)
		local level = top <= obs.pos.y + m.stepHeight and top >= obs.pos.y - Ride.DROP
		if r.phase == "wait" then
			if near and level then
				r.phase = "board"
			else
				return toward(obs, o.from.point, 1)
			end
		end
		if over(r, obs.pos, plat, 0) and obs.grounded then
			r.phase = "ride"
		elseif not over(r, obs.pos, plat, BOARD_GAP) and (leaving or not near) then
			-- it is leaving, or left, without the body: not onto a platform that is leaving, since the gap opens
			-- faster than a body gets going (it fell there once in 20 runs)
			r.phase = "wait"
			return toward(obs, o.from.point, 1)
		else
			return toward(obs, hold(r, plat), 0.5)
		end
	end
	-- how far the held point is from the floor's point when the platform is at its end
	local offReach = vector.magnitude(flat(o.to.point) - flat(hold(r, o.b))) + OFF_SLACK
	if r.phase == "ride" then
		local reach = vector.magnitude(flat(o.to.point) - flat(obs.pos)) <= offReach + (if going then r.speed * LEAD else 0)
		local level = top >= o.to.point.y - LEVEL and top <= o.to.point.y + Ride.DROP
		if reach and level then
			r.phase = "off"
		else
			return toward(obs, hold(r, plat), 1)
		end
	end
	if r.phase == "off" then
		local d = vector.magnitude(flat(o.to.point) - flat(obs.pos))
		if obs.grounded and d <= ARRIVE and math.abs(obs.pos.y - o.to.point.y) <= 1 then
			r.phase = "done"
			r.out = { result = "rode", at = obs.pos }
			return still
		elseif over(r, obs.pos, plat, 0.5) and d > offReach + 2 then
			r.phase = "ride" -- the platform took it away again: the next time round
			return toward(obs, hold(r, plat), 1)
		end
		return toward(obs, o.to.point, 0.5)
	end
	return still
end

return Ride
