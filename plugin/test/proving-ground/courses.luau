-- PF_Bench: the M1 proving ground, spec section 9's static courses for `explore route` (plan only).
-- Run it with `script run` in the scratch place PF-Bench (Edit mode). It rebuilds Workspace.PF_Bench (and the
-- terrain its courses use) and returns the course list as JSON for server/bench/route-bench.mjs.
-- Each course is a Folder holding a `Start` and a `Goal` part, with the attribute Expect (reachable |
-- impossible | off_course) and, when set: Band (the hardest move's band), Blocker (comma-separated words the
-- summary or the blocker must contain), Agent (JSON what-ifs), Course (a path), Unjudged (a word an `unjudged`
-- item must contain) and MaxMs (default 2000).
-- Sizes come from the M0 facts note (docs/superpowers/notes/2026-11-09-pathfinding-facts.md, F4 and F11) and
-- the place's own numbers (StarterPlayer, Workspace.Gravity), never from the planner's code.

local HttpService = game:GetService("HttpService")
local StarterPlayer = game:GetService("StarterPlayer")
local PhysicsService = game:GetService("PhysicsService")
local AssetService = game:GetService("AssetService")

-- R15, from the facts note
local OVERHANG16 = 2.58 -- F11: edge overhang at WalkSpeed 16
local OVERHANG24 = 3.22 -- F17: at WalkSpeed 24; linear in WalkSpeed from 10 to 32, held at the 32 value above
local LEDGE = 1.8 -- F11, F15: the highest wall (solid, or a slab 2.75 thick or more) got over, above the apex
local LEDGE_THIN = 2.5 -- F15: a slab to 1.2 thick, climbed by its edge: above the apex, plus its thickness
local LEDGE_OTHER = 1.2 -- F15: any other edge (a slab 1.2 to 2.75 thick), jumped at from a step back
local STEP = 2.0 -- F4: highest step walked
local WALKSLOPE = 65 -- F4: steepest slope walked

local ROOT_NAME = "PF_Bench"
local LOOSE_GOAL = "PF_BenchGoal" -- goal_in_workspace's goal, directly in Workspace
local GHOST = "PFGhost" -- a collision group that doesn't collide with Default
local TOP = 200 -- every course floor's top: the Baseplate's top (0) is past the planner's 60-stud drop
local SLOT = 152 -- course spacing, a multiple of 4 so terrain voxels line up with the origins
local COLUMNS = 6
local ORIGIN_X, ORIGIN_Z = -912, -912 -- slot 0; the M0 probes (PF_Probe) and their terrain lie at x >= -300
-- Box-like meshes for mesh_platform; the first that loads is used (a built-in mesh, then R15's UpperTorso).
local MESHES = { "rbxasset://fonts/torso.mesh", "rbxassetid://7430071038" }

local GREY = Color3.fromRGB(163, 162, 165)
local RED = Color3.fromRGB(255, 60, 60)
local GREEN = Color3.fromRGB(70, 200, 90)
local BLUE = Color3.fromRGB(80, 140, 255)

-- the place's numbers
local BASE = {
	walk = StarterPlayer.CharacterWalkSpeed,
	usePower = StarterPlayer.CharacterUseJumpPower,
	power = StarterPlayer.CharacterJumpPower,
	height = StarterPlayer.CharacterJumpHeight,
	gravity = workspace.Gravity,
}

-- The R15 character's limits with an agent's what-ifs (the keys `explore route` takes in `agent`).
local function numbers(agent)
	local a = agent or {}
	local walk = a.walk_speed or BASE.walk
	local g = a.gravity or BASE.gravity
	local usePower, power, height = BASE.usePower, BASE.power, BASE.height
	if a.jump_power then
		usePower, power = true, a.jump_power
	end
	if a.jump_height then
		usePower, height = false, a.jump_height
	end
	-- with UseJumpPower the take-off speed is 1.058 x JumpPower + 0.5 (F13)
	local v0 = if usePower then (if power > 0 then 1.058 * power + 0.5 else 0) else math.sqrt(2 * g * height)
	local overhang = OVERHANG16 + (OVERHANG24 - OVERHANG16) * (math.min(walk, 32) - 16) / 8
	-- the travel formula: the centre's travel to land dh up, t = (v0 + sqrt(v0^2 - 2 g dh)) / g
	local function travel(dh)
		return walk * (v0 + math.sqrt(v0 * v0 - 2 * g * dh)) / g
	end
	local rise = v0 * v0 / (2 * g)
	return {
		walk = walk,
		limit = travel(0) + overhang, -- the real limit, edge to edge
		crew = 0.8 * travel(0), -- the Crew line
		crewAt = function(dh)
			return 0.8 * travel(dh)
		end,
		rise = rise,
		realRise = rise + LEDGE,
		thinRise = rise + LEDGE_THIN + 1, -- the courses' slabs are 1 thick
		otherRise = rise + LEDGE_OTHER,
	}
end
local N0 = numbers(nil)

-- Rebuild the folder and clear the terrain under the whole course grid.
for _, name in { ROOT_NAME, LOOSE_GOAL } do
	local old = workspace:FindFirstChild(name)
	if old then
		old:Destroy()
	end
end
local root = Instance.new("Folder")
root.Name = ROOT_NAME
root.Parent = workspace
local gridMin = Vector3.new(ORIGIN_X - SLOT / 2, TOP - 28, ORIGIN_Z - SLOT / 2)
local gridMax = Vector3.new(ORIGIN_X + SLOT * (COLUMNS - 0.5), TOP + 40, ORIGIN_Z + SLOT * 8.5)
workspace.Terrain:FillBlock(CFrame.new((gridMin + gridMax) / 2), gridMax - gridMin, Enum.Material.Air)
if not PhysicsService:IsCollisionGroupRegistered(GHOST) then
	PhysicsService:RegisterCollisionGroup(GHOST)
end
PhysicsService:CollisionGroupSetCollidable(GHOST, "Default", false)

local courses = {}

-- A course folder at its slot (or spec.origin), with its attributes; returns { o, folder, rec }.
local function course(name, spec)
	local i = #courses
	local o = spec.origin or Vector3.new(ORIGIN_X + SLOT * (i % COLUMNS), TOP, ORIGIN_Z + SLOT * (i // COLUMNS))
	local folder = Instance.new("Folder")
	folder.Name = name
	folder:SetAttribute("Expect", spec.expect)
	folder:SetAttribute("Band", spec.band)
	folder:SetAttribute("Blocker", spec.blocker)
	folder:SetAttribute("Agent", if spec.agent then HttpService:JSONEncode(spec.agent) else nil)
	folder:SetAttribute("Course", spec.course)
	folder:SetAttribute("Unjudged", spec.unjudged)
	folder:SetAttribute("MaxMs", spec.maxMs)
	folder.Parent = root
	local rec = {
		name = name,
		expect = spec.expect,
		band = spec.band,
		blocker = spec.blocker,
		agent = spec.agent,
		course = spec.course,
		unjudged = spec.unjudged,
		play = spec.play, -- what a followed run should find where Edit mode can't judge: "reachable" or "impossible"
		timeout = spec.timeout, -- seconds a followed run may take (the bench's own limit when nil)
		max_ms = spec.maxMs or 2000,
		setup = spec.setup,
		teardown = spec.teardown,
		note = spec.note,
		start = `Workspace.{ROOT_NAME}.{name}.Start`,
		goal = spec.goal or `Workspace.{ROOT_NAME}.{name}.Goal`,
	}
	table.insert(courses, rec)
	return { o = o, folder = folder, rec = rec }
end

-- An anchored part: `center` relative to the course origin (or props.cf), props set as given.
local function block(c, name, center, size, props, parent)
	local p = props or {}
	local part = Instance.new(p.class or "Part")
	part.Name = name
	part.Anchored = true
	part.Size = size
	part.CFrame = p.cf or CFrame.new(c.o + center)
	part.Material = Enum.Material.SmoothPlastic
	part.Color = GREY
	for k, v in p do
		if k ~= "class" and k ~= "cf" then
			(part :: any)[k] = v
		end
	end
	part.Parent = parent or c.folder
	return part
end

-- A Start or Goal marker lying on the floor whose top is at `at` (relative): 4 x 0.2 x 4, not collidable.
local function pad(c, name, at, parent)
	return block(c, name, at + Vector3.new(0, 0.1, 0), Vector3.new(4, 0.2, 4), {
		CanCollide = false,
		CanQuery = false,
		CanTouch = false,
		Transparency = 0.3,
		Material = Enum.Material.Neon,
		Color = if name == "Start" then GREEN else RED,
	}, parent)
end

-- A (6 x 1 x 6, far edge at the origin, top at TOP) and B the same, `gap` on and `dh` up. Start on A, Goal
-- on B unless noGoal.
local function gapCourse(c, gap, dh, noGoal)
	local up = dh or 0
	block(c, "A", Vector3.new(-3, -0.5, 0), Vector3.new(6, 1, 6))
	block(c, "B", Vector3.new(gap + 3, up - 0.5, 0), Vector3.new(6, 1, 6))
	pad(c, "Start", Vector3.new(-3, 0, 0))
	if not noGoal then
		pad(c, "Goal", Vector3.new(gap + 3, up, 0))
	end
end

local function pctOf(gap, n)
	return math.round(100 * gap / n.limit)
end
local function bandOf(gap, dh, n)
	return if dh <= 0.8 * n.rise and gap <= n.crewAt(dh) then "safe" else "hard"
end

-- 1. flat gaps at the place's numbers
for _, pct in { 60, 75, 85, 95, 105, 110 } do
	local gap = N0.limit * pct / 100
	local over = pct > 100
	local c = course(`gap_{pct}`, {
		expect = if over then "impossible" else "reachable",
		band = if over then nil else bandOf(gap, 0, N0),
		blocker = if over then "studs across" else nil,
		note = string.format("gap %.2f, %d%% of the real limit %.2f", gap, pct, N0.limit),
	})
	gapCourse(c, gap)
end
do
	local gap = N0.crew - 0.1
	local c = course("gap_crew", {
		expect = "reachable",
		band = "safe",
		note = string.format("gap %.2f, 0.1 under the Crew line %.2f", gap, N0.crew),
	})
	gapCourse(c, gap)
end

-- 2. the same gaps at other numbers (agent what-ifs): 90 % reachable, 110 % impossible
for _, v in {
	{ "walk10", { walk_speed = 10 } },
	{ "walk24", { walk_speed = 24 } },
	{ "jump5", { jump_height = 5 } },
	{ "jump10", { jump_height = 10 } },
	{ "power50", { jump_power = 50 } },
	{ "gravity98", { gravity = 98.1 } },
} do
	local n = numbers(v[2])
	for _, pct in { 90, 110 } do
		local gap = n.limit * pct / 100
		local over = pct > 100
		local c = course(`{v[1]}_{pct}`, {
			expect = if over then "impossible" else "reachable",
			band = if over then nil else bandOf(gap, 0, n),
			blocker = if over then "studs across" else nil,
			agent = v[2],
			note = string.format("gap %.2f, %d%% of the real limit %.2f (%s)", gap, pct, n.limit, HttpService:JSONEncode(v[2])),
		})
		gapCourse(c, gap)
	end
end

-- 3. step-ups (a gap of 1) by the ledge's shape (F15), each against its own limit: a slab 1 thick (climbed by
-- its edge), a wall (solid, down to 4 under the take-off floor) and a slab 2 thick (jumped at from a step
-- back); and a drop onto a narrow platform
for _, shape in { { "step", N0.thinRise, 1, "a slab 1 thick" }, { "wall", N0.realRise, 0, "a wall" }, { "thick", N0.otherRise, 2, "a slab 2 thick" } } do
	local name, highest, th, what = shape[1], shape[2], shape[3], shape[4]
	for _, pct in if name == "step" then { 70, 90, 100, 110 } else { 90, 100, 110 } do
		local dh = highest * pct / 100
		if pct == 100 then
			dh -= 0.03 -- right at the limit, not a hair over it (float32 positions; a slab's thickness is read to 0.01)
		end
		local over = pct > 100
		local c = course(`{name}_{pct}`, {
			expect = if over then "impossible" else "reachable",
			band = if over then nil else bandOf(1, dh, N0),
			blocker = if over then "studs up" else nil,
			note = string.format("%s 1 across, %.2f up: %d%% of its highest ledge %.2f", what, dh, pct, highest),
		})
		block(c, "A", Vector3.new(-3, -0.5, 0), Vector3.new(6, 1, 6))
		if th > 0 then
			block(c, "B", Vector3.new(4, dh - th / 2, 0), Vector3.new(6, th, 6))
		else
			block(c, "B", Vector3.new(4, (dh - 4) / 2, 0), Vector3.new(6, dh + 4, 6))
		end
		pad(c, "Start", Vector3.new(-3, 0, 0))
		pad(c, "Goal", Vector3.new(4, dh, 0))
	end
end
do
	-- a thin slab floating over the floor it is jumped from (the floor runs on under it), at 90 % of the thin
	-- slab's limit: the jump leaves from in front of the slab's face and climbs its edge (F15)
	local dh = N0.thinRise * 0.9
	local c = course("float_90", {
		expect = "reachable",
		band = bandOf(0, dh, N0),
		note = string.format("a slab 1 thick floating %.2f over the floor it is jumped from: 90%% of %.2f", dh, N0.thinRise),
	})
	block(c, "A", Vector3.new(3, -0.5, 0), Vector3.new(30, 1, 6))
	block(c, "B", Vector3.new(4, dh - 0.5, 0), Vector3.new(6, 1, 6))
	pad(c, "Start", Vector3.new(-3, 0, 0))
	pad(c, "Goal", Vector3.new(4, dh, 0))
end
do
	local c = course("drop_20", { expect = "reachable", note = "a drop 20 down onto a 2 x 2 platform 3 out" })
	block(c, "A", Vector3.new(-3, -0.5, 0), Vector3.new(6, 1, 6))
	block(c, "Low", Vector3.new(4, -20.5, 0), Vector3.new(2, 1, 2))
	pad(c, "Start", Vector3.new(-3, 0, 0))
	pad(c, "Goal", Vector3.new(4, -20, 0))
end

-- 4. a 1-wide beam, a zigzag of beams, a spiral tower of turned platforms
do
	local c = course("beam_1", { expect = "reachable", note = "a beam 1 wide and 30 long" })
	block(c, "Beam", Vector3.new(0, -0.5, 0.5), Vector3.new(30, 1, 1))
	pad(c, "Start", Vector3.new(-14.5, 0, 0.5))
	pad(c, "Goal", Vector3.new(14.5, 0, 0.5))
end
do
	local c = course("zigzag", { expect = "reachable", note = "4 beams 1 wide, turned +-45 deg, end to end" })
	local corner = { Vector3.zero }
	for k = 1, 4 do
		local p = corner[k]
		corner[k + 1] = Vector3.new(p.X + 7.0711, 0, if k % 2 == 1 then 7.0711 else 0)
	end
	for k = 1, 4 do
		local mid = (corner[k] + corner[k + 1]) / 2
		local yaw = if k % 2 == 1 then -45 else 45 -- local X along the beam
		block(c, `Zig{k}`, nil, Vector3.new(11, 1, 1), {
			cf = CFrame.new(c.o + mid - Vector3.new(0, 0.5, 0)) * CFrame.Angles(0, math.rad(yaw), 0),
		})
	end
	pad(c, "Start", Vector3.new(0.5, 0, 0.5))
	pad(c, "Goal", Vector3.new(corner[5].X - 0.5, 0, 0.5))
end
do
	local c = course("spiral", {
		expect = "reachable",
		note = "12 platforms 6 x 6 round an axis, each turned 30 deg and 3 higher (edge gaps about 4)",
	})
	for k = 0, 11 do
		local a = math.rad(30 * k)
		block(c, `Step{k}`, nil, Vector3.new(6, 1, 6), {
			cf = CFrame.new(c.o + Vector3.new(19.32 * math.cos(a), 3 * k - 0.5, 19.32 * math.sin(a)))
				* CFrame.Angles(0, -a, 0),
		})
	end
	local a11 = math.rad(330)
	pad(c, "Start", Vector3.new(19.32, 0, 0))
	pad(c, "Goal", Vector3.new(19.32 * math.cos(a11), 33, 19.32 * math.sin(a11)))
end

-- 5. a ceiling over a jump: the full jump is cut short under it (F12: the rise stops at the clearance, 9 less
-- the body's 4, the body bounces down and loses most of its speed), so a short gap is made and a 6 gap is
-- not; and a ceiling too low for any jump
do
	local c = course("ceiling_low_jump", {
		expect = "reachable",
		note = "a 2.5 gap under a beam whose underside is 9 above the floors: the jump is cut short at a rise of 5",
	})
	gapCourse(c, 2.5)
	-- the beam is 3 thick: its top (12 up) is no ledge the character gets onto (a 1-thick beam would be climbed, F15)
	block(c, "Beam", Vector3.new(1.25, 10.5, 0), Vector3.new(8.5, 3, 10))
end
do
	local c = course("ceiling_cut_short", {
		expect = "impossible",
		blocker = "under",
		note = "a 6 gap under the same beam: too far for a jump cut short",
	})
	gapCourse(c, 6)
	block(c, "Beam", Vector3.new(3, 10.5, 0), Vector3.new(12, 3, 10))
end
do
	local c = course("ceiling_too_low", {
		expect = "impossible",
		blocker = "Ceiling",
		note = "a 6 gap under a block 27 tall whose underside is 3 above the floors",
	})
	gapCourse(c, 6)
	block(c, "Ceiling", Vector3.new(3, 16.5, 0), Vector3.new(6, 27, 10))
end

-- 6. hazards
local KILL_SOURCE = [[
script.Parent.Touched:Connect(function(hit)
	local humanoid = hit.Parent and hit.Parent:FindFirstChildOfClass("Humanoid")
	if humanoid then
		humanoid.Health = 0
	end
end)
]]
local function bridge(c)
	block(c, "A", Vector3.new(-5, -0.5, 0), Vector3.new(10, 1, 6))
	block(c, "B", Vector3.new(45, -0.5, 0), Vector3.new(10, 1, 6))
	pad(c, "Start", Vector3.new(-5, 0, 0))
	pad(c, "Goal", Vector3.new(45, 0, 0))
end
do
	local c = course("kill_brick", {
		expect = "impossible",
		blocker = "studs across",
		note = "a kill brick 14 long across the whole bridge (14 > the real limit)",
	})
	bridge(c)
	block(c, "Bridge", Vector3.new(20, -0.5, 0), Vector3.new(40, 1, 6))
	block(c, "KillStrip", Vector3.new(20, 0.1, 0), Vector3.new(14, 0.2, 6), { Color = RED, Material = Enum.Material.Neon })
end
do
	local c = course("kill_half", { expect = "reachable", note = "the same kill brick on half the bridge's width" })
	bridge(c)
	block(c, "Bridge", Vector3.new(20, -0.5, 0), Vector3.new(40, 1, 6))
	block(c, "KillStrip", Vector3.new(20, 0.1, 1.5), Vector3.new(14, 0.2, 3), { Color = RED, Material = Enum.Material.Neon })
end
do
	local c = course("kill_flush", {
		expect = "reachable",
		note = "half the bridge's top is a panel flush with it that kills on touch (a script, no hazard name)",
	})
	bridge(c)
	block(c, "Bridge", Vector3.new(20, -0.5, -1.5), Vector3.new(40, 1, 3))
	local panel = block(c, "Panel", Vector3.new(20, -0.5, 1.5), Vector3.new(40, 1, 3), { Color = RED })
	local kill = Instance.new("Script")
	kill.Name = "Kill"
	kill.Source = KILL_SOURCE
	kill.Parent = panel
end
do
	-- not "laser": a folder named laser (the whole name) makes every part in it a hazard (spec 8.3)
	local c = course("laser_gap", {
		expect = "impossible",
		blocker = "Laser",
		note = "a 6 gap with a CanCollide-off laser 3 to 4 above the floors across it",
	})
	gapCourse(c, 6)
	block(c, "Laser", Vector3.new(3, 3.5, 0), Vector3.new(6, 1, 10), {
		CanCollide = false,
		Transparency = 0.3,
		Color = RED,
		Material = Enum.Material.Neon,
	})
end
do
	local gap = N0.limit * 1.1
	local c = course("fake_floor", {
		expect = "impossible",
		blocker = "studs across",
		note = string.format("a CanCollide-off floor across a %.2f gap (110%%)", gap),
	})
	gapCourse(c, gap)
	block(c, "FakeFloor", Vector3.new(gap / 2, -0.5, 0), Vector3.new(gap, 1, 6), { CanCollide = false })
end
do
	local c = course("ghost_wall", {
		expect = "reachable",
		note = `a wall 10 tall across a corridor, in the group {GHOST} that doesn't collide with Default`,
	})
	block(c, "Corridor", Vector3.new(0, -0.5, 0), Vector3.new(30, 1, 6))
	block(c, "GhostWall", Vector3.new(0, 5, 0), Vector3.new(1, 10, 6), { CollisionGroup = GHOST, Transparency = 0.5, Color = BLUE })
	pad(c, "Start", Vector3.new(-13, 0, 0))
	pad(c, "Goal", Vector3.new(13, 0, 0))
end

-- 7. shapes: a union with a hole, a Terrain platform, a MeshPart platform
do
	local c = course("union_hole", {
		expect = "impossible",
		blocker = "studs across",
		note = "one union: a slab 40 long with a 14-stud hole across its middle",
	})
	local slab = block(c, "SlabPart", Vector3.new(20, -0.5, 0), Vector3.new(40, 1, 6))
	local hole = block(c, "HolePart", Vector3.new(20, -0.5, 0), Vector3.new(14, 3, 8))
	local ok, union = pcall(function()
		return slab:SubtractAsync({ hole })
	end)
	slab:Destroy()
	hole:Destroy()
	if ok and union then
		union.Name = "Slab"
		union.Anchored = true
		union.UsePartColor = true
		union.Parent = c.folder
		pad(c, "Start", Vector3.new(3, 0, 0))
		pad(c, "Goal", Vector3.new(37, 0, 0))
	else
		c.rec.skip = "SubtractAsync failed: " .. tostring(union)
	end
end
do
	local gap = N0.limit * 0.75
	local c = course("terrain_platform", {
		expect = "reachable",
		course = "Workspace",
		note = string.format("a %.2f gap (75%%) from a part onto a Rock terrain block 12 x 4 x 8", gap),
	})
	-- voxel-aligned: x from the origin to +12, y from TOP - 4 to TOP, z +-4
	workspace.Terrain:FillBlock(CFrame.new(c.o + Vector3.new(6, -2, 0)), Vector3.new(12, 4, 8), Enum.Material.Rock)
	block(c, "A", Vector3.new(-gap - 4, -0.5, 0), Vector3.new(8, 1, 8))
	pad(c, "Start", Vector3.new(-gap - 4, 0, 0))
	pad(c, "Goal", Vector3.new(6, 0, 0))
end
do
	local gap = N0.limit * 0.5
	local c = course("mesh_platform", {
		expect = "reachable",
		note = string.format("a %.2f gap (50%%) from a part onto a MeshPart 12 x 2 x 8", gap),
	})
	local mesh, used, why = nil, nil, {}
	for _, id in MESHES do
		local ok, mp = pcall(function()
			return AssetService:CreateMeshPartAsync(id)
		end)
		if ok and mp then
			mesh, used = mp, id
			break
		end
		table.insert(why, `{id}: {mp}`)
	end
	if mesh then
		mesh.Name = "Mesh"
		mesh.Anchored = true
		mesh.Size = Vector3.new(12, 2, 8)
		mesh.CFrame = CFrame.new(c.o + Vector3.new(6, -1, 0))
		mesh.Parent = c.folder
		c.rec.note ..= ` ({used})`
		block(c, "A", Vector3.new(-gap - 4, -0.5, 0), Vector3.new(8, 1, 8))
		pad(c, "Start", Vector3.new(-gap - 4, 0, 0))
		pad(c, "Goal", Vector3.new(6, 0, 0))
	else
		c.rec.skip = "no mesh loaded (" .. table.concat(why, "; ") .. ")"
	end
end

-- 13. leaving the course: P1 -> P2 (75 %) -> P3 (`pct`) in an Obby folder, over a Baseplate 5 below or not
local function obby(c, pct, baseplate)
	local folder = Instance.new("Folder")
	folder.Name = "Obby"
	folder.Parent = c.folder
	local g1 = N0.limit * 0.75
	local g2 = N0.limit * pct / 100
	block(c, "P1", Vector3.new(-3, -0.5, 0), Vector3.new(6, 1, 6), nil, folder)
	block(c, "P2", Vector3.new(g1 + 3, -0.5, 0), Vector3.new(6, 1, 6), nil, folder)
	block(c, "P3", Vector3.new(g1 + 6 + g2 + 3, -0.5, 0), Vector3.new(6, 1, 6), nil, folder)
	if baseplate then
		block(c, "Baseplate", Vector3.new(30, -5.5, 0), Vector3.new(120, 1, 60))
	end
	pad(c, "Start", Vector3.new(-3, 0, 0))
	pad(c, "Goal", Vector3.new(g1 + g2 + 9, 0, 0))
	return g1, g2
end
do
	local c = course("off_baseplate", {
		expect = "off_course",
		course = `Workspace.{ROOT_NAME}.off_baseplate.Obby`,
		blocker = "Leaves the course 1 time,Baseplate",
		note = "an obby over a Baseplate 5 below, with one gap at 110%",
	})
	obby(c, 110, true)
end
do
	local c = course("off_water", {
		expect = "off_course",
		course = `Workspace.{ROOT_NAME}.off_water.Obby`,
		blocker = "Leaves the course 1 time,Terrain",
		note = "the same obby over Terrain water 4 below: the gap at 110% is swum under (M3)",
	})
	local g1, g2 = obby(c, 110, false)
	-- water under the 110 % gap (P2's far edge to P3's near edge), voxel-aligned, its top 4 below the floors
	local function snap(x, up)
		return 4 * (if up then math.ceil(x / 4) else math.floor(x / 4))
	end
	local lo = Vector3.new(snap(c.o.X + g1 + 6 - 4, false), TOP - 12, snap(c.o.Z - 8, false))
	local hi = Vector3.new(snap(c.o.X + g1 + 6 + g2 + 4, true), TOP - 4, snap(c.o.Z + 8, true))
	workspace.Terrain:FillBlock(CFrame.new((lo + hi) / 2), hi - lo, Enum.Material.Water)
end
do
	local c = course("obby_possible", {
		expect = "reachable",
		course = `Workspace.{ROOT_NAME}.obby_possible.Obby`,
		note = "the same obby over a Baseplate with every gap at 75%",
	})
	obby(c, 75, true)
end
do
	-- on the real Baseplate (top 0), away from the slots and the M0 probes; the goal is directly in Workspace
	local o = Vector3.new(-960, 0, 960)
	local c = course("goal_in_workspace", {
		expect = "reachable",
		origin = o,
		goal = `Workspace.{LOOSE_GOAL}`,
		note = "a walk of 40 on the Baseplate to a goal placed directly in Workspace (any route counts)",
	})
	pad(c, "Start", Vector3.new(0, 0, 0))
	pad(c, LOOSE_GOAL, Vector3.new(40, 0, 0), workspace)
end

-- Review Focus: a slope past the walkable limit, CanQuery, goals, the place's own WalkSpeed
local function ramp(c, pitch)
	local depth = 12 / math.tan(math.rad(pitch))
	block(c, "Floor", Vector3.new(-15, -0.5, 0), Vector3.new(30, 1, 6))
	-- a wedge rises toward its local +Z: turned so it rises toward +X, its high side at x = 0
	block(c, "Ramp", nil, Vector3.new(6, 12, depth), {
		class = "WedgePart",
		cf = CFrame.new(c.o + Vector3.new(-depth / 2, 6, 0)) * CFrame.Angles(0, math.rad(90), 0),
	})
	block(c, "Top", Vector3.new(3, 11.5, 0), Vector3.new(6, 1, 6))
	pad(c, "Start", Vector3.new(-25, 0, 0))
	pad(c, "Goal", Vector3.new(3, 12, 0))
end
do
	local c = course("steep_ramp", {
		expect = "impossible",
		blocker = "studs up",
		note = `a 70 deg wedge up to a platform 12 above (MaxSlopeAngle {StarterPlayer.CharacterMaxSlopeAngle}, walkable {WALKSLOPE})`,
	})
	ramp(c, 70)
end
do
	local c = course("ramp_60", { expect = "reachable", note = "the same with a 60 deg wedge" })
	ramp(c, 60)
end
do
	local c = course("canquery_bridge", {
		expect = "reachable",
		note = "a 16 gap with a bridge, CanCollide on and CanQuery off (F10: still solid to queries)",
	})
	gapCourse(c, 16)
	block(c, "Bridge", Vector3.new(8, -0.5, 0), Vector3.new(16, 1, 6), { CanQuery = false })
end
do
	local c = course("trigger_goal", {
		expect = "reachable",
		note = "the goal is a CanCollide-off box 6 x 8 x 6 standing on B",
	})
	gapCourse(c, 6, 0, true)
	block(c, "Goal", Vector3.new(9, 4, 0), Vector3.new(6, 8, 6), { CanCollide = false, Transparency = 0.7, Color = RED })
end
do
	local c = course("floating_goal", {
		expect = "impossible",
		blocker = "Nothing walkable touches the goal",
		note = "the goal floats 20 up over nothing",
	})
	gapCourse(c, 6, 0, true)
	block(c, "Goal", Vector3.new(30, 20, 0), Vector3.new(4, 1, 4), { CanCollide = false, Color = RED })
end
do
	local n24 = numbers({ walk_speed = 24 })
	local gap = n24.limit * 0.85
	local c = course("starterplayer_speed", {
		expect = "reachable",
		setup = 'local sp = game:GetService("StarterPlayer") local old = sp.CharacterWalkSpeed sp.CharacterWalkSpeed = 24 return old',
		teardown = 'game:GetService("StarterPlayer").CharacterWalkSpeed = $OLD',
		note = string.format(
			"StarterPlayer.CharacterWalkSpeed 24 (restored after), no agent: a %.2f gap, %d%% at 24, %d%% at %g",
			gap,
			pctOf(gap, n24),
			pctOf(gap, N0),
			N0.walk
		),
	})
	gapCourse(c, gap)
end

-- 8. climbing (M3; F5, F19): a truss 2 x 2 in front of a block's face, climbed from the floor before it. The
-- block's top is `top` over the floor and the truss ends `trussTop` over it.
local function trussCourse(name, top, trussTop, spec, props)
	local c = course(name, spec)
	block(c, "A", Vector3.new(-6, -0.5, 0), Vector3.new(12, 1, 8))
	if top then
		block(c, "B", Vector3.new(8, top / 2 - 0.5, 0), Vector3.new(12, top + 1, 8))
	end
	local p = table.clone(props or {})
	p.class = "TrussPart"
	p.cf = p.cf or CFrame.new(c.o + Vector3.new(1, trussTop / 2, 0))
	block(c, "Truss", Vector3.zero, Vector3.new(2, trussTop, 2), p)
	pad(c, "Start", Vector3.new(-8, 0, 0))
	pad(c, "Goal", if top then Vector3.new(8, top, 0) else Vector3.new(1, trussTop, 0))
	return c
end
trussCourse("truss_wall", 12, 12, { expect = "reachable", note = "a floor 12 up, a truss to its top" })
trussCourse("truss_over2", 12, 10, { expect = "reachable", note = "a floor 12 up, a truss that ends 2 under it (F19: stepped onto)" })
trussCourse("truss_over3", 13, 10, { expect = "reachable", note = "a floor 13 up, a truss that ends 3 under it: a climb to the truss's top, then a jump" })
trussCourse("truss_drop", 8, 14, { expect = "reachable", note = "a floor 8 up behind a truss 14 high: over its top, then a drop" })
trussCourse("truss_top", nil, 12, { expect = "reachable", note = "the goal on top of a truss 12 high that stands alone" })
do
	-- a roof over the whole lower floor, its underside exactly at the body's height (4.0): the body can't rise
	-- beside the truss. The climb's one long sweep starts flush under it (F21).
	local c = trussCourse("truss_slab", 12, 12, { expect = "impossible", note = "a truss beside a roof 4.0 over the floor it is climbed from: the body can't rise through the roof (F21, a long sweep from flush)" })
	block(c, "Slab", Vector3.new(-6, 4.25, 0), Vector3.new(12, 0.5, 8))
end
do
	-- a truss that leans 20 degrees toward the block: not planned, and said so
	local c = course("truss_lean", {
		expect = "unreachable",
		blocker = "highest ledge",
		unjudged = "leans",
		note = "a floor 12 up behind a truss that leans 20 degrees: leaning trusses aren't planned",
	})
	block(c, "A", Vector3.new(-6, -0.5, 0), Vector3.new(12, 1, 8))
	block(c, "B", Vector3.new(8, 5.5, 0), Vector3.new(12, 13, 8))
	block(c, "Truss", Vector3.zero, Vector3.new(2, 12, 2), {
		class = "TrussPart",
		cf = CFrame.new(c.o + Vector3.new(-1.2, 5.6, 0)) * CFrame.Angles(0, 0, math.rad(-20)),
	})
	pad(c, "Start", Vector3.new(-8, 0, 0))
	pad(c, "Goal", Vector3.new(8, 12, 0))
end

-- 9. swimming (M3; F6, F20): a pool of Terrain water 24 long (or `spec.len`), its surface 4 under the floor it
-- is entered from, and a bank `out` over the water to get out onto. The water is Terrain, outside the course's folder: the route
-- says it leaves the course there.
local function swimCourse(name, out, spec, extra)
	local len = spec.len or 24
	spec.len = nil
	local c = course(name, spec)
	local function snap(x, up)
		return 4 * (if up then math.ceil(x / 4) else math.floor(x / 4))
	end
	block(c, "A", Vector3.new(-6, -0.5, 0), Vector3.new(12, 1, 8))
	block(c, "B", Vector3.new(len + 6, (out - 4) - (out + 12) / 2, 0), Vector3.new(12, out + 12, 16))
	block(c, "Floor", Vector3.new(len / 2, -16.5, 0), Vector3.new(len + 16, 1, 24))
	local lo = Vector3.new(snap(c.o.X - 2, false), TOP - 16, snap(c.o.Z - 8, false))
	local hi = Vector3.new(snap(c.o.X + len + 2, true), TOP - 4, snap(c.o.Z + 8, true))
	workspace.Terrain:FillBlock(CFrame.new((lo + hi) / 2), hi - lo, Enum.Material.Water)
	pad(c, "Start", Vector3.new(-8, 0, 0))
	pad(c, "Goal", (extra and extra(c)) or Vector3.new(len + 6, out - 4, 0))
end
swimCourse("swim_across", 1, { expect = "off_course", blocker = "Terrain", note = "a pool 24 across, out onto a bank a stud over the water" })
swimCourse("swim_out4", 4, { expect = "off_course", blocker = "Terrain", note = "the same, out onto a bank 4 over the water" })
swimCourse("swim_out7", 7, { expect = "impossible", note = "the same with the bank 7 over the water: not got onto (the planner's limit is 4)" })
-- a pool 40 long with a wall across it, 13 from the start's bank and 25 from the far one (too far to jump
-- either way), its top 2 over the water
swimCourse("swim_wall", 1, { len = 40, expect = "off_course", blocker = "Terrain", note = "a wall across a pool 40 long, its top 2 over the water: out onto the wall and in again, two swims" }, function(c)
	block(c, "Div", Vector3.new(14, -10, 0), Vector3.new(2, 16, 24))
	return nil
end)
-- (the railings are 12 high: lower ones are jumped over from the start's bank, 4 over the water)
swimCourse("swim_deck", 9, { expect = "impossible", note = "a deck 3 over the water with railings all round, the goal on it: the water under the deck is no way onto it" }, function(c)
	block(c, "Deck", Vector3.new(12, -1.5, 0), Vector3.new(8, 1, 8))
	block(c, "RailW", Vector3.new(8.25, 5, 0), Vector3.new(0.5, 12, 8))
	block(c, "RailE", Vector3.new(15.75, 5, 0), Vector3.new(0.5, 12, 8))
	block(c, "RailN", Vector3.new(12, 5, 3.75), Vector3.new(8, 12, 0.5))
	block(c, "RailS", Vector3.new(12, 5, -3.75), Vector3.new(8, 12, 0.5))
	return Vector3.new(12, -1, 0)
end)

-- 12. doors (M5; F7a): a floor 28 long with a wall across it (the Door, wider than the floor and 12 high). A
-- button with a ProximityPrompt stands on the start's side; a Script opens the door (CanCollide off) when the
-- prompt named `opens` fires, and shuts it again when a character stands at the Start. In Edit mode the goal is
-- out of reach and the prompts are "not judged"; a followed run presses what it can reach, nearest first.
-- `buttons` = { { name, x, z, hold? } }.
local DOOR_SOURCE = [[
local folder = script.Parent
local door = folder:WaitForChild("Door")
local start = folder:WaitForChild("Start")
local opens = folder:GetAttribute("Opens")
-- a character back at the Start shuts the door again (a bench makes several runs in one Play test)
game:GetService("RunService").Heartbeat:Connect(function()
	for _, player in game:GetService("Players"):GetPlayers() do
		local root = player.Character and player.Character:FindFirstChild("HumanoidRootPart")
		if root and not door.CanCollide and (root.Position - start.Position).Magnitude < 5 then
			door.CanCollide = true
			door.Transparency = 0
		end
	end
end)
for _, d in folder:GetDescendants() do
	if d:IsA("ProximityPrompt") and d.Parent.Name == opens then
		d.Triggered:Connect(function()
			door.CanCollide = false
			door.Transparency = 0.8
		end)
	end
end
]]
local function doorCourse(name, buttons, opens, spec)
	spec.course = `Workspace.{ROOT_NAME}.{name}`
	local c = course(name, spec)
	block(c, "A", Vector3.new(0, -0.5, 0), Vector3.new(28, 1, 8))
	block(c, "Door", Vector3.new(4, 6, 0), Vector3.new(1, 12, 24), { Color = RED })
	for _, b in buttons do
		local button = block(c, b[1], Vector3.new(b[2], 1, b[3]), Vector3.new(1, 2, 1), { Color = GREEN })
		local prompt = Instance.new("ProximityPrompt")
		prompt.Name = "Prompt"
		prompt.HoldDuration = b[4] or 0.5
		prompt.RequiresLineOfSight = false
		prompt.Parent = button
	end
	c.folder:SetAttribute("Opens", opens)
	local opener = Instance.new("Script")
	opener.Name = "Opener"
	opener.Source = DOOR_SOURCE
	opener.Parent = c.folder
	pad(c, "Start", Vector3.new(-11, 0, 0))
	pad(c, "Goal", Vector3.new(11, 0, 0))
end
doorCourse("door_prompt", { { "Button", -2, 3 } }, "Button", { expect = "impossible", unjudged = "prompt", play = "reachable", note = "a door opened by a prompt on a button before it (hold 0.5 s)" })
doorCourse("door_decoy", { { "Decoy", -6, -3 }, { "Button", -1, 3 } }, "Button", { expect = "impossible", unjudged = "prompt", play = "reachable", note = "two prompts: the nearer one does nothing, the farther one opens the door" })
doorCourse("door_hold", { { "Button", -2, 3, 2 } }, "Button", { expect = "impossible", unjudged = "prompt", play = "reachable", note = "a door opened by a prompt that is held for 2 s" })
doorCourse("door_dead", { { "Decoy", -2, 3 } }, "Nothing", { expect = "impossible", unjudged = "prompt", play = "impossible", note = "a prompt that opens nothing: the door stays shut, and the run says what it pressed" })

-- 13. a wall the body stands flush against (F21): the R15 body is 2.11 wide, so on the spot at 2.5 its box
-- touches the wall's face at 3.555 exactly, and a Blockcast that starts there does not see the wall. The wall
-- is 0.8 thick so that the jump over to the spot at 5.5 takes off from the spot itself (the floor goes on under
-- the wall, and the two take-off points by the "edge" are inside it).
do
	local c = course("wall_flush", { expect = "impossible", note = "a wall across the floor, its face exactly at the side of a body standing on the last spot before it (F21)" })
	block(c, "A", Vector3.new(0, -0.5, 0), Vector3.new(28, 1, 8))
	block(c, "Wall", Vector3.new(3.955, 6, 0), Vector3.new(0.8, 12, 24), { Color = RED })
	pad(c, "Start", Vector3.new(-11, 0, 0))
	pad(c, "Goal", Vector3.new(11, 0, 0))
end

-- 14. moving platforms (M4; F23): two floors 40 apart (too far for any jump from the platform wherever it is)
-- and a platform 6 x 1 x 6 that shuttles between them, its edge 0.2 from each floor's edge at the ends. A Script
-- moves it in the Play test: a tween (anchored: it does not carry the character), or with `align` an
-- AlignPosition on the unanchored platform (it carries). `rise`: a lift beside the start's floor instead, up
-- to a floor that high. In Edit mode the platform stands at the start's end and the goal is out of reach; a
-- followed run rides it.
local PLAT_SOURCE = [[
local TweenService = game:GetService("TweenService")
local p
for _, d in script.Parent:GetChildren() do
	if d:GetAttribute("Near") then
		p = d
	end
end
local near, far = p:GetAttribute("Near"), p:GetAttribute("Far")
local speed, dwell = p:GetAttribute("Speed"), p:GetAttribute("Dwell")
local time = (far - near).Magnitude / speed
if p:GetAttribute("Once") then
	-- it slides to its far place a second after the first player is in, and stays
	local Players = game:GetService("Players")
	if #Players:GetPlayers() == 0 then
		Players.PlayerAdded:Wait()
	end
	task.wait(3)
	TweenService:Create(p, TweenInfo.new(time, Enum.EasingStyle.Linear), { Position = far }):Play()
	return
end
local align = p:FindFirstChildOfClass("AlignPosition")
if align then
	p.Anchored = false
end
local info = TweenInfo.new(time, Enum.EasingStyle.Linear)
while true do
	for _, to in { far, near } do
		if align then
			align.Position = to
			task.wait(time + dwell)
		else
			local tween = TweenService:Create(p, info, { Position = to })
			tween:Play()
			tween.Completed:Wait()
			if dwell > 0 then
				task.wait(dwell)
			end
		end
	end
end
]]
local function platCourse(name, o, spec)
	spec.course = `Workspace.{ROOT_NAME}.{name}`
	spec.timeout = 80
	local c = course(name, spec)
	local len, gap = 40, 0.2
	block(c, "A", Vector3.new(-6, -0.5, 0), Vector3.new(12, 1, 8))
	local near, far = Vector3.new(gap + 3, -0.5, 0), Vector3.new(len - gap - 3, -0.5, 0)
	local goal = Vector3.new(len + 8, 0, 0)
	if o.rise then
		block(c, "B", Vector3.new(12 + 2 * gap, o.rise - 0.5, 0), Vector3.new(12, 1, 8))
		far = Vector3.new(gap + 3, o.rise - 0.5, 0)
		goal = Vector3.new(14, o.rise, 0)
	else
		block(c, "B", Vector3.new(len + 6, -0.5, 0), Vector3.new(12, 1, 8))
	end
	local p = block(c, o.name or "P", near, Vector3.new(6, 1, 6), { Color = if o.name then RED else GREEN })
	p:SetAttribute("Near", c.o + near)
	p:SetAttribute("Far", c.o + far)
	p:SetAttribute("Speed", o.speed or 8)
	p:SetAttribute("Dwell", o.dwell or 1)
	if o.align then
		local a0 = Instance.new("Attachment")
		a0.Parent = p
		local ap = Instance.new("AlignPosition")
		ap.Mode = Enum.PositionAlignmentMode.OneAttachment
		ap.Attachment0 = a0
		ap.MaxForce = 1e9
		ap.MaxVelocity = o.speed or 8
		ap.Responsiveness = 200
		ap.Position = c.o + near
		ap.Parent = p
		local ao = Instance.new("AlignOrientation")
		ao.Mode = Enum.OrientationAlignmentMode.OneAttachment
		ao.Attachment0 = a0
		ao.RigidityEnabled = true
		ao.CFrame = CFrame.new()
		ao.Parent = p
	end
	local mover = Instance.new("Script")
	mover.Name = "Mover"
	mover.Source = PLAT_SOURCE
	mover.Parent = c.folder
	pad(c, "Start", Vector3.new(-8, 0, 0))
	pad(c, "Goal", goal)
end
platCourse("plat_tween", {}, { expect = "impossible", play = "reachable", note = "a tweened platform (it does not carry) that waits a second at each end: ridden across" })
platCourse("plat_turn", { dwell = 0 }, { expect = "impossible", play = "reachable", note = "the same, turning round at once at each end" })
platCourse("plat_align", { align = true }, { expect = "impossible", play = "reachable", note = "a platform held by an AlignPosition (it carries)" })
platCourse("plat_lift", { rise = 12 }, { expect = "impossible", play = "reachable", note = "a tweened lift beside the floor, up to a floor 12 higher" })
platCourse("plat_fast", { speed = 32 }, { expect = "impossible", play = "impossible", note = "a tweened platform at 32 studs/s, twice the walk: the body can't stay on it, and the run says so" })
platCourse("plat_lava", { name = "Lava" }, { expect = "impossible", play = "impossible", note = "the same shuttle as plat_tween, but the block is a kill part by its name: it is not ridden" })
do
	-- a bridge that slides into place once, a few seconds into the Play test, and stays: not a platform to ride.
	-- The run that sees it move plans again with the bridge where it stopped.
	local c = course("plat_bridge", { course = `Workspace.{ROOT_NAME}.plat_bridge`, timeout = 80, expect = "impossible", play = "reachable", note = "a bridge slid into the 14-stud gap once, early in the Play test: walked over where it stopped, not ridden" })
	block(c, "A", Vector3.new(-6, -0.5, 0), Vector3.new(12, 1, 8))
	block(c, "B", Vector3.new(20, -0.5, 0), Vector3.new(12, 1, 8))
	local bridge = block(c, "Bridge", Vector3.new(7, -0.5, 24), Vector3.new(14, 1, 6), { Color = GREEN })
	bridge:SetAttribute("Near", c.o + Vector3.new(7, -0.5, 24))
	bridge:SetAttribute("Far", c.o + Vector3.new(7, -0.5, 0))
	bridge:SetAttribute("Speed", 8)
	bridge:SetAttribute("Dwell", 0)
	bridge:SetAttribute("Once", true)
	local mover = Instance.new("Script")
	mover.Name = "Mover"
	mover.Source = PLAT_SOURCE
	mover.Parent = c.folder
	pad(c, "Start", Vector3.new(-8, 0, 0))
	pad(c, "Goal", Vector3.new(22, 0, 0))
end

-- 15. a run that goes on (M2b): numbers changed mid-run, a part that kills, a move that fails, a list of goals.
-- `m2b` is what each followed run must show (walk-bench.mjs, gate D); `set_at` (the bench writes the numbers
-- when the character is over that floor), `respawn` (the run's respawn spot), `goals` and `plan_agent` go to the
-- run as they are.
local function path(c, name)
	return `Workspace.{ROOT_NAME}.{c.folder.Name}.{name}`
end
-- a script in the course's folder (not in the part) kills on the touch of its part `Part`
local FOLDER_KILL = [[
local part = script.Parent:WaitForChild(script:GetAttribute("Part"))
part.Touched:Connect(function(hit)
	local humanoid = hit.Parent and hit.Parent:FindFirstChildOfClass("Humanoid")
	if humanoid then
		humanoid.Health = 0
	end
end)
]]
local function killer(c, part)
	local s = Instance.new("Script")
	s.Name = "Rules"
	s:SetAttribute("Part", part)
	s.Source = FOLDER_KILL
	s.Parent = c.folder
end
local function spawnAt(c, center)
	block(c, "Spawn", center, Vector3.new(6, 1, 6), { class = "SpawnLocation", Neutral = true, Duration = 0, Color = BLUE })
	c.rec.respawn = path(c, "Spawn")
end
-- a pit 14 under the course (out of any jump back up: a slab 1 thick is climbed 10.7 up), from x = -1 to x1,
-- and stairs (steps of 1.75) up to a walk back onto the floor that ends at x = 0
local function pitStairs(c, x1)
	block(c, "Pit", Vector3.new((x1 - 1) / 2, -14.5, 0), Vector3.new(x1 + 1, 1, 10))
	for k = 1, 8 do
		local top = -14 + 1.75 * k
		block(c, `Step{k}`, Vector3.new(2, (top - 15) / 2, 4 + 2 * k), Vector3.new(6, top + 15, 2))
	end
	block(c, "Back", Vector3.new(-4, -0.5, 12), Vector3.new(6, 1, 18))
end
-- a U of walkways 60 long round from the floor ending at x = 0 to the one starting at x = `to`
local function wayRound(c, to)
	block(c, "Round1", Vector3.new(-3, -0.5, 33), Vector3.new(6, 1, 60))
	block(c, "Round2", Vector3.new(to / 2, -0.5, 66), Vector3.new(to + 12, 1, 6))
	block(c, "Round3", Vector3.new(to + 3, -0.5, 33), Vector3.new(6, 1, 60))
end
do
	-- a gap only WalkSpeed 24 clears (85 % of its limit, over the limit at 16), the long way round at 16; the
	-- bench sets 24 on the blue floor M on the way
	local n24 = numbers({ walk_speed = 24 })
	local gap = 0.85 * n24.limit
	local c = course("speed_up", { course = `Workspace.{ROOT_NAME}.speed_up`, expect = "reachable", timeout = 60, note = string.format("gap %.2f: %d%% at WalkSpeed 24, %d%% at 16; set to 24 on M", gap, pctOf(gap, n24), pctOf(gap, N0)) })
	block(c, "A", Vector3.new(-16, -0.5, 0), Vector3.new(8, 1, 6))
	block(c, "M", Vector3.new(-6, -0.5, 0), Vector3.new(12, 1, 6), { Color = BLUE })
	block(c, "B", Vector3.new(gap + 3, -0.5, 0), Vector3.new(6, 1, 6))
	wayRound(c, gap)
	pad(c, "Start", Vector3.new(-17, 0, 0))
	pad(c, "Goal", Vector3.new(gap + 3, 0, 0))
	c.rec.set_at = { floor = path(c, "M"), agent = { walk_speed = 24 } }
	c.rec.m2b = { reached = true, replan = "numbers changed" }
end
do
	local gap = 0.85 * N0.limit
	local c = course("speed_down", { course = `Workspace.{ROOT_NAME}.speed_down`, expect = "reachable", note = string.format("gap %.2f: %d%% at 16, %d%% at WalkSpeed 10, set on M", gap, pctOf(gap, N0), pctOf(gap, numbers({ walk_speed = 10 }))) })
	block(c, "A", Vector3.new(-16, -0.5, 0), Vector3.new(8, 1, 6))
	block(c, "M", Vector3.new(-6, -0.5, 0), Vector3.new(12, 1, 6), { Color = BLUE })
	block(c, "B", Vector3.new(gap + 3, -0.5, 0), Vector3.new(6, 1, 6))
	pad(c, "Start", Vector3.new(-17, 0, 0))
	pad(c, "Goal", Vector3.new(gap + 3, 0, 0))
	c.rec.set_at = { floor = path(c, "M"), agent = { walk_speed = 10 } }
	c.rec.m2b = { reached = false, replan = "numbers changed", says = "studs across", tries = 0 }
end
for _, round in { true, false } do
	-- a bridge `Beam` that kills by a script beside it (no kill word in a name, nothing in the part), the course's
	-- own spawn before it, and (hazard_round) a way round 146 long against the bridge's 20
	local name = if round then "hazard_round" else "hazard_only"
	local c = course(name, { course = `Workspace.{ROOT_NAME}.{name}`, expect = "reachable", timeout = 60, note = "a bridge that kills by a script in the folder" .. (if round then ", and a way round" else ", no way round") })
	block(c, "A", Vector3.new(-5, -0.5, 0), Vector3.new(10, 1, 6))
	block(c, "Beam", Vector3.new(10, -0.5, 0), Vector3.new(20, 1, 6))
	block(c, "B", Vector3.new(25, -0.5, 0), Vector3.new(10, 1, 6))
	if round then
		wayRound(c, 20)
	end
	killer(c, "Beam")
	spawnAt(c, Vector3.new(-13, -0.5, 0))
	pad(c, "Start", Vector3.new(-4, 0, 0))
	pad(c, "Goal", Vector3.new(25, 0, 0))
	c.rec.m2b = if round then { reached = true, clean = false, deaths = 1, learned = "Beam" } else { reached = false, deaths = 1, learned = "Beam", says = "closes the route" }
end
do
	-- gap_110's gap, tried anyway (planned at WalkSpeed 20): each fall lands in the pit, the stairs lead back
	local gap = 1.1 * N0.limit
	local c = course("fall_stairs", { course = `Workspace.{ROOT_NAME}.fall_stairs`, expect = "impossible", blocker = "studs across", timeout = 60, note = string.format("gap %.2f (110%%) over a pit 14 deep with stairs back up", gap) })
	gapCourse(c, gap)
	pitStairs(c, gap + 6)
	c.rec.plan_agent = { walk_speed = 1.25 * N0.walk }
	c.rec.m2b = { reached = false, tries = 3, deaths = 0 }
end
do
	-- a gap of 14 with a platform in it that shuttles between the two floors (each jump to or from it 7.8),
	-- waiting 2 s at each end: a plan made while it waits jumps on and off it, and it moves away under the body
	local c = course("plat_dwell", { course = `Workspace.{ROOT_NAME}.plat_dwell`, expect = "impossible", timeout = 80, note = "a platform in a 14 gap that waits 2 s at each end, over a pit with stairs back up" })
	block(c, "A", Vector3.new(-3, -0.5, 0), Vector3.new(6, 1, 6))
	block(c, "B", Vector3.new(17, -0.5, 0), Vector3.new(6, 1, 6))
	local near, far = Vector3.new(3.2, -0.5, 0), Vector3.new(10.8, -0.5, 0)
	local p = block(c, "P", near, Vector3.new(6, 1, 6), { Color = GREEN })
	p:SetAttribute("Near", c.o + near)
	p:SetAttribute("Far", c.o + far)
	p:SetAttribute("Speed", 4)
	p:SetAttribute("Dwell", 2)
	local mover = Instance.new("Script")
	mover.Name = "Mover"
	mover.Source = PLAT_SOURCE
	mover.Parent = c.folder
	pitStairs(c, 20)
	pad(c, "Start", Vector3.new(-3, 0, 0))
	pad(c, "Goal", Vector3.new(17, 0, 0))
	c.rec.m2b = { reached = true }
end
do
	-- a hard jump (85 %) through a see-through Beam that kills (by a script beside it); the spawn is past the jump
	local gap = 0.85 * N0.limit
	local c = course("checkpoint", { course = `Workspace.{ROOT_NAME}.checkpoint`, expect = "reachable", timeout = 60, note = string.format("gap %.2f (85%%) through a Beam that kills, the spawn past it", gap) })
	gapCourse(c, gap, 0, true)
	block(c, "Beam", Vector3.new(gap / 2, 7, 0), Vector3.new(1, 14, 10), { CanCollide = false, Transparency = 0.5 })
	killer(c, "Beam")
	spawnAt(c, Vector3.new(gap + 9, -0.5, 0))
	block(c, "C", Vector3.new(gap + 15, -0.5, 0), Vector3.new(6, 1, 6))
	pad(c, "Goal", Vector3.new(gap + 15, 0, 0))
	c.rec.m2b = { reached = true, clean = false, deaths = 1, says = "never completed" }
end
do
	local c = course("goals3", { course = `Workspace.{ROOT_NAME}.goals3`, expect = "reachable", note = "three goals along one floor, in a row" })
	block(c, "Floor", Vector3.new(25, -0.5, 0), Vector3.new(60, 1, 6))
	pad(c, "Start", Vector3.new(0, 0, 0))
	pad(c, "G1", Vector3.new(15, 0, 0))
	pad(c, "G2", Vector3.new(30, 0, 0))
	pad(c, "Goal", Vector3.new(45, 0, 0))
	c.rec.goals = { path(c, "G1"), path(c, "G2"), path(c, "Goal") }
	c.rec.m2b = { reached = true, goals = 3 }
end

-- start and goal positions, for the baseline `explore pathfind`
local function find(path)
	local inst = game
	for name in string.gmatch(path, "[^%.]+") do
		inst = if inst == game then workspace else inst:FindFirstChild(name)
		if inst == nil then
			return nil
		end
	end
	return inst
end
for _, rec in courses do
	local s, g = find(rec.start), find(rec.goal)
	if s and g then
		rec.start_pos = { math.round(s.Position.X * 100) / 100, math.round(s.Position.Y * 100) / 100, math.round(s.Position.Z * 100) / 100 }
		rec.goal_pos = { math.round(g.Position.X * 100) / 100, math.round(g.Position.Y * 100) / 100, math.round(g.Position.Z * 100) / 100 }
	end
end
root:SetAttribute("Numbers", string.format(
	"walk %g, jump %s, gravity %g; R15: real limit %.2f flat, Crew line %.2f, highest ledge %.2f (a slab 1 thick %.2f, 2 thick %.2f), step %g, walkable slope %g",
	BASE.walk,
	if BASE.usePower then `power {BASE.power}` else `height {BASE.height}`,
	BASE.gravity,
	N0.limit,
	N0.crew,
	N0.realRise,
	N0.thinRise,
	N0.otherRise,
	STEP,
	WALKSLOPE
))
return HttpService:JSONEncode(courses)
