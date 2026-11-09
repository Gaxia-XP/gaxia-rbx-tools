--!strict
-- Jump math and the jump bands (spec 8.2), from the character's own numbers.
-- A jump starts with vertical speed v0 (jumpSpeed, or 0 for a walk-off drop) and runs at walkSpeed.
-- The real limit (100 %) is the centre's travel plus the measured overhang, edge to edge; the Crew line
-- is 80 % of the centre's travel. safe <= Crew line < hard <= real limit < impossible.
local Physics = {}

-- The numbers Physics reads. Mover.Mover has all of them (types are structural, so no require).
type M = { walkSpeed: number, jumpSpeed: number, gravity: number, overhang: number, ledgeBonus: number }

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

-- The highest ledge the real character lands: the apex plus the measured ledge bonus.
function Physics.realRise(m: M, v0: number?): number
	return Physics.rise(m, v0) + m.ledgeBonus
end

-- The widest gap the real character clears, edge to edge; nil above the real rise.
-- Between the apex and the real rise (the ledge zone) the time is the apex time v0 / g.
function Physics.realLimit(m: M, dh: number, v0: number?): number?
	local v = v0 or m.jumpSpeed
	if dh > Physics.realRise(m, v) then
		return nil
	end
	local t = Physics.airtime(m, dh, v) or v / m.gravity
	return m.walkSpeed * t + m.overhang
end

-- Crew's safe line: 80 % of the centre's travel; nil when the jump can't reach dh.
function Physics.crewLine(m: M, dh: number, v0: number?): number?
	local d = Physics.travel(m, dh, v0)
	return if d then 0.8 * d else nil
end

-- The band of a jump `gap` across (edge to edge) and `dh` up, and how close it comes to the limit in percent.
function Physics.band(m: M, gap: number, dh: number, v0: number?): (Band, number)
	local v = v0 or m.jumpSpeed
	local realRise = Physics.realRise(m, v)
	local limit = Physics.realLimit(m, dh, v)
	local percent
	if limit then
		percent = 100 * math.max(gap / limit, if dh > 0 then dh / realRise else 0)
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
