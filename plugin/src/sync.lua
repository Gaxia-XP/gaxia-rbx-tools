-- ---------------------------------------------------------------------------
-- Studio sync (script sync / sync_pull / sync_status / sync_release): the
-- server works out what differs between a Rojo-layout checkout, its base in
-- git and the place (server/lib/luau/studio-sync.mjs); these handlers report what
-- the place has (sync_scan, sync_read) and apply the changes (sync_apply).
-- Every write first checks that Studio still holds what the server planned
-- against, and skips the item when it doesn't: a sync never replaces or
-- removes work someone did in Studio. ServerStorage.__GaxiaSync (a
-- StringValue saved with the place) records which checkout and commit the
-- place holds and who holds it.
-- ---------------------------------------------------------------------------
do
    local SYNC_RECORD = "__GaxiaSync"
    local SYNC_SCRIPT_CLASSES = { Script = true, LocalScript = true, ModuleScript = true }
    -- The sync contract sync_scan answers with: the server refuses to plan
    -- on any other (an older plugin's answer would give a wrong result).
    local SYNC_PROTO = 2

    local function syncRecordValue(): StringValue?
        local found = game:GetService("ServerStorage"):FindFirstChild(SYNC_RECORD)
        return if found and found:IsA("StringValue") then found else nil
    end

    -- A StringValue holds under 200,000 characters and a project's file hashes
    -- weigh more, so the JSON is cut into SYNC_CHUNK pieces: the first in the
    -- record's Value, the rest in child StringValues named 2, 3, ...
    local SYNC_CHUNK = 190000

    local function syncRecord(): any
        local value = syncRecordValue()
        if not value then
            return nil
        end
        local parts = { value.Value }
        local i = 2
        while true do
            local part = value:FindFirstChild(tostring(i))
            if not (part and part:IsA("StringValue")) then
                break
            end
            table.insert(parts, part.Value)
            i += 1
        end
        local ok, decoded = pcall(function()
            return HttpService:JSONDecode(table.concat(parts))
        end)
        return if ok and type(decoded) == "table" then decoded else nil
    end

    local function writeSyncRecord(record: any)
        local value = syncRecordValue()
        if not value then
            local made = Instance.new("StringValue")
            made.Name = SYNC_RECORD
            made.Parent = game:GetService("ServerStorage")
            value = made
        end
        local holder = value :: StringValue
        local json = HttpService:JSONEncode(record)
        -- Cut on character boundaries: never before a UTF-8 continuation byte.
        local pieces = {}
        local start = 1
        while start <= #json do
            local stop = math.min(start + SYNC_CHUNK - 1, #json)
            while stop < #json and stop > start do
                local nextByte = string.byte(json, stop + 1)
                if nextByte < 0x80 or nextByte >= 0xC0 then
                    break
                end
                stop -= 1
            end
            table.insert(pieces, string.sub(json, start, stop))
            start = stop + 1
        end
        local count = math.max(1, #pieces)
        holder.Value = pieces[1] or ""
        for i = 2, count do
            local part = holder:FindFirstChild(tostring(i))
            if not (part and part:IsA("StringValue")) then
                local made = Instance.new("StringValue")
                made.Name = tostring(i)
                made.Parent = holder
                part = made
            end
            (part :: StringValue).Value = pieces[i]
        end
        local extra = count + 1
        while holder:FindFirstChild(tostring(extra)) do
            (holder:FindFirstChild(tostring(extra)) :: Instance).Parent = nil
            extra += 1
        end
    end

    -- Hex of the first 8 bytes of the sha256 of `buf`: the 16-hex form the
    -- server's hashes have too.
    local function syncDigest(buf: buffer): string
        local digest = game:GetService("EncodingService"):ComputeBufferHash(buf, Enum.HashAlgorithm.Sha256)
        local hex = table.create(8)
        for i = 0, 7 do
            hex[i + 1] = string.format("%02x", buffer.readu8(digest, i))
        end
        return table.concat(hex)
    end

    -- A script's identity: its class, then its text with LF line ends and no
    -- BOM. The server hashes a file the same way: hashText(class + "\0" + source).
    local function syncScriptHash(class: string, source: string): string
        local normal = lfText(source)
        if string.sub(normal, 1, 3) == "\239\187\191" then
            normal = string.sub(normal, 4)
        end
        return syncDigest(buffer.fromstring(class .. "\0" .. normal))
    end

    -- The hash Studio's script `inst` has now, or nil when it isn't a script or
    -- its text can't be read (never the hash of "": that would match an empty file).
    local function syncCurrentScriptHash(inst: Instance): string?
        if not inst:IsA("LuaSourceContainer") then
            return nil
        end
        local source = readScriptSource(inst)
        return if source then syncScriptHash(inst.ClassName, source) else nil
    end

    -- A meta value's hash: typeof and tostring, so a NumberSequence hashes by
    -- the text Studio gives it. Nil for nil (an attribute that isn't there).
    local function syncValueHash(v: any): string?
        if v == nil then
            return nil
        end
        return syncDigest(buffer.fromstring(typeof(v) .. ":" .. tostring(v)))
    end

    local function syncNames(inst: Instance): { string }
        local names = {}
        local node: Instance? = inst
        while node and node ~= game do
            table.insert(names, 1, node.Name)
            node = node.Parent
        end
        return names
    end

    local function syncKey(names: { string }): string
        return table.concat(names, "\31")
    end

    -- The reference properties checked for links into a subtree from outside it,
    -- and digested by a model's fingerprint when they point out of the model;
    -- the third entry is the class such a property can point at.
    local SYNC_REF_PROPS: { { any } } = {
        { "ObjectValue", { "Value" }, "Instance" },
        { "JointInstance", { "Part0", "Part1" }, "BasePart" },
        { "WeldConstraint", { "Part0", "Part1" }, "BasePart" },
        { "Constraint", { "Attachment0", "Attachment1" }, "Attachment" },
        { "Beam", { "Attachment0", "Attachment1" }, "Attachment" },
        { "Trail", { "Attachment0", "Attachment1" }, "Attachment" },
        { "Model", { "PrimaryPart" }, "BasePart" },
    }

    -- True when `from`'s reference property `prop` can point at `to`, by
    -- SYNC_REF_PROPS: a re-point the engine would refuse (a Weld's Part1 at a
    -- Folder) is found before anything is swapped. False for a property the
    -- list doesn't name.
    local function syncRefFits(from: Instance, prop: string, to: Instance): boolean
        for _, spec in SYNC_REF_PROPS do
            if from:IsA(spec[1]) and table.find(spec[2], prop) then
                return to:IsA(spec[3])
            end
        end
        return false
    end

    -- The first script in `root` (it or a descendant) whose editor text
    -- differs from its Source: typing that hasn't reached Source, or a draft.
    -- A rebuild takes the old copy out by its Source, so that text would go
    -- with it; one whose Source can't be read counts too. Nil when none.
    local function syncUnsavedScript(root: Instance): Instance?
        local list = root:GetDescendants()
        table.insert(list, 1, root)
        for _, d in list do
            if not d:IsA("LuaSourceContainer") then
                continue
            end
            local okEditor, editor = pcall(function()
                return ScriptEditorService:GetEditorSource(d :: any)
            end)
            local okSource, source = readProp(d, "Source")
            if okEditor and type(editor) == "string" and not (okSource and type(source) == "string" and lfText(source) == lfText(editor)) then
                return d
            end
        end
        return nil
    end

    -- True when `from`'s Rojo_Target_<prop> names `to`'s Rojo_Id: the link a
    -- checkout's files declare (Rojo builds it, the sync sets it), not one set by hand.
    local function syncRojoRef(from: Instance, prop: string, to: Instance): boolean
        local id = from:GetAttribute("Rojo_Target_" .. prop)
        return type(id) == "string" and to:GetAttribute("Rojo_Id") == id
    end

    -- A model's fingerprint, and the bytes of SerializeInstancesAsync({inst}).
    -- Those bytes write a reference to an instance outside `inst` as nil, so
    -- each one is digested too, by where it points ("<index>.<relative
    -- path>.<prop>=<full path>"); with none, the fingerprint is the bytes'
    -- digest alone. The third value counts the outside references that aren't
    -- Rojo links (a file can't hold those). Nil when it can't be serialised:
    -- callers treat that as changed.
    local function syncFingerprint(inst: Instance): (string?, buffer?, number?)
        local ok, buf = pcall(function()
            return SerializationService:SerializeInstancesAsync({ inst })
        end)
        if not ok or typeof(buf) ~= "buffer" then
            return nil, nil, nil
        end
        local refs = {}
        local unmanaged = 0
        local depth = #syncNames(inst)
        local list = inst:GetDescendants()
        table.insert(list, 1, inst)
        for i, d in list do
            for _, spec in SYNC_REF_PROPS do
                if not d:IsA(spec[1]) then
                    continue
                end
                for _, prop in spec[2] do
                    local okRead, target = readProp(d, prop)
                    if not okRead or typeof(target) ~= "Instance" or target == inst or target:IsDescendantOf(inst) then
                        continue
                    end
                    local rel = table.concat(syncNames(d), "\31", depth + 1)
                    local at = if target:IsDescendantOf(game) then syncKey(syncNames(target)) else "\0detached"
                    table.insert(refs, `{i}\31{rel}.{prop}={at}`)
                    if not syncRojoRef(d, prop, target) then
                        unmanaged += 1
                    end
                end
            end
        end
        if #refs == 0 then
            return syncDigest(buf), buf, 0
        end
        table.sort(refs)
        return syncDigest(buffer.fromstring(buffer.tostring(buf) .. "\0" .. table.concat(refs, "\n"))), buf, unmanaged
    end

    -- The instance at `names` (a service first), or nil and why: "missing", or
    -- "duplicate" when a name on the way is shared by siblings, so the path
    -- can't say which instance it means. With `folders`, a missing ancestor i
    -- that folders[i] allows is made as a Folder.
    local function syncFind(names: { string }, depth: number, folders: { boolean }?): (Instance?, string?)
        local node: Instance = game
        for i = 1, depth do
            local child: Instance? = nil
            if i == 1 then
                local ok, svc = pcall(function()
                    return game:GetService(names[1] :: any)
                end)
                child = if ok then svc else nil
            end
            if not child then
                local count = 0
                for _, c in node:GetChildren() do
                    if c.Name == names[i] then
                        count += 1
                        child = c
                    end
                end
                if count > 1 then
                    return nil, "duplicate"
                end
            end
            if not child then
                if not (folders and folders[i]) then
                    return nil, "missing"
                end
                local made = Instance.new("Folder")
                made.Name = names[i]
                made.Parent = node
                child = made
            end
            node = child :: Instance
        end
        return node, nil
    end

    -- True when `inst` or an ancestor below its service shares its name with a
    -- sibling. `counts` caches each parent's name counts for one scan.
    local function syncAmbiguous(inst: Instance, counts: { [Instance]: { [string]: number } }): boolean
        local node = inst
        while node.Parent and node.Parent ~= game do
            local parent = node.Parent :: Instance
            local names = counts[parent]
            if not names then
                local made: { [string]: number } = {}
                for _, c in parent:GetChildren() do
                    made[c.Name] = (made[c.Name] or 0) + 1
                end
                counts[parent] = made
                names = made
            end
            if (names[node.Name] or 0) > 1 then
                return true
            end
            node = parent
        end
        return false
    end

    -- True when `inst`'s descendants are exactly `expected` ({path, class}
    -- entries; nil means none), counted as a multiset.
    local function syncSameDesc(inst: Instance, expected: any): boolean
        local want: { [string]: number } = {}
        local n = 0
        for _, e in (if type(expected) == "table" then expected else {}) :: { any } do
            if type(e) ~= "table" or type(e.path) ~= "table" then
                return false
            end
            local key = syncKey(e.path) .. "\0" .. tostring(e.class)
            want[key] = (want[key] or 0) + 1
            n += 1
        end
        local list = inst:GetDescendants()
        if #list ~= n then
            return false
        end
        for _, d in list do
            local key = syncKey(syncNames(d)) .. "\0" .. d.ClassName
            local left = want[key] or 0
            if left == 0 then
                return false
            end
            want[key] = left - 1
        end
        return true
    end

    -- True when `inst` has a CollectionService tag or an attribute that isn't Rojo's own.
    local function syncMarked(inst: Instance): boolean
        if #inst:GetTags() > 0 then
            return true
        end
        for name in inst:GetAttributes() do
            if string.sub(name, 1, 5) ~= "Rojo_" then
                return true
            end
        end
        return false
    end

    -- The properties of `inst` that only the engine ever sets and the place's
    -- file never holds, such as Sound.IsLoaded and TimeLength once the audio
    -- loads, or a GuiObject's AbsoluteSize and TextBounds after layout: their
    -- Changed is not a Studio edit. A fixed list, on purpose: reflection's
    -- "not saved, not writable" also covers properties a person can set in the
    -- Properties panel (MeshPart CollisionFidelity, FluidFidelity), so it can't
    -- tell. Anything not listed counts as an edit (fails closed).
    local syncEngineSet: { [string]: { [string]: boolean } } = {}
    local function syncEngineProps(inst: Instance): { [string]: boolean }
        local known = syncEngineSet[inst.ClassName]
        if known then
            return known
        end
        local list: { [string]: { string } } = {
            Sound = { "IsLoaded", "TimeLength", "IsPlaying", "IsPaused", "PlaybackLoudness" },
            GuiBase2d = { "AbsoluteSize", "AbsolutePosition", "AbsoluteRotation" },
            TextLabel = { "TextBounds", "TextFits", "ContentText" },
            TextButton = { "TextBounds", "TextFits", "ContentText" },
            TextBox = { "TextBounds", "TextFits", "ContentText" },
            UIGridStyleLayout = { "AbsoluteContentSize" },
            ScrollingFrame = { "AbsoluteCanvasSize", "AbsoluteWindowSize" },
            Humanoid = { "FloorMaterial" },
        }
        local made: { [string]: boolean } = {}
        for class, names in list do
            if inst:IsA(class) then
                for _, name in names do
                    made[name] = true
                end
            end
        end
        syncEngineSet[inst.ClassName] = made
        return made
    end

    -- Watches `root`'s subtree from now on: a property or attribute of it or a
    -- descendant changing, or a descendant added or taken out. Tags have no
    -- signal, so they are compared when it stops. A property only the engine
    -- sets (syncEngineProps) doesn't count. The returned function stops the
    -- watch and says whether anything changed. A check that yields
    -- (syncFingerprint) reads the place as it was then: a watch started before
    -- it and read with no yield before the write sees what changed since.
    local function syncWatch(root: Instance): () -> boolean
        local dirty = false
        local conns: { RBXScriptConnection } = {}
        local tags: { [Instance]: string } = {}
        local function mark()
            dirty = true
        end
        local function tagsOf(inst: Instance): string
            local list = inst:GetTags()
            table.sort(list)
            return table.concat(list, "\31")
        end
        local list = root:GetDescendants()
        table.insert(list, 1, root)
        for _, inst in list do
            -- A value object's Changed passes its new value, not a property name.
            local engine = if inst:IsA("ValueBase") then {} else syncEngineProps(inst)
            table.insert(conns, inst.Changed:Connect(function(prop: any)
                if not engine[prop] then
                    dirty = true
                end
            end))
            table.insert(conns, inst.AttributeChanged:Connect(mark))
            tags[inst] = tagsOf(inst)
        end
        table.insert(conns, root.DescendantAdded:Connect(mark))
        table.insert(conns, root.DescendantRemoving:Connect(mark))
        return function(): boolean
            for _, c in conns do
                c:Disconnect()
            end
            table.clear(conns)
            for inst, t in tags do
                dirty = dirty or tagsOf(inst) ~= t
            end
            table.clear(tags)
            return dirty
        end
    end

    -- Value hashes of the properties a meta lists ("p:<name>") and of every
    -- non-Rojo_ attribute ("a:<name>"), and each property's typeof (so the
    -- server knows a file string is a string there, not an enum). A property
    -- that can't be read, or is nil, has no entry.
    local function syncMetaValues(inst: Instance, props: any): ({ [string]: string }, { [string]: string })
        local values: { [string]: string } = {}
        local types: { [string]: string } = {}
        for _, name in (if type(props) == "table" then props else {}) :: { any } do
            local ok, v = readProp(inst, tostring(name))
            local h = if ok then syncValueHash(v) else nil
            if h then
                values["p:" .. tostring(name)] = h
                types["p:" .. tostring(name)] = typeof(v)
            end
        end
        for name, v in inst:GetAttributes() do
            local h = syncValueHash(v)
            if h and string.sub(name, 1, 5) ~= "Rojo_" then
                values["a:" .. name] = h
            end
        end
        return values, types
    end

    -- For each root, the SYNC_REF_PROPS references from instances outside it
    -- that point into it ({from, property, to, rojo} by path, and fromInst and
    -- toInst), in one pass over the place.
    local function syncOutsideRefs(roots: { Instance }): { [Instance]: { any } }
        local out: { [Instance]: { any } } = {}
        for _, r in roots do
            out[r] = {}
        end
        for _, d in game:GetDescendants() do
            for _, spec in SYNC_REF_PROPS do
                if not d:IsA(spec[1]) then
                    continue
                end
                for _, prop in spec[2] do
                    local ok, target = readProp(d, prop)
                    if not ok or typeof(target) ~= "Instance" then
                        continue
                    end
                    local node: Instance? = target
                    while node do
                        local list = out[node]
                        if list and d ~= node and not d:IsDescendantOf(node) then
                            table.insert(list, {
                                from = syncNames(d),
                                property = prop,
                                to = syncNames(target),
                                rojo = syncRojoRef(d, prop, target),
                                fromInst = d,
                                toInst = target,
                            })
                        end
                        node = node.Parent
                    end
                end
            end
        end
        return out
    end

    -- What a script replace keeps from the old instance besides its children:
    -- attributes, tags, and Enabled and RunContext where both classes have them.
    local function syncCarry(old: Instance, made: Instance)
        for name, v in old:GetAttributes() do
            made:SetAttribute(name, v)
        end
        for _, tag in old:GetTags() do
            made:AddTag(tag)
        end
        for _, prop in { "Enabled", "RunContext" } do
            local ok, v = readProp(old, prop)
            if ok then
                pcall(function()
                    (made :: any)[prop] = v
                end)
            end
        end
    end

    local function syncLabel(names: { string }): string
        return table.concat(names, ".")
    end

    -- Takes `inst` out of the place so the call's undo step can put it back
    -- (Destroy can't be undone).
    local function syncDetach(inst: Instance)
        inst.Parent = nil
    end

    -- Rojo builds a file alone, so a reference to an instance outside it
    -- arrives as the attribute Rojo_Target_<Property> = <id>, and the place
    -- marks its instances with Rojo_Id. Sets those properties, as `rojo serve`
    -- would have, and says whether any changed. `index` is built once per
    -- call, on first need. A models call records in `links` what each such
    -- property holds once it is done (false for nil); the relink (`guard`)
    -- sets a property only while it still holds that, and lists the others
    -- in `refused`: a reference someone set since is never overwritten.
    type SyncLinkState = {
        index: { [string]: Instance }?,
        links: { [Instance]: { [string]: any } }?,
        guard: boolean?,
        refused: { string }?,
    }
    local function syncLinkRefs(root: Instance, state: SyncLinkState): boolean
        local changed = false
        local function link(inst: Instance)
            for name, id in inst:GetAttributes() do
                if string.sub(name, 1, 12) ~= "Rojo_Target_" or type(id) ~= "string" then
                    continue
                end
                if not state.index then
                    local index: { [string]: Instance } = {}
                    for _, d in game:GetDescendants() do
                        local ok, rid = pcall(d.GetAttribute, d, "Rojo_Id")
                        if ok and type(rid) == "string" then
                            index[rid] = d
                        end
                    end
                    state.index = index
                end
                local target = (state.index :: { [string]: Instance })[id]
                local prop = string.sub(name, 13)
                local links = state.links
                pcall(function()
                    local now = (inst :: any)[prop]
                    if target and now ~= target then
                        if state.guard then
                            local held = if links and links[inst] then links[inst][prop] else nil
                            if held == nil or held ~= (if now == nil then false else now) then
                                table.insert(state.refused :: { string }, syncLabel(syncNames(inst)) .. "." .. prop)
                                return
                            end
                        end
                        (inst :: any)[prop] = target
                        now = target
                        changed = true
                    end
                    if links and not state.guard then
                        local held = links[inst] or {}
                        held[prop] = if now == nil then false else now
                        links[inst] = held
                    end
                end)
            end
        end
        link(root)
        for _, d in root:GetDescendants() do
            link(d)
        end
        return changed
    end

    -- What the place has: the scripts in `services` (class-and-source hashes),
    -- fingerprints of `models`, value hashes of `metas` ({path, props}), and
    -- for `inspect` paths (delete and replace candidates) their descendants,
    -- whether they carry Studio state, and references into them from outside.
    handlers.sync_scan = function(payload)
        local record = syncRecord()
        if payload.record_only == true then
            return { ok = true, record = record, sync_proto = SYNC_PROTO }
        end
        local duplicates: { any } = {}
        local dupSeen: { [string]: boolean } = {}
        local function noteDuplicate(names: { string })
            local key = syncKey(names)
            if not dupSeen[key] then
                dupSeen[key] = true
                table.insert(duplicates, names)
            end
        end
        local missing: { any } = {}
        -- The instance at a requested model or meta path, or nil once noted missing or duplicate.
        local function requested(names: { string }): Instance?
            local inst, why = syncFind(names, #names)
            if why == "duplicate" then
                noteDuplicate(names)
            elseif not inst then
                table.insert(missing, names)
            end
            return inst
        end

        local scripts: { any } = {}
        local counts: { [Instance]: { [string]: number } } = {}
        for _, serviceName in payload.services or {} do
            local ok, service = pcall(function()
                return game:GetService(serviceName)
            end)
            if not ok or not service then
                continue
            end
            for _, d in service:GetDescendants() do
                if not SYNC_SCRIPT_CLASSES[d.ClassName] then
                    continue
                end
                local names = syncNames(d)
                if syncAmbiguous(d, counts) then
                    -- Listed once, unreadable: no copy speaks for the path.
                    if not dupSeen[syncKey(names)] then
                        table.insert(scripts, { path = names, class = d.ClassName, unreadable = true, duplicate = true })
                    end
                    noteDuplicate(names)
                    continue
                end
                local source = readScriptSource(d)
                if source then
                    table.insert(scripts, { path = names, class = d.ClassName, hash = syncScriptHash(d.ClassName, source) })
                else
                    table.insert(scripts, { path = names, class = d.ClassName, unreadable = true })
                end
            end
        end

        local modelFps: { any } = {}
        for _, names in payload.models or {} do
            local inst = requested(names)
            if inst then
                local fp = syncFingerprint(inst)
                table.insert(modelFps, if fp then { path = names, fp = fp } else { path = names, unreadable = true })
            end
        end

        local metaValues: { any } = {}
        for _, meta in payload.metas or {} do
            local inst = requested(meta.path)
            if inst then
                local values, types = syncMetaValues(inst, meta.props)
                table.insert(metaValues, { path = meta.path, values = values, types = types })
            end
        end

        local inspect: { any } = {}
        local roots: { Instance } = {}
        local rooted: { { entry: any, inst: Instance } } = {}
        for _, names in payload.inspect or {} do
            local inst, why = syncFind(names, #names)
            if why == "duplicate" then
                -- No copy can be checked: reads as carrying state, so nothing deletes it.
                noteDuplicate(names)
                table.insert(inspect, { path = names, exists = true, duplicate = true, state = true })
            elseif not inst then
                table.insert(inspect, { path = names, exists = false })
            else
                local found = inst :: Instance
                local descendants = {}
                local state = syncMarked(found)
                for _, d in found:GetDescendants() do
                    table.insert(descendants, { path = syncNames(d), class = d.ClassName })
                    state = state or syncMarked(d)
                end
                local entry = { path = names, exists = true, class = found.ClassName, descendants = descendants, state = state }
                table.insert(inspect, entry)
                table.insert(roots, found)
                table.insert(rooted, { entry = entry, inst = found })
            end
        end
        if #roots > 0 then
            local refs = syncOutsideRefs(roots)
            for _, r in rooted do
                local list = {}
                for _, e in refs[r.inst] do
                    table.insert(list, { from = e.from, property = e.property, to = e.to, rojo = e.rojo })
                end
                r.entry.refs = list
            end
        end

        return {
            ok = true,
            sync_proto = SYNC_PROTO,
            record = record,
            scripts = scripts,
            duplicates = duplicates,
            missing = missing,
            model_fps = modelFps,
            meta_values = metaValues,
            inspect = inspect,
        }
    end

    -- Script sources and serialised models (base64 .rbxm, with their
    -- fingerprint) for `sync_pull`. The server sends a few paths per call;
    -- once the sources pass `max_chars` (the first is always answered), the
    -- rest come back in `deferred` for the server to ask for again.
    handlers.sync_read = function(payload)
        local budget = if type(payload.max_chars) == "number" then payload.max_chars else 600000
        local used = 0
        local scripts: { any } = {}
        local deferred: { any } = {}
        for _, names in payload.scripts or {} do
            if #deferred > 0 then
                table.insert(deferred, names)
                continue
            end
            local inst, why = syncFind(names, #names)
            if why == "duplicate" then
                table.insert(scripts, { path = names, duplicate = true })
            elseif not inst then
                table.insert(scripts, { path = names, missing = true })
            else
                local found = inst :: Instance
                local source = if found:IsA("LuaSourceContainer") then readScriptSource(found) else nil
                if source and #scripts > 0 and used + #source > budget then
                    table.insert(deferred, names)
                elseif source then
                    used += #source
                    table.insert(scripts, { path = names, class = found.ClassName, source = source })
                else
                    table.insert(scripts, { path = names, class = found.ClassName, unreadable = true })
                end
            end
        end
        local models: { any } = {}
        for _, names in payload.models or {} do
            local inst, why = syncFind(names, #names)
            if why == "duplicate" then
                table.insert(models, { path = names, duplicate = true })
            elseif not inst then
                table.insert(models, { path = names, missing = true })
            else
                local fp, buf, unmanaged = syncFingerprint(inst :: Instance)
                if fp and (unmanaged or 0) > 0 then
                    -- The .rbxm would hold these references as nil: not written.
                    table.insert(models, { path = names, fp = fp, outside_refs = unmanaged })
                elseif fp and buf then
                    local data = buffer.tostring(game:GetService("EncodingService"):Base64Encode(buf))
                    table.insert(models, { path = names, data = data, fp = fp })
                else
                    table.insert(models, { path = names, unreadable = true })
                end
            end
        end
        return { ok = true, scripts = scripts, models = models, deferred = if #deferred > 0 then deferred else nil }
    end

    -- One sync at a time: its first call takes the lock with its token (if the
    -- record is still at the seq it scanned), its other calls must carry that
    -- token, and the call that writes the record lets go. A sync that never
    -- finishes loses the lock after SYNC_LOCK_SECONDS.
    local SYNC_LOCK_SECONDS = 300
    -- `links` is what syncLinkRefs recorded in this sync's models calls, and
    -- `rebuilt` the model roots those calls put in the place.
    type SyncLock = { token: string, at: number, links: { [Instance]: { [string]: any } }?, rebuilt: { [Instance]: boolean }? }
    local syncLock: SyncLock? = nil

    -- Each item carries what the server expects Studio to still hold (a script
    -- hash, a fingerprint, value hashes, a descendant list), checked right
    -- before the write. A mismatch skips the item and reports it in `changed`.
    handlers.sync_apply = function(payload)
        local session = sessionByThread[coroutine.running()]
        local lock = syncLock
        if lock and os.clock() - lock.at > SYNC_LOCK_SECONDS then
            lock = nil
        end
        -- Writes the record a sync ends with (its seq, time and who), in the
        -- calling step; returns the seq.
        local function stamp(record: any): number
            local previous = syncRecord()
            local seq = (if previous then previous.seq or 0 else 0) + 1
            record.seq = seq
            record.at = os.time()
            record.released = false
            record.session = if session then `{session.label} #{session.tag}` else "unknown session"
            writeSyncRecord(record)
            print(`[gaxia-rbx-tools] Studio now holds {record.checkout} {record.branch or "?"}@{record.commit or "?"}`
                .. (if (record.dirtyCount or 0) > 0 then ` with {record.dirtyCount} uncommitted files` else "")
                .. (if record.incomplete then " (incomplete: that sync stopped part way)" else "")
                .. `, synced by {record.session}`)
            return seq
        end
        -- A sync that stopped part way ends here: only its own token lets go of
        -- the lock (so a retry isn't refused), and its record, marked
        -- incomplete, says Studio may hold part of it. Nothing else is written.
        if payload.abort == true then
            if not lock or lock.token ~= payload.token then
                return { ok = true, released = false }
            end
            syncLock = nil
            if type(payload.record) ~= "table" then
                return { ok = true, released = true }
            end
            return withRecording(payload.label or "Sync", function()
                return { ok = true, released = true, seq = stamp(payload.record) }
            end)
        end
        if payload.expect_seq ~= nil then
            local current = syncRecord()
            local seq = if current then current.seq or 0 else 0
            if seq ~= payload.expect_seq then
                return { error = "SYNC_RACE: another sync reached this Studio while this one was being worked out. Nothing was changed; sync again." }
            end
            if lock and lock.token ~= payload.token then
                local left = math.max(1, math.ceil(SYNC_LOCK_SECONDS - (os.clock() - lock.at)))
                return { error = `SYNC_RACE: another sync holds this Studio's sync lock (one running now, or one that stopped without letting go) for up to {left} more seconds. Nothing was changed; sync again then.` }
            end
            lock = { token = tostring(payload.token), at = os.clock() }
        elseif not lock or lock.token ~= payload.token then
            return { error = "SYNC_RACE: another sync took this Studio in the middle of this one. Sync again; the place may hold parts of both until then." }
        end
        syncLock = lock
        local lockState = lock :: SyncLock
        lockState.at = os.clock()
        lockState.links = lockState.links or {}
        lockState.rebuilt = lockState.rebuilt or {}
        local deadline = os.clock() + 100
        return withRecording(payload.label or "Sync", function()
            local failed = {}
            local failedPaths = {}
            local changed = {}
            local fps: { [string]: any } = {}
            -- Each props write's confirmed values ({path, values}).
            local metaValues: { any } = {}
            local function fail(names: { string }, why: any)
                table.insert(failed, syncLabel(names) .. ": " .. tostring(why))
                table.insert(failedPaths, names)
            end
            -- Studio no longer holds what the server planned against: skipped.
            local function moved(names: { string }, why: string)
                table.insert(changed, { path = names, why = why })
                table.insert(failedPaths, names)
            end
            -- `watch`, started right after this sync's write with no yield between:
            -- a change since then would be in the fingerprint, which then can't
            -- stand for what this sync wrote, so none is returned (the next sync
            -- finds the model changed in Studio). What was read goes back as
            -- `now`: the relink still links a rebuild against it, but never
            -- records it as written.
            local function noteFp(names: { string }, inst: Instance, watch: (() -> boolean)?)
                local fp = syncFingerprint(inst)
                if watch and watch() then
                    table.insert(changed, { path = names, why = "changed in Studio right after this sync wrote it, before its fingerprint was read: the next sync asks about it" })
                    fps[syncKey(names)] = { path = names, unreadable = true, now = fp }
                    return
                end
                fps[syncKey(names)] = if fp then { path = names, fp = fp } else { path = names, unreadable = true }
            end
            -- Why a root can't be replaced now, from `list` (the references into
            -- it from outside, found with no yield since), or nil; and the
            -- references the swap re-points at the new copy. A reference doesn't
            -- block when this sync set it (`links` still holds it there) or when
            -- it is the checkout's own Rojo link (syncRojoRef) from a model this
            -- sync inserted or one the plan accepted (`accepted`, from/property
            -- keys; nil for a script replace, which takes none). One from a copy
            -- this call already took out is gone with it.
            local function pointedAt(list: { any }?, accepted: { [string]: any }?): (string?, { any })
                local keep = {}
                if not list then
                    return "changed in Studio", keep
                end
                for _, r in list do
                    local from = r.fromInst :: Instance
                    if not from:IsDescendantOf(game) then
                        continue
                    end
                    local held = (lockState.links :: any)[from]
                    local managed = accepted ~= nil and held ~= nil and held[r.property] == r.toInst
                    if not managed and accepted and syncRojoRef(from, r.property, r.toInst) then
                        managed = accepted[syncKey(r.from) .. "\0" .. r.property] ~= nil
                        for root in lockState.rebuilt :: { [Instance]: boolean } do
                            managed = managed or from == root or from:IsDescendantOf(root)
                        end
                    end
                    if not managed then
                        return `referenced from outside now: {syncLabel(r.from)}.{r.property}`, keep
                    end
                    table.insert(keep, r)
                end
                return nil, keep
            end
            -- The instance in `made` (it or a descendant) whose Rojo_Id is `id`, or nil.
            local function rojoIdIn(made: Instance, id: any): Instance?
                if type(id) ~= "string" then
                    return nil
                end
                if made:GetAttribute("Rojo_Id") == id then
                    return made
                end
                for _, d in made:GetDescendants() do
                    if d:GetAttribute("Rojo_Id") == id then
                        return d
                    end
                end
                return nil
            end
            -- The swap's other half: each kept reference into the old copy goes to
            -- `to`, the instance in the new copy with the Rojo_Id its
            -- Rojo_Target_<prop> names (found before the swap: a copy without it is
            -- never swapped in), as rojo serve would. Each model a re-point changes
            -- goes in `touched`, for its fingerprint: a root this sync inserted, or
            -- the model the plan named for the reference (with its fingerprint before).
            -- All or nothing: a reference that doesn't take the new target (the
            -- assignment throws, or reads back otherwise) puts every one this
            -- call set back on its old target and returns why; nil when all took.
            local function repoint(keep: { any }, touched: { [string]: any }, before: { [string]: any }): string?
                local set: { any } = {}
                for _, k in keep do
                    local r = k.ref
                    local from = r.fromInst :: Instance
                    local okSet, errSet = pcall(function()
                        (from :: any)[r.property] = k.to
                    end)
                    local okBack, now = readProp(from, r.property)
                    if not (okSet and okBack and now == k.to) then
                        table.insert(set, k)
                        for _, s in set do
                            pcall(function()
                                (s.ref.fromInst :: any)[s.ref.property] = s.ref.toInst
                            end)
                        end
                        return `couldn't point {syncLabel(r.from)}.{r.property} at its new copy: {if okSet then "it didn't take" else tostring(errSet)}`
                    end
                    table.insert(set, k)
                end
                for _, k in set do
                    local r = k.ref
                    local from = r.fromInst :: Instance
                    local links = lockState.links :: { [Instance]: { [string]: any } }
                    local held = links[from] or {}
                    held[r.property] = k.to
                    links[from] = held
                    local root: Instance? = nil
                    for made in lockState.rebuilt :: { [Instance]: boolean } do
                        if from == made or from:IsDescendantOf(made) then
                            root = made
                        end
                    end
                    if root then
                        touched[syncKey(syncNames(root))] = { names = syncNames(root), inst = root }
                    elseif type(k.model) == "table" then
                        local key = syncKey(k.model)
                        touched[key] = { names = k.model, before = before[key] }
                    end
                end
                return nil
            end

            for _, op in payload.ops or {} do
                local names = op.path
                local ok, err = pcall(function()
                    if op.op == "create" then
                        local made = Instance.new(op.class) :: any
                        made.Name = names[#names]
                        -- A long text yields while it is written, so the checks come after it.
                        local bad = setNewSource(made, op.source, deadline)
                        assert(not bad, bad and (bad.hint or bad.error))
                        local existing, why = syncFind(names, #names)
                        if existing or why == "duplicate" then
                            moved(names, "something is already at this path in Studio")
                            return true
                        end
                        local parent = syncFind(names, #names - 1, op.folders)
                        assert(parent, "its parent is missing and isn't a plain folder")
                        made.Parent = parent
                        return true
                    end
                    assert(op.expect ~= nil, "no expected hash for this script, so it wasn't touched")
                    local fresh: any = nil
                    if op.op == "replace" then
                        -- The new script takes its text first: a long one yields, and nothing may yield from the checks to the swap.
                        fresh = Instance.new(op.class)
                        local bad = setNewSource(fresh, op.source, deadline)
                        assert(not bad, bad and (bad.hint or bad.error))
                    end
                    local found, why = syncFind(names, #names)
                    if not found then
                        moved(names, if why == "duplicate" then "more than one instance has this path" else "gone from Studio")
                        return true
                    end
                    local target = found :: Instance
                    if not target:IsA("LuaSourceContainer") then
                        moved(names, "no longer a script in Studio")
                        return true
                    end
                    if op.op == "set" then
                        local class = target.ClassName
                        -- The check runs inside the write, so nothing lands between them.
                        local result = writeScriptSource(target, function(old: string): (string?, any)
                            if syncScriptHash(class, old) ~= op.expect then
                                return nil, { changed_in_studio = true }
                            end
                            return op.source, nil
                        end, nil, deadline)
                        if result and result.changed_in_studio then
                            moved(names, "changed in Studio")
                            return true
                        end
                        assert(not (result and result.error), result and (result.hint or result.error))
                        return true
                    end
                    assert(op.op == "replace", "unknown op " .. tostring(op.op))
                    if syncCurrentScriptHash(target) ~= op.expect then
                        moved(names, "changed in Studio")
                        return true
                    end
                    if not syncSameDesc(target, op.expect_desc) then
                        moved(names, "its children changed in Studio")
                        return true
                    end
                    -- References into it, found now: nothing yields from here to the swap.
                    local refused = pointedAt(syncOutsideRefs({ target })[target], nil)
                    if refused then
                        moved(names, refused)
                        return true
                    end
                    -- All or nothing: if any step throws, the children go back to
                    -- the old script, which goes back in place, and the new one is
                    -- removed, so Studio is left as it was.
                    local parent = target.Parent
                    local made: any = nil
                    local carried: { Instance } = {}
                    local okSwap, swapErr = pcall(function()
                        made = fresh
                        made.Name = names[#names]
                        syncCarry(target, made)
                        -- In the place first: undo loses what was moved into a script that wasn't there yet.
                        made.Parent = parent
                        for _, child in target:GetChildren() do
                            child.Parent = made
                            table.insert(carried, child)
                        end
                        syncDetach(target)
                    end)
                    if okSwap then
                        return true
                    end
                    for _, child in carried do
                        pcall(function()
                            child.Parent = target
                        end)
                    end
                    pcall(function()
                        target.Parent = parent
                    end)
                    local stranded = made and #(made :: Instance):GetChildren() > 0
                    if made and stranded then
                        -- A child that couldn't go back stays in the place, under the
                        -- new script beside the old one, rather than vanish with it.
                        pcall(function()
                            made.Parent = parent
                        end)
                    elseif made then
                        pcall(syncDetach, made)
                    end
                    if stranded then
                        error(`replace failed and was only partly undone: {tostring(swapErr)}. Some children couldn't go back into the old script, so they are under a second {op.class} also named {names[#names]} beside it in {syncLabel(syncNames(parent :: Instance))}: a person must move them back into the old script and delete that copy.`, 0)
                    end
                    error(`replace failed and was undone: {tostring(swapErr)}`, 0)
                end)
                if not ok then
                    fail(names, err)
                end
            end

            if type(payload.data) == "string" then
                local okLoad, loaded = pcall(function()
                    local raw = game:GetService("EncodingService"):Base64Decode(buffer.fromstring(payload.data))
                    return SerializationService:DeserializeInstancesAsync(raw)
                end)
                if not okLoad or type(loaded) ~= "table" or not loaded[1] then
                    error("sync_apply: couldn't read the built models: " .. tostring(loaded), 0)
                end
                local batch: Instance = loaded[1]
                local rebuilt: { { names: { string }, inst: Instance } } = {}
                -- Rebuilds whose checks passed: swapped below, after every yield of this call.
                -- `watch` runs from before the check to the swap: a change in that
                -- window (during a later model's check, say) refuses the rebuild.
                local ready: { { m: any, built: Instance, current: Instance?, watch: (() -> boolean)? } } = {}
                for _, m in payload.models or {} do
                    local names = m.path
                    local ok, err = pcall(function()
                        local built = batch:FindFirstChild(tostring(m.index))
                        assert(built, "the build has no entry " .. tostring(m.index))
                        local current, why = syncFind(names, #names)
                        if why == "duplicate" then
                            moved(names, "more than one instance has this path")
                            return true
                        end
                        if m.mode == "props" then
                            if not current then
                                moved(names, "gone from Studio")
                                return true
                            end
                            local target = current :: Instance
                            local expect = if type(m.expect_values) == "table" then m.expect_values else {}
                            local skipped = {}
                            -- What each name holds once this call is done with it, read
                            -- with no yield after the write (or the check that found the
                            -- file's value there): the server's base for it, never a later scan.
                            local confirmed: { [string]: string } = {}
                            -- Names Studio wouldn't take (the write threw, or Studio's
                            -- instance has no such property): the op fails with them, and
                            -- none of its values goes back as written.
                            local unset: { string } = {}
                            -- A name is written only while Studio still has the value the
                            -- server expects, or already has the file's. Nothing is cleared
                            -- or reset: names the meta doesn't list stay as they are.
                            for _, prop in m.props or {} do
                                -- A .meta.json from syncback lists properties scripts can't
                                -- read or set (SerializedOverrides); those are left out.
                                local okFile, fileValue = readProp(built, prop)
                                if not okFile then
                                    continue
                                end
                                local okNow, nowValue = readProp(target, prop)
                                if not okNow then
                                    table.insert(unset, `p:{prop} (Studio's {target.ClassName} has no such property)`)
                                    continue
                                end
                                local nowHash = syncValueHash(nowValue)
                                if nowHash ~= syncValueHash(fileValue) then
                                    if nowHash ~= expect["p:" .. prop] then
                                        table.insert(skipped, "p:" .. prop)
                                        continue
                                    end
                                    local okSet, errSet = pcall(function()
                                        (target :: any)[prop] = fileValue
                                    end)
                                    if not okSet then
                                        table.insert(unset, `p:{prop} ({tostring(errSet)})`)
                                        continue
                                    end
                                    local okBack, back = readProp(target, prop)
                                    nowHash = if okBack then syncValueHash(back) else nil
                                end
                                if nowHash then
                                    confirmed["p:" .. prop] = nowHash
                                end
                            end
                            for _, attr in m.attrs or {} do
                                local fileValue = built:GetAttribute(attr)
                                if fileValue == nil then
                                    continue
                                end
                                local nowHash = syncValueHash(target:GetAttribute(attr))
                                if nowHash ~= syncValueHash(fileValue) then
                                    if nowHash ~= expect["a:" .. attr] then
                                        table.insert(skipped, "a:" .. attr)
                                        continue
                                    end
                                    local okSet, errSet = pcall(function()
                                        target:SetAttribute(attr, fileValue)
                                    end)
                                    if not okSet then
                                        table.insert(unset, `a:{attr} ({tostring(errSet)})`)
                                        continue
                                    end
                                    nowHash = syncValueHash(target:GetAttribute(attr))
                                end
                                if nowHash then
                                    confirmed["a:" .. attr] = nowHash
                                end
                            end
                            if #unset > 0 then
                                fail(names, "couldn't set " .. table.concat(unset, ", "))
                            else
                                table.insert(metaValues, { path = names, values = confirmed })
                            end
                            if #skipped > 0 then
                                moved(names, "changed in Studio: " .. table.concat(skipped, ", "))
                            end
                            return true
                        end
                        -- A rebuild: Studio must still hold the fingerprint the server
                        -- planned against, or nothing when it expects nothing.
                        local watch = nil
                        if m.expect_fp == nil then
                            if current then
                                moved(names, "something is already at this path in Studio")
                                return true
                            end
                        else
                            if not current then
                                moved(names, "gone from Studio")
                                return true
                            end
                            watch = syncWatch(current :: Instance)
                            local bad = if syncFingerprint(current :: Instance) ~= m.expect_fp
                                then "changed in Studio"
                                elseif m.expect_desc ~= nil and not syncSameDesc(current :: Instance, m.expect_desc)
                                then "its children changed in Studio"
                                else nil
                            if bad then
                                watch()
                                moved(names, bad)
                                return true
                            end
                        end
                        table.insert(ready, { m = m, built = built, current = current, watch = watch })
                        return true
                    end)
                    if not ok then
                        fail(names, err)
                    end
                end
                -- The accepted links of each rebuild ("<from>\0<property>" -> the
                -- model the plan says holds it), and those models' fingerprints now:
                -- a re-point changes a model this call doesn't rebuild, and the server
                -- moves its base only from the fingerprint it had (these yield, so
                -- they come before the pass). Each holder is watched from before its
                -- fingerprint to the re-points: one changed meanwhile has no `before`
                -- (false), so the server never moves its base over that change.
                local acceptedOf: { [any]: { [string]: any } } = {}
                local before: { [string]: any } = {}
                local holderWatch: { [string]: () -> boolean } = {}
                for _, r in ready do
                    local accepted: { [string]: any } = {}
                    for _, a in (if type(r.m.accept_refs) == "table" then r.m.accept_refs else {}) :: { any } do
                        if type(a) == "table" and type(a.from) == "table" then
                            accepted[syncKey(a.from) .. "\0" .. tostring(a.property)] = if type(a.model) == "table" then a.model else true
                            if r.current and type(a.model) == "table" and before[syncKey(a.model)] == nil then
                                local holder = syncFind(a.model, #a.model)
                                if holder then
                                    holderWatch[syncKey(a.model)] = syncWatch(holder)
                                end
                                before[syncKey(a.model)] = (if holder then syncFingerprint(holder) else nil) or false
                            end
                        end
                    end
                    acceptedOf[r] = accepted
                end
                -- From here to the swaps nothing yields: what the watches saw is final.
                for key, stop in holderWatch do
                    if stop() then
                        before[key] = false
                    end
                end
                local stale: { [any]: boolean } = {}
                for _, r in ready do
                    stale[r] = r.watch ~= nil and (r.watch :: () -> boolean)()
                end
                -- References from outside into the copies about to be replaced: one
                -- pass over the place, then the checks and the swaps, with nothing
                -- yielding between.
                local roots: { Instance } = {}
                for _, r in ready do
                    if r.current then
                        table.insert(roots, r.current :: Instance)
                    end
                end
                local outside = if #roots > 0 then syncOutsideRefs(roots) else {}
                -- Which copies are replaced. Each reference a rebuild keeps must find
                -- its target in the new copy (the Rojo_Id it names), or the rebuild is
                -- refused: a reference is never cleared. One from a model this call
                -- also replaces goes out with that model, so it doesn't count; a
                -- refusal keeps that model in place, so the rest are checked again.
                local going: { [Instance]: boolean } = {}
                for _, r in ready do
                    if r.current then
                        going[r.current :: Instance] = true
                    end
                end
                local verdicts: { [any]: { why: string?, keep: { any }, err: any } } = {}
                local again = true
                while again do
                    again = false
                    for _, r in ready do
                        local current = r.current
                        if not current or not going[current] then
                            continue
                        end
                        local why: string?, keep = nil, {}
                        local okCheck, errCheck = pcall(function()
                            local kept = {}
                            -- A script's text in an open editor has no signal and isn't in
                            -- the fingerprint: read now, with nothing yielding to the swap.
                            local unsaved = if stale[r] then nil else syncUnsavedScript(current)
                            if stale[r] then
                                why = "changed in Studio during this sync"
                            elseif unsaved then
                                why = `a script in it has unsaved editor text: {syncLabel(syncNames(unsaved))}`
                            else
                                why, kept = pointedAt(outside[current], acceptedOf[r])
                            end
                            for _, ref in (if why then {} else kept) :: { any } do
                                local from = ref.fromInst :: Instance
                                local leaves = false
                                for root in going do
                                    leaves = leaves or (root ~= current and (from == root or from:IsDescendantOf(root)))
                                end
                                if leaves then
                                    continue
                                end
                                local id = from:GetAttribute("Rojo_Target_" .. ref.property)
                                local to = rojoIdIn(r.built, id)
                                if not to then
                                    why = `its new copy has no Rojo_Id {tostring(id)} for {syncLabel(ref.from)}.{ref.property}: sync the file that holds it too`
                                    break
                                end
                                if not syncRefFits(from, ref.property, to) then
                                    why = `{syncLabel(ref.from)}.{ref.property} can't point at the {to.ClassName} that has Rojo_Id {tostring(id)} in its new copy: fix the files`
                                    break
                                end
                                local model = acceptedOf[r][syncKey(ref.from) .. "\0" .. ref.property]
                                table.insert(keep, { ref = ref, to = to, model = if type(model) == "table" then model else nil })
                            end
                        end)
                        verdicts[r] = { why = why, keep = keep, err = if okCheck then nil else errCheck }
                        if why or not okCheck then
                            going[current] = nil
                            again = true
                        end
                    end
                end
                local touched: { [string]: any } = {}
                for _, r in ready do
                    local m = r.m
                    local names = m.path
                    local ok, err = pcall(function()
                        local current = r.current
                        local verdict = if current then verdicts[r] else nil
                        if verdict and verdict.err ~= nil then
                            error(verdict.err, 0)
                        end
                        if verdict and verdict.why then
                            moved(names, verdict.why)
                            return true
                        end
                        local parent = if current then current.Parent else syncFind(names, #names - 1, m.folders)
                        assert(parent, "its parent is missing and isn't a plain folder")
                        r.built.Name = names[#names]
                        r.built.Parent = parent
                        if current then
                            syncDetach(current)
                        end
                        (lockState.rebuilt :: { [Instance]: boolean })[r.built] = true
                        local bad = repoint(if verdict then verdict.keep else {}, touched, before)
                        if bad then
                            -- Undone: the old copy goes back, its references back on it.
                            (lockState.rebuilt :: { [Instance]: boolean })[r.built] = nil
                            if current then
                                current.Parent = parent
                            end
                            r.built.Parent = nil
                            error(`the rebuild was undone: {bad}`, 0)
                        end
                        table.insert(rebuilt, { names = names, inst = r.built })
                        return true
                    end)
                    if not ok then
                        fail(names, err)
                    end
                end
                batch:Destroy()
                -- References between this call's models, then their fingerprints as
                -- they now stand. What each reference holds now is kept for the relink.
                local refs: SyncLinkState = { links = lockState.links }
                for _, r in rebuilt do
                    syncLinkRefs(r.inst, refs)
                end
                -- Every model whose fingerprint goes back is watched from here (nothing
                -- has yielded since the writes) until its fingerprint is read.
                local after: { [Instance]: () -> boolean } = {}
                for _, r in rebuilt do
                    after[r.inst] = syncWatch(r.inst)
                end
                for _, t in touched do
                    t.inst = if t.inst then t.inst else syncFind(t.names, #t.names)
                    if t.inst and not after[t.inst] then
                        after[t.inst] = syncWatch(t.inst)
                    end
                end
                for _, r in rebuilt do
                    noteFp(r.names, r.inst, after[r.inst])
                end
                -- Models a re-point changed: an earlier call's rebuild (its new
                -- fingerprint), or one this sync doesn't rebuild (with `before`).
                for key, t in touched do
                    local inst = t.inst
                    if fps[key] == nil and inst then
                        noteFp(t.names, inst :: Instance, after[inst])
                        if fps[key].fp and t.before then
                            fps[key].before = t.before
                        end
                    end
                end
                for _, stop in after do
                    stop() -- the ones no fingerprint was read for
                end
            end

            for _, d in payload.deletes or {} do
                local names = if type(d) == "table" then d.path else nil
                if type(names) ~= "table" or #names < 2 then
                    continue -- never a service
                end
                local ok, err = pcall(function()
                    assert(d.expect ~= nil, "no expected hash for it, so it wasn't deleted")
                    local found, why = syncFind(names, #names)
                    if why == "duplicate" then
                        moved(names, "more than one instance has this path")
                        return true
                    end
                    if not found then
                        return true -- already gone: nothing of anyone's is lost
                    end
                    local target = found :: Instance
                    -- The checks below yield (fingerprints): the watch covers them, to the detach.
                    local watch = syncWatch(target)
                    why = nil -- syncFind's: nil, since it found the target
                    -- A script's hash or a model's fingerprint.
                    local isScript = syncCurrentScriptHash(target) == d.expect
                    if not isScript and syncFingerprint(target) ~= d.expect then
                        why = "changed in Studio"
                    elseif not syncSameDesc(target, d.expect_desc) then
                        why = "its children changed in Studio"
                    end
                    -- Descendants deleted with it carry their own expectation: each is
                    -- checked here, since only the top of the subtree is sent.
                    for _, e in (if why then {} else d.expect_desc or {}) :: { any } do
                        if e.expect == nil then
                            continue
                        end
                        local inst = syncFind(e.path, #e.path)
                        if not inst or (syncCurrentScriptHash(inst) ~= e.expect and syncFingerprint(inst) ~= e.expect) then
                            why = "something in it changed in Studio: " .. syncLabel(e.path)
                            break
                        end
                    end
                    -- A script's subtree had no attributes or tags when it was planned (a
                    -- model's fingerprint already covers its own).
                    if not why and isScript then
                        local marked = syncMarked(target)
                        for _, child in target:GetDescendants() do
                            marked = marked or syncMarked(child)
                        end
                        if marked then
                            why = "it has attributes or tags in Studio now"
                        end
                    end
                    -- A script's text in an open editor has no signal: read again last.
                    for _, e in (if why then {} else d.expect_desc or {}) :: { any } do
                        local inst = if e.expect ~= nil then syncFind(e.path, #e.path) else nil
                        if inst and inst:IsA("LuaSourceContainer") and syncCurrentScriptHash(inst) ~= e.expect then
                            why = "something in it changed in Studio: " .. syncLabel(e.path)
                        end
                    end
                    if not why and isScript and syncCurrentScriptHash(target) ~= d.expect then
                        why = "changed in Studio during this sync"
                    end
                    -- Nothing yields from here to the detach. A change since the checks
                    -- began, or a reference from outside set meanwhile: the delete is refused.
                    if watch() and not why then
                        why = "changed in Studio during this sync"
                    end
                    if not why then
                        why = pointedAt(syncOutsideRefs({ target })[target], nil)
                    end
                    if why then
                        moved(names, why)
                        return true
                    end
                    syncDetach(target)
                    return true
                end)
                if not ok then
                    fail(names, err)
                end
            end

            -- References are linked once every model of the sync is in place, so
            -- one pointing at another rebuilt model finds the new copy. Each entry
            -- is {path, fp}: linked only while Studio still holds the copy this
            -- sync built (that fingerprint), never one someone changed meanwhile.
            -- `unconfirmed`: that fingerprint was read after a change in Studio
            -- (noteFp's `now`), so the linked copy's fingerprint doesn't go back
            -- as what this sync wrote.
            if type(payload.relink) == "table" then
                local refs: SyncLinkState = { links = lockState.links, guard = true }
                for _, e in payload.relink do
                    local names = if type(e) == "table" then e.path else nil
                    if type(names) ~= "table" then
                        continue
                    end
                    local target = syncFind(names, #names)
                    -- Watched from before the fingerprint (it yields) to the link, then
                    -- from the link to the new fingerprint.
                    local watch = if target then syncWatch(target) else nil
                    if not target or e.fp == nil or syncFingerprint(target) ~= e.fp or (watch :: () -> boolean)() then
                        if watch then
                            watch()
                        end
                        moved(names, "changed in Studio before its references were linked")
                        continue
                    end
                    local refused: { string } = {}
                    refs.refused = refused
                    if syncLinkRefs(target, refs) and e.unconfirmed ~= true then
                        noteFp(names, target, syncWatch(target))
                    end
                    if #refused > 0 then
                        moved(names, "references set in Studio since the rebuild were left as they are: " .. table.concat(refused, ", "))
                    end
                end
            end

            local seq = nil
            if type(payload.record) == "table" then
                local record = payload.record
                -- This call's own refusals too: Studio kept its copy of those.
                record.failedCount = (record.failedCount or 0) + #failed + #changed
                syncLock = nil
                seq = stamp(record)
            end
            local fpList = {}
            for _, e in fps do
                table.insert(fpList, e)
            end
            return {
                ok = true,
                failed = if #failed > 0 then failed else nil,
                failed_paths = if #failedPaths > 0 then failedPaths else nil,
                changed = changed,
                fps = fpList,
                meta_values = if #metaValues > 0 then metaValues else nil,
                seq = seq,
            }
        end)
    end

    handlers.sync_release = function(payload)
        local record = syncRecord()
        if not record or record.released then
            return { ok = true, released = false, note = "nobody holds this place" }
        end
        if payload.checkout and record.checkout ~= payload.checkout and payload.force ~= true then
            return { error = `SYNC_NOT_HOLDER: this place is held by {record.checkout}, not {payload.checkout}. Nothing was changed.` }
        end
        record.released = true
        writeSyncRecord(record)
        return { ok = true, released = true, checkout = record.checkout }
    end
end

-- Globals for run_luau code. Listed explicitly: getfenv() would disable Luau's
-- fast global access for the whole plugin, and _G holds no built-ins.
local RUN_LUAU_GLOBALS = setmetatable({
    Instance = Instance, Vector3 = Vector3, Vector2 = Vector2, Vector3int16 = Vector3int16,
    Vector2int16 = Vector2int16, CFrame = CFrame, Color3 = Color3, BrickColor = BrickColor,
    ColorSequence = ColorSequence, ColorSequenceKeypoint = ColorSequenceKeypoint,
    NumberRange = NumberRange, NumberSequence = NumberSequence, NumberSequenceKeypoint = NumberSequenceKeypoint,
    UDim = UDim, UDim2 = UDim2, Rect = Rect, Region3 = Region3, Region3int16 = Region3int16, Ray = Ray,
    RaycastParams = RaycastParams, OverlapParams = OverlapParams, TweenInfo = TweenInfo,
    PhysicalProperties = PhysicalProperties, Random = Random, Enum = Enum, Font = Font, Content = Content,
    DateTime = DateTime, Axes = Axes, Faces = Faces, PathWaypoint = PathWaypoint,
    task = task, math = math, string = string, table = table, os = os, buffer = buffer, utf8 = utf8,
    bit32 = bit32, coroutine = coroutine, debug = debug, pairs = pairs, ipairs = ipairs, next = next,
    unpack = unpack, tostring = tostring, tonumber = tonumber, type = type, typeof = typeof,
    select = select, pcall = pcall, xpcall = xpcall, error = error, assert = assert,
    setmetatable = setmetatable, getmetatable = getmetatable, rawget = rawget, rawset = rawset,
    rawequal = rawequal, rawlen = rawlen, require = require, tick = tick, time = time,
    elapsedTime = elapsedTime, loadstring = loadstring, newproxy = newproxy, gcinfo = gcinfo,
    settings = settings, UserSettings = UserSettings, wait = wait, spawn = spawn, delay = delay,
}, {
    -- selene: allow(global_usage)
    __index = _G, -- globals the user's own scripts shared through _G
})

handlers.run_luau = function(payload)
    local code = payload.code
    if type(code) ~= "string" or code == "" then
        return { error = "code is required" }
    end
    local outputs = {}
    local function capture(prefix: string)
        return function(...)
            local parts = {}
            for i = 1, select("#", ...) do
                parts[i] = tostring(select(i, ...))
            end
            table.insert(outputs, prefix .. table.concat(parts, "\t"))
        end
    end
    local env = setmetatable({
        print = capture(""),
        warn = capture("[warn] "),
        game = game,
        workspace = workspace,
        plugin = plugin,
    }, { __index = RUN_LUAU_GLOBALS })

    -- A single expression is evaluated REPL-style: `workspace.Gravity` returns its value.
    local fn, err = loadstring(`return ({code})`, "MCPCommand")
    local isExpr = fn ~= nil
    if not fn then
        fn, err = loadstring(code, "MCPCommand")
    end
    if not fn then
        return { error = "compile error: " .. tostring(err) }
    end
    setfenv(fn, env)

    local results: any = nil
    local ok, runErr = pcall(function()
        return withRecording("MCP run_luau", function()
            local packed = table.pack(xpcall(fn :: any, function(ex)
                return debug.traceback(tostring(ex), 2)
            end))
            if not packed[1] then
                error(packed[2], 0)
            end
            results = packed
        end)
    end)
    if not ok then
        return { error = tostring(runErr), output = table.concat(outputs, "\n") }
    end
    local out: any = { ok = true, output = table.concat(outputs, "\n") }
    if results and (isExpr or results.n >= 2) then
        if results.n <= 2 then
            out.return_value = serializeDeep(results[2])
        else
            local values = {}
            for i = 2, results.n do
                values[i - 1] = serializeDeep(results[i])
            end
            out.return_value = values
        end
    end
    return out
end
end -- script
