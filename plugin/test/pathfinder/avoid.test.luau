-- Pathfinder.plan's `avoid` (M2b): a jump, drop or climb of a kind between two floors left out, and the track's
-- jump segments naming their two floors (fromRef, toRef).
local H = require("./harness")
local FakeWorld = require("./FakeWorld")
local Mover = require("../../pathfinder/Mover")
local Physics = require("../../pathfinder/Physics")
local Pathfinder = require("../../pathfinder/Pathfinder")
local check = H.check
local v = vector.create

local m = Mover.new({ overhang = 1.5, ledgeBonus = 0.5, bodyWidth = 2, bodyBottom = 2, bodyHeight = 5, stepHeight = 2 })
local GAP = 0.6 * (Physics.realLimit(m, 0) :: number)

-- A and B 6 x 1 x 6 (tops at 0.5), GAP apart along x; with `round`, a U of walkways from A's side to B's
local function course(round: boolean)
	local w = FakeWorld.new()
	local A = w:add({ path = "Workspace.Obby.A", center = v(-3, 0, 0), size = v(6, 1, 6) })
	local B = w:add({ path = "Workspace.Obby.B", center = v(GAP + 3, 0, 0), size = v(6, 1, 6) })
	if round then
		-- long enough that the jump is cheaper while it is allowed
		w:add({ path = "Workspace.Obby.C1", center = v(-3, 0, 33), size = v(6, 1, 60) })
		w:add({ path = "Workspace.Obby.C2", center = v(GAP / 2, 0, 66), size = v(GAP + 12, 1, 6) })
		w:add({ path = "Workspace.Obby.C3", center = v(GAP + 3, 0, 33), size = v(6, 1, 60) })
	end
	return w, A, B
end
local function plan(w, avoid)
	return Pathfinder.plan(w, m, {
		start = { point = v(-4, 0.5, 0) },
		goal = { point = v(GAP + 4, 0.5, 0) },
		courseRoots = { { "Workspace", "Obby" } },
		avoid = avoid,
	})
end
local function hasJump(r, from: string, to: string): boolean
	for _, mv in r.moves do
		if mv.kind == "jump" and mv.from == from and mv.to == to then
			return true
		end
	end
	return false
end
local function show(r): string
	local out = { r.summary }
	for _, mv in r.moves do
		table.insert(out, mv.kind .. " " .. mv.from .. "->" .. mv.to)
	end
	return table.concat(out, " | ")
end

local w, A, B = course(true)
local r, track = plan(w, nil)
check("without avoid: the jump A -> B", r.reachable and hasJump(r, "Obby.A", "Obby.B"), show(r))
local seg: any = nil
for _, s in track or {} do
	if s.kind == "jump" then
		seg = s
	end
end
check("the jump's segment names its floors", seg ~= nil and seg.fromRef == A and seg.toRef == B)
r = plan(w, { { from = A, to = B, kind = "jump" } })
check("avoid A -> B jump: the route goes round", r.reachable and not hasJump(r, "Obby.A", "Obby.B"), show(r))
local wNoC, A2, B2 = course(false)
r = plan(wNoC, { { from = A2, to = B2, kind = "jump" } })
check("avoid with no way round: not reachable", not r.reachable, show(r))
r = plan(w, { { from = B, to = A, kind = "jump" } })
check("avoid is one way: B -> A left out does not touch A -> B", r.reachable and hasJump(r, "Obby.A", "Obby.B"), show(r))
r = plan(w, { { from = A, to = B, kind = "drop" } })
check("avoid is by kind: a drop left out does not touch a jump", r.reachable and hasJump(r, "Obby.A", "Obby.B"), show(r))

H.done()
