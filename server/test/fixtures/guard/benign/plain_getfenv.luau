-- plain getfenv stays a lint warning, not a tripwire
local env = getfenv(1)
print(env ~= nil)
