--!strict
-- Player (LocalScript) — AdminPanel
-- Runs for every player (the Loader clones it into PlayerGui.AdminPanelPlayer). Draws what staff
-- send to players: announcement banner, countdown, poll, notices, sounds, and the spectate camera.
-- Local code shows a notice with PlayerGui.AdminPanelPlayer.Notice:Fire(text, "info"|"good"|"bad"|"warn").

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local SoundService = game:GetService("SoundService")

local gui = script.Parent :: ScreenGui
local shared = ReplicatedStorage:WaitForChild("AdminPanel")
local ui = script.Parent:WaitForChild("ui")
local Kit = require(ui:WaitForChild("Kit"))
local Theme = require(ui:WaitForChild("Theme"))

local pushRemote = shared:WaitForChild("Push") :: RemoteEvent
local voteRemote = shared:WaitForChild("Vote") :: RemoteEvent
local localPlayer = Players.LocalPlayer

type Payload = { [string]: any }

pcall(Theme.use, shared:GetAttribute("Theme") :: string) -- an unknown name keeps the default look
local stage = Kit.stage(gui)

-- ── Notices: short cards stacked above the bottom centre ─────────────────────────────────

local MAX_NOTICES = 4

local noticeHolder: Frame = Kit.new("Frame", {
	Name = "Notices",
	Size = UDim2.fromOffset(664, 300),
	Position = UDim2.fromOffset(308, 352),
	BackgroundTransparency = 1,
	Parent = stage,
}, {
	Kit.new("UIListLayout", { VerticalAlignment = Enum.VerticalAlignment.Bottom, Padding = UDim.new(0, 10), SortOrder = Enum.SortOrder.LayoutOrder }),
})
local noticeCards: { Frame } = {}
local noticeOrder = 0

local function notice(text: string, level: string?): ()
	local t = Theme.get()
	local color = if level == "good" then t.good elseif level == "bad" then t.bad elseif level == "warn" then t.warn else t.accent
	noticeOrder += 1
	local card = Kit.surface(noticeHolder, { Name = "Notice", Size = UDim2.new(1, 0, 0, 62), LayoutOrder = noticeOrder })
	Kit.new("Frame", { Size = UDim2.fromOffset(14, 14), Position = UDim2.fromOffset(20, 24), BackgroundColor3 = color, BorderSizePixel = 0, Parent = card }, {
		Kit.new("UICorner", { CornerRadius = UDim.new(1, 0) }),
	})
	Kit.label(card, text, 22, { Position = UDim2.fromOffset(48, 0), Size = UDim2.new(1, -64, 1, 0) })
	table.insert(noticeCards, card)
	if #noticeCards > MAX_NOTICES then
		(table.remove(noticeCards, 1) :: Frame):Destroy()
	end
	task.delay(if level == "warn" then 8 else 4.5, function()
		local index = table.find(noticeCards, card)
		if index then
			table.remove(noticeCards, index)
		end
		card:Destroy()
	end)
end

local noticeEvent: BindableEvent = Kit.new("BindableEvent", { Name = "Notice", Parent = gui })
noticeEvent.Event:Connect(notice)

-- ── Announcement banner ────────────────────────────────────────────────

local banner: Frame? = nil

local function announce(payload: Payload): ()
	if banner then
		banner:Destroy()
	end
	local frame = Kit.surface(stage, { Name = "Announce", Size = UDim2.fromOffset(760, 116), Position = UDim2.fromOffset(260, 84), ZIndex = 20 })
	Kit.label(frame, `ANNOUNCEMENT · {payload.from or "staff"}`, 17, { Position = UDim2.fromOffset(24, 10), Size = UDim2.new(1, -48, 0, 26), Dim = true })
	Kit.label(frame, tostring(payload.text), 26, {
		Position = UDim2.fromOffset(24, 38),
		Size = UDim2.new(1, -48, 0, 68),
		TextWrapped = true,
		TextYAlignment = Enum.TextYAlignment.Top,
	})
	banner = frame
	task.delay(tonumber(payload.seconds) or 6, function()
		if banner == frame then
			banner = nil
		end
		frame:Destroy()
	end)
end

-- ── Countdown ─────────────────────────────────────────────────────────

local countdownToken = 0

local function countdown(payload: Payload): ()
	countdownToken += 1
	local token = countdownToken
	local frame = Kit.surface(stage, { Name = "Countdown", Size = UDim2.fromOffset(300, 176), Position = UDim2.fromOffset(490, 216), ZIndex = 20 })
	Kit.label(frame, tostring(payload.title or ""), 22, { Position = UDim2.fromOffset(12, 10), Size = UDim2.new(1, -24, 0, 30), TextXAlignment = Enum.TextXAlignment.Center, Dim = true })
	local number = Kit.label(frame, "", 96, { Position = UDim2.fromOffset(0, 44), Size = UDim2.new(1, 0, 0, 120), TextXAlignment = Enum.TextXAlignment.Center })
	number.TextColor3 = Theme.get().accent
	task.spawn(function()
		for remaining = math.floor(tonumber(payload.seconds) or 10), 0, -1 do
			if token ~= countdownToken then
				break
			end
			number.Text = if remaining > 0 then tostring(remaining) else "GO"
			task.wait(1)
		end
		frame:Destroy()
	end)
end

-- ── Poll ──────────────────────────────────────────────────────────────

type Poll = { id: number, frame: Frame, title: TextLabel, buttons: { TextButton }, options: { string } }

local poll: Poll? = nil

local function closePoll(target: Poll): ()
	target.frame:Destroy()
	if poll == target then
		poll = nil
	end
end

local function showPoll(payload: Payload): ()
	if poll then
		closePoll(poll)
	end
	local options: { string } = payload.options
	local frame = Kit.surface(stage, { Name = "Poll", Size = UDim2.fromOffset(356, 108 + #options * 68), Position = UDim2.fromOffset(900, 180), ZIndex = 20 })
	local title = Kit.label(frame, "POLL", 17, { Position = UDim2.fromOffset(20, 10), Size = UDim2.new(1, -40, 0, 24), Dim = true })
	Kit.label(frame, tostring(payload.question), 22, {
		Position = UDim2.fromOffset(20, 36),
		Size = UDim2.new(1, -40, 0, 56),
		TextWrapped = true,
		TextYAlignment = Enum.TextYAlignment.Top,
	})
	local made: Poll = { id = payload.id, frame = frame, title = title, buttons = {}, options = options }
	local voted = false
	for index, option in options do
		local button: TextButton
		button = Kit.button(frame, option, 22, { Size = UDim2.fromOffset(316, 56), Position = UDim2.fromOffset(20, 100 + (index - 1) * 68) }, function()
			if voted then
				return
			end
			voted = true
			voteRemote:FireServer(made.id, index)
			for _, other in made.buttons do
				if other ~= button then
					Theme.surface(other, Theme.get().muted)
				end
			end
		end)
		table.insert(made.buttons, button)
	end
	poll = made
end

local function pollCounts(payload: Payload, ended: boolean): ()
	local target = poll
	if not target or target.id ~= payload.id then
		return
	end
	for index, button in target.buttons do
		button.Text = `{target.options[index]}  ·  {payload.counts[index] or 0}`
	end
	if ended then
		target.title.Text = "POLL · ended"
		task.delay(6, closePoll, target)
	end
end

-- ── Sound and spectate ─────────────────────────────────────────────────

local function playSound(payload: Payload): ()
	local id = payload.id
	local sound = Instance.new("Sound")
	sound.SoundId = if type(id) == "number" then `rbxassetid://{id}` else tostring(id)
	sound.Parent = SoundService
	sound:Play()
	task.delay(15, function()
		sound:Destroy()
	end)
end

local function spectate(payload: Payload): ()
	local camera = workspace.CurrentCamera
	local target = Players:GetPlayerByUserId(payload.userId) or localPlayer
	local character = target.Character
	local humanoid = if character then character:FindFirstChildOfClass("Humanoid") else nil
	if camera and humanoid then
		camera.CameraSubject = humanoid
	end
end

-- ── Dispatch ──────────────────────────────────────────────────────────

local handlers: { [string]: (Payload) -> () } = {
	notice = function(payload: Payload)
		notice(tostring(payload.text), payload.level)
	end,
	announce = announce,
	countdown = countdown,
	poll = showPoll,
	pollCounts = function(payload: Payload)
		pollCounts(payload, false)
	end,
	pollEnd = function(payload: Payload)
		pollCounts(payload, true)
	end,
	sound = playSound,
	spectate = spectate,
}

pushRemote.OnClientEvent:Connect(function(payload: unknown)
	if type(payload) ~= "table" then
		return
	end
	local handler = handlers[(payload :: Payload).kind]
	if handler then
		handler(payload :: Payload)
	end
end)
