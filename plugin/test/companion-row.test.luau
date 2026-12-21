-- The island's Cloud row (companionRow): what it shows for a GET /studio/companion
-- reply, and for a direct pairing made before the companion. Plain Luau.
local passed, failed = 0, 0
local function check(name, cond, detail)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (detail and (": " .. tostring(detail)) or ""))
    end
end

local function same(name, row, hue, detail, action, form)
    check(name, row.hue == hue and row.detail == detail and row.action == action and row.form == form,
        `{row.hue} | {row.detail} | {tostring(row.action)} | {tostring(row.form)}`)
end

local NOT_RUNNING = "The companion isn't running on this PC."

-- nil (no broker, or 404) or running = false
same("nil", companionRow(nil, false), "dim", NOT_RUNNING, nil, false)
same("not running", companionRow({ ok = true, running = false }, false), "dim", NOT_RUNNING, nil, false)

-- unpaired: "Not connected", or the companion's message
same("unpaired", companionRow({ ok = true, running = true, state = "unpaired" }, false), "dim", "Not connected", "Connect", false)
same("unpaired with a message", companionRow({ ok = true, running = true, state = "unpaired", message = "The code expired. Ask for a new one." }, false),
    "dim", "The code expired. Ask for a new one.", "Connect", false)

-- pairing: the form shows the reply's code and link
same("pairing", companionRow({ ok = true, running = true, state = "pairing", server = "https://rbx.gaxia-studio.com", code = "ABCDEFGH",
    pair_url = "https://rbx.gaxia-studio.com/pair?code=ABCDEFGH" }, false), "amber", "Waiting for you to enter the code", "Cancel", true)

-- connecting, offline
same("connecting", companionRow({ ok = true, running = true, state = "connecting", server = "https://rbx.gaxia-studio.com" }, false),
    "amber", "Connecting", "Disconnect", false)
same("offline", companionRow({ ok = true, running = true, state = "offline", server = "https://cloud.example.com:8443/base/" }, false),
    "amber", "No connection to cloud.example.com:8443. Trying again.", "Disconnect", false)
same("offline without a server", companionRow({ ok = true, running = true, state = "offline" }, false),
    "amber", "No connection to rbx.gaxia-studio.com. Trying again.", "Disconnect", false)

-- connected
same("connected", companionRow({ ok = true, running = true, state = "connected", server = "https://rbx.gaxia-studio.com" }, false),
    "green", "Connected \u{B7} rbx.gaxia-studio.com", "Disconnect", false)

-- revoked
same("revoked", companionRow({ ok = true, running = true, state = "revoked", server = "https://rbx.gaxia-studio.com" }, false),
    "red", "This PC was disconnected on the website.", "Pair again", false)

-- a direct pairing from before, no companion: Disconnect, and nothing to pair
same("direct, nil", companionRow(nil, true), "dim", NOT_RUNNING, "Disconnect", false)
same("direct, not running", companionRow({ ok = true, running = false }, true), "dim", NOT_RUNNING, "Disconnect", false)

print(("%d passed, %d failed"):format(passed, failed))
if failed > 0 then error("tests failed") end
