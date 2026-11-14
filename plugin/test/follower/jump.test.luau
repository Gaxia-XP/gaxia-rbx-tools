-- Follow jumps, drops and reaches the goal (plugin/follower/Follow.luau): 20 seeded runs a course, frames of 20
-- to 76 ms, a jump that takes effect a frame after its command.
local H = require("../pathfinder/harness")
local Sim = require("./Sim")
local Physics = require("../../pathfinder/Physics")
local check = H.check
local v = vector.create

local m = Sim.m
local LIMIT = Physics.realLimit(m, 0)

-- A: 12 x 1 x 6 with its far edge at x = 0; B the same, `gap` on and `dh` up; start on A, goal B
local function gapCourse(gap, dh, extra)
	return function()
		local w = Sim.world()
		w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 6) })
		local B = w:add({ path = "Workspace.Obby.B", center = v(gap + 6, dh or 0, 0), size = v(12, 1, 6) })
		if extra then
			extra(w)
		end
		return w, { start = v(-8, 0.5, 0), goal = B }
	end
end
local function runs(course, n)
	local out = {}
	for seed = 1, n or 20 do
		local w, o = course()
		o.seed = seed
		table.insert(out, Sim.go(w, o))
	end
	return out
end
local function reached(course)
	local n, why = 0, nil
	for _, run in runs(course) do
		if run.outcome and run.outcome.result == "reached" then
			n += 1
		else
			why = why or (run.outcome and run.outcome.result) or (run.plan and run.plan.summary) or "no outcome"
		end
	end
	return n, why
end
local function is20(name, course)
	local n, why = reached(course)
	check(name, n == 20, `{n} of 20; {why}`)
end

for _, pct in { 60, 75, 85, 90 } do
	is20(`a flat gap at {pct} %: 20 of 20 runs land and reach the goal`, gapCourse(LIMIT * pct / 100))
end

-- the take-off: the centre's offset past the edge when the jump happens. A jump takes effect a frame after
-- its command and a frame is 20 to 76 ms, so the follower commands early: never past 0.7 (the body would
-- no longer stand), and no more than 0.75 before the edge
do
	local lo, hi, n = math.huge, -math.huge, 0
	for _, run in runs(gapCourse(LIMIT * 0.9)) do
		for _, entry in run.log do
			if entry.takeoff then
				lo, hi, n = math.min(lo, entry.takeoff), math.max(hi, entry.takeoff), n + 1
			end
		end
	end
	check("at 90 % every jump's take-off is logged", n == 20, n)
	check("... between -0.75 and +0.7 past the edge", lo >= -0.75 and hi <= 0.7, `{lo} {hi}`)
end

is20("a ledge at 90 % of the rise: 20 of 20", gapCourse(3, Physics.rise(m) * 0.9))
-- a drop 30 down onto a 6 x 6 platform 2.2 away
is20("a drop 30 down onto a 6 x 6 platform 2.2 away: 20 of 20", function()
	local w = Sim.world()
	w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 6) })
	local B = w:add({ path = "Workspace.Obby.B", center = v(2.2 + 3, -30, 0), size = v(6, 1, 6) })
	return w, { start = v(-8, 0.5, 0), goal = B }
end)

-- a short jump lands where it was planned to
do
	local worst = 0
	local all = true
	for _, run in runs(gapCourse(4)) do
		all = all and run.outcome ~= nil and run.outcome.result == "reached"
		for _, entry in run.log do
			worst = math.max(worst, entry.miss or 0)
		end
	end
	check("a short jump (gap 4): 20 of 20", all)
	check("... lands within 1.5 studs of the planned landing", worst <= 1.5, worst)
end

-- a jump under a ceiling (F12): the full jump cut short; the slab's clearance is 4.78, the gap 70 % of the limit
-- under it
is20(
	"a jump under a ceiling: 20 of 20",
	gapCourse(0.7 * Physics.realLimitCapped(m, 0, 4.78), 0, function(w)
		w:add({ path = "Workspace.Obby.Slab", center = v(0, 0.5 + m.bodyHeight + 4.78 + 0.5, 0), size = v(16, 1, 6) })
	end)
)

-- three jumps in a row with turns
is20("three jumps in a row with turns: 20 of 20", function()
	local w = Sim.world()
	w:add({ path = "Workspace.Obby.P1", center = v(0, 0, 0), size = v(8, 1, 8) })
	w:add({ path = "Workspace.Obby.P2", center = v(14, 0, 0), size = v(8, 1, 8) })
	w:add({ path = "Workspace.Obby.P3", center = v(14, 0, 14), size = v(8, 1, 8) })
	local P4 = w:add({ path = "Workspace.Obby.P4", center = v(28, 2, 14), size = v(8, 1, 8) })
	return w, { start = v(-2, 0.5, 0), goal = P4 }
end)

-- Review Focus 2: the goal is where the character already stands
do
	local w = Sim.world()
	local A = w:add({ path = "Workspace.Obby.A", center = v(0, 0, 0), size = v(12, 1, 6) })
	local run = Sim.go(w, { start = v(0, 0.5, 0), goal = A })
	check(
		"a goal on the floor the character stands on: reached at once",
		run.outcome ~= nil and run.outcome.result == "reached" and run.time == 0 and #run.log == 0,
		run.outcome and run.outcome.result or run.plan.summary
	)
end

-- no jump is ever commanded in the air
do
	local air = 0
	for _, run in runs(gapCourse(LIMIT * 0.85), 10) do
		air += run.body.airJumps
	end
	check("no jump is commanded in the air", air == 0, air)
end

H.done()
