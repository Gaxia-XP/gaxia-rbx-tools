--!strict
-- Route reports (plan only): a path's moves (walk edges merged into one move per run on or off the course),
-- the hardest and the hard moves, the blocker sentences, and the summary sentence. Numbers are to 1
-- decimal, percents whole. Parts are named by their path without "Workspace.".
local World = require("./World")
local Mover = require("./Mover")
local Physics = require("./Physics")
local Surfaces = require("./Surfaces")
local Graph = require("./Graph")
local Arc = require("./Arc")

type World = World.World
type Ref = World.Ref
type Mover = Mover.Mover
type Band = Physics.Band
type Scan = Surfaces.Scan
type Edge = Graph.Edge
type Why = Arc.Why

local Route = {}

export type Move = {
	kind: "walk" | "jump" | "drop" | "climb" | "swim",
	from: string,
	to: string,
	studs: number, -- walked or swum distance, the gap edge to edge, or the height climbed
	on: string?, -- a climb: the truss climbed
	dh: number?,
	percent: number?,
	band: Band?,
	limit: number?, -- the real limit for this jump's height and take-off speed
	low: string?, -- a jump cut short under a ceiling: what it meets, and the share of the jump's rise it gets
	ledge: Physics.Ledge?, -- a jump above the apex: the landing edge's shape (F15)
	off_course: boolean?,
	from_at: { number }?, -- a jump's or a drop's take-off and landing spots, { x, y, z }: names can repeat
	to_at: { number }?,
}
-- The plan's geometry for a follower: one segment per move, in order.
export type Segment = {
	kind: "walk" | "jump" | "drop" | "climb" | "swim",
	move: number, -- the index of this segment's move in Result.moves
	points: { vector }?, -- walk: the spots walked, in order, at floor height; swim: the same, on the surface
	-- between the floor it leaves and the floor it gets out onto
	from: vector?, -- jump, drop: the take-off point (the body's centre, at floor height); climb: the foot
	to: vector?, -- the landing point; climb: the spot it ends on, behind or on top of the truss
	edge: vector?, -- the point on the take-off floor's edge the jump leaves from
	dir: vector?, -- unit, flat: from the take-off toward the landing
	dh: number?,
	gap: number?, -- edge to edge
	airtime: number?, -- the planned time in the air
	speed: number?, -- the planned mean horizontal speed in the air
	cap: number?, -- a jump under a ceiling: the rise before it
	ledge: Physics.Ledge?, -- a jump above the apex: the landing edge's shape (F15)
	clear: boolean?, -- a close up-jump: `from` is clear of the ledge on every side, the latest point to take off
	fromRef: any?, -- a jump, drop or climb: the floor it leaves and the floor it ends on (a run's `avoid`, M2b)
	toRef: any?,
}
export type Track = { Segment }
export type Blocker = {
	from: string,
	to: string,
	reason: string,
	from_at: { number }?, -- the two spots, { x, y, z }: names can repeat
	to_at: { number }?,
	gap: number?,
	dh: number?,
	limit: number?,
	percent: number?,
}
export type Result = {
	reachable: boolean,
	plan_only: boolean,
	summary: string,
	moves: { Move },
	hardest: Move?,
	hard: { Move },
	off_course: { { at: string, reason: string } },
	blocker: Blocker?,
	hazards_on_floors: { { floor: string, hazard: string } },
	unjudged: { string },
	mover: { [string]: number | string },
	stats: { spots: number, regions: number, checked: number, ms: number, area: { number } },
	stopped: string?,
}

local function round1(x: number): number
	return math.round(x * 10) / 10
end

local function at(p: vector): { number }
	return { round1(p.x), round1(p.y), round1(p.z) }
end

function Route.name(world: World, ref: Ref?): string
	if ref == nil then
		return "something"
	end
	return (string.gsub(world:info(ref).path, "^Workspace%.", ""))
end

-- The moves of a path that starts `entered` (on the course), and the parts where it leaves the course.
function Route.moves(
	world: World,
	m: Mover,
	scan: Scan,
	edges: { Edge },
	entered: boolean
): ({ Move }, { string }, Track)
	local spots = scan.spots
	local moves: { Move } = {}
	local track: Track = {}
	local walked: { vector }? = nil
	local leaves: { string } = {}
	local run: Move? = nil
	local wasOff = false
	for _, e in edges do
		local a, b = spots[e.from], spots[e.to]
		local off = entered and not b.course
		entered = entered or b.course
		if off and not wasOff then
			table.insert(leaves, Route.name(world, b.ref))
		end
		wasOff = off
		if e.kind == "walk" or e.kind == "swim" then
			local dx, dz = b.pos.x - a.pos.x, b.pos.z - a.pos.z
			local d = math.sqrt(dx * dx + dz * dz)
			if run and walked and run.kind == e.kind and (run.off_course == true) == off then
				run.to = Route.name(world, b.ref)
				run.studs += d
				table.insert(walked, b.pos)
			else
				local walk: Move = {
					kind = e.kind,
					from = Route.name(world, a.ref),
					to = Route.name(world, b.ref),
					studs = d,
					off_course = if off then true else nil,
				}
				run = walk
				table.insert(moves, walk)
				local points = { a.pos, b.pos }
				walked = points
				table.insert(track, { kind = e.kind, move = #moves, points = points })
			end
			if e.kind == "swim" and not b.water then
				-- out of the water ends a swim: getting in again is a move of its own (its jump is at its own end)
				run = nil
			end
		elseif e.kind == "climb" then
			run = nil
			local dh = e.dh or (b.pos.y - a.pos.y)
			table.insert(moves, {
				kind = "climb",
				from = Route.name(world, a.ref),
				to = Route.name(world, b.ref),
				on = Route.name(world, e.on),
				studs = round1(dh),
				dh = round1(dh),
				off_course = if off then true else nil,
				from_at = at(a.pos),
				to_at = at(b.pos),
			})
			table.insert(track, { kind = "climb", move = #moves, from = a.pos, to = b.pos, dh = dh, fromRef = a.ref, toRef = b.ref })
		else
			run = nil
			local dh = e.dh or (b.pos.y - a.pos.y)
			local v0 = if e.kind == "drop" then 0 else m.jumpSpeed
			local cap = e.cap
			local low = e.low
			table.insert(moves, {
				kind = e.kind,
				from = Route.name(world, a.ref),
				to = Route.name(world, b.ref),
				studs = e.gap or 0,
				dh = round1(dh),
				percent = math.round(e.percent or 0),
				band = e.band,
				limit = round1((if cap then Physics.realLimitCapped(m, dh, cap) else Physics.realLimit(m, dh, v0, e.bonus)) or 0),
				low = if low then string.format("%s (%d%%)", Route.name(world, e.under), math.round(low * 100)) else nil,
				ledge = e.ledge,
				off_course = if off then true else nil,
				from_at = at(a.pos),
				to_at = at(b.pos),
			})
			local T, L = e.T or a.pos, e.L or b.pos
			-- a close up-jump leaves from a point clear of its ledge on every side
			local clear = e.clear
			local front = Arc.takeoff(world, m, a, b, e)
			if front then
				T, clear = front, true
			end
			local across = vector.create(L.x - T.x, 0, L.z - T.z)
			local D = vector.magnitude(across)
			-- the jump points from its take-off at its landing; with the two at one place (a jump in place), or the
			-- landing not ahead, toward the landing spot, as Arc flew it
			local ahead = vector.create(b.pos.x - a.pos.x, 0, b.pos.z - a.pos.z)
			local far = vector.magnitude(ahead)
			ahead = if far > 1e-6 then ahead / far else vector.create(1, 0, 0)
			local tf = e.tf or 0
			table.insert(track, {
				kind = e.kind,
				move = #moves,
				from = T,
				to = L,
				edge = e.e1 or a.pos,
				dir = if D > 1e-6 and vector.dot(across, ahead) > 0 then across / D else ahead,
				dh = dh,
				gap = e.gap,
				airtime = tf,
				speed = if tf > 0 then D / tf else 0,
				cap = e.cap,
				ledge = e.ledge,
				clear = clear,
				fromRef = a.ref,
				toRef = b.ref,
			})
		end
	end
	for _, mv in moves do
		mv.studs = round1(mv.studs)
	end
	return moves, leaves, track
end

-- The hardest jump or drop (highest percent), and every hard one.
function Route.hardest(moves: { Move }): (Move?, { Move })
	local hardest: Move? = nil
	local hard: { Move } = {}
	for _, mv in moves do
		if mv.kind == "jump" or mv.kind == "drop" then
			if hardest == nil or (mv.percent or 0) > (hardest.percent or 0) then
				hardest = mv
			end
			if mv.band == "hard" then
				table.insert(hard, mv)
			end
		end
	end
	return hardest, hard
end

-- A failed candidate as a blocker sentence.
function Route.blocker(world: World, m: Mover, scan: Scan, edge: Edge, why: Why): Blocker
	local A = Route.name(world, scan.spots[edge.from].ref)
	local B = Route.name(world, scan.spots[edge.to].ref)
	local reason
	if why.kind == "far" and why.under ~= nil then
		reason = string.format(
			"%s -> %s is %.1f studs across, and under %s (a jump cut short at %.1f up) the real limit is %.1f: %d%%",
			A,
			B,
			why.gap or 0,
			Route.name(world, why.under),
			why.cap or 0,
			why.limit or 0,
			math.round(why.percent or 0)
		)
	elseif why.kind == "far" then
		reason = string.format(
			"%s -> %s is %.1f studs across, the real limit is %.1f (%.1f is safe): %d%%",
			A,
			B,
			why.gap or 0,
			why.limit or 0,
			Physics.crewLine(m, why.dh or 0) or 0,
			math.round(why.percent or 0)
		)
	elseif why.kind == "high" then
		-- the limit of the landing edge's shape (F15), and what the shape is when that says why
		local shape = ""
		if why.ledge == "thin" then
			shape = " (a thin slab, climbed by its edge)"
		elseif why.ledge == "other" then
			shape = " (an edge of this shape isn't climbed)"
		end
		reason = string.format("%s -> %s is %.1f studs up, the highest ledge is %.1f%s", A, B, why.dh or 0, why.limit or Physics.realRise(m), shape)
	elseif why.kind == "blocked" then
		reason = string.format("%s -> %s: the jump is blocked by %s", A, B, Route.name(world, why.by))
	elseif why.kind == "nojump" then
		reason = string.format(
			"%s -> %s is %.1f studs across and %.1f up, and the character can't jump (its jump height is 0)",
			A,
			B,
			why.gap or 0,
			why.dh or 0
		)
	else
		reason = string.format("%s -> %s: the jump passes through the hazard %s", A, B, Route.name(world, why.by))
	end
	return {
		from = A,
		to = B,
		reason = reason,
		from_at = at(scan.spots[edge.from].pos),
		to_at = at(scan.spots[edge.to].pos),
		gap = if why.gap then round1(why.gap) else nil,
		dh = if why.dh then round1(why.dh) else nil,
		limit = if why.limit then round1(why.limit) else nil,
		percent = if why.percent then math.round(why.percent) else nil,
	}
end

function Route.summary(r: Result): string
	if r.stopped == "time" then
		local a = r.stats.area
		local after = string.format("%.1f s", r.stats.ms / 1000)
		local area = string.format("searched %.0f x %.0f studs", a[3] - a[1], a[4] - a[2])
		if r.blocker then
			-- the course-first pass found no route on the course; the full pass ran out of time off it
			return string.format(
				"Not reachable on the course (plan only): %s. A way off the course wasn't searched to the end "
					.. "(stopped after %s, %s).",
				r.blocker.reason,
				after,
				area
			)
		end
		return string.format("Stopped after %s without finding a route (%s).", after, area)
	end
	local s
	if r.reachable then
		local jumps, climbs, swims = 0, 0, 0
		for _, mv in r.moves do
			if mv.kind == "jump" then
				jumps += 1
			elseif mv.kind == "climb" then
				climbs += 1
			elseif mv.kind == "swim" then
				swims += 1
			end
		end
		local also = if climbs == 0 then "" elseif climbs == 1 then ", 1 climb" else string.format(", %d climbs", climbs)
		also ..= if swims == 0 then "" elseif swims == 1 then ", 1 swim" else string.format(", %d swims", swims)
		local hm = r.hardest
		if jumps == 0 or hm == nil then
			s = string.format("Reachable (plan only): %d moves, no jumps%s.", #r.moves, also)
		else
			s = string.format(
				"Reachable (plan only): %d moves, %d jumps%s, hardest %s -> %s (%.1f of %.1f studs, %d%%, %s).",
				#r.moves,
				jumps,
				also,
				hm.from,
				hm.to,
				hm.studs,
				hm.limit or 0,
				hm.percent or 0,
				hm.band or "safe"
			)
		end
	else
		s = string.format("Not reachable (plan only): %s.", if r.blocker then r.blocker.reason else "no route")
	end
	local k = #r.off_course
	if k > 0 then
		local reasons = {}
		for _, oc in r.off_course do
			table.insert(reasons, oc.reason)
		end
		s ..= string.format(" Leaves the course %d %s: %s.", k, if k == 1 then "time" else "times", table.concat(reasons, "; "))
	end
	if #r.unjudged > 0 then
		s ..= string.format(" Not judged in Edit mode: %s.", table.concat(r.unjudged, ", "))
	end
	return s
end

return Route
