-- F23 (riding a moving platform) (pathfinding M4).
-- The track of ride.luau: `playtest run` on PF-Bench with this file as `code` (it runs in the Play test's copy
-- of the place, so nothing is left in Edit). probe.mjs writes the ARGS line into both files.
-- Lane i (z = 40 (i - 1)), floors' tops at y = 600: floor A from x = -12 to 0, floor B from x = len (24) to
-- len + 12, and a platform 6 x 1 x 6 that shuttles between them, its edge `gap` (0.2) studs from each floor's
-- edge at the ends, at `speed` (8) studs/s, waiting `dwell` (1) s at each end. `kind`:
--   "tween"     anchored, moved by TweenService (linear);
--   "velocity"  the same, with AssemblyLinearVelocity set to its velocity while it moves;
--   "align"     not anchored: an AlignPosition (MaxVelocity = speed) and a rigid AlignOrientation hold it;
--   "lift"      a tween up and down beside A: floor B is `rise` (12) over A and begins 6.4 from A's edge.
local ARGS: { [string]: any } = { cases = { {} } }

local TweenService = game:GetService("TweenService")
local TOP = 600
local old = workspace:FindFirstChild("PF_Ride")
if old then
	old:Destroy()
end
local folder = Instance.new("Folder")
folder.Name = "PF_Ride"
local function part(name: string, center: Vector3, size: Vector3): Part
	local p = Instance.new("Part")
	p.Name = name
	p.Anchored = true
	p.Size = size
	p.Position = center
	p.Material = Enum.Material.SmoothPlastic
	p.Parent = folder
	return p
end
for i, c in ARGS.cases do
	local z = (i - 1) * 40
	local len, gap, speed, dwell, kind = c.len or 24, c.gap or 0.2, c.speed or 8, c.dwell or 1, c.kind or "tween"
	local rise = c.rise or 12
	part("A" .. i, Vector3.new(-6, TOP - 0.5, z), Vector3.new(12, 1, 12))
	local near, far
	if kind == "lift" then
		part("B" .. i, Vector3.new(12.4, TOP + rise - 0.5, z), Vector3.new(12, 1, 12))
		near, far = Vector3.new(gap + 3, TOP - 0.5, z), Vector3.new(gap + 3, TOP + rise - 0.5, z)
	else
		part("B" .. i, Vector3.new(len + 6, TOP - 0.5, z), Vector3.new(12, 1, 12))
		near, far = Vector3.new(gap + 3, TOP - 0.5, z), Vector3.new(len - gap - 3, TOP - 0.5, z)
	end
	local p = part("P" .. i, near, Vector3.new(6, 1, 6))
	p.Color = Color3.fromRGB(80, 160, 255)
	p:SetAttribute("Near", near)
	p:SetAttribute("Far", far)
	local time = (far - near).Magnitude / speed
	if kind == "align" then
		local anchor = part("Anchor" .. i, near - Vector3.new(0, 30, 0), Vector3.new(1, 1, 1))
		anchor.CanCollide = false
		anchor.Transparency = 1
		local a0 = Instance.new("Attachment")
		a0.Parent = p
		local ap = Instance.new("AlignPosition")
		ap.Mode = Enum.PositionAlignmentMode.OneAttachment
		ap.Attachment0 = a0
		ap.MaxForce = 1e9
		ap.MaxVelocity = speed
		ap.Responsiveness = 200
		ap.Position = near
		ap.Parent = p
		local ao = Instance.new("AlignOrientation")
		ao.Mode = Enum.OrientationAlignmentMode.OneAttachment
		ao.Attachment0 = a0
		ao.RigidityEnabled = true
		ao.CFrame = CFrame.new()
		ao.Parent = p
		p.CustomPhysicalProperties = PhysicalProperties.new(5, 0.6, 0)
		p.Anchored = false
		task.spawn(function()
			while p.Parent do
				ap.Position = far
				task.wait(time + dwell)
				ap.Position = near
				task.wait(time + dwell)
			end
		end)
	else
		local info = TweenInfo.new(time, Enum.EasingStyle.Linear)
		task.spawn(function()
			while p.Parent do
				for _, to in { far, near } do
					if kind == "velocity" then
						p.AssemblyLinearVelocity = (to - p.Position).Unit * speed
					end
					local tween = TweenService:Create(p, info, { Position = to })
					tween:Play()
					tween.Completed:Wait()
					p.AssemblyLinearVelocity = Vector3.zero
					task.wait(dwell)
				end
			end
		end)
	end
end
folder:SetAttribute("Cases", #ARGS.cases)
folder.Parent = workspace
return "built " .. #ARGS.cases
