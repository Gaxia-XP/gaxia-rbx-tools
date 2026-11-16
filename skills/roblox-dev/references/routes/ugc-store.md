# Lane: UGC and store

UGC accessories and classic clothing, game passes, developer products and prices, badges, the game icon and thumbnails, store copy, and the Content Ratings Questionnaire.

Everything here spends money or publishes, so every create, update, upload and publish needs the owner's OK, item by item. Quote the fee and check the balance first.

## Intake (ask only what is still unknown)
1. **Item and its job:**
   - UGC: an aesthetic, trendy item, not a game novelty. Validate demand before paying.
   - Pass or product: what it grants.
   - Store art: what it shows.
2. **Price:**
   - Robux prices: the creator gets 70% rounded down. 1 R$ pays 0; 3, 6 and multiples of 10 waste the least.
   - Gax prices follow the economy memory.
3. **Approval step:**
   - art: show one icon or element alone first;
   - live price changes: Publish the code first, then change the price on the website.

## Route deeper
| The work is | Load | Read |
|---|---|---|
| UGC accessory, fees, limits, group upload | `roblox-mcp:blender-modeling` | `ugc-items.md` |
| Classic shirt or pants | — | `ugc-items.md` (classic clothing) |
| Create or update products, passes, badges | `rbx-open-cloud-usage` (or the `monetize` tool) | `roblox-official-skills.md` |
| Receipt handling for a product | the systems lane | `systems.md` |
| Icon, thumbnails, short video | no dedicated skill: Studio screenshots or Blender renders | project memory (store thumbnail style, icon approval first, no small rates) |
| Game pass: create or reprice | `monetize` tool / `rbx-open-cloud-usage` | this file |
| Game pass effect (x2, coil, VIP perk) | the systems lane | `systems.md` (ownership: `UserOwnsGamePassAsync` + `PromptGamePassPurchaseFinished`, not ProcessReceipt) |
| Shop UI | the ui lane | `ui.md` |
| Content Ratings Questionnaire (IARC + Roblox questions, maturity label, "Not Compliant" tag): draft the answers from read-only checks | — (the owner submits in Creator Hub) | `../content-rating.md` |

## Plan and verify
- **Plan line:** "Create X at P R$ (group gets G); needs your OK: [list]; after OK, update + verify with `monetize list`."
- **Done when:**
  - the change is visible in `monetize list` or the dashboard;
  - the config ids match;
  - a developer product grants from receipt `CurrencySpent`; a game pass is checked with `UserOwnsGamePassAsync` and granted on `PromptGamePassPurchaseFinished`;
  - memory records the price and the reason.
