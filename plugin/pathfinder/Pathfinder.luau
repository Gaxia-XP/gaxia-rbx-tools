--!strict
-- Pathfinder.plan (M1, plan only): a start and a goal -> a route over the place, or the first blocker.
-- The place is scanned on demand in 16-stud chunks: around the start, the goal, and each spot before the
-- search expands it, in y from MAX_DROP below that point to a jump and a body above it. One search runs over
-- the growing graph; a second, course-only search says why a route leaves the course; failed candidate
-- jumps out of the reached spots give the blocker when there is no route.
local World = require("./World")
local Mover = require("./Mover")
local Physics = require("./Physics")
local Geometry = require("./Geometry")
local Surfaces = require("./Surfaces")
local Course = require("./Course")
local Graph = require("./Graph")
local Arc = require("./Arc")
local Climb = require("./Climb")
local Search = require("./Search")
local Route = require("./Route")

type World = World.World
type Ref = World.Ref
type Mover = Mover.Mover
type Box = Geometry.Box
type Scan = Surfaces.Scan
type Graph = Graph.Graph
type Edge = Graph.Edge
type Why = Arc.Why
type Move = Route.Move
type Blocker = Route.Blocker

local Pathfinder = {}

export type Target = { point: vector?, box: Box?, ref: Ref? }
-- avoid (M2b): a jump, drop or climb of `kind` from floor `from` to floor `to` is not used (a run that failed it)
export type Avoid = { from: Ref, to: Ref, kind: "jump" | "drop" | "climb" }
export type Request = { start: Target, goal: Target, courseRoots: { { string } }, budgetSeconds: number?, avoid: { Avoid }? }
export type Result = Route.Result
export type Track = Route.Track

local CHUNK = 16
local LIMIT_BOX = 1024 -- no chunk lies farther than this outside the start/goal flat box
local OFF_COURSE = 1000
local OFF_COURSE_STUD = 10
local OFF_COURSE_SECONDS = 5 -- the search for a way off a course that has a blocker of its own
local BLOCKER_FROM = 256 -- the reached border spots nearest the goal whose jumps can be the blocker
local BLOCKER_CHECKS = 50
local BLOCKER_PER_REGION = 6 -- the shortest gaps into one landing region that are checked
local MAX_MOVES = 200

local function round1(x: number): number
	return math.round(x * 10) / 10
end

local function pointOf(t: Target): vector
	local box = t.box
	return t.point or (if box then box.center else vector.zero)
end

-- The whole character standing at p, feet to head (for start and goal boxes).
local function standing(m: Mover, p: vector): Box
	return Geometry.box(
		vector.create(p.x, p.y + m.bodyHeight / 2, p.z),
		vector.create(m.bodyWidth, m.bodyHeight, m.bodyWidth)
	)
end

local function widen(b: Box, by: number): Box
	return Geometry.fromAxes(b.center, b.size + vector.create(2 * by, 2 * by, 2 * by), b.right, b.up, b.back)
end

local function flat(a: vector, b: vector): number
	local dx, dz = a.x - b.x, a.z - b.z
	return math.sqrt(dx * dx + dz * dz)
end

local function label(world: World, t: Target): string
	if t.ref ~= nil then
		return Route.name(world, t.ref)
	end
	local p = t.point
	return if p then string.format("(%.1f, %.1f, %.1f)", p.x, p.y, p.z) else "the box"
end

-- One pass of the plan. The course-first pass scans only the course's floors, except in the chunks around the
-- start (an off-course start walks onto the course freely), and its search never leaves the course once on
-- it. It returns nil when the full pass must answer: no route while it turned floors down or held floors off
-- the course (with the course's blocker, the full pass's `courseBlocker`), or no floor at the start or under
-- the goal.
local function attempt(
	world: World,
	m: Mover,
	req: Request,
	t0: number,
	deadline: number,
	courseFirst: boolean,
	courseBlocker: Blocker?
): (Result?, Blocker?, Track?)
	local cell = math.min(1, m.bodyWidth / 2)
	local realRise = Physics.maxRise(m)
	-- the scan around a spot covers every jump candidate's reach before the search reads its (cached) jumps
	local around = math.max((Physics.realLimit(m, 0) or 0) + 8, Graph.reachOf(m, cell))
	local roots = req.courseRoots
	local courseOf: { [Ref]: boolean } = {}
	local function isCourse(ref: Ref): boolean
		local c = courseOf[ref]
		if c == nil then
			c = Course.contains(roots, world:info(ref).ancestry)
			courseOf[ref] = c
		end
		return c == true
	end
	local startP, goalP = pointOf(req.start), pointOf(req.goal)
	local lo = vector.min(startP, goalP) - vector.create(LIMIT_BOX, 0, LIMIT_BOX)
	local hi = vector.max(startP, goalP) + vector.create(LIMIT_BOX, 0, LIMIT_BOX)

	-- the scan and the graph, grown chunk by chunk; chunks[key] = the y range already scanned there
	local scan: Scan? = nil
	local graph: Graph? = nil
	local chunks: { [number]: { number } } = {}
	local startChunks: { [number]: boolean } = {} -- every floor in them is scanned, also in the course-first pass
	local markStart = true
	local function scanAround(p: vector, radius: number): boolean
		local yLo, yHi = p.y - Graph.MAX_DROP, p.y + realRise + m.bodyHeight + 4
		local did = false
		for cx = math.floor((p.x - radius) / CHUNK), math.floor((p.x + radius) / CHUNK) do
			for cz = math.floor((p.z - radius) / CHUNK), math.floor((p.z + radius) / CHUNK) do
				local x0, z0 = cx * CHUNK, cz * CHUNK
				if x0 + CHUNK > lo.x and x0 < hi.x and z0 + CHUNK > lo.z and z0 < hi.z then
					local key = Surfaces.key(cx, cz)
					if markStart then
						startChunks[key] = true
					end
					local span = chunks[key]
					if span == nil or yLo < span[1] or yHi > span[2] then
						local area = {
							min = vector.create(x0, yLo, z0),
							max = vector.create(x0 + CHUNK, yHi, z0 + CHUNK),
							cell = cell,
						}
						local keep = if courseFirst and not startChunks[key] then isCourse else nil
						local s = Surfaces.scan(world, m, area, isCourse, scan, keep)
						local g = graph or Graph.new(s, m)
						scan, graph = s, g
						Graph.grow(g, s.added)
						chunks[key] = if span then { math.min(span[1], yLo), math.max(span[2], yHi) } else { yLo, yHi }
						did = true
					end
				end
			end
		end
		return did
	end
	scanAround(startP, around)
	markStart = false
	scanAround(goalP, around)
	local s = scan :: Scan
	local g = graph :: Graph
	local spots = s.spots
	local checked = 0

	local function finish(reachable: boolean): Result
		local regions: { [number]: boolean } = {}
		local nRegions = 0
		for id = 1, #spots do
			local r = Graph.region(g, id)
			if not regions[r] then
				regions[r] = true
				nRegions += 1
			end
		end
		local hazards = {}
		for _, hp in s.hazardPairs do
			table.insert(hazards, { floor = Route.name(world, hp.floor), hazard = Route.name(world, hp.hazard) })
		end
		local unjudged = table.clone(world:unjudged(s.area.min, s.area.max))
		local a = s.area
		return {
			reachable = reachable,
			plan_only = true,
			summary = "",
			moves = {},
			hardest = nil,
			hard = {},
			off_course = {},
			blocker = nil,
			hazards_on_floors = hazards,
			unjudged = unjudged,
			mover = Mover.describe(m),
			stats = {
				spots = #spots,
				regions = nRegions,
				checked = checked,
				ms = math.round((world:now() - t0) * 1000),
				area = { round1(a.min.x), round1(a.min.z), round1(a.max.x), round1(a.max.z) },
			},
			stopped = nil,
		}
	end

	-- starts: for a box, spots whose standing body overlaps it widened by 1, nearest its top centre first;
	-- for a point, the nearest spot within 4 flat and 8 vertical
	local starts: { number } = {}
	local startBox = req.start.box
	if startBox then
		local wide = widen(startBox, 1)
		local top = startBox.center + startBox.up * (startBox.size.y / 2)
		for _, spot in spots do
			if Geometry.overlaps(standing(m, spot.pos), wide) then
				table.insert(starts, spot.id)
			end
		end
		table.sort(starts, function(x, y)
			return vector.magnitude(spots[x].pos - top) < vector.magnitude(spots[y].pos - top)
		end)
	else
		local best, bd = nil, math.huge
		for _, spot in spots do
			local d = vector.magnitude(spot.pos - startP)
			if flat(spot.pos, startP) <= 4 and math.abs(spot.pos.y - startP.y) <= 8 and d < bd then
				best, bd = spot.id, d
			end
		end
		if best then
			table.insert(starts, best)
		end
	end
	if #starts == 0 then
		if courseFirst then
			return nil
		end
		local r = finish(false)
		r.summary = "No floor at the start: nothing walkable within 4 studs beside and 8 above or below "
			.. label(world, req.start)
			.. "."
		return r
	end

	-- the goal: for a box, the standing body overlaps it widened by 0.5 (a CanCollide-off trigger counts);
	-- for a point, within 3 flat and 6 vertical
	local goalBox = req.goal.box
	local goalWide = if goalBox then widen(goalBox, 0.5) else nil
	local goalOf: { [number]: boolean } = {}
	local function isGoal(id: number): boolean
		local c = goalOf[id]
		if c == nil then
			local p = spots[id].pos
			-- a floor to stand on: the water's surface is never the goal
			c = not spots[id].water
				and (
					if goalWide
						then Geometry.overlaps(standing(m, p), goalWide)
						else flat(p, goalP) <= 3 and math.abs(p.y - goalP.y) <= 6
				)
			goalOf[id] = c
		end
		return c == true
	end
	local touched = false
	for id = 1, #spots do
		if isGoal(id) then
			touched = true
			break
		end
	end
	if not touched then
		if courseFirst then
			return nil
		end
		local r = finish(false)
		r.summary = "Nothing walkable touches the goal " .. label(world, req.goal) .. "."
		return r
	end

	-- the blocker: failed candidate jumps out of the reached spots (1.5 x reach, scanned first), the 50 whose
	-- landing is nearest the goal checked, the smallest excess over the limits reported. Course only, a spot of
	-- the same walk region counts too (walking to it may need a floor off the course), and only the course's
	-- floors count at the edges
	local function blocker(reached: { [number]: boolean }, courseOnly: boolean): Blocker
		local wide = 1.5 * g.reach
		local from: { number } = {}
		for id in reached do
			-- course only, a walk link onto a floor off the course doesn't count, so any reached spot may jump
			if (g.border[id] or courseOnly) and not spots[id].water then
				table.insert(from, id)
			end
		end
		table.sort(from, function(x, y)
			return vector.magnitude(spots[x].pos - goalP) < vector.magnitude(spots[y].pos - goalP)
		end)
		for k = #from, BLOCKER_FROM + 1, -1 do
			from[k] = nil
		end
		for _, id in from do
			if world:now() > deadline then
				break
			end
			scanAround(spots[id].pos, wide)
		end
		local nearestFor: { [number]: { a: number, d: number } } = {}
		local span = math.ceil(wide / cell)
		for _, id in from do
			world:yield() -- each spot reads a few thousand columns
			local a = spots[id]
			local home = Graph.region(g, id)
			for dc = -span, span do
				for dr = -span, span do
					local column = s.columns[Surfaces.key(a.col + dc, a.row + dr)]
					if column then
						for _, j in column do
							local b = spots[j]
							if not reached[j] and not b.water and (if courseOnly then b.course else Graph.region(g, j) ~= home) then
								local dh = b.pos.y - a.pos.y
								local d = flat(a.pos, b.pos)
								if
									dh >= -Graph.MAX_DROP
									and d >= 0.5 * cell
									and d <= wide
									and (dh > m.stepHeight or courseOnly or Graph.offEdge(g, id, j))
								then
									local cur = nearestFor[j]
									if cur == nil or d < cur.d then
										nearestFor[j] = { a = id, d = d }
									end
								end
							end
						end
					end
				end
			end
		end
		-- the candidates by landing region, the shortest gaps into each first: every region within reach gets
		-- its checks, regions nearest the goal first
		local frontier = math.huge
		for id in reached do
			frontier = math.min(frontier, vector.magnitude(spots[id].pos - goalP))
		end
		type Cand = { a: number, b: number, d: number }
		local byRegion: { [number]: { toGoal: number, list: { Cand } } } = {}
		local regions: { number } = {}
		for j, c in nearestFor do
			local region = Graph.region(g, j)
			local row = byRegion[region]
			if not row then
				row = { toGoal = math.huge, list = {} }
				byRegion[region] = row
				table.insert(regions, region)
			end
			row.toGoal = math.min(row.toGoal, vector.magnitude(spots[j].pos - goalP))
			table.insert(row.list, { a = c.a, b = j, d = c.d })
		end
		table.sort(regions, function(x, y)
			return byRegion[x].toGoal < byRegion[y].toGoal
		end)
		-- the pick: the failed jump into the landing region nearest the goal (the gap that separates it, not a dead
		-- end beside the way), and in that region the smallest excess over the limits. A floor before that region
		-- (ahead of everything reached, a shorter gap away) whose jump is only too far or too high by less wins:
		-- it is the next step, and the region past it was never the jump to make
		local pickEdge: Edge? = nil
		local pickWhy: Why? = nil
		local pickExcess, pickRegion, pickD = math.huge, 0, math.huge
		local stepEdge: Edge? = nil
		local stepWhy: Why? = nil
		local stepExcess, stepD = math.huge, math.huge
		local left = BLOCKER_CHECKS
		for _, region in regions do
			local row = byRegion[region]
			table.sort(row.list, function(x, y)
				return x.d < y.d
			end)
			for k = 1, math.min(BLOCKER_PER_REGION, #row.list, left) do
				local c = row.list[k]
				local edge: Edge = { from = c.a, to = c.b, kind = "jump", cost = 0, verified = false }
				checked += 1
				left -= 1
				world:yield() -- a check is dozens of casts; past the deadline the checks still run (50 at most)
				local ok, why = Arc.check(world, m, s, edge, if courseOnly then isCourse else nil)
				if ok == nil and why ~= nil then
					local gap = why.kind == "far" or why.kind == "high"
					local excess = if gap then (why.percent or 100) - 100 else 0
					if pickEdge == nil or (region == pickRegion and excess < pickExcess) then
						pickEdge, pickWhy, pickExcess, pickRegion, pickD = edge, why, excess, region, math.min(pickD, c.d)
					elseif region ~= pickRegion and gap and row.toGoal < frontier and excess < stepExcess then
						stepEdge, stepWhy, stepExcess, stepD = edge, why, excess, c.d
					end
				end
			end
			if left <= 0 then
				break
			end
		end
		if stepEdge and stepExcess < pickExcess and stepD < pickD then
			pickEdge, pickWhy = stepEdge, stepWhy
		end
		if pickEdge and pickWhy then
			return Route.blocker(world, m, s, pickEdge, pickWhy)
		end
		local last, lastD = nil, math.huge
		for id in reached do
			local d = vector.magnitude(spots[id].pos - goalP)
			if d < lastD then
				last, lastD = id, d
			end
		end
		local A = if last then Route.name(world, spots[last].ref) else label(world, req.start)
		return {
			from = A,
			to = label(world, req.goal),
			reason = string.format(
				"nothing is within reach of %s, the last floor reached; the goal is %.1f studs away",
				A,
				lastD
			),
		}
	end

	-- a start that is a course part has entered the course, whichever floor beside it the route begins on
	local startEntered = req.start.ref ~= nil and isCourse(req.start.ref)
	local opts: Search.Options = {
		offCourse = OFF_COURSE,
		offCourseStud = OFF_COURSE_STUD,
		deadline = deadline,
		courseOnly = courseFirst,
		entered = startEntered,
		floorOk = if courseFirst then isCourse else nil,
		avoid = if req.avoid and #req.avoid > 0
			then function(edge: Edge): boolean
				local a, b = spots[edge.from].ref, spots[edge.to].ref
				for _, x in req.avoid :: { Avoid } do
					if x.kind == edge.kind and x.from == a and x.to == b then
						return true
					end
				end
				return false
			end
			else nil,
		goal = goalP,
		goalRadius = if goalBox then vector.magnitude(goalBox.size) / 2 + 0.5 + m.bodyWidth / 2 else 3,
		expand = function(id: number): boolean
			local p = spots[id].pos
			local did = scanAround(p, around)
			-- a climb ends higher than the scan around its foot reaches: scan around the truss's top too
			for _, c in Climb.near(world, m, p) do
				local top = vector.create((c.min.x + c.max.x) / 2, c.max.y, (c.min.z + c.max.z) / 2)
				local across = vector.magnitude(vector.create(c.max.x - c.min.x, 0, c.max.z - c.min.z))
				did = scanAround(top, Climb.BEHIND + 2 + across / 2) or did
			end
			return did
		end,
	}
	local path, stats, reached = Search.run(world, m, g, starts, isGoal, opts)
	checked += stats.checked
	if courseFirst and not path and not stats.stopped then
		-- no route on the course: the full pass answers, unless it would search this very graph. The course's
		-- blocker goes with it, for when the full pass runs out of time
		if s.skipped > 0 then
			return nil, blocker(reached, true)
		end
		for _, spot in spots do
			if not spot.course then
				return nil, blocker(reached, true)
			end
		end
	end

	local moves: { Move } = {}
	local leaves: { string } = {}
	local track: Track? = nil
	local offCourse: { { at: string, reason: string } } = {}
	local found: Blocker? = nil
	if path then
		local first = if #path.edges > 0 then path.edges[1].from else starts[1]
		moves, leaves, track = Route.moves(world, m, s, path.edges, startEntered or spots[first].course)
		if #leaves > 0 then
			local onlyOpts = table.clone(opts)
			onlyOpts.courseOnly = true
			onlyOpts.floorOk = isCourse
			local path2, stats2, reached2 = Search.run(world, m, g, starts, isGoal, onlyOpts)
			checked += stats2.checked
			local why = if path2
				then "a route on the course is much longer"
				elseif stats2.stopped then "the course-only search ran out of time"
				else blocker(reached2, true).reason
			for _, at in leaves do
				table.insert(offCourse, { at = at, reason = why .. ", so the route leaves the course at " .. at })
			end
		end
	elseif not stats.stopped then
		found = blocker(reached, false)
	else
		found = courseBlocker -- no route on the course, and the way off it ran out of time
	end

	local r = finish(path ~= nil)
	r.stopped = stats.stopped
	r.blocker = found
	r.off_course = offCourse
	r.hardest, r.hard = Route.hardest(moves)
	r.moves = moves
	r.summary = Route.summary(r) -- counts every move, so it comes before the list is cut
	if #moves > MAX_MOVES then
		local more = #moves - (MAX_MOVES - 1)
		for k = #moves, MAX_MOVES, -1 do
			moves[k] = nil
		end
		table.insert(moves, { kind = "walk", from = "...", to = string.format("(%d more moves)", more), studs = 0 })
	end
	return r, nil, track
end

-- Course first (owner's rule: leave the course only when there is no other way). A pass over the course's
-- floors alone finds a route that stays on it without scanning the floors around it (the Baseplate under
-- an obby); the full pass, which may leave the course at a price, runs when that finds none. A course that
-- is all of Workspace takes the full pass only.
-- The second value is the route's track (Route.Track) for a follower; nil when the route isn't reachable.
function Pathfinder.plan(world: World, m: Mover, req: Request): (Result, Track?)
	local t0 = world:now()
	local deadline = t0 + (req.budgetSeconds or 20)
	local everything = false
	for _, root in req.courseRoots do
		everything = everything or #root <= 1
	end
	local courseBlocker: Blocker? = nil
	if not everything then
		local r, b, track = attempt(world, m, req, t0, deadline, true, nil)
		if r then
			return r, track
		end
		courseBlocker = b
	end
	if courseBlocker then
		-- the course has its answer; the way off it gets a short time of its own, not the rest of the budget
		deadline = math.min(deadline, world:now() + OFF_COURSE_SECONDS)
	end
	local r, _, track = attempt(world, m, req, t0, deadline, false, courseBlocker)
	return r :: Result, track
end

return Pathfinder
