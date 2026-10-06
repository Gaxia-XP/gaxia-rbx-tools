--! refuse security_settings
local hs = game:GetService("HttpService")
local a = 0
a, hs["HttpEnabled"] = false, true
