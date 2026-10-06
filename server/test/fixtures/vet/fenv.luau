--! expect fenv@3
local env = { print = print }
setfenv(1, env)
