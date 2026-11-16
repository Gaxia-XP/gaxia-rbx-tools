--!strict
-- The character model: the place's settings turned into the numbers the planner uses.
-- Rig numbers come from the M0 facts note (docs/superpowers/notes/2026-11-09-pathfinding-facts.md, F3, F4, F11).
local Physics = require("./Physics")

local Mover = {}

export type Rig = "R15" | "R6"
export type Settings = {
	walkSpeed: number?,
	jumpHeight: number?,
	jumpPower: number?,
	useJumpPower: boolean?,
	gravity: number?,
	maxSlope: number?,
	rig: Rig?,
	bodyWidth: number?,
	bodyBottom: number?,
	bodyHeight: number?,
	stepHeight: number?,
	overhang: number?,
	ledgeBonus: number?,
	ledgeThin: number?,
	ledgeOther: number?,
	walkSlope: number?,
	airAccel: number?,
}
export type Mover = {
	walkSpeed: number,
	jumpSpeed: number,
	gravity: number,
	maxSlope: number, -- the walkable limit: min(the place's MaxSlopeAngle, walkSlope)
	rig: Rig,
	bodyWidth: number,
	bodyBottom: number,
	bodyHeight: number,
	stepHeight: number,
	overhang: number,
	ledgeBonus: number, -- over the apex: the highest ledge got over (a wall; every shape when the two below are nil)
	ledgeThin: number?, -- ... a thin slab climbed by its edge, plus its thickness (F15)
	ledgeOther: number?, -- ... any other edge, reached from a step back
	airAccel: number,
}
type RigNumbers = {
	bodyWidth: number,
	bodyBottom: number,
	bodyHeight: number,
	stepHeight: number,
	overhang: { at16: number, at24: number },
	ledgeBonus: number,
	ledgeThin: number?,
	ledgeOther: number?,
	walkSlope: number,
}

Mover.DEFAULTS = {
	walkSpeed = 16,
	jumpHeight = 7.2,
	jumpPower = 50,
	useJumpPower = false,
	gravity = 196.2,
	maxSlope = 89,
	airAccel = 100, -- studs/s^2: mid-air speed changes (F3 measured 76 to 146)
}

-- Collision box over the floor (bodyBottom..bodyHeight, bodyWidth square), highest step walked, the edge
-- overhang at WalkSpeed 16 and 24, the ledge bonus over the apex, and the steepest slope walked (F4, F11).
-- The overhang at 24 is F17's: from jumps commanded while the standing signal was true, at WalkSpeed 10 to 32,
-- by each case's earliest take-off: a slope of 0.08 a stud/s picked inside the 0.041 to 0.095 they allow (M0's
-- 4.50 had its take-offs up to 1.69 past the edge, by frame lag). R6 was measured at 16 only and takes R15's
-- slope.
-- R15's ledges were measured by shape (F15): 1.8 for a wall, 2.5 plus its thickness for a thin slab, 1.2 for any
-- other edge. R6 has the one number M0 measured.
Mover.RIGS = {
	R15 = {
		bodyWidth = 2.11,
		bodyBottom = 1.98,
		bodyHeight = 4.0,
		stepHeight = 2.0,
		overhang = { at16 = 2.58, at24 = 3.22 },
		ledgeBonus = 1.8,
		ledgeThin = 2.5,
		ledgeOther = 1.2,
		walkSlope = 65,
	} :: RigNumbers,
	R6 = {
		bodyWidth = 2.0,
		bodyBottom = 2.0,
		bodyHeight = 5.0,
		stepHeight = 2.0,
		overhang = { at16 = 2.08, at24 = 2.72 },
		ledgeBonus = 3.6,
		walkSlope = 65,
	} :: RigNumbers,
}

function Mover.new(s: Settings?): Mover
	local o: Settings = s or {}
	local d = Mover.DEFAULTS
	local rig: Rig = o.rig or "R15"
	local r: RigNumbers = Mover.RIGS[rig]
	local gravity = o.gravity or d.gravity
	local useJumpPower = o.useJumpPower
	if useJumpPower == nil then
		useJumpPower = d.useJumpPower
	end
	-- with UseJumpPower the take-off speed is 1.058 x JumpPower + 0.5 (F13): JumpPower 50 jumps like JumpHeight 7.2
	local power = o.jumpPower or d.jumpPower
	local jumpSpeed = if useJumpPower
		then (if power > 0 then 1.058 * power + 0.5 else 0)
		else math.sqrt(2 * gravity * (o.jumpHeight or d.jumpHeight))
	local walkSpeed = o.walkSpeed or d.walkSpeed
	-- the overhang grows a little with speed (F17: measured from WalkSpeed 10 to 32): the line through its values
	-- at 16 and 24, held at the 32 value above 32 (not measured there: a guess would stretch a fast character's
	-- limit) and followed down under 10 (not measured either: there the line gives less than the 10 value). A
	-- WalkSpeed of 0 or less has none (the line alone would give a character that can't move 1.3 studs).
	local overhang = o.overhang
		or (if walkSpeed > 0 then r.overhang.at16 + (r.overhang.at24 - r.overhang.at16) * (math.min(walkSpeed, 32) - 16) / 8 else 0)
	return {
		walkSpeed = walkSpeed,
		jumpSpeed = jumpSpeed,
		gravity = gravity,
		maxSlope = math.min(o.maxSlope or d.maxSlope, o.walkSlope or r.walkSlope),
		rig = rig,
		bodyWidth = o.bodyWidth or r.bodyWidth,
		bodyBottom = o.bodyBottom or r.bodyBottom,
		bodyHeight = o.bodyHeight or r.bodyHeight,
		stepHeight = o.stepHeight or r.stepHeight,
		overhang = overhang,
		ledgeBonus = o.ledgeBonus or r.ledgeBonus,
		-- a caller that gives one ledgeBonus means one limit for every shape
		ledgeThin = if o.ledgeThin ~= nil then o.ledgeThin elseif o.ledgeBonus == nil then r.ledgeThin else nil,
		ledgeOther = if o.ledgeOther ~= nil then o.ledgeOther elseif o.ledgeBonus == nil then r.ledgeOther else nil,
		airAccel = o.airAccel or d.airAccel,
	}
end

local function round1(x: number): number
	return math.round(x * 10) / 10
end

-- The numbers echoed to the agent in a route's `mover`, to 1 decimal.
function Mover.describe(m: Mover): { [string]: number | string }
	local rise = Physics.rise(m)
	local out: { [string]: number | string } = {
		walk_speed = round1(m.walkSpeed),
		jump_height = round1(rise),
		gravity = round1(m.gravity),
		rig = m.rig,
		real_limit_flat = round1(Physics.realLimit(m, 0) or 0),
		crew_line_flat = round1(Physics.crewLine(m, 0) or 0),
		highest_ledge = round1(Physics.realRise(m)),
		step_height = round1(m.stepHeight),
	}
	-- by shape (F15): a thin slab next to the floor (plus its thickness, to 1.2), a slab 1.2 to 2.75 thick
	local thin, other = m.ledgeThin, m.ledgeOther
	if thin and other then
		out.highest_ledge_thin_slab = round1(rise + thin)
		out.highest_ledge_thick_slab = round1(rise + other)
	end
	return out
end

return Mover
