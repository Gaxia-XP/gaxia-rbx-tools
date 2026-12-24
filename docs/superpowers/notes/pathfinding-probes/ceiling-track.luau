-- F12 (a full jump under a ceiling): the track (pathfinding M2a, Task 1).
-- `playtest run` on PF-Bench: this file as `code`, ceiling.luau as client_code, client_timeout 100, timeout 130.
-- Built during the test, so nothing stays in the place. Four lanes 600 studs up, 14 apart in z; each lane's floor
-- top is y = 600. Lanes 1 to 3 hold a slab over x = -2 .. 14 whose underside sits at
-- 600 + 4.0 + rise x { 0.75, 0.55, 0.40 } (4.0 = R15's body top over the floor, F4). Lane 4 is open (the control).
local StarterPlayer = game:GetService("StarterPlayer")
local g = workspace.Gravity
local rise = if StarterPlayer.CharacterUseJumpPower
	then StarterPlayer.CharacterJumpPower ^ 2 / (2 * g)
	else StarterPlayer.CharacterJumpHeight
local folder = Instance.new("Folder")
folder.Name = "PF_Ceiling"
local function part(name, center, size)
	local p = Instance.new("Part")
	p.Name = name
	p.Anchored = true
	p.Size = size
	p.Position = center
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	p.Parent = folder
	return p
end
local FRACTIONS = { 0.75, 0.55, 0.40 }
for lane = 1, 4 do
	local z = (lane - 1) * 14
	part("Floor" .. lane, Vector3.new(0, 599.5, z), Vector3.new(60, 1, 10))
	local f = FRACTIONS[lane]
	if f then
		local under = 600 + 4.0 + rise * f
		local slab = part("Slab" .. lane, Vector3.new(6, under + 0.5, z), Vector3.new(16, 1, 10))
		slab:SetAttribute("Under", under)
		slab:SetAttribute("Fraction", f)
	end
end
folder:SetAttribute("Rise", rise)
folder.Parent = workspace
return string.format("built: rise %.2f, gravity %.1f", rise, g)
