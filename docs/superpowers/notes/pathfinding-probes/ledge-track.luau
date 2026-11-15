-- F15 (the highest ledge reached by climbing its edge): the track (pathfinding M2a, after the final bench).
-- `playtest run` on PF-Bench: this file as `code`, ledge.luau as client_code, client_timeout 100, timeout 130.
-- ledge.mjs writes the ARGS line into both files and runs the pair.
-- Built during the test, so nothing stays in the place. One lane per case, 14 apart in z, 600 studs up:
--   A     the take-off floor, 12 x 1 x 8, top at y = 600, far edge at x = 0 (with `under`: 30 long, so it
--         runs on under the ledge and there is no pit);
--   B     the ledge, 10 long: its face at x = gap, its top `h` over the take-off floor, `th` studs thick
--         (th = 0: solid, down to 4 under the take-off floor); with `air`, a solid block of the same footprint
--         lies that far under the slab (U), down to 4 under the take-off floor;
--   Net   a floor 8 under the take-off floor that catches a fall.
local ARGS: { [string]: any } = { cases = { { gap = 1, th = 1, h = 10 } } }

local TOP = 600
local folder = Instance.new("Folder")
folder.Name = "PF_Ledge"
local function part(name, center, size)
	local p = Instance.new("Part")
	p.Name = name
	p.Anchored = true
	p.Size = size
	p.Position = center
	p.Material = Enum.Material.SmoothPlastic
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	p.Parent = folder
	return p
end
for i, c in ARGS.cases do
	local z = (i - 1) * 14
	if c.under then
		part("A" .. i, Vector3.new(3, TOP - 0.5, z), Vector3.new(30, 1, 8))
	else
		part("A" .. i, Vector3.new(-6, TOP - 0.5, z), Vector3.new(12, 1, 8))
	end
	local thick = if c.th > 0 then c.th else c.h + 4
	part("B" .. i, Vector3.new(c.gap + 5, TOP + c.h - thick / 2, z), Vector3.new(10, thick, 8))
	if c.air then
		local tall = c.h - thick - c.air + 4
		part("U" .. i, Vector3.new(c.gap + 5, TOP - 4 + tall / 2, z), Vector3.new(10, tall, 8))
	end
	part("Net" .. i, Vector3.new(3, TOP - 8.5, z), Vector3.new(40, 1, 12))
end
folder:SetAttribute("Cases", #ARGS.cases)
folder.Parent = workspace
return "built " .. #ARGS.cases
