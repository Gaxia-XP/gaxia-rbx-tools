--! mode run
-- run code that writes a harmless Source: judged as the game script it becomes
local s = Instance.new("Script")
s.Source = "print(\"hello\")\n" ..
	"print(workspace.Gravity)"
s.Parent = game.ServerScriptService
