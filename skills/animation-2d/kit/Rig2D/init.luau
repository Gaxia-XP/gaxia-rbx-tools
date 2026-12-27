--!strict
-- Rig2D: plays a 2D cut-out character in a GUI. The poses are worked out once per kind of character and shared by
-- every copy, so a frame costs a table lookup and only the property writes that change something.
--
--   const dragon = Rig2D.new(frame, RedDragon, "rbxassetid://...")
--   RunService.PreRender:Connect(function(dt) dragon:Step(dt) end) -- one connection for all characters
--   dragon:Play("Attack", "Idle")

const Solver = require("@self/Solver")
const Types = require("@self/Types")

export type Data = Types.Data
export type Options = {
	fps: number?, -- poses a second; left out: 15 when `parent` is less than 120 points tall now, else 30
	left: boolean?, -- starts facing left (the art faces right)
}
export type Character = {
	stage: Frame, -- holds the parts; it keeps the character's shape inside `parent`
	Play: (self: Character, clip: string, after: string?) -> (),
	Face: (self: Character, left: boolean) -> (),
	Step: (self: Character, dt: number) -> (),
	Destroy: (self: Character) -> (),
}

type Pose = { position: UDim2, size: UDim2, rotation: number, visible: boolean }
type Baked = { fps: number, count: number, loop: boolean, frames: { { Pose } } } -- frames[pose][part]
type Fields = {
	stage: Frame,
	data: Data,
	fps: number,
	solver: Solver.Solver,
	clips: { [string]: Baked },
	name: string,
	after: string?,
	time: number,
	shown: number, -- index of the pose on the labels, 0 while the solver holds them
	last: { Pose }, -- what the labels hold, empty when the next pose must write everything
}

const SMALL = 120 -- points; below this nobody sees the difference between 15 and 30 poses a second

const Rig2D = {}
Rig2D.__index = Rig2D
type Self = typeof(setmetatable({} :: Fields, Rig2D))

const cache: { [Data]: { [string]: { [string]: Baked } } } = {}

--- Plays every clip once on a hidden solver and keeps what it set on the labels.
const function bake(data: Data, fps: number, left: boolean): { [string]: Baked }
	const kinds = cache[data] or {}
	cache[data] = kinds
	const key = `{fps} {left}`
	if kinds[key] then
		return kinds[key]
	end
	const result: { [string]: Baked } = {}
	const stage = Instance.new("Frame")
	const solver = Solver.new(stage, data, "", left)
	for name, clip in data.clips do
		const steps = math.max(1, math.round(clip.length * fps))
		-- A loop's last pose is its first one again; a one-shot needs its end pose too.
		const count = if clip.loop then steps else steps + 1
		const frames = table.create(count) :: { { Pose } }
		solver:Play(name)
		solver.fade = 1
		for i = 1, count do
			solver.time = (i - 1) / steps * clip.length
			solver:Step(0)
			const pose = table.create(#solver.labels) :: { Pose }
			for order, label in solver.labels do
				pose[order] = { position = label.Position, size = label.Size, rotation = label.Rotation, visible = label.Visible }
			end
			frames[i] = pose
		end
		result[name] = { fps = steps / clip.length, count = count, loop = clip.loop, frames = frames }
	end
	stage:Destroy()
	kinds[key] = result
	return result
end

--- Draws a character inside `parent`, as large as fits, standing on its bottom edge. `image` is the picture that
--- belongs to `data`. It plays Idle; call Step every frame. The first one works out all poses, once for each pose
--- rate and direction: make those on a loading screen when there is one.
function Rig2D.new(parent: GuiObject, data: Data, image: string, options: Options?): Character
	const height = parent.AbsoluteSize.Y -- 0 while `parent` is in no ScreenGui
	const fps = (options and options.fps) or (if height > 0 and height < SMALL then 15 else 30)
	const left = (options and options.left) or false
	const view = data.view
	const stage = Instance.new("Frame")
	stage.Name = "Rig2D"
	stage.BackgroundTransparency = 1
	stage.ZIndex = parent.ZIndex
	stage.AnchorPoint = Vector2.new(0.5, 1)
	stage.Position = UDim2.fromScale(0.5, 1)
	stage.Size = UDim2.fromScale(1, 1)
	const ratio = Instance.new("UIAspectRatioConstraint")
	ratio.AspectRatio = (view[3] - view[1]) / (view[4] - view[2])
	ratio.Parent = stage
	const self = setmetatable({
		stage = stage,
		data = data,
		fps = fps,
		solver = Solver.new(stage, data, image, left),
		clips = bake(data, fps, left),
		name = "Idle",
		after = nil :: string?,
		time = 0,
		shown = 0,
		last = {} :: { Pose },
	}, Rig2D)
	stage.Parent = parent
	return (self :: any) :: Character
end

--- Hands the labels back to the solver, at the pose they show.
const function release(self: Self)
	if self.shown > 0 then
		self.solver.time = (self.shown - 1) / self.clips[self.name].fps
		self.solver:Step(0)
		self.shown = 0
		table.clear(self.last)
	end
end

--- Starts a clip; the pose shown now blends into it. `after` is the clip to go on with when a one-shot ends
--- (without it the end pose stays). Asking again for the loop that is playing changes nothing, so a game may call this
--- every frame.
function Rig2D.Play(self: Self, clip: string, after: string?)
	const unknown = if not self.clips[clip] then clip elseif after and not self.clips[after] then after else nil
	if unknown then
		error(`Rig2D: no clip called "{unknown}"`, 2)
	end
	if clip == self.name and self.clips[clip].loop then
		return
	end
	release(self)
	-- The blend moves joints, not finished poses: blending those would pull the parts apart.
	self.solver:Play(clip)
	self.name, self.after, self.time = clip, after, 0
end

--- Turns the character to the left or back to the right.
function Rig2D.Face(self: Self, left: boolean)
	if left == self.solver.mirror then
		return
	end
	release(self)
	self.solver:Mirror(left)
	self.clips = bake(self.data, self.fps, left)
end

--- Moves the clip on by dt seconds. Between two poses it changes nothing.
function Rig2D.Step(self: Self, dt: number)
	const clip = self.clips[self.name]
	self.time += dt
	if self.after and not clip.loop and self.time * clip.fps >= clip.count - 1 then
		self:Play(self.after)
		return
	end
	if self.solver.fade < 1 then
		self.solver:Step(dt)
		return
	end
	-- Rounded up: a blend ends between two poses, and going on with the earlier one would step back.
	const due = math.ceil(self.time * clip.fps)
	const index = if clip.loop then due % clip.count + 1 else math.min(due + 1, clip.count)
	if index == self.shown then
		return
	end
	self.shown = index
	const last = self.last
	for order, goal in clip.frames[index] do
		const label, old = self.solver.labels[order], last[order]
		if not old or goal.visible ~= old.visible then
			label.Visible = goal.visible
		end
		if goal.visible then
			const all = not old or not old.visible
			if all or goal.position ~= old.position then
				label.Position = goal.position
			end
			if all or goal.size ~= old.size then
				label.Size = goal.size
			end
			if all or goal.rotation ~= old.rotation then
				label.Rotation = goal.rotation
			end
		end
		last[order] = goal
	end
end

--- Removes the character.
function Rig2D.Destroy(self: Self)
	self.stage:Destroy()
end

return Rig2D
