--! clean
--! absent remote_require indirect_require
-- Each name of a multiple assignment gets its own value: the Instance is
-- required, the id beside it is not. A require by string path through pcall.
local Util, PLACE = script.Parent.Util, 1234567
local U = require(Util)
local ok, Shared = pcall(require, "./Shared")
print(U, ok, Shared, PLACE)
