# Race gameplay systems and HUD

## Server-authoritative race
- **Checkpoints**: taken in order. The finish counts only after the last checkpoint.
- **KillZone and hazards** return the racer to their last checkpoint.
- **Live rank** = checkpoint index, then distance to the next checkpoint. Never use Z position, because routes curve.
- **Test mode**: MinPlayers 1.
- **Server-owned physics hazards**: spawn rolling balls on the server and call `SetNetworkOwner(nil)`.

## Moving obstacles
- **Clock**: run them on the client, deterministically from `workspace:GetServerTimeNow() % period`, all in one PreSimulation loop.
- **Moving**: use `workspace:BulkMoveTo`, then set `AssemblyLinearVelocity` to the motion's derivative so riders get carried.
- **Blink platforms** write only when their state changes.
- **Wave/blink phase** must travel with the runner: phase for platform i = −(i−1)·Δ (Δ = 0.4). With the wrong sign, CP5→CP6 was impossible.
- **Hits on CFrame-driven parts**: `Touched` is unreliable, so query a box (`GetPartBoundsInBox`) every frame.
- **Knockback**: PlatformStand for 0.6 s, +30 upward, 0.8 s debounce. Tune strength in playtests (a sweeper went from 55 to 40).
- **Pad trigger zones**: build them from the world AABB with a generous height. A rotated cylinder's local-axis zone was 0.4 studs tall and never fired.
- **Guided launches**: disable controls and drive `humanoid:Move(dir)` until landing.

## Default animations
Custom avatar animation packs can break movement; a custom swim animation made an underwater section impossible. Force the defaults:
```lua
player.CharacterAppearanceLoaded:Connect(function(char)
    local hum = char:FindFirstChildOfClass("Humanoid")
    local d = hum:GetAppliedDescription()
    for _, f in {"ClimbAnimation","FallAnimation","IdleAnimation","JumpAnimation",
                 "RunAnimation","SwimAnimation","WalkAnimation"} do d[f] = 0 end
    hum:ApplyDescription(d)
end)
```

## Libraries
Use open-source libraries rather than hand-rolled ones: Signal, Trove, Timer and ZonePlus, plus ProfileStore when data arrives. Record the choices in `docs/packages.md`.

## HUD
- **Measure the core GUI first.** At 1280×720, chat covers x 8–484 and y 5–233, and the player list starts at x≈1110. Put the race HUD at top centre and the feed at bottom centre.
- **Results**: hide the race UI during Results, and hold 2 s (ALL_DONE_HOLD) before showing them so the finish banner is seen.
- **Layout and styling**:
  - a `Short` container query for screens under 500 px tall;
  - StyleSheets with a `Hidden` tag;
  - `ResetOnSpawn` off;
  - text capped at 100 px.

## Progress indicators (Cooking Battle)
- **A StyleLink with no StyleSheet leaves a GuiObject at 0×0.** The station ProgressBars were invisible until we checked `StyleLink.StyleSheet` first; if it is nil, set the size and colours in code.
- **Radial ring in pure UI**: two half-width clip frames (ClipsDescendants), each holding a full-size circle with a UIStroke and a UIGradient whose Transparency is `{0,0},{0.5,0},{0.501,1},{1,1}`, so only half of the stroke shows. For progress p in 0..1, set the right half's rotation to `math.min(p, 0.5) * 360` and the left half's to `math.max(p, 0.5) * 360`.
- **Carry the ring on the item, not the station.** A BillboardGui on the item follows it into the hand, onto another station and through the opponent mirror (two-team-arena.md). Measure its height offset while the item is still rigid (see the Motor6D note in studio-gotchas.md) and cache it as an attribute (`RingHeight`).
