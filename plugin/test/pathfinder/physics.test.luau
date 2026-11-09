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

H.done()
