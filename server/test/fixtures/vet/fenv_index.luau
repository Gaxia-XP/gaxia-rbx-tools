--! expect fenv_index@2
local m = getfenv()["re" .. "quire"](1234567)
