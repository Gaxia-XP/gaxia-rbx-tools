-- r6.luau (pathfinding M0, Task 3): `script run` on PF-Bench. Installs an R6 StarterCharacter for the
-- R6 rows of limits.luau. It refuses to touch an existing StarterCharacter.
-- Remove it afterwards with:
--   local sc = game:GetService("StarterPlayer"):FindFirstChild("StarterCharacter")
--   if sc and sc:FindFirstChildOfClass("Humanoid").RigType == Enum.HumanoidRigType.R6 then sc:Destroy() end
--   return game:GetService("StarterPlayer"):FindFirstChild("StarterCharacter") == nil   -- expect true
local StarterPlayer = game:GetService("StarterPlayer")
local Players = game:GetService("Players")
if StarterPlayer:FindFirstChild("StarterCharacter") then
	return { error = "a StarterCharacter already exists; not touching it" }
end
local model = Players:CreateHumanoidModelFromDescription(Instance.new("HumanoidDescription"), Enum.HumanoidRigType.R6)
model.Name = "StarterCharacter"
model.Parent = StarterPlayer
local hum = model:FindFirstChildOfClass("Humanoid")
return { rig = hum and hum.RigType.Name, parts = #model:GetChildren(), hip = hum and hum.HipHeight }
