--!strict
-- The follower's controller: each frame it takes what the character is doing (Obs) and answers what the
-- controls should do (Cmd), along a plan's track (Route.Track). It reads no Roblox API, so it runs under the
-- luau CLI against a fake body (plugin/test/follower) and in Studio against the real one.
--
-- A walk segment is followed leg by leg (its points with the straight runs joined), aiming a little ahead on
-- the leg, slower before a sharp turn and, before a take-off, at the jump's planned speed.
local Route = require("../pathfinder/Route")
local Mover = require("../pathfinder/Mover")

type Track = Route.Track
type Segment = Route.Segment
type Mover = Mover.Mover

local Follow = {}

-- pos: the point under the root's centre, at the feet. vel: the root's velocity.
export type Obs = { pos: vector, vel: vector, grounded: boolean, health: number }
-- move: flat, magnitude 0 to 1 (Humanoid:Move); jump: jump on this frame.
export type Cmd = { move: vector, jump: boolean }
export type Outcome = {
	result: "reached" | "fell" | "stuck" | "died" | "timeout",
	segment: number,
	at: vector,
	detail: string?,
}
export type SegmentLog = {
	segment: number,
	move: number,
	result: "done" | "fell" | "stuck" | "died" | "timeout",
	time: number,
	takeoff: number?, -- a jump: the centre's offset past the take-off edge on the jump's frame
	miss: number?, -- a jump or a drop: the flat distance from the planned landing
}
-- frame: the expected frame time (default 0.03 s, a background Studio)
export type Options = { timeout: number, goal: vector, goalRadius: number, frame: number? }

type Leg = { a: vector, dir: vector, len: number } -- flat
type Phase = "walk" | "run" | "air" | "settle" | "final"
export type Follow = {
	track: Track,
	m: Mover,
	opts: Options,
	frame: number,
	seg: number,
	phase: Phase,
	legs: { Leg },
	leg: number,
	t: number, -- seconds since the first step
	segT: number, -- when the current segment began
	worst: number, -- the longest frame seen lately
	log: { SegmentLog },
	out: Outcome?,
}

local LOOK = 1.0 -- how far ahead on a leg the walk aims
local REACH = 0.35 -- a leg's end counts as reached this close to it
local TURN = 0.9 -- legs whose directions' dot is under this meet at a sharp turn
local APPROACH = 2 -- studs before a take-off walked at the jump's planned speed
local STILL: Cmd = { move = vector.zero, jump = false }

local function flat(p: vector): vector
	return vector.create(p.x, 0, p.z)
end

local function unit(p: vector): vector
	local len = vector.magnitude(p)
	return if len > 1e-6 then p / len else vector.zero
end

-- A walk's points as legs: flat, repeated points dropped, straight runs joined.
local function legsOf(points: { vector }): { Leg }
	local legs: { Leg } = {}
	local from = flat(points[1])
	for i = 2, #points do
		local to = flat(points[i])
		local step = to - from
		local len = vector.magnitude(step)
		if len > 1e-3 then
			local dir = step / len
			local last = legs[#legs]
			if last and vector.dot(last.dir, dir) > 0.9999 then
				last.len += len
			else
				table.insert(legs, { a = from, dir = dir, len = len })
			end
			from = to
		end
	end
	return legs
end

-- The magnitude for the last studs before a take-off: the jump's planned speed, never under half speed.
local function approach(m: Mover, s: Segment): number
	return math.clamp((s.speed or m.walkSpeed) / m.walkSpeed, 0.5, 1)
end

local function enter(f: Follow)
	f.segT = f.t
	local s = f.track[f.seg]
	if s == nil then
		f.phase = "final"
	elseif s.kind == "walk" then
		f.phase = "walk"
		f.legs = legsOf(s.points or {})
		f.leg = 1
	else
		f.phase = "run"
	end
end

local function finish(f: Follow, entry: SegmentLog)
	table.insert(f.log, entry)
	f.seg += 1
	enter(f)
end

function Follow.new(track: Track, m: Mover, opts: Options): Follow
	local frame = opts.frame or 0.03
	local f: Follow = {
		track = track,
		m = m,
		opts = opts,
		frame = frame,
		seg = 1,
		phase = "final",
		legs = {},
		leg = 1,
		t = 0,
		segT = 0,
		worst = frame,
		log = {},
		out = nil,
	}
	enter(f)
	return f
end

function Follow.outcome(f: Follow): Outcome?
	return f.out
end

function Follow.log(f: Follow): { SegmentLog }
	return f.log
end

-- One step along a walk segment: the command, or nil when the segment is done.
local function walk(f: Follow, s: Segment, obs: Obs): Cmd?
	local here = flat(obs.pos)
	local leg = f.legs[f.leg]
	if leg == nil then
		return nil
	end
	local u = vector.dot(here - leg.a, leg.dir)
	while u >= leg.len - REACH and f.legs[f.leg + 1] ~= nil do
		f.leg += 1
		leg = f.legs[f.leg]
		u = vector.dot(here - leg.a, leg.dir)
	end
	local nextLeg = f.legs[f.leg + 1]
	if nextLeg == nil and u >= leg.len - REACH then
		return nil
	end
	-- aim LOOK ahead on the leg, running on into the next one
	local along = math.max(u, 0) + LOOK
	local aim = leg.a + leg.dir * math.min(along, leg.len)
	if along > leg.len and nextLeg then
		aim = nextLeg.a + nextLeg.dir * math.min(along - leg.len, nextLeg.len)
	end
	local left = leg.len - u
	local mag = 1
	if nextLeg then
		if left < 1 and vector.dot(leg.dir, nextLeg.dir) < TURN then
			-- a sharp turn: at most a quarter stud a frame
			mag = math.clamp(0.25 / (f.m.walkSpeed * f.worst), 0.3, 1)
		end
	else
		local after = f.track[f.seg + 1]
		if after and after.kind ~= "walk" and left < APPROACH then
			mag = approach(f.m, after)
		end
	end
	return { move = unit(aim - here) * mag, jump = false }
end

-- The run-up of a jump or a drop: along the line through its take-off point, at its planned speed.
local function runUp(f: Follow, s: Segment, obs: Obs): Cmd
	local dir = s.dir or vector.create(1, 0, 0)
	local rel = flat(obs.pos) - flat(s.from or obs.pos)
	local lateral = rel - dir * vector.dot(rel, dir)
	return { move = unit(dir * 1.5 - lateral) * approach(f.m, s), jump = false }
end

-- All segments done: walk to the goal's point; "reached" when standing within its radius.
local function final(f: Follow, obs: Obs): Cmd
	local to = flat(f.opts.goal) - flat(obs.pos)
	local dist = vector.magnitude(to)
	if obs.grounded and dist <= f.opts.goalRadius then
		f.out = { result = "reached", segment = #f.track, at = obs.pos }
		return STILL
	end
	return { move = unit(to) * (if dist < 1 then 0.5 else 1), jump = false }
end

-- One frame: what the controls should do, given what the character is doing. `dt` is the time since the
-- previous step (0 on the first).
function Follow.step(f: Follow, obs: Obs, dt: number): Cmd
	if f.out then
		return STILL
	end
	f.t += dt
	f.worst = math.max(f.frame, dt, f.worst - 0.0005)
	-- a segment may end on the frame the next one's first command is due, so loop over those
	for _ = 1, #f.track + 1 do
		local s = f.track[f.seg]
		if f.phase == "final" or s == nil then
			return final(f, obs)
		elseif f.phase == "walk" then
			local cmd = walk(f, s, obs)
			if cmd then
				return cmd
			end
			finish(f, { segment = f.seg, move = s.move, result = "done", time = f.t - f.segT })
		else
			return runUp(f, s, obs)
		end
	end
	return STILL
end

return Follow
