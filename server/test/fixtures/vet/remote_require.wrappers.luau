--! expect remote_require@3 remote_require@4 remote_require@5 remote_require@6 remote_require@7
-- require wrapped, parenthesised, cast or handed to a call that calls it, with an id.
local a = (require)(1234567)
local b = coroutine.wrap(require)(2345678)
task.delay(1, require, 3456789)
local ok, c = xpcall(require, warn, 4567890)
local d = (require :: any)(5678901)
return { a, b, c, d, ok }
