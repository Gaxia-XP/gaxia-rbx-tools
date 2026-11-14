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
	ledgeBonus: number,
	airAccel: number,
}
type RigNumbers = {
	bodyWidth: number,
	bodyBottom: number,
	bodyHeight: number,
	stepHeight: number,
	overhang: { at16: number, at24: number },
	ledgeBonus: number,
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
Mover.RIGS = {
	R15 = {
		bodyWidth = 2.11,
		bodyBottom = 1.98,
		bodyHeight = 4.0,
		stepHeight = 2.0,
		overhang = { at16 = 2.58, at24 = 4.50 },
		ledgeBonus = 1.8,
		walkSlope = 65,
	} :: RigNumbers,
	R6 = {
		bodyWidth = 2.0,
		bodyBottom = 2.0,
		bodyHeight = 5.0,
		stepHeight = 2.0,
		overhang = { at16 = 2.08, at24 = 4.00 },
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
	-- the overhang grows with speed (F11): the line through the two measured points, never below 0, and held
	-- at the 24 value above 24 (not measured there: a guess would stretch a fast character's limit)
	local overhang = o.overhang
		or math.max(0, r.overhang.at16 + (r.overhang.at24 - r.overhang.at16) * (math.min(walkSpeed, 24) - 16) / 8)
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
		airAccel = o.airAccel or d.airAccel,
	}
end

local function round1(x: number): number
	return math.round(x * 10) / 10
end

-- The numbers echoed to the agent in a route's `mover`, to 1 decimal.
function Mover.describe(m: Mover): { [string]: number | string }
	return {
		walk_speed = round1(m.walkSpeed),
		jump_height = round1(Physics.rise(m)),
		gravity = round1(m.gravity),
		rig = m.rig,
		real_limit_flat = round1(Physics.realLimit(m, 0) or 0),
		crew_line_flat = round1(Physics.crewLine(m, 0) or 0),
		highest_ledge = round1(Physics.realRise(m)),
		step_height = round1(m.stepHeight),
	}
end

return Mover
