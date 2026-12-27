--!strict
-- Works out where every part goes at a moment of a clip, and blends clips. Rig2D uses it to prepare the poses and
-- for the short blend into a new clip; call Rig2D from a game, not this.
-- A GuiObject turns around its centre only (AnchorPoint doesn't change that), so each joint is solved here and the
-- label's centre is moved to where the turn puts it.

const Types = require("./Types")

const FADE = 0.2 -- seconds to blend from the old clip into the new one
const CHANNELS = { "r", "x", "y", "s", "sy", "a" }
const REST = { 0, 0, 0, 1, 1, 1 }

type Part = {
	bone: Types.Bone,
	label: ImageLabel,
	parent: Part?,
	pose: { number }, -- one value per channel
	from: { number }, -- the same when the blend started
	x: number,
	y: number,
	r: number,
}
type Fields = { data: Types.Data, labels: { ImageLabel }, parts: { Part }, clip: Types.Clip, time: number, fade: number, mirror: boolean }

const Solver = {}
Solver.__index = Solver
export type Solver = typeof(setmetatable({} :: Fields, Solver))

--- How fast the curve runs through key k: 0 where it turns round or stops, so it never overshoots a key.
const function slope(keys: { Types.Key }, k: number, loop: boolean): number
	const last = #keys
	if last < 2 or (not loop and (k == 1 or k == last)) then
		return 0
	end
	-- A loop's last key is its first one again.
	const a, b = keys[if k == 1 then last - 1 else k - 1], keys[if k == last then 2 else k + 1]
	const start, stop = keys[if k == 1 then last else k], keys[if k == last then 1 else k]
	const before = (start[2] - a[2]) / math.max(start[1] - a[1], 1e-6)
	const after = (b[2] - stop[2]) / math.max(b[1] - stop[1], 1e-6)
	return if before * after > 0 then 2 * before * after / (before + after) else 0
end

--- Value of a key list at time t: a smooth curve through the keys.
const function sample(keys: { Types.Key }, t: number, loop: boolean): number
	for i = 2, #keys do
		const b = keys[i]
		if t <= b[1] then
			const a = keys[i - 1]
			const span = b[1] - a[1]
			const u = if span > 0 then math.clamp((t - a[1]) / span, 0, 1) else 1
			const v = 1 - u
			return a[2] * v * v * (1 + 2 * u) + b[2] * u * u * (3 - 2 * u) + span * u * v * (v * slope(keys, i - 1, loop) - u * slope(keys, i, loop))
		end
	end
	return keys[#keys][2]
end

--- Builds one label per part inside `stage` (its aspect ratio must be data.view's) and shows the first Idle pose.
function Solver.new(stage: GuiObject, data: Types.Data, image: string, mirror: boolean): Solver
	const labels = table.create(#data.bones) :: { ImageLabel }
	const byName: { [string]: Part } = {}
	for order, bone in data.bones do
		const label = Instance.new("ImageLabel")
		label.Name = bone.name
		label.BackgroundTransparency = 1
		label.AnchorPoint = Vector2.new(0.5, 0.5)
		-- One ZIndex for all: then the order below is the drawing order, and characters that overlap never mix their parts.
		label.ZIndex = stage.ZIndex
		label.Image = image
		label.ImageColor3 = Color3.new(bone.tint[1], bone.tint[2], bone.tint[3])
		label.Parent = stage
		labels[order] = label
		byName[bone.name] = { bone = bone, label = label, parent = nil, pose = table.clone(REST), from = table.clone(REST), x = 0, y = 0, r = 0 }
	end

	-- Solving order: a joint after its parent (the drawing order is the bones' own).
	const parts = table.create(#labels) :: { Part }
	const added: { [Part]: boolean } = {}
	const function add(part: Part)
		if added[part] then
			return
		end
		added[part] = true
		part.parent = byName[part.bone.parent]
		if part.parent then
			add(part.parent)
		end
		table.insert(parts, part)
	end
	for _, bone in data.bones do
		add(byName[bone.name])
	end

	const self = setmetatable({ data = data, labels = labels, parts = parts, clip = data.clips.Idle, time = 0, fade = 1, mirror = mirror }, Solver)
	self:Mirror(mirror)
	return self
end

--- Turns the character round: the pictures flip, and Step mirrors the poses.
function Solver.Mirror(self: Solver, mirror: boolean)
	self.mirror = mirror
	for order, bone in self.data.bones do
		const x, w = bone.image.offset[1], bone.image.size[1]
		const label = self.labels[order]
		-- A negative width draws the piece mirrored.
		label.ImageRectOffset = Vector2.new(if mirror then x + w else x, bone.image.offset[2])
		label.ImageRectSize = Vector2.new(if mirror then -w else w, bone.image.size[2])
	end
	self:Step(0)
end

--- Starts a clip; the pose shown now blends into it.
function Solver.Play(self: Solver, clip: string)
	for _, part in self.parts do
		table.move(part.pose, 1, #REST, 1, part.from)
	end
	self.clip = self.data.clips[clip]
	self.time = 0
	self.fade = 0
end

--- Moves the clip on by dt seconds and places every part.
function Solver.Step(self: Solver, dt: number)
	const clip = self.clip
	self.time += dt
	self.fade = math.min(self.fade + dt / FADE, 1)
	const t = if clip.loop then self.time % clip.length else math.min(self.time, clip.length)
	const mix = self.fade * self.fade * (3 - 2 * self.fade)
	const view = self.data.view
	const width, height = view[3] - view[1], view[4] - view[2]
	for _, part in self.parts do
		const bone, pose, from = part.bone, part.pose, part.from
		const track = clip.tracks[bone.name] :: any
		for i, channel in CHANNELS do
			const keys = track and track[channel]
			const goal = if keys then sample(keys, t, clip.loop) elseif i == 6 and bone.hidden then 0 else REST[i]
			-- Alpha switches at once: a half-visible eyelid or flame looks like a mistake.
			pose[i] = if i == 6 then goal else from[i] + (goal - from[i]) * mix
		end

		const parent = part.parent
		const px, py, pr = if parent then parent.x else 0, if parent then parent.y else 0, if parent then parent.r else 0
		const dx = bone.joint[1] - (if parent then parent.bone.joint[1] else 0) + bone.offset[1] + pose[2]
		const dy = bone.joint[2] - (if parent then parent.bone.joint[2] else 0) + bone.offset[2] + pose[3]
		const c, s = math.cos(math.rad(pr)), math.sin(math.rad(pr))
		part.x, part.y, part.r = px + dx * c - dy * s, py + dx * s + dy * c, pr + bone.angle + pose[1]

		const label = part.label
		label.Visible = pose[6] > 0
		if pose[6] > 0 then
			const box, sx, sy = bone.box, pose[4], pose[4] * pose[5]
			const ox, oy = ((box[1] + box[3]) / 2 - bone.joint[1]) * sx, ((box[2] + box[4]) / 2 - bone.joint[2]) * sy
			const jc, js = math.cos(math.rad(part.r)), math.sin(math.rad(part.r))
			const x, y = (part.x + ox * jc - oy * js - view[1]) / width, (part.y + ox * js + oy * jc - view[2]) / height
			label.Position = UDim2.fromScale(if self.mirror then 1 - x else x, y)
			label.Size = UDim2.fromScale((box[3] - box[1]) * sx / width, (box[4] - box[2]) * sy / height)
			label.Rotation = if self.mirror then -part.r else part.r
		end
	end
end

return Solver
