--!strict
-- Polls (ModuleScript, server) — AdminPanel
-- One server-wide poll at a time. Each player votes once; counts go to everyone after each vote.

local Host = require(script.Parent.Host)

type Poll = { id: number, counts: { number }, voted: { [number]: boolean } }

local Polls = {}

local current: Poll? = nil
local nextId = 0

--- Set by the Loader: the RemoteEvent clients vote through (pollId, optionIndex).
function Polls.bind(voteRemote: RemoteEvent): ()
	voteRemote.OnServerEvent:Connect(function(player: Player, id: unknown, choice: unknown)
		local poll = current
		if not poll or id ~= poll.id then
			return
		end
		if type(choice) ~= "number" or choice ~= math.floor(choice) or choice < 1 or choice > #poll.counts then
			return
		end
		-- rate: one vote per player per poll
		if poll.voted[player.UserId] then
			return
		end
		poll.voted[player.UserId] = true
		poll.counts[choice] += 1
		Host.push({ kind = "pollCounts", id = poll.id, counts = poll.counts })
	end)
end

--- Shows a poll to everyone for `seconds`; a running poll is replaced. Text must be filtered already.
function Polls.start(question: string, options: { string }, seconds: number): ()
	nextId += 1
	local poll: Poll = { id = nextId, counts = table.create(#options, 0), voted = {} }
	current = poll
	Host.push({ kind = "poll", id = poll.id, question = question, options = options, seconds = seconds })
	task.delay(seconds, function()
		if current == poll then
			current = nil
		end
		Host.push({ kind = "pollEnd", id = poll.id, counts = poll.counts })
	end)
end

return Polls
