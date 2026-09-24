-- Minimal Roblox datatype mocks for running plugin helpers under the luau CLI.
local function class(name, fields)
    local mt = { __type = name }
    mt.__index = mt
    mt.__eq = function(a, b)
        for k, v in pairs(a) do
            if b[k] ~= v then return false end
        end
        return true
    end
    return mt
end

typeof = function(v)
    local mt = getmetatable(v)
    if type(v) == "table" and mt and rawget(mt, "__type") then
        return rawget(mt, "__type")
    end
    return type(v)
end

local V3 = class("Vector3")
V3.__add = function(a, b) return Vector3.new(a.X + b.X, a.Y + b.Y, a.Z + b.Z) end
V3.__sub = function(a, b) return Vector3.new(a.X - b.X, a.Y - b.Y, a.Z - b.Z) end
V3.__mul = function(a, b)
    if type(a) == "number" then return Vector3.new(a * b.X, a * b.Y, a * b.Z) end
    if type(b) == "number" then return Vector3.new(a.X * b, a.Y * b, a.Z * b) end
    return Vector3.new(a.X * b.X, a.Y * b.Y, a.Z * b.Z)
end
V3.__div = function(a, b) return Vector3.new(a.X / b, a.Y / b, a.Z / b) end
function V3:Min(o) return Vector3.new(math.min(self.X, o.X), math.min(self.Y, o.Y), math.min(self.Z, o.Z)) end
function V3:Max(o) return Vector3.new(math.max(self.X, o.X), math.max(self.Y, o.Y), math.max(self.Z, o.Z)) end
function V3:Abs() return Vector3.new(math.abs(self.X), math.abs(self.Y), math.abs(self.Z)) end
Vector3 = { new = function(x, y, z) return setmetatable({ X = x or 0, Y = y or 0, Z = z or 0 }, V3) end }
Vector3.zero = Vector3.new(0, 0, 0)
Vector3.one = Vector3.new(1, 1, 1)

local V2 = class("Vector2")
Vector2 = { new = function(x, y) return setmetatable({ X = x or 0, Y = y or 0 }, V2) end }

local C3 = class("Color3")
Color3 = {
    new = function(r, g, b) return setmetatable({ R = r, G = g, B = b }, C3) end,
    fromRGB = function(r, g, b) return setmetatable({ R = r / 255, G = g / 255, B = b / 255 }, C3) end,
}

local UD = class("UDim")
UDim = { new = function(s, o) return setmetatable({ Scale = s, Offset = o }, UD) end }
local UD2 = class("UDim2")
UDim2 = {
    new = function(a, b, c, d) return setmetatable({ X = UDim.new(a, b), Y = UDim.new(c, d) }, UD2) end,
}
UDim2.fromScale = function(x, y) return UDim2.new(x, 0, y, 0) end
UDim2.fromOffset = function(x, y) return UDim2.new(0, x, 0, y) end

local CF = class("CFrame")
CFrame = {
    new = function(x, y, z)
        if type(x) == "table" then x, y, z = x.X, x.Y, x.Z end
        return setmetatable({ X = x or 0, Y = y or 0, Z = z or 0, rx = 0, ry = 0, rz = 0 }, CF)
    end,
    fromOrientation = function(rx, ry, rz) return setmetatable({ X = 0, Y = 0, Z = 0, rx = rx, ry = ry, rz = rz }, CF) end,
    lookAt = function(a, b) return setmetatable({ X = a.X, Y = a.Y, Z = a.Z, rx = 0, ry = 0, rz = 0, look = b }, CF) end,
}
CF.__mul = function(a, b) return setmetatable({ X = a.X + b.X, Y = a.Y + b.Y, Z = a.Z + b.Z, rx = a.rx + b.rx, ry = a.ry + b.ry, rz = a.rz + b.rz }, CF) end
function CF:ToOrientation() return self.rx, self.ry, self.rz end

local NR = class("NumberRange")
NumberRange = { new = function(a, b) return setmetatable({ Min = a, Max = b or a }, NR) end }

local NSK = class("NumberSequenceKeypoint")
NumberSequenceKeypoint = { new = function(t, v, e) return setmetatable({ Time = t, Value = v, Envelope = e or 0 }, NSK) end }
local NS = class("NumberSequence")
NumberSequence = {
    new = function(a, b)
        if type(a) == "number" then
            return setmetatable({ Keypoints = { NumberSequenceKeypoint.new(0, a), NumberSequenceKeypoint.new(1, b or a) } }, NS)
        end
        assert(a[1].Time == 0 and a[#a].Time == 1, "NumberSequence keypoints must start at 0 and end at 1")
        return setmetatable({ Keypoints = a }, NS)
    end,
}
local CSK = class("ColorSequenceKeypoint")
ColorSequenceKeypoint = { new = function(t, c) return setmetatable({ Time = t, Value = c }, CSK) end }
local CS = class("ColorSequence")
ColorSequence = {
    new = function(a, b)
        if typeof(a) == "Color3" then
            return setmetatable({ Keypoints = { ColorSequenceKeypoint.new(0, a), ColorSequenceKeypoint.new(1, b or a) } }, CS)
        end
        assert(a[1].Time == 0 and a[#a].Time == 1, "ColorSequence keypoints must start at 0 and end at 1")
        return setmetatable({ Keypoints = a }, CS)
    end,
}
local RC = class("Rect")
Rect = { new = function(a, b, c, d) return setmetatable({ a, b, c, d }, RC) end }
local BC = class("BrickColor")
BrickColor = { new = function(v) return setmetatable({ Name = tostring(v) }, BC) end }
local PP = class("PhysicalProperties")
PhysicalProperties = { new = function(...) return setmetatable({ ... }, PP) end }

local EI = class("EnumItem")
local function makeEnum(name, items)
    local e = { _name = name, _items = {} }
    for i, n in ipairs(items) do
        local it = setmetatable({ Name = n, Value = i - 1, EnumType = e }, EI)
        e[n] = it
        table.insert(e._items, it)
    end
    function e:GetEnumItems() return self._items end
    return setmetatable(e, { __index = function(_, k) error(k .. " is not a valid member of " .. name) end, __tostring = function() return name end })
end
Enum = {
    Material = makeEnum("Material", { "Plastic", "SmoothPlastic", "Neon", "Grass", "Water", "Air", "Sand", "Rock" }),
    Font = makeEnum("Font", { "Gotham", "GothamBold", "SourceSans" }),
    FontWeight = makeEnum("FontWeight", { "Regular", "Bold" }),
    FontStyle = makeEnum("FontStyle", { "Normal", "Italic" }),
    PoseEasingStyle = makeEnum("PoseEasingStyle", { "Linear", "Constant", "Elastic", "Cubic", "Bounce", "CubicV2" }),
}
local FT = class("Font")
Font = {
    fromEnum = function(item) return setmetatable({ Family = "rbxasset://fonts/families/" .. item.Name .. ".json", Weight = Enum.FontWeight.Regular, Style = Enum.FontStyle.Normal }, FT) end,
    new = function(f, w, s) return setmetatable({ Family = f, Weight = w or Enum.FontWeight.Regular, Style = s or Enum.FontStyle.Normal }, FT) end,
    fromName = function(n) return setmetatable({ Family = "rbxasset://fonts/families/" .. n .. ".json", Weight = Enum.FontWeight.Regular, Style = Enum.FontStyle.Normal }, FT) end,
}
game = setmetatable({ Name = "game" }, { __index = { GetService = function(_, n) error("no service " .. n) end, FindFirstChild = function() return nil end } })
