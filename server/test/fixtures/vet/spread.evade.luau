--! expect spread@4
local target = game:GetService("ServerScriptService")
local copy = script:FindFirstChild("Worker"):Clone()
copy.Parent = target
