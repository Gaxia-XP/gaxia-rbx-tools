-- ---------------------------------------------------------------------------
-- audio
-- ---------------------------------------------------------------------------
do

local audioPreviews: { Instance } = {}

handlers.audio_preview = function(payload)
    local id = math.floor(tonumber(payload.sound_id) or 0)
    if id <= 0 then
        return { error = "sound_id must be a numeric asset id" }
    end
    local sound = Instance.new("Sound")
    sound.Name = "MCP_AudioPreview"
    sound.Archivable = false
    sound.SoundId = "rbxassetid://" .. tostring(id)
    sound.Volume = math.clamp(tonumber(payload.volume) or 0.5, 0, 10)
    local pos = toVector3(payload.position)
    local holder: Instance = sound
    if pos then
        local part = invisiblePart("MCP_AudioPreview", Vector3.one, pos)
        part.Archivable = false
        part.Parent = workspace
        sound.Parent = part
        holder = part
    else
        sound.Parent = SoundService
    end
    local logs = {}
    local conn = LogService.MessageOut:Connect(function(msg)
        if string.find(msg, tostring(id), 1, true) then
            table.insert(logs, msg)
        end
    end)
    local deadline = os.clock() + 8
    while not sound.IsLoaded and os.clock() < deadline and #logs == 0 do
        task.wait(0.1)
    end
    conn:Disconnect()
    if not sound.IsLoaded then
        holder:Destroy()
        return {
            ok = false,
            loaded = false,
            error = if #logs > 0 then logs[1] else "didn't load within 8 s: wrong id, not an audio asset, or not shared with this experience",
        }
    end
    local duration = math.clamp(tonumber(payload.duration) or 3, 0.1, 60)
    -- PlayLocalSound works in Edit mode; a positioned preview plays in 3D instead.
    local playedLocal = not pos and pcall(function()
        SoundService:PlayLocalSound(sound)
    end)
    if not playedLocal then
        sound:Play()
    end
    table.insert(audioPreviews, holder)
    task.delay(duration, function()
        if holder.Parent then
            holder:Destroy()
        end
    end)
    local info: any = nil
    pcall(function()
        info = MarketplaceService:GetProductInfoAsync(id)
    end)
    return {
        ok = true,
        loaded = true,
        length = r3(sound.TimeLength),
        name = if info then info.Name else nil,
        creator = if info and info.Creator then info.Creator.Name else nil,
        playing_for = duration,
    }
end

handlers.audio_stop = function(_payload)
    local stopped = 0
    for _, inst in ipairs(audioPreviews) do
        if inst.Parent then
            inst:Destroy()
            stopped += 1
        end
    end
    table.clear(audioPreviews)
    return { ok = true, stopped = stopped }
end

local SOUND_EFFECTS: { [string]: string } = {
    reverb = "ReverbSoundEffect",
    equalizer = "EqualizerSoundEffect",
    compressor = "CompressorSoundEffect",
    echo = "EchoSoundEffect",
    chorus = "ChorusSoundEffect",
    distortion = "DistortionSoundEffect",
    flange = "FlangeSoundEffect",
    pitchshift = "PitchShiftSoundEffect",
    pitch_shift = "PitchShiftSoundEffect",
    tremolo = "TremoloSoundEffect",
}

local function addSoundEffects(parent: Instance, effects: any, errors: { string }, label: string)
    for i, fx in ipairs(listOf(effects)) do
        local className = if type(fx) == "table" then SOUND_EFFECTS[string.lower(tostring(fx.type))] else nil
        if not className then
            table.insert(errors, `{label}.effects[{i}]: type must be Reverb, Equalizer, Compressor, Echo, Chorus, Distortion, Flange, PitchShift, or Tremolo`)
            continue
        end
        local e = Instance.new(className)
        local props = table.clone(fx)
        props.type = nil
        applyProps(e, props, errors, `{label}.{className}`, nil, nil)
        e.Parent = parent
    end
end

local function soundGroup(name: string): Instance
    local existing = SoundService:FindFirstChild(name)
    if existing and existing:IsA("SoundGroup") then
        return existing
    end
    local g = Instance.new("SoundGroup")
    g.Name = name
    g.Parent = SoundService
    return g
end

handlers.audio_create = function(payload)
    return withRecording("MCP audio create", function()
        local errors: { string } = {}
        local groups, sounds = {}, {}
        for i, gs in ipairs(listOf(payload.groups)) do
            if type(gs) ~= "table" or type(gs.name) ~= "string" then
                table.insert(errors, `groups[{i}]: needs name`)
                continue
            end
            local g = soundGroup(gs.name)
            if gs.volume ~= nil then
                setProperty(g, "Volume", gs.volume)
            end
            if gs.effects then
                addSoundEffects(g, gs.effects, errors, gs.name)
            end
            table.insert(groups, pathOf(g))
        end
        for i, item in ipairs(listOf(payload.items)) do
            if type(item) ~= "table" or item.sound_id == nil then
                table.insert(errors, `items[{i}]: needs sound_id`)
                continue
            end
            local parent = resolvePath(item.parent or "SoundService")
            if not parent then
                table.insert(errors, `items[{i}]: parent not found: {item.parent}`)
                continue
            end
            local s = Instance.new("Sound")
            local label = tostring(item.name or `items[{i}]`)
            s.Name = tostring(item.name or "Sound")
            local props: { [string]: any } = { SoundId = item.sound_id, Volume = item.volume or 0.5, Looped = item.looped == true }
            if item.playback_speed ~= nil then
                props.PlaybackSpeed = item.playback_speed
            end
            if type(item.rolloff) == "table" then
                props.RollOffMinDistance = item.rolloff.min
                props.RollOffMaxDistance = item.rolloff.max
                props.RollOffMode = item.rolloff.mode
            end
            applyProps(s, props, errors, label, nil, nil)
            applyProps(s, item.properties, errors, label, nil, nil)
            if type(item.group) == "string" then
                s.SoundGroup = soundGroup(item.group) :: SoundGroup
            end
            addSoundEffects(s, item.effects, errors, label)
            s.Parent = parent
            local spatial = parent:IsA("BasePart") or parent:IsA("Attachment")
            table.insert(sounds, { path = pathOf(s), spatial = spatial })
        end
        return withErrors({ sounds = sounds, groups = groups }, errors)
    end)
end

handlers.audio_inspect = function(payload)
    local root = resolvePath(payload.root or "game")
    if not root then
        return { error = "root not found: " .. tostring(payload.root) }
    end
    local sounds, groups = {}, {}
    local total = 0
    for _, d in ipairs(root:GetDescendants()) do
        if d:IsA("Sound") then
            total += 1
            if #sounds < 150 then
                local s = d :: Sound
                local parent = s.Parent
                table.insert(sounds, {
                    path = pathOf(s),
                    id = string.match(s.SoundId, "%d+"),
                    volume = r3(s.Volume),
                    looped = s.Looped or nil,
                    playing = s.Playing or nil,
                    group = if s.SoundGroup then s.SoundGroup.Name else nil,
                    spatial = if parent and (parent:IsA("BasePart") or parent:IsA("Attachment")) then true else nil,
                })
            end
        elseif d:IsA("SoundGroup") then
            local fx = {}
            for _, c in ipairs(d:GetChildren()) do
                if c:IsA("SoundEffect") then
                    table.insert(fx, c.ClassName)
                end
            end
            table.insert(groups, { path = pathOf(d), volume = r3((d :: SoundGroup).Volume), effects = if #fx > 0 then fx else nil })
        end
    end
    return { sounds = sounds, total = total, groups = groups }
end
end -- audio
