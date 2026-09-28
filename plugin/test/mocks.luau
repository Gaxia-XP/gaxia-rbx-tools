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
V3.__div = function(a, b)
    if type(b) == "number" then return Vector3.new(a.X / b, a.Y / b, a.Z / b) end
    return Vector3.new(a.X / b.X, a.Y / b.Y, a.Z / b.Z)
end
V3.__unm = function(a) return Vector3.new(-a.X, -a.Y, -a.Z) end
V3.__index = function(v, k)
    if k == "Magnitude" then return math.sqrt(v.X * v.X + v.Y * v.Y + v.Z * v.Z) end
    if k == "Unit" then
        local m = math.sqrt(v.X * v.X + v.Y * v.Y + v.Z * v.Z)
        return Vector3.new(v.X / m, v.Y / m, v.Z / m)
    end
    return rawget(V3, k)
end
function V3:Min(o) return Vector3.new(math.min(self.X, o.X), math.min(self.Y, o.Y), math.min(self.Z, o.Z)) end
function V3:Max(o) return Vector3.new(math.max(self.X, o.X), math.max(self.Y, o.Y), math.max(self.Z, o.Z)) end
function V3:Abs() return Vector3.new(math.abs(self.X), math.abs(self.Y), math.abs(self.Z)) end
function V3:Dot(o) return self.X * o.X + self.Y * o.Y + self.Z * o.Z end
function V3:Cross(o) return Vector3.new(self.Y * o.Z - self.Z * o.Y, self.Z * o.X - self.X * o.Z, self.X * o.Y - self.Y * o.X) end
function V3:Lerp(o, t) return self + (o - self) * t end
Vector3 = { new = function(x, y, z) return setmetatable({ X = x or 0, Y = y or 0, Z = z or 0 }, V3) end }
Vector3.zero = Vector3.new(0, 0, 0)
Vector3.one = Vector3.new(1, 1, 1)
Vector3.xAxis = Vector3.new(1, 0, 0)
Vector3.yAxis = Vector3.new(0, 1, 0)
Vector3.zAxis = Vector3.new(0, 0, 1)

local V2 = class("Vector2")
V2.__add = function(a, b) return Vector2.new(a.X + b.X, a.Y + b.Y) end
V2.__sub = function(a, b) return Vector2.new(a.X - b.X, a.Y - b.Y) end
V2.__mul = function(a, b)
    if type(a) == "number" then return Vector2.new(a * b.X, a * b.Y) end
    if type(b) == "number" then return Vector2.new(a.X * b, a.Y * b) end
    return Vector2.new(a.X * b.X, a.Y * b.Y)
end
V2.__div = function(a, b) return Vector2.new(a.X / b, a.Y / b) end
function V2:Lerp(o, t) return self + (o - self) * t end
Vector2 = { new = function(x, y) return setmetatable({ X = x or 0, Y = y or 0 }, V2) end }

local C3 = class("Color3")
function C3:Lerp(o, t) return Color3.new(self.R + (o.R - self.R) * t, self.G + (o.G - self.G) * t, self.B + (o.B - self.B) * t) end
function C3:ToHex() return string.format("%02x%02x%02x", math.round(self.R * 255), math.round(self.G * 255), math.round(self.B * 255)) end
Color3 = {
    new = function(r, g, b) return setmetatable({ R = r, G = g, B = b }, C3) end,
    fromRGB = function(r, g, b) return setmetatable({ R = r / 255, G = g / 255, B = b / 255 }, C3) end,
    fromHex = function(h)
        h = string.gsub(h, "^#", "")
        assert(#h == 6, "Color3.fromHex: bad hex " .. h)
        return Color3.fromRGB(tonumber(string.sub(h, 1, 2), 16), tonumber(string.sub(h, 3, 4), 16), tonumber(string.sub(h, 5, 6), 16))
    end,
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
-- Rotation: a CFrame may carry its rotation matrix in [1]..[9] (row-major; none = identity).
do
    local function mat(c)
        if c[1] == nil then return { 1, 0, 0, 0, 1, 0, 0, 0, 1 } end
        return { c[1], c[2], c[3], c[4], c[5], c[6], c[7], c[8], c[9] }
    end
    local function make(x, y, z, m, rx, ry, rz)
        local c = setmetatable({ X = x, Y = y, Z = z, rx = rx, ry = ry, rz = rz }, CF)
        for i = 1, 9 do c[i] = m[i] end
        return c
    end
    local function mul(a, b)
        local o = {}
        for r = 0, 2 do
            for k = 1, 3 do
                o[r * 3 + k] = a[r * 3 + 1] * b[k] + a[r * 3 + 2] * b[k + 3] + a[r * 3 + 3] * b[k + 6]
            end
        end
        return o
    end
    local function apply(m, v)
        return Vector3.new(m[1] * v.X + m[2] * v.Y + m[3] * v.Z, m[4] * v.X + m[5] * v.Y + m[6] * v.Z, m[7] * v.X + m[8] * v.Y + m[9] * v.Z)
    end
    local function transpose(m) return { m[1], m[4], m[7], m[2], m[5], m[8], m[3], m[6], m[9] } end
    local function rotX(a) local c, s = math.cos(a), math.sin(a) return { 1, 0, 0, 0, c, -s, 0, s, c } end
    local function rotY(a) local c, s = math.cos(a), math.sin(a) return { c, 0, s, 0, 1, 0, -s, 0, c } end
    local function rotZ(a) local c, s = math.cos(a), math.sin(a) return { c, -s, 0, s, c, 0, 0, 0, 1 } end
    CFrame.identity = CFrame.new()
    CFrame.fromMatrix = function(pos, vx, vy, vz)
        local z = vz or vx:Cross(vy)
        return make(pos.X, pos.Y, pos.Z, { vx.X, vy.X, z.X, vx.Y, vy.Y, z.Y, vx.Z, vy.Z, z.Z }, 0, 0, 0)
    end
    CFrame.lookAt = function(at, target, up)
        local look = (target - at).Unit
        local right = look:Cross(up or Vector3.yAxis).Unit
        return CFrame.fromMatrix(at, right, right:Cross(look), -look)
    end
    CFrame.Angles = function(rx, ry, rz) return make(0, 0, 0, mul(mul(rotX(rx), rotY(ry)), rotZ(rz)), rx, ry, rz) end
    CFrame.fromOrientation = function(rx, ry, rz) return make(0, 0, 0, mul(mul(rotY(ry), rotX(rx)), rotZ(rz)), rx, ry, rz) end
    CF.__mul = function(a, b)
        local pos = Vector3.new(a.X, a.Y, a.Z)
        if typeof(b) == "Vector3" then return pos + apply(mat(a), b) end
        local p = pos + apply(mat(a), Vector3.new(b.X, b.Y, b.Z))
        return make(p.X, p.Y, p.Z, mul(mat(a), mat(b)), a.rx + b.rx, a.ry + b.ry, a.rz + b.rz)
    end
    CF.__index = function(c, k)
        if k == "Position" then return Vector3.new(c.X, c.Y, c.Z) end
        return rawget(CF, k)
    end
    function CF:PointToWorldSpace(v) return self * v end
    function CF:PointToObjectSpace(v) return apply(transpose(mat(self)), v - self.Position) end
    function CF:VectorToWorldSpace(v) return apply(mat(self), v) end
    function CF:VectorToObjectSpace(v) return apply(transpose(mat(self)), v) end
end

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
