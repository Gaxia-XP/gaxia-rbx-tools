--!strict
-- The follower's controller: each frame it takes what the character is doing (Obs) and answers what the
-- controls should do (Cmd), along a plan's track (Route.Track). It reads no Roblox API, so it runs under the
-- luau CLI against a fake body (plugin/test/follower) and in Studio against the real one.
--
-- A walk segment is followed leg by leg (its points with the straight runs joined), aiming a little ahead on
-- the leg, slower before a sharp turn and, before a take-off, at the jump's planned speed.
--
-- A jump: run up along the line through the take-off point. The body still stands with its centre up to half a
-- stud past the edge, at every speed, and a jump keeps the speed the body has (F17). The jump is commanded on
-- the first frame inside that window, and the frames before it are walked no faster than keeps the longest
-- recent frame inside it; a body that would have to slow more than the air can give back jumps early instead,
-- at the speed it has (not a jump that rises onto its floor). A jump near the limit needs every stud: when
-- frames are short or come evenly it is run flat out and commanded as late as the body still stands (with long
-- even frames, one frame is walked slower so that the last one, at full speed, ends deep in the window), and it
-- is flown flat out. An up-jump onto a floor close ahead leaves before the body is under it. In the air, steer
-- at the speed that reaches the landing point in the planned time left, so a short jump brakes and a long one
-- runs flat out; stand still for a frame after landing. A drop is the same without the jump.
--
-- A run ends when the character stands at the goal ("reached"), or: its health is 0 ("died"); it is more than
-- FELL studs under the segment's lowest floor ("fell"); it has moved less than a stud in STUCK seconds
-- ("stuck"); or the timeout has passed ("timeout"). The outcome carries the segment and the spot.
local Route = require("../pathfinder/Route")
local Mover = require("../pathfinder/Mover")
local Geometry = require("../pathfinder/Geometry")
local Physics = require("../pathfinder/Physics")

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
	-- a jump whose body walked off the take-off edge before the jump could be commanded: the length of the frame
	-- that carried it off, in seconds
	walkedOff: number?,
}
export type SegmentLog = {
	segment: number,
	move: number,
	result: "done" | "fell" | "stuck" | "died" | "timeout",
	time: number,
	takeoff: number?, -- a jump: the centre's offset past the take-off edge on the jump's frame
	speed: number?, -- ... and its horizontal speed then
	miss: number?, -- a jump or a drop: the flat distance from the planned landing
}
-- frame: the expected frame time (default 0.03 s, a background Studio); lag: the frames between a jump's command
-- and the jump (default 0: in Studio ChangeState(Jumping) jumps at once). goal: the point to walk to at the end;
-- goalBox: the goal's box, when it is a part or a model. The character is at the goal by the planner's own rule:
-- its standing body overlaps the box widened by half a stud, or, for a point, it stands within goalRadius beside
-- it and 6 studs above or below.
export type Options = {
	timeout: number,
	goal: vector,
	goalRadius: number,
	goalBox: Geometry.Box?,
	frame: number?,
	lag: number?,
	frames: { number }?, -- the frames seen just before the first step (the client's wait for even frames)
}

type Leg = { a: vector, dir: vector, len: number } -- flat
type Phase = "walk" | "run" | "launch" | "air" | "settle" | "final"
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
	worst: number, -- the longest of the last FRAMES frames (2.5 expected frames until a few have been seen)
	best: number, -- the shortest of them (half an expected frame until then)
	frames: { number },
	frameAt: number,
	own: number, -- the frames that count as seen for the longest one: its own steps', and a wait's that was even at once
	airT: number, -- seconds in the air on this jump or drop
	launchT: number, -- when the jump was commanded
	takeoff: number?, -- the centre's offset past the edge, last seen standing after the command
	speed: number?, -- the horizontal speed then
	miss: number?,
	wasAir: boolean, -- the character has been seen off the ground on this jump or drop
	dt: number, -- the length of the frame before this step
	walkedOff: number?, -- a jump: the frame that carried the body off its floor before the jump was commanded
	pushed: boolean, -- an up-jump: it has started to push at the ledge's edge (it never waits again)
	lastPoint: vector?, -- where the track ends: the spot the planner found at the goal
	anchor: vector?, -- where the character last was a stud from its previous anchor, and when
	anchorT: number,
	log: { SegmentLog },
	out: Outcome?,
}

local LOOK = 1.0 -- how far ahead on a leg the walk aims
local REACH = 0.35 -- a leg's end counts as reached this close to it
local TURN = 0.9 -- legs whose directions' dot is under this meet at a sharp turn
local APPROACH = 2 -- studs before a take-off walked at the jump's planned speed
local ALIGNED = 0.75 -- a jump is commanded only this close to its line
local FELL = 3 -- studs under the segment's lowest floor
local STUCK = 3 -- seconds without a stud of movement
local LANDED = 1.5 -- a landing this far above or below the planned one is a failed jump
local FRAMES = 45 -- the frames the longest recent frame is taken from (about 1.5 s)
local FRAMES_MIN = 12 -- before this many frames, the longest is assumed (2.5 expected frames)
-- An edge that isn't climbed (F15: a slab 1.3 to 2.75 thick, a thin one with something solid under it) traps a
-- character that faces it from under 1.3 studs. A close one is jumped at from a step back:
local STAND_TAKEOFF = 1.8 -- the latest take-off's distance before its face (the planner's point, when it gives one),
local STAND_HOLD = 1.5 -- where the body holds while it rises (0.3 past the planner's point),
local STAND_UNDER = 1.85 -- and how far under the edge's top its feet are when it moves in.
local ALIGNED_CLOSE = 0.25 -- a jump that rises in front of a ledge is commanded only this close to its line
local STAND = 0.5 -- the body still stands with its centre this far past an edge, at every speed (F17)
local GROUND_ACCEL = 500 -- studs/s^2: what the ground is taken to change the body's speed by (F17 c: a pick)
local EVEN_FRAMES = 8 -- the frames it takes to tell whether frames come evenly
local EVEN = 1.6 -- they do when the long one among them is at most this many times their median
local FLAT_FRAME = 0.025 -- frames are short when 1.25 x that frame is at most this (seconds): the bench's Studio
local AT_SPEED = 0.8 -- a flat-out jump is commanded only at this much of its speed along its line, or more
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

-- The usual frame lately, a long one, whether frames are short, and whether they come evenly. The usual one is the
-- middle of the recent frames: the mean of the two middle ones, as Follow.even takes it, and with an odd count
-- the mean of the two beside the middle one (frames of two lengths in turn, 30 and 50 ms, then have one usual
-- frame, 40, however many were seen). A long one is the frame only one in ten of them outlasts, plus as much
-- again as that lies over the usual one (and a tenth at least): a hitch, or two, is in neither. They are short
-- when 1.25 x that frame is at most 25 ms, and come evenly when it is at most 1.6 x the usual one. Before three
-- frames have been seen: the expected frame, 2.5 x it, and neither.
local function usualFrames(f: Follow): (number, number, boolean, boolean)
	local n = #f.frames
	if n < 3 then
		return f.frame, 2.5 * f.frame, false, false
	end
	local sorted = table.clone(f.frames)
	table.sort(sorted)
	local usual, often = (sorted[n // 2] + sorted[n - n // 2 + 1]) / 2, sorted[math.ceil(0.9 * n)]
	return usual, math.max(1.1 * often, 2 * often - usual), 1.25 * often <= FLAT_FRAME, often <= EVEN * usual
end

-- The longest and the shortest frame to size a walk for, from the recent frames: a third over the longest seen
-- (the next long frame may be longer still), never under the expected frame; 0.8 x the shortest. Until
-- FRAMES_MIN frames count as seen, the longest is assumed.
local function measure(f: Follow)
	if f.own >= FRAMES_MIN then
		f.worst = math.max(f.frame, 1.3 * math.max(table.unpack(f.frames)))
		f.best = math.max(0.004, 0.8 * math.min(table.unpack(f.frames)))
	elseif #f.frames > 0 then
		f.worst = math.max(f.worst, math.max(table.unpack(f.frames)))
	end
end

-- The fastest the body may be told to walk so that a frame of `span` seconds ends within `room` studs, when it
-- moves at `now` studs/s. Slowing down takes distance too; with the ground taken to change the speed at
-- GROUND_ACCEL (F17 c saw 125 to 930 studs/s^2, more the farther off the command): room = pace x span +
-- (now - pace)^2 / (2 x GROUND_ACCEL).
local function paced(now: number, room: number, span: number): number
	if now * span <= room then
		return room / span
	end
	local most = GROUND_ACCEL * span
	return math.max(0, now - (most - math.sqrt(math.max(0, most * most - 2 * GROUND_ACCEL * (now * span - room)))))
end

-- A jump the planner put at the limit: its take-off point lies past the floor's edge and its landing point
-- short of the other one (the body's overhang, F11). It is run and flown flat out, and lands by the body's
-- reach.
local function flatOut(s: Segment): boolean
	local from, edge, dir = s.from, s.edge, s.dir
	return from ~= nil and edge ~= nil and dir ~= nil and vector.dot(flat(from) - flat(edge), dir) > 0.05
end

-- An up-jump at a close edge that isn't climbed: taken from a step back.
local function standsBack(s: Segment): boolean
	return s.ledge == "other" and (s.gap or math.huge) <= Physics.LEDGE_CLOSE
end

-- The magnitude for the last studs before a take-off: the jump's planned speed, never under half speed.
local function approach(m: Mover, s: Segment): number
	-- a jump under a ceiling is planned at full speed up to the ceiling (Arc)
	if flatOut(s) or s.cap ~= nil then
		return 1
	end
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
		f.airT, f.takeoff, f.miss, f.wasAir, f.pushed, f.walkedOff = 0, nil, nil, false, false, nil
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
		-- until frames have been seen, expect one 2.5 times the usual (M0: 76 ms against 30)
		worst = frame * 2.5,
		best = frame * 0.5,
		frames = {},
		frameAt = 0,
		own = 0,
		airT = 0,
		launchT = 0,
		takeoff = nil,
		speed = nil,
		miss = nil,
		wasAir = false,
		dt = 0,
		walkedOff = nil,
		pushed = false,
		lastPoint = nil,
		anchor = nil,
		anchorT = 0,
		log = {},
		out = nil,
	}
	local tail = track[#track]
	if tail then
		local points = tail.points
		f.lastPoint = if points then points[#points] else tail.to
	end
	-- Of the frames seen before the first step, the newest EVEN_FRAMES: the stretch that ended the client's wait
	-- (or its last frames, when it timed out). They say what frames are like now, so a first jump near the limit
	-- is sized from them; on a Play test's first run the ones before them were its start-up's (60 to 140 ms),
	-- and frames like those don't come again. They also count for the longest frame when the wait needed no
	-- more than them: a stretch that had to be waited for is the evenest of many, and says little about how long
	-- a frame can get.
	local seen = opts.frames or {}
	for i = math.max(1, #seen - EVEN_FRAMES + 1), #seen do
		table.insert(f.frames, seen[i])
	end
	f.frameAt = #f.frames
	f.own = if #seen == EVEN_FRAMES then EVEN_FRAMES else 0
	measure(f)
	enter(f)
	return f
end

function Follow.outcome(f: Follow): Outcome?
	return f.out
end

function Follow.log(f: Follow): { SegmentLog }
	return f.log
end

-- The shortest, mean and longest of the recent frames, in seconds; nil before any frame.
function Follow.frames(f: Follow): { min: number, mean: number, max: number }?
	if #f.frames == 0 then
		return nil
	end
	local sum = 0
	for _, dt in f.frames do
		sum += dt
	end
	return { min = math.min(table.unpack(f.frames)), mean = sum / #f.frames, max = math.max(table.unpack(f.frames)) }
end

-- Have the last frames come evenly: eight in a row, none longer than 1.6 x their median? A Play test's first
-- moments stutter, and a take-off can't be placed with frames like that (F17): the drive waits for this.
function Follow.even(frames: { number }): boolean
	local n = #frames
	if n < EVEN_FRAMES then
		return false
	end
	local last = table.move(frames, n - EVEN_FRAMES + 1, n, 1, {})
	table.sort(last)
	return last[EVEN_FRAMES] <= EVEN * (last[EVEN_FRAMES // 2] + last[EVEN_FRAMES // 2 + 1]) / 2
end

-- One step along a walk segment: the command, or nil when the segment is done.
local function walk(f: Follow, obs: Obs): Cmd?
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
	-- Before a jump, the run-up takes over as soon as one more frame could carry the body to this walk's end (and
	-- the body is by the jump's line): the run-up's frames are sized for the take-off, a walk's are not, and with
	-- long frames a fast body would walk through the whole take-off window between two of them.
	local after = f.track[f.seg + 1]
	if nextLeg == nil and after and after.kind == "jump" then
		local from, dir = after.from, after.dir
		local speed = math.max(vector.magnitude(flat(obs.vel)), f.m.walkSpeed * approach(f.m, after))
		if from and dir and leg.len - u <= REACH + speed * f.worst then
			local rel = here - flat(from)
			if vector.magnitude(rel - dir * vector.dot(rel, dir)) <= (if after.clear then ALIGNED_CLOSE else ALIGNED) then
				return nil
			end
		end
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
	elseif after and after.kind ~= "walk" and left < APPROACH then
		mag = approach(f.m, after)
	end
	return { move = unit(aim - here) * mag, jump = false }
end

-- The run-up of a jump or a drop: along the line through its take-off point, at its planned speed; the jump's
-- command (or, for a drop, the walk off the edge).
local function runUp(f: Follow, s: Segment, obs: Obs): Cmd
	local m = f.m
	local dir = s.dir or vector.create(1, 0, 0)
	local here = flat(obs.pos)
	local rel = here - flat(s.from or obs.pos)
	local lateral = rel - dir * vector.dot(rel, dir)
	local off = vector.dot(here - flat(s.edge or s.from or obs.pos), dir)
	if not obs.grounded then
		-- off its floor: a drop's fall, or a jump that had no time to be commanded. Past the edge it has walked off
		-- it (the outcome then says so, and on what frame); before the edge something else took it off its floor
		f.phase = "air"
		if s.kind == "jump" and off > 0 then
			f.walkedOff = f.dt
		end
		return { move = dir * approach(m, s), jump = false }
	end
	f.takeoff, f.speed = off, vector.magnitude(flat(obs.vel))
	local speed = m.walkSpeed * approach(m, s)
	local lag = f.opts.lag or 0
	-- A jump near the limit needs every stud. It keeps the speed the body has and counts from where the centre
	-- leaves (F17). So, when frames are short or come evenly, its run is flat out, and it is commanded on the first
	-- frame from which one more long frame (and the lag's) could carry the centre past where it still stands: from
	-- `launchAt` on. With long uneven frames no frame can be relied on to end there: the older sizing below keeps
	-- the longest of them inside the window, at the price of speed. Which it is, is asked on every frame, from all
	-- the frames seen by then. (With a jump a frame after its command, the fake's test mode, flat out only on short
	-- frames: the lag doubles the frame.)
	local limitJump = s.kind == "jump" and flatOut(s)
	local usual, long, short, even = 0, 0, false, false
	if limitJump then
		usual, long, short, even = usualFrames(f)
	end
	local flatly = limitJump and (short or (even and lag == 0))
	local launchAt = STAND - speed * long * (1 + lag)
	if vector.magnitude(lateral) > (if s.clear then ALIGNED_CLOSE else ALIGNED) then
		-- beside the line: go to a point on it a stud behind the take-off first; for a jump near the limit (its
		-- take-off point lies past the edge), a stud behind the edge and where it is commanded from, and the
		-- distance it takes to be at full speed again
		local fromOff = vector.dot(flat(s.from or obs.pos) - flat(s.edge or s.from or obs.pos), dir)
		local behind = fromOff - 1
		if limitJump then
			behind = math.min(0, if flatly then launchAt else 0) - 1 - speed * speed / (2 * GROUND_ACCEL)
		end
		local to = flat(s.from or obs.pos) + dir * (behind - fromOff) - here
		return { move = unit(to) * (if vector.magnitude(to) < 1 then 0.5 else 1), jump = false }
	end
	local steer = unit(dir * 1.5 - lateral)
	if s.kind == "drop" then
		return { move = steer * (speed / m.walkSpeed), jump = false }
	end
	-- A jump keeps the speed the body has (F17). One that still moves away from its landing (it stepped back to
	-- the take-off) would drift on in the air: it is turned around on the ground first.
	local now = vector.dot(flat(obs.vel), dir)
	local turned = now >= -1
	-- (a body that is at its launch point but not at speed along its line, after a turn or a start by the edge,
	-- would be thrown off sideways or fall short: the sizing below takes that frame)
	if flatly and off >= launchAt and now >= AT_SPEED * speed then
		f.phase = "launch"
		f.launchT = f.t
		return { move = steer, jump = true }
	elseif flatly and off < launchAt then
		-- With frames that carry the body most of the window's width each (a background Studio's), the frame before
		-- the last ends just short of `launchAt` when it can (sized for a long frame, so it never passes it): the
		-- last one, at full speed again, then ends deep in the window. It is walked only as slowly as a short frame
		-- wins back (with the ground taken to give the speed back at GROUND_ACCEL). Shorter frames end close enough
		-- to the edge as they are.
		local walkAt = speed
		local room = launchAt - 0.1 * usual * speed - off
		-- (not when even braking through the whole frame would carry it past that point: it then runs on)
		local least = now * long - GROUND_ACCEL * long * long / 2
		if lag == 0 and usual * speed >= 0.75 * STAND and room > 0.25 * usual * speed and least <= room then
			local slow = paced(now, room, long)
			if slow < speed and slow >= 0.9 * speed - GROUND_ACCEL * 0.8 * usual then
				walkAt = slow
			end
		end
		return { move = steer * (walkAt / m.walkSpeed), jump = false }
	end
	-- The jump happens `lag` frames after its command: between lagMin and lagMax seconds on. Walk no faster
	-- than lets one more frame like the longest lately, and that lag after it, keep the centre inside the
	-- window (slowing down takes distance too: `paced`); command the jump on the first frame from which it
	-- happens inside it, or before it when the pace would cost too much (below). The window ends 0.05 short of
	-- where the body still stands.
	local lagMax, lagMin = lag * f.worst, lag * f.frame * 0.6
	local tmin, tmax = 0, STAND - 0.05
	-- An up-jump onto a floor close ahead: the body must leave before it is under that floor or against its
	-- face (it would meet it rising, F12). The planner's landing point lies 0.75 inside the landing edge.
	local from, to, edge = s.from, s.to, s.edge
	if (s.dh or 0) > 0.5 and from and to and edge and vector.dot(flat(from) - flat(edge), dir) <= 0.05 then
		local gap = s.gap or (vector.dot(flat(to) - flat(edge), dir) - 0.75)
		-- the planner's take-off point is clear of the ledge on every side (a body with a shoulder under a
		-- ledge doesn't rise, F16): the latest point to leave from. Without one, by the gap.
		local near = if s.clear
			then vector.dot(flat(from) - flat(edge), dir)
			else gap - (if standsBack(s) then STAND_TAKEOFF else m.bodyWidth / 2 + 0.1)
		if near < tmax then
			tmax = near
			tmin = math.min(tmin, tmax - 0.5)
			if off > tmax + 0.05 then
				-- too close to the ledge to take off: back along the line first
				local back = flat(edge) + dir * (tmax - 0.2) - here
				return { move = unit(back) * 0.5, jump = false }
			end
			-- and the frame it jumps on, with the drift after it (its speed then dies away at the air
			-- acceleration), must not carry it there either: v w + v^2 / (2 a) <= the room left
			local room = math.max(0, near - off)
			local w, acc = f.worst, m.airAccel
			speed = math.min(speed, acc * (math.sqrt(w * w + 2 * room / acc) - w))
		end
	end
	local room = math.max(0, tmax - off)
	local span = f.worst + lagMax
	local walkAt = math.min(speed, paced(math.max(0, now), room, span))
	-- A body whose pace would drop under `speed - airAccel x span` jumps now, before the window, at the speed it
	-- has. Slowing by a stud/s keeps `span` studs of the window, and costs the jump the studs the air takes to
	-- give that speed back, (speed - pace) / airAccel (F3): under that pace slowing costs more reach than it keeps.
	-- Without this, a body sized for long frames that no longer come crawls to the edge, and a fast body with
	-- frames too long to be kept inside the window walks through it (the review and its second check). Only while
	-- the body moves along its line (one still turning onto it is paced, and turns), and only for a jump that does
	-- not rise onto its floor: one that does must leave from where it was planned to, or it meets the floor's face
	-- (and at a close ledge it would drift under it).
	local across = vector.magnitude(flat(obs.vel) - dir * now)
	local level = (s.dh or 0) <= 0.5 and tmax == STAND - 0.05
	local costly = level and lag == 0 and walkAt < now and walkAt < speed - m.airAccel * span and across <= 0.5 * now
	if (off + walkAt * lagMin >= tmin or costly) and turned then
		f.phase = "launch"
		f.launchT = f.t
		-- with no lag the jump is now; with one, walk the lag inside the window
		local during = if lagMax > 0 then math.min(speed, room / lagMax) else speed
		return { move = steer * (during / m.walkSpeed), jump = true }
	end
	if lag == 0 then
		-- The launch pad: the offsets from which one frame at full speed ends inside the window, whatever
		-- its length among the recent ones. On it, run flat out; before it, walk no faster than ends on it;
		-- with frames too uneven for a pad (or past it), keep the longest frame inside the window.
		local lo, hi = tmin - speed * f.best, tmax - speed * f.worst
		if lo <= hi and off >= lo and off <= hi then
			walkAt = speed
		elseif lo <= hi and off < lo then
			walkAt = math.min(speed, paced(math.max(0, now), hi - off, f.worst))
		end
	end
	return { move = steer * (walkAt / m.walkSpeed), jump = false }
end

-- Between the jump's command and the jump: hold the heading at the jump's speed, because the jump happens at
-- the start of one of these frames and keeps the speed the body has then. Command it again if it hasn't
-- happened after 3 expected frames and the body still stands.
local function launch(f: Follow, s: Segment, obs: Obs): Cmd
	local m = f.m
	local dir = s.dir or vector.create(1, 0, 0)
	-- off the ground, or rising while the floor signal still says it stands (FloorMaterial lags a take-off)
	if not obs.grounded or obs.vel.y > 2 then
		f.phase = "air"
		-- an up-jump rises in front of its floor first (air): a frame of full speed here could carry it under
		local up = (s.dh or 0) > 0.5 and s.edge ~= nil and not flatOut(s)
		return { move = if up then vector.zero else dir, jump = false }
	end
	local off = vector.dot(flat(obs.pos) - flat(s.edge or s.from or obs.pos), dir)
	f.takeoff, f.speed = off, vector.magnitude(flat(obs.vel))
	local again = f.t - f.launchT > 3 * f.frame
	if again then
		f.launchT = f.t
	end
	return { move = dir * approach(m, s), jump = again }
end

-- In the air: the speed that reaches the landing point in the planned time left. nil when it has landed.
local function air(f: Follow, s: Segment, obs: Obs, dt: number): Cmd?
	local m = f.m
	f.airT += dt
	local dir = s.dir or vector.create(1, 0, 0)
	local to = flat(s.to or obs.pos)
	-- landed: standing and no longer moving up or down, after having been off the ground (or, if the floor
	-- signal never dropped, well past the planned airtime)
	f.wasAir = f.wasAir or not obs.grounded
	if obs.grounded and math.abs(obs.vel.y) <= 2 and f.airT > 0.05 and (f.wasAir or f.airT > (s.airtime or 0) + 0.3) then
		f.miss = vector.magnitude(to - flat(obs.pos))
		return nil
	end
	-- An up-jump onto a floor close ahead: rise in front of it without going under it, and once the body's top
	-- is over the floor's top push at its edge. The Humanoid climbs an edge it pushes at (F14: straight up at
	-- 0.7 x WalkSpeed, then onto the floor), and lets go of it when the push stops: so from here on the
	-- command never points away from the edge.
	local edge = s.edge
	if (s.dh or 0) > 0.5 and edge and not flatOut(s) then
		local here = flat(obs.pos)
		local off = vector.dot(here - flat(edge), dir)
		local gap = s.gap or (vector.dot(to - flat(edge), dir) - 0.75)
		local stand = standsBack(s)
		local from = s.from
		local hold = if s.clear and from
			then vector.dot(flat(from) - flat(edge), dir) + (if stand then STAND_TAKEOFF - STAND_HOLD else 0.05)
			else gap - (if stand then STAND_HOLD else m.bodyWidth / 2 + 0.05)
		local landing = s.to
		-- it waits for its top to be over the floor's top; at an edge that isn't climbed, out of that edge's
		-- reach and until its feet are nearly level with the top
		local wait = not f.pushed
			and landing ~= nil
			and (if stand then obs.pos.y < landing.y - STAND_UNDER else obs.pos.y + m.bodyHeight < landing.y + 0.1)
		if wait then
			local back = math.clamp((hold - off) / math.max(f.worst, 1e-3), -m.walkSpeed, 0)
			return { move = dir * (back / m.walkSpeed), jump = false }
		end
		f.pushed = true
		return { move = unit(to - here), jump = false }
	end
	-- a jump at the limit lands by the body's reach, short of its landing point: don't brake for it
	local aim = if flatOut(s) then to + dir * 4 else to
	local left = math.max(0.05, (s.airtime or 0) - f.airT)
	local want = (aim - flat(obs.pos)) / left
	local speed = vector.magnitude(want)
	if speed > m.walkSpeed then
		want = want / speed * m.walkSpeed
	end
	return { move = want / m.walkSpeed, jump = false }
end

-- Is the character at the goal? The planner's rule for a spot (Pathfinder's isGoal).
local function atGoal(f: Follow, obs: Obs): boolean
	local m, box = f.m, f.opts.goalBox
	if box then
		local body = Geometry.box(
			vector.create(obs.pos.x, obs.pos.y + m.bodyHeight / 2, obs.pos.z),
			vector.create(m.bodyWidth, m.bodyHeight, m.bodyWidth)
		)
		local wide = Geometry.fromAxes(box.center, box.size + vector.create(1, 1, 1), box.right, box.up, box.back)
		return Geometry.overlaps(body, wide)
	end
	local goal = f.opts.goal
	return vector.magnitude(flat(goal) - flat(obs.pos)) <= f.opts.goalRadius and math.abs(obs.pos.y - goal.y) <= 6
end

-- All segments done: "reached" when standing at the goal. Until then walk to where the track ends (the spot
-- the planner found at the goal), in steps no longer than what is left, and only from there to the goal's point.
local function final(f: Follow, obs: Obs): Cmd
	if obs.grounded and atGoal(f, obs) then
		f.out = { result = "reached", segment = #f.track, at = obs.pos }
		return STILL
	end
	local last = f.lastPoint
	local to = flat(f.opts.goal) - flat(obs.pos)
	if last and vector.magnitude(flat(last) - flat(obs.pos)) > 0.03 then
		to = flat(last) - flat(obs.pos)
	end
	local dist = vector.magnitude(to)
	return { move = unit(to) * math.clamp(dist / (f.m.walkSpeed * f.worst), 0.05, 1), jump = false }
end

-- The lowest floor of the segment the character is on (the goal's height once every segment is done).
local function lowest(f: Follow, obs_y: number): number
	local s = f.track[f.seg]
	if s == nil then
		-- past the last segment: the floor the track ends on (a goal may hang over it)
		local last = f.lastPoint
		return if last then last.y else obs_y
	end
	local low = math.huge
	local points = s.points
	if points then
		for _, p in points do
			low = math.min(low, p.y)
		end
	end
	local from, to = s.from, s.to
	if from and to then
		low = math.min(low, from.y, to.y)
	end
	return if low == math.huge then obs_y else low
end

-- Ends the run: the outcome, and the segment's entry in the log.
local function fail(f: Follow, result: "fell" | "stuck" | "died" | "timeout", obs: Obs, detail: string)
	local s = f.track[f.seg]
	if s then
		table.insert(f.log, {
			segment = f.seg,
			move = s.move,
			result = result,
			time = f.t - f.segT,
			takeoff = if s.kind == "jump" then f.takeoff else nil,
			speed = if s.kind == "jump" then f.speed else nil,
		})
	end
	local walkedOff = if s and s.kind == "jump" and result == "fell" then f.walkedOff else nil
	if walkedOff then
		detail ..= string.format("; it walked off the take-off edge before the jump could be commanded (a frame of %d ms)", math.round(walkedOff * 1000))
	end
	f.out = { result = result, segment = math.min(f.seg, #f.track), at = obs.pos, detail = detail, walkedOff = walkedOff }
end

-- The watchers; true when one ended the run.
local function watch(f: Follow, obs: Obs): boolean
	if obs.health <= 0 then
		fail(f, "died", obs, "its health is 0")
	elseif f.t >= f.opts.timeout then
		fail(f, "timeout", obs, string.format("the %g s timeout passed", f.opts.timeout))
	elseif obs.pos.y < lowest(f, obs.pos.y) - FELL then
		fail(f, "fell", obs, string.format("%.1f studs under the floor", lowest(f, obs.pos.y) - obs.pos.y))
	else
		local anchor = f.anchor
		if anchor == nil or vector.magnitude(obs.pos - anchor) >= 1 then
			f.anchor, f.anchorT = obs.pos, f.t
		elseif f.t - f.anchorT >= STUCK then
			fail(f, "stuck", obs, string.format("less than a stud of movement in %d s", STUCK))
		end
	end
	return f.out ~= nil
end

-- One frame: what the controls should do, given what the character is doing. `dt` is the time since the
-- previous step (0 on the first).
function Follow.step(f: Follow, obs: Obs, dt: number): Cmd
	if f.out then
		return STILL
	end
	f.t += dt
	f.dt = dt
	-- the longest of the last FRAMES frames: on a steady machine nothing is slowed for frames that don't come
	if dt > 0 then
		f.frameAt = f.frameAt % FRAMES + 1
		f.frames[f.frameAt] = dt
		f.own += 1
		measure(f)
	end
	-- standing at the goal counts before any watcher (the goal may be the first thing reached)
	if f.track[f.seg] ~= nil and watch(f, obs) then
		return STILL
	end
	-- a segment may end on the frame the next one's first command is due, so loop over those
	for _ = 1, #f.track + 1 do
		local s = f.track[f.seg]
		if f.phase == "final" or s == nil then
			local cmd = final(f, obs)
			if f.out == nil then
				watch(f, obs)
			end
			return if f.out then STILL else cmd
		elseif f.phase == "walk" then
			local cmd = walk(f, obs)
			if cmd then
				return cmd
			end
			finish(f, { segment = f.seg, move = s.move, result = "done", time = f.t - f.segT })
		elseif f.phase == "run" then
			return runUp(f, s, obs)
		elseif f.phase == "launch" then
			return launch(f, s, obs)
		elseif f.phase == "air" then
			local cmd = air(f, s, obs, dt)
			if cmd then
				return cmd
			end
			-- landed: on the planned floor, or the jump failed (it fell back, or came down on another floor)
			local landing = s.to
			if landing and math.abs(obs.pos.y - landing.y) > LANDED then
				local d = obs.pos.y - landing.y
				fail(f, "fell", obs, string.format("landed %.1f studs %s the planned landing", math.abs(d), if d < 0 then "under" else "over"))
				return STILL
			end
			-- stand still for this frame, then go on
			f.phase = "settle"
			return STILL
		else
			finish(f, {
				segment = f.seg,
				move = s.move,
				result = "done",
				time = f.t - f.segT,
				takeoff = if s.kind == "jump" then f.takeoff else nil,
				speed = if s.kind == "jump" then f.speed else nil,
				miss = f.miss,
			})
		end
	end
	return STILL
end

return Follow
