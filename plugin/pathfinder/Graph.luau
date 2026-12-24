--!strict
-- The walk graph over the spots: walk edges between neighbouring columns, regions (union-find over walk
-- edges), border spots, and jump candidates between border spots of different regions. It grows with the
-- scan (scanning is on demand), and builds a spot's jump candidates only when the search asks for them.
local World = require("./World")
local Mover = require("./Mover")
local Physics = require("./Physics")
local Surfaces = require("./Surfaces")

type Ref = World.Ref
type Mover = Mover.Mover
type Band = Physics.Band
type Scan = Surfaces.Scan
type Spot = Surfaces.Spot

local Graph = {}

export type EdgeKind = "walk" | "jump" | "drop" | "climb" | "swim"
export type Edge = {
	from: number,
	to: number,
	kind: EdgeKind,
	cost: number,
	verified: boolean,
	gap: number?,
	dh: number?,
	band: Band?,
	percent: number?,
	low: number?, -- a jump cut short under a ceiling: the share of the jump's rise it gets
	cap: number?, -- ... and that rise in studs (F12)
	under: Ref?, -- what a lower jump ducks under
	profile: number?, -- the horizontal profile that cleared: 1 constant speed, 2-5 a speed window (Arc)
	ledge: Physics.Ledge?, -- a jump above the apex: the landing edge's shape, and its bonus over the apex (F15)
	bonus: number?,
	clear: boolean?, -- a close up-jump at an edge that isn't climbed: T is clear of the ledge on every side
	e2: vector?, -- a verified jump or drop: the point on the landing floor's edge it arrives over
	T: vector?, -- a verified jump or drop: the take-off and landing points (the body's centre, at floor height),
	L: vector?, -- the point on the take-off floor's edge it leaves from, and its time in the air
	e1: vector?,
	tf: number?,
	on: Ref?, -- a climb: the truss climbed
}
export type Graph = {
	scan: Scan,
	m: Mover,
	parent: { number },
	border: { [number]: boolean },
	walk: { { Edge } },
	jumps: { [number]: { Edge } },
	climbs: { [number]: { Edge } }, -- per spot, once asked for (Climb.from)
	dirs: { number }, -- per spot: a bit per direction (of 8) with a walk neighbour
	ledge: { [number]: boolean }, -- a spot with a ledge within a jump above it in a neighbouring column
	reach: number, -- the widest jump candidate distance (the real limit 60 down, plus 2 cells)
}

Graph.JUMP_SETUP = 0.3 -- seconds added to a jump's cost for lining up the take-off
Graph.MAX_DROP = 60
Graph.SWIM = 0.74 -- x WalkSpeed: the speed on the water's surface (F20: 0.73 to 0.75 at WalkSpeed 10 to 32)
-- a floor this far over the surface is got onto with a jump (F20: measured to 4 with the follower's own
-- command; 5 and 6 were got onto with Humanoid.Jump only)
Graph.SWIM_OUT = 4
Graph.SWIM_HOP = 1 -- seconds added for getting out (F20: about a second from the face to standing)
local NEAREST_PER_REGION = 3

-- The 8 neighbouring columns, around the circle: the opposite of direction d is ((d + 3) % 8) + 1.
local DIRS = { { 1, 0 }, { 1, 1 }, { 0, 1 }, { -1, 1 }, { -1, 0 }, { -1, -1 }, { 0, -1 }, { 1, -1 } }
local ALL_DIRS = 255

-- The widest jump candidate distance: the real limit MAX_DROP down, plus 2 cells (a rim spot sits up to a
-- cell from its edge on each side).
function Graph.reachOf(m: Mover, cell: number): number
	return (Physics.realLimit(m, -Graph.MAX_DROP) or 0) + 2 * cell
end

function Graph.new(scan: Scan, m: Mover): Graph
	return {
		scan = scan,
		m = m,
		parent = {},
		border = {},
		walk = {},
		jumps = {},
		climbs = {},
		dirs = {},
		ledge = {},
		reach = Graph.reachOf(m, scan.area.cell),
	}
end

function Graph.region(g: Graph, id: number): number
	local parent = g.parent
	while parent[id] ~= id do
		parent[id] = parent[parent[id]]
		id = parent[id]
	end
	return id
end

local function flatDistance(a: Spot, b: Spot): number
	local dx, dz = b.pos.x - a.pos.x, b.pos.z - a.pos.z
	return math.sqrt(dx * dx + dz * dz)
end

-- Neighbouring spots are walk-linked when the height step fits a step up plus the slope over the distance.
local function walkable(m: Mover, a: Spot, b: Spot, d: number): boolean
	local ny = math.min(a.normal.y, b.normal.y)
	local slope = math.sqrt(math.max(0, 1 - ny * ny)) / ny -- tan(acos(ny))
	return math.abs(b.pos.y - a.pos.y) <= m.stepHeight + d * slope
end

local function link(g: Graph, i: number, j: number, d: number, dist: number, swim: boolean?)
	local cost = dist / (g.m.walkSpeed * (if swim then Graph.SWIM else 1))
	local kind: EdgeKind = if swim then "swim" else "walk"
	table.insert(g.walk[i], { from = i, to = j, kind = kind, cost = cost, verified = true })
	table.insert(g.walk[j], { from = j, to = i, kind = kind, cost = cost, verified = true })
	g.dirs[i] = bit32.bor(g.dirs[i], bit32.lshift(1, d - 1))
	g.dirs[j] = bit32.bor(g.dirs[j], bit32.lshift(1, (d + 3) % 8))
	local ri, rj = Graph.region(g, i), Graph.region(g, j)
	if ri ~= rj then
		if ri < rj then
			g.parent[rj] = ri
		else
			g.parent[ri] = rj
		end
	end
end

-- Water beside a floor (F20), i a water spot and j a floor spot or the other way round: into the water off a
-- floor at or over the surface, and out of it onto a floor up to SWIM_OUT over the surface. The two stay
-- apart as regions and neither counts as the other's neighbour, so floors over water are still jumped between.
local function shore(g: Graph, i: number, j: number, dist: number)
	local spots = g.scan.spots
	local wet, dry = i, j
	if spots[j].water then
		wet, dry = j, i
	end
	local up = spots[dry].pos.y - spots[wet].pos.y
	local m = g.m
	local head = spots[wet].head
	-- not onto a floor under the surface, and not where something is over the water lower than a body standing
	-- on the floor: the water under a deck is no way onto the deck, nor the deck a way into it
	if up < -0.5 or (head ~= nil and head < up + m.bodyHeight) then
		return
	end
	if up <= Surfaces.SWIM_IN + 0.05 then
		local fall = math.sqrt(2 * math.max(up, 0) / m.gravity)
		table.insert(g.walk[dry], { from = dry, to = wet, kind = "swim", cost = dist / m.walkSpeed + fall, verified = true })
	end
	if up <= Graph.SWIM_OUT then
		local cost = dist / (m.walkSpeed * Graph.SWIM) + Graph.SWIM_HOP
		table.insert(g.walk[wet], { from = wet, to = dry, kind = "swim", cost = cost, verified = true, dh = up })
	end
end

-- Adds the scan's new spots: their walk edges (to old spots too), region unions, and border marks.
-- A border spot lacks a walk neighbour in some direction, or has a ledge within a jump above it in a
-- neighbouring column (the floor beside or under a floating platform: where a jump onto it starts).
function Graph.grow(g: Graph, ids: { number })
	local scan, m = g.scan, g.m
	local realRise = Physics.maxRise(m)
	local isNew: { [number]: boolean } = {}
	for _, id in ids do
		isNew[id] = true
		g.parent[id] = id
		g.walk[id] = {}
		g.dirs[id] = 0
	end
	local touched: { [number]: boolean } = {}
	for _, i in ids do
		local si = scan.spots[i]
		touched[i] = true
		for d, off in DIRS do
			local column = scan.columns[Surfaces.key(si.col + off[1], si.row + off[2])]
			if column then
				for _, j in column do
					if not isNew[j] or j < i then
						local sj = scan.spots[j]
						local dist = flatDistance(si, sj)
						if si.water or sj.water then
							if not (si.water and sj.water) then
								shore(g, i, j, dist)
							elseif math.abs(sj.pos.y - si.pos.y) <= 0.5 then
								link(g, i, j, d, dist, true)
								touched[j] = true
							end
						elseif walkable(m, si, sj, dist) then
							link(g, i, j, d, dist)
							touched[j] = true
						else
							local up = sj.pos.y - si.pos.y
							local rise = math.abs(up)
							if rise > m.stepHeight and rise <= realRise then
								local low = if up > 0 then i else j
								g.ledge[low] = true
								touched[low] = true
							end
						end
					end
				end
			end
		end
	end
	for id in touched do
		g.border[id] = g.dirs[id] ~= ALL_DIRS or g.ledge[id] == true
	end
end

function Graph.build(scan: Scan, m: Mover): Graph
	local g = Graph.new(scan, m)
	local all = table.create(#scan.spots)
	for i = 1, #scan.spots do
		all[i] = i
	end
	Graph.grow(g, all)
	return g
end

-- Is b in a direction where a has no walk neighbour (the way off a's floor)?
local function offEdge(dirs: number, a: Spot, b: Spot): boolean
	local angle = math.atan2(b.pos.z - a.pos.z, b.pos.x - a.pos.x)
	local k = math.floor(angle / (math.pi / 4) + 0.5) % 8
	return not bit32.btest(dirs, bit32.lshift(1, k))
end

function Graph.offEdge(g: Graph, from: number, to: number): boolean
	return offEdge(g.dirs[from], g.scan.spots[from], g.scan.spots[to])
end

-- Jump candidates from a border spot: spots of other regions within reach (the real limit at their height
-- difference plus 2 cells, since a rim spot sits up to a cell from its edge on each side; between MAX_DROP
-- down and the real rise up), the 3 nearest per region, with an optimistic cost. A candidate no higher
-- than a step must lie off a's floor (offEdge); a higher one may lie any way. Arc.check verifies them when
-- the search reaches them.
function Graph.jumpsFrom(g: Graph, id: number): { Edge }
	local cached = g.jumps[id]
	if cached then
		return cached
	end
	local out: { Edge } = {}
	g.jumps[id] = out
	local scan, m = g.scan, g.m
	local a = scan.spots[id]
	-- no jump is taken from the water, and none is planned into it
	if not g.border[id] or a.water then
		return out
	end
	local home = Graph.region(g, id)
	-- up to the highest ledge of any shape (a thin slab's climb, F15): Arc reads the shape
	local maxRise = Physics.maxRise(m)
	local most = maxRise - Physics.rise(m)
	local cell = scan.area.cell
	local span = math.ceil(g.reach / cell)
	local dirs = g.dirs[id]
	local byRegion: { [number]: { { id: number, dist: number } } } = {}
	for dc = -span, span do
		for dr = -span, span do
			local column = scan.columns[Surfaces.key(a.col + dc, a.row + dr)]
			if column then
				for _, j in column do
					local r = Graph.region(g, j)
					if r ~= home and not scan.spots[j].water then
						local b = scan.spots[j]
						local dh = b.pos.y - a.pos.y
						if dh >= -Graph.MAX_DROP and dh <= maxRise then
							local dist = flatDistance(a, b)
							local limit = Physics.realLimit(m, dh, nil, most)
							if
								dist >= 0.5 * cell
								and limit
								and dist <= limit + 2 * cell
								and (dh > m.stepHeight or offEdge(dirs, a, b))
							then
								local list = byRegion[r]
								if not list then
									list = {}
									byRegion[r] = list
								end
								table.insert(list, { id = j, dist = dist })
							end
						end
					end
				end
			end
		end
	end
	for _, list in byRegion do
		table.sort(list, function(x, y)
			return x.dist < y.dist
		end)
		for k = 1, math.min(NEAREST_PER_REGION, #list) do
			table.insert(out, {
				from = id,
				to = list[k].id,
				kind = "jump",
				cost = list[k].dist / m.walkSpeed + Graph.JUMP_SETUP,
				verified = false,
			})
		end
	end
	return out
end

return Graph
