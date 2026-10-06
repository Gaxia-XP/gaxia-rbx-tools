--! refuse remote_code
local function load(p)
	local m = script.Parent.Util
	m = p
	return require(m)
end
return load
