-- The rig-2d kit (skills/animation-2d/kit): what the labels show must be the solver's pose, joints must hold together
-- while clips blend, and a clip change must do what the skill's docs promise. run.mjs puts the kit's modules in KIT.
local passed, failed = 0, 0
local function check(name, ok, detail)
    if ok then passed += 1 else failed += 1; print(`  FAIL {name}{if detail ~= nil then `: {detail}` else ""}`) end
end

local function same(a, b)
    for k, v in a do if b[k] ~= v then return false end end
    return true
end
local function value(t) return setmetatable(t, { __eq = same }) end
local writes = 0
UDim2 = { fromScale = function(x, y) return value({ x = x, y = y }) end }
Vector2 = { new = function(x, y) return value({ X = x, Y = y }) end }
Color3 = { new = function(r, g, b) return value({ r = r, g = g, b = b }) end }
Instance = { new = function(class)
    local p = { ClassName = class, ZIndex = 1, Rotation = 0, Visible = true, AbsoluteSize = { X = 0, Y = 0 } }
    p.Destroy = function() p.Parent = nil end
    return setmetatable({}, { __index = p, __newindex = function(_, k, v) writes += 1; p[k] = v end })
end }

local kit = KIT(nil)
local Rig2D, Solver, data = kit(), kit("Solver"), kit("RedDragon")
local FRAME = 1 / 60
local W, H = data.view[3] - data.view[1], data.view[4] - data.view[2]

local function new(options, height)
    local parent = Instance.new("Frame")
    parent.AbsoluteSize = { X = 0, Y = height or 400 }
    return Rig2D.new(parent, data, "", options)
end
local function run(c, seconds) for _ = 1, math.round(seconds / FRAME) do c:Step(FRAME) end end
-- Largest difference, in canvas pixels and degrees, between what two sets of labels show.
local function difference(a, b)
    local worst = 0
    for i, p in a do
        local q = b[i]
        if p.Visible ~= q.Visible then return math.huge end
        if p.Visible then
            worst = math.max(worst, math.abs(p.Position.x - q.Position.x) * W, math.abs(p.Position.y - q.Position.y) * H, math.abs(p.Size.x - q.Size.x) * W, math.abs(p.Size.y - q.Size.y) * H, math.abs(p.Rotation - q.Rotation))
        end
    end
    return worst
end
-- Largest gap at a joint: the joint's place worked out from the part's own label and from its parent's.
local index = {}
for i, bone in data.bones do index[bone.name] = i end
local function onLabel(c, i, x, y)
    local label, box = c.solver.labels[i], data.bones[i].box
    local a = math.rad(label.Rotation)
    local dx = (x - (box[1] + box[3]) / 2) * label.Size.x * W / (box[3] - box[1])
    local dy = (y - (box[2] + box[4]) / 2) * label.Size.y * H / (box[4] - box[2])
    return label.Position.x * W + dx * math.cos(a) - dy * math.sin(a), label.Position.y * H + dx * math.sin(a) + dy * math.cos(a)
end
local function gap(c)
    local worst = 0
    for i, bone in data.bones do
        local parent = index[bone.parent]
        if parent and not bone.hidden then
            local x, y = onLabel(c, i, bone.joint[1], bone.joint[2])
            -- a part that breathes stretches only its own picture, about its joint: what hangs on it stays where it was
            local label, box, joint = c.solver.labels[parent], data.bones[parent].box, data.bones[parent].joint
            local jx, jy = onLabel(c, parent, joint[1], joint[2])
            local a, scale = math.rad(label.Rotation), label.Size.x * W / (box[3] - box[1])
            local dx, dy = (bone.joint[1] + bone.offset[1] - joint[1]) * scale, (bone.joint[2] + bone.offset[2] - joint[2]) * scale
            local px, py = jx + dx * math.cos(a) - dy * math.sin(a), jy + dx * math.sin(a) + dy * math.cos(a)
            worst = math.max(worst, math.abs(x - px), math.abs(y - py))
        end
    end
    return worst
end

-- every pose it shows is the solver's, in both directions and at both rates
for _, options in { { fps = 30 }, { fps = 15 }, { fps = 30, left = true } } do
    local c, solver = new(options), Solver.new(Instance.new("Frame"), data, "", options.left == true)
    local worst = 0
    for _, clip in { "Walk", "Attack", "Idle" } do
        c:Play(clip)
        run(c, 0.25)
        solver:Play(clip)
        solver.fade = 1
        for _ = 1, 150 do
            c:Step(FRAME)
            solver.time = (c.shown - 1) / c.clips[clip].fps
            solver:Step(0)
            worst = math.max(worst, difference(c.solver.labels, solver.labels))
        end
    end
    check(`shows the solver's poses (fps {options.fps}, left {options.left})`, worst < 1e-6, worst)
end

-- joints hold and nothing jumps while clips interrupt each other
do
    local c = new()
    local worst, jump = 0, 0
    for i = 1, 600 do
        if i % 17 == 0 then c:Play(({ "Walk", "Attack", "Idle" })[i % 3 + 1], "Idle") end
        local before = c.solver.labels[index.torso].Position
        c:Step(FRAME)
        jump = math.max(jump, math.abs(c.solver.labels[index.torso].Position.x - before.x) * W)
        worst = math.max(worst, gap(c))
    end
    check("the parts stay together while clips blend", worst < 0.01, worst)
    check("the body never jumps", jump < 12, jump)
end

-- a change of clip blends for 0.2 s: it starts at the pose that was shown, not at the new clip's
do
    local c, hard = new(), new()
    c:Play("Walk")
    run(c, 1.1)
    local shown = c.solver.labels[index.thigh].Rotation
    c:Play("Idle")
    c:Step(FRAME)
    hard:Play("Idle")
    run(hard, 0.5)
    local goal = hard.solver.labels[index.thigh].Rotation
    local now = c.solver.labels[index.thigh].Rotation
    check("the poses to blend are far apart", math.abs(shown - goal) > 5, shown - goal)
    check("a blend starts at the pose that was shown", math.abs(now - shown) < math.abs(goal - shown) * 0.1, now)
    run(c, 0.1)
    now = c.solver.labels[index.thigh].Rotation
    check("is on its way after half of it", math.abs(now - shown) > 1 and math.abs(now - goal) > 1, now)
    run(c, 0.15)
    check("and has arrived after 0.2 s", c.solver.fade >= 1 and math.abs(c.solver.labels[index.thigh].Rotation - goal) < 1, c.solver.labels[index.thigh].Rotation)
end

-- Play and what follows a one-shot
do
    local c = new()
    c:Play("Attack", "Walk")
    run(c, 1.5)
    check("a one-shot runs to its end", c.name == "Attack")
    run(c, 0.2)
    check("then goes on with `after`", c.name == "Walk")
    c:Play("Attack")
    run(c, 3)
    check("without `after` the end pose stays", c.name == "Attack" and c.shown == c.clips.Attack.count)
    for _ = 1, 60 do c:Play("Walk"); c:Step(FRAME) end
    check("asking for the playing loop every frame doesn't restart it", c.time > 0.98, c.time)
    check("an unknown clip is refused", not pcall(c.Play, c, "Fly"))
    check("an unknown `after` is refused at once", not pcall(c.Play, c, "Attack", "Idel") and c.name == "Walk")
end

-- Face
do
    local c, left = new(), new({ left = true })
    c:Play("Attack", "Idle")
    left:Play("Attack", "Idle")
    run(c, 0.7)
    run(left, 0.7)
    c:Face(true)
    c:Step(FRAME)
    left:Step(FRAME)
    check("Face shows what a character made facing left shows", difference(c.solver.labels, left.solver.labels) < 1e-6)
    check("and keeps the clip and what follows it", c.name == "Attack" and c.after == "Idle")
    local right, worst = new(), 0
    right:Play("Attack", "Idle")
    run(right, 0.7)
    right:Step(FRAME)
    for i, l in left.solver.labels do
        local r = right.solver.labels[i]
        if r.Visible then
            worst = math.max(worst, math.abs(l.Position.x - (1 - r.Position.x)), math.abs(l.Position.y - r.Position.y), math.abs(l.Rotation + r.Rotation))
        end
        worst = math.max(worst, math.abs(l.ImageRectSize.X + r.ImageRectSize.X), math.abs(l.ImageRectOffset.X - r.ImageRectOffset.X - r.ImageRectSize.X))
    end
    check("a character facing left is the mirror image", worst < 1e-6, worst)
end

-- cost
do
    check("small characters take 15 poses a second by themselves", new(nil, 90).fps == 15 and new(nil, 200).fps == 30 and new(nil, 0).fps == 30)
    local c = new()
    c:Play("Walk")
    run(c, 0.5)
    writes = 0
    run(c, 1)
    check("walking writes at most two properties a part and pose", writes > 0 and writes <= 30 * #data.bones * 2 + 40, writes)
    local shown = c.shown
    writes = 0
    c:Step(0)
    check("nothing is written between two poses", c.shown == shown and writes == 0, writes)
    c:Step(100)
    c:Destroy()
    check("Destroy takes the character out", c.stage.Parent == nil)
end

print(`{passed} passed, {failed} failed`)
if failed > 0 then error("rig-2d tests failed") end
