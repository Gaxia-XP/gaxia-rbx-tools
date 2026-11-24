# Capability: Social Scouting → trend-to-game table

Load when the user wants TikTok / Shorts / Reels / meme / pop-culture trends turned into a Roblox game, a theme update, or content for marketing, and in a Trend Scan's off-platform culture angle.

> Adapted from [game-trend-skills](https://github.com/malicaki/game-trend-skills) by malicaki (MIT); see THIRD_PARTY_NOTICES.md.

Roblox trends usually start off-platform, days to weeks before the in-game spike (`knowledge/03-virality-and-blow-up-mechanics.md`, `07-first-impressions-and-marketing.md`). Most of what spreads can't become a game, though. This procedure finds the part that can.

## Procedure

1. **Collect** the current week and month, with the date in every query (sources in `references/data-sources.md` → social sources):
   - trending hashtags and sounds by country (TikTok Creative Center);
   - weekly trend roundups, filter and template trends;
   - meme origins and timelines (Know Your Meme);
   - gaming-adjacent tags (#roblox and the genre tags of current Roblox hits);
   - the user's home country, not only global lists.
2. **Find the verb.** Reduce each trend to an action and its payoff: steal, hide, sort, stack, merge, pop, grow, reveal, dress, judge, escape, collect. A trend with no verb can only be a theme or a video format, never a mechanic.
3. **Run the five gates.**

   | # | Gate | Passes when |
   |---|---|---|
   | 1 | 3-second muted read | A muted clip shows the action and the payoff within 3 seconds |
   | 2 | Fits a Roblox loop | The verb maps onto a loop Roblox players already know: obby, tycoon, simulator (collect → upgrade), tower defense, steal-and-defend, hide-and-seek, round-based party, dress-and-judge, escape |
   | 3 | IP-safe | No third-party characters, songs, brands, or creator likenesses (`knowledge/14-safety-moderation-compliance.md`). Original characters only |
   | 4 | Lasts longer than the build | The expected trend life is longer than the time to ship; otherwise it becomes a theme update on an existing game |
   | 5 | Makes something to share | Play produces a clip-worthy moment: a reaction, a reveal, a before/after, a result screen |

4. **Classify** each trend that survives:
   - **Mechanic**: a new game or mode. Needs at least 4 gates.
   - **Theme update**: a skin, map or seasonal pack on a loop you already run. Fast and low-risk.
   - **Video format**: a hook structure for organic posts and ads (for example, show the finished result first, then how it was made).
5. **Estimate the window** from the trend's start date and direction (rising / steady / fading). A seasonal trend has a fixed end date: plan backwards from it.
6. **Write the table** (below) into the current opportunity report, or save it as `reports/YYYY-MM-DD-social-trends.md` in the user's project.

## Output

| Trend | Source (date) | Verb → payoff | Gates (n/5) | Use as | Window | Roblox hook in one line |
|---|---|---|---|---|---|---|

End with **the single best bet** and why, then offer the Concept Generator (`references/concept-gen.md`) on it.

## Make your own meme characters

Meme waves (absurd AI characters, catchphrases) become Roblox games fast, but their windows are short and the characters often belong to someone else. Make original characters in the trend's style instead: the studio owns them, and each new character is new content and a new clip.

## Mistakes to avoid

- "Trend X is huge, so make a game about X." Huge isn't playable. Find the verb and run the gates.
- Using a viral song, character or creator's face in the game. That invites takedowns. Use the trend's structure, not its assets.
- Starting a two-month build for a three-week trend. Make it a theme update or a video format instead.
- Scanning only global lists. Home-country trends are cheap test beds for organic growth.
- Reporting a trend's size from a single viral post. Name the source and date, and label view counts as the platform's display, not reach (`references/data-sources.md`).
