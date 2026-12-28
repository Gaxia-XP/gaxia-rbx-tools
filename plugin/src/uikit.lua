-- ---------------------------------------------------------------------------
-- kit: the UI kit's ops (server/lib/uikit compiles every value)
-- kit_probe reads the place, kit_build makes kit trees in one undo step,
-- kit_retheme rebuilds one in another theme, carrying hand edits over, and
-- kit_check measures what Studio laid out.
-- ---------------------------------------------------------------------------
do

-- Edit distance between two names, ignoring case.
local function kitDistance(a: string, b: string): number
    a, b = string.lower(a), string.lower(b)
    -- prev[j + 1]: the distance from a's first i - 1 letters to b's first j
    local prev: { number } = {}
    for j = 1, #b + 1 do
        prev[j] = j - 1
    end
    for i = 1, #a do
        local cur: { number } = { i }
        for j = 1, #b do
            local cost = if string.sub(a, i, i) == string.sub(b, j, j) then 0 else 1
            cur[j + 1] = math.min(prev[j + 1] + 1, cur[j] + 1, prev[j] + cost)
        end
        prev = cur
    end
    return prev[#b + 1]
end

-- The (at most five) names closest to `name`, nearest first.
local function kitNear(name: string, names: { string }): { string }
    local sorted = table.clone(names)
    table.sort(sorted, function(x, y)
        local dx, dy = kitDistance(x, name), kitDistance(y, name)
        if dx == dy then
            return x < y
        end
        return dx < dy
    end)
    return table.move(sorted, 1, math.min(5, #sorted), 1, {})
end

-- Do two serialized values match? Numbers within 1e-3, tables member by member.
local function kitSame(a: any, b: any): boolean
    if type(a) == "number" and type(b) == "number" then
        return math.abs(a - b) < 1e-3
    end
    if type(a) ~= type(b) then
        return false
    end
    if type(a) ~= "table" then
        return a == b
    end
    for k, v in pairs(a) do
        if not kitSame(v, b[k]) then
            return false
        end
    end
    for k in pairs(b) do
        if a[k] == nil then
            return false
        end
    end
    return true
end

-- A path resolvePath reads back: names joined with dots, and a name that has a dot (Blender's
-- "Cube.001") in brackets. GetFullName doesn't bracket, so its paths to such parts don't resolve.
local function kitJoin(names: { string }): string
    local out = ""
    for i, name in ipairs(names) do
        if string.find(name, ".", 1, true) then
            local q = if string.find(name, '"', 1, true) then "'" else '"'
            out ..= `[{q}{name}{q}]`
        else
            out ..= (if i > 1 then "." else "") .. name
        end
    end
    return out
end

-- The names from the DataModel down to `inst`, services first.
local function kitNames(inst: Instance): { string }
    local names = {}
    local node: Instance? = inst
    while node and node ~= game do
        table.insert(names, 1, node.Name)
        node = node.Parent
    end
    return names
end

-- `inst`'s path, as the kit hands paths back to Studio.
local function kitPathOf(inst: Instance): string
    return kitJoin(kitNames(inst))
end

-- `inst`'s path under `root` ("" for `root` itself), as GaxiaKit_Nodes lists it.
local function kitRel(inst: Instance, root: Instance): string
    local names = {}
    local node: Instance? = inst
    while node and node ~= root do
        table.insert(names, 1, node.Name)
        node = node.Parent
    end
    return kitJoin(names)
end

-- Did `ui convert` make the GUI whose root has this GaxiaKit tag? Any other tag is the kit's.
local function kitConverted(tag: any): boolean
    return type(tag) == "string" and string.sub(tag, 1, 5) == "html/"
end

-- Attributes that aren't baked properties.
local KIT_META = { GaxiaKit = true, GaxiaKit_Spec = true, GaxiaKit_Version = true, GaxiaKit_Theme = true, GaxiaKit_Nodes = true, GaxiaKit_Path = true, GaxiaKit_Page = true }

-- What people change by hand in a GUI. ui convert marks every property that it sets, so one of
-- these without a mark had its class's default.
local KIT_COMMON = {
    "Visible", "Enabled", "Image", "ImageColor3", "ImageTransparency", "BackgroundColor3", "BackgroundTransparency", "Text",
    "TextColor3", "Size", "Position", "Rotation", "ZIndex", "LayoutOrder", "ScrollBarThickness", "ScrollBarImageColor3",
}

-- The instance at `rel` (dotted names) under `root`.
local function kitFind(root: Instance, rel: string): Instance?
    local node: Instance? = root
    for _, name in ipairs(splitPath(rel)) do
        node = if node then node:FindFirstChild(name) else nil
    end
    return node
end

-- The paths in a root's node list (GaxiaKit_Nodes, parents first) that `has` doesn't find:
-- the topmost of each missing subtree.
local function kitMissing(nodes: { string }, has: (string) -> boolean): { string }
    local gone: { string } = {}
    for _, rel in ipairs(nodes) do
        local inside = false
        for _, g in ipairs(gone) do
            if string.sub(rel, 1, #g + 1) == g .. "." then
                inside = true
                break
            end
        end
        if not inside and rel ~= "" and not has(rel) then
            table.insert(gone, rel)
        end
    end
    return gone
end

-- The hand edits of one instance that ui convert made, beside its marks: a KIT_COMMON property that
-- isn't the default any more, "(attribute <name>)" and "(tag <name>)". `defaults` has those of each
-- class met so far.
local function kitUnmarked(inst: Instance, defaults: { [string]: { [string]: any } }): { any }
    local edits: { any } = {}
    local known = defaults[inst.ClassName] or {}
    if not defaults[inst.ClassName] then
        defaults[inst.ClassName] = known
        local fresh = Instance.new(inst.ClassName) :: any
        for _, prop in ipairs(KIT_COMMON) do
            pcall(function()
                known[prop] = serializeValue(fresh[prop]) -- fails for one that the class doesn't have
            end)
        end
    end
    for _, prop in ipairs(KIT_COMMON) do
        if known[prop] ~= nil and inst:GetAttribute("GaxiaKit_" .. prop) == nil then
            local now = serializeValue((inst :: any)[prop])
            if not kitSame(now, known[prop]) then
                table.insert(edits, { path = kitPathOf(inst), prop = prop, kit = known[prop], now = now })
            end
        end
    end
    for key, value in pairs(inst:GetAttributes()) do
        if string.sub(key, 1, 8) ~= "GaxiaKit" then
            table.insert(edits, { path = kitPathOf(inst), prop = `(attribute {key})`, now = serializeValue(value) })
        end
    end
    for _, tag in ipairs(CollectionService:GetTags(inst)) do
        table.insert(edits, { path = kitPathOf(inst), prop = `(tag {tag})` })
    end
    return edits
end

-- Hand edits under a kit root: properties that no longer hold their baked
-- GaxiaKit_<Prop> value, instances added by hand (one entry per added
-- subtree), and kit instances gone from the root's node list (deleted,
-- renamed or moved). A copy keeps its GaxiaKit tag, so an instance is also
-- added when the node list doesn't have its path, when an earlier sibling has
-- it, or when it was made for another path (GaxiaKit_Path: a copy that took a
-- deleted part's name; GUIs from before that mark don't tell). In a GUI of
-- ui convert's, what kitUnmarked finds is one too. Entries:
-- {path, prop, kit?, now}; an added one has prop "(added)", a gone one
-- "(removed)". Second: the added instances by their entry, as two can share a
-- path. Those can't be sent, so they stay out of every answer.
local function kitEdits(root: Instance): ({ any }, { [any]: Instance })
    local edits: { any } = {}
    local added: { Instance } = {}
    local addedBy: { [any]: Instance } = {}
    local list = root:GetAttribute("GaxiaKit_Nodes")
    -- nil for a GUI built before roots had a node list
    local listed: { [string]: boolean }? = nil
    if type(list) == "string" then
        local paths: { [string]: boolean } = {}
        for _, rel in ipairs(string.split(list, "\n")) do
            paths[rel] = true
        end
        listed = paths
    end
    local seen: { [string]: boolean } = {}
    local converted = kitConverted(root:GetAttribute("GaxiaKit"))
    local defaults = {}
    local all = root:GetDescendants()
    table.insert(all, 1, root)
    for _, inst in ipairs(all) do
        local inside = false
        for _, a in ipairs(added) do
            if inst:IsDescendantOf(a) then
                inside = true
                break
            end
        end
        if inside then
            continue
        end
        local rel = kitRel(inst, root)
        local madeFor = inst:GetAttribute("GaxiaKit_Path")
        if inst:GetAttribute("GaxiaKit") == nil
            or (inst ~= root and (seen[rel] or (listed and not listed[rel]) or (madeFor ~= nil and madeFor ~= rel))) then
            local edit = { path = kitPathOf(inst), prop = "(added)", now = inst.ClassName }
            table.insert(added, inst)
            table.insert(edits, edit)
            addedBy[edit] = inst
            continue
        end
        seen[rel] = true
        for key, baked in pairs(inst:GetAttributes()) do
            if KIT_META[key] or string.sub(key, 1, 9) ~= "GaxiaKit_" then
                continue
            end
            local prop = string.sub(key, 10)
            local ok, now = pcall(function()
                return (inst :: any)[prop]
            end)
            if ok and not kitSame(serializeValue(now), serializeValue(baked)) then
                table.insert(edits, { path = kitPathOf(inst), prop = prop, kit = serializeValue(baked), now = serializeValue(now) })
            end
        end
        if converted then
            for _, edit in ipairs(kitUnmarked(inst, defaults)) do
                table.insert(edits, edit)
            end
        end
    end
    if type(list) == "string" and list ~= "" then
        -- `seen`, not kitFind: something added can have the gone part's path
        local gone = kitMissing(string.split(list, "\n"), function(rel)
            return seen[rel] == true
        end)
        for _, rel in ipairs(gone) do
            table.insert(edits, { path = `{kitPathOf(root)}.{rel}`, prop = "(removed)" })
        end
    end
    return edits, addedBy
end

-- World Y of a box's highest point.
local function kitTop(cf: CFrame, size: Vector3): number
    return cf.Y + (math.abs(cf.RightVector.Y) * size.X + math.abs(cf.UpVector.Y) * size.Y + math.abs(cf.LookVector.Y) * size.Z) / 2
end

-- What a world GUI at `path` hangs on: the part itself, or a model's Head,
-- PrimaryPart or largest part. A missing path gets the closest paths beside it.
local function kitTarget(path: string): any
    local inst = resolvePath(path)
    if not inst or inst == game then
        local parentPath = string.match(path, "^(.*)%.[^%.]+$")
        local parent = if parentPath then resolvePath(parentPath) else workspace
        local names = {}
        if parent and parent ~= game then
            for _, c in ipairs(parent:GetChildren()) do
                table.insert(names, c.Name)
            end
        end
        local near = {}
        local base = if parent and parent ~= game then kitNames(parent) else {}
        for _, n in ipairs(kitNear(string.match(path, "([^%.]+)$") or path, names)) do
            local full = table.clone(base)
            table.insert(full, n)
            table.insert(near, kitJoin(full))
        end
        return { path = path, found = false, near = near }
    end
    local parts = {}
    for _, c in ipairs(inst:GetChildren()) do
        if c:IsA("BasePart") and not c:IsA("Terrain") then
            table.insert(parts, c.Name)
        end
    end
    local attach: BasePart? = nil
    local top: number? = nil
    if inst:IsA("BasePart") then
        attach = inst
        top = kitTop(inst.CFrame, inst.Size)
    elseif inst:IsA("Model") and not inst:IsA("WorldRoot") then
        local head = inst:FindFirstChild("Head")
        if head and head:IsA("BasePart") then
            attach = head
        elseif inst.PrimaryPart then
            attach = inst.PrimaryPart
        else
            local volume = -1
            for _, d in ipairs(inst:GetDescendants()) do
                if d:IsA("BasePart") and d.Size.X * d.Size.Y * d.Size.Z > volume then
                    attach, volume = d, d.Size.X * d.Size.Y * d.Size.Z
                end
            end
        end
        if head and head:IsA("BasePart") and inst:FindFirstChildOfClass("Humanoid") then
            top = kitTop(head.CFrame, head.Size)
        elseif attach then
            local cf, size = inst:GetBoundingBox()
            top = kitTop(cf, size)
        end
    end
    if not attach then
        return { path = path, found = true, class = inst.ClassName, isPart = false, parts = parts }
    end
    local x, y, z, r00, r01, r02, r10, r11, r12, r20, r21, r22 = attach.CFrame:GetComponents()
    return {
        path = path, found = true, class = inst.ClassName, isPart = inst:IsA("BasePart"),
        attach = kitPathOf(attach), pos = { x, y, z }, rot = { r00, r01, r02, r10, r11, r12, r20, r21, r22 },
        size = { attach.Size.X, attach.Size.Y, attach.Size.Z }, top = top, parts = parts,
    }
end

-- A kit tree from the server's node list (parents first), not parented yet, each part marked with
-- its path for kitEdits. Errors name the node and the property.
local function kitMake(nodes: { any }): Instance
    local byId: { [string]: Instance } = {}
    local root: Instance? = nil
    for _, n in ipairs(nodes) do
        local ok, made = pcall(function()
            return Instance.new(n.class)
        end)
        if not ok then
            error(`{n.id}: no class {n.class}`, 0)
        end
        local inst = made :: Instance
        inst.Name = n.name
        for prop, raw in pairs(n.props or {}) do
            local set, err = setProperty(inst, prop, raw, nil)
            if not set then
                error(`{n.id}.{prop}: {err}`, 0)
            end
        end
        for key, raw in pairs(n.attrs or {}) do
            local value, err = coerceAttribute(raw)
            if err then
                error(`{n.id} attribute {key}: {err}`, 0)
            end
            inst:SetAttribute(key, value)
        end
        if n.parent then
            local parent = byId[n.parent]
            if not parent then
                error(`{n.id}: its parent {n.parent} isn't earlier in the list`, 0)
            end
            inst.Parent = parent
        else
            root = inst
        end
        byId[n.id] = inst
    end
    if not root then
        error("the node list has no root", 0)
    end
    local top = root :: Instance
    for _, inst in ipairs(top:GetDescendants()) do
        inst:SetAttribute("GaxiaKit_Path", kitRel(inst, top))
    end
    return top
end

-- What in the place stands in the way of these roots (kit_build's, and only the attributes of
-- each one's first node are read): the GUIs that can't be replaced with their edits, or why
-- nothing can be built. An existing root is replaced only with replace = true, or "if-unedited"
-- when nobody edited it. One that the other maker made (uikit or ui convert) is replaced only
-- with true; its one edit is "(other maker)". One that ui convert made from another page
-- (GaxiaKit_Page) has the edit "(other page)". With two of one name nothing is built: a path
-- leads to the first only.
local function kitConflicts(roots: { any }): ({ any }, string?)
    local conflicts = {}
    for _, r in ipairs(roots) do
        local container = resolvePath(r.container)
        if not container or container == game then
            return {}, `{r.container} doesn't exist`
        end
        local same = 0
        for _, child in ipairs(container:GetChildren()) do
            same += if child.Name == r.name then 1 else 0
        end
        if same > 1 then
            return {}, `there are {same} instances named {r.container}.{r.name}: rename or delete the ones you don't want, then build again`
        end
        local old = container:FindFirstChild(r.name)
        if old then
            local edits
            local tag, first = old:GetAttribute("GaxiaKit"), r.nodes[1]
            if tag ~= nil and kitConverted(tag) ~= kitConverted(first and first.attrs and first.attrs.GaxiaKit) then
                edits = { { path = kitPathOf(old), prop = "(other maker)" } }
            else
                edits = kitEdits(old)
                local was, page = old:GetAttribute("GaxiaKit_Page"), first and first.attrs and first.attrs.GaxiaKit_Page
                if was ~= nil and page ~= nil and was ~= page then
                    table.insert(edits, 1, { path = kitPathOf(old), prop = "(other page)", kit = was, now = page })
                end
            end
            if not (r.replace == true or (r.replace == "if-unedited" and #edits == 0)) then
                table.insert(conflicts, { path = kitPathOf(old), edits = edits })
            end
        end
    end
    return conflicts
end

-- {adornees, specs?, roots?} -> {theme, makers, hud, targets, specs, conflicts | error}. makers:
-- kit_build tells the kit's GUIs from ui convert's (an older plugin doesn't, and doesn't say so).
-- With roots, what kit_build would refuse now: conflicts (none: an empty list), or error.
handlers.kit_probe = function(payload)
    local starter = game:GetService("StarterGui")
    local hud = starter:FindFirstChild("HUD")
    local out: any = { theme = starter:GetAttribute("GaxiaKit_Theme"), makers = true, targets = {}, specs = {} }
    if hud and hud:IsA("ScreenGui") then
        out.hud = hud:GetAttribute("GaxiaKit_Spec")
    end
    for _, path in ipairs(payload.adornees or {}) do
        table.insert(out.targets, kitTarget(tostring(path)))
    end
    for _, path in ipairs(payload.specs or {}) do
        local inst = resolvePath(tostring(path))
        local spec = if inst and inst ~= game then inst:GetAttribute("GaxiaKit_Spec") else nil
        table.insert(out.specs, { path = path, found = spec ~= nil, spec = spec })
    end
    if payload.roots then
        local conflicts, err = kitConflicts(payload.roots)
        if err then
            out.error = err
        else
            out.conflicts = conflicts
        end
    end
    return out
end

-- {theme, roots: [{container, name, replace, nodes}]} -> {ok, made} | {ok = false, conflicts}.
-- kitConflicts says what it refuses. Every tree is made before anything in the place changes.
handlers.kit_build = function(payload)
    local roots = payload.roots or {}
    local conflicts, err = kitConflicts(roots)
    if err then
        return { error = err }
    end
    if #conflicts > 0 then
        return { ok = false, conflicts = conflicts }
    end
    local ok, made = pcall(withRecording, "UI kit build", function()
        local trees = {}
        for i, r in ipairs(roots) do
            trees[i] = kitMake(r.nodes)
        end
        local out = {}
        for i, r in ipairs(roots) do
            local container = resolvePath(r.container) :: Instance
            local old = container:FindFirstChild(r.name)
            if old then
                old.Parent = nil
            end
            trees[i].Parent = container
            table.insert(out, kitPathOf(trees[i]))
        end
        game:GetService("StarterGui"):SetAttribute("GaxiaKit_Theme", payload.theme)
        return out
    end)
    if not ok then
        return { error = `nothing was built: {made}` }
    end
    return { ok = true, made = made }
end

-- {theme, root: {container, name, nodes}} -> {ok, made, kept, lost}: the new tree
-- takes the old one's hand edits where the same path exists in it.
handlers.kit_retheme = function(payload)
    local r = payload.root or {}
    local container = resolvePath(r.container)
    local old = if container and container ~= game then container:FindFirstChild(r.name) else nil
    if not old or old:GetAttribute("GaxiaKit") == nil or old:GetAttribute("GaxiaKit_Spec") == nil then
        return { error = `{r.container}.{r.name} wasn't built by the kit` }
    end
    local oldRoot = old :: Instance
    local edits, addedBy = kitEdits(oldRoot)
    local prefix = kitPathOf(oldRoot) :: string
    local ok, result = pcall(withRecording, "UI kit retheme", function()
        local inst = kitMake(r.nodes)
        -- In the place first: undo loses what was moved into a tree that wasn't there yet.
        inst.Parent = container
        local kept, lost = {}, {}
        -- Deleted by hand: gone from the new tree too. First, as an added one can have the same path.
        for _, e in ipairs(edits) do
            if e.prop == "(removed)" then
                local twin = kitFind(inst, string.sub(e.path, #prefix + 2))
                if twin then
                    twin.Parent = nil -- undoable, unlike Destroy()
                end
                table.insert(kept, e)
            end
        end
        for _, e in ipairs(edits) do
            local rel = string.sub(e.path, #prefix + 2)
            if e.prop == "(removed)" then
                continue
            end
            if e.prop == "(added)" then
                local own = addedBy[e]
                local into = kitFind(inst, kitRel(own.Parent :: Instance, oldRoot))
                if into then
                    own.Parent = into
                    table.insert(kept, e)
                else
                    table.insert(lost, e)
                end
                continue
            end
            local source = if rel == "" then oldRoot else kitFind(oldRoot, rel)
            local target = if rel == "" then inst else kitFind(inst, rel)
            local moved = source ~= nil and target ~= nil and pcall(function()
                (target :: any)[e.prop] = (source :: any)[e.prop]
            end)
            table.insert(if moved then kept else lost, e)
        end
        oldRoot.Parent = nil
        local starter = game:GetService("StarterGui")
        if starter:GetAttribute("GaxiaKit_Theme") == nil then
            starter:SetAttribute("GaxiaKit_Theme", payload.theme)
        end
        return { made = { kitPathOf(inst) }, kept = kept, lost = lost }
    end)
    if not ok then
        return { error = `nothing changed: {result}` }
    end
    return { ok = true, made = result.made, kept = result.kept, lost = result.lost }
end

-- Part-space normals of a SurfaceGui's faces (as sign.mjs's FACES), and the size axis that
-- runs along the canvas's Y (Front/Back X x Y, Left/Right Z x Y, Top/Bottom Z x X).
local KIT_FACES = {
    Front = { normal = { 0, 0, -1 }, up = 2 },
    Back = { normal = { 0, 0, 1 }, up = 2 },
    Right = { normal = { 1, 0, 0 }, up = 2 },
    Left = { normal = { -1, 0, 0 }, up = 2 },
    Top = { normal = { 0, 1, 0 }, up = 1 },
    Bottom = { normal = { 0, -1, 0 }, up = 1 },
}

-- A part's face in world space, as sign.mjs's faceGeometry computes it: pos {x, y, z}, rot
-- (CFrame:GetComponents' rotation, row-major), size {x, y, z}. height: studs along the canvas's Y.
local function kitFace(pos: { number }, rot: { number }, size: { number }, face: string): any
    local f = KIT_FACES[face]
    if not f then
        return nil
    end
    local function world(p: { number }, at: { number }): { number }
        return {
            at[1] + rot[1] * p[1] + rot[2] * p[2] + rot[3] * p[3],
            at[2] + rot[4] * p[1] + rot[5] * p[2] + rot[6] * p[3],
            at[3] + rot[7] * p[1] + rot[8] * p[2] + rot[9] * p[3],
        }
    end
    local n = f.normal
    local a = if n[1] ~= 0 then 1 elseif n[2] ~= 0 then 2 else 3
    local u, v = if a == 1 then 2 else 1, if a == 3 then 2 else 3
    local centre = { 0, 0, 0 }
    centre[a] = n[a] * size[a] / 2
    local corners = {}
    for _, s in ipairs({ { -1, -1 }, { 1, -1 }, { 1, 1 }, { -1, 1 } }) do
        local p = table.clone(centre)
        p[u], p[v] = s[1] * size[u] / 2, s[2] * size[v] / 2
        table.insert(corners, world(p, pos))
    end
    return { centre = world(centre, pos), normal = world(n, { 0, 0, 0 }), corners = corners, height = size[f.up] }
end

-- Is Studio's display asleep? GUIs then lay out at 0x0, so nothing measured would mean anything.
local function kitAsleep(): boolean
    local gui = Instance.new("ScreenGui")
    gui.Name = "GaxiaKitProbe"
    local frame = Instance.new("Frame")
    frame.Size = UDim2.fromOffset(100, 100)
    frame.Parent = gui
    gui.Parent = game:GetService("CoreGui")
    local awake = false
    for _ = 1, 20 do
        task.wait(0.05)
        if frame.AbsoluteSize.X > 0 then
            awake = true
            break
        end
    end
    gui:Destroy()
    return not awake
end

-- Is `d` shown inside `root` (every GuiObject up to it Visible)?
local function kitShown(d: Instance, root: Instance): boolean
    local node: Instance? = d
    while node and node ~= root do
        if node:IsA("GuiObject") and not (node :: any).Visible then
            return false
        end
        node = node.Parent
    end
    return true
end

-- A text's height in its canvas's px: its TextSize, or at most its box (and MaxTextSize) when scaled.
local function kitTextPx(t: any): number?
    if not t.TextScaled then
        return t.TextSize
    end
    local h = math.min(t.AbsoluteSize.Y, 100)
    local limit = t:FindFirstChildWhichIsA("UITextSizeConstraint")
    if limit then
        h = math.min(h, limit.MaxTextSize)
    end
    return if h > 0 then h else nil
end

-- A world GUI as server/lib/uikit/world.mjs judges it (its header lists the fields), or nil
-- when it hangs on nothing in the world.
local function kitWorld(g: Instance): any
    local gui = g :: any
    local host = gui.Adornee or g.Parent
    local tag = g:GetAttribute("GaxiaKit")
    local out: any = { path = kitPathOf(g), class = g.ClassName, alwaysOnTop = gui.AlwaysOnTop, texts = {}, kit = type(tag) == "string" }
    if type(tag) == "string" then
        out.kind = string.match(tag, "^(%w+)/")
    end
    local texts, buttons = {}, false
    for _, d in ipairs(g:GetDescendants()) do
        if d:IsA("GuiButton") or d:IsA("TextBox") then
            buttons = true
        end
        if (d:IsA("TextLabel") or d:IsA("TextButton") or d:IsA("TextBox")) and (d :: any).Text ~= "" and kitShown(d, g) then
            table.insert(texts, d)
        end
    end
    out.input = {
        has = buttons,
        underPlayerGui = g:IsDescendantOf(game:GetService("StarterGui")) or g:FindFirstAncestorWhichIsA("PlayerGui") ~= nil,
        adornee = gui.Adornee ~= nil,
    }
    if g:IsA("BillboardGui") then
        local pos: Vector3, half: Vector3
        if host and host:IsA("Attachment") then
            pos, half = host.WorldPosition, Vector3.zero
        elseif host and host:IsA("BasePart") then
            pos, half = host.Position, host.Size / 2
        elseif host and host:IsA("Model") then
            local cf, size = host:GetBoundingBox()
            pos, half = cf.Position, size / 2
        else
            return nil
        end
        local at = pos + gui.StudsOffsetWorldSpace + gui.StudsOffset + (gui.ExtentsOffsetWorldSpace + gui.ExtentsOffset) * half
        out.anchor = { at.X, at.Y, at.Z }
        local s: UDim2 = gui.Size
        if s.X.Scale == 0 and s.Y.Scale == 0 then
            out.px = { s.X.Offset, s.Y.Offset }
        else
            out.studs = { s.X.Scale, s.Y.Scale }
        end
        out.sizeOffset = { gui.SizeOffset.X, gui.SizeOffset.Y }
        if gui.MaxDistance > 0 and gui.MaxDistance < math.huge then
            out.maxDistance, out.far = gui.MaxDistance, gui.MaxDistance
        end
        for _, t in ipairs(texts) do
            local px = kitTextPx(t)
            if px and (out.px or not (t :: any).TextScaled) then
                table.insert(out.texts, { path = kitPathOf(t), px = px })
            elseif px and gui.AbsoluteSize.Y > 0 then
                -- Scaled text in a billboard sized in studs grows with it.
                table.insert(out.texts, { path = kitPathOf(t), studs = px / gui.AbsoluteSize.Y * s.Y.Scale })
            end
        end
        return out
    end
    if not (host and host:IsA("BasePart")) then
        return nil
    end
    local x, y, z, r00, r01, r02, r10, r11, r12, r20, r21, r22 = host.CFrame:GetComponents()
    local face = kitFace({ x, y, z }, { r00, r01, r02, r10, r11, r12, r20, r21, r22 }, { host.Size.X, host.Size.Y, host.Size.Z }, gui.Face.Name)
    out.anchor, out.normal, out.corners = face.centre, face.normal, face.corners
    out.maxDistance = gui.MaxDistance
    if gui.MaxDistance > 0 then
        out.far = gui.MaxDistance / 4 -- a sign reads at a quarter of its range (the kit's Sign rule)
    end
    local perStud = if gui.SizingMode == Enum.SurfaceGuiSizingMode.PixelsPerStud then gui.PixelsPerStud else gui.CanvasSize.Y / face.height
    for _, t in ipairs(texts) do
        local px = kitTextPx(t)
        if px and perStud > 0 then
            table.insert(out.texts, { path = kitPathOf(t), studs = px / perStud })
        end
    end
    return out
end

-- {paths?} -> {asleep, screen, world, checked, missing}: ui lint on all seven screens for each
-- ScreenGui at, under or around a path in `paths` (default StarterGui), and every world GUI in the
-- place measured, so overlaps with GUIs the kit didn't make are found too. `checked` counts the GUI
-- objects at or under the paths. `missing`: the paths that don't resolve.
handlers.kit_check = function(payload)
    if kitAsleep() then
        return { asleep = true }
    end
    local guis: { Instance } = {}
    local scopes: { Instance } = {}
    local missing = {}
    local function lint(sg: Instance)
        if not table.find(guis, sg) then
            table.insert(guis, sg)
        end
    end
    for _, path in ipairs(payload.paths or { "StarterGui" }) do
        local inst = resolvePath(tostring(path))
        if not inst or inst == game then
            table.insert(missing, tostring(path))
        else
            table.insert(scopes, inst)
            -- A path inside a ScreenGui (its Panel, say) lints the whole ScreenGui.
            local sg = if inst:IsA("ScreenGui") then inst else inst:FindFirstAncestorWhichIsA("ScreenGui")
            if sg then
                lint(sg)
            else
                for _, d in ipairs(inst:GetDescendants()) do
                    if d:IsA("ScreenGui") then
                        lint(d)
                    end
                end
            end
        end
    end
    -- Is `d` at or under one of the paths? Everything counts when no paths were given.
    local function counted(d: Instance): boolean
        if payload.paths == nil then
            return true
        end
        for _, s in ipairs(scopes) do
            if d == s or d:IsDescendantOf(s) then
                return true
            end
        end
        return false
    end
    local screen, checked = {}, 0
    for _, sg in ipairs(guis) do
        local r = handlers.ui_lint({ path = kitPathOf(sg), screens = { "all" } })
        if r.error then
            return { error = `ui lint {kitPathOf(sg)}: {r.error}` }
        end
        for _, i in ipairs(r.issues or {}) do
            table.insert(screen, { code = i.issue, path = i.path, detail = i.detail, screens = i.screens })
        end
        for _, d in ipairs(sg:GetDescendants()) do
            if d:IsA("GuiObject") and counted(d) then
                checked += 1
            end
        end
    end
    local world = {}
    local places: { Instance } = { workspace, game:GetService("StarterGui") }
    for _, root in ipairs(places) do
        for _, d in ipairs(root:GetDescendants()) do
            if (d:IsA("BillboardGui") or d:IsA("SurfaceGui")) and (d :: any).Enabled then
                local w = kitWorld(d)
                if w then
                    table.insert(world, w)
                    for _, e in ipairs(d:GetDescendants()) do
                        if e:IsA("GuiObject") and counted(e) then
                            checked += 1
                        end
                    end
                end
            end
        end
    end
    return { asleep = false, screen = screen, world = world, checked = checked, missing = missing }
end

end -- kit
