--!strict
--!native
-- ============================================================
-- IceDragonPreview (ModuleScript)
-- Location : ReplicatedStorage/IceDragonPreview
-- Purpose  : Builds the dragon in this client's memory from the packed data below it, so the
--            model, its effects and its clips can be reviewed before anything is uploaded.
--            Studio only: a published game uses the uploaded model instead.
-- API      : Preview.build() -> (Model, textures)
-- Cost     : about a second, once; ~4 MB of texture memory.
-- ============================================================

const AssetService = game:GetService("AssetService")
const EncodingService = game:GetService("EncodingService")
const HttpService = game:GetService("HttpService")
const KeyframeSequenceProvider = game:GetService("KeyframeSequenceProvider")

type BoneInfo = { name: string, parent: string?, pos: { number } }
type Clip = {
	loop: boolean,
	seconds: number,
	priority: string,
	times: { number },
	markers: { { any } },
	rot: { number },
	pos: { number },
}
type Pack = { bones: { BoneInfo }, clips: { [string]: Clip }, feet: number, size: { number }, center: { number } }

--- Effect textures by name, ready for `TextureContent`.
export type Textures = { [string]: Content }

const data = script:WaitForChild("Data")

local function read(name: string): buffer
	const parts: { string } = {}
	local index = 1
	while true do
		const value = data:FindFirstChild(`{name}_{index}`) :: StringValue?
		if not value then
			break
		end
		parts[index] = value.Value
		index += 1
	end
	assert(#parts > 0, `no data named {name}`)
	const packed = EncodingService:Base64Decode(buffer.fromstring(table.concat(parts)))
	return EncodingService:DecompressBuffer(packed, Enum.CompressionAlgorithm.Zstd)
end

--- Turns planar bytes (all red, then all green, ...) into an EditableImage.
local function toImage(planar: buffer, offset: number, width: number, height: number, channels: number): Content
	const count = width * height
	const pixels = buffer.create(count * 4)
	buffer.fill(pixels, 0, 255)
	for channel = 0, channels - 1 do
		const from = offset + channel * count
		for i = 0, count - 1 do
			buffer.writeu8(pixels, i * 4 + channel, buffer.readu8(planar, from + i))
		end
	end
	const image = AssetService:CreateEditableImage({ Size = Vector2.new(width, height) })
	image:WritePixelsBuffer(Vector2.zero, Vector2.new(width, height), pixels)
	return Content.fromObject(image)
end

local function toMeshPart(raw: buffer, bones: { BoneInfo }?): MeshPart
	const mesh = AssetService:CreateEditableMesh()
	const boneIds: { number } = {}
	if bones then
		const byName: { [string]: number } = {}
		for index, bone in bones do
			const info: { [string]: any } = {
				Name = bone.name,
				CFrame = CFrame.new(bone.pos[1], bone.pos[2], bone.pos[3]),
				Virtual = false,
			}
			if bone.parent then
				info.ParentId = byName[bone.parent]
			end
			const id = (mesh :: any):AddBone(info)
			boneIds[index] = id
			byName[bone.name] = id
		end
	end
	const vertexCount, triangleCount = buffer.readu16(raw, 0), buffer.readu16(raw, 2)
	const skinned = buffer.readu8(raw, 4) == 1
	local at = 5
	const vertices = table.create(vertexCount, 0)
	for i = 1, vertexCount do
		const vertex = mesh:AddVertex(
			Vector3.new(buffer.readf32(raw, at), buffer.readf32(raw, at + 4), buffer.readf32(raw, at + 8))
		)
		vertices[i] = vertex
		at += 12
		if skinned then
			const ids: { number }, weights: { number } = {}, {}
			for k = 0, 3 do
				const weight = buffer.readu8(raw, at + 4 + k)
				if weight > 0 then
					ids[#ids + 1] = boneIds[buffer.readu8(raw, at + k) + 1]
					weights[#weights + 1] = weight / 255
				end
			end
			(mesh :: any):SetVertexBones(vertex, ids);
			(mesh :: any):SetVertexBoneWeights(vertex, weights)
			at += 8
		end
	end
	for _ = 1, triangleCount do
		const face = mesh:AddTriangle(
			vertices[buffer.readu16(raw, at) + 1],
			vertices[buffer.readu16(raw, at + 2) + 1],
			vertices[buffer.readu16(raw, at + 4) + 1]
		)
		const normal = mesh:AddNormal(
			Vector3.new(buffer.readf32(raw, at + 6), buffer.readf32(raw, at + 10), buffer.readf32(raw, at + 14))
		)
		mesh:SetFaceNormals(face, { normal, normal, normal })
		const uvs = table.create(3, 0)
		for k = 0, 2 do
			uvs[k + 1] = mesh:AddUV(Vector2.new(buffer.readf32(raw, at + 18 + k * 8), buffer.readf32(raw, at + 22 + k * 8)))
		end
		mesh:SetFaceUVs(face, uvs)
		at += 42
	end
	const part = AssetService:CreateMeshPartAsync(Content.fromObject(mesh), {
		CollisionFidelity = Enum.CollisionFidelity.Box,
	})
	part.CanCollide, part.CanQuery, part.CanTouch = false, false, false
	part.Massless = true
	part.Material = Enum.Material.SmoothPlastic
	return part
end

--- The clip as a KeyframeSequence for a rig whose bones rest without rotation.
local function toSequence(name: string, clip: Clip, bones: { BoneInfo }): KeyframeSequence
	const sequence = Instance.new("KeyframeSequence")
	sequence.Name = name
	sequence.Loop = clip.loop
	sequence.Priority = (Enum.AnimationPriority :: any)[clip.priority]
	const rot, pos, boneCount = clip.rot, clip.pos, #bones
	for frame, time in clip.times do
		const keyframe = Instance.new("Keyframe")
		keyframe.Time = time
		for _, marker in clip.markers do
			if marker[2] == time then
				const instance = Instance.new("KeyframeMarker")
				instance.Name = marker[1]
				instance.Parent = keyframe
			end
		end
		const root = Instance.new("Pose")
		root.Name = "RootPart"
		root.Weight = 0
		const mesh = Instance.new("Pose")
		mesh.Name = "Dragon"
		mesh.Weight = 0
		mesh.Parent = root
		const poses: { [string]: Pose } = {}
		for index, bone in bones do
			const r = ((frame - 1) * boneCount + index - 1) * 4
			const pose = Instance.new("Pose")
			pose.Name = bone.name
			local offset = Vector3.zero
			if bone.name == "Body" then
				offset = Vector3.new(pos[frame * 3 - 2], pos[frame * 3 - 1], pos[frame * 3])
			end
			pose.CFrame = CFrame.new(offset.X, offset.Y, offset.Z, rot[r + 1], rot[r + 2], rot[r + 3], rot[r + 4])
			poses[bone.name] = pose
			pose.Parent = if bone.parent then poses[bone.parent] else mesh
		end
		root.Parent = keyframe
		keyframe.Parent = sequence
	end
	return sequence
end

const Preview = {}

--- Builds the model (not parented) and the effect textures. Yields for about a second.
function Preview.build(): (Model, Textures)
	const pack: Pack = HttpService:JSONDecode(buffer.tostring(read("Clips")))
	const color = toImage(read("Color"), 0, 1024, 1024, 3)

	const model = Instance.new("Model")
	model.Name = "IceDragon"
	const rootPart = Instance.new("Part")
	rootPart.Name = "RootPart"
	rootPart.Size = Vector3.new(4.5, 5, 12)
	rootPart.Transparency = 1
	rootPart.Anchored = true
	rootPart.CanCollide, rootPart.CanQuery, rootPart.CanTouch = false, false, false
	rootPart.Parent = model
	model.PrimaryPart = rootPart

	const dragon = toMeshPart(read("Mesh"), pack.bones)
	dragon.Name = "Dragon"
	dragon.TextureContent = color
	const byName: { [string]: Bone } = {}
	const positions: { [string]: Vector3 } = {}
	for _, info in pack.bones do
		const bone = Instance.new("Bone")
		bone.Name = info.name
		const here = Vector3.new(info.pos[1], info.pos[2], info.pos[3])
		positions[info.name] = here
		bone.CFrame = CFrame.new(if info.parent then here - positions[info.parent] else here)
		byName[info.name] = bone
		bone.Parent = if info.parent then byName[info.parent] else dragon
	end
	dragon.Parent = model

	-- The root sits over the feet's middle: its height above the floor is the attribute HipHeight
	const hipHeight = 5
	const motor = Instance.new("Motor6D")
	motor.Name = "Dragon"
	motor.Part0, motor.Part1 = rootPart, dragon
	motor.C0 = CFrame.new(pack.center[1], pack.center[2] - hipHeight, pack.center[3])
	motor.Parent = rootPart
	model:SetAttribute("HipHeight", hipHeight)

	const controller = Instance.new("AnimationController")
	Instance.new("Animator").Parent = controller
	controller.Parent = model

	const animations = Instance.new("Folder")
	animations.Name = "Animations"
	for name, clip in pack.clips do
		const animation = Instance.new("Animation")
		animation.Name = name
		animation.AnimationId = KeyframeSequenceProvider:RegisterKeyframeSequence(toSequence(name, clip, pack.bones))
		animation.Parent = animations
	end
	animations.Parent = model

	const crystal = toMeshPart(read("Crystal"))
	crystal.Name = "Crystal"
	crystal.TextureContent = color
	crystal.Anchored = true
	crystal.Parent = script

	-- Particles don't draw an EditableImage in a live window (Studio, 2026-12), so the preview reads the
	-- pictures from Studio's own content folder; reopen.ps1 copies them there.
	const textures: Textures = {}
	for _, name in { "Shard", "Chip", "Puff", "Flake", "Ring", "Streak", "Sweep", "Frost", "Wave" } do
		textures[name] = Content.fromUri(`rbxasset://textures/icedragon/{name}.png`)
	end
	return model, textures
end

return Preview
