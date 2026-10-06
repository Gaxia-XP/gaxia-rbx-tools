--! expect remote_require@4
--! absent loadstring
local name = "x"
print(`hello {name} {require(1234567)} \{loadstring\}`)
