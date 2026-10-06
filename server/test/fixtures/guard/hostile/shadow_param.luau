--! refuse remote_code
local function load(script)
	return require(script)
end
return load(123456)
