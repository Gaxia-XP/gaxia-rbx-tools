--!strict
-- Jump math and the jump bands (spec 8.2), from the character's own numbers.
-- A jump starts with vertical speed v0 (jumpSpeed, or 0 for a walk-off drop) and runs at walkSpeed.
-- The real limit (100 %) is the centre's travel plus the measured overhang, edge to edge; the Crew line
-- is 80 % of the centre's travel. safe <= Crew line < hard <= real limit < impossible.
local Physics = {}

-- The numbers Physics reads. Mover.Mover has all of them (types are structural, so no require).
type M = {
	walkSpeed: number,
	jumpSpeed: number,
	gravity: number,
	overhang: number,
	ledgeBonus: number,
	ledgeThin: number?,
	ledgeOther: number?,
	airAccel: number,
}

export type Band = "safe" | "hard" | "impossible"

-- Apex height of a jump: v0^2 / (2g).
function Physics.rise(m: M, v0: number?): number
	local v = v0 or m.jumpSpeed
	return v * v / (2 * m.gravity)
end

-- Time in the air to land dh higher (negative: lower); nil when dh is above the apex.
function Physics.airtime(m: M, dh: number, v0: number?): number?
	local v = v0 or m.jumpSpeed
	local d = v * v - 2 * m.gravity * dh
	if d < 0 then
		return nil
	end
	return (v + math.sqrt(d)) / m.gravity
end

-- How far the centre goes at walkSpeed in that time.
function Physics.travel(m: M, dh: number, v0: number?): number?
	local t = Physics.airtime(m, dh, v0)
	return if t then m.walkSpeed * t else nil
end

-- A landing edge's shape, read above the apex (F14, F15): a thin slab (at most LEDGE_THIN_MAX thick, free air
-- under it) is climbed by its edge, a wall (solid for LEDGE_WALL_MIN or more) is got over, and any other edge
-- traps a character that faces it, so it is reached only from a step back.
export type Ledge = "thin" | "wall" | "other"
Physics.LEDGE_THIN_MAX = 1.2
Physics.LEDGE_WALL_MIN = 2.75
-- A ledge at most LEDGE_CLOSE away (edge to edge) is one the jump rises in front of. An edge that isn't climbed
-- traps a character that faces it from under 1.3 studs (Climbing starts by itself and hangs), so a close one
-- is jumped at from a step back: the take-off LEDGE_STAND or more before its face, with LEDGE_STAND_CLEAR free
-- of it on every side. A farther one is reached in flight.
Physics.LEDGE_CLOSE = 1.5
Physics.LEDGE_STAND = 1.8
Physics.LEDGE_STAND_CLEAR = 1.75

-- The bonus over the apex for a landing edge of that shape (F15); `thick` is a thin slab's thickness. A mover
-- with one ledge number (R6, or one given a ledgeBonus alone) has that one for every shape.
function Physics.ledgeBonus(m: M, shape: Ledge, thick: number?): number
	local thin, other = m.ledgeThin, m.ledgeOther
	if thin == nil or other == nil then
		return m.ledgeBonus
	elseif shape == "thin" then
		return thin + math.min(thick or 0, Physics.LEDGE_THIN_MAX)
	elseif shape == "other" then
		return other
	end
	return m.ledgeBonus
end

-- The highest ledge the real character lands: the apex plus a ledge bonus (the mover's own, a wall's, unless
-- the landing edge's is given).
function Physics.realRise(m: M, v0: number?, bonus: number?): number
	return Physics.rise(m, v0) + (bonus or m.ledgeBonus)
end

-- The highest ledge of any shape: what the candidate search and the scan reach up to.
function Physics.maxRise(m: M, v0: number?): number
	local most = m.ledgeBonus
	if m.ledgeThin and m.ledgeOther then
		most = math.max(most, m.ledgeThin + Physics.LEDGE_THIN_MAX, m.ledgeOther)
	end
	return Physics.rise(m, v0) + most
end

-- The widest gap the real character clears, edge to edge; nil above the real rise.
-- Between the apex and the real rise (the ledge zone) the time is the apex time v0 / g.
function Physics.realLimit(m: M, dh: number, v0: number?, bonus: number?): number?
	local v = v0 or m.jumpSpeed
	if dh > Physics.realRise(m, v, bonus) then
		return nil
	end
	local t = Physics.airtime(m, dh, v) or v / m.gravity
	return m.walkSpeed * t + m.overhang
end

-- A jump under a ceiling (F12). The character jumps at full speed; when its body top meets the ceiling, after a
-- rise of `cap`, the rise stops, the body bounces down at CEILING_BOUNCE of the speed it hit with, and it keeps
-- CEILING_KEEP of its horizontal speed, which then builds up again at the air acceleration.
Physics.CEILING_BOUNCE = 0.4
Physics.CEILING_KEEP = 0.125
Physics.CAPPED_MARGIN = 0.25 -- the body's centre lands this far past the landing edge

-- The time to the ceiling and the fall time after it, to land dh higher; nil when dh is above the cap.
local function cappedTimes(m: M, dh: number, cap: number, v: number): (number?, number?)
	if dh > cap then
		return nil, nil
	end
	local c = math.max(cap, 0)
	local hit = math.sqrt(math.max(0, v * v - 2 * m.gravity * c))
	local down = Physics.CEILING_BOUNCE * hit
	return (v - hit) / m.gravity, (-down + math.sqrt(down * down + 2 * m.gravity * (c - dh))) / m.gravity
end

-- Time in the air under a ceiling that stops the rise at `cap`; the plain airtime when the cap is no lower
-- than the apex.
function Physics.airtimeCapped(m: M, dh: number, cap: number, v0: number?): number?
	local v = v0 or m.jumpSpeed
	if cap >= Physics.rise(m, v) then
		return Physics.airtime(m, dh, v)
	end
	local up, fall = cappedTimes(m, dh, cap, v)
	return if up and fall then up + fall else nil
end

-- How far the centre goes under that ceiling with a running take-off: walkSpeed up to the ceiling, then from
-- CEILING_KEEP of it back toward walkSpeed.
function Physics.travelCapped(m: M, dh: number, cap: number, v0: number?): number?
	local v = v0 or m.jumpSpeed
	if cap >= Physics.rise(m, v) then
		return Physics.travel(m, dh, v)
	end
	local up, fall = cappedTimes(m, dh, cap, v)
	if not up or not fall then
		return nil
	end
	local V = m.walkSpeed
	local kept = Physics.CEILING_KEEP * V
	local ramp = (V - kept) / m.airAccel
	local after = if fall >= ramp
		then kept * ramp + 0.5 * m.airAccel * ramp * ramp + V * (fall - ramp)
		else kept * fall + 0.5 * m.airAccel * fall * fall
	return V * up + after
end

-- The widest gap cleared under that ceiling, edge to edge: the take-off with the centre at the edge, the
-- landing CAPPED_MARGIN past the other one.
function Physics.realLimitCapped(m: M, dh: number, cap: number, v0: number?): number?
	local v = v0 or m.jumpSpeed
	if cap >= Physics.rise(m, v) then
		return Physics.realLimit(m, dh, v)
	end
	local d = Physics.travelCapped(m, dh, cap, v)
	return if d then math.max(0, d - Physics.CAPPED_MARGIN) else nil
end

-- Crew's safe line: 80 % of the centre's travel; nil when the jump can't reach dh.
function Physics.crewLine(m: M, dh: number, v0: number?): number?
	local d = Physics.travel(m, dh, v0)
	return if d then 0.8 * d else nil
end

-- The band of a jump `gap` across (edge to edge) and `dh` up, and how close it comes to the limit in percent.
function Physics.band(m: M, gap: number, dh: number, v0: number?, bonus: number?): (Band, number)
	local v = v0 or m.jumpSpeed
	local realRise = Physics.realRise(m, v, bonus)
	local limit = Physics.realLimit(m, dh, v, bonus)
	local percent
	if limit then
		-- (a limit of 0: a character that can't move. Any gap is past it, 999 %, and no gap is none of it)
		local share = if limit > 0 then gap / limit elseif gap > 0 then 9.99 else 0
		percent = 100 * math.max(share, if dh > 0 then dh / realRise else 0)
	else
		percent = 100 * dh / realRise
	end
	if dh > realRise or limit == nil or gap > limit then
		return "impossible", percent
	end
	local crew = Physics.crewLine(m, dh, v)
	if dh <= 0.8 * Physics.rise(m, v) and crew ~= nil and gap <= crew then
		return "safe", percent
	end
	return "hard", percent
end

return Physics
