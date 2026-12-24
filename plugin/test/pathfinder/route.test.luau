-- Route.moves: the direction of a jump on the track (Route.luau). It points from the jump's take-off point at
-- its landing point. When the two lie at one place (a jump in place), or the landing isn't ahead of the take-off,
-- it points toward the landing spot, whatever way the course runs (it was the +x axis: right only for a course
-- that runs that way).
local H = require("./harness")
local FakeWorld = require("./FakeWorld")
local Mover = require("../../pathfinder/Mover")
local Route = require("../../pathfinder/Route")
local check = H.check
local v = vector.create

local m = Mover.new()
local w = FakeWorld.new()
-- a course that runs along -z: A, then B 6 studs on
local A = w:add({ path = "Workspace.Obby.A", center = v(0, 0, 0), size = v(6, 1, 6) })
local B = w:add({ path = "Workspace.Obby.B", center = v(0, 0, -12), size = v(6, 1, 6) })
local scan: any = {
	spots = {
		{ id = 1, pos = v(0, 0.5, -2.5), normal = v(0, 1, 0), ref = A, col = 0, row = 0, course = true },
		{ id = 2, pos = v(0, 0.5, -9.5), normal = v(0, 1, 0), ref = B, col = 0, row = -2, course = true },
	},
}
local function jumpDir(T: vector?, L: vector?): vector
	local edge: any = { from = 1, to = 2, kind = "jump", cost = 1, verified = true, gap = 6, dh = 0, percent = 53, band = "safe", T = T, L = L, e1 = v(0, 0.5, -3), tf = 0.5 }
	local _, _, track = Route.moves(w, m, scan, { edge }, true)
	return track[#track].dir
end
local function along(dir: vector, x: number, z: number): boolean
	return math.abs(dir.x - x) < 1e-3 and math.abs(dir.z - z) < 1e-3 and math.abs(dir.y) < 1e-6
end

local dir = jumpDir(v(0, 0.5, -2.75), v(0, 0.5, -9.75))
check("a jump along -z points from its take-off at its landing", along(dir, 0, -1), dir)
dir = jumpDir(v(3, 0.5, -3), v(0, 0.5, -9))
check("... also when the two don't lie straight ahead of one another", along(dir, -3 / math.sqrt(45), -6 / math.sqrt(45)), dir)
dir = jumpDir(v(0, 0.5, -4), v(0, 0.5, -4))
check("a jump whose two points lie at one place points toward the landing spot", along(dir, 0, -1), dir)
dir = jumpDir(v(0, 0.5, -5), v(0, 0.5, -4))
check("a jump whose landing point lies behind its take-off point points toward the landing spot", along(dir, 0, -1), dir)
dir = jumpDir(nil, nil)
check("a jump with no points of its own points from its spot at the landing spot", along(dir, 0, -1), dir)

H.done()
