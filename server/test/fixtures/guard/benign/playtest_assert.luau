--! mode playtest
local Players = game:GetService("Players")
local player = Players:GetPlayers()[1] or Players.PlayerAdded:Wait()
local stats = player:WaitForChild("leaderstats", 5)
assert(stats, "leaderstats missing")
return "ok"
