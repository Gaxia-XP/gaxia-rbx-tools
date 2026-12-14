--!strict
-- A run that goes on (M2b design, section 5): what a followed run has learned (the moves that failed and their
-- tries, the parts that hurt it, its deaths, its new plans) and what it does next after each thing that happens.
-- Plain Luau, no engine calls: the host (Client.luau) reads the character and does what the verdict says.
--
-- A jump, drop or climb is known by the two floors it joins and its kind; a walk or a swim (or a move whose
-- floors have no ref) by its spot, within NEAR studs. A move that has failed TRIES times is left out of the next
-- plans (Run.avoid) when it has its floors, and ends the run when it hasn't (a walk can't be left out).
local Route = require("../pathfinder/Route")

local Run = {}

Run.CAPS = { plans = 8, deaths = 3, tries = 3 }
Run.WINDOW = 0.6 -- seconds: a touch that began this long before health dropped is blamed (a server's kill is seen
-- 0.19 to 0.30 s after the touch began, measured in PF-Bench)
Run.NEAR = 2 -- studs: two walks (or refless moves) that failed this close are one

export type Key = { kind: string, from: any?, to: any?, at: vector }
export type Cause = "touch" | "fall" | "none"
export type Verdict = { act: "plan" | "next" | "respawn" | "end", reason: string?, detail: string? }
export type Fields = {
	deaths: { { at: { number }, part: string?, move: string? } },
	replans: { { reason: string } },
	learned: { { part: string, did: string } },
	retries: { { move: string, tries: number } },
	clean: boolean,
	why: { string },
	notes: { string },
}
type Tries = { key: Key, n: number, done: boolean }
export type Run = {
	goals: number,
	goal: number,
	name: (any) -> string,
	plans: number,
	moves: { Tries },
	deaths: { { at: { number }, part: string?, move: string? } },
	replans: { { reason: string } },
	learned: { any },
	did: { [any]: string },
	flags: { string },
	notes: { string },
}

local SPANNING = { jump = true, drop = true, climb = true }
local ORDER = { "WalkSpeed", "JumpPower", "JumpHeight", "UseJumpPower", "HipHeight", "BodyHeightScale", "BodyWidthScale", "BodyDepthScale", "HeadScale", "Gravity" }

local function round1(x: number): number
	return math.round(x * 10) / 10
end

local function spot(p: vector): { number }
	return { round1(p.x), round1(p.y), round1(p.z) }
end

local function hasRefs(k: Key): boolean
	return k.from ~= nil and k.to ~= nil
end

local function nameOf(r: Run, k: Key): string
	if hasRefs(k) then
		return r.name(k.from) .. " -> " .. r.name(k.to)
	end
	return string.format("the %s at %.1f, %.1f, %.1f", k.kind, k.at.x, k.at.y, k.at.z)
end

function Run.new(goals: number, name: ((any) -> string)?): Run
	return {
		goals = goals,
		goal = 1,
		name = name or function(x: any): string
			return if type(x) == "table" and type(x.name) == "string" then x.name else tostring(x)
		end,
		plans = 0,
		moves = {},
		deaths = {},
		replans = {},
		learned = {},
		did = {},
		flags = {},
		notes = {},
	}
end

-- The key of the segment a drive ended on, at the spot it ended.
function Run.keyOf(seg: Route.Segment, at: vector): Key
	return { kind = seg.kind, from = seg.fromRef, to = seg.toRef, at = at }
end

-- One move? Same kind and, when both know their two floors, the same floors; else spots within NEAR.
function Run.same(a: Key, b: Key): boolean
	if a.kind ~= b.kind then
		return false
	end
	if hasRefs(a) and hasRefs(b) then
		return a.from == b.from and a.to == b.to
	end
	return vector.magnitude(a.at - b.at) <= Run.NEAR
end

local function entry(r: Run, key: Key): Tries
	for _, t in r.moves do
		if Run.same(t.key, key) then
			return t
		end
	end
	local t: Tries = { key = key, n = 0, done = false }
	table.insert(r.moves, t)
	return t
end

-- A new plan, counted against the cap.
local function replan(r: Run, reason: string): Verdict
	r.plans += 1
	if r.plans > Run.CAPS.plans then
		local numbers = string.find(reason, "^numbers changed") ~= nil
		return {
			act = "end",
			reason = "cap_plans",
			detail = if numbers
				then string.format("the numbers kept changing (%d new plans)", Run.CAPS.plans)
				else string.format("%d new plans did not get there", Run.CAPS.plans),
		}
	end
	table.insert(r.replans, { reason = reason })
	return { act = "plan" }
end

local function learn(r: Run, parts: { any }, did: string)
	for _, p in parts do
		if r.did[p] == nil then
			table.insert(r.learned, p)
		end
		-- killed wins over hurt
		if r.did[p] ~= "killed" then
			r.did[p] = did
		end
	end
end

-- A drive ended `fell` or `stuck` on `key`, the body alive.
function Run.failed(r: Run, key: Key, result: "fell" | "stuck"): Verdict
	local t = entry(r, key)
	t.n += 1
	t.done = false
	if t.n >= Run.CAPS.tries and not (SPANNING[key.kind] and hasRefs(key)) then
		local walk = key.kind == "walk" or key.kind == "swim"
		return {
			act = "end",
			reason = if walk then "walk_failed" else "move_failed",
			detail = string.format("%s failed %d times (%s)", nameOf(r, t.key), t.n, result),
		}
	end
	return replan(r, string.format("%s at %.1f, %.1f, %.1f", result, key.at.x, key.at.y, key.at.z))
end

-- A segment was completed: a move that failed before is no longer one the run never completed.
function Run.done(r: Run, key: Key)
	for _, t in r.moves do
		if Run.same(t.key, key) then
			t.done = true
		end
	end
end

-- The character's numbers changed (Run.differs' list).
function Run.changed(r: Run, what: { string }): Verdict
	return replan(r, "numbers changed: " .. table.concat(what, ", "))
end

-- The character died: on `key` (when it was on a move), at `at`, blamed on `parts` (Run.blame).
function Run.died(r: Run, key: Key?, at: vector, parts: { any }, cause: Cause, fall: number): Verdict
	if key then
		local t = entry(r, key)
		t.n += 1
		t.done = false
	end
	if cause == "touch" then
		learn(r, parts, "killed")
	elseif cause == "fall" then
		table.insert(r.notes, string.format("Died landing a drop of %.1f studs.", fall))
	else
		table.insert(r.notes, string.format("Died at %.1f, %.1f, %.1f, cause not found.", at.x, at.y, at.z))
	end
	table.insert(r.deaths, {
		at = spot(at),
		part = if cause == "touch" and parts[1] ~= nil then r.name(parts[1]) else nil,
		move = if key then nameOf(r, key) else nil,
	})
	if #r.deaths >= Run.CAPS.deaths then
		return { act = "end", reason = "cap_deaths", detail = string.format("died %d times", #r.deaths) }
	end
	return { act = "respawn" }
end

-- After a death: the new character came (ok) or not within the wait.
function Run.respawned(r: Run, ok: boolean): Verdict
	if not ok then
		return { act = "end", reason = "died", detail = "no new character came after the death" }
	end
	return replan(r, "respawned")
end

-- Health dropped and the body lives: the drive goes on, the parts are learned.
function Run.hurt(r: Run, parts: { any }, cause: Cause, fall: number)
	if cause == "touch" then
		learn(r, parts, "hurt")
	elseif cause == "fall" then
		table.insert(r.notes, string.format("It lost health landing a drop of %.1f studs.", fall))
	else
		table.insert(r.notes, "It lost health, cause not found.")
	end
end

-- Who is to blame for health lost at `now`: the parts whose touch began in the WINDOW seconds before it (not after:
-- a dead body falls apart onto the floor); nothing when the
-- body came down from higher than its own jump (fall damage), or when no touch began then.
function Run.blame(touches: { { part: any, since: number } }, now: number, fall: number, rise: number): ({ any }, Cause)
	if fall > rise then
		return {}, "fall"
	end
	-- a part touched before the window (a floor walked on: each step touches it again) is not blamed
	local before: { [any]: boolean } = {}
	for _, t in touches do
		if t.since < now - Run.WINDOW then
			before[t.part] = true
		end
	end
	local parts: { any } = {}
	for _, t in touches do
		if t.since >= now - Run.WINDOW and t.since <= now and not before[t.part] and not table.find(parts, t.part) then
			table.insert(parts, t.part)
		end
	end
	local cause: Cause = if #parts > 0 then "touch" else "none"
	return parts, cause
end

-- The watched numbers that differ, as "WalkSpeed 16 -> 24", in a fixed order.
function Run.differs(was: { [string]: any }, now: { [string]: any }): { string }
	local out: { string } = {}
	for _, key in ORDER do
		local a, b = was[key], now[key]
		local differ = if type(a) == "number" and type(b) == "number" then math.abs(a - b) > 1e-3 else a ~= b
		if differ then
			local function show(x: any): string
				return if type(x) == "number" then string.format("%g", math.round(x * 100) / 100) else tostring(x)
			end
			table.insert(out, string.format("%s %s -> %s", key, show(a), show(b)))
		end
	end
	return out
end

-- The moves the next plan leaves out: each jump, drop or climb, with its floors, that failed TRIES times.
function Run.avoid(r: Run): { { from: any, to: any, kind: string } }
	local out = {}
	for _, t in r.moves do
		if t.n >= Run.CAPS.tries and SPANNING[t.key.kind] and hasRefs(t.key) then
			table.insert(out, { from = t.key.from, to = t.key.to, kind = t.key.kind })
		end
	end
	return out
end

-- The parts learned so far, for the world's hazards.
function Run.learned(r: Run): { any }
	return r.learned
end

-- A plan that would start on a learned part ends the run (walking off it first is not built).
function Run.startsOn(r: Run, ref: any): Verdict?
	if ref ~= nil and r.did[ref] ~= nil then
		return { act = "end", reason = "on_learned", detail = string.format("it stands on %s, a part learned to %s it", r.name(ref), r.did[ref]) }
	end
	return nil
end

-- Not a clean pass, for this reason (a segment swum or climbed that the plan walked or jumped).
function Run.flag(r: Run, why: string)
	if not table.find(r.flags, why) then
		table.insert(r.flags, why)
	end
end

-- The goal was reached: the next one, or the end.
function Run.reached(r: Run): Verdict
	r.goal += 1
	if r.goal > r.goals then
		return { act = "end", reason = "done" }
	end
	return { act = "next" }
end

-- What the report says of the run.
function Run.fields(r: Run): Fields
	local why: { string } = {}
	local n = #r.deaths
	if n > 0 then
		local part = r.deaths[1].part
		local times = if n == 1 then "once" elseif n == 2 then "twice" else n .. " times"
		table.insert(why, if n == 1 and part then string.format("died once on %s (learned)", part) else "died " .. times)
	end
	local retries = {}
	for _, t in r.moves do
		table.insert(retries, { move = nameOf(r, t.key), tries = t.n })
		if not t.done and SPANNING[t.key.kind] then
			table.insert(why, nameOf(r, t.key) .. " was never completed")
		end
	end
	for _, f in r.flags do
		table.insert(why, f)
	end
	local learned = {}
	for _, p in r.learned do
		table.insert(learned, { part = r.name(p), did = r.did[p] })
	end
	return {
		deaths = r.deaths,
		replans = r.replans,
		learned = learned,
		retries = retries,
		clean = #why == 0,
		why = why,
		notes = r.notes,
	}
end

return Run
