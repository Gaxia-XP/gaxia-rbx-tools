-- Jump math and bands (Physics.luau) with the test mover: overhang 1.5, ledge bonus 0.5, defaults otherwise.
local H = require("./harness")
local Mover = require("../../pathfinder/Mover")
local Physics = require("../../pathfinder/Physics")
local check, near = H.check, H.near

local m = Mover.new({ overhang = 1.5, ledgeBonus = 0.5, bodyWidth = 2, bodyBottom = 2, bodyHeight = 5, stepHeight = 2 })

check("jump speed from JumpHeight 7.2", near(m.jumpSpeed, 53.153), m.jumpSpeed)
check("rise", near(Physics.rise(m), 7.2), Physics.rise(m))
check("rise of a drop is 0", near(Physics.rise(m, 0), 0), Physics.rise(m, 0))
check("airtime flat", near(Physics.airtime(m, 0), 0.5418, 0.0005), Physics.airtime(m, 0))
check("travel flat", near(Physics.travel(m, 0), 8.669), Physics.travel(m, 0))
check("travel 4 up", near(Physics.travel(m, 4), 7.224), Physics.travel(m, 4))
check("travel 10 down", near(Physics.travel(m, -10), 11.034), Physics.travel(m, -10))
check("travel 10 down from a walk-off (v0 = 0)", near(Physics.travel(m, -10, 0), 5.108), Physics.travel(m, -10, 0))
check("real limit flat", near(Physics.realLimit(m, 0), 10.169), Physics.realLimit(m, 0))
check("crew line flat", near(Physics.crewLine(m, 0), 6.935), Physics.crewLine(m, 0))

-- above the rise, below rise + ledge bonus: the ledge zone
check("no airtime above the rise", Physics.airtime(m, 7.5) == nil, Physics.airtime(m, 7.5))
check("no travel above the rise", Physics.travel(m, 7.5) == nil)
check("no crew line above the rise", Physics.crewLine(m, 7.5) == nil)
check("real limit in the ledge zone uses the apex time", near(Physics.realLimit(m, 7.5), 5.835), Physics.realLimit(m, 7.5))
check("real rise", near(Physics.realRise(m), 7.7), Physics.realRise(m))
check("no real limit above the real rise", Physics.realLimit(m, 8.0) == nil)

-- a jump under a ceiling (F12): the rise stops at the clearance `cap`, the body bounces down at 0.4 of the speed
-- it hit with and keeps 0.125 of its horizontal speed, which builds up again at the air acceleration
check("capped airtime, cap 5.4: 0.322 s", near(Physics.airtimeCapped(m, 0, 5.4), 0.3221, 0.001), Physics.airtimeCapped(m, 0, 5.4))
check("a cap at or over the rise is the plain jump", near(Physics.airtimeCapped(m, 0, 7.2), Physics.airtime(m, 0), 1e-6) and near(Physics.airtimeCapped(m, 0, 9), Physics.airtime(m, 0), 1e-6))
check("no capped airtime to a landing above the cap", Physics.airtimeCapped(m, 6, 5.4) == nil)
check("capped limit, cap 5.4: 3.92 studs edge to edge", near(Physics.realLimitCapped(m, 0, 5.4), 3.923, 0.01), Physics.realLimitCapped(m, 0, 5.4))
check("a cap over the rise leaves the plain limit", near(Physics.realLimitCapped(m, 0, 9), Physics.realLimit(m, 0), 1e-6))
check("no capped limit to a landing above the cap", Physics.realLimitCapped(m, 6, 5.4) == nil)
-- against F12's measurements (R15, WalkSpeed 16, JumpPower 50): airtime within 0.03 s, and the centre's travel
-- never over the shortest measured one and at least 0.8 of it
do
	local jp = Mover.new({ useJumpPower = true, jumpPower = 50 })
	for _, row in { { 4.78, 0.27, 3.88 }, { 3.50, 0.20, 2.52 }, { 2.55, 0.14, 1.81 } } do
		local cap, air, travel = row[1], row[2], row[3]
		local t = Physics.airtimeCapped(jp, 0, cap)
		check(`F12, clearance {cap}: airtime {air}`, t ~= nil and math.abs(t - air) <= 0.03, t)
		local d = Physics.travelCapped(jp, 0, cap)
		check(`F12, clearance {cap}: travel between 0.8 x and 1 x {travel}`, d ~= nil and d <= travel and d >= 0.8 * travel, d)
	end
end

local function band(gap: number, dh: number, v0: number?): (string, number)
	local b, pct = Physics.band(m, gap, dh, v0)
	return b, math.round(pct)
end
local b, p = band(6.0, 0)
check("6.0 flat is safe, 59%", b == "safe" and p == 59, `{b} {p}`)
b, p = band(8.0, 0)
check("8.0 flat is hard, 79%", b == "hard" and p == 79, `{b} {p}`)
b, p = band(10.0, 0)
check("10.0 flat is hard, 98%", b == "hard" and p == 98, `{b} {p}`)
b, p = band(10.3, 0)
check("10.3 flat is impossible, 101%", b == "impossible" and p == 101, `{b} {p}`)
b, p = band(1, 7.5)
check("1 across, 7.5 up is hard, 97%", b == "hard" and p == 97, `{b} {p}`)
b, p = band(1, 8.0)
check("1 across, 8.0 up is impossible, 104%", b == "impossible" and p == 104, `{b} {p}`)
b, p = band(2, 5)
check("2 across, 5 up is safe", b == "safe", `{b} {p}`)
b, p = band(6.935, 0)
check("the crew line itself is safe", b == "safe", `{b} {p}`)

-- a ledge's own bonus (F15): the real rise, the real limit and the band take it in place of the mover's
check("real rise with a bonus of 2", near(Physics.realRise(m, nil, 2), 9.2), Physics.realRise(m, nil, 2))
check("the real limit over the mover's real rise, with that bonus: the apex time", near(Physics.realLimit(m, 8.0, nil, 2), 5.835), Physics.realLimit(m, 8.0, nil, 2))
check("... and none over it", Physics.realLimit(m, 9.3, nil, 2) == nil)
do
	local shape, pct = Physics.band(m, 1, 8.0, nil, 2)
	check("8.0 up with a bonus of 2 is hard, 87% of 9.2", shape == "hard" and math.round(pct) == 87, `{shape} {pct}`)
	shape, pct = Physics.band(m, 1, 8.0)
	check("... and impossible with the mover's own", shape == "impossible", shape)
end
-- the bonus of a landing edge by its shape (F15): a thin slab's grows with its thickness, to 1.2, when it is
-- close; a mover with one ledgeBonus (R6, the test mover) has that one for every shape
do
	local r15 = Mover.new({})
	check("R15, a wall: 1.8", Physics.ledgeBonus(r15, "wall", nil, true) == 1.8)
	check("R15, a close thin slab 1 thick: 2.5 + 1", near(Physics.ledgeBonus(r15, "thin", 1, true), 3.5), Physics.ledgeBonus(r15, "thin", 1, true))
	check("R15, a close thin slab 0.4 thick: 2.5 + 0.4", near(Physics.ledgeBonus(r15, "thin", 0.4, true), 2.9))
	check("R15, a far thin slab: the wall's", Physics.ledgeBonus(r15, "thin", 1, false) == 1.8)
	check("R15, any other edge: 1.2", Physics.ledgeBonus(r15, "other", nil, true) == 1.2 and Physics.ledgeBonus(r15, "other", nil, false) == 1.2)
	check("the test mover has one bonus", Physics.ledgeBonus(m, "thin", 1, true) == 0.5 and Physics.ledgeBonus(m, "other", nil, true) == 0.5)
	check("R6 has one bonus", Physics.ledgeBonus(Mover.new({ rig = "R6" }), "thin", 1, true) == 3.6)
	check("the highest rise of any shape: R15 rise + 2.5 + 1.2", near(Physics.maxRise(r15), Physics.rise(r15) + 3.7), Physics.maxRise(r15))
	check("... and the test mover's real rise", near(Physics.maxRise(m), 7.7), Physics.maxRise(m))
end

H.done()
