# Use cases: whole screens from the components

All snippets assume the components sit in `ReplicatedStorage.UI` and run in one client LocalScript.
Copy the whole folder (`Theme` and `Panel` included) so the pieces share one look.

```lua
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local UI = ReplicatedStorage:WaitForChild("UI")
local Theme = require(UI.Theme)
local SafeArea = require(UI.SafeArea)
local WindowStack = require(UI.WindowStack)
local Panel = require(UI.Panel)
local SideRail = require(UI.SideRail)
local CardGrid = require(UI.CardGrid)
local Motion = require(UI.Motion)
local Toast = require(UI.Toast)
local player = Players.LocalPlayer
local playerGui = player:WaitForChild("PlayerGui")

Theme.use("Cartoon") -- FIRST, before anything is built: "Cartoon" | "Clean" | "Neon" (see SKILL.md, Look)
```

## 0. Three layers every game needs

```lua
-- full: Full-area gui for the top bar row. core: Core-area gui under the top bar.
local function layer(name: string, order: number, full: boolean?): (ScreenGui, Frame)
	local gui = Instance.new("ScreenGui")
	gui.Name = name
	gui.ResetOnSpawn = false
	gui.DisplayOrder = order
	gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling -- Instance.new makes Global: nested ZIndex then sorts gui-wide
	gui.IgnoreGuiInset = full == true
	gui.ScreenInsets = if full then Enum.ScreenInsets.None else Enum.ScreenInsets.CoreUISafeInsets
	local screen = Instance.new("Frame")
	screen.Name = "Screen"
	screen.BackgroundTransparency = 1
	screen.Size = UDim2.fromScale(1, 1)
	screen.Parent = gui
	gui.Parent = playerGui
	return gui, screen
end

local _, hud = layer("HUD", 5)                -- side menu, action buttons, in-game HUD
local _, topBar = layer("TopBar", 6, true)    -- only a round timer chip, in Roblox's top bar row (section 8)
local _, windows = layer("Windows", 30)       -- every Panel; this gui is never disabled
local _, popups = layer("Popups", 50)         -- toasts above the windows
```

## 1. HUD: currency above the side menu, toasts, close everything when a round starts

Currency sits on the left, directly above the menu buttons, as one block (the layout of popular
simulators). Not at the top centre and not under Roblox's top bar: there it covers the play view.

```lua
-- a currency pill: an icon breaking out of the left end, the number on the right
local function currencyPill(name: string, icon: string): (Frame, TextLabel)
	local pill = Instance.new("Frame")
	pill.Name = name
	Theme.surface(pill, Theme.get().panel)
	local image = Instance.new("ImageLabel")
	image.Name = "Icon"
	image.BackgroundTransparency = 1
	image.Image = icon
	image.SizeConstraint = Enum.SizeConstraint.RelativeYY -- a square 1.15x the pill's height
	image.Size = UDim2.fromScale(1.15, 1.15)
	image.AnchorPoint = Vector2.new(0.5, 0.5)
	image.Position = UDim2.fromScale(0.06, 0.5)
	image.Parent = pill
	local value = Instance.new("TextLabel")
	value.Name = "Value"
	value.BackgroundTransparency = 1
	value.TextScaled = true
	value.TextXAlignment = Enum.TextXAlignment.Right
	value.Position = UDim2.fromScale(0.26, 0.1)
	value.Size = UDim2.fromScale(0.68, 0.8)
	value.Parent = pill
	Theme.text(value, "value")
	return pill, value
end
local coinsPill, coins = currencyPill("Coins", "rbxassetid://0") -- your coin icon
local gemsPill, gems = currencyPill("Gems", "rbxassetid://0")   -- a second currency, if any
Motion.countTo(coins, 2500)
Motion.countTo(gems, 40)

local toast = Toast.new({ parent = popups })
local windowsByName = {} -- filled by the screens below

local rail = SideRail.new({
	parent = hud,
	header = { coinsPill, gemsPill }, -- stacked right above the buttons; SideRail sizes them
	buttons = {
		{ id = "Shop", label = "Shop", color = Color3.fromRGB(255, 160, 60), onClick = function() windowsByName.Shop:toggle() end },
		{ id = "Bag", label = "Bag", color = Color3.fromRGB(90, 170, 255), onClick = function() windowsByName.Bag:toggle() end },
		{ id = "Quests", label = "Quests", color = Color3.fromRGB(240, 110, 160), onClick = function() windowsByName.Quests:toggle() end },
		{ id = "Daily", label = "Daily", color = Color3.fromRGB(150, 220, 120), onClick = function() windowsByName.Daily:toggle() end },
	},
})

-- an action button (Play / Race / Sell) under the windows: hide it while a window is open;
-- on short phones hide the side menu too, the window needs the room
local playButton = Instance.new("TextButton") -- ... size and place it bottom centre ...
WindowStack.hideWhileModal({ playButton })
WindowStack.hideWhileModal({ hud.SideRailHeader, hud.SideRailLeft, hud.SideRailRight }, function()
	return SafeArea.get():isShort() -- asked on every open: at build time the screen isn't measured yet
end)

-- the server sets player:SetAttribute("InRound", true) when it pulls the player into a round
WindowStack.closeAllWhenAttribute(player, { "InRound" })
WindowStack.bindBackKey()
```

## 2. A window: Panel + WindowStack, sized to its content

```lua
local function window(name: string, title: string)
	local panel = Panel.new({ parent = windows, title = title })
	local win = WindowStack.new({ name = name, root = panel.frame }) -- show/hide the panel, not a gui
	panel.close.Activated:Connect(function() win:close() end)
	windowsByName[name] = win
	return panel, win
end
```

## 3. Shop: pages of cards with tabs

```lua
local shopPanel = window("Shop", "Shop")
local shopGrid = CardGrid.new({
	parent = shopPanel.body,
	mode = "pages", columns = 4, rows = 2,
	key = function(item) return item.id end,
	render = function(card, item)
		card.Title.Text = item.name
		card.Image.Image = item.image
		-- the category comes from the server's field; ownership only changes the button
		card.Footer.Text = if item.owned then "Owned" elseif item.soon then "Soon" else tostring(item.price)
	end,
	onActivate = function(item)
		if item.owned or item.soon then return end
		-- ask the server to buy; on failure: toast:show("Not enough coins", "bad")
	end,
	onContentHeight = function(h) shopPanel:fitHeight(h) end, -- one row of items = a short window
})
shopGrid:setItems(shopItemsFromServer)
shopGrid:setFilter(function(item) return item.category == "Hats" end) -- tabs are filters
-- bigger cards on PC, smaller on phones
SafeArea.get():onChanged(function()
	shopGrid:setOptions({ columns = if SafeArea.get():isShort() then 3 else 4 })
end)
```

Tabs: a row of themed buttons in the top of `shopPanel.body` (`Theme.surface(tab, active and t.accent or t.muted)`),
and the CardGrid in a frame under it.

## 4. Inventory: the same CardGrid, as a scrolling grid

```lua
local bagPanel = window("Bag", "Inventory")
local bag = CardGrid.new({
	parent = bagPanel.body,
	mode = "grid", minCardWidth = 110, cardAspect = 1,
	emptyText = "Your bag is empty",
	key = function(item) return item.uid end, -- one card per owned copy
	render = function(card, item)
		card.Title.Text = item.name
		card.Image.Image = item.image
		card.Footer.Text = if item.equipped then "Equipped" else ("x" .. item.count)
		Theme.surface(card, if item.equipped then Theme.get().good else Theme.get().card)
	end,
	onActivate = function(item) end, -- equip / unequip on the server, then setItems again
	onContentHeight = function(h) bagPanel:fitHeight(h) end,
})
```

What changed from the shop: `mode`, the key (a copy id instead of a catalogue id), and `render`. The
same swap makes a **pet index** (render locked entries as a dark silhouette with "???"), a **badge
book**, an **emote list**, or a **server browser**.

## 5. Daily rewards / quest log: one row or one column

```lua
local dailyPanel = window("Daily", "Daily rewards")
CardGrid.new({
	parent = dailyPanel.body,
	mode = "pages", columns = 7, rows = 1, cardAspect = 0.7, -- 7 days in one row
	key = function(d) return tostring(d.day) end,
	render = function(card, d) card.Title.Text = "Day " .. d.day; card.Footer.Text = tostring(d.amount) end,
	onContentHeight = function(h) dailyPanel:fitHeight(h) end, -- the window is one row tall
}):setItems(days)

local questPanel = window("Quests", "Quests")
CardGrid.new({
	parent = questPanel.body,
	mode = "grid",
	minCardWidth = 10000, -- wider than any screen: always one column
	cardAspect = 4.5,     -- wide rows
	key = function(q) return q.id end,
	render = function(card, q) card.Title.Text = q.title; card.Footer.Text = `{q.progress} / {q.goal}` end,
	onContentHeight = function(h) questPanel:fitHeight(h) end,
})
```

For a progress bar or a Claim button, pass `build` with your own row template and fill it in `render`.

## 6. A window another script already owns

```lua
-- settingsOpen() and closeSettings() are that script's own functions
WindowStack.adopt("Settings", settingsOpen, closeSettings)
-- and in that script, after it opens or closes: WindowStack.refresh()
```

## 7. Bottom bar (hotbar, ability bar) on phones

```lua
local barGui, barScreen = layer("Hotbar", 10)
-- ... build the bar inside barScreen, anchored to the bottom (AnchorPoint (0.5, 1), Position (0.5, 0, 0.985, 0))
SafeArea.sinkToBottom(barGui, barScreen) -- sits on the screen edge, not 20 px above it
WindowStack.hideWhileModal({ barGui })    -- hidden while a window is open
```

## 8. In-round HUD (timer, score, lap)

A small timer / round chip in the top bar row (`SafeArea.dockTopBar(chip, "Center")`); currency
stays above the side menu. Big numbers (speed, ammo) go bottom centre between the thumbstick and the jump button, and
never in the middle third of the screen.

## Turning one screen into another

| From | To | Change |
|---|---|---|
| Shop (pages) | Inventory (grid) | `mode`, `key` (copy id), `render` (owned / equipped instead of price) |
| Inventory | Collection / index | `render` locked entries as silhouettes; `onActivate` shows details |
| Grid of cards | List of rows | `minCardWidth` huge (1 column), `cardAspect` 4-5, a row template via `build` |
| Tabs | Search box | `setFilter(function(i) return string.find(i.name:lower(), query, 1, true) ~= nil end)` |
| One look | Another | `Theme.use("Neon")` before building, or a copy of a preset with your tokens |
