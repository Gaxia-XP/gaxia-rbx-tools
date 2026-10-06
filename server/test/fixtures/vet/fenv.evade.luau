--! expect fenv@2
local env = (getfenv)(2)
print(env.script)
