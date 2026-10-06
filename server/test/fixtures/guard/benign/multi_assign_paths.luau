local Shared, Server = script.Parent.Shared, script.Parent.Server
local Config = require(Shared.Config)
local Boot: ModuleScript, Tools: Folder = Server.Boot, Server.Tools
require(Boot).start(Config, Tools)
