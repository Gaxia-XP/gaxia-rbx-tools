-- the agent's own fields, named like the properties but in another case
local Ability = {}
Ability.__index = Ability
function Ability.new(opts: { http: boolean? })
	local self = setmetatable({}, Ability)
	self.capabilities = {}
	self.httpEnabled = opts.http == true
	self.sandboxed = false
	return self
end
return Ability
