# Developer Product receipts: audit

Load for an audit or a bug hunt in Developer Product purchases or `ProcessReceipt` code, when the user says a buyer "paid but got nothing" or "got it twice", asks why Store-tab purchases fail, or before a launch. The audit is read-only: report, and change money code only after the user asks for the fix. The handler pattern itself is in the scripting skill, §5.

## Why it matters

- After a Developer Product is bought, Roblox calls `MarketplaceService.ProcessReceipt` on a server where the buyer is present. It keeps calling it, on every later join, until the handler returns `Enum.ProductPurchaseDecision.PurchaseGranted`.
- Purchases made outside the game reach it only through that callback: the Store tab and the experience details page (EDP), Personalized Shops and similar surfaces. The buyer isn't in a server when they pay, so the receipt arrives on their next join.
- Code that grants from `PromptProductPurchaseFinished` never runs for those buyers.
- Answering `PurchaseGranted` ahead of the actual grant closes the receipt for good. The buyer has paid, and no retry will ever come.

## Scope

- This audit covers Developer Products only.
- Game passes are bought once and checked with `UserOwnsGamePassAsync`. Granting a pass perk from `PromptGamePassPurchaseFinished` is normal. If the user says "gamepass", say so and audit only their products.
- Subscriptions use other APIs.
- Map the user's words:
  - "Store tab", "shop on the game page", "bought from the app", "out of game", "EDP": out-of-experience purchases.
  - "paid but got nothing", "lost Robux": a failure path that returns Granted.
  - "got it twice", "double reward on rejoin": no durable `PurchaseId` record.

## How to scan

1. **Lint first.**
   - `script lint rules:["receipts"]` covers D1 (a second ProcessReceipt owner), D2 (receipts or currency in client code), D3 (no saved PurchaseId), D4 (a default PurchaseGranted) and D13 (a prompted product with no branch), plus `receipt_map`.
   - `monetize check` adds the same `receipt_map` against the universe's real products.
   - Lint is a heuristic: "0 issues" doesn't mean safe. Keep going.
2. **Grep** with `explore grep`, one plain term at a time, and note each `path:line`:
   - `ProcessReceipt`, `PromptProductPurchaseFinished`, `PromptPurchaseFinished`;
   - `PurchaseGranted`, `NotProcessedYet`, `ProductPurchaseDecision`, `PurchaseId`;
   - `GetPlayerByUserId`, `LocalPlayer`, `PlayerAdded`;
   - `UpdateAsync`, `SetAsync`, `GetAsync`, `GetDataStore`.
3. **Find by name** too: `explore find` for scripts named like `Receipt`, `Purchase`, `Product`, `Marketplace`, `Monetiz`, `Shop`, `Store`. They catch handlers that reach the API through a wrapper.
4. **Read and follow.**
   - Read every handler with `explore read_script`.
   - Follow each grant into the module it calls, and read that too.
   - Judge the failure path (no player, data not loaded, grant fails, save fails, unknown product), not the happy path.

## Verdict

Give exactly one: **FAIL**, **REVIEW** or **PASS**.

**Blockers.** Any one of these is a FAIL.
1. `prompt_finished_misuse`
   - Products are granted from `PromptProductPurchaseFinished` (or `PromptPurchaseFinished`) instead of `ProcessReceipt`.
   - This also counts when no server script assigns `ProcessReceipt` at all but a prompt-finished handler grants.
2. `no_player_existence_check`. A failure path can still return `PurchaseGranted`. Signs:
   - `Players.LocalPlayer` used in server receipt code (it is always nil there);
   - a broad `pcall` that swallows the error and then returns Granted;
   - player data loaded on `PlayerAdded` that may not be ready when the receipt fires on join, with Granted returned when it isn't.

   A missing nil check alone is not a FAIL. It is a FAIL only when that path returns Granted.
3. `unconditional_purchase_granted`
   - Granted is returned with no sign at all that the grant happened: a fall-through default, an unmatched product id, or a grant function whose `false` result is ignored.

**Warnings.** Report these, but they never change the verdict on their own.
- `no_datastore_persistence`
  - The grant uses only volatile state (leaderstats, Value objects, tables in memory) with no saved `PurchaseId`.
  - A retry or rejoin can grant twice, and a crash can lose the grant.
  - It may be deliberate for a boost that only lasts the session.
- Grant confirmed but no idempotency: the code checks the grant worked before returning Granted, but never checks whether this `PurchaseId` was already handled. That is the same warning, not blocker 3.
- `multiple_overwritten_callbacks`
  - More than one script assigns `ProcessReceipt`. Only the last assignment survives, so some products silently stop being granted.
  - Still a warning: it becomes a FAIL only if one of the handlers has a blocker of its own.

**Not a bug.** `GetPlayerByUserId` returning nil, answered with `NotProcessedYet`, is correct deferral. The receipt only fires while the buyer is in a server, and Roblox retries on their next join.

**REVIEW** when the evidence can't decide:
- No `ProcessReceipt` and no prompt-finished grant, as in a donation-only game where the Robux is the whole product. Per Roblox's audit skill, the engine then accepts receipts by itself (not verified here).
- Receipts go through someone else's module whose source isn't in the place.
- The grant path is too indirect to follow with confidence.

**Order:**
1. Any blocker: FAIL.
2. Otherwise, receipt path missing or unclear: REVIEW.
3. Otherwise: PASS.

Before you send the report, check every blocker id you list against the three blocker ids above. A warning id in the blocker list is a mistake.

## Report

- **Verdict**, then each blocker and each warning with its id.
- **Scripts read**: full instance paths.
- **Evidence**: a `path:line` you actually read for every finding.
- **Why**: one or two lines per finding, about the failure path.
- **Fix** for each finding.
- Frame findings as lost revenue to recover ("Store-tab buyers of the coin pack currently get nothing"), not as blame.
- Write nothing into the place. A machine-readable copy (for example a `ServerStorage` StringValue) only on request, and deleted afterwards.

## Fixes (on the user's OK)

1. One server script owns `ProcessReceipt` and dispatches every product id.
2. Each product's grant function returns a boolean.
3. Return `NotProcessedYet` for:
   - an unknown product id;
   - a missing player;
   - data not loaded yet;
   - a grant that returned `false` or errored;
   - a failed save.
4. Record `PurchaseId` in saved data in the same step as the grant. Return `PurchaseGranted` only after that save is confirmed.
   - With ProfileStore: keep a capped list of handled ids in the profile, guard with an in-memory `processing[PurchaseId]` flag, and wait for a confirmed save before returning.
   - A fire-and-forget save followed by Granted loses grants on a crash.
5. Grant something that still makes sense on the next join, because out-of-game buyers get the receipt then. A stored credit (skips, coins, a boost to start later) works; "teleport now" or "skip this stage" may not.
6. Exempt purchases from anti-cheat rate and teleport detectors, or open a short grace window around the grant.
7. When a grant can't apply (a stage skip bought on the last stage), don't return Granted. Tell the player why, and either defer or grant an equivalent.
8. After the fix, re-run the scan: one assigner, no prompt-finished grants, every non-grant path returns `NotProcessedYet`.
