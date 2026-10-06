--! expect indirect_require@3 indirect_require@5 indirect_require@7 indirect_require@10
-- require kept as a value: in a table, an array, a shared field, an alias passed on.
local t = { r = require }
t.r(1234567)
local u = { require }
u[1](2345678)
shared.x = require
shared.x(3456789)
local load = require
local loaders = { load }
loaders[1](4567890)
return { t, u }
