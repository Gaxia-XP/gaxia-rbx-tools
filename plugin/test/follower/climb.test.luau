-- The follower on a climb (M3; facts F5 and F19): it walks at the spot the climb ends on, through the truss.
-- The fake body climbs a truss it walks into at 0.7 x WalkSpeed, hangs when the move stops, and at the truss's
-- top walks on at that height until a floor is under its centre (FakeBody.luau). Frames are the fake's seeded
-- 20 to 76 ms unless a test says otherwise.
local H = require("../pathfinder/harness")
local Sim = require("./Sim")
local FakeBody = require("./FakeBody")
local FakeWorld = require("../pathfinder/FakeWorld")
local Mover = require("../../pathfinder/Mover")
local check, near = H.check, H.near
local v = vector.create

-- A's top at 0.5; B a block whose top is `top` over A's, its face at x = 6; a truss 2 x 2 before that face from
-- A's top to `trussTop` over it. The goal is a point on B's top, or with `onTruss` on the truss's top.
local function course(top: number?, trussTop: number, onTruss: boolean?)
	return function()
		local w = Sim.world()
		w:add({ path = "Workspace.Obby.A", center = v(0, 0, 0), size = v(12, 1, 12) })
		if top then
			w:add({ path = "Workspace.Obby.B", center = v(12, (top + 0.5 - 1) / 2, 0), size = v(12, top + 1.5, 12) })
		end
		w:add({ path = "Workspace.Obby.T", center = v(5, 0.5 + trussTop / 2, 0), size = v(2, trussTop, 2), truss = true })
		local goal = if onTruss then v(5, 0.5 + trussTop, 0) else v(12, (top or 0) + 0.5, 0)
		return w, { start = v(-3, 0.5, 0), goal = goal }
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

-- the fake body on a truss
do
	local m = Mover.new()
	local w = FakeWorld.new()
	w:add({ path = "Workspace.Obby.A", center = v(0, 0, 0), size = v(12, 1, 12) })
	w:add({ path = "Workspace.Obby.T", center = v(5, 5.5, 0), size = v(2, 10, 2), truss = true })
	local b = FakeBody.new(w, m, v(2, 0.5, 0))
	local FWD = v(1, 0, 0)
	for _ = 1, 30 do
		FakeBody.apply(b, { move = FWD, jump = false }, 0.01)
	end
	local y0 = FakeBody.obs(b).pos.y
	for _ = 1, 50 do
		FakeBody.apply(b, { move = FWD, jump = false }, 0.01)
	end
	local o = FakeBody.obs(b)
	check("the fake body walks into a truss and rises at 0.7 x WalkSpeed", y0 > 0.5 and near((o.pos.y - y0) / 0.5, 0.7 * m.walkSpeed, 0.05), `{y0} {o.pos}`)
	check("... seen as not standing, with no horizontal speed", not o.grounded and math.abs(o.vel.x) < 0.01, `{o.grounded} {o.vel}`)
	for _ = 1, 50 do
		FakeBody.apply(b, { move = v(0, 0, 0), jump = false }, 0.01)
	end
	check("with no move it hangs where it is", near(FakeBody.obs(b).pos.y, o.pos.y, 0.01), FakeBody.obs(b).pos)
	for _ = 1, 200 do
		FakeBody.apply(b, { move = FWD * 0.3, jump = false }, 0.01)
		if FakeBody.obs(b).grounded then
			break
		end
	end
	o = FakeBody.obs(b)
	check("pushed on, it comes to stand on the truss's top", o.grounded and near(o.pos.y, 10.5, 0.01) and FakeBody.standingOn(b) == "Workspace.Obby.T", `{o.pos} {FakeBody.standingOn(b)}`)
end

is20("a floor 12 up behind a truss: 20 of 20", course(12, 12))
is20("a floor 2 over the truss's top: 20 of 20", course(12, 10))
is20("a floor 8 up behind a truss 14 high (a climb, then a drop from its top): 20 of 20", course(8, 14))
is20("a goal on top of a truss that stands alone: 20 of 20", course(nil, 12, true))
is20("... at WalkSpeed 32", course(nil, 12, true), { mover = Mover.new({ walkSpeed = 32 }) })
is20("... with frames of 6 to 11 ms", course(nil, 12, true), { frames = { 0.006, 0.011 } })
is20("a floor 12 up behind a truss at WalkSpeed 32: 20 of 20", course(12, 12), { mover = Mover.new({ walkSpeed = 32 }) })

-- (the review) the top of a truss that stands alone is 2 studs across: with steady frames of 76 ms at WalkSpeed
-- 32 a step at full speed is 2.4 studs, so the last studs have to be paced, and it must stand there to be done
is20("a goal on top of a truss that stands alone, WalkSpeed 32, steady frames of 76 ms: 20 of 20", course(nil, 12, true), { mover = Mover.new({ walkSpeed = 32 }), frame = 0.076 })
do
	local lowest = math.huge
	for seed = 1, 20 do
		local w, o = course(nil, 12, true)()
		o.seed, o.mover, o.frame = seed, Mover.new({ walkSpeed = 32 }), 0.076
		local up = false
		for _, smp in Sim.go(w, o).samples do
			up = up or smp.pos.y >= 12
			if up then
				lowest = math.min(lowest, smp.pos.y)
			end
		end
	end
	check("... and once up there it never drops off the top", lowest >= 12, lowest)
end
do
	-- a floor 2 studs behind the truss, 12 up: the fake body does not walk on air to it from the truss's top
	local m = Mover.new()
	local w = FakeWorld.new()
	w:add({ path = "Workspace.Obby.A", center = v(0, 0, 0), size = v(12, 1, 12) })
	w:add({ path = "Workspace.Obby.T", center = v(5, 6.5, 0), size = v(2, 12, 2), truss = true })
	w:add({ path = "Workspace.Obby.B", center = v(14, 12, 0), size = v(12, 1, 12) })
	local b = FakeBody.new(w, m, v(2, 0.5, 0))
	for _ = 1, 400 do
		FakeBody.apply(b, { move = v(1, 0, 0), jump = false }, 0.01)
	end
	check("the fake body pushed on past a truss's top walks off it and falls: it is not carried over a gap", FakeBody.standingOn(b) ~= "Workspace.Obby.B", `{FakeBody.obs(b).pos} {FakeBody.standingOn(b)}`)
end

-- the climb in the run's log and its time
do
	local _, _, run = reached(course(12, 12))
	local entry = nil
	for _, e in run.log do
		if run.track[e.segment].kind == "climb" then
			entry = e
		end
	end
	check("the climb is one entry of the log, done", entry ~= nil and entry.result == "done", entry and entry.result)
	check("... and took about its height at 0.7 x WalkSpeed", entry ~= nil and entry.time >= 12 / 11.2 and entry.time <= 12 / 11.2 + 1.5, entry and entry.time)
end

-- a truss whose top was taken away after the plan: the run ends, it does not hang there for ever
do
	local w, o = course(12, 12)()
	local w2 = Sim.world()
	w2:add({ path = "Workspace.Obby.A", center = v(0, 0, 0), size = v(12, 1, 12) })
	w2:add({ path = "Workspace.Obby.B", center = v(12, 5.75, 0), size = v(12, 13.5, 12) })
	w2:add({ path = "Workspace.Obby.T", center = v(5, 3.5, 0), size = v(2, 6, 2), truss = true })
	local _, track, goalPoint, radius = Sim.plan(w, o)
	local run = Sim.run(w2, track, o.start, goalPoint, radius, { seed = 1 })
	check("a truss shorter than planned: the run ends stuck, on the climb", run.outcome ~= nil and run.outcome.result == "stuck" and track[run.outcome.segment].kind == "climb", run.outcome and `{run.outcome.result} {run.outcome.segment}`)
end

H.done()
