-- big_map: a seeded map of about 5,000 parts for `explore route` (spec section 9: plan time <= 10 s on a map
-- of about 5,000 parts). A town of houses on a 2,000 x 2,000 ground, and an obby along the diagonal from one
-- corner to the other, 30 above the ground: a fall lands on the ground, off the course, as in most obbies.
-- Run it with `script run` in PF-Bench after courses.luau. It rebuilds Workspace.PF_Bench.big_map and returns
-- its course record (a list of one, as courses.luau's) as JSON.

local HttpService = game:GetService("HttpService")
local StarterPlayer = game:GetService("StarterPlayer")

local SEED = 20261109
local X0, Z0, SIZE = 3000, -1000, 2000 -- off the Baseplate (x, z within +-1024), the courses and the probes
local GROUND_TOP = 100
local OBBY_TOP = 130
local PARTS = 5000 -- the map's part budget
local CORRIDOR = 25 -- no house closer than this to the obby's line
local HOUSE_CHANCE = 0.75 -- per lot: two lots in each 60 x 60 block (streets 10 wide)
local OVERHANG16, OVERHANG24 = 2.58, 3.22 -- facts note F11, F17 (R15)

local GREY = Color3.fromRGB(163, 162, 165)
local RED = Color3.fromRGB(255, 60, 60)
local GREEN = Color3.fromRGB(70, 200, 90)
local HOUSE_COLORS = {
	Color3.fromRGB(196, 160, 120),
	Color3.fromRGB(150, 150, 160),
	Color3.fromRGB(210, 200, 180),
	Color3.fromRGB(120, 90, 70),
	Color3.fromRGB(170, 190, 210),
}

-- the real limit, flat (the travel formula at dh = 0, plus the overhang)
local walk = StarterPlayer.CharacterWalkSpeed
local g = workspace.Gravity
-- with UseJumpPower the take-off speed is 1.058 x JumpPower + 0.5 (F13)
local v0 = if StarterPlayer.CharacterUseJumpPower
	then 1.058 * StarterPlayer.CharacterJumpPower + 0.5
	else math.sqrt(2 * g * StarterPlayer.CharacterJumpHeight)
local limit = walk * 2 * v0 / g + OVERHANG16 + (OVERHANG24 - OVERHANG16) * (math.min(walk, 32) - 16) / 8

local root = workspace:FindFirstChild("PF_Bench")
if not root then
	root = Instance.new("Folder")
	root.Name = "PF_Bench"
	root.Parent = workspace
end
local old = root:FindFirstChild("big_map")
if old then
	old:Destroy()
end
local map = Instance.new("Folder")
map.Name = "big_map"
map:SetAttribute("Expect", "reachable")
map:SetAttribute("Course", "Workspace.PF_Bench.big_map.Obby")
map:SetAttribute("MaxMs", 10000)
local obby = Instance.new("Folder")
obby.Name = "Obby"
obby.Parent = map
local town = Instance.new("Folder")
town.Name = "Town"
town.Parent = map

local rng = Random.new(SEED)
local count = 0
local function part(parent, name, cf, size, color, props)
	local p = Instance.new("Part")
	p.Name = name
	p.Anchored = true
	p.Size = size
	p.CFrame = cf
	p.Color = color
	p.Material = Enum.Material.SmoothPlastic
	for k, v in props or {} do
		(p :: any)[k] = v
	end
	p.Parent = parent
	count += 1
	return p
end

part(map, "Ground", CFrame.new(X0 + SIZE / 2, GROUND_TOP - 2, Z0 + SIZE / 2), Vector3.new(SIZE, 4, SIZE), Color3.fromRGB(90, 140, 80))

-- the obby: platforms 8 x 1 x 8 turned along the diagonal, gaps 40-70 % of the real limit, steps of +-2
local A = Vector3.new(X0 + 20, 0, Z0 + 20)
local B = Vector3.new(X0 + SIZE - 20, 0, Z0 + SIZE - 20)
local dir = (B - A).Unit
local length = (B - A).Magnitude
local yaw = math.atan2(-dir.Z, dir.X) -- local X along the line
local platforms = {}
do
	local s, h = 0, OBBY_TOP
	while s <= length do
		local c = A + dir * s
		table.insert(platforms, CFrame.new(c.X, h - 0.5, c.Z) * CFrame.Angles(0, yaw, 0))
		s += 8 + rng:NextNumber(0.4, 0.7) * limit
		h = math.clamp(h + ({ -2, 0, 0, 2 })[rng:NextInteger(1, 4)], OBBY_TOP - 6, OBBY_TOP + 6)
	end
end
for k, cf in platforms do
	part(obby, `P{k}`, cf, Vector3.new(8, 1, 8), GREY)
	if k % 7 == 0 and k < #platforms then
		-- a kill brick lying on half the platform (across the line), the other half 4.5 wide
		part(map, `KillBrick{k}`, cf * CFrame.new(0, 0.6, 2.25), Vector3.new(8, 0.2, 3.5), RED, { Material = Enum.Material.Neon })
	end
	if k % 10 == 0 then
		part(map, `Checkpoint{k}`, cf * CFrame.new(-3, 0.6, 0), Vector3.new(1, 0.2, 8), GREEN, {
			CanCollide = false,
			CanQuery = false,
			CanTouch = false,
			Material = Enum.Material.Neon,
		})
	end
end
local padProps = { CanCollide = false, CanQuery = false, CanTouch = false, Transparency = 0.3, Material = Enum.Material.Neon }
local startPad = part(map, "Start", platforms[1] * CFrame.new(0, 0.6, 0), Vector3.new(4, 0.2, 4), GREEN, padProps)
local goalPad = part(map, "Goal", platforms[#platforms] * CFrame.new(0, 0.6, 0), Vector3.new(4, 0.2, 4), RED, padProps)

-- the town: two lots in each 60 x 60 block; a house is a body, a roof and a door (3 parts)
local houses = 0
local function offLine(x, z, r)
	local px, pz = x - A.X, z - A.Z
	return math.abs(px * dir.Z - pz * dir.X) - r
end
for i = 0, SIZE // 60 - 1 do
	for j = 0, SIZE // 60 - 1 do
		for lot = 0, 1 do
			if count + 3 <= PARTS and rng:NextNumber() < HOUSE_CHANCE then
				local w, d = rng:NextInteger(10, 22), rng:NextInteger(10, 22)
				local tall = if rng:NextNumber() < 0.1 then rng:NextInteger(30, 60) else rng:NextInteger(8, 24)
				local x = X0 + 60 * i + 17.5 + 25 * lot
				local z = Z0 + 60 * j + 30
				if offLine(x, z, math.sqrt(w * w + d * d) / 2) > CORRIDOR then
					local color = HOUSE_COLORS[rng:NextInteger(1, #HOUSE_COLORS)]
					part(town, "Body", CFrame.new(x, GROUND_TOP + tall / 2, z), Vector3.new(w, tall, d), color, {
						Material = Enum.Material.Concrete,
					})
					part(town, "Roof", CFrame.new(x, GROUND_TOP + tall + 0.5, z), Vector3.new(w + 1, 1, d + 1), Color3.fromRGB(110, 60, 50))
					part(town, "Door", CFrame.new(x, GROUND_TOP + 3.5, z - d / 2 - 0.2), Vector3.new(4, 7, 0.4), Color3.fromRGB(80, 50, 30))
					houses += 1
				end
			end
		end
	end
end
map.Parent = root

local function at(p)
	return { math.round(p.Position.X * 100) / 100, math.round(p.Position.Y * 100) / 100, math.round(p.Position.Z * 100) / 100 }
end
return HttpService:JSONEncode({
	{
		name = "big_map",
		expect = "reachable",
		course = "Workspace.PF_Bench.big_map.Obby",
		max_ms = 10000,
		start = "Workspace.PF_Bench.big_map.Start",
		goal = "Workspace.PF_Bench.big_map.Goal",
		start_pos = at(startPad),
		goal_pos = at(goalPad),
		note = string.format(
			"%d parts: a ground, %d houses, an obby of %d platforms over %.0f studs corner to corner, 30 above the ground",
			count,
			houses,
			#platforms,
			length
		),
	},
})
