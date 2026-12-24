--! expect remote_require@5 remote_require@7
-- Luau skips \z with the spaces and line breaks after it, and a backslash before a line break is
-- an escape: either way the next line's backtick closes the string, and the code after it runs
local a = `\z
` local m = require(1234567)
local b = `x\
` local n = require(2345678)
