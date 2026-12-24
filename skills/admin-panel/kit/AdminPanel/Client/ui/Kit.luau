--!strict
-- Kit (ModuleScript, client) — AdminPanel/ui
-- Small builders every AdminPanel screen is made from, styled through Theme. Everything is laid out
-- in px on a 1280 x 720 "stage" that one UIScale fits to the screen, so a layout is identical on a
-- phone and on a monitor.

local Theme = require(script.Parent.Theme)

export type Props = { [string]: any }
export type Category = { color: Color3, short: string, label: string }

local Kit = {}

Kit.STAGE = Vector2.new(1280, 720)
Kit.MONO = Font.new("rbxasset://fonts/families/RobotoMono.json", Enum.FontWeight.Bold)

local CATEGORIES: { [string]: Category } = {
	moderation = { color = Color3.fromRGB(240, 82, 92), short = "MOD", label = "Moderation" },
	comms = { color = Color3.fromRGB(64, 118, 255), short = "MSG", label = "Messages" },
	data = { color = Color3.fromRGB(240, 160, 40), short = "DATA", label = "Data" },
	fun = { color = Color3.fromRGB(164, 92, 255), short = "FUN", label = "Fun" },
}

--- Colour, chip text and title of a command category (your own categories get a green chip).
function Kit.category(name: string): Category
	return CATEGORIES[name]
		or { color = Color3.fromRGB(46, 170, 110), short = string.upper(string.sub(name, 1, 4)), label = string.upper(string.sub(name, 1, 1)) .. string.sub(name, 2) }
end

--- Instance.new with properties and children; Parent is set last.
function Kit.new(class: string, props: Props?, children: { Instance }?): any
	local made: any = Instance.new(class)
	local parent: Instance? = nil
	local given: Props = props or {}
	for key, value in given do
		if key == "Parent" then
			parent = value
		else
			made[key] = value
		end
	end
	local kids: { Instance } = children or {}
	for _, child in kids do
		child.Parent = made
	end
	made.Parent = parent
	return made
end

--- The font for command text: monospace, or the theme's own in a look that outlines its text.
function Kit.commandFont(): Font
	local t = Theme.get()
	return if t.ink then t.font else Kit.MONO
end

--- Outlines a text the way the theme asks (nothing in a theme without `ink`).
function Kit.ink(target: Instance, size: number): ()
	local t = Theme.get()
	if t.ink and not target:FindFirstChildOfClass("UIStroke") then
		Kit.new("UIStroke", { Color = Color3.new(0, 0, 0), Thickness = math.max(1.5, size * t.ink), LineJoinMode = Enum.LineJoinMode.Round, Parent = target })
	end
end

--- Quiet text colour: the theme's text pulled toward the panel.
function Kit.dim(): Color3
	local t = Theme.get()
	return t.text:Lerp(t.panel, if t.ink then 0.2 else 0.42) -- outlined text reads at a lighter grey
end

--- Divider / quiet border colour.
function Kit.line(): Color3
	local t = Theme.get()
	return t.panel:Lerp(t.text, 0.16)
end

function Kit.corner(target: Instance, px: number): UICorner
	return Kit.new("UICorner", { CornerRadius = UDim.new(0, px), Parent = target })
end

function Kit.stroke(target: Instance, color: Color3, px: number): UIStroke
	return Kit.new("UIStroke", { Color = color, Thickness = px, ApplyStrokeMode = Enum.ApplyStrokeMode.Border, Parent = target })
end

function Kit.pad(target: Instance, left: number, top: number, right: number?, bottom: number?): UIPadding
	return Kit.new("UIPadding", {
		PaddingLeft = UDim.new(0, left),
		PaddingTop = UDim.new(0, top),
		PaddingRight = UDim.new(0, right or left),
		PaddingBottom = UDim.new(0, bottom or top),
		Parent = target,
	})
end

--- The 1280 x 720 frame everything is placed on, kept centred and fitted to the screen.
function Kit.stage(gui: ScreenGui): Frame
	local stage: Frame = Kit.new("Frame", {
		Name = "Stage",
		Size = UDim2.fromOffset(Kit.STAGE.X, Kit.STAGE.Y),
		AnchorPoint = Vector2.new(0.5, 0.5),
		Position = UDim2.fromScale(0.5, 0.5),
		BackgroundTransparency = 1,
	})
	local scale: UIScale = Kit.new("UIScale", { Parent = stage })
	local camera = workspace.CurrentCamera :: Camera
	local function fit(): ()
		local size = camera.ViewportSize
		scale.Scale = math.max(0.3, math.min(size.X / Kit.STAGE.X, size.Y / Kit.STAGE.Y))
	end
	camera:GetPropertyChangedSignal("ViewportSize"):Connect(fit)
	fit()
	stage.Parent = gui
	return stage
end

--- A themed panel: fill, corners, outline, shadow (Theme.surface). For top-level panels and buttons.
function Kit.surface(parent: Instance, props: Props, fill: Color3?): Frame
	local frame: Frame = Kit.new("Frame", props)
	Theme.surface(frame, fill)
	frame.BackgroundTransparency = Theme.get().alpha or 0
	frame.Parent = parent
	return frame
end

--- A flat rounded box for things inside a panel (rows, cards): fill + corner, optional quiet border.
function Kit.flat(parent: Instance, props: Props, fill: Color3?, bordered: boolean?): Frame
	local frame: Frame = Kit.new("Frame", props)
	frame.BorderSizePixel = 0
	local soft = Theme.get().alpha ~= nil -- a see-through look: fills are see-through too, and borderless
	if fill then
		frame.BackgroundColor3 = fill
		frame.BackgroundTransparency = if soft then 0.35 else 0
	else
		frame.BackgroundTransparency = 1
	end
	Kit.corner(frame, if soft then math.min(16, Theme.get().corner) else 12)
	if bordered and not soft then
		Kit.stroke(frame, Kit.line(), 2)
	end
	frame.Parent = parent
	return frame
end

--- Text. Extra props: Dim = true (quiet colour), Mono = true (command font).
function Kit.label(parent: Instance, text: string, size: number, props: Props?): TextLabel
	local label = Instance.new("TextLabel")
	label.BackgroundTransparency = 1
	label.Text = text
	label.TextSize = size
	label.TextXAlignment = Enum.TextXAlignment.Left
	label.TextTruncate = Enum.TextTruncate.AtEnd
	label.Size = UDim2.new(1, 0, 0, size + 8)
	Theme.text(label, "body")
	local given: Props = props or {}
	for key, value in given do
		if key == "Dim" then
			label.TextColor3 = Kit.dim()
		elseif key == "Mono" then
			label.FontFace = Kit.commandFont()
		else
			(label :: any)[key] = value
		end
	end
	Kit.ink(label, label.TextSize)
	label.Parent = parent
	return label
end

--- A themed button on a coloured surface (default: the accent).
function Kit.button(parent: Instance, text: string, size: number, props: Props, onClick: () -> (), fill: Color3?): TextButton
	local button: TextButton = Kit.new("TextButton", props)
	local color = fill or Theme.get().accent
	button.AutoButtonColor = false
	button.Text = text
	button.TextSize = size
	Theme.surface(button, color)
	Theme.text(button, "button", color)
	button.Activated:Connect(onClick)
	button.Parent = parent
	return button
end

--- A quiet button (close, more, tabs): card fill, quiet border, quiet text.
function Kit.ghost(parent: Instance, text: string, size: number, props: Props, onClick: () -> ()): TextButton
	local button: TextButton = Kit.new("TextButton", props)
	button.AutoButtonColor = false
	button.BorderSizePixel = 0
	button.BackgroundColor3 = Theme.get().card
	button.Text = text
	button.TextSize = size
	button.FontFace = Theme.get().font
	button.TextColor3 = Kit.dim()
	Kit.corner(button, 10)
	if Theme.get().alpha then
		button.BackgroundColor3 = Theme.get().header
		button.BackgroundTransparency = 0.3
		button.TextColor3 = Theme.get().text
	else
		Kit.stroke(button, Kit.line(), 2)
	end
	Kit.ink(button, size)
	button.Activated:Connect(onClick)
	button.Parent = parent
	return button
end

--- An invisible button over the whole of `parent` (rows and cards that are clicked as one).
function Kit.hit(parent: Instance, onClick: () -> ()): TextButton
	local button: TextButton = Kit.new("TextButton", { Name = "Hit", Size = UDim2.fromScale(1, 1), BackgroundTransparency = 1, Text = "", ZIndex = 5 })
	button.Activated:Connect(onClick)
	button.Parent = parent
	return button
end

--- A round avatar headshot.
function Kit.avatar(parent: Instance, userId: number, px: number, props: Props?): ImageLabel
	local image: ImageLabel = Kit.new("ImageLabel", props)
	image.Size = UDim2.fromOffset(px, px)
	image.BackgroundColor3 = Theme.get().card
	image.BorderSizePixel = 0
	image.Image = `rbxthumb://type=AvatarHeadShot&id={userId}&w=150&h=150`
	Kit.new("UICorner", { CornerRadius = UDim.new(1, 0), Parent = image })
	Kit.stroke(image, Kit.line(), 2)
	image.Parent = parent
	return image
end

local function pill(parent: Instance, text: string, size: number, height: number, props: Props?): TextLabel
	local label: TextLabel = Kit.new("TextLabel", props)
	label.AutomaticSize = Enum.AutomaticSize.X
	label.Size = UDim2.fromOffset(0, height)
	label.BorderSizePixel = 0
	label.Text = text
	label.TextSize = size
	Kit.pad(label, 11, 0)
	label.Parent = parent
	return label
end

--- A small coloured pill (a role, a category).
function Kit.tag(parent: Instance, text: string, color: Color3?, props: Props?): TextLabel
	local label = pill(parent, text, 17, 28, props)
	label.BackgroundColor3 = color or Kit.dim()
	label.TextColor3 = Color3.new(1, 1, 1)
	label.FontFace = Theme.get().font
	Kit.new("UICorner", { CornerRadius = UDim.new(1, 0), Parent = label })
	Kit.ink(label, 17)
	return label
end

--- A keyboard key hint.
function Kit.key(parent: Instance, text: string, props: Props?): TextLabel
	local label = pill(parent, text, 17, 30, props)
	label.BackgroundColor3 = Theme.get().card
	label.TextColor3 = Kit.dim()
	label.FontFace = Kit.commandFont()
	Kit.corner(label, 8)
	if Theme.get().alpha then
		label.BackgroundColor3 = Theme.get().header
		label.BackgroundTransparency = 0.3
		label.TextColor3 = Theme.get().text
	else
		Kit.stroke(label, Kit.line(), 2)
	end
	Kit.ink(label, 17)
	return label
end

--- A vertical scrolling list; children stack with `gap` px between them.
function Kit.scroll(parent: Instance, props: Props, gap: number?): ScrollingFrame
	local scroll: ScrollingFrame = Kit.new("ScrollingFrame", props)
	scroll.BackgroundTransparency = 1
	scroll.BorderSizePixel = 0
	scroll.ScrollBarThickness = 6
	scroll.ScrollBarImageColor3 = Kit.dim()
	scroll.CanvasSize = UDim2.new()
	scroll.AutomaticCanvasSize = Enum.AutomaticSize.Y
	Kit.new("UIListLayout", { Padding = UDim.new(0, gap or 0), SortOrder = Enum.SortOrder.LayoutOrder, Parent = scroll })
	scroll.Parent = parent
	return scroll
end

--- Destroys every child of `parent` except layout / padding objects.
function Kit.clear(parent: Instance): ()
	for _, child in parent:GetChildren() do
		if child:IsA("GuiObject") then
			child:Destroy()
		end
	end
end

return Kit
