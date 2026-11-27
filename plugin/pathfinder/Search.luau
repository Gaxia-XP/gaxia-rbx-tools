--!strict
-- The search: A* over (spot, entered) states on the growing graph. `entered` means the route has stood on a
-- course spot; after that, a step onto an off-course spot costs offCourse when it leaves the course, plus
-- offCourseStud per stud travelled off it (owner's rule: leave the course only when there is no other way).
-- Jump candidates are pushed with their optimistic cost and checked (Arc.check) only when popped: a failed
-- one is dropped, a verified one is pushed again with its real cost.
local World = require("./World")
local Mover = require("./Mover")
local Graph = require("./Graph")
local Arc = require("./Arc")
local Climb = require("./Climb")

type World = World.World
type Mover = Mover.Mover
type Graph = Graph.Graph
type Edge = Graph.Edge

local Search = {}

export type Path = { edges: { Edge }, cost: number }
export type Stats = { expanded: number, checked: number, stopped: string? }
export type Options = {
	offCourse: number,
	offCourseStud: number,
	deadline: number,
	courseOnly: boolean,
	entered: boolean?, -- the start is a course part: the route has entered the course before its first step
	goal: vector?, -- the heuristic: flat distance to it, less goalRadius, over walkSpeed (none: 0)
	goalRadius: number?,
	expand: ((id: number) -> boolean)?, -- runs before a spot's edges are read; true when it scanned
	floorOk: ((ref: any) -> boolean)?, -- the floors a jump's edges count (Arc.check); none: every floor
	avoid: ((edge: Edge) -> boolean)?, -- true: a verified jump, drop or climb the route must not use (M2b)
}

-- `base` is the cost before the edge (with any off-course extra), so a verified edge re-prices it.
type Entry = { f: number, g: number, base: number, state: number, prev: number, edge: Edge? }

local function push(heap: { Entry }, e: Entry)
	local i = #heap + 1
	while i > 1 do
		local p = i // 2
		if heap[p].f <= e.f then
			break
		end
		heap[i] = heap[p]
		i = p
	end
	heap[i] = e
end

local function pop(heap: { Entry }): Entry?
	local n = #heap
	if n == 0 then
		return nil
	end
	local top, last = heap[1], heap[n]
	heap[n] = nil
	n -= 1
	if n > 0 then
		local i = 1
		while true do
			local c = 2 * i
			if c > n then
				break
			end
			if c + 1 <= n and heap[c + 1].f < heap[c].f then
				c += 1
			end
			if heap[c].f >= last.f then
				break
			end
			heap[i] = heap[c]
			i = c
		end
		heap[i] = last
	end
	return top
end

function Search.run(
	world: World,
	m: Mover,
	graph: Graph,
	starts: { number },
	isGoal: (number) -> boolean,
	opts: Options
): (Path?, Stats, { [number]: boolean })
	local spots = graph.scan.spots
	local stats: Stats = { expanded = 0, checked = 0 }
	local reached: { [number]: boolean } = {}
	local best: { [number]: number } = {} -- the cheapest verified cost pushed per state
	local settled: { [number]: Entry } = {}
	local passed: { [number]: { [number]: Edge } } = {} -- from -> to -> the verified edge
	local failed: { [number]: { [number]: boolean } } = {} -- from -> to -> true when Arc.check said no
	local heap: { Entry } = {}
	local goal, radius = opts.goal, opts.goalRadius or 0

	local function h(id: number): number
		if not goal then
			return 0
		end
		local p = spots[id].pos
		local dx, dz = p.x - goal.x, p.z - goal.z
		return math.max(0, math.sqrt(dx * dx + dz * dz) - radius) / m.walkSpeed
	end

	-- a candidate checked before: its verified edge, or whether it failed
	local function known(edge: Edge): (Edge?, boolean)
		local ok = passed[edge.from]
		if ok and ok[edge.to] then
			return ok[edge.to], false
		end
		local bad = failed[edge.from]
		return nil, bad ~= nil and bad[edge.to] == true
	end

	-- Arc.check once per candidate (stats.checked counts the checks): the verified edge, or nil
	local function check(edge: Edge): Edge?
		local ok, bad = known(edge)
		if ok or bad then
			return ok
		end
		stats.checked += 1
		local v = Arc.check(world, m, graph.scan, edge, opts.floorOk)
		-- a candidate verified as a move left out (by its verified kind: a jump candidate may check as a drop)
		if v and opts.avoid and opts.avoid(v) then
			v = nil
		end
		if v then
			local row = passed[edge.from] or {}
			passed[edge.from] = row
			row[edge.to] = v
		else
			local row = failed[edge.from] or {}
			failed[edge.from] = row
			row[edge.to] = true
		end
		return v
	end

	-- the entry being expanded, for relax
	local cur: Entry
	local curEntered = false
	local function relax(edge: Edge)
		local here, to = spots[edge.from], spots[edge.to]
		local extra = 0
		if curEntered and not to.course then
			if opts.courseOnly then
				return
			end
			local dx, dz = to.pos.x - here.pos.x, to.pos.z - here.pos.z
			extra = opts.offCourseStud * math.sqrt(dx * dx + dz * dz)
			if here.course then
				extra += opts.offCourse
			end
		end
		local state = edge.to * 2 + (if curEntered or to.course then 1 else 0)
		if settled[state] then
			return
		end
		local use: Edge = edge
		if edge.verified and opts.avoid and opts.avoid(edge) then
			return
		end
		if not edge.verified then
			local ok, bad = known(edge)
			if bad then
				return
			elseif ok then
				use = ok
			end
		end
		local base = cur.g + extra
		local g = base + use.cost
		local old = best[state]
		if old and old <= g then
			return
		end
		if use.verified then
			best[state] = g
		end
		push(heap, { f = g + h(edge.to), g = g, base = base, state = state, prev = cur.state, edge = use })
	end

	for _, s in starts do
		local state = s * 2 + (if opts.entered or spots[s].course then 1 else 0)
		if best[state] == nil then
			best[state] = 0
			push(heap, { f = h(s), g = 0, base = 0, state = state, prev = 0, edge = nil })
		end
	end

	while true do
		local e = pop(heap)
		if not e then
			break
		end
		-- every pop: one may check a jump (dozens of casts); the world's yield waits a frame only when it's due
		world:yield()
		if world:now() > opts.deadline then
			stats.stopped = "time"
			return nil, stats, reached
		end
		if not settled[e.state] then
			local edge = e.edge
			if edge and not edge.verified then
				local ok = check(edge)
				if ok then
					local g = e.base + ok.cost
					local old = best[e.state]
					if old == nil or g < old then
						best[e.state] = g
						push(heap, { f = g + h(ok.to), g = g, base = e.base, state = e.state, prev = e.prev, edge = ok })
					end
				end
			else
				settled[e.state] = e
				local id = e.state // 2
				reached[id] = true
				if isGoal(id) then
					local edges: { Edge } = {}
					local at: Entry? = e
					while at and at.edge do
						table.insert(edges, 1, at.edge)
						at = settled[at.prev]
					end
					return { edges = edges, cost = e.g }, stats, reached
				end
				if opts.expand and opts.expand(id) and world:now() > opts.deadline then
					stats.stopped = "time"
					return nil, stats, reached
				end
				stats.expanded += 1
				cur, curEntered = e, e.state % 2 == 1
				for _, w in graph.walk[id] do
					relax(w)
				end
				if graph.border[id] then
					for _, j in Graph.jumpsFrom(graph, id) do
						relax(j)
					end
				end
				for _, c in Climb.from(graph, world, id) do
					relax(c)
				end
			end
		end
	end
	return nil, stats, reached
end

return Search
