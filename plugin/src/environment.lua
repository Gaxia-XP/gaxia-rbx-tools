-- ---------------------------------------------------------------------------
-- environment: lighting, atmosphere, sky, clouds, post effects
-- ---------------------------------------------------------------------------
do

local EFFECT_CLASSES: { [string]: string } = {
    bloom = "BloomEffect",
    color_correction = "ColorCorrectionEffect",
    sun_rays = "SunRaysEffect",
    depth_of_field = "DepthOfFieldEffect",
    blur = "BlurEffect",
}

local ENV_PRESETS: { [string]: any } = {
    day = {
        lighting = { ClockTime = 14, Brightness = 3, Ambient = "#464646", OutdoorAmbient = "#808080", ExposureCompensation = 0, EnvironmentDiffuseScale = 1, EnvironmentSpecularScale = 1, GlobalShadows = true },
        atmosphere = { Density = 0.3, Offset = 0.25, Color = "#C7CED6", Decay = "#6A7480", Glare = 0, Haze = 0.5 },
        clouds = { Cover = 0.5, Density = 0.7, Color = "#FFFFFF" },
        sky = { StarCount = 3000, CelestialBodiesShown = true },
        effects = { bloom = { Intensity = 0.4, Size = 24, Threshold = 1.8 }, color_correction = { Brightness = 0, Contrast = 0.05, Saturation = 0.05, TintColor = "#FFFFFF" }, sun_rays = { Intensity = 0.05, Spread = 0.6 } },
    },
    morning = {
        lighting = { ClockTime = 7.2, Brightness = 2, Ambient = "#3C3A3A", OutdoorAmbient = "#8A7F74", ExposureCompensation = 0.1, EnvironmentDiffuseScale = 1, EnvironmentSpecularScale = 1, GlobalShadows = true },
        atmosphere = { Density = 0.35, Offset = 0.3, Color = "#E8D6BC", Decay = "#A07052", Glare = 0.4, Haze = 1.2 },
        clouds = { Cover = 0.45, Density = 0.6, Color = "#FFEBD6" },
        sky = { StarCount = 3000, CelestialBodiesShown = true },
        effects = { bloom = { Intensity = 0.5, Size = 28, Threshold = 1.6 }, color_correction = { Brightness = 0, Contrast = 0.05, Saturation = 0.08, TintColor = "#FFF4E6" }, sun_rays = { Intensity = 0.12, Spread = 0.8 } },
    },
    sunset = {
        lighting = { ClockTime = 17.8, Brightness = 2, Ambient = "#3C2A28", OutdoorAmbient = "#8C5E4A", ExposureCompensation = 0.1, EnvironmentDiffuseScale = 1, EnvironmentSpecularScale = 1, GlobalShadows = true },
        atmosphere = { Density = 0.4, Offset = 0.2, Color = "#FFB27A", Decay = "#9A4F3A", Glare = 1, Haze = 2 },
        clouds = { Cover = 0.55, Density = 0.6, Color = "#FFC7A0" },
        sky = { StarCount = 3000, CelestialBodiesShown = true },
        effects = { bloom = { Intensity = 0.6, Size = 30, Threshold = 1.4 }, color_correction = { Brightness = 0, Contrast = 0.08, Saturation = 0.12, TintColor = "#FFE6D2" }, sun_rays = { Intensity = 0.15, Spread = 0.9 } },
    },
    night = {
        lighting = { ClockTime = 0, Brightness = 1, Ambient = "#1E2230", OutdoorAmbient = "#2A3148", ExposureCompensation = 0.2, EnvironmentDiffuseScale = 0.6, EnvironmentSpecularScale = 0.6, GlobalShadows = true },
        atmosphere = { Density = 0.35, Offset = 0.1, Color = "#3A4660", Decay = "#1C2233", Glare = 0, Haze = 0.5 },
        clouds = { Cover = 0.3, Density = 0.5, Color = "#5A6480" },
        sky = { StarCount = 5000, CelestialBodiesShown = true },
        effects = { bloom = { Intensity = 0.8, Size = 24, Threshold = 1.2 }, color_correction = { Brightness = -0.02, Contrast = 0.1, Saturation = -0.1, TintColor = "#D6E0FF" }, sun_rays = { Intensity = 0, Spread = 0.5 } },
    },
    overcast = {
        lighting = { ClockTime = 13, Brightness = 1.2, Ambient = "#4A4C50", OutdoorAmbient = "#8A8E94", ExposureCompensation = 0, EnvironmentDiffuseScale = 1, EnvironmentSpecularScale = 0.5, GlobalShadows = true },
        atmosphere = { Density = 0.45, Offset = 0.1, Color = "#B8BEC4", Decay = "#8A9096", Glare = 0, Haze = 2.5 },
        clouds = { Cover = 0.9, Density = 0.8, Color = "#B0B4B8" },
        sky = { StarCount = 3000, CelestialBodiesShown = false },
        effects = { bloom = { Intensity = 0.2, Size = 20, Threshold = 2 }, color_correction = { Brightness = 0, Contrast = 0, Saturation = -0.15, TintColor = "#F0F4F8" }, sun_rays = { Intensity = 0, Spread = 0.5 } },
    },
    foggy = {
        lighting = { ClockTime = 10, Brightness = 1, Ambient = "#505458", OutdoorAmbient = "#8C9094", ExposureCompensation = 0, EnvironmentDiffuseScale = 1, EnvironmentSpecularScale = 0.5, GlobalShadows = true },
        atmosphere = { Density = 0.7, Offset = 0, Color = "#C8CCD0", Decay = "#9AA0A6", Glare = 0, Haze = 3 },
        clouds = { Cover = 0.8, Density = 0.7, Color = "#C0C4C8" },
        sky = { StarCount = 3000, CelestialBodiesShown = false },
        effects = { bloom = { Intensity = 0.2, Size = 20, Threshold = 2 }, color_correction = { Brightness = 0, Contrast = -0.05, Saturation = -0.2, TintColor = "#F4F6F8" }, sun_rays = { Intensity = 0, Spread = 0.5 } },
    },
    horror = {
        lighting = { ClockTime = 0.5, Brightness = 0.3, Ambient = "#101010", OutdoorAmbient = "#1A1414", ExposureCompensation = -0.2, EnvironmentDiffuseScale = 0.3, EnvironmentSpecularScale = 0.5, GlobalShadows = true },
        atmosphere = { Density = 0.6, Offset = 0, Color = "#2A2020", Decay = "#100808", Glare = 0, Haze = 2 },
        clouds = { Cover = 0.85, Density = 0.9, Color = "#2A2424" },
        sky = { StarCount = 0, CelestialBodiesShown = false },
        effects = { bloom = { Intensity = 0.3, Size = 18, Threshold = 1.5 }, color_correction = { Brightness = -0.05, Contrast = 0.25, Saturation = -0.5, TintColor = "#FFE0D8" }, sun_rays = { Intensity = 0, Spread = 0.5 } },
    },
    space = {
        lighting = { ClockTime = 0, Brightness = 2, Ambient = "#202028", OutdoorAmbient = "#101018", ExposureCompensation = 0, EnvironmentDiffuseScale = 0.2, EnvironmentSpecularScale = 1, GlobalShadows = true },
        sky = { StarCount = 5000, CelestialBodiesShown = false },
        effects = { bloom = { Intensity = 1, Size = 24, Threshold = 1 }, color_correction = { Brightness = 0, Contrast = 0.15, Saturation = 0.05, TintColor = "#E8ECFF" }, sun_rays = { Intensity = 0, Spread = 0.5 } },
        remove = { "atmosphere", "clouds" },
    },
    underwater = {
        lighting = { ClockTime = 12, Brightness = 1, Ambient = "#1F4E5F", OutdoorAmbient = "#2B6F8A", ExposureCompensation = 0, EnvironmentDiffuseScale = 1, EnvironmentSpecularScale = 0.5, GlobalShadows = true },
        atmosphere = { Density = 0.8, Offset = 0, Color = "#2B7A9A", Decay = "#0D3A4E", Glare = 0, Haze = 2.5 },
        sky = { StarCount = 0, CelestialBodiesShown = false },
        effects = { bloom = { Intensity = 0.5, Size = 30, Threshold = 1.5 }, color_correction = { Brightness = 0, Contrast = 0, Saturation = -0.1, TintColor = "#A8E0FF" }, sun_rays = { Intensity = 0.1, Spread = 1 }, blur = { Size = 3 } },
        remove = { "clouds" },
    },
    cartoon = {
        lighting = { ClockTime = 13, Brightness = 3, Ambient = "#7A7A7A", OutdoorAmbient = "#A0A0A0", ExposureCompensation = 0, EnvironmentDiffuseScale = 0.5, EnvironmentSpecularScale = 0.2, GlobalShadows = true },
        atmosphere = { Density = 0.2, Offset = 0.3, Color = "#D8EEFF", Decay = "#A8C8FF", Glare = 0, Haze = 0 },
        clouds = { Cover = 0.55, Density = 0.4, Color = "#FFFFFF" },
        sky = { StarCount = 3000, CelestialBodiesShown = true },
        effects = { bloom = { Intensity = 0.3, Size = 24, Threshold = 1.5 }, color_correction = { Brightness = 0.02, Contrast = 0.1, Saturation = 0.35, TintColor = "#FFFFFF" }, sun_rays = { Intensity = 0.05, Spread = 0.5 } },
    },
}

local SKY_FACES = { "SkyboxBk", "SkyboxDn", "SkyboxFt", "SkyboxLf", "SkyboxRt", "SkyboxUp" }

local function removeEnvironmentPart(name: string)
    local Lighting = game:GetService("Lighting")
    if name == "clouds" then
        for _, c in ipairs(workspace.Terrain:GetChildren()) do
            if c:IsA("Clouds") then
                c.Parent = nil -- undoable, unlike Destroy()
            end
        end
        return
    end
    local className = EFFECT_CLASSES[name] or (if name == "atmosphere" then "Atmosphere" elseif name == "sky" then "Sky" else nil)
    if not className then
        return
    end
    for _, c in ipairs(Lighting:GetChildren()) do
        if c.ClassName == className then
            c.Parent = nil -- undoable, unlike Destroy()
        end
    end
end

-- Apply one layer (a preset or the caller's overrides).
local function applyEnvironmentLayer(layer: any, errors: { string }): number
    local Lighting = game:GetService("Lighting")
    local changed = 0
    local function setAll(inst: Instance, props: any, label: string)
        if type(props) ~= "table" then
            return
        end
        for _, key in ipairs(orderedKeys(props)) do
            local ok, err = setProperty(inst, key, props[key])
            if ok then
                changed += 1
            else
                table.insert(errors, `{label}.{key}: {err}`)
            end
        end
    end
    for _, name in ipairs(listOf(layer.remove)) do
        removeEnvironmentPart(tostring(name))
    end
    setAll(Lighting, layer.lighting, "lighting")
    if type(layer.atmosphere) == "table" then
        setAll(ensureChild(Lighting, "Atmosphere"), layer.atmosphere, "atmosphere")
    end
    if type(layer.sky) == "table" then
        local sky = ensureChild(Lighting, "Sky")
        local props = table.clone(layer.sky)
        local box = props.skybox
        props.skybox = nil
        if box ~= nil then
            for _, face in ipairs(SKY_FACES) do
                props[face] = box
            end
        end
        setAll(sky, props, "sky")
    end
    if type(layer.clouds) == "table" then
        setAll(ensureChild(workspace.Terrain, "Clouds"), layer.clouds, "clouds")
    end
    if type(layer.effects) == "table" then
        for name, props in pairs(layer.effects) do
            local className = EFFECT_CLASSES[name]
            if not className then
                table.insert(errors, `effects.{name}: unknown effect (bloom, color_correction, sun_rays, depth_of_field, blur)`)
            else
                setAll(ensureChild(Lighting, className), props, `effects.{name}`)
            end
        end
    end
    return changed
end

handlers.environment_apply = function(payload)
    local preset = nil
    if payload.preset ~= nil then
        preset = ENV_PRESETS[payload.preset]
        if not preset then
            return { error = "unknown preset: " .. tostring(payload.preset) }
        end
    end
    return withRecording("MCP environment", function()
        local errors: { string } = {}
        local changed = 0
        if preset then
            changed += applyEnvironmentLayer(preset, errors)
        end
        changed += applyEnvironmentLayer({
            lighting = payload.lighting,
            atmosphere = payload.atmosphere,
            sky = payload.sky,
            clouds = payload.clouds,
            effects = payload.effects,
            remove = payload.remove,
        }, errors)
        return withErrors({ preset = payload.preset, changed = changed }, errors)
    end)
end

local function propsOf(inst: Instance?, names: { string }): any
    if not inst then
        return nil
    end
    local out = {}
    for _, n in ipairs(names) do
        local ok, v = readProp(inst, n)
        if ok then
            out[n] = serializeValue(v)
        end
    end
    return out
end

handlers.environment_inspect = function(_payload)
    local Lighting = game:GetService("Lighting")
    local effects = {}
    local function collect(parent: Instance?)
        if not parent then
            return
        end
        for _, c in ipairs(parent:GetChildren()) do
            if c:IsA("PostEffect") then
                local names = { "Enabled" }
                for _, n in ipairs({ "Intensity", "Size", "Threshold", "Brightness", "Contrast", "Saturation", "TintColor", "Spread", "FarIntensity", "FocusDistance", "InFocusRadius", "NearIntensity" }) do
                    table.insert(names, n)
                end
                table.insert(effects, { path = pathOf(c), class = c.ClassName, props = propsOf(c, names) })
            end
        end
    end
    collect(Lighting)
    collect(workspace.CurrentCamera)
    local sky = Lighting:FindFirstChildOfClass("Sky")
    return {
        lighting = propsOf(Lighting, {
            "ClockTime", "Brightness", "Ambient", "OutdoorAmbient", "ExposureCompensation", "EnvironmentDiffuseScale",
            "EnvironmentSpecularScale", "GlobalShadows", "ShadowSoftness", "Technology", "FogStart", "FogEnd", "FogColor",
            "GeographicLatitude",
        }),
        atmosphere = propsOf(Lighting:FindFirstChildOfClass("Atmosphere"), { "Density", "Offset", "Color", "Decay", "Glare", "Haze" }),
        sky = propsOf(sky, { "SkyboxBk", "SkyboxDn", "SkyboxFt", "SkyboxLf", "SkyboxRt", "SkyboxUp", "SunTextureId", "MoonTextureId", "StarCount", "CelestialBodiesShown", "SunAngularSize", "MoonAngularSize" }),
        clouds = propsOf(workspace.Terrain:FindFirstChildOfClass("Clouds"), { "Enabled", "Cover", "Density", "Color" }),
        effects = effects,
    }
end
end -- environment
