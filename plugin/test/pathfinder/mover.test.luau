-- The character model (Mover.luau): settings, rig numbers from the facts note, the speed-dependent overhang.
local H = require("./harness")
local Mover = require("../../pathfinder/Mover")
local Physics = require("../../pathfinder/Physics")
local check, near = H.check, H.near

local m = Mover.new({ overhang = 1.5, ledgeBonus = 0.5, bodyWidth = 2, bodyBottom = 2, bodyHeight = 5, stepHeight = 2 })

-- the place's settings
local jp = Mover.new({ useJumpPower = true, jumpPower = 50 })
-- F13: with UseJumpPower the take-off speed is 1.058 x JumpPower + 0.5 (JumpPower 50 jumps like JumpHeight 7.2)
check("JumpPower 50 takes off at 53.4", near(jp.jumpSpeed, 53.4), jp.jumpSpeed)
check("JumpPower 50 rises 7.27 (measured 7.27)", near(Physics.rise(jp), 7.267, 0.005), Physics.rise(jp))
for _, row in { { 30, 2.64 }, { 75, 16.25 }, { 100, 28.85 } } do
	local rise = Physics.rise(Mover.new({ useJumpPower = true, jumpPower = row[1] }))
	check(`JumpPower {row[1]} rises {row[2]} (F13), within 1 %`, math.abs(rise - row[2]) <= 0.01 * row[2], rise)
end
check("JumpPower 0 can't jump", Mover.new({ useJumpPower = true, jumpPower = 0 }).jumpSpeed == 0)
check("JumpPower 50 travels 8.709 flat", near(Physics.travel(jp, 0), 8.709), Physics.travel(jp, 0))
check("WalkSpeed 24 travels 13.004 flat", near(Physics.travel(Mover.new({ walkSpeed = 24 }), 0), 13.004))
check("gravity 98.1 travels 12.26 flat", near(Physics.travel(Mover.new({ gravity = 98.1 }), 0), 12.26))

-- describe: the numbers echoed to the agent
local d = Mover.describe(m)
check("describe real limit", d.real_limit_flat == 10.2, d.real_limit_flat)
check("describe crew line", d.crew_line_flat == 6.9, d.crew_line_flat)
check("describe rig", d.rig == "R15", d.rig)
check("describe jump height is the rise", d.jump_height == 7.2, d.jump_height)
check("describe highest ledge is the real rise", d.highest_ledge == 7.7, d.highest_ledge)
check("describe walk speed, gravity, step", d.walk_speed == 16 and d.gravity == 196.2 and d.step_height == 2)

-- rigs (F4, F11)
local r15 = Mover.new({})
check("R15 body from RIGS", r15.bodyWidth == Mover.RIGS.R15.bodyWidth and r15.bodyWidth == 2.11, r15.bodyWidth)
check("R15 body box", r15.bodyBottom == 1.98 and r15.bodyHeight == 4.0 and r15.stepHeight == 2.0 and r15.ledgeBonus == 1.8)
check("R15 overhang at 16", near(r15.overhang, 2.58), r15.overhang)
check("walkable slope is capped at 65 under MaxSlopeAngle 89", r15.maxSlope == 65, r15.maxSlope)
check("air acceleration 100", r15.airAccel == 100, r15.airAccel)
check("R15 real limit flat matches F11's 11.25", near(Physics.realLimit(r15, 0), 11.249), Physics.realLimit(r15, 0))
local fast = Mover.new({ walkSpeed = 24 })
-- F17: jumps taken while the body stands land every time to 15.0 at WalkSpeed 24 and never from 16.6 (M0's 17.5
-- had its take-offs past where the body stands, by frame lag)
check("R15 overhang at 24", near(fast.overhang, 3.22), fast.overhang)
check("R15 real limit at 24 lies between F17's 15.0 (every time) and 16.6 (never)", near(Physics.realLimit(fast, 0), 16.224), Physics.realLimit(fast, 0))
check("R15 overhang at 20 is on the line", near(Mover.new({ walkSpeed = 20 }).overhang, 2.90), Mover.new({ walkSpeed = 20 }).overhang)
check("R15 overhang at 10 is on the line", near(Mover.new({ walkSpeed = 10 }).overhang, 2.10), Mover.new({ walkSpeed = 10 }).overhang)
check("R15 real limit at 10 lies between F17's 7.0 (every time) and 8.2 (never)", near(Physics.realLimit(Mover.new({ walkSpeed = 10 }), 0), 7.518), Physics.realLimit(Mover.new({ walkSpeed = 10 }), 0))
-- a character that can't move reaches nothing (review of the F17 round: the line alone gave it 1.3 studs)
check("WalkSpeed 0: no overhang", Mover.new({ walkSpeed = 0 }).overhang == 0, Mover.new({ walkSpeed = 0 }).overhang)
check("WalkSpeed 0: a flat limit of 0", Physics.realLimit(Mover.new({ walkSpeed = 0 }), 0) == 0, Physics.realLimit(Mover.new({ walkSpeed = 0 }), 0))
-- ... and its percents can be printed (the second check: 100 x gap / 0 was rounded to -9223372036854775808 %)
do
	local still = Mover.new({ walkSpeed = 0 })
	local band, percent = Physics.band(still, 1.2, 0)
	check("WalkSpeed 0: a gap of 1.2 is impossible, at 999 %", band == "impossible" and percent == 999, `{band} {percent}`)
	band, percent = Physics.band(still, 0, 0)
	check("WalkSpeed 0: no gap is 0 % of its limit", percent == 0, `{band} {percent}`)
	band, percent = Physics.band(still, 0, 6)
	check("WalkSpeed 0: a ledge straight up is judged by its rise alone", percent > 0 and percent < 200, `{band} {percent}`)
end
check("R15 overhang at 32, the fastest measured", near(Mover.new({ walkSpeed = 32 }).overhang, 3.86), Mover.new({ walkSpeed = 32 }).overhang)
-- above 32 the line isn't measured (final review I8): the overhang stays at the 32 value, so a fast
-- character's limit isn't stretched by a guess
check("R15 overhang above 32 stays at the 32 value", near(Mover.new({ walkSpeed = 50 }).overhang, 3.86), Mover.new({ walkSpeed = 50 }).overhang)
check("R6 overhang above 32 stays at the 32 value", near(Mover.new({ rig = "R6", walkSpeed = 40 }).overhang, 3.36))
local r6 = Mover.new({ rig = "R6" })
check("R6 rig", r6.rig == "R6" and r6.bodyHeight == 5 and r6.bodyWidth == 2 and r6.ledgeBonus == 3.6)
check("R6 overhang at 16", near(r6.overhang, 2.08), r6.overhang)
check("R6 overhang at 24 (R15's slope: R6 was measured at 16 only)", near(Mover.new({ rig = "R6", walkSpeed = 24 }).overhang, 2.72))

-- explicit numbers win
check("a given overhang stays constant", Mover.new({ overhang = 1.5, walkSpeed = 24 }).overhang == 1.5)
check("a lower MaxSlopeAngle wins", Mover.new({ maxSlope = 30 }).maxSlope == 30)
check("a given walk slope is used", Mover.new({ walkSlope = 50 }).maxSlope == 50)
check("unset body numbers come from the rig", Mover.new({ rig = "R6", bodyWidth = 3 }).bodyHeight == 5)

-- ledges by shape (F15): R15 has the three numbers, R6 and a mover given one ledgeBonus have one
do
	local r15s = Mover.new({})
	check("R15 ledges by shape: wall 1.8, thin 2.5, other 1.2", r15s.ledgeBonus == 1.8 and r15s.ledgeThin == 2.5 and r15s.ledgeOther == 1.2)
	check("R6 has one ledge number", Mover.new({ rig = "R6" }).ledgeThin == nil and Mover.new({ rig = "R6" }).ledgeOther == nil)
	check("a mover given a ledgeBonus has one ledge number", m.ledgeThin == nil and m.ledgeOther == nil)
	check("... unless it is given the others too", Mover.new({ ledgeBonus = 1, ledgeThin = 2, ledgeOther = 0.5 }).ledgeThin == 2)
	local ds = Mover.describe(r15s)
	check("describe names the thin and the thick slab's ledges", ds.highest_ledge == 9 and ds.highest_ledge_thin_slab == 9.7 and ds.highest_ledge_thick_slab == 8.4, `{ds.highest_ledge} {ds.highest_ledge_thin_slab} {ds.highest_ledge_thick_slab}`)
	check("... and only the one when there is one", Mover.describe(m).highest_ledge_thin_slab == nil)
end

H.done()
