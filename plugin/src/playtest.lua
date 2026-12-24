-- ---------------------------------------------------------------------------
-- playtest: play mode, players, NPCs, remotes, profiling
-- ---------------------------------------------------------------------------
do

local function findPlayer(name: string?): Player?
    local list = Players:GetPlayers()
    if #list == 0 then return nil end
    if not name or name == "" then return list[1] end
    -- exact match first
    for _, p in ipairs(list) do if p.Name == name then return p end end
    -- case-insensitive
    local lower = name:lower()
    for _, p in ipairs(list) do if p.Name:lower() == lower then return p end end
    return nil
end

handlers.give_tool = function(payload)
    local source = resolvePath(payload.toolPath)
    if not source then return { error = "tool_path not found: " .. tostring(payload.toolPath) } end
    if not source:IsA("Tool") then return { error = "tool_path must point to a Tool, got " .. source.ClassName } end

    local player = findPlayer(payload.playerName)
    if not player then
        return { error = `no player {payload.playerName and "named '" .. payload.playerName .. "'" or ""} - is Play mode running with at least one player?` }
    end

    local dest = payload.destination or "Backpack"
    return withRecording("MCP give_tool", function()
        local clone = source:Clone()
        if dest == "Character" then
            if not player.Character then return { error = "player has no character yet" } end
            clone.Parent = player.Character
        else
            local backpack = player:FindFirstChildOfClass("Backpack")
            if not backpack then return { error = "player has no Backpack" } end
            clone.Parent = backpack
        end
        return {
            ok = true,
            toolPath = clone:GetFullName(),
            player = player.Name,
            destination = dest,
        }
    end)
end

handlers.fire_remote = function(payload)
    local inst = resolvePath(payload.path)
    if not inst then return { error = "path not found: " .. tostring(payload.path) } end

    local args = payload.args or {}
    if typeof(args) ~= "table" then return { error = "args must be an array" } end

    if inst:IsA("RemoteEvent") then
        if payload.playerName and payload.playerName ~= "" then
            local player = findPlayer(payload.playerName)
            if not player then return { error = "player not found: " .. payload.playerName } end
            local ok, err = pcall(function() inst:FireClient(player, table.unpack(args)) end)
            if not ok then return { error = "FireClient failed: " .. tostring(err) } end
            return { ok = true, fired = "FireClient", target = player.Name, path = inst:GetFullName() }
        else
            local ok, err = pcall(function() inst:FireAllClients(table.unpack(args)) end)
            if not ok then return { error = "FireAllClients failed: " .. tostring(err) } end
            return { ok = true, fired = "FireAllClients", path = inst:GetFullName() }
        end
    elseif inst:IsA("BindableEvent") then
        local ok, err = pcall(function() inst:Fire(table.unpack(args)) end)
        if not ok then return { error = "Fire failed: " .. tostring(err) } end
        return { ok = true, fired = "Fire", path = inst:GetFullName() }
    else
        return { error = "path must be a RemoteEvent or BindableEvent, got " .. inst.ClassName }
    end
end

local function playerCharBundle(player: Player): { [string]: any }?
    local char = player.Character
    if not char then return nil end
    local humanoid = char:FindFirstChildOfClass("Humanoid")
    local hrp = char:FindFirstChild("HumanoidRootPart")
    local out: { [string]: any } = {
        characterPath = char:GetFullName(),
    }
    if humanoid then
        out.humanoid = {
            health = humanoid.Health,
            maxHealth = humanoid.MaxHealth,
            walkSpeed = humanoid.WalkSpeed,
            jumpPower = humanoid.JumpPower,
            state = humanoid:GetState().Name,
            isDead = humanoid.Health <= 0,
        }
    end
    if hrp and hrp:IsA("BasePart") then
        out.hrp = {
            position = serializeValue(hrp.Position),
            velocity = serializeValue(hrp.AssemblyLinearVelocity),
            cframe = serializeValue(hrp.CFrame),
        }
    end
    -- Leaderstats (if any)
    local stats = player:FindFirstChild("leaderstats")
    if stats then
        local ls: { [string]: any } = {}
        for _, v in ipairs(stats:GetChildren()) do
            local ok, val = pcall(function() return (v :: any).Value end)
            if ok then ls[v.Name] = val end
        end
        out.leaderstats = ls
    end
    return out
end

handlers.get_player_info = function(payload)
    local player = findPlayer(payload.playerName)
    if not player then
        return { exists = false, hint = "no player matched - is Play mode running with at least one player?" }
    end
    return {
        exists = true,
        name = player.Name,
        userId = player.UserId,
        team = player.Team and player.Team.Name or nil,
        character = playerCharBundle(player),
    }
end

handlers.humanoid_move = function(payload)
    if not RunService:IsRunning() then
        return { error = "humanoid_move requires Play/Run mode" }
    end
    local waitFor = tonumber(payload.wait_for_character) or 10

    -- Resolve a Player object (or nil for direct NPC path)
    local playerObj: Player?
    local target: Instance?
    if payload.path then
        target = resolvePath(payload.path)
    elseif payload.player then
        playerObj = Players:FindFirstChild(payload.player) :: Player?
    else
        playerObj = Players:GetPlayers()[1]
        -- If no player yet, wait up to waitFor seconds for one to join
        local deadline = os.clock() + waitFor
        while not playerObj and os.clock() < deadline do
            task.wait(0.2)
            playerObj = Players:GetPlayers()[1]
        end
    end

    -- If we have a Player, wait for their Character + Humanoid + HRP to exist
    if playerObj then
        local deadline = os.clock() + waitFor
        target = playerObj.Character
        while os.clock() < deadline do
            target = playerObj.Character
            if target then
                local h = target:FindFirstChildOfClass("Humanoid")
                local r = target:FindFirstChild("HumanoidRootPart")
                if h and r and h.Health > 0 then break end
            end
            task.wait(0.15)
        end
    end

    if not target then return { error = `no character after waiting {waitFor}s` } end
    local hum = target:FindFirstChildOfClass("Humanoid")
    if not hum then return { error = "no Humanoid under target" } end

    local dir = vec3FromList3(payload.direction)
    if not dir then return { error = "missing direction [x,y,z]" } end
    local duration = tonumber(payload.duration) or 1
    local jump = payload.jump == true

    -- Drive Move in world space (relativeToCamera = false)
    hum:Move(dir, false)
    if jump then hum.Jump = true end
    task.wait(duration)
    hum:Move(Vector3.zero, false)

    local hrp = target:FindFirstChild("HumanoidRootPart")
    return {
        ok = true,
        duration = duration,
        final_position = hrp and serializeVec(hrp.Position) or nil,
    }
end

-- npc_walk_path: walk an R15 NPC from `start` to `goal` along a
-- PathfindingService path. Physics only run in a running game, so this starts
-- its own Run session through the run_script_in_play_mode runner and returns
-- what the NPC did there. NPC_WALK_SOURCE runs as the runner's user code, with
-- the walk arguments in PAYLOAD_JSON.

local NPC_WALK_SOURCE = [==[
local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local PathfindingService = game:GetService("PathfindingService")
local RunService = game:GetService("RunService")
local payload = HttpService:JSONDecode(PAYLOAD_JSON)
local start = Vector3.new(payload.start[1], payload.start[2], payload.start[3])
local goal = Vector3.new(payload.goal[1], payload.goal[2], payload.goal[3])

local npc = Players:CreateHumanoidModelFromDescription(Instance.new("HumanoidDescription"), Enum.HumanoidRigType.R15)
npc.Name = "MCP_NPC"
npc:PivotTo(CFrame.new(start + Vector3.new(0, 5, 0)))
npc.Parent = workspace
local hum = npc:FindFirstChildOfClass("Humanoid")
local root = npc.HumanoidRootPart
-- Let it land, then plan from where it actually stands.
local landBy = os.clock() + 3
while hum.FloorMaterial == Enum.Material.Air and os.clock() < landBy do
    task.wait()
end

local path = PathfindingService:CreatePath({
    AgentRadius = tonumber(payload.radius) or 2,
    AgentHeight = tonumber(payload.height) or 5,
    AgentCanJump = true,
    AgentJumpHeight = 7.2,
})
local computed = pcall(function() path:ComputeAsync(root.Position, goal) end)
if not computed or path.Status ~= Enum.PathStatus.Success then
    return HttpService:JSONEncode({ error = "path compute failed: " .. path.Status.Name })
end

local params = RaycastParams.new()
params.FilterType = Enum.RaycastFilterType.Exclude
params.FilterDescendantsInstances = { npc }
local DOWN = Vector3.new(0, -8, 0)

-- A Jump waypoint marks where the NPC lands. Taking off from the previous
-- waypoint falls short, so jump at the edge: once the floor just ahead drops
-- away or steps up.
local function atEdge(target)
    local flat = (target - root.Position) * Vector3.new(1, 0, 1)
    if hum.FloorMaterial == Enum.Material.Air or flat.Magnitude < 0.5 then
        return false
    end
    local here = workspace:Raycast(root.Position, DOWN, params)
    local ahead = workspace:Raycast(root.Position + flat.Unit * 1.5, DOWN, params)
    return not here or not ahead or ahead.Position.Y > here.Position.Y + 1
end

local function walkTo(waypoint)
    local finished, reached = false, false
    local conn = hum.MoveToFinished:Connect(function(ok)
        finished, reached = true, ok
    end)
    hum:MoveTo(waypoint.Position)
    while not finished do
        if waypoint.Action == Enum.PathWaypointAction.Jump and atEdge(waypoint.Position) then
            hum.Jump = true
        end
        RunService.Heartbeat:Wait()
    end
    conn:Disconnect()
    return reached
end

local waypoints = path:GetWaypoints()
local startedAt = os.clock()
local waypointsReached = 0
for i, waypoint in waypoints do
    if os.clock() - startedAt > payload.timeout or not walkTo(waypoint) then
        break
    end
    waypointsReached = i
end

local finalPosition = root.Position
return HttpService:JSONEncode({
    reached = (finalPosition - goal).Magnitude < 6,
    waypoints_total = #waypoints,
    waypoints_reached = waypointsReached,
    final_position = { finalPosition.X, finalPosition.Y, finalPosition.Z },
    duration = os.clock() - startedAt,
})
]==]

handlers.npc_walk_path = function(payload)
    if RunService:IsRunning() then
        return { error = "npc_walk_path starts its own Run session: stop Play/Run and call it on the Edit Studio." }
    end
    if not vec3FromList3(payload.start) or not vec3FromList3(payload.goal) then
        return { error = "need `start` and `goal`" }
    end
    local timeout = tonumber(payload.timeout) or 30
    local walk = {
        start = payload.start, goal = payload.goal, timeout = timeout,
        radius = payload.radius, height = payload.height,
    }
    local run = handlers.run_script_in_play_mode({
        code = "local PAYLOAD_JSON = " .. string.format("%q", HttpService:JSONEncode(walk)) .. "\n" .. NPC_WALK_SOURCE,
        -- On top of the walk: session start, rig build, path compute.
        timeout = timeout + 15,
        mode = "run_server",
        checkpoint = false, -- a walk doesn't change the place
    })
    if run.success == nil then
        -- The session failed to start, or ended without reporting back.
        return { error = run.error or ("Run session ended without a result: " .. tostring(run.result)) }
    end
    if not run.success then
        return { error = run.error, errors = run.errors }
    end
    return HttpService:JSONDecode(run.value)
end

handlers.profile_play_mode = function(payload)
    if not RunService:IsRunning() then
        return { error = "profile_play_mode must be called during Play mode (wrap in run_script_in_play_mode)" }
    end
    local Stats = game:GetService("Stats")
    local duration = tonumber(payload.duration) or 3
    local samples = {}
    local sampleInterval = 0.25
    local count = math.max(1, math.floor(duration / sampleInterval))
    local frameStart = tick()
    local frameCount = 0
    local heartbeatConn
    heartbeatConn = RunService.Heartbeat:Connect(function() frameCount += 1 end)

    for _ = 1, count do
        task.wait(sampleInterval)
        table.insert(samples, {
            memMB    = Stats:GetTotalMemoryUsageMb(),
            heartbeatHz = frameCount / (tick() - frameStart),
        })
    end
    if heartbeatConn then heartbeatConn:Disconnect() end

    local elapsed = tick() - frameStart
    local avgFPS = frameCount / elapsed
    local memCurrent = Stats:GetTotalMemoryUsageMb()
    return {
        ok = true,
        duration = elapsed,
        avg_fps = avgFPS,
        frame_count = frameCount,
        memory_mb = memCurrent,
        samples = samples,
    }
end
end -- playtest
