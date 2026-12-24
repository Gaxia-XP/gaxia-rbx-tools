# Server Authority and client-side prediction

Load when a game uses or moves to Roblox's Server Authority model (`Workspace.AuthorityMode = Server`), when you write gameplay that must be predicted on the client, or when the user reports mispredictions, rollbacks, rubber-banding or doubled effects under server authority.

## The model in short

- The server owns every piece of game state. A client is trusted for one thing only: its own input.
- To hide latency, the client runs the same gameplay code a few frames ahead of the last server state it has seen (prediction).
- When the server's state for a frame differs from what the client predicted, the client resets to the server's state and re-runs the frames since then in one go (rollback and resimulation).
- Some mispredictions always happen: no client can predict another player's input, which arrives roughly 100 ms late. Good design keeps them small, not absent.
- Characters, cars and other key objects stay server-owned, without the input lag server ownership used to cost.

Words used below:
- **Simulation**: the gameplay code that runs on both sides and is replayed on a rollback.
- **Predicted instance**: one the client simulates ahead. `RunService:GetPredictionStatus(inst)` returns `Predicted`, `Authoritative` (server side) or `None`.
- **SimulationAccess**: a label on engine properties and methods in the API reference (for example `BasePart.CFrame`). Only those are synchronized and only those may be touched inside the simulation.

## The four rules

**1. One shared simulation.**
- Put the gameplay logic in a ModuleScript (usually in ReplicatedStorage) with a `start()` function. Two child Scripts call it: one with `RunContext = Client`, one with `RunContext = Server`.
- Gameplay state changes only inside: a function bound with `RunService:BindToSimulation(fn, frequency?, priority?)`, an `InputAction.StateChanged` handler (it runs in the simulation context when the action sits under a Player), or `BasePart.Touched`.
- Never `Heartbeat`, `RenderStepped` or `Stepped` for gameplay: they are not replayed.
- Simulation instances are not changed from anywhere else.
- Keep the simulation small. It may run many times in one frame during a rollback, so cosmetics (particles, sounds, smoothing) stay in client-only code.

**2. Know what is predicted.**
- On a client, the local player's `HumanoidRootPart`, `Humanoid` and `Animator` are always predicted.
- Everything else defaults to `PredictionMode.Automatic`: BaseParts become predicted when they come near the local character. Once one part is predicted, its whole mechanism is.
- Other players' characters are not predicted automatically; mark their root part, Humanoid and Animator yourself if you need them.
- Only Workspace descendants can be predicted. A `Player` object never is.
- Non-BasePart instances need `RunService:SetPredictionMode(inst, Enum.PredictionMode.On)`. It only has an effect on the client, and inside the simulation it must be wrapped in `task.defer`.
- In the simulation, skip every instance whose status is `None`.
- Whether an instance is predicted depends on distance at run time, so reading the code can't settle it. Confirm with `GetPredictionStatus` in a playtest.

**3. Dynamic state lives in attributes on predicted instances.**
- Luau variables are not rolled back. A stamina, fuel or cooldown value kept in an upvalue desyncs on the first misprediction.
- Read the attribute, compute, write it back, all inside the simulation.
- Static data (tuning constants, lookup tables) can stay in Luau, and traversing the DataModel is fine.
- Put the attributes on one root part of the mechanism (or an instance you mark predicted).
- Adding, removing or retyping an attribute costs more bandwidth than changing its value. Create each attribute once with a fixed type.

**4. Input comes only from InputActions.**
- `InputAction`s inside an `InputContext` under a Player are the only client-authoritative data, and they are replayed on a rollback.
- No `UserInputService` or `ContextActionService` drives gameplay.
- A common setup: the InputContext template lives in ReplicatedStorage, and a server script clones it into each Player on `PlayerAdded` (and for players already in game).
- `GetState()` gives only the current state. To catch a fresh press, use `StateChanged`, or store last frame's state in an attribute and compare.

## Other facts

- Inside the simulation, reading or writing a property or method without SimulationAccess errors. To drive such a property, write the value to an attribute in the simulation and apply it in `RunService.PostSimulation` or `RenderStepped`.
- `time()` is synchronized between client and server when `AuthorityMode` is `Server`. `os.time()`, `os.clock()` and `tick()` are not: never time gameplay with them.
- `RunService:IsResimulating()` is true while the client replays frames. Simulation callbacks and property-changed signals fire again for each replayed step. Guard one-shot side effects (sounds, VFX, remote calls) with `RunService:IsClient() and not RunService:IsResimulating()`, then run them with `task.defer`.
- Instances created inside the simulation get a deterministic id, so the client's copy is merged with the server's when it arrives. Set plain properties (Name, Size) before parenting.
- `RunService:BindToAnimation` is the fixed-rate hook that runs before Animators update.
- `BindToSimulation` priority: lower numbers run first, default 2000, ties in no set order.
- Per Roblox's docs, `BindToSimulation` needs `Workspace.UseFixedSimulation` on. Not verified here.

## Design to hide mispredictions

- Mispredictions scale with how hard an input changes the world in one step. Slow ramps (acceleration, wind-up, a fuse before a bomb) mispredict a small detail, and the big effect then predicts correctly.
- Events that look terrible when undone (a death, a goal, a kill) can be left unpredicted on purpose: wrap them in `if RunService:IsServer() then`. The client waits a round trip, but the event never rolls back.
- Keep the predicted set small. Every predicted instance costs CPU on each resimulation.

## Example: a predicted dash

New code; the two loader Scripts each run `require(script.Parent).start()`. The `Dash` InputAction is a Bool action in an InputContext cloned into each Player.

```luau
--!strict
-- ============================================================
-- DashSim (ModuleScript)
-- Location : ReplicatedStorage/DashSim (children: a Client and a Server Script)
-- Purpose  : A dash with a cooldown that client prediction can replay.
-- API      : DashSim.start()
-- Cost     : one loop over players per simulation step.
-- ============================================================

const Players = game:GetService("Players")
const RunService = game:GetService("RunService")

const DASH_IMPULSE = 4000 -- tune for the character's mass
const COOLDOWN = 1.5 -- seconds
const READY_AT = "DashReadyAt" -- number attribute on the HumanoidRootPart

export type DashSim = {
	--- Binds the dash step on this side. Call once from each loader Script.
	start: () -> (),
}

local function step(_dt: number): ()
	const now = time() -- synchronized under server authority
	for _, player in Players:GetPlayers() do
		const character = player.Character
		const root = if character then character:FindFirstChild("HumanoidRootPart") else nil
		if not root or not root:IsA("BasePart") then
			continue
		end
		if RunService:GetPredictionStatus(root) == Enum.PredictionStatus.None then
			continue
		end
		const action = player:FindFirstChild("Dash", true)
		if not action or not action:IsA("InputAction") or action:GetState() ~= true then
			continue
		end
		-- the cooldown lives in an attribute, so a rollback restores it
		const readyAt = root:GetAttribute(READY_AT)
		if typeof(readyAt) == "number" and now < readyAt then
			continue
		end
		root:SetAttribute(READY_AT, now + COOLDOWN)
		root:ApplyImpulse(root.CFrame.LookVector * DASH_IMPULSE)
	end
end

const DashSim: DashSim = {
	start = function(): ()
		RunService:BindToSimulation(step)
	end,
}

return DashSim
```

## Audit: find the problems

1. Find the mechanics: `explore grep` (plain) for each of `LocalPlayer`, `HumanoidRootPart`, `Humanoid`, `AssemblyLinearVelocity`, `ApplyImpulse`, `Touched`, `FireServer`, `FireClient`, `FireAllClients`, `UserInputService`, `ContextActionService`, `Heartbeat`, `RenderStepped`, `Stepped`, `os.time`, `tick(`, `SetPredictionMode`, `BindToSimulation`. Read each hit with `explore read_script` and group the hits by mechanic (movement, health, scoring, abilities, physics).
2. For each mechanic, decide these from the code and report them as **High** confidence:
   1. No `UserInputService` or `ContextActionService` drives it.
   2. No `Heartbeat`, `RenderStepped` or `Stepped` updates its state.
   3. Its timing uses `time()`.
   4. Every `SetPredictionMode` call inside the simulation sits in `task.defer`.
   5. Its logic lives in a module run on both sides, not in a LocalScript. A LocalScript that writes the local character's root part is broken under server authority: the client no longer owns it, and the server never runs LocalScripts.
3. Mark these **Needs review**, saying what a person must confirm:
   1. All dynamic state goes through attributes on predicted instances. Judging which data is dynamic is a call, not a grep.
   2. The instances it touches are predicted. Confirm at run time.
   3. It skips instances whose status is `None`.
   4. It touches only SimulationAccess members and attributes inside the simulation.
4. Report one row per mechanic: mechanic, script path, script kind (ModuleScript, client Script, server Script, LocalScript), the rule broken (or "compliant"), the symptom, the fix, and the confidence.

## Convert: fix them

1. Audit first and show the user the report. Edit nothing until they approve the list.
2. One mechanic at a time:
   - move it into the shared module;
   - replace the update loop with `BindToSimulation`;
   - replace input with InputActions;
   - move its state into attributes;
   - add the `None` guard;
   - defer any `SetPredictionMode`.
3. Re-run the step 2 checks on the changed script before starting the next mechanic.
4. When a fix depends on a "Needs review" item, stop and ask. Don't guess.
5. Finish with what is compliant now, what still needs the user, and what was skipped and why.

## Debugging a misprediction

Check in this order. Each one is pass or fail.

1. The state that jumps back is an attribute on a predicted instance, not a Luau variable.
2. A `playtest run` shows `GetPredictionStatus` is `Predicted` on the client for that instance. Use one short run; never start Play while the user is playing.
3. Nothing outside the simulation writes that instance (grep its name next to `Heartbeat`, `RenderStepped`, `.CFrame =`).
4. No gameplay timing uses `os.time`, `os.clock` or `tick`.
5. The input comes from an InputAction under the Player.
6. Doubled sounds or effects mean a side effect without the `IsResimulating` guard.
7. Attributes are not created or retyped every frame.
8. Leave no debug state behind: remove forced prediction modes and test attributes you added.
