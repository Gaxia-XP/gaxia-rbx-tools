-- Deep checkpoints (studio-infra-01) on the Instance-tree mock in mocks.luau:
-- the property list and its alias table, the parallel map, diff, restore
-- (patch, replace, re-create, destroy, references, scripts), the skips, the
-- caps and LRU eviction, and the pre-playtest snapshot.
local passed, failed = 0, 0
local function check(name, cond, detail)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or ""))
    end
end
local function has(s: any, part: string): boolean
    return type(s) == "string" and string.find(s, part, 1, true) ~= nil
end
local function keys(t: any): string
    local out = {}
    for k in t or {} do
        table.insert(out, tostring(k))
    end
    table.sort(out)
    return table.concat(out, ",")
end
local function counts(r: any): string
    local c = r.counts or {}
    return `+{c.added} -{c.removed} >{c.moved} ~{c.changed}`
end
local ws = game:GetService("Workspace")
local RED, GREEN, BLUE, BLACK = Color3.fromRGB(255, 0, 0), Color3.fromRGB(0, 255, 0), Color3.fromRGB(0, 0, 255), Color3.fromRGB(0, 0, 0)

-- Workspace.<name>: three Parts named Part, a Script, and an ObjectValue pointing at the third Part.
local function fixture(name: string): any
    local old = ws:FindFirstChild(name)
    if old then
        old:Destroy()
    end
    local f: any = {}
    f.T = tree.new("Model", name, ws)
    f.p1 = tree.new("Part", "Part", f.T, { Color = RED, CFrame = CFrame.new(0, 1, 0) })
    f.p2 = tree.new("Part", "Part", f.T, { Color = GREEN, CFrame = CFrame.new(4, 1, 0) })
    f.p3 = tree.new("Part", "Part", f.T, { Color = BLUE, CFrame = CFrame.new(8, 1, 0) })
    f.S = tree.new("Script", "S", f.T, { Source = "print(1)\n" })
    f.ref = tree.new("ObjectValue", "Ref", f.T, { Value = f.p3 })
    return f
end
local function snap(name: string, root: string): any
    return handlers.diff_workspace({ action = "snapshot", deep = true, root = root, name = name })
end
local function diff(name: string): any
    return handlers.diff_workspace({ action = "compare", name = name })
end
local function ofClass(list: { any }, class: string): any
    for _, k in list do
        if k.ClassName == class then
            return k
        end
    end
    return nil
end
local function recordings(): string
    return table.concat(tree.recordings, "|")
end

-- property list and the alias table --------------------------------------
do
    local part = checkpointProps(tree.new("Part", "Probe"))
    local function listed(n)
        return table.find(part.list, n) ~= nil
    end
    check("part list: the writable values", listed("Color") and listed("CFrame") and listed("Size") and listed("Anchored") and listed("Name") and listed("Archivable") and listed("Material"))
    for _, n in { "BrickColor", "Color3uint8", "Position", "WorldPivot", "Sandboxed", "Parent", "ClassName" } do
        check("part list leaves out alias or parent " .. n, not listed(n))
    end
    check("part list leaves out a deprecated property", not listed("Elasticity"))
    check("part list leaves out a property a fresh part won't take back", not listed("MockProbeFails"))
    check("part list leaves out a read-only property", not listed("ResizeableFaces"))
    check("part list: size before placement", (table.find(part.list, "Size") :: number) < (table.find(part.list, "CFrame") :: number))
    check("part list is cached per class", checkpointProps(tree.new("Part", "Other")) == part)
    check("a script's Source goes through readScriptSource", not table.find(checkpointProps(tree.new("Script", "S")).list, "Source"))
    check("Workspace.CurrentCamera isn't compared", not table.find(checkpointProps(ws).list, "CurrentCamera") and table.find(checkpointProps(ws).list, "Gravity") ~= nil)
    check("a service without a probe keeps its writable values", table.find(checkpointProps(game:GetService("Lighting")).list, "ClockTime") ~= nil
        and not table.find(checkpointProps(game:GetService("Lighting")).list, "TimeOfDay"))
    check("Content properties are listed for clearing", table.concat(checkpointProps(tree.new("MeshPart", "M")).content, ",") == "MeshContent")
    check("ObjectValue.Value is compared", table.find(checkpointProps(tree.new("ObjectValue", "V")).list, "Value") ~= nil)
    -- the alias table itself
    local function aliased(class, n)
        return table.find(CHECKPOINT_ALIASES[class] or {}, n) ~= nil
    end
    check("alias table: BasePart", aliased("BasePart", "BrickColor") and aliased("BasePart", "Position") and aliased("BasePart", "Orientation")
        and aliased("BasePart", "Rotation") and aliased("BasePart", "Color3uint8") and aliased("BasePart", "size"))
    check("alias table: pivots, script text, camera, security",
        aliased("PVInstance", "WorldPivot") and aliased("LuaSourceContainer", "Source") and aliased("Workspace", "CurrentCamera")
        and aliased("Instance", "Capabilities") and aliased("ServerScriptService", "LoadStringEnabled") and aliased("HttpService", "HttpEnabled"))
    for class, names in CHECKPOINT_ALIASES do
        for _, n in names do
            check(`alias table: {class}.{n} is a plain name`, type(n) == "string" and n ~= "" and n ~= "Parent" and n ~= "Name")
        end
    end
end

-- skips -----------------------------------------------------------------
do
    local cam = ws:FindFirstChild("Camera")
    local terrain = ws:FindFirstChild("Terrain")
    local f = tree.new("Folder", "Loose", ws)
    check("skips the Workspace camera and Terrain", checkpointSkips(cam) and checkpointSkips(terrain))
    check("skips MCP folders and non-Archivable instances", checkpointSkips(tree.new("Folder", "__MCP_Debug", f)) and checkpointSkips(tree.new("Part", "T", f, { Archivable = false })))
    check("a camera elsewhere and plain instances are kept", not checkpointSkips(tree.new("Camera", "Cam", f)) and not checkpointSkips(f))
    f:Destroy()
end

-- the parallel map ----------------------------------------------------------
do
    local M = tree.new("Model", "M", ws)
    local A = tree.new("Model", "A", M)
    local a1 = tree.new("Part", "Part", A)
    local a2 = tree.new("Part", "Part", A)
    local link = tree.new("ObjectValue", "Link", A, { Value = a2 })
    local away = tree.new("ObjectValue", "Away", A, { Value = ws:FindFirstChild("Terrain") })
    local debug = tree.new("Folder", "__MCP_Marks", A)
    tree.new("Part", "Inner", debug)
    local temp = tree.new("Part", "Temp", A, { Archivable = false })
    local r = snap("map", "Workspace.M")
    local s = deepSnaps.map
    check("map: count is the archivable, non-MCP instances", r.ok and r.count == 5, r.count)
    check("map: one bin copy per child of the root, held at Parent = nil", #s.clones == 1 and s.clones[1].Parent == nil and s.clones[1].Name == "A")
    local ca = s.toClone[A]
    check("map: both ways", ca ~= nil and s.toLive[ca] == A and s.toLive[s.toClone[a1]] == a1 and s.toLive[s.toClone[a2]] == a2)
    check("map: same-name siblings pair in order", s.toClone[a1] ~= s.toClone[a2] and ca:GetChildren()[1] == s.toClone[a1] and ca:GetChildren()[2] == s.toClone[a2])
    check("map: a reference inside the copy points into the bin", s.toClone[link].Value == s.toClone[a2])
    check("map: a reference outside the root stays live", s.toClone[away].Value == ws:FindFirstChild("Terrain"))
    check("map: no copy of an MCP folder or a non-Archivable instance", s.toClone[debug] == nil and s.toClone[temp] == nil and not ca:FindFirstChild("__MCP_Marks"))
    check("map: the bin path is the snapshot path", checkpointPath(s, s.toClone[link]) == "Workspace.M.A.Link")
    check("map: an unchanged tree diffs clean", counts(diff("map")) == "+0 -0 >0 ~0", counts(diff("map")))
    -- editing the MCP folder or the non-Archivable part changes nothing
    tree.new("Part", "More", debug)
    temp.Transparency = 1
    check("map: MCP folders and non-Archivable instances never show up", counts(diff("map")) == "+0 -0 >0 ~0", counts(diff("map")))
    M:Destroy()
    checkpointDrop("map")
end

-- diff ----------------------------------------------------------------------
local f = fixture("T")
local r = snap("a", "Workspace.T")
check("snapshot: reply", r.ok and r.deep and r.snapshot == "a" and r.root == "Workspace.T" and r.count == 5 and r.persists == "until plugin reload"
    and has(r.hint, "plugin reload") and has(r.hint, "playtests") and type(r.ms) == "number", r.error)
f.p2.Color = BLACK -- recolour part 2
f.p1.CFrame = CFrame.new(0, 6, 0) -- move part 1 by +5 Y
local p4 = tree.new("Part", "Part", f.T) -- a fourth Part
f.S.Source = "print(2)\n" -- edit the script
f.ref:Destroy() -- delete the ObjectValue
r = diff("a")
check("diff: exact counts", r.ok and r.deep and counts(r) == "+1 -1 >0 ~3", counts(r))
check("diff: the added part", #r.added == 1 and r.added[1].path == "Workspace.T.Part[4]" and r.added[1].class == "Part")
check("diff: the deleted ObjectValue", #r.removed == 1 and r.removed[1].path == "Workspace.T.Ref" and r.removed[1].class == "ObjectValue")
check("diff: a move is exactly {CFrame}", keys(r.changed[1].props) == "CFrame" and r.changed[1].props.CFrame[1].position[2] == 1
    and r.changed[1].props.CFrame[2].position[2] == 6, keys(r.changed[1].props))
check("diff: a recolour is exactly {Color}", keys(r.changed[2].props) == "Color" and r.changed[2].props.Color[1] == "#00FF00"
    and r.changed[2].props.Color[2] == "#000000", keys(r.changed[2].props))
local src = r.changed[3].props.Source
check("diff: a script edit is exactly {Source}, as hashes", keys(r.changed[3].props) == "Source" and r.changed[3].path == "Workspace.T.S"
    and src[1].hash == fnv1a("print(1)\n") and src[2].hash == fnv1a("print(2)\n") and src[1].lines == 2)
check("diff: identity matches aren't marked", r.changed[1].matched == nil and r.changed[2].matched == nil)
check("diff: nothing moved", #r.moved == 0 and r.truncated == nil)

-- restore: dry run, then for real
tree.recordings = {}
r = handlers.instance_restore({ snapshot = "a", dry_run = true })
check("dry run: the same counts and entries, nothing written", r.ok and r.dry_run and counts(r) == "+1 -1 >0 ~3" and r.kept == 1 and r.patched == 3
    and r.recreated == 1 and r.destroyed == 1 and r.replaced == 0 and f.p2.Color == BLACK and p4.Parent == f.T, counts(r))
check("dry run: no recording", #tree.recordings == 0)
local p3 = f.p3
r = handlers.instance_restore({ snapshot = "a" })
check("restore: reply", r.ok and r.kept == 1 and r.patched == 3 and r.replaced == 0 and r.recreated == 1 and r.destroyed == 1
    and r.undo == "MCP restore a" and r.errors == nil, r.errors and r.errors[1])
check("restore: not_restorable is a list, empty here", type(r.not_restorable) == "table" and next(r.not_restorable) == nil and r.not_restorable_hint == nil)
check("restore: one recording, committed, and never Undo", recordings() == "begin MCP restore a|finish Commit", recordings())
check("restore: patched in place, identity kept", f.p1.CFrame == CFrame.new(0, 1, 0) and f.p2.Color == GREEN and f.p1.Parent == f.T and f.p2.Parent == f.T)
check("restore: the live-only part is destroyed", p4.Parent == nil and tree.state(p4).destroyed)
check("restore: the script text, through the editor-aware writer", f.S.Source == "print(1)\n" and r.scripts and r.scripts[1].path == "Workspace.T.S"
    and r.scripts[1].hash == fnv1a("print(1)\n") and r.scripts[1].previous_hash == fnv1a("print(2)\n"))
check("restore: the script's texts are kept for script revert", scriptSnapshots.get("Workspace.T.S", fnv1a("print(2)\n")) == "print(2)\n")
local ref = f.T:FindFirstChild("Ref")
check("restore: the ObjectValue is re-created and points at the live third Part", ref ~= nil and ref ~= f.ref and ref.Value == p3 and p3.Parent == f.T)
check("restore: five children again", #f.T:GetChildren() == 5)
local s = deepSnaps.a
local binRef = ofClass(s.clones, "ObjectValue")
check("restore: the bin stays whole", #s.clones == 5 and binRef ~= nil and binRef.Parent == nil and not tree.state(binRef).destroyed)
r = diff("a")
check("restore: the next diff is clean", counts(r) == "+0 -0 >0 ~0", counts(r))
-- the bin re-creates as often as needed
ref:Destroy()
f.S:Destroy()
r = handlers.instance_restore({ snapshot = "a" })
local ref2 = f.T:FindFirstChild("Ref")
local S2 = f.T:FindFirstChild("S")
check("restore again: re-created from the same bin", r.ok and r.recreated == 2 and ref2 ~= nil and ref2 ~= ref and ref2.Value == p3, r.errors and r.errors[1])
check("restore again: a re-created script is reported", S2 ~= nil and S2.Source == "print(1)\n" and r.scripts and r.scripts[1].created == true
    and r.scripts[1].hash == fnv1a("print(1)\n"))
check("restore again: still one recording each", recordings() == "begin MCP restore a|finish Commit|begin MCP restore a|finish Commit", recordings())

-- a move, back
do
    local F = tree.new("Folder", "F", f.T)
    f.p1.Parent = F
    r = diff("a")
    check("diff: a reparent is a move", counts(r) == "+1 -0 >1 ~0" and r.moved[1].path == "Workspace.T.F.Part" and r.moved[1].from == "Workspace.T.Part[1]"
        and r.added[1].path == "Workspace.T.F", counts(r))
    r = handlers.instance_restore({ snapshot = "a" })
    check("restore: moved back before the live-only folder goes", r.ok and f.p1.Parent == f.T and F.Parent == nil and not tree.state(f.p1).destroyed, r.errors and r.errors[1])
end

-- heuristic match: identity lost, same parent, name and class
do
    local h = fixture("H")
    snap("h", "Workspace.H")
    h.p3:Destroy()
    local again = tree.new("Part", "Part", h.T, { Color = BLUE, CFrame = CFrame.new(8, 1, 0), Transparency = 0.5 })
    r = diff("h")
    check("heuristic: matched by parent, class, name and order", counts(r) == "+0 -0 >0 ~2" and r.changed[1].matched == "heuristic"
        and keys(r.changed[1].props) == "Transparency", counts(r))
    check("heuristic: a reference to the lost part shows", keys(r.changed[2].props) == "Value" and r.changed[2].props.Value[1] == "Workspace.H.Part[3]")
    r = handlers.instance_restore({ snapshot = "h" })
    check("heuristic restore: patched, and the reference lands on the match", r.ok and again.Transparency == 0 and h.ref.Value == again and r.patched == 2,
        r.errors and r.errors[1])
end

-- class change: replace, with the references moved to the replacement
do
    local c = fixture("C")
    snap("c", "Workspace.C")
    c.p3:Destroy()
    local wedge = tree.new("WedgePart", "Part", c.T, { Color = BLUE })
    c.ref.Value = wedge
    r = diff("c")
    -- Ref now points at the wedge, which stands in for the third Part: no change there
    check("class change: one changed entry with ClassName", counts(r) == "+0 -0 >0 ~1" and r.changed[1].props.ClassName[1] == "Part"
        and r.changed[1].props.ClassName[2] == "WedgePart" and r.changed[1].matched == "heuristic", counts(r))
    r = handlers.instance_restore({ snapshot = "c" })
    local back = nil
    for _, k in c.T:GetChildren() do
        if k.ClassName == "Part" and k ~= c.p1 and k ~= c.p2 then
            back = k
        end
    end
    check("class change: replaced", r.ok and r.replaced == 1 and r.recreated == 0 and wedge.Parent == nil and back ~= nil and back.Color == BLUE,
        r.errors and r.errors[1])
    check("class change: the reference follows the replacement", c.ref.Value == back)
    check("class change: the next diff is clean", counts(diff("c")) == "+0 -0 >0 ~0", counts(diff("c")))
end

-- a property that won't take: the node is replaced, and inbound references repointed
do
    local e = fixture("E")
    e.T.PrimaryPart = e.p3
    snap("e", "Workspace.E")
    e.p3.Color = BLACK
    tree.refuse(e.p3, "Color")
    r = handlers.instance_restore({ snapshot = "e" })
    local back = e.T.PrimaryPart
    check("escalate: replaced instead of patched", r.ok and r.replaced == 1 and r.patched == 0 and e.p3.Parent == nil, r.errors and r.errors[1])
    check("escalate: the replacement has the snapshot's values", back ~= e.p3 and back.Parent == e.T and back.Color == BLUE and back.CFrame == CFrame.new(8, 1, 0))
    check("escalate: inbound references (the root's PrimaryPart, Ref.Value) repointed", e.T.PrimaryPart == back and e.ref.Value == back)
    check("escalate: the next diff is clean", counts(diff("e")) == "+0 -0 >0 ~0", counts(diff("e")))
end

-- attributes, tags, and what restore never touches
do
    local g = fixture("G")
    g.p1:SetAttribute("Hp", 10)
    CollectionService:AddTag(g.p2, "Lava")
    snap("g", "Workspace.G")
    g.p1:SetAttribute("Hp", 3)
    g.p1:SetAttribute("Extra", true)
    CollectionService:RemoveTag(g.p2, "Lava")
    CollectionService:AddTag(g.p2, "Ice")
    local mcp = tree.new("Folder", "__MCP_Debug", g.T)
    local temp = tree.new("Part", "Temp", g.T, { Archivable = false })
    local holder = tree.new("Folder", "Holder", g.T)
    tree.new("Part", "Keep", holder, { Archivable = false })
    r = diff("g")
    check("diff: attributes and tags", counts(r) == "+1 -0 >0 ~2" and keys(r.changed[1].props) == "@Extra,@Hp" and r.changed[1].props["@Hp"][1] == 10
        and r.changed[2].props.Tags[1][1] == "Lava" and r.changed[2].props.Tags[2][1] == "Ice", counts(r))
    r = handlers.instance_restore({ snapshot = "g" })
    check("restore: attributes and tags", g.p1:GetAttribute("Hp") == 10 and g.p1:GetAttribute("Extra") == nil
        and CollectionService:HasTag(g.p2, "Lava") and not CollectionService:HasTag(g.p2, "Ice"))
    check("restore never touches MCP folders or non-Archivable instances", mcp.Parent == g.T and temp.Parent == g.T)
    check("restore keeps a live-only folder that holds a non-Archivable instance, and says so", not r.ok and holder.Parent == g.T and r.destroyed == 0
        and has(r.errors and r.errors[1], "Workspace.G.Holder: not removed, it holds Workspace.G.Holder.Keep"), r.errors and r.errors[1])
end

-- a whole service: root properties, the camera and Terrain, force
do
    local L = game:GetService("Lighting")
    r = snap("light", "Lighting")
    check("service root: a snapshot of root values", r.ok and r.count == 0)
    L.ClockTime = 20
    r = diff("light")
    check("service root: a root property change (no alias)", counts(r) == "+0 -0 >0 ~1" and r.changed[1].path == "Lighting"
        and keys(r.changed[1].props) == "ClockTime" and r.changed[1].props.ClockTime[1] == 14 and r.changed[1].props.ClockTime[2] == 20, counts(r))
    r = handlers.instance_restore({ snapshot = "light" })
    check("service root: force is required without paths", r.error == "force_required" and has(r.hint, "dry_run") and L.ClockTime == 20)
    r = handlers.instance_restore({ snapshot = "light", force = true })
    check("service root: restored with force", r.ok and r.patched == 1 and L.ClockTime == 14, r.errors and r.errors[1])
    L.ClockTime = 3
    r = handlers.instance_restore({ snapshot = "light", paths = { "Lighting" } })
    check("service root: a path naming all of it needs force too", r.error == "force_required" and has(r.hint, "a path naming all of it") and L.ClockTime == 3)
    r = handlers.instance_restore({ snapshot = "light", paths = { "Lighting.Nope", "game" } })
    check("service root: so does game", r.error == "force_required" and L.ClockTime == 3)
    r = handlers.instance_restore({ snapshot = "light", paths = { "game.Lighting" }, dry_run = true })
    check("service root: a dry run of it needs no force", r.ok and r.dry_run and r.patched == 1 and L.ClockTime == 3, r.error)
    r = handlers.instance_restore({ snapshot = "light", paths = { "game.Lighting" }, force = true })
    check("service root: with force, a path naming it is all of it", r.ok and r.patched == 1 and L.ClockTime == 14, r.errors and r.errors[1])

    local cam = ws:FindFirstChild("Camera")
    local terrain = ws:FindFirstChild("Terrain")
    r = snap("ws", "Workspace")
    local s = deepSnaps.ws
    check("Workspace: no copy of the camera or Terrain", r.ok and s.toClone[cam] == nil and s.toClone[terrain] == nil)
    cam.CFrame = CFrame.new(1, 2, 3)
    terrain.Color = BLACK
    local mcp = tree.new("Folder", "__MCP_Paths", ws)
    ws.Gravity = 50
    r = diff("ws")
    check("Workspace: camera, Terrain and MCP folders don't show", counts(r) == "+0 -0 >0 ~1" and r.changed[1].path == "Workspace"
        and keys(r.changed[1].props) == "Gravity", counts(r))
    r = handlers.instance_restore({ snapshot = "ws", force = true })
    check("Workspace: restore leaves the camera, Terrain and MCP folders alone", r.ok and ws.Gravity == 196.2 and cam.Parent == ws
        and cam.CFrame == CFrame.new(1, 2, 3) and terrain.Parent == ws and terrain.Color == BLACK and mcp.Parent == ws and ws.CurrentCamera == cam,
        r.errors and r.errors[1])
    checkpointDrop("ws")
end

-- paths: only what is under them
do
    local p = fixture("P")
    snap("p", "Workspace.P")
    p.p2.Color = BLACK
    p.S.Source = "x = 1\n"
    p.ref:Destroy()
    r = handlers.instance_restore({ snapshot = "p", paths = { "game.Workspace.P.S", "Workspace.P.Ref", "Workspace.P.Nope" } })
    check("paths: only the script and the ObjectValue", p.S.Source == "print(1)\n" and p.T:FindFirstChild("Ref") ~= nil and p.p2.Color == BLACK)
    check("paths: an unknown path is an error, the rest applies", not r.ok and r.recreated == 1 and has(r.errors and r.errors[1], "Workspace.P.Nope: nothing at this path"),
        r.errors and r.errors[1])
    r = handlers.instance_restore({ snapshot = "p", paths = { "Workspace.P.Ref" }, dry_run = true })
    check("paths: a dry run of a restored path is clean", r.ok and counts(r) == "+0 -0 >0 ~0", counts(r))
    r = handlers.instance_restore({ snapshot = "p", paths = { "Workspace" } })
    check("paths: a path above the root is all of it (no force: the root isn't a service)", r.ok and p.p2.Color == GREEN, r.error or (r.errors and r.errors[1]))
end

-- EditableMesh/EditableImage content isn't kept
do
    local m = fixture("Mesh")
    local mp = tree.new("MeshPart", "Rock", m.T, { MeshContent = Content.fromObject({ editable = true }) })
    r = snap("mesh", "Workspace.Mesh")
    local copy = deepSnaps.mesh.toClone[mp]
    check("content: the bin copy is cleared and the node marked", r.ok and copy.MeshContent == Content.none and r.not_restorable
        and #r.not_restorable == 1 and r.not_restorable[1] == "Workspace.Mesh.Rock" and has(r.not_restorable_hint, "mesh restore"))
    check("content: the cleared value isn't a change", counts(diff("mesh")) == "+0 -0 >0 ~0", counts(diff("mesh")))
    mp:Destroy()
    r = handlers.instance_restore({ snapshot = "mesh", dry_run = true })
    check("content: a dry run lists it as a list of paths", r.ok and #r.not_restorable == 1 and r.not_restorable[1] == "Workspace.Mesh.Rock", r.not_restorable)
    r = handlers.instance_restore({ snapshot = "mesh" })
    check("content: re-created without it, and reported", not r.ok and r.recreated == 1 and has(r.errors and r.errors[1], "EditableMesh/EditableImage")
        and r.not_restorable and #r.not_restorable == 1 and r.not_restorable[1] == "Workspace.Mesh.Rock" and has(r.not_restorable_hint, "mesh restore"),
        r.errors and r.errors[1])
    -- a root with its own EditableMesh: not kept, and the root is marked
    local rock = tree.new("MeshPart", "RootRock", ws, { MeshContent = Content.fromObject({ editable = true }) })
    tree.new("Part", "Chip", rock)
    r = snap("rootmesh", "Workspace.RootRock")
    check("content: a root's own editable content isn't kept, and the root is marked", r.ok and deepSnaps.rootmesh.props.MeshContent == nil
        and r.not_restorable and r.not_restorable[1] == "Workspace.RootRock", r.not_restorable and r.not_restorable[1])
    check("content: and it isn't a change", counts(diff("rootmesh")) == "+0 -0 >0 ~0", counts(diff("rootmesh")))
    rock:Destroy()
    checkpointDrop("rootmesh")
    -- more than 20 paths: the first 20, then how many more
    local many = {}
    for i = 1, 23 do
        table.insert(many, `p{i}`)
    end
    local lost = checkpointLost(many)
    check("not_restorable: at most 20 paths, then a count", #lost == 21 and lost[20] == "p20" and lost[21] == "... +3 more")
end

-- refusals
do
    r = handlers.instance_restore({ snapshot = "nope" })
    check("restore: an unknown snapshot", has(r.error, 'no deep snapshot "nope"') and has(r.hint, "list:true"))
    handlers.diff_workspace({ action = "snapshot", root = "Workspace.T", name = "flat" })
    r = handlers.instance_restore({ snapshot = "flat" })
    check("restore: a shallow snapshot says so", has(r.error, "no deep snapshot") and has(r.hint, "shallow"))
    tree.playing = true
    r = handlers.instance_restore({ snapshot = "p" })
    check("restore runs in Edit mode only", has(r.error, "Edit mode"), r.error)
    r = snap("play", "Workspace.T")
    check("deep snapshots are taken in Edit mode only", has(r.error, "Edit mode") and deepSnaps.play == nil)
    tree.playing = false
    r = snap("g", "game")
    check("a deep snapshot's root isn't game", has(r.error, "not game"))
    local doomed = fixture("Gone")
    snap("gone", "Workspace.Gone")
    doomed.T:Destroy()
    r = diff("gone")
    check("a deleted root is an error with a hint", has(r.error, "Workspace.Gone no longer exists") and has(r.hint, "Re-create"))
    tree.new("Model", "Gone", ws)
    r = diff("gone")
    check("a root re-created at the same path stands in", r.ok and counts(r) == "+0 -5 >0 ~0", counts(r))
end

-- shallow snapshots are unchanged, and share the names
do
    r = handlers.diff_workspace({ action = "snapshot", root = "Workspace.T", name = "flat" })
    -- path -> class, so the three Parts named Part are one entry: what deep snapshots fix
    check("shallow snapshot: the old reply", r.ok and r.snapshot == "flat" and r.count == 3 and r.deep == nil, r.count)
    tree.new("Folder", "New", f.T)
    r = handlers.diff_workspace({ action = "compare", root = "Workspace.T", name = "flat" })
    check("shallow diff: the old reply", r.ok and r.added[1] == "Workspace.T.New [Folder]" and r.counts.added == 1 and r.counts.removed == 0)
    snap("flat", "Workspace.T")
    check("a deep snapshot replaces a shallow one of the same name", deepSnaps.flat ~= nil and shallowSnaps.flat == nil)
    r = handlers.diff_workspace({ action = "snapshot", root = "Workspace.T", name = "flat" })
    check("and a shallow one replaces a deep one, and says so", deepSnaps.flat == nil and shallowSnaps.flat ~= nil and has(r.note, "replaced the deep snapshot"))
    r = handlers.diff_workspace({ action = "list" })
    local seen = {}
    for _, e in r.snapshots do
        seen[e.name] = e
    end
    check("list: names, roots, counts and ages", r.ok and r.persists == "until plugin reload" and seen.p and seen.p.deep == true and seen.p.roots[1] == "Workspace.P"
        and seen.p.count == 5 and type(seen.p.age_s) == "number" and seen.flat and seen.flat.deep == false and seen.flat.roots[1] == "Workspace.T")
    local deepN = 0
    for _, e in r.snapshots do
        deepN += if e.deep then 1 else 0
    end
    -- nine deep snapshots were taken above: the two used longest ago (a, h) went
    check("list: at most CP_MAX_SNAPS deep snapshots, the least recently used gone", deepN <= CP_MAX_SNAPS and seen.a == nil and seen.h == nil, deepN)
end

-- caps and LRU eviction
do
    for name in table.clone(deepSnaps) do
        checkpointDrop(name)
    end
    CP_MAX_ONE = 3
    r = snap("big", "Workspace.T")
    check("too_large: counted before cloning, with the largest children", r.error == "too_large" and r.count == 6 and r.max == 3 and type(r.ms) == "number" and #r.largest == 6
        and r.largest[1].count == 1 and has(r.hint, "Workspace.T holds 6 instances") and deepSnaps.big == nil, r.count)
    CP_MAX_ONE = 20000
    CP_MAX_SNAPS = 2
    snap("x1", "Workspace.T")
    snap("x2", "Workspace.T")
    local binX2 = deepSnaps.x2.clones[1]
    diff("x1") -- x1 is now the most recently used
    r = snap("x3", "Workspace.T")
    check("LRU: the least recently used goes first", r.ok and r.evicted and r.evicted[1] == "x2" and deepSnaps.x1 and deepSnaps.x2 == nil and deepSnaps.x3)
    check("LRU: an evicted bin is destroyed", tree.state(binX2).destroyed)
    CP_MAX_SNAPS = 8
    CP_MAX_ALL = 12 -- each snapshot of T holds 6
    r = snap("x4", "Workspace.T")
    check("total cap: evicts until the new one fits", r.ok and r.evicted and #r.evicted == 1 and r.evicted[1] == "x1" and deepSnaps.x3 and deepSnaps.x4,
        r.evicted and table.concat(r.evicted, ","))
    CP_MAX_ALL = 60000
    -- a big diff keeps exact counts and caps its entries
    CP_MAX_ENTRIES = 2
    for i = 1, 4 do
        tree.new("Part", `Extra{i}`, f.T)
    end
    r = diff("x4")
    check("entries are capped, counts stay exact", r.counts.added == 4 and #r.added == 2 and r.truncated == true, counts(r))
    r = handlers.instance_restore({ snapshot = "x4", dry_run = true })
    check("a truncated dry run says to narrow paths", r.truncated == true and has(r.hint, "narrower paths until truncated is gone"), r.hint)
    CP_MAX_ENTRIES = 200
end

-- time-slicing: the walks yield every CP_SLICE seconds
do
    CP_SLICE = 0
    local before = tree.waits
    snap("slice", "Workspace.T")
    diff("slice")
    check("time-slicing yields", tree.waits > before + 5, tree.waits - before)
    CP_SLICE = 0.008
end

-- pre-playtest
do
    local wrap = prePlaytestCheckpoint()
    local res = wrap({ result = "Play mode started" })
    check("pre-playtest: a deep snapshot of Workspace", deepSnaps["pre-playtest"] ~= nil and deepSnaps["pre-playtest"].path == "Workspace"
        and res.result == "Play mode started" and res.checkpoint and res.checkpoint.snapshot == "pre-playtest" and res.checkpoint.count > 0)
    CP_MAX_ONE = 3
    res = prePlaytestCheckpoint()({ ok = true })
    check("pre-playtest over the cap: a note, and no stale snapshot left", res.ok and has(res.note, "no pre-playtest snapshot: Workspace holds")
        and has(res.note, "over the 3") and res.checkpoint == nil and deepSnaps["pre-playtest"] == nil, res.note)
    CP_MAX_ONE = 20000
    tree.playing = true
    res = prePlaytestCheckpoint()({ ok = true })
    check("pre-playtest: nothing during a playtest", res.ok and res.note == nil and res.checkpoint == nil and deepSnaps["pre-playtest"] == nil)
    tree.playing = false
    -- a snapshot that throws doesn't keep the playtest from starting
    local real = handlers.diff_workspace
    handlers.diff_workspace = function(_payload: any): any
        error("boom")
    end
    res = prePlaytestCheckpoint()({ ok = true })
    handlers.diff_workspace = real
    check("pre-playtest: a snapshot that throws is a note, and the playtest goes on", res.ok and res.checkpoint == nil
        and has(res.note, "no pre-playtest snapshot: ") and has(res.note, "boom"), res.note)
end

-- review fixes ---------------------------------------------------------------

-- pre-playtest never pushes out the agent's own snapshots
do
    for name in table.clone(deepSnaps) do
        checkpointDrop(name)
    end
    CP_MAX_SNAPS = 2
    snap("mine1", "Workspace.T")
    snap("mine2", "Workspace.T")
    local res = prePlaytestCheckpoint()({ ok = true })
    check("pre-playtest: no room is a note, and the agent's snapshots stay", res.ok and res.checkpoint == nil
        and has(res.note, "no pre-playtest snapshot: Workspace") and has(res.note, "never pushes one of them out")
        and deepSnaps.mine1 ~= nil and deepSnaps.mine2 ~= nil and deepSnaps["pre-playtest"] == nil, res.note)
    CP_MAX_SNAPS = 3
    res = prePlaytestCheckpoint()({ ok = true })
    check("pre-playtest: taken when it fits", res.checkpoint and res.checkpoint.snapshot == "pre-playtest" and deepSnaps["pre-playtest"] ~= nil, res.note)
    res = prePlaytestCheckpoint()({ ok = true })
    check("pre-playtest: the next one replaces the last, and pushes out nothing", res.checkpoint ~= nil and res.checkpoint.evicted == nil
        and deepSnaps.mine1 ~= nil and deepSnaps.mine2 ~= nil, res.note)
    CP_MAX_SNAPS = 8
    CP_MAX_ALL = deepSnaps.mine1.count * 2 + deepSnaps["pre-playtest"].count - 1
    res = prePlaytestCheckpoint()({ ok = true })
    check("pre-playtest: over the total cap is a note too", res.checkpoint == nil and has(res.note, "instances in all")
        and deepSnaps.mine1 ~= nil and deepSnaps.mine2 ~= nil and deepSnaps["pre-playtest"] == nil, res.note)
    CP_MAX_ALL = 60000
    local odd = tree.new("Folder", "Odd", ws)
    tree.refuse(odd, "Clone")
    res = prePlaytestCheckpoint()({ ok = true })
    check("pre-playtest: the snapshot's skipped children are passed on", res.checkpoint and res.checkpoint.skipped
        and has(res.checkpoint.skipped[1], "Workspace.Odd: can't be cloned"))
    odd:Destroy()
    for name in table.clone(deepSnaps) do
        checkpointDrop(name)
    end
end

-- a child that can't be cloned is left out of diff and restore
do
    local o = fixture("O")
    local odd = tree.new("Folder", "Odd", o.T)
    tree.new("Part", "In", odd)
    tree.refuse(odd, "Clone")
    r = snap("o", "Workspace.O")
    check("clone fails: skipped, with a reason", r.ok and r.count == 5 and r.skipped and has(r.skipped[1], "Workspace.O.Odd: can't be cloned"), r.count)
    check("clone fails: not added in the diff", counts(diff("o")) == "+0 -0 >0 ~0", counts(diff("o")))
    o.p1.Color = BLACK
    r = handlers.instance_restore({ snapshot = "o" })
    check("clone fails: restore leaves it alone", r.ok and r.destroyed == 0 and odd.Parent == o.T and not tree.state(odd).destroyed
        and o.p1.Color == RED, r.errors and r.errors[1])
    o.T:Destroy()
end

-- paths: a snapshotted instance restore can't put back isn't destroyed with the live-only folder it is in
do
    local TM = tree.new("Model", "TM", ws)
    local M = tree.new("Model", "M", TM)
    local X = tree.new("Part", "X", M)
    snap("tm", "Workspace.TM")
    local New = tree.new("Folder", "New", TM)
    X.Parent = New
    M:Destroy()
    r = handlers.instance_restore({ snapshot = "tm", paths = { "Workspace.TM.New" }, dry_run = true })
    check("orphan: the dry run says it stays and the folder holding it isn't removed", not r.ok and r.destroyed == 0
        and has(r.errors and r.errors[1], "Workspace.TM.M.X: its parent isn't restored with it, so it stays at Workspace.TM.New.X")
        and has(r.errors and r.errors[2], "Workspace.TM.New: not removed, it holds Workspace.TM.New.X, which the snapshot has"), r.errors and r.errors[1])
    r = handlers.instance_restore({ snapshot = "tm", paths = { "Workspace.TM.New" } })
    check("orphan: the restore agrees, and nothing is lost", not r.ok and r.destroyed == 0 and X.Parent == New and New.Parent == TM
        and not tree.state(X).destroyed and #r.errors == 2, r.errors and r.errors[1])
    r = handlers.instance_restore({ snapshot = "tm", paths = { "Workspace.TM.New", "Workspace.TM.M" } })
    local M2 = TM:FindFirstChild("M")
    check("orphan: with its parent in paths, it goes back", r.ok and M2 ~= nil and X.Parent == M2 and New.Parent == nil, r.errors and r.errors[1])
    check("orphan: then the diff is clean", counts(diff("tm")) == "+0 -0 >0 ~0", counts(diff("tm")))
    TM:Destroy()
    -- a move back that fails: the live-only folder holding it stays
    local TK = tree.new("Model", "TK", ws)
    local K = tree.new("Model", "M", TK)
    local Y = tree.new("Part", "Y", K)
    snap("tk", "Workspace.TK")
    local Box = tree.new("Folder", "Box", TK)
    Y.Parent = Box
    tree.state(Y).locked = true
    r = handlers.instance_restore({ snapshot = "tk" })
    check("a failed move back: the folder holding it isn't destroyed", not r.ok and Box.Parent == TK and Y.Parent == Box and not tree.state(Y).destroyed
        and has(r.errors and r.errors[2], "Workspace.TK.Box: not removed, it holds Workspace.TK.Box.Y, which the snapshot has"), r.errors and r.errors[2])
    tree.state(Y).locked = false
    TK:Destroy()
end

-- paths follow the matches: a renamed parent by either name covers all of it
do
    for _, by in { "Workspace.TB.B", "Workspace.TB.A" } do
        local TB = tree.new("Model", "TB", ws)
        local A = tree.new("Model", "A", TB)
        tree.new("Part", "X", A)
        snap("tb", "Workspace.TB")
        A.Name = "B"
        A:FindFirstChild("X"):Destroy()
        tree.new("Part", "New", A)
        r = handlers.instance_restore({ snapshot = "tb", paths = { by } })
        check(`paths by {by}: renamed back, the deleted child back, the new one gone`, r.ok and A.Name == "A" and A:FindFirstChild("X") ~= nil
            and A:FindFirstChild("New") == nil and counts(diff("tb")) == "+0 -0 >0 ~0", r.errors and r.errors[1])
        TB:Destroy()
    end
end

-- paths: a sibling whose name only starts the same stays out
do
    local TC = tree.new("Model", "TC", ws)
    local cube = tree.new("Part", "Cube", TC)
    local cube1 = tree.new("Part", "Cube.001", TC)
    snap("tc", "Workspace.TC")
    cube.Transparency = 1
    cube1.Transparency = 1
    local backup = tree.new("Part", "Cube.backup", TC)
    r = handlers.instance_restore({ snapshot = "tc", paths = { "Workspace.TC.Cube" } })
    check("paths: Cube leaves Cube.001 and Cube.backup alone", r.ok and cube.Transparency == 0 and cube1.Transparency == 1 and backup.Parent == TC,
        r.errors and r.errors[1])
    r = handlers.instance_restore({ snapshot = "tc", paths = { 'Workspace.TC["Cube.001"]' } })
    check("paths: a dotted name in brackets", r.ok and cube1.Transparency == 0 and backup.Parent == TC, r.errors and r.errors[1])
    TC:Destroy()
end

-- an instance moved out of the root is a move, and restore brings it back
do
    local TN = tree.new("Model", "TN", ws)
    local boot = tree.new("Script", "Boot", TN, { Source = "print(3)\n" })
    local inner = tree.new("Folder", "Inner", boot)
    snap("tn", "Workspace.TN")
    boot.Parent = game:GetService("ReplicatedStorage")
    local extra = tree.new("Folder", "Extra", boot)
    r = diff("tn")
    check("moved out of the root: a move, not a removal", counts(r) == "+1 -0 >1 ~0" and r.moved[1].from == "Workspace.TN.Boot"
        and r.moved[1].to == "ReplicatedStorage.Boot" and r.added[1].path == "ReplicatedStorage.Boot.Extra", counts(r))
    r = handlers.instance_restore({ snapshot = "tn" })
    check("moved out of the root: moved back, no second copy", r.ok and boot.Parent == TN and #TN:GetChildren() == 1 and inner.Parent == boot
        and extra.Parent == nil and r.recreated == 0, r.errors and r.errors[1])
    check("moved out of the root: then the diff is clean", counts(diff("tn")) == "+0 -0 >0 ~0", counts(diff("tn")))
    TN:Destroy()
end

-- an instance made non-Archivable since is left alone, not re-created next to itself
do
    local TH = tree.new("Model", "TH", ws)
    local P = tree.new("Part", "P", TH)
    snap("th", "Workspace.TH")
    P.Archivable = false
    check("non-Archivable since: not removed", counts(diff("th")) == "+0 -0 >0 ~0", counts(diff("th")))
    r = handlers.instance_restore({ snapshot = "th" })
    check("non-Archivable since: left alone, no second copy, and said", not r.ok and #TH:GetChildren() == 1 and r.recreated == 0
        and has(r.errors and r.errors[1], "Workspace.TH.P: left alone, it is non-Archivable or in an MCP folder now"), r.errors and r.errors[1])
    TH:Destroy()
end

-- a re-created reference to an instance that isn't restored is cleared, not left pointing into the bin
do
    local TD = tree.new("Model", "TD", ws)
    local F = tree.new("Folder", "F", TD)
    local P = tree.new("Part", "P", F)
    tree.new("ObjectValue", "OV", F, { Value = P })
    snap("td", "Workspace.TD")
    P:Destroy()
    F:FindFirstChild("OV"):Destroy()
    r = handlers.instance_restore({ snapshot = "td", paths = { "Workspace.TD.F.OV" } })
    local ov = F:FindFirstChild("OV")
    check("a reference to what isn't restored: cleared and reported", not r.ok and ov ~= nil and ov.Value == nil
        and has(r.errors and r.errors[1], "Workspace.TD.F.OV.Value: points at Workspace.TD.F.P, which isn't restored"), r.errors and r.errors[1])
    TD:Destroy()
end

-- references into an MCP folder inside the root stand for the live instances
do
    local TL = tree.new("Model", "TL", ws)
    local A = tree.new("Model", "A", TL)
    local marks = tree.new("Folder", "__MCP_Marks", A)
    local mark = tree.new("Part", "Mark", marks)
    local ov = tree.new("ObjectValue", "OV", A, { Value = mark })
    snap("tl", "Workspace.TL")
    check("a reference into an MCP folder: an unchanged tree diffs clean", counts(diff("tl")) == "+0 -0 >0 ~0", counts(diff("tl")))
    ov.Value = nil
    r = diff("tl")
    check("a reference into an MCP folder shows the live path", counts(r) == "+0 -0 >0 ~1" and r.changed[1].props.Value[1] == "Workspace.TL.A.__MCP_Marks.Mark",
        counts(r))
    r = handlers.instance_restore({ snapshot = "tl" })
    check("a reference into an MCP folder is restored to the live instance", r.ok and ov.Value == mark, r.errors and r.errors[1])
    TL:Destroy()
end

-- roots restore must never touch
do
    r = snap("cam", "Workspace.Camera")
    check("the Workspace camera isn't a deep root", has(r.error, "left out of deep snapshots") and deepSnaps.cam == nil, r.error)
    r = snap("terr", "Workspace.Terrain")
    check("Terrain isn't a deep root, and says why", has(r.error, "doesn't cover Terrain") and has(r.hint, "terrain tools") and deepSnaps.terr == nil, r.error)
    local probe = tree.new("Folder", "__MCP_Probe", ws)
    tree.new("Folder", "In", probe)
    r = snap("mcp", "Workspace.__MCP_Probe.In")
    check("nothing in an MCP folder is a deep root", has(r.error, "Workspace.__MCP_Probe is non-Archivable") and deepSnaps.mcp == nil, r.error)
    local na = tree.new("Model", "NA", ws, { Archivable = false })
    r = snap("na", "Workspace.NA")
    check("a non-Archivable instance isn't a deep root", has(r.error, "left out of deep snapshots") and deepSnaps.na == nil, r.error)
    probe:Destroy()
    na:Destroy()
end

-- a replace moves every child it keeps to the new instance
do
    -- class change: Model A became a Folder A holding a folder with a non-Archivable part
    local TE = tree.new("Model", "TE", ws)
    tree.new("Model", "A", TE)
    snap("te", "Workspace.TE")
    TE:FindFirstChild("A"):Destroy()
    local FA = tree.new("Folder", "A", TE)
    local holder = tree.new("Folder", "Holder", FA)
    local keep = tree.new("Part", "Keep", holder, { Archivable = false })
    local junk = tree.new("Part", "Junk", FA)
    r = handlers.instance_restore({ snapshot = "te" })
    local A = TE:FindFirstChild("A")
    check("class change: a kept child moves to the replacement", r.replaced == 1 and A ~= nil and A.ClassName == "Model" and holder.Parent == A
        and keep.Parent == holder and not tree.state(keep).destroyed and junk.Parent == nil and FA.Parent == nil, r.errors and r.errors[1])
    check("class change: and the reply says it was kept", has(r.errors and r.errors[1], "Workspace.TE.A.Holder: not removed, it holds Workspace.TE.A.Holder.Keep"),
        r.errors and r.errors[1])
    TE:Destroy()
    -- escalation: a part whose Color won't take holds a folder with an MCP folder
    local TF = tree.new("Model", "TF", ws)
    local P = tree.new("Part", "P", TF, { Color = RED })
    snap("tf", "Workspace.TF")
    local bits = tree.new("Folder", "Bits", P)
    local dbg = tree.new("Folder", "__MCP_Debug", bits)
    P.Color = BLACK
    tree.refuse(P, "Color")
    r = handlers.instance_restore({ snapshot = "tf" })
    local P2 = TF:FindFirstChild("P")
    check("escalate: a kept child moves to the replacement", r.replaced == 1 and P2 ~= P and P2.Color == RED and bits.Parent == P2
        and dbg.Parent == bits and not tree.state(dbg).destroyed, r.errors and r.errors[1])
    TF:Destroy()
end

-- welded parts: CFrames are written with the welds off, so one write doesn't drag the other part
do
    local s1 = tree.new("Part", "S1", ws, { CFrame = CFrame.new(0, 0, 0) })
    local s2 = tree.new("Part", "S2", ws, { CFrame = CFrame.new(0, 1, 0) })
    local sw = tree.new("WeldConstraint", "SW", ws, { Part0 = s1, Part1 = s2 })
    s2.CFrame = CFrame.new(0, 3, 0)
    check("mock: a CFrame write moves the welded part too", s1.CFrame == CFrame.new(0, 2, 0))
    s1:Destroy()
    s2:Destroy()
    sw:Destroy()
    local W = tree.new("Model", "Welded", ws)
    local a = tree.new("Part", "A", W, { CFrame = CFrame.new(0, 0, 0) })
    local b = tree.new("Part", "B", W, { CFrame = CFrame.new(0, 2, 0) })
    local weld = tree.new("WeldConstraint", "Weld", W, { Part0 = a, Part1 = b })
    snap("weld", "Workspace.Welded")
    b.Position = Vector3.new(0, 10, 0) -- moves only B: the weld keeps the new offset
    r = diff("weld")
    check("weld: B moved", counts(r) == "+0 -0 >0 ~1" and keys(r.changed[1].props) == "CFrame", counts(r))
    r = handlers.instance_restore({ snapshot = "weld" })
    check("weld: both parts where the snapshot has them, and the weld on again", r.ok and a.CFrame == CFrame.new(0, 0, 0)
        and b.CFrame == CFrame.new(0, 2, 0) and weld.Enabled == true, r.errors and r.errors[1])
    check("weld: the next diff is clean", counts(diff("weld")) == "+0 -0 >0 ~0", counts(diff("weld")))
    W:Destroy()
end

-- a model without a PrimaryPart keeps its own pivot: it is compared and restored after the parts
do
    local M = tree.new("Model", "Piv", ws)
    local p = tree.new("Part", "P", M, { CFrame = CFrame.new(0, 1, 0) })
    M.WorldPivot = CFrame.new(0, 1, 0)
    local inner = tree.new("Model", "Inner", M)
    local q = tree.new("Part", "Q", inner, { CFrame = CFrame.new(3, 1, 0) })
    inner.WorldPivot = CFrame.new(3, 1, 0)
    local held = tree.new("Model", "Held", M)
    held.PrimaryPart = tree.new("Part", "Base", held, { CFrame = CFrame.new(6, 1, 0) })
    snap("piv", "Workspace.Piv")
    check("pivot: unchanged models diff clean", counts(diff("piv")) == "+0 -0 >0 ~0", counts(diff("piv")))
    -- PivotTo +5 Y, on the inner model and on the root
    inner.WorldPivot = CFrame.new(3, 6, 0)
    q.CFrame = CFrame.new(3, 6, 0)
    M.WorldPivot = CFrame.new(0, 6, 0)
    p.CFrame = CFrame.new(0, 6, 0)
    r = diff("piv")
    local pivots = 0
    for _, e in r.changed do
        if e.props.WorldPivot then
            pivots += 1
        end
    end
    check("pivot: a model's own pivot shows", counts(r) == "+0 -0 >0 ~4" and pivots == 2, counts(r))
    r = handlers.instance_restore({ snapshot = "piv" })
    check("pivot: parts and pivots back", r.ok and p.CFrame == CFrame.new(0, 1, 0) and q.CFrame == CFrame.new(3, 1, 0)
        and M.WorldPivot == CFrame.new(0, 1, 0) and inner.WorldPivot == CFrame.new(3, 1, 0), r.errors and r.errors[1])
    check("pivot: then the diff is clean", counts(diff("piv")) == "+0 -0 >0 ~0", counts(diff("piv")))
    M:Destroy()
end

-- pairing stays linear: a flat root with many deletions and one new child
do
    local flat = tree.new("Folder", "Flat", ws)
    for i = 1, 300 do
        tree.new("Part", `P{i}`, flat)
    end
    snap("flat", "Workspace.Flat")
    local kids = flat:GetChildren()
    for i = 1, 150 do
        kids[i]:Destroy()
    end
    tree.new("Part", "Fresh", flat)
    local before = tree.reads
    r = diff("flat")
    local reads = tree.reads - before
    -- the old class fallback read every live child's Name again for each unmatched copy (2 x 150 x 151 reads)
    check("pairing: linear in the children", counts(r) == "+1 -150 >0 ~0" and reads < 15000, reads)
    flat:Destroy()
    checkpointDrop("flat")
end

-- time-slicing: inside one big child too
do
    local big = tree.new("Folder", "BigOne", ws)
    local one = tree.new("Folder", "One", big)
    for i = 1, 40 do
        tree.new("Part", `P{i}`, one)
    end
    CP_SLICE = 0
    local before = tree.waits
    snap("bigone", "Workspace.BigOne")
    check("snapshot: yields inside one big child", tree.waits - before >= 40, tree.waits - before)
    CP_SLICE = 0.008
    big:Destroy()
    checkpointDrop("bigone")
end

-- a shallow snapshot that replaces a deep one says so
do
    snap("same", "Workspace.T")
    r = handlers.diff_workspace({ action = "snapshot", root = "Workspace.T", name = "same" })
    check("a shallow snapshot over a deep one says so", r.ok and has(r.note, 'replaced the deep snapshot "same"') and deepSnaps.same == nil, r.note)
    r = handlers.diff_workspace({ action = "snapshot", root = "Workspace.T", name = "same" })
    check("a shallow one over a shallow one doesn't", r.ok and r.note == nil)
end

-- a snapshot root moved elsewhere: diff and restore say where it is now
do
    local f = fixture("MV")
    snap("mv", "Workspace.MV")
    local holder = tree.new("Folder", "Holder", ws)
    f.T.Parent = holder
    f.p1.Color = BLACK
    r = diff("mv")
    check("moved root: the diff says where the root is now", r.ok and has(r.note, "from Workspace.MV to Workspace.Holder.MV"), r.note)
    r = handlers.instance_restore({ snapshot = "mv", dry_run = true })
    check("moved root: so does the dry run", has(r.note, "from Workspace.MV to Workspace.Holder.MV"), r.note)
    r = handlers.instance_restore({ snapshot = "mv" })
    check("moved root: restore works on it where it is, and says so", r.ok and f.p1.Color == RED and f.T.Parent == holder
        and has(r.note, "from Workspace.MV to Workspace.Holder.MV"), r.note)
    holder:Destroy()
    checkpointDrop("mv")
end

-- addressing (studio-infra-02): restore paths by [n], #id and quoted names; a
-- plain path that matches several fails a restore; snapshot paths carry [n]
do
    local f = fixture("N")
    local rock = tree.new("Part", "Rock", f.T, { Color = RED })
    local dotted = tree.new("Part", "Rock.001", f.T, { Color = RED })
    snap("n", "Workspace.N")
    f.p2.Color = BLACK
    f.p3.Color = BLACK
    rock.Color = BLACK
    dotted.Color = BLACK
    r = handlers.instance_restore({ snapshot = "n", paths = { "Workspace.N.Part[2]" } })
    check("addressing: [n] restores that sibling only", r.ok and f.p2.Color == GREEN and f.p3.Color == BLACK, r.errors and r.errors[1])
    r = handlers.instance_restore({ snapshot = "n", paths = { "#" .. Address.idOf(f.p3) } })
    check("addressing: #id restores its instance", r.ok and f.p3.Color == BLUE, r.errors and r.errors[1])
    r = handlers.instance_restore({ snapshot = "n", paths = { 'Workspace.N["Rock.001"]' } })
    check("addressing: a quoted name with a dot restores that part only", r.ok and dotted.Color == RED and rock.Color == BLACK, r.errors and r.errors[1])
    f.p1.Color = BLACK
    local before = #tree.recordings
    r = Address.run(true, function()
        return handlers.instance_restore({ snapshot = "n", paths = { "Workspace.N.Part" } })
    end)
    check("addressing: a plain path that matches several fails the restore, unchanged", r.code == "ambiguous_path" and r.candidates and #r.candidates == 3
        and f.p1.Color == BLACK and #tree.recordings == before, r.error)
    f.p2:Destroy()
    r = diff("n")
    check("addressing: a deleted sibling shows at its [n] in the snapshot", #r.removed == 1 and r.removed[1].path == "Workspace.N.Part[2]",
        r.removed[1] and r.removed[1].path)
    r = handlers.instance_restore({ snapshot = "n", paths = { 'Workspace.N["Rock.001"]', "Workspace.N.Part[1]" } })
    check("addressing: restore by paths after a delete", r.ok and f.p1.Color == RED and r.recreated == 0, r.errors and r.errors[1])
    f.T:Destroy()
    checkpointDrop("n")

    -- Address.listing: one memo for the paths read inside it, none after it in a write
    local twinA = tree.new("Part", "Twin", ws)
    local twinB = tree.new("Part", "Twin", ws)
    local inside, after
    Address.run(true, function()
        inside = Address.listing(function()
            return pathOf(twinA)
        end)
        twinB:Destroy()
        after = pathOf(twinA)
        return { ok = true }
    end)
    check("addressing: listing's memo ends with it", inside == "Workspace.Twin[1]" and after == "Workspace.Twin", `{inside} / {after}`)
    twinA:Destroy()
    local res = Address.run(true, function()
        return prePlaytestCheckpoint()({ ok = true })
    end)
    check("addressing: the pre-playtest snapshot inside a write", res.ok and res.checkpoint and res.checkpoint.snapshot == "pre-playtest", res.note or res.error)
    checkpointDrop("pre-playtest")

    -- an error that names a live instance is written once the replaced ones are
    -- gone: P's replacement and the Folder P it replaces are twins until then
    local TR = tree.new("Model", "TR", ws)
    local P = tree.new("Model", "P", TR)
    local holder = tree.new("Folder", "Holder", P)
    tree.new("Part", "Gone", holder)
    snap("tr", "Workspace.TR")
    holder.Parent = tree.new("Folder", "P", TR)
    P:Destroy()
    holder:FindFirstChild("Gone"):Destroy()
    tree.refuse(holder, "Children")
    r = handlers.instance_restore({ snapshot = "tr" })
    local all = table.concat(r.errors or {}, " | ")
    check("addressing: a failed re-create names its parent without a passing [n]", r.replaced == 1
        and has(all, "Workspace.TR.P.Holder.Gone: can't put it back under Workspace.TR.P.Holder: "), all)
    TR:Destroy()
    checkpointDrop("tr")

    -- a re-created or replaced node gets back the id it had at snapshot time
    -- (deep checkpoints spec §5)
    local TI = tree.new("Model", "TI", ws)
    local gone = tree.new("Part", "Gone", TI, { Color = RED })
    local cut = tree.new("Part", "Cut", TI)
    local stuck = tree.new("Part", "Stuck", TI, { Color = RED })
    local plain = tree.new("Part", "Plain", TI)
    local idGone, idCut, idStuck = Address.idOf(gone), Address.idOf(cut), Address.idOf(stuck)
    snap("ti", "Workspace.TI")
    gone:Destroy()
    cut.Parent = nil -- as Studio's Delete does: out of the place, not destroyed
    stuck.Color = BLACK
    tree.refuse(stuck, "Color")
    plain:Destroy()
    r = handlers.instance_restore({ snapshot = "ti" })
    local back, cutBack, swap, again = TI:FindFirstChild("Gone"), TI:FindFirstChild("Cut"), TI:FindFirstChild("Stuck"), TI:FindFirstChild("Plain")
    check("addressing: a re-created node gets back its id", r.ok and back ~= nil and Address.ids.resolve(idGone) == back and Address.idOf(back) == idGone,
        r.errors and r.errors[1])
    check("addressing: so does one deleted out of the place", cutBack ~= nil and cutBack ~= cut and Address.ids.resolve(idCut) == cutBack)
    check("addressing: a replaced node gets back its id", r.replaced == 1 and swap ~= stuck and Address.ids.resolve(idStuck) == swap)
    check("addressing: a node with no id at snapshot time gets none", again ~= nil and Address.knownId(again) == nil)
    TI:Destroy()
    checkpointDrop("ti")
end

check("no restore ever undid", not string.find(recordings(), "undo", 1, true), recordings())

print(("%d passed, %d failed"):format(passed, failed))
if failed > 0 then
    error("tests failed")
end
