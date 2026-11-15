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
-- run along +x from x = -8 and jump on the first 10 ms frame with the centre `offset` past A's edge
local function jumpFrom(w, offset)
	local b = FakeBody.new(w, m, v(-8, 0.5, 0), 1)
	local t, air = 0, 0
	while t < 6 do
		local o = FakeBody.obs(b)
		local jump = b.jumps == 0 and o.grounded and o.pos.x >= offset
		FakeBody.apply(b, { move = FWD, jump = jump }, 0.01)
		t += 0.01
		o = FakeBody.obs(b)
		if b.jumps > 0 and not o.grounded then
			air += 0.01
		end
		if (b.jumps > 0 and o.grounded) or o.pos.y < -20 then
			break
		end
	end
	return { landedOn = FakeBody.standingOn(b), jumped = b.jumps > 0, air = air, x = FakeBody.obs(b).pos.x }
end

-- F2: ground speed is WalkSpeed x magnitude from the first frame
do
	local b = FakeBody.new(course(6), m, v(-10, 0.5, 0), 1)
	FakeBody.apply(b, { move = FWD * 0.5, jump = false }, 0.02)
	check("ground speed follows the magnitude", near(vector.magnitude(FakeBody.obs(b).vel), 8), vector.magnitude(FakeBody.obs(b).vel))
	FakeBody.apply(b, { move = FWD, jump = false }, 0.02)
	check("... and is WalkSpeed at magnitude 1, at once", near(vector.magnitude(FakeBody.obs(b).vel), 16))
	FakeBody.apply(b, STILL, 0.02)
	check("... and stops at once", near(vector.magnitude(FakeBody.obs(b).vel), 0))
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

-- F11: at WalkSpeed 16 the largest gap cleared was 11.25 (11.5 failed 3 times); no jump 1.0 past the edge
check("a running jump from the edge clears 11.25", jumpFrom(course(11.25), 0.2).landedOn == "Workspace.Obby.B")
check("... and not 12.0", jumpFrom(course(12.0), 0.2).landedOn ~= "Workspace.Obby.B")
check("a 6-stud gap is cleared with room", jumpFrom(course(6), 0.2).landedOn == "Workspace.Obby.B")
check("no jump once the centre is 1.0 past the edge", jumpFrom(course(6), 1.0).jumped == false)

-- F11 at WalkSpeed 24: the body still stands 1.69 past the edge (0.75 at 16), and clears 17.5
do
	local fast = Mover.new({ walkSpeed = 24 })
	local function standsAt(x)
		local w = course(40)
		local b = FakeBody.new(w, fast, v(-2, 0.5, 0), 1)
		for _ = 1, 400 do
			if FakeBody.obs(b).pos.x >= x or not FakeBody.obs(b).grounded then
				break
			end
			FakeBody.apply(b, { move = FWD, jump = false }, 0.002)
		end
		return FakeBody.obs(b).grounded
	end
	check("at WalkSpeed 24 it still stands 1.6 past the edge", standsAt(1.6))
	check("... and not 1.8 past it", not standsAt(1.8))
	check("at WalkSpeed 16 it does not stand 0.9 past the edge", (function()
		local b = FakeBody.new(course(40), m, v(-2, 0.5, 0), 1)
		for _ = 1, 400 do
			if FakeBody.obs(b).pos.x >= 0.9 or not FakeBody.obs(b).grounded then
				break
			end
			FakeBody.apply(b, { move = FWD, jump = false }, 0.002)
		end
		return not FakeBody.obs(b).grounded
	end)())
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

-- climbing a ledge's edge (F14): A's top at 0.5, a slab 1 on whose top is `up` over it
do
	local function ledge(up)
		local w = FakeWorld.new()
		w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 6) })
		w:add({ path = "Workspace.Obby.B", center = v(7, up, 0), size = v(12, 1, 6) })
		return w
	end
	local STILL = v(0, 0, 0)
	-- jumps in place 0.1 before A's edge, then is commanded `after(frame)` until it stands again
	local function hop(up, after)
		local b = FakeBody.new(ledge(up), m, v(-0.1, 0.5, 0), 1)
		FakeBody.apply(b, { move = STILL, jump = true }, 0.01)
		local fastest, drift = 0, 0
		for i = 1, 300 do
			FakeBody.apply(b, { move = after(i), jump = false }, 0.01)
			if b.climb then
				fastest, drift = math.max(fastest, b.vel.y), math.max(drift, math.abs(b.vel.x))
			end
			if FakeBody.obs(b).grounded then
				break
			end
		end
		return b, fastest, drift
	end
	local b, fastest, drift = hop(3, function()
		return FWD
	end)
	check("in the air, pushing at an edge 3 over the feet: it climbs", b.climbs == 1, b.climbs)
	check("... straight up at 0.7 x WalkSpeed", near(fastest, 11.2, 0.01) and drift == 0, `{fastest} {drift}`)
	check("... and ends standing on the ledge", FakeBody.standingOn(b) == "Workspace.Obby.B", FakeBody.standingOn(b))
	b = hop(3, function(i)
		return if i <= 5 then FWD else -FWD
	end)
	check("letting go of the push: it falls back", b.climbs == 1 and FakeBody.standingOn(b) == "Workspace.Obby.A", FakeBody.standingOn(b))
	b = hop(5, function()
		return STILL
	end)
	check("hanging still in front of a ledge it rose past: it doesn't climb or land on it", b.climbs == 0 and FakeBody.standingOn(b) == "Workspace.Obby.A", FakeBody.standingOn(b))
end

H.done()
