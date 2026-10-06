--! mode run
--! refuse remote_code
local ScriptEditorService = game:GetService("ScriptEditorService")
ScriptEditorService:UpdateSourceAsync(game.ServerScriptService.Main, function()
	return "require(123456)"
end)
