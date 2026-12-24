-- ---------------------------------------------------------------------------
-- pathfinder: explore route over the core in plugin/pathfinder (embedded below)
-- ---------------------------------------------------------------------------
do
--@embed pathfinder

-- The follower (plugin/follower): placed beside the core in a followed run's package (walkPackage).
--@embed follower

-- The core's modules by name, made once per plugin session: one ModuleScript per source in a Folder under
-- CoreGui (F0c), with require("./Name") turned into require(script.Parent.Name). A folder that a previous
-- plugin load left behind is destroyed first, so hot reloads don't pile them up.
local pathfinder: { [string]: any }? = nil

local function loadPathfinder(): { [string]: any }
    local cached = pathfinder
    if cached then
        return cached
    end
    local CoreGui = game:GetService("CoreGui")
    local old = CoreGui:FindFirstChild("GaxiaRbxTools_Pathfinder")
    while old do
        old:Destroy()
        old = CoreGui:FindFirstChild("GaxiaRbxTools_Pathfinder")
    end
    local folder = Instance.new("Folder")
    folder.Name = "GaxiaRbxTools_Pathfinder"
    for name, source in PATHFINDER_SOURCES do
        local module = Instance.new("ModuleScript")
        module.Name = name
        module.Source = (string.gsub(source, 'require%("%./(%w+)"%)', "require(script.Parent.%1)"))
        module.Parent = folder
    end
    folder.Parent = CoreGui
    local modules: { [string]: any } = {}
    for name in PATHFINDER_SOURCES do
        modules[name] = (require :: any)(folder:FindFirstChild(name))
    end
    pathfinder = modules
    return modules
end

-- route_plan: payload = { goal, start?, course?, agent?, timeout_s? } -> the plan-only route (Place.plan) or
-- { error }. The goal and start are paths or [x, y, z]; the start defaults to the first SpawnLocation; the course
-- defaults to the goal's top-level Folder or Model under Workspace ("Workspace" = all of it). Paths are resolved
-- here; the place is read in the core (plugin/pathfinder/Place.luau).
handlers.route_plan = function(payload)
    local pf = loadPathfinder()
    local function shown(v: any): string
        if type(v) == "table" then
            local ok, text = pcall(function()
                return HttpService:JSONEncode(v)
            end)
            return ok and text or "a table"
        end
        return tostring(v)
    end
    -- a path -> its BasePart or Model; [x, y, z] -> a Vector3; nil when it is neither
    local function endOf(value: any): any
        if type(value) == "table" then
            return vec3FromList3(value)
        end
        local inst = if type(value) == "string" and value ~= "" then resolvePath(value) else nil
        if inst and (inst:IsA("BasePart") or inst:IsA("Model")) then
            return inst
        end
        return nil
    end
    local goal = endOf(payload.goal)
    if not goal then
        return { error = "route: goal not found: " .. shown(payload.goal) }
    end
    local start = nil
    if payload.start ~= nil then
        start = endOf(payload.start)
        if not start then
            return { error = "route: start not found: " .. shown(payload.start) }
        end
    end
    local course: any = payload.course
    if course ~= nil and course ~= "Workspace" then
        local roots = {}
        for _, path in (type(course) == "table" and course or { course }) do
            local inst = if type(path) == "string" and path ~= "" then resolvePath(path) else nil
            if not inst or inst == game then
                return { error = "route: course path not found: " .. shown(path) }
            end
            table.insert(roots, inst)
        end
        course = roots
    end
    return pf.Place.plan({
        goal = goal,
        start = start,
        course = course,
        agent = if type(payload.agent) == "table" then payload.agent else nil,
        timeoutSeconds = tonumber(payload.timeout_s),
    })
end

-- route_walk (playtest walk): payload = { goal, start?, course?, timeout?, agent?, plan_agent?, runs? } -> the
-- followed run's report (plugin/follower/Report.luau), { runs = { report... } } for a `runs` list (the bench),
-- or { error }. It starts its own Play test through run_script_in_play_mode. For that test only, the core and
-- the follower are placed in ReplicatedStorage as the package __MCP_Pkg_<guid> (walkPackage); the run's server
-- code sets each run up and collects its report, and the player's client plans and follows
-- (plugin/follower/Client.luau). clearRunLeftovers removes the package.
local WALK_SERVER_SOURCE = [==[
local Players = game:GetService("Players")
local HttpService = game:GetService("HttpService")
local pkg = game:GetService("ReplicatedStorage"):WaitForChild(__PKG__, 10)
if not pkg then
    return HttpService:JSONEncode({ reports = {}, error = "the run's package is missing" })
end
local Report = require(pkg.follower.Report)
local request = HttpService:JSONDecode(pkg.Request.Value)
local refs = pkg.refs
local event = Instance.new("RemoteEvent")
event.Name = "Report"
event.Parent = pkg
local got = {}
local player = nil
event.OnServerEvent:Connect(function(from, index, json)
    if from == player and type(index) == "number" and type(json) == "string" and got[index] == nil then
        got[index] = json
    end
end)
local t0 = os.clock()
player = Players:GetPlayers()[1]
while not player and os.clock() - t0 < 15 do
    task.wait(0.1)
    player = Players:GetPlayers()[1]
end
-- the player's living character, within 15 s
local function character()
    local c0 = os.clock()
    while player and os.clock() - c0 < 15 do
        local char = player.Character
        local hum = char and char:FindFirstChildOfClass("Humanoid")
        local root = char and char:FindFirstChild("HumanoidRootPart")
        if char and hum and root and hum.Health > 0 and char:IsDescendantOf(workspace) then
            return char, hum, root
        end
        task.wait(0.1)
    end
    return nil
end
-- the top centre of a route end: a point, or the part or model its ref points at
local function topOf(spec)
    if type(spec) ~= "table" then
        return nil
    end
    if type(spec.point) == "table" then
        return Vector3.new(spec.point[1], spec.point[2], spec.point[3])
    end
    local value = refs:FindFirstChild(tostring(spec.ref))
    local inst = value and value.Value
    if inst and inst:IsA("BasePart") then
        return (inst.ExtentsCFrame * CFrame.new(0, inst.ExtentsSize.Y / 2, 0)).Position
    elseif inst and inst:IsA("Model") then
        local cf, size = inst:GetBoundingBox()
        return (cf * CFrame.new(0, size.Y / 2, 0)).Position
    end
    return nil
end
local gravity = workspace.Gravity
local base = nil
local bench = false
for _, run in request.runs do
    bench = bench or type(run.agent) == "table"
end
local reports = {}
for i, run in request.runs do
    local char, hum, root = character()
    if not char then
        reports[i] = Report.notAttempted("no_character", nil, "the goal")
    else
        -- setup, before the run's clock starts: the bench's numbers, the start, the area around the goal
        if bench then
            base = base or { hum.WalkSpeed, hum.UseJumpPower, hum.JumpPower, hum.JumpHeight }
            hum.WalkSpeed, hum.UseJumpPower, hum.JumpPower, hum.JumpHeight = base[1], base[2], base[3], base[4]
            local agent = if type(run.agent) == "table" then run.agent else {}
            if tonumber(agent.walk_speed) then
                hum.WalkSpeed = tonumber(agent.walk_speed)
            end
            if tonumber(agent.jump_power) then
                hum.UseJumpPower = true
                hum.JumpPower = tonumber(agent.jump_power)
            end
            if tonumber(agent.jump_height) then
                hum.UseJumpPower = false
                hum.JumpHeight = tonumber(agent.jump_height)
            end
            workspace.Gravity = tonumber(agent.gravity) or gravity
        end
        local start = topOf(run.start)
        if start then
            local cf, size = char:GetBoundingBox()
            local up = root.Position.Y - (cf.Position.Y - size.Y / 2)
            char:PivotTo(CFrame.new(start + Vector3.new(0, up + 0.1, 0)))
            root.AssemblyLinearVelocity = Vector3.zero
        end
        local goal = topOf(run.goal)
        if goal then
            pcall(function()
                player:RequestStreamAroundAsync(goal, 5)
            end)
        end
        task.wait(0.6)
        pkg:SetAttribute("Go", i)
        -- the client reads the place and plans (up to min(20, timeout / 3) s) before the run's own clock starts
        local timeout = tonumber(run.timeout) or 60
        local wait = timeout + math.min(20, timeout / 3) + 25
        local w0 = os.clock()
        while got[i] == nil and os.clock() - w0 < wait do
            task.wait(0.1)
        end
        local ok, rep = pcall(function()
            return HttpService:JSONDecode(got[i])
        end)
        reports[i] = if got[i] and ok and type(rep) == "table"
            then rep
            else { reached = false, followed = false, summary = "No report from the client within " .. wait .. " s.", error = "no_report" }
        workspace.Gravity = gravity
    end
end
return HttpService:JSONEncode({ reports = reports })
]==]

-- The package of one followed run, placed in ReplicatedStorage: the two libraries as ModuleScripts (their
-- requires turned into script.Parent paths), `refs` (an ObjectValue per named instance) and `Request` (JSON).
-- Everything is archivable, so the Play test's copy of the place has it.
local function walkPackage(name: string, request: any, refs: { [string]: Instance }): Instance
    local pkg = Instance.new("Folder")
    pkg.Name = name
    pkg.Archivable = true
    local function library(folderName: string, sources: { [string]: string })
        local folder = Instance.new("Folder")
        folder.Name = folderName
        folder.Archivable = true
        for moduleName, source in sources do
            local module = Instance.new("ModuleScript")
            module.Name = moduleName
            module.Archivable = true
            local text = string.gsub(source, 'require%("%./(%w+)"%)', "require(script.Parent.%1)")
            module.Source = (string.gsub(text, 'require%("%.%./pathfinder/(%w+)"%)', "require(script.Parent.Parent.pathfinder.%1)"))
            module.Parent = folder
        end
        folder.Parent = pkg
    end
    library("pathfinder", PATHFINDER_SOURCES)
    library("follower", FOLLOWER_SOURCES)
    local refFolder = Instance.new("Folder")
    refFolder.Name = "refs"
    refFolder.Archivable = true
    for refName, inst in refs do
        local value = Instance.new("ObjectValue")
        value.Name = refName
        value.Archivable = true
        value.Value = inst
        value.Parent = refFolder
    end
    refFolder.Parent = pkg
    local requestValue = Instance.new("StringValue")
    requestValue.Name = "Request"
    requestValue.Archivable = true
    requestValue.Value = HttpService:JSONEncode(request)
    requestValue.Parent = pkg
    pkg.Parent = game:GetService("ReplicatedStorage")
    return pkg
end

handlers.route_walk = function(payload)
    local function shown(v: any): string
        if type(v) == "table" then
            local ok, text = pcall(function()
                return HttpService:JSONEncode(v)
            end)
            return ok and text or "a table"
        end
        return tostring(v)
    end
    local refs: { [string]: Instance } = {}
    -- a route end for the request: [x, y, z] -> { point }; a path to a BasePart or Model -> { ref, name }
    local function endOf(value: any, refName: string): any
        if type(value) == "table" then
            local p = vec3FromList3(value)
            return if p then { point = { p.X, p.Y, p.Z } } else nil
        end
        local inst = if type(value) == "string" and value ~= "" then resolvePath(value) else nil
        if inst and (inst:IsA("BasePart") or inst:IsA("Model")) then
            refs[refName] = inst
            return { ref = refName, name = value }
        end
        return nil
    end
    local single = type(payload.runs) ~= "table" or #payload.runs == 0
    local list = {}
    local total = 0
    for i, run in (if single then { payload } else payload.runs) do
        local timeout = if run.timeout == nil then 60 else run.timeout
        if type(timeout) ~= "number" or timeout < 1 or timeout > 300 then
            return { error = "walk: timeout is 1 to 300 s" }
        end
        local goal = endOf(run.goal, "Goal" .. i)
        if not goal then
            return { error = "walk: goal not found: " .. shown(run.goal) }
        end
        local start = nil
        if run.start ~= nil then
            start = endOf(run.start, "Start" .. i)
            if not start then
                return { error = "walk: start not found: " .. shown(run.start) }
            end
        end
        local course: any = run.course
        if course ~= nil and course ~= "Workspace" then
            local names = {}
            for k, path in (type(course) == "table" and course or { course }) do
                local inst = if type(path) == "string" and path ~= "" then resolvePath(path) else nil
                if not inst or inst == game then
                    return { error = "walk: course path not found: " .. shown(path) }
                end
                refs["Course" .. i .. "_" .. k] = inst
                table.insert(names, "Course" .. i .. "_" .. k)
            end
            course = names
        end
        table.insert(list, {
            goal = goal,
            start = start,
            course = course,
            timeout = timeout,
            agent = if type(run.agent) == "table" then run.agent else nil,
            plan_agent = if type(run.plan_agent) == "table" then run.plan_agent else nil,
        })
        total += timeout + 45
    end
    -- the hazards only a script reveals: the Play client can't read the scripts, so it gets the parts
    local pf = loadPathfinder()
    local hazards = 0
    for _, d in workspace:GetDescendants() do
        if d:IsA("BasePart") then
            local scripts = {}
            for _, child in d:GetChildren() do
                if child:IsA("LuaSourceContainer") then
                    local ok, source = pcall(function()
                        return (child :: any).Source
                    end)
                    if ok and type(source) == "string" then
                        table.insert(scripts, source)
                    end
                end
            end
            if #scripts > 0 and pf.Hazards.isHazard({ name = "", folders = {}, attribute = false, tags = {}, scripts = scripts }) then
                hazards += 1
                refs["Hazard" .. hazards] = d
            end
        end
    end
    local name = "__MCP_Pkg_" .. HttpService:GenerateGUID(false)
    local quoted = string.format("%q", name)
    local result = handlers.run_script_in_play_mode({
        code = (string.gsub(WALK_SERVER_SOURCE, "__PKG__", function(): string
            return quoted
        end)),
        client_code = "local pkg = game:GetService(\"ReplicatedStorage\"):WaitForChild(" .. quoted .. ", 30)\n"
            .. "require(pkg:WaitForChild(\"follower\"):WaitForChild(\"Client\")).run(pkg)\nreturn \"ok\"",
        timeout = total + 20,
        client_timeout = total + 30,
        inject = function()
            walkPackage(name, { runs = list }, refs)
        end,
    })
    if type(result) ~= "table" or result.success == nil then
        return result
    end
    if result.success ~= true then
        return { error = "walk: the run failed: " .. tostring(result.error), logs = result.errors }
    end
    local ok, decoded = pcall(function()
        return HttpService:JSONDecode(result.value)
    end)
    if not ok or type(decoded) ~= "table" or type(decoded.reports) ~= "table" then
        return { error = "walk: the run returned no report", client = result.client }
    end
    local client = result.client
    for _, report in decoded.reports do
        if type(report) == "table" and report.error == "no_report" and type(client) == "table" and client.ok == false then
            report.client_error = client.error
        end
    end
    if single then
        local report = decoded.reports[1]
        if type(report) ~= "table" then
            return { error = "walk: the run returned no report", client = client }
        end
        report.checkpoint = result.checkpoint
        return report
    end
    return { runs = decoded.reports, checkpoint = result.checkpoint }
end
end -- pathfinder
