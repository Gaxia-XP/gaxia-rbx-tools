--!strict
-- The World interface over the open place in Studio: Raycast, Blockcast and GetPartsInPart with the character's
-- collision group, ReadVoxels for Terrain clearance (overlap calls never return Terrain, F10), and one pass over
-- Workspace at `new` for the hazards (Hazards.isHazard) and the things M1 can't judge (trusses, prompts, clicks,
-- moving parts, and by their scripts pads, parts that come and go, moved parts: Hazards.unjudgedKind). A
-- `vector` is a Vector3 at run time (F0), so values go to the engine as they are; the `:: any` casts are for
-- the type checker only, which keeps the two types apart.
local World = require("./World")
local Geometry = require("./Geometry")
local Hazards = require("./Hazards")

type World = World.World
type Ref = World.Ref
type Hit = World.Hit
type Info = World.Info
type Box = Geometry.Box

local CollectionService = game:GetService("CollectionService")

local RobloxWorld = {}

-- hazards: more hazard parts than the scan finds (a Play client can't read the scripts that reveal some);
-- ignore: instances no cast sees (the player's own character); yieldAfter: seconds of work between yields.
export type Options = { group: string, hazards: { BasePart }?, ignore: { Instance }?, yieldAfter: number? }

local CELL = 16 -- the hazard hash's cell, studs
local YIELD_AFTER = 0.03 -- seconds of work between task.wait()s
local MOVING = 0.01 -- an anchored part moves what stands on it above this speed (studs/s, rad/s)
local VOXEL = 4 -- the ReadVoxels resolution
local SOLID = 0.5 -- a voxel at least this full blocks the body
local MAX_UNJUDGED = 20 -- items listed by name; the rest are counted
local BACK = 0.01 -- a long sweep is cast again from this far behind its start (F21)
type Hazard = { part: BasePart, box: Box, lo: vector, hi: vector }
type Item = { text: string, pos: vector }

-- Names from game down: { "Workspace", "Obby", "A" }.
function RobloxWorld.ancestry(inst: Instance): { string }
	local names = {}
	local node: Instance? = inst
	while node and node ~= game do
		table.insert(names, 1, node.Name)
		node = node.Parent
	end
	return names
end

local function nameOf(inst: Instance): string
	return (string.gsub(table.concat(RobloxWorld.ancestry(inst), "."), "^Workspace%.", ""))
end

local function boxOf(cf: CFrame, size: Vector3): Box
	return Geometry.fromAxes(cf.Position :: any, size :: any, cf.RightVector :: any, cf.UpVector :: any, (-cf.LookVector) :: any)
end

-- Half the box's axis-aligned extent.
local function extent(b: Box): vector
	local hx, hy, hz = b.size.x * 0.5, b.size.y * 0.5, b.size.z * 0.5
	local r, u, k = b.right, b.up, b.back
	return vector.create(
		math.abs(r.x) * hx + math.abs(u.x) * hy + math.abs(k.x) * hz,
		math.abs(r.y) * hx + math.abs(u.y) * hy + math.abs(k.y) * hz,
		math.abs(r.z) * hx + math.abs(u.z) * hy + math.abs(k.z) * hz
	)
end

-- What Hazards.isHazard judges a part by: its name, the Folders above it, the GaxiaHazard attribute, its tags,
-- and the source of its child scripts.
local function factsOf(part: BasePart): Hazards.Facts
	local folders = {}
	local node = part.Parent
	while node and node ~= workspace do
		if node:IsA("Folder") then
			table.insert(folders, node.Name)
		end
		node = node.Parent
	end
	local scripts = {}
	for _, child in part:GetChildren() do
		if child:IsA("LuaSourceContainer") then
			local ok, source = pcall(function()
				return (child :: any).Source
			end)
			if ok and type(source) == "string" then
				table.insert(scripts, source)
			end
		end
	end
	local attribute = part:GetAttribute("GaxiaHazard")
	return {
		name = part.Name,
		folders = folders,
		attribute = attribute ~= nil and attribute ~= false,
		tags = CollectionService:GetTags(part),
		scripts = scripts,
	}
end

-- Is this part a hazard by what the place says of it (as the world's own scan judges)?
function RobloxWorld.isHazard(part: BasePart): boolean
	return Hazards.isHazard(factsOf(part))
end

-- Where a prompt or a click detector sits: its parent part, attachment or model.
local function placeOf(inst: Instance): vector?
	local parent = inst.Parent
	if parent and parent:IsA("BasePart") then
		return parent.Position :: any
	elseif parent and parent:IsA("Attachment") then
		return parent.WorldPosition :: any
	elseif parent and parent:IsA("Model") then
		return parent:GetPivot().Position :: any
	end
	return nil
end

local function key(cx: number, cz: number): number
	return (cx + 2 ^ 20) * 2 ^ 21 + (cz + 2 ^ 20)
end

function RobloxWorld.new(opts: Options): World
	local lastYield = os.clock()
	local yieldAfter = opts.yieldAfter or YIELD_AFTER
	local unseen: { Instance } = opts.ignore or {}
	local function pause()
		if os.clock() - lastYield > yieldAfter then
			task.wait()
			lastYield = os.clock()
		end
	end

	-- hazards in a flat 16-stud hash; unjudged items with where they are
	local cells: { [number]: { Hazard } } = {}
	local items: { Item } = {}
	local function addHazard(part: BasePart)
		local box = boxOf(part.ExtentsCFrame, part.ExtentsSize)
		local e = extent(box)
		local h: Hazard = { part = part, box = box, lo = box.center - e, hi = box.center + e }
		for cx = math.floor(h.lo.x / CELL), math.floor(h.hi.x / CELL) do
			for cz = math.floor(h.lo.z / CELL), math.floor(h.hi.z / CELL) do
				local k = key(cx, cz)
				local list = cells[k]
				if not list then
					list = {}
					cells[k] = list
				end
				table.insert(list, h)
			end
		end
	end
	local climbables: { World.Climbable } = {}
	local function addItem(inst: Instance, pos: vector?, what: string)
		if pos then
			table.insert(items, { text = string.format("%s (%s isn't planned yet)", nameOf(inst), what), pos = pos })
		end
	end
	for i, d in workspace:GetDescendants() do
		if d:IsA("BasePart") then
			if Hazards.isHazard(factsOf(d)) then
				addHazard(d)
			end
			if d:IsA("TrussPart") then
				-- an upright truss turned by right angles is climbed (Climb); any other is only listed
				local up, look = d.CFrame.UpVector, d.CFrame.LookVector
				local alongZ = math.abs(look.Z) > 0.999
				if not d.CanCollide then
					addItem(d, d.Position :: any, "climbing a truss with collisions off")
				elseif math.abs(up.Y) > 0.999 and (alongZ or math.abs(look.X) > 0.999) then
					local half = (if alongZ then d.Size else Vector3.new(d.Size.Z, d.Size.Y, d.Size.X)) / 2
					table.insert(climbables, { ref = d, min = (d.Position - half) :: any, max = (d.Position + half) :: any })
				else
					addItem(d, d.Position :: any, "climbing a truss that leans")
				end
			elseif
				d.Anchored
				and (d.AssemblyLinearVelocity.Magnitude > MOVING or d.AssemblyAngularVelocity.Magnitude > MOVING)
			then
				addItem(d, d.Position :: any, "riding moving parts")
			end
		elseif d:IsA("ProximityPrompt") then
			addItem(d, placeOf(d), "pressing prompts")
		elseif d:IsA("ClickDetector") then
			addItem(d, placeOf(d), "clicking")
		elseif d:IsA("HingeConstraint") or d:IsA("PrismaticConstraint") then
			local c = d :: any
			if c.ActuatorType == Enum.ActuatorType.Motor or c.ActuatorType == Enum.ActuatorType.Servo then
				local at: Attachment? = c.Attachment1 or c.Attachment0
				addItem(d, if at then at.WorldPosition :: any else nil, "riding moving parts")
			end
		elseif d:IsA("LuaSourceContainer") then
			-- a script under a part or model: listed under its parent's name, at the parent
			local parent = d.Parent
			local ok, source = pcall(function()
				return (d :: any).Source
			end)
			if parent and ok and type(source) == "string" then
				local what = Hazards.unjudgedKind(source, not parent:IsA("BasePart") or (parent :: BasePart).CanCollide)
				if what then
					addItem(parent, placeOf(d), what)
				end
			end
		end
		if i % 256 == 0 then
			pause()
		end
	end
	local given = opts.hazards
	if given then
		for _, part in given do
			addHazard(part)
		end
	end

	local down = RaycastParams.new()
	down.CollisionGroup = opts.group
	down.RespectCanCollide = true
	down.IgnoreWater = false
	down.FilterDescendantsInstances = unseen
	local swept = RaycastParams.new()
	swept.CollisionGroup = opts.group
	swept.RespectCanCollide = true
	swept.IgnoreWater = true
	local overlap = OverlapParams.new()
	overlap.CollisionGroup = opts.group
	overlap.RespectCanCollide = true
	overlap.MaxParts = 1
	local template = Instance.new("Part")
	template.Anchored = true
	template.CanCollide = false
	template.CanTouch = false
	template.CanQuery = false
	local terrain = workspace.Terrain
	local hasTerrain = terrain:CountCells() > 0
	local infos: { [Instance]: Info } = {}
	local seen: { [Hazard]: number } = {}
	local stamp = 0

	-- a call's own ignore list with the world's `unseen` added
	local function without(ignore: { Ref }?): { Instance }
		if not ignore or #ignore == 0 then
			return unseen
		end
		local list = table.clone(unseen)
		table.move(ignore :: any, 1, #ignore, #list + 1, list)
		return list
	end

	local function castDown(_: World, origin: vector, depth: number): Hit?
		local r = workspace:Raycast(origin :: any, vector.create(0, -depth, 0) :: any, down)
		if not r then
			return nil
		end
		return { position = r.Position :: any, normal = r.Normal :: any, ref = r.Instance, water = r.Material == Enum.Material.Water }
	end

	-- A Blockcast misses what it starts inside (F10); Arc sweeps only from boxes it found clear. It also misses
	-- a face its box starts within 0.0001 of, where GetPartsInPart still calls the box clear (F21): a body flush
	-- against a wall would go into it unseen, and every later step would start inside. A step of a flight can
	-- also end that near a face without touching it, and the next one then misses it the same way. So a cast
	-- that met nothing is checked where it ends: a part its box is in there was passed into unseen. A cast longer
	-- than half the box is thick could pass a thin part whole that way (a climb's column through a slab), so it
	-- is cast again from BACK behind its start: begun that far from a face, a cast sees it (F21: 0.005 on).
	local function sweep(_: World, center: vector, size: vector, travel: vector, ignore: { Ref }?): Hit?
		local length = vector.magnitude(travel)
		if length < 1e-6 then
			return nil
		end
		local list = without(ignore)
		swept.FilterDescendantsInstances = list
		local r = workspace:Blockcast(CFrame.new(center :: any), size :: any, travel :: any, swept)
		if not r and length > 0.5 * math.min(size.x, size.y, size.z) then
			local back = travel * (BACK / length)
			r = workspace:Blockcast(CFrame.new((center - back) :: any), size :: any, (travel + back) :: any, swept)
		end
		if r then
			return { position = r.Position :: any, normal = r.Normal :: any, ref = r.Instance, water = false }
		end
		template.Size = size :: any
		template.CFrame = CFrame.new((center + travel) :: any)
		overlap.FilterDescendantsInstances = list
		local inside = workspace:GetPartsInPart(template, overlap)[1]
		if inside then
			return { position = center + travel, normal = travel / -length, ref = inside, water = false }
		end
		return nil
	end

	-- GetPartsInPart is exact on turned boxes, wedges and balls (F10); Terrain needs ReadVoxels: a voxel the box
	-- touches that is at least half full of a solid material blocks it.
	local function clear(_: World, center: vector, size: vector, ignore: { Ref }?): Ref?
		template.Size = size :: any
		template.CFrame = CFrame.new(center :: any)
		overlap.FilterDescendantsInstances = without(ignore)
		local parts = workspace:GetPartsInPart(template, overlap)
		if parts[1] then
			return parts[1]
		end
		if not hasTerrain or (ignore and table.find(ignore, terrain)) then
			return nil
		end
		local half = size * 0.5
		local region = Region3.new((center - half) :: any, (center + half) :: any):ExpandToGrid(VOXEL)
		local materials: any, occupancy: any = terrain:ReadVoxels(region, VOXEL)
		local n = materials.Size
		local air, water = Enum.Material.Air, Enum.Material.Water
		for x = 1, n.X do
			for y = 1, n.Y do
				for z = 1, n.Z do
					local mat = materials[x][y][z]
					if mat ~= air and mat ~= water and occupancy[x][y][z] >= SOLID then
						return terrain
					end
				end
			end
		end
		return nil
	end

	local function hazardAt(_: World, center: vector, size: vector): Ref?
		local half = size * 0.5
		local lo, hi = center - half, center + half
		local box: Box? = nil
		stamp += 1
		for cx = math.floor(lo.x / CELL), math.floor(hi.x / CELL) do
			for cz = math.floor(lo.z / CELL), math.floor(hi.z / CELL) do
				local list = cells[key(cx, cz)]
				if list then
					for _, h in list do
						if seen[h] ~= stamp then
							seen[h] = stamp
							if
								lo.x <= h.hi.x + 1e-6
								and hi.x >= h.lo.x - 1e-6
								and lo.y <= h.hi.y + 1e-6
								and hi.y >= h.lo.y - 1e-6
								and lo.z <= h.hi.z + 1e-6
								and hi.z >= h.lo.z - 1e-6
							then
								local b = box or Geometry.box(center, size)
								box = b
								if Geometry.overlaps(b, h.box) then
									return h.part
								end
							end
						end
					end
				end
			end
		end
		return nil
	end

	local function info(_: World, ref: Ref): Info
		local known = infos[ref]
		if known then
			return known
		end
		local ancestry = RobloxWorld.ancestry(ref)
		local i: Info = { path = table.concat(ancestry, "."), name = ref.Name, ancestry = ancestry }
		infos[ref] = i
		return i
	end

	-- Parts whose bounds meet the box (GetPartBoundsInBox: never Terrain); the cast along the line checks that
	-- the top is really there (a mesh's or union's bounds aren't its shape).
	local thin = OverlapParams.new()
	thin.CollisionGroup = opts.group
	thin.RespectCanCollide = true
	local function thinFloors(_: World, min: vector, max: vector, width: number): { World.Thin }
		local out = {}
		local parts = workspace:GetPartBoundsInBox(CFrame.new(((min + max) * 0.5) :: any), (max - min) :: any, thin)
		for _, p in parts do
			local cf, s = p.ExtentsCFrame, p.ExtentsSize
			local up = cf.UpVector
			if math.abs(up.Y) >= 0.9 and math.min(s.X, s.Z) < width then
				local axis, long = cf.RightVector, s.X
				if s.Z > s.X then
					axis, long = cf.LookVector, s.Z
				end
				local top = cf.Position + up * (s.Y / 2 * math.sign(up.Y))
				local half = math.max(0, long / 2 - 0.05)
				table.insert(out, { ref = p, from = (top - axis * half) :: any, to = (top + axis * half) :: any })
			end
		end
		return out
	end

	local function isBox(_: World, ref: Ref): boolean
		return typeof(ref) == "Instance" and ref:IsA("Part") and (ref :: Part).Shape == Enum.PartType.Block
	end

	local function unjudged(_: World, min: vector, max: vector): { string }
		local out = {}
		local more = 0
		for _, it in items do
			local p = it.pos
			if p.x >= min.x and p.x <= max.x and p.y >= min.y and p.y <= max.y and p.z >= min.z and p.z <= max.z then
				if #out < MAX_UNJUDGED then
					table.insert(out, it.text)
				else
					more += 1
				end
			end
		end
		if more > 0 then
			table.insert(out, string.format("%d more", more))
		end
		return out
	end

	local world: World = {
		castDown = castDown,
		sweep = sweep,
		clear = clear,
		hazardAt = hazardAt,
		thinFloors = thinFloors,
		info = info,
		isBox = isBox,
		unjudged = unjudged,
		climbs = function(_: World): { World.Climbable }
			return climbables
		end,
		now = function(_: World): number
			return os.clock()
		end,
		yield = function(_: World)
			pause()
		end,
	}
	return world
end

return RobloxWorld
