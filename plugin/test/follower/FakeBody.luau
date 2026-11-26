-- FakeBody: a character for the follower's CLI tests. It moves on a FakeWorld the way M0 and M2a measured the
-- real one (docs/superpowers/notes/2026-11-09-pathfinding-facts.md):
--   * on the ground its speed goes to WalkSpeed x the move's magnitude, and to 0 with no move, at 600 studs/s^2
--     (F2 saw it there "on the first frame", of 30 ms). The rate is a pick: the real ground moved the speed at
--     125 to 930 studs/s^2, more the farther off the command (F17 c), so a real body can brake more slowly than
--     this one, and than the follower's 500;
--   * a jump command takes effect at once when the body is seen standing, wherever a frame has carried it
--     (F18: ChangeState(Jumping) on such a step was taken every time, as far as 1.11 past an edge; with a long
--     frame right after a command given more than 0.34 past it there are 2 tries; farther out the fake carries
--     the rule on unmeasured), at the mover's jump speed (F3; seen in Studio in M2a Task 11), and keeps the
--     body's own horizontal speed: the command's speed comes in the air
--     (F17). With `lag = 1` it takes effect at the start of the next frame instead, if the body still stands
--     then (else it is lost: `lostJumps`). A command given in the air does nothing (`airJumps`): the real
--     ChangeState(Jumping) would jump there too, which a player can't, so the follower must not;
--   * with `groundLag = n` it still says it stands for n frames after a take-off (a stress mode: in F18's probe
--     the step after every jump already read as in the air);
--   * a frame simulates at most 1/15 s, however long it took, so it moves the body WalkSpeed / 15 studs at
--     most (F18);
--   * whether it stands through a frame is decided as the frame begins (F18): with a floor under a point within
--     0.34 studs of its centre then, it stands through the whole frame, and is seen standing at its end wherever
--     that is, past an edge too, at the height it had; with none, it falls through the whole frame. So, running
--     off an edge, it is last seen standing more than 0.34 past it, by a frame's travel at most. (Measured: every
--     frame begun 0.34 or less past the edge kept the body standing, every one begun 0.42 or more dropped it,
--     and between them it went by speed: the fake drops from 0.34 on, never kinder than the measurement. But
--     long frames that began past the edge and within 0.34 were seen at WalkSpeed 10 and 16 only: at higher
--     speeds the fake carries the rule on unmeasured);
--   * it steps up 2.0 by walking (the mover's stepHeight) and stops at more (F4);
--   * a truss in its way while it walks is climbed (F5, F19): it leaves the ground, rises at 0.7 x WalkSpeed
--     with no horizontal speed while the move points into the truss, and hangs with no move. At the truss's
--     top it walks on at that height the way the move points until a floor is under its centre (the truss's
--     own top, or a floor up to a step higher), and stands. Not measured: the rise with a partial move (here
--     in proportion), and a move away from the truss (here it lets go and falls). The real body starts to
--     climb up to 1.7 studs before the face; this one when its box meets it;
--   * in the air its horizontal speed moves toward the move at the mover's air acceleration (F3);
--   * it lands on a floor whose top its feet cross under its centre. Coming down at a run (over 8.5 studs/s) it
--     also gets onto a floor whose edge is at most 0.85 ahead of its centre while its feet are at most 1.9 under
--     that floor's top: a rule with two fitted constants, through the widest gaps the real character landed in
--     every try at WalkSpeed 10, 24 and 32 and a gap it landed 14 of 15 at 16 (10.5; F17 e). The real one also
--     lands some jumps past that, less and less often up to the planner's limit (it hits the floor's corner and
--     drops, or is lifted on, or climbs the edge); the fake lands none of them: falling at more than half its
--     jump speed at a run, it stops at the floor's face, climbs nothing on the way down, and its legs don't find
--     that floor afterwards either;
--   * in the air, at up to 8.5 studs/s and facing a slab's edge at most 1.2 ahead of its centre, it starts to
--     climb when the slab's bottom is 0.6 to 2.6 over its feet and its top at most 4.0, with or without a
--     command (F14, F15): the jump's rise is gone. A slab to 1.3 thick it then climbs, with no horizontal speed
--     and 0.7 x WalkSpeed straight up, while the command points at the edge, until its feet are 0.6 under the
--     slab's bottom; it leaves upward at 0.6 x WalkSpeed. On a slab 1.3 to 2.75 thick it hangs. With no
--     command at the edge it slides down at 3.5 studs/s and after 0.08 s lets go and falls. A slab 2.75 thick
--     or more is a wall: no climb;
--   * slower than that, a floor's top at most 0.4 ahead of its centre and 2.0 over its feet takes it up to
--     stand there (the legs find it: measured at 1.52 after a climb). A body that comes down with its box on a floor's edge
--     slides on over it while it is pushed that way (the engine gets over a wall to the rise + 1.8, F15; here
--     the box has to clear the top, at 1.98);
--   * water (F6, F20): in the air with its feet 2 studs under a water surface it swims: not standing, afloat
--     with its feet 4.1 under the surface (it rises or sinks there at 8 studs/s), moving at 0.74 x WalkSpeed
--     the way the move points. A solid in its way stops it. It gets out only with a jump: one commanded while a
--     floor up to 6 studs over the surface lies a body's half width and three quarters of a stud ahead puts it
--     on that floor, when the body has room to rise to it where it is; elsewhere a jump in the water does
--     nothing. On the way in the feet go 4.6 under the surface and 0.165 more for every stud fallen from. Not
--     measured: how fast it turns and speeds up in water (here as on the ground), the hop itself (here at once);
--   * its facing follows a command over half magnitude, else its horizontal speed over 1 stud/s;
--   * a ceiling stops its rise, bounces it down at 0.4 of the speed it hit with and leaves 0.125 of its
--     horizontal speed (F12); a wall stops its horizontal move;
--   * touching a hazard sets its health to 0.
-- Not measured, and kinder here than a measurement might be: a body slower than 8.5 studs/s keeps the 0.4 / 2.0
-- catch and slides over an edge its box comes down on (so at a WalkSpeed under 8.5 it lands gaps F17 would not);
-- the run's 0.85 / 1.9 landing also holds while it rises and for a far floor above or below (F17 measured flat
-- gaps coming down). After a long frame the real engine catches up a little in the frames that follow (a short
-- frame then simulated up to 15 ms more than its length, half of them 6.5 ms or more, F18); the fake does not.
-- A body carried over a slot by a frame it stands through goes on standing on the far floor, and steps onto
-- one up to a step (2.0) higher or lower as a walk would; one dropped over a slot is taken up by the far
-- floor's edge when the catch reaches it; and a body that lands in the middle of a frame is held for the rest
-- of that frame, past the floor's far edge too. None of these was measured.
-- pos is the point under its centre at the feet. Frames come from a seeded generator: 20 to 76 ms, about 30 a
-- second (a background Studio, M0); `hitch` makes the next frame that long, once.
local v = vector.create

local FakeBody = {}
FakeBody.__index = FakeBody

local SUB = 0.005
local FRAME_CAP = 1 / 15 -- a frame simulates at most this long (F18)
local GROUND_REACH = 0.34 -- a frame that begins with a floor this near the centre is stood through (F18)
local GROUND_ACCEL = 600 -- studs/s^2 on the ground (F17)
local BOUNCE, KEEP = 0.4, 0.125
-- climbing a ledge's edge (F14, F15)
local CLIMB_REACH = 1.2 -- the face at most this far ahead of the centre
local CLIMB_BOTTOM, CLIMB_TOP = 2.6, 4.0 -- the slab's bottom and top at most this far over the feet as it starts
local CLIMB_THIN, CLIMB_WALL = 1.3, 2.75 -- a slab to this thick is climbed; from this thick it is no rung
local CLIMB_END = 0.6 -- the climb ends with the feet this far under the slab's bottom
local CLIMB_SPEED, CLIMB_LEAVE, CLIMB_FASTEST = 0.7, 0.6, 8.5
local TRUSS_SPEED = 0.7 -- x WalkSpeed: the rise on a truss (F5, F19)
local SWIM_SPEED, SWIM_FEET, SWIM_IN, SWIM_FLOAT, SWIM_OUT, SWIM_DEEP = 0.74, 4.1, 2, 8, 6, 10 -- F20
local CLIMB_SLIDE, CLIMB_GRACE = 3.5, 0.08 -- with no push it slides down this fast, for this long, and lets go (F14)
local CATCH_REACH, CATCH_DOWN = 0.4, 2.0 -- a top this far ahead of the centre and over the feet takes the body up
local LAND_REACH, LAND_DOWN = 0.85, 1.9 -- ... and this far when it comes at a run (F17)
-- where a floor is looked for: under the centre and under a ring around it (the reach is the same every way)
local PROBES = { v(0, 0, 0) }
for i = 0, 15 do
	table.insert(PROBES, v(GROUND_REACH * math.cos(i * math.pi / 8), 0, GROUND_REACH * math.sin(i * math.pi / 8)))
end

-- `from` moved toward `to` by at most `most`
local function toward(from, to, most: number)
	local diff = to - from
	local len = vector.magnitude(diff)
	return if len > most then from + diff / len * most else to
end

function FakeBody.new(world, m, pos, seed)
	return setmetatable({
		world = world,
		m = m,
		pos = pos,
		vel = v(0, 0, 0),
		grounded = true,
		held = true, -- it stands through the frame being simulated (decided as the frame began, F18)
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
		truss = nil, -- { top, dir }: climbing a truss it walked into (F19)
		swim = nil, -- { surface }: swimming (F20)
		noClimb = false, -- it let go of an edge: no new climb until it stands
		missed = false, -- it came down short of a floor at a run: nothing takes it up onto one until it stands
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
	return { pos = b.pos, vel = b.vel, grounded = b.grounded or b.sinceTakeoff <= b.groundLag, health = b.health, swimming = b.swim ~= nil }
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

-- A truss in the way of a walking body is climbed (F19): the body leaves the ground there.
local function grab(b, x: number, feet: number, z: number, dir, mag: number)
	local m = b.m
	local bottom = math.max(m.bodyBottom, m.stepHeight + 0.05)
	local ref = b.world:clear(v(x, feet + (bottom + m.bodyHeight) / 2, z), v(m.bodyWidth, m.bodyHeight - bottom, m.bodyWidth))
	if ref and ref.truss and mag > 0.07 and ref.hi.y > feet + m.stepHeight then
		b.truss = { top = ref.hi.y, dir = dir }
		b.grounded, b.floor = false, nil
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
	local swim = b.swim
	if swim then
		local hv = toward(v(b.vel.x, 0, b.vel.z), dir * (SWIM_SPEED * m.walkSpeed * mag), GROUND_ACCEL * h)
		local x, z = pos.x + hv.x * h, pos.z + hv.z * h
		-- on the way in it sinks to `sink` first, then floats
		local y = pos.y + math.clamp((swim.sink or swim.surface - SWIM_FEET) - pos.y, -SWIM_FLOAT * h, SWIM_FLOAT * h)
		if swim.sink and y <= swim.sink + 1e-3 then
			swim.sink = nil
		end
		if cmd.swimJump and mag > 0.07 then
			-- out of the water: a floor ahead, up to SWIM_OUT over the surface, with room to stand on and room
			-- to rise to its height where the body is (not through a deck over it)
			local ax, az = pos.x + dir.x * (m.bodyWidth / 2 + 0.75), pos.z + dir.z * (m.bodyWidth / 2 + 0.75)
			local bank = floorAt(b, ax, az, swim.surface, SWIM_OUT + 0.01, 0.5)
			local lo, hi = pos.y + m.bodyBottom, (if bank then bank.position.y else pos.y) + m.bodyHeight
			local rise = b.world:clear(v(pos.x, (lo + hi) / 2, pos.z), v(m.bodyWidth, hi - lo, m.bodyWidth)) == nil
			if bank and rise and clearBody(b, ax, bank.position.y, az) then
				b.pos, b.vel, b.floor = v(ax, bank.position.y, az), v(0, 0, 0), bank.ref
				b.grounded, b.swim = true, nil
				return
			end
		end
		if not clearBody(b, x, y, z) then
			x, z, hv = pos.x, pos.z, v(0, 0, 0)
		end
		b.pos, b.vel = v(x, y, z), hv
		local wet = b.world:castDown(v(x, swim.surface + 0.5, z), 1)
		if not (wet and wet.water) then
			b.swim = nil -- no water here any more: it falls, or lands, from where it is
		end
		if touchesHazard(b) then
			b.health = 0
		end
		return
	end
	local truss = b.truss
	if truss then
		if pos.y < truss.top - 1e-6 then
			if vector.dot(dir * mag, truss.dir) > 0.07 then
				local vy = TRUSS_SPEED * m.walkSpeed * mag
				b.pos, b.vel = v(pos.x, math.min(truss.top, pos.y + vy * h), pos.z), v(0, vy, 0)
			else
				b.vel = v(0, 0, 0)
				if mag > 0.07 then
					b.truss = nil -- the move points away: it lets go, and falls from here
				end
			end
		else
			local x, z = pos.x + target.x * h, pos.z + target.z * h
			local under = floorAt(b, x, z, truss.top, m.stepHeight + 0.01, 0.3)
			if under and clearBody(b, x, under.position.y, z, true) then
				b.pos, b.vel, b.floor = v(x, under.position.y, z), target, under.ref
				b.grounded, b.truss = true, nil
			elseif clearBody(b, x, truss.top, z, true) then
				b.pos, b.vel = v(x, truss.top, z), target
			else
				b.vel = v(0, 0, 0)
			end
		end
		if touchesHazard(b) then
			b.health = 0
		end
		return
	end
	if b.grounded then
		b.noClimb, b.missed = false, false
		if mag <= 0.5 and mag > 0.07 then
			b.facing = dir -- walking: it faces the way it goes
		end
		if cmd.jump then
			-- the jump keeps the speed the body has (F17)
			b.vel = v(b.vel.x, m.jumpSpeed, b.vel.z)
			b.grounded = false
			b.jumps += 1
		else
			local walk = toward(v(b.vel.x, 0, b.vel.z), target, GROUND_ACCEL * h)
			local x, z = pos.x + walk.x * h, pos.z + walk.z * h
			local under = floorAt(b, x, z, pos.y, m.stepHeight + 0.01, m.stepHeight + 0.01)
			if under then
				if clearBody(b, x, under.position.y, z, true) then
					b.pos, b.floor, b.vel = v(x, under.position.y, z), under.ref, walk
				else
					b.vel = v(0, 0, 0)
					grab(b, x, under.position.y, z, dir, mag)
				end
			else
				-- no floor under the centre: it stands on to the frame's end, at this height (FakeBody.apply has
				-- dropped a body whose frame began with no floor within reach; one that landed during this frame is
				-- held here too)
				if not clearBody(b, x, pos.y, z, true) then
					b.vel = v(0, 0, 0)
					grab(b, x, pos.y, z, dir, mag)
				else
					b.pos, b.vel = v(x, pos.y, z), walk
				end
			end
			if touchesHazard(b) then
				b.health = 0
			end
			return
		end
	end
	-- in the air
	local wet = b.world:castDown(v(pos.x, pos.y + SWIM_DEEP, pos.z), SWIM_DEEP)
	if wet and wet.water and pos.y <= wet.position.y - SWIM_IN then
		-- how far over the surface it fell from says how deep the feet go (F20: 4.7 from 0.5, 5.4 from 4, 6.6 from 12)
		local over = math.max(0, b.vel.y * b.vel.y / (2 * m.gravity) - SWIM_IN)
		b.swim = { surface = wet.position.y, sink = wet.position.y - (4.62 + 0.165 * over) }
		b.vel = v(b.vel.x, 0, b.vel.z)
		b.climb = nil
		return
	end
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
	-- a top just ahead and a little over the feet takes the body up: the legs find it. At a run they reach
	-- farther (F17)
	local running = vector.magnitude(hv) > CLIMB_FASTEST
	if not b.missed then
		local reach = if running then LAND_REACH else CATCH_REACH
		local down = if running then LAND_DOWN else CATCH_DOWN
		local heading = if mag > 0.1 then dir elseif vector.magnitude(hv) > 0.5 then hv / vector.magnitude(hv) else b.facing
		local d = 0
		while true do
			local px, pz = pos.x + heading.x * d, pos.z + heading.z * d
			local hit = floorAt(b, px, pz, pos.y, down, 0.01)
			if hit and hit.position.y > pos.y + 0.01 and clearBody(b, px, hit.position.y, pz) then
				b.pos, b.vel, b.grounded, b.floor = v(px, hit.position.y, pz), v(hv.x, 0, hv.z), true, hit.ref
				if touchesHazard(b) then
					b.health = 0
				end
				return
			end
			if d >= reach then
				break
			end
			d = math.min(reach, d + 0.1)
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
		-- coming down fast at a run, short of the reach it lands from (F17)
		local missed = running and vy0 < -0.5 * m.jumpSpeed
		if vy0 > 0 and clearBody(b, x, feet0, z) then
			-- a ceiling (F12)
			vy = -BOUNCE * vy0
			hv *= KEEP
			feet1 = feet0
		elseif clearBody(b, b.pos.x, feet1, b.pos.z) then
			-- a wall
			x, z = b.pos.x, b.pos.z
			hv = v(0, 0, 0)
			b.noClimb, b.missed = b.noClimb or missed, b.missed or missed
		elseif missed then
			-- its box is over the floor's edge: back in front of the face, where it drops; with no clear place
			-- behind it either (a slot narrower than the body), it comes to rest on the edges
			local ahead = hv / vector.magnitude(hv)
			local back = 0
			repeat
				back += 0.05
				x, z = b.pos.x - ahead.x * back, b.pos.z - ahead.z * back
			until back >= 2 or clearBody(b, x, feet1, z)
			if not clearBody(b, x, feet1, z) then
				x, z, feet1, vy = b.pos.x, b.pos.z, feet0, 0
			end
			hv = v(0, 0, 0)
			b.noClimb, b.missed = true, true
		elseif mag > 0.1 and vy0 <= 0 and not b.missed and clearBody(b, x, feet0, z) then
			-- its box has come down on a floor's edge: pushed on, it slides over it (not a body that missed: it
			-- stays where it came to rest)
			feet1, vy = feet0, 0
		else
			-- held where it is (its box rests on something): it neither moves nor falls
			x, z, feet1 = b.pos.x, b.pos.z, feet0
			hv = v(0, 0, 0)
			vy = 0
		end
	end
	if feet1 < feet0 then
		-- a floor whose top the feet cross under the centre
		local hit = floorAt(b, x, z, feet0, 0.02, feet0 - feet1 + 0.02)
		if hit and clearBody(b, x, hit.position.y, z) then
			b.pos, b.vel, b.grounded, b.floor = v(x, hit.position.y, z), v(hv.x, 0, hv.z), true, hit.ref
			if touchesHazard(b) then
				b.health = 0
			end
			return
		end
	end
	b.pos, b.vel = v(x, feet1, z), v(hv.x, vy, hv.z)
	if touchesHazard(b) then
		b.health = 0
	end
end

-- Does a floor lie under a point within reach of the centre, at the feet's height?
local function withinReach(b): boolean
	local pos = b.pos
	for _, p in PROBES do
		if floorAt(b, pos.x + p.x, pos.z + p.z, pos.y, 0.2, 0.3) then
			return true
		end
	end
	return false
end

-- Moves the body by one frame of `dt` seconds under `cmd` ({ move, jump }). The frame simulates 1/15 s at most.
function FakeBody.apply(b, cmd, dt: number)
	dt = math.min(dt, FRAME_CAP)
	-- with a lag, the jump commanded on the frame before happens now, if the body still stands
	local jumpNow = b.pending and b.grounded and b.health > 0
	if b.pending and not jumpNow then
		b.lostJumps += 1
	end
	b.pending = false
	if cmd.jump and b.swim == nil then
		if not b.grounded or jumpNow then
			b.airJumps += 1
		elseif b.lag > 0 then
			b.pending = true
		else
			jumpNow = b.health > 0
		end
	end
	b.sinceTakeoff = if jumpNow then 1 else b.sinceTakeoff + 1
	-- standing is decided here, for the whole frame (F18): a body that stands with no floor within reach (a
	-- frame carried it there) falls from now on, unless it jumps
	b.held = b.grounded and withinReach(b)
	if b.grounded and not b.held and not jumpNow then
		b.grounded, b.floor = false, nil
	end
	local t = 0
	local first = true
	while t < dt - 1e-9 do
		local h = math.min(SUB, dt - t)
		t += h
		step(b, { move = cmd.move, jump = first and jumpNow, swimJump = cmd.jump and b.swim ~= nil }, h)
		first = false
	end
end

return FakeBody
