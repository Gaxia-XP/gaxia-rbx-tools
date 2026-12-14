-- Run (plugin/follower/Run.luau): a run's decisions after each thing that happens (M2b design, section 5's
-- table), its caps, the hazard rule and the honest-pass flags.
local H = require("../pathfinder/harness")
local Run = require("../../follower/Run")
local check = H.check

local A, B, Beam, Floor = { name = "A" }, { name = "B" }, { name = "Beam" }, { name = "Floor" }
local ORIGIN = vector.create(0, 0, 0)
local function k(kind: string, from: any?, to: any?, x: number): Run.Key
	return { kind = kind, from = from, to = to, at = vector.create(x, 0, 0) }
end

-- a move's tries
local r = Run.new(1)
check("1st and 2nd fail: plan again", Run.failed(r, k("jump", A, B, 0), "fell").act == "plan" and Run.failed(r, k("jump", A, B, 0.6), "fell").act == "plan")
check("... not yet left out", #Run.avoid(r) == 0)
check("3rd fail of a jump: plan again, without it", Run.failed(r, k("jump", A, B, 1.1), "fell").act == "plan" and #Run.avoid(r) == 1)
local av = Run.avoid(r)[1]
check("... the jump left out by its floors and kind", av ~= nil and av.from == A and av.to == B and av.kind == "jump")
r = Run.new(1)
Run.failed(r, k("walk", nil, nil, 0), "stuck")
Run.failed(r, k("walk", nil, nil, 1), "stuck")
local v = Run.failed(r, k("walk", nil, nil, 1.9), "stuck")
check("3rd walk fail within 2 studs: end walk_failed", v.act == "end" and v.reason == "walk_failed", v.reason)
check("... a walk is never left out", #Run.avoid(r) == 0)
r = Run.new(1)
Run.failed(r, k("walk", nil, nil, 0), "stuck")
Run.failed(r, k("walk", nil, nil, 5), "stuck")
check("walk fails 5 studs apart are two spots", Run.failed(r, k("walk", nil, nil, 10), "stuck").act == "plan")
r = Run.new(1)
Run.failed(r, k("jump", nil, nil, 0), "fell")
Run.failed(r, k("jump", nil, nil, 30), "fell")
check("refless jumps far apart are two moves", #Run.fields(r).retries == 2, #Run.fields(r).retries) -- Review Focus 1
check("same: one ref missing falls back to the spot", Run.same(k("jump", A, nil, 0), k("jump", A, B, 1)) and not Run.same(k("jump", A, nil, 0), k("jump", A, B, 3)))
check("same: refs differ, near spots: two moves", not Run.same(k("jump", A, B, 0), k("jump", B, A, 0)))
check("same: kinds differ: two moves", not Run.same(k("jump", A, B, 0), k("drop", A, B, 0)))

-- new plans are capped at 8
r = Run.new(1)
local ok = true
for _ = 1, 8 do
	ok = ok and Run.changed(r, { "WalkSpeed 16 -> 20" }).act == "plan"
end
v = Run.changed(r, { "WalkSpeed 20 -> 16" })
check("8 changes: 8 new plans", ok)
check("9th new plan: end cap_plans", v.act == "end" and v.reason == "cap_plans", v.reason) -- Review Focus 2
check("a change is named in the re-plans", string.find(Run.fields(r).replans[1].reason, "numbers changed: WalkSpeed 16 -> 20", 1, true) ~= nil, Run.fields(r).replans[1].reason)
r = Run.new(1)
for _ = 1, 4 do
	Run.changed(r, { "x" })
end
for i = 1, 4 do
	Run.failed(r, k("walk", nil, nil, i * 10), "fell")
end
check("failures and changes share the cap", Run.failed(r, k("walk", nil, nil, 99), "fell").reason == "cap_plans")

-- deaths
r = Run.new(1)
check(
	"deaths 1, 2: respawn; 3: end",
	Run.died(r, nil, ORIGIN, {}, "none", 0).act == "respawn"
		and Run.died(r, nil, ORIGIN, {}, "none", 0).act == "respawn"
		and Run.died(r, nil, ORIGIN, {}, "none", 0).reason == "cap_deaths"
)
check("... with no part: cause not found, nothing learned", #Run.fields(r).learned == 0 and string.find(table.concat(Run.fields(r).notes, " "), "cause not found", 1, true) ~= nil) -- Review Focus 3
check("... and the deaths listed", #Run.fields(r).deaths == 3)
check("no respawn in time: end died", Run.respawned(Run.new(1), false).reason == "died")
r = Run.new(1)
Run.died(r, nil, ORIGIN, {}, "none", 0)
check("a respawn: plan again, counted", Run.respawned(r, true).act == "plan" and #Run.fields(r).replans == 1)

-- the hazard rule
local parts, why = Run.blame({ { part = Floor, since = 1.0 }, { part = Beam, since = 9.85 } }, 10, 0, 7.2)
check("blame: only the touch that began in the window before the drop", why == "touch" and #parts == 1 and parts[1] == Beam)
parts, why = Run.blame({ { part = Beam, since = 9.9 } }, 10, 12, 7.2)
check("blame: a fall higher than the rise is fall damage, nothing learned", why == "fall" and #parts == 0)
parts, why = Run.blame({ { part = Beam, since = 9.5 } }, 10, 0, 7.2)
check("blame: a server's kill seen 0.5 s after the touch began is still blamed (measured 0.19 to 0.30 s in PF-Bench)", why == "touch" and parts[1] == Beam)
parts, why = Run.blame({ { part = Floor, since = 1 }, { part = Floor, since = 9.8 }, { part = Beam, since = 9.9 } }, 10, 0, 7.2)
check("blame: a floor walked on before the window is not blamed when a step touches it again (measured: A learned in 9 of 15 runs)", why == "touch" and #parts == 1 and parts[1] == Beam, #parts)
parts, why = Run.blame({ { part = Floor, since = 1 } }, 10, 0, 7.2)
check("blame: no fresh touch is cause not found", why == "none" and #parts == 0)
parts, why = Run.blame({ { part = Beam, since = 9.9 }, { part = Floor, since = 10.4 } }, 10, 0, 7.2)
check("blame: a touch that began after the health drop is not blamed (a dead body lands on the floor)", why == "touch" and #parts == 1 and parts[1] == Beam)
r = Run.new(1)
Run.hurt(r, {}, "fall", 14.2)
check("hurt by a fall: a note with the drop, nothing learned", #Run.fields(r).learned == 0 and string.find(table.concat(Run.fields(r).notes, " "), "lost health landing a drop of 14.2 studs", 1, true) ~= nil, table.concat(Run.fields(r).notes, " "))
Run.hurt(r, { Beam }, "touch", 0)
check("hurt by a touch: the part learned", #Run.fields(r).learned == 1 and Run.fields(r).learned[1].did == "hurt")
Run.hurt(r, { Beam }, "touch", 0)
check("... once", #Run.fields(r).learned == 1)

-- learned parts
r = Run.new(1)
Run.died(r, nil, ORIGIN, { Beam }, "touch", 0)
check("a plan that starts on a learned part: end on_learned", (Run.startsOn(r, Beam) or {} :: any).reason == "on_learned") -- Review Focus 4
check("... another part: nil", Run.startsOn(r, Floor) == nil)
check("learned: the part and what it did", Run.fields(r).learned[1].part == "Beam" and Run.fields(r).learned[1].did == "killed", Run.fields(r).learned[1] and Run.fields(r).learned[1].part)
check("learned parts for the world", #Run.learned(r) == 1 and Run.learned(r)[1] == Beam)

-- numbers
check("differs: names each changed number", table.concat(Run.differs({ WalkSpeed = 16, Gravity = 196.2 }, { WalkSpeed = 24, Gravity = 196.2 }), ";") == "WalkSpeed 16 -> 24")
check("differs: a tiny drift is no change", #Run.differs({ WalkSpeed = 16 }, { WalkSpeed = 16.0001 }) == 0)
check("differs: a boolean", Run.differs({ UseJumpPower = true }, { UseJumpPower = false })[1] == "UseJumpPower true -> false")

-- the honest pass
r = Run.new(1)
Run.failed(r, k("jump", A, B, 0), "fell")
check("a failed move never done: not clean", Run.fields(r).clean == false)
check("... and why", string.find(table.concat(Run.fields(r).why, " "), "A -> B was never completed", 1, true) ~= nil, table.concat(Run.fields(r).why, " "))
Run.done(r, k("jump", A, B, 0.4))
check("... done later: clean again", Run.fields(r).clean == true)
r = Run.new(1)
Run.flag(r, "A -> B was swum, not jumped")
check("a flag: not clean, with its words", not Run.fields(r).clean and Run.fields(r).why[1] == "A -> B was swum, not jumped")
r = Run.new(1)
Run.died(r, nil, ORIGIN, { Beam }, "touch", 0)
check("a death: not clean", not Run.fields(r).clean and string.find(table.concat(Run.fields(r).why, " "), "died once on Beam (learned)", 1, true) ~= nil, table.concat(Run.fields(r).why, " "))

-- goals
r = Run.new(3)
check("reached: next, next, then end done", Run.reached(r).act == "next" and Run.reached(r).act == "next" and Run.reached(r).reason == "done")

H.done()
