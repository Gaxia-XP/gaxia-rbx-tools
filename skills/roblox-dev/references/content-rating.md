# Content Ratings Questionnaire: read-only checklist

How to draft the answers to Roblox's Content Ratings Questionnaire (IARC + Roblox questions) from the game itself, with read-only Studio checks, before the owner fills it in. Game-agnostic.

- **Docs:** [Content ratings](https://create.roblox.com/docs/production/promotion/content-ratings). On 2026-11-16 the old [content-maturity](https://create.roblox.com/docs/production/promotion/content-maturity) URL redirected to it.
- **Worked example:** the Free UGC Obby project's `games/free-ugc-obby/CONTENT-RATING.md` (obby-for-robux project, verified 2026-11-16). It is an example of the output, not a source of answers for another game.
- **Who submits:** the owner, in Creator Hub > the game > Publish settings > Content ratings ("Get a rating", or "Get a new rating" to redo it). Takes 15 min to 1 h. Name, description and genre must be filled in first (Publish settings > Game details). The agent drafts; it never clicks, submits or changes the place.

## Rules that apply to every question

- Answer for the **most mature content a player can reach** in the live game, including rare paths.
- Count only content the game makes. Avatar clothing and accessories players bring in don't count.
- Wrong answers can be moderated. A game with no rating has its playability restricted.
- Accounts that are not ID-verified 18+ get a shorter questionnaire, so some categories below may not appear. Their results can take a few days.
- **Resubmit whenever an update changes an answer.** Every draft ends with a "re-answer when" table (see the end of this file).
- **Studio is not the published build.** Every check reads the open place. If the place has unpublished edits, or a script was toggled since the last publish, say which version the answer covers (gotcha in §5).

## 0. Read-only checks (run these first)

All checks are reads: `explore` actions, or one Edit-mode `script run` that only reads (no `Instance.new`, no property writes, keep it under ~30 s). Record each result as pass / fails / needs a human, with the path that proves it.

| # | Settles | Check |
|---|---|---|
| C1 | Violence "how shown" | `explore inspect paths=["StarterPlayer"] properties=["CameraMode","CameraMaxZoomDistance","CameraMinZoomDistance","CharacterBreakJointsOnDeath"]`; `explore grep` for `LockFirstPerson\|CameraType\|CameraMaxZoomDistance` |
| C2 | Violence, weapons | `explore tree path=StarterPack depth=2`; `explore find class=Tool` across ReplicatedStorage/ServerStorage; `explore grep` for `TakeDamage\|\.Health *=\|BreakJoints\|:Kill\|Knockback\|ApplyImpulse\|Freeze\|Stun` |
| C3 | Fear, archived content | `explore tree path=Workspace depth=2`: what is in the world vs parked in ServerStorage; screenshot the darkest time of day |
| C4 | Blood | the particle scan below (red, falling, teardrop textures) |
| C5 | Continuous media / autoplay | `explore find class=VideoFrame`; the sound scan below (Playing / Looped / who starts it); `explore grep` for `AdService\|ShowRewardedVideoAdAsync\|VideoFrame` |
| C6 | Language, crude humor | **human listens** to every song and voice clip players can hear; tools can't hear lyrics |
| C7 | Language, links, hangout words | the text scan below (every GUI/SurfaceGui text + script string literals) |
| C8 | Gambling | `explore find` by name: `slot\|roulette\|casino\|chip\|dice\|jackpot\|poker\|cards\|wheel\|spin\|gacha\|crate`; inspect hits for prompts or scripts |
| C9 | Cross-experience | image scan below (creator of every image id); `explore grep` for `CaptureService\|RecommendationService\|TeleportService` (which place ids) |
| C10 | Digital purchases | `monetize list` (on-sale state through Open Cloud); `explore grep` for `ProcessReceipt\|PromptProductPurchase\|PromptGamePassPurchase\|math.random\|Random.new` near purchase code; catalog pages of any redeemable UGC |
| C11 | Miscellaneous (chat) | `explore inspect paths=["TextChatService","VoiceChatService"]` (`ChatVersion`, `EnableDefaultVoice`); `explore grep` for custom chat: `TextBox` + `FilterStringAsync` |
| C12 | Lighting sanity | `explore find root=Lighting class=Sky`: more than one Sky is a defect (gotcha in §5) |
| C13 | Off-platform links | `explore find` scripts with `Disabled=true` / `Enabled=false`, then `explore read_script` each: a disabled script in Studio may still run in the published build |

### Scan snippets (Edit-mode `script run`, read-only)

Each snippet walks the game's own containers, not `game:GetDescendants()` (that also walks CoreGui and other services). Put these lines on top of each one:

```lua
local ROOTS = { workspace, game.ReplicatedStorage, game.ReplicatedFirst, game.StarterGui, game.StarterPack,
  game.StarterPlayer, game.Lighting, game.SoundService, game.ServerStorage, game.ServerScriptService }
local function all()
  local out = {}
  for _, r in ROOTS do
    for _, d in r:GetDescendants() do table.insert(out, d) end
  end
  return out
end
```

Text and links (C7):

```lua
local hits, n = {}, 0
local pat = { "http", "discord", "%.gg", "youtube", "tiktok", "twitter", "insta",
  "hang ?out", "chill", "vibe", "make friends", "date", "dating" }
for _, d in all() do
  local ok, t = pcall(function() return d.Text end)
  if ok and type(t) == "string" and t ~= "" then
    n += 1
    local low = t:lower()
    for _, p in pat do
      if low:find(p) then table.insert(hits, d:GetFullName() .. " | " .. t:sub(1, 80)) break end
    end
  end
end
print(n, "texts read;", #hits, "hits")
for _, h in hits do print(h) end
```

Script string literals need `explore grep` with the same patterns (texts built in code never show up in a `.Text` scan in Edit mode). Read every hit; the scan only narrows where to look. Swear words need a human read of the full list, not a pattern.

Sounds (C5, C6), with names and creators to look up:

```lua
local MS = game:GetService("MarketplaceService")
for _, s in all() do
  if s:IsA("Sound") and s.SoundId ~= "" then
    local id = tonumber(s.SoundId:match("%d+"))
    local ok, info = pcall(MS.GetProductInfo, MS, id, Enum.InfoType.Asset)
    print(s:GetFullName(), id, s.Playing, s.Looped, s.TimeLength,
      ok and info.Name or "?", ok and info.Creator and info.Creator.Name or "?")
  end
end
```

Then `explore grep` for `:Play()` to see which sounds start without a click. Hand the list to the owner to listen to (C6).

Blood-looking particles (C4):

```lua
for _, p in all() do
  if p:IsA("ParticleEmitter") or p:IsA("Trail") or p:IsA("Beam") then
    local reds = 0
    for _, k in p.Color.Keypoints do
      local c = k.Value
      if c.R > 0.35 and c.G < 0.2 and c.B < 0.25 then reds += 1 end
    end
    if reds > 0 then
      local acc = p:IsA("ParticleEmitter") and p.Acceleration or Vector3.zero
      print(p:GetFullName(), p.ClassName, "red keys", reds, "accY", acc.Y, p.Texture)
    end
  end
end
```

A hit with falling particles (`Acceleration.Y < 0`) or a droplet texture reads as blood; look at it in a screenshot.

Image creators (C9):

```lua
local MS = game:GetService("MarketplaceService")
local seen = {}
for _, d in all() do
  for _, prop in { "Image", "Texture", "TextureID", "SkyboxUp" } do
    local ok, v = pcall(function() return d[prop] end)
    local id = ok and type(v) == "string" and tonumber(v:match("%d+"))
    if id and not seen[id] then
      seen[id] = true
      local ok2, info = pcall(MS.GetProductInfo, MS, id, Enum.InfoType.Asset)
      print(id, d:GetFullName(), ok2 and info.Name or "?", ok2 and info.Creator and info.Creator.Name or "?")
    end
  end
end
```

Batch the lookups if there are hundreds of ids (`script run` stops at ~30 s). An image made by someone else is fine unless it shows another game's captured content (screenshots, recordings, thumbnails).

## 1. App type

| Question | Usual answer | Settles it |
|---|---|---|
| App type | **Game**. Other app types aren't supported on Roblox. | — |
| First 18+ restricted-content question (verified accounts only) | **No** for a typical game | C3, C7 |

## 2. IARC questions

### Violence, blood, gore

**Violence.** Usual answer for a game where players can hit, freeze, knock back, shoot or slap each other: **Yes**, even with no damage.

| Follow-up | Options | Usual answer and check |
|---|---|---|
| Who is it against? | Humans / Non-humans | **Humans** if players hit avatars; Non-humans for monsters, robots, walls only (C2) |
| Where? | Fantastical / Realistic world | where most of the game takes place; floating islands, candy lands = Fantastical |
| Style? | Animated / Old arcade / Realistic | **Animated** for the usual 3D cartoon look |
| Reaction? | Unrealistic / Realistic | **Unrealistic** when hit players freeze, ragdoll briefly or respawn with no pain animation |
| How is it shown? | Rarely far / Rarely close / Often far / Often close / Implied | default third-person camera: tick **both "Often and far away" and "Rarely and close up"** (the docs say so). Locked first person: "Often and close up". (C1) |
| How do players know? | Direct / Inferences / References | **Direct** if you see the hit land |

Gotchas:
- **A paintball, snowball or slap hit is Direct violence.** The docs list paintball and slapping mechanics as examples. No damage, no reward and a one-second freeze still count. A store page that advertises the throwing makes a No easy to catch.
- Obstacles that knock players off (spinners, falling floors) are not a character using force; they don't make Violence Yes by themselves. A weapon that exists but no player can obtain (asset id 0, empty model folder) doesn't count, but list it in "re-answer when".
- Players that can't collide, and a game that never kills (falls just warp back), keep the answer milder; say so in the evidence.

**Blood.** Usual answer: **No**.
- **Red teardrop-shaped particles can read as blood** (a flame trail fading to dark red, red droplets falling). Recolour them (orange, gold) instead of answering Yes. Run the C4 scan.
- A red sky or "Blood Moon" lighting is light, not blood; check it is not dripping or splattering anything.

**Gore.** Usual answer: **No**.
- **If `StarterPlayer.CharacterBreakJointsOnDeath = false`, characters don't fall apart on death.** With the default `true`, avatars break into limbs on death; that alone isn't gore (no wounds), but note it. (C1)

### Fear

Usual answer: **No** for bright games. Scary elements (non-realistic monsters, mild tension, ominous music) vs horrifying elements (jumpscares, sustained tension, psychological horror), each with a frequency: not often / often / very often.
- Check the darkest lighting state (night, events) and every music track that can still play (C3, C5). Horror content parked in ServerStorage doesn't count until it is back in play; put it in "re-answer when".
- A cute ghost pet is a judgment call: if the owner sees it as a "non-realistic monster", answer Scary elements > Not often.

### Sexuality, suggestiveness, or dating games

Usual answer: **No**. Any Yes means remove the content before submitting.
- Check custom dances and emotes the game plays on avatars (leaderboard dancers, lobby NPCs): no twerk, grind or hip thrusts. Hearts as like or vote icons are fine.

### Gambling themes, simulated gambling, or real gambling

Usual answer: **No**.
- Playable gambling (betting, wagering, interactive slot machines) is prohibited on Roblox.
- Unplayable gambling content (betting chips, slot machines and roulette wheels as 3D decor, casino settings) must be answered **Yes**.
- **Casino decor costs the Kids audience.** The docs disagree on how much:
  - the Content ratings page says unplayable gambling content is only available to players 13+;
  - the content-maturity page (as read for the worked example on 2026-11-16; the URL now redirects to Content ratings) gave it a **Moderate** label (Select and 16+, no Kids).
  - Don't pick one; tell the owner both readings. Either way a gumball machine with no prompt is fine, a slot machine prop is not.
- Paid random items are not this category; they belong to Digital purchases. (C8)

### Language

Usual answer: **None** (No). Mild ("damn", "heck") vs strong.
- Read the C7 text list in full and grep script strings. Slang like "broke" (no money) is fine.
- **Lyrics need a human to listen** (C6). Mark the question "needs the owner" until every song is cleared.

### Controlled substance

Usual answer: **No**. Alcohol, tobacco, drugs; alcohol also when set where alcohol is common (a bar). Fantasy potions are not controlled substances.

### Crude humor

Usual answer: **No**. Mucus, belching, flatulence, vomiting, toilet humor. Check sound names from the C5 list (a "fart" sfx or joke-labelled audio is a Yes or a "listen first").

### Digital purchases, cash convertible rewards, or NFTs

Usual answer: **Yes** if the game sells any developer product or pass.

| Follow-up | Usual answer and check |
|---|---|
| Random items (loot boxes, random drops paid with Robux or with currency bought with Robux) | **No** if every purchase gives a known item. Trace currency: if Robux buys the soft currency, a random draw paid in that currency is paid random too (C10) |
| Cash convertible rewards / NFTs | **No**; not supported on Roblox regardless of rating |

Gotchas:
- **`monetize list` shows on-sale state through Open Cloud**; use it, not the config file, for "is it still sold".
- **`MarketplaceService:GetProductInfo` works from an Edit-mode `script run`**, for passes, products and assets.
- **Free Limited UGC handed out by the game: read the Tradable and Resellable rows on the item's catalog page.** `GetProductInfo`'s `CollectiblesItemDetails` has no resale flag. A resellable item could make "cash convertible" arguable; Tradable No + Resellable No keeps it a plain No.

### Miscellaneous

| Question | Usual answer | Why |
|---|---|---|
| Users interact or exchange content (voice, text, images, audio)? | **Yes** | Roblox chat; voice if `EnableDefaultVoice` (C11) |
| Ability to block users? | **Yes** | **Always Yes on Roblox**: built in |
| Ability to report users? | **Yes** | built in |
| Chat moderation? | **Yes** | built in; a custom chat must use `FilterStringAsync` |
| Interactions limited to invited friends only? | **Yes if private servers are on**, else No | **Private servers make this Yes**. Also check reserved servers (`ReserveServer`, `TeleportOptions.ReservedServerAccessCode`) used as friends-only rooms. Private server state lives in Creator Hub (Monetization > Private servers), not in Studio |
| Shares precise physical location? | **No** | creators can't access it |
| Nazi symbols, Korea national identity, terrorism, realistic crimes, criminal techniques | **No** | a Yes means change the game first |

## 3. Roblox questions

A No on a category's first question skips to the next category.

| Category (first question) | Usual answer | Check and gotchas |
|---|---|---|
| **Social hangout:** is the primary theme a social hangout? | **No** unless it is a hangout | **Hangout words in the title or description force the label** ("the game is classified as a social hangout"): avoid hang out, chill, vibe, make friends, chat. Read them with `GetProductInfo(game.PlaceId)` or the store page, plus loading tips and thumbnails (C7). Precedent: "Snow Day" was moderated for not ticking Social Hangout although its creator said it wasn't chat-focused, and the appeal failed (DevForum t/4862925). Lots of AFK standing together + voice raises the risk; a real game loop (mini games) is the defence. Hangout with private spaces (bedroom, stall, tent) = 18+ verified; without = 16+ |
| **Free-form user creation:** freehand drawing, writing, spray paint, blank pixel canvases others see? | **No** | `explore grep` for `EditableImage\|WritePixels\|DrawLine` and player text shown on signs. Game-owned grids and floors are not canvases; building with 3D assets is excluded. Yes = 16+ |
| **Sensitive issues:** is the primary theme a polarized issue? | **No** | incidental references, single assets and chat don't count |
| **Cross-experience content:** can users view content captured from other games? | **No** | **Cross-experience means viewing content captured from other games** (screenshots, recordings, recommendations via `CaptureService` / `RecommendationService`). Other creators' textures are not it. Check images (C9), `VideoFrame`s, and teleports to other games. Yes = 13+ |
| **AI interaction:** can users trigger a generative AI response? | **No** | `explore grep` for `TextGenerator\|GenerationService\|openai\|anthropic\|gemini\|HttpService`. Studio dev tools don't count. Extended (memory across sessions or endless AI chat) = 18+ verified |
| **Media sharing:** can users share gameplay media others see? | **No** | `explore grep` for `CaptureService\|PromptShareCapture`. Plain screenshots don't count. If Yes, the game must respect `PolicyService` `IsContentSharingAllowed` |
| **Continuous media feed and autoplay:** content that loads as you scroll, or audio/video that plays automatically? | **owner decides** for games with background music | see below |

**Continuous media feed and autoplay is ambiguous for background music.**
- For No: the question is about content *feeds*; it sits in the media group next to media sharing. A Roblox staff reply described media as images, 3D models and video, and said the Not Compliant status was not expected to affect audience reach (DevForum t/4892241).
- For Yes: the text says "audio/video that plays automatically", and music that starts on join is exactly that. No doc says background music is excluded.
- Check C5: video, video ads, endless scrolling lists (paged shops and fixed leaderboards are not feeds), music that starts by itself and whether players can turn it down.
- Give the owner both outcomes: **No** clears the Not Compliant tag but may be corrected by Roblox; **Yes** keeps the tag, and the Preview page shows which regions it blocks.

## 4. Preview (before Send)

1. **Roblox maturity rating:**
   - Minimal or Mild: Roblox Kids (5-8) and Roblox Select (9-15);
   - Moderate: Select (9-15) and standard Roblox (16+);
   - Content May Vary: age-checked 16+ only;
   - Restricted: ID-verified 18+ only (servers restart to drop other players).
   - Kids & Select also have their own publishing requirements; a good label alone doesn't open them.
2. **Regions where the game becomes unavailable** because of the answers. Compare with the answer you are unsure of (usually Continuous media feed).
3. **IARC rating per regional authority:** sanity check, then **Send** (or Back to change a question).
4. After sending: if ads eligibility is the reason for the rating, check Monetization > Ads > Eligibility and use Request review if it is offered.

## 5. Gotchas outside single questions

- **A script that is Disabled in Studio may still run in the published build.** An off-platform link popup (discord invite, contact form) disabled in the open place proves nothing about the live version. Check Version History for when it was disabled vs the last publish, or delete the script and publish. Delete rather than disable, so nobody re-enables it by accident. (C13)
- **Two Sky objects in Lighting: Roblox doesn't say which one renders.** Keep one and re-check the darkest look for Fear. (C12)
- **The place may be changing while you check.** Other sessions or the owner may edit Studio during the checks. Write the time of the checks, re-run the cheap ones before the owner submits, and list what changed.
- **Answers follow the live game, not the plan.** A prototype sitting in Workspace ships with the next publish even if its scripts stop outside Studio; list it.
- **Line numbers age fast.** Cite the Studio path and the script, with line numbers from a dated export.

## 6. Output: the draft and the "re-answer when" table

Write the draft in the project (e.g. `games/<game>/CONTENT-RATING.md`, in the owner's language):
- section 0 table: each check, result, what was found;
- "do before Send" list: everything only a human can do (listen to songs, decide the ambiguous question, fix a defect);
- one section per part with the answer, the reason and the evidence path;
- **re-answer when** table: each planned change (a weapon gets hits, archived horror content comes back, private servers turned on, a paid random draw added, video ads, a new mode with new text) → the question it changes. Roblox requires a new submission whenever an update changes an answer.

Have a second reviewer (subagent) re-run every check and argue against each answer before handing it over.
