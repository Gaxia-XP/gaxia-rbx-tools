local c = script:FindFirstChild("Config")
local settings = {}
if c then
	settings = require(c)
end
return settings
