-- The keycaps and the cursor of `playtest input` (plugin/src/input-marks.lua), on fake instances and a clock that
-- `pass` moves: tweens end at once, task.delay runs in order. What they look like was judged from pictures.
local now = 0
local jobs: { any } = {}
local refused: { [string]: boolean } = {} -- classes and services this Studio doesn't have
local GUI = { Frame = true, TextLabel = true, ImageLabel = true }

local methods: any = {}
function methods.IsA(self: any, class: string): boolean return self.ClassName == class or (class == "GuiObject" and GUI[self.ClassName] == true) end
function methods.GetChildren(self: any): any return table.clone(self.kids) end
function methods.GetDescendants(self: any): any
    local all = {}
    local function add(from: any)
        for _, kid in from.kids do
            table.insert(all, kid)
            add(kid)
        end
    end
    add(self)
    return all
end
function methods.FindFirstChild(self: any, name: string): any
    for _, kid in self.kids do if kid.Name == name then return kid end end
    return nil
end
function methods.Destroy(self: any) self.Parent = nil end

local screen = Vector2.new(1280, 720) -- the full screen: what a ScreenInsets.None gui measures
local function fake(class: string): any
    if refused[class] then error(`{class} isn't a class here`) end
    local data: any = { ClassName = class, kids = {}, Visible = true, LayoutOrder = 0, AbsoluteSize = screen }
    return setmetatable({}, {
        __index = function(_: any, key: string): any return if data[key] ~= nil then data[key] else methods[key] end,
        __newindex = function(self: any, key: string, value: any)
            if key == "Parent" then
                if data.Parent then table.remove(data.Parent.kids, table.find(data.Parent.kids, self)) end
                if value then table.insert(value.kids, self) end
            end
            data[key] = value
        end,
    })
end
Instance = { new = fake } :: any
local v2 = getmetatable(Vector2.new()) :: any
v2.__index = function(v: any, key: string): any
    if key == "Magnitude" then return math.sqrt(v.X * v.X + v.Y * v.Y) end
    return rawget(v2, key)
end
v2.Lerp = function(a: any, b: any, t: number): any return a + (b - a) * t end
Vector2.zero = Vector2.new(0, 0);
(getmetatable(UDim2.new(0, 0, 0, 0)) :: any).__add = function(a: any, b: any): any
    return UDim2.new(a.X.Scale + b.X.Scale, a.X.Offset + b.X.Offset, a.Y.Scale + b.Y.Scale, a.Y.Offset + b.Y.Offset)
end
local function names(): any
    return setmetatable({}, { __index = function(t: any, key: string): any
        -- a real EnumItem refuses to be asked for anything it doesn't have
        t[key] = setmetatable({ Name = key }, { __index = function(_: any, asked: string): any return error(`{asked} is not a valid member of EnumItem {key}`) end })
        return t[key]
    end })
end
Enum = setmetatable({}, { __index = function(t: any, key: string): any
    t[key] = names()
    return t[key]
end }) :: any
Content = { fromObject = function(object: any): any return { Object = object } end } :: any
TweenInfo = { new = function(): any return {} end } :: any
os = { clock = function(): number return now end } :: any
task = { delay = function(seconds: number, run: () -> ()) table.insert(jobs, { at = now + seconds, run = run }) end } :: any
local services: any = {
    TweenService = { Create = function(_: any, target: any, _: any, goal: any): any
        return { Play = function() for key, value in goal do target[key] = value end end }
    end },
    TextService = { GetTextSize = function(_: any, text: string, size: number): any return Vector2.new(#text * size * 0.6, size) end },
    AssetService = { CreateEditableImage = function(_: any, options: any): any
        if refused.EditableImage then error("no images here") end
        return { Size = options.Size, Destroy = function() end, WritePixelsBuffer = function(self: any, _: any, _: any, pixels: buffer) self.pixels = pixels end }
    end },
}
game = { GetService = function(_: any, name: string): any return services[name] end } :: any
workspace = { CurrentCamera = { ViewportSize = Vector2.new(1280, 720) } } :: any

local function pass(seconds: number)
    local stop = now + seconds
    while true do
        table.sort(jobs, function(a, b) return a.at < b.at end)
        if not jobs[1] or jobs[1].at > stop then break end
        local job = table.remove(jobs, 1) :: any
        now = job.at
        job.run()
    end
    now = stop
end

local passed, failed = 0, 0
local function check(name: string, ok: boolean, got: any?)
    if ok then
        passed += 1
    else
        failed += 1
        print(`FAIL {name} (got {tostring(got)})`)
    end
end

local playerGui: any = fake("Folder")
local player: any = { WaitForChild = function(): any return playerGui end }
local K: any = Enum.KeyCode
local function new(): any
    playerGui, now, jobs = fake("Folder"), 0, {}
    return inputMarks(player, "GaxiaInputOverlay")
end
local function named(marks: any, name: string): { any }
    local found = {}
    for _, item in marks.gui:GetDescendants() do if item.Name == "Gaxia" .. name then table.insert(found, item) end end
    return found
end
local function legends(marks: any): string
    local texts = {}
    for _, label in named(marks, "Legend") do table.insert(texts, label.Text or "(arrow)") end
    return table.concat(texts, " ")
end
-- the row as it reads: legends in order with the signs between them, "|" where there is none, "*" on what is lit
local function reads(marks: any): string
    local holders = {}
    for _, item in named(marks, "Row")[1].kids do if item:IsA("GuiObject") then table.insert(holders, item) end end
    table.sort(holders, function(a, b) return a.LayoutOrder < b.LayoutOrder end)
    local words = {}
    for i, holder in holders do
        local text, lit = "?", false
        for _, item in holder:GetDescendants() do
            if item.Name == "GaxiaLegend" or item.Name == "GaxiaText" then text = item.Text or "arrow" elseif item.Name == "GaxiaMouse" and text == "?" then text = "mouse" end
            if item.Name == "GaxiaCap" then lit = item.Position.Y.Offset > 0 end
        end
        local mark = if holder:FindFirstChild("GaxiaPlus") then "+" elseif holder:FindFirstChild("GaxiaThen") then ">" else nil
        local body = holder:FindFirstChild("GaxiaBody")
        if mark and holder.Size.X.Offset <= body.Size.X.Offset then text ..= "(no room for the sign)" end
        if i > 1 then table.insert(words, mark or "|") elseif mark then table.insert(words, "stray sign") end
        table.insert(words, text .. (if lit then "*" else ""))
    end
    return table.concat(words, " ")
end
local function pressedDown(marks: any, i: number): boolean return named(marks, "Cap")[i].Position.Y.Offset > 0 end

do
    local marks = new()
    for _, key in { "LeftShift", "W", "Return", "One", "KeypadFive", "Slash", "F3", "Up" } do marks.key(K[key], true) end
    check("caps carry a keyboard's own names", legends(marks) == "Shift W Enter 1 Num 5 / F3 (arrow)", legends(marks))
    local stray = nil
    for _, item in marks.gui:GetDescendants() do if string.sub(item.Name, 1, 5) ~= "Gaxia" then stray = item.Name end end
    check("no mark has a name a game's GUI could have", stray == nil, stray)
    local touchable = nil
    for _, item in marks.gui:GetDescendants() do if item:IsA("GuiObject") and (item.Interactable or item.Active) then touchable = item.Name end end
    check("nothing takes a click", touchable == nil, touchable)
end
do
    local marks = new()
    marks.key(K.E, true)
    check("a cap goes down with its key", pressedDown(marks, 1))
    pass(0.05)
    marks.key(K.E, false)
    pass(0.05)
    check("a quick tap still shows", pressedDown(marks, 1))
    pass(0.1)
    check("and then comes up", not pressedDown(marks, 1))
    marks.key(K.E, true)
    marks.key(K.E, false)
    check("a second press counts on the same cap", #named(marks, "Key") == 1 and named(marks, "Count")[1].Visible and named(marks, "Count")[1].Text == "x2", named(marks, "Count")[1].Text)
    pass(3)
    check("a released cap leaves", #named(marks, "Key") == 0, #named(marks, "Key"))
    marks.key(K.W, true)
    pass(20)
    check("a held one stays, down", #named(marks, "Key") == 1 and pressedDown(marks, 1))
    for i = 1, 26 do
        local key = K[string.char(64 + i)]
        if key ~= K.W then
            marks.key(key, true)
            marks.key(key, false)
        end
    end
    check("many keys keep the row short, and the held one in it", #named(marks, "Key") <= 9 and string.find(legends(marks), "W") ~= nil, legends(marks))
end
-- keys held together, and keys one after another
do
    local marks = new()
    local function down(key: string) marks.key(K[key], true) end
    local function up(key: string) marks.key(K[key], false) end
    local function tap(key: string)
        down(key)
        pass(0.05)
        up(key)
    end
    local function row(name: string, want: string) check(name, reads(marks) == want, reads(marks)) end
    tap("W")
    tap("A")
    row("taps one after another have no sign, and only the last is lit", "W | A*")
    pass(3)
    down("LeftControl")
    down("LeftShift")
    down("S")
    row("three held at once are joined, all lit", "Ctrl* + Shift* + S*")
    up("LeftShift")
    pass(0.2)
    row("one let go first comes up alone", "Ctrl* + Shift + S*")
    pass(2)
    row("and leaves alone, the others stay joined", "Ctrl* + S*")
    up("LeftControl")
    pass(2)
    row("so does the first one, with the sign after it", "S*")
    up("S")
    pass(3)
    row("then the row is empty", "")

    down("W")
    pass(0.3)
    tap("Space")
    row("a tap while another is held", "W* + Space*")
    tap("E")
    row("the next tap in the same hold comes after it", "W* + Space > E*")
    tap("Space")
    row("a key tapped again in the hold counts on", "W* + Space* > E")
    check("with its count", named(marks, "Count")[2].Text == "x2" and named(marks, "Count")[2].Visible, named(marks, "Count")[2].Text)
    up("W")
    pass(1.5)
    row("a hold that is over stays whole", "W + Space > E")
    pass(0.5)
    row("and leaves whole", "")

    down("LeftControl")
    tap("C")
    up("LeftControl")
    down("LeftControl")
    tap("V")
    up("LeftControl")
    row("two combinations in a row stay two", "Ctrl + C | Ctrl* + V*")
    local keys = named(marks, "Key")
    local function lead(i: number): number return keys[i].Size.X.Offset - keys[i]:FindFirstChild("GaxiaBody").Size.X.Offset end
    check("with more room between them", lead(1) == 0 and lead(3) > 0, lead(3))
    pass(0.2)
    tap("C")
    row("a key used in one gets its own cap when pressed alone", "Ctrl + C | Ctrl + V | C*")
    tap("C")
    row("and counts on there", "Ctrl + C | Ctrl + V | C*")
    pass(3)

    down("LeftShift")
    marks.press(Vector2.new(300, 300))
    row("a click with a key held joins it", "Shift* + mouse*")
    marks.release()
    marks.scroll(Vector2.new(300, 300), 2)
    pass(0.2)
    row("and so does the wheel", "Shift* + mouse > Scroll up 2")
    up("LeftShift")
    pass(3)
    marks.press(Vector2.new(300, 300))
    marks.release()
    row("a click alone needs no cap", "")

    down("W")
    for _, key in { "A", "S", "D", "Q", "E", "R", "F", "G", "Z", "X", "C" } do tap(key) end
    row("a long hold drops its oldest taps and keeps the held key", "W* + Q > E > R > F > G > Z > X > C*")
    up("W")
    down("One")
    row("a hold that is over makes room whole", "1*")
end
do
    local marks = new()
    marks.addKey(K.Q, "Cast")
    pass(10)
    check("addKey's cap stays, with its own words", legends(marks) == "Cast" and not pressedDown(marks, 1), legends(marks))
end
do
    local marks = new()
    local pointer = named(marks, "Pointer")[1]
    local function at(x: number, y: number): boolean return pointer.Position.X.Offset == x and pointer.Position.Y.Offset == y end
    check("no cursor before the mouse is used", not pointer.Visible)
    marks.point(Vector2.new(300, 200))
    check("the cursor stands on the point", pointer.Visible and at(300, 200))
    marks.press(Vector2.new(500, 350))
    local dots = named(marks, "Dot")
    check("a click marks its point", at(500, 350) and #dots == 1 and dots[1].Position.X.Offset == 500 and dots[1].Position.Y.Offset == 350)
    check("a left click needs no mouse beside it", #named(marks, "Mouse") == 0)
    marks.release()
    marks.press(Vector2.new(500, 350), "right")
    check("a right click shows one", #named(marks, "Mouse") == 1)
    marks.release()
    pass(2)
    check("which leaves again, with the rings", #named(marks, "Mouse") == 0 and #named(marks, "Ring") == 0 and #named(marks, "Dot") == 0)
    marks.press(Vector2.new(100, 100))
    marks.drag(Vector2.new(100, 100), Vector2.new(130, 140))
    marks.drag(Vector2.new(100, 100), Vector2.new(400, 500))
    local lines = named(marks, "Drag")
    check("a drag draws one line, from its start", #lines == 1 and at(400, 500) and lines[1].Position.X.Offset == 250 and lines[1].Position.Y.Offset == 300 and lines[1].Size.X.Offset >= 500)
    marks.release()
    marks.scroll(Vector2.new(640, 360), -3)
    check("the wheel says how far", named(marks, "Text")[1].Text == "Scroll down 3", named(marks, "Text")[1].Text)
    marks.typed("hello")
    marks.close(0.8)
    pass(0.7)
    check("the last marks stay a moment", #playerGui.kids == 1)
    pass(0.3)
    check("then all is gone", #playerGui.kids == 0, #playerGui.kids)
end
do
    local marks = new()
    marks.press(Vector2.new(200, 200))
    pass(0.05)
    marks.release()
    marks.scroll(Vector2.new(200, 200), 20)
    pass(0.2)
    local arrow, squash = named(marks, "Fill")[1], named(marks, "Squash")[1]
    check("a scroll right after a click lets the arrow come back up", arrow.ImageColor3.G == 1 and squash.Scale == 1, squash.Scale)
    pass(1)
    check("and keeps the wheel's mouse while it turns", #named(marks, "Mouse") >= 1)
    pass(2)
    check("which then leaves", #named(marks, "Mouse") == 0, #named(marks, "Mouse"))
end
do
    local first = new()
    first.key(K.A, true)
    first.close(0.8)
    local second = inputMarks(player, "GaxiaInputOverlay")
    check("the next call's marks replace the last one's", #playerGui.kids == 1 and playerGui.kids[1] == second.gui)
    pass(2)
    check("and outlive its end", #playerGui.kids == 1)
end
-- quick clicks in several places are numbered in order
do
    local marks = new()
    local function click(x: number, y: number)
        marks.press(Vector2.new(x, y))
        pass(0.05)
        marks.release()
        pass(0.03)
    end
    local function orders(): string
        local texts = {}
        for _, tag in named(marks, "Order") do table.insert(texts, tag.Text) end
        return table.concat(texts, ",")
    end
    click(300, 200)
    check("one click has no number", orders() == "", orders())
    pass(3)
    check("and its dot leaves", #named(marks, "Dot") == 0)
    click(300, 200)
    click(600, 200)
    click(600, 200)
    click(5, 5)
    check("quick clicks are numbered, and count on one spot", orders() == "1,2 x2,3", orders())
    check("each number has its dot on the point", #named(marks, "Dot") == 3 and named(marks, "Dot")[2].Position.X.Offset == 600)
    local corner = named(marks, "Order")[3]
    check("a number at the edge stays in view", corner.Position.X.Offset - corner.Size.X.Offset / 2 >= 0 and corner.Position.Y.Offset - corner.Size.Y.Offset / 2 >= 0, corner.Position.X.Offset)
    pass(1.3)
    check("they stay together a moment", orders() == "1,2 x2,3", orders())
    click(400, 400)
    pass(0.4)
    check("a later click starts anew", orders() == "" and #named(marks, "Dot") == 1, orders())
    pass(3)
    for i = 1, 14 do click(100 + i * 60, 300) end
    pass(0.4)
    check("a long run keeps its last nine", orders() == "6,7,8,9,10,11,12,13,14", orders())
    pass(3)
    check("and leaves whole", #named(marks, "Order") == 0 and #named(marks, "Dot") == 0)
    click(700, 300)
    click(700, 300)
    check("a double click says so", orders() == "x2", orders())
end
-- fingers: one pad each, linked while down together
do
    local marks = new()
    marks.touch(1, Vector2.new(200, 500))
    check("a finger has a pad on its point", #named(marks, "Finger") == 1 and named(marks, "Finger")[1].Position.X.Offset == 200 and #named(marks, "Link") == 0)
    marks.touch(1, Vector2.new(200, 420))
    local path = named(marks, "Path")[1]
    check("its way is drawn from where it came down", named(marks, "Finger")[1].Position.Y.Offset == 420 and path ~= nil and path.Position.Y.Offset == 460)
    marks.touch(2, Vector2.new(1000, 420))
    check("a second one is linked with a plus", #named(marks, "Finger") == 2 and #named(marks, "Link") == 1 and #named(marks, "Together") == 1 and named(marks, "Together")[1].Position.X.Offset == 600)
    marks.touch(1, Vector2.new(400, 420))
    check("the link follows", named(marks, "Together")[1].Position.X.Offset == 700, named(marks, "Together")[1].Position.X.Offset)
    marks.lift(2)
    pass(1)
    check("it leaves with the first to lift, the held one stays", #named(marks, "Finger") == 1 and #named(marks, "Link") == 0 and #named(marks, "Together") == 0)
    marks.touch(2, Vector2.new(1000, 300))
    marks.lift(2)
    marks.lift(1)
    pass(3)
    check("then nothing is left", #named(marks, "Finger") == 0 and #named(marks, "Path") == 0 and #named(marks, "Link") == 0 and #named(marks, "Dot") == 0 and #named(marks, "Order") == 0)
    for i = 1, 3 do
        marks.touch(1, Vector2.new(i * 200, 300))
        pass(0.08)
        marks.lift(1)
        pass(0.03)
    end
    pass(0.2)
    local texts = {}
    for _, tag in named(marks, "Order") do table.insert(texts, tag.Text) end
    check("taps one after another are numbered, not linked", table.concat(texts, ",") == "1,2,3" and #named(marks, "Link") == 0, table.concat(texts, ","))
    pass(3)
    for i = 1, 3 do marks.touch(i, Vector2.new(i * 200, 300)) end
    check("three at once have two links", #named(marks, "Together") == 2)
    for i = 1, 3 do marks.lift(i) end
    pass(0.25)
    check("and no numbers", #named(marks, "Order") == 0 and #named(marks, "Dot") == 0)
    marks.lift(7)
    pass(2)
    check("fingers leave no mark behind", #named(marks, "Together") == 0 and #named(marks, "Finger") == 0 and #named(marks, "Ring") == 0)
end
-- the drawn arrow: its tip is at the frame's corner, and it is ink there
do
    local marks = new()
    local edge = named(marks, "Edge")[1]
    local image = edge.ImageContent.Object
    local x, y = -edge.Position.X.Offset, -edge.Position.Y.Offset
    local function alpha(px: number, py: number): number return buffer.readu8(image.pixels, (py * image.Size.X + px) * 4 + 3) end
    check("the arrow's tip is the point", alpha(x + 1, y + 2) > 200 and alpha(x, y - 2) == 0 and alpha(x - 4, y + 1) == 0, alpha(x + 1, y + 2))
end
-- a phone with a notch: the marks measure the whole screen, not the camera's smaller safe area
do
    screen, workspace.CurrentCamera.ViewportSize = Vector2.new(873, 401), Vector2.new(749, 381) -- iPhone 17 Pro, landscape
    local marks = new()
    marks.press(Vector2.new(780, 200), "right")
    check("the mouse stays on its side past the safe area", named(marks, "Mouse")[1].Position.X.Offset > 0, named(marks, "Mouse")[1].Position.X.Offset)
    marks.release()
    marks.press(Vector2.new(860, 390), "right")
    local at = named(marks, "Mouse")[1].Position
    check("and changes sides at the screen's edge", at.X.Offset < 0 and at.Y.Offset < 0, at.X.Offset)
    screen, workspace.CurrentCamera.ViewportSize = Vector2.new(1280, 720), Vector2.new(1280, 720)
end
-- a Studio that refuses the images or the shadows still shows every mark
for _, missing in { "EditableImage", "UIShadow" } do
    refused = { [missing] = true }
    local marks = new()
    marks.key(K.Up, true)
    marks.press(Vector2.new(50, 60), "middle")
    marks.scroll(Vector2.new(50, 60), 2)
    marks.typed("x")
    check(`without {missing}: the cap, the cursor and the notes are there`, #named(marks, "Key") == 2 and named(marks, "Pointer")[1].Visible and #named(marks, "Text") == 2 and pressedDown(marks, 1))
    check(`without {missing}: strokes only stand in for images`, (#named(marks, "Stroke") > 0) == (missing == "EditableImage"))
    refused = {}
end

print(`{passed} passed, {failed} failed`)
if failed > 0 then error("input marks tests failed") end
