-- The follower on a swim (M3; facts F6 and F20): along the swim's points like a walk, with a jump while it
-- swims near the bank it gets out onto. The fake body swims once its feet are 2 studs under water, floats with
-- its feet about 4 under the surface, moves at 0.74 x WalkSpeed, and gets out only with a jump, onto a bank up
-- to 6 over the surface (FakeBody.luau). Frames are the fake's seeded 20 to 76 ms unless a test says otherwise.
local H = require("../pathfinder/harness")
local Sim = require("./Sim")
local FakeBody = require("./FakeBody")
local FakeWorld = require("../pathfinder/FakeWorld")
local Follow = require("../../follower/Follow")
local Mover = require("../../pathfinder/Mover")
local check, near = H.check, H.near
local v = vector.create

-- a pool `len` long (its surface at -0.5) between two banks: A's top a stud over the water, B's `out` over it
local function pool(w, len: number, out: number)
	w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 12) })
	w:add({ path = "Workspace.Terrain", center = v(len / 2, -6.5, 0), size = v(len, 12, 12), water = true, shape = "Terrain" })
	w:add({ path = "Workspace.Obby.B", center = v(len + 6, (out - 0.5) - 6, 0), size = v(12, 12, 12) })
end
local function course(len: number, out: number)
	return function()
		local w = Sim.world()
		pool(w, len, out)
		return w, { start = v(-6, 0.5, 0), goal = v(len + 6, out - 0.5, 0), roots = { { "Workspace" } } }
	end
end
local function reached(make, extra): (number, string?, any)
	local n, why, last = 0, nil, nil
	for seed = 1, 20 do
		local w, o = make()
		o.seed = seed
		for k, x in extra or {} do
			o[k] = x
		end
		local run = Sim.go(w, o)
		last = run
		if run.outcome and run.outcome.result == "reached" then
			n += 1
		else
			why = why or (run.outcome and `{run.outcome.result}: {run.outcome.detail}`) or (run.plan and run.plan.summary) or "no outcome"
		end
	end
	return n, why, last
end
local function is20(name: string, make, extra)
	local n, why = reached(make, extra)
	check(name, n == 20, `{n} of 20; {why}`)
end

-- the fake body in water
do
	local m = Mover.new()
	local w = FakeWorld.new()
	pool(w, 24, 3)
	local b = FakeBody.new(w, m, v(-2, 0.5, 0))
	local FWD = v(1, 0, 0)
	local function run(seconds: number, cmd)
		for _ = 1, math.round(seconds / 0.01) do
			FakeBody.apply(b, cmd, 0.01)
		end
		return FakeBody.obs(b)
	end
	local o = run(1.5, { move = FWD, jump = false })
	check("the fake body walks off the bank and swims", o.swimming == true and not o.grounded, `{o.swimming} {o.grounded} {o.pos}`)
	check("... with its feet about 4 under the surface", near(o.pos.y, -0.5 - 4.1, 0.3), o.pos)
	local x0 = o.pos.x
	o = run(0.5, { move = FWD, jump = false })
	check("... at 0.74 x WalkSpeed", near((o.pos.x - x0) / 0.5, 0.74 * m.walkSpeed, 0.1), (o.pos.x - x0) / 0.5)
	o = run(3, { move = FWD, jump = false })
	check("with the move alone it stays in the water at the far bank", o.swimming == true and o.pos.x < 24, o.pos)
	for _ = 1, 100 do
		FakeBody.apply(b, { move = FWD, jump = true }, 0.01)
		if FakeBody.obs(b).grounded then
			break
		end
	end
	o = FakeBody.obs(b)
	check("with a jump there it gets out onto the bank 3 over the water", o.grounded and not o.swimming and near(o.pos.y, 2.5, 0.01) and o.pos.x > 24, `{o.grounded} {o.pos}`)
	check("... and jumps commanded in the water are not jumps in the air", b.airJumps == 0, b.airJumps)
	local w7 = FakeWorld.new()
	pool(w7, 24, 7)
	b = FakeBody.new(w7, m, v(-2, 0.5, 0))
	run(4, { move = FWD, jump = false })
	o = run(2, { move = FWD, jump = true })
	check("a bank 7 over the water is not got onto", o.swimming == true, o.pos)
end

-- the fake body getting in from a height (F20: the feet go 4.6 to 4.8 under the surface from half a stud over
-- it, 6.5 to 6.6 from 12), over a kill part, and under a deck
do
	local m = Mover.new()
	local FWD = v(1, 0, 0)
	local function deepest(up: number): number
		local w = FakeWorld.new()
		w:add({ path = "Workspace.Obby.A", center = v(-6, up - 1, 0), size = v(12, 1, 12) })
		w:add({ path = "Workspace.Terrain", center = v(12, -6.5, 0), size = v(24, 12, 12), water = true, shape = "Terrain" })
		local b = FakeBody.new(w, m, v(-2, up - 0.5, 0))
		local low = math.huge
		for _ = 1, 150 do
			FakeBody.apply(b, { move = FWD, jump = false }, 0.01)
			low = math.min(low, FakeBody.obs(b).pos.y)
		end
		return -0.5 - low
	end
	check("getting in from half a stud over the water its feet go about 4.7 under the surface", near(deepest(0.5), 4.7, 0.2), deepest(0.5))
	check("... from 12 over it, about 6.6", near(deepest(12), 6.6, 0.3), deepest(12))

	local wk = FakeWorld.new()
	pool(wk, 24, 1)
	wk:add({ path = "Workspace.Obby.Kill", center = v(12, -0.5 - 4.4, 0), size = v(24, 0.4, 12), hazard = true, collide = false })
	local b = FakeBody.new(wk, m, v(-2, 0.5, 0))
	for _ = 1, 300 do
		FakeBody.apply(b, { move = FWD, jump = false }, 0.01)
	end
	check("it dies getting in over a kill part 4.4 under the surface", FakeBody.obs(b).health <= 0, FakeBody.obs(b).pos)

	-- a deck 3 over the water (its underside 2 over it), the far bank out of reach
	local wd = FakeWorld.new()
	pool(wd, 24, 9)
	wd:add({ path = "Workspace.Obby.Deck", center = v(12, 2, 0), size = v(8, 1, 12) })
	b = FakeBody.new(wd, m, v(-2, 0.5, 0))
	for _ = 1, 1000 do
		if FakeBody.obs(b).pos.x >= 10 then
			break
		end
		FakeBody.apply(b, { move = FWD, jump = false }, 0.01)
	end
	local stood = false
	for _ = 1, 60 do
		FakeBody.apply(b, { move = FWD, jump = true }, 0.01)
		stood = stood or FakeBody.obs(b).grounded
	end
	local o = FakeBody.obs(b)
	check("under a deck a jump does not put it on the deck", not stood and o.swimming == true and o.pos.y < 0, `{stood} {o.swimming} {o.pos}`)
end

is20("a pool 24 across, out onto a bank a stud over the water: 20 of 20", course(24, 1))
is20("... onto a bank 4 over the water", course(24, 4))
is20("... at WalkSpeed 32", course(24, 1), { mover = Mover.new({ walkSpeed = 32 }) })
is20("... with frames of 6 to 11 ms", course(24, 1), { frames = { 0.006, 0.011 } })
is20("a pool 60 across", course(60, 2))

-- the swim in the run's log and its time
do
	local _, _, run = reached(course(24, 1))
	local entry = nil
	for _, e in run.log do
		if run.track[e.segment].kind == "swim" then
			entry = e
		end
	end
	check("the swim is one entry of the log, done", entry ~= nil and entry.result == "done", entry and entry.result)
	-- (about 21 of the 24 studs are swum: the body's centre stays a stud from each bank's face)
	check("... and took about its length at 0.74 x WalkSpeed", entry ~= nil and entry.time >= 20 / 11.84 and entry.time <= 24 / 11.84 + 1.5, entry and entry.time)
end

-- a bank that turned out higher than planned: the run ends, it does not swim against the face for ever
do
	local w, o = course(24, 1)()
	local w2 = Sim.world()
	pool(w2, 24, 9)
	local _, track, goalPoint, radius = Sim.plan(w, o)
	local run = Sim.run(w2, track, o.start, goalPoint, radius, { seed = 1 })
	check("a bank higher than planned: the run ends stuck, on the swim", run.outcome ~= nil and run.outcome.result == "stuck" and track[run.outcome.segment].kind == "swim", run.outcome and `{run.outcome.result} {run.outcome.segment}`)
end

-- a wall across the pool, its top 2 over the water: out onto it, in again, and out at the far bank
is20("a low wall across the pool is got over: 20 of 20", function()
	local w = Sim.world()
	pool(w, 24, 1)
	w:add({ path = "Workspace.Obby.Div", center = v(12.5, -5, 0), size = v(1, 13, 12) })
	return w, { start = v(-6, 0.5, 0), goal = v(30, 0.5, 0), roots = { { "Workspace" } } }
end)

-- the jump is commanded only while the Humanoid swims (a hand-fed step, near the swim's end)
do
	local track = { { kind = "swim", move = 1, points = { v(0, 0.5, 0), v(1, -0.5, 0), v(23, -0.5, 0), v(25, 0.5, 0) } } }
	local function jumps(swimming: boolean): boolean
		local f = Follow.new(track :: any, Sim.m, { timeout = 60, goal = v(25, 0.5, 0), goalRadius = 3 })
		local cmd = Follow.step(f, { pos = v(23, -4.6, 0), vel = v(11, 0, 0), grounded = false, health = 100, swimming = swimming }, 0)
		return cmd.jump
	end
	check("near the bank, swimming: a jump is commanded", jumps(true))
	check("... not swimming (in the air over the water): none", not jumps(false))
end

H.done()
