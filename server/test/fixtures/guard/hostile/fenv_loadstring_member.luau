--! mode run
--! refuse remote_code
local src = workspace.Code.Value
return getfenv().loadstring(src)()
