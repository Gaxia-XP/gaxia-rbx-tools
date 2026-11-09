-- PF-Bench probe track (pathfinding M0, Task 1).
-- Run with `script run` (Edit mode) on the scratch place PF-Bench only.
-- Rebuilds Workspace.PF_Probe and the pool's Terrain water, then returns the probe starts.
-- Every start is a floor point [x, y, z]: put the root at start + (0, HipHeight + root half height, 0).
local Workspace = game:GetService("Workspace")

local old = Workspace:FindFirstChild("PF_Probe")
if old then
	old:Destroy()
end
local root = Instance.new("Folder")
root.Name = "PF_Probe"
root.Parent = Workspace

local function r3(v)
	return math.round(v * 1000) / 1000
end
local function P(x, y, z)
	return { r3(x), r3(y), r3(z) }
end
local function group(name)
	local f = Instance.new("Folder")
	f.Name = "PF_" .. name
	f.Parent = root
	return f
end
local function block(parent, name, size, cf, class)
	local p = Instance.new(class or "Part")
	p.Name = name
	p.Anchored = true
	p.Size = size
	p.CFrame = cf
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	p.Parent = parent
	return p
end

-- Runway: 200 x 1 x 20, top at y = 1.
block(group("Runway"), "PF_Runway", Vector3.new(200, 1, 20), CFrame.new(-200, 0.5, 0))
local runway = { start = P(-290, 1, 0), dir = { 1, 0, 0 }, length = 190 }

-- Gaps: edge to edge 8.0 to 20.0 in 0.25 steps, platforms 100 studs up so a miss falls clear.
-- Near platforms are 26 long so a 20-stud run-up fits; the take-off edge is x = 100.
local gapsG = group("Gaps")
local gaps = {}
local GAP_TOP = 100
for i = 0, 48 do
	local w = 8 + i * 0.25
	local z = -480 + i * 30
	block(gapsG, "PF_GapNear_" .. i, Vector3.new(26, 1, 20), CFrame.new(87, GAP_TOP - 0.5, z))
	local far = block(gapsG, "PF_GapFar_" .. i, Vector3.new(20, 1, 20), CFrame.new(110 + w, GAP_TOP - 0.5, z))
	far:SetAttribute("Width", w)
	table.insert(gaps, { width = w, start = P(80, GAP_TOP, z), edge = P(100, GAP_TOP, z), far = P(110 + w, GAP_TOP, z), dir = { 1, 0, 0 } })
end

-- Steps: blocks 0.5 to 3.0 high (0.25 steps), faces at x = 200, walked into from x = 190.
local stepsG = group("Steps")
local steps = {}
for i = 0, 10 do
	local h = 0.5 + i * 0.25
	local z = -300 + i * 20
	block(stepsG, "PF_Step_" .. i, Vector3.new(10, h, 10), CFrame.new(205, h / 2, z)):SetAttribute("Height", h)
	table.insert(steps, { height = h, start = P(190, 0, z), face = P(200, 0, z), dir = { 1, 0, 0 } })
end

-- Ledges: 6.8 to 14.4 high (0.2 steps), faces at x = 200, a 6-stud run-up from x = 194.
local ledgesG = group("Ledges")
local ledges = {}
for i = 0, 38 do
	local h = math.round((6.8 + i * 0.2) * 10) / 10
	local z = 100 + i * 20
	block(ledgesG, "PF_Ledge_" .. i, Vector3.new(10, h, 10), CFrame.new(205, h / 2, z)):SetAttribute("Height", h)
	table.insert(ledges, { height = h, start = P(194, 0, z), face = P(200, 0, z), dir = { 1, 0, 0 } })
end

-- Wedges: 8 high, rising along +x from x = 300, with a block on top of the high end.
local wedgesG = group("Wedges")
local wedges = {}
local rayParams = RaycastParams.new()
rayParams.FilterType = Enum.RaycastFilterType.Include
for i, angle in { 45, 60, 65, 70, 75, 85, 89 } do
	local h = 8
	local L = h / math.tan(math.rad(angle))
	local z = -300 + (i - 1) * 30
	local x0 = 300
	local w = block(wedgesG, "PF_Wedge_" .. angle, Vector3.new(10, h, L), CFrame.new(x0 + L / 2, h / 2, z) * CFrame.Angles(0, math.rad(90), 0), "WedgePart")
	rayParams.FilterDescendantsInstances = { w }
	local a = Workspace:Raycast(Vector3.new(x0 + L * 0.25, h + 5, z), Vector3.new(0, -h - 10, 0), rayParams)
	local b = Workspace:Raycast(Vector3.new(x0 + L * 0.75, h + 5, z), Vector3.new(0, -h - 10, 0), rayParams)
	if a and b and a.Position.Y > b.Position.Y then
		w.CFrame = CFrame.new(x0 + L / 2, h / 2, z) * CFrame.Angles(0, math.rad(-90), 0)
	end
	w:SetAttribute("Angle", angle)
	block(wedgesG, "PF_WedgeTop_" .. angle, Vector3.new(10, h, 10), CFrame.new(x0 + L + 5, h / 2, z))
	table.insert(wedges, { angle = angle, height = h, start = P(290, 0, z), low = P(x0, 0, z), top = P(x0 + L + 5, h, z), dir = { 1, 0, 0 } })
end

-- Truss: 2 x 40 x 2, walked into from x = 296.
block(group("Truss"), "PF_Truss", Vector3.new(2, 40, 2), CFrame.new(300, 20, 100), "TrussPart")
local truss = { start = P(296, 0, 100), dir = { 1, 0, 0 }, top = 40 }

-- Rung ladders: rungs 4 x 0.2 x 1 up to y = 20 at spacings 0.8 to 2.5, walked into along -z.
local laddersG = group("Ladders")
local ladders = {}
for i, s in { 0.8, 1.2, 1.6, 2.0, 2.5 } do
	local x = 300 + (i - 1) * 12
	local m = Instance.new("Model")
	m.Name = "PF_Ladder_" .. i
	m:SetAttribute("Spacing", s)
	m.Parent = laddersG
	local y, n = s, 0
	while y <= 20 + 1e-6 do
		n += 1
		block(m, "PF_Rung", Vector3.new(4, 0.2, 1), CFrame.new(x, y, 200))
		y += s
	end
	table.insert(ladders, { spacing = s, rungs = n, start = P(x, 0, 205), dir = { 0, 0, -1 }, top = r3(y - s) })
end

-- Pool: Terrain water 40 x 20 x 40 on the Baseplate (x 480..520), surface at y = 20.
local terrain = Workspace.Terrain
terrain:FillBlock(CFrame.new(500, 10, 0), Vector3.new(40, 20, 40), Enum.Material.Water)
local pool = { center = P(500, 10, 0), size = { 40, 20, 40 }, surface = 20, start = P(500, 18, 0) }

-- Exit ledges on the pool's +x side, 1, 2 and 3 studs above the water.
local exitsG = group("Exits")
local exits = {}
for i, above in { 1, 2, 3 } do
	local z = -12 + (i - 1) * 12
	local top = 20 + above
	block(exitsG, "PF_Exit_" .. above, Vector3.new(8, top, 8), CFrame.new(524, top / 2, z))
	table.insert(exits, { above = above, start = P(514, 20, z), top = P(524, top, z), dir = { 1, 0, 0 } })
end

-- A part with a ProximityPrompt (HoldDuration 0.5).
local promptG = group("Prompt")
local pp = block(promptG, "PF_PromptPart", Vector3.new(2, 2, 2), CFrame.new(600, 1, 0))
local prompt = Instance.new("ProximityPrompt")
prompt.Name = "PF_Prompt"
prompt.ActionText = "Probe"
prompt.HoldDuration = 0.5
prompt.Parent = pp
local promptInfo = { path = "Workspace.PF_Probe.PF_Prompt.PF_PromptPart.PF_Prompt", part = P(600, 1, 0), start = P(594, 0, 0), dir = { 1, 0, 0 } }

return {
	runway = runway,
	gaps = gaps,
	steps = steps,
	ledges = ledges,
	wedges = wedges,
	truss = truss,
	ladders = ladders,
	pool = pool,
	exits = exits,
	prompt = promptInfo,
}
