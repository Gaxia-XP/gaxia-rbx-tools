--! expect remote_require@5 remote_require@7 remote_require@10
-- Names bound to an id: a typed local, the second name of a multiple
-- assignment, and script rebound to a number.
local n: number = 123456
require(n)
local a, b = 0, 1234567
require(b)
print(a)
local script = 123456
require(script)
