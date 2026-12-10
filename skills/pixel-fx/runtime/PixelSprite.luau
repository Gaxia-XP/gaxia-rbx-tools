--!strict
--[[
PixelSprite: the client runtime for pixel-fx sprite sheets (the `sprites` of the generated PixelFxSheets module).

Put this ModuleScript in ReplicatedStorage next to PixelFxSheets and require it from client scripts only. The
server never draws sprites: it fires an event and each client plays the sprite itself.

	local PixelSprite = require(ReplicatedStorage:WaitForChild("PixelSprite"))
	local PixelFxSheets = require(ReplicatedStorage:WaitForChild("PixelFxSheets"))
	local critHit = PixelFxSheets.sprites.CritHit
	task.spawn(PixelSprite.preload, { critHit }) -- the first play shows at once instead of popping in
	local hit = PixelSprite.attach(part, critHit, { pxStuds = PixelFxSheets.pxStuds, front = 0.6 })
	hit:play() -- a one-shot hides itself at its end; play() again restarts it

What attach() does, in order:
	1. Checks the sheet before it touches the host: no pages, or a page whose image id is "" (not uploaded
	   yet), is an error. Then a host that is not a BasePart, Attachment or GuiObject is an error.
	2. A BasePart or Attachment host gets a camera-facing BillboardGui (Adornee and Parent = the host,
	   LightInfluence 0, AlwaysOnTop false): cellW x cellH art pixels of pxStuds studs each, offset so the
	   sheet's pivot sits on the host, `front` studs toward the camera.
	3. A GuiObject host gets the ImageLabel itself: cellW x cellH art pixels of pxSize screen pixels each,
	   its AnchorPoint on the pivot, at the host's centre.
	4. The ImageLabel is Pixelated, has no background, shows one cell (ImageRectSize) and stays hidden
	   (Visible false) until play().
	5. The player destroys itself when the host is destroyed, or leaves the DataModel after it has been in
	   it. A host built off-tree and parented later ("parent last") keeps its player until then.

Cost: one Heartbeat connection drives every playing player; the first play() connects it and it is
disconnected when none play. Each frame a player takes its frame from the clock (a hitch skips frames, it
never slows the animation down), writes ImageRectOffset only when the frame changes and Image only when
the page changes; the only allocation is the Vector2 of a changed frame. Loading the module and the pure
helpers (frameAt, rectFor) touch no Roblox API, so they run in the plain `luau` CLI.
]]

--- One sprite sheet (a PixelFxSheets.sprites entry): `frames` cells, row-major from each page's top-left,
--- `framesPerPage` per page in `images`; cell size and pivot in art pixels from the cell's top-left.
export type SheetDef = { images: { string }, cellW: number, cellH: number, cols: number, rows: number, frames: number, framesPerPage: number, fps: number, loop: boolean, pivotX: number, pivotY: number }

--- attach() options. `pxStuds`: studs per art pixel on a BasePart or Attachment (default 0.145,
--- PixelFxSheets.pxStuds). `front`: studs toward the camera (default 0). `pxSize`: screen pixels per art
--- pixel in a GuiObject (default 1).
export type Options = { pxStuds: number?, front: number?, pxSize: number? }

--- A sprite attached to a host by attach().
export type Player = {
	--- Plays from the first frame (restarts a playing sprite). A one-shot hides itself at its end, a loop
	--- runs until stop(). Does nothing after destroy().
	play: (self: Player) -> (),
	--- Stops and hides the sprite; play() starts it again from the first frame.
	stop: (self: Player) -> (),
	--- Stops, removes the sprite's gui and forgets the host. Safe to call twice.
	destroy: (self: Player) -> (),
}

-- One attached sprite.
type State = {
	def: SheetDef,
	gui: Instance, -- the BillboardGui, or the ImageLabel itself in a GuiObject host
	label: ImageLabel,
	started: number, -- os.clock() at play()
	frame: number, -- the frame on the label
	page: number, -- the page on the label
	slot: number, -- index in `playing`, 0 while not playing
	inGame: boolean, -- the host has been inside the DataModel since attach()
	hostMoved: RBXScriptConnection?,
	hostDestroying: RBXScriptConnection?,
	destroyed: boolean,
}

const PX_STUDS = 0.145 -- studs per art pixel (PixelFxSheets.pxStuds)
const FRONT    = 0 -- studs toward the camera
const PX_SIZE  = 1 -- screen pixels per art pixel
const GUI_NAME = "PixelSprite"

-- attach() without options
const NO_OPTIONS: Options = table.freeze({})

-- Every playing player; the Heartbeat is connected while it is not empty.
const playing: { State } = {}
local heartbeat: RBXScriptConnection? = nil

--- The 0-based frame of `def` at `age` seconds after play(): 0 before the start, wrapped for a loop, nil
--- once a one-shot has ended (age >= frames / fps). Pure, O(1).
local function frameAt(def: SheetDef, age: number): number?
	if age < 0 then
		return 0
	end
	const frame = math.floor(age * def.fps)
	if def.loop then
		return frame % def.frames
	end
	if age >= def.frames / def.fps then
		return nil
	end
	-- age * fps can round up to `frames` just before the end
	return math.min(frame, def.frames - 1)
end

--- Where frame `frame` (0-based) of `def` lies: its page (1-based index into def.images), then the cell's
--- offset X, offset Y, size X and size Y in image pixels. Pure, O(1).
local function rectFor(def: SheetDef, frame: number): (number, number, number, number, number)
	const page = frame // def.framesPerPage
	const cell = frame - page * def.framesPerPage
	const row = cell // def.cols
	return page + 1, (cell - row * def.cols) * def.cellW, row * def.cellH, def.cellW, def.cellH
end

-- Puts `frame` on the label: Image only on a page change, ImageRectOffset only on a frame change.
local function show(state: State, frame: number): ()
	if frame == state.frame then
		return
	end
	state.frame = frame
	const page, offsetX, offsetY = rectFor(state.def, frame)
	if page ~= state.page then
		state.page = page
		state.label.Image = state.def.images[page]
	end
	state.label.ImageRectOffset = Vector2.new(offsetX, offsetY)
end

-- Takes the player out of `playing` (swap-remove, O(1)); the last one out disconnects the Heartbeat.
local function leave(state: State): ()
	const slot = state.slot
	if slot == 0 then
		return
	end
	const last = #playing
	const moved = playing[last]
	playing[slot] = moved
	moved.slot = slot
	playing[last] = nil
	state.slot = 0
	if #playing == 0 and heartbeat then
		heartbeat:Disconnect()
		heartbeat = nil
	end
end

-- The shared Heartbeat: moves every playing player to its frame; a finished one-shot hides and leaves.
-- Walks backwards, so a swap-remove only moves an entry that was already stepped.
local function step(): ()
	const now = os.clock()
	for i = #playing, 1, -1 do
		const state = playing[i]
		const frame = frameAt(state.def, now - state.started)
		if frame ~= nil then
			show(state, frame)
		else
			state.label.Visible = false
			leave(state)
		end
	end
end

-- Adds the player to `playing`; the first one in connects the Heartbeat.
local function join(state: State): ()
	if state.slot ~= 0 then
		return
	end
	const slot = #playing + 1
	playing[slot] = state
	state.slot = slot
	if not heartbeat then
		heartbeat = game:GetService("RunService").Heartbeat:Connect(step)
	end
end

local function playSprite(state: State): ()
	if state.destroyed then
		return
	end
	state.started = os.clock()
	show(state, 0)
	state.label.Visible = true
	join(state)
end

local function stopSprite(state: State): ()
	state.label.Visible = false
	leave(state)
end

local function destroySprite(state: State): ()
	if state.destroyed then
		return
	end
	state.destroyed = true
	leave(state)
	const hostMoved = state.hostMoved
	if hostMoved then
		hostMoved:Disconnect()
	end
	const hostDestroying = state.hostDestroying
	if hostDestroying then
		hostDestroying:Disconnect()
	end
	state.gui:Destroy()
end

--- Attaches a sprite of `def` to `host` (a BasePart or Attachment: a camera-facing BillboardGui; a
--- GuiObject: an ImageLabel) and returns its Player, hidden until play(). Errors when `def` has no pages, a
--- page is not uploaded (image id "") or the host is another class. The player destroys itself when the
--- host is destroyed, or leaves the DataModel after having been in it, so a host may be built off-tree and
--- parented after attach(). Creates two instances (one in a GuiObject), two connections (AncestryChanged,
--- Destroying) and the Player.
local function attach(host: Instance, def: SheetDef, opts: Options?): Player
	if #def.images == 0 then
		error("PixelSprite: the sheet has no pages (images is empty)", 2)
	end
	for page, image in def.images do
		if image == "" then
			error(`PixelSprite: page {page} has no image id (not uploaded: upload it and run record)`, 2)
		end
	end
	const world = host:IsA("BasePart") or host:IsA("Attachment")
	if not world and not host:IsA("GuiObject") then
		error(`PixelSprite: the host must be a BasePart, Attachment or GuiObject, not a {host.ClassName}`, 2)
	end
	const options = opts or NO_OPTIONS
	const label = Instance.new("ImageLabel")
	label.Name = GUI_NAME
	label.BackgroundTransparency = 1
	label.ResampleMode = Enum.ResamplerMode.Pixelated
	label.Image = def.images[1]
	label.ImageRectSize = Vector2.new(def.cellW, def.cellH)
	label.Visible = false
	local gui: Instance = label
	if world then
		const pxStuds = options.pxStuds or PX_STUDS
		const billboard = Instance.new("BillboardGui")
		billboard.Name = GUI_NAME
		billboard.Adornee = host
		billboard.LightInfluence = 0
		billboard.AlwaysOnTop = false
		billboard.Size = UDim2.fromScale(def.cellW * pxStuds, def.cellH * pxStuds)
		-- the gui is centred on the host: move it so the pivot lands there (art Y runs down, studs Y up)
		billboard.StudsOffset = Vector3.new((def.cellW / 2 - def.pivotX) * pxStuds, (def.pivotY - def.cellH / 2) * pxStuds, options.front or FRONT)
		label.Size = UDim2.fromScale(1, 1)
		label.Parent = billboard
		billboard.Parent = host
		gui = billboard
	else
		const pxSize = options.pxSize or PX_SIZE
		label.Size = UDim2.fromOffset(def.cellW * pxSize, def.cellH * pxSize)
		label.AnchorPoint = Vector2.new(def.pivotX / def.cellW, def.pivotY / def.cellH)
		label.Position = UDim2.fromScale(0.5, 0.5)
		label.Parent = host
	end
	-- the label shows frame 0 of page 1 already
	const state: State = {
		def = def,
		gui = gui,
		label = label,
		started = 0,
		frame = 0,
		page = 1,
		slot = 0,
		inGame = host:IsDescendantOf(game),
		hostMoved = nil,
		hostDestroying = nil,
		destroyed = false,
	}
	-- leaving the DataModel counts only after the host has been in it (a host built off-tree moves first)
	state.hostMoved = host.AncestryChanged:Connect(function(): ()
		if host:IsDescendantOf(game) then
			state.inGame = true
		elseif state.inGame then
			destroySprite(state)
		end
	end)
	state.hostDestroying = host.Destroying:Connect(function(): ()
		destroySprite(state)
	end)
	return {
		play = function(_self: Player): ()
			playSprite(state)
		end,
		stop = function(_self: Player): ()
			stopSprite(state)
		end,
		destroy = function(_self: Player): ()
			destroySprite(state)
		end,
	}
end

--- Loads every page of `defs` so the first play() does not pop in: one ContentProvider:PreloadAsync over
--- the image ids. Yields until they load; call it with task.spawn when the caller must not wait.
local function preload(defs: { SheetDef }): ()
	local count = 0
	for _, def in defs do
		count += #def.images
	end
	const ids: { string } = table.create(count)
	for _, def in defs do
		for _, image in def.images do
			table.insert(ids, image)
		end
	end
	game:GetService("ContentProvider"):PreloadAsync(ids)
end

const PixelSprite = {
	frameAt = frameAt,
	rectFor = rectFor,
	attach = attach,
	preload = preload,
}

return PixelSprite
