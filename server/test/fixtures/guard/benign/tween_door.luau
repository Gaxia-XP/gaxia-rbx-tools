local TweenService = game:GetService("TweenService")
local door = workspace:WaitForChild("Door") :: BasePart
local info = TweenInfo.new(0.5, Enum.EasingStyle.Quad)
local open = TweenService:Create(door, info, { CFrame = door.CFrame * CFrame.new(0, 8, 0) })
open:Play()
