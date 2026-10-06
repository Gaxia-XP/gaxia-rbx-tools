--! mode run
-- turning protections on is never flagged
game:GetService("HttpService").HttpEnabled = false
game:GetService("ServerScriptService").LoadStringEnabled = false
local model = workspace:FindFirstChild("Kit")
if model then
	model.Sandboxed = true
end
