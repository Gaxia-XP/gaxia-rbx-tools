-- ---------------------------------------------------------------------------
-- animation: rigs, KeyframeSequences, Edit-mode preview, publishing
-- ---------------------------------------------------------------------------
do

-- Humanoid / AnimationController (or a Model holding one) -> its Animator.
local function getOrCreateAnimator(target: Instance): (Animator?, string?)
    local host: Instance? = nil
    if target:IsA("Humanoid") or target:IsA("AnimationController") then
        host = target
    elseif target:IsA("Model") then
        host = target:FindFirstChildOfClass("Humanoid") or target:FindFirstChildOfClass("AnimationController")
    end
    if not host then
        return nil, "the rig needs a Humanoid or AnimationController (build one with animation rig)"
    end
    local animator = host:FindFirstChildOfClass("Animator")
    if not animator then
        animator = Instance.new("Animator")
        animator.Parent = host
    end
    return animator :: Animator, nil
end

-- Build an R15/R6 character from an avatar (or a plain default body).
local function buildCharacter(kind: string, userId: number?): (Model?, string?)
    local rigType = if kind == "R6" then Enum.HumanoidRigType.R6 else Enum.HumanoidRigType.R15
    local desc: HumanoidDescription
    if userId then
        local ok, d = pcall(function()
            return Players:GetHumanoidDescriptionFromUserIdAsync(userId)
        end)
        if not ok then
            ok, d = pcall(function()
                return Players:GetHumanoidDescriptionFromUserId(userId)
            end)
        end
        if not ok or not d then
            return nil, "couldn't load that avatar: " .. tostring(d)
        end
        desc = d
    else
        desc = Instance.new("HumanoidDescription")
    end
    local ok, model = pcall(function()
        return Players:CreateHumanoidModelFromDescriptionAsync(desc, rigType)
    end)
    if not ok then
        ok, model = pcall(function()
            return Players:CreateHumanoidModelFromDescription(desc, rigType)
        end)
    end
    if not ok or not model then
        return nil, "couldn't build the character (is Studio signed in and online?): " .. tostring(model)
    end
    return model, nil
end

-- Stand a model on `pos` (its lowest point at pos.Y), facing -Z.
local function standAt(model: Model, pos: Vector3)
    model:PivotTo(CFrame.new(pos))
    local mn = computeBounds(model)
    if mn then
        model:PivotTo(model:GetPivot() + Vector3.new(0, pos.Y - mn.Y, 0))
    end
end

-- Animated joints: Motor6Ds, and AnimationConstraints (which characters built
-- by Players:CreateHumanoidModelFromDescriptionAsync use instead of Motor6Ds
-- since the avatar joint upgrade). An AnimationConstraint joins the parts that
-- hold its Attachment0 (parent side) and Attachment1 (child side).
local function jointsOf(rig: Instance): { any }
    local out = {}
    for _, d in ipairs(rig:GetDescendants()) do
        if d:IsA("Motor6D") then
            local m = d :: Motor6D
            if m.Part0 and m.Part1 then
                table.insert(out, { joint = m.Name, part0 = (m.Part0 :: BasePart).Name, part1 = (m.Part1 :: BasePart).Name })
            end
        elseif d:IsA("AnimationConstraint") then
            local c = d :: AnimationConstraint
            local a0, a1 = c.Attachment0, c.Attachment1
            local p0 = if a0 then a0.Parent else nil
            local p1 = if a1 then a1.Parent else nil
            if p0 and p1 and p0:IsA("BasePart") and p1:IsA("BasePart") then
                table.insert(out, { joint = c.Name, part0 = p0.Name, part1 = p1.Name })
            end
        end
    end
    return out
end

-- Indented part tree ("LowerTorso (Root)") from the joint list.
local function jointTree(joints: { any }): string
    local children: { [string]: { any } } = {}
    local isChild: { [string]: boolean } = {}
    for _, j in ipairs(joints) do
        children[j.part0] = children[j.part0] or {}
        table.insert(children[j.part0], j)
        isChild[j.part1] = true
    end
    local lines = {}
    local function walk(part: string, depth: number, via: string?)
        if depth > 40 then
            return
        end
        table.insert(lines, string.rep("  ", depth) .. part .. (if via then `  ({via})` else ""))
        for _, j in ipairs(children[part] or {}) do
            walk(j.part1, depth + 1, j.joint)
        end
    end
    local roots = {}
    for p in pairs(children) do
        if not isChild[p] then
            table.insert(roots, p)
        end
    end
    table.sort(roots)
    for _, r in ipairs(roots) do
        walk(r, 0, nil)
    end
    return table.concat(lines, "\n")
end

local function boneTree(rig: Instance): string?
    local lines = {}
    local function walk(inst: Instance, depth: number)
        for _, c in ipairs(inst:GetChildren()) do
            if c:IsA("Bone") then
                table.insert(lines, string.rep("  ", depth) .. c.Name)
                walk(c, depth + 1)
            end
        end
    end
    for _, d in ipairs(rig:GetDescendants()) do
        if d:IsA("BasePart") and d:FindFirstChildOfClass("Bone") then
            table.insert(lines, d.Name .. " (mesh)")
            walk(d, 1)
        end
    end
    return if #lines > 0 then table.concat(lines, "\n") else nil
end

-- Remove rigid joints between two parts (they would fight a Motor6D).
local function removeRigidJoints(a: BasePart, b: BasePart)
    for _, holder in ipairs({ a, b }) do
        for _, j in ipairs(holder:GetChildren()) do
            if j:IsA("WeldConstraint") or j:IsA("Weld") then
                local p0, p1 = (j :: any).Part0, (j :: any).Part1
                if (p0 == a and p1 == b) or (p0 == b and p1 == a) then
                    (j :: Instance).Parent = nil -- undoable, unlike Destroy()
                end
            end
        end
    end
end

-- Parts not connected to `root` through joints (they fall in a play test).
local function unconnectedParts(model: Model, root: BasePart): { string }
    local adj: { [Instance]: { Instance } } = {}
    local function link(a: Instance?, b: Instance?)
        if a and b then
            adj[a] = adj[a] or {}
            adj[b] = adj[b] or {}
            table.insert(adj[a], b)
            table.insert(adj[b], a)
        end
    end
    for _, d in ipairs(model:GetDescendants()) do
        if d:IsA("JointInstance") or d:IsA("WeldConstraint") then
            link((d :: any).Part0, (d :: any).Part1)
        end
    end
    local seen: { [Instance]: boolean } = { [root] = true }
    local queue = { root :: Instance }
    while #queue > 0 do
        local p = table.remove(queue) :: Instance
        for _, n in ipairs(adj[p] or {}) do
            if not seen[n] then
                seen[n] = true
                table.insert(queue, n)
            end
        end
    end
    local out = {}
    for _, d in ipairs(model:GetDescendants()) do
        if d:IsA("BasePart") and not seen[d] and not d.Anchored then
            table.insert(out, d.Name)
        end
    end
    return out
end

handlers.anim_rig = function(payload)
    local kind = payload.kind or "R15"
    if kind == "custom" then
        local rootPart = resolvePath(payload.root)
        if not rootPart or not rootPart:IsA("BasePart") then
            return { error = "root must be a part: " .. tostring(payload.root) }
        end
        local model = rootPart:FindFirstAncestorOfClass("Model")
        if not model then
            return { error = "the root part must be inside a Model" }
        end
        return withRecording("MCP animation rig", function()
            local errors: { string } = {}
            local made = {}
            for i, j in ipairs(listOf(payload.joints)) do
                local p0 = if type(j) == "table" and type(j.part0) == "string" then resolveRef(j.part0, model) else nil
                local p1 = if type(j) == "table" and type(j.part1) == "string" then resolveRef(j.part1, model) else nil
                if not (p0 and p0:IsA("BasePart") and p1 and p1:IsA("BasePart")) then
                    table.insert(errors, `joints[{i}]: part0 and part1 must be parts in {model.Name}`)
                    continue
                end
                local a, b = p0 :: BasePart, p1 :: BasePart
                removeRigidJoints(a, b)
                local old = b:FindFirstChild(j.name or b.Name)
                if old and old:IsA("Motor6D") then
                    old.Parent = nil -- undoable, unlike Destroy()
                end
                local pivotPos = toVector3(j.pivot) or b.Position
                local pivotCf = CFrame.new(pivotPos)
                local m = Instance.new("Motor6D")
                m.Name = tostring(j.name or b.Name)
                m.Part0 = a
                m.Part1 = b
                m.C0 = a.CFrame:ToObjectSpace(pivotCf)
                m.C1 = b.CFrame:ToObjectSpace(pivotCf)
                m.Parent = b
                table.insert(made, { joint = m.Name, part0 = a.Name, part1 = b.Name })
            end
            for _, d in ipairs(model:GetDescendants()) do
                if d:IsA("BasePart") then
                    d.Anchored = d == rootPart
                end
            end
            if not model.PrimaryPart then
                model.PrimaryPart = rootPart :: BasePart
            end
            if not model:FindFirstChildOfClass("Humanoid") and not model:FindFirstChildOfClass("AnimationController") then
                local ac = Instance.new("AnimationController")
                ac.Parent = model
            end
            getOrCreateAnimator(model)
            local loose = unconnectedParts(model, rootPart :: BasePart)
            local out: any = { rig = pathOf(model), kind = "custom", joints = made, tree = jointTree(jointsOf(model)) }
            if #loose > 0 then
                out.warning = "not connected to the root (they will fall in a play test; weld them): " .. table.concat(loose, ", ")
            end
            return withErrors(out, errors)
        end)
    end

    if kind ~= "R15" and kind ~= "R6" then
        return { error = "kind must be R15, R6, or custom" }
    end
    local parent = resolvePath(payload.parent or "Workspace")
    if not parent then
        return { error = "parent not found: " .. tostring(payload.parent) }
    end
    -- Building the character loads avatar data over the network: do it outside the recording.
    local model, err = buildCharacter(kind, tonumber(payload.user_id))
    if not model then
        return { error = err }
    end
    if #jointsOf(model) == 0 then
        local classes: { [string]: number } = {}
        for _, d in ipairs(model:GetDescendants()) do
            if d:IsA("JointInstance") or d:IsA("Constraint") then
                classes[d.ClassName] = (classes[d.ClassName] or 0) + 1
            end
        end
        local found = {}
        for cn, n in pairs(classes) do
            table.insert(found, `{n} {cn}`)
        end
        model:Destroy()
        return {
            error = "the built character has no Motor6D or AnimationConstraint joints to animate (found: "
                .. (if #found > 0 then table.concat(found, ", ") else "none")
                .. "); build a custom rig instead (kind custom)",
        }
    end
    return withRecording("MCP animation rig", function()
        local m = model :: Model
        m.Name = tostring(payload.name or "Rig")
        standAt(m, toVector3(payload.position) or Vector3.zero)
        local hrp = m:FindFirstChild("HumanoidRootPart")
        if hrp and hrp:IsA("BasePart") then
            hrp.Anchored = true
        end
        m.Parent = parent
        getOrCreateAnimator(m)
        local joints = jointsOf(m)
        return { ok = true, rig = pathOf(m), kind = kind, tree = jointTree(joints), joint_count = #joints }
    end)
end

handlers.anim_joints = function(payload)
    local rig = resolvePath(payload.rig)
    if not rig then
        return { error = "rig not found: " .. tostring(payload.rig) }
    end
    local joints = jointsOf(rig)
    local out: any = { rig = pathOf(rig), joint_count = #joints, tree = jointTree(joints) }
    out.bones = boneTree(rig)
    if #joints == 0 and not out.bones then
        out.note = "no Motor6D joints, AnimationConstraints, or Bones; build them with animation rig (kind custom)"
    end
    return out
end

-- -- KeyframeSequence authoring ----------------------------------------------

local function animSaveEntry(rig: Instance): Instance
    local ss = game:GetService("ServerStorage")
    local saves = ss:FindFirstChild("RBX_ANIMSAVES")
    if not saves then
        saves = Instance.new("Model")
        saves.Name = "RBX_ANIMSAVES"
        saves.Parent = ss
    end
    for _, c in ipairs((saves :: Instance):GetChildren()) do
        if c:IsA("ObjectValue") and (c.Value == rig or c.Name == rig.Name) then
            c.Value = rig
            return c
        end
    end
    local entry = Instance.new("ObjectValue")
    entry.Name = rig.Name
    entry.Value = rig
    entry.Parent = saves
    return entry
end

local function angleBetween(a: CFrame, b: CFrame): number
    local _, angle = a.Rotation:ToObjectSpace(b.Rotation):ToAxisAngle()
    return math.abs(angle)
end

local function poseCFrame(spec: any): CFrame?
    if type(spec) ~= "table" then
        return nil
    end
    local pos = toVector3(spec.position) or Vector3.zero
    local rot = toVector3(spec.rotation) or Vector3.zero
    return CFrame.new(pos) * CFrame.fromOrientation(math.rad(rot.X), math.rad(rot.Y), math.rad(rot.Z))
end

-- Shoulder lift (R15). Pro emotes turn the arm at the real joint and lift the
-- shoulder as the arm rises past level (High Wave: +0.19 studs at 149 degrees).
-- Pose name (upper arm) -> the joint's up axis and the most it lifts.
local function shoulderLifts(rig: Instance): { [string]: { up: Vector3, most: number } }
    local out: { [string]: { up: Vector3, most: number } } = {}
    if not rig:FindFirstChild("UpperTorso") then
        return out
    end
    for _, d in ipairs(rig:GetDescendants()) do
        if d.Name ~= "LeftShoulder" and d.Name ~= "RightShoulder" then
            continue
        end
        local c0: CFrame?, p1: Instance?
        if d:IsA("Motor6D") then
            c0, p1 = d.C0, d.Part1
        elseif d:IsA("AnimationConstraint") and d.Attachment0 and d.Attachment1 then
            c0, p1 = d.Attachment0.CFrame, d.Attachment1.Parent
        end
        if c0 and p1 and p1:IsA("BasePart") then
            out[p1.Name] = { up = c0:VectorToObjectSpace(Vector3.yAxis), most = 0.2 * p1.Size.X }
        end
    end
    return out
end

-- Lift for an arm turned by `cf`: none up to level, easing to the most at 150 degrees.
local function shoulderLift(cf: CFrame, lift: { up: Vector3, most: number }): Vector3
    local down = -lift.up
    local raised = math.deg(math.acos(math.clamp(cf.Rotation:VectorToWorldSpace(down):Dot(down), -1, 1)))
    local t = math.clamp((raised - 90) / 60, 0, 1)
    return lift.up * (lift.most * t * t * (3 - 2 * t))
end

handlers.anim_create = function(payload)
    local rig = resolvePath(payload.rig)
    if not rig then
        return { error = "rig not found: " .. tostring(payload.rig) }
    end
    -- Pose hierarchy: each pose sits under the pose of its joint's Part0.
    local parentOf: { [string]: string } = {}
    local known: { [string]: boolean } = {}
    for _, j in ipairs(jointsOf(rig)) do
        parentOf[j.part1] = j.part0
        known[j.part1] = true
        known[j.part0] = true
    end
    for _, d in ipairs(rig:GetDescendants()) do
        if d:IsA("Bone") then
            known[d.Name] = true
            local p = d.Parent
            if p then
                parentOf[d.Name] = p.Name
                known[p.Name] = true
            end
        end
    end
    if next(known) == nil then
        return { error = "the rig has no Motor6D joints, AnimationConstraints, or Bones; build them with animation rig" }
    end

    local specs = listOf(payload.keyframes)
    local unknown: { [string]: boolean } = {}
    local warnings: { string } = {}
    for i, kf in ipairs(specs) do
        if type(kf) ~= "table" or tonumber(kf.time) == nil then
            return { error = `keyframes[{i}]: needs time` }
        end
        for name, pose in pairs(kf.poses or {}) do
            if not known[name] then
                unknown[name] = true
            end
            local rot = if type(pose) == "table" then toVector3(pose.rotation) else nil
            if rot and (math.abs(rot.X) > 170 or math.abs(rot.Y) > 170 or math.abs(rot.Z) > 170) then
                table.insert(warnings, `keyframes[{i}].{name}: a {math.floor(math.max(math.abs(rot.X), math.abs(rot.Y), math.abs(rot.Z)))} degree rotation; rotations are in degrees`)
            end
        end
    end
    if next(unknown) ~= nil then
        local bad, valid = {}, {}
        for n in pairs(unknown) do
            table.insert(bad, n)
        end
        for n in pairs(known) do
            table.insert(valid, n)
        end
        table.sort(valid)
        return { error = "unknown pose names: " .. table.concat(bad, ", ") .. ". Pose names are the rig's part names: " .. table.concat(valid, ", ") }
    end
    table.sort(specs, function(a, b)
        return (tonumber(a.time) or 0) < (tonumber(b.time) or 0)
    end)

    local defaultStyle = enumFrom(Enum.PoseEasingStyle, payload.easing or "CubicV2") or Enum.PoseEasingStyle.CubicV2
    local defaultDir = enumFrom(Enum.PoseEasingDirection, payload.direction or "InOut") or Enum.PoseEasingDirection.InOut

    return withRecording("MCP animation create", function()
        local ks = Instance.new("KeyframeSequence")
        ks.Name = tostring(payload.name or "Animation")
        ks.Loop = payload.looped == true
        ks.Priority = enumFrom(Enum.AnimationPriority, payload.priority or "Action") or Enum.AnimationPriority.Action
        local keyframes: { Keyframe } = {}
        local keyed: { { [string]: CFrame } } = {}
        local lifts = shoulderLifts(rig)
        local lifted = 0
        for _, spec in ipairs(specs) do
            local kf = Instance.new("Keyframe")
            kf.Time = tonumber(spec.time) :: number
            local poses: { [string]: Pose } = {}
            local function getPose(name: string, depth: number): Pose
                local existing = poses[name]
                if existing then
                    return existing
                end
                local pose = Instance.new("Pose")
                pose.Name = name
                pose.Weight = 0
                pose.CFrame = CFrame.new()
                local parentName = parentOf[name]
                if parentName and depth < 40 then
                    pose.Parent = getPose(parentName, depth + 1)
                else
                    pose.Parent = kf
                end
                poses[name] = pose
                return pose
            end
            local kfStyle = if spec.easing then enumFrom(Enum.PoseEasingStyle, spec.easing) else nil
            local kfDir = if spec.direction then enumFrom(Enum.PoseEasingDirection, spec.direction) else nil
            local set: { [string]: CFrame } = {}
            for name, poseSpec in pairs(spec.poses or {}) do
                local cf = poseCFrame(poseSpec)
                local lift = lifts[name]
                if cf and lift and poseSpec.position == nil then
                    local up = shoulderLift(cf, lift)
                    if up.Magnitude > 1e-3 then
                        cf = CFrame.new(up) * cf
                        lifted += 1
                    end
                end
                if cf then
                    local pose = getPose(name, 0)
                    pose.Weight = 1
                    pose.CFrame = cf
                    local style = if type(poseSpec) == "table" and poseSpec.easing then enumFrom(Enum.PoseEasingStyle, poseSpec.easing) else nil
                    local dir = if type(poseSpec) == "table" and poseSpec.direction then enumFrom(Enum.PoseEasingDirection, poseSpec.direction) else nil
                    pose.EasingStyle = (style or kfStyle or defaultStyle) :: any
                    pose.EasingDirection = (dir or kfDir or defaultDir) :: any
                    set[name] = cf
                end
            end
            kf.Parent = ks
            table.insert(keyframes, kf)
            table.insert(keyed, set)
        end

        local markerCount = 0
        for i, m in ipairs(listOf(payload.markers)) do
            local t = if type(m) == "table" then tonumber(m.time) else nil
            if t == nil or type(m.name) ~= "string" then
                table.insert(warnings, `markers[{i}]: needs time and name`)
                continue
            end
            local target: Keyframe? = nil
            for _, kf in ipairs(keyframes) do
                if math.abs(kf.Time - t) < 1e-4 then
                    target = kf
                    break
                end
            end
            if not target then
                local kf = Instance.new("Keyframe")
                kf.Time = t
                kf.Parent = ks
                target = kf
            end
            local marker = Instance.new("KeyframeMarker")
            marker.Name = m.name
            marker.Value = if m.value ~= nil then tostring(m.value) else ""
            ;(target :: Keyframe):AddMarker(marker)
            markerCount += 1
        end

        if ks.Loop and #keyed >= 2 then
            local first, last = keyed[1], keyed[#keyed]
            local mismatched = {}
            for name, cf in pairs(first) do
                local other = last[name]
                if other and ((cf.Position - other.Position).Magnitude > 0.01 or angleBetween(cf, other) > math.rad(1)) then
                    table.insert(mismatched, name)
                end
            end
            if #mismatched > 0 then
                table.insert(warnings, "looped, but the last keyframe differs from the first for " .. table.concat(mismatched, ", ") .. " (the loop will pop)")
            end
        end

        local parent: Instance
        if payload.save_to then
            local p = resolvePath(payload.save_to)
            if not p then
                error("save_to not found: " .. tostring(payload.save_to))
            end
            parent = p
        else
            parent = animSaveEntry(rig)
        end
        local old = parent:FindFirstChild(ks.Name)
        if old and old:IsA("KeyframeSequence") then
            old.Parent = nil -- undoable, unlike Destroy()
        end
        ks.Parent = parent
        local length = if #keyframes > 0 then keyframes[#keyframes].Time else 0
        return {
            ok = true,
            path = pathOf(ks),
            length = r3(length),
            keyframes = #keyframes,
            markers = markerCount,
            shoulder_lifts = if lifted > 0 then lifted else nil,
            warnings = if #warnings > 0 then warnings else nil,
        }
    end)
end

-- -- preview ----------------------------------------------------------------

local previews: { [Instance]: { track: AnimationTrack, anim: Animation, animator: Animator } } = {}

local function resetRigPose(rig: Instance, animator: Animator?)
    local p = previews[rig]
    if p then
        pcall(function()
            p.track:Stop(0)
        end)
        p.anim:Destroy()
        previews[rig] = nil
    end
    for _, d in ipairs(rig:GetDescendants()) do
        if d:IsA("Motor6D") then
            (d :: Motor6D).Transform = CFrame.new()
        elseif d:IsA("AnimationConstraint") then
            (d :: AnimationConstraint).Transform = CFrame.new()
        elseif d:IsA("Bone") then
            (d :: Bone).Transform = CFrame.new()
        end
    end
    -- In Edit mode nothing re-solves the joints on its own: step once, after the
    -- reset, so the parts move back to the rest pose (and the place isn't saved posed).
    if animator and not RunService:IsRunning() then
        pcall(function()
            animator:StepAnimations(0)
        end)
    end
end

handlers.anim_preview = function(payload)
    local rig = resolvePath(payload.rig)
    if not rig then
        return { error = "rig not found: " .. tostring(payload.rig) }
    end
    local animator, err = getOrCreateAnimator(rig)
    if not animator then
        return { error = err }
    end
    local id: string
    if payload.animation then
        local a = resolvePath(payload.animation)
        if not a then
            return { error = "animation not found: " .. tostring(payload.animation) }
        end
        if a:IsA("KeyframeSequence") then
            id = KeyframeSequenceProvider:RegisterKeyframeSequence(a)
        elseif a:IsA("Animation") then
            id = (a :: Animation).AnimationId
        else
            return { error = "animation must be a KeyframeSequence or an Animation" }
        end
    else
        id = "rbxassetid://" .. tostring(math.floor(tonumber(payload.asset_id) or 0))
    end
    resetRigPose(rig, animator)

    local anim = Instance.new("Animation")
    anim.AnimationId = id
    local okLoad, trackOrErr = pcall(function()
        return (animator :: Animator):LoadAnimation(anim)
    end)
    if not okLoad then
        anim:Destroy()
        return { error = "LoadAnimation failed: " .. tostring(trackOrErr) }
    end
    local track = trackOrErr :: AnimationTrack
    previews[rig] = { track = track, anim = anim, animator = animator :: Animator }
    local deadline = os.clock() + 5
    while track.Length == 0 and os.clock() < deadline do
        task.wait()
    end
    local editMode = not RunService:IsRunning()
    local speed = tonumber(payload.speed) or 1
    if payload.time ~= nil then
        track:Play(0, 1, 0)
        track.TimePosition = math.clamp(tonumber(payload.time) or 0, 0, math.max(track.Length, 0))
        if editMode then
            (animator :: Animator):StepAnimations(0)
        end
    else
        local secs = math.clamp(tonumber(payload.play_seconds) or (if track.Length > 0 then track.Length else 2), 0.1, 30)
        track:Play(0.1, 1, speed)
        local t0 = os.clock()
        while os.clock() - t0 < secs do
            local dt = task.wait()
            if editMode then
                (animator :: Animator):StepAnimations(dt)
            end
        end
        track:AdjustSpeed(0)
    end
    return {
        ok = true,
        length = r3(track.Length),
        time = r3(track.TimePosition),
        looped = track.Looped,
        note = "the rig holds this pose now; take a screenshot (view screenshot), then animation stop restores the rest pose",
    }
end

handlers.anim_stop = function(payload)
    local rig = resolvePath(payload.rig)
    if not rig then
        return { error = "rig not found: " .. tostring(payload.rig) }
    end
    local animator = getOrCreateAnimator(rig)
    local stopped = 0
    if animator then
        for _, t in ipairs(animator:GetPlayingAnimationTracks()) do
            pcall(function()
                t:Stop(0)
            end)
            stopped += 1
        end
    end
    resetRigPose(rig, animator)
    return { ok = true, stopped = stopped }
end

local function findKeyframeSequence(path: any): (KeyframeSequence?, string?)
    local ks = resolvePath(path)
    if not ks then
        return nil, "animation not found: " .. tostring(path)
    end
    if not ks:IsA("KeyframeSequence") then
        return nil, `{pathOf(ks)} is a {ks.ClassName}, not a KeyframeSequence`
    end
    return ks :: KeyframeSequence, nil
end

handlers.anim_info = function(payload)
    local ks, err = findKeyframeSequence(payload.animation)
    if not ks then
        return { error = err }
    end
    local times, markers = {}, {}
    local jointSet: { [string]: boolean } = {}
    local length = 0
    for _, kf in ipairs(ks:GetKeyframes()) do
        local k = kf :: Keyframe
        table.insert(times, r3(k.Time))
        length = math.max(length, k.Time)
        for _, d in ipairs(k:GetDescendants()) do
            if d:IsA("Pose") and (d :: Pose).Weight > 0 then
                jointSet[d.Name] = true
            end
        end
        for _, m in ipairs(k:GetMarkers()) do
            table.insert(markers, { time = r3(k.Time), name = m.Name, value = (m :: KeyframeMarker).Value })
        end
    end
    table.sort(times)
    local joints = {}
    for n in pairs(jointSet) do
        table.insert(joints, n)
    end
    table.sort(joints)
    return {
        path = pathOf(ks),
        length = r3(length),
        looped = ks.Loop,
        priority = ks.Priority.Name,
        keyframe_times = times,
        animated_joints = joints,
        markers = markers,
    }
end

local B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
local B64_BYTES = { string.byte(B64, 1, 64) }

local function base64(buf: buffer): string
    local len = buffer.len(buf)
    local parts = table.create(math.ceil(len / 3))
    for i = 0, len - 1, 3 do
        local a = buffer.readu8(buf, i)
        local b = if i + 1 < len then buffer.readu8(buf, i + 1) else 0
        local c = if i + 2 < len then buffer.readu8(buf, i + 2) else 0
        local n = a * 65536 + b * 256 + c
        local c1 = B64_BYTES[bit32.extract(n, 18, 6) + 1]
        local c2 = B64_BYTES[bit32.extract(n, 12, 6) + 1]
        local c3 = if i + 1 < len then B64_BYTES[bit32.extract(n, 6, 6) + 1] else 61 -- "="
        local c4 = if i + 2 < len then B64_BYTES[bit32.extract(n, 0, 6) + 1] else 61
        table.insert(parts, string.char(c1, c2, c3, c4))
    end
    return table.concat(parts)
end

-- Serialize a KeyframeSequence to .rbxm bytes (base64) for an Open Cloud upload.
handlers.anim_serialize = function(payload)
    local ks, err = findKeyframeSequence(payload.animation)
    if not ks then
        return { error = err }
    end
    local ok, buf = pcall(function()
        return SerializationService:SerializeInstancesAsync({ ks })
    end)
    if not ok or typeof(buf) ~= "buffer" then
        return { error = "SerializeInstancesAsync failed: " .. tostring(buf) }
    end
    return { ok = true, name = ks.Name, bytes = buffer.len(buf), base64 = base64(buf) }
end

-- Without Open Cloud: select the sequence and open Studio's publish dialog.
handlers.anim_publish_dialog = function(payload)
    local ks, err = findKeyframeSequence(payload.animation)
    if not ks then
        return { error = err }
    end
    Selection:Set({ ks })
    task.spawn(function()
        pcall(function()
            plugin:SaveSelectedToRoblox()
        end)
    end)
    return { ok = true, opened = true, animation = pathOf(ks) }
end

-- playtest npc: spawn a character model (an avatar, or a plain default body).
handlers.create_humanoid_model = function(payload)
    local parent = resolvePath(payload.parent or "Workspace")
    if not parent then
        return { error = "parent not found" }
    end
    local model, err = buildCharacter("R15", tonumber(payload.user_id))
    if not model then
        return { error = err }
    end
    return withRecording("MCP npc", function()
        local m = model :: Model
        m.Name = tostring(payload.name or "NPC")
        standAt(m, toVector3(payload.position) or Vector3.zero)
        m.Parent = parent
        return { ok = true, path = pathOf(m) }
    end)
end
end -- animation
