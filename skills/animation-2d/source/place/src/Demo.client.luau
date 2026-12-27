--!strict
-- The review place: one character up close, or thirty small ones, with a button for every clip.

const ContentProvider = game:GetService("ContentProvider")
const GuiService = game:GetService("GuiService")
const Players = game:GetService("Players")
const ReplicatedStorage = game:GetService("ReplicatedStorage")
const RunService = game:GetService("RunService")

const kit = ReplicatedStorage:WaitForChild("Rig2D")
const Rig2D = require(kit) :: any
const data = require(kit:WaitForChild("RedDragon")) :: any
const IMAGE = "rbxasset://rig2d/RedDragon.png" -- this PC only; a game uses the id of the uploaded picture
const SKY, INK, ON = Color3.fromHex("#cfe6f2"), Color3.fromHex("#2b1a2e"), Color3.fromHex("#ffb52a")
const CROWD = 30

GuiService.TouchControlsEnabled = false
const playerGui = Players.LocalPlayer:WaitForChild("PlayerGui")

-- The sky has its own gui without insets, so it reaches behind the notch; everything else stays in the safe area.
const function screen(name: string, insets: Enum.ScreenInsets, order: number): ScreenGui
	const gui = Instance.new("ScreenGui")
	gui.Name = name
	gui.ResetOnSpawn = false
	gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
	gui.ScreenInsets = insets
	gui.DisplayOrder = order
	gui.Parent = playerGui
	return gui
end
const sky = Instance.new("Frame")
sky.Size = UDim2.fromScale(1, 1)
sky.BackgroundColor3 = SKY
sky.BorderSizePixel = 0
sky.Parent = screen("Sky", Enum.ScreenInsets.None, -1)
const gui = screen("Demo", Enum.ScreenInsets.CoreUISafeInsets, 0)

const area = Instance.new("Frame")
area.Name = "Area"
area.BackgroundTransparency = 1
area.Size = UDim2.new(1, 0, 1, -60)
area.Parent = gui

local characters: { any } = {}
local clip = "Idle"
local left, crowd = false, false

const function spawnAll()
	for _, character in characters do
		character:Destroy()
	end
	table.clear(characters)
	const columns, rows = if crowd then 6 else 1, if crowd then CROWD // 6 else 1
	for i = 0, columns * rows - 1 do
		const cell = Instance.new("Frame")
		cell.BackgroundTransparency = 1
		cell.Position = UDim2.fromScale(i % columns / columns, i // columns / rows)
		cell.Size = UDim2.fromScale(1 / columns, 1 / rows)
		cell.Parent = area
		const character = Rig2D.new(cell, data, IMAGE, { fps = if crowd then 15 else 30, left = left })
		character:Play(clip, "Idle")
		character:Step(i * 0.13) -- so they don't move in step
		table.insert(characters, character)
	end
end

const bar = Instance.new("Frame")
bar.Name = "Bar"
bar.BackgroundTransparency = 1
bar.AnchorPoint = Vector2.new(0.5, 1)
bar.Position = UDim2.new(0.5, 0, 1, -8)
bar.Size = UDim2.new(0.96, 0, 0, 48)
const list = Instance.new("UIListLayout")
list.FillDirection = Enum.FillDirection.Horizontal
list.HorizontalAlignment = Enum.HorizontalAlignment.Center
list.HorizontalFlex = Enum.UIFlexAlignment.Fill
list.SortOrder = Enum.SortOrder.LayoutOrder
list.Padding = UDim.new(0, 8)
list.Parent = bar
bar.Parent = gui

const lit: { [TextButton]: () -> boolean } = {}
const function button(name: string, isOn: () -> boolean, press: () -> ())
	const b = Instance.new("TextButton")
	b.Name = name
	b.Text = name
	b.LayoutOrder = #bar:GetChildren()
	b.Size = UDim2.new(0, 60, 1, 0)
	b.FontFace = Font.fromEnum(Enum.Font.BuilderSansBold)
	b.TextColor3 = INK
	b.TextSize = 18
	const corner = Instance.new("UICorner")
	corner.CornerRadius = UDim.new(0, 12)
	corner.Parent = b
	b.Activated:Connect(function()
		press()
	end)
	b.Parent = bar
	lit[b] = isOn
end
const names: { string } = {}
for name in data.clips do
	table.insert(names, name)
end
table.sort(names)
for _, name in names do
	button(name, function()
		return clip == name
	end, function()
		clip = if data.clips[name].loop then name else "Idle"
		for _, character in characters do
			character:Play(name, "Idle")
		end
	end)
end
button("Left", function()
	return left
end, function()
	left = not left
	for _, character in characters do
		character:Face(left)
	end
end)
button("x30", function()
	return crowd
end, function()
	crowd = not crowd
	-- A new character starts with its first pose, so don't leave it at the end of a one-shot.
	clip = "Idle"
	for _, cell in area:GetChildren() do
		cell:Destroy()
	end
	spawnAll()
end)

spawnAll()
ContentProvider:PreloadAsync({ IMAGE })
RunService.PreRender:Connect(function(dt: number)
	for _, character in characters do
		character:Step(dt)
	end
	for b, isOn in lit do
		b.BackgroundColor3 = if isOn() then ON else Color3.new(1, 1, 1)
	end
end)
