--!strict
-- Climbing (M3). A truss is climbed by walking into one of its faces: the Humanoid starts Climbing with its
-- centre up to 1.7 studs before the face and rises at 0.7 x WalkSpeed (F5, F19: 0.70 at WalkSpeed 10, 16, 24
-- and 32). It always climbs to the truss's top: there, with the move still pointing through the truss, it
-- steps onto a floor behind it whose top is up to 2 studs over the truss's top, or stands on the truss's own
-- top; a lower floor behind it is dropped onto from the top (F19). So a climb is an edge from a floor spot in
-- front of a face to a spot on top of the truss or just behind and over it, with the straight line between the
-- two passing through the truss; what lies lower is an ordinary walk, jump or drop from the top. There is no
-- climb down: with the move pointing off its top the body walks off and falls, which is a drop (F19).
local World = require("./World")
local Surfaces = require("./Surfaces")
local Graph = require("./Graph")
local Mover = require("./Mover")

type World = World.World
type Climbable = World.Climbable
type Edge = Graph.Edge
type Mover = Mover.Mover

local Climb = {}

Climb.NEAR = 1.75 -- Climbing begins with the centre this far before a face, or nearer (F19: 0.7 to 1.7)
Climb.OVER = 2 -- a floor this far over the climbable's top is still stepped onto (F19: 2, not 3)
Climb.BEHIND = 1.25 -- ... when its spot lies this near the climbable, flat: a floor that begins at the truss. (F19
-- crossed a gap of 2 behind it too, by a hop: that is planned as a jump from the truss's top)
Climb.FOOT = 2 -- the climbable's foot may hang this far over the floor (a pick: a first rung 2.5 up was climbed, F5)

function Climb.speed(m: Mover): number
	return 0.7 * m.walkSpeed
end

-- The flat distance from p to the climbable's footprint (0 over it).
local function away(c: Climbable, p: vector): number
	local dx = math.max(c.min.x - p.x, 0, p.x - c.max.x)
	local dz = math.max(c.min.z - p.z, 0, p.z - c.max.z)
	return math.sqrt(dx * dx + dz * dz)
end

-- Does the flat segment a -> b pass through the footprint?
local function through(c: Climbable, a: vector, b: vector): boolean
	local t0, t1 = 0, 1
	local function clip(p: number, d: number, lo: number, hi: number): boolean
		if math.abs(d) < 1e-9 then
			return p >= lo and p <= hi
		end
		local u, w = (lo - p) / d, (hi - p) / d
		t0, t1 = math.max(t0, math.min(u, w)), math.min(t1, math.max(u, w))
		return t0 <= t1
	end
	return clip(a.x, b.x - a.x, c.min.x, c.max.x) and clip(a.z, b.z - a.z, c.min.z, c.max.z)
end

-- The climbables a body standing at p can walk into: a face within NEAR, a foot low enough, a top worth it.
-- ponytail: every climbable is tried for every spot the search expands; index them by column if a place
-- with thousands of trusses plans slowly.
function Climb.near(world: World, m: Mover, p: vector): { Climbable }
	local out = {}
	for _, c in world:climbs() do
		local d = away(c, p)
		if d > 0 and d <= Climb.NEAR and c.min.y <= p.y + Climb.FOOT and c.max.y > p.y + m.stepHeight then
			table.insert(out, c)
		end
	end
	return out
end

-- The climbs from a spot (cached like its jumps): verified edges to the nearest spot of each region at a truss's
-- top, on the course and off it apart (the truss's own top may lie off the course when the floor behind it
-- does not). The search prices them; a top that can be walked to as well is still offered.
function Climb.from(g: Graph.Graph, world: World, id: number): { Edge }
	local cached = g.climbs[id]
	if cached then
		return cached
	end
	local out: { Edge } = {}
	g.climbs[id] = out
	local scan, m = g.scan, g.m
	local a = scan.spots[id]
	if a.water then
		return out -- a truss is not climbed out of the water (not measured)
	end
	local cell = scan.area.cell
	local body = vector.create(m.bodyWidth, m.bodyHeight - m.bodyBottom, m.bodyWidth)
	for _, c in Climb.near(world, m, a.pos) do
		-- where the body climbs: in front of the face, half its width (and a little) out from the footprint
		local fx, fz = math.clamp(a.pos.x, c.min.x, c.max.x), math.clamp(a.pos.z, c.min.z, c.max.z)
		local d = away(c, a.pos)
		local out1 = vector.create((a.pos.x - fx) / d, 0, (a.pos.z - fz) / d)
		local stand = vector.create(fx, a.pos.y, fz) + out1 * (m.bodyWidth / 2 + 0.1)
		local found: { [number]: { id: number, dist: number } } = {} -- by region, and on the course or off it
		local c0, c1 = math.floor((c.min.x - Climb.BEHIND) / cell), math.floor((c.max.x + Climb.BEHIND) / cell)
		local r0, r1 = math.floor((c.min.z - Climb.BEHIND) / cell), math.floor((c.max.z + Climb.BEHIND) / cell)
		for col = c0, c1 do
			for row = r0, r1 do
				local column = scan.columns[Surfaces.key(col, row)]
				for _, j in column or ({} :: { number }) do
					local b = scan.spots[j]
					local dh = b.pos.y - a.pos.y
					local key = Graph.region(g, j) * 2 + (if b.course then 1 else 0)
					local dist = away(c, b.pos)
					if
						dh > m.stepHeight
						and not b.water
						and b.pos.y >= c.max.y - 0.3
						and b.pos.y <= c.max.y + Climb.OVER + 0.05
						and dist <= Climb.BEHIND
						and (found[key] == nil or dist < found[key].dist)
						and through(c, a.pos, b.pos)
					then
						found[key] = { id = j, dist = dist }
					end
				end
			end
		end
		for _, f in found do
			local b = scan.spots[f.id]
			local dh = b.pos.y - a.pos.y
			-- nothing over the body on its way up, and no hazard beside it
			local feet = vector.create(stand.x, a.pos.y + (m.bodyBottom + m.bodyHeight) / 2, stand.z)
			local column = vector.create(stand.x, a.pos.y + (dh + m.bodyHeight) / 2, stand.z)
			if
				world:sweep(feet, body, vector.create(0, dh, 0), { c.ref }) == nil
				and world:hazardAt(column, vector.create(m.bodyWidth, dh + m.bodyHeight, m.bodyWidth)) == nil
			then
				local flat = vector.magnitude(vector.create(b.pos.x - a.pos.x, 0, b.pos.z - a.pos.z))
				table.insert(out, {
					from = id,
					to = f.id,
					kind = "climb",
					cost = flat / m.walkSpeed + dh / Climb.speed(m),
					verified = true,
					dh = dh,
					on = c.ref,
				})
			end
		end
	end
	return out
end

return Climb
