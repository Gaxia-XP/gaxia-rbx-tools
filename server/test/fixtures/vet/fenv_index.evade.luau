--! expect fenv_index@3
local key = string.format("%s%s", "loads", "tring")
local fn = getfenv( 0 )
	[key]
print(fn)
