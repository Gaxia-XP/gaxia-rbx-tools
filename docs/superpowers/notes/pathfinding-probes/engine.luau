-- Engine facts F0, F0c, F10 (pathfinding M0, Task 2).
-- Run with `script run` (Edit mode) on PF-Bench only. Everything it makes is removed before it returns.
local Workspace = game:GetService("Workspace")
local PhysicsService = game:GetService("PhysicsService")
local CoreGui = game:GetService("CoreGui")
local terrain = Workspace.Terrain
local out = {}

local function r2(x)
	return math.round(x * 100) / 100
end

-- F0: the vector library against Roblox APIs. `script run`'s sandbox has no `vector` global, so this
-- runs inside a ModuleScript, the environment the embedded core gets.
local F0_SOURCE = [==[
local Workspace = game:GetService("Workspace")
local function r2(x)
	return math.round(x * 100) / 100
end
do
	local f0 = { vector_global = typeof(vector) }
	if vector == nil then
		return f0
	end
	local v = vector.create(1, 2, 3)
	f0.typeof = typeof(v)
	local okL, lower = pcall(function()
		return v.x
	end)
	f0.lower_x = okL and lower or ("error: " .. tostring(lower))
	local okU, upper = pcall(function()
		return v.X
	end)
	f0.upper_X = okU and upper or ("error: " .. tostring(upper))
	f0.equals_Vector3 = (v == Vector3.new(1, 2, 3))
	local okR, hit = pcall(function()
		return Workspace:Raycast(vector.create(50, 50, 50), vector.create(0, -100, 0))
	end)
	f0.raycast_with_vectors = okR and (hit and hit.Instance.Name or "no hit") or ("error: " .. tostring(hit))
	local okH, hitPos = pcall(function()
		local h = Workspace:Raycast(Vector3.new(50, 50, 50), Vector3.new(0, -100, 0))
		return vector.magnitude(h.Position - vector.create(50, 0, 50))
	end)
	f0.vector_fn_on_Vector3 = okH and r2(hitPos) or ("error: " .. tostring(hitPos))
	local okM, prod = pcall(function()
		return v * v
	end)
	f0.vector_times_vector = okM and tostring(prod) or ("error: " .. tostring(prod))
	local okC = pcall(function()
		return CFrame.new(v)
	end)
	f0.cframe_from_vector = okC
	local fns = {}
	for _, name in { "create", "magnitude", "normalize", "cross", "dot", "floor", "ceil", "abs", "sign", "clamp", "max", "min", "angle", "lerp", "zero", "one" } do
		if vector[name] == nil then
			table.insert(fns, name)
		end
	end
	f0.missing_fns = fns
	return f0
end
]==]
do
	local m = Instance.new("ModuleScript")
	m.Name = "PF_F0"
	m.Source = F0_SOURCE
	m.Parent = CoreGui
	local ok, res = pcall(require, m)
	m:Destroy()
	out.F0 = ok and res or ("require error: " .. tostring(res))
	out.F0_sandbox_vector = typeof(vector)
end

-- F0c: ModuleScripts made from Source, requiring each other through script.Parent.
do
	local function loaderTest(parent)
		local folder = Instance.new("Folder")
		folder.Name = "PF_LoaderTest"
		local B = Instance.new("ModuleScript")
		B.Name = "B"
		B.Source = "return { v = 1 }"
		B.Parent = folder
		local A = Instance.new("ModuleScript")
		A.Name = "A"
		A.Source = "return { v = require(script.Parent.B).v + 1 }"
		A.Parent = folder
		local okP, errP = pcall(function()
			folder.Parent = parent
		end)
		if not okP then
			folder:Destroy()
			return "parent error: " .. tostring(errP)
		end
		local ok, res = pcall(require, A)
		folder:Destroy()
		if not ok then
			return "require error: " .. tostring(res)
		end
		return (type(res) == "table" and res.v == 2) and "ok" or ("wrong: " .. tostring(res))
	end
	out.F0c = { core_gui = loaderTest(CoreGui), nil_parent = loaderTest(nil) }
end

-- F10: costs, precision and behaviour of the spatial queries.
do
	local f10 = {}
	local rp = RaycastParams.new()
	rp.CollisionGroup = "Default"
	rp.RespectCanCollide = true
	local op = OverlapParams.new()
	op.CollisionGroup = "Default"
	op.RespectCanCollide = true
	local box = Vector3.new(2, 4.5, 2)

	-- The template part for GetPartsInPart: Parent nil first, else a Folder the params exclude.
	local tpl = Instance.new("Part")
	tpl.Anchored = true
	tpl.CanCollide = false
	tpl.Size = box
	tpl.CFrame = CFrame.new(50, 5, 50)
	local tplFolder
	local okNil, errNil = pcall(function()
		return Workspace:GetPartsInPart(tpl, op)
	end)
	if okNil then
		f10.template_parent = "nil"
	else
		f10.template_nil_error = tostring(errNil)
		tplFolder = Instance.new("Folder")
		tplFolder.Name = "PF_Template"
		tplFolder.Parent = Workspace
		tpl.Parent = tplFolder
		op.FilterType = Enum.RaycastFilterType.Exclude
		op.FilterDescendantsInstances = { tplFolder }
		f10.template_parent = "excluded Folder"
	end

	local function bench(n, fn)
		local batches = 100
		local per = n // batches
		local t = table.create(batches)
		for b = 1, batches do
			local t0 = os.clock()
			for _ = 1, per do
				fn()
			end
			t[b] = (os.clock() - t0) / per * 1e6
		end
		table.sort(t)
		local sum = 0
		for _, x in t do
			sum += x
		end
		return { median = r2(t[batches // 2]), mean = r2(sum / batches) }
	end

	local cfAir, cfFloor = CFrame.new(50, 5, 50), CFrame.new(50, 1, 50)
	local costs = {}
	costs.raycast_100_down = bench(10000, function()
		Workspace:Raycast(Vector3.new(50, 50, 50), Vector3.new(0, -100, 0), rp)
	end)
	costs.blockcast_miss = bench(10000, function()
		Workspace:Blockcast(cfAir, box, Vector3.new(0, -1, 0), rp)
	end)
	costs.blockcast_hit = bench(10000, function()
		Workspace:Blockcast(CFrame.new(50, 2.75, 50), box, Vector3.new(0, -1, 0), rp)
	end)
	costs.bounds_empty = bench(10000, function()
		Workspace:GetPartBoundsInBox(cfAir, box, op)
	end)
	costs.bounds_floor = bench(10000, function()
		Workspace:GetPartBoundsInBox(cfFloor, box, op)
	end)
	tpl.CFrame = cfAir
	costs.parts_empty = bench(10000, function()
		Workspace:GetPartsInPart(tpl, op)
	end)
	tpl.CFrame = cfFloor
	costs.parts_floor = bench(10000, function()
		Workspace:GetPartsInPart(tpl, op)
	end)
	local region = Region3.new(Vector3.new(48, 0, 48), Vector3.new(52, 8, 52))
	costs.read_voxels_4x8x4 = bench(1000, function()
		terrain:ReadVoxels(region, 4)
	end)
	f10.costs_us = costs

	-- Precision: AABB query against exact geometry around turned and round shapes.
	local shapes = Instance.new("Folder")
	shapes.Name = "PF_EngineShapes"
	shapes.Parent = Workspace
	local function shape(name, class, cf, setup)
		local p = Instance.new(class)
		p.Name = name
		p.Anchored = true
		p.Size = Vector3.new(8, 8, 8)
		p.CFrame = cf
		if setup then
			setup(p)
		end
		p.Parent = shapes
		return p
	end
	local list = {
		shape("Wedge", "WedgePart", CFrame.new(-600, 4, 0)),
		shape("Turned45", "Part", CFrame.new(-620, 4, 0) * CFrame.Angles(0, math.rad(45), 0)),
		shape("Ball", "Part", CFrame.new(-640, 4, 0), function(p)
			p.Shape = Enum.PartType.Ball
		end),
		shape("Cylinder", "Part", CFrame.new(-660, 4, 0), function(p)
			p.Shape = Enum.PartType.Cylinder
		end),
	}
	local inc = OverlapParams.new()
	inc.FilterType = Enum.RaycastFilterType.Include
	local precision = {}
	for _, p in list do
		inc.FilterDescendantsInstances = { p }
		local rng = Random.new(7)
		local boundsOnly, exactOnly, both = 0, 0, 0
		for _ = 1, 100 do
			local c = p.Position + Vector3.new(rng:NextNumber(-6, 6), rng:NextNumber(-5, 6), rng:NextNumber(-6, 6))
			local a = #Workspace:GetPartBoundsInBox(CFrame.new(c), box, inc) > 0
			tpl.CFrame = CFrame.new(c)
			local b = #Workspace:GetPartsInPart(tpl, inc) > 0
			if a and b then
				both += 1
			elseif a then
				boundsOnly += 1
			elseif b then
				exactOnly += 1
			end
		end
		precision[p.Name] = { disagree = boundsOnly + exactOnly, bounds_only = boundsOnly, exact_only = exactOnly, both = both }
	end
	f10.precision_100 = precision

	-- Behaviour.
	local beh = {}
	local cq = Instance.new("Part")
	cq.Name = "PF_CanQueryOff"
	cq.Anchored = true
	cq.Size = Vector3.new(4, 1, 4)
	cq.CFrame = CFrame.new(-700, 10, 0)
	cq.Parent = shapes
	local okQ, errQ = pcall(function()
		cq.CanQuery = false
	end)
	beh.canquery_off_with_cancollide_on = { set_ok = okQ, error = (not okQ) and tostring(errQ) or nil, reads_back = cq.CanQuery, cancollide = cq.CanCollide }
	local hq = Workspace:Raycast(Vector3.new(-700, 20, 0), Vector3.new(0, -30, 0), rp)
	beh.canquery_off_with_cancollide_on.raycast_hits = hq ~= nil and hq.Instance == cq
	local inBox = false
	for _, q in Workspace:GetPartBoundsInBox(CFrame.new(-700, 10, 0), Vector3.new(2, 2, 2), op) do
		inBox = inBox or q == cq
	end
	beh.canquery_off_with_cancollide_on.bounds_finds = inBox

	local okG, errG = pcall(function()
		PhysicsService:RegisterCollisionGroup("PF_Ghost")
		PhysicsService:CollisionGroupSetCollidable("PF_Ghost", "Default", false)
	end)
	if okG then
		local g = Instance.new("Part")
		g.Name = "PF_Ghost"
		g.Anchored = true
		g.Size = Vector3.new(4, 1, 4)
		g.CFrame = CFrame.new(-720, 10, 0)
		g.CollisionGroup = "PF_Ghost"
		g.Parent = shapes
		local hg = Workspace:Raycast(Vector3.new(-720, 20, 0), Vector3.new(0, -30, 0), rp)
		local inG = false
		for _, q in Workspace:GetPartBoundsInBox(CFrame.new(-720, 10, 0), Vector3.new(2, 2, 2), op) do
			inG = inG or q == g
		end
		beh.ghost_group = { raycast_hits = hg ~= nil and hg.Instance == g, bounds_finds = inG }
		g:Destroy()
		pcall(function()
			PhysicsService:UnregisterCollisionGroup("PF_Ghost")
		end)
		beh.ghost_group.unregistered = not PhysicsService:IsCollisionGroupRegistered("PF_Ghost")
	else
		beh.ghost_group = { error = tostring(errG) }
	end

	local tcf = CFrame.new(-740, 4, 0)
	terrain:FillBlock(tcf, Vector3.new(8, 8, 8), Enum.Material.Grass)
	-- Queries see a Terrain write only after the engine steps (the first run without this wait hit
	-- the Baseplate under the new block); ReadVoxels sees it at once.
	task.wait(0.2)
	local function hasTerrain(parts)
		for _, q in parts do
			if q == terrain then
				return true
			end
		end
		return false
	end
	tpl.CFrame = tcf
	local ht = Workspace:Raycast(Vector3.new(-740, 20, 0), Vector3.new(0, -30, 0), rp)
	local bt = Workspace:Blockcast(CFrame.new(-740, 12, 0), box, Vector3.new(0, -10, 0), rp)
	beh.terrain = {
		bounds_returns_terrain = hasTerrain(Workspace:GetPartBoundsInBox(tcf, box, op)),
		parts_returns_terrain = hasTerrain(Workspace:GetPartsInPart(tpl, op)),
		raycast_hits = ht and ht.Instance.Name or "no hit",
		raycast_y = ht and r2(ht.Position.Y) or nil,
		blockcast_hits = bt and bt.Instance.Name or "no hit",
	}
	terrain:FillBlock(tcf, Vector3.new(8, 8, 8), Enum.Material.Air)

	local hw = Workspace:Raycast(Vector3.new(500, 50, 0), Vector3.new(0, -100, 0), rp)
	beh.water = { hit = hw and hw.Instance.Name or "no hit", y = hw and r2(hw.Position.Y) or nil, material = hw and tostring(hw.Material) or nil }
	local rpw = RaycastParams.new()
	rpw.CollisionGroup = "Default"
	rpw.RespectCanCollide = true
	rpw.IgnoreWater = true
	local hw2 = Workspace:Raycast(Vector3.new(500, 50, 0), Vector3.new(0, -100, 0), rpw)
	beh.water_ignored = { hit = hw2 and hw2.Instance.Name or "no hit", y = hw2 and r2(hw2.Position.Y) or nil }
	f10.behaviour = beh

	shapes:Destroy()
	tpl:Destroy()
	if tplFolder then
		tplFolder:Destroy()
	end
	out.F10 = f10
end

out.leftovers = {
	shapes = Workspace:FindFirstChild("PF_EngineShapes") ~= nil,
	template = Workspace:FindFirstChild("PF_Template") ~= nil,
	loader = CoreGui:FindFirstChild("PF_LoaderTest") ~= nil,
	ghost_group = PhysicsService:IsCollisionGroupRegistered("PF_Ghost"),
}
return out
