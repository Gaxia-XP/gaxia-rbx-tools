--!strict
-- ============================================================
-- IceDragonDemo (LocalScript)
-- Location : StarterPlayer/StarterPlayerScripts/IceDragonDemo
-- Purpose  : Review place: builds the dragon on this client and gives every clip a button.
--            Attacks get a practice post, so the hit effect shows only on a real touch.
-- ============================================================

const Players = game:GetService("Players")
const ReplicatedStorage = game:GetService("ReplicatedStorage")
const RunService = game:GetService("RunService")
const TweenService = game:GetService("TweenService")

const Preview = require(ReplicatedStorage:WaitForChild("IceDragonPreview")) :: any
const IceDragon = require(ReplicatedStorage:WaitForChild("IceDragon")) :: any

const HOVER_HEIGHT = 5
const LABELS: { { string } } = {
	{ "Idle", "ยืน" }, { "Walk", "เดิน" }, { "Run", "วิ่ง" }, { "TakeOff", "บินขึ้น" }, { "Hover", "ลอยตัว" },
	{ "Fly", "บิน" }, { "Glide", "ร่อน" }, { "Land", "ลงพื้น" }, { "Roar", "คำราม" }, { "IceBreath", "พ่นน้ำแข็ง" },
	{ "Claw", "ตะปบ" }, { "Bite", "กัด" }, { "TailSwipe", "ฟาดหาง" }, { "Hurt", "โดนตี" }, { "Sleep", "นอน" }, { "Death", "ตาย" },
}
--- Circles for the moving clips: studs per second, radius, height.
const PATHS: { [string]: { number } } = { Walk = { 2.4, 16, 0 }, Run = { 10, 26, 0 }, Fly = { 30, 48, 20 }, Glide = { 26, 48, 20 } }
--- Where the practice post stands for each attack, from the dragon's middle.
const POSTS: { [string]: Vector3 } = { Claw = Vector3.new(0.5, 1.9, -7.5), Bite = Vector3.new(0, 4.9, -12.2), TailSwipe = Vector3.new(-7.6, 3, 10) }

const model, textures = Preview.build()
const hip: number = model:GetAttribute("HipHeight")
const home = CFrame.new(0, hip, 0)
model:PivotTo(home)
model.Parent = workspace
const dragon = IceDragon.new(model, textures, ReplicatedStorage.IceDragonPreview:WaitForChild("Crystal"))

local height = 0
local path: { number }? = nil
local angle = 0
local token = 0

const post = Instance.new("Part")
post.Name = "PracticePost"
post.Color, post.Material, post.Transparency = Color3.fromRGB(120, 170, 215), Enum.Material.Glass, 0.15
post.Anchored, post.CanCollide = true, false

dragon.hit:Connect(function(_: string, at: CFrame): ()
	if post.Parent then
		const p = post.CFrame:PointToObjectSpace(at.Position)
		const half = post.Size / 2
		const nearest = Vector3.new(math.clamp(p.X, -half.X, half.X), math.clamp(p.Y, -half.Y, half.Y), math.clamp(p.Z, -half.Z, half.Z))
		if (nearest - p).Magnitude < 3 then
			dragon:impact(post.CFrame:PointToWorldSpace(nearest))
		end
	end
end)

const lift = Instance.new("NumberValue")
lift.Changed:Connect(function(value: number): ()
	height = value
end)
local function rise(to: number, seconds: number, delay: number, style: Enum.EasingStyle): ()
	TweenService:Create(lift, TweenInfo.new(seconds, style, Enum.EasingDirection.InOut, 0, false, delay), { Value = to }):Play()
end

local function show(name: string): ()
	token += 1
	const mine = token
	path = PATHS[name]
	post.Parent = nil
	if path then
		lift.Value = path[3]
		dragon:play(name)
		return
	end
	if name == "TakeOff" then
		lift.Value = 0
		rise(HOVER_HEIGHT, 0.9, 0.6, Enum.EasingStyle.Sine)
	elseif name == "Hover" then
		lift.Value = HOVER_HEIGHT
	elseif name == "Land" then
		lift.Value = HOVER_HEIGHT
		rise(0, 0.75, 0, Enum.EasingStyle.Quad)
	else
		lift.Value = 0
	end
	const at = POSTS[name]
	if at then
		post.Size = Vector3.new(1.6, at.Y * 2, 1.6)
		post.CFrame = CFrame.new(at)
		post.Parent = workspace
	end
	for _, other in { "Death", "Sleep" } do
		if other ~= name and dragon.tracks[other] then
			dragon.tracks[other]:Stop(0.2)
		end
	end
	const track: AnimationTrack = dragon:play(name)
	if not track.Looped then
		if name ~= "Death" then
			dragon:play(if name == "TakeOff" then "Hover" else "Idle")
			return
		end
		-- the fallen dragon stays down until the next button
		task.delay(track.Length - 0.05, function(): ()
			if token == mine then
				track:AdjustSpeed(0)
			end
		end)
	end
end

RunService.PreAnimation:Connect(function(dt: number): ()
	if path then
		angle += dt * path[1] / path[2]
		const radius = path[2]
		const bank = if path[3] > 0 then math.rad(12) else 0
		const at = Vector3.new(math.cos(angle) * radius, hip + height, math.sin(angle) * radius)
		const ahead = Vector3.new(-math.sin(angle), 0, math.cos(angle))
		model:PivotTo(CFrame.lookAlong(at, ahead) * CFrame.Angles(0, 0, -bank))
	else
		model:PivotTo(home + Vector3.yAxis * height)
	end
end)

-- Buttons: two rows under the top bar, clear of the thumbstick and the jump button
const gui = Instance.new("ScreenGui")
gui.Name = "IceDragonButtons"
gui.ResetOnSpawn = false
const strip = Instance.new("Frame")
strip.Size, strip.Position = UDim2.new(1, -24, 0, 0), UDim2.fromOffset(12, 58)
strip.AutomaticSize = Enum.AutomaticSize.Y
strip.BackgroundTransparency = 1
const row = Instance.new("UIListLayout")
row.FillDirection, row.Padding = Enum.FillDirection.Horizontal, UDim.new(0, 6)
row.Wraps, row.SortOrder = true, Enum.SortOrder.LayoutOrder
row.Parent = strip
--- Fixed review cameras: where from, and what they look at, both from the dragon's middle.
const VIEWS: { { any } } = {
	{ "กล้อง: ผู้เล่น" },
	{ "กล้อง: ข้าง", Vector3.new(-24, 7.5, -8), Vector3.new(0, 3.8, -1) },
	{ "กล้อง: หน้า", Vector3.new(-13, 4, -23), Vector3.new(0, 4.4, 0) },
	{ "กล้อง: ขวา", Vector3.new(19, 4, -17), Vector3.new(0, 4, -3) },
	{ "กล้อง: กว้าง", Vector3.new(-27, 9, -21), Vector3.new(0, 2.5, -9) },
	{ "กล้อง: ใกล้", Vector3.new(-7, 6.5, -16), Vector3.new(0, 5.6, -5) },
}
local view = 1
const cameraButton = Instance.new("TextButton")
cameraButton.Name = "Camera"
local function useView(index: number): ()
	view = index
	cameraButton.Text = VIEWS[index][1]
	workspace.CurrentCamera.CameraType = if index == 1 then Enum.CameraType.Custom else Enum.CameraType.Scriptable
end
RunService:BindToRenderStep("IceDragonView", Enum.RenderPriority.Camera.Value + 1, function(): ()
	const spec = VIEWS[view]
	if spec[2] then
		const middle = model:GetPivot().Position
		workspace.CurrentCamera.CFrame = CFrame.lookAt(middle + spec[2], middle + spec[3])
	end
end)
local function style(button: TextButton, width: number, order: number): ()
	button.Size = UDim2.fromOffset(width, 44)
	button.TextSize, button.Font = 16, Enum.Font.GothamBold
	button.TextColor3 = Color3.new(1, 1, 1)
	button.LayoutOrder = order
	const corner = Instance.new("UICorner")
	corner.CornerRadius = UDim.new(0, 10)
	corner.Parent = button
	button.Parent = strip
end
cameraButton.BackgroundColor3 = Color3.fromRGB(20, 110, 150)
style(cameraButton, 128, 0)
cameraButton.Activated:Connect(function(): ()
	useView(view % #VIEWS + 1)
end)
useView(1)
for order, label in LABELS do
	if not dragon.tracks[label[1]] then -- a creature built with fewer clips
		continue
	end
	const button = Instance.new("TextButton")
	button.Name = label[1]
	button.Text = label[2]
	button.BackgroundColor3, button.BackgroundTransparency = Color3.fromRGB(38, 58, 96), 0.1
	style(button, 78, order)
	button.Activated:Connect(function(): ()
		show(label[1])
	end)
end
strip.Parent = gui
gui.Parent = Players.LocalPlayer:WaitForChild("PlayerGui")

-- for scripted captures: workspace:SetAttribute("Show", "Roar")
workspace:GetAttributeChangedSignal("Show"):Connect(function(): ()
	const name = workspace:GetAttribute("Show")
	if type(name) == "string" and name ~= "" then
		show(name)
	end
end)
show("Idle")
workspace:SetAttribute("DragonReady", true)
