--!strict
-- Walkable spots: where the character can stand, found by casting straight down each grid column.
-- The grid is absolute (column (col, row) covers [col * cell, (col + 1) * cell) in x and z), so scans of
-- different areas share columns: a column is cast once, and a later scan that reaches higher or lower casts
-- only the missing slices (its span grows). Water ends a column for good.
local World = require("./World")
local Mover = require("./Mover")
local Geometry = require("./Geometry")

type World = World.World
type Ref = World.Ref
type Mover = Mover.Mover

local Surfaces = {}

export type Area = { min: vector, max: vector, cell: number }
export type Spot = {
	id: number,
	pos: vector,
	normal: vector,
	ref: Ref,
	col: number,
	row: number,
	course: boolean,
	water: boolean?, -- a spot on water: swum, not stood on (the surface point)
}
export type Scan = {
	area: Area, -- the bounding box of everything scanned
	spots: { Spot },
	columns: { [number]: { number } }, -- Surfaces.key(col, row) -> spot ids, top first
	spans: { [number]: { number } }, -- key -> { lo, hi }: the y already cast; lo = -inf once water ended it
	added: { number }, -- the spot ids the last scan call added
	water: { vector },
	hazardPairs: { { floor: Ref, hazard: Ref } },
	pairSeen: { [Ref]: { [Ref]: boolean } },
	skipped: number, -- floors a scan's `keep` turned down (they hold no spots)
}

local OFFSET = 2 ^ 20
local SCALE = 2 ^ 21
local MAX_SURFACES = 8 -- per slice of a column
local YIELD_EVERY = 64 -- columns cast between yields

function Surfaces.key(col: number, row: number): number
	return (col + OFFSET) * SCALE + (row + OFFSET)
end

-- The columns whose cells meet [lo, hi) along one axis.
local function cells(lo: number, hi: number, cell: number): (number, number)
	local first = math.floor(lo / cell)
	return first, math.max(first, math.ceil(hi / cell) - 1)
end

-- `keep`, when given, picks the floors that become spots (the others are cast through and counted in
-- `skipped`): the course-first pass keeps only the course's floors outside the start's chunks.
function Surfaces.scan(
	world: World,
	m: Mover,
	area: Area,
	isCourse: (Ref) -> boolean,
	prev: Scan?,
	keep: ((Ref) -> boolean)?
): Scan
	local scan: Scan
	if prev then
		scan = prev
		scan.area = {
			min = vector.min(prev.area.min, area.min),
			max = vector.max(prev.area.max, area.max),
			cell = prev.area.cell,
		}
	else
		scan = {
			area = { min = area.min, max = area.max, cell = area.cell },
			spots = {},
			columns = {},
			spans = {},
			added = {},
			water = {},
			hazardPairs = {},
			pairSeen = {},
			skipped = 0,
		}
	end
	scan.added = {}
	local added = scan.added
	local cell = scan.area.cell
	local walkable = math.cos(math.rad(m.maxSlope)) - 1e-6
	-- the body's box starts just above a step: a riser no higher than a step beside the spot is under the body
	-- (the character steps up it), not in its way. On a slope it starts above the slope's highest point under
	-- it, whichever way the slope faces
	local clearBottom = math.max(m.bodyBottom, m.stepHeight) + 0.05
	local clearHeight = m.bodyHeight - clearBottom
	local clearSize = vector.create(m.bodyWidth, clearHeight, m.bodyWidth)
	local function clearAbove(x: number, py: number, z: number, normal: vector): Ref?
		local bottom = clearBottom
		if normal.y < 0.999 then
			bottom = math.min(math.max(bottom, Geometry.slopeRise(normal, m.bodyWidth / 2) + 0.05), m.bodyHeight - 0.5)
		end
		if bottom == clearBottom then
			return world:clear(vector.create(x, py + clearBottom + clearHeight / 2, z), clearSize)
		end
		return world:clear(
			vector.create(x, py + (bottom + m.bodyHeight) / 2, z),
			vector.create(m.bodyWidth, m.bodyHeight - bottom, m.bodyWidth)
		)
	end
	local hazardHeight = m.bodyHeight + 0.05
	local hazardSize = vector.create(m.bodyWidth, hazardHeight, m.bodyWidth)

	-- A walkable floor hit at (x, z): a new spot, unless a kill part touches the body there (or lies on, or
	-- flush with, the floor: it takes the spot) or the body isn't clear above it.
	local function spotAt(hit: World.Hit, x: number, z: number, col: number, row: number): number?
		local py = hit.position.y
		local hazard = world:hazardAt(vector.create(x, py - 0.05 + hazardHeight / 2, z), hazardSize)
		if hazard then
			if hazard ~= hit.ref then
				local seen = scan.pairSeen[hit.ref]
				if not seen then
					seen = {}
					scan.pairSeen[hit.ref] = seen
				end
				if not seen[hazard] then
					seen[hazard] = true
					table.insert(scan.hazardPairs, { floor = hit.ref, hazard = hazard })
				end
			end
			return nil
		end
		if clearAbove(x, py, z, hit.normal) ~= nil then
			return nil
		end
		local id = #scan.spots + 1
		scan.spots[id] = {
			id = id,
			pos = hit.position,
			normal = hit.normal,
			ref = hit.ref,
			col = col,
			row = row,
			course = isCourse(hit.ref),
		}
		table.insert(added, id)
		return id
	end

	-- Water hit at (x, z): a spot on its surface to swim at (F20: the body swims with its feet about 4 studs
	-- under the surface and its head just over it), unless a kill part touches that body or a solid stands in the
	-- water there. Only the column's middle is tried for solids: the water against a bank's face is where the
	-- body gets in and out, though its centre never comes that near.
	local swimSize = vector.create(m.bodyWidth, 5, m.bodyWidth)
	local swimCore = vector.create(0.5, 5, 0.5)
	local function waterAt(hit: World.Hit, col: number, row: number): number?
		local body = hit.position - vector.create(0, 1.5, 0)
		if world:hazardAt(body, swimSize) ~= nil or world:clear(body, swimCore) ~= nil then
			return nil
		end
		local id = #scan.spots + 1
		scan.spots[id] = {
			id = id,
			pos = hit.position,
			normal = vector.create(0, 1, 0),
			ref = hit.ref,
			col = col,
			row = row,
			course = isCourse(hit.ref),
			water = true,
		}
		table.insert(added, id)
		return id
	end

	-- Cast one column from `top` down to `bottom`: the new spot ids (top first), and whether water ended it.
	local function castSlice(x: number, z: number, col: number, row: number, top: number, bottom: number): ({ number }, boolean)
		local ids = {}
		local y = top
		for _ = 1, MAX_SURFACES do
			local depth = y - bottom
			if depth <= 0 then
				break
			end
			local hit = world:castDown(vector.create(x, y, z), depth)
			if not hit then
				break
			end
			if hit.water then
				table.insert(scan.water, hit.position)
				local id = if keep and not keep(hit.ref) then nil else waterAt(hit, col, row)
				if id then
					table.insert(ids, id)
				end
				return ids, true
			end
			if keep and hit.normal.y >= walkable and not keep(hit.ref) then
				scan.skipped += 1
			elseif hit.normal.y >= walkable then
				local id = spotAt(hit, x, z, col, row)
				if id then
					table.insert(ids, id)
				end
			end
			y = hit.position.y - 0.05
		end
		return ids, false
	end

	local yLo, yHi = area.min.y, area.max.y
	local c0, c1 = cells(area.min.x, area.max.x, cell)
	local r0, r1 = cells(area.min.z, area.max.z, cell)
	local sinceYield = 0
	for col = c0, c1 do
		local x = (col + 0.5) * cell
		for row = r0, r1 do
			local key = Surfaces.key(col, row)
			local z = (row + 0.5) * cell
			local span = scan.spans[key]
			local cast = false
			if not span then
				local ids, ended = castSlice(x, z, col, row, yHi, yLo)
				scan.columns[key] = ids
				scan.spans[key] = { if ended then -math.huge else yLo, yHi }
				cast = true
			else
				local ids = scan.columns[key]
				if yHi > span[2] then
					-- the slice above: its spots go first (they are higher). Water there ends the column for
					-- later scans; spots found below it earlier stay.
					local above, ended = castSlice(x, z, col, row, yHi, span[2])
					for i = #above, 1, -1 do
						table.insert(ids, 1, above[i])
					end
					span[2] = yHi
					if ended then
						span[1] = -math.huge
					end
					cast = true
				end
				if yLo < span[1] then
					local below, ended = castSlice(x, z, col, row, span[1], yLo)
					for _, id in below do
						table.insert(ids, id)
					end
					span[1] = if ended then -math.huge else yLo
					cast = true
				end
			end
			if cast then
				sinceYield += 1
				if sinceYield >= YIELD_EVERY then
					sinceYield = 0
					world:yield()
				end
			end
		end
	end

	-- Floors narrower than two cells (beams): a column's centre can miss them, so each is also cast along its
	-- top's centre line, a point per cell of its length, into the columns the points fall in.
	for _, t in world:thinFloors(area.min, area.max, 2 * cell) do
		if not keep or keep(t.ref) then
			local line = t.to - t.from
			local n = math.max(1, math.ceil(vector.magnitude(Geometry.flat(line)) / cell))
			for i = 0, n do
				local p = t.from + line * (i / n)
				local col, row = math.floor(p.x / cell), math.floor(p.z / cell)
				local ids = scan.columns[Surfaces.key(col, row)]
				if ids and col >= c0 and col <= c1 and row >= r0 and row <= r1 and p.y >= yLo and p.y <= yHi then
					local hit = world:castDown(vector.create(p.x, p.y + 0.5, p.z), 1)
					local known = false
					for _, id in ids do
						local s = scan.spots[id]
						known = known or (hit ~= nil and s.ref == hit.ref and math.abs(s.pos.y - hit.position.y) < 0.1)
					end
					if hit and hit.ref == t.ref and not hit.water and hit.normal.y >= walkable and not known then
						local id = spotAt(hit, p.x, p.z, col, row)
						if id then
							-- top first
							local at = #ids + 1
							for k, other in ids do
								if scan.spots[other].pos.y < hit.position.y then
									at = k
									break
								end
							end
							table.insert(ids, at, id)
						end
					end
				end
			end
		end
	end
	return scan
end

return Surfaces
