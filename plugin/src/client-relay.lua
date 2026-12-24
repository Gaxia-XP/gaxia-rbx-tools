-- ---------------------------------------------------------------------------
-- Client relay: a play test's client copy can't reach the broker over HTTP,
-- so the server copy hands it client-only commands (virtual_input) through a
-- plugin setting (settings are shared by every copy in the Studio process) and
-- waits for the answer in another. Keyed by the edit window's id, so two
-- Studio windows testing at once don't read each other's mail.
-- ---------------------------------------------------------------------------
do
    local CLIENT_ONLY: { [string]: boolean } = { virtual_input = true }
    local function mailKey(kind: string): string
        return "GaxiaClientRelay_" .. kind .. "_" .. (playLink.parent or "solo")
    end
    if RunService:IsRunning() and RunService:IsServer() and not RunService:IsClient() then
        for name in CLIENT_ONLY do
            handlers[name] = function(payload)
                local id = HttpService:GenerateGUID(false)
                local okW, werr = pcall(function()
                    plugin:SetSetting(mailKey("result"), nil)
                    plugin:SetSetting(mailKey("cmd"), HttpService:JSONEncode({ id = id, type = name, payload = payload }))
                end)
                if not okW then
                    return { error = "couldn't hand the command to the test's client: " .. string.sub(tostring(werr), 1, 300), code = "RELAY_FAILED" }
                end
                -- the client has 5 s to pick it up, then up to 125 s to finish
                local pickBy, doneBy = os.clock() + 5, os.clock() + 130
                local picked = false
                while os.clock() < doneBy and (picked or os.clock() < pickBy) do
                    task.wait(0.05)
                    local okR, raw = pcall(function() return plugin:GetSetting(mailKey("result")) end)
                    if okR and type(raw) == "string" then
                        local okD, msg = pcall(function() return HttpService:JSONDecode(raw) end)
                        if okD and type(msg) == "table" and msg.id == id then
                            if msg.result ~= nil then
                                pcall(function() plugin:SetSetting(mailKey("result"), nil) end)
                                return msg.result
                            end
                            picked = msg.picked == true
                        end
                    end
                end
                pcall(function() plugin:SetSetting(mailKey("cmd"), nil) end)
                if not picked then
                    return { error = "the test's client didn't answer: click once inside the game view, then try again", code = "CLIENT_NOT_READY" }
                end
                return { error = "the test's client didn't finish in time", code = "TIMEOUT" }
            end
        end
    elseif RunService:IsRunning() and not RunService:IsServer() then
        local direct: { [string]: (any) -> any } = {}
        for name in CLIENT_ONLY do
            direct[name] = handlers[name]
        end
        task.spawn(function()
            local lastId = nil
            while true do
                task.wait(0.05)
                local okR, raw = pcall(function() return plugin:GetSetting(mailKey("cmd")) end)
                if okR and type(raw) == "string" then
                    local okD, msg = pcall(function() return HttpService:JSONDecode(raw) end)
                    if okD and type(msg) == "table" and type(msg.id) == "string" and msg.id ~= lastId and direct[msg.type] then
                        lastId = msg.id
                        pcall(function()
                            plugin:SetSetting(mailKey("cmd"), nil)
                            plugin:SetSetting(mailKey("result"), HttpService:JSONEncode({ id = msg.id, picked = true }))
                        end)
                        local okH, result = pcall(direct[msg.type], msg.payload or {})
                        if not okH then
                            result = { error = string.sub(tostring(result), 1, 500), code = "CLIENT_ERROR" }
                        end
                        pcall(function()
                            plugin:SetSetting(mailKey("result"), HttpService:JSONEncode({ id = msg.id, result = result }))
                        end)
                    end
                end
            end
        end)
    end
end -- client relay
