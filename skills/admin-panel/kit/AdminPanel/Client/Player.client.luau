--!strict
-- Player (LocalScript) — AdminPanel
-- Runs for every player (the Loader clones it into PlayerGui.AdminPanelPlayer). Draws what staff
-- send to players: announcements, countdown and notices as fading bands, the poll, sounds, and the
-- spectate camera.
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

-- ── Bands: how everything staff send is shown ───────────────────────────────────────────
-- One look for announcements, notices and the countdown, whatever the staff theme is: a dark
-- see-through strip that fades out at both ends (a UIGradient on Transparency, no extra frames)
-- and chunky white text with a dark outline (UIStroke). Names and key words take a colour.

local BAND = Color3.fromRGB(30, 62, 88)
local INK = Color3.fromRGB(10, 14, 22)
local WHITE = Color3.new(1, 1, 1)
local CHUNKY = Font.new("rbxasset://fonts/families/FredokaOne.json")
local VERIFIED = utf8.char(0xE000) -- Roblox's verified badge glyph
local FADE = NumberSequence.new({
	NumberSequenceKeypoint.new(0, 1),
	NumberSequenceKeypoint.new(0.16, 0.28),
	NumberSequenceKeypoint.new(0.84, 0.28),
	NumberSequenceKeypoint.new(1, 1),
})
local LEVELS: { [string]: Color3 } = {
	info = Color3.fromRGB(92, 194, 255),
	good = Color3.fromRGB(123, 227, 107),
	bad = Color3.fromRGB(255, 107, 107),
	warn = Color3.fromRGB(255, 216, 74),
}

-- typed text goes into RichText labels, so its markup characters are escaped
local function plain(text: string): string
	return (string.gsub(string.gsub(string.gsub(text, "&", "&amp;"), "<", "&lt;"), ">", "&gt;"))
end

local function coloured(text: string, color: Color3): string
	return `<font color="#{color:ToHex()}">{plain(text)}</font>`
end

--- A stack of bands: `fromBottom` grows upward (notices), otherwise downward (announcements).
local function stack(name: string, y: number, height: number, fromBottom: boolean): Frame
	return Kit.new("Frame", {
		Name = name,
		Size = UDim2.fromOffset(920, height),
		Position = UDim2.fromOffset(180, y),
		BackgroundTransparency = 1,
		ZIndex = 20,
		Parent = stage,
	}, {
		Kit.new("UIListLayout", {
			VerticalAlignment = if fromBottom then Enum.VerticalAlignment.Bottom else Enum.VerticalAlignment.Top,
			Padding = UDim.new(0, 6),
			SortOrder = Enum.SortOrder.LayoutOrder,
		}),
	})
end

--- One band holding one line of RichText, centred.
local function band(parent: Instance, order: number, height: number, richText: string): Frame
	local frame: Frame = Kit.new("Frame", {
		Name = "Band",
		Size = UDim2.new(1, 0, 0, height),
		BackgroundColor3 = BAND,
		BorderSizePixel = 0,
		LayoutOrder = order,
		Parent = parent,
	}, {
		Kit.new("UIGradient", { Transparency = FADE }),
	})
	Kit.new("TextLabel", {
		Name = "Text",
		Size = UDim2.new(0.72, 0, 1, 0),
		Position = UDim2.fromScale(0.14, 0),
		BackgroundTransparency = 1,
		RichText = true,
		Text = richText,
		FontFace = CHUNKY,
		TextSize = math.floor(height * 0.66),
		TextColor3 = WHITE,
		TextTruncate = Enum.TextTruncate.AtEnd,
		Parent = frame,
	}, {
		Kit.new("UIStroke", { Color = INK, Thickness = 4.5, LineJoinMode = Enum.LineJoinMode.Round }),
	})
	return frame
end

-- keeps at most `max` bands in a stack and removes each after `seconds`
local function show(list: { Frame }, max: number, frame: Frame, seconds: number): ()
	table.insert(list, frame)
	if #list > max then
		(table.remove(list, 1) :: Frame):Destroy()
	end
	task.delay(seconds, function()
		local index = table.find(list, frame)
		if index then
			table.remove(list, index)
		end
		frame:Destroy()
	end)
end

local order = 0
local function nextOrder(): number
	order += 1
	return order
end

-- ── Notices: stacked above the bottom centre ────────────────────────────────────────────

local noticeStack = stack("Notices", 388, 260, true)
local notices: { Frame } = {}

local function notice(text: string, level: string?): ()
	local color = LEVELS[level or "info"] or LEVELS.info
	local frame = band(noticeStack, nextOrder(), 54, `{coloured("●", color)}  {plain(text)}`)
	show(notices, 4, frame, if level == "warn" then 8 else 4.5)
end

local noticeEvent: BindableEvent = Kit.new("BindableEvent", { Name = "Notice", Parent = gui })
noticeEvent.Event:Connect(notice)

-- ── Announcements: "name ✓ : text", stacked under the top bar ───────────────────────────

local announceStack = stack("Announcements", 64, 200, false)
local announcements: { Frame } = {}
-- each announcement's name takes the next colour, so rows from one sender still read apart
local NAME_COLORS = { Color3.fromRGB(92, 194, 255), Color3.fromRGB(255, 216, 74), Color3.fromRGB(255, 126, 182) }
local announced = 0

local function announce(payload: Payload): ()
	announced += 1
	local name = coloured(tostring(payload.from or "staff"), NAME_COLORS[(announced - 1) % #NAME_COLORS + 1])
	local badge = if payload.verified then ` {VERIFIED}` else ""
	local frame = band(announceStack, nextOrder(), 58, `{name}{badge} : {plain(tostring(payload.text))}`)
	show(announcements, 3, frame, tonumber(payload.seconds) or 6)
end

-- ── Countdown ─────────────────────────────────────────────────────────

local countdownToken = 0

local function countdown(payload: Payload): ()
	countdownToken += 1
	local token = countdownToken
	local holder = stack("Countdown", 286, 110, false)
	local frame = band(holder, 1, 104, "")
	local label = frame:FindFirstChild("Text") :: TextLabel
	local title = plain(tostring(payload.title or ""))
	task.spawn(function()
		for remaining = math.floor(tonumber(payload.seconds) or 10), 0, -1 do
			if token ~= countdownToken then
				break
			end
			label.Text = `{title}  {coloured(if remaining > 0 then tostring(remaining) else "GO", LEVELS.warn)}`
			task.wait(1)
		end
		holder:Destroy()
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
