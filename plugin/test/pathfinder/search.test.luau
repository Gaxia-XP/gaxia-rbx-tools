-- Lazy A* (Search.luau): jump candidates are checked with Arc.check only when popped, a failed one is never
-- used, off-course steps cost extra once the route has entered the course, and the deadline stops it.
local H = require("./harness")
local FakeWorld = require("./FakeWorld")
local Mover = require("../../pathfinder/Mover")
local Surfaces = require("../../pathfinder/Surfaces")
local Graph = require("../../pathfinder/Graph")
local Arc = require("../../pathfinder/Arc")
local Search = require("../../pathfinder/Search")
local check = H.check
local v = vector.create

local m = Mover.new({ overhang = 1.5, ledgeBonus = 0.5, bodyWidth = 2, bodyBottom = 2, bodyHeight = 5, stepHeight = 2 })
local function always()
	return true
end
local function nearest(scan, p)
	local best, bd = nil, math.huge
	for _, s in scan.spots do
		local d = vector.magnitude(s.pos - p)
		if d < bd then
			best, bd = s, d
		end
	end
	return best
end
local function opts(over)
	local o = { offCourse = 1000, offCourseStud = 10, deadline = math.huge, courseOnly = false }
	for k, x in over or {} do
		o[k] = x
	end
	return o
end
local function jumps(path)
	local n = 0
	for _, e in (path and path.edges or {}) do
		if e.kind ~= "walk" then
			n += 1
		end
	end
	return n
end

-- A (start) and B (goal) 6 apart with a tall wall filling the gap, so every direct jump fails; the way
-- round is two jumps through C, off to the side. Three regions.
local function threeCourse(wall)
	local tw = FakeWorld.new()
	tw:add({ path = "Workspace.Obby.A", center = v(-3, 0, 0), size = v(6, 1, 6) })
	tw:add({ path = "Workspace.Obby.B", center = v(9, 0, 5.5), size = v(6, 1, 17) })
	tw:add({ path = "Workspace.Obby.C", center = v(0, 0, 11), size = v(6, 1, 6) })
	if wall then
		tw:add({ path = "Workspace.Obby.Wall", center = v(3, 10, 0), size = v(6, 40, 6) })
	end
	local ts = Surfaces.scan(tw, m, { min = v(-8, -12, -5), max = v(14, 34, 16), cell = 1 }, always)
	return tw, ts, Graph.build(ts, m)
end
local w, scan, g = threeCourse(true)
local start = nearest(scan, v(-3.5, 0.5, 0.5)).id
local finish = nearest(scan, v(9.5, 0.5, 0.5)).id
local calls = 0
local realCheck = Arc.check
Arc.check = function(...)
	calls += 1
	return realCheck(...)
end
local path, stats, reached = Search.run(w, m, g, { start }, function(id)
	return id == finish
end, opts({ goal = v(9.5, 0.5, 0.5) }))
Arc.check = realCheck
local cRegion = Graph.region(g, nearest(scan, v(0.5, 0.5, 11.5)).id)
local viaC = path ~= nil
for _, e in (path and path.edges or {}) do
	if e.kind ~= "walk" then
		viaC = viaC and (Graph.region(g, e.from) == cRegion or Graph.region(g, e.to) == cRegion)
	end
end
check("the wall: a route", path ~= nil)
check("the wall: two jumps, both through C (no failed jump used)", path ~= nil and jumps(path) == 2 and viaC, jumps(path))
check("the wall: the route ends at the goal", path ~= nil and path.edges[#path.edges].to == finish)
check("the wall: the failed direct candidates were popped and checked", stats.checked >= 3, stats.checked)
check("checked counts the Arc.check runs", stats.checked == calls, `{stats.checked} vs {calls}`)
local total = 0
for id, isBorder in g.border do
	if isBorder then
		total += #Graph.jumpsFrom(g, id)
	end
end
check("only popped candidates are checked", stats.checked < total, `{stats.checked} of {total}`)
check("reached holds the start and the goal", reached[start] == true and reached[finish] == true)

-- no wall: the direct jump is the cheapest route
w, scan, g = threeCourse(false)
start, finish = nearest(scan, v(-3.5, 0.5, 0.5)).id, nearest(scan, v(9.5, 0.5, 0.5)).id
path = Search.run(w, m, g, { start }, function(id)
	return id == finish
end, opts({ goal = v(9.5, 0.5, 0.5) }))
check("no wall: one jump straight across", path ~= nil and jumps(path) == 1, jumps(path))
local verified = true
for _, e in (path and path.edges or {}) do
	verified = verified and e.verified
end
check("every edge of a route is verified", path ~= nil and verified)

-- off the course: A and B are the course, the strip C between them is not (all walkable)
local function strip()
	local sw = FakeWorld.new()
	sw:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(8, 1, 6) })
	sw:add({ path = "Workspace.C", center = v(0, 0, 0), size = v(4, 1, 6) })
	sw:add({ path = "Workspace.Obby.B", center = v(6, 0, 0), size = v(8, 1, 6) })
	local ss = Surfaces.scan(sw, m, { min = v(-12, -10, -4), max = v(12, 20, 4), cell = 1 }, function(ref)
		return ref.name ~= "C"
	end)
	return sw, ss, Graph.build(ss, m)
end
local sw, ss, sg = strip()
local a, b = nearest(ss, v(-8.5, 0.5, 0.5)).id, nearest(ss, v(8.5, 0.5, 0.5)).id
path = Search.run(sw, m, sg, { a }, function(id)
	return id == b
end, opts())
check("crossing 4 studs off the course costs 1000 + 10 per stud", path ~= nil and path.cost > 1040 and path.cost < 1100, path and path.cost)
path = Search.run(sw, m, sg, { a }, function(id)
	return id == b
end, opts({ courseOnly = true }))
check("courseOnly: no route over the strip", path == nil)
local c = nearest(ss, v(0.5, 0.5, 0.5)).id
path = Search.run(sw, m, sg, { c }, function(id)
	return id == b
end, opts({ courseOnly = true }))
check("before entering the course nothing is extra", path ~= nil and path.cost < 10, path and path.cost)

-- the deadline (Review Focus 1): checked every 256 pops, with a yield
local fw = FakeWorld.new()
fw:add({ path = "Workspace.Floor", center = v(0, 0, 0), size = v(40, 1, 40) })
local fs = Surfaces.scan(fw, m, { min = v(-20, -10, -20), max = v(20, 20, 20), cell = 1 }, always)
local fg = Graph.build(fs, m)
local before = fw.yields
local p2, st2 = Search.run(fw, m, fg, { nearest(fs, v(-19.5, 0.5, -19.5)).id }, function()
	return false
end, opts({ deadline = -1 }))
check("past the deadline: stopped at 256 pops", p2 == nil and st2.stopped == "time" and st2.expanded < 256, st2.expanded)
check("past the deadline: it yielded", fw.yields > before)

H.done()
