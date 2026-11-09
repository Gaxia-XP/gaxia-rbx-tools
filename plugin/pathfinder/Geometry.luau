--!strict
-- Oriented boxes: overlap by separating axes, containment, slab rays. Plain Luau over the `vector` library
-- (in Roblox a vector is a Vector3, F0). Axes follow Roblox: right = +X column, up = +Y, back = +Z (look = -back).
local Geometry = {}

export type Box = { center: vector, size: vector, right: vector, up: vector, back: vector }

local EPS = 1e-6 -- touching within this counts as overlapping or inside

-- R = Ry(yaw) * Rx(pitch) * Rz(roll), Roblox's orientation order, applied to p (so Rz first). Radians.
local function rotate(p: vector, yaw: number, pitch: number, roll: number): vector
	local cz, sz = math.cos(roll), math.sin(roll)
	local x, y, z = cz * p.x - sz * p.y, sz * p.x + cz * p.y, p.z
	local cx, sx = math.cos(pitch), math.sin(pitch)
	y, z = cx * y - sx * z, sx * y + cx * z
	local cy, sy = math.cos(yaw), math.sin(yaw)
	x, z = cy * x + sy * z, -sy * x + cy * z
	return vector.create(x, y, z)
end

-- A box turned by yaw, pitch and roll in degrees (Roblox's Orientation).
function Geometry.box(center: vector, size: vector, yaw: number?, pitch: number?, roll: number?): Box
	local y, p, r = math.rad(yaw or 0), math.rad(pitch or 0), math.rad(roll or 0)
	return {
		center = center,
		size = size,
		right = rotate(vector.create(1, 0, 0), y, p, r),
		up = rotate(vector.create(0, 1, 0), y, p, r),
		back = rotate(vector.create(0, 0, 1), y, p, r),
	}
end

-- A box from its unit axes (a CFrame's RightVector, UpVector and -LookVector).
function Geometry.fromAxes(center: vector, size: vector, right: vector, up: vector, back: vector): Box
	return { center = center, size = size, right = right, up = up, back = back }
end

-- The box's half-width along L.
local function radius(b: Box, L: vector): number
	return math.abs(vector.dot(L, b.right)) * b.size.x * 0.5
		+ math.abs(vector.dot(L, b.up)) * b.size.y * 0.5
		+ math.abs(vector.dot(L, b.back)) * b.size.z * 0.5
end

-- Do a and b (centres d apart) separate along L? A near-zero L (parallel edges) separates nothing.
local function separated(L: vector, d: vector, a: Box, b: Box): boolean
	local len2 = vector.dot(L, L)
	if len2 < 1e-12 then
		return false
	end
	return math.abs(vector.dot(L, d)) > radius(a, L) + radius(b, L) + EPS * math.sqrt(len2)
end

-- Separating-axis test over the 15 axes; boxes touching within EPS overlap.
function Geometry.overlaps(a: Box, b: Box): boolean
	local d = b.center - a.center
	local ar, au, ab, br, bu, bb = a.right, a.up, a.back, b.right, b.up, b.back
	if
		separated(ar, d, a, b)
		or separated(au, d, a, b)
		or separated(ab, d, a, b)
		or separated(br, d, a, b)
		or separated(bu, d, a, b)
		or separated(bb, d, a, b)
	then
		return false
	end
	return not (
		separated(vector.cross(ar, br), d, a, b)
		or separated(vector.cross(ar, bu), d, a, b)
		or separated(vector.cross(ar, bb), d, a, b)
		or separated(vector.cross(au, br), d, a, b)
		or separated(vector.cross(au, bu), d, a, b)
		or separated(vector.cross(au, bb), d, a, b)
		or separated(vector.cross(ab, br), d, a, b)
		or separated(vector.cross(ab, bu), d, a, b)
		or separated(vector.cross(ab, bb), d, a, b)
	)
end

-- Is p inside b or on its surface (within EPS)?
function Geometry.contains(b: Box, p: vector): boolean
	local d = p - b.center
	return math.abs(vector.dot(d, b.right)) <= b.size.x * 0.5 + EPS
		and math.abs(vector.dot(d, b.up)) <= b.size.y * 0.5 + EPS
		and math.abs(vector.dot(d, b.back)) <= b.size.z * 0.5 + EPS
end

-- One slab of the ray test: narrows [tNear, tFar] and remembers the face entered last.
local function slab(
	d: vector,
	travel: vector,
	axis: vector,
	half: number,
	tNear: number,
	tFar: number,
	normal: vector?
): (number, number, vector?)
	local o = vector.dot(d, axis)
	local dir = vector.dot(travel, axis)
	if math.abs(dir) < 1e-12 then
		if math.abs(o) > half then
			return 1, 0, nil -- parallel and outside: empty
		end
		return tNear, tFar, normal
	end
	local t1, t2 = (-half - o) / dir, (half - o) / dir
	if t1 > t2 then
		t1, t2 = t2, t1
	end
	if t1 > tNear then
		tNear = t1
		normal = if dir > 0 then -axis else axis
	end
	if t2 < tFar then
		tFar = t2
	end
	return tNear, tFar, normal
end

-- Where a ray from origin along travel enters b: the fraction t in [0, 1] and the entry face's normal.
-- nil when the origin is inside b (as Roblox's casts skip a part they start in) or when it misses.
function Geometry.ray(origin: vector, travel: vector, b: Box): (number?, vector?)
	if Geometry.contains(b, origin) then
		return nil, nil
	end
	local d = origin - b.center
	local tNear, tFar, normal = -math.huge, math.huge, nil :: vector?
	tNear, tFar, normal = slab(d, travel, b.right, b.size.x * 0.5, tNear, tFar, normal)
	tNear, tFar, normal = slab(d, travel, b.up, b.size.y * 0.5, tNear, tFar, normal)
	tNear, tFar, normal = slab(d, travel, b.back, b.size.z * 0.5, tNear, tFar, normal)
	if normal == nil or tNear > tFar or tNear < 0 or tNear > 1 then
		return nil, nil
	end
	return tNear, normal
end

function Geometry.flat(v: vector): vector
	return vector.create(v.x, 0, v.z)
end

-- How far a surface with this (upward) normal rises above a point on it at the highest corner of the
-- axis-aligned square of half-width `half` around the point: where a body box over a slope meets the slope.
function Geometry.slopeRise(normal: vector, half: number): number
	return half * (math.abs(normal.x) + math.abs(normal.z)) / math.max(normal.y, 0.05)
end

return Geometry
