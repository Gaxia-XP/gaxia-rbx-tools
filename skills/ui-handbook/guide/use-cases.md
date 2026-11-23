# Use cases: whole screens from the components

All snippets assume the components sit in `ReplicatedStorage.UI` and run in one client LocalScript.
They build plain-looking UI on purpose: swap colours, fonts, the card template and images for your
game's look (or move the look to a StyleSheet).

```lua
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local UI = ReplicatedStorage:WaitForChild("UI")
local SafeArea = require(UI.SafeArea)
local WindowStack = require(UI.WindowStack)
local SideRail = require(UI.SideRail)
local CardGrid = require(UI.CardGrid)
local Motion = require(UI.Motion)
local Toast = require(UI.Toast)
local player = Players.LocalPlayer
local playerGui = player:WaitForChild("PlayerGui")
```

## 0. Two helpers every screen below uses

```lua
-- A layer: a Core-area ScreenGui with a full-size "Screen" frame to put things in.
local function layer(name: string, order: number): (ScreenGui, Frame)
	local gui = Instance.new("ScreenGui")
	gui.Name = name
	gui.ResetOnSpawn = false
	gui.DisplayOrder = order
	gui.ScreenInsets = Enum.ScreenInsets.CoreUISafeInsets
	local screen = Instance.new("Frame")
	screen.Name = "Screen"
	screen.BackgroundTransparency = 1
	screen.Size = UDim2.fromScale(1, 1)
	screen.Parent = gui
	gui.Parent = playerGui
	return gui, screen
end

-- A window: a centred panel with a title, an X and a Body to fill. Short screens get a taller panel.
local function windowGui(name: string, title: string): (ScreenGui, Frame, Frame, TextButton)
	local gui, screen = layer(name, 30)
	local panel = Instance.new("Frame")
	panel.Name = "Panel"
	panel.AnchorPoint = Vector2.new(0.5, 0.5)
	panel.Position = UDim2.fromScale(0.5, 0.5)
	panel.Size = UDim2.fromScale(0.78, 0.8)
	panel.BackgroundColor3 = Color3.fromRGB(30, 28, 44)
	Instance.new("UICorner").Parent = panel
	local head = Instance.new("TextLabel")
	head.Name = "Title"
	head.BackgroundTransparency = 1
	head.Text = title
	head.TextScaled = true
	head.TextColor3 = Color3.new(1, 1, 1)
	head.Size = UDim2.fromScale(0.6, 0.1)
	head.Position = UDim2.fromScale(0.04, 0.02)
	head.Parent = panel
	local close = Instance.new("TextButton")
	close.Name = "Close"
	close.Text = "X"
	close.TextScaled = true
	close.AnchorPoint = Vector2.new(1, 0)
	close.Position = UDim2.fromScale(0.98, 0.02)
	close.Size = UDim2.fromScale(0.1, 0.1)
	local square = Instance.new("UIAspectRatioConstraint")
	square.Parent = close
	local floor = Instance.new("UISizeConstraint")
	floor.MinSize = Vector2.new(44, 44)
	floor.Parent = close
	close.Parent = panel
	local body = Instance.new("Frame")
	body.Name = "Body"
	body.BackgroundTransparency = 1
	body.Position = UDim2.fromScale(0.03, 0.14)
	body.Size = UDim2.fromScale(0.94, 0.83)
	body.Parent = panel
	panel.Parent = screen
	local function fit() -- with StyleSheets: SafeArea.bindShort({ panel }) + a `.Panel.Short` rule instead
		panel.Size = if SafeArea.get():isShort() then UDim2.fromScale(0.96, 0.94) else UDim2.fromScale(0.78, 0.8)
	end
	SafeArea.get():onChanged(fit)
	fit()
	return gui, panel, body, close
end
```

## 1. HUD: side menu + toasts + "close everything when a round starts"

```lua
local hudGui, hud = layer("HUD", 5)
local toast = Toast.new({ parent = hud })
local windows = {} -- filled by the screens below

local rail = SideRail.new({
	parent = hud,
	buttons = {
		{ id = "Shop", label = "Shop", color = Color3.fromRGB(255, 160, 60), onClick = function() windows.Shop:toggle() end },
		{ id = "Bag", label = "Bag", color = Color3.fromRGB(90, 170, 255), onClick = function() windows.Bag:toggle() end },
		{ id = "Pets", label = "Pets", color = Color3.fromRGB(150, 220, 120), onClick = function() windows.Pets:toggle() end },
		{ id = "Quests", label = "Quests", color = Color3.fromRGB(240, 110, 160), onClick = function() windows.Quests:toggle() end },
	},
})

-- the server sets player:SetAttribute("InRound", true) when it pulls the player into a round
WindowStack.closeAllWhenAttribute(player, { "InRound" })
WindowStack.bindBackKey()
```

## 2. Shop: pages of cards with tabs

```lua
local shopGui, shopPanel, shopBody, shopClose = windowGui("ShopGui", "Shop")
windows.Shop = WindowStack.new({ name = "Shop", root = shopGui, panel = shopPanel })
shopClose.Activated:Connect(function() windows.Shop:close() end)

local shopGrid = CardGrid.new({
	parent = shopBody,
	mode = "pages", columns = 3, rows = 1,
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
})
shopGrid:setItems(shopItemsFromServer)
-- tabs are filters
shopGrid:setFilter(function(item) return item.category == "Hats" end)
```

## 3. Inventory: the same CardGrid, as a scrolling grid

```lua
local bagGui, bagPanel, bagBody, bagClose = windowGui("BagGui", "Inventory")
windows.Bag = WindowStack.new({ name = "Bag", root = bagGui, panel = bagPanel })
bagClose.Activated:Connect(function() windows.Bag:close() end)

local bag = CardGrid.new({
	parent = bagBody,
	mode = "grid", minCardWidth = 110, cardAspect = 1,
	emptyText = "Your bag is empty",
	key = function(item) return item.uid end, -- one card per owned copy
	render = function(card, item)
		card.Title.Text = item.name
		card.Image.Image = item.image
		card.Footer.Text = if item.equipped then "Equipped" else ("x" .. item.count)
		card.BackgroundColor3 = if item.equipped then Color3.fromRGB(60, 90, 60) else Color3.fromRGB(44, 40, 62)
	end,
	onActivate = function(item) -- equip / unequip on the server, then setItems again
	end,
})
```

What changed from the shop: `mode`, the key (a copy id instead of a catalogue id), and `render`. The
same swap makes a **pet index** (render locked entries as a dark silhouette with "???"), a **badge
book**, an **emote wheel list**, or a **server browser**.

## 4. Quest log: one wide card per row

```lua
local questGui, questPanel, questBody, questClose = windowGui("QuestGui", "Quests")
windows.Quests = WindowStack.new({ name = "Quests", root = questGui, panel = questPanel })
questClose.Activated:Connect(function() windows.Quests:close() end)

local quests = CardGrid.new({
	parent = questBody,
	mode = "grid",
	minCardWidth = 10000, -- wider than any screen: always one column
	cardAspect = 4.5,     -- wide rows
	key = function(q) return q.id end,
	render = function(card, q)
		card.Title.Text = q.title
		card.Footer.Text = `{q.progress} / {q.goal}`
		card.Image.Image = q.icon
	end,
})
```

For a progress bar or a Claim button, pass `build` with your own row template (clone it from a
Frame you made once) and fill it in `render`.

## 5. A window another script already owns

```lua
-- settingsOpen() and closeSettings() are that script's own functions
WindowStack.adopt("Settings", settingsOpen, closeSettings)
-- and in that script, after it opens or closes: WindowStack.refresh()
```

## 6. Bottom bar (hotbar, ability bar) on phones

```lua
local barGui, barScreen = layer("Hotbar", 10)
-- ... build the bar inside barScreen, anchored to the bottom (AnchorPoint (0.5, 1), Position (0.5, 0, 0.985, 0))
SafeArea.sinkToBottom(barGui, barScreen) -- sits on the screen edge, not 20 px above it
player:GetAttributeChangedSignal("ModalOpen"):Connect(function()
	barGui.Enabled = player:GetAttribute("ModalOpen") ~= true -- hide while a window is open
end)
```

## 7. Counters and rewards

```lua
Motion.countTo(coinLabel, coins)                 -- counts up from the shown number
Motion.bump(coinIcon)                            -- when coins arrive
toast:show(`+{gained} coins`, "good")
rail:setBadge("Quests", claimableCount)          -- a red count on the menu button
```

## Turning one screen into another

| From | To | Change |
|---|---|---|
| Shop (pages) | Inventory (grid) | `mode`, `key` (copy id), `render` (owned / equipped instead of price) |
| Inventory | Collection / index | `render` locked entries as silhouettes; `onActivate` shows details |
| Grid of cards | List of rows | `minCardWidth` huge (1 column), `cardAspect` 4-5, a row template via `build` |
| Tabs | Search box | `setFilter(function(i) return string.find(i.name:lower(), query, 1, true) ~= nil end)` |
