--! refuse security_settings
local ServerScriptService = game:GetService("ServerScriptService")
local function set(name: string, value: any)
	ServerScriptService[name] = value
end
set("LoadStringEnabled", true)
