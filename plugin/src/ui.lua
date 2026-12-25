-- ---------------------------------------------------------------------------
-- ui: build from specs, theme tokens, lint, inspect
-- ---------------------------------------------------------------------------
do

local THEME_NAME = "UITheme"
local THEME_ATTR_PREFIX = "theme_"

local function themeContainer(create: boolean): Instance?
    local rs = game:GetService("ReplicatedStorage")
    local cfg = rs:FindFirstChild(THEME_NAME)
    if not cfg and create then
        cfg = Instance.new("Configuration")
        cfg.Name = THEME_NAME
        cfg.Parent = rs
    end
    return cfg
end

local function themeTokens(): { [string]: any }
    local cfg = themeContainer(false)
    return if cfg then cfg:GetAttributes() else {}
end

-- Replace "$token" strings (at any depth) with theme values.
local function resolveTokens(v: any, tokens: { [string]: any }, errors: { string }, label: string): any
    if type(v) == "string" and string.sub(v, 1, 1) == "$" then
        local t = tokens[string.sub(v, 2)]
        if t == nil then
            table.insert(errors, `{label}: unknown theme token {v} (set it with ui theme)`)
        end
        return t
    elseif type(v) == "table" then
        local out = {}
        for k, x in pairs(v) do
            out[k] = resolveTokens(x, tokens, errors, label)
        end
        return out
    end
    return v
end

-- Set props on `inst`; "$token" values are resolved and remembered as
-- theme_<Prop> attributes so a later theme change can restyle the element.
local function applyThemedProps(inst: Instance, props: any, tokens: { [string]: any }, errors: { string }, label: string, deferred: { any }?)
    if type(props) ~= "table" then
        return
    end
    local resolved = {}
    local used: { [string]: string } = {}
    for k, v in pairs(props) do
        if type(v) == "string" and string.sub(v, 1, 1) == "$" then
            local name = string.sub(v, 2)
            if tokens[name] == nil then
                table.insert(errors, `{label}.{k}: unknown theme token {v} (set it with ui theme)`)
            else
                resolved[k] = tokens[name]
                used[k] = name
            end
        else
            resolved[k] = resolveTokens(v, tokens, errors, `{label}.{k}`)
        end
    end
    applyProps(inst, resolved, errors, label, nil, deferred)
    for k, name in pairs(used) do
        pcall(function()
            inst:SetAttribute(THEME_ATTR_PREFIX .. k, name)
        end)
    end
end

local SPEC_KEYS: { [string]: boolean } = {
    class = true, className = true, ClassName = true, name = true, props = true, properties = true,
    children = true, attributes = true, tags = true, corner = true, stroke = true, padding = true,
    list = true, grid = true, aspect = true, text_size = true, gradient = true, size_constraint = true,
    scale = true,
}

local function isTextObject(inst: Instance): boolean
    return inst:IsA("TextLabel") or inst:IsA("TextButton") or inst:IsA("TextBox")
end

-- Helpers used only by applyShorthands live in their own block: Luau allows 200 live locals per function.
local applyShorthands: (inst: Instance, spec: any, tokens: { [string]: any }, errors: { string }, label: string) -> ()
do
local function udimOf(v: any): UDim?
    if v == "full" or v == "pill" then
        return UDim.new(0.5, 0)
    end
    return toUDim(v)
end

-- UDim2 from [w,h]: values <= 1 are scale, larger ones are pixels.
local function sizeOf(v: any): UDim2?
    local vec = toVector2(v)
    if not vec then
        return nil
    end
    if math.abs(vec.X) <= 1 and math.abs(vec.Y) <= 1 then
        return UDim2.fromScale(vec.X, vec.Y)
    end
    return UDim2.fromOffset(vec.X, vec.Y)
end

local ALIGN_H = { left = Enum.HorizontalAlignment.Left, center = Enum.HorizontalAlignment.Center, right = Enum.HorizontalAlignment.Right }
local ALIGN_V = { top = Enum.VerticalAlignment.Top, center = Enum.VerticalAlignment.Center, bottom = Enum.VerticalAlignment.Bottom }

-- Add a helper child (UICorner, UIStroke, ...) and set its props with tokens.
local function addHelper(parent: Instance, className: string, props: { [string]: any }, tokens: { [string]: any }, errors: { string }, label: string): Instance
    local helper = Instance.new(className)
    applyThemedProps(helper, props, tokens, errors, `{label}.{className}`, nil)
    helper.Parent = parent
    return helper
end

function applyShorthands(inst: Instance, spec: any, tokens: { [string]: any }, errors: { string }, label: string)
    if spec.corner ~= nil then
        local raw = spec.corner
        if type(raw) == "string" and string.sub(raw, 1, 1) == "$" then
            addHelper(inst, "UICorner", { CornerRadius = raw }, tokens, errors, label)
        else
            local u = udimOf(raw)
            if u then
                addHelper(inst, "UICorner", { CornerRadius = u }, tokens, errors, label)
            else
                table.insert(errors, `{label}.corner: expected pixels, [scale, offset], or "full"`)
            end
        end
    end
    if spec.stroke ~= nil then
        local s = spec.stroke
        if type(s) ~= "table" then
            s = if type(s) == "number" then { thickness = s } else { color = s }
        end
        local props: { [string]: any } = {
            Color = s.color or "#000000",
            Thickness = s.thickness or 1,
            Transparency = s.transparency or 0,
        }
        local mode = string.lower(tostring(s.mode or "border"))
        props.ApplyStrokeMode = if mode == "text" or mode == "contextual" then "Contextual" else "Border"
        if s.join then
            props.LineJoinMode = s.join
        end
        addHelper(inst, "UIStroke", props, tokens, errors, label)
    end
    if spec.padding ~= nil then
        local p = spec.padding
        local t, r, b, l
        if type(p) == "table" then
            if #p == 4 then
                t, r, b, l = p[1], p[2], p[3], p[4]
            elseif #p == 2 then
                t, r, b, l = p[1], p[2], p[1], p[2]
            else
                t, r, b, l = p[1], p[1], p[1], p[1]
            end
        else
            t, r, b, l = p, p, p, p
        end
        addHelper(inst, "UIPadding", { PaddingTop = t, PaddingRight = r, PaddingBottom = b, PaddingLeft = l }, tokens, errors, label)
    end
    if spec.list ~= nil then
        local o = if type(spec.list) == "table" then spec.list else {}
        local layout = addHelper(inst, "UIListLayout", {
            FillDirection = if string.lower(tostring(o.direction or "vertical")) == "horizontal" then "Horizontal" else "Vertical",
            Padding = o.padding or 0,
            SortOrder = "LayoutOrder",
        }, tokens, errors, label) :: any
        if o.align then
            layout.HorizontalAlignment = ALIGN_H[string.lower(tostring(o.align))] or layout.HorizontalAlignment
        end
        if o.valign then
            layout.VerticalAlignment = ALIGN_V[string.lower(tostring(o.valign))] or layout.VerticalAlignment
        end
        if o.wraps then
            pcall(function()
                layout.Wraps = true
            end)
        end
    end
    if spec.grid ~= nil then
        local o = if type(spec.grid) == "table" then spec.grid else {}
        local layout = addHelper(inst, "UIGridLayout", { SortOrder = "LayoutOrder" }, tokens, errors, label) :: any
        local cell = sizeOf(resolveTokens(o.cell, tokens, errors, label))
        if cell then
            layout.CellSize = cell
        end
        local gap = sizeOf(resolveTokens(o.gap, tokens, errors, label))
        if gap then
            layout.CellPadding = gap
        end
        if o.fill then
            layout.FillDirection = if string.lower(tostring(o.fill)) == "vertical" then Enum.FillDirection.Vertical else Enum.FillDirection.Horizontal
        end
        if o.align then
            layout.HorizontalAlignment = ALIGN_H[string.lower(tostring(o.align))] or layout.HorizontalAlignment
        end
        if o.valign then
            layout.VerticalAlignment = ALIGN_V[string.lower(tostring(o.valign))] or layout.VerticalAlignment
        end
    end
    if spec.aspect ~= nil then
        addHelper(inst, "UIAspectRatioConstraint", { AspectRatio = spec.aspect }, tokens, errors, label)
    end
    if spec.text_size ~= nil then
        if not isTextObject(inst) then
            table.insert(errors, `{label}.text_size: only for text objects`)
        else
            local ts = spec.text_size
            local minS, maxS = 8, 48
            if type(ts) == "table" then
                minS, maxS = tonumber(ts[1]) or minS, tonumber(ts[2]) or maxS
            elseif type(ts) == "number" then
                maxS = ts
            end
            (inst :: any).TextScaled = true
            addHelper(inst, "UITextSizeConstraint", { MinTextSize = minS, MaxTextSize = maxS }, tokens, errors, label)
        end
    end
    if spec.gradient ~= nil then
        local g = spec.gradient
        if type(g) == "table" and g.colors == nil and #g > 0 then
            g = { colors = g }
        end
        local props: { [string]: any } = { Color = resolveTokens(g.colors, tokens, errors, label), Rotation = g.rotation or 0 }
        if g.transparency ~= nil then
            props.Transparency = g.transparency
        end
        addHelper(inst, "UIGradient", props, tokens, errors, label)
    end
    if spec.size_constraint ~= nil then
        local c = spec.size_constraint
        local props: { [string]: any } = {}
        if c.min then
            props.MinSize = c.min
        end
        if c.max then
            props.MaxSize = c.max
        end
        addHelper(inst, "UISizeConstraint", props, tokens, errors, label)
    end
    if spec.scale ~= nil then
        addHelper(inst, "UIScale", { Scale = spec.scale }, tokens, errors, label)
    end
end
end -- applyShorthands

-- Style sheets live in ReplicatedStorage.Design, where Studio's Style Editor keeps them.
local DESIGN_FOLDER = "Design"

-- A sheet name (ReplicatedStorage.Design, then anywhere in ReplicatedStorage) or a path.
local function findSheet(ref: string): Instance?
    if string.find(ref, "[%.%[]") then
        local inst = resolvePath(ref)
        return if inst and inst:IsA("StyleSheet") then inst else nil
    end
    local rs = game:GetService("ReplicatedStorage")
    local design = rs:FindFirstChild(DESIGN_FOLDER)
    local found = design and design:FindFirstChild(ref)
    if found and found:IsA("StyleSheet") then
        return found
    end
    for _, d in ipairs(rs:GetDescendants()) do
        if d:IsA("StyleSheet") and d.Name == ref then
            return d
        end
    end
    return nil
end

-- The look, not the structure: set on an instance, these block style rules.
local LOOK_PROPS: { [string]: boolean } = {
    Size = true, Position = true, AnchorPoint = true, BackgroundColor3 = true, BackgroundTransparency = true,
    BorderSizePixel = true, BorderColor3 = true, TextColor3 = true, TextSize = true, TextScaled = true,
    FontFace = true, Font = true, TextXAlignment = true, TextYAlignment = true, TextTransparency = true,
    TextStrokeColor3 = true, TextStrokeTransparency = true, TextWrapped = true, ImageColor3 = true,
    ImageTransparency = true, ScaleType = true, Rotation = true, AutomaticSize = true, AutoButtonColor = true,
    ScrollBarThickness = true, ClipsDescendants = true,
}
local SHORTHAND_KEYS = { "corner", "stroke", "padding", "list", "grid", "aspect", "text_size", "gradient", "size_constraint", "scale" }

-- Structure mode: a full-size `Screen` frame (tag Screen) holds the GuiObjects,
-- so rules and container queries size everything from one element, and lint
-- can lay the GUI out again at any screen size.
local function wrapScreen(sg: Instance)
    for _, c in ipairs(sg:GetChildren()) do
        if c:IsA("GuiObject") and (c:HasTag("Screen") or c.Name == "Screen") then
            c:AddTag("Screen")
            return
        end
    end
    local screen = Instance.new("Frame")
    screen.Name = "Screen"
    screen.Size = UDim2.fromScale(1, 1)
    screen.BackgroundTransparency = 1
    screen:AddTag("Screen")
    for _, c in ipairs(sg:GetChildren()) do
        if c:IsA("GuiObject") then
            c.Parent = screen
        end
    end
    screen.Parent = sg
end

local function buildGui(spec: any, tokens: { [string]: any }, errors: { string }, deferred: { any }, counter: any, label: string): Instance?
    if type(spec) ~= "table" then
        table.insert(errors, `{label}: expected an object`)
        return nil
    end
    local className = spec.class or spec.className or spec.ClassName
    if type(className) ~= "string" then
        table.insert(errors, `{label}: missing class`)
        return nil
    end
    if counter.n >= MAX_CREATE then
        table.insert(errors, `{label}: skipped (too many instances in one call)`)
        return nil
    end
    local ok, inst = pcall(function()
        return Instance.new(className)
    end)
    if not ok or not inst then
        table.insert(errors, `{label}: can't create "{className}"`)
        return nil
    end
    counter.n += 1
    if spec.name ~= nil then
        inst.Name = tostring(spec.name)
    end
    local here = if spec.name ~= nil then tostring(spec.name) else label

    local g = inst :: any
    if inst:IsA("ScreenGui") then
        g.ResetOnSpawn = false
        g.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
    end

    -- Properties: `props`, plus any unrecognised top-level key (e.g. Text = "Play").
    local props: { [string]: any } = {}
    for k, v in pairs(spec) do
        if type(k) == "string" and not SPEC_KEYS[k] then
            props[k] = v
        end
    end
    for k, v in pairs(spec.props or spec.properties or {}) do
        props[k] = v
    end
    if counter.structure then
        -- The style sheet owns the look: content and order only, and "$" is plain text.
        for k in pairs(props) do
            if LOOK_PROPS[k] then
                table.insert(counter.look, `{here}.{k}`)
            end
        end
        applyProps(inst, props, errors, here, nil, deferred)
        for _, key in ipairs(SHORTHAND_KEYS) do
            if spec[key] ~= nil then
                table.insert(errors, `{here}.{key}: structure mode builds no helpers; style them with ui style (for example ".Tag::UICorner")`)
            end
        end
    else
        -- Modern defaults (explicit props win).
        if inst:IsA("GuiObject") then
            g.BorderSizePixel = 0
        end
        if inst:IsA("TextLabel") or inst:IsA("ImageLabel") or inst:IsA("ImageButton") then
            g.BackgroundTransparency = 1
        end
        if inst:IsA("ScrollingFrame") then
            g.ScrollBarThickness = 6
        end
        if isTextObject(inst) then
            if tokens.font ~= nil and props.FontFace == nil then
                props.FontFace = "$font"
            end
            if tokens.text ~= nil and props.TextColor3 == nil then
                props.TextColor3 = "$text"
            end
        end
        applyThemedProps(inst, props, tokens, errors, here, deferred)
    end
    applyAttributes(inst, spec.attributes, errors, here)
    applyTags(inst, spec.tags, nil)
    if not counter.structure then
        applyShorthands(inst, spec, tokens, errors, here)
    end

    -- Structure mode numbers every child: layouts come from the sheet, later.
    local hasLayout = spec.list ~= nil or spec.grid ~= nil or counter.structure == true
    for i, child in ipairs(listOf(spec.children)) do
        local c = buildGui(child, tokens, errors, deferred, counter, `{here}.children[{i}]`)
        if c then
            if hasLayout and c:IsA("GuiObject") then
                local explicit = type(child) == "table" and (child.LayoutOrder ~= nil or (type(child.props) == "table" and child.props.LayoutOrder ~= nil))
                if not explicit then
                    (c :: any).LayoutOrder = i
                end
            end
            c.Parent = inst
        end
    end
    return inst
end

-- A GUI child of `parent` named `name` that no spec has claimed yet.
local function guiChild(parent: Instance, name: string, claimed: { [Instance]: boolean }): Instance?
    for _, c in ipairs(parent:GetChildren()) do
        if not claimed[c] and c.Name == name and (c:IsA("GuiObject") or c:IsA("LayerCollector") or c:IsA("Folder") or c:IsA("UIComponent")) then
            return c
        end
    end
    return nil
end

-- Structure merge: `spec` patches `inst` in place. Props and attributes are
-- set, `tags` (when given) becomes the tag list, and children match existing
-- ones by name (the rest are built). GuiObjects the spec doesn't list are
-- reported, or deleted with prune.
local function mergeGui(inst: Instance, spec: any, tokens: { [string]: any }, errors: { string }, deferred: { any }, counter: any, label: string)
    local here = if spec.name ~= nil then tostring(spec.name) else label
    local props: { [string]: any } = {}
    for k, v in pairs(spec) do
        if type(k) == "string" and not SPEC_KEYS[k] then
            props[k] = v
        end
    end
    for k, v in pairs(spec.props or spec.properties or {}) do
        props[k] = v
    end
    for k in pairs(props) do
        if LOOK_PROPS[k] then
            table.insert(counter.look, `{here}.{k}`)
        end
    end
    applyProps(inst, props, errors, here, nil, deferred)
    applyAttributes(inst, spec.attributes, errors, here)
    if spec.tags ~= nil then
        local want: { [string]: boolean } = {}
        for _, t in ipairs(listOf(spec.tags)) do
            want[tostring(t)] = true
        end
        for _, t in ipairs(inst:GetTags()) do
            if not want[t] then
                inst:RemoveTag(t)
            end
        end
        for t in pairs(want) do
            inst:AddTag(t)
        end
    end
    for _, key in ipairs(SHORTHAND_KEYS) do
        if spec[key] ~= nil then
            table.insert(errors, `{here}.{key}: structure mode builds no helpers; style them with ui style (for example ".Tag::UICorner")`)
        end
    end
    counter.updated += 1
    local children = listOf(spec.children)
    -- A structure ScreenGui keeps its elements in the Screen frame, which specs may leave out.
    local container = inst
    if inst:IsA("ScreenGui") then
        local listsScreen = false
        for _, child in ipairs(children) do
            listsScreen = listsScreen or (type(child) == "table" and child.name == "Screen")
        end
        for _, c in ipairs(inst:GetChildren()) do
            if not listsScreen and c:IsA("GuiObject") and (c:HasTag("Screen") or c.Name == "Screen") then
                container = c
                break
            end
        end
    end
    local claimed: { [Instance]: boolean } = {}
    for i, child in ipairs(children) do
        local childLabel = `{here}.children[{i}]`
        local className = if type(child) == "table" then child.class or child.className or child.ClassName else nil
        local match = if type(child) == "table" and child.name ~= nil then guiChild(container, tostring(child.name), claimed) else nil
        local node: Instance? = nil
        if match and match.ClassName ~= className then
            claimed[match] = true
            table.insert(errors, if type(className) == "string"
                then `{pathOf(match)} is a {match.ClassName}, the spec says {className}: delete or rename it, then merge again`
                else `{childLabel}: missing class`)
            continue
        elseif match then
            claimed[match] = true
            mergeGui(match, child, tokens, errors, deferred, counter, childLabel)
            node = match
        else
            local built = buildGui(child, tokens, errors, deferred, counter, childLabel)
            if built then
                built.Parent = container
                claimed[built] = true
                table.insert(counter.added, pathOf(built) :: string)
            end
            node = built
        end
        if node and node:IsA("GuiObject") then
            local explicit = type(child) == "table" and (child.LayoutOrder ~= nil or (type(child.props) == "table" and child.props.LayoutOrder ~= nil))
            if not explicit then
                (node :: any).LayoutOrder = i
            end
        end
    end
    for _, c in ipairs(container:GetChildren()) do
        if c:IsA("GuiObject") and not claimed[c] then
            if counter.prune then
                table.insert(counter.pruned, pathOf(c) :: string)
                c.Parent = nil -- undoable, unlike Destroy()
            else
                table.insert(counter.extra, pathOf(c) :: string)
            end
        end
    end
end

handlers.ui_build = function(payload)
    local parent = resolvePath(payload.parent or "StarterGui")
    if not parent then
        return { error = "parent not found: " .. tostring(payload.parent) }
    end
    local specs = payload.tree
    if type(specs) ~= "table" then
        return { error = "tree must be a spec object or a list of specs" }
    end
    if specs.class or specs.className or specs.ClassName then
        specs = { specs }
    end
    local tokens = themeTokens()
    local topIsGuiRoot = parent:IsA("StarterGui") or parent:IsA("PlayerGui")
    local structure = payload.mode == "structure"
    local merge = payload.merge == true
    if merge and not structure then
        return { error = "merge patches structure builds: pass mode:\"structure\"" }
    elseif merge and payload.replace then
        return { error = "pass merge or replace, not both" }
    end
    local sheet: Instance? = nil
    if payload.stylesheet ~= nil then
        sheet = if type(payload.stylesheet) == "string" then findSheet(payload.stylesheet) else nil
        if not sheet then
            return { error = `no StyleSheet "{tostring(payload.stylesheet)}"; create it with ui style first` }
        end
    end
    return withRecording("MCP ui build", function()
        local errors: { string } = {}
        local created: { string } = {}
        local merged: { string } = {}
        local counter = { n = 0, structure = structure, look = {}, updated = 0, added = {}, extra = {}, pruned = {}, prune = payload.prune == true }
        local claimed: { [Instance]: boolean } = {}
        local unlinked = false
        for i, spec in ipairs(specs) do
            local label = if type(spec) == "table" and spec.name then tostring(spec.name) else `tree[{i}]`
            local className = if type(spec) == "table" then spec.class or spec.className or spec.ClassName else nil
            if topIsGuiRoot and type(className) == "string" and className ~= "ScreenGui" and className ~= "Folder" then
                table.insert(errors, `{label}: a {className} directly in {parent.Name} won't show; wrap it in a ScreenGui`)
                continue
            end
            local existing = if merge and type(spec) == "table" and spec.name ~= nil then guiChild(parent, tostring(spec.name), claimed) else nil
            if existing and existing.ClassName ~= className then
                table.insert(errors, if type(className) == "string"
                    then `{pathOf(existing)} is a {existing.ClassName}, the spec says {className}: delete or rename it, then merge again`
                    else `{label}: missing class`)
                continue
            elseif existing then
                claimed[existing] = true
                local deferred = {}
                mergeGui(existing, spec, tokens, errors, deferred, counter, label)
                applyDeferred(deferred, errors, existing)
                if sheet then
                    local link = existing:FindFirstChildOfClass("StyleLink") or Instance.new("StyleLink");
                    (link :: any).StyleSheet = sheet
                    link.Parent = existing
                else
                    local link = existing:FindFirstChildOfClass("StyleLink")
                    unlinked = unlinked or not (link and (link :: any).StyleSheet)
                end
                table.insert(merged, pathOf(existing) :: string)
                continue
            end
            if payload.replace and type(spec) == "table" and spec.name then
                local old = parent:FindFirstChild(tostring(spec.name))
                if old then
                    old.Parent = nil -- undoable, unlike Destroy()
                end
            end
            local deferred = {}
            local inst = buildGui(spec, tokens, errors, deferred, counter, label)
            if inst then
                applyDeferred(deferred, errors, inst)
                if structure and inst:IsA("ScreenGui") then
                    wrapScreen(inst)
                end
                if sheet then
                    local link = inst:FindFirstChildOfClass("StyleLink") or Instance.new("StyleLink");
                    (link :: any).StyleSheet = sheet
                    link.Parent = inst
                end
                inst.Parent = parent
                table.insert(created, pathOf(inst) :: string)
            end
        end
        local out: any = { created = created, count = counter.n }
        if structure then
            local warnings = {}
            if #counter.look > 0 then
                local shown = table.concat(counter.look, ", ", 1, math.min(8, #counter.look))
                table.insert(warnings, `set on instances, these block style rules (move them to ui style): {shown}{if #counter.look > 8 then ", ..." else ""}`)
            end
            if merge then
                out.merged = merged
                out.updated = counter.updated
                out.added = if #counter.added > 0 then counter.added else nil
                out.pruned = if #counter.pruned > 0 then counter.pruned else nil
                out.extra = if #counter.extra > 0 then counter.extra else nil
                if #counter.extra > 0 then
                    table.insert(warnings, `{#counter.extra} element(s) the tree doesn't list stayed (see extra); prune:true deletes them`)
                end
            end
            out.warnings = if #warnings > 0 then warnings else nil
            out.linked = if sheet then pathOf(sheet) else nil
            out.note = if sheet or (merge and #created == 0 and not unlinked) then nil else "not styled yet: link a sheet with ui style {sheet, link} or pass stylesheet"
        elseif sheet then
            out.warnings = { "classic builds set borders, backgrounds, and fonts on the instances, which block style rules; build with mode:\"structure\"" }
        end
        return withErrors(out, errors)
    end)
end

-- Re-apply theme tokens to every element built with them.
local function restyle(tokens: { [string]: any }): number
    local count = 0
    local roots: { Instance } = { game:GetService("StarterGui"), game:GetService("ReplicatedStorage") }
    for _, root in ipairs(roots) do
        for _, inst in ipairs(root:GetDescendants()) do
            for attr, tokenName in pairs(inst:GetAttributes()) do
                if string.sub(attr, 1, #THEME_ATTR_PREFIX) == THEME_ATTR_PREFIX and type(tokenName) == "string" then
                    local value = tokens[tokenName]
                    if value ~= nil then
                        local prop = string.sub(attr, #THEME_ATTR_PREFIX + 1)
                        if setProperty(inst, prop, value) then
                            count += 1
                        end
                    end
                end
            end
        end
    end
    return count
end

handlers.ui_theme = function(payload)
    local theme = payload.theme
    if type(theme) == "table" and next(theme) ~= nil then
        return withRecording("MCP ui theme", function()
            local cfg = themeContainer(true) :: Instance
            local errors: { string } = {}
            for name, raw in pairs(theme) do
                local value: any = raw
                if type(raw) == "string" then
                    local c = if string.match(raw, "^#") or NAMED_COLORS[string.lower(raw)] then toColor3(raw) else nil
                    value = if c then c else raw
                elseif type(raw) == "table" then
                    local v, err = coerceAttribute(raw)
                    if err then
                        table.insert(errors, `{name}: {err}`)
                        continue
                    end
                    value = v
                end
                local ok, err = pcall(function()
                    cfg:SetAttribute(tostring(name), value)
                end)
                if not ok then
                    table.insert(errors, `{name}: {err}`)
                end
            end
            local tokens = cfg:GetAttributes()
            local serialized = {}
            for k, v in pairs(tokens) do
                serialized[k] = serializeValue(v)
            end
            return withErrors({ path = pathOf(cfg), tokens = serialized, restyled = restyle(tokens) }, errors)
        end)
    end
    local cfg = themeContainer(false)
    local serialized = {}
    for k, v in pairs(themeTokens()) do
        serialized[k] = serializeValue(v)
    end
    return { path = if cfg then pathOf(cfg) else nil, tokens = serialized, note = if cfg then nil else "no theme yet; set tokens with ui theme" }
end

-- -- style selectors --------------------------------------------------------
-- Roblox UI Styling selectors, parsed just enough to catch the mistakes the
-- engine accepts without an error, to score CSS-like specificity for Priority,
-- and to turn a rule into a selector QueryDescendants accepts (match counts).
-- A compound is Class.tag#Name:State::Pseudo@Query[attr]; compounds join with
-- `>` (child) or `>>` (descendant) and `,` separates groups. A bare space is no
-- combinator to the engine: the rule matches nothing and reports no error.
-- "::StyleQuery #Roomy" names a pseudo-instance; a nested rule with no leading
-- combinator refines the parent's own elements (".Pane" + ".Paper").

local COMPOUND_LISTS = { "tags", "names", "states", "queries", "attrs" }

local function newCompound(comb: string?): any
    return { comb = comb, tags = {}, names = {}, states = {}, queries = {}, attrs = {} }
end

-- (groups, nil, spaces) or (nil, error, spaces). `spaces` holds the {from, to}
-- ranges of bare-space combinators, for fixSelectorSpaces.
local function parseSelector(text: string): ({ any }?, string?, { { number } })
    local groups: { any } = {}
    local spaces: { { number } } = {}
    local parts: { any } = {}
    local cur: any = nil
    local comb: string? = nil
    local spaceFrom: number? = nil
    local i, n = 1, #text
    local function ident(from: number): (string?, number)
        local s, e = string.find(text, "^[%w_%-]+", from)
        if not s or not e then
            return nil, from
        end
        return string.sub(text, s, e), e + 1
    end
    while i <= n do
        local c = string.sub(text, i, i)
        if string.find(c, "^%s") then
            spaceFrom = spaceFrom or i
            i += 1
            continue
        end
        local afterSpace = spaceFrom
        spaceFrom = nil
        if c == "," then
            if #parts == 0 or comb then
                return nil, "empty selector in a comma list", spaces
            end
            table.insert(groups, parts)
            parts, cur = {}, nil
            i += 1
        elseif c == ">" then
            if comb then
                return nil, "two combinators in a row", spaces
            end
            if string.sub(text, i + 1, i + 1) == ">" then
                comb, i = ">>", i + 2
            else
                comb, i = ">", i + 1
            end
            if string.sub(text, i, i) == ">" then
                return nil, "`>>>` is not a combinator (use > or >>)", spaces
            end
        elseif c == ":" then
            -- States and pseudo-instances attach to the current compound, even after a space.
            if not cur or comb then
                cur = newCompound(comb)
                table.insert(parts, cur)
                comb = nil
            end
            if string.sub(text, i + 1, i + 1) == ":" then
                local j = i + 2
                while j <= n and string.find(string.sub(text, j, j), "^%s") do
                    j += 1
                end
                local id, nexti = ident(j)
                if not id then
                    return nil, "expected a class name after `::`", spaces
                end
                if cur.pseudo then
                    return nil, "only one ::pseudo-instance per compound", spaces
                end
                cur.pseudo, i = id, nexti
            else
                local id, nexti = ident(i + 1)
                if not id then
                    return nil, "expected a state after `:` (Hover, Press)", spaces
                end
                table.insert(cur.states, id)
                i = nexti
            end
        elseif c == "#" and cur and cur.pseudo and not comb then
            local id, nexti = ident(i + 1)
            if not id then
                return nil, "expected a name after `#`", spaces
            end
            cur.pseudoName, i = id, nexti
        else
            local starts = cur == nil or comb ~= nil or afterSpace ~= nil
            if starts then
                if cur ~= nil and comb == nil then
                    table.insert(spaces, { afterSpace :: number, i - 1 })
                    comb = " "
                end
                cur = newCompound(comb)
                table.insert(parts, cur)
                comb = nil
            end
            if c == "." or c == "#" or c == "@" then
                local id, nexti = ident(i + 1)
                if not id then
                    return nil, `expected a name after "{c}"`, spaces
                end
                table.insert(if c == "." then cur.tags elseif c == "#" then cur.names else cur.queries, id)
                i = nexti
            elseif c == "[" then
                local close = string.find(text, "]", i, true)
                if not close then
                    return nil, "`[` without `]`", spaces
                end
                table.insert(cur.attrs, string.sub(text, i + 1, close - 1))
                i = close + 1
            elseif string.find(c, "^[%a_]") and starts then
                local id, nexti = ident(i)
                cur.class, i = id, nexti
            else
                return nil, `unexpected "{c}" at {i}`, spaces
            end
        end
    end
    if comb then
        return nil, "the selector ends with a combinator", spaces
    end
    if #parts == 0 then
        return nil, if #groups == 0 then "empty selector" else "empty selector in a comma list", spaces
    end
    table.insert(groups, parts)
    return groups, nil, spaces
end

-- Rewrite bare-space combinators as ">>" (what a CSS descendant space means).
local function fixSelectorSpaces(text: string, spaces: { { number } }): string
    local out = text
    for k = #spaces, 1, -1 do
        local r = spaces[k]
        out = string.sub(out, 1, r[1] - 1) .. " >> " .. string.sub(out, r[2] + 1)
    end
    return out
end

-- CSS-like: #Name 100, .tag / :State / @Query / [attr] 10, Class 1, each capped
-- at 9; a comma list takes its most specific group.
local function selectorSpecificity(groups: { any }): number
    local best = 0
    for _, parts in ipairs(groups) do
        local ids, mid, low = 0, 0, 0
        for _, p in ipairs(parts) do
            ids += #p.names
            mid += #p.tags + #p.states + #p.queries + #p.attrs
            if p.class then
                low += 1
            end
        end
        best = math.max(best, math.min(ids, 9) * 100 + math.min(mid, 9) * 10 + math.min(low, 9))
    end
    return best
end

local function copyCompound(p: any): any
    local c = newCompound(p.comb)
    c.class, c.pseudo, c.pseudoName = p.class, p.pseudo, p.pseudoName
    for _, key in ipairs(COMPOUND_LISTS) do
        c[key] = table.clone(p[key])
    end
    return c
end

-- The groups a rule nested under `parent` stands for.
local function nestSelector(parent: { any }, child: { any }): { any }
    local out = {}
    for _, pp in ipairs(parent) do
        for _, cp in ipairs(child) do
            local parts = {}
            for _, p in ipairs(pp) do
                table.insert(parts, copyCompound(p))
            end
            local first, from = cp[1], 1
            if first.comb == nil then
                local last = parts[#parts]
                last.class = first.class or last.class
                last.pseudo = first.pseudo or last.pseudo
                last.pseudoName = first.pseudoName or last.pseudoName
                for _, key in ipairs(COMPOUND_LISTS) do
                    table.move(first[key], 1, #first[key], #last[key] + 1, last[key])
                end
                from = 2
            end
            for k = from, #cp do
                table.insert(parts, copyCompound(cp[k]))
            end
            table.insert(out, parts)
        end
    end
    return out
end

-- The selector without states, pseudo-instances, and queries (QueryDescendants
-- rejects them), or nil when a compound has nothing left to match.
local function querySelectorOf(groups: { any }): string?
    local out = {}
    for _, parts in ipairs(groups) do
        local text = ""
        for k, p in ipairs(parts) do
            local body = p.class or ""
            for _, t in ipairs(p.tags) do
                body ..= "." .. t
            end
            for _, nm in ipairs(p.names) do
                body ..= "#" .. nm
            end
            for _, a in ipairs(p.attrs) do
                body ..= "[" .. a .. "]"
            end
            if body == "" or (k == 1 and p.comb) then
                return nil
            end
            text = if k == 1 then body elseif p.comb == " " then `{text} {body}` else `{text} {p.comb} {body}`
        end
        table.insert(out, text)
    end
    return table.concat(out, ", ")
end

-- -- style ------------------------------------------------------------------
-- ui style writes Roblox StyleSheets and checks what the engine won't: it
-- stores unknown props and wrong types without an error, a missing token
-- fails silently, and SelectorError fills in a few frames later. Styles apply
-- ~5 frames after a change. A sheet's own rules beat its derives' at any
-- Priority; between derives the higher StyleDerive.Priority wins.

local TOKEN_REF = "^%$([%a_][%w_]*)$"
local BUILTIN_QUERIES = { "ViewportDisplaySize", "PreferredInput", "ReducedMotion" }
local PROBE_FALLBACK = { "Frame", "TextLabel", "TextButton", "TextBox", "ImageLabel", "ImageButton", "ScrollingFrame", "CanvasGroup" }
local ABSTRACT_PROBES: { [string]: string } = {
    GuiObject = "Frame", GuiButton = "TextButton", GuiBase2d = "Frame", GuiBase = "Frame", GuiLabel = "TextLabel", LayerCollector = "ScreenGui",
}
local QUERY_CONDITIONS: { [string]: (any) -> any } = { MinSize = toVector2, MaxSize = toVector2, AspectRatioRange = toNumberRange }
local STYLE_SCAN = { "StarterGui", "ReplicatedStorage", "Workspace", "StarterPlayer", "ReplicatedFirst", "ServerStorage" }
-- What classic builds set on every instance, as rules instead.
local BASE_RULES: { any } = {
    { selector = "GuiObject", props = { BorderSizePixel = 0 } },
    { selector = "TextLabel, ImageLabel, ImageButton", props = { BackgroundTransparency = 1 } },
    { selector = "GuiButton", props = { AutoButtonColor = false } },
    { selector = "GuiButton::UISizeConstraint", props = { MinSize = { 44, 44 } } },
}

-- Unparented instances whose property values give each class's types and defaults.
local probeCache: { [string]: any } = {}
local function probeOf(className: string): Instance?
    local key = ABSTRACT_PROBES[className] or className
    if probeCache[key] == nil then
        local ok, inst = pcall(function()
            return Instance.new(key :: any)
        end)
        probeCache[key] = if ok then inst else false
    end
    return probeCache[key] or nil
end

-- The first of `classes` that has `prop`, and the prop's type ("Color3", "UDim2", "Enum:FillDirection", ...).
local function propTypeIn(classes: { string }, prop: string): (Instance?, string?)
    for _, cls in ipairs(classes) do
        local probe = probeOf(cls)
        if probe then
            local ok, v = pcall(function()
                return (probe :: any)[prop]
            end)
            if ok then
                local t = typeof(v)
                if t == "EnumItem" then
                    t = "Enum:" .. tostring((v :: any).EnumType)
                end
                return probe, t
            end
        end
    end
    return nil, nil
end

-- Every StyleLink and StyleDerive where GUIs and sheets live.
local function styleGraph(): ({ Instance }, { Instance })
    local links: { Instance }, derives: { Instance } = {}, {}
    for _, name in ipairs(STYLE_SCAN) do
        local ok, svc = pcall(function()
            return game:GetService(name :: any)
        end)
        if ok and svc then
            for _, d in ipairs(svc:GetDescendants()) do
                if d:IsA("StyleLink") then
                    table.insert(links, d)
                elseif d:IsA("StyleDerive") then
                    table.insert(derives, d)
                end
            end
        end
    end
    return links, derives
end

-- `sheet` and every sheet that derives from it, directly or not.
local function sheetFamily(sheet: Instance, derives: { Instance }): { [Instance]: boolean }
    local family = { [sheet] = true }
    local grew = true
    while grew do
        grew = false
        for _, d in ipairs(derives) do
            local target, owner = (d :: any).StyleSheet, d.Parent
            if target and family[target] and owner and owner:IsA("StyleSheet") and not family[owner] then
                family[owner] = true
                grew = true
            end
        end
    end
    return family
end

-- The GUI roots a sheet styles: parents of StyleLinks to it or to a sheet deriving from it.
local function styledRoots(sheet: Instance): { Instance }
    local links, derives = styleGraph()
    local family = sheetFamily(sheet, derives)
    local roots, seen = {}, {}
    for _, l in ipairs(links) do
        local target, root = (l :: any).StyleSheet, l.Parent
        if target and family[target] and root and not seen[root] then
            seen[root] = true
            table.insert(roots, root)
        end
    end
    return roots
end

-- What a QueryDescendants selector matches under `roots`, roots included (styles
-- apply to a StyleLink's parent too). Queried from each root's parent so the
-- root counts as an ancestor, as it does for the engine. nil if the query fails.
local function matchesUnder(qsel: string, roots: { Instance }): { Instance }?
    local out = {}
    for _, root in ipairs(roots) do
        local scope: Instance = root.Parent or root
        local ok, found = pcall(function()
            return (scope :: any):QueryDescendants(qsel)
        end)
        if not ok then
            return nil
        end
        for _, inst in ipairs(found) do
            if inst == root or inst:IsDescendantOf(root) then
                table.insert(out, inst)
            end
        end
    end
    return out
end

-- Tokens a sheet can use: its derives' (lowest priority first), then its own.
local function sheetTokens(sheet: Instance, seen: { [Instance]: boolean }?): { [string]: any }
    local visited = seen or {}
    local out = {}
    if visited[sheet] then
        return out
    end
    visited[sheet] = true
    local derives = {}
    for _, d in ipairs(sheet:GetChildren()) do
        if d:IsA("StyleDerive") and (d :: any).StyleSheet then
            table.insert(derives, d)
        end
    end
    table.sort(derives, function(a, b)
        return (a :: any).Priority < (b :: any).Priority
    end)
    for _, d in ipairs(derives) do
        for name, v in pairs(sheetTokens((d :: any).StyleSheet, visited)) do
            out[name] = v
        end
    end
    for name, v in pairs(sheet:GetAttributes()) do
        out[name] = v
    end
    return out
end

-- A token's value with "$Alias" chains followed (nil if one is missing).
local function resolveToken(tokens: { [string]: any }, name: string): any
    local v = tokens[name]
    for _ = 1, 10 do
        local alias = if type(v) == "string" then string.match(v, TOKEN_REF) else nil
        if not alias then
            return v
        end
        v = tokens[alias]
    end
    return nil
end

-- Every rule under `container` with its effective (nested) selector groups.
local function collectRules(container: Instance, parentGroups: { any }?, out: { any }): { any }
    for _, r in ipairs(container:GetChildren()) do
        if r:IsA("StyleRule") then
            local own, err = parseSelector((r :: any).Selector)
            local groups = if own and parentGroups then nestSelector(parentGroups, own) else own
            table.insert(out, { rule = r, groups = groups, err = err, parent = container })
            collectRules(r, groups, out)
        end
    end
    return out
end

-- The classes a rule's props belong to: its ::pseudo-instance or class, else
-- the classes it matches (or the common GUI classes when it matches nothing).
local function ruleClasses(groups: { any }, matched: { Instance }?): { string }
    local classes, seen = {}, {}
    local open = false
    local function add(cls: string)
        if not seen[cls] then
            seen[cls] = true
            table.insert(classes, cls)
        end
    end
    for _, parts in ipairs(groups) do
        local last = parts[#parts]
        local cls = last.pseudo or last.class
        if cls then
            add(cls)
        else
            open = true
        end
    end
    if open then
        for _, inst in ipairs(matched or {}) do
            add(inst.ClassName)
        end
        if #classes == 0 then
            for _, cls in ipairs(PROBE_FALLBACK) do
                add(cls)
            end
        end
    end
    return classes
end

-- JSON props -> typed values for `classes`. "$Token" strings pass through, and
-- `needs` records the type each token must have.
local function convertRuleProps(props: any, classes: { string }, label: string, errors: { string }, needs: { [string]: string }): { [string]: any }
    local out: { [string]: any } = {}
    if type(props) ~= "table" then
        if props ~= nil then
            table.insert(errors, `{label}: props must be an object`)
        end
        return out
    end
    local isQuery = classes[1] == "StyleQuery"
    for prop, raw in pairs(props) do
        if type(prop) ~= "string" then
            continue
        end
        local token = if type(raw) == "string" then string.match(raw, TOKEN_REF) else nil
        if isQuery then
            local conv = QUERY_CONDITIONS[prop]
            local v = if conv then conv(raw) else nil
            if v == nil then
                table.insert(errors, `{label}.{prop}: query conditions are MinSize/MaxSize [w,h] and AspectRatioRange [min,max]`)
            else
                out[prop] = v
            end
            continue
        end
        local probe, t = propTypeIn(classes, prop)
        if not probe then
            table.insert(errors, `{label}: {prop} is not a property of {table.concat(classes, "/")}`)
        elseif token then
            needs[token] = needs[token] or t :: string
            out[prop] = raw
        else
            local v, err = coerceForProperty(probe, prop, raw, nil)
            if err then
                table.insert(errors, `{label}.{prop}: {err}`)
            else
                out[prop] = v
            end
        end
    end
    return out
end

-- A token's attribute value: typed like the props that use it, else by its look.
local function tokenValue(raw: any, need: string?): (any, string?)
    if type(raw) == "string" and string.match(raw, TOKEN_REF) then
        return raw, nil -- an alias of another token
    end
    if need == "number" then
        local n = num(raw)
        return n, if n == nil then "expected a number" else nil
    elseif need == "boolean" then
        return if type(raw) == "boolean" then raw else nil, if type(raw) == "boolean" then nil else "expected true or false"
    elseif need == "string" then
        return if type(raw) == "table" then nil else tostring(raw), if type(raw) == "table" then "expected a string" else nil
    elseif need and string.sub(need, 1, 5) == "Enum:" then
        local ok, enumType = pcall(function()
            return (Enum :: any)[string.sub(need, 6)]
        end)
        local item = if ok and enumType then enumFrom(enumType, raw) else nil
        return item, if item then nil else `expected a {string.sub(need, 6)} name`
    elseif need and CONVERTERS[need] then
        local v = CONVERTERS[need](raw)
        return v, if v == nil then `can't convert it to {need}` else nil
    end
    if type(raw) == "string" then
        local c = if string.match(raw, "^#") or NAMED_COLORS[string.lower(raw)] then toColor3(raw) else nil
        return c or raw, nil
    elseif type(raw) == "number" or type(raw) == "boolean" then
        return raw, nil
    elseif type(raw) == "table" and type(raw.type) == "string" then
        return coerceAttribute(raw)
    end
    return nil, "no rule uses this token yet, so its type is unknown: use it in a rule in the same call, or pass {type, value}"
end

local function tweenInfoOf(v: any): TweenInfo?
    if type(v) == "number" then
        return TweenInfo.new(v)
    elseif type(v) == "table" then
        local style = enumFrom(Enum.EasingStyle, v.style or "Quad") or Enum.EasingStyle.Quad
        local dir = enumFrom(Enum.EasingDirection, v.direction or "Out") or Enum.EasingDirection.Out
        return TweenInfo.new(tonumber(v.time) or 0.15, style :: any, dir :: any, 0, false, tonumber(v.delay) or 0)
    end
    return nil
end

local function upsertRule(parent: Instance, selector: string): (Instance, boolean)
    for _, c in ipairs(parent:GetChildren()) do
        if c:IsA("StyleRule") and (c :: any).Selector == selector then
            return c, false
        end
    end
    local r = Instance.new("StyleRule")
    r.Name = string.sub(selector, 1, 100)
    r.Selector = selector
    r.Parent = parent
    return r, true
end

-- Auto priorities are specificity * 1000 + order among siblings: CSS order, and never a tie.
local function nextOrdinal(parent: Instance): number
    local top = 0
    for _, c in ipairs(parent:GetChildren()) do
        local p = if c:IsA("StyleRule") then (c :: any).Priority else -1
        if p >= 0 then
            top = math.max(top, p % 1000)
        end
    end
    return math.min(top + 1, 999)
end

-- Write one rule spec (with its query and nested rules) under `parent`.
local function writeRule(ctx: any, parent: Instance, parentGroups: { any }?, spec: any, label: string)
    if type(spec) ~= "table" or type(spec.selector) ~= "string" then
        table.insert(ctx.errors, `{label}: each rule needs a selector`)
        return
    end
    local text: string = spec.selector
    local groups, err, spaces = parseSelector(text)
    if not groups then
        table.insert(ctx.errors, `{label} "{text}": {err}`)
        return
    end
    local report: any = { selector = text }
    if #spaces > 0 then
        local fixed = fixSelectorSpaces(text, spaces)
        report.fixed = `was "{text}": a bare space matches nothing in Roblox, >> is the descendant combinator`
        report.selector, text = fixed, fixed
        groups = parseSelector(fixed)
    end
    local eff = if parentGroups then nestSelector(parentGroups, groups :: any) else groups :: any
    local qsel = querySelectorOf(eff)
    -- Unlinked sheets have nothing to match yet; their props are typed from common GUI classes.
    local matched = if qsel and #ctx.roots > 0 then matchesUnder(qsel, ctx.roots) else nil
    local props = convertRuleProps(spec.props, ruleClasses(eff, matched), text, ctx.errors, ctx.needs)
    local rule, created = upsertRule(parent, text)
    local r = rule :: any
    if spec.priority ~= nil then
        local p = tonumber(spec.priority)
        if p then
            r.Priority = math.floor(p)
        else
            table.insert(ctx.errors, `{text}: priority must be a number`)
        end
    elseif created then
        r.Priority = selectorSpecificity(eff) * 1000 + nextOrdinal(parent)
    end
    if spec.replace then
        r:SetProperties(props)
    else
        for k, v in pairs(props) do
            r:SetProperty(k, v)
        end
    end
    if spec.transition ~= nil then
        local info = tweenInfoOf(spec.transition)
        if info then
            r:SetDefaultPropertyTransition(info)
        else
            table.insert(ctx.errors, `{text}.transition: seconds, or time/style/direction/delay fields`)
        end
    end
    if type(spec.transitions) == "table" then
        for prop, t in pairs(spec.transitions) do
            local info = tweenInfoOf(t)
            if info then
                r:SetPropertyTransition(prop, info)
            end
        end
    end
    local q = spec.query
    if q ~= nil then
        local conds = {}
        if type(q) == "table" then
            conds.MinSize = if q.min_size then toVector2(q.min_size) else nil
            conds.MaxSize = if q.max_size then toVector2(q.max_size) else nil
            conds.AspectRatioRange = if q.aspect_ratio then toNumberRange(q.aspect_ratio) else nil
        end
        if type(q) ~= "table" or type(q.name) ~= "string" or not string.match(q.name, "^[%a_][%w_]*$") or next(conds) == nil then
            table.insert(ctx.errors, `{text}.query: needs a name (letters, digits, _) and min_size, max_size, or aspect_ratio`)
        else
            local qrule = upsertRule(rule, "::StyleQuery #" .. q.name);
            (qrule :: any):SetProperties(conds)
            ctx.queries[q.name] = true
            report.query = q.name
        end
    end
    report.priority = r.Priority
    report.matched = if matched then #matched else nil
    report.created = created or nil
    if not ctx.quiet then
        table.insert(ctx.reports, { rule = rule, report = report, groups = eff })
    end
    for i, child in ipairs(listOf(spec.rules)) do
        writeRule(ctx, rule, eff, child, `{text} rules[{i}]`)
    end
end

-- A JSON value without float32 noise: a stored 0.8 reads back as 0.800000011920929.
local function tidyValue(v: any): any
    if type(v) == "number" then
        return math.round(v * 1e6) / 1e6
    elseif type(v) == "table" then
        local out = {}
        for k, x in pairs(v) do
            out[k] = tidyValue(x)
        end
        return out
    end
    return v
end

-- A sheet as JSON: tokens, derives, links, and rules in the ui style format.
local function describeSheet(sheet: Instance): any
    -- Seconds, or the table form when the easing isn't tweenInfoOf's default.
    local function transitionOf(info: TweenInfo): any
        if info.EasingStyle == Enum.EasingStyle.Quad and info.EasingDirection == Enum.EasingDirection.Out and info.DelayTime == 0 then
            return tidyValue(info.Time)
        end
        return { time = tidyValue(info.Time), style = info.EasingStyle.Name, direction = info.EasingDirection.Name, delay = tidyValue(info.DelayTime) }
    end
    local tokens = {}
    for k, v in pairs(sheet:GetAttributes()) do
        tokens[k] = tidyValue(serializeValue(v))
    end
    local derives = {}
    for _, d in ipairs(sheet:GetChildren()) do
        if d:IsA("StyleDerive") then
            table.insert(derives, { sheet = pathOf((d :: any).StyleSheet), priority = (d :: any).Priority })
        end
    end
    local function rulesOf(container: Instance): { any }
        local out = {}
        for _, r in ipairs(container:GetChildren()) do
            if r:IsA("StyleRule") then
                local rr = r :: any
                local props = {}
                for k, v in pairs(rr:GetProperties()) do
                    props[k] = tidyValue(serializeValue(v))
                end
                local entry: any = { selector = rr.Selector, priority = rr.Priority, props = if next(props) then props else nil }
                local ok, trans = pcall(function()
                    return rr:GetPropertyTransitions()
                end)
                if ok then
                    for k, info in pairs(trans) do
                        if k == "*" then -- the default transition
                            entry.transition = transitionOf(info)
                        else
                            entry.transitions = entry.transitions or {}
                            entry.transitions[k] = transitionOf(info)
                        end
                    end
                end
                local nested = rulesOf(r)
                if #nested > 0 then
                    entry.rules = nested
                end
                table.insert(out, entry)
            end
        end
        return out
    end
    local links = {}
    for _, root in ipairs(styledRoots(sheet)) do
        table.insert(links, pathOf(root))
    end
    return { sheet = pathOf(sheet), tokens = tokens, derives = derives, links = links, rules = rulesOf(sheet) }
end

handlers.ui_style = function(payload)
    -- No sheet: list them. A sheet alone: describe it.
    if type(payload.sheet) ~= "string" or payload.sheet == "" then
        local list = {}
        for _, name in ipairs(STYLE_SCAN) do
            local ok, svc = pcall(function()
                return game:GetService(name :: any)
            end)
            if ok and svc then
                for _, d in ipairs(svc:GetDescendants()) do
                    if d:IsA("StyleSheet") then
                        local nTokens = 0
                        for _ in pairs(d:GetAttributes()) do
                            nTokens += 1
                        end
                        local roots = {}
                        for _, root in ipairs(styledRoots(d)) do
                            table.insert(roots, pathOf(root))
                        end
                        table.insert(list, { sheet = pathOf(d), rules = #collectRules(d, nil, {}), tokens = nTokens, links = roots })
                    end
                end
            end
        end
        return { sheets = list, note = if #list == 0 then "no StyleSheets yet; create one with ui style {sheet, tokens, rules}" else nil }
    end
    local writes = payload.tokens ~= nil or payload.rules ~= nil or payload.remove ~= nil or payload.derives ~= nil or payload.link ~= nil
    local existing = findSheet(payload.sheet)
    if not writes then
        if not existing then
            return { error = `no StyleSheet "{payload.sheet}"; pass tokens or rules to create it` }
        end
        return describeSheet(existing)
    end
    if payload.rules ~= nil and (type(payload.rules) ~= "table" or (next(payload.rules) ~= nil and #payload.rules == 0)) then
        return { error = "rules must be a list of {selector, props, ...}" }
    end

    local ctx: any = { errors = {}, warnings = {}, needs = {}, reports = {}, queries = {}, roots = {} }
    local sheet: Instance
    local created = false
    local result = withRecording("MCP ui style", function()
        if existing then
            sheet = existing
        else
            local parent: Instance?
            local name = payload.sheet
            if string.find(name, "[%.%[]") then
                local segs = splitPath(name)
                name = table.remove(segs) :: string
                parent = resolvePath(table.concat(segs, "."))
            else
                local rs = game:GetService("ReplicatedStorage")
                parent = rs:FindFirstChild(DESIGN_FOLDER)
                if not parent then
                    local folder = Instance.new("Folder")
                    folder.Name = DESIGN_FOLDER
                    folder.Parent = rs
                    parent = folder
                end
            end
            if not parent then
                error(`parent of {payload.sheet} not found`, 0)
            end
            sheet = Instance.new("StyleSheet")
            sheet.Name = name
            sheet.Parent = parent
            created = true
        end

        -- Derives first, so their tokens count; declarative: the list replaces the current one.
        if payload.derives ~= nil then
            local _, allDerives = styleGraph()
            local family = sheetFamily(sheet, allDerives)
            local want = {}
            for i, item in ipairs(listOf(payload.derives)) do
                local ref = if type(item) == "table" then item.sheet else item
                local target = if type(ref) == "string" then findSheet(ref) else nil
                if not target then
                    table.insert(ctx.errors, `derives[{i}]: no StyleSheet "{tostring(ref)}"`)
                elseif family[target] then
                    table.insert(ctx.errors, `derives[{i}]: {target.Name} already derives from {sheet.Name} (a cycle)`)
                else
                    table.insert(want, { target = target, priority = if type(item) == "table" then tonumber(item.priority) or 0 else 0 })
                end
            end
            local keep = {}
            for _, w in ipairs(want) do
                local d: Instance? = nil
                for _, c in ipairs(sheet:GetChildren()) do
                    if c:IsA("StyleDerive") and (c :: any).StyleSheet == w.target and not keep[c] then
                        d = c
                        break
                    end
                end
                if not d then
                    local nd = Instance.new("StyleDerive")
                    nd.Name = "Derive from " .. w.target.Name
                    nd.StyleSheet = w.target :: any
                    nd.Parent = sheet
                    d = nd
                end
                (d :: any).Priority = math.floor(w.priority)
                keep[d :: Instance] = true
            end
            for _, c in ipairs(sheet:GetChildren()) do
                if c:IsA("StyleDerive") and not keep[c] then
                    c.Parent = nil -- undoable, unlike Destroy()
                end
            end
        end

        -- Roots to count matches in: the sheet's current GUIs plus the ones being linked.
        ctx.roots = styledRoots(sheet)
        local linkTargets = {}
        for _, p in ipairs(listOf(payload.link)) do
            local root = resolvePath(p)
            if not root then
                table.insert(ctx.errors, `link: {tostring(p)} not found`)
            else
                table.insert(linkTargets, root)
                if not table.find(ctx.roots, root) then
                    table.insert(ctx.roots, root)
                end
            end
        end

        local hasDerives = #listOf(payload.derives) > 0
        if created and payload.base ~= false and not hasDerives then
            ctx.quiet = true
            for _, b in ipairs(BASE_RULES) do
                writeRule(ctx, sheet, nil, b, "base")
            end
            ctx.quiet = false
            ctx.base = #BASE_RULES
        end
        for i, spec in ipairs(listOf(payload.rules)) do
            writeRule(ctx, sheet, nil, spec, `rules[{i}]`)
        end

        -- Tokens, typed by the rules that use them here or in sheets deriving from this one.
        if type(payload.tokens) == "table" then
            local _, allDerives = styleGraph()
            local family = sheetFamily(sheet, allDerives)
            local familyRules = {}
            for s in pairs(family) do
                collectRules(s, nil, familyRules)
            end
            ctx.tokens = {}
            for name, raw in pairs(payload.tokens) do
                name = tostring(name)
                local need = ctx.needs[name]
                if not need then
                    for _, e in ipairs(familyRules) do
                        for prop, v in pairs((e.rule :: any):GetProperties()) do
                            if v == "$" .. name and e.groups then
                                local _, t = propTypeIn(ruleClasses(e.groups, nil), prop)
                                need = t
                            end
                        end
                        if need then
                            break
                        end
                    end
                end
                local value, terr = tokenValue(raw, need)
                if terr then
                    table.insert(ctx.errors, `tokens.{name}: {terr}`)
                    continue
                end
                local ok, setErr = pcall(function()
                    sheet:SetAttribute(name, value)
                end)
                if ok then
                    ctx.tokens[name] = if type(value) == "string" and string.match(value, TOKEN_REF) then value else typeof(value)
                else
                    table.insert(ctx.errors, `tokens.{name}: {setErr}`)
                end
            end
        end

        local removed = 0
        for _, item in ipairs(listOf(payload.remove)) do
            local s = tostring(item)
            local tok = string.match(s, TOKEN_REF)
            if tok then
                if sheet:GetAttribute(tok) ~= nil then
                    sheet:SetAttribute(tok, nil)
                    removed += 1
                else
                    table.insert(ctx.warnings, `remove: no token {s}`)
                end
            else
                local count = 0
                for _, d in ipairs(sheet:GetDescendants()) do
                    if d:IsA("StyleRule") and d:IsDescendantOf(sheet) and (d :: any).Selector == s then
                        d.Parent = nil -- undoable, unlike Destroy()
                        count += 1
                    end
                end
                removed += count
                if count == 0 then
                    table.insert(ctx.warnings, `remove: no rule "{s}"`)
                end
            end
        end
        ctx.removed = removed

        ctx.linked = {}
        for _, root in ipairs(linkTargets) do
            local link: Instance? = root:FindFirstChildOfClass("StyleLink")
            if not link then
                local newLink = Instance.new("StyleLink")
                newLink.Parent = root
                link = newLink
            end
            (link :: any).StyleSheet = sheet
            table.insert(ctx.linked, pathOf(root))
        end
        return true
    end)
    if not result then
        return { error = "ui style failed" }
    end

    -- SelectorError and applied styles show up a few frames later.
    task.wait(0.2)
    local tokens = sheetTokens(sheet)
    local defined: { [string]: boolean } = {}
    for name in pairs(ctx.queries) do
        defined[name] = true
    end
    local _, allDerives = styleGraph()
    local lineage = { sheet }
    for _, d in ipairs(allDerives) do
        if d.Parent == sheet and (d :: any).StyleSheet then
            table.insert(lineage, (d :: any).StyleSheet)
        end
    end
    for _, s in ipairs(lineage) do
        for _, e in ipairs(collectRules(s, nil, {})) do
            local last = e.groups and e.groups[1][#e.groups[1]]
            if last and last.pseudo == "StyleQuery" and last.pseudoName then
                defined[last.pseudoName] = true
            end
        end
    end
    local reports = {}
    for _, entry in ipairs(ctx.reports) do
        local report, r = entry.report, entry.rule :: any
        local notes = {}
        if r.SelectorError ~= "" then
            report.error = r.SelectorError
        end
        for prop, v in pairs(r:GetProperties()) do
            local tok = if type(v) == "string" then string.match(v, TOKEN_REF) else nil
            if tok then
                local value = resolveToken(tokens, tok)
                local need = ctx.needs[tok]
                if value == nil then
                    table.insert(notes, `{prop}: token ${tok} is missing (in this sheet and its derives)`)
                elseif need and typeof(value) ~= need and not (string.sub(need, 1, 5) == "Enum:" and typeof(value) == "EnumItem") then
                    table.insert(notes, `{prop}: token ${tok} is a {typeof(value)}, the prop needs {need}`)
                end
            end
        end
        for _, parts in ipairs(entry.groups) do
            for _, p in ipairs(parts) do
                for _, qname in ipairs(p.queries) do
                    local builtin = false
                    for _, prefix in ipairs(BUILTIN_QUERIES) do
                        builtin = builtin or string.sub(qname, 1, #prefix) == prefix
                    end
                    if builtin then
                        table.insert(notes, `@{qname} follows the real Studio window and input, so virtual screens can't preview it (PC 1080p reads Medium); prefer a container query on .Screen`)
                    elseif not defined[qname] then
                        table.insert(notes, `@{qname}: no query with that name (give the container's rule a query named {qname})`)
                    end
                end
            end
        end
        if report.matched == 0 then
            table.insert(notes, "matches nothing yet (check tags and names, or build the GUI)")
        end
        if #notes > 0 then
            report.warnings = notes
        end
        table.insert(reports, report)
    end
    local out: any = {
        sheet = pathOf(sheet),
        created = created or nil,
        rules = reports,
        base_rules = ctx.base,
        tokens = ctx.tokens,
        removed = if ctx.removed > 0 then ctx.removed else nil,
        linked = if #ctx.linked > 0 then ctx.linked else nil,
        warnings = if #ctx.warnings > 0 then ctx.warnings else nil,
    }
    if #ctx.roots == 0 then
        out.note = "not linked to any GUI yet: pass link, or build with mode:\"structure\" and stylesheet"
    end
    return withErrors(out, ctx.errors)
end

-- -- lint -------------------------------------------------------------------

local contrastRatio: (a: Color3, b: Color3) -> number
do
local function luminance(c: Color3): number
    local function ch(x: number): number
        return if x <= 0.03928 then x / 12.92 else ((x + 0.055) / 1.055) ^ 2.4
    end
    return 0.2126 * ch(c.R) + 0.7152 * ch(c.G) + 0.0722 * ch(c.B)
end

function contrastRatio(a: Color3, b: Color3): number
    local la, lb = luminance(a), luminance(b)
    if la < lb then
        la, lb = lb, la
    end
    return (la + 0.05) / (lb + 0.05)
end
end -- contrastRatio

-- A property as the player sees it: the styled value when a rule sets it.
local function styled(inst: Instance, prop: string): any
    local ok, v = pcall(function()
        return (inst :: any):GetStyled(prop)
    end)
    if ok then
        return v
    end
    return (inst :: any)[prop]
end

-- A helper a style rule may supply as a ::pseudo-instance instead of a child.
local HELPER_PROBE: { [string]: string } = {
    UITextSizeConstraint = "MaxTextSize", UIStroke = "Thickness", UIListLayout = "FillDirection", UIGridLayout = "CellSize",
    UISizeConstraint = "MinSize", UIAspectRatioConstraint = "AspectRatio", UICorner = "CornerRadius", UIPadding = "PaddingTop",
}
local function hasHelper(inst: Instance, className: string): boolean
    if inst:FindFirstChildOfClass(className) then
        return true
    end
    local prop = HELPER_PROBE[className]
    return prop ~= nil and (pcall(function()
        return (inst :: any):GetStyled(prop, "::" .. className)
    end))
end

-- The solid color behind a text element, or nil if it sits over the world or an image.
local function backgroundBehind(inst: Instance): Color3?
    local node: Instance? = inst
    while node and node:IsA("GuiObject") do
        if node:IsA("ImageLabel") or node:IsA("ImageButton") then
            if styled(node, "Image") ~= "" and styled(node, "ImageTransparency") < 0.5 then
                return nil
            end
        end
        if styled(node, "BackgroundTransparency") < 0.3 then
            return styled(node, "BackgroundColor3")
        end
        node = node.Parent
    end
    return nil
end

local function isVisibleChain(inst: Instance): boolean
    local node: Instance? = inst
    while node do
        if node:IsA("GuiObject") and not styled(node, "Visible") then
            return false
        end
        if node:IsA("LayerCollector") then
            return (node :: any).Enabled
        end
        node = node.Parent
    end
    return true
end

local function hex(c: Color3): string
    return serializeValue(c)
end

local spacingChecks: (view: any, add: (string, Instance, string?) -> ()) -> ()
do
-- Spacing is measured on what is drawn, not on the layout boxes: a Border UIStroke draws
-- outside its box, text draws its glyphs inside TextBounds, a rotated element draws past its box.
local SPACING = {
    gap = 12, -- px between drawn edges at 1080p, scaled with the screen height
    floor = 4, -- px: the smallest gap on any screen (phone_small)
    touch = 4, -- px: an edge closer than this to its box's rim reads as touching it
    breakOut = 0.25, -- a deliberate overlap or break-out covers at least this much of the element
    listGap = 6, -- px at 1080p between siblings of one list or grid that each draw their own fill or stroke
    listFloor = 2, -- px: the smallest such gap on any screen (phone_small)
}

-- Edge-to-edge distance of two rects {l, t, r, b} (negative: they overlap by that much).
local function rectGap(a: any, b: any): number
    return math.max(a.l - b.r, b.l - a.r, a.t - b.b, b.t - a.b)
end

local function rectContains(a: any, b: any): boolean
    return a.l <= b.l + 1 and a.t <= b.t + 1 and a.r >= b.r - 1 and a.b >= b.b - 1
end

-- Two sibling blocks as drawn: the gap in px when they are closer than minGap, or nil when they
-- keep it, one sits inside the other, or they overlap on purpose (a badge on a card: the overlap
-- covers at least SPACING.breakOut of the smaller block on both axes).
local function crowdedGap(a: any, b: any, minGap: number): number?
    if rectContains(a, b) or rectContains(b, a) then
        return nil
    end
    local g = rectGap(a, b)
    if g >= minGap then
        return nil
    end
    local ox = math.min(a.r, b.r) - math.max(a.l, b.l)
    local oy = math.min(a.b, b.b) - math.max(a.t, b.t)
    local w = math.min(a.r - a.l, b.r - b.l)
    local h = math.min(a.b - a.t, b.b - b.t)
    if ox >= SPACING.breakOut * w and oy >= SPACING.breakOut * h then
        return nil
    end
    return g
end

-- How a drawn element `d` meets a box it sits in. `box` is the layout box, `inner` the box less
-- an Inner stroke, `outer` the box plus an Outer stroke. Each edge the element spans must be
-- clearly inside (at least `touch` px from the inner rim) or clearly outside (at least
-- SPACING.breakOut of the element past the outer edge). An element wholly beside the box keeps
-- minGap from it. `scroll`: the box is a scrolling window and this is its ScrollingDirection
-- ("X", "Y" or "XY"); the sides along it don't count, since scrolled content runs under them.
-- Returns what is wrong, or nil.
local function nearEdge(box: any, inner: any, outer: any, d: any, touch: number, minGap: number, scroll: string?): string?
    local function same(a: any, b: any): boolean
        return math.abs(a.l - b.l) <= 1 and math.abs(a.t - b.t) <= 1 and math.abs(a.r - b.r) <= 1 and math.abs(a.b - b.b) <= 1
    end
    if same(d, box) or same(d, inner) or same(d, outer) then
        return nil -- a layer that fills the box (an overlay), not an edge
    end
    local w, h = d.r - d.l, d.b - d.t
    local spansX, spansY = d.l < box.r and d.r > box.l, d.t < box.b and d.b > box.t
    local sides = {}
    for _, s in ipairs({
        { name = "left", axis = "X", inside = d.l - inner.l, past = outer.l - d.l, size = w, spans = spansY, clear = outer.l - d.r },
        { name = "top", axis = "Y", inside = d.t - inner.t, past = outer.t - d.t, size = h, spans = spansX, clear = outer.t - d.b },
        { name = "right", axis = "X", inside = inner.r - d.r, past = d.r - outer.r, size = w, spans = spansY, clear = d.l - outer.r },
        { name = "bottom", axis = "Y", inside = inner.b - d.b, past = d.b - outer.b, size = h, spans = spansX, clear = d.t - outer.b },
    }) do
        if not (scroll and string.find(scroll, s.axis, 1, true)) then
            table.insert(sides, s)
        end
    end
    for _, s in ipairs(sides) do
        if s.clear >= 0 then
            -- Wholly beside the box: a neighbour, so the gap rule applies.
            return if s.clear < minGap then string.format("sits %.0f px beside its %s edge (keep %.0f px)", s.clear, s.name, minGap) else nil
        end
    end
    for _, s in ipairs(sides) do
        if not s.spans or s.inside >= touch then
            continue
        elseif s.inside >= 0 then
            return string.format("touches the %s edge from inside (%.0f px): keep %.0f px inside, or break out by %d%% of its size", s.name, s.inside, touch, SPACING.breakOut * 100)
        elseif s.past < SPACING.breakOut * s.size then
            return string.format("grazes the %s edge (%.0f px past it, %d%% of its size): move it %.0f px inside, or break out by %d%%", s.name, s.past, math.floor(100 * s.past / math.max(s.size, 1)), touch, SPACING.breakOut * 100)
        end
    end
    return nil
end

-- Padding inside a drawn box: `content` is what its children draw (text by its caps, deliberate
-- break-outs by their part inside), `inner` the box less an Inner stroke. `band`: the box spans
-- its container (a title bar), so a narrow centred title is fine.
local function paddingIssues(inner: any, content: any, minGap: number, band: boolean): { string }
    local found = {}
    local w, h = inner.r - inner.l, inner.b - inner.t
    local L, R, T, B = content.l - inner.l, inner.r - content.r, content.t - inner.t, inner.b - content.b
    if math.max(L, R) > 0.25 * w and math.abs(L - R) > 0.12 * w then
        table.insert(found, string.format("%.0f px empty on the left, %.0f px on the right of %.0f px", L, R, w))
    end
    if math.max(T, B) > 0.3 * h and math.abs(T - B) > 0.15 * h then
        table.insert(found, string.format("%.0f px empty above, %.0f px below of %.0f px", T, B, h))
    end
    -- Opposite paddings that are both small should match.
    local function even(a: number, b: number, size: number, axis: string)
        if a >= 0 and b >= 0 and math.max(a, b) < 0.25 * size and math.abs(a - b) > math.max(minGap / 2, 0.4 * math.max(a, b)) then
            table.insert(found, string.format("%s padding %.0f / %.0f px", axis, a, b))
        end
    end
    even(L, R, w, "left/right")
    even(T, B, h, "top/bottom")
    if #found == 0 and not band and w > 2 * h and content.r - content.l < 0.5 * w then
        table.insert(found, string.format("the content fills %d%% of the width", math.floor(100 * (content.r - content.l) / w)))
    end
    return found
end

-- The px a set of UIStrokes draws: (outside the box, inside the box, around the glyphs). Every
-- stroke counts: a button may outline its box and its text at once, and a frame may stack
-- strokes. Each entry is {th, mode, where, text}: mode "Border" or "Contextual", where "Outer",
-- "Inner" or "Center", text when the element shows text.
local function strokeSpan(strokes: { any }): (number, number, number)
    local out, inn, around = 0, 0, 0
    for _, st in ipairs(strokes) do
        if st.text and st.mode ~= "Border" then
            around = math.max(around, st.th)
        elseif st.where == "Inner" then
            inn = math.max(inn, st.th)
        elseif st.where == "Center" then
            out = math.max(out, st.th / 2)
            inn = math.max(inn, st.th / 2)
        else
            out = math.max(out, st.th)
        end
    end
    return out, inn, around
end

-- The gap two siblings need as drawn on a screen h px tall: SPACING.listGap when both sit in one
-- list or grid and each draws its own fill or stroke (rows, slots, cells), else SPACING.gap.
local function siblingGap(h: number, listed: boolean, aDraws: boolean, bDraws: boolean): number
    if listed and aDraws and bDraws then
        return math.max(SPACING.listFloor, SPACING.listGap * h / 1080)
    end
    return math.max(SPACING.floor, SPACING.gap * h / 1080)
end

-- The spacing checks on one laid-out view (see lintView): siblings closer than the minimum gap
-- as drawn (`crowded`), edges that touch or graze a box they sit in (`near_edge`), and padding
-- that leaves one side of a box empty or uneven (`lopsided`).
function spacingChecks(view: any, add: (string, Instance, string?) -> ())
    local screen: Vector2, origin: Vector2 = view.screen, view.origin
    local area = { l = origin.X, t = origin.Y, r = origin.X + screen.X, b = origin.Y + screen.Y }
    local minGap = math.max(SPACING.floor, SPACING.gap * screen.Y / 1080)
    local touch = math.max(SPACING.touch, SPACING.touch * screen.Y / 1080)

    local function rectOf(g: Instance): any
        local p, s = (g :: any).AbsolutePosition, (g :: any).AbsoluteSize
        return { l = p.X, t = p.Y, r = p.X + s.X, b = p.Y + s.Y }
    end
    local function grown(r: any, by: number): any
        return { l = r.l - by, t = r.t - by, r = r.r + by, b = r.b + by }
    end
    local function union(a: any, b: any): any
        if not a or not b then
            return a or b
        end
        return { l = math.min(a.l, b.l), t = math.min(a.t, b.t), r = math.max(a.r, b.r), b = math.max(a.b, b.b) }
    end
    local function clipped(a: any, by: any): any
        if not a then
            return nil
        end
        local r = { l = math.max(a.l, by.l), t = math.max(a.t, by.t), r = math.min(a.r, by.r), b = math.min(a.b, by.b) }
        return if r.l < r.r and r.t < r.b then r else nil
    end
    local function meets(a: any, b: any): boolean
        return a.l < b.r and b.l < a.r and a.t < b.b and b.t < a.b
    end
    -- A helper's value from a real child, else from a ::pseudo rule, else nil.
    local function helper(g: Instance, className: string, prop: string): any
        local real = g:FindFirstChildWhichIsA(className)
        local ok, v = pcall(function()
            return if real then (real :: any)[prop] else (g :: any):GetStyled(prop, "::" .. className)
        end)
        return if ok then v else nil
    end
    -- The UIStrokes' px: (outside the box, inside the box, around the glyphs). Every real UIStroke
    -- child counts; without one, a ::UIStroke rule's.
    local function strokeOf(g: Instance): (number, number, number)
        local function read(s: Instance?, prop: string): any
            local ok, v = pcall(function()
                return if s then (s :: any)[prop] else (g :: any):GetStyled(prop, "::UIStroke")
            end)
            return if ok then v else nil
        end
        local found: { Instance? } = {}
        for _, c in ipairs(g:GetChildren()) do
            if c:IsA("UIStroke") then
                table.insert(found, c)
            end
        end
        local strokes = {}
        local text = isTextObject(g)
        for i = 1, math.max(#found, 1) do
            local s = found[i]
            local th = read(s, "Thickness")
            if type(th) ~= "number" or th <= 0 or (read(s, "Transparency") or 0) >= 1 or read(s, "Enabled") == false then
                continue
            end
            local mode = read(s, "ApplyStrokeMode")
            local border = mode == Enum.ApplyStrokeMode.Border
            if not (text and not border) and read(s, "StrokeSizingMode") == Enum.StrokeSizingMode.ScaledSize then
                th *= math.min((g :: any).AbsoluteSize.X, (g :: any).AbsoluteSize.Y)
            end
            local where = read(s, "BorderStrokePosition")
            table.insert(strokes, { th = th, mode = if border then "Border" else "Contextual", where = if typeof(where) == "EnumItem" then where.Name else "Outer", text = text })
        end
        return strokeSpan(strokes)
    end
    local function drawsBox(g: Instance): boolean
        local out, inn = strokeOf(g)
        return styled(g, "BackgroundTransparency") < 0.95 or out > 0 or inn > 0
    end
    local function isText(g: Instance): boolean
        return isTextObject(g) and (g :: any).Text ~= ""
    end
    -- Where a text object's ink is: TextBounds placed by its alignment inside the padding, less
    -- the empty band above the caps and below the baseline (18% each, measured on FredokaOne and
    -- BuilderSans), unless the text has descenders. optical: the caps box, for balance.
    local function glyphs(g: Instance, optical: boolean?): any
        local box = rectOf(g)
        local w, h = box.r - box.l, box.b - box.t
        local function pad(side: string, base: number): number
            local u = helper(g, "UIPadding", "Padding" .. side)
            return if typeof(u) == "UDim" then u.Scale * base + u.Offset else 0
        end
        box = { l = box.l + pad("Left", w), r = box.r - pad("Right", w), t = box.t + pad("Top", h), b = box.b - pad("Bottom", h) }
        local tb: Vector2 = (g :: any).TextBounds
        local xa, ya = styled(g, "TextXAlignment"), styled(g, "TextYAlignment")
        local x = if xa == Enum.TextXAlignment.Center then box.l + (box.r - box.l - tb.X) / 2 elseif xa == Enum.TextXAlignment.Right then box.r - tb.X else box.l
        local y = if ya == Enum.TextYAlignment.Center then box.t + (box.b - box.t - tb.Y) / 2 elseif ya == Enum.TextYAlignment.Bottom then box.b - tb.Y else box.t
        local descends = not optical and string.find((g :: any).ContentText, "[gjpqy,;Q_]") ~= nil
        local _, _, around = strokeOf(g)
        return grown({ l = x, t = y + 0.18 * tb.Y, r = x + tb.X, b = y + (if descends then 1 else 0.82) * tb.Y }, around)
    end
    -- What an element draws by itself: its box and outer stroke, its image (Fit: a centred
    -- square), its glyphs, turned by its Rotation.
    local function drawnSelf(g: Instance, optical: boolean?): any
        local box = rectOf(g)
        local out = strokeOf(g)
        local acc = if drawsBox(g) then grown(box, out) else nil
        if (g:IsA("ImageLabel") or g:IsA("ImageButton")) and styled(g, "Image") ~= "" and styled(g, "ImageTransparency") < 0.95 then
            local img = box
            if styled(g, "ScaleType") == Enum.ScaleType.Fit then
                local side, cx, cy = math.min(box.r - box.l, box.b - box.t), (box.l + box.r) / 2, (box.t + box.b) / 2
                img = { l = cx - side / 2, t = cy - side / 2, r = cx + side / 2, b = cy + side / 2 }
            end
            acc = union(acc, img)
        end
        if isText(g) then
            acc = union(acc, glyphs(g, optical))
        end
        local turn = styled(g, "Rotation")
        if acc and type(turn) == "number" and turn % 360 ~= 0 then
            local a, cx, cy = math.rad(turn), (box.l + box.r) / 2, (box.t + box.b) / 2
            local c, s = math.abs(math.cos(a)), math.abs(math.sin(a))
            local hw, hh = (acc.r - acc.l) / 2, (acc.b - acc.t) / 2
            local mx, my = (acc.l + acc.r) / 2 - cx, (acc.t + acc.b) / 2 - cy
            local nx, ny = cx + mx * math.cos(a) - my * math.sin(a), cy + mx * math.sin(a) + my * math.cos(a)
            local rw, rh = hw * c + hh * s, hw * s + hh * c
            acc = { l = nx - rw, t = ny - rh, r = nx + rw, b = ny + rh }
        end
        return acc
    end
    local function clips(g: Instance): boolean
        return g:IsA("ScrollingFrame") or styled(g, "ClipsDescendants") == true
    end
    -- An element and its shown descendants as drawn, clipped where a clipping element cuts them.
    local plain, optic: { [Instance]: any } = {}, {}
    local function drawnTree(g: Instance, optical: boolean?): any
        local slot = if optical then optic else plain
        if slot[g] ~= nil then
            return slot[g] or nil
        end
        local acc = drawnSelf(g, optical)
        local window = if clips(g) then rectOf(g) else nil
        for _, c in ipairs(g:GetChildren()) do
            if c:IsA("GuiObject") and styled(c, "Visible") then
                local r = drawnTree(c, optical)
                acc = union(acc, if window then clipped(r, window) else r)
            end
        end
        slot[g] = acc or false
        return acc
    end
    -- Cut off by a clipping ancestor or the screen: its balance can't be judged from what shows.
    local function cutOff(g: Instance): boolean
        local box = rectOf(g)
        if not rectContains(area, box) then
            return true
        end
        local a = g.Parent
        while a and a:IsA("GuiObject") and a ~= view.root do
            if clips(a) and not rectContains(rectOf(a), box) then
                return true
            end
            a = a.Parent
        end
        return false
    end

    local parents: { Instance } = { view.root }
    for _, d in ipairs(view.root:GetDescendants()) do
        if d:IsA("GuiObject") and isVisibleChain(d) then
            table.insert(parents, d)
        end
    end
    for _, p in ipairs(parents) do
        local listed = helper(p, "UIListLayout", "FillDirection") ~= nil or helper(p, "UIGridLayout", "FillDirection") ~= nil
        local kids = {}
        for _, c in ipairs(p:GetChildren()) do
            local r = if c:IsA("GuiObject") and styled(c, "Visible") then drawnTree(c) else nil
            -- A panel parked off-screen (a closed state) is not drawn.
            if r and meets(r, area) then
                table.insert(kids, { c = c, r = r })
            end
        end
        for i = 1, #kids do
            for j = i + 1, #kids do
                local need = siblingGap(screen.Y, listed, drawsBox(kids[i].c), drawsBox(kids[j].c))
                local g = crowdedGap(kids[i].r, kids[j].r, need)
                if g then
                    add("crowded", kids[i].c, string.format("%.0f px from %s as drawn (strokes, text and icons included); keep %.0f px, or overlap on purpose by %d%%", g, kids[j].c.Name, need, SPACING.breakOut * 100))
                end
            end
        end
        if p == view.root or not drawsBox(p) or (p :: any).AbsoluteSize.X <= 24 then
            continue
        end
        -- The element's own text against its children (a coin icon beside a price) and its rim.
        if isText(p) then
            local ink = glyphs(p)
            for _, k in ipairs(kids) do
                local g = crowdedGap(k.r, ink, minGap)
                if g then
                    add("crowded", k.c, string.format("%.0f px from %s's text as drawn; keep %.0f px", g, p.Name, minGap))
                end
            end
            local out, inn = strokeOf(p)
            local box = rectOf(p)
            local msg = nearEdge(box, grown(box, -inn), grown(box, out), ink, touch, minGap)
            if msg then
                add("near_edge", p, "its text " .. msg)
            end
        end
        if p:IsA("ScrollingFrame") or cutOff(p) then
            continue
        end
        local out, inn = strokeOf(p)
        local box = rectOf(p)
        local inner, outer = grown(box, -inn), grown(box, out)
        local content = if isText(p) then glyphs(p, true) else nil
        for _, k in ipairs(kids) do
            local o, r = drawnTree(k.c, true), k.r
            local breaks = outer.l - r.l >= SPACING.breakOut * (r.r - r.l) or r.r - outer.r >= SPACING.breakOut * (r.r - r.l)
                or outer.t - r.t >= SPACING.breakOut * (r.b - r.t) or r.b - outer.b >= SPACING.breakOut * (r.b - r.t)
            content = union(content, if breaks then clipped(o, box) else o)
        end
        if content then
            local parent = p.Parent
            local band = parent ~= nil and parent:IsA("GuiObject") and (p :: any).AbsoluteSize.X >= 0.9 * (parent :: any).AbsoluteSize.X
            local issues = paddingIssues(inner, content, minGap, band)
            if #issues > 0 then
                add("lopsided", p, table.concat(issues, "; ") .. ": centre the content or size the box to it")
            end
        end
    end
    -- Near-miss edges: each drawn element against every box it sits in, up to the root.
    for _, g in ipairs(parents) do
        local r = if g ~= view.root then drawnSelf(g) else nil
        local a = g.Parent
        while r and a and a:IsA("GuiObject") and a ~= view.root do
            if clips(a) then
                r = clipped(r, rectOf(a))
            end
            a = a.Parent
        end
        if not r or not meets(r, area) then
            continue
        end
        a = g.Parent
        while a and a:IsA("GuiObject") do
            if drawsBox(a) and (a :: any).AbsoluteSize.X > 24 then
                local out, inn = strokeOf(a)
                local box = rectOf(a)
                local scroll = if a:IsA("ScrollingFrame") then (a :: any).ScrollingDirection.Name else nil
                local msg = nearEdge(box, grown(box, -inn), grown(box, out), r, touch, minGap, scroll)
                if msg then
                    add("near_edge", g, `{a.Name}: {msg}`)
                    break
                end
            end
            if a == view.root then
                break
            end
            a = a.Parent
        end
    end
end
end -- spacingChecks

-- Check the GuiObjects under view.root as laid out on a view.screen-sized
-- screen whose top-left is view.origin. `add(code, inst, detail)` records.
local function lintView(view: any, add: (string, Instance, string?) -> (), stats: any)
    local screen: Vector2 = view.screen
    local origin: Vector2 = view.origin
    if view.real and view.gui:IsA("ScreenGui") and (view.gui :: any).ResetOnSpawn then
        add("reset_on_spawn", view.gui, "the UI is rebuilt on every respawn; set ResetOnSpawn = false unless that is intended")
    end
    for _, inst in ipairs(view.root:GetDescendants()) do
        if not inst:IsA("GuiObject") or not isVisibleChain(inst) then
            continue
        end
        stats.checked += 1
        local g = inst :: any
        local pos: Vector2, size: Vector2 = g.AbsolutePosition - origin, g.AbsoluteSize
        if view.names and inst.Name == inst.ClassName then
            table.insert(stats.defaultNames, pathOf(inst) :: string)
        end
        if isTextObject(inst) and g.Text ~= "" then
            if not g.TextFits then
                add("text_overflow", inst, `"{string.sub(g.Text, 1, 40)}" doesn't fit {math.floor(size.X)}x{math.floor(size.Y)} px`)
            end
            local scaled = styled(inst, "TextScaled")
            if scaled and not hasHelper(inst, "UITextSizeConstraint") then
                add("scaled_text_unbounded", inst, "TextScaled without a UITextSizeConstraint: huge on big screens")
            end
            local bg = backgroundBehind(inst)
            if bg and styled(inst, "TextStrokeTransparency") > 0.5 and not hasHelper(inst, "UIStroke") then
                local color = styled(inst, "TextColor3")
                local ratio = contrastRatio(color, bg)
                local need = if scaled or styled(inst, "TextSize") >= 18 then 3 else 4.5
                if ratio < need then
                    add("low_contrast", inst, string.format("%.1f:1 (%s on %s), needs %.1f:1", ratio, hex(color), hex(bg), need))
                end
            end
        end
        if inst:IsA("GuiButton") or inst:IsA("TextBox") then
            if math.min(size.X, size.Y) < 44 then
                add("small_target", inst, `{math.floor(size.X)}x{math.floor(size.Y)} px; touch targets need 44 px (a GuiButton::UISizeConstraint MinSize rule sets a floor)`)
            end
        end
        if (inst:IsA("ImageLabel") or inst:IsA("ImageButton")) and styled(inst, "Image") == "" then
            add("empty_image", inst, nil)
        end
        if not inst:FindFirstAncestorWhichIsA("ScrollingFrame") then
            if pos.X < -2 or pos.Y < -2 or pos.X + size.X > screen.X + 2 or pos.Y + size.Y > screen.Y + 2 then
                add("off_screen", inst, `at {math.floor(pos.X)},{math.floor(pos.Y)} size {math.floor(size.X)}x{math.floor(size.Y)} on a {math.floor(screen.X)}x{math.floor(screen.Y)} screen`)
            end
        end
        -- Scale-first: an axis sized in pixels keeps its size on every screen.
        local s: UDim2 = styled(inst, "Size")
        local auto = styled(inst, "AutomaticSize")
        local fixedX = s.X.Scale == 0 and math.abs(s.X.Offset) >= 20 and auto ~= Enum.AutomaticSize.X and auto ~= Enum.AutomaticSize.XY
        local fixedY = s.Y.Scale == 0 and math.abs(s.Y.Offset) >= 20 and auto ~= Enum.AutomaticSize.Y and auto ~= Enum.AutomaticSize.XY
        if fixedX or fixedY then
            local big = fixedX and fixedY and (s.X.Offset > 400 or s.Y.Offset > 300)
            add("offset_size", inst, if big
                then `{s.X.Offset}x{s.Y.Offset} px overflows phone screens; use Scale with a UIAspectRatioConstraint or UISizeConstraint`
                else `{if fixedX then s.X.Offset .. " px wide" else ""}{if fixedX and fixedY then ", " else ""}{if fixedY then s.Y.Offset .. " px tall" else ""} on every screen; prefer Scale (px only for limits like UISizeConstraint)`)
        end
    end
    -- Overlapping interactive siblings (outside layouts) steal each other's clicks.
    local parents: { [Instance]: boolean } = {}
    for _, inst in ipairs(view.root:GetDescendants()) do
        if (inst:IsA("GuiButton") or inst:IsA("TextBox")) and inst.Parent then
            parents[inst.Parent :: Instance] = true
        end
    end
    for parent in pairs(parents) do
        if hasHelper(parent, "UIListLayout") or hasHelper(parent, "UIGridLayout") then
            continue
        end
        local buttons = {}
        for _, c in ipairs(parent:GetChildren()) do
            if (c:IsA("GuiButton") or c:IsA("TextBox")) and isVisibleChain(c) then
                table.insert(buttons, c)
            end
        end
        for i = 1, #buttons do
            for j = i + 1, #buttons do
                local a, b = buttons[i] :: any, buttons[j] :: any
                local ax, ay, aw, ah = a.AbsolutePosition.X, a.AbsolutePosition.Y, a.AbsoluteSize.X, a.AbsoluteSize.Y
                local bx, by, bw, bh = b.AbsolutePosition.X, b.AbsolutePosition.Y, b.AbsoluteSize.X, b.AbsoluteSize.Y
                if ax < bx + bw - 1 and bx < ax + aw - 1 and ay < by + bh - 1 and by < ay + ah - 1 then
                    add("overlap", a, `overlaps {b.Name}`)
                end
            end
        end
    end
    spacingChecks(view, add)
end

-- Style rules that can't do their job on `sg`: blocked by values set on the
-- instances, matching nothing, missing tokens, or tied in Priority. Also notes
-- what numbers can't check (shadows, hover, transitions) in `eye`.
local function styleChecks(sg: Instance, add: (string, Instance, string?) -> (), eye: { [string]: boolean })
    local _, allDerives = styleGraph()
    for _, link in ipairs(sg:GetDescendants()) do
        local sheet = if link:IsA("StyleLink") then (link :: any).StyleSheet else nil
        local root = link.Parent
        if not sheet or not root then
            continue
        end
        -- This sheet's rules, then its derives' (their rules only fill gaps).
        local entries, sheets, seen = {}, { sheet }, { [sheet] = true }
        local k = 1
        while k <= #sheets do
            for _, d in ipairs(allDerives) do
                local target = (d :: any).StyleSheet
                if d.Parent == sheets[k] and target and not seen[target] then
                    seen[target] = true
                    table.insert(sheets, target)
                end
            end
            for _, e in ipairs(collectRules(sheets[k], nil, {})) do
                e.own = k == 1
                e.sheet = sheets[k]
                table.insert(entries, e)
            end
            k += 1
        end
        local tokens = sheetTokens(sheet)
        for _, e in ipairs(entries) do
            local r = e.rule :: any
            if not e.groups then
                continue
            end
            local last = e.groups[1][#e.groups[1]]
            if last.pseudo == "StyleQuery" then
                continue
            end
            if last.pseudo == "UIShadow" then
                eye.shadow = true
            end
            for _, parts in ipairs(e.groups) do
                for _, p in ipairs(parts) do
                    if #p.states > 0 then
                        eye.states = true
                    end
                end
            end
            local okT, trans = pcall(function()
                return r:GetPropertyTransitions()
            end)
            if okT and next(trans) then
                eye.transitions = true
            end
            local qsel = querySelectorOf(e.groups)
            local matched = if qsel then matchesUnder(qsel, { root }) else nil
            e.matched = matched
            if e.own and matched and #matched == 0 then
                add("rule_unmatched", link, `"{r.Selector}" in {e.sheet.Name} matches nothing in this GUI (tags and names right?)`)
            end
            local props = r:GetProperties()
            for prop, value in pairs(props) do
                local tok = if type(value) == "string" then string.match(value, TOKEN_REF) else nil
                local want = if tok then resolveToken(tokens, tok) else value
                if tok and want == nil then
                    add("missing_token", link, `"{r.Selector}" {prop} uses ${tok}, which {sheet.Name} and its derives don't define`)
                end
                -- A value on the instance other than the class default blocks the rule.
                if matched and not last.pseudo and want ~= nil then
                    local blocked, example, own = 0, nil, nil
                    for _, inst in ipairs(matched) do
                        local probe = probeOf(inst.ClassName)
                        local okOwn, v = pcall(function()
                            return (inst :: any)[prop]
                        end)
                        local okDef, default = pcall(function()
                            return (probe :: any)[prop]
                        end)
                        if probe and okOwn and okDef and v ~= default and v ~= want then
                            blocked += 1
                            example, own = example or inst, own or v
                        end
                    end
                    if example then
                        add("rule_blocked", example, `{prop} = {tostring(serializeValue(own))} on the instance overrides "{r.Selector}"{if blocked > 1 then ` (and {blocked - 1} more)` else ""}; reset it to the default unless it is a deliberate override`)
                    end
                end
            end
        end
        -- Equal priorities under one parent: the engine's pick can flip.
        for a = 1, #entries do
            for b = a + 1, #entries do
                local ea, eb = entries[a], entries[b]
                local ra, rb = ea.rule :: any, eb.rule :: any
                if ea.parent ~= eb.parent or ra.Priority ~= rb.Priority or not ea.matched or not eb.matched then
                    continue
                end
                local pa, pb = ra:GetProperties(), rb:GetProperties()
                local shared: string? = nil
                for prop, v in pairs(pa) do
                    if pb[prop] ~= nil and pb[prop] ~= v then
                        shared = prop
                        break
                    end
                end
                local both: Instance? = nil
                if shared then
                    local inA = {}
                    for _, inst in ipairs(ea.matched) do
                        inA[inst] = true
                    end
                    for _, inst in ipairs(eb.matched) do
                        if inA[inst] then
                            both = inst
                            break
                        end
                    end
                end
                if shared and both then
                    add("priority_tie", both, `"{ra.Selector}" and "{rb.Selector}" both set {shared} at Priority {ra.Priority}; which one wins can change, so give one a higher Priority`)
                end
            end
        end
    end
end

-- Landscape logical sizes a ScreenGui gets (safe area), measured in Studio's
-- Device Simulator where noted; iPads from Apple's point sizes.
local SCREEN_PRESETS = {
    { name = "phone_small", size = { 640, 360 } }, -- small Android, 360 dp tall
    { name = "phone", size = { 749, 368 } }, -- iPhone 13 Pro (measured)
    { name = "tablet", size = { 1024, 768 } }, -- iPad 5th-9th gen, older minis
    { name = "tablet_large", size = { 1366, 1024 } }, -- iPad Pro 12.9"/13", Air 13"
    { name = "desktop", size = { 1280, 720 } },
    { name = "desktop_hd", size = { 1920, 1080 } },
    { name = "vr", size = { 687, 678 } }, -- Meta Quest 3 (measured, Edit mode)
}

local function screenList(raw: any): ({ any }, { string })
    local out, errs, seen = {}, {}, {}
    local function add(p: any)
        if not seen[p.name] then
            seen[p.name] = true
            table.insert(out, p)
        end
    end
    for _, item in ipairs(listOf(raw)) do
        local s = string.lower(tostring(item))
        if s == "all" then
            for _, p in ipairs(SCREEN_PRESETS) do
                add(p)
            end
            continue
        end
        local found: any = nil
        for _, p in ipairs(SCREEN_PRESETS) do
            if p.name == s then
                found = p
            end
        end
        local w, h = string.match(s, "^(%d+)%s*x%s*(%d+)$")
        if not found and w and h then
            found = { name = `{w}x{h}`, size = { tonumber(w), tonumber(h) } }
        end
        if found then
            add(found)
        else
            table.insert(errs, `unknown screen "{tostring(item)}" (all, phone_small, phone, tablet, tablet_large, desktop, desktop_hd, vr, or WxH)`)
        end
    end
    return out, errs
end

-- Clones of `sg` in CoreGui, one per screen, with the `Screen` root (or a
-- wrapper around the GuiObjects) sized to it, once styles and layout settle.
local function virtualViews(sg: Instance, screens: { any }): { any }
    local views: { any } = {}
    for i, s in ipairs(screens) do
        local clone = sg:Clone()
        local root: Instance? = nil
        for _, c in ipairs(clone:GetChildren()) do
            if c:IsA("GuiObject") and (c:HasTag("Screen") or c.Name == "Screen") then
                root = c
                break
            end
        end
        local wrapped = root == nil
        if not root then
            local frame = Instance.new("Frame")
            frame.Name = "MCPVirtualScreen"
            frame.BackgroundTransparency = 1
            for _, c in ipairs(clone:GetChildren()) do
                if c:IsA("GuiObject") then
                    c.Parent = frame
                end
            end
            frame.Parent = clone
            root = frame
        end
        local r = root :: any
        r.AnchorPoint = Vector2.zero
        r.Size = UDim2.fromOffset(s.size[1], s.size[2])
        r.Position = UDim2.fromOffset(100000 + i * 4000, 0);
        (clone :: any).Enabled = true
        clone.Parent = game:GetService("CoreGui")
        table.insert(views, { screen = s, clone = clone, root = root, wrapped = wrapped })
    end
    -- Styles apply a few frames after the clones appear, and container queries after that.
    local last, stable, waited = -1, 0, 0
    while waited < 2 and stable < 2 do
        task.wait(0.1)
        waited += 0.1
        local sig = 0
        for _, v in ipairs(views) do
            for _, d in ipairs(v.root:GetDescendants()) do
                if d:IsA("GuiObject") then
                    sig += (d :: any).AbsoluteSize.X + (d :: any).AbsoluteSize.Y * 1e-3
                end
            end
        end
        stable = if sig == last then stable + 1 else 0
        last = sig
    end
    return views
end

-- Panel sizes, the smallest button, and the smallest text on one virtual screen.
local function screenSummary(v: any): any
    local panels = {}
    for _, c in ipairs(v.root:GetChildren()) do
        if c:IsA("GuiObject") and isVisibleChain(c) then
            local a = (c :: any).AbsoluteSize
            panels[c.Name] = { math.floor(a.X), math.floor(a.Y) }
        end
    end
    local button, text = nil, nil
    for _, d in ipairs(v.root:GetDescendants()) do
        if d:IsA("GuiObject") and isVisibleChain(d) then
            local g = d :: any
            if d:IsA("GuiButton") then
                local m = math.min(g.AbsoluteSize.X, g.AbsoluteSize.Y)
                if not button or m < button.px then
                    button = { px = math.floor(m), name = d.Name }
                end
            end
            if isTextObject(d) and g.Text ~= "" and g.TextBounds.Y > 0 then
                local h = g.TextBounds.Y
                if not text or h < text.px then
                    text = { px = math.floor(h), name = d.Name }
                end
            end
        end
    end
    return { size = v.screen.size, panels = panels, smallest_button = button, smallest_text = text }
end

handlers.ui_lint = function(payload)
    local roots: { Instance } = {}
    if payload.path then
        local inst = resolvePath(payload.path)
        if not inst then
            return { error = "path not found: " .. tostring(payload.path) }
        end
        roots = { inst }
    else
        roots = { game:GetService("StarterGui") }
    end
    local screens, screenErrors = screenList(payload.screens)
    if #screenErrors > 0 then
        return { error = table.concat(screenErrors, "; ") }
    end
    local issues, counts = {}, {}
    local byKey: { [string]: any } = {}
    -- One entry per issue and element; virtual screens add their names to it.
    local function record(code: string, path: string, detail: string?, screenName: string?)
        local key = code .. "|" .. path
        local item = byKey[key]
        if item then
            if screenName and item.screens and not table.find(item.screens, screenName) then
                table.insert(item.screens, screenName)
            end
            return
        end
        counts[code] = (counts[code] or 0) + 1
        item = { issue = code, path = path, detail = detail, screens = if screenName then { screenName } else nil }
        byKey[key] = item
        if #issues < 60 then
            table.insert(issues, item)
        end
    end
    local stats = { checked = 0, defaultNames = {} }
    local skipped = {}
    local eye: { [string]: boolean } = {}
    local sizes = {}
    local guis: { Instance } = {}
    for _, root in ipairs(roots) do
        if root:IsA("LayerCollector") then
            table.insert(guis, root)
        else
            for _, d in ipairs(root:GetDescendants()) do
                if d:IsA("LayerCollector") then
                    table.insert(guis, d)
                end
            end
            if root:IsA("StarterGui") then
                for _, c in ipairs(root:GetChildren()) do
                    if c:IsA("GuiObject") then
                        record("outside_screengui", pathOf(c) :: string, "GuiObjects directly in StarterGui don't render")
                    end
                end
            end
        end
    end
    local linted, world = 0, 0
    for _, sg in ipairs(guis) do
        -- Virtual screens lay out enabled clones, so a menu that starts hidden
        -- can be checked by pointing `path` at it.
        local direct = #screens > 0 and sg == roots[1]
        if not (sg :: any).Enabled and not direct then
            table.insert(skipped, pathOf(sg))
            continue
        end
        if not sg:IsA("ScreenGui") then
            if sg:IsA("BillboardGui") or sg:IsA("SurfaceGui") then
                world += 1
            end
            continue
        end
        linted += 1
        -- Without the safe area, buttons and text can sit under the notch or the Roblox top bar.
        local insets = (sg :: any).ScreenInsets
        if insets == Enum.ScreenInsets.None or insets == Enum.ScreenInsets.DeviceSafeInsets then
            for _, d in ipairs(sg:GetDescendants()) do
                if d:IsA("GuiButton") or d:IsA("TextBox") or (d:IsA("TextLabel") and (d :: any).Text ~= "") then
                    record("screen_insets", pathOf(sg) :: string, if insets == Enum.ScreenInsets.None
                        then "ScreenInsets = None: buttons and text can end up under the notch, the rounded corners, and the Roblox top bar; keep CoreUISafeInsets (the default) unless this is a full-screen background"
                        else "DeviceSafeInsets (IgnoreGuiInset = true): buttons and text can end up under the Roblox top bar buttons; keep them below GuiService.TopbarInset, or use CoreUISafeInsets")
                    break
                end
            end
        end
        styleChecks(sg, function(code, inst, detail)
            record(code, pathOf(inst) :: string, detail)
        end, eye)
        if #screens == 0 then
            lintView({ gui = sg, root = sg, screen = (sg :: any).AbsoluteSize, origin = Vector2.zero, real = true, names = true }, function(code, inst, detail)
                record(code, pathOf(inst) :: string, detail)
            end, stats)
            continue
        end
        local views = {}
        local ok, err = pcall(function()
            views = virtualViews(sg, screens)
            for i, v in ipairs(views) do
                local prefix, original = v.clone:GetFullName(), pathOf(sg) :: string
                local function mapped(inst: Instance): string
                    local p = original .. string.sub(inst:GetFullName(), #prefix + 1)
                    return if v.wrapped then (string.gsub(p, "%.MCPVirtualScreen", "", 1)) else p
                end
                local view = { gui = sg, root = v.root, screen = Vector2.new(v.screen.size[1], v.screen.size[2]), origin = (v.root :: any).AbsolutePosition, names = i == 1 }
                lintView(view, function(code, inst, detail)
                    record(code, mapped(inst), detail, v.screen.name)
                end, stats)
                local summary = screenSummary(v)
                summary.approximate = if v.wrapped then "no Screen root: GuiObjects were wrapped, so rules using ScreenGui > may not match" else nil
                sizes[`{sg.Name}@{v.screen.name}`] = summary
            end
        end)
        for _, v in ipairs(views) do
            pcall(function()
                v.clone:Destroy()
            end)
        end
        if not ok then
            return { error = `virtual screens failed: {err}` }
        end
    end
    local out: any = { ok = true, checked = stats.checked, issues = issues, counts = counts }
    if #stats.defaultNames > 0 then
        out.default_names = { count = #stats.defaultNames, examples = table.move(stats.defaultNames, 1, math.min(5, #stats.defaultNames), 1, {}) }
    end
    if #skipped > 0 then
        out.skipped_disabled = skipped
    end
    if world > 0 then
        out.world_guis = `skipped {world} BillboardGui/SurfaceGui: lint checks ScreenGuis; uikit check measures world GUIs`
    end
    if #screens > 0 then
        out.screens = sizes
    else
        local cam = workspace.CurrentCamera
        if cam then
            out.viewport = { math.floor(cam.ViewportSize.X), math.floor(cam.ViewportSize.Y) }
        end
        out.hint = "pass screens: [\"all\"] to check phone, tablet, desktop, and VR sizes"
    end
    local look = {}
    if eye.shadow then
        table.insert(look, "shadows: ::UIShadow can't be read back, so look at them")
    end
    if eye.states then
        table.insert(look, "hover and press colors: hover and click each button once")
    end
    if eye.transitions then
        table.insert(look, "transitions: watch one play")
    end
    for _, s in ipairs(screens) do
        if s.name == "vr" then
            table.insert(look, "VR: the Quest squeezes ScreenGuis in Play mode only; check it in a play test")
        end
    end
    if #look > 0 and linted > 0 then
        out.look_by_eye = look
    end
    return out
end

-- -- inspect ----------------------------------------------------------------

handlers.ui_inspect = function(payload)
    local root = resolvePath(payload.path)
    if not root then
        return { error = "path not found: " .. tostring(payload.path) }
    end
    local lines = {}
    local truncated = false
    -- Colors and texts as styled (what the player sees), tags as .Tag.
    local function describe(inst: Instance): string
        local g = inst :: any
        local parts = { `{inst.Name} [{inst.ClassName}]` }
        local tags = inst:GetTags()
        if #tags > 0 then
            table.insert(parts, "." .. table.concat(tags, "."))
        end
        if inst:IsA("GuiBase2d") then
            local s: Vector2, p: Vector2 = g.AbsoluteSize, g.AbsolutePosition
            table.insert(parts, `{math.floor(s.X)}x{math.floor(s.Y)} @{math.floor(p.X)},{math.floor(p.Y)}`)
        end
        if inst:IsA("GuiObject") then
            if not styled(inst, "Visible") then
                table.insert(parts, "hidden")
            end
            local t = styled(inst, "BackgroundTransparency")
            if t < 1 then
                table.insert(parts, "bg=" .. hex(styled(inst, "BackgroundColor3")) .. (if t > 0 then string.format("/%.2f", t) else ""))
            end
            if isTextObject(inst) and g.Text ~= "" then
                table.insert(parts, string.format("%q", string.sub(g.Text, 1, 40)) .. " " .. hex(styled(inst, "TextColor3")) .. (if styled(inst, "TextScaled") then " scaled" else ` {styled(inst, "TextSize")}px`))
            end
            local image = if inst:IsA("ImageLabel") or inst:IsA("ImageButton") then styled(inst, "Image") else ""
            if image ~= "" then
                table.insert(parts, "img=" .. image)
            end
        end
        local helpers = {}
        if inst:IsA("GuiObject") then
            for cls in pairs(HELPER_PROBE) do
                if not inst:FindFirstChildOfClass(cls) and hasHelper(inst, cls) then
                    table.insert(helpers, "::" .. cls)
                end
            end
            table.sort(helpers)
        end
        for _, c in ipairs(inst:GetChildren()) do
            if c:IsA("UIComponent") then
                local h = c.ClassName
                if c:IsA("UICorner") then
                    local r = (c :: any).CornerRadius
                    h = `corner {r.Scale > 0 and (tostring(r.Scale) .. "s") or tostring(r.Offset)}`
                elseif c:IsA("UIStroke") then
                    h = `stroke {hex((c :: any).Color)} {(c :: any).Thickness}`
                elseif c:IsA("UIListLayout") then
                    h = `list {(c :: any).FillDirection.Name} {(c :: any).Padding.Offset}`
                end
                table.insert(helpers, h)
            end
        end
        if #helpers > 0 then
            table.insert(parts, "{" .. table.concat(helpers, ", ") .. "}")
        end
        return table.concat(parts, " ")
    end
    -- The outline cuts texts at 40 characters, so a server that asks (scan)
    -- gets them whole (up to TEXT_SCAN_CAP) in scan_texts for its lure scan,
    -- and drops them after. Escaped, so a stray byte can't break the result.
    local texts = {}
    local thirdParty = false
    local function note(inst: Instance)
        thirdParty = thirdParty or isThirdParty(inst)
        if payload.scan ~= true or not isTextObject(inst) then
            return
        end
        local g = inst :: any
        if g.Text ~= "" then
            table.insert(texts, { path = pathOf(inst), field = "Text", text = (vetEscape((vetCut(g.Text, TEXT_SCAN_CAP)))) })
        end
        if inst:IsA("TextBox") and g.PlaceholderText ~= "" then
            table.insert(texts, { path = pathOf(inst), field = "PlaceholderText", text = (vetEscape((vetCut(g.PlaceholderText, TEXT_SCAN_CAP)))) })
        end
    end
    local function walk(inst: Instance, depth: number)
        if #lines >= 250 then
            truncated = true
            return
        end
        table.insert(lines, string.rep("  ", depth) .. describe(inst))
        note(inst)
        for _, c in ipairs(inst:GetChildren()) do
            if not c:IsA("UIComponent") then
                walk(c, depth + 1)
            end
        end
    end
    walk(root, 0)
    return { outline = table.concat(lines, "\n"), truncated = truncated or nil, scan_texts = if #texts > 0 then texts else nil, third_party = thirdParty or nil }
end

-- -- export -----------------------------------------------------------------
-- ui export reads a GUI whose look lives on its instances (classic builds,
-- hand-made GUIs) as a style sheet plus a structure tree. Rules come from what
-- every element of a class shares, then what a role shares (a tag from the
-- element's name: "Slot3" -> .Slot), then what one element alone sets (#Name,
-- or a variant tag when the name repeats). apply converts a ScreenGui in place
-- as one undo step, and puts back any value the sheet doesn't reproduce.
do

-- "buy_button 2" -> "BuyButton2": the ASCII words, each capitalised.
local function pascal(s: string): string
    local out = ""
    for word in string.gmatch(s, "%w+") do
        out ..= string.upper(string.sub(word, 1, 1)) .. string.sub(word, 2)
    end
    return out
end

-- A stable text for a JSON-like value (object keys sorted), to compare values.
local function valueKey(v: any): string
    if type(v) ~= "table" then
        return type(v) .. ":" .. tostring(v)
    end
    local keys = {}
    for k in pairs(v) do
        table.insert(keys, k)
    end
    table.sort(keys, function(a, b)
        return tostring(a) < tostring(b)
    end)
    local parts = {}
    for _, k in ipairs(keys) do
        table.insert(parts, tostring(k) .. "=" .. valueKey(v[k]))
    end
    return "{" .. table.concat(parts, ",") .. "}"
end

-- inferSheet's word tables and roleTag stay in its block: Luau allows 200 live locals per function.
local inferSheet: (nodes: { any }) -> any
do
-- Names that say nothing about an element's role.
local GENERIC_NAMES: { [string]: boolean } = {
    Frame = true, TextLabel = true, Label = true, TextButton = true, Button = true, TextBox = true, Input = true,
    ImageLabel = true, Image = true, ImageButton = true, ScrollingFrame = true, Scroll = true, CanvasGroup = true,
    Group = true, ViewportFrame = true, Viewport = true, VideoFrame = true, Video = true, ScreenGui = true,
    Gui = true, Folder = true,
}
-- A class as the last word of a role ("BuyLabel") or of a token ("LabelText").
local CLASS_WORDS: { [string]: string } = {
    TextLabel = "Label", TextButton = "Button", TextBox = "Input", ImageLabel = "Image", ScrollingFrame = "Scroll",
    CanvasGroup = "Group", ViewportFrame = "Viewport", VideoFrame = "Video", ScreenGui = "Gui",
}
-- A color prop as the last word of a token ("BuyBackground").
local PROP_WORDS: { [string]: string } = {
    BackgroundColor3 = "Background", TextColor3 = "Text", TextStrokeColor3 = "TextStroke", ImageColor3 = "Image",
    BorderColor3 = "Border", PlaceholderColor3 = "Placeholder", ScrollBarImageColor3 = "ScrollBar",
    GroupColor3 = "Group", Color = "Stroke",
}
-- Where an element sits and how big it is: its own, never a whole class's.
local GEOMETRY: { [string]: boolean } = {
    Size = true, Position = true, AnchorPoint = true, Rotation = true, AutomaticSize = true, SizeConstraint = true,
    ZIndex = true,
}
-- Components a class rule may give every element of the class (layouts and constraints stay per role).
local CLASS_COMPONENTS: { [string]: boolean } = {
    UICorner = true, UIStroke = true, UIGradient = true, UIPadding = true, UITextSizeConstraint = true,
}

-- The tag an element's name suggests, without a trailing number ("Slot3" ->
-- "Slot"); nil for generic, digit-first, and non-ASCII names.
local function roleTag(name: string): string?
    local tag = string.gsub(pascal(name), "%d+$", "")
    if tag == "" or string.find(tag, "^%d") or GENERIC_NAMES[tag] then
        return nil
    end
    return tag
end

-- Style rules for exported elements. `nodes` come parents first, each {class,
-- name, parent = index, style = a GuiObject, unique = its name is used once,
-- tags = tags it has, look = {Prop = json}, themed = {Prop = classic theme
-- token}, components = {{class, props, themed}}}. Each prop of each element
-- lands in one rule: its class's (what every element of the class shares,
-- geometry aside), its role's (.Role, what same-named elements share), or its
-- own (#Name, or .Role.RoleN). Colors used by two rules become tokens.
-- Returns {tokens, rules, tags = {[index] = {tag, ...}}}.
function inferSheet(nodes: { any }): any
    local tokens: { [string]: any } = {}
    local rules: { any } = {}
    local tags: { [number]: { string } } = {}
    local function sortedKeys(t: { [string]: any }): { string }
        local keys = {}
        for k in pairs(t) do
            table.insert(keys, k)
        end
        table.sort(keys)
        return keys
    end
    -- `base`, or base2, base3, ... when `taken` has it.
    local function fresh(base: string, taken: { [string]: any }): string
        local name, n = base, 1
        while taken[name] ~= nil do
            n += 1
            name = base .. n
        end
        return name
    end
    -- Classic theme tokens ("primary") become sheet tokens ("$Primary").
    local themeNames: { [string]: string } = {}
    local function withThemes(props: { [string]: any }, themed: { [string]: string }?): { [string]: any }
        local out = {}
        for _, prop in ipairs(sortedKeys(props)) do
            local token = if themed then themed[prop] else nil
            if token then
                if not themeNames[token] then
                    local base = pascal(token)
                    local name = fresh(if base == "" or string.find(base, "^%d") then "Theme" .. base else base, tokens)
                    themeNames[token] = name
                    tokens[name] = props[prop]
                end
                out[prop] = "$" .. themeNames[token]
            else
                out[prop] = props[prop]
            end
        end
        return out
    end

    -- What each styled element still needs a rule for.
    local rest: { [number]: { [string]: any } } = {}
    local comps: { [number]: { [string]: any } } = {}
    local byClass: { [string]: { number } } = {}
    for i, node in ipairs(nodes) do
        if node.style then
            rest[i] = withThemes(node.look or {}, node.themed)
            comps[i] = {}
            for _, c in ipairs(node.components or {}) do
                comps[i][c.class] = { props = withThemes(c.props or {}, c.themed), provided = false }
            end
            byClass[node.class] = byClass[node.class] or {}
            table.insert(byClass[node.class], i)
        end
    end
    -- The props every map has with the same value (none of `skip`), taken out of the maps.
    local function takeShared(maps: { { [string]: any } }, skip: { [string]: boolean }?): { [string]: any }
        local out = {}
        for _, prop in ipairs(sortedKeys(maps[1])) do
            local key = valueKey(maps[1][prop])
            local all = not (skip and skip[prop])
            for k = 2, #maps do
                local other = maps[k][prop]
                if not all or other == nil or valueKey(other) ~= key then
                    all = false
                    break
                end
            end
            if all then
                out[prop] = maps[1][prop]
            end
        end
        for _, m in ipairs(maps) do
            for prop in pairs(out) do
                m[prop] = nil
            end
        end
        return out
    end
    local function mapsOf(members: { number }, comp: string?): { { [string]: any } }
        local maps = {}
        for _, i in ipairs(members) do
            table.insert(maps, if comp then comps[i][comp].props else rest[i])
        end
        return maps
    end
    -- The component classes every member has.
    local function sharedComps(members: { number }): { string }
        local out = {}
        for _, comp in ipairs(sortedKeys(comps[members[1]])) do
            local all = true
            for k = 2, #members do
                all = all and comps[members[k]][comp] ~= nil
            end
            if all then
                table.insert(out, comp)
            end
        end
        return out
    end
    local function emit(selector: string, props: { [string]: any }, owner: string)
        table.insert(rules, { selector = selector, props = props, owner = owner })
    end

    -- 1. What every element of a class shares (two or more elements).
    for _, cls in ipairs(sortedKeys(byClass)) do
        local members = byClass[cls]
        if #members < 2 then
            continue
        end
        local owner = CLASS_WORDS[cls] or cls
        local props = takeShared(mapsOf(members), GEOMETRY)
        if next(props) then
            emit(cls, props, owner)
        end
        for _, comp in ipairs(sharedComps(members)) do
            if CLASS_COMPONENTS[comp] then
                emit(`{cls}::{comp}`, takeShared(mapsOf(members, comp)), owner)
                for _, i in ipairs(members) do
                    comps[i][comp].provided = true
                end
            end
        end
    end

    -- 2. Roles: a tag from the element's name, else its parent's role and its class.
    local roles: { [number]: string } = {}
    local byRole: { [string]: { number } } = {}
    for i, node in ipairs(nodes) do
        local role = roleTag(node.name) or (if node.parent then roles[node.parent] else "") .. (CLASS_WORDS[node.class] or node.class)
        roles[i] = role
        if node.style then
            byRole[role] = byRole[role] or {}
            table.insert(byRole[role], i)
        end
    end
    -- A tag other elements already carry would pull them into the role's rules: rename the role.
    local tagged: { [string]: { number } } = {}
    for i, node in ipairs(nodes) do
        for _, t in ipairs(node.tags or {}) do
            tagged[t] = tagged[t] or {}
            table.insert(tagged[t], i)
        end
    end
    local taken: { [string]: any } = {}
    for t in pairs(tagged) do
        taken[t] = true
    end
    local tagOf: { [string]: string } = {}
    for _, role in ipairs(sortedKeys(byRole)) do
        local own = true
        for _, j in ipairs(tagged[role] or {}) do
            own = own and table.find(byRole[role], j) ~= nil
        end
        local tag = role
        if not own or (taken[role] and not tagged[role]) then
            tag = fresh(role .. "Style", taken)
        end
        taken[tag] = true
        tagOf[role] = tag
    end

    -- 3. Per role: shared props to .Role, each element's rest to #Name or .Role.RoleN.
    local function addTag(i: number, tag: string)
        tags[i] = tags[i] or {}
        if not table.find(tags[i], tag) then
            table.insert(tags[i], tag)
        end
    end
    for _, role in ipairs(sortedKeys(byRole)) do
        local members = byRole[role]
        local tag = tagOf[role]
        local sel = "." .. tag
        local used = false
        local props = takeShared(mapsOf(members))
        if next(props) then
            emit(sel, props, tag)
            used = true
        end
        for _, comp in ipairs(sharedComps(members)) do
            local cprops = takeShared(mapsOf(members, comp))
            local missing = false
            for _, i in ipairs(members) do
                missing = missing or not comps[i][comp].provided
            end
            if next(cprops) or missing then
                emit(`{sel}::{comp}`, cprops, tag)
                used = true
                for _, i in ipairs(members) do
                    comps[i][comp].provided = true
                end
            end
        end
        local variant = 0
        for _, i in ipairs(members) do
            local node = nodes[i]
            local ownComps = {}
            for _, comp in ipairs(sortedKeys(comps[i])) do
                local c = comps[i][comp]
                if next(c.props) or not c.provided then
                    table.insert(ownComps, comp)
                end
            end
            if next(rest[i]) == nil and #ownComps == 0 then
                continue
            end
            local esel: string
            if node.unique and string.match(node.name, "^[%a_][%w_]*$") then
                esel = "#" .. node.name
            else
                repeat
                    variant += 1
                until taken[tag .. variant] == nil
                taken[tag .. variant] = true
                addTag(i, tag)
                addTag(i, tag .. variant)
                esel = `.{tag}.{tag}{variant}`
            end
            if next(rest[i]) then
                emit(esel, rest[i], tag)
            end
            for _, comp in ipairs(ownComps) do
                emit(`{esel}::{comp}`, comps[i][comp].props, tag)
            end
        end
        if used then
            for _, i in ipairs(members) do
                addTag(i, tag)
            end
        end
    end

    -- 4. Colors two or more rules use become tokens, named after the first rule.
    local count: { [string]: number } = {}
    local firstUse: { any } = {}
    for _, r in ipairs(rules) do
        for _, prop in ipairs(sortedKeys(r.props)) do
            local v = r.props[prop]
            if type(v) == "string" and string.match(v, "^#%x%x%x%x%x%x$") then
                if not count[v] then
                    count[v] = 0
                    table.insert(firstUse, { value = v, name = r.owner .. (PROP_WORDS[prop] or prop) })
                end
                count[v] += 1
            end
        end
    end
    local refs: { [string]: string } = {}
    for _, f in ipairs(firstUse) do
        if count[f.value] >= 2 then
            local name = fresh(f.name, tokens)
            tokens[name] = f.value
            refs[f.value] = "$" .. name
        end
    end
    local out = {}
    for _, r in ipairs(rules) do
        for prop, v in pairs(r.props) do
            if type(v) == "string" and refs[v] then
                r.props[prop] = refs[v]
            end
        end
        table.insert(out, { selector = r.selector, props = if next(r.props) then r.props else nil })
    end
    return { tokens = tokens, rules = out, tags = tags }
end
end -- inferSheet

-- Components a rule can supply as a ::pseudo-instance, with a prop that shows the pseudo exists.
local EXPORT_COMPONENTS: { [string]: string } = {
    UICorner = "TopLeftRadius", UIStroke = "Thickness", UIPadding = "PaddingTop", UIListLayout = "FillDirection",
    UIGridLayout = "CellSize", UIAspectRatioConstraint = "AspectRatio", UISizeConstraint = "MinSize",
    UITextSizeConstraint = "MaxTextSize", UIGradient = "Rotation", UIScale = "Scale", UIFlexItem = "FlexMode",
}

-- A property value as JSON without float noise (a Rect as [minX, minY, maxX, maxY]).
local function exportValue(v: any): any
    if typeof(v) == "Rect" then
        return { v.Min.X, v.Min.Y, v.Max.X, v.Max.Y }
    end
    return tidyValue(serializeValue(v))
end

local ownValues: (inst: Instance) -> { [string]: any }
do
local exportProps: { [string]: { string } } = {}
local exportDefaults: { [string]: { [string]: string } } = {}

-- A class's saved, writable, current props (Name, Capabilities, and references aside).
local function exportPropNames(className: string): { string }
    local cached = exportProps[className]
    if cached then
        return cached
    end
    local names = {}
    local ok, props = pcall(function()
        return (game :: any):GetService("ReflectionService"):GetPropertiesOfClass(className)
    end)
    if ok and type(props) == "table" then
        for _, p in ipairs(props) do
            local deprecated = p.Display and p.Display.DeprecationMessage
            if p.Serialized and (deprecated == nil or deprecated == "") and p.Type and p.Type.ScriptType ~= "Instance"
                and p.Permits and p.Permits.Write ~= nil and p.Name ~= "Name" and p.Name ~= "Capabilities" then
                table.insert(names, p.Name)
            end
        end
    else
        local probe = probeOf(className)
        for prop in pairs(LOOK_PROPS) do
            if prop ~= "Font" and probe and readProp(probe, prop) then
                table.insert(names, prop)
            end
        end
        for _, prop in ipairs({ "Text", "Image", "LayoutOrder", "Visible" }) do
            if probe and readProp(probe, prop) then
                table.insert(names, prop)
            end
        end
    end
    table.sort(names)
    exportProps[className] = names
    return names
end

-- The props that differ from a new instance's, as JSON.
function ownValues(inst: Instance): { [string]: any }
    local cls = inst.ClassName
    local defaults = exportDefaults[cls]
    if not defaults then
        local keys: { [string]: string } = {}
        local probe = probeOf(cls)
        if probe then
            for _, prop in ipairs(exportPropNames(cls)) do
                local ok, d = readProp(probe, prop)
                if ok then
                    keys[prop] = valueKey(exportValue(d))
                end
            end
        end
        exportDefaults[cls] = keys
        defaults = keys
    end
    local out = {}
    for _, prop in ipairs(exportPropNames(cls)) do
        local ok, v = readProp(inst, prop)
        if ok and v ~= nil then
            local json = exportValue(v)
            if valueKey(json) ~= defaults[prop] then
                out[prop] = json
            end
        end
    end
    return out
end
end -- ownValues

-- Classic builds remember tokens in theme_<Prop> attributes: {Prop = token}
-- for the props whose value still is the token's (added to `own`).
local function themedProps(inst: Instance, own: { [string]: any }, themeValues: { [string]: any }): { [string]: string }?
    local out: { [string]: string } = {}
    for attr, token in pairs(inst:GetAttributes()) do
        if type(token) == "string" and string.sub(attr, 1, #THEME_ATTR_PREFIX) == THEME_ATTR_PREFIX and themeValues[token] ~= nil then
            local prop = string.sub(attr, #THEME_ATTR_PREFIX + 1)
            local ok, v = readProp(inst, prop)
            local want = if ok then coerceForProperty(inst, prop, themeValues[token], nil) else nil
            if want ~= nil and valueKey(exportValue(v)) == valueKey(exportValue(want)) then
                out[prop] = token
                own[prop] = exportValue(v)
            end
        end
    end
    return if next(out) then out else nil
end

local exportCollect: (root: Instance) -> any
do
-- What stays on the instances: content, order, and behavior. A GuiObject's other saved props are its look.
local EXPORT_KEEP: { [string]: boolean } = {
    Text = true, RichText = true, MaxVisibleGraphemes = true, OpenTypeFeatures = true, PlaceholderText = true,
    ClearTextOnFocus = true, MultiLine = true, ShowNativeInput = true, TextEditable = true, Image = true,
    HoverImage = true, PressedImage = true, ImageRectOffset = true, ImageRectSize = true, LayoutOrder = true,
    Visible = true, Active = true, Interactable = true, Selectable = true, Selected = true, SelectionOrder = true,
    SelectionGroup = true, SelectionBehaviorUp = true, SelectionBehaviorDown = true, SelectionBehaviorLeft = true,
    SelectionBehaviorRight = true, Modal = true, AutoLocalize = true, Draggable = true, CanvasPosition = true,
    ScrollingEnabled = true, Video = true, Looped = true, Playing = true, Volume = true, TimePosition = true,
    RollOffMaxDistance = true, RollOffMinDistance = true, RollOffMode = true,
}
-- Where scripts that may look for a component live.
local EXPORT_SCRIPT_SCAN = { "StarterGui", "StarterPlayer", "ReplicatedStorage", "ReplicatedFirst" }

-- A component's own props as JSON; a UICorner with four equal radii as CornerRadius.
local function componentValues(c: Instance, themeValues: { [string]: any }): ({ [string]: any }, { [string]: string }?)
    local own = ownValues(c)
    local themed = themedProps(c, own, themeValues)
    if c:IsA("UICorner") then
        local g = c :: any
        local r = g.TopLeftRadius
        if r == g.TopRightRadius and r == g.BottomLeftRadius and r == g.BottomRightRadius then
            own.TopLeftRadius, own.TopRightRadius, own.BottomLeftRadius, own.BottomRightRadius = nil, nil, nil, nil
            local default = (probeOf("UICorner") :: any).CornerRadius
            own.CornerRadius = if (themed and themed.CornerRadius) or r ~= default then exportValue(r) else nil
        elseif themed then
            -- A token for all four radii no longer fits.
            local keep: { [string]: string } = {}
            for prop, token in pairs(themed) do
                if prop ~= "CornerRadius" then
                    keep[prop] = token
                end
            end
            themed = keep
            own.CornerRadius = nil
        end
    end
    return own, if themed and next(themed) then themed else nil
end

-- The GUI under `root`, parents first, as inferSheet nodes, plus what the tree
-- and apply need: the instances, the components rules will replace (comps),
-- the ones that stay instances (kept), and what isn't GUI (outside).
function exportCollect(root: Instance): any
    local themeValues = themeTokens()
    local mentioned: { [string]: string } = {}
    for _, name in ipairs(EXPORT_SCRIPT_SCAN) do
        local ok, svc = pcall(function()
            return game:GetService(name :: any)
        end)
        if not ok or not svc then
            continue
        end
        for _, d in ipairs(svc:GetDescendants()) do
            if d:IsA("LuaSourceContainer") then
                local source = readScriptSource(d)
                if source then
                    for cls in pairs(EXPORT_COMPONENTS) do
                        if not mentioned[cls] and string.find(source, cls, 1, true) then
                            mentioned[cls] = pathOf(d) :: string
                        end
                    end
                end
            end
        end
    end
    local nameCount: { [string]: number } = { [root.Name] = 1 }
    for _, d in ipairs(root:GetDescendants()) do
        nameCount[d.Name] = (nameCount[d.Name] or 0) + 1
    end
    local data: any = { nodes = {}, insts = {}, comps = {}, kids = {}, kept = {}, outside = {} }
    local function visit(inst: Instance, parent: number?)
        local i = #data.nodes + 1
        local isGui = inst:IsA("GuiObject")
        local own = ownValues(inst)
        local node: any = {
            class = inst.ClassName, name = inst.Name, parent = parent, style = isGui, unique = nameCount[inst.Name] == 1,
            tags = inst:GetTags(), look = {}, content = {}, themed = themedProps(inst, own, themeValues), components = {},
        }
        for prop, v in pairs(own) do
            if isGui and not EXPORT_KEEP[prop] then
                node.look[prop] = v
            else
                node.content[prop] = v
            end
        end
        data.nodes[i], data.insts[i], data.comps[i], data.kids[i] = node, inst, {}, {}
        if parent then
            table.insert(data.kids[parent], i)
        end
        local count: { [string]: number } = {}
        for _, c in ipairs(inst:GetChildren()) do
            count[c.ClassName] = (count[c.ClassName] or 0) + 1
        end
        for _, c in ipairs(inst:GetChildren()) do
            if c:IsA("UIComponent") then
                local cls = c.ClassName
                local plain = #c:GetTags() > 0 or #c:GetChildren() > 0
                for attr in pairs(c:GetAttributes()) do
                    plain = plain or string.sub(attr, 1, #THEME_ATTR_PREFIX) ~= THEME_ATTR_PREFIX
                end
                local why: string? = nil
                if not isGui then
                    why = "its parent isn't a GuiObject"
                elseif not EXPORT_COMPONENTS[cls] then
                    why = "style rules can't make this class"
                elseif count[cls] > 1 then
                    why = `{count[cls]} {cls}s on one element`
                elseif c.Name ~= cls then
                    why = `it's named "{c.Name}", so a script may look for it`
                elseif mentioned[cls] then
                    why = `{mentioned[cls]} mentions {cls}`
                elseif plain then
                    why = "it has tags, attributes, or children"
                end
                if why then
                    table.insert(data.kept, { path = pathOf(c), reason = why })
                    visit(c, i)
                else
                    local props, themed = componentValues(c, themeValues)
                    table.insert(node.components, { class = cls, props = props, themed = themed })
                    table.insert(data.comps[i], { inst = c, class = cls, props = props })
                end
            elseif c:IsA("GuiObject") or c:IsA("LayerCollector") or c:IsA("Folder") then
                visit(c, i)
            elseif not (c:IsA("StyleLink") and inst == root) then
                table.insert(data.outside, pathOf(c))
            end
        end
    end
    visit(root, nil)
    return data
end
end -- exportCollect

-- The structure tree in ui build spec form: content props, tags, attributes, children.
local function exportSpec(data: any, tags: { [number]: { string } }, i: number): any
    local node, inst = data.nodes[i], data.insts[i] :: Instance
    local spec: any = { class = node.class, name = node.name }
    for prop, v in pairs(node.content) do
        spec[prop] = v
    end
    if inst:IsA("ScreenGui") then
        -- ui build sets these two on every ScreenGui it makes.
        spec.ResetOnSpawn = (inst :: any).ResetOnSpawn
        spec.ZIndexBehavior = (inst :: any).ZIndexBehavior.Name
    end
    if inst:IsA("GuiObject") and i ~= 1 then
        -- Order counts only under a layout; structure builds number the rest.
        local parent = inst.Parent
        spec.LayoutOrder = if parent and parent:FindFirstChildWhichIsA("UIGridStyleLayout") then (inst :: any).LayoutOrder else nil
    end
    local allTags = table.clone(node.tags)
    for _, t in ipairs(tags[i] or {}) do
        if not table.find(allTags, t) then
            table.insert(allTags, t)
        end
    end
    spec.tags = if #allTags > 0 then allTags else nil
    local attrs = {}
    for name, v in pairs(inst:GetAttributes()) do
        if string.sub(name, 1, #THEME_ATTR_PREFIX) ~= THEME_ATTR_PREFIX then
            local t = typeof(v)
            attrs[name] = if t == "string" or t == "number" or t == "boolean" then v else { type = t, value = exportValue(v) }
        end
    end
    spec.attributes = if next(attrs) then attrs else nil
    local children = {}
    for _, k in ipairs(data.kids[i]) do
        table.insert(children, exportSpec(data, tags, k))
    end
    spec.children = if #children > 0 then children else nil
    return spec
end

-- Convert `root` in place: tags, the sheet and its link, look values reset so
-- the rules show, components replaced by ::pseudo-instances. What then differs
-- from before (a rule losing to an existing one, a pseudo the engine can't
-- make) is put back on the instance and reported.
local function exportApply(root: Instance, sheetName: string, data: any, inferred: any): any
    local before = {}
    for i, node in ipairs(data.nodes) do
        if node.style then
            local g = data.insts[i] :: any
            local props = {}
            for prop in pairs(node.look) do
                props[prop] = g[prop]
            end
            before[i] = { size = g.AbsoluteSize, pos = g.AbsolutePosition, props = props }
        end
    end
    for i, list in pairs(inferred.tags) do
        for _, t in ipairs(list) do
            data.insts[i]:AddTag(t)
        end
    end
    local styleResult = handlers.ui_style({
        sheet = sheetName, tokens = inferred.tokens, rules = inferred.rules, base = false, link = { pathOf(root) },
    })
    if styleResult.error or styleResult.errors then
        error(styleResult.error or table.concat(styleResult.errors, "; "), 0)
    end
    local reset = 0
    for i, node in ipairs(data.nodes) do
        if not node.style then
            continue
        end
        local inst = data.insts[i] :: Instance
        for prop in pairs(node.look) do
            if not pcall(function()
                (inst :: any):ResetPropertyToDefault(prop)
            end) then
                pcall(function()
                    (inst :: any)[prop] = (probeOf(inst.ClassName) :: any)[prop]
                end)
            end
            reset += 1
            if inst:GetAttribute(THEME_ATTR_PREFIX .. prop) ~= nil then
                inst:SetAttribute(THEME_ATTR_PREFIX .. prop, nil)
            end
        end
        for _, c in ipairs(data.comps[i]) do
            c.inst.Parent = nil
        end
    end
    -- What the player would now see that differs from before.
    local function differences(): { any }
        local out = {}
        for i = 1, #data.nodes do
            local b = before[i]
            if not b then
                continue
            end
            local inst = data.insts[i] :: Instance
            for prop, want in pairs(b.props) do
                local got = styled(inst, prop)
                if valueKey(exportValue(got)) ~= valueKey(exportValue(want)) then
                    table.insert(out, { i = i, prop = prop, want = want, got = got })
                end
            end
            for _, c in ipairs(data.comps[i]) do
                if c.inst.Parent ~= nil then
                    continue
                end
                local props = { EXPORT_COMPONENTS[c.class] }
                if c.class == "UICorner" then
                    props = { "TopLeftRadius", "TopRightRadius", "BottomLeftRadius", "BottomRightRadius" }
                else
                    for prop in pairs(c.props) do
                        table.insert(props, prop)
                    end
                end
                for _, prop in ipairs(props) do
                    local ok, got = pcall(function()
                        return (inst :: any):GetStyled(prop, "::" .. c.class)
                    end)
                    if not ok or valueKey(exportValue(got)) ~= valueKey(exportValue((c.inst :: any)[prop])) then
                        table.insert(out, { i = i, comp = c, prop = prop, got = if ok then got else "no ::" .. c.class })
                        break
                    end
                end
            end
        end
        return out
    end
    -- Styles apply a few frames after a change.
    local diffs = {}
    for _ = 1, 6 do
        task.wait(0.15)
        diffs = differences()
        if #diffs == 0 then
            break
        end
    end
    local restored: { any } = {}
    for _, d in ipairs(diffs) do
        local inst = data.insts[d.i] :: Instance
        if d.comp then
            d.comp.inst.Parent = inst
            table.insert(restored, { path = pathOf(inst), component = d.comp.class, styled = { [d.prop] = exportValue(d.got) } })
        else
            (inst :: any)[d.prop] = d.want
            table.insert(restored, { path = pathOf(inst), prop = d.prop, value = exportValue(d.want), styled = exportValue(d.got) })
        end
    end
    if #diffs > 0 then
        task.wait(0.15)
    end
    local moved = {}
    for i = 1, #data.nodes do
        local b = before[i]
        if not b then
            continue
        end
        local g = data.insts[i] :: any
        local size: Vector2, pos: Vector2 = g.AbsoluteSize, g.AbsolutePosition
        if (size - b.size).Magnitude > 1 or (pos - b.pos).Magnitude > 1 then
            table.insert(moved, {
                path = pathOf(g),
                before = { math.floor(b.pos.X), math.floor(b.pos.Y), math.floor(b.size.X), math.floor(b.size.Y) },
                after = { math.floor(pos.X), math.floor(pos.Y), math.floor(size.X), math.floor(size.Y) },
            })
        end
    end
    local removed = 0
    for i = 1, #data.nodes do
        for _, c in ipairs(data.comps[i]) do
            if c.inst.Parent == nil then -- left detached, not destroyed, so undo can put it back
                removed += 1
            end
        end
    end
    return { style = styleResult, reset = reset, components = removed, restored = restored, moved = moved }
end

handlers.ui_export = function(payload)
    local root = resolvePath(payload.path)
    if not root then
        return { error = "path not found: " .. tostring(payload.path) }
    end
    if not (root:IsA("LayerCollector") or root:IsA("GuiObject")) then
        return { error = `{root.ClassName} is no GUI; pass a ScreenGui (or a GuiObject in one)` }
    end
    local name = if type(payload.sheet) == "string" and payload.sheet ~= "" then payload.sheet else pascal(root.Name)
    if name == "" then
        name = "ExportedUI"
    end
    local data = exportCollect(root)
    local inferred = inferSheet(data.nodes)
    local elements, values, components, tagCount, tokenCount = 0, 0, 0, 0, 0
    for _, node in ipairs(data.nodes) do
        if node.style then
            elements += 1
            for _ in pairs(node.look) do
                values += 1
            end
            components += #node.components
        end
    end
    for _, list in pairs(inferred.tags) do
        tagCount += #list
    end
    for _ in pairs(inferred.tokens) do
        tokenCount += 1
    end
    local out: any = {
        stats = { elements = elements, values = values, components = components, rules = #inferred.rules, tokens = tokenCount, tags = tagCount },
        kept = if #data.kept > 0 then data.kept else nil,
        not_in_tree = if #data.outside > 0 then data.outside else nil,
    }
    if payload.apply ~= true then
        out.sheet = { sheet = name, base = false, tokens = inferred.tokens, rules = inferred.rules }
        out.tree = exportSpec(data, inferred.tags, 1)
        out.next = if root:IsA("ScreenGui")
            then "apply:true converts this GUI in place as one undo step (scripts and names stay). `sheet` is a ui style call and `tree` a ui build mode:\"structure\" spec, for rebuilding it elsewhere."
            else "`sheet` is a ui style call and `tree` a ui build mode:\"structure\" spec; apply:true converts a whole ScreenGui"
        return out
    end
    if not root:IsA("ScreenGui") then
        return { error = "apply converts a whole ScreenGui; pass its path (exporting one element is read-only)" }
    end
    local existing = findSheet(name)
    local link = root:FindFirstChildOfClass("StyleLink")
    local linked: Instance? = if link then (link :: any).StyleSheet else nil
    if linked and linked ~= existing then
        return { error = `{pathOf(root)} is already linked to {pathOf(linked)}; pass sheet:"{pathOf(linked)}" to add the rules there` }
    end
    if existing then
        for _, other in ipairs(styledRoots(existing)) do
            if other ~= root then
                return { error = `{pathOf(existing)} also styles {pathOf(other)}; pick a new sheet name so these rules don't change that GUI` }
            end
        end
    end
    local ok, res = pcall(withRecording, "MCP ui export", function()
        return exportApply(root, name, data, inferred)
    end)
    if not ok then
        return { error = `apply failed, nothing changed: {res}` }
    end
    local warnings = {}
    for _, r in ipairs(res.style.rules or {}) do
        for _, w in ipairs(r.warnings or {}) do
            table.insert(warnings, `{r.selector}: {w}`)
        end
    end
    out.applied = {
        sheet = res.style.sheet,
        linked = pathOf(root),
        tagged = tagCount,
        reset = res.reset,
        components = res.components,
        restored = if #res.restored > 0 then res.restored else nil,
        moved = if #res.moved > 0 then res.moved else nil,
        warnings = if #warnings > 0 then warnings else nil,
    }
    if #res.restored > 0 then
        out.applied.note = "restored: values the sheet didn't reproduce are back on the instances, so the GUI looks as before"
    end
    out.next = "check it with ui lint (screens [\"all\"]) and ui inspect. Scripts that read these props from the instances now get the defaults: read inst:GetStyled(prop). Class rules (e.g. TextLabel) also style elements scripts add later."
    return out
end

end -- export
end -- ui
