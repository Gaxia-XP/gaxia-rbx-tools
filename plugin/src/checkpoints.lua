-- ---------------------------------------------------------------------------
-- checkpoints: explore snapshot / diff and instance restore (studio-infra-01)
-- A shallow snapshot keeps path -> class. A deep one clones each of its
-- root's children into a bin held at Parent = nil (never saved, never in the
-- undo history, kept until the plugin reloads, so a playtest doesn't touch
-- it), keeps the root's own property values, and maps every copy to the live
-- instance it was made from. Diff and restore compare live against the bin at
-- call time, value by value with ==.
-- ---------------------------------------------------------------------------
do

local CP_MAX_ONE = 20000 -- instances in one deep snapshot, counted before cloning
local CP_MAX_ALL = 60000 -- in all deep snapshots together
local CP_MAX_SNAPS = 8 -- deep snapshots kept; the least recently used goes first
local CP_MAX_ENTRIES = 200 -- entries in a diff; its counts stay exact
local CP_SLICE = 0.008 -- seconds of work between yields, so Studio keeps drawing
local CP_SCRIPT_SECONDS = 90 -- for a restore's script writes (the server waits 120 s)
local CP_PERSISTS = "until plugin reload"
local CP_LIFETIME = "Kept in plugin memory: it survives playtests, but a plugin reload (sync-plugin.ps1 too), closing the place or restarting Studio drops it."
local CP_MESH_HINT = "a snapshot doesn't keep EditableMesh/EditableImage content: run mesh restore on mesh-tool parts"
local CP_GONE = table.freeze({}) -- a reference to a bin node with no live match: equal to nothing live
local CP_NIL = table.freeze({}) -- a root property whose value was nil

-- Properties a deep checkpoint never compares or writes, by the class that has
-- them: aliases and values derived from another property (writing both undoes
-- one with the other: BrickColor rounds Color, Position drops the rotation),
-- the script text (compared through readScriptSource), the camera, and the
-- security settings only the user changes. plugin/test checks it.
local CHECKPOINT_ALIASES: { [string]: { string } } = {
    Instance = { "Capabilities", "Sandboxed" },
    PVInstance = { "WorldPivot", "Origin Position", "Origin Orientation", "Pivot Offset Position", "Pivot Offset Orientation" },
    BasePart = { "BrickColor", "brickColor", "Color3uint8", "Position", "Orientation", "Rotation", "size" },
    Attachment = { "Position", "Orientation", "Axis", "SecondaryAxis", "WorldCFrame", "WorldPosition", "WorldOrientation", "WorldAxis", "WorldSecondaryAxis" },
    Tool = { "GripPos", "GripForward", "GripRight", "GripUp" },
    GuiObject = { "BackgroundColor", "BorderColor", "TextColor", "Font" },
    Lighting = { "TimeOfDay" },
    LuaSourceContainer = { "Source" },
    Workspace = { "CurrentCamera" },
    HttpService = { "HttpEnabled" },
    ServerScriptService = { "LoadStringEnabled" },
}

local cpProps: { [string]: any } = {}

-- What a checkpoint compares on `inst`'s class, cached per class. `list`: the
-- properties ReflectionService permits writing, not deprecated, not Parent or
-- an alias above, that a fresh instance of the class takes back (shape and
-- size before placement, as orderedKeys sorts them). One that can't be read
-- is left out when compared (readProp fails). `content`: the Content
-- properties, which may hold an EditableMesh or EditableImage.
local function checkpointProps(inst: Instance): any
    local cls = inst.ClassName
    local cached = cpProps[cls]
    if cached then
        return cached
    end
    local skip: { [string]: boolean } = { Parent = true }
    for base, names in CHECKPOINT_ALIASES do
        if inst:IsA(base) then
            for _, n in names do
                skip[n] = true
            end
        end
    end
    local okR, props = pcall(function()
        return (game :: any):GetService("ReflectionService"):GetPropertiesOfClass(cls)
    end)
    local okP, probe = pcall(function()
        return Instance.new(cls :: any)
    end)
    local keep: { [string]: boolean } = {}
    local content = {}
    for _, p in (if okR and type(props) == "table" then props else {}) do
        local permits = p.Permits or {}
        local deprecated = p.Display and p.Display.DeprecationMessage
        if p.Type and (p.Type.ScriptType == "Content" or p.Type.Name == "Content") then
            table.insert(content, p.Name)
        end
        if permits.Write == nil or skip[p.Name] or (deprecated ~= nil and deprecated ~= "") then
            continue
        end
        if okP and probe and not pcall(function()
            (probe :: any)[p.Name] = (probe :: any)[p.Name]
        end) then
            continue
        end
        keep[p.Name] = true
    end
    if okP and probe then
        probe:Destroy()
    end
    cached = { list = orderedKeys(keep), content = content }
    cpProps[cls] = cached
    return cached
end

-- Live instances a checkpoint leaves alone: non-Archivable ones (Clone skips
-- them too), the MCP debug folders, Terrain and the Workspace camera.
local function checkpointSkips(inst: Instance): boolean
    if not inst.Archivable or string.sub(inst.Name, 1, 6) == "__MCP_" or inst:IsA("Terrain") then
        return true
    end
    local parent = inst.Parent
    return inst:IsA("Camera") and parent ~= nil and parent:IsA("Workspace")
end

-- Yield every CP_SLICE seconds of work; `cx.t` is when the slice began.
local function checkpointSlice(cx: any)
    if os.clock() - cx.t > CP_SLICE then
        task.wait()
        cx.t = os.clock()
    end
end

-- A model's WorldPivot when it is its own value (a Model with no
-- PrimaryPart; WorldPivot is left out of the property list because a
-- PrimaryPart derives it), else nil.
local function checkpointPivot(inst: Instance): any
    if not inst:IsA("Model") or inst:IsA("WorldRoot") then
        return nil
    end
    local okP, primary = readProp(inst, "PrimaryPart")
    local okW, pivot = readProp(inst, "WorldPivot")
    return if okP and primary == nil and okW then pivot else nil
end

-- Clear object-backed Content (an EditableMesh or EditableImage) in bin copy
-- `copy`, so snapshots don't keep editables alive against Studio's memory
-- budget. s.cleared[copy] lists the properties: the node isn't restorable.
local function checkpointClearContent(s: any, copy: Instance)
    for _, prop in checkpointProps(copy).content do
        local ok, v = readProp(copy, prop)
        if ok and typeof(v) == "Content" and (v :: any).SourceType == Enum.ContentSourceType.Object then
            pcall(function()
                (copy :: any)[prop] = Content.none
            end)
            s.cleared[copy] = s.cleared[copy] or {}
            table.insert(s.cleared[copy], prop)
        end
    end
end

-- Copy `copy` of skipped instance `live` (an MCP folder inside the root) is
-- destroyed, but references inside the bin may point at it or at what it
-- holds: s.ext maps those copies to the live instances, which they stand for.
local function checkpointExt(s: any, live: Instance, copy: Instance, cx: any)
    s.ext[copy] = live
    local kids = {}
    for _, kid in live:GetChildren() do
        if kid.Archivable then
            table.insert(kids, kid)
        end
    end
    for i, k in copy:GetChildren() do
        if kids[i] then
            checkpointExt(s, kids[i], k, cx)
        end
    end
    checkpointSlice(cx)
end

-- Pair bin copy `copy` (a Clone of `live`) with `live`, node by node. Clone
-- keeps the Archivable children in order, so this is exact; a mismatch (a
-- change while copying) takes the first unused copy with the name and class.
-- Copies of skipped instances are destroyed, and a script's copy takes the
-- text its editor shows. Yields through `cx` (checkpointSlice). Returns how
-- many pairs it made.
local function checkpointMap(s: any, live: Instance, copy: Instance, cx: any): number
    s.toLive[copy] = live
    s.toClone[live] = copy
    if live:IsA("LuaSourceContainer") then
        local text = readScriptSource(live)
        if text then
            pcall(function()
                (copy :: any).Source = text
            end)
        end
    end
    checkpointClearContent(s, copy)
    local n = 1
    local copies = copy:GetChildren()
    local used: { [Instance]: boolean } = {}
    local j = 1
    for _, kid in live:GetChildren() do
        checkpointSlice(cx)
        if not kid.Archivable then
            continue
        end
        while copies[j] and used[copies[j]] do
            j += 1
        end
        local found: Instance? = copies[j]
        if not (found and found.Name == kid.Name and found.ClassName == kid.ClassName) then
            found = nil
            for _, other in copies do
                if not used[other] and other.Name == kid.Name and other.ClassName == kid.ClassName then
                    found = other
                    break
                end
            end
        end
        if found then
            used[found] = true
            if checkpointSkips(kid) then
                checkpointExt(s, kid, found, cx)
                found:Destroy()
            else
                n += checkpointMap(s, kid, found, cx)
            end
        end
    end
    for _, other in copies do
        if not used[other] then
            other:Destroy()
        end
    end
    return n
end

-- Where bin copy `copy` was in the place when the snapshot was taken.
local function checkpointPath(s: any, copy: Instance): string
    return `{s.path}.{copy:GetFullName()}`
end

-- A reply's not_restorable: the paths, 20 at most, then "... +N more".
local function checkpointLost(lost: { string }): { string }
    local out = table.move(lost, 1, math.min(#lost, 20), 1, {})
    if #lost > 20 then
        table.insert(out, `... +{#lost - 20} more`)
    end
    return out
end

local deepSnaps: { [string]: any } = {}
local shallowSnaps: { [string]: any } = {}
local cpUse = 0 -- bumped by every take, diff and restore: the least recently used goes first

local function checkpointDrop(name: string)
    local s = deepSnaps[name]
    deepSnaps[name] = nil
    if s then
        for _, copy in s.clones do
            copy:Destroy()
        end
    end
end

-- Room for a snapshot of `count` instances: fewer than CP_MAX_SNAPS
-- snapshots and at most CP_MAX_ALL instances in all, dropping the least
-- recently used. Returns the names it dropped.
local function checkpointEvict(count: number): { string }
    local evicted = {}
    while true do
        local n, total, oldest = 0, count, nil
        for name, s in deepSnaps do
            n += 1
            total += s.count
            if oldest == nil or s.used < deepSnaps[oldest].used then
                oldest = name
            end
        end
        if oldest == nil or (n < CP_MAX_SNAPS and total <= CP_MAX_ALL) then
            return evicted
        end
        checkpointDrop(oldest)
        table.insert(evicted, oldest)
    end
end

-- explore snapshot deep:true. Over CP_MAX_ONE instances (counted before
-- anything is cloned) it returns too_large with the largest children, so the
-- agent can narrow the root. `auto` (pre-playtest) never pushes out another
-- snapshot: without room it returns no_room instead.
local function checkpointTake(name: string, root: Instance, auto: boolean?): any
    if root == game then
        return { error = "a deep snapshot's root is a service or an instance, not game" }
    end
    if root:IsA("Terrain") then
        return { error = "a deep snapshot doesn't cover Terrain (its voxels aren't copied)", hint = "Put terrain back with the terrain tools; deep-snapshot the instances you build." }
    end
    local up: Instance? = root
    while up and up ~= game do
        if checkpointSkips(up) then
            return {
                error = `{pathOf(root)} is left out of deep snapshots: {pathOf(up)} is non-Archivable, an __MCP_ folder or the Workspace camera`,
                hint = "Deep-snapshot the instance that holds your work.",
            }
        end
        up = up.Parent
    end
    if studioMode() ~= "edit" then
        return { error = "deep snapshots are taken in Edit mode: stop the playtest first" }
    end
    local started = os.clock()
    local kids, sizes, total = {}, {}, 0
    for _, kid in root:GetChildren() do
        if not checkpointSkips(kid) then
            local n = 1 + #kid:GetDescendants()
            total += n
            table.insert(kids, kid)
            table.insert(sizes, { path = pathOf(kid), count = n })
        end
    end
    if total > CP_MAX_ONE then
        table.sort(sizes, function(a, b)
            return a.count > b.count
        end)
        return {
            error = "too_large",
            count = total,
            max = CP_MAX_ONE,
            ms = math.round((os.clock() - started) * 1000),
            largest = table.move(sizes, 1, math.min(#sizes, 8), 1, {}),
            hint = `{pathOf(root)} holds {total} instances and a deep snapshot takes at most {CP_MAX_ONE}: snapshot one of largest instead`,
        }
    end
    checkpointDrop(name)
    shallowSnaps[name] = nil
    if auto then
        local n, all = 0, total
        for _, other in deepSnaps do
            n += 1
            all += other.count
        end
        if n >= CP_MAX_SNAPS or all > CP_MAX_ALL then
            return {
                error = "no_room",
                count = total,
                hint = `{pathOf(root)} ({total} instances) doesn't fit next to the {n} kept deep snapshots (at most {CP_MAX_SNAPS}, and {CP_MAX_ALL} instances in all), and it never pushes one of them out`,
            }
        end
    end
    local evicted = checkpointEvict(total)
    cpUse += 1
    local s: any = {
        name = name, root = root, path = pathOf(root), at = os.clock(), used = cpUse, count = 0,
        clones = {}, toLive = {}, toClone = {}, cleared = {}, ext = {}, skip = {}, props = {},
        attrs = root:GetAttributes(), tags = CollectionService:GetTags(root),
    }
    local skipped = {}
    local cx = { t = os.clock() }
    for _, kid in kids do
        local ok, copy = pcall(function()
            return kid:Clone()
        end)
        if ok and copy then
            table.insert(s.clones, copy)
            s.count += checkpointMap(s, kid, copy, cx)
        else
            -- left out of diff and restore too, as non-Archivable instances are
            s.skip[kid] = true
            table.insert(skipped, `{pathOf(kid)}: can't be cloned, so diff and restore leave it alone; snapshot it as its own root`)
        end
        checkpointSlice(cx)
    end
    local lost = {}
    for _, prop in checkpointProps(root).list do
        local ok, v = readProp(root, prop)
        if ok and typeof(v) == "Content" and (v :: any).SourceType == Enum.ContentSourceType.Object then
            -- an EditableMesh/EditableImage: not kept, so the root isn't restorable
            if #lost == 0 then
                table.insert(lost, s.path)
            end
            s.rootLost = true
        elseif ok then
            s.props[prop] = if v == nil then CP_NIL elseif typeof(v) == "Instance" and s.toClone[v] then s.toClone[v] else v
        end
    end
    s.pivot = checkpointPivot(root)
    deepSnaps[name] = s
    for copy in s.cleared do
        table.insert(lost, checkpointPath(s, copy))
    end
    table.sort(lost)
    return {
        ok = true,
        snapshot = name,
        deep = true,
        root = s.path,
        count = s.count,
        ms = math.round((os.clock() - started) * 1000),
        persists = CP_PERSISTS,
        hint = CP_LIFETIME,
        evicted = if #evicted > 0 then evicted else nil,
        skipped = if #skipped > 0 then skipped else nil,
        not_restorable = if #lost > 0 then checkpointLost(lost) else nil,
        not_restorable_hint = if #lost > 0 then CP_MESH_HINT else nil,
    }
end

-- explore snapshot list:true
local function checkpointList(): any
    local out = {}
    for name, s in deepSnaps do
        table.insert(out, { name = name, deep = true, roots = { s.path }, count = s.count, age_s = math.floor(os.clock() - s.at) })
    end
    for name, s in shallowSnaps do
        table.insert(out, { name = name, deep = false, roots = { s.root }, count = s.count, age_s = math.floor(os.clock() - s.at) })
    end
    table.sort(out, function(a, b)
        return a.age_s < b.age_s
    end)
    return { ok = true, snapshots = out, persists = CP_PERSISTS }
end

-- Pair the unmatched copies among `copies` (a matched copy's children, or the
-- bin's top level) with the unclaimed live children of `parent`: by name,
-- class and order ("heuristic"), then by name and order with another class
-- ("class": restore replaces it). The live children are indexed once, so a
-- parent with thousands of them stays linear.
local function checkpointPairKids(cx: any, copies: { Instance }, parent: Instance)
    local free: { [string]: { Instance } } = {} -- name and class -> unclaimed live children, in order
    local named: { [string]: { Instance } } = {} -- name -> the same, any class
    local found = false
    for _, l in parent:GetChildren() do
        if cx.seen[l] and not cx.claimed[l] then
            local name = l.Name
            local key = `{name}\0{l.ClassName}`
            free[key] = free[key] or {}
            table.insert(free[key], l)
            named[name] = named[name] or {}
            table.insert(named[name], l)
            found = true
        end
        checkpointSlice(cx)
    end
    if not found then
        return
    end
    local rest = {}
    local atFree: { [string]: number } = {}
    for _, c in copies do
        if cx.match[c] == nil and not cx.hidden[c] then
            local key = `{c.Name}\0{c.ClassName}`
            local list, i = free[key], atFree[key] or 1
            if list and list[i] then
                atFree[key] = i + 1
                cx.match[c], cx.claimed[list[i]], cx.how[c] = list[i], c, "heuristic"
            else
                table.insert(rest, c)
            end
        end
        checkpointSlice(cx)
    end
    local atName: { [string]: number } = {}
    for _, c in rest do
        local name = c.Name
        local list, i = named[name], atName[name] or 1
        while list and list[i] and cx.claimed[list[i]] do
            i += 1
        end
        atName[name] = i + 1
        local l = if list then list[i] else nil
        if l then
            cx.match[c], cx.claimed[l], cx.how[c] = l, c, "class"
        end
        checkpointSlice(cx)
    end
end

-- Match the bin to the live tree under the snapshot's root: identity through
-- the map first (it survives renames, moves and playtests), then
-- checkpointPairKids under each matched parent. An instance moved out of the
-- root still matches where it is now (restore moves it back), and one that is
-- still in the place but non-Archivable or in an MCP folder now is `hidden`:
-- neither removed nor re-created. The context lists the live instances and
-- the copies (parents first), the matches both ways, and how each match that
-- isn't identity was made.
local function checkpointMatch(s: any): any
    local root: Instance = s.root
    if not root:IsDescendantOf(game) then
        -- deleted, or gone with an ancestor: an instance of its class at its path stands in
        local again = resolvePath(s.path)
        if not again or again == game or again.ClassName ~= root.ClassName then
            return { error = `the snapshot's root {s.path} no longer exists`, hint = "Re-create it (same path and class), then diff or restore again." }
        end
        root = again
    end
    local cx: any = { s = s, root = root, live = {}, seen = {}, bin = {}, match = {}, claimed = {}, how = {}, hidden = {}, t = os.clock() }
    local now = pathOf(root)
    if now ~= s.path then
        cx.note = `the snapshot's root moved from {s.path} to {now}: diff and restore work on it where it is now, and restore doesn't move it back`
    end
    local function walkLive(parent: Instance)
        for _, l in parent:GetChildren() do
            if not cx.seen[l] and not checkpointSkips(l) and not s.skip[l] then
                cx.seen[l] = true
                table.insert(cx.live, l)
                walkLive(l)
            end
        end
        checkpointSlice(cx)
    end
    local function walkBin(copy: Instance)
        table.insert(cx.bin, copy)
        for _, kid in copy:GetChildren() do
            walkBin(kid)
        end
        checkpointSlice(cx)
    end
    walkLive(root)
    for _, copy in s.clones do
        walkBin(copy)
    end
    for _, c in cx.bin do
        local l = s.toLive[c]
        if l and cx.seen[l] then
            if not cx.claimed[l] then
                cx.match[c], cx.claimed[l] = l, c
            end
        elseif l and l:IsDescendantOf(game) then
            if l:IsDescendantOf(root) or checkpointSkips(l) then
                cx.hidden[c] = l
            else
                cx.match[c], cx.claimed[l], cx.seen[l] = l, c, true
                table.insert(cx.live, l)
                walkLive(l)
            end
        end
        checkpointSlice(cx)
    end
    checkpointPairKids(cx, s.clones, root)
    for _, c in cx.bin do
        local l = cx.match[c]
        if l then
            checkpointPairKids(cx, c:GetChildren(), l)
        end
        checkpointSlice(cx)
    end
    return cx
end

-- The live instance bin value `v` stands for now: a copy's match, or a
-- snapshotted live instance's (CP_GONE when it has none), the live instance
-- for a destroyed copy of a skipped one (s.ext). Other values, references
-- outside the root among them, stand for themselves.
local function checkpointTarget(cx: any, v: any): any
    if typeof(v) ~= "Instance" then
        return v
    end
    local s = cx.s
    if s.ext[v] then
        return s.ext[v]
    end
    local copy = if s.toLive[v] ~= nil then v else s.toClone[v]
    if copy == nil then
        return v
    end
    return cx.match[copy] or CP_GONE
end

-- A value in a diff entry, as serializeValue writes it: a bin copy or a
-- snapshotted instance (`fromBin`) as its snapshot path, nil as "(none)",
-- long strings cut.
local function checkpointShow(cx: any, v: any, fromBin: boolean): any
    if v == nil then
        return "(none)"
    end
    if typeof(v) == "Instance" then
        local s = cx.s
        local copy = if s.toLive[v] ~= nil then v elseif fromBin then s.toClone[v] else nil
        return if copy then checkpointPath(s, copy) else pathOf(s.ext[v] or v)
    end
    if type(v) == "string" and #v > 120 then
        return `{string.sub(v, 1, 120)}... ({#v} chars)`
    end
    return serializeValue(v)
end

local function checkpointSameTags(a: { string }, b: { string }): boolean
    if #a ~= #b then
        return false
    end
    for _, t in a do
        if not table.find(b, t) then
            return false
        end
    end
    return true
end

-- How live `l` differs from bin copy `c` (with `c` nil: the root from its
-- stored values). A list of {prop, want, have}, {attr, want, have},
-- {tags = true, want, have}, {pivot = true, want, have} (the WorldPivot of a
-- model without a PrimaryPart) and {source = true, want, have}, or nil.
local function checkpointDelta(cx: any, c: Instance?, l: Instance): { any }?
    local s = cx.s
    local d: { any } = {}
    local cleared = if c then s.cleared[c] else nil
    for _, prop in checkpointProps(l).list do
        local okL, have = readProp(l, prop)
        local okC: boolean, want: any = false, nil
        if c then
            okC, want = readProp(c, prop)
        else
            want = s.props[prop]
            okC = want ~= nil
            if want == CP_NIL then
                want = nil
            end
        end
        if okC and okL and checkpointTarget(cx, want) ~= have and not (cleared and table.find(cleared, prop)) then
            table.insert(d, { prop = prop, want = want, have = have })
        end
    end
    local wantA: { [string]: any } = if c then c:GetAttributes() else s.attrs
    local haveA = l:GetAttributes()
    for k, v in wantA do
        if haveA[k] ~= v then
            table.insert(d, { attr = k, want = v, have = haveA[k] })
        end
    end
    for k, v in haveA do
        if wantA[k] == nil then
            table.insert(d, { attr = k, have = v })
        end
    end
    local wantT: { string } = if c then CollectionService:GetTags(c) else s.tags
    local haveT = CollectionService:GetTags(l)
    if not checkpointSameTags(wantT, haveT) then
        table.insert(d, { tags = true, want = wantT, have = haveT })
    end
    local wantP = if c then checkpointPivot(c) else s.pivot
    if wantP ~= nil and l:IsA("Model") then
        local okP, haveP = readProp(l, "WorldPivot")
        if okP and haveP ~= wantP then
            table.insert(d, { pivot = true, want = wantP, have = haveP })
        end
    end
    if c and l:IsA("LuaSourceContainer") then
        local okS, text = readProp(c, "Source")
        local now = readScriptSource(l)
        if okS and type(text) == "string" and now ~= nil and lfText(text) ~= now then
            table.insert(d, { source = true, want = lfText(text), have = now })
        end
    end
    return if #d > 0 then d else nil
end

-- A delta as a diff entry's props: {Prop = [before, after]}, attributes as
-- "@Name", tags as Tags, a script's text as Source {hash, lines}.
local function checkpointShowDelta(cx: any, d: { any }): { [string]: any }
    local out = {}
    for _, e in d do
        if e.prop then
            out[e.prop] = { checkpointShow(cx, e.want, true), checkpointShow(cx, e.have, false) }
        elseif e.attr then
            out["@" .. e.attr] = { checkpointShow(cx, e.want, true), checkpointShow(cx, e.have, false) }
        elseif e.tags then
            out.Tags = { e.want, e.have }
        elseif e.pivot then
            out.WorldPivot = { checkpointShow(cx, e.want, true), checkpointShow(cx, e.have, false) }
        elseif e.source then
            out.Source = { { hash = fnv1a(e.want), lines = lineCount(e.want) }, { hash = fnv1a(e.have), lines = lineCount(e.have) } }
        elseif e.class then
            out.ClassName = { e.want, e.have }
        end
    end
    return out
end

-- `paths` as GetFullName writes them (a leading game dropped), and for each
-- whether it names `root` or one of its ancestors: all of the snapshot.
local function checkpointWants(root: Instance, paths: { any }): ({ string }, { boolean })
    local want: { string } = {}
    local covers: { boolean } = {}
    for i, p in paths do
        local parts = splitPath(tostring(p))
        if parts[1] == "game" or parts[1] == "Game" then
            table.remove(parts, 1)
        end
        local w = table.concat(parts, ".")
        want[i] = w
        covers[i] = w == ""
        local a: Instance? = root
        while a and a ~= game and not covers[i] do
            covers[i] = pathOf(a) == w
            a = a.Parent
        end
    end
    return want, covers
end

-- With `paths`, what restore may touch: the instances a path names (by
-- snapshot path or live path, so a renamed or moved one is found by either)
-- and everything under them in the snapshot or in the place now, followed
-- through the matches rather than by name, so a sibling whose name only
-- starts the same ("Rock.001") stays out. A path naming the root or above it
-- is all of the snapshot (`whole`). `unknown` lists the paths nothing was
-- found at.
local function checkpointScope(cx: any, paths: { any }): any
    local s = cx.s
    local want, covers = checkpointWants(cx.root, paths)
    local whole = table.find(covers, true) ~= nil
    local hit: { boolean } = table.clone(covers)
    local inC: { [Instance]: boolean } = {}
    local inL: { [Instance]: boolean } = {}
    if not whole then
        local index: { [string]: { number } } = {}
        for i, w in want do
            index[w] = index[w] or {}
            table.insert(index[w], i)
        end
        local queue: { any } = {}
        -- a copy and its match (or a lone copy or live instance) are in scope together
        local function mark(c: Instance?, l: Instance?)
            if c then
                l = cx.match[c]
            elseif l then
                local k = cx.claimed[l]
                c = if k and cx.match[k] == l then k else nil
            end
            if (c and inC[c]) or (l and inL[l]) then
                return
            end
            if c then
                inC[c] = true
            end
            if l then
                inL[l] = true
            end
            table.insert(queue, { c = c, l = l })
        end
        local function seed(path: string?, c: Instance?, l: Instance?)
            local at = if path then index[path] else nil
            if at then
                for _, i in at do
                    hit[i] = true
                end
                mark(c, l)
            end
        end
        for _, c in cx.bin do
            seed(checkpointPath(s, c), c, nil)
            checkpointSlice(cx)
        end
        for _, l in cx.live do
            seed(pathOf(l), nil, l)
            checkpointSlice(cx)
        end
        local i = 1
        while queue[i] do
            local u = queue[i]
            i += 1
            if u.c then
                for _, k in u.c:GetChildren() do
                    mark(k, nil)
                end
            end
            if u.l then
                for _, k in u.l:GetChildren() do
                    if cx.seen[k] then
                        mark(nil, k)
                    end
                end
            end
            checkpointSlice(cx)
        end
    end
    return {
        whole = whole,
        test = function(c: Instance?, l: Instance?): boolean
            return whole or (c ~= nil and inC[c] == true) or (l ~= nil and inL[l] == true)
        end,
        unknown = function(): { string }
            local out = {}
            for i, w in want do
                if not hit[i] then
                    table.insert(out, `{w}: nothing at this path in the snapshot or under its root`)
                end
            end
            return out
        end,
    }
end

-- What changed, for the instances `scope` keeps (all without it): exact
-- counts of instances, entries in the diff's format (CP_MAX_ENTRIES in all),
-- and restore's work: `pairs` (matched), `recreate` (topmost bin copies with
-- no live match), `destroy` (topmost live-only instances, except ones that
-- hold a snapshotted instance restore can't put back), and `notes` on what
-- it leaves alone.
local function checkpointPlan(cx: any, scope: any): any
    local s, root = cx.s, cx.root
    local plan: any = {
        counts = { added = 0, removed = 0, moved = 0, changed = 0 },
        added = {}, removed = {}, moved = {}, changed = {},
        pairs = {}, touched = {}, recreate = {}, destroy = {}, notes = {}, lost = {},
        kept = 0, patched = 0, replaced = 0, recreated = 0, destroyed = 0, entries = 0, truncated = false,
    }
    local function room(): boolean
        if plan.entries < CP_MAX_ENTRIES then
            plan.entries += 1
            return true
        end
        plan.truncated = true
        return false
    end
    if not scope or scope.whole then
        if s.rootLost then
            table.insert(plan.lost, s.path)
        end
        local d = checkpointDelta(cx, nil, root)
        plan.rootDelta = d
        if d then
            plan.counts.changed += 1
            plan.patched += 1
            if room() then
                table.insert(plan.changed, { path = pathOf(root), props = checkpointShowDelta(cx, d) })
            end
        end
    end
    local tops: { [Instance]: any } = {}
    local stay: { [Instance]: boolean } = {} -- snapshotted live instances restore leaves where they are
    for _, c in cx.bin do
        checkpointSlice(cx)
        local l = cx.match[c]
        if scope and not scope.test(c, l) then
            continue
        end
        local parent = c.Parent
        local hidden = cx.hidden[c]
        if hidden then
            stay[hidden] = true
            if not (parent and cx.hidden[parent]) then
                table.insert(plan.notes, `{checkpointPath(s, c)}: left alone, it is non-Archivable or in an MCP folder now ({pathOf(hidden)})`)
            end
            continue
        end
        if s.cleared[c] then
            table.insert(plan.lost, checkpointPath(s, c))
        end
        if l == nil then
            plan.counts.removed += 1
            local top = if parent then tops[parent] else nil
            if top then
                top.descendants = (top.descendants or 0) + 1
                tops[c] = top
                plan.recreated += 1
            elseif parent and cx.match[parent] == nil then
                table.insert(plan.notes, `{checkpointPath(s, c)}: its parent isn't restored with it; add the parent to paths`)
            else
                local e = { path = checkpointPath(s, c), class = c.ClassName }
                tops[c] = e
                plan.recreated += 1
                table.insert(plan.recreate, c)
                if room() then
                    table.insert(plan.removed, e)
                end
            end
            continue
        end
        local how = cx.how[c]
        local expected = if parent then cx.match[parent] else root
        local moved = how == nil and l.Parent ~= expected
        -- its snapshot parent is neither matched nor re-created: it can't go back
        local orphan = parent ~= nil and expected == nil and tops[parent] == nil
        if orphan then
            stay[l] = true
            table.insert(plan.notes, `{checkpointPath(s, c)}: its parent isn't restored with it, so it stays at {pathOf(l)}; add the parent to paths`)
        end
        local d = if how == "class" then { { class = true, want = c.ClassName, have = l.ClassName } } else checkpointDelta(cx, c, l)
        if moved then
            plan.counts.moved += 1
            if room() then
                table.insert(plan.moved, { path = pathOf(l), from = checkpointPath(s, c), to = pathOf(l) })
            end
        end
        if d then
            plan.counts.changed += 1
            if room() then
                table.insert(plan.changed, { path = pathOf(l), props = checkpointShowDelta(cx, d), matched = if how then "heuristic" else nil })
            end
        end
        if how == "class" then
            plan.replaced += 1
        elseif (moved and not orphan) or d then
            plan.patched += 1
            plan.touched[c] = true
        elseif not orphan then
            plan.kept += 1
        end
        table.insert(plan.pairs, c)
    end
    local topOf: { [Instance]: Instance } = {} -- a live-only instance -> the topmost live-only one it is in
    local entryOf: { [Instance]: any } = {}
    for _, l in cx.live do
        checkpointSlice(cx)
        if cx.claimed[l] ~= nil or (scope and not scope.test(nil, l)) then
            continue
        end
        plan.counts.added += 1
        plan.destroyed += 1
        local top = if l.Parent then topOf[l.Parent] else nil
        if top then
            local e = entryOf[top]
            e.descendants = (e.descendants or 0) + 1
            topOf[l] = top
        else
            local e = { path = pathOf(l), class = l.ClassName }
            topOf[l], entryOf[l] = l, e
            table.insert(plan.destroy, l)
            if room() then
                table.insert(plan.added, e)
            end
        end
    end
    -- a live-only instance that holds one restore leaves where it is stays too
    local keep: { [Instance]: Instance } = {}
    for l in stay do
        local a = l.Parent
        while a and a ~= root do
            local top = topOf[a]
            if top and not keep[top] then
                keep[top] = l
            end
            a = a.Parent
        end
    end
    if next(keep) then
        local left = {}
        for _, top in plan.destroy do
            if keep[top] then
                plan.destroyed -= 1 + (entryOf[top].descendants or 0)
                table.insert(plan.notes, `{pathOf(top)}: not removed, it holds {pathOf(keep[top])}, which the snapshot has`)
            else
                table.insert(left, top)
            end
        end
        plan.destroy = left
    end
    table.sort(plan.lost)
    return plan
end

-- The diff's fields of `plan`, added to `out`.
local function checkpointReport(plan: any, out: any): any
    out.added, out.removed, out.moved, out.changed = plan.added, plan.removed, plan.moved, plan.changed
    out.counts = plan.counts
    out.truncated = if plan.truncated then true else nil
    if #plan.lost > 0 then
        out.not_restorable = checkpointLost(plan.lost)
        out.not_restorable_hint = CP_MESH_HINT
    end
    return out
end

local function checkpointDiff(s: any): any
    local started = os.clock()
    local cx = checkpointMatch(s)
    if cx.error then
        return cx
    end
    local plan = checkpointPlan(cx, nil)
    return checkpointReport(plan, { ok = true, snapshot = s.name, deep = true, root = pathOf(cx.root), note = cx.note, ms = math.round((os.clock() - started) * 1000) })
end

-- Restore `plan`, inside the caller's recording, never through
-- ChangeHistoryService:Undo. Structure first: replace class changes,
-- re-create bin copies by cloning them again (the bin stays whole for later
-- restores), move matched instances back, destroy live-only ones. Then each
-- pair's properties, attributes, tags and script text against the final
-- tree, so references into the bin land on their live or re-created
-- counterparts; a property that won't take escalates the node to a replace,
-- and references to a replaced node are repointed to its replacement. Part
-- CFrames go last, with the WeldConstraints on those parts off while they are
-- written (a CFrame write moves a whole welded assembly), then the pivots of
-- models without a PrimaryPart.
local function checkpointApply(cx: any, plan: any): any
    local s, root = cx.s, cx.root
    local errors: { string } = {}
    local scripts: { any } = {}
    local made: { [Instance]: Instance } = {} -- bin copy -> its new live instance
    local swapped: { [Instance]: Instance } = {} -- replaced live instance -> its replacement
    local todo: { [Instance]: boolean } = {}
    local fresh: { [Instance]: boolean } = {}
    local escalated: { [Instance]: boolean } = {}
    local doomed: { Instance } = {}
    local moves: { any } = {} -- {inst, value}: part CFrames, written after everything else
    local pivots: { any } = {} -- {inst, value}: model WorldPivots, written after the CFrames
    local replaced, destroyed = 0, 0
    local callEnd = os.clock() + CP_SCRIPT_SECONDS
    local pending: string? = nil

    -- A new live copy of bin node `c` under `parent`. Copies of bin nodes that
    -- still have a live match are left out: those instances move in instead.
    local function rebuild(c: Instance, parent: Instance): Instance?
        local new = c:Clone()
        local function walk(b: Instance, copy: Instance)
            made[b], fresh[b], todo[b] = copy, true, true
            cx.match[b], cx.claimed[copy] = copy, b
            local copies = copy:GetChildren()
            for i, kid in b:GetChildren() do
                local k = copies[i]
                if k and cx.match[kid] then
                    k:Destroy()
                elseif k then
                    walk(kid, k)
                end
            end
            checkpointSlice(cx)
        end
        walk(c, new)
        local ok, err = pcall(function()
            new.Parent = parent
        end)
        if not ok then
            new:Destroy()
            table.insert(errors, `{checkpointPath(s, c)}: can't put it back under {pathOf(parent)}: {err}`)
            return nil
        end
        return new
    end
    local function parentOf(c: Instance): Instance?
        local p = c.Parent
        if p == nil then
            return root
        end
        return cx.match[p]
    end
    -- Replace live `old` with a new copy of `c`: old's matched children go
    -- where the snapshot has them, every other child moves to the new copy
    -- (live-only ones are destroyed from there, unless they hold an instance
    -- restore leaves alone), and old goes now, or with `later` once the
    -- live-only instances are destroyed.
    local function replace(c: Instance, old: Instance, later: boolean): Instance?
        local parent = parentOf(c) or old.Parent
        local new = if parent then rebuild(c, parent) else nil
        if not new then
            return nil
        end
        for _, kid in old:GetChildren() do
            local kc = cx.claimed[kid]
            pcall(function()
                kid.Parent = if kc and cx.match[kc] == kid then parentOf(kc) or new else new
            end)
        end
        swapped[old] = new
        cx.claimed[old] = nil
        replaced += 1
        if later then
            table.insert(doomed, old)
        else
            pcall(function()
                old.Parent = nil -- left undestroyed, so undo can put it back
            end)
        end
        return new
    end
    local function writeSource(l: Instance, want: string, have: string)
        local path = pathOf(l) :: string
        if pending then
            table.insert(errors, `{path}: not written ({pending})`)
            return
        end
        local r = writeScriptSource(l, function()
            return want, nil
        end, fnv1a(have), math.min(os.clock() + WRITE_SECONDS, callEnd))
        if r.conflict then
            table.insert(errors, `{path}: its text changed while restoring, so it wasn't written; explore read_script, then restore it again`)
        elseif r.error then
            table.insert(errors, `{path}: {r.error}{if r.hint then " (" .. r.hint .. ")" else ""}`)
            if r.error == "permission_pending" or r.error == "write_pending" then
                pending = r.error
            end
        else
            scriptSnapshots.put(path, fnv1a(r.before), r.before)
            scriptSnapshots.put(path, fnv1a(r.after), r.after)
            table.insert(scripts, { path = path, hash = fnv1a(r.after), previous_hash = fnv1a(r.before) })
        end
    end
    -- Write what differs. False when a property won't take on a node that
    -- can still be replaced (a new one reports it instead).
    local function patch(c: Instance?, l: Instance): boolean
        local d: { any } = checkpointDelta(cx, c, l) or {}
        for _, e in d do
            if e.prop then
                local v = checkpointTarget(cx, e.want)
                if v == CP_GONE then
                    table.insert(errors, `{pathOf(l)}.{e.prop}: points at {checkpointShow(cx, e.want, true)}, which isn't restored`)
                    if c and fresh[c] then
                        -- a new copy would point into the bin
                        pcall(function()
                            (l :: any)[e.prop] = nil
                        end)
                    end
                elseif e.prop == "CFrame" and l:IsA("BasePart") then
                    table.insert(moves, { inst = l, value = v })
                elseif not pcall(function()
                    (l :: any)[e.prop] = v
                end) then
                    if c and not fresh[c] then
                        return false
                    end
                    table.insert(errors, `{pathOf(l)}.{e.prop}: can't be written`)
                end
            elseif e.attr then
                pcall(function()
                    l:SetAttribute(e.attr, e.want)
                end)
            elseif e.tags then
                for _, t in e.have do
                    if not table.find(e.want, t) then
                        CollectionService:RemoveTag(l, t)
                    end
                end
                for _, t in e.want do
                    if not table.find(e.have, t) then
                        CollectionService:AddTag(l, t)
                    end
                end
            elseif e.pivot then
                table.insert(pivots, { inst = l, value = e.want })
            elseif e.source then
                writeSource(l, e.want, e.have)
            end
        end
        return true
    end
    -- References to a replaced instance follow it.
    local function repoint(inst: Instance)
        for _, prop in checkpointProps(inst).list do
            local ok, v = readProp(inst, prop)
            if ok and typeof(v) == "Instance" and swapped[v] then
                pcall(function()
                    (inst :: any)[prop] = swapped[v]
                end)
            end
        end
        checkpointSlice(cx)
    end
    -- What live-only `l` holds that restore must not destroy: an instance it
    -- leaves alone (`skip`), or one the snapshot has (`keep`, a move back
    -- that failed or wasn't asked for).
    local function holding(l: Instance): (string?, string?)
        for _, d in l:GetDescendants() do
            if checkpointSkips(d) or s.skip[d] then
                return pathOf(d), nil
            end
            local dc = cx.claimed[d]
            if dc and cx.match[dc] == d then
                return nil, pathOf(d)
            end
        end
        return nil, nil
    end

    -- structure: class changes, re-created copies, moves back, live-only instances
    for _, c in plan.pairs do
        todo[c] = true
        if cx.how[c] == "class" then
            replace(c, cx.match[c], true)
        end
    end
    for _, c in plan.recreate do
        local parent = parentOf(c)
        if made[c] then
            continue -- it came back with a replaced parent
        elseif parent then
            rebuild(c, parent)
        else
            table.insert(errors, `{checkpointPath(s, c)}: its parent is gone`)
        end
        checkpointSlice(cx)
    end
    for _, c in plan.pairs do
        local l, parent = cx.match[c], parentOf(c)
        if l and parent and l.Parent ~= parent and not fresh[c] then
            local ok, err = pcall(function()
                l.Parent = parent
            end)
            if not ok then
                table.insert(errors, `{pathOf(l)}: can't move it back to {pathOf(parent)}: {err}`)
            end
        end
        checkpointSlice(cx)
    end
    for _, l in plan.destroy do
        local holds, keeps = holding(l)
        checkpointSlice(cx)
        if holds then
            table.insert(errors, `{pathOf(l)}: not removed, it holds {holds} (non-Archivable or an MCP folder)`)
            continue
        elseif keeps then
            table.insert(errors, `{pathOf(l)}: not removed, it holds {keeps}, which the snapshot has`)
            continue
        end
        local n = 1 + #l:GetDescendants()
        local ok, err = pcall(function()
            l.Parent = nil -- left undestroyed, so undo can put it back
        end)
        if ok then
            destroyed += n
        else
            table.insert(errors, `{pathOf(l)}: {err}`)
        end
    end
    for _, old in doomed do
        pcall(function()
            old.Parent = nil
        end)
    end
    -- values: the root, then every pair and new instance, parents first
    if plan.rootDelta and not patch(nil, root) then
        table.insert(errors, `{pathOf(root)}: a property of the root can't be written`)
    end
    for _, c in cx.bin do
        local l = cx.match[c]
        if todo[c] and l and not patch(c, l) then
            escalated[c] = true
            local new = replace(c, l, false)
            if new then
                patch(c, new)
            end
        end
        checkpointSlice(cx)
    end
    if #moves > 0 then
        local off: { [Instance]: boolean } = {}
        for _, m in moves do
            local okJ, joints = pcall(function()
                return (m.inst :: any):GetJoints()
            end)
            for _, j in (if okJ and type(joints) == "table" then joints else {}) do
                if not off[j] and typeof(j) == "Instance" and j:IsA("WeldConstraint") and (j :: any).Enabled == true then
                    off[j] = pcall(function()
                        (j :: any).Enabled = false
                    end)
                end
            end
            checkpointSlice(cx)
        end
        for _, m in moves do
            if not swapped[m.inst] and not pcall(function()
                m.inst.CFrame = m.value
            end) then
                table.insert(errors, `{pathOf(m.inst)}.CFrame: can't be written`)
            end
        end
        for j, was in off do
            if was then
                pcall(function()
                    (j :: any).Enabled = true
                end)
            end
        end
    end
    for _, p in pivots do
        if not pcall(function()
            p.inst.WorldPivot = p.value
        end) then
            table.insert(errors, `{pathOf(p.inst)}.WorldPivot: can't be written`)
        end
    end
    if next(swapped) then
        repoint(root)
        for _, l in cx.live do
            if l:IsDescendantOf(game) then -- not in what was removed: undo couldn't take that back
                repoint(l)
            end
        end
        for _, n in made do
            repoint(n)
        end
    end
    -- what is matched or made now becomes the snapshot's identity map, so the next diff matches it exactly
    for c in todo do
        local l = cx.match[c]
        if l then
            s.toLive[c] = l
            s.toClone[l] = c
        end
    end
    s.root = root
    local recreated, patched = 0, if plan.rootDelta then 1 else 0
    for b, n in made do
        recreated += 1
        if n:IsA("LuaSourceContainer") then
            local okS, text = readProp(n, "Source")
            if okS and type(text) == "string" then
                table.insert(scripts, { path = pathOf(n), hash = fnv1a(lfText(text)), created = true })
            end
        end
        if s.cleared[b] then
            table.insert(errors, `{pathOf(n)}: back without its EditableMesh/EditableImage content ({CP_MESH_HINT})`)
        end
    end
    for c in plan.touched do
        if not escalated[c] then
            patched += 1
        end
    end
    for _, o in plan.notes do
        table.insert(errors, o)
    end
    return {
        ok = #errors == 0,
        kept = plan.kept,
        patched = patched,
        replaced = replaced,
        recreated = recreated - replaced,
        destroyed = destroyed,
        scripts = if #scripts > 0 then scripts else nil,
        errors = if #errors > 0 then errors else nil,
    }
end

-- explore snapshot (shallow): every descendant's path -> class.
local function snapshotTree(root: Instance): { [string]: string }
    local result: { [string]: string } = {}
    for _, d in ipairs(root:GetDescendants()) do
        result[d:GetFullName()] = d.ClassName
    end
    return result
end

-- explore snapshot / diff. A name holds the last snapshot taken under it,
-- shallow or deep; a deep one diffs against its own root.
handlers.diff_workspace = function(payload)
    local name = tostring(payload.name or "default")
    if payload.action == "list" then
        return checkpointList()
    end
    if payload.action ~= "snapshot" and deepSnaps[name] then
        local s = deepSnaps[name]
        cpUse += 1
        s.used = cpUse
        return checkpointDiff(s)
    end
    local rootPath = payload.root or "Workspace"
    local root = resolvePath(rootPath)
    if not root then
        return { error = "root not found: " .. tostring(rootPath) }
    end
    if payload.action == "snapshot" then
        if payload.deep == true then
            local r = checkpointTake(name, root, payload.auto == true)
            if r.error and payload.auto == true then
                checkpointDrop(name) -- an older automatic snapshot would read as this one
            end
            return r
        end
        local snap = snapshotTree(root)
        local wasDeep = deepSnaps[name] ~= nil
        checkpointDrop(name)
        local count = 0
        for _ in pairs(snap) do
            count += 1
        end
        shallowSnaps[name] = { names = snap, root = pathOf(root), count = count, at = os.clock() }
        return {
            ok = true,
            snapshot = name,
            count = count,
            note = if wasDeep then `this replaced the deep snapshot "{name}", which can't be restored now: give deep snapshots names of their own` else nil,
        }
    end
    local entry = shallowSnaps[name]
    if not entry then
        return { error = `no snapshot "{name}" - take one first (explore snapshot)` }
    end
    local before = entry.names
    local after = snapshotTree(root)
    local added, removed, changed = {}, {}, {}
    for path, className in pairs(after) do
        if not before[path] then
            table.insert(added, `{path} [{className}]`)
        elseif before[path] ~= className then
            table.insert(changed, `{path}: {before[path]} -> {className}`)
        end
    end
    for path, className in pairs(before) do
        if not after[path] then
            table.insert(removed, `{path} [{className}]`)
        end
    end
    table.sort(added)
    table.sort(removed)
    local function cap(list: { string }): { string }
        if #list <= 100 then
            return list
        end
        local out = table.move(list, 1, 100, 1, {})
        table.insert(out, `... +{#list - 100} more`)
        return out
    end
    return {
        ok = true,
        snapshot = name,
        added = cap(added),
        removed = cap(removed),
        changed = if #changed > 0 then cap(changed) else nil,
        counts = { added = #added, removed = #removed, changed = #changed },
    }
end

-- instance restore: the live tree back to a deep snapshot, as one undo step.
handlers.instance_restore = function(payload)
    local name = tostring(payload.snapshot or "")
    local s = deepSnaps[name]
    if not s then
        return {
            error = `no deep snapshot "{name}"`,
            hint = (if shallowSnaps[name] then "That one is shallow (paths and classes only); restore needs explore snapshot deep:true. " else "")
                .. "explore snapshot list:true lists the snapshots; they last until the plugin reloads.",
        }
    end
    if studioMode() ~= "edit" then
        return { error = "restore runs in Edit mode: stop the playtest first" }
    end
    local paths = if type(payload.paths) == "table" and #payload.paths > 0 then payload.paths else nil
    local dry = payload.dry_run == true
    -- a path naming the root (or above it) is all of it, as no paths are
    local whole = paths == nil
    if paths then
        local _, covers = checkpointWants(s.root, paths)
        whole = table.find(covers, true) ~= nil
    end
    if whole and not dry and payload.force ~= true and s.root.Parent == game then
        return {
            error = "force_required",
            hint = `{s.path} is a whole service (no paths, or a path naming all of it): run a dry_run first, show the user what it reverts, then restore the narrowest paths (force:true only when the user wants all of it back)`,
        }
    end
    local started = os.clock()
    cpUse += 1
    s.used = cpUse
    local cx = checkpointMatch(s)
    if cx.error then
        return cx
    end
    local scope = if paths then checkpointScope(cx, paths) else nil
    local plan = checkpointPlan(cx, scope)
    local notes: { string } = if scope then scope.unknown() else {}
    for _, o in plan.notes do
        table.insert(notes, o)
    end
    if dry then
        local out = checkpointReport(plan, {
            ok = #notes == 0, dry_run = true, snapshot = name, root = pathOf(cx.root), note = cx.note,
            kept = plan.kept, patched = plan.patched, replaced = plan.replaced, recreated = plan.recreated, destroyed = plan.destroyed,
            errors = if #notes > 0 then notes else nil,
            hint = if plan.truncated
                then `over {CP_MAX_ENTRIES} entries: dry run narrower paths until truncated is gone, so the user sees all of what it reverts`
                else nil,
            ms = math.round((os.clock() - started) * 1000),
        })
        out.not_restorable = checkpointLost(plan.lost)
        return out
    end
    local label = `MCP restore {name}`
    local out = withRecording(label, function()
        return checkpointApply(cx, plan)
    end)
    if scope then
        for _, n in scope.unknown() do
            out.errors = out.errors or {}
            table.insert(out.errors, n)
            out.ok = false
        end
    end
    out.snapshot = name
    out.note = cx.note
    out.not_restorable = checkpointLost(plan.lost)
    out.not_restorable_hint = if #plan.lost > 0 then CP_MESH_HINT else nil
    out.undo = label
    out.ms = math.round((os.clock() - started) * 1000)
    return out
end
end -- checkpoints




