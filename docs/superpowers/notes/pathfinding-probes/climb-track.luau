-- F19 (climbing a truss or a rung ladder and getting off at its top) (pathfinding M3).
-- The track of climb.luau: `playtest run` on PF-Bench with this file as `code` (it runs in the Play test's copy
-- of the place, so nothing is left in Edit). probe.mjs writes the ARGS line into both files.
-- Lane i (z = 16 (i - 1), the low floor's top at y = 600): a floor from x = -12 to 0; a climbable 2 deep whose
-- near face is at x = 0, `h` high (10): a TrussPart `w` wide (2), or with `rungs` a ladder of rungs w x 0.2 x 1
-- spaced `rungs` apart; and a top floor behind it from x = 2 + `g` (0) on, its top `d` (0) over the climbable's
-- top: solid down to the low floor with `wall` (the default), else a slab 1 thick.
local ARGS: { [string]: any } = { cases = { {} } }

local TOP = 600
local old = workspace:FindFirstChild("PF_Climb")
if old then
	old:Destroy()
end
local folder = Instance.new("Folder")
folder.Name = "PF_Climb"
local function part(class: string, name: string, center: Vector3, size: Vector3)
	local p = Instance.new(class) :: BasePart
	p.Name = name
	p.Anchored = true
	p.Size = size
	p.Position = center
	if class == "Part" then
		(p :: any).Material = Enum.Material.SmoothPlastic
	end
	p.Parent = folder
end
for i, c in ARGS.cases do
	local z = (i - 1) * 16
	local h, w, d, g = c.h or 10, c.w or 2, c.d or 0, c.g or 0
	part("Part", "A" .. i, Vector3.new(-6, TOP - 0.5, z), Vector3.new(12, 1, 10))
	if c.rungs then
		local y = c.rungs
		while y <= h + 1e-6 do
			part("Part", "R" .. i, Vector3.new(0.5, TOP + y - 0.1, z), Vector3.new(1, 0.2, w))
			y += c.rungs
		end
	else
		part("TrussPart", "T" .. i, Vector3.new(1, TOP + h / 2, z), Vector3.new(2, h, w))
	end
	local top = TOP + h + d
	local th = if c.wall == false then 1 else h + d + 1
	part("Part", "B" .. i, Vector3.new(2 + g + 6, top - th / 2, z), Vector3.new(12, th, 10))
end
folder:SetAttribute("Cases", #ARGS.cases)
folder.Parent = workspace
return "built " .. #ARGS.cases
