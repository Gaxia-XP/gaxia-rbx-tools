# Input Action System (InputContext, InputAction, InputBinding)

Load when you add controls or keybinds, support gamepad or touch, show the right key or button glyph per device, let players remap keys, or replace ContextActionService or UserInputService input code.

New input code uses this system: controls are instances, one action serves keyboard, mouse, gamepad and touch, and priority and blocking are properties. Working CAS or UIS code stays as it is unless the user wants it converted (for gamepad or touch support, or remapping). Converting rewrites scripts: list what changes, take a deep snapshot, and ask first.

## 1. The classes and their exact names

The API is small, and guessed names from CAS or UIS habits fail or silently do nothing.

- **`InputContext`**: `Enabled` (bool), `Priority` (number, default 1000; higher runs first), `Sink` (bool: the inputs its actions use don't reach lower contexts).
- **`InputAction`**, a child of a context:
  - `Type` is an `Enum.InputActionType`: `Bool`, `Direction1D`, `Direction2D`, `Direction3D` or `ViewportPosition`. Nothing else works from Luau.
  - `Enabled`; `PreferredBinding` (read-only: the child binding for the player's current device, nil until it resolves).
  - `GetState()` returns a bool, number, Vector2 or Vector3 to match `Type`.
  - Events: `Pressed` and `Released` (Bool actions, no arguments) and `StateChanged(value)`. None of them passes an InputObject.
  - `InputAction:Fire` is deprecated.
- **`InputBinding`**, a child of an action:
  - `Type` is only `Automatic` (hardware) or `Scriptable` (only `binding:Fire(state)` drives it). The key never goes in `Type`.
  - `KeyCode`: one key, button, stick or pointer.
  - `UIButton`: a GuiButton that drives the action. `UIModifier`: a GuiButton that must be held.
  - `PrimaryModifier`, `SecondaryModifier`: keys that must be held.
  - `Up`, `Down`, `Left`, `Right`, `Forward`, `Backward`: keys combined into a direction. `ClampMagnitudeToOne` (default true) keeps diagonals at length 1.
  - `PressedThreshold` (0.5) and `ReleasedThreshold` (0.2) for an analog input on a Bool action.
  - `ResponseCurve` (1–10, 1 = linear), `Scale`, `Vector2Scale`, `Vector3Scale`: per-device tuning (a −1 in `Vector2Scale` inverts that axis).
  - `DisplayName`, `DisplayImage` for prompts; `PointerIndex` (0–10) picks a finger for touch.
- **`InputActionLabel`**, a GuiObject: set its `InputAction`, and it shows that action's key text or button glyph for the current device and updates when the device changes (`ResolvedText`, `ResolvedImageContent` are read-only).
- **Mouse KeyCodes**: `MouseLeftButton`, `MouseRightButton`, `MouseMiddleButton` (`MouseButton1` is a UserInputType, not a KeyCode, and errors); `MousePosition` (ViewportPosition), `MouseDelta` (Direction2D, mouse-look), `MouseWheel` (Direction1D), `TrackpadPan` (Direction2D), `TrackpadPinch` (Direction1D).
- **Touch KeyCodes**: `TouchPosition` (ViewportPosition), `TouchDelta` (Direction2D, drag), `TouchPinch` (Direction1D).
- `Workspace.PlayerScriptsUseInputActionSystem = Enabled` moves the default movement, jump and camera controls onto this system too. Scripts can't read or set it: ask the user to set it in Properties (Workspace → Behavior).
- Studio's **Input Action Manager** (Window → Input → Input Action Manager) edits the same instances in a table, authors into `ReplicatedStorage.Inputs`, and flags actions missing a device's binding and keys used twice in one context. Point the user to it. It doesn't show contexts under Starter folders.

## 2. Rules (each one pass/fail)

1. **One action per intent, one binding per device.** "Look around" is one Direction2D action with a `MouseDelta` binding, a `Thumbstick2` binding and an arrow-key composite; `GetState()` already merges them. Never `LookLeft`/`LookRight` actions, never a mouse action plus a gamepad action for the same intent.
2. **Placement.** A context only works in a live place: `ReplicatedStorage` (preferred: the same instances in Edit and Play, replicated to every client), the local player or anything under it, the local character, or `Workspace`. Under `StarterGui`, `StarterPack`, `StarterPlayerScripts` or `StarterCharacterScripts` it is a template and never registers; under another player's character it never registers either. Keep contexts flat: no context inside another.
3. **The tree is data.** Build it in Edit as instances under one Folder `ReplicatedStorage.Inputs`. Scripts only connect to it. `Instance.new` the tree at runtime only when the bindings really change at runtime.
4. **The handler** is a `Script` with `RunContext = Client` (it can sit next to the tree in ReplicatedStorage), or a LocalScript if the user prefers. Connect logic straight to `Pressed`/`Released`/`StateChanged`; no BindableEvent re-firing them.
5. **Held input is polled.** `StateChanged` fires only on a change, so a stick held still or a key held down sends nothing more. Movement, camera and a held finger's position read `GetState()` every frame (one `RenderStepped` for the camera, `Heartbeat` for the rest). Discrete actions use `Pressed`/`Released`.
6. **Composites.** Direction2D and Direction3D use `Up`/`Down`/`Left`/`Right` (+ `Forward`/`Backward` for 3D). Direction1D uses `Up` for +1 and `Down` for −1 (steer: `Up = D`, `Down = A`). A single key goes in `KeyCode`, never in a one-slot composite. A composite on a Bool action never fires.
7. **Analog.** A trigger (`ButtonR2`) on Direction1D reads 0–1; a keyboard key on Direction1D reads only 0 or 1. A trigger as a press: a Bool action with the two thresholds.
8. **Priority is relative.** Use 1000 for gameplay, 1100 for a HUD, 1200 for menus. When converting, read old CAS priorities only for their order, then drop the numbers.
9. **`Sink` is fixed, not per event.** A menu that blocks gameplay keys is its own context with `Sink = true`, switched on with `Enabled` when the menu opens. Never toggle `Sink` from a handler or a loop: it races the input pipeline. CAS code that returned Sink or Pass depending on game state needs a redesign into modes: flag it to the user.
10. **Bind and unbind** = `context.Enabled`. **Remap** = set `binding.KeyCode` (it applies at once); never destroy and recreate.
11. **Touch.** A `UIButton` binding to a GuiButton drives the same action as the keys; holding the button holds the Bool. Set in Edit, it points at the button in `StarterGui` and follows the player's copy in `PlayerGui`; set by a script at runtime, it must point at the `PlayerGui` button. Composite slots take KeyCodes only, so an on-screen stick feeds the Move action through a `Scriptable` binding: `binding:Fire(Vector2)` every frame.
12. **No `Fire` from `Stepped` or `BindToSimulation`.** Use `RenderStepped` or `Heartbeat`.
13. **Drop `gameProcessedEvent` checks** when converting: priority and `Sink` do that job.
14. **Every action gets a gamepad binding** next to the keyboard one, and a touch path when the game ships on phones (ask the user).
15. **Prompts** come from an `InputActionLabel`. For a custom prompt, read `PreferredBinding` (its `DisplayName`, `DisplayImage` or `KeyCode`) and refresh on `UserInputService:GetPropertyChangedSignal("PreferredInput")`.

Usual pairs (keyboard + gamepad): move WASD + `Thumbstick1`; look `MouseDelta` + `Thumbstick2`; jump Space + `ButtonA`; sprint LeftShift + `ButtonL3`; interact E + `ButtonX`; reload R + `ButtonY`; fire `MouseLeftButton` + `ButtonR2`; aim `MouseRightButton` + `ButtonL2`; pause + `ButtonStart`.

## 3. Building it with roblox-mcp

One `instance create` builds the whole tree (enum values by item name):

```json
{"action": "create", "items": [{"class": "Folder", "name": "Inputs", "parent": "ReplicatedStorage", "children": [
  {"class": "InputContext", "name": "Gameplay", "properties": {"Priority": 1000}, "children": [
    {"class": "InputAction", "name": "Move", "properties": {"Type": "Direction2D"}, "children": [
      {"class": "InputBinding", "name": "Keys", "properties": {"Up": "W", "Down": "S", "Left": "A", "Right": "D"}},
      {"class": "InputBinding", "name": "Pad", "properties": {"KeyCode": "Thumbstick1"}}]},
    {"class": "InputAction", "name": "Sprint", "properties": {"Type": "Bool"}, "children": [
      {"class": "InputBinding", "name": "Key", "properties": {"KeyCode": "LeftShift"}},
      {"class": "InputBinding", "name": "Pad", "properties": {"KeyCode": "ButtonL3"}}]}]}]}]}
```

Then the handler, connecting only:

```luau
--!strict
-- InputController (Script, RunContext = Client, in ReplicatedStorage)
-- Reads the actions under ReplicatedStorage.Inputs.Gameplay; builds nothing.
const Players = game:GetService("Players")
const ReplicatedStorage = game:GetService("ReplicatedStorage")
const RunService = game:GetService("RunService")

const gameplay = ReplicatedStorage:WaitForChild("Inputs"):WaitForChild("Gameplay")
const move = gameplay:WaitForChild("Move") :: InputAction
const sprint = gameplay:WaitForChild("Sprint") :: InputAction

const WALK_SPEED = 16
const SPRINT_SPEED = 26

local humanoid: Humanoid? = nil

--- Remembers the current character's Humanoid.
local function onCharacter(character: Model)
	humanoid = character:WaitForChild("Humanoid") :: Humanoid
end

sprint.Pressed:Connect(function()
	if humanoid then
		humanoid.WalkSpeed = SPRINT_SPEED
	end
end)

sprint.Released:Connect(function()
	if humanoid then
		humanoid.WalkSpeed = WALK_SPEED
	end
end)

-- Held input sends no StateChanged while it stays still: poll it each frame.
RunService.Heartbeat:Connect(function()
	const direction = move:GetState() :: Vector2
	if humanoid then
		humanoid:Move(Vector3.new(direction.X, 0, -direction.Y), true)
	end
end)

const player = Players.LocalPlayer
if player.Character then
	onCharacter(player.Character)
end
player.CharacterAdded:Connect(onCharacter)
```

(With `PlayerScriptsUseInputActionSystem` on, the default controls already move the character; this handler is the pattern for your own movement.)

## 4. Checking it

- **Structure, in Edit:** `explore find root=ReplicatedStorage.Inputs class_name=InputBinding`, then `explore inspect` the actions. Fail on: an action with no binding; a disabled context or action that should be on; a composite on a Bool action; a Direction2D binding with neither `KeyCode` nor a composite; any context under a Starter service; the same key twice in one context.
- **Contexts register only in a running game:** test behaviour in Play.
- **Handlers without hardware:** add a temporary `Scriptable` binding; in `playtest run` `client_code`, `binding:Fire(true)`, wait, `binding:Fire(false)`, and return what the handler changed. Delete the binding afterwards (`Fire` does nothing on `Automatic`).
- **Real keys:** `playtest input` (VirtualInput first: any KeyCode, text, GUI clicks by path; OS keys only as the fallback). More in `studio-tools` `references/virtual-input.md`.
- **"Input is eaten":** list the enabled contexts by `Priority`, highest first. The first one with `Sink = true` that binds the key is the culprit; fix it with `Priority` or `Enabled` modes, never by toggling `Sink`.
- Other symptoms: movement or camera stops while held → driven by `StateChanged` instead of polling; diagonals too fast → `ClampMagnitudeToOne` off; trigger acts as on/off → action is Bool, not Direction1D; works in Studio but not live → the handler reads a Starter template instead of the live tree.
- `playtest console channels=["Error"]`: an error inside a handler also looks like "the key does nothing".

## 5. Finding legacy input to convert

`explore grep` each of: `ContextActionService`, `BindAction`, `BindActionAtPriority`, `UnbindAction`, `InputBegan`, `InputEnded`, `InputChanged`, `IsKeyDown`, `IsGamepadButtonDown`, `GetMouseDelta`, `GetGamepadState`, `GetButton`.

- Converts directly: `BindAction`/`UnbindAction` (→ action + `Enabled`), began/ended listeners (→ `Pressed`/`Released`), WASD key tables (→ one Direction2D composite), CAS's touch button flag (→ a `UIButton` binding; the GuiButton is yours to make).
- Needs a person: polling (`IsKeyDown`, `GetGamepadState`), `GetButton` layouts, conditional Sink/Pass, and scripts that mix CAS and UIS for the same keys.
- Report the intents, keys and sinking per script, propose the context tree, and change nothing until the user says yes.
