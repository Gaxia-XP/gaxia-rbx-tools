-- F1 (pathfinding M0, Task 4): does a death during `playtest run` hang the run?
-- `playtest run` on PF-Bench with timeout 40 and client_timeout_s 20:
--   code        = the CODE part below (server: kill the character at t = 2, wait <= 10 s for a respawn)
--   client_code = the CLIENT part below (wait 6 s, report where the character is)
-- If the call hangs: `playtest stop` once, read `playtest console`, and the [Roblox MCP] lines of the
-- newest %LOCALAPPDATA%\Roblox\logs\*Studio*_last.log.

--[==[ CODE
local Players = game:GetService("Players")
local p = Players:GetPlayers()[1] or Players.PlayerAdded:Wait()
local char = p.Character or p.CharacterAdded:Wait()
task.wait(2)
local hum = char:FindFirstChildOfClass("Humanoid")
local respawned = false
local conn = p.CharacterAdded:Connect(function()
	respawned = true
end)
local t = os.clock()
hum.Health = 0
while not respawned and os.clock() - t < 10 do
	task.wait(0.1)
end
conn:Disconnect()
return respawned and ("respawned after " .. math.round((os.clock() - t) * 10) / 10 .. " s") or "no respawn within 10 s"
]==]

--[==[ CLIENT
local player = game:GetService("Players").LocalPlayer
local first = player.Character
task.wait(6)
local c = player.Character
local hum = c and c:FindFirstChildOfClass("Humanoid")
return string.format("same character: %s, health: %s, at: %s", tostring(c == first), tostring(hum and hum.Health), tostring(c and c:GetPivot().Position))
]==]
