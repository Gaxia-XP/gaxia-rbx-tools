-- Riding a moving platform (M4; fact F23): Ride.path, Ride.docks on a FakeWorld, and the ride step by step
-- against a small model of what F23 measured: a platform 6 x 1 x 6 that shuttles between two floors (or up and
-- down beside one), which carries the body or (a tweened, anchored one) does not; the body walks at WalkSpeed
-- where the move points, stands on what is under its feet (a floor or the platform, 0.9 past their edges, as
-- gaps to 2 studs were crossed), steps up to the step height, and falls where nothing is.
local H = require("../pathfinder/harness")
local FakeWorld = require("../pathfinder/FakeWorld")
local Mover = require("../../pathfinder/Mover")
local Ride = require("../../follower/Ride")
local check, near = H.check, H.near
local v = vector.create

local m = Mover.new()
local HALF = v(3, 0.5, 3)
local RIGHT, BACK = v(1, 0, 0), v(0, 0, 1)
local SLACK = 0.9

type Opts = { len: number?, gap: number?, speed: number?, dwell: number?, carried: boolean?, rise: number?, timeout: number?, stuck: boolean?, idle: boolean? }

-- One ride in the model. Returns the outcome, the body's last place, and the seconds it took.
local function ride(o: Opts)
	local len, gap, speed, dwell = o.len or 24, o.gap or 0.2, o.speed or 8, o.dwell or 1
	local rise = o.rise
	local a = v(gap + 3, -0.5, 0)
	local b = if rise then v(gap + 3, rise - 0.5, 0) else v(len - gap - 3, -0.5, 0)
	local floors = {
		{ x0 = -12, x1 = 0, top = 0 },
		if rise then { x0 = 6 + 2 * gap, x1 = 18 + 2 * gap, top = rise } else { x0 = len, x1 = len + 12, top = 0 },
	}
	local from: Ride.Dock = { point = v(-1.2, 0, 0), dir = v(-1, 0, 0), out = gap }
	local to: Ride.Dock = { point = v(floors[2].x0 + 1.2, floors[2].top, 0), dir = v(1, 0, 0), out = gap }
	local span = vector.magnitude(b - a)
	local T = span / speed
	local period = 2 * (T + dwell)
	-- the platform's centre at time t: it starts half way back toward `a`
	local function platAt(t: number): vector
		if o.stuck then
			return b
		end
		local s = (t + T + dwell + T / 2) % period
		local f: number
		if s < T then
			f = s / T
		elseif s < T + dwell then
			f = 1
		elseif s < 2 * T + dwell then
			f = 1 - (s - T - dwell) / T
		else
			f = 0
		end
		return a + (b - a) * f
	end
	local r = Ride.new(m, { from = from, to = to, a = a, b = b, half = HALF, right = RIGHT, back = BACK, timeout = o.timeout or 40 })
	local pos, vy, grounded = from.point, 0, true
	local t, dt = 0, 1 / 60
	local rode = false
	while t < 60 do
		local plat = platAt(t)
		local cmd = Ride.step(r, { pos = pos, vel = vector.zero, grounded = grounded, health = 100 }, plat, dt)
		if Ride.outcome(r) then
			break
		end
		local move = cmd.move
		if o.idle and rode then
			move = vector.zero -- a body that stands still once it is on (the model's own check)
		end
		local nextPlat = platAt(t + dt)
		local onPlat = grounded
			and math.abs(pos.x - plat.x) <= HALF.x + SLACK
			and math.abs(pos.z - plat.z) <= HALF.z + SLACK
			and math.abs(pos.y - (plat.y + HALF.y)) < 0.6
		rode = rode or (onPlat and math.abs(pos.x - plat.x) <= HALF.x)
		local x, z = pos.x + move.x * m.walkSpeed * dt, pos.z + move.z * m.walkSpeed * dt
		if onPlat and o.carried then
			x += nextPlat.x - plat.x
			z += nextPlat.z - plat.z
		end
		-- what is under the feet there: the highest top not over the step height
		local y = if onPlat then pos.y + (nextPlat.y - plat.y) else pos.y
		local best: number? = nil
		local tops = { { x0 = nextPlat.x - HALF.x, x1 = nextPlat.x + HALF.x, top = nextPlat.y + HALF.y } }
		for _, f in floors do
			table.insert(tops, f)
		end
		for _, f in tops do
			if x >= f.x0 - SLACK and x <= f.x1 + SLACK and math.abs(z) <= 6 and f.top <= y + m.stepHeight + 1e-3 and (best == nil or f.top > best) then
				best = f.top
			end
		end
		if grounded and best ~= nil and best >= y - 0.6 then
			pos, vy = v(x, best, z), 0
		else
			vy -= 196.2 * dt
			local ny = y + vy * dt
			if best ~= nil and ny <= best then
				pos, vy, grounded = v(x, best, z), 0, true
			else
				pos, grounded = v(x, ny, z), false
			end
		end
		t += dt
	end
	return Ride.outcome(r), pos, t, to
end

local function rides(name: string, o: Opts)
	local out, pos, t, to = ride(o)
	check(name, out ~= nil and out.result == "rode" and vector.magnitude(pos - to.point) <= 1.5, out and `{out.result} {out.detail} at {pos} after {t}` or `no outcome, at {pos}`)
end

rides("a platform that waits a second at each end, not carried (a tween): ridden", {})
rides("... one that turns round at once", { dwell = 0 })
rides("... at 16 studs/s", { speed = 16 })
rides("... one that carries the body", { carried = true })
rides("... a stud and a bit from each floor", { gap = 1.2 })
rides("a lift 12 up beside the floor, not carried", { rise = 12 })
rides("... one that carries", { rise = 12, carried = true })
rides("a lift 12 down beside the floor", { rise = -12 })

-- the model's own check: standing still on a platform that does not carry, the body is left behind (F23)
do
	local out, pos = ride({ idle = true })
	check("the model: a body that stands still on a tweened platform falls", out ~= nil and out.result == "failed" and out.detail == "fell off it", out and `{out.result} {out.detail} {pos}`)
end
do
	local out = ride({ speed = 32 })
	check("a platform faster than the walk that does not carry: the ride fails, it fell", out ~= nil and out.result == "failed" and out.detail == "fell off it", out and `{out.result} {out.detail}`)
end
do
	local out, pos, t = ride({ stuck = true, timeout = 5 })
	check("a platform that never comes: the ride fails after its time, still waiting", out ~= nil and out.result == "failed" and string.find(out.detail or "", "waiting for it", 1, true) ~= nil and near(t, 5, 0.2) and near(pos.x, -1.2, 0.3), out and `{out.result} {out.detail} {t} {pos}`)
end

-- a platform that is leaving its end is not walked onto: the next time round (hand-fed steps)
do
	local a, b = v(3.2, -0.5, 0), v(20.8, -0.5, 0)
	local from: Ride.Dock = { point = v(-1.2, 0, 0), dir = v(-1, 0, 0), out = 0.2 }
	local to: Ride.Dock = { point = v(25.2, 0, 0), dir = v(1, 0, 0), out = 0.2 }
	local function fresh()
		return Ride.new(m, { from = from, to = to, a = a, b = b, half = HALF, right = RIGHT, back = BACK, timeout = 40 })
	end
	local body = { pos = from.point, vel = vector.zero, grounded = true, health = 100 }
	local r = fresh()
	Ride.step(r, body, a + v(0.2, 0, 0), 1 / 60)
	Ride.step(r, body, a + v(0.4, 0, 0), 1 / 60)
	check("a platform 0.4 from its end and leaving: the body waits", r.phase == "wait", r.phase)
	r = fresh()
	Ride.step(r, body, a + v(0.6, 0, 0), 1 / 60)
	Ride.step(r, body, a + v(0.4, 0, 0), 1 / 60)
	check("... 0.4 from its end and coming: it walks on", r.phase == "board", r.phase)
	r = fresh()
	Ride.step(r, body, a, 1 / 60)
	Ride.step(r, body, a, 1 / 60)
	check("... standing at its end: it walks on", r.phase == "board", r.phase)
	-- it left while the body was still on the floor, a stud and more away: back to waiting
	local cmd = Ride.step(r, body, a + v(0.5, 0, 0), 1 / 60)
	check("... and when it leaves before the body is on it, the body goes back to wait", r.phase == "wait" and cmd.move.x <= 0, `{r.phase} {cmd.move}`)
end

-- getting off where the far floor is as far from the platform as a standing place may be (2.2), from a
-- platform that waits at its end; a lift coming down fast is not walked onto while its top is over a step; a
-- body that dies ends the ride (hand-fed steps)
do
	local a, b = v(3.2, -0.5, 0), v(20.8, -0.5, 0)
	local from: Ride.Dock = { point = v(-1.2, 0, 0), dir = v(-1, 0, 0), out = 0.2 }
	local wide: Ride.Dock = { point = v(b.x + 3 + 2.2 + m.bodyWidth / 2, 0, 0), dir = v(1, 0, 0), out = 2.2 }
	local r = Ride.new(m, { from = from, to = wide, a = a, b = b, half = HALF, right = RIGHT, back = BACK, timeout = 40 })
	r.phase = "ride"
	local held = { pos = v(b.x + 3 - 1.25, 0, 0), vel = vector.zero, grounded = true, health = 100 }
	Ride.step(r, held, b, 1 / 60)
	Ride.step(r, held, b, 1 / 60)
	check("at the far end, waiting, the floor 2.2 from its edge: the body walks off", r.phase == "off", r.phase)
	r = Ride.new(m, { from = from, to = wide, a = a, b = b, half = HALF, right = RIGHT, back = BACK, timeout = 40 })
	r.phase = "ride"
	local mid = v(12, -0.5, 0)
	Ride.step(r, { pos = v(12 + 3 - 1.25, 0, 0), vel = vector.zero, grounded = true, health = 100 }, mid, 1 / 60)
	check("... and not from the middle of its way", r.phase == "ride", r.phase)

	local low, high = v(3.2, -0.5, 0), v(3.2, 11.5, 0)
	local top: Ride.Dock = { point = v(7.5, 12, 0), dir = v(1, 0, 0), out = 0.2 }
	local lift = Ride.new(m, { from = from, to = top, a = low, b = high, half = HALF, right = RIGHT, back = BACK, timeout = 40 })
	local body = { pos = from.point, vel = vector.zero, grounded = true, health = 100 }
	Ride.step(lift, body, low + v(0, 3 + 16 / 60, 0), 1 / 60)
	Ride.step(lift, body, low + v(0, 3, 0), 1 / 60)
	check("a lift coming down at 16 studs/s, its top 3 over the floor: not walked onto yet", lift.phase == "wait", lift.phase)
	Ride.step(lift, body, low + v(0, 1.5, 0), 1 / 60)
	check("... 1.5 over the floor (a step): walked onto", lift.phase == "board", lift.phase)

	local dead = Ride.new(m, { from = from, to = wide, a = a, b = b, half = HALF, right = RIGHT, back = BACK, timeout = 40 })
	Ride.step(dead, { pos = from.point, vel = vector.zero, grounded = true, health = 0 }, a, 1 / 60)
	local out = Ride.outcome(dead)
	check("a body that died: the ride fails and says so", out ~= nil and out.result == "failed" and out.detail == "died", out and out.detail)
end

-- the two ends from what was seen
do
	local seen = {}
	for i = 0, 40 do
		table.insert(seen, v(3 + math.min(i, 30) * 0.5, 10, 5))
	end
	for i = 0, 20 do
		table.insert(seen, v(18 - i * 0.5, 10, 5))
	end
	local p = Ride.path(seen)
	check("the path of a platform seen going and coming back: its two ends", p ~= nil and near(p.span, 15) and near(math.min(p.a.x, p.b.x), 3) and near(math.max(p.a.x, p.b.x), 18), p and `{p.a} {p.b}`)
	check("a part that moved less than 2 studs is no platform", Ride.path({ v(0, 0, 0), v(0.5, 0, 0), v(1.5, 0, 0) }) == nil)
	check("nothing seen: no path", Ride.path({}) == nil)
end

-- where to stand beside it (the world holds the floors, not the platform)
do
	local w = FakeWorld.new()
	w:add({ path = "Workspace.Obby.A", center = v(-6, -0.5, 0), size = v(12, 1, 12) })
	w:add({ path = "Workspace.Obby.B", center = v(30, -0.5, 0), size = v(12, 1, 12) })
	local a, b = v(3.2, -0.5, 0), v(20.8, -0.5, 0)
	local docks = Ride.docks(w, m, a, HALF, RIGHT, BACK)
	check("beside the end by floor A: one place to stand, on A, out from the platform's -x side", #docks == 1 and near(docks[1].dir.x, -1) and near(docks[1].point.y, 0) and docks[1].point.x < 0 and docks[1].point.x > -1.5, #docks .. (docks[1] and ` {docks[1].point} {docks[1].dir}` or ""))
	docks = Ride.docks(w, m, b, HALF, RIGHT, BACK)
	check("beside the end by floor B: on B, out from its +x side", #docks == 1 and near(docks[1].dir.x, 1) and docks[1].point.x > 24 and docks[1].point.x < 25.5, #docks .. (docks[1] and ` {docks[1].point}` or ""))
	check("in the middle of its way there is nowhere to stand", #Ride.docks(w, m, v(12, -0.5, 0), HALF, RIGHT, BACK) == 0)
	-- a floor over the step height is no dock; one a little under the platform's top is
	local w2 = FakeWorld.new()
	w2:add({ path = "Workspace.Obby.High", center = v(-6, 2.5, 0), size = v(12, 1, 12) })
	check("a floor 3 over the platform's top is not stepped onto", #Ride.docks(w2, m, a, HALF, RIGHT, BACK) == 0)
	local w3 = FakeWorld.new()
	w3:add({ path = "Workspace.Obby.Low", center = v(-6, -3.5, 0), size = v(12, 1, 12) })
	docks = Ride.docks(w3, m, a, HALF, RIGHT, BACK)
	check("a floor 3 under it is", #docks == 1 and near(docks[1].point.y, -3), #docks)
	-- a wall where the body would stand, and a kill part there
	local w4 = FakeWorld.new()
	w4:add({ path = "Workspace.Obby.A", center = v(-6, -0.5, 0), size = v(12, 1, 12) })
	w4:add({ path = "Workspace.Obby.Wall", center = v(-6, 5, 0), size = v(12, 10, 12) })
	check("a floor with a wall on it is no place to stand", #Ride.docks(w4, m, a, HALF, RIGHT, BACK) == 0)
	local w5 = FakeWorld.new()
	w5:add({ path = "Workspace.Obby.A", center = v(-6, -0.5, 0), size = v(12, 1, 12) })
	w5:add({ path = "Workspace.Obby.Kill", center = v(-6, 0.25, 0), size = v(12, 0.5, 12), hazard = true, collide = false })
	check("... nor one under a kill part", #Ride.docks(w5, m, a, HALF, RIGHT, BACK) == 0)
end

H.done()
