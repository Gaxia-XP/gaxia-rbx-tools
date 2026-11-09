-- FakeWorld: the World interface over plain boxes, with Roblox's rules (tests only).
local H = require("./harness")
local FakeWorld = require("./FakeWorld")
local check, near = H.check, H.near
local v = vector.create

local w = FakeWorld.new()
local lower = w:add({ path = "Workspace.Obby.Lower", center = v(0, 0, 0), size = v(10, 1, 10) })
local upper = w:add({ path = "Workspace.Obby.Upper", center = v(0, 5, 0), size = v(10, 1, 10) })

local hit = w:castDown(v(0, 20, 0), 30)
check("castDown from above hits the upper box", hit ~= nil and hit.ref == upper and near(hit.position.y, 5.5), hit and hit.position)
check("castDown normal is up", hit ~= nil and near(hit.normal.y, 1))
hit = w:castDown(v(0, 5.45, 0), 30)
check("castDown from inside the upper box hits the lower one", hit ~= nil and hit.ref == lower and near(hit.position.y, 0.5), hit and hit.position)
check("castDown that stops short misses", w:castDown(v(0, 20, 0), 10) == nil)

-- not solid: CanCollide off, or a collision group that doesn't collide
local fake = w:add({ path = "Workspace.Obby.Fake", center = v(0, 10, 0), size = v(4, 1, 4), collide = false })
hit = w:castDown(v(0, 20, 0), 30)
check("a CanCollide-off part is skipped", hit ~= nil and hit.ref == upper, hit and hit.ref.path)
local ghost = w:add({ path = "Workspace.Obby.Ghost", center = v(0, 12, 0), size = v(4, 1, 4), group = "Ghost" })
hit = w:castDown(v(0, 20, 0), 30)
check("a Ghost part collides by default", hit ~= nil and hit.ref == ghost, hit and hit.ref.path)
w.noCollide["Default|Ghost"] = true
hit = w:castDown(v(0, 20, 0), 30)
check("a Ghost part the group doesn't collide with is skipped", hit ~= nil and hit.ref == upper, hit and hit.ref.path)
check("fake and ghost are different parts", fake ~= ghost)

-- water: hit by castDown, never solid
local ww = FakeWorld.new()
local floor = ww:add({ path = "Workspace.Floor", center = v(0, 0, 0), size = v(40, 1, 40) })
local water = ww:add({ path = "Workspace.Terrain", center = v(0, 5, 0), size = v(20, 9, 20), water = true })
hit = ww:castDown(v(0, 30, 0), 50)
check("water is hit with water = true", hit ~= nil and hit.ref == water and hit.water == true and near(hit.position.y, 9.5), hit and hit.position)
check("water isn't solid", ww:clear(v(0, 5, 0), v(2, 2, 2)) == nil)
hit = ww:castDown(v(15, 30, 15), 50)
check("beside the water the floor is hit with water = false", hit ~= nil and hit.ref == floor and hit.water == false, hit and hit.ref.path)

-- sweep and clear against a wall
local sw = FakeWorld.new()
local wall = sw:add({ path = "Workspace.Wall", center = v(10, 5, 0), size = v(1, 10, 10) })
local s = sw:sweep(v(0, 3, 0), v(2, 4, 2), v(20, 0, 0))
check("sweep stops at the wall", s ~= nil and s.ref == wall and s.position.x >= 8.5 - 1e-6 and s.position.x <= 8.55 + 1e-6, s and s.position)
check("sweep ignoring the wall passes", sw:sweep(v(0, 3, 0), v(2, 4, 2), v(20, 0, 0), { wall }) == nil)
check("sweep that stops short passes", sw:sweep(v(0, 3, 0), v(2, 4, 2), v(5, 0, 0)) == nil)
check("clear finds the wall", sw:clear(v(10, 3, 0), v(2, 4, 2)) == wall)
check("clear away from the wall is nil", sw:clear(v(0, 3, 0), v(2, 4, 2)) == nil)
check("clear ignoring the wall is nil", sw:clear(v(10, 3, 0), v(2, 4, 2), { wall }) == nil)

-- hazards, whatever their CanCollide
local laser = sw:add({ path = "Workspace.Laser", center = v(0, 20, 0), size = v(10, 0.5, 0.5), collide = false, hazard = true })
check("hazardAt finds a non-colliding hazard", sw:hazardAt(v(0, 20, 0), v(2, 2, 2)) == laser)
check("hazardAt away from it is nil", sw:hazardAt(v(0, 30, 0), v(2, 2, 2)) == nil)
check("a non-colliding hazard isn't solid", sw:clear(v(0, 20, 0), v(2, 2, 2)) == nil)

-- info, unjudged, the clock and yields
local i = sw:info(wall)
check("info path, name, ancestry", i.path == "Workspace.Wall" and i.name == "Wall" and #i.ancestry == 2 and i.ancestry[1] == "Workspace")
sw.unjudgedList = { "Workspace.Truss (climbing isn't planned yet)" }
check("unjudged returns the list", #sw:unjudged(v(-100, -100, -100), v(100, 100, 100)) == 1)
local c = FakeWorld.new()
c.tick = 0.5
c:castDown(v(0, 10, 0), 20)
c:sweep(v(0, 3, 0), v(2, 4, 2), v(1, 0, 0))
c:clear(v(0, 3, 0), v(2, 4, 2))
c:hazardAt(v(0, 3, 0), v(2, 4, 2))
c:yield()
check("castDown, sweep and clear count as casts", c.casts == 3, c.casts)
check("each cast adds tick to the clock", near(c:now(), 1.5), c:now())
check("yield is counted", c.yields == 1, c.yields)
check("yield keeps the longest stretch of the clock between yields", near(c.maxGap, 1.5), c.maxGap)

-- one ref made of several boxes (Terrain, a union): queries answer with the owner, and ignoring the owner
-- ignores every box of it (as FilterDescendantsInstances = { Terrain } does). isBox: only a plain Block part
local t = FakeWorld.new()
local terr = t:add({ path = "Workspace.Terrain", center = v(-5, 0, 0), size = v(4, 1, 4), shape = "Terrain" })
t:add({ path = "Workspace.Terrain", center = v(0, 5, 0), size = v(2, 10, 4), of = terr })
hit = t:castDown(v(0, 20, 0), 30)
check("a box of a compound ref answers with its owner", hit ~= nil and hit.ref == terr, hit and hit.ref.path)
check("clear answers with the owner", t:clear(v(0, 5, 0), v(1, 1, 1)) == terr)
local swept = t:sweep(v(-3, 5, 0), v(1, 1, 1), v(6, 0, 0))
check("sweep answers with the owner", swept ~= nil and swept.ref == terr)
check(
	"ignoring the owner ignores all its boxes",
	t:clear(v(0, 5, 0), v(1, 1, 1), { terr }) == nil and t:sweep(v(-3, 5, 0), v(1, 1, 1), v(6, 0, 0), { terr }) == nil
)
local plain = t:add({ path = "Workspace.Block", center = v(10, 0, 0), size = v(4, 1, 4) })
local mesh = t:add({ path = "Workspace.Mesh", center = v(20, 0, 0), size = v(4, 1, 4), shape = "Mesh" })
check("isBox: a plain part is a box; a compound or a shaped one isn't", t:isBox(plain) and not t:isBox(terr) and not t:isBox(mesh))

-- thin floors: an upright box narrower than the width, whose bounds meet the area, gives its top's centre line
local tf = FakeWorld.new()
local beam = tf:add({ path = "Workspace.Beam", center = v(0, 0, 1), size = v(10, 1, 0.6) })
tf:add({ path = "Workspace.Floor", center = v(0, -5, 0), size = v(10, 1, 10) })
local thins = tf:thinFloors(v(-20, -20, -20), v(20, 20, 20), 2)
check(
	"thinFloors: only the beam, its top's centre line end to end less 0.05",
	#thins == 1
		and thins[1].ref == beam
		and near(thins[1].from.y, 0.5)
		and near(math.abs(thins[1].to.x - thins[1].from.x), 9.9)
		and near(thins[1].from.z, 1),
	#thins
)
check("thinFloors: none outside the area", #tf:thinFloors(v(30, -20, -20), v(40, 20, 20), 2) == 0)

H.done()
