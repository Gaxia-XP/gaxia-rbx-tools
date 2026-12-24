"""Write the Luau for a slow-motion look-dev capture in Studio (run it with the Gaxia RBX Tools `script run`).

    python harness.py play --items items.json --ts 0.1 --preroll 1.5 --length-ms 1600 > play.luau
    python harness.py cleanup > cleanup.luau

items.json is a list of plays, each {"name": template under ReplicatedStorage.VFX, "tier": "Epic",
"at_ms": effect ms after the marker, "anchor": "Workspace.GaxiaLobby.RollAltar.Dice.Core" or [x, y, z],
"isOwner": false, "follow": true, "popScale": optional FxPlayer size scale, "uiParent": optional path,
"uiAnchor": optional GuiObject path}.

What the play script does in Edit mode:
1. requires a fresh copy of ReplicatedStorage.FxPlayer and sets its timeScale to TS;
2. saves the Edit camera and moves it to CameraRoll (candy.md 3: (-10, 7.11, 10.5) looking at (-18, 6.11, -10.5),
   FOV 70), unless --keep-camera;
3. makes StarterGui._FxCapture: a pure-green marker square in the top-left corner and a clock label;
4. after the preroll shows the marker (effect time 0) and plays every item at its at_ms (stretched by 1 / TS);
5. hides the marker and stops every effect still playing after length-ms of effect time. The cleanup script restores the camera and removes the GUI.
Start grab.py first, then run the play script: board.py finds effect time 0 from the marker.
"""
import argparse
import json
import sys

CAMERA = ((-10.0, 7.11, 10.5), (-18.0, 6.11, -10.5), 70)


def luau_value(v):
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return repr(float(v))
    if isinstance(v, str):
        return json.dumps(v)
    if isinstance(v, list):
        return "{" + ", ".join(luau_value(x) for x in v) + "}"
    if isinstance(v, dict):
        return "{" + ", ".join(f"[{json.dumps(k)}] = {luau_value(x)}" for k, x in v.items()) + "}"
    if v is None:
        return "nil"
    raise TypeError(v)


PLAY = r"""
local RS = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local StarterGui = game:GetService("StarterGui")
local TS = __TS__
local PREROLL = __PREROLL__
local LENGTH = __LENGTH__ -- effect seconds
local KEEP_CAMERA = __KEEP__
local ITEMS = __ITEMS__

local function resolve(path: string): Instance?
	local node: Instance? = game
	for part in string.gmatch(path, "[^%.]+") do
		if node == nil then
			return nil
		end
		node = (node :: Instance):FindFirstChild(part)
	end
	return node
end

local src = RS:FindFirstChild("FxPlayer")
assert(src and src:IsA("ModuleScript"), "ReplicatedStorage.FxPlayer is missing")
local copy = src:Clone() -- a fresh copy: require caches the module per instance
local FxPlayer = require(copy) :: any
FxPlayer.timeScale = TS

local old = StarterGui:FindFirstChild("_FxCapture")
if old then
	old:Destroy()
end
local gui = Instance.new("ScreenGui")
gui.Name = "_FxCapture"
gui.IgnoreGuiInset = true
gui.DisplayOrder = 10000
gui.ResetOnSpawn = false
local marker = Instance.new("Frame")
marker.Name = "Marker"
marker.BorderSizePixel = 0
marker.BackgroundColor3 = Color3.fromRGB(0, 255, 0)
marker.Size = UDim2.fromOffset(28, 28)
marker.Position = UDim2.fromOffset(0, 0)
marker.Visible = false
marker.Parent = gui
local clock = Instance.new("TextLabel")
clock.Name = "Clock"
clock.BackgroundTransparency = 1
clock.Size = UDim2.fromOffset(220, 28)
clock.Position = UDim2.fromOffset(34, 0)
clock.Font = Enum.Font.GothamBold
clock.TextSize = 20
clock.TextXAlignment = Enum.TextXAlignment.Left
clock.TextColor3 = Color3.fromRGB(11, 8, 32)
clock.Text = ""
clock.Parent = gui

local cam = workspace.CurrentCamera
if not KEEP_CAMERA then
	gui:SetAttribute("CamCFrame", cam.CFrame)
	gui:SetAttribute("CamFov", cam.FieldOfView)
	cam.CFrame = CFrame.lookAt(Vector3.new(__CAMPOS__), Vector3.new(__CAMLOOK__))
	cam.FieldOfView = __CAMFOV__
end
gui.Parent = StarterGui

local slow = 1 / TS
local t0 = 0
local conn: RBXScriptConnection? = nil
local plays = 0
task.delay(PREROLL, function()
	t0 = os.clock()
	marker.Visible = true
	conn = RunService.RenderStepped:Connect(function()
		local ms = (os.clock() - t0) * TS * 1000
		clock.Text = string.format("t = %d ms  (x%.2f)", ms, TS)
	end)
	for _, it in ITEMS do
		task.delay((it.at_ms or 0) / 1000 * slow, function()
			local anchor: any = nil
			if typeof(it.anchor) == "table" then
				anchor = CFrame.new(it.anchor[1], it.anchor[2], it.anchor[3])
			elseif it.uiAnchor then
				anchor = resolve(it.uiAnchor)
			else
				anchor = resolve(it.anchor)
			end
			local opts = { tier = it.tier, isOwner = it.isOwner == true, follow = it.follow == true, popScale = it.popScale }
			if it.uiParent then
				(opts :: any).uiParent = resolve(it.uiParent)
			end
			local h = FxPlayer.play(it.name, anchor, opts)
			plays += 1
			gui:SetAttribute("Played" .. plays, it.name .. (if h then " ok" else " nil"))
		end)
	end
	task.delay(LENGTH * slow, function()
		marker.Visible = false
		if conn then
			conn:Disconnect()
		end
		FxPlayer.stopAll() -- loops and holds end with the capture; bursts have cleaned up already
		gui:SetAttribute("Done", true)
	end)
end)
return string.format("scheduled %d plays: marker at +%.1f s, ends at +%.1f s wall", #ITEMS, PREROLL, PREROLL + LENGTH * slow)
"""

CLEANUP = r"""
local StarterGui = game:GetService("StarterGui")
local gui = StarterGui:FindFirstChild("_FxCapture")
local out = {}
if gui then
	for k, v in gui:GetAttributes() do
		if string.sub(k, 1, 6) == "Played" then
			table.insert(out, k .. "=" .. tostring(v))
		end
	end
	local cf = gui:GetAttribute("CamCFrame")
	local fov = gui:GetAttribute("CamFov")
	if typeof(cf) == "CFrame" then
		workspace.CurrentCamera.CFrame = cf
	end
	if typeof(fov) == "number" then
		workspace.CurrentCamera.FieldOfView = fov
	end
	gui:Destroy()
end
table.sort(out)
return table.concat(out, "; ")
"""


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("play")
    p.add_argument("--items", required=True)
    p.add_argument("--ts", type=float, default=0.1)
    p.add_argument("--preroll", type=float, default=1.5)
    p.add_argument("--length-ms", type=float, required=True)
    p.add_argument("--keep-camera", action="store_true")
    sub.add_parser("cleanup")
    a = ap.parse_args()
    if a.cmd == "cleanup":
        sys.stdout.write(CLEANUP)
        return
    items = json.load(open(a.items, encoding="utf-8"))
    pos, look, fov = CAMERA
    code = (PLAY.replace("__TS__", repr(a.ts)).replace("__PREROLL__", repr(a.preroll))
            .replace("__LENGTH__", repr(a.length_ms / 1000)).replace("__KEEP__", "true" if a.keep_camera else "false")
            .replace("__ITEMS__", luau_value(items))
            .replace("__CAMPOS__", ", ".join(repr(v) for v in pos)).replace("__CAMLOOK__", ", ".join(repr(v) for v in look))
            .replace("__CAMFOV__", repr(float(fov))))
    sys.stdout.write(code)


if __name__ == "__main__":
    main()
