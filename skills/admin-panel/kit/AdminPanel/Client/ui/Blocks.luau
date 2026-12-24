--!strict
-- Blocks (ModuleScript, client) — AdminPanel/ui
-- The studded-block look every AdminPanel window is made of: a black see-through panel with a
-- black border and a white title bar, blocks filled with a two-tone colour and a black border, and
-- heavy white text with a black outline. One place, so the panel, its pages and the poll match.

local Icons = require(script.Parent.Icons)
local Kit = require(script.Parent.Kit)

local Blocks = {}

Blocks.HEAVY = Font.new("rbxasset://fonts/families/SourceSansPro.json", Enum.FontWeight.Heavy)
Blocks.BLACK = Color3.new(0, 0, 0)
Blocks.WHITE = Color3.new(1, 1, 1)
Blocks.BLUE = ColorSequence.new(Color3.fromRGB(45, 111, 250), Color3.fromRGB(32, 188, 255))
Blocks.GREEN = ColorSequence.new(Color3.fromRGB(24, 170, 34), Color3.fromRGB(85, 255, 0))
Blocks.RED = ColorSequence.new(Color3.fromRGB(190, 24, 40), Color3.fromRGB(255, 70, 80))
Blocks.GREY = ColorSequence.new(Color3.fromRGB(70, 74, 84), Color3.fromRGB(120, 126, 140))
Blocks.YELLOW = ColorSequence.new(Color3.fromRGB(255, 150, 0), Color3.fromRGB(255, 225, 40))
Blocks.ORANGE = ColorSequence.new(Color3.fromRGB(235, 100, 10), Color3.fromRGB(255, 165, 40))
Blocks.PALE = ColorSequence.new(Color3.fromRGB(170, 176, 190), Color3.fromRGB(240, 242, 248))

--- The card colours staff pick from on the Settings page.
Blocks.THEMES = {
	Orange = Blocks.ORANGE,
	Blue = Blocks.BLUE,
	Green = Blocks.GREEN,
	Red = Blocks.RED,
	White = Blocks.PALE,
	Grey = Blocks.GREY,
} :: { [string]: ColorSequence }

--- A coloured block: darker at the bottom, black border, the stud tile over it when there is one.
function Blocks.block(parent: Instance, props: Kit.Props, colors: ColorSequence): Frame
	local frame: Frame = Kit.new("Frame", props)
	frame.BackgroundColor3 = Blocks.WHITE
	frame.BorderSizePixel = 0
	Kit.new("UIGradient", { Name = "Fill", Color = colors, Rotation = -90, Parent = frame })
	Kit.stroke(frame, Blocks.BLACK, 3)
	Icons.studs(frame)
	frame.Parent = parent
	return frame
end

--- Changes a block's colour.
function Blocks.recolor(frame: Frame, colors: ColorSequence): ()
	local fill = frame:FindFirstChild("Fill")
	if fill and fill:IsA("UIGradient") then
		fill.Color = colors
	end
end

--- Heavy white text with a black outline, as big as its box allows.
function Blocks.text(parent: Instance, value: string, props: Kit.Props): TextLabel
	local label: TextLabel = Kit.new("TextLabel", props)
	label.BackgroundTransparency = 1
	label.Text = value
	label.FontFace = Blocks.HEAVY
	label.TextColor3 = Blocks.WHITE
	label.TextScaled = true
	label.ZIndex = math.max(label.ZIndex, 3)
	Kit.new("UIStroke", { Color = Blocks.BLACK, Thickness = 3, LineJoinMode = Enum.LineJoinMode.Round, Parent = label })
	label.Parent = parent
	return label
end

--- A window: black, half see-through, black border. Returns the panel and its white title bar.
function Blocks.window(parent: Instance, props: Kit.Props, title: string, iconKey: string, headerPx: number): (Frame, Frame, TextLabel)
	local panel: Frame = Kit.new("Frame", props)
	panel.BackgroundColor3 = Blocks.BLACK
	panel.BackgroundTransparency = 0.5
	panel.BorderSizePixel = 0
	Kit.stroke(panel, Blocks.BLACK, 3)
	local header: Frame = Kit.new("Frame", { Name = "Header", Size = UDim2.new(1, 0, 0, headerPx), BackgroundColor3 = Blocks.WHITE, BorderSizePixel = 0, Parent = panel })
	Icons.studs(header)
	Icons.icon(header, iconKey, { Size = UDim2.fromOffset(headerPx - 12, headerPx - 12), Position = UDim2.fromOffset(8, 6) })
	local label = Blocks.text(header, title, { Size = UDim2.new(1, -headerPx * 2 - 20, 0.78, 0), Position = UDim2.new(0, headerPx + 6, 0.11, 0), TextXAlignment = Enum.TextXAlignment.Left })
	panel.Parent = parent
	return panel, header, label
end

return Blocks
