-- FakeBody: a character for the follower's CLI tests. It moves on a FakeWorld the way M0 and M2a measured the
-- real one (docs/superpowers/notes/2026-11-09-pathfinding-facts.md):
--   * on the ground its speed is WalkSpeed x the move's magnitude, from the first frame, and 0 with no move (F2);
--   * a jump command takes effect at once when the body is grounded, at the mover's jump speed (F3; seen in
--     Studio in M2a Task 11). With `lag = 1` it takes effect at the start of the next frame instead, if the body
--     still stands then (else it is lost: `lostJumps`). A command given in the air does nothing (`airJumps`);
--   * with `groundLag = n` it still says it stands for n frames after a take-off (FloorMaterial lags);
--   * it stays grounded while a floor lies under a point within 0.75 studs of its centre, so it can take off
--     up to 0.75 past an edge and not from 1.0; faster than WalkSpeed 16 that reach grows, to 1.69 at 24 (F11);
--   * it steps up 2.0 by walking (the mover's stepHeight) and stops at more (F4);
--   * in the air its horizontal speed moves toward the move at the mover's air acceleration (F3);
--   * it lands on a floor whose top its feet cross when the floor lies within (overhang + 0.55 - that reach)
--     studs ahead of its centre, and ends up standing there: the measured overhang is how far the real
--     character reaches, take-off and landing together (F11). That reach was measured at full speed and is
--     scaled by the body's horizontal speed: a body hanging still in front of a ledge doesn't land on it;
--   * in the air, at up to 8.5 studs/s and facing a slab's edge at most 1.2 ahead of its centre, it starts to
--     climb when the slab's bottom is 0.6 to 2.6 over its feet and its top at most 4.0, with or without a
--     command (F14, F15): the jump's rise is gone. A slab to 1.3 thick it then climbs, with no horizontal speed
--     and 0.7 x WalkSpeed straight up, while the command points at the edge, until its feet are 0.6 under the
--     slab's bottom; it leaves upward at 0.6 x WalkSpeed. On a slab 1.3 to 2.75 thick it hangs. With no
--     command at the edge it slides down at 3.5 studs/s and after 0.08 s lets go and falls. A slab 2.75 thick
--     or more is a wall: no climb;
--   * a floor's top at most 0.4 ahead of its centre and 2.0 over its feet takes it up to stand there (the
--     legs find it: measured at 1.52 after a climb). A body that comes down with its box on a floor's edge
--     slides on over it while it is pushed that way (the engine gets over a wall to the rise + 1.8, F15; here
--     the box has to clear the top, at 1.98);
--   * its facing follows a command over half magnitude, else its horizontal speed over 1 stud/s;
--   * a ceiling stops its rise, bounces it down at 0.4 of the speed it hit with and leaves 0.125 of its
--     horizontal speed (F12); a wall stops its horizontal move;
--   * touching a hazard sets its health to 0.
-- pos is the point under its centre at the feet. Frames come from a seeded generator: 20 to 76 ms, about 30 a
-- second (a background Studio, M0); `hitch` makes the next frame that long, once.
local v = vector.create

local FakeBody = {}
FakeBody.__index = FakeBody

local SUB = 0.005
local GROUND_REACH = 0.75
local BOUNCE, KEEP = 0.4, 0.125
-- climbing a ledge's edge (F14, F15)
local CLIMB_REACH = 1.2 -- the face at most this far ahead of the centre
local CLIMB_BOTTOM, CLIMB_TOP = 2.6, 4.0 -- the slab's bottom and top at most this far over the feet as it starts
local CLIMB_THIN, CLIMB_WALL = 1.3, 2.75 -- a slab to this thick is climbed; from this thick it is no rung
local CLIMB_END = 0.6 -- the climb ends with the feet this far under the slab's bottom
local CLIMB_SPEED, CLIMB_LEAVE, CLIMB_FASTEST = 0.7, 0.6, 8.5
local CLIMB_SLIDE, CLIMB_GRACE = 3.5, 0.08 -- with no push it slides down this fast, for this long, and lets go (F14)
local CATCH_REACH, CATCH_DOWN = 0.4, 2.0 -- a top this far ahead of the centre and over the feet takes the body up
local PROBES = {
	v(0, 0, 0),
	v(GROUND_REACH, 0, 0),
	v(-GROUND_REACH, 0, 0),
	v(0, 0, GROUND_REACH),
	v(0, 0, -GROUND_REACH),
	v(0.53, 0, 0.53),
	v(0.53, 0, -0.53),
	v(-0.53, 0, 0.53),
	v(-0.53, 0, -0.53),
}

-- how far past an edge the centre still stands: 0.75, growing with the speed over 16 to 1.69 at 24 (F11)
local function groundReach(m): number
	return GROUND_REACH + 0.1175 * math.max(0, m.walkSpeed - 16)
end

function FakeBody.new(world, m, pos, seed)
	return setmetatable({
		world = world,
		m = m,
		pos = pos,
		vel = v(0, 0, 0),
		grounded = true,
		health = 100,
		seed = math.max(1, math.floor(seed or 1)),
		hitch = nil,
		jumps = 0,
		airJumps = 0,
		lostJumps = 0,
		pending = false,
		lag = 0,
		groundLag = 0,
		sinceTakeoff = math.huge,
		floor = nil,
		climb = nil, -- { top, bottom, thin, dir }: climbing an edge, or hanging on one
		noClimb = false, -- it let go of an edge: no new climb until it stands
		climbs = 0,
		facing = v(1, 0, 0),
	}, FakeBody)
end

-- The next frame's length.
function FakeBody.frame(b): number
	if b.hitch then
		local h = b.hitch
		b.hitch = nil
		return h
	end
	b.seed = (b.seed * 48271) % 2147483647
	local u = b.seed / 2147483647
	return 0.020 + 0.056 * u * u * u
end

function FakeBody.obs(b)
	return { pos = b.pos, vel = b.vel, grounded = b.grounded or b.sinceTakeoff <= b.groundLag, health = b.health }
end

-- The path of the floor it stands on; nil in the air.
function FakeBody.standingOn(b): string?
	if not b.grounded or b.floor == nil then
		return nil
	end
	return b.world:info(b.floor).path
end

-- Is the body box clear with the feet at `feet`? Walking, the box starts just over the step height: the real
-- character walks up a step that its box would otherwise touch (the R15 box starts 1.98 up, a step is 2.0).
local function clearBody(b, x: number, feet: number, z: number, walking: boolean?): boolean
	local m = b.m
	local bottom = if walking then math.max(m.bodyBottom, m.stepHeight + 0.05) else m.bodyBottom
	return b.world:clear(v(x, feet + (bottom + m.bodyHeight) / 2, z), v(m.bodyWidth, m.bodyHeight - bottom, m.bodyWidth)) == nil
end

-- the floor within `up` above and `down` below `feet` under (x, z); water is no floor
local function floorAt(b, x: number, z: number, feet: number, up: number, down: number)
	local hit = b.world:castDown(v(x, feet + up, z), up + down)
	if hit and not hit.water then
		return hit
	end
	return nil
end

-- The slab's edge a body in the air starts to climb: at most CLIMB_REACH ahead of the centre along `dir`, its
-- top at most CLIMB_TOP and its bottom CLIMB_END to CLIMB_BOTTOM over the feet, under CLIMB_WALL thick.
local function rung(b, dir)
	local pos = b.pos
	local d = 0.25
	while true do
		local hit = b.world:castDown(v(pos.x + dir.x * d, pos.y + CLIMB_TOP, pos.z + dir.z * d), CLIMB_TOP - CLIMB_END)
		if hit and not hit.water then
			local box = hit.ref.box
			local thick = if box and math.abs(box.up.y) > 0.99 then box.size.y else math.huge
			local bottom = hit.position.y - thick
			if thick < CLIMB_WALL and bottom - pos.y > CLIMB_END and bottom - pos.y <= CLIMB_BOTTOM then
				return { top = hit.position.y, bottom = bottom, thin = thick <= CLIMB_THIN, dir = dir, idle = 0 }
			end
			return nil
		end
		if d >= CLIMB_REACH then
			return nil
		end
		d = math.min(CLIMB_REACH, d + 0.15)
	end
end

local function touchesHazard(b): boolean
	local m = b.m
	return b.world:hazardAt(v(b.pos.x, b.pos.y + m.bodyHeight / 2, b.pos.z), v(m.bodyWidth, m.bodyHeight, m.bodyWidth)) ~= nil
end

local function step(b, cmd, h: number)
	if b.health <= 0 then
		return
	end
	local m = b.m
	local move = v(cmd.move.x, 0, cmd.move.z)
	local mag = math.min(1, vector.magnitude(move))
	local dir = if mag > 1e-6 then move / vector.magnitude(move) else v(0, 0, 0)
	-- it turns to a command over half magnitude (a small correction doesn't turn it)
	if mag > 0.5 then
		b.facing = dir
	end
	local target = dir * (m.walkSpeed * mag)
	local pos = b.pos
	if b.grounded then
		b.noClimb = false
		if mag <= 0.5 and mag > 0.07 then
			b.facing = dir -- walking: it faces the way it goes
		end
		if cmd.jump then
			b.vel = v(target.x, m.jumpSpeed, target.z)
			b.grounded = false
			b.jumps += 1
		else
			local x, z = pos.x + target.x * h, pos.z + target.z * h
			local under = floorAt(b, x, z, pos.y, m.stepHeight + 0.01, m.stepHeight + 0.01)
			if under then
				if clearBody(b, x, under.position.y, z, true) then
					b.pos, b.floor, b.vel = v(x, under.position.y, z), under.ref, target
				else
					b.vel = v(0, 0, 0)
				end
			else
				-- no floor under the centre: does one still lie within reach at this height?
				local held = nil
				local scale = groundReach(m) / GROUND_REACH
				for _, p in PROBES do
					held = held or floorAt(b, x + p.x * scale, z + p.z * scale, pos.y, 0.2, 0.3)
				end
				if not clearBody(b, x, pos.y, z, true) then
					b.vel = v(0, 0, 0)
				elseif held then
					b.pos, b.vel = v(x, pos.y, z), target
				else
					b.pos, b.vel, b.grounded, b.floor = v(x, pos.y, z), target, false, nil
				end
			end
			if touchesHazard(b) then
				b.health = 0
			end
			return
		end
	end
	-- in the air
	local hv = v(b.vel.x, 0, b.vel.z)
	if mag <= 0.5 and vector.magnitude(hv) > 1 then
		b.facing = hv / vector.magnitude(hv)
	end
	local climb = b.climb
	if climb then
		local pushing = vector.dot(dir * mag, climb.dir) > 0.1
		if pushing and climb.thin and pos.y < climb.bottom - CLIMB_END then
			b.pos, b.vel = v(pos.x, pos.y + CLIMB_SPEED * m.walkSpeed * h, pos.z), v(0, CLIMB_SPEED * m.walkSpeed, 0)
			return
		elseif pushing and not climb.thin then
			b.vel = v(0, 0, 0) -- a slab too thick to climb: it hangs
			return
		elseif not pushing and climb.idle + h <= CLIMB_GRACE then
			climb.idle += h
			b.pos, b.vel = v(pos.x, pos.y - CLIMB_SLIDE * h, pos.z), v(0, -CLIMB_SLIDE, 0)
			return
		end
		b.climb, b.noClimb = nil, true
		if climb.thin and pos.y >= climb.bottom - CLIMB_END then
			b.vel = v(0, CLIMB_LEAVE * m.walkSpeed, 0)
		else
			b.vel = v(0, 0, 0) -- let go
		end
		hv = v(0, 0, 0)
	elseif not b.noClimb and vector.magnitude(hv) <= CLIMB_FASTEST then
		local found = rung(b, b.facing)
		if found then
			b.climb = found
			b.climbs += 1
			b.vel = v(0, 0, 0)
			return
		end
	end
	-- a top just ahead and a little over the feet takes the body up: the legs find it
	do
		local heading = if mag > 0.1 then dir elseif vector.magnitude(hv) > 0.5 then hv / vector.magnitude(hv) else b.facing
		local d = 0
		while d <= CATCH_REACH + 1e-6 do
			local px, pz = pos.x + heading.x * d, pos.z + heading.z * d
			local hit = floorAt(b, px, pz, pos.y, CATCH_DOWN, 0.01)
			if hit and hit.position.y > pos.y + 0.01 and clearBody(b, px, hit.position.y, pz) then
				b.pos, b.vel, b.grounded, b.floor = v(px, hit.position.y, pz), v(hv.x, 0, hv.z), true, hit.ref
				if touchesHazard(b) then
					b.health = 0
				end
				return
			end
			d += 0.1
		end
	end
	local diff = target - hv
	local most = m.airAccel * h
	if vector.magnitude(diff) > most then
		hv += diff / vector.magnitude(diff) * most
	else
		hv = target
	end
	local vy0 = b.vel.y
	local vy = vy0 - m.gravity * h
	local feet0 = b.pos.y
	local feet1 = feet0 + vy0 * h - 0.5 * m.gravity * h * h
	local x, z = b.pos.x + hv.x * h, b.pos.z + hv.z * h
	if not clearBody(b, x, feet1, z) then
		if vy0 > 0 and clearBody(b, x, feet0, z) then
			-- a ceiling (F12)
			vy = -BOUNCE * vy0
			hv *= KEEP
			feet1 = feet0
		elseif clearBody(b, b.pos.x, feet1, b.pos.z) then
			-- a wall
			x, z = b.pos.x, b.pos.z
			hv = v(0, 0, 0)
		elseif mag > 0.1 and vy0 <= 0 and clearBody(b, x, feet0, z) then
			-- its box has come down on a floor's edge: pushed on, it slides over it
			feet1, vy = feet0, 0
		else
			x, z, feet1 = b.pos.x, b.pos.z, feet0
			hv = v(0, 0, 0)
			vy = math.min(vy, 0)
		end
	end
	if feet1 < feet0 then
		-- a floor whose top the feet cross, under the centre or within reach ahead of it
		local reach = math.max(0, m.overhang + 0.55 - groundReach(m)) * math.min(1, vector.magnitude(hv) / m.walkSpeed)
		local ahead = if vector.magnitude(hv) > 1e-6 then hv / vector.magnitude(hv) else b.facing
		local s = 0
		while true do
			local px, pz = x + ahead.x * s, z + ahead.z * s
			local hit = floorAt(b, px, pz, feet0, 0.02, feet0 - feet1 + 0.02)
			if hit and clearBody(b, px, hit.position.y, pz) then
				b.pos, b.vel, b.grounded, b.floor = v(px, hit.position.y, pz), v(hv.x, 0, hv.z), true, hit.ref
				if touchesHazard(b) then
					b.health = 0
				end
				return
			end
			if s >= reach then
				break
			end
			s = math.min(reach, s + 0.25)
		end
	end
	b.pos, b.vel = v(x, feet1, z), v(hv.x, vy, hv.z)
	if touchesHazard(b) then
		b.health = 0
	end
end

-- Moves the body by one frame of `dt` seconds under `cmd` ({ move, jump }).
function FakeBody.apply(b, cmd, dt: number)
	-- with a lag, the jump commanded on the frame before happens now, if the body still stands
	local jumpNow = b.pending and b.grounded and b.health > 0
	if b.pending and not jumpNow then
		b.lostJumps += 1
	end
	b.pending = false
	if cmd.jump then
		if not b.grounded or jumpNow then
			b.airJumps += 1
		elseif b.lag > 0 then
			b.pending = true
		else
			jumpNow = b.health > 0
		end
	end
	b.sinceTakeoff = if jumpNow then 1 else b.sinceTakeoff + 1
	local t = 0
	local first = true
	while t < dt - 1e-9 do
		local h = math.min(SUB, dt - t)
		t += h
		step(b, { move = cmd.move, jump = first and jumpNow }, h)
		first = false
	end
end

return FakeBody
