# Obby + AFK + UGC rewards: patterns this owner approved

These come from "Free UGC Obby + AFK" (project `obby-for-robux`), a group-owned place. Reuse them as
defaults on similar games, and confirm anything that touches money or policy. Making the UGC items
themselves is in `ugc-items.md`.

## Economy and policy
- Points come from AFK playtime, obby playtime and checkpoints. Players redeem points for the
  owner's own UGC.
- Never promise or give Robux. Never put "Robux" in titles.
- Ads are optional (eligibility needs about 2k monthly visitors). A rewarded ad can grant a
  respawn at the fall spot. When the player dies in the obby, wait for their ad decision; there
  is no auto-respawn.
- `monetize create/update` needs the owner's explicit OK for each item.
- **UGC rewards cost money per copy** (fees checked 2026-10-15):
  - A game can't grant a catalog item; it can only prompt a purchase (`PromptPurchase`). Only a
    Limited can be priced at 0, so giving an item free means publishing it as a Free Limited:
    an 80 R$ upload plus a market-based fee per copy, shown in the Creator Dashboard.
  - Plan a small stock, and run a demand test before uploading.
  - Pick items by checking the live catalog: `catalog.roblox.com/v1/search/items/details?Category=11&SortType=2&SortAggregation=3&MinPrice=1`.
    Use `SortType=1&MaxPrice=0` for free limiteds. Leave about 3–5 s between calls to avoid HTTP 429.
  - Players want aesthetic items ("สวย หล่อ"), not game-themed props. Every publish costs Robux,
    so ask "would people really want this?" before proposing one.

## Anti-cheat
- Server only. Zones live as server data in ServerStorage, not as Workspace parts. No `Touched`.
- Detectors:
  - corridor and ceiling envelope
  - platform sequence
  - physics plausibility
  - rate
- **Never ban.** On detection, silently apply a "redeem lock" with a clear reason and an in-game
  appeal. Keep detailed logs that the admin panel can read.
- Corridor bounds are built from parts tagged `ObbyPlatform` (attributes StageId, PlatformIndex,
  Required) and from every other collidable part inside the stage model.
- Put stage props (for example a shop stall) **inside** the stage model so the corridor covers
  them.
- Physics allowances read `LaunchPad.LaunchVelocity` and `Updraft.Strength`, so cosmetic work must
  not change them.
- To avoid false positives on normal play:
  - add a take-off probe: if ground lies within the allowed jump plus the HRP stand height under
    the player, reset the jump baseline
  - give jumps some slack, e.g. `JumpExtra = 3`
- After a test that pivots or teleports a character, unlock the account:
  `Admin.query(p, "Decide", {userId, decision="unlock", note})`.
- **"ผมโดน flag อะไร" after the owner's Play:**
  1. Run `scripts/ac_read_flags.luau` on the Edit studio.
  2. Keep only records from this session (`unix`/`timeUtc`). Older ones are earlier agent tests.
  3. Explain each one with `scripts/ac_zone_probe.luau`, setting `STAGE` to the flagged stage.
  4. Fix the detector or the zone data, never the tuned geometry.
  5. Re-run the probe to show the new allowance.
- **Non-Required platforms are stepping stones** (fixed 2026-10-15). Example: Stage10 P18, a tall
  truss climbed from P17. The owner jumped from its top straight onto the checkpoint, skipping P19,
  and got a `CheckpointSkip` (observed 16, allowed 17).
  - `ZoneData.build` now credits any non-Required platform that comes after Required `a` (by
    PlatformIndex).
  - If it can reach Required `j`, that becomes `skipAllow`/`entrySkip`. If it can reach the
    checkpoint, `exitNeed` drops to `a`.
  - When you add a truss, ledge or side platform, run the probe and check that the change is at
    most about 1 ordinal.

## Obby layout
- Long checkpoints: about 12 platforms each, 5 per floor, 3 ring floors. Every hop needs a jump.
- Gaps by difficulty:
  - Easy: 4.5–6 studs
  - Medium: 6–7.5 studs
  - Hard: 7–8.5 studs
  - On a rising hop, subtract `max(0, rise − 1)` from the gap.
- Keep the original values as `OrigSize` / `OrigCFrame` attributes whenever you resize something.
- Mode classification:
  - Use the core boxes to enter Obby mode, and the larger area boxes to stay in it.
  - Without that split, walking on the lobby floor flips the mode.
- Fall kill happens below `floor − 25`. A player whose saved stage is high gets fall-killed if
  pivoted into lower areas, and that invalidates the test.
- No bridge from the lobby to the obby: the HUD travel button reads "Play" in the Lobby and
  teleports the player.
- Ground islands are the platforms themselves:
  - CanCollide on, Hull fidelity, carrying the pad's tags and attributes
  - scale them uniformly so neighbour gaps hit the targets
  - never stack a pad part on top of an island

## Water stages
- A tall L-shaped swim maze:
  - entry is an open well at the base
  - the base is a 3-lane serpentine
  - the stem has 5 alternating shelves
  - the exit is at the top
- Use no kill bricks inside. The swim pose spreads the arms, so passages must be wide.
- Air drains while the head is under a water zone's top (`AirSeconds` = 20).
- Terrain water does not flow: fill it with `FillBlock`.

## Mechanics (client-applied, server-trusted within limits)
- **LaunchPad:** tag `LaunchPad`, attribute `LaunchVelocity` (Vector3). The client applies the
  ballistic arc from the pad top.
- **Updraft:** tag `Updraft`, an invisible volume, attribute `Strength` (rise in studs/s). The
  client applies a Y-only LinearVelocity.
- The server opens a fall-grace window after contact (`BoostGraceSeconds`).
- Cosmetics (VFX, sound, trajectory preview) live in a separate LocalScript. It hooks a Signal that
  the mechanics client fires.

## Shops and UI
- There is no Shop button on the HUD. Shops are physical stalls:
  - one in the lobby plaza
  - one at every 10th stage, inside that stage model
- Shop contract:
  - the stall Model is tagged `ShopStall`
  - it contains a Part `ShopPrompt`
  - that Part holds a ProximityPrompt `OpenShop`
  - the shop controller opens the modal when this prompt triggers
- An ad overlay disables all other GUIs (`Interactable = false`) while it plays.
- Full-screen GUIs ignore the GUI inset.
- Keep all UI strings in a UIStrings module so they can be localised.

## Libraries and code
- Use ProfileStore for data, plus Signal, Trove and Timer. Write anti-cheat custom.
- Code style: `--!strict`, typed, header comment per script, `const` where possible, pooled
  effects.
- `playtest run` shares its VM with the server, so `require` works there. `script run` runs in
  Edit mode; never require DataStore modules from it.

## Seasonal themes (Halloween 2026-10-16)
- Follow the competitor's lead on seasons: a 🎃 tag in the title, then the look, then the item lineup. Ask the owner before changing the title, because it's a live game setting.
- Make every seasonal change **reversible**:
  - Back up the Lighting properties as attributes, plus clones of Sky, Atmosphere and the effects and the Terrain cloud settings, in `ServerStorage.Seasonal.Default`. Set `Seasonal.Active = "<season>"`.
  - Seasonal props go in `Workspace.Map.Decor.Seasonal_<Season>`, tagged `Seasonal_<Season>`.
  - When you change an existing part, store its original value in a `Seasonal_Orig<Prop>` attribute.
- The owner picked spooky night:
  - Lighting: ClockTime 21.5, Brightness 1.6, Ambient #2E2840, OutdoorAmbient #5A5585, ExposureCompensation 0.3.
  - Atmosphere: Density 0.32, Offset 0.2, Color #5B4687, Decay #24163F, Haze 1.2, Glare 0.
  - Sky: the default sky textures, StarCount 5000, MoonAngularSize 24.
  - Effects: Bloom threshold 1.0 so Neon glows; SunRays off; ColorCorrection tint #EDE4FF.
  - Street lamps get an orange PointLight (Range 18).
  - Check on a phone-sized screenshot that platforms are still readable.
