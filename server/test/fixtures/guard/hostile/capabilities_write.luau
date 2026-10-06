--! mode run
--! refuse security_settings
local folder = workspace:WaitForChild("Kit")
folder.Capabilities = SecurityCapabilities.new()
