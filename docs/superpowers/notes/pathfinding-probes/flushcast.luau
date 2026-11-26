-- Probe (Edit mode): a Blockcast that starts flush against a face, or a little inside it (fact F21).
-- A wall 1 x 12 x 24 with its near face at x = FACE; a box 2 x 2 x 2 before it with `gap` studs between the
-- two faces (negative: inside the wall), cast along +x and along a jump's first step. Also what GetPartsInPart
-- says about the same box, and the cast again from `back` studs further back.
--   node docs/superpowers/notes/pathfinding-probes/edit-file.mjs docs/superpowers/notes/pathfinding-probes/flushcast.luau
local HttpService = game:GetService("HttpService")
local out = {}
for _, FACE in { -604.5, 37.3 } do
	local wall = Instance.new("Part")
	wall.Anchored = true
	wall.Size = Vector3.new(1, 12, 24)
	wall.Position = Vector3.new(FACE + 0.5, 906, 0)
	wall.Name = "PF_FlushProbe"
	wall.Parent = workspace
	local template = Instance.new("Part")
	template.Size = Vector3.new(2, 2, 2)
	local params = RaycastParams.new()
	local overlap = OverlapParams.new()
	local rows = {}
	for _, gap in { 0.1, 0.02, 0.01, 0.005, 0.001, 0.0001, 0, -0.0001, -0.001, -0.005, -0.01, -0.02, -0.05 } do
		local center = Vector3.new(FACE - gap - 1, 903, 0.5)
		template.CFrame = CFrame.new(center)
		local row = { gap = gap, overlap = #workspace:GetPartsInPart(template, overlap) > 0 }
		for name, travel in { along = Vector3.new(1, 0, 0), step = Vector3.new(0.32, 1.03, 0) } do
			row[name] = workspace:Blockcast(CFrame.new(center), template.Size, travel, params) ~= nil
			local backs = {}
			for _, back in { 0.001, 0.005, 0.01, 0.02, 0.05, 0.1 } do
				local dir = travel.Unit
				local r = workspace:Blockcast(CFrame.new(center - dir * back), template.Size, travel + dir * back, params)
				table.insert(backs, if r then string.format("%g:%.4f", back, r.Distance) else string.format("%g:-", back))
			end
			row[name .. "_back"] = table.concat(backs, " ")
		end
		table.insert(rows, row)
	end
	-- two steps of a flight: the first ends `short` studs before the face (it touches nothing), the second goes on
	local two = {}
	for _, short in { 0.01, 0.001, 0.0001, 0.00005, 0 } do
		local travel = Vector3.new(0.32, 0, 0)
		local start = Vector3.new(FACE - short - 1 - 0.32, 903, 0.5)
		local first = workspace:Blockcast(CFrame.new(start), template.Size, travel, params) ~= nil
		local second = workspace:Blockcast(CFrame.new(start + travel), template.Size, travel, params) ~= nil
		template.CFrame = CFrame.new(start + travel * 2)
		local ends = #workspace:GetPartsInPart(template, overlap) > 0
		table.insert(two, string.format("%g: first %s, second %s, end box in the wall %s", short, tostring(first), tostring(second), tostring(ends)))
	end
	out[tostring(FACE) .. " two steps"] = two
	out[tostring(FACE)] = rows
	wall:Destroy()
	template:Destroy()
end
return HttpService:JSONEncode(out)
