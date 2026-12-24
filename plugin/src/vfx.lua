-- ---------------------------------------------------------------------------
-- vfx: tuned effect presets built from Roblox's built-in particle textures
-- ---------------------------------------------------------------------------
do

local TEX_SPARKLE = "rbxasset://textures/particles/sparkles_main.dds"
local TEX_FIRE = "rbxasset://textures/particles/fire_main.dds"
local TEX_SPARK = "rbxasset://textures/particles/fire_sparks_main.dds"
local TEX_SMOKE = "rbxasset://textures/particles/smoke_main.dds"

-- kind: point (Attachment), area (emits from a part's volume), beam, trail.
-- Emitters with `burst` have Rate 0 and an EmitCount attribute: play them with
-- vfx emit, or in a script: emitter:Emit(emitter:GetAttribute("EmitCount")).
local VFX_PRESETS: { [string]: any } = {
    sparkles = {
        kind = "point",
        about = "twinkling gold sparkles (pickups, rare items)",
        emitters = {
            Sparkles = { Texture = TEX_SPARKLE, Rate = 12, Lifetime = { 0.6, 1.2 }, Speed = { 0.5, 2 }, SpreadAngle = { 180, 180 }, Size = { { 0, 0 }, { 0.2, 0.35 }, { 1, 0 } }, Transparency = { { 0, 0.2 }, { 1, 1 } }, LightEmission = 1, LightInfluence = 0, Color = { "#FFF6C8", "#FFD54A" }, Rotation = { 0, 360 }, RotSpeed = { -90, 90 }, Drag = 2 },
        },
    },
    fire = {
        kind = "point",
        about = "campfire / torch flame with embers and a warm light",
        emitters = {
            Flames = { Texture = TEX_FIRE, Rate = 30, Lifetime = { 0.5, 0.9 }, Speed = { 2, 4 }, SpreadAngle = { 10, 10 }, EmissionDirection = "Top", Size = { { 0, 1.2 }, { 0.6, 0.9 }, { 1, 0.2 } }, Transparency = { { 0, 0.6 }, { 0.2, 0.1 }, { 1, 1 } }, Color = { { 0, "#FFE08A" }, { 0.5, "#FF7A1A" }, { 1, "#8A1A00" } }, LightEmission = 1, LightInfluence = 0, Acceleration = { 0, 3, 0 }, Rotation = { -30, 30 }, RotSpeed = { -30, 30 } },
            Embers = { Texture = TEX_SPARK, Rate = 6, Lifetime = { 1, 2 }, Speed = { 3, 6 }, SpreadAngle = { 25, 25 }, EmissionDirection = "Top", Size = { { 0, 0.15 }, { 1, 0 } }, Color = "#FFB347", LightEmission = 1, Acceleration = { 0, 2, 0 }, Drag = 1 },
        },
        light = { Color = "#FF9A3C", Brightness = 2, Range = 12, Shadows = true },
    },
    smoke = {
        kind = "point",
        about = "slow rising gray smoke (chimneys, wreckage)",
        emitters = {
            Smoke = { Texture = TEX_SMOKE, Rate = 6, Lifetime = { 3, 5 }, Speed = { 1, 2 }, SpreadAngle = { 15, 15 }, EmissionDirection = "Top", Size = { { 0, 1 }, { 1, 5 } }, Transparency = { { 0, 0.6 }, { 0.3, 0.5 }, { 1, 1 } }, Color = "#6E6E6E", LightInfluence = 1, Rotation = { 0, 360 }, RotSpeed = { -15, 15 }, Acceleration = { 0, 0.5, 0 }, Drag = 0.5 },
        },
    },
    embers = {
        kind = "point",
        about = "glowing embers drifting upward (forges, lava, ambience)",
        emitters = {
            Embers = { Texture = TEX_SPARK, Rate = 15, Lifetime = { 2, 4 }, Speed = { 1, 3 }, SpreadAngle = { 40, 40 }, EmissionDirection = "Top", Size = { { 0, 0.2 }, { 1, 0 } }, Color = { { 0, "#FFD27A" }, { 1, "#FF4A1A" } }, LightEmission = 1, Acceleration = { 0, 1.5, 0 }, Drag = 0.5 },
        },
    },
    explosion = {
        kind = "point",
        about = "burst: flash, fireball, sparks, and smoke",
        emitters = {
            Flash = { burst = 2, Texture = TEX_FIRE, Lifetime = { 0.15, 0.25 }, Speed = 0, Size = { { 0, 2 }, { 1, 10 } }, Transparency = { { 0, 0 }, { 1, 1 } }, Color = "#FFF1C1", LightEmission = 1, LightInfluence = 0 },
            Fireball = { burst = 20, Texture = TEX_FIRE, Lifetime = { 0.4, 0.8 }, Speed = { 8, 16 }, SpreadAngle = { 180, 180 }, Size = { { 0, 3 }, { 1, 6 } }, Transparency = { { 0, 0 }, { 0.5, 0.3 }, { 1, 1 } }, Color = { { 0, "#FFE08A" }, { 0.4, "#FF6A00" }, { 1, "#3A1A0A" } }, LightEmission = 0.8, LightInfluence = 0, Drag = 4, Rotation = { 0, 360 } },
            Sparks = { burst = 30, Texture = TEX_SPARK, Lifetime = { 0.5, 1.2 }, Speed = { 30, 60 }, SpreadAngle = { 180, 180 }, Size = { { 0, 0.4 }, { 1, 0 } }, Color = "#FFC060", LightEmission = 1, Drag = 3, Acceleration = { 0, -20, 0 }, Orientation = "VelocityParallel" },
            Smoke = { burst = 12, Texture = TEX_SMOKE, Lifetime = { 2, 3.5 }, Speed = { 4, 10 }, SpreadAngle = { 180, 180 }, Size = { { 0, 3 }, { 1, 9 } }, Transparency = { { 0, 0.3 }, { 1, 1 } }, Color = "#3C3C3C", Drag = 2, Acceleration = { 0, 2, 0 }, Rotation = { 0, 360 } },
        },
    },
    hit = {
        kind = "point",
        about = "burst: small impact sparks and flash (melee, bullets)",
        emitters = {
            Sparks = { burst = 12, Texture = TEX_SPARK, Lifetime = { 0.2, 0.4 }, Speed = { 15, 30 }, SpreadAngle = { 60, 60 }, Size = { { 0, 0.3 }, { 1, 0 } }, Color = "#FFFFFF", LightEmission = 1, Drag = 5, Orientation = "VelocityParallel" },
            Flash = { burst = 1, Texture = TEX_SPARKLE, Lifetime = { 0.08, 0.12 }, Speed = 0, Size = { { 0, 1 }, { 1, 2.5 } }, Transparency = { { 0, 0 }, { 1, 1 } }, LightEmission = 1, LightInfluence = 0 },
        },
    },
    dust = {
        kind = "point",
        about = "burst: dust puff (landing, footsteps, sliding)",
        emitters = {
            Dust = { burst = 10, Texture = TEX_SMOKE, Lifetime = { 0.6, 1.2 }, Speed = { 3, 6 }, SpreadAngle = { 80, 80 }, EmissionDirection = "Top", Size = { { 0, 0.8 }, { 1, 2.5 } }, Transparency = { { 0, 0.5 }, { 1, 1 } }, Color = "#B8A58A", Drag = 4, Acceleration = { 0, 0.5, 0 }, LightInfluence = 1, Rotation = { 0, 360 } },
        },
    },
    heal = {
        kind = "point",
        about = "rising green sparkles (healing, buffs)",
        emitters = {
            Heal = { Texture = TEX_SPARKLE, Rate = 10, Lifetime = { 1, 1.6 }, Speed = { 2, 3.5 }, SpreadAngle = { 15, 15 }, EmissionDirection = "Top", Size = { { 0, 0.3 }, { 0.5, 0.45 }, { 1, 0 } }, Color = { "#B6FFB0", "#3DDC84" }, LightEmission = 1, LightInfluence = 0, Drag = 1 },
        },
    },
    magic_aura = {
        kind = "point",
        about = "swirling purple-blue motes with a soft light (magic items, portals)",
        emitters = {
            Aura = { Texture = TEX_SPARKLE, Rate = 20, Lifetime = { 1, 2 }, Speed = { 0.5, 1.5 }, SpreadAngle = { 180, 180 }, Size = { { 0, 0.25 }, { 0.5, 0.4 }, { 1, 0 } }, Color = { "#C79BFF", "#5B8CFF" }, LightEmission = 1, LightInfluence = 0, RotSpeed = { -180, 180 }, Drag = 1, Acceleration = { 0, 1, 0 } },
        },
        light = { Color = "#9B7BFF", Brightness = 1, Range = 8 },
    },
    confetti = {
        kind = "point",
        about = "burst: colorful confetti shower (wins, rewards)",
        emitters = {
            Confetti = { burst = 60, Texture = TEX_SPARKLE, Lifetime = { 2, 3 }, Speed = { 20, 35 }, SpreadAngle = { 35, 35 }, EmissionDirection = "Top", Size = 0.3, Color = { { 0, "#FF4D6D" }, { 0.25, "#FFD23F" }, { 0.5, "#3BCEAC" }, { 0.75, "#4D96FF" }, { 1, "#B15EFF" } }, Acceleration = { 0, -15, 0 }, Drag = 1.5, Rotation = { 0, 360 }, RotSpeed = { -360, 360 }, LightEmission = 0.3 },
        },
    },
    rain = {
        kind = "area",
        about = "rain falling from an 80x80 stud area (place it above the play area)",
        emitters = {
            Rain = { Texture = TEX_SPARKLE, Rate = 400, Lifetime = { 1, 1.5 }, Speed = { 60, 80 }, EmissionDirection = "Bottom", Shape = "Box", ShapeStyle = "Volume", Size = 0.2, Squash = 3, Orientation = "VelocityParallel", Color = "#AFC8E0", Transparency = 0.4, LightInfluence = 1, Acceleration = { 0, -10, 0 } },
        },
    },
    snow = {
        kind = "area",
        about = "snow drifting down from an 80x80 stud area",
        emitters = {
            Snow = { Texture = TEX_SPARKLE, Rate = 120, Lifetime = { 6, 10 }, Speed = { 3, 6 }, EmissionDirection = "Bottom", Shape = "Box", ShapeStyle = "Volume", Size = { { 0, 0.25 }, { 1, 0.2 } }, Color = "#FFFFFF", Transparency = { { 0, 0.1 }, { 0.9, 0.2 }, { 1, 1 } }, RotSpeed = { -60, 60 }, Acceleration = { 1, -1, 0.5 }, Drag = 0.3, LightInfluence = 1 },
        },
    },
    bubbles = {
        kind = "point",
        about = "rising bubbles (underwater, potions)",
        emitters = {
            Bubbles = { Texture = TEX_SPARKLE, Rate = 6, Lifetime = { 2, 4 }, Speed = { 2, 4 }, SpreadAngle = { 15, 15 }, EmissionDirection = "Top", Size = { { 0, 0.2 }, { 1, 0.45 } }, Transparency = { { 0, 0.3 }, { 0.8, 0.4 }, { 1, 1 } }, Color = "#CFF6FF", LightEmission = 0.3, Acceleration = { 0, 1, 0 }, Drag = 0.8, RotSpeed = { -40, 40 } },
        },
    },
    light_flash = {
        kind = "point",
        about = "burst: a bright flash sprite (muzzle flash, spell cast); pair with a PointLight tween in scripts",
        emitters = {
            Flash = { burst = 1, Texture = TEX_SPARKLE, Lifetime = { 0.1, 0.15 }, Speed = 0, Size = { { 0, 2 }, { 1, 6 } }, Transparency = { { 0, 0 }, { 1, 1 } }, Color = "#FFFFFF", LightEmission = 1, LightInfluence = 0 },
        },
    },
    beam = {
        kind = "beam",
        about = "glowing beam between two parts (lasers, links, tethers)",
        beam = { Color = { "#7FDBFF", "#B388FF" }, Width0 = 0.6, Width1 = 0.6, LightEmission = 1, LightInfluence = 0, FaceCamera = true, Segments = 12, Transparency = 0.1 },
    },
    trail = {
        kind = "trail",
        about = "motion trail on a moving part (swords, projectiles, dashes)",
        trail = { Lifetime = 0.35, MinLength = 0.05, Color = { "#FFFFFF", "#7FDBFF" }, Transparency = { { 0, 0.2 }, { 1, 1 } }, WidthScale = { { 0, 1 }, { 1, 0 } }, LightEmission = 0.6, FaceCamera = true },
    },
}

-- Scale sizes, speeds, and ranges of an effect by `f`.
local function scaleEffect(inst: Instance, f: number)
    local function scaleSeq(seq: NumberSequence): NumberSequence
        local kps = {}
        for _, kp in ipairs(seq.Keypoints) do
            table.insert(kps, NumberSequenceKeypoint.new(kp.Time, kp.Value * f, kp.Envelope * f))
        end
        return NumberSequence.new(kps)
    end
    if inst:IsA("ParticleEmitter") then
        inst.Size = scaleSeq(inst.Size)
        inst.Speed = NumberRange.new(inst.Speed.Min * f, inst.Speed.Max * f)
        inst.Acceleration *= f
    elseif inst:IsA("Light") then
        (inst :: any).Range *= f
    elseif inst:IsA("Beam") then
        inst.Width0 *= f
        inst.Width1 *= f
    end
end

local function buildEmitter(name: string, props: any, errors: { string }): ParticleEmitter
    local e = Instance.new("ParticleEmitter")
    e.Name = name
    local p = table.clone(props)
    local burst = p.burst
    p.burst = nil
    applyProps(e, p, errors, name, nil, nil)
    if burst then
        e.Rate = 0
        e:SetAttribute("EmitCount", burst)
    end
    return e
end

-- Apply caller overrides to every created instance that has the property.
local function applyOverrides(created: { Instance }, overrides: any, errors: { string })
    if type(overrides) ~= "table" then
        return
    end
    local props = table.clone(overrides)
    local scale = tonumber(props.scale)
    props.scale = nil
    for key, raw in pairs(props) do
        local used = false
        for _, inst in ipairs(created) do
            if readProp(inst, key) then
                local ok, err = setProperty(inst, key, raw)
                if ok then
                    used = true
                else
                    table.insert(errors, `{inst.Name}.{key}: {err}`)
                end
            end
        end
        if not used then
            table.insert(errors, `properties.{key}: no part of this effect has that property`)
        end
    end
    if scale and scale > 0 then
        for _, inst in ipairs(created) do
            scaleEffect(inst, scale)
        end
    end
end

-- The attachment an effect is built into on `parent` (a Part, Attachment, or Model).
local function effectHost(parent: Instance): BasePart?
    if parent:IsA("BasePart") then
        return parent
    end
    if parent:IsA("Model") then
        return (parent :: Model).PrimaryPart or parent:FindFirstChildWhichIsA("BasePart", true) :: BasePart?
    end
    return nil
end

handlers.vfx_create = function(payload)
    local preset = VFX_PRESETS[payload.preset]
    if not preset then
        return { error = "unknown preset: " .. tostring(payload.preset) }
    end
    local name = tostring(payload.name or payload.preset)
    return withRecording("MCP vfx create", function()
        local errors: { string } = {}
        local created: { Instance } = {}
        local root: Instance

        if preset.kind == "beam" then
            local function endpoint(path: any, attName: string): Attachment
                local inst = resolvePath(path)
                if not inst then
                    error("beam end not found: " .. tostring(path))
                end
                if inst:IsA("Attachment") then
                    return inst
                end
                local host = effectHost(inst)
                if not host then
                    error(`{pathOf(inst)} can't hold a beam end (use a Part, Model, or Attachment)`)
                end
                local att = Instance.new("Attachment")
                att.Name = attName
                att.Parent = host
                return att
            end
            local beam = Instance.new("Beam")
            beam.Name = name
            applyProps(beam, preset.beam, errors, name, nil, nil)
            table.insert(created, beam)
            applyOverrides(created, payload.properties, errors)
            if payload.template then
                beam.Parent = ensureChild(game:GetService("ReplicatedStorage"), "Folder", "VFX")
                return withErrors({ path = pathOf(beam), preset = payload.preset, template = true, note = "set Attachment0/Attachment1 in the script that uses it" }, errors)
            end
            local a0 = endpoint(payload.from, name .. "_A0")
            local a1 = endpoint(payload.to, name .. "_A1")
            beam.Attachment0 = a0
            beam.Attachment1 = a1
            beam.Parent = a0.Parent
            return withErrors({ path = pathOf(beam), preset = payload.preset }, errors)
        end

        if preset.kind == "trail" then
            local trail = Instance.new("Trail")
            trail.Name = name
            applyProps(trail, preset.trail, errors, name, nil, nil)
            table.insert(created, trail)
            applyOverrides(created, payload.properties, errors)
            if payload.template then
                trail.Parent = ensureChild(game:GetService("ReplicatedStorage"), "Folder", "VFX")
                return withErrors({ path = pathOf(trail), preset = payload.preset, template = true, note = "the script adds two Attachments to the moving part and sets Attachment0/Attachment1" }, errors)
            end
            local parentInst = resolvePath(payload.parent)
            local host = if parentInst then effectHost(parentInst) else nil
            if not host then
                error("trail needs `parent`: the moving Part (or a Model with parts)")
            end
            local h = host :: BasePart
            local top = Instance.new("Attachment")
            top.Name = name .. "_Top"
            top.Position = Vector3.new(0, h.Size.Y / 2, 0)
            top.Parent = h
            local bottom = Instance.new("Attachment")
            bottom.Name = name .. "_Bottom"
            bottom.Position = Vector3.new(0, -h.Size.Y / 2, 0)
            bottom.Parent = h
            trail.Attachment0 = top
            trail.Attachment1 = bottom
            trail.Parent = h
            return withErrors({ path = pathOf(trail), preset = payload.preset, note = "trails only draw while the part moves" }, errors)
        end

        -- Particle presets.
        local isArea = preset.kind == "area"
        local container: Instance
        if payload.template then
            local folder = ensureChild(game:GetService("ReplicatedStorage"), "Folder", "VFX")
            local old = folder:FindFirstChild(name)
            if old then
                old.Parent = nil -- undoable, unlike Destroy()
            end
            if isArea then
                local part = invisiblePart(name, Vector3.new(80, 1, 80), Vector3.zero)
                container = part
            else
                local att = Instance.new("Attachment")
                att.Name = name
                container = att
            end
            root = container
        else
            local parentInst = if payload.parent then resolvePath(payload.parent) else nil
            if payload.parent and not parentInst then
                error("parent not found: " .. tostring(payload.parent))
            end
            local position = toVector3(payload.position)
            if isArea then
                if parentInst and parentInst:IsA("BasePart") then
                    container = parentInst
                    root = parentInst
                else
                    local pos = position or (if parentInst then (effectHost(parentInst) or workspace.Terrain).Position + Vector3.new(0, 60, 0) else Vector3.new(0, 60, 0))
                    local part = invisiblePart(name, Vector3.new(80, 1, 80), pos)
                    part.Parent = workspace
                    container = part
                    root = part
                end
            elseif parentInst and parentInst:IsA("Attachment") then
                container = parentInst
                root = parentInst
            else
                local host: BasePart
                if parentInst then
                    local h = effectHost(parentInst)
                    if not h then
                        error(`{pathOf(parentInst)} can't hold an effect (use a Part, Model, or Attachment)`)
                    end
                    host = h :: BasePart
                else
                    if not position then
                        error("give `parent` or `position`")
                    end
                    local holder = invisiblePart(name .. "Holder", Vector3.one, position :: Vector3)
                    holder.Parent = workspace
                    host = holder
                end
                local att = Instance.new("Attachment")
                att.Name = name
                att.Parent = host
                container = att
                root = att
            end
        end

        local names = {}
        for emitterName in pairs(preset.emitters) do
            table.insert(names, emitterName)
        end
        table.sort(names)
        for _, emitterName in ipairs(names) do
            local e = buildEmitter(emitterName, preset.emitters[emitterName], errors)
            e.Parent = container
            table.insert(created, e)
        end
        if preset.light then
            local light = Instance.new("PointLight")
            light.Name = name .. "Light"
            applyProps(light, preset.light, errors, "light", nil, nil)
            light.Parent = container
            table.insert(created, light)
        end
        applyOverrides(created, payload.properties, errors)
        if payload.template then
            root.Parent = ensureChild(game:GetService("ReplicatedStorage"), "Folder", "VFX")
        end
        local bursts = 0
        for _, inst in ipairs(created) do
            if inst:GetAttribute("EmitCount") then
                bursts += 1
            end
        end
        local out: any = { path = pathOf(root), preset = payload.preset, emitters = #created, template = payload.template or nil }
        if bursts > 0 then
            out.note = "burst effect: nothing shows until emitted; preview with vfx emit, and in scripts call emitter:Emit(emitter:GetAttribute(\"EmitCount\"))"
        end
        return withErrors(out, errors)
    end)
end

handlers.vfx_emit = function(payload)
    local found, missing = resolveMany(payload.paths)
    local emitters, particles = 0, 0
    for _, inst in ipairs(found) do
        local list: { Instance } = {}
        if inst:IsA("ParticleEmitter") then
            table.insert(list, inst)
        end
        for _, d in ipairs(inst:GetDescendants()) do
            if d:IsA("ParticleEmitter") then
                table.insert(list, d)
            end
        end
        for _, e in ipairs(list) do
            local count = math.clamp(math.floor(tonumber(payload.count) or tonumber(e:GetAttribute("EmitCount")) or 20), 1, 500)
            ;(e :: ParticleEmitter):Emit(count)
            emitters += 1
            particles += count
        end
    end
    local out: any = { ok = emitters > 0, emitters = emitters, particles = particles }
    if #missing > 0 then
        out.errors = { "not found: " .. table.concat(missing, ", ") }
    end
    if emitters == 0 then
        out.error = "no ParticleEmitters under those paths"
    end
    return out
end

handlers.vfx_presets = function(_payload)
    local list = {}
    for name, p in pairs(VFX_PRESETS) do
        local parts = {}
        for emitterName, e in pairs(p.emitters or {}) do
            table.insert(parts, emitterName .. (if e.burst then ` (burst {e.burst})` else ""))
        end
        table.sort(parts)
        table.insert(list, { name = name, kind = p.kind, about = p.about, emitters = if #parts > 0 then parts else nil })
    end
    table.sort(list, function(a, b)
        return a.name < b.name
    end)
    return { presets = list }
end
end -- vfx
