--!strict
-- A followed run's report: one plain sentence first, then small structured details (design 7). It is built
-- from the plan (Route.Result), the follower's outcome and its log, and holds no vectors.
local Route = require("../pathfinder/Route")
local Follow = require("./Follow")
local Run = require("./Run")

local Report = {}

-- The character's numbers the plan used, and the same read again when the run ended.
export type Numbers = { walk_speed: number, jump_height: number, gravity: number, rig: string }

local MAX_MOVES = 60

local function round1(x: number): number
	return math.round(x * 10) / 10
end

local function spot(p: vector): { number }
	return { round1(p.x), round1(p.y), round1(p.z) }
end

-- A move in the words of the plan's own summary: "A -> B (jump, 9.2 of 10.1 studs, 91%)" or "A -> B (walk)".
local function named(mv: Route.Move): string
	if mv.kind == "walk" then
		return string.format("%s -> %s (walk)", mv.from, mv.to)
	elseif mv.kind == "swim" then
		return string.format("%s -> %s (swim, %.1f studs)", mv.from, mv.to, mv.studs)
	elseif mv.kind == "climb" then
		return string.format("%s -> %s (climb, %.1f studs up %s)", mv.from, mv.to, mv.studs, mv.on or "a truss")
	end
	return string.format("%s -> %s (%s, %.1f of %.1f studs, %d%%)", mv.from, mv.to, mv.kind, mv.studs, mv.limit or 0, mv.percent or 0)
end

-- What the plan said of the route: its moves, its jumps, the hardest one.
local function routeText(plan: Route.Result): string
	local jumps, climbs, swims = 0, 0, 0
	for _, mv in plan.moves do
		if mv.kind == "jump" then
			jumps += 1
		elseif mv.kind == "climb" then
			climbs += 1
		elseif mv.kind == "swim" then
			swims += 1
		end
	end
	local also = if climbs == 0 then "" elseif climbs == 1 then ", 1 climb" else string.format(", %d climbs", climbs)
	also ..= if swims == 0 then "" elseif swims == 1 then ", 1 swim" else string.format(", %d swims", swims)
	local hm = plan.hardest
	if jumps == 0 or hm == nil then
		return string.format("%d moves, no jumps%s", #plan.moves, also)
	end
	return string.format(
		"%d moves, %d jumps%s, hardest %s -> %s (%.1f of %.1f studs, %d%%, %s)",
		#plan.moves,
		jumps,
		also,
		hm.from,
		hm.to,
		hm.studs,
		hm.limit or 0,
		hm.percent or 0,
		hm.band or "safe"
	)
end

-- The numbers that differ between the plan's and the run's end, as sentences.
local function changedOf(used: Numbers, now: Numbers): { string }
	local out: { string } = {}
	local function number(label: string, a: number, b: number)
		if math.abs(a - b) > 0.05 then
			table.insert(out, string.format("%s %g -> %g", label, round1(a), round1(b)))
		end
	end
	number("WalkSpeed", used.walk_speed, now.walk_speed)
	number("JumpHeight", used.jump_height, now.jump_height)
	number("Gravity", used.gravity, now.gravity)
	if used.rig ~= now.rig then
		table.insert(out, string.format("Rig %s -> %s", used.rig, now.rig))
	end
	return out
end

local function base(plan: Route.Result?): { [string]: any }
	return {
		plan = if plan then { summary = plan.summary, reachable = plan.reachable } else nil,
		left_course = if plan then plan.off_course else {},
		hazards_on_floors = if plan then plan.hazards_on_floors else {},
		unjudged = if plan then plan.unjudged else {},
		-- what this run could not judge or do: the plan's unjudged things (climbing, moving parts, prompts)
		limits = if plan then table.clone(plan.unjudged) else {},
		changed = {},
	}
end

-- One plan a run drove, and its log (M2b: a run plans again after a failure, a change or a respawn).
export type Leg = { plan: Route.Result, log: { Follow.SegmentLog } }

-- The report of a run the follower made. `time` is the run's seconds; `used` and `now` are the character's
-- numbers at the plan and at the end; `frames` the frame times it ran at (Follow.frames); `earlier` the legs
-- driven before this plan, whose moves come first in the list.
function Report.followed(
	plan: Route.Result,
	outcome: Follow.Outcome,
	log: { Follow.SegmentLog },
	time: number,
	used: Numbers,
	now: Numbers,
	goalName: string,
	frames: { min: number, mean: number, max: number }?,
	earlier: { Leg }?
): { [string]: any }
	local rep = base(plan)
	if frames then
		-- the frames the run was driven at: a jump's take-off can only be as exact as a frame is short
		rep.frame_ms = { min = math.round(frames.min * 1000), mean = math.round(frames.mean * 1000), max = math.round(frames.max * 1000) }
	end
	local reached = outcome.result == "reached"
	rep.reached, rep.followed, rep.time_s = reached, true, round1(time)
	rep.character = used
	rep.changed = changedOf(used, now)

	local legs: { Leg } = table.clone(earlier or {})
	table.insert(legs, { plan = plan, log = log })
	local total = 0
	for _, leg in legs do
		total += #leg.log
	end
	local moves: { { [string]: any } } = {}
	for _, leg in legs do
		for _, entry in leg.log do
			if #moves >= MAX_MOVES then
				break
			end
			local mv = leg.plan.moves[entry.move]
			table.insert(moves, {
				kind = if mv then mv.kind else "walk",
				from = if mv then mv.from else "...",
				to = if mv then mv.to else "...",
				studs = if mv then mv.studs else 0,
				percent = if mv then mv.percent else nil,
				band = if mv then mv.band else nil,
				result = entry.result,
				miss = if entry.miss then round1(entry.miss) else nil,
				-- a jump: the centre's offset past the take-off edge when it jumped (F18 has how far past it a body stands)
				takeoff = if entry.takeoff then math.round(entry.takeoff * 100) / 100 else nil,
				takeoff_speed = if entry.speed then round1(entry.speed) else nil,
				-- a jump or a drop: the rise and length measured on the way (data for M2c)
				rise = if entry.rise then round1(entry.rise) else nil,
				length = if entry.length then round1(entry.length) else nil,
			})
		end
	end
	if total > MAX_MOVES then
		table.insert(moves, { kind = "walk", from = "...", to = string.format("(%d more moves)", total - MAX_MOVES), studs = 0 })
	end
	rep.moves = moves

	local at = spot(outcome.at)
	if reached then
		rep.summary = string.format("Reached %s in %.1f s: %s.", goalName, time, routeText(plan))
		local k = #plan.off_course
		if k > 0 then
			local reasons = {}
			for _, oc in plan.off_course do
				table.insert(reasons, oc.reason)
			end
			rep.summary ..= string.format(" Left the course %d %s: %s.", k, if k == 1 then "time" else "times", table.concat(reasons, "; "))
		end
		return rep
	end
	local last = log[#log]
	local mv = if last and last.result ~= "done" then plan.moves[last.move] else nil
	local where = if mv then "at " .. named(mv) else "before " .. goalName
	rep.summary = string.format(
		"Not reached: %s %s after %.1f s, at %.1f, %.1f, %.1f.",
		outcome.result,
		where,
		time,
		at[1],
		at[2],
		at[3]
	)
	-- a jump the body walked off before it could be commanded: a long frame's doing, not the route's
	local walkedOff = outcome.walkedOff
	if walkedOff then
		rep.summary ..= string.format(
			" It walked off the take-off edge before the jump could be commanded: a frame of %d ms carried it past where it stands.",
			math.round(walkedOff * 1000)
		)
	end
	rep.failed = {
		move = if last and last.result ~= "done" then last.move else nil,
		kind = if mv then mv.kind else nil,
		from = if mv then mv.from else nil,
		to = if mv then mv.to else nil,
		-- a jump, a drop or a climb: its two spots (names can repeat)
		from_at = if mv then mv.from_at else nil,
		to_at = if mv then mv.to_at else nil,
		result = outcome.result,
		at = at,
		detail = outcome.detail,
		takeoff = if last and last.takeoff then math.round(last.takeoff * 100) / 100 else nil,
		walked_off_ms = if walkedOff then math.round(walkedOff * 1000) else nil,
	}
	return rep
end

-- Adds what the run learned and did on its way (M2b: Run.fields) to a report. A pass that is not clean says why
-- in its first sentence; the notes (fall damage, a cause not found) go at the end.
function Report.withRun(rep: { [string]: any }, fields: Run.Fields): { [string]: any }
	rep.deaths, rep.replans, rep.learned, rep.retries, rep.clean = fields.deaths, fields.replans, fields.learned, fields.retries, fields.clean
	local summary: string = rep.summary
	if rep.reached and not fields.clean then
		local at = string.find(summary, " s: ", 1, true)
		if at then
			summary = string.sub(summary, 1, at + 1) .. ", not clean: " .. table.concat(fields.why, "; ") .. string.sub(summary, at + 2)
		end
	end
	if #fields.notes > 0 then
		summary ..= " " .. table.concat(fields.notes, " ")
	end
	rep.summary = summary
	return rep
end

-- The report of a call with a list of goals, from each goal's report in order (the run stops at the first goal
-- not reached): the last report's details, one entry a goal, and one sentence for the whole call.
function Report.goals(reps: { { [string]: any } }, names: { string }): { [string]: any }
	local last: { [string]: any } = reps[#reps] or {}
	local rep: { [string]: any } = table.clone(last)
	local list: { { [string]: any } } = {}
	local n = 0
	local untried = {}
	for i, name in names do
		local r = reps[i]
		if r then
			table.insert(list, { name = name, reached = r.reached == true, summary = r.summary })
			if r.reached == true then
				n += 1
			end
		else
			table.insert(list, { name = name, tried = false })
			table.insert(untried, name)
		end
	end
	rep.goals = list
	rep.reached = n == #names
	if rep.reached then
		rep.summary = string.format("Reached %d of %d goals in %.1f s.", n, #names, tonumber(last.time_s) or 0)
	else
		rep.summary = string.format("Reached %d of %d goals: %s", n, #names, tostring(last.summary))
		if #untried > 0 then
			rep.summary ..= " Not tried: " .. table.concat(untried, ", ") .. "."
		end
	end
	return rep
end

-- What a run tried on its way when its goal was out of reach (design 8.4, trying the unknowns): a prompt it
-- pressed and whether the goal could be reached after, one it could not get to, one that did not fire.
-- `detail`: why it was not reached (the plan's summary, or how the walk to it ended).
export type Tried = {
	what: string,
	how: "prompt" | "ride", -- a ProximityPrompt held, or a moving platform ridden
	result: "pressed" | "rode" | "not fired" | "not reached" | "failed", -- failed: the walk or the ride ended badly
	opened: boolean?,
	detail: string?,
}

-- Adds what was tried to a report: the list, and a sentence for each after the summary.
function Report.withTried(rep: { [string]: any }, tried: { Tried }): { [string]: any }
	if #tried == 0 then
		return rep
	end
	local said = { rep.summary }
	for _, t in tried do
		local kind = if t.how == "ride" then "a moving platform" else "a prompt"
		if t.result == "pressed" or t.result == "rode" then
			local did = if t.result == "rode" then "Rode" else "Pressed"
			local after = if t.opened then "that opened the way" else "the goal stayed out of reach"
			table.insert(said, string.format("%s %s (%s): %s.", did, t.what, kind, after))
		elseif t.result == "not fired" then
			table.insert(said, string.format("%s's prompt did not fire.", t.what))
		elseif t.result == "failed" then
			local what = if t.how == "ride" then "ride on" else "walk to"
			table.insert(said, string.format("The %s %s (%s) ended: %s.", what, t.what, kind, t.detail or "no reason given"))
		else
			table.insert(said, string.format("%s (%s) could not be reached.", t.what, kind))
		end
	end
	rep.tried = tried
	rep.summary = table.concat(said, " ")
	return rep
end

-- The report of a run that was not made, and why.
function Report.notAttempted(
	why: "not_reachable" | "controller" | "no_character" | "goal_not_loaded" | "stopped",
	plan: Route.Result?,
	goalName: string
): { [string]: any }
	local rep = base(plan)
	rep.reached, rep.followed = false, false
	if why == "not_reachable" then
		local blocker = if plan then plan.blocker else nil
		rep.summary = if blocker
			then string.format("Not reachable, so not attempted: %s.", blocker.reason)
			else "Not reachable, so not attempted: " .. (if plan then plan.summary else "no route.")
	elseif why == "stopped" then
		rep.summary = "Not attempted: " .. (if plan then plan.summary else "the plan stopped before it had a route.")
	elseif why == "controller" then
		rep.summary = "Not attempted: unsupported character controller (ControllerManager)."
	elseif why == "no_character" then
		rep.summary = "Not attempted: no character within 15 s."
	else
		rep.summary = string.format("Not attempted: %s isn't loaded on the client (streaming).", goalName)
	end
	return rep
end

return Report
