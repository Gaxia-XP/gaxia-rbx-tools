--!strict
-- Player (LocalScript) — AdminPanel
-- Runs for every player (the Loader clones it into PlayerGui.AdminPanelPlayer). Draws what staff
-- send to players: announcements, countdown and notices as fading bands, the poll, a card per
-- running event, sounds, and the spectate camera.
-- Local code shows a notice with PlayerGui.AdminPanelPlayer.Notice:Fire(text, "info"|"good"|"bad"|"warn").

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local SoundService = game:GetService("SoundService")
local TweenService = game:GetService("TweenService")

local gui = script.Parent :: ScreenGui
local shared = ReplicatedStorage:WaitForChild("AdminPanel")
local ui = script.Parent:WaitForChild("ui")
local Blocks = require(ui:WaitForChild("Blocks"))
local Icons = require(ui:WaitForChild("Icons"))
local Kit = require(ui:WaitForChild("Kit"))
local Theme = require(ui:WaitForChild("Theme"))

local pushRemote = shared:WaitForChild("Push") :: RemoteEvent
local voteRemote = shared:WaitForChild("Vote") :: RemoteEvent
local localPlayer = Players.LocalPlayer

type Payload = { [string]: any }

pcall(Theme.use, shared:GetAttribute("Theme") :: string) -- an unknown name keeps the default look
local stage = Kit.stage(gui)

-- ── Bands: how everything staff send is shown ───────────────────────────────────────────
-- One look for announcements, notices and the countdown, whatever the staff theme is: a black
-- see-through strip that fades out at both ends (a UIGradient on Transparency, no extra frames)
-- and chunky white text that fills the strip, with a black outline (UIStroke). Names and key words
-- take a colour. A band fades in, stays, and fades out.

local BAND = Color3.new(0, 0, 0)
local INK = Color3.new(0, 0, 0)
local WHITE = Color3.new(1, 1, 1)
local BAND_WIDTH = 825
local FADE_INFO = TweenInfo.new(0.5, Enum.EasingStyle.Sine, Enum.EasingDirection.Out)
local CHUNKY = Font.new("rbxasset://fonts/families/FredokaOne.json")
local VERIFIED = utf8.char(0xE000) -- Roblox's verified badge glyph
local FADE = NumberSequence.new({
	NumberSequenceKeypoint.new(0, 1),
	NumberSequenceKeypoint.new(0.2, 0.6),
	NumberSequenceKeypoint.new(0.8, 0.6),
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
		Size = UDim2.fromOffset(BAND_WIDTH, height),
		Position = UDim2.fromOffset((Kit.STAGE.X - BAND_WIDTH) / 2, y),
		BackgroundTransparency = 1,
		ZIndex = 20,
		Parent = stage,
	}, {
		Kit.new("UIListLayout", {
			VerticalAlignment = if fromBottom then Enum.VerticalAlignment.Bottom else Enum.VerticalAlignment.Top,
			Padding = UDim.new(0, 5),
			SortOrder = Enum.SortOrder.LayoutOrder,
		}),
	})
end

-- fades a band and its text in (0) or out (1); returns the tween to wait on
local function fade(frame: Frame, to: number): Tween
	local label = frame:FindFirstChild("Text") :: TextLabel
	local outline = label:FindFirstChildOfClass("UIStroke") :: UIStroke
	TweenService:Create(label, FADE_INFO, { TextTransparency = to }):Play()
	TweenService:Create(outline, FADE_INFO, { Transparency = to }):Play()
	local tween = TweenService:Create(frame, FADE_INFO, { BackgroundTransparency = to })
	tween:Play()
	return tween
end

--- One band holding one line of RichText that fills its height. It starts hidden and fades in.
local function band(parent: Instance, order: number, height: number, richText: string): Frame
	local frame: Frame = Kit.new("Frame", {
		Name = "Band",
		Size = UDim2.new(1, 0, 0, height),
		BackgroundColor3 = BAND,
		BackgroundTransparency = 1,
		BorderSizePixel = 0,
		LayoutOrder = order,
		Parent = parent,
	}, {
		Kit.new("UIGradient", { Transparency = FADE }),
	})
	local outline: UIStroke = Kit.new("UIStroke", { Color = INK, Thickness = math.max(2, height * 0.062), Transparency = 1, LineJoinMode = Enum.LineJoinMode.Round })
	Kit.new("TextLabel", {
		Name = "Text",
		Size = UDim2.fromScale(1, 1),
		BackgroundTransparency = 1,
		RichText = true,
		Text = richText,
		FontFace = CHUNKY,
		TextScaled = true, -- the text is as tall as the band allows, like a caption
		TextColor3 = WHITE,
		TextTransparency = 1,
		Parent = frame,
	}, {
		outline :: Instance,
		Kit.new("UIPadding", { PaddingTop = UDim.new(0.1, 0), PaddingBottom = UDim.new(0.125, 0), PaddingLeft = UDim.new(0.2, 0), PaddingRight = UDim.new(0.2, 0) }),
	})
	fade(frame, 0)
	return frame
end

-- keeps at most `max` bands in a stack; each fades out and goes after `seconds`
local function show(list: { Frame }, max: number, frame: Frame, seconds: number): ()
	table.insert(list, frame)
	if #list > max then
		(table.remove(list, 1) :: Frame):Destroy()
	end
	task.delay(seconds, function()
		if frame.Parent then
			fade(frame, 1).Completed:Wait()
		end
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

local noticeStack = stack("Notices", 400, 250, true)
local notices: { Frame } = {}

local function notice(text: string, level: string?): ()
	local color = LEVELS[level or "info"] or LEVELS.info
	local frame = band(noticeStack, nextOrder(), 46, `{coloured("●", color)} {plain(text)}`)
	show(notices, 4, frame, if level == "warn" then 8 else 4.5)
end

local noticeEvent: BindableEvent = Kit.new("BindableEvent", { Name = "Notice", Parent = gui })
noticeEvent.Event:Connect(notice)

-- ── Announcements: "name ✓ : text", stacked under the top bar ───────────────────────────

local announceStack = stack("Announcements", 80, 180, false)
local announcements: { Frame } = {}
-- each announcement's name takes the next colour, so rows from one sender still read apart
local NAME_COLORS = {
	Color3.fromRGB(80, 190, 255),
	Color3.fromRGB(255, 230, 80),
	Color3.fromRGB(255, 120, 200),
	Color3.fromRGB(90, 220, 120),
	Color3.fromRGB(255, 170, 60),
	Color3.fromRGB(190, 120, 255),
	Color3.fromRGB(255, 70, 73),
}
local ANNOUNCE_SOUND = "rbxasset://sounds/electronicpingshort.wav"
local announced = 0

local function announce(payload: Payload): ()
	announced += 1
	local name = coloured(tostring(payload.from or "staff"), NAME_COLORS[(announced - 1) % #NAME_COLORS + 1])
	local badge = if payload.verified then VERIFIED else ""
	local frame = band(announceStack, nextOrder(), 55, `{name}{badge} : {plain(tostring(payload.text))}`)
	show(announcements, 3, frame, tonumber(payload.seconds) or 7)
	local sound = Instance.new("Sound")
	sound.SoundId = ANNOUNCE_SOUND
	sound.Volume = 0.5
	sound.Parent = SoundService
	sound:Play()
	task.delay(3, sound.Destroy, sound)
end

-- ── Countdown ─────────────────────────────────────────────────────────

local countdownToken = 0

local function countdown(payload: Payload): ()
	countdownToken += 1
	local token = countdownToken
	local holder = stack("Countdown", 290, 100, false)
	local frame = band(holder, 1, 96, "")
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
-- Top centre, no window: the question, a row of red option buttons, the time left, and one bar
-- split by the share of votes (the count sits in each part). Announcements move down while it shows.

type Poll = { id: number, frame: Frame, timer: TextLabel, buttons: { Frame }, parts: { Frame }, counts: { TextLabel } }

local POLL = Vector2.new(512, 102)
local OPTION = Color3.fromRGB(255, 0, 0)
local CHOSEN = Color3.fromRGB(0, 200, 0)
local PASSED = Color3.fromRGB(110, 110, 110)
local SHARES = { Color3.fromRGB(0, 255, 0), Color3.fromRGB(255, 0, 0), Color3.fromRGB(0, 170, 255), Color3.fromRGB(255, 200, 0) }

local poll: Poll? = nil

-- a flat coloured block with a black border, and heavy outlined text over it
local function slab(parent: Instance, props: Kit.Props, color: Color3, text: string): (Frame, TextLabel)
	local frame: Frame = Kit.new("Frame", props)
	frame.BackgroundColor3 = color
	frame.BorderSizePixel = 0
	Kit.stroke(frame, INK, 3)
	local label = Blocks.text(frame, text, { Size = UDim2.new(1, -8, 0.84, 0), Position = UDim2.new(0, 4, 0.08, 0) })
	frame.Parent = parent
	return frame, label
end

local function placeAnnouncements(): ()
	announceStack.Position = UDim2.fromOffset((Kit.STAGE.X - BAND_WIDTH) / 2, if poll then 116 else 80)
end

local function closePoll(target: Poll): ()
	target.frame:Destroy()
	if poll == target then
		poll = nil
		placeAnnouncements()
	end
end

-- sizes the parts of the bar by each option's share of the votes (equal parts before any vote)
local function share(target: Poll, counts: { number }): ()
	local total = 0
	for index = 1, #target.parts do
		total += counts[index] or 0
	end
	local x = 0
	for index, part in target.parts do
		local count = counts[index] or 0
		local width = if total == 0 then 1 / #target.parts else count / total
		part.Position = UDim2.fromScale(x, 0)
		part.Size = UDim2.fromScale(width, 1)
		part.Visible = width > 0
		target.counts[index].Text = tostring(count)
		x += width
	end
end

local function showPoll(payload: Payload): ()
	if poll then
		closePoll(poll)
	end
	local options: { string } = payload.options
	local frame: Frame = Kit.new("Frame", {
		Name = "Poll",
		Size = UDim2.fromOffset(POLL.X, POLL.Y),
		Position = UDim2.fromOffset((Kit.STAGE.X - POLL.X) / 2, 6), -- between the top bar's two button groups
		BackgroundTransparency = 1,
		ZIndex = 20,
		Parent = stage,
	})
	Blocks.text(frame, tostring(payload.question), { Name = "Question", Size = UDim2.new(1, 0, 0, 28) })
	local row: Frame = Kit.new("Frame", { Name = "Options", Size = UDim2.new(0.9, 0, 0, 30), Position = UDim2.new(0.05, 0, 0, 30), BackgroundTransparency = 1, Parent = frame }, {
		Kit.new("UIListLayout", { FillDirection = Enum.FillDirection.Horizontal, HorizontalAlignment = Enum.HorizontalAlignment.Center, Padding = UDim.new(0.03, 0), SortOrder = Enum.SortOrder.LayoutOrder }),
	})
	local timer = Blocks.text(frame, "", { Name = "Timer", Size = UDim2.new(1, 0, 0, 16), Position = UDim2.fromOffset(0, 62) })
	local bar: Frame = Kit.new("Frame", { Name = "Votes", Size = UDim2.new(1, 0, 0, 24), Position = UDim2.fromOffset(0, 78), BackgroundTransparency = 1, Parent = frame })
	local made: Poll = { id = payload.id, frame = frame, timer = timer, buttons = {}, parts = {}, counts = {} }
	local voted = false
	local width = (1 - 0.03 * (#options - 1)) / #options
	for index, option in options do
		local button = slab(row, { Name = option, Size = UDim2.fromScale(width, 1), LayoutOrder = index }, OPTION, option)
		Kit.hit(button, function()
			if voted then
				return
			end
			voted = true
			voteRemote:FireServer(made.id, index)
			for other, block in made.buttons do
				block.BackgroundColor3 = if other == index then CHOSEN else PASSED
			end
		end)
		local part, count = slab(bar, { Name = option }, SHARES[(index - 1) % #SHARES + 1], "0")
		table.insert(made.buttons, button)
		table.insert(made.parts, part)
		table.insert(made.counts, count)
	end
	share(made, {})
	poll = made
	placeAnnouncements()
	task.spawn(function()
		for remaining = math.floor(tonumber(payload.seconds) or 30), 1, -1 do
			if poll ~= made or not timer.Parent then
				return
			end
			timer.Text = `{remaining}s`
			task.wait(1)
		end
	end)
end

local function pollCounts(payload: Payload, ended: boolean): ()
	local target = poll
	if not target or target.id ~= payload.id then
		return
	end
	share(target, payload.counts)
	if ended then
		target.timer.Text = "Poll ended"
		task.delay(6, closePoll, target)
	end
end

-- ── Events: a card per running event, bottom right ─────────────────────────────────────
-- A round picture (ui/Icons, by the event's name), the name above it and the time left below it.

local eventRow: Frame = Kit.new("Frame", {
	Name = "Events",
	Size = UDim2.fromOffset(600, 94),
	Position = UDim2.fromOffset(Kit.STAGE.X - 612, Kit.STAGE.Y - 102),
	BackgroundTransparency = 1,
	ZIndex = 20,
	Parent = stage,
}, {
	Kit.new("UIListLayout", { FillDirection = Enum.FillDirection.Horizontal, HorizontalAlignment = Enum.HorizontalAlignment.Right, Padding = UDim.new(0, 10), SortOrder = Enum.SortOrder.LayoutOrder }),
})
local eventCards: { [string]: Frame } = {}

local function endEvent(name: string): ()
	local card = eventCards[name]
	if card then
		eventCards[name] = nil
		card:Destroy()
	end
end

local function showEvent(payload: Payload): ()
	local name = tostring(payload.name)
	endEvent(name)
	local card: Frame = Kit.new("Frame", { Name = name, Size = UDim2.fromOffset(84, 94), BackgroundTransparency = 1, LayoutOrder = nextOrder(), Parent = eventRow })
	local disc = Blocks.block(card, { Name = "Picture", Size = UDim2.fromOffset(60, 60), Position = UDim2.fromOffset(12, 18) }, Blocks.RED)
	Kit.corner(disc, 30)
	Icons.icon(disc, if Icons.MAP[name] then name else "event", { Size = UDim2.fromScale(0.7, 0.7), Position = UDim2.fromScale(0.15, 0.15) })
	Blocks.text(card, string.upper(string.sub(name, 1, 1)) .. string.sub(name, 2), { Name = "Name", Size = UDim2.new(1, 0, 0, 22), ZIndex = 4 })
	local timer = Blocks.text(card, "", { Name = "Timer", Size = UDim2.new(1, 0, 0, 22), Position = UDim2.fromOffset(0, 72), ZIndex = 4 })
	eventCards[name] = card
	task.spawn(function()
		for remaining = math.floor(tonumber(payload.seconds) or 0), 1, -1 do
			if not timer.Parent then
				return
			end
			timer.Text = `{remaining}s`
			task.wait(1)
		end
		if eventCards[name] == card then
			endEvent(name)
		end
	end)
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
	event = showEvent,
	eventEnd = function(payload: Payload)
		endEvent(tostring(payload.name))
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
