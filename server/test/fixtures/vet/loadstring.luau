--! expect loadstring@3
local source = "return 1 + 1"
local fn = loadstring(source)
print(fn())
