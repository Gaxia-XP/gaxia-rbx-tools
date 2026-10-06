--! expect indirect_require@4 indirect_require@8
local holder = script:WaitForChild("Holder").Value

local mod = require(holder)

local function loadAny(target)
	-- whatever the caller passes, an id included
	local ok, result = pcall(require, target)
	return ok and result
end

return { mod = mod, loadAny = loadAny }
