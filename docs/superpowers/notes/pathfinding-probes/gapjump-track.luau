-- F17 (flat gap jumps: the take-off past an edge and the landing on the far edge) (pathfinding M2a).
-- The track of gapjump.luau: `playtest run` on PF-Bench with this file as `code` (it runs in the Play test's
-- copy of the place, so nothing is left in Edit). gapjump.mjs writes the ARGS line into both files.
-- Lane i (z = 14 (i - 1), tops at y = 600): a take-off floor from x = -(run + 4) to x = 0 and, when the case
-- has a gap, a far floor 12 long from x = gap on: th thick (1), or solid 14 studs down when th = 0.
local ARGS: { [string]: any } = { cases = { { T = 0.3, gap = 10 } } }

local TOP = 600
local old = workspace:FindFirstChild("PF_GapJump")
if old then
	old:Destroy()
end
local folder = Instance.new("Folder")
folder.Name = "PF_GapJump"
local function part(name: string, center: Vector3, size: Vector3)
	local p = Instance.new("Part")
	p.Name = name
	p.Anchored = true
	p.Size = size
	p.Position = center
	p.Material = Enum.Material.SmoothPlastic
	p.Parent = folder
end
for i, c in ARGS.cases do
	local z = (i - 1) * 14
	local run = (c.run or 12) + 4
	part("A" .. i, Vector3.new(-run / 2, TOP - 0.5, z), Vector3.new(run, 1, 8))
	if c.gap then
		local th = if (c.th or 1) > 0 then (c.th or 1) else 14
		part("B" .. i, Vector3.new(c.gap + 6, TOP - th / 2, z), Vector3.new(12, th, 8))
	end
end
folder:SetAttribute("Cases", #ARGS.cases)
folder.Parent = workspace
return "built " .. #ARGS.cases
