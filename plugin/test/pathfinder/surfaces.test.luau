-- Walkable spots (Surfaces.luau): downward casts per column, clearance and hazard boxes, growth, spans, yields.
local H = require("./harness")
local FakeWorld = require("./FakeWorld")
local Mover = require("../../pathfinder/Mover")
local Surfaces = require("../../pathfinder/Surfaces")
local check, near = H.check, H.near
local v = vector.create

local m = Mover.new({ overhang = 1.5, ledgeBonus = 0.5, bodyWidth = 2, bodyBottom = 2, bodyHeight = 5, stepHeight = 2 })
local function always()
	return true
end
local function area(x0, y0, z0, x1, y1, z1)
	return { min = v(x0, y0, z0), max = v(x1, y1, z1), cell = 1 }
end
local function scanOf(w, a, mover, prev)
	return Surfaces.scan(w, mover or m, a, always, prev)
end
-- spots whose floor is at height y (within 0.01)
local function at(scan, y)
	local n = 0
	for _, s in scan.spots do
		if near(s.pos.y, y) then
			n += 1
		end
	end
	return n
end
local function floorWorld()
	local w = FakeWorld.new()
	local floor = w:add({ path = "Workspace.Obby.Floor", center = v(0, 0, 0), size = v(10, 1, 10) })
	return w, floor
end
local A = area(-5, -10, -5, 5, 20, 5)

-- a plain floor
local w = floorWorld()
local s = scanOf(w, A)
check("10 x 10 floor at cell 1 has 100 spots", #s.spots == 100 and at(s, 0.5) == 100, #s.spots)
check("spots sit on column centres", near(s.spots[1].pos.x % 1, 0.5) and near(s.spots[1].pos.z % 1, 0.5), s.spots[1].pos)
check("every spot was just added", #s.added == 100)
check("key is absolute", Surfaces.key(-1, -1) < Surfaces.key(0, 0) and Surfaces.key(0, 1) - Surfaces.key(0, 0) == 1)

-- a bridge 9 above: two spots per column under it
w = floorWorld()
w:add({ path = "Workspace.Obby.Bridge", center = v(0, 10, 0), size = v(10, 1, 10) })
s = scanOf(w, A)
local two = true
for _, ids in s.columns do
	if #ids ~= 2 then
		two = false
	end
end
check("a bridge 9 above: 2 spots in each column, top first", two and #s.spots == 200 and s.spots[s.columns[Surfaces.key(0, 0)][1]].pos.y > 10, #s.spots)

-- a ceiling 4 above the floor top: no room
w = floorWorld()
w:add({ path = "Workspace.Obby.Ceiling", center = v(0, 5, 0), size = v(10, 1, 10) })
s = scanOf(w, A)
check("a ceiling 4 above: no spots under it", at(s, 0.5) == 0 and at(s, 5.5) == 100, `{at(s, 0.5)} {at(s, 5.5)}`)

-- a step exactly as high as the body's bottom (2): it touches the clearance box's bottom, and the floor
-- spots right before it stay (the character walks up it)
w = floorWorld()
w:add({ path = "Workspace.Obby.Step", center = v(3, 1.5, 0), size = v(4, 2, 10) })
s = scanOf(w, A)
local before = 0
for _, spot in s.spots do
	if near(spot.pos.x, 0.5) and near(spot.pos.y, 0.5) then
		before += 1
	end
end
check("a 2-stud step: the floor spots right before it stay", before == 10, before)

-- slopes
local function ramp(pitch, mover)
	local rw = FakeWorld.new()
	rw:add({ path = "Workspace.Obby.Ramp", center = v(0, 0, 0), size = v(10, 1, 10), pitch = pitch })
	return scanOf(rw, area(-6, -10, -6, 6, 20, 6), mover)
end
-- spots on the slab's tilted top face (its normal.y is cos(pitch)); the slab's end faces tilt the other way
-- (90 - pitch) and can be floors of their own
local function onFace(scan, pitch)
	local n = 0
	for _, sp in scan.spots do
		if near(sp.normal.y, math.cos(math.rad(pitch))) then
			n += 1
		end
	end
	return n
end
check("a 30 degree slope has spots on its face", onFace(ramp(30), 30) > 0, onFace(ramp(30), 30))
check("with maxSlope 20 it has none", #ramp(30, Mover.new({ maxSlope = 20, bodyWidth = 2, bodyBottom = 2, bodyHeight = 5 })).spots == 0)
check("a 70 degree face has no spots (walkable slope 65)", onFace(ramp(70), 70) == 0, onFace(ramp(70), 70))
check("a 60 degree face has spots", onFace(ramp(60), 60) > 0, onFace(ramp(60), 60))

-- a kill brick lying on the floor
w = floorWorld()
local floor = w.parts[1]
local brick = w:add({ path = "Workspace.Obby.KillBrick", center = v(0, 1, 0), size = v(2, 1, 2), hazard = true })
s = scanOf(w, A)
check("a kill brick: the 16 spots within reach are gone", #s.spots == 84, #s.spots)
check("a kill brick: one floor-hazard pair", #s.hazardPairs == 1 and s.hazardPairs[1].floor == floor and s.hazardPairs[1].hazard == brick, #s.hazardPairs)

-- a hazard flush with half the floor's top
w = FakeWorld.new()
w:add({ path = "Workspace.Obby.Floor", center = v(-2.5, 0, 0), size = v(5, 1, 10) })
w:add({ path = "Workspace.Obby.Lava", center = v(2.5, 0, 0), size = v(5, 1, 10), hazard = true })
s = scanOf(w, A)
local farOnly = true
for _, spot in s.spots do
	if spot.pos.x > -1.5 + 1e-6 then
		farOnly = false
	end
end
check("a flush hazard: no footprint reaches over it, farther spots remain", farOnly and #s.spots == 40, #s.spots)

-- not floors: CanCollide off, a ghost group
w = FakeWorld.new()
w:add({ path = "Workspace.Obby.Fake", center = v(0, 0, 0), size = v(10, 1, 10), collide = false })
check("a CanCollide-off fake floor has no spots", #scanOf(w, A).spots == 0)
w = floorWorld()
w:add({ path = "Workspace.Obby.GhostWall", center = v(0, 5, 0), size = v(1, 10, 10), group = "Ghost" })
w.noCollide["Default|Ghost"] = true
check("a ghost wall leaves the spots beside it", at(scanOf(w, A), 0.5) == 100)

-- water ends a column with a spot on its surface, to swim at (M3)
w = floorWorld()
w:add({ path = "Workspace.Terrain", center = v(0, 5, 0), size = v(10, 9, 10), water = true })
s = scanOf(w, A)
local wet = 0
for _, sp in s.spots do
	wet += if sp.water and math.abs(sp.pos.y - 9.5) < 1e-6 then 1 else 0
end
check("water over a floor: a water spot on the surface of every column, no spots below", #s.water == 100 and #s.spots == 100 and wet == 100, `{#s.water} {#s.spots} {wet}`)
s = scanOf(w, area(-5, -30, -5, 5, 20, 5), nil, s)
check("water: a deeper scan later casts nothing below it", #s.spots == 100 and #s.added == 0, #s.spots)

-- growth: reused columns cost nothing
local function costOf(build, steps)
	local gw = build()
	local prev = nil
	for _, a in steps do
		prev = scanOf(gw, a, nil, prev)
	end
	return gw.casts, prev
end
local function bigFloor()
	local bw = FakeWorld.new()
	bw:add({ path = "Workspace.Obby.Floor", center = v(0, 0, 0), size = v(40, 1, 40) })
	return bw
end
local B = area(-10, -10, -10, 10, 20, 10)
local fresh = costOf(bigFloor, { B })
local grown, gs = costOf(bigFloor, { area(-5, -10, -5, 5, 20, 5), B })
check("growth: A then B costs what B alone costs", grown == fresh and #gs.spots == 400, `{grown} vs {fresh}, {#gs.spots} spots`)
local C = area(-15, -10, -15, 5, 20, 5)
local freshC = costOf(bigFloor, { C })
local grownC, cs = costOf(bigFloor, { area(-5, -10, -5, 5, 20, 5), C })
check("growth toward -x and -z reuses the old columns too", grownC == freshC and #cs.spots == 400, `{grownC} vs {freshC}`)
check("the scanned area grows to the union", cs.area.min.x == -15 and cs.area.max.x == 5)

-- spans: a higher scan casts only the new slice
local function spanWorld()
	local sw = floorWorld()
	sw:add({ path = "Workspace.Obby.Platform", center = v(0, 40, 0), size = v(4, 1, 4) })
	return sw
end
local sliceOnly = costOf(spanWorld, { area(-5, 20, -5, 5, 60, 5) })
local spanCost, ss = costOf(spanWorld, { A, area(-5, -10, -5, 5, 60, 5) })
local lowOnly = costOf(spanWorld, { A })
check("spans: the higher scan costs only the slice [20, 60]", spanCost - lowOnly == sliceOnly, `{spanCost - lowOnly} vs {sliceOnly}`)
local col = ss.columns[Surfaces.key(0, 0)]
check(
	"spans: the platform's spot comes before the floor's",
	col ~= nil and #col == 2 and near(ss.spots[col[1]].pos.y, 40.5) and near(ss.spots[col[2]].pos.y, 0.5),
	col and #col
)
check("spans: the last call added only the platform's spots", #ss.added == 16, #ss.added)

-- yields (Review Focus 1)
local yw = FakeWorld.new()
yw:add({ path = "Workspace.Floor", center = v(0, 0, 0), size = v(100, 1, 100) })
scanOf(yw, area(-50, -10, -50, 50, 20, 50))
check("a 100 x 100 area yields at least 150 times", yw.yields >= 150, yw.yields)

-- course flag
w = floorWorld()
s = Surfaces.scan(w, m, A, function(ref)
	return ref.path ~= "Workspace.Obby.Floor"
end)
check("spots carry isCourse(ref)", s.spots[1].course == false)

H.done()
