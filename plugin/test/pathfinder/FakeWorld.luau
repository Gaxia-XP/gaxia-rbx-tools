-- FakeWorld: the World interface (plugin/pathfinder/World.luau) over plain boxes, for the CLI tests.
-- It follows Roblox's rules as M0 measured them:
--   * solid = CanCollide on and the part's group collides with the character's group; CanQuery doesn't
--     matter while CanCollide is on (F10), so there is no query flag; water is never solid;
--   * castDown hits the first solid or water surface below, skipping parts it starts inside;
--   * sweep moves an axis-aligned box in steps of 0.05 and reports the first solid it overlaps
--     (not the start position: a Blockcast misses what it starts in);
--   * castDown, sweep and clear each cost `tick` seconds on the fake clock and count as one cast.
local Geometry = require("../../pathfinder/Geometry")
local v = vector.create

local FakeWorld = {}
FakeWorld.__index = FakeWorld

function FakeWorld.new()
	return setmetatable({
		parts = {},
		group = "Default",
		noCollide = {}, -- ["A|B"] = true (names sorted): groups A and B don't collide
		tick = 0,
		clock = 0,
		yields = 0,
		casts = 0,
		unjudgedList = {},
	}, FakeWorld)
end

-- The box's half-extent along the world axes (for a quick bounds check before the exact test).
local function extent(b)
	local hx, hy, hz = b.size.x * 0.5, b.size.y * 0.5, b.size.z * 0.5
	local r, u, k = b.right, b.up, b.back
	return v(
		math.abs(r.x) * hx + math.abs(u.x) * hy + math.abs(k.x) * hz,
		math.abs(r.y) * hx + math.abs(u.y) * hy + math.abs(k.y) * hz,
		math.abs(r.z) * hx + math.abs(u.z) * hy + math.abs(k.z) * hz
	)
end

-- spec = { path, center, size, yaw?, pitch?, roll?, collide? (true), hazard?, group? ("Default"), water? }
function FakeWorld:add(spec)
	local ancestry = {}
	for name in string.gmatch(spec.path, "[^%.]+") do
		table.insert(ancestry, name)
	end
	local box = Geometry.box(spec.center, spec.size, spec.yaw, spec.pitch, spec.roll)
	local e = extent(box)
	local part = {
		path = spec.path,
		name = ancestry[#ancestry],
		ancestry = ancestry,
		box = box,
		lo = box.center - e,
		hi = box.center + e,
		collide = spec.collide ~= false,
		hazard = spec.hazard == true,
		group = spec.group or "Default",
		water = spec.water == true,
	}
	table.insert(self.parts, part)
	return part
end

function FakeWorld:solid(part): boolean
	if not part.collide or part.water then
		return false
	end
	local a, b = self.group, part.group
	return not self.noCollide[if a < b then a .. "|" .. b else b .. "|" .. a]
end

local function cost(self)
	self.casts += 1
	self.clock += self.tick
end

local function ignored(ignore, part): boolean
	if ignore then
		for _, r in ignore do
			if r == part then
				return true
			end
		end
	end
	return false
end

local function boundsMeet(part, lo, hi): boolean
	local plo, phi = part.lo, part.hi
	if lo.x > phi.x + 1e-6 or hi.x < plo.x - 1e-6 then
		return false
	end
	if lo.y > phi.y + 1e-6 or hi.y < plo.y - 1e-6 then
		return false
	end
	if lo.z > phi.z + 1e-6 or hi.z < plo.z - 1e-6 then
		return false
	end
	return true
end

-- Bounds first, then the exact oriented test.
local function touches(part, box, lo, hi): boolean
	return boundsMeet(part, lo, hi) and Geometry.overlaps(box, part.box)
end

-- `parts` (default: every part) keeps the world's order, so the first overlap is the same part either way.
local function firstOverlap(self, center, size, ignore, want, parts)
	local box = Geometry.box(center, size)
	local half = size * 0.5
	local lo, hi = center - half, center + half
	for _, p in parts or self.parts do
		if want(self, p) and not ignored(ignore, p) and touches(p, box, lo, hi) then
			return p
		end
	end
	return nil
end

local function isSolid(self, p): boolean
	return self:solid(p)
end

local function isHazard(_, p): boolean
	return p.hazard
end

function FakeWorld:castDown(origin, depth)
	cost(self)
	local travel = v(0, -depth, 0)
	local best, bestT, bestN = nil, math.huge, nil
	for _, p in self.parts do
		if
			origin.x >= p.lo.x - 1e-6
			and origin.x <= p.hi.x + 1e-6
			and origin.z >= p.lo.z - 1e-6
			and origin.z <= p.hi.z + 1e-6
			and (p.water or self:solid(p))
		then
			local t, n = Geometry.ray(origin, travel, p.box)
			if t and t < bestT then
				best, bestT, bestN = p, t, n
			end
		end
	end
	if not best then
		return nil
	end
	return { position = origin + travel * bestT, normal = bestN, ref = best, water = best.water }
end

function FakeWorld:sweep(center, size, travel, ignore)
	cost(self)
	local len = vector.magnitude(travel)
	if len == 0 then
		return nil
	end
	-- every step's box lies inside the box around the whole sweep, so only the parts that box meets can hit
	local half = size * 0.5
	local lo = vector.min(center, center + travel) - half
	local hi = vector.max(center, center + travel) + half
	local near = {}
	for _, p in self.parts do
		if boundsMeet(p, lo, hi) then
			table.insert(near, p)
		end
	end
	local n = math.max(1, math.ceil(len / 0.05))
	for i = 1, n do
		local c = center + travel * (i / n)
		local p = firstOverlap(self, c, size, ignore, isSolid, near)
		if p then
			return { position = c, normal = -travel / len, ref = p, water = false }
		end
	end
	return nil
end

function FakeWorld:clear(center, size, ignore)
	cost(self)
	return firstOverlap(self, center, size, ignore, isSolid)
end

function FakeWorld:hazardAt(center, size)
	return firstOverlap(self, center, size, nil, isHazard)
end

function FakeWorld:info(ref)
	return { path = ref.path, name = ref.name, ancestry = ref.ancestry }
end

function FakeWorld:unjudged(_min, _max)
	return self.unjudgedList
end

function FakeWorld:now()
	return self.clock
end

function FakeWorld:yield()
	self.yields += 1
end

return FakeWorld
