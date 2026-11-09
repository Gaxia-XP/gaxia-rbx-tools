-- F7a (ProximityPrompt from client code) and F8a (report size) (pathfinding M0, Task 4).
-- Two `playtest run`s on PF-Bench (timeout 60, client_timeout_s 40). The prompt is track.luau's
-- Workspace.PF_Probe.PF_Prompt.PF_PromptPart.PF_Prompt (HoldDuration 0.5) at (600, 1, 0).

--[==[ RUN 1 CODE: wait up to 15 s for the prompt's Triggered.
local prompt = workspace.PF_Probe.PF_Prompt.PF_PromptPart.PF_Prompt
local fired, by, t = false, nil, os.clock()
local conn = prompt.Triggered:Connect(function(plr)
	fired, by = true, plr.Name
end)
while not fired and os.clock() - t < 15 do
	task.wait(0.1)
end
conn:Disconnect()
return fired and string.format("triggered by %s after %.1f s", by, os.clock() - t) or "not triggered within 15 s"
]==]

--[==[ RUN 1 CLIENT: stand 3 studs from the prompt's part, then hold it through the API.
local Players = game:GetService("Players")
local PPS = game:GetService("ProximityPromptService")
local player = Players.LocalPlayer
local char = player.Character or player.CharacterAdded:Wait()
local root = char:WaitForChild("HumanoidRootPart")
require(player:WaitForChild("PlayerScripts"):WaitForChild("PlayerModule")):GetControls():Disable()
local prompt = workspace:WaitForChild("PF_Probe"):WaitForChild("PF_Prompt"):WaitForChild("PF_PromptPart"):WaitForChild("PF_Prompt")
local shown = false
local c1 = PPS.PromptShown:Connect(function(p)
	if p == prompt then
		shown = true
	end
end)
task.wait(1)
local pos = Vector3.new(597, root.Position.Y, 0)
char:PivotTo(CFrame.lookAt(pos, pos + Vector3.new(1, 0, 0)))
task.wait(1)
prompt:InputHoldBegin()
-- F7a: HoldDuration + 0.2 (a 0.7 s hold) didn't fire; + 0.5 fired in 2 of 2 runs. A third run set HoldDuration 0
-- on the prompt and held 0.5 s: it fired (a 0.2 s press from 4 studs off axis, with another prompt shown, didn't).
task.wait(prompt.HoldDuration + 0.5)
prompt:InputHoldEnd()
task.wait(0.5)
c1:Disconnect()
return "shown=" .. tostring(shown)
]==]

--[==[ RUN 2 CODE: a RemoteEvent the client fills with 50,000 characters, then a 50,000-character return.
local RS = game:GetService("ReplicatedStorage")
local ev = Instance.new("RemoteEvent")
ev.Name = "PF_Big"
ev.Parent = RS
local got
local conn = ev.OnServerEvent:Connect(function(_, s)
	got = s
end)
local t = os.clock()
while not got and os.clock() - t < 15 do
	task.wait(0.1)
end
conn:Disconnect()
ev:Destroy()
return "received=" .. tostring(got and #got) .. ";" .. string.rep("a", 50000)
]==]

--[==[ RUN 2 CLIENT
local ev = game:GetService("ReplicatedStorage"):WaitForChild("PF_Big", 10)
if not ev then
	return "no remote"
end
ev:FireServer(string.rep("b", 50000))
return string.rep("c", 3000)
]==]
