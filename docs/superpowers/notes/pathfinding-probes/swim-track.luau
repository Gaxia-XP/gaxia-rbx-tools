-- F20 (swimming: getting into Terrain water, across it and out) (pathfinding M3).
-- The track of swim.luau: `playtest run` on PF-Bench with this file as `code` (it runs in the Play test's copy
-- of the place, so nothing is left in Edit). probe.mjs writes the ARGS line into both files.
-- Lane i (z = 40 (i - 1)): Terrain water from x = 0 to `len` (24), 16 wide and 12 deep, its surface at y = 600;
-- an entry floor from x = -12 to 0 with its top `a` (0.5) over the water; an exit block from x = len on with its
-- top `e` (1) over the water: solid down to the pool's bottom, or with `slab` a slab 1 thick.
local ARGS: { [string]: any } = { cases = { {} } }

local TOP = 600
local old = workspace:FindFirstChild("PF_Swim")
if old then
	old:Destroy()
end
local folder = Instance.new("Folder")
folder.Name = "PF_Swim"
local function part(name: string, center: Vector3, size: Vector3)
	local p = Instance.new("Part")
	p.Name = name
	p.Anchored = true
	p.Size = size
	p.Position = center
	p.Material = Enum.Material.SmoothPlastic
	p.Parent = folder
end
local terrain = workspace.Terrain
for i, c in ARGS.cases do
	local z = (i - 1) * 40
	local len, a, e = c.len or 24, c.a or 0.5, c.e or 1
	terrain:FillBlock(CFrame.new(len / 2, TOP - 6, z), Vector3.new(len, 12, 16), Enum.Material.Water)
	part("A" .. i, Vector3.new(-6, TOP + a - 0.5, z), Vector3.new(12, 1, 16))
	if c.slab then
		part("B" .. i, Vector3.new(len + 6, TOP + e - 0.5, z), Vector3.new(12, 1, 16))
	else
		part("B" .. i, Vector3.new(len + 6, TOP + e - (e + 12) / 2, z), Vector3.new(12, e + 12, 16))
	end
	-- the pool's bottom and far sides, so nothing swims out underneath
	part("Floor" .. i, Vector3.new(len / 2, TOP - 12.5, z), Vector3.new(len, 1, 16))
end
folder:SetAttribute("Cases", #ARGS.cases)
folder.Parent = workspace
return "built " .. #ARGS.cases
