--!strict
-- CardGrid (ModuleScript, client) — ui-handbook component
-- A list of item cards that works for any "list of things" screen: a shop, an inventory, a pet
-- collection, a quest log, a badge book, a server list. You give it data and say how one card looks;
-- it lays the cards out, sizes the scroll canvas right, reuses cards by key, filters, and pages.
--
--   mode "grid"  : vertical scrolling grid; the column count follows the width (minCardWidth).
--   mode "pages" : fixed pages of columns x rows with < > buttons and dots (a carousel).
--
-- Drop in: ReplicatedStorage/<your folder>/CardGrid. Optional sibling: Motion (cards pop in, press).
--
--   local grid = CardGrid.new({
--       parent = shopPanel.Body,                       -- the box the cards fill
--       mode = "grid",
--       key = function(item) return item.id end,
--       render = function(card, item)                  -- fill the default card (or your own, see `build`)
--           card.Title.Text = item.name
--           card.Image.Image = item.image
--           card.Footer.Text = item.owned and "Owned" or tostring(item.price)
--       end,
--       onActivate = function(item) buy(item.id) end,
--   })
--   grid:setItems(items)                               -- again whenever the data changes
--   grid:setFilter(function(item) return item.tab == "Hats" end)   -- tabs = filters

export type Spec<T> = {
	parent: GuiObject,
	mode: ("grid" | "pages")?,
	key: (item: T) -> string,
	render: (card: any, item: T) -> (),
	build: ((item: T) -> GuiButton)?, -- your own card template (clone it here); default: a plain card
	onActivate: ((item: T) -> ())?,
	cardAspect: number?, -- width / height (default 0.78)
	gap: number?, -- px between cards (default 10). Offset on purpose: a Scale gap in a canvas is short
	minCardWidth: number?, -- grid mode: px; the column count is as many as fit (default 120)
	columns: number?, -- pages mode (default 3)
	rows: number?, -- pages mode (default 1)
	emptyText: string?,
	-- called with the px height the cards need at the current width (after every layout): pass it to
	-- Panel:fitHeight so a window with few cards is not a big empty box
	onContentHeight: ((px: number) -> ())?,
}

-- sizes you can change after creation (e.g. bigger cards on PC, smaller on a phone): grid:setOptions
export type Options = {
	cardAspect: number?,
	minCardWidth: number?,
	columns: number?,
	rows: number?,
}

export type CardGrid<T> = {
	setItems: (self: CardGrid<T>, items: { T }) -> (),
	setFilter: (self: CardGrid<T>, filter: ((item: T) -> boolean)?) -> (),
	refresh: (self: CardGrid<T>) -> (),
	relayout: (self: CardGrid<T>) -> (),
	cardOf: (self: CardGrid<T>, key: string) -> GuiButton?,
	setPage: (self: CardGrid<T>, page: number) -> (),
	setOptions: (self: CardGrid<T>, options: Options) -> (),
	pageCount: (self: CardGrid<T>) -> number,
	destroy: (self: CardGrid<T>) -> (),
}

local CardGrid = {}

local FONT = Font.new("rbxasset://fonts/families/BuilderSans.json", Enum.FontWeight.Bold)

local function sibling(name: string): any?
	local m = script.Parent and script.Parent:FindFirstChild(name)
	if m and m:IsA("ModuleScript") then
		return require(m) :: any
	end
	return nil
end

local Motion = sibling("Motion")
local Theme = sibling("Theme")

local function text(name: string, parent: Instance, pos: UDim2, size: UDim2): TextLabel
	local t = Instance.new("TextLabel")
	t.Name = name
	t.BackgroundTransparency = 1
	t.TextColor3 = Color3.new(1, 1, 1)
	t.FontFace = FONT
	t.TextScaled = true
	t.Position = pos
	t.Size = size
	t.Parent = parent
	return t
end

-- The default card without a picture (render left Image empty): title and footer take the whole card
-- instead of leaving the picture's slot empty.
local function fitDefaultCard(card: GuiButton): ()
	local image = card:FindFirstChild("Image")
	local title = card:FindFirstChild("Title")
	local footer = card:FindFirstChild("Footer")
	if not (image and image:IsA("ImageLabel") and title and title:IsA("TextLabel") and footer and footer:IsA("TextLabel")) then
		return
	end
	local hasPicture = image.Image ~= "" or #image:GetChildren() > 0
	image.Visible = hasPicture
	title.Position = if hasPicture then UDim2.fromScale(0.06, 0.66) else UDim2.fromScale(0.06, 0.18)
	title.Size = if hasPicture then UDim2.fromScale(0.88, 0.14) else UDim2.fromScale(0.88, 0.26)
	footer.Position = if hasPicture then UDim2.fromScale(0.06, 0.82) else UDim2.fromScale(0.06, 0.56)
	footer.Size = if hasPicture then UDim2.fromScale(0.88, 0.13) else UDim2.fromScale(0.88, 0.24)
end

--- The default card: Image (top 64 %), Title, Footer. Restyle it, or pass your own `build`.
function CardGrid.defaultCard(): TextButton
	local card = Instance.new("TextButton")
	card.Text = ""
	card.AutoButtonColor = false
	card.BackgroundColor3 = Color3.fromRGB(44, 40, 62)
	if not Theme then -- the plain look; Theme brings its own corner and outline
		local corner = Instance.new("UICorner")
		corner.CornerRadius = UDim.new(0.08, 0)
		corner.Parent = card
		local stroke = Instance.new("UIStroke")
		stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
		stroke.Color = Color3.fromRGB(20, 18, 30)
		stroke.Thickness = 2
		stroke.Parent = card
	end
	local image = Instance.new("ImageLabel")
	image.Name = "Image"
	image.BackgroundTransparency = 1
	image.ScaleType = Enum.ScaleType.Fit
	image.Position = UDim2.fromScale(0.08, 0.05)
	image.Size = UDim2.fromScale(0.84, 0.6)
	image.Parent = card
	text("Title", card, UDim2.fromScale(0.06, 0.66), UDim2.fromScale(0.88, 0.14))
	local footer = text("Footer", card, UDim2.fromScale(0.06, 0.82), UDim2.fromScale(0.88, 0.13))
	footer.TextColor3 = Color3.fromRGB(255, 214, 102)
	if Theme then
		local t = Theme.get()
		Theme.surface(card, t.card)
		Theme.text(card:FindFirstChild("Title") :: TextLabel, "body")
		Theme.text(footer, "body")
		footer.TextColor3 = t.accent
	end
	return card
end

function CardGrid.new<T>(spec: Spec<T>): CardGrid<T>
	local mode = spec.mode or "grid"
	local aspect = spec.cardAspect or 0.78
	local minCardWidth = spec.minCardWidth or 120
	local columns = spec.columns or 3
	local rows = spec.rows or 1
	local gap = spec.gap or 10
	local items: { T } = {}
	local filter: ((T) -> boolean)? = nil
	local shown: { T } = {}
	local cards: { [string]: GuiButton } = {}
	local page = 1

	-- the box the cards live in
	local view: GuiObject
	local scroll: ScrollingFrame? = nil
	local layout = Instance.new("UIGridLayout")
	layout.SortOrder = Enum.SortOrder.LayoutOrder
	layout.FillDirectionMaxCells = 0
	layout.HorizontalAlignment = Enum.HorizontalAlignment.Left -- never Center: an overflowing row can't scroll to its start
	layout.CellPadding = UDim2.fromOffset(gap, gap)
	if mode == "grid" then
		local s = Instance.new("ScrollingFrame")
		s.Name = "CardScroll"
		s.BackgroundTransparency = 1
		s.BorderSizePixel = 0
		s.Size = UDim2.fromScale(1, 1)
		s.ScrollingDirection = Enum.ScrollingDirection.Y
		s.AutomaticCanvasSize = Enum.AutomaticSize.None -- sized in code (relayout): the automatic size comes out short
		s.ScrollBarThickness = 6
		s.Active = true -- or the mouse wheel zooms the camera instead of scrolling
		s.Parent = spec.parent
		scroll = s
		view = s
	else
		local f = Instance.new("Frame")
		f.Name = "CardPage"
		f.BackgroundTransparency = 1
		f.ClipsDescendants = true
		f.AnchorPoint = Vector2.new(0.5, 0)
		f.Position = UDim2.fromScale(0.5, 0)
		f.Size = UDim2.fromScale(0.86, 0.9) -- room for the < > buttons at the sides and dots below
		f.Parent = spec.parent
		view = f
	end
	local pad = Instance.new("UIPadding")
	pad.PaddingTop = UDim.new(0, gap)
	pad.PaddingBottom = UDim.new(0, gap)
	pad.PaddingLeft = UDim.new(0, gap)
	pad.PaddingRight = UDim.new(0, gap)
	pad.Parent = view
	layout.Parent = view

	local empty = text("Empty", spec.parent, UDim2.fromScale(0.1, 0.4), UDim2.fromScale(0.8, 0.12))
	empty.Text = spec.emptyText or "Nothing here yet"
	empty.Visible = false

	-- pages mode: < > and dots
	local prev: TextButton? = nil
	local nextButton: TextButton? = nil
	local dots: Frame? = nil
	local self = {} :: any

	local function arrow(name: string, label: string, x: number): TextButton
		local b = Instance.new("TextButton")
		b.Name = name
		b.Text = label
		b.FontFace = FONT
		b.TextScaled = true
		b.TextColor3 = Color3.new(1, 1, 1)
		b.BackgroundColor3 = Color3.fromRGB(44, 40, 62)
		b.AutoButtonColor = false
		b.AnchorPoint = Vector2.new(0.5, 0.5)
		b.Position = UDim2.fromScale(x, 0.45)
		b.Size = UDim2.fromScale(0.06, 0.12)
		local a = Instance.new("UIAspectRatioConstraint")
		a.Parent = b
		local c = Instance.new("UICorner")
		c.CornerRadius = UDim.new(0.5, 0)
		c.Parent = b
		local floor = Instance.new("UISizeConstraint")
		floor.MinSize = Vector2.new(44, 44) -- touch floor
		floor.Parent = b
		if Theme then
			Theme.surface(b, Theme.get().accent)
			Theme.text(b, "button", Theme.get().accent)
		end
		b.Parent = spec.parent
		return b
	end
	if mode == "pages" then
		prev = arrow("Prev", "<", 0.035)
		nextButton = arrow("Next", ">", 0.965)
		local d = Instance.new("Frame")
		d.Name = "Dots"
		d.BackgroundTransparency = 1
		d.AnchorPoint = Vector2.new(0.5, 1)
		d.Position = UDim2.fromScale(0.5, 1)
		d.Size = UDim2.fromScale(0.5, 0.06)
		local list = Instance.new("UIListLayout")
		list.FillDirection = Enum.FillDirection.Horizontal
		list.HorizontalAlignment = Enum.HorizontalAlignment.Center
		list.VerticalAlignment = Enum.VerticalAlignment.Center
		list.Padding = UDim.new(0, 6)
		list.Parent = d
		d.Parent = spec.parent
		dots = d
	end

	local fitRows = rows -- pages mode: the rows that fit the view at a readable size (relayout)

	local function perPage(): number
		return columns * fitRows
	end

	local function pages(): number
		return math.max(1, math.ceil(#shown / perPage()))
	end

	local function makeCard(item: T): GuiButton
		local card = if spec.build then spec.build(item) else CardGrid.defaultCard()
		if spec.onActivate then
			card.Activated:Connect(function()
				local k = card:GetAttribute("CardKey")
				for _, it in shown do
					if spec.key(it) == k then
						(spec.onActivate :: (T) -> ())(it)
						return
					end
				end
			end)
		end
		if Motion then
			Motion.bindPress(card)
		end
		return card
	end

	--- Recomputes cell sizes and the canvas from the view's current size. Runs by itself when the
	--- view resizes; call it after you enable a gui that was off (its size was stale while off).
	function self.relayout(_: CardGrid<T>): ()
		local size = view.AbsoluteSize
		if size.X <= 0 or size.Y <= 0 then
			return
		end
		local innerW = size.X - gap * 2
		local innerH = size.Y - gap * 2
		if mode == "grid" then
			local sv = scroll :: ScrollingFrame
			innerW -= sv.ScrollBarThickness
			local cols = math.max(1, math.floor((innerW + gap) / (minCardWidth + gap)))
			local cellW = math.floor((innerW - (cols - 1) * gap) / cols)
			local cellH = math.floor(cellW / aspect)
			layout.CellSize = UDim2.fromOffset(cellW, cellH)
			local lines = math.ceil(#shown / cols)
			local contentH = lines * cellH + math.max(0, lines - 1) * gap + gap * 2
			-- canvas Y scale 1 keeps it at least frame-high; the offset adds what overflows
			sv.CanvasSize = UDim2.new(0, 0, 1, math.max(0, contentH - size.Y))
			if spec.onContentHeight then
				spec.onContentHeight(if #shown == 0 then 120 else contentH)
			end
		else
			local cols = columns
			layout.FillDirectionMaxCells = cols
			local fullW = (innerW - (cols - 1) * gap) / cols
			-- fewer rows beat tiny cards: as many rows as fit at >= 75 % of the width-based size, at least 1
			local fit = math.max(1, math.min(rows, math.floor((innerH + gap) / (fullW / aspect * 0.75 + gap))))
			if fit ~= fitRows then
				fitRows = fit
				page = math.clamp(page, 1, pages())
				task.defer(function()
					self:refresh() -- the cards on a page changed
				end)
			end
			local cellW = fullW
			local cellH = (innerH - (fitRows - 1) * gap) / fitRows
			if cellW / cellH > aspect then -- too wide for the height: narrow the cards, keep the shape
				cellW = cellH * aspect
			else
				cellH = cellW / aspect
			end
			layout.CellSize = UDim2.fromOffset(math.floor(cellW), math.floor(cellH))
			layout.HorizontalAlignment = Enum.HorizontalAlignment.Center -- a page never overflows
			if spec.onContentHeight then
				-- the height the page needs at this width (cards as wide as they can be), divided by the
				-- page's share of the parent (0.9; the dots sit below)
				local pageRows = math.min(rows, math.max(1, math.ceil(#shown / cols)))
				local natural = pageRows * (fullW / aspect) + (pageRows - 1) * gap + gap * 2
				spec.onContentHeight(if #shown == 0 then 120 else natural / 0.9)
			end
		end
	end

	local function renderDots(): ()
		if not dots then
			return
		end
		local d = dots :: Frame
		for _, c in d:GetChildren() do
			if c:IsA("Frame") then
				c:Destroy()
			end
		end
		local n = pages()
		d.Visible = n > 1
		for i = 1, n do
			local dot = Instance.new("Frame")
			dot.Name = "Dot" .. i
			dot.Size = UDim2.fromOffset(if i == page then 18 else 8, 8)
			dot.BackgroundColor3 = Color3.new(1, 1, 1)
			dot.BackgroundTransparency = if i == page then 0 else 0.55
			local c = Instance.new("UICorner")
			c.CornerRadius = UDim.new(0.5, 0)
			c.Parent = dot
			dot.LayoutOrder = i
			dot.Parent = d
		end
		if prev then
			prev.Visible = n > 1
		end
		if nextButton then
			nextButton.Visible = n > 1
		end
	end

	--- Re-renders every shown card from its item (call after the data inside the items changed).
	function self.refresh(_: CardGrid<T>): ()
		local wanted: { [string]: boolean } = {}
		local first, last = 1, #shown
		if mode == "pages" then
			first = (page - 1) * perPage() + 1
			last = math.min(#shown, page * perPage())
		end
		for i = first, last do
			local item = shown[i]
			local k = spec.key(item)
			wanted[k] = true
			local existing: GuiButton? = cards[k]
			local isNew = existing == nil
			local c: GuiButton = existing or makeCard(item)
			cards[k] = c
			c.Name = "Card_" .. k
			c:SetAttribute("CardKey", k)
			c.LayoutOrder = i
			spec.render(c, item)
			if not spec.build then
				fitDefaultCard(c)
			end
			c.Parent = view
			if isNew and Motion then
				Motion.pop(c)
			end
		end
		for k, card in cards do
			if not wanted[k] then
				card:Destroy()
				cards[k] = nil
			end
		end
		empty.Visible = #shown == 0
		renderDots()
		self:relayout()
	end

	local function applyFilter(): ()
		shown = {}
		for _, item in items do
			if not filter or filter(item) then
				table.insert(shown, item)
			end
		end
		page = math.clamp(page, 1, pages())
	end

	function self.setItems(_: CardGrid<T>, list: { T }): ()
		items = list
		applyFilter()
		self:refresh()
	end

	function self.setFilter(_: CardGrid<T>, f: ((T) -> boolean)?): ()
		filter = f
		page = 1
		applyFilter()
		if scroll then
			scroll.CanvasPosition = Vector2.zero -- a new tab starts at the top
		end
		self:refresh()
	end

	function self.setPage(_: CardGrid<T>, n: number): ()
		local target = math.clamp(n, 1, pages())
		if target == page then
			return
		end
		page = target
		self:refresh()
	end

	--- Changes card sizes or the page shape and lays out again. Only the fields you pass change.
	function self.setOptions(_: CardGrid<T>, options: Options): ()
		aspect = options.cardAspect or aspect
		minCardWidth = options.minCardWidth or minCardWidth
		columns = options.columns or columns
		rows = options.rows or rows
		applyFilter() -- the page count follows columns x rows
		self:refresh()
	end

	function self.pageCount(_: CardGrid<T>): number
		return pages()
	end

	function self.cardOf(_: CardGrid<T>, k: string): GuiButton?
		return cards[k]
	end

	local connections = {
		view:GetPropertyChangedSignal("AbsoluteSize"):Connect(function()
			self:relayout()
		end),
	}
	if prev and nextButton then
		table.insert(connections, prev.Activated:Connect(function()
			self:setPage(if page <= 1 then pages() else page - 1) -- wraps around
		end))
		table.insert(connections, nextButton.Activated:Connect(function()
			self:setPage(if page >= pages() then 1 else page + 1)
		end))
	end

	function self.destroy(_: CardGrid<T>): ()
		for _, c in connections do
			c:Disconnect()
		end
		view:Destroy()
		empty:Destroy()
		if prev then
			prev:Destroy()
		end
		if nextButton then
			nextButton:Destroy()
		end
		if dots then
			dots:Destroy()
		end
	end

	return self :: CardGrid<T>
end

return CardGrid
