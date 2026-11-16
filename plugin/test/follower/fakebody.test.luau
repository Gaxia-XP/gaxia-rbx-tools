-- FakeBody against M0's facts: the fake character the follower's tests drive (default mover: R15, WalkSpeed 16,
-- JumpHeight 7.2).
local H = require("../pathfinder/harness")
local FakeWorld = require("../pathfinder/FakeWorld")
local Mover = require("../../pathfinder/Mover")
local FakeBody = require("./FakeBody")
local check, near = H.check, H.near
local v = vector.create

local m = Mover.new()
local FWD = v(1, 0, 0)
local STILL = { move = v(0, 0, 0), jump = false }

-- A and B 12 x 1 x 12, tops at 0.5; A's far edge at x = 0, B's near edge at x = gap
local function course(gap, extra)
	local w = FakeWorld.new()
	w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 12) })
	w:add({ path = "Workspace.Obby.B", center = v(gap + 6, 0, 0), size = v(12, 1, 12) })
	if extra then
		extra(w)
	end
	return w
end
-- run along +x from x = -8 and jump on the first frame (10 ms, or `dt`) with the centre `offset` past A's edge
local function jumpFrom(w, offset, mover, dt)
	local b = FakeBody.new(w, mover or m, v(-8, 0.5, 0), 1)
	local h = dt or 0.01
	local t, air = 0, 0
	while t < 6 do
		local o = FakeBody.obs(b)
		local jump = b.jumps == 0 and o.grounded and o.pos.x >= offset
		FakeBody.apply(b, { move = FWD, jump = jump }, h)
		t += h
		o = FakeBody.obs(b)
		if b.jumps > 0 and not o.grounded then
			air += h
		end
		if (b.jumps > 0 and o.grounded) or o.pos.y < -20 then
			break
		end
	end
	return { landedOn = FakeBody.standingOn(b), jumped = b.jumps > 0, air = air, x = FakeBody.obs(b).pos.x }
end

-- at full speed along +x, seen standing with its centre `offset` past A's edge (a frame carried it there, F18):
-- jump on that step
local function jumpAt(w, offset, mover)
	local mv = mover or m
	local b = FakeBody.new(w, mv, v(offset, 0.5, 0), 1)
	b.vel = v(mv.walkSpeed, 0, 0)
	FakeBody.apply(b, { move = FWD, jump = true }, 0.002)
	assert(b.jumps == 1, "jumpAt: the jump was not taken")
	local t = 0
	while t < 6 and not FakeBody.obs(b).grounded and FakeBody.obs(b).pos.y > -20 do
		FakeBody.apply(b, { move = FWD, jump = false }, 0.002)
		t += 0.002
	end
	return { landedOn = FakeBody.standingOn(b), jumped = b.jumps > 0 }
end

-- F2, F17: ground speed is WalkSpeed x magnitude, and changes at about 600 studs/s^2 (so within a 30 ms frame)
do
	local b = FakeBody.new(course(6), m, v(-10, 0.5, 0), 1)
	FakeBody.apply(b, { move = FWD * 0.5, jump = false }, 0.02)
	check("ground speed follows the magnitude", near(vector.magnitude(FakeBody.obs(b).vel), 8), vector.magnitude(FakeBody.obs(b).vel))
	FakeBody.apply(b, { move = FWD, jump = false }, 0.02)
	check("... and is WalkSpeed at magnitude 1, within a frame", near(vector.magnitude(FakeBody.obs(b).vel), 16))
	FakeBody.apply(b, STILL, 0.01)
	check("... it slows at 600 studs/s^2: 10 studs/s are left after 10 ms", near(vector.magnitude(FakeBody.obs(b).vel), 10, 0.01), vector.magnitude(FakeBody.obs(b).vel))
	FakeBody.apply(b, STILL, 0.02)
	check("... and it stands within 30 ms", near(vector.magnitude(FakeBody.obs(b).vel), 0))
	local c = FakeBody.new(course(6), m, v(-10, 0.5, 0), 1)
	FakeBody.apply(c, { move = FWD, jump = false }, 0.01)
	check("from rest, 10 ms of full command give 6 studs/s", near(vector.magnitude(FakeBody.obs(c).vel), 6, 0.01), vector.magnitude(FakeBody.obs(c).vel))
end

-- F17: a jump keeps the body's own horizontal speed; the command's speed comes in the air, at the air acceleration
do
	local b = FakeBody.new(course(40), m, v(-6, 0.5, 0), 1)
	for _ = 1, 10 do
		FakeBody.apply(b, { move = FWD * 0.5, jump = false }, 0.01)
	end
	FakeBody.apply(b, { move = FWD, jump = true }, 0.01)
	local vx = FakeBody.obs(b).vel.x
	check("a jump after a walk at half speed leaves at half speed (plus a frame of air acceleration)", vx >= 8 and vx <= 8 + m.airAccel * 0.01 + 0.01, vx)
	for _ = 1, 10 do
		FakeBody.apply(b, { move = FWD, jump = false }, 0.01)
	end
	check("... and reaches the full speed in the air", near(FakeBody.obs(b).vel.x, 16), FakeBody.obs(b).vel.x)
end

-- F3: a jump rises JumpHeight and takes the formula's airtime
do
	local b = FakeBody.new(course(6), m, v(-6, 0.5, 0), 1)
	-- with lag 1 the jump happens on the frame after its command; with lag 0 (the default, as Studio) at once
	b.lag = 1
	FakeBody.apply(b, { move = v(0, 0, 0), jump = true }, 0.01)
	check("lag 1: a jump takes effect a frame after its command", FakeBody.obs(b).grounded and b.jumps == 0)
	FakeBody.apply(b, STILL, 0.01)
	do
		local c = FakeBody.new(course(6), m, v(-6, 0.5, 0), 1)
		FakeBody.apply(c, { move = v(0, 0, 0), jump = true }, 0.01)
		check("lag 0: a jump takes effect at once", c.jumps == 1 and not FakeBody.obs(c).grounded)
		local d = FakeBody.new(course(6), m, v(-6, 0.5, 0), 1)
		d.groundLag = 2
		FakeBody.apply(d, { move = v(0, 0, 0), jump = true }, 0.01)
		local first = FakeBody.obs(d).grounded
		FakeBody.apply(d, STILL, 0.01)
		local second = FakeBody.obs(d).grounded
		FakeBody.apply(d, STILL, 0.01)
		check("groundLag 2: it still says it stands for 2 frames after the take-off", first and second and not FakeBody.obs(d).grounded and FakeBody.obs(d).vel.y > 0)
	end
	local top, t = 0, 0.01
	while not FakeBody.obs(b).grounded and t < 3 do
		FakeBody.apply(b, STILL, 0.01)
		t += 0.01
		top = math.max(top, FakeBody.obs(b).pos.y - 0.5)
	end
	check("a standing jump rises 7.2", near(top, 7.2, 0.1), top)
	check("... in 0.54 s", near(t, 0.542, 0.02), t)
	check("a jump command in the air does nothing, and is counted", (function()
		local c = FakeBody.new(course(6), m, v(-6, 0.5, 0), 1)
		c.lag = 1
		FakeBody.apply(c, { move = v(0, 0, 0), jump = true }, 0.01)
		FakeBody.apply(c, { move = v(0, 0, 0), jump = true }, 0.01)
		FakeBody.apply(c, { move = v(0, 0, 0), jump = true }, 0.01)
		return c.jumps == 1 and c.airJumps == 2
	end)())
end

-- F17: the real character, taking off at full speed 0.32 to 0.63 past the edge or later (0.40 at WalkSpeed 16),
-- landed a gap of 10.5 in 14 of 15 tries (10.2 in 10 of 10; 7.0 at WalkSpeed 10, 15.0 at 24 and 20.0 at 32 in
-- every try), 10.8 in 17 of 20, and none from 11.7. The fake lands by the rule fitted to 7.0, 10.5, 15.0 and
-- 20.0: a far floor whose edge is within 0.85 ahead of its centre while its feet are at most 1.9 under that
-- floor's top
-- (each "not" is a width F17 landed in fewer tries: a fake made kinder than that fails here)
check("a running jump from 0.4 past the edge clears 10.3", jumpAt(course(10.3), 0.4, m).landedOn == "Workspace.Obby.B")
check("... and not 10.8", jumpAt(course(10.8), 0.4, m).landedOn ~= "Workspace.Obby.B")
for _, case in { { 10, 6.85, 7.3 }, { 24, 14.9, 15.4 }, { 32, 19.5, 20.5 } } do
	local mover = Mover.new({ walkSpeed = case[1] })
	check(`at WalkSpeed {case[1]} it clears {case[2]}`, jumpAt(course(case[2]), 0.4, mover).landedOn == "Workspace.Obby.B")
	check(`... and not {case[3]}`, jumpAt(course(case[3]), 0.4, mover).landedOn ~= "Workspace.Obby.B")
end
-- JumpHeight 10 (F17: 11.6 landed 4 of 4, 12.0 3 of 4, 12.4 2 of 4)
do
	local high = Mover.new({ jumpHeight = 10 })
	check("with JumpHeight 10 it clears 11.6", jumpAt(course(11.6), 0.4, high).landedOn == "Workspace.Obby.B")
	check("... and not 12.4", jumpAt(course(12.4), 0.4, high).landedOn ~= "Workspace.Obby.B")
end
check("a 6-stud gap is cleared with room", jumpFrom(course(6), 0.2).landedOn == "Workspace.Obby.B")
check("run off the edge with frames of 10 ms, no jump is taken 1.0 past it: it no longer stands there", jumpFrom(course(6), 1.0).jumped == false)

-- F18: a frame simulates at most 1/15 s; whether the body stands through a frame is decided as the frame begins
-- (a floor within 0.34 of its centre then), and a jump commanded on a step that sees it standing is taken
do
	-- a floor 12 x 1 x 12 with its top at 0.5 and its far edge at x = 0; nothing beyond it
	local function ledge()
		local w = FakeWorld.new()
		w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 12) })
		return w
	end
	-- a body at full speed along +x, standing with its centre x past the edge
	local function runningAt(x: number, mover)
		local b = FakeBody.new(ledge(), mover or m, v(x, 0.5, 0), 1)
		b.vel = v((mover or m).walkSpeed, 0, 0)
		return b
	end
	-- run off the edge from x = -4 with frames of `dt`, no jump: where it was last seen standing, and where the
	-- step before that was; `hitch`: one frame of hitch.dt on the first step at hitch.at or past it
	local function runOff(mover, dt: number, hitch: { at: number, dt: number }?)
		local b = FakeBody.new(ledge(), mover, v(-4, 0.5, 0), 1)
		local last, before = nil, nil
		local hitched = false
		for _ = 1, 4000 do
			local o = FakeBody.obs(b)
			if not o.grounded then
				break
			end
			before, last = last, o.pos.x
			local h = dt
			if hitch and not hitched and o.pos.x >= hitch.at then
				h, hitched = hitch.dt, true
			end
			FakeBody.apply(b, { move = FWD, jump = false }, h)
		end
		return last, before
	end

	local b = runningAt(-8)
	FakeBody.apply(b, { move = FWD, jump = false }, 0.2)
	check("a frame of 200 ms moves a running body WalkSpeed / 15, not farther", near(FakeBody.obs(b).pos.x, -8 + 16 / 15, 0.01), FakeBody.obs(b).pos.x)
	b = runningAt(-8, Mover.new({ walkSpeed = 32 }))
	FakeBody.apply(b, { move = FWD, jump = false }, 0.649)
	check("... at WalkSpeed 32 a frame of 649 ms moves it 2.13", near(FakeBody.obs(b).pos.x, -8 + 32 / 15, 0.01), FakeBody.obs(b).pos.x)
	b = runningAt(-8)
	FakeBody.apply(b, { move = FWD, jump = false }, 0.05)
	check("... and a frame of 50 ms its own length", near(FakeBody.obs(b).pos.x, -8 + 0.8, 0.01), FakeBody.obs(b).pos.x)

	b = runningAt(0.3)
	FakeBody.apply(b, { move = FWD, jump = false }, 0.1)
	local o = FakeBody.obs(b)
	check("seen standing 0.3 past the edge, it still stands after a frame of 100 ms", o.grounded, o.pos)
	check("... 1.07 studs on, at the floor's height, with no vertical speed", near(o.pos.x, 0.3 + 16 / 15, 0.01) and near(o.pos.y, 0.5, 0.001) and o.vel.y == 0, `{o.pos} {o.vel}`)
	FakeBody.apply(b, { move = FWD, jump = false }, 0.012)
	o = FakeBody.obs(b)
	check("... and is in the air a frame later, falling since that frame began", not o.grounded and near(o.vel.y, -m.gravity * 0.012, 0.3), `{o.grounded} {o.vel}`)

	b = runningAt(0.45)
	FakeBody.apply(b, { move = FWD, jump = false }, 0.02)
	o = FakeBody.obs(b)
	check("seen standing 0.45 past the edge, it is in the air after the next frame", not o.grounded, o.pos)
	check("... having fallen through all of it", near(o.vel.y, -m.gravity * 0.02, 0.3) and o.pos.y < 0.5 - 0.02, `{o.pos} {o.vel}`)
	b = runningAt(0.45)
	FakeBody.apply(b, { move = FWD, jump = false }, 0.3)
	o = FakeBody.obs(b)
	check("... and through 1/15 s of a frame of 300 ms", near(o.vel.y, -m.gravity / 15, 0.3) and near(o.pos.y, 0.5 - 0.5 * m.gravity / 225, 0.05), `{o.pos} {o.vel}`)
	-- (the next two go past what F18 measured: no long frame was seen to begin past the edge at WalkSpeed 24 or
	-- 32, and no jump farther past an edge than 1.11. They pin the fake's rule, which the follower's tests lean on)
	b = runningAt(0.3, Mover.new({ walkSpeed = 32 }))
	FakeBody.apply(b, { move = FWD, jump = false }, 0.13)
	check("at WalkSpeed 32 a long frame that begins 0.3 past the edge leaves it standing 2.43 past it", FakeBody.obs(b).grounded and near(FakeBody.obs(b).pos.x, 0.3 + 32 / 15, 0.01), FakeBody.obs(b).pos)

	b = runningAt(0.3)
	FakeBody.apply(b, { move = FWD, jump = false }, 0.09) -- carried to 1.37 past the edge, standing
	local x = FakeBody.obs(b).pos.x
	FakeBody.apply(b, { move = FWD, jump = true }, 0.008)
	o = FakeBody.obs(b)
	check("a jump commanded on a step that sees it standing 1.37 past the edge is taken", b.jumps == 1 and b.airJumps == 0 and o.vel.y > 0.8 * m.jumpSpeed, `{b.jumps} {b.airJumps} {o.vel}`)
	check("... from there, at the speed it had", near(o.pos.x, x + 16 * 0.008, 0.01) and near(o.vel.x, 16, 0.01), `{x} {o.pos} {o.vel}`)
	b = runningAt(0.45)
	FakeBody.apply(b, { move = FWD, jump = false }, 0.01) -- dropped
	FakeBody.apply(b, { move = FWD, jump = true }, 0.01)
	check("a jump commanded once it is in the air does nothing", b.jumps == 0 and b.airJumps == 1, `{b.jumps} {b.airJumps}`)

	-- running off an edge (F17 a, F18): the last step seen standing lies past the reach, by a frame at most
	for _, case in { { 10, 0.008 }, { 16, 0.008 }, { 24, 0.008 }, { 32, 0.008 }, { 16, 0.002 }, { 16, 0.016 } } do
		local last, before = runOff(Mover.new({ walkSpeed = case[1] }), case[2])
		check(
			`running off an edge at WalkSpeed {case[1]} with frames of {case[2] * 1000} ms: last seen standing over 0.34 past it, by a frame at most`,
			last ~= nil and last > 0.34 and last <= 0.34 + case[1] * case[2] + 0.01,
			last
		)
		check("... and the step before it 0.34 or less past it", before ~= nil and before <= 0.34 + 1e-6, before)
	end
	local last, before = runOff(m, 0.008, { at = 0.2, dt = 0.15 })
	check("a frame of 150 ms that begins 0.2 to 0.33 past the edge: last seen standing a whole 1/15 s on", last ~= nil and before ~= nil and near(last, before + 16 / 15, 0.01) and before >= 0.2 and before <= 0.33, `{before} {last}`)
	last, before = runOff(m, 0.008, { at = -0.3, dt = 0.649 })
	check("a frame of 649 ms that begins before the edge: last seen standing 1.07 on, no farther", last ~= nil and before ~= nil and near(last, before + 16 / 15, 0.01), `{before} {last}`)

	-- at an angle, by a corner of its floor: the reach is the same every way (not measured in Studio: F18's runs
	-- were straight, off a long edge)
	local turned = v(math.cos(math.rad(22.5)), 0, math.sin(math.rad(22.5)))
	b = FakeBody.new(ledge(), m, v(-2, 0.5, 5.95 - 2 * math.tan(math.rad(22.5))), 1)
	last = nil
	for _ = 1, 400 do
		o = FakeBody.obs(b)
		if not o.grounded then
			break
		end
		last = o.pos.x
		FakeBody.apply(b, { move = turned, jump = false }, 0.008)
	end
	check("running off an edge at 22.5 degrees, by its floor's corner: still seen standing 0.3 past the edge", last ~= nil and last >= 0.3, last)
end

-- a body that comes down fast at a run with its box over a slot narrower than itself (two floors a stud apart,
-- no clear place in front of either) comes to rest on them: it doesn't hang in the air with its fall speed growing
do
	local w = FakeWorld.new()
	w:add({ path = "Workspace.Obby.C1", center = v(4, -5, 0), size = v(4, 1, 12) })
	w:add({ path = "Workspace.Obby.C2", center = v(13.5, -5, 0), size = v(13, 1, 12) })
	-- its feet 1.92 under the two tops (past the 1.9 it lands from), its box 0.06 over them
	local b = FakeBody.new(w, m, v(6.5, -4.5 - 1.92, 0), 1)
	b.grounded, b.vel = false, v(16, -40, 0)
	for _ = 1, 100 do
		FakeBody.apply(b, STILL, 0.01)
	end
	local o = FakeBody.obs(b)
	check("a body wedged over a slot, not pushed, rests there with no speed", math.abs(o.vel.y) < 1 and o.pos.x > 5.4 and o.pos.x < 7.6 and o.pos.y > -6.6, `{o.pos} {o.vel}`)
end
-- ... and it has missed: its legs don't find the far floor from there afterwards (the second check of the review:
-- from a little farther on, the slow catch lifted a body that had missed by the run's rule onto the far floor)
do
	local lifted = {}
	for _, at in { { 6.6, 1.92 }, { 6.7, 1.98 }, { 6.9, 1.92 }, { 6.9, 1.98 } } do
		local w = FakeWorld.new()
		w:add({ path = "Workspace.Obby.C1", center = v(4, -5, 0), size = v(4, 1, 12) })
		w:add({ path = "Workspace.Obby.C2", center = v(13.5, -5, 0), size = v(13, 1, 12) })
		local b = FakeBody.new(w, m, v(at[1], -4.5 - at[2], 0), 1)
		b.grounded, b.vel = false, v(16, -40, 0)
		for _ = 1, 100 do
			FakeBody.apply(b, STILL, 0.01)
		end
		local o = FakeBody.obs(b)
		if o.grounded and o.pos.y > -4.6 then
			table.insert(lifted, string.format("from %.1f, %.2f under: at %.2f, %.2f", at[1], at[2], o.pos.x, o.pos.y))
		end
	end
	check("a body that missed over a slot is not lifted onto the far floor afterwards", #lifted == 0, table.concat(lifted, "; "))
end
-- ... nor does a push slide it along inside the far floor (it glided the floor's whole length, 2 studs under its
-- top, and dropped off its far end): it stays where it came to rest
do
	local w = FakeWorld.new()
	w:add({ path = "Workspace.Obby.C1", center = v(4, -5, 0), size = v(4, 1, 12) })
	w:add({ path = "Workspace.Obby.C2", center = v(13.5, -5, 0), size = v(13, 1, 12) })
	local b = FakeBody.new(w, m, v(6.6, -4.5 - 1.92, 0), 1)
	b.grounded, b.vel = false, v(16, -40, 0)
	for _ = 1, 100 do
		FakeBody.apply(b, { move = FWD, jump = false }, 0.01)
	end
	local o = FakeBody.obs(b)
	check("a body that missed over a slot, pushed on, stays where it came to rest", o.pos.x < 7.6 and not o.grounded, `{o.pos} {o.grounded}`)
end

-- F4: steps
do
	local function stepUp(h)
		local w = FakeWorld.new()
		w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 12) })
		w:add({ path = "Workspace.Obby.Step", center = v(6, h / 2, 0), size = v(12, 1 + h, 12) })
		local b = FakeBody.new(w, m, v(-4, 0.5, 0), 1)
		for _ = 1, 100 do
			FakeBody.apply(b, { move = FWD, jump = false }, 0.01)
		end
		return FakeBody.obs(b).pos
	end
	check("a 2.0 step is walked up", near(stepUp(2.0).y, 2.5, 0.05) and stepUp(2.0).x > 2, stepUp(2.0))
	check("a 2.25 step stops the walk", stepUp(2.25).x < 0.1 and near(stepUp(2.25).y, 0.5, 0.05), stepUp(2.25))
end

-- F12: under a ceiling the jump is cut short (clearance 4.78: 0.27 s in the air, 3.9 to 5.2 studs of travel)
do
	local w = course(40, function(cw)
		cw:add({ path = "Workspace.Obby.Slab", center = v(-6, 0.5 + m.bodyHeight + 4.78 + 0.5, 0), size = v(12, 1, 12) })
	end)
	local b = FakeBody.new(w, m, v(-11, 0.5, 0), 1)
	for _ = 1, 10 do
		FakeBody.apply(b, { move = FWD, jump = false }, 0.01)
	end
	local x0 = FakeBody.obs(b).pos.x
	FakeBody.apply(b, { move = FWD, jump = true }, 0.01)
	FakeBody.apply(b, { move = FWD, jump = false }, 0.01)
	local t, top = 0.01, 0
	while not FakeBody.obs(b).grounded and t < 3 do
		FakeBody.apply(b, { move = FWD, jump = false }, 0.01)
		t += 0.01
		top = math.max(top, FakeBody.obs(b).pos.y - 0.5)
	end
	check("under a ceiling the rise stops at the clearance", near(top, 4.78, 0.15), top)
	check("... the airtime is about 0.28 s", near(t, 0.28, 0.04), t)
	check("... and the travel is 3.3 to 5.2 studs", FakeBody.obs(b).pos.x - x0 >= 3.3 and FakeBody.obs(b).pos.x - x0 <= 5.2, FakeBody.obs(b).pos.x - x0)
end

-- a hazard kills; frames
do
	local w = course(6, function(cw)
		cw:add({ path = "Workspace.Obby.Lava", center = v(-2, 0.75, 0), size = v(2, 0.5, 12), hazard = true, collide = false })
	end)
	local b = FakeBody.new(w, m, v(-8, 0.5, 0), 1)
	for _ = 1, 60 do
		FakeBody.apply(b, { move = FWD, jump = false }, 0.01)
	end
	check("touching a hazard is death", FakeBody.obs(b).health == 0 and FakeBody.obs(b).pos.x < 0)
end
do
	local b = FakeBody.new(course(6), m, v(0, 0.5, 0), 7)
	local lo, hi, sum = math.huge, 0, 0
	for _ = 1, 500 do
		local dt = FakeBody.frame(b)
		lo, hi, sum = math.min(lo, dt), math.max(hi, dt), sum + dt
	end
	check("frames are 20 to 76 ms", lo >= 0.020 and hi <= 0.076, `{lo} {hi}`)
	check("... about 30 a second on average", sum / 500 >= 0.028 and sum / 500 <= 0.040, sum / 500)
	b.hitch = 0.25
	check("a hitch is the next frame, once", FakeBody.frame(b) == 0.25 and FakeBody.frame(b) <= 0.076)
	local c = FakeBody.new(course(6), m, v(0, 0.5, 0), 7)
	local d = FakeBody.new(course(6), m, v(0, 0.5, 0), 8)
	local c1, d1 = FakeBody.frame(c), FakeBody.frame(d)
	check("the same seed gives the same frames, another seed others", FakeBody.frame(FakeBody.new(course(6), m, v(0, 0.5, 0), 7)) == c1 and c1 ~= d1)
end

-- climbing a ledge's edge (F14, F15): A's top at 0.5; a slab 1 stud on whose top is `up` over it, `th` thick
-- (0: solid, down to 4 under A's top)
do
	local function ledge(up, th)
		local w = FakeWorld.new()
		w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 6) })
		local thick = if th > 0 then th else up + 4
		w:add({ path = "Workspace.Obby.B", center = v(7, 0.5 + up - thick / 2, 0), size = v(12, thick, 6) })
		return w
	end
	local STILL = v(0, 0, 0)
	-- jumps in place `back` before the slab's face (it is at x = 1), then is commanded `after(frame, body)` until
	-- it stands again; returns the body, its fastest rise while climbing, and whether it ever hung in a climb
	local function hop(up, th, back, after)
		local b = FakeBody.new(ledge(up, th), m, v(1 - back, 0.5, 0), 1)
		FakeBody.apply(b, { move = STILL, jump = true }, 0.01)
		local fastest, hung = 0, false
		for i = 1, 300 do
			FakeBody.apply(b, { move = after(i, b), jump = false }, 0.01)
			if b.climb then
				fastest = math.max(fastest, b.vel.y)
				hung = hung or (b.vel.y == 0 and i > 5)
			end
			if FakeBody.obs(b).grounded then
				break
			end
		end
		return b, fastest, hung
	end
	local function push()
		return FWD
	end
	local function still()
		return STILL
	end
	local b, fastest = hop(3, 1, 1.1, push)
	check("in the air, pushing at a thin slab's edge 3 over the feet: it climbs", b.climbs == 1, b.climbs)
	check("... straight up at 0.7 x WalkSpeed", near(fastest, 11.2, 0.01), fastest)
	check("... and ends standing on the ledge", FakeBody.standingOn(b) == "Workspace.Obby.B", FakeBody.standingOn(b))
	b = hop(3, 1, 1.1, function(i)
		return if i <= 5 then FWD else -FWD
	end)
	check("letting go of the push: it falls back", b.climbs == 1 and FakeBody.standingOn(b) == "Workspace.Obby.A", FakeBody.standingOn(b))
	-- the climb starts by itself, facing the edge within reach: the jump's rise is gone (F15)
	b = hop(5, 1, 1.1, still)
	check("facing a thin slab from 1.1 with no command: it starts to climb, and falls back with no push", b.climbs == 1 and FakeBody.standingOn(b) == "Workspace.Obby.A", `{b.climbs} {FakeBody.standingOn(b)}`)
	b = hop(5, 1, 1.5, still)
	check("from 1.5 before the face it doesn't", b.climbs == 0 and FakeBody.standingOn(b) == "Workspace.Obby.A", b.climbs)
	-- a slab 1.3 to 2.75 thick is a trap: the climb starts and hangs
	local hung
	b, fastest, hung = hop(5, 2, 1.1, function(i)
		return if i <= 150 then FWD else STILL
	end)
	check("a slab 2 thick: the climb starts and hangs under the push", b.climbs == 1 and hung and fastest == 0, `{b.climbs} {hung} {fastest}`)
	check("... and it falls back once the push stops", FakeBody.standingOn(b) == "Workspace.Obby.A", FakeBody.standingOn(b))
	-- ... but from a step back, moving in once the feet are within 1.85 under its top, the body gets on it
	b = hop(6, 2, 1.8, function(_, body)
		return if FakeBody.obs(body).pos.y >= 0.5 + 6 - 1.85 then FWD else STILL
	end)
	check("a slab 2 thick from 1.8 back, moving in late: on it, no climb", b.climbs == 0 and FakeBody.standingOn(b) == "Workspace.Obby.B", `{b.climbs} {FakeBody.standingOn(b)}`)
	-- a wall isn't climbed: pressed against it, the body gets on a top at most 1.8 over its feet
	b = hop(8.9, 0, 1.1, function(_, body)
		return if FakeBody.obs(body).pos.y >= 0.5 + 8.9 - 3.9 then FWD else STILL
	end)
	check("a wall 8.9 over the floor (rise 7.2 + 1.7): got over, no climb", b.climbs == 0 and FakeBody.standingOn(b) == "Workspace.Obby.B", `{b.climbs} {FakeBody.standingOn(b)}`)
	b = hop(9.2, 0, 1.1, function(_, body)
		return if FakeBody.obs(body).pos.y >= 0.5 + 9.2 - 3.9 then FWD else STILL
	end)
	check("a wall 9.2 over the floor (rise + 2.0): not", FakeBody.standingOn(b) == "Workspace.Obby.A", FakeBody.standingOn(b))
end

H.done()
