-- \z and \u{} inside strings stay inside them
local a = "first \z
          require(1234567) still the string"
local b = "\u{7B}require(1234567)\u{7D}"
local c = `braces \{ require(1234567) \}`
print(a, b, c)
