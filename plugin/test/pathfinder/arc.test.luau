-- Walk graph (Graph.luau) and jump checks (Arc.luau) on FakeWorld courses with the test mover:
-- overhang 1.5, ledge bonus 0.5, body 2 wide from 2 to 5 above the feet, steps of 2.
local H = require("./harness")
local FakeWorld = require("./FakeWorld")
local Mover = require("../../pathfinder/Mover")
local Surfaces = require("../../pathfinder/Surfaces")
local Graph = require("../../pathfinder/Graph")
local Arc = require("../../pathfinder/Arc")
local check, near = H.check, H.near
local v = vector.create

local m = Mover.new({ overhang = 1.5, ledgeBonus = 0.5, bodyWidth = 2, bodyBottom = 2, bodyHeight = 5, stepHeight = 2 })
local function always()
	return true
end
local function scanAll(w, x1)
	return Surfaces.scan(w, m, { min = v(-14, -40, -8), max = v(x1 or 30, 40, 8), cell = 1 }, always)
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
-- A: 6 x 1 x 6 with its top at 0.5 and its far edge at x = 0; B: the same, `gap` farther on, `dh` higher.
local function gapCourse(gap, dh, extra)
	local w = FakeWorld.new()
	w:add({ path = "Workspace.Obby.A", center = v(-3, 0, 0), size = v(6, 1, 6) })
	w:add({ path = "Workspace.Obby.B", center = v(gap + 3, dh or 0, 0), size = v(6, 1, 6) })
	if extra then
		extra(w)
	end
	local s = scanAll(w)
	local a = nearest(s, v(-0.5, 0.5, 0.5))
	local b = nearest(s, v(gap + 0.5, 0.5 + (dh or 0), 0.5))
	return w, s, a, b
end
local function jump(w, s, a, b)
	return Arc.check(w, m, s, { from = a.id, to = b.id, kind = "jump", cost = 0, verified = false })
end

-- edges and the gap
local w, s, a, b = gapCourse(6.0)
local e1, e2, gap = Arc.edges(w, m, a, b)
check("edges: a 6.0 gap measures 6.0", near(gap, 6.0, 0.06), gap)
check("edges: take-off edge at x = 0, landing edge at x = 6", near(e1.x, 0, 0.06) and near(e2.x, 6, 0.06), `{e1} {e2}`)
local e, why = jump(w, s, a, b)
check("6.0 gap: a verified safe jump", e ~= nil and e.verified and e.kind == "jump" and e.band == "safe", why and why.kind)
check("6.0 gap: edge numbers", e ~= nil and near(e.gap, 6.0, 0.06) and near(e.dh, 0) and e.low == nil and e.cost > 0.3, e and e.cost)

w, s, a, b = gapCourse(9.5)
e, why = jump(w, s, a, b)
check("9.5 gap: hard, 93%", e ~= nil and e.band == "hard" and near(e.percent, 93, 1), e and e.percent or (why and why.kind))
check("9.5 gap costs more than 6.0", e ~= nil and e.cost > (jump(gapCourse(6.0)) or { cost = math.huge }).cost)
-- near the limit the body hangs over both edges (the overhang): the centre lands overhang/2 short of the
-- landing edge, so a beam over B from 0.5 past that edge (5.5 to 6.5 above B) doesn't block the 9.5 jump
w, s, a, b = gapCourse(9.5, 0, function(cw)
	cw:add({ path = "Workspace.Obby.Arch", center = v(12.75, 6.5, 0), size = v(5.5, 1, 10) })
end)
e, why = jump(w, s, a, b)
check("9.5 gap: the centre lands short of the edge, a beam past it doesn't block", e ~= nil and e.band == "hard", e and e.band or (why and why.kind))

w, s, a, b = gapCourse(10.5)
e, why = jump(w, s, a, b)
check("10.5 gap: too far, limit 10.17", e == nil and why ~= nil and why.kind == "far" and near(why.limit, 10.17, 0.05), why and why.limit)
check("10.5 gap: percent over 100", why ~= nil and (why.percent or 0) > 100, why and why.percent)

-- ledges
w, s, a, b = gapCourse(1.0, 7.5)
e, why = jump(w, s, a, b)
check("a ledge 7.5 up: hard, 97%", e ~= nil and e.band == "hard" and near(e.percent, 97, 1), e and e.percent or (why and why.kind))
w, s, a, b = gapCourse(1.0, 8.0)
e, why = jump(w, s, a, b)
check("a ledge 8.0 up: too high", e == nil and why ~= nil and why.kind == "high", why and why.kind)

-- a drop 20 down onto a 2 x 2 platform 3 out
w = FakeWorld.new()
w:add({ path = "Workspace.Obby.A", center = v(-3, 0, 0), size = v(6, 1, 6) })
w:add({ path = "Workspace.Obby.Low", center = v(4, -20, 0), size = v(2, 1, 2) })
s = scanAll(w)
a, b = nearest(s, v(-0.5, 0.5, 0.5)), nearest(s, v(3.5, -19.5, 0.5))
e, why = jump(w, s, a, b)
check("a drop 20 down onto a small platform", e ~= nil and e.kind == "drop" and near(e.dh, -20), e and e.kind or (why and why.kind))

-- a beam spanning the gap, its underside 9.5 over the tops: the body top (5) meets it after a rise of 4.5.
-- The jump is the full jump cut short there (F12): 2.5 across is made, 6.0 is too far under it
local beam
local function underBeam(gap)
	return gapCourse(gap, 0, function(cw)
		beam = cw:add({ path = "Workspace.Obby.Beam", center = v(gap / 2, 10.5, 0), size = v(gap + 8, 1, 10) })
	end)
end
w, s, a, b = underBeam(2.5)
e, why = jump(w, s, a, b)
check("a beam 9.5 over a 2.5 gap: a jump cut short under it", e ~= nil and e.low ~= nil and e.under == beam, e and e.low or (why and why.kind))
check("... its cap is the clearance, 4.5", e ~= nil and near(e.cap, 4.5, 0.1) and near(e.low, 4.5 / 7.2, 0.02), e and e.cap)
check("a jump cut short costs more", e ~= nil and e.cost > (jump(gapCourse(2.5)) or { cost = math.huge }).cost)
w, s, a, b = underBeam(6.0)
e, why = jump(w, s, a, b)
check("a beam 9.5 over a 6.0 gap: too far under it", e == nil and why ~= nil and why.kind == "far" and why.under == beam, why and why.kind)
check("... with the limit under the beam", why ~= nil and why.limit ~= nil and why.limit < 4 and (why.percent or 0) > 150, why and why.limit)
-- final review 6: an up-jump under a ceiling that cuts it short below the landing: 5 up, but a lid over the
-- take-off leaves a rise of 3 (the body top, 5, meets an underside 8 over the floor). It must not be made
do
	local lid
	w, s, a, b = gapCourse(2, 5, function(cw)
		lid = cw:add({ path = "Workspace.Obby.Lid", center = v(-2, 9, 0), size = v(6, 1, 10) })
	end)
	e, why = jump(w, s, a, b)
	check("an up-jump cut short below its landing isn't made", e == nil and why ~= nil, e and e.cap)
	check("... it is blocked by the lid", why ~= nil and why.kind == "blocked" and why.by == lid, why and why.kind)
end
-- ... and the same with a lid that ends just past the take-off: after the bounce the body is free, and already
-- under the landing's height
do
	local lid
	w, s, a, b = gapCourse(2, 5, function(cw)
		lid = cw:add({ path = "Workspace.Obby.Lid", center = v(-2.4, 9, 0), size = v(5.2, 1, 10) })
	end)
	e, why = jump(w, s, a, b)
	check("a short lid over the take-off: the up-jump still isn't made", e == nil and why ~= nil and why.kind == "blocked" and why.by == lid, e and `made, cap {e.cap}` or (why and why.kind))
end
-- a wall's side met while rising is not a ceiling: blocked
local wall
w, s, a, b = gapCourse(6.0, 0, function(cw)
	wall = cw:add({ path = "Workspace.Obby.Wall", center = v(3, 9, 0), size = v(1, 12, 10) })
end)
e, why = jump(w, s, a, b)
check("a wall across the gap from 3 up: blocked, not cut short", e == nil and why ~= nil and why.kind == "blocked" and why.by == wall, why and why.kind)
w, s, a, b = gapCourse(6.0, 0, function(cw)
	beam = cw:add({ path = "Workspace.Obby.Beam", center = v(3, 4, 0), size = v(6, 1, 10) })
end)
e, why = jump(w, s, a, b)
check("a beam 3 over the gap: blocked by it", e == nil and why ~= nil and why.kind == "blocked" and why.by == beam, why and why.kind)

-- a hazard bar spanning the gap, 3 up
local bar
w, s, a, b = gapCourse(6.0, 0, function(cw)
	bar = cw:add({ path = "Workspace.Obby.Laser", center = v(3, 4, 0), size = v(6, 1, 10), collide = false, hazard = true })
end)
e, why = jump(w, s, a, b)
check("a laser bar over the gap: hazard", e == nil and why ~= nil and why.kind == "hazard" and why.by == bar, why and why.kind)

-- a hurdle: a 3 x 3 wall across a 10-wide floor
w = FakeWorld.new()
w:add({ path = "Workspace.Obby.Floor", center = v(0, 0, 0), size = v(20, 1, 10) })
w:add({ path = "Workspace.Obby.Wall", center = v(0, 2, 0), size = v(3, 3, 10) })
s = Surfaces.scan(w, m, { min = v(-10, -10, -5), max = v(10, 20, 5), cell = 1 }, always)
local g = Graph.build(s, m)
a, b = nearest(s, v(-3.5, 0.5, 0.5)), nearest(s, v(3.5, 0.5, 0.5))
local top = nearest(s, v(0.5, 3.5, 0.5))
check("hurdle: the floor halves are separate regions", Graph.region(g, a.id) ~= Graph.region(g, b.id))
check("hurdle: the wall's top is a third", Graph.region(g, top.id) ~= Graph.region(g, a.id) and Graph.region(g, top.id) ~= Graph.region(g, b.id))
e1, e2, gap = Arc.edges(w, m, a, b)
check("hurdle: the wall is the gap", near(gap, 3, 0.2), gap)
e, why = jump(w, s, a, b)
check("hurdle: jumped with a profile other than constant speed", e ~= nil and (e.profile or 1) > 1, e and e.profile or (why and why.kind))

-- a kill strip lying across a floor ends the floor a body half-width before it: the take-off and landing
-- edges keep the body off it, so the gap is the strip plus a body width
w = FakeWorld.new()
w:add({ path = "Workspace.Obby.Bridge", center = v(0, 0, 0), size = v(30, 1, 6) })
w:add({ path = "Workspace.Obby.KillStrip", center = v(0, 0.6, 0), size = v(3, 0.2, 6), hazard = true })
s = scanAll(w)
a, b = nearest(s, v(-3.5, 0.5, 0.5)), nearest(s, v(3.5, 0.5, 0.5))
e1, e2, gap = Arc.edges(w, m, a, b)
check("a kill strip 3 long: the gap is 3 plus a body width", near(gap, 5, 0.12), gap)

-- through a floor: down from a bridge to the floor right under it, or up into a shelf from under it
w = FakeWorld.new()
w:add({ path = "Workspace.Obby.Floor", center = v(-4.5, 0, 0), size = v(11, 1, 6) })
local bridge = w:add({ path = "Workspace.Obby.Bridge", center = v(0, 10, 0), size = v(6, 1, 6) })
s = scanAll(w)
a, b = nearest(s, v(2.5, 10.5, 0.5)), nearest(s, v(0.5, 0.5, 0.5))
e, why = jump(w, s, a, b)
check("down through the bridge it stands on: blocked by the bridge", e == nil and why ~= nil and why.kind == "blocked" and why.by == bridge, e and e.kind or (why and why.kind))
w = FakeWorld.new()
w:add({ path = "Workspace.Obby.Floor", center = v(0, 0, 0), size = v(20, 1, 6) })
local shelf = w:add({ path = "Workspace.Obby.Shelf", center = v(3, 6.75, 0), size = v(6, 0.5, 6) })
s = scanAll(w)
a, b = nearest(s, v(2.5, 0.5, 0.5)), nearest(s, v(4.5, 7, 0.5))
e, why = jump(w, s, a, b)
check("up into the shelf overhead: blocked by the shelf", e == nil and why ~= nil and why.kind == "blocked" and why.by == shelf, e and e.kind or (why and why.kind))

-- the graph: walk edges and regions
w = FakeWorld.new()
w:add({ path = "Workspace.Obby.Beam", center = v(0, 0, 0.5), size = v(30, 1, 1) })
s = Surfaces.scan(w, m, { min = v(-16, -10, -2), max = v(16, 20, 3), cell = 1 }, always)
g = Graph.build(s, m)
local first, last = nearest(s, v(-14.5, 0.5, 0.5)), nearest(s, v(14.5, 0.5, 0.5))
check("a 1-wide beam 30 long: 30 spots", #s.spots == 30, #s.spots)
check("a 1-wide beam: one region, ends linked", Graph.region(g, first.id) == Graph.region(g, last.id))
check("a 1-wide beam: each end has one walk edge", #g.walk[first.id] == 1 and g.walk[first.id][1].kind == "walk", #g.walk[first.id])
check("walk edge cost is distance / walkSpeed", near(g.walk[first.id][1].cost, 1 / 16, 1e-6), g.walk[first.id][1].cost)

w, s, a, b = gapCourse(6.0)
g = Graph.build(s, m)
local into = 0
local cheapest = math.huge
for _, edge in Graph.jumpsFrom(g, a.id) do
	if Graph.region(g, edge.to) == Graph.region(g, b.id) then
		into += 1
		cheapest = math.min(cheapest, edge.cost)
		check("candidates are unverified jumps", edge.kind == "jump" and edge.verified == false)
	end
end
check("jump candidates: at most 3 into the other platform", into >= 1 and into <= 3, into)
check("jump candidates: optimistic cost dist / walkSpeed + 0.3", near(cheapest, 7 / 16 + 0.3, 0.01), cheapest)
check("an interior spot has no candidates", #Graph.jumpsFrom(g, nearest(s, v(-3.5, 0.5, 0.5)).id) == 0)
check("the regions of A and B differ", Graph.region(g, a.id) ~= Graph.region(g, b.id))

-- candidates leave a floor through its edge: from the +x rim of the middle platform, none go back over it
w = FakeWorld.new()
w:add({ path = "Workspace.Obby.West", center = v(-9, 0, 0), size = v(6, 1, 6) })
w:add({ path = "Workspace.Obby.Mid", center = v(0, 0, 0), size = v(6, 1, 6) })
w:add({ path = "Workspace.Obby.East", center = v(9, 0, 0), size = v(6, 1, 6) })
s = scanAll(w)
g = Graph.build(s, m)
local function intoRegion(graph, from, region)
	local n, best = 0, nil
	for _, edge in Graph.jumpsFrom(graph, from) do
		if Graph.region(graph, edge.to) == region then
			n += 1
			if best == nil or edge.cost < best.cost then
				best = edge
			end
		end
	end
	return n, best
end
a = nearest(s, v(2.5, 0.5, 0.5))
local toEast = intoRegion(g, a.id, Graph.region(g, nearest(s, v(6.5, 0.5, 0.5)).id))
local toWest = intoRegion(g, a.id, Graph.region(g, nearest(s, v(-6.5, 0.5, 0.5)).id))
check("from the +x rim: candidates to the platform ahead", toEast > 0, toEast)
check("from the +x rim: none back over the platform", toWest == 0, toWest)

-- a 99.6% gap between platforms off the column grid: each rim spot sits nearly a cell from its edge, so the
-- spots are about gap + 2 apart, and the candidate still exists
w = FakeWorld.new()
w:add({ path = "Workspace.Obby.A", center = v(-2.55, 0, 0), size = v(6, 1, 6) })
w:add({ path = "Workspace.Obby.B", center = v(13.55, 0, 0), size = v(6, 1, 6) })
s = scanAll(w)
g = Graph.build(s, m)
a = nearest(s, v(-0.5, 0.5, 0.5))
local nearB, offGrid = intoRegion(g, a.id, Graph.region(g, nearest(s, v(11.5, 0.5, 0.5)).id))
check("a 99.6% gap off the grid: a candidate", nearB > 0, nearB)
e, why = nil, nil
if offGrid then
	e, why = Arc.check(w, m, s, offGrid)
end
check("a 99.6% gap off the grid: verified, hard", e ~= nil and e.band == "hard", e and e.percent or (why and why.kind))

-- open floors: a drop from a platform 20 above the middle of a 40 x 40 floor lands inside the floor (its rim
-- is out of reach), and a shelf floating 6.5 above the floor (with headroom under it) is jumped onto from
-- the floor beside it
local function openFloor(extra)
	local ow = FakeWorld.new()
	ow:add({ path = "Workspace.Obby.Floor", center = v(0, 0, 0), size = v(40, 1, 40) })
	extra(ow)
	local os = Surfaces.scan(ow, m, { min = v(-20, -10, -20), max = v(20, 30, 20), cell = 1 }, always)
	return ow, os, Graph.build(os, m)
end
local best
w, s, g = openFloor(function(ow)
	ow:add({ path = "Workspace.Obby.High", center = v(0, 20, 0), size = v(6, 1, 6) })
end)
_, best = intoRegion(g, nearest(s, v(2.5, 20.5, 0.5)).id, Graph.region(g, nearest(s, v(10.5, 0.5, 0.5)).id))
check("a drop onto an open floor: a candidate lands inside it", best ~= nil)
e, why = nil, nil
if best then
	e, why = Arc.check(w, m, s, best)
end
check("a drop onto an open floor: verified as a drop", e ~= nil and e.kind == "drop", e and e.kind or (why and why.kind))
w, s, g = openFloor(function(ow)
	ow:add({ path = "Workspace.Obby.Shelf", center = v(0, 6.75, 0), size = v(6, 0.5, 6) })
end)
_, best = intoRegion(g, nearest(s, v(3.5, 0.5, 0.5)).id, Graph.region(g, nearest(s, v(0.5, 7, 0.5)).id))
check("a shelf over an open floor: the floor beside it has a candidate onto it", best ~= nil)
e, why = nil, nil
if best then
	e, why = Arc.check(w, m, s, best)
end
check("a shelf over an open floor: the jump is verified", e ~= nil and e.kind == "jump", e and e.kind or (why and why.kind))

-- ledges by shape (F15), with R15's own numbers (JumpHeight 7.2: a wall 9.0, a thin slab 9.7 + its thickness,
-- any other edge 8.4). A's top is at 0.5 and its far edge at x = 0; B's face is `gap` on, its top `dh` over A's,
-- and it is `th` thick (0: solid, down to 4 under A's top).
do
	local r15 = Mover.new({})
	local function ledgeCourse(gap, dh, th, extra)
		local w2 = FakeWorld.new()
		w2:add({ path = "Workspace.Obby.A", center = v(-3, 0, 0), size = v(6, 1, 6) })
		local top = 0.5 + dh
		local thick = if th > 0 then th else dh + 4
		w2:add({ path = "Workspace.Obby.B", center = v(gap + 3, top - thick / 2, 0), size = v(6, thick, 6) })
		if extra then
			extra(w2, top)
		end
		local s2 = Surfaces.scan(w2, r15, { min = v(-14, -40, -8), max = v(30, 40, 8), cell = 1 }, always)
		local a2 = nearest(s2, v(-0.5, 0.5, 0.5))
		local b2 = nearest(s2, v(gap + 0.5, top, 0.5))
		return Arc.check(w2, r15, s2, { from = a2.id, to = b2.id, kind = "jump", cost = 0, verified = false })
	end
	local function made(label, gap, dh, th, shape, pct, extra)
		local e2, why2 = ledgeCourse(gap, dh, th, extra)
		check(label, e2 ~= nil and e2.ledge == shape and near(e2.percent, pct, 1), e2 and `{e2.ledge} {e2.percent}` or (why2 and `{why2.kind} {why2.limit}`))
	end
	local function high(label, gap, dh, th, shape, limit, extra)
		local e2, why2 = ledgeCourse(gap, dh, th, extra)
		check(label, e2 == nil and why2 ~= nil and why2.kind == "high" and why2.ledge == shape and near(why2.limit, limit, 0.06), e2 and `made {e2.ledge}` or (why2 and `{why2.kind} {why2.ledge} {why2.limit}`))
	end
	made("a thin slab 1 thick, 10.5 up: climbed, 98% of 10.7", 1, 10.5, 1, "thin", 98)
	high("... 11 up: too high, the highest is 10.7", 1, 11, 1, "thin", 10.7)
	made("a thin slab 0.5 thick, 10 up: 98% of 10.2", 1, 10, 0.5, "thin", 98)
	high("... 10.4 up: too high, the highest is 10.2", 1, 10.4, 0.5, "thin", 10.2)
	made("a wall (solid), 8.9 up: 99% of 9.0", 1, 8.9, 0, "wall", 99)
	high("... 9.2 up: too high, the highest is 9.0", 1, 9.2, 0, "wall", 9.0)
	made("a slab 4 thick over a pit, 8.9 up: a wall", 1, 8.9, 4, "wall", 99)
	made("a slab 2 thick, 8.3 up: any other edge, 99% of 8.4", 1, 8.3, 2, "other", 99)
	high("... 8.6 up: too high, the highest is 8.4", 1, 8.6, 2, "other", 8.4)
	high("a slab 1.4 thick, 9 up: not a thin one", 1, 9, 1.4, "other", 8.4)
	-- a thin slab with a solid block 2 under it (flush with its face) traps: any other edge
	high("a thin slab with a block 2 under it, 10 up: not climbed", 1, 10, 1, "other", 8.4, function(w2, top)
		w2:add({ path = "Workspace.Obby.U", center = v(4, (top - 3 - 4) / 2, 0), size = v(6, top - 3 + 4, 6) })
	end)
	-- ... but the take-off floor running on under it is no such block
	made("a thin slab over the take-off floor, 10.5 up: climbed", 1, 10.5, 1, "thin", 98, function(w2)
		w2:add({ path = "Workspace.Obby.Floor", center = v(6, 0, 0), size = v(12, 1, 6) })
	end)
	-- a thin slab is climbed from a jump that arrives in flight too (F15: measured 3, 5 and 6.5 studs away)
	made("a thin slab 3 away, 10.5 up: climbed, 98%", 3, 10.5, 1, "thin", 98)
	high("... 11 up: too high, the highest is 10.7", 3, 11, 1, "thin", 10.7)
	-- the climb goes higher than the jump's arc: a beam over the take-off, under the ledge's top + the body, blocks it
	do
		local e2, why2 = ledgeCourse(1, 10.5, 1, function(w2, top)
			w2:add({ path = "Workspace.Obby.Beam", center = v(-1, top + 2, 0), size = v(4, 1, 6) })
		end)
		check("a beam in the way of the climb blocks a thin slab's jump", e2 == nil and why2 ~= nil and why2.kind == "blocked", e2 and "made" or (why2 and why2.kind))
	end
	-- at or under the apex the shape isn't read
	do
		local e2 = ledgeCourse(1, 6, 2)
		check("under the apex a ledge has no shape", e2 ~= nil and e2.ledge == nil, e2 and e2.ledge)
	end
end
-- a mover with one ledge number (R6): no shapes
do
	local r6 = Mover.new({ rig = "R6" })
	local w2 = FakeWorld.new()
	w2:add({ path = "Workspace.Obby.A", center = v(-3, 0, 0), size = v(6, 1, 6) })
	w2:add({ path = "Workspace.Obby.B", center = v(4, 9.5, 0), size = v(6, 2, 6) })
	local s2 = Surfaces.scan(w2, r6, { min = v(-14, -40, -8), max = v(30, 40, 8), cell = 1 }, always)
	local e2, why2 = Arc.check(w2, r6, s2, { from = nearest(s2, v(-0.5, 0.5, 0.5)).id, to = nearest(s2, v(1.5, 10.5, 0.5)).id, kind = "jump", cost = 0, verified = false })
	check("R6, a slab 2 thick 10 up: made by its one limit (10.8), no shape", e2 ~= nil and e2.ledge == nil, e2 and e2.ledge or (why2 and why2.kind))
end

-- an edge that isn't climbed is jumped at from a step back (F15: it traps a character that faces it from under
-- 1.3 studs): the take-off is 1.8 before the face, and with no floor to stand on there the edge is reached
-- only to the apex
do
	local r15 = Mover.new({})
	local function thick(aLong, dh)
		local w2 = FakeWorld.new()
		w2:add({ path = "Workspace.Obby.A", center = v(-aLong / 2, 0, 0), size = v(aLong, 1, 6) })
		w2:add({ path = "Workspace.Obby.B", center = v(4, 0.5 + dh - 1, 0), size = v(6, 2, 6) })
		local s2 = Surfaces.scan(w2, r15, { min = v(-14, -40, -8), max = v(30, 40, 8), cell = 1 }, always)
		return Arc.check(w2, r15, s2, { from = nearest(s2, v(-0.5, 0.5, 0.5)).id, to = nearest(s2, v(1.5, 0.5 + dh, 0.5)).id, kind = "jump", cost = 0, verified = false })
	end
	local e2, why2 = thick(6, 8)
	check("a slab 2 thick 8 up: the take-off is 1.8 before its face", e2 ~= nil and e2.T ~= nil and near(e2.T.x, 1 - 1.8, 0.06) and e2.clear == true, e2 and e2.T or (why2 and why2.kind))
	e2, why2 = thick(1, 8)
	check("... with no floor to stand back on: only to the apex (7.2)", e2 == nil and why2 ~= nil and why2.kind == "high" and why2.ledge == "other" and near(why2.limit, 7.2, 0.01), e2 and "made" or (why2 and `{why2.kind} {why2.limit}`))
	e2, why2 = thick(1, 7)
	check("... and under the apex it is jumped at as before", e2 ~= nil and e2.ledge == nil, e2 and e2.ledge or (why2 and why2.kind))
end

-- a ledge that hangs over the floor it is jumped from (the take-off floor runs on under it): the jump leaves from
-- in front of the ledge's face, so the face is its take-off edge, and above the apex the take-off point is where
-- the body rises clear of it (half the body and 0.35 before the face)
do
	local r15 = Mover.new({})
	local function floating(dh)
		local w2 = FakeWorld.new()
		w2:add({ path = "Workspace.Obby.Floor", center = v(0, 0, 0), size = v(30, 1, 6) })
		w2:add({ path = "Workspace.Obby.B", center = v(4, 0.5 + dh - 0.5, 0), size = v(6, 1, 6) })
		local s2 = Surfaces.scan(w2, r15, { min = v(-14, -40, -8), max = v(30, 40, 8), cell = 1 }, always)
		local a2, b2 = nearest(s2, v(-0.5, 0.5, 0.5)), nearest(s2, v(1.5, 0.5 + dh, 0.5))
		local e, why = Arc.check(w2, r15, s2, { from = a2.id, to = b2.id, kind = "jump", cost = 0, verified = false })
		-- the take-off point clear of the ledge is found for the jumps of a route, not for every candidate
		return e, why, e and Arc.takeoff(w2, r15, a2, b2, e)
	end
	local e2, why2, at2 = floating(10)
	check("a thin slab 10 over the floor it is jumped from: made, a thin slab's ledge", e2 ~= nil and e2.ledge == "thin", e2 and e2.ledge or (why2 and why2.kind))
	check("... its take-off edge is under the slab's face, the gap 0", e2 ~= nil and e2.e1 ~= nil and near(e2.e1.x, 1, 0.06) and near(e2.gap, 0, 0.01), e2 and `{e2.e1} {e2.gap}`)
	check("... and the route's take-off point is half the body and 0.1 before the face", at2 ~= nil and near(at2.x, 1 - 1.155, 0.06), at2)
	e2, why2 = floating(5)
	check("the same 5 up (under the apex): the edge is the face too", e2 ~= nil and e2.e1 ~= nil and near(e2.e1.x, 1, 0.06) and e2.ledge == nil, e2 and `{e2.e1} {e2.ledge}` or (why2 and why2.kind))
end

-- A close up-jump leaves from where the body's box is clear of the ledge in every direction, not only along the
-- jump: a body with a shoulder under the ledge doesn't rise at all (F16). Here the jump is diagonal to the
-- slab's face (it is at x = 1): the take-off point's box (half the body + 0.05) ends before the face.
do
	local r15 = Mover.new({})
	local function diagonal(dh, th)
		local w2 = FakeWorld.new()
		w2:add({ path = "Workspace.Obby.Floor", center = v(0, 0, 0), size = v(30, 1, 14) })
		w2:add({ path = "Workspace.Obby.B", center = v(4, 0.5 + dh - th / 2, 0), size = v(6, th, 6) })
		local s2 = Surfaces.scan(w2, r15, { min = v(-14, -40, -8), max = v(30, 40, 8), cell = 1 }, always)
		local a2, b2 = nearest(s2, v(-0.5, 0.5, -1.5)), nearest(s2, v(1.5, 0.5 + dh, 1.5))
		local e, why = Arc.check(w2, r15, s2, { from = a2.id, to = b2.id, kind = "jump", cost = 0, verified = false })
		return e, why, e and Arc.takeoff(w2, r15, a2, b2, e)
	end
	local half = r15.bodyWidth / 2 + 0.05
	local e2, why2, at2 = diagonal(5, 1)
	check("a diagonal jump at a slab 5 over the floor: made", e2 ~= nil and e2.T ~= nil, why2 and why2.kind)
	check("... the route's take-off point's box ends before the slab's face", at2 ~= nil and at2.x + half <= 1.001, at2)
	check("... and the check itself doesn't look for it (it is found for a route's jumps)", e2 ~= nil and e2.clear == nil, e2 and e2.clear)
	e2, why2 = diagonal(8, 2)
	check("a diagonal jump at a slab 2 thick 8 up: the take-off keeps 1.75 clear of it", e2 ~= nil and e2.T ~= nil and e2.clear == true and e2.T.x + 1.75 <= 1.001, e2 and e2.T or (why2 and why2.kind))
end

H.done()
