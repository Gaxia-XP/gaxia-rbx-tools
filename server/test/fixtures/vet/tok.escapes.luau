--! expect remote_require@5
--! absent loadstring
local s = "a \" loadstring(\"x\") \z
          still the same string"
local r = require(1234567)
