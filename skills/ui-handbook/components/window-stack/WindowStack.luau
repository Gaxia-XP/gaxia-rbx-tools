--!strict
-- WindowStack (ModuleScript, client) — ui-handbook component
-- One owner for every window (shop, inventory, settings, quest log, dialog...): open / close /
-- toggle, which one is on top, "is any window open" for the HUD, close-all on a game event, and the
-- gamepad Back button. Works with windows you build with it and with windows another script
-- already controls (adopt).
--
-- Drop in: ReplicatedStorage/<your folder>/WindowStack. Uses a sibling `Motion` module for the pop
-- when one is there; without it, windows just show and hide.
--
--   local shop = WindowStack.new({ name = "Shop", root = shopGui, panel = shopGui.Panel })
--   openButton.Activated:Connect(function() shop:toggle() end)
--   WindowStack.closeAllWhenAttribute(player, { "InRound" })   -- a round starts: close everything
--   WindowStack.adopt("Settings", isSettingsOpen, closeSettings)  -- a window someone else owns
--
-- While any modal window is open, LocalPlayer attribute `ModalOpen` (WindowStack.MODAL_ATTRIBUTE)
-- is true: hide a hotbar, mute a HUD prompt, pause a tutorial arrow from that one attribute.

local Players = game:GetService("Players")
local UserInputService = game:GetService("UserInputService")

type MotionLike = { show: (panel: GuiObject, open: boolean, root: Instance?) -> () }

local motion: MotionLike? = nil
do
	local sibling = script.Parent and script.Parent:FindFirstChild("Motion")
	if sibling and sibling:IsA("ModuleScript") then
		motion = (require(sibling) :: any) :: MotionLike
	end
end

export type WindowSpec = {
	name: string,
	root: Instance, -- what is shown and hidden: a ScreenGui (Enabled) or a GuiObject (Visible)
	panel: GuiObject?, -- what pops (default: root when it is a GuiObject); give it no other UIScale
	modal: boolean?, -- counts toward ModalOpen (default true)
	exclusive: boolean?, -- opening it closes the other exclusive windows (default true)
	closeOnEvent: boolean?, -- closeAll reaches it (default true)
	onOpen: (() -> ())?,
	onClose: (() -> ())?, -- runs however it closed (its own X, another window, closeAll, Back)
}

export type Window = {
	name: string,
	open: (self: Window) -> (),
	close: (self: Window) -> (),
	toggle: (self: Window) -> (),
	isOpen: (self: Window) -> boolean,
}

type Entry = {
	window: Window,
	modal: boolean,
	exclusive: boolean,
	closeOnEvent: boolean,
	isOpen: () -> boolean,
	close: () -> (),
}

local WindowStack = {}

WindowStack.MODAL_ATTRIBUTE = "ModalOpen"

local entries: { [string]: Entry } = {}
local stack: { Entry } = {} -- open windows made with new(), oldest first
local changedEvent = Instance.new("BindableEvent")

local function anyModal(): boolean
	for _, e in entries do
		if e.modal and e.isOpen() then
			return true
		end
	end
	return false
end

local function refresh(): ()
	local player = Players.LocalPlayer
	if player then
		player:SetAttribute(WindowStack.MODAL_ATTRIBUTE, anyModal())
	end
	changedEvent:Fire()
end

local function setShown(root: Instance, on: boolean): ()
	if root:IsA("LayerCollector") then
		root.Enabled = on
	elseif root:IsA("GuiObject") then
		root.Visible = on
	end
end

--- Makes a window. Its root starts hidden.
function WindowStack.new(spec: WindowSpec): Window
	assert(entries[spec.name] == nil, `WindowStack: a window named {spec.name} already exists`)
	local root = spec.root
	local panel: GuiObject? = spec.panel or (if root:IsA("GuiObject") then root else nil)
	local opened = false
	local entry: Entry
	local window = { name = spec.name } :: any

	local function show(on: boolean): ()
		if motion and panel then
			motion.show(panel, on, root)
		else
			setShown(root, on)
		end
	end

	function window.isOpen(_: Window): boolean
		return opened
	end

	function window.close(_: Window): ()
		if not opened then
			return
		end
		opened = false
		local index = table.find(stack, entry)
		if index then
			table.remove(stack, index)
		end
		show(false)
		refresh()
		if spec.onClose then
			task.spawn(spec.onClose)
		end
	end

	function window.open(this: Window): ()
		if opened then
			return
		end
		if entry.exclusive then
			for i = #stack, 1, -1 do
				local other = stack[i]
				if other ~= entry and other.exclusive then
					other.close()
				end
			end
		end
		opened = true
		table.insert(stack, entry)
		show(true)
		refresh()
		if spec.onOpen then
			task.spawn(spec.onOpen)
		end
	end

	function window.toggle(this: Window): ()
		if opened then
			this:close()
		else
			this:open()
		end
	end

	entry = {
		window = window :: Window,
		modal = spec.modal ~= false,
		exclusive = spec.exclusive ~= false,
		closeOnEvent = spec.closeOnEvent ~= false,
		isOpen = function(): boolean
			return opened
		end,
		close = function()
			window:close()
		end,
	}
	entries[spec.name] = entry
	setShown(root, false)
	return window :: Window
end

--- Registers a window another script already opens and closes, so closeAll, ModalOpen and the
--- Back button include it. `isOpen` must be cheap; `close` must be a no-op when it is closed.
--- Call `WindowStack.refresh()` from that script after it opens or closes the window.
function WindowStack.adopt(name: string, isOpen: () -> boolean, close: () -> (), modal: boolean?): ()
	assert(entries[name] == nil, `WindowStack: a window named {name} already exists`)
	entries[name] = {
		window = { name = name } :: any,
		modal = modal ~= false,
		exclusive = false,
		closeOnEvent = true,
		isOpen = isOpen,
		close = close,
	}
end

--- Re-reads every window's state (ModalOpen, changed). Adopted windows call it after they toggle.
function WindowStack.refresh(): ()
	refresh()
end

--- The window by name, or nil (adopted windows are not returned).
function WindowStack.get(name: string): Window?
	local e = entries[name]
	return if e then e.window else nil
end

--- The newest open window made with new(), or nil.
function WindowStack.top(): Window?
	local e = stack[#stack]
	return if e then e.window else nil
end

--- True while any modal window (made or adopted) is open.
function WindowStack.anyOpen(): boolean
	return anyModal()
end

--- Closes every open window that allows it (closeOnEvent), each in its own thread so a close that
--- yields on its animation never holds the others up. `except` names windows to leave open.
function WindowStack.closeAll(except: { string }?): ()
	for name, e in entries do
		if e.closeOnEvent and e.isOpen() and not (except and table.find(except, name)) then
			task.spawn(e.close)
		end
	end
	task.defer(refresh)
end

--- Runs closeAll when any of `attributes` on `instance` turns truthy (e.g. a round flag the server
--- sets on the Player when it pulls them into a game). Fires on the change only, not while it stays
--- true, so the player can open a window during the round. Returns a function that stops it.
function WindowStack.closeAllWhenAttribute(instance: Instance, attributes: { string }, except: { string }?): () -> ()
	local function on(): boolean
		for _, a in attributes do
			if instance:GetAttribute(a) then
				return true
			end
		end
		return false
	end
	local was = on()
	local connections = {}
	for _, a in attributes do
		table.insert(
			connections,
			instance:GetAttributeChangedSignal(a):Connect(function()
				local now = on()
				if now and not was then
					WindowStack.closeAll(except)
				end
				was = now
			end)
		)
	end
	return function()
		for _, c in connections do
			c:Disconnect()
		end
	end
end

--- Closes the top window on the gamepad's B button (and `extraKey`, e.g. Enum.KeyCode.Backspace).
--- Escape stays Roblox's menu key. Returns a function that stops it.
function WindowStack.bindBackKey(extraKey: Enum.KeyCode?): () -> ()
	local connection = UserInputService.InputBegan:Connect(function(input: InputObject, processed: boolean)
		if processed and input.KeyCode ~= Enum.KeyCode.ButtonB then
			return
		end
		if input.KeyCode == Enum.KeyCode.ButtonB or (extraKey and input.KeyCode == extraKey) then
			local top = WindowStack.top()
			if top then
				top:close()
			end
		end
	end)
	return function()
		connection:Disconnect()
	end
end

--- Hides `objects` (GuiObjects: Visible, ScreenGuis: Enabled) while any modal window is open and
--- shows them again after: the action button under the windows, a hotbar, a bottom bar, and on a
--- phone the side menu (the window needs the room). Only what this hid is shown again, so an object
--- your own code hid stays hidden. Returns a function that stops it.
--- `when` (optional) is asked on every change, e.g. `function() return SafeArea.get():isShort() end`
--- to hide the side menu on phones only (asking once at build time reads the screen before it is measured).
function WindowStack.hideWhileModal(objects: { Instance }, when: (() -> boolean)?): () -> ()
	local hidden: { [Instance]: boolean } = {}
	local function apply(): ()
		local modal = anyModal() and (when == nil or when())
		for _, o in objects do
			local shown = if o:IsA("LayerCollector") then o.Enabled elseif o:IsA("GuiObject") then o.Visible else false
			if modal and shown then
				hidden[o] = true
				o:SetAttribute("HiddenWhileModal", true) -- layout code (SideRail) leaves it hidden
				setShown(o, false)
			elseif not modal and hidden[o] then
				hidden[o] = nil
				o:SetAttribute("HiddenWhileModal", nil)
				setShown(o, true)
			end
		end
	end
	local connection = changedEvent.Event:Connect(apply)
	apply()
	return function()
		connection:Disconnect()
	end
end

--- Fires after any window opens or closes.
function WindowStack.onChanged(callback: () -> ()): RBXScriptConnection
	return changedEvent.Event:Connect(callback)
end

return WindowStack
