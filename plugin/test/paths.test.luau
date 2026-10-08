-- Addressing (studio-infra-02) against the Instance tree in mocks.luau: the
-- session-id registry, the read/write ambiguity rule, two paths to one
-- instance, #id and relative references as property values, the ids and
-- duplicate warnings of create/clone/reparent, and resolve_paths. Every
-- command runs through Address.run, as executeCommand runs it.
local passed, failed = 0, 0
local function check(name, cond, detail)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or ""))
    end
end
local function same(a, b)
    if type(a) ~= type(b) then return false end
    if type(a) ~= "table" then return a == b end
    for k, v in pairs(a) do if not same(v, b[k]) then return false end end
    for k in pairs(b) do if a[k] == nil then return false end end
    return true
end
-- Whether any text in `list` contains `needle`.
local function mentions(list, needle)
    for _, s in ipairs(list or {}) do
        if string.find(s, needle, 1, true) then return true end
    end
    return false
end
local function show(list)
    return table.concat(list or {}, " | ")
end

game = newMockTree()
workspace = game:GetService("Workspace")
local ws = workspace
local function make(class, name, parent)
    local inst = Instance.new(class)
    inst.Name = name
    inst.Parent = parent
    return inst
end
local function write(name, payload)
    return Address.run(true, function() return handlers[name](payload) end)
end

-- Registry: mint, resolve, rename/reparent, Destroying, detached, stale.
do
    local box = make("Folder", "Box", ws)
    local a = make("Part", "A", ws)
    local id = Address.idOf(a)
    check("id format: i + base36 + salt from studioId", string.match(id, "^i[0-9a-z]+%-3fa9c1$") ~= nil, id)
    check("id is stable", Address.idOf(a) == id)
    check("id resolves", resolvePath("#" .. id) == a)
    a.Name = "Renamed"
    a.Parent = box
    check("rename and reparent keep the id", resolvePath("#" .. id) == a and Address.idOf(a) == id)
    local handle = make("Part", "Handle", a)
    check("#id then a child path", resolvePath("#" .. id .. ".Handle") == handle)
    local b = make("Part", "B", ws)
    local idB = Address.idOf(b)
    check("ids are distinct", idB ~= id)
    local before = Address.ids.size()
    a:Destroy()
    check("Destroying drops the entry", Address.ids.size() == before - 1, Address.ids.size())
    local inst, code = Address.ids.resolve(id)
    check("a destroyed instance's id: id_detached", inst == nil and code == "id_detached", code)
    b.Parent = nil
    inst, code = Address.ids.resolve(idB)
    check("a detached instance's id: id_detached", inst == nil and code == "id_detached", code)
    b.Parent = ws
    check("found detached, the entry goes; listed again it gets a new id", Address.idOf(b) ~= idB)
    inst, code = Address.ids.resolve("i1-abcdef")
    check("another load's salt: stale_id", inst == nil and code == "stale_id", code)
    inst, code = Address.ids.resolve("izzzz-3fa9c1")
    check("an id never minted: not_found", inst == nil and code == "not_found", code)
    local r = Address.run(false, function()
        return if resolvePath("#i1-abcdef") then { ok = true } else { error = "not found: #i1-abcdef" }
    end)
    check("a stale id in a command: its code and a hint", r.code == "stale_id" and mentions(r.warnings, "#i1-abcdef: stale_id: "), show(r.warnings))
    r = write("instance_set", { items = { { path = "#" .. id, properties = { Transparency = 1 } } } })
    check("a set by a destroyed id writes nothing and says why",
        r.updated == 0 and r.code == "id_detached" and mentions(r.errors, "not found: #" .. id) and mentions(r.warnings, "id_detached"), show(r.warnings))
end

-- The cap: at the cap the registry drops to 90%, detached entries oldest first.
do
    local box = make("Folder", "CapBox", ws)
    local reg = Address.newIdRegistry("abc123", 10)
    local parts, list = {}, {}
    for i = 1, 10 do
        parts[i] = make("Part", "P" .. i, box)
        list[i] = reg.idOf(parts[i])
    end
    check("cap: ten minted", reg.size() == 10 and list[10] == "ia-abc123", list[10])
    parts[7].Parent = nil
    parts[8].Parent = nil
    local extra = make("Part", "P11", box)
    local idExtra = reg.idOf(extra)
    local kept = true
    for _, i in ipairs({ 1, 2, 3, 4, 5, 6, 9, 10 }) do
        kept = kept and reg.resolve(list[i]) == parts[i]
    end
    check("cap: a detached entry went first; every attached id still resolves", kept and reg.size() == 10 and reg.resolve(idExtra) == extra, reg.size())
    local small = Address.newIdRegistry("abc123", 4)
    local first, rest = small.idOf(parts[1]), {}
    for i = 2, 5 do
        rest[i] = small.idOf(parts[i])
    end
    local inst, code = small.resolve(first)
    check("cap with nothing detached: the oldest goes", inst == nil and code == "id_detached" and small.resolve(rest[2]) == parts[2] and small.resolve(rest[5]) == parts[5] and small.size() == 4, code)
    check("cap: a new registry's ids carry its salt", string.match(first, "%-abc123$") ~= nil)
end

-- Rebind: a restore gives a re-created instance the id its old instance had.
do
    local box = make("Folder", "RebindBox", ws)
    local reg = Address.newIdRegistry("abc123", 10)
    local old = make("Part", "Old", box)
    local id = reg.idOf(old)
    local new = make("Part", "Old", box)
    check("rebind: refused while the id's instance is in the place", reg.rebind(id, new) == false and reg.resolve(id) == old)
    old:Destroy()
    check("rebind: known mints none", reg.known(new) == nil and reg.size() == 0, reg.size())
    check("rebind: a gone instance's id moves to the new one", reg.rebind(id, new) and reg.resolve(id) == new and reg.idOf(new) == id
        and reg.known(new) == id and reg.size() == 1, reg.size())
    local other = make("Part", "Other", box)
    local idOther = reg.idOf(other)
    other:Destroy()
    check("rebind: refused for an instance that has an id", reg.rebind(idOther, new) == false and reg.resolve(id) == new)
    check("rebind: refused for an instance outside the place", reg.rebind(idOther, make("Part", "Loose", nil)) == false)
    local spare = make("Part", "Spare", box)
    check("rebind: refused for an id this registry never minted", reg.rebind("i1-zzzzzz", spare) == false and reg.rebind("izz-abc123", spare) == false
        and reg.known(spare) == nil)
    new:Destroy()
    check("rebind: the rebound id goes with its new instance", reg.resolve(id) == nil and reg.size() == 0, reg.size())
    box:Destroy()
end

-- Ambiguity: a write fails with candidates and writes nothing; a read takes the first and warns.
do
    local m = make("Model", "M", ws)
    local p1 = make("Part", "Part", m)
    p1.Position = Vector3.new(1, 2.00004, 3)
    local p2 = make("Part", "Part", m)
    local p3 = make("Part", "Part", m)
    local r = write("instance_set", { items = { { path = "Workspace.M.Part", properties = { Transparency = 0.5 } } } })
    check("a write on an ambiguous path: ambiguous_path", r.code == "ambiguous_path" and r.path == "Workspace.M.Part" and r.updated == nil, r.error)
    check("ambiguous_path says what to do", string.find(r.error or "", "Workspace.M.Part matches 3 instances, so nothing was changed", 1, true) ~= nil and string.find(r.error or "", "#id", 1, true) ~= nil, r.error)
    local c = r.candidates or {}
    check("ambiguous_path lists {path, id, class, position}", #c == 3 and c[1].path == "Workspace.M.Part[1]" and c[3].path == "Workspace.M.Part[3]"
        and c[1].id == Address.idOf(p1) and c[2].id == Address.idOf(p2) and c[1].class == "Part" and same(c[1].position, { 1, 2, 3 }) and r.more == nil)
    check("ambiguous write: nothing written", p1.Transparency == 0 and p2.Transparency == 0 and p3.Transparency == 0)
    r = Address.run(false, function() return { hit = resolvePath("Workspace.M.Part") } end)
    check("a read on the same path: the first match and a warning", r.hit == p1
        and mentions(r.warnings, "3 instances match Workspace.M.Part; used the first, Workspace.M.Part[1]. Pass #id or Name[n] for another"), show(r.warnings))
    r = write("instance_set", { items = { { paths = { "Workspace.M.Part[2]" }, properties = { Transparency = 0.25 } } } })
    check("a write by Name[n] hits that one only", r.updated == 1 and p2.Transparency == 0.25 and p1.Transparency == 0 and p3.Transparency == 0 and r.warnings == nil)
    r = write("instance_set", { items = { { paths = { "#" .. Address.idOf(p3) }, properties = { Transparency = 0.75 } } } })
    check("a write by #id hits that one only", r.updated == 1 and p3.Transparency == 0.75 and p1.Transparency == 0)

    local crowd = make("Folder", "Crowd", ws)
    for _ = 1, 12 do
        make("Part", "Brick", crowd)
    end
    r = write("instance_delete", { paths = { "Workspace.Crowd.Brick" } })
    check("candidates: at most 10, and how many more", r.code == "ambiguous_path" and #r.candidates == 10 and r.more == 2 and #crowd:GetChildren() == 12, r.more)
    r = write("instance_clone", { path = "Workspace.Crowd.Brick" })
    check("clone of an ambiguous source: ambiguous_path", r.code == "ambiguous_path" and #crowd:GetChildren() == 12)
    r = write("instance_create", { items = { { class = "Part", name = "Extra", parent = "Workspace.M.Part" } } })
    check("create under an ambiguous parent: ambiguous_path", r.code == "ambiguous_path" and #p1:GetChildren() == 0)

    local twin = make("Model", "M", ws)
    r = write("instance_set", { items = { { path = "Workspace.M.Part[1]", properties = { Transparency = 1 } } } })
    check("an ambiguous segment in the middle: ambiguous_path", r.code == "ambiguous_path" and string.find(r.error or "", "Workspace.M matches 2 instances", 1, true) ~= nil and p1.Transparency == 0, r.error)
    r = Address.run(false, function() return { hit = resolvePath("Workspace.M.Part[1]") } end)
    check("a read through it: the first M, warned", r.hit == p1 and mentions(r.warnings, "2 instances match Workspace.M; used the first"), show(r.warnings))
    twin:Destroy()
end

-- Two paths to one instance: written once, with a warning.
do
    local box = make("Folder", "Twice", ws)
    local p = make("Part", "Solo", box)
    local id = Address.idOf(p)
    local r = write("instance_set", { items = { { paths = { "Workspace.Twice.Solo", "#" .. id }, properties = { Transparency = 0.5 }, tags_add = { "Seen" } } } })
    check("two paths, one instance: applied once", r.updated == 1 and p.Transparency == 0.5 and r.errors == nil, r.updated)
    check("two paths, one instance: a warning", mentions(r.warnings, `Workspace.Twice.Solo, #{id}: 2 paths reach one instance (Workspace.Twice.Solo), used once`), show(r.warnings))
    r = write("instance_delete", { paths = { "#" .. id, "Workspace.Twice.Solo" } })
    check("delete by two paths: once, with a warning", r.deleted == 1 and r.errors == nil and mentions(r.warnings, "used once"), show(r.errors))
end

-- References: #id as an Instance property value, a path relative to the
-- instance, a descendant by name (ambiguous when two match), Name[n].
do
    local box = make("Folder", "Refs", ws)
    local target = make("Part", "Target", box)
    local holder = make("ObjectValue", "Holder", box)
    local r = write("instance_set", { items = { { path = "Workspace.Refs.Holder", properties = { Value = "#" .. Address.idOf(target) } } } })
    check("#id as an Instance property value", r.updated == 1 and holder.Value == target and r.errors == nil, show(r.errors))
    local car = make("Model", "Car", box)
    local body = make("Part", "Body", car)
    local wheels = make("Folder", "Wheels", car)
    make("Part", "Wheel", wheels)
    local w2 = make("Part", "Wheel", wheels)
    r = write("instance_set", { items = { { path = "Workspace.Refs.Car", properties = { PrimaryPart = "Body" } } } })
    check("a reference relative to the instance", r.updated == 1 and car.PrimaryPart == body, show(r.errors))
    r = write("instance_set", { items = { { path = "Workspace.Refs.Car", properties = { PrimaryPart = "Wheel" } } } })
    check("a descendant name two instances share: ambiguous_path", r.code == "ambiguous_path" and #r.candidates == 2 and car.PrimaryPart == body
        and string.find(r.error or "", "Wheel (inside Workspace.Refs.Car) matches 2", 1, true) ~= nil, r.error)
    r = write("instance_set", { items = { { path = "Workspace.Refs.Car", properties = { PrimaryPart = "Wheels.Wheel[2]" } } } })
    check("a relative reference by Name[n]", r.updated == 1 and car.PrimaryPart == w2, show(r.errors))
    r = write("instance_set", { items = { { path = "Workspace.Refs.Holder", properties = { Value = "Workspace.Refs.Car.Body" } } } })
    check("an absolute reference", r.updated == 1 and holder.Value == body, show(r.errors))
    r = write("instance_create", { items = { { class = "Model", name = "Kart", parent = "Workspace.Refs", properties = { PrimaryPart = "Seat" },
        children = { { class = "Part", name = "Seat" } } } } })
    local kart = resolvePath("Workspace.Refs.Kart")
    check("create: a reference to a child made in the same call", r.ok == true and kart ~= nil and kart.PrimaryPart == kart:FindFirstChild("Seat"), show(r.errors))
end

-- create / clone / reparent: [n] paths, ids, duplicate warnings, nothing renamed.
local trioIds
do
    local r = write("instance_create", { items = {
        { class = "Model", name = "Trio" },
        { class = "Part", name = "Part", parent = "Workspace.Trio" },
        { class = "Part", name = "Part", parent = "Workspace.Trio" },
        { class = "Part", name = "Part", parent = "Workspace.Trio" },
    } })
    trioIds = r.ids
    check("create: [n] on every same-named sibling", same(r.created, { "Workspace.Trio", "Workspace.Trio.Part[1]", "Workspace.Trio.Part[2]", "Workspace.Trio.Part[3]" }), show(r.created))
    check("create: an id per created path", #r.ids == 4 and r.ids[2] ~= r.ids[3] and r.ids[3] ~= r.ids[4] and r.ids[4] ~= r.ids[2])
    check("create: the ids resolve to those paths", resolvePath("#" .. r.ids[3]) == resolvePath("Workspace.Trio.Part[2]"))
    check("create: a duplicate-name warning", mentions(r.warnings, 'Workspace.Trio: 3 children are named "Part"'), show(r.warnings))
    local trio = resolvePath("Workspace.Trio")
    r = write("instance_clone", { path = "Workspace.Trio.Part[1]", pattern = "linear", count = 3, offset = { 0, 0, 5 } })
    check("clone without a name: distinct paths", same(r.paths, { "Workspace.Trio.Part[4]", "Workspace.Trio.Part[5]", "Workspace.Trio.Part[6]" }), show(r.paths))
    check("clone without a name: distinct ids", #r.ids == 3 and r.ids[1] ~= r.ids[2] and r.ids[2] ~= r.ids[3])
    check("clone without a name: a duplicate warning", mentions(r.warnings, 'Workspace.Trio: 6 children are named "Part"'), show(r.warnings))
    check("clone: nothing renamed", #trio:GetChildren() == 6 and resolvePath("Workspace.Trio.Part[6]").Name == "Part")
    r = write("instance_clone", { path = "#" .. trioIds[2], name = "Copy{i}", pattern = "linear", count = 2, offset = { 0, 0, 5 } })
    check("clone with a name: plain paths, no warning", same(r.paths, { "Workspace.Trio.Copy1", "Workspace.Trio.Copy2" }) and r.warnings == nil, show(r.warnings))
    local stray = make("Part", "Part", ws)
    r = write("instance_set", { items = { { path = "#" .. Address.idOf(stray), parent = "Workspace.Trio" } } })
    check("reparent next to same-named siblings: a warning", r.updated == 1 and mentions(r.warnings, 'Workspace.Trio: 7 children are named "Part"'), show(r.warnings))
    r = write("instance_set", { items = { { path = "Workspace.Trio.Copy1", name = "Copy2" } } })
    check("rename onto a sibling's name: a warning", r.updated == 1 and mentions(r.warnings, 'Workspace.Trio: 2 children are named "Copy2"'), show(r.warnings))
    r = write("instance_set", { items = { { path = "Workspace.Trio", properties = { Transparency = 0 } } } })
    check("a set that makes no duplicate: no duplicate warning", r.warnings == nil, show(r.warnings))
end

-- resolve_paths: canonical path and id, or the problem; ambiguity reported, never settled.
do
    local part2 = resolvePath("Workspace.Trio.Part[2]")
    local r = Address.run(false, function()
        return handlers.resolve_paths({ paths = { "Workspace.Trio.Part[2]", "#" .. trioIds[2], "Workspace.Trio.Part", "Workspace.Nope", "#i1-abcdef", "game.Workspace.Trio" } })
    end)
    local out = r.resolved or {}
    check("resolve_paths: a path, its id", out[1].path == "Workspace.Trio.Part[2]" and out[1].id == Address.idOf(part2) and out[1].error == nil)
    check("resolve_paths: an id, its canonical path", out[2].path == "Workspace.Trio.Part[1]" and out[2].id == trioIds[2], out[2].path)
    check("resolve_paths: ambiguity with candidates", out[3].code == "ambiguous_path" and out[3].id == nil and #out[3].candidates == 7, out[3].code)
    check("resolve_paths: not found", out[4].code == "not_found" and out[4].path == "Workspace.Nope" and out[4].error == "not found", out[4].code)
    check("resolve_paths: stale", out[5].code == "stale_id" and string.find(out[5].error, "another plugin load", 1, true) ~= nil, out[5].error)
    check("resolve_paths: game. prefix canonicalised", out[6].path == "Workspace.Trio")
    check("resolve_paths: a read, so no warnings", r.warnings == nil and r.code == nil)
end

-- The pathOf memo: a write's resetMemo, and a stale entry rebuilt.
do
    local box = make("Folder", "Memo", ws)
    local a = make("Part", "Same", box)
    local r = Address.run(false, function()
        local before = pathOf(a)
        make("Part", "Same", box) -- a sibling appears mid-command
        a.Name = "Other"
        return { before = before, after = pathOf(a) }
    end)
    check("memo: a renamed instance's path is rebuilt", r.before == "Workspace.Memo.Same" and r.after == "Workspace.Memo.Other", r.after)
    check("outside a command, pathOf reads the tree", pathOf(a) == "Workspace.Memo.Other")
end

-- The memo in a write: until the handler is done changing the tree, each path
-- reads the tree as it is (a sibling renamed or deleted mid-command).
do
    local box = make("Folder", "Fresh", ws)
    local a = make("Part", "X", box)
    local b = make("Part", "Y", box)
    local p = { make("Part", "P", box), make("Part", "P", box), make("Part", "P", box) }
    local r = Address.run(true, function()
        local before, third = pathOf(a), pathOf(p[3])
        b.Name = "X"
        p[2]:Destroy()
        return { before = before, after = pathOf(a), third = third, thirdAfter = pathOf(p[3]) }
    end)
    check("write: a sibling renamed onto the name gives [n] at once", r.before == "Workspace.Fresh.X" and r.after == "Workspace.Fresh.X[1]", r.after)
    check("write: a sibling deleted renumbers at once", r.third == "Workspace.Fresh.P[3]" and r.thirdAfter == "Workspace.Fresh.P[2]", r.thirdAfter)
end

-- Multi-item writes: every target resolves before the first write; an
-- ambiguity found mid-write says only what is true about what stayed.
do
    local box = make("Folder", "Multi", ws)
    local a = make("Part", "A", box)
    local tw = make("Folder", "Tw", box)
    make("Part", "X", tw)
    make("Part", "X", tw)
    local r = write("instance_set", { items = {
        { path = "Workspace.Multi.A", properties = { Transparency = 0.3 } },
        { path = "Workspace.Multi.Tw.X", properties = { Transparency = 0.7 } },
    } })
    check("multi-item set: an ambiguous 2nd target fails before the 1st is written", r.code == "ambiguous_path" and a.Transparency == 0
        and string.find(r.error or "", "so nothing was changed", 1, true) ~= nil, r.error)
    r = write("instance_create", { items = {
        { class = "Part", name = "New", parent = "Workspace.Multi" },
        { class = "Part", name = "Other", parent = "Workspace.Multi.Tw.X" },
    } })
    check("multi-item create: an ambiguous 2nd parent makes nothing", r.code == "ambiguous_path" and box:FindFirstChild("New") == nil, r.error)
    local car = make("Model", "Car", box)
    local wheels = make("Folder", "Wheels", car)
    make("Part", "Wheel", wheels)
    make("Part", "Wheel", wheels)
    r = write("instance_set", { items = {
        { path = "Workspace.Multi.A", properties = { Transparency = 0.3 } },
        { path = "Workspace.Multi.Car", properties = { PrimaryPart = "Wheel" } },
    } })
    check("no undo recording: an ambiguity found mid-write doesn't claim nothing changed", r.code == "ambiguous_path"
        and string.find(r.error or "", "stays changed", 1, true) ~= nil and string.find(r.error or "", "nothing was changed", 1, true) == nil, r.error)
    -- With a recording the cancel undoes the call; matches the call made go with it.
    local ops = {}
    ChangeHistoryService = {
        TryBeginRecording = function()
            return "rec"
        end,
        FinishRecording = function(_, _id, op)
            table.insert(ops, op.Name)
            local made = ws:FindFirstChild("Fresh2")
            if op.Name == "Cancel" and made then
                made:Destroy() -- what Studio's cancel does to what the call made
            end
        end,
    }
    r = write("instance_set", { items = {
        { path = "Workspace.Multi.A", properties = { Transparency = 0.5 } },
        { path = "Workspace.Multi.Car", properties = { PrimaryPart = "Wheel" } },
    } })
    check("with a recording: cancelled, and nothing was changed", r.code == "ambiguous_path" and ops[1] == "Cancel"
        and string.find(r.error or "", "so nothing was changed", 1, true) ~= nil and #r.candidates == 2, r.error)
    r = write("instance_create", { items = {
        { class = "Model", name = "Fresh2" },
        { class = "Part", name = "Part", parent = "Workspace.Fresh2" },
        { class = "Part", name = "Part", parent = "Workspace.Fresh2" },
        { class = "Folder", name = "Inner", parent = "Workspace.Fresh2.Part" },
    } })
    ChangeHistoryService = nil
    check("candidates the cancel removed are left out", r.code == "ambiguous_path" and ops[2] == "Cancel" and #r.candidates == 0
        and string.find(r.error or "", "Workspace.Fresh2.Part matches 2 instances", 1, true) ~= nil, r.error)
end

-- A handler thread that outlives its command (executeWithTimeout gave up on it)
-- keeps that command's context: it stops at an ambiguous path instead of
-- guessing or failing the command that runs when it wakes.
do
    local box = make("Folder", "Orphan", ws)
    make("Part", "P", box)
    make("Part", "P", box)
    local function late(writes: boolean): thread
        local co
        Address.run(writes, function()
            co = coroutine.create(Address.bind(function()
                coroutine.yield()
                return resolvePath("Workspace.Orphan.P")
            end))
            coroutine.resume(co, {})
            return { error = "timed out", code = "TIMEOUT" }
        end)
        return co
    end
    local orphan = late(true)
    local resumed
    local r = Address.run(true, function()
        resumed = coroutine.resume(orphan)
        return { ok = true }
    end)
    check("a timed-out write's thread stops; the next write's result is its own", resumed == false and r.ok == true and r.code == nil and r.warnings == nil, r.error)
    orphan = late(false)
    r = Address.run(true, function()
        resumed = coroutine.resume(orphan)
        return { ok = true }
    end)
    check("a timed-out read's thread doesn't guess either, and adds no warning", resumed == false and r.ok == true and r.warnings == nil)
    r = Address.run(false, function()
        return { hit = resolvePath("Workspace.Orphan.P") }
    end)
    check("a bound command still reads by its own rule", r.hit ~= nil and mentions(r.warnings, "used the first"))
end

-- create: same-named children built from a spec's `children` are warned about
-- and listed with ids, the only way to tell them apart.
do
    local r = write("instance_create", { items = { { class = "Model", name = "Nest", children = {
        { class = "Part", name = "Part" }, { class = "Part", name = "Part" }, { class = "Part", name = "Part" }, { class = "Part", name = "Lid" },
    } } } })
    check("nested duplicates: listed with [n]", same(r.created, { "Workspace.Nest", "Workspace.Nest.Part[1]", "Workspace.Nest.Part[2]", "Workspace.Nest.Part[3]" }), show(r.created))
    check("nested duplicates: an id each, resolving to them", #r.ids == 4 and resolvePath("#" .. r.ids[3]) == resolvePath("Workspace.Nest.Part[2]") and r.ids[2] ~= r.ids[4])
    check("nested duplicates: warned", mentions(r.warnings, 'Workspace.Nest: 3 children are named "Part"') and r.count == 5, show(r.warnings))
end

-- set: two items that reach one instance are both applied, in order, with a warning; updated counts it once.
do
    local box = make("Folder", "Pair", ws)
    local p = make("Part", "Duo", box)
    local r = write("instance_set", { items = {
        { path = "Workspace.Pair.Duo", properties = { Transparency = 0.5 } },
        { paths = { "#" .. Address.idOf(p) }, properties = { Transparency = 1 } },
    } })
    check("two items, one instance: both applied, counted once, warned", r.updated == 1 and p.Transparency == 1
        and mentions(r.warnings, `Workspace.Pair.Duo, #{Address.idOf(p)}: two items reach one instance (Workspace.Pair.Duo); both were applied, in order`), show(r.warnings))
end

-- #name: a name that starts with # (not an id) is still a name, relative or quoted.
do
    local box = make("Folder", "Hash", ws)
    local car = make("Model", "Car", box)
    local hit = make("Part", "#Hitbox", car)
    local r = write("instance_set", { items = { { path = "Workspace.Hash.Car", properties = { PrimaryPart = "#Hitbox" } } } })
    check("a relative reference to a child named #Hitbox", r.updated == 1 and car.PrimaryPart == hit and r.errors == nil, show(r.errors))
    check("#Hitbox: quoted in its path, which reads back", pathOf(hit) == 'Workspace.Hash.Car["#Hitbox"]' and resolvePath(pathOf(hit)) == hit)
end

-- build scatter weights templates by repeating them: resolveMany keeps repeats when asked.
do
    local box = make("Folder", "Assets", ws)
    local tree = make("Part", "Tree", box)
    local found = resolveMany({ "Workspace.Assets.Tree", "Workspace.Assets.Tree" }, true)
    check("repeats kept for scatter", #found == 2 and found[1] == tree and found[2] == tree)
end

-- script write {parent, name}: the script it replaces is found by name and class; two of them are ambiguous.
do
    local door = make("Model", "Door", ws)
    local s1 = make("Script", "Script", door)
    make("Script", "Script", door)
    local r = Address.run(true, function()
        return { hit = scriptNamed(door, "Script", "Script") }
    end)
    check("two scripts of the name: ambiguous_path, nothing chosen", r.code == "ambiguous_path" and #r.candidates == 2 and r.hit == nil
        and string.find(r.error or "", "Workspace.Door.Script matches 2 instances", 1, true) ~= nil, r.error)
    r = Address.run(false, function()
        return { hit = scriptNamed(door, "Script", "Script") }
    end)
    check("a read takes the first, warned", r.hit == s1 and mentions(r.warnings, "used the first"))
    local lone = make("Model", "Lone", ws)
    make("Folder", "Main", lone)
    local main = make("Script", "Main", lone)
    r = Address.run(true, function()
        return { hit = scriptNamed(lone, "Main", "Script"), none = scriptNamed(lone, "Main", "ModuleScript") }
    end)
    check("the script of the class, past a folder of the name", r.hit == main and r.none == nil and r.code == nil)
end

-- ui: a #id names a sheet; a style write by id never makes a new one.
do
    local design = make("Folder", "Design", game:GetService("ReplicatedStorage"))
    local sheet = make("StyleSheet", "Main", design)
    local r = Address.run(false, function()
        return { hit = findSheet("#" .. Address.idOf(sheet)), miss = findSheet("#" .. Address.idOf(design)), byName = findSheet("Main") }
    end)
    check("findSheet: by #id, by name; an id of something else is no sheet", r.hit == sheet and r.miss == nil and r.byName == sheet)
end

-- ui build: merge `added` paths once the build is done; merge and replace on
-- same-named GUIs are ambiguous; a root built beside one of its name is warned.
do
    local starter = game:GetService("StarterGui")
    local hud = make("ScreenGui", "Hud2", starter)
    local screen = make("Frame", "Screen", hud)
    make("Frame", "Grid", screen)
    local slot = { class = "Frame", name = "Slot" }
    local r = write("ui_build", { mode = "structure", merge = true, tree = { class = "ScreenGui", name = "Hud2", children = {
        { class = "Frame", name = "Grid", children = { slot, slot, slot } } } } })
    check("merge: added paths number every new sibling", same(r.added, { "StarterGui.Hud2.Screen.Grid.Slot[1]", "StarterGui.Hud2.Screen.Grid.Slot[2]", "StarterGui.Hud2.Screen.Grid.Slot[3]" }), show(r.added))
    local d1 = make("ScreenGui", "Dup", starter)
    local d2 = make("ScreenGui", "Dup", starter)
    r = write("ui_build", { tree = { class = "ScreenGui", name = "Dup" }, replace = true })
    check("replace with two GUIs of the name: ambiguous_path, both kept", r.code == "ambiguous_path" and #r.candidates == 2 and d1.Parent == starter and d2.Parent == starter, r.error)
    r = write("ui_build", { mode = "structure", merge = true, tree = { class = "ScreenGui", name = "Dup" } })
    check("merge into one of two GUIs of the name: ambiguous_path", r.code == "ambiguous_path", r.error)
    r = write("ui_build", { mode = "structure", tree = { class = "ScreenGui", name = "Hud2" } })
    check("a GUI built beside one of its name: [n] and a warning", r.created and r.created[1] == "StarterGui.Hud2[2]"
        and mentions(r.warnings, 'StarterGui: 2 children are named "Hud2"'), show(r.warnings))
end

-- ui lint's virtual screens: a clone's node maps back to its original, so its
-- [n] counts the original's siblings (a LocalScript Btn before a Frame Btn).
do
    local hud = make("ScreenGui", "LintHud", game:GetService("StarterGui"))
    local ls = make("LocalScript", "Btn", hud)
    local btn = make("Frame", "Btn", hud)
    local copy = hud:Clone()
    local map = {}
    pairClones(hud, copy, map)
    local kids = copy:GetChildren()
    check("clones map back to originals", map[copy] == hud and map[kids[1]] == ls and map[kids[2]] == btn and pathOf(map[kids[2]]) == "StarterGui.LintHud.Btn[2]")
end

-- animation: a rig's save entry is its own, never another live rig's of the same name.
do
    local rig1 = make("Model", "Rig", ws)
    local rig2 = make("Model", "Rig", ws)
    local e1 = animSaveEntry(rig1)
    local e2 = animSaveEntry(rig2)
    check("same-named rigs get their own entries", e1 ~= e2 and e1.Value == rig1 and e2.Value == rig2 and animSaveEntry(rig1) == e1)
    local old = make("Model", "Old", ws)
    local entry = animSaveEntry(old)
    old:Destroy()
    local again = make("Model", "Old", ws)
    check("an entry whose rig is gone goes to a new rig of its name", animSaveEntry(again) == entry and entry.Value == again)
    rig1:Destroy()
    rig2:Destroy()
end

-- audio create: sound paths once every sound is in, and a duplicate warning.
do
    make("Part", "Floor", ws)
    local step = { sound_id = 123456, name = "Footstep", parent = "Workspace.Floor" }
    local r = write("audio_create", { items = { step, step, step } })
    local paths = {}
    for _, s in ipairs(r.sounds or {}) do
        table.insert(paths, s.path)
    end
    check("audio create: [n] on every sound made", same(paths, { "Workspace.Floor.Footstep[1]", "Workspace.Floor.Footstep[2]", "Workspace.Floor.Footstep[3]" }), show(paths))
    check("audio create: a duplicate warning", mentions(r.warnings, 'Workspace.Floor: 3 children are named "Footstep"'), show(r.warnings))
end

-- The UI kit: its paths are pathOf's; a root it replaces or rethemes must be
-- the only one of its name; kit check lints the GUI the path names.
do
    local starter = game:GetService("StarterGui")
    local function kitGui(name: string): Instance
        local sg = make("ScreenGui", name, starter)
        sg:SetAttribute("GaxiaKit", "Panel/1")
        sg:SetAttribute("GaxiaKit_Spec", "{}")
        local screen = make("Frame", "Screen", sg)
        screen:SetAttribute("GaxiaKit", "Panel/1")
        return sg
    end
    local shop1, shop2 = kitGui("Shop"), kitGui("Shop")
    make("Frame", "Extra", shop2:FindFirstChild("Screen"))
    local nodes = {
        { id = "Shop", class = "ScreenGui", name = "Shop", attrs = { GaxiaKit = "Panel/1", GaxiaKit_Spec = "{}" } },
        { id = "Shop.Screen", parent = "Shop", class = "Frame", name = "Screen", attrs = { GaxiaKit = "Panel/1" } },
    }
    local linted = {}
    handlers.ui_lint = function(p)
        local sg = resolvePath(p.path)
        table.insert(linted, sg)
        return { ok = true, issues = { { issue = "text_overflow", path = pathOf(sg) .. ".Screen", detail = "too long" } } }
    end
    kitAsleep = function()
        return false
    end
    local r = Address.run(false, function()
        return handlers.kit_check({ paths = { "StarterGui.Shop[2]" } })
    end)
    check("kit check lints the GUI the path names", #linted == 1 and linted[1] == shop2 and r.checked == 2
        and r.screen[1].path == "StarterGui.Shop[2].Screen", r.screen and r.screen[1] and r.screen[1].path)
    linted = {}
    Address.run(false, function()
        return handlers.kit_check({ paths = { "#" .. Address.idOf(shop2) } })
    end)
    check("kit check by #id", #linted == 1 and linted[1] == shop2)
    linted = {}
    Address.run(false, function()
        return handlers.kit_check({})
    end)
    check("kit check of everything lints each GUI once", #linted >= 2 and table.find(linted, shop1) ~= nil and table.find(linted, shop2) ~= nil)
    r = write("kit_retheme", { theme = "candy-night", root = { container = "StarterGui", name = "Shop", nodes = nodes } })
    check("retheme with two roots of the name: ambiguous_path, both untouched", r.code == "ambiguous_path" and #r.candidates == 2
        and shop1.Parent == starter and shop2.Parent == starter and shop2:FindFirstChild("Screen"):FindFirstChild("Extra") ~= nil, r.error)
    r = write("kit_build", { theme = "candy-night", roots = { { container = "StarterGui", name = "Shop", replace = true, nodes = nodes } } })
    check("build replace with two roots of the name: ambiguous_path, nothing built", r.code == "ambiguous_path" and shop1.Parent == starter and shop2.Parent == starter, r.error)
    shop1:Destroy()
    -- A hand-added Btn beside the kit's Btn: the retheme carries the added one over, by its [n].
    local screen2 = shop2:FindFirstChild("Screen") :: Instance
    make("Frame", "Btn", screen2):SetAttribute("GaxiaKit", "Panel/1")
    local hand = make("Frame", "Btn", screen2)
    local withBtn = table.clone(nodes)
    table.insert(withBtn, { id = "Shop.Screen.Btn", parent = "Shop.Screen", class = "Frame", name = "Btn", attrs = { GaxiaKit = "Panel/1" } })
    r = write("kit_retheme", { theme = "candy-night", root = { container = "StarterGui", name = "Shop", nodes = withBtn } })
    local now = starter:FindFirstChild("Shop")
    check("retheme carries the hand-added Btn[2] over, not the kit's Btn", r.ok == true and now ~= shop2 and hand.Parent == now:FindFirstChild("Screen")
        and same(r.made, { "StarterGui.Shop" }), r.error)
    -- A world GUI on the 2nd of two same-named models: the container path carries [n].
    local g1, g2 = make("Model", "Guard", ws), make("Model", "Guard", ws)
    make("Part", "Head", g1)
    local head2 = make("Part", "Head", g2)
    check("kit paths are pathOf's", kitPathOf(head2) == "Workspace.Guard[2].Head")
    r = write("kit_build", { theme = "candy-night", roots = { { container = kitPathOf(head2), name = "Nameplate", nodes = {
        { id = "Nameplate", class = "Folder", name = "Nameplate", attrs = { GaxiaKit = "Nameplate/1" } } } } } })
    check("kit build on Workspace.Guard[2].Head lands there", r.ok == true and same(r.made, { "Workspace.Guard[2].Head.Nameplate" }) and head2:FindFirstChild("Nameplate") ~= nil, r.error)
end

-- explore and build group: the results that list instances carry ids that resolve back.
do
    local box = make("Folder", "Listed", ws)
    make("Part", "Item", box)
    local b = make("Part", "Item", box)
    local r = Address.run(false, function()
        return handlers.find({ root = "Workspace.Listed", name = "Item", match = "exact" })
    end)
    check("find: ids", #r.results == 2 and r.results[2].path == "Workspace.Listed.Item[2]" and resolvePath("#" .. r.results[2].id) == b)
    r = Address.run(false, function()
        return handlers.get_tree({ path = "Workspace.Listed", depth = 1 })
    end)
    local ids = {}
    for id in string.gmatch(r.tree or "", "#(i%w+%-%w+)") do
        table.insert(ids, id)
    end
    check("tree: an id on each line", #ids == 3 and resolvePath("#" .. ids[3]) == b, r.tree)
    local o1, o2 = make("ObjectValue", "Link", box), make("ObjectValue", "Link", box)
    r = Address.run(false, function()
        return handlers.inspect({ paths = { "Workspace.Listed.Link[2]" }, properties = { "Value" } })
    end)
    check("inspect: an id", r.items[1].path == "Workspace.Listed.Link[2]" and resolvePath("#" .. r.items[1].id) == o2)
    Selection = {
        Get = function()
            return { o1 }
        end,
    }
    r = Address.run(false, function()
        return handlers.get_selection({})
    end)
    Selection = nil
    check("selection: an id", r.selection[1].path == "Workspace.Listed.Link[1]" and resolvePath("#" .. r.selection[1].id) == o1)
    r = write("build_group", { paths = { "Workspace.Listed.Item[1]" }, name = "Grp", class = "Folder" })
    check("build group: an id", r.path == "Workspace.Listed.Grp" and resolvePath("#" .. r.id) == box:FindFirstChild("Grp"), r.error)
    r = write("instance_set", { items = { { path = "Workspace.Listed.Item", properties = { Transparency = 0.5 } } } })
    check("a write result lists no ids of its own", r.ids == nil and r.updated == 1)
end

-- executeCommand's read/write rule comes from one table.
check("read-only table: reads", READ_ONLY_COMMANDS.find and READ_ONLY_COMMANDS.get_tree and READ_ONLY_COMMANDS.inspect and READ_ONLY_COMMANDS.get_selection and READ_ONLY_COMMANDS.resolve_paths
    and READ_ONLY_COMMANDS.anim_joints and READ_ONLY_COMMANDS.vfx_emit and READ_ONLY_COMMANDS.audio_preview)
check("read-only table: writes are absent", not READ_ONLY_COMMANDS.instance_set and not READ_ONLY_COMMANDS.instance_delete and not READ_ONLY_COMMANDS.instance_create
    and not READ_ONLY_COMMANDS.script_write and not READ_ONLY_COMMANDS.ui_build)
check("read-only table: the vetting collect is strict", not READ_ONLY_COMMANDS.asset_collect and not READ_ONLY_COMMANDS.anim_preview)

print(("%d passed, %d failed"):format(passed, failed))
if failed > 0 then error("tests failed") end
