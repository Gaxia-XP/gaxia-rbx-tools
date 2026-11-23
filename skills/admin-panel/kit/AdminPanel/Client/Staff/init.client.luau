--!strict
-- Staff (LocalScript) — AdminPanel
-- The staff UI. The Loader clones it (with its modules) only into staff members' PlayerGui.
-- It asks the server who you are and what you may run, then builds the layout picked in Settings
-- ("Cards" | "Palette" | "Window" | "Guided"); Server page > Layout / Theme switches it live.
-- Your own client code can drive it: PlayerGui.AdminPanelStaff.Control:Fire({ open = true })
-- (also: bar = "kick ", layout = "Window", theme = "Clean"); the server does the same with Api.openPanel.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local UserInputService = game:GetService("UserInputService")

local gui = script.Parent :: ScreenGui
local shared = ReplicatedStorage:WaitForChild("AdminPanel")
local ui = script.Parent:WaitForChild("ui")
local pushRemote = shared:WaitForChild("Push") :: RemoteEvent
local Kit = require(ui:WaitForChild("Kit"))
local Theme = require(ui:WaitForChild("Theme"))
local State = require(script:WaitForChild("State"))

--- What every layout module returns from build().
export type Layout = {
	destroy: () -> (),
	isOpen: () -> boolean,
	togglePanel: () -> (),
	openBar: (prefill: string?) -> (),
}

local LAYOUTS: { [string]: { build: (stage: Frame, rebuild: () -> ()) -> Layout } } = {
	Cards = require(script:WaitForChild("Cards")) :: any,
	Palette = require(script:WaitForChild("Palette")) :: any,
	Window = require(script:WaitForChild("Window")) :: any,
	Guided = require(script:WaitForChild("Guided")) :: any,
}

if not State.init() then
	return -- not staff (any more), or the server did not answer
end

local stage = Kit.stage(gui)
local current: Layout? = nil

local function build(open: boolean): ()
	if current then
		current.destroy()
	end
	State.unlistenAll()
	Kit.clear(stage)
	pcall(Theme.use, State.prefs.theme)
	local module = LAYOUTS[State.prefs.layout] or LAYOUTS.Cards
	local made = module.build(stage, function()
		task.defer(build, true)
	end)
	current = made
	if open then
		made.togglePanel()
	end
end
build(false)

local function key(name: string): Enum.KeyCode?
	local ok, code = pcall(function(): Enum.KeyCode
		return (Enum.KeyCode :: any)[name]
	end)
	return if ok then code else nil
end

-- { open = boolean?, bar = string?, layout = string?, theme = string? }: from Api.openPanel or Control
local function control(payload: { [string]: any }): ()
	local layout, theme = payload.layout, payload.theme
	if (LAYOUTS[layout] and layout ~= State.prefs.layout) or (Theme.PRESETS[theme] and theme ~= State.prefs.theme) then
		State.prefs.layout = if LAYOUTS[layout] then layout else State.prefs.layout
		State.prefs.theme = if Theme.PRESETS[theme] then theme else State.prefs.theme
		build(false)
	end
	local made = current
	if not made then
		return
	end
	if type(payload.open) == "boolean" and payload.open ~= made.isOpen() then
		made.togglePanel()
	end
	if type(payload.bar) == "string" then
		made.openBar(payload.bar)
	end
end

local controlEvent = Instance.new("BindableEvent")
controlEvent.Name = "Control"
controlEvent.Parent = gui
controlEvent.Event:Connect(function(payload: unknown)
	if type(payload) == "table" then
		control(payload :: { [string]: any })
	end
end)
pushRemote.OnClientEvent:Connect(function(payload: unknown)
	if type(payload) == "table" and (payload :: { [string]: any }).kind == "panel" then
		control(payload :: { [string]: any })
	end
end)

local commandKey = key(State.hello.commandKey)

UserInputService.InputBegan:Connect(function(input: InputObject, processed: boolean)
	if processed or not current or input.UserInputType ~= Enum.UserInputType.Keyboard then
		return
	end
	if input.KeyCode == key(State.prefs.panelKey) then -- Settings page can change it
		current.togglePanel()
	elseif input.KeyCode == commandKey then
		current.openBar()
	end
end)
