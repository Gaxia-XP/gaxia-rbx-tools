-- Climbing a truss (M3; facts F5 and F19): a climb is planned from a floor in front of a truss's face to a floor
-- behind its top, or to its own top, at 0.7 x WalkSpeed. Pathfinder.plan on FakeWorld courses, with the test
-- mover of courses.test.luau (highest ledge 7.7).
local H = require("./harness")
local FakeWorld = require("./FakeWorld")
local Mover = require("../../pathfinder/Mover")
local Pathfinder = require("../../pathfinder/Pathfinder")
local check, near = H.check, H.near
local v = vector.create

local m = Mover.new({ overhang = 1.5, ledgeBonus = 0.5, bodyWidth = 2, bodyBottom = 2, bodyHeight = 5, stepHeight = 2 })
local function target(t)
	if type(t) == "vector" then
		return { point = t }
	end
	return { box = t.box, ref = t }
end
local function plan(w, start, goal)
	return Pathfinder.plan(w, m, { start = target(start), goal = target(goal), courseRoots = { { "Workspace", "Obby" } } })
end
-- A's top at 0.5; B a block whose top is `top` over A's and whose face is at x = 6; a truss 2 x 2 in front of that
-- face, from A's top to `trussTop` over it. `extra(w)` adds to the world. The goal is a point on B's top.
local function course(top: number, trussTop: number?, extra)
	local w = FakeWorld.new()
	local A = w:add({ path = "Workspace.Obby.A", center = v(0, 0, 0), size = v(12, 1, 12) })
	local B = w:add({ path = "Workspace.Obby.B", center = v(12, (top + 0.5 - 1) / 2, 0), size = v(12, top + 1.5, 12) })
	if trussTop then
		w:add({ path = "Workspace.Obby.T", center = v(5, 0.5 + trussTop / 2, 0), size = v(2, trussTop, 2), truss = true })
	end
	if extra then
		extra(w)
	end
	return w, A, v(12, top + 0.5, 0)
end
local function kinds(r): string
	local out = {}
	for _, mv in r.moves do
		table.insert(out, mv.kind)
	end
	return table.concat(out, ",")
end
local function moveOf(r, kind: string)
	for _, mv in r.moves do
		if mv.kind == kind then
			return mv
		end
	end
	return nil
end

-- a floor 12 up, a truss to its top
do
	local w, _, B = course(12, 12)
	local r, track = plan(w, v(-3, 0.5, 0), B)
	check("a floor 12 up behind a truss is reachable", r.reachable, r.summary)
	local c = moveOf(r, "climb")
	check("... by a climb", c ~= nil, kinds(r))
	check("... from A up the truss, 12 studs", c ~= nil and c.from == "Obby.A" and c.on == "Obby.T" and near(c.dh, 12, 0.05), c and `{c.from} {c.on} {c.dh}`)
	check("... which is not the hardest jump", r.hardest == nil, r.hardest and r.hardest.kind)
	check("... and the summary says so", string.find(r.summary, "1 climb", 1, true) ~= nil, r.summary)
	local seg = nil
	for _, s in track or {} do
		if s.kind == "climb" then
			seg = s
		end
	end
	check("the track has the climb: from a point in front of the face to a point 12 up", seg ~= nil and seg.from ~= nil and seg.to ~= nil and seg.from.x < 4 and near(seg.to.y - seg.from.y, 12, 0.05), seg and `{seg.from} {seg.to}`)
	check("... and trusses are no longer listed as not judged", #r.unjudged == 0, table.concat(r.unjudged, "; "))
end

-- the same with a plain part where the truss was: over the highest ledge
do
	local w, _, B = course(12, nil, function(w)
		w:add({ path = "Workspace.Obby.T", center = v(5, 6.5, 0), size = v(2, 12, 2) })
	end)
	local r = plan(w, v(-3, 0.5, 0), B)
	check("without a truss the floor 12 up is not reachable", not r.reachable, r.summary)
end

-- the floor's top 2 over the truss's top is still stepped onto (F19); 3 over it needs a jump from the truss's top
do
	local w, _, B = course(12, 10)
	local r = plan(w, v(-3, 0.5, 0), B)
	local c = moveOf(r, "climb")
	check("a floor 2 over the truss's top: a climb and no jump", r.reachable and c ~= nil and moveOf(r, "jump") == nil, kinds(r))
	w, _, B = course(13, 10)
	r = plan(w, v(-3, 0.5, 0), B)
	c = moveOf(r, "climb")
	check("a floor 3 over the truss's top: a climb to the truss's top, then a jump", r.reachable and c ~= nil and c.to == "Obby.T" and moveOf(r, "jump") ~= nil, `{kinds(r)}; {r.summary}`)
end

-- a truss that goes on past a floor: the body climbs to the truss's top and drops onto the floor from there (F19)
do
	local w, _, B = course(8, 14)
	local r = plan(w, v(-3, 0.5, 0), B)
	local c = moveOf(r, "climb")
	check("a floor 8 up behind a truss 14 high: a climb of 14 to the truss's top, then a drop", r.reachable and c ~= nil and c.to == "Obby.T" and near(c.dh, 14, 0.05) and moveOf(r, "drop") ~= nil, `{kinds(r)}; {c and c.dh}`)
end

-- something over the climb: a slab above the place the body climbs in
do
	local w, _, B = course(12, 12, function(w)
		w:add({ path = "Workspace.Obby.Lid", center = v(2.5, 8, 0), size = v(3, 1, 6) })
	end)
	local r = plan(w, v(-3, 0.5, 0), B)
	check("a slab over the climb blocks it", not r.reachable, r.summary)
end

-- a kill collar around the truss
do
	local w, _, B = course(12, 12, function(w)
		w:add({ path = "Workspace.Obby.Kill", center = v(5, 6, 0), size = v(2.4, 2, 2.4), hazard = true, collide = false })
	end)
	local r = plan(w, v(-3, 0.5, 0), B)
	check("a hazard around the truss blocks the climb", not r.reachable, r.summary)
end

-- a truss that hangs too high over the floor to be walked into
do
	local w = FakeWorld.new()
	w:add({ path = "Workspace.Obby.A", center = v(0, 0, 0), size = v(12, 1, 12) })
	w:add({ path = "Workspace.Obby.B", center = v(12, 5.75, 0), size = v(12, 13.5, 12) })
	local B = v(12, 12.5, 0)
	w:add({ path = "Workspace.Obby.T", center = v(5, 8.5, 0), size = v(2, 8, 2), truss = true })
	local r = plan(w, v(-3, 0.5, 0), B)
	check("a truss whose foot hangs 4 over the floor is not climbed from it", not r.reachable, r.summary)
end

-- (the review) a truss that is not part of the course: the climb ends on the course's floor, and the route
-- does not say it left the course
do
	local w, _, B = course(12, nil, function(w)
		w:add({ path = "Workspace.Props.T", center = v(5, 6.5, 0), size = v(2, 12, 2), truss = true })
	end)
	local r = plan(w, v(-3, 0.5, 0), B)
	local c = moveOf(r, "climb")
	check("a truss outside the course's folder: climbed onto the course's floor, on the course", r.reachable and c ~= nil and c.to == "Obby.B" and #r.off_course == 0, `{kinds(r)}; {c and c.to}; {r.summary}`)
end

-- (the review) stairs off the course join the two floors: the climb is still the course's way
do
	local w, _, B = course(12, 12, function(w)
		for i = 1, 6 do
			w:add({ path = "Workspace.Lobby.S" .. i, center = v(2 * i - 1, 2 * i, 8), size = v(2, 1, 4) })
		end
	end)
	local r = plan(w, v(-3, 0.5, 0), B)
	check("stairs off the course beside the truss: the route climbs and stays on the course", r.reachable and moveOf(r, "climb") ~= nil and #r.off_course == 0, `{kinds(r)}; {r.summary}`)
end

-- (the review) a floor at the truss's top beside it: not climbed onto straight from the front (the line to
-- it does not pass through the truss), but walked onto from the truss's top
do
	local w = FakeWorld.new()
	w:add({ path = "Workspace.Obby.A", center = v(0, 0, 0), size = v(12, 1, 12) })
	w:add({ path = "Workspace.Obby.T", center = v(5, 6.5, 0), size = v(2, 12, 2), truss = true })
	w:add({ path = "Workspace.Obby.D", center = v(5, 12, 3.5), size = v(2, 1, 5) })
	local r = plan(w, v(-3, 0.5, 0), v(5, 12.5, 5))
	local c = moveOf(r, "climb")
	check("a floor beside the truss's top: a climb to the truss's top, then a walk", r.reachable and c ~= nil and c.to == "Obby.T", `{kinds(r)}; {c and c.to}; {r.summary}`)
end

-- the time: the climb costs its height at 0.7 x WalkSpeed
do
	local Climb = require("../../pathfinder/Climb")
	check("a climb's speed is 0.7 x WalkSpeed (F5, F19)", near(Climb.speed(m), 0.7 * m.walkSpeed))
end

H.done()
