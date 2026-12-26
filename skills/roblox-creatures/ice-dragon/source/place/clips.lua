-- Runs in lune on the PC, never in Studio (so .lua, not .luau). lune run clips <clips_rbx.json> <out.rbxm>: every clip as a KeyframeSequence, for ServerStorage.RBX_ANIMSAVES and `animation publish`
local fs, roblox, process, serde = require("@lune/fs"), require("@lune/roblox"), require("@lune/process"), require("@lune/serde")
local Instance, CFrame, Enum = roblox.Instance, roblox.CFrame, roblox.Enum
local pack = serde.decode("json", fs.readFile(process.args[1]))
local folder = Instance.new("Model")
folder.Name = "IceDragon"
local names = {}
for name in pack.clips do
	table.insert(names, name)
end
table.sort(names)
local function pose(name, weight, parent)
	local p = Instance.new("Pose")
	p.Name, p.Weight, p.Parent = name, weight, parent
	return p
end
for _, name in names do
	local clip = pack.clips[name]
	local sequence = Instance.new("KeyframeSequence")
	sequence.Name, sequence.Loop, sequence.Priority = name, clip.loop, Enum.AnimationPriority[clip.priority]
	for frame, time in clip.times do
		local keyframe = Instance.new("Keyframe")
		keyframe.Time = time
		for _, marker in clip.markers do
			if marker[2] == time then
				local m = Instance.new("KeyframeMarker")
				m.Name, m.Parent = marker[1], keyframe
			end
		end
		local mesh, poses = pose("Dragon", 0, pose("RootPart", 0, keyframe)), {}
		for index, bone in pack.bones do
			local r = ((frame - 1) * #pack.bones + index - 1) * 4
			local p = pose(bone.name, 1, if bone.parent then poses[bone.parent] else mesh)
			local x, y, z = 0, 0, 0
			if bone.name == "Body" then
				x, y, z = clip.pos[frame * 3 - 2], clip.pos[frame * 3 - 1], clip.pos[frame * 3]
			end
			local l = math.sqrt(clip.rot[r + 1] ^ 2 + clip.rot[r + 2] ^ 2 + clip.rot[r + 3] ^ 2 + clip.rot[r + 4] ^ 2)
			p.CFrame = CFrame.new(x, y, z, clip.rot[r + 1] / l, clip.rot[r + 2] / l, clip.rot[r + 3] / l, clip.rot[r + 4] / l)
			poses[bone.name] = p
		end
		keyframe.Parent = sequence
	end
	sequence.Parent = folder
end
fs.writeFile(process.args[2], roblox.serializeModel({ folder }))
print("wrote", #names, "clips")
