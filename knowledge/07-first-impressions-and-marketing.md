# First Impressions & Marketing

**Why this matters:** On Roblox, over 90% of traffic starts on the Home page, which serves ~10.5 billion impressions/day, and your icon, thumbnails, and title decide whether any of that becomes a play. The funnel is brutal and mechanical — impressions → clicks → qualified plays → retention — and the icon/thumbnail is the single highest-leverage asset because it appears at *every* surface (Home, Search, Charts), often rendered as small as 150×150px. Get the first impression right and you earn cheap impressions that compound; get it wrong and even a great game stays invisible.

## The discovery funnel you're optimizing

Roblox's "Recommended For You" (RFY) algorithm doesn't reward raw clicks anymore — it rewards **Qualified Play-Through Rate (qPTR)**: the share of impressions that convert to an *intentional, non-bounce* play. Clickbait that wins the click but triggers a quick exit now actively *lowers* your ranking. So your store-page assets have two jobs that must agree: maximize the click **and** accurately promise the first 60 seconds of gameplay.

| Funnel stage | What gates it | Your lever |
|---|---|---|
| Impressions | Algorithm + paid ads | Genre/tag fit, freshness, ad spend |
| Click-through (CTR) | Icon, thumbnail, title | Bold single-subject icon, distinct thumbnails |
| Qualified play (qPTR) | Icon-to-gameplay match + first 60s | Honest metadata, fast onboarding |
| Retention / co-play | Core loop, social hooks | (covered in retention module) |

## The icon: your single most important asset

The official template is 512×512px, but Roblox renders icons as small as 150×150px, so **design for the small size first.** If you can't tell what the game is when scaled down, it fails.

**Do:**
- One clear focal point — a character face/mascot **or** one iconic item, never a cluttered scene.
- Bright, saturated background (neon blue/red/yellow) that pops against Roblox's dark UI — most players browse in dark theme, so dark icons disappear.
- High contrast; 1–3 large bold words max, or no text at all (small text vanishes at thumbnail scale).

**Don't:**
- Use the default Roblox icon, low-res/blurry art, or multiple competing elements.
- Promise something the first 60 seconds doesn't deliver (a dinosaur icon over a generic obby is Roblox's own cited example of demotion-worthy mismatch).

**Icons cannot be A/B tested natively** (a standing, unshipped 2024 feature request). Test them manually and sequentially: change **one** variable (subject, background color, composition, or text), run each version ~3–7 days, compare the visit-to-impression ratio in the Creator Dashboard, keep the winner, repeat. *Caveat: there is no official "good organic CTR" benchmark — the widely-cited 0.2–1.3% figures are from paid ad formats, not organic discovery.*

## Thumbnails: use the built-in personalization (it's free CTR)

Since November 13, 2024, Roblox ships **Thumbnail Personalization**: mark 2+ thumbnails "active" (max 5) and a multi-armed-bandit model routes more impressions hourly to whichever variant maximizes qPTR *per audience segment*. Roblox reported an average **+8.5% qPTR** at launch (up to +50%); by early 2025, ~8,000 experiences using it averaged a **+12%** lift.

**Rules from Roblox staff:**
- Upload 3–5 **genuinely different** thumbnails showing distinct gameplay pillars (combat, building, pets, racing) — not five reskins of the same shot. Near-identical variants make the model unable to find a winner.
- **Don't restart a test for at least 7 days** (or until your next content update) — frequent restarts prevent the model from converging.
- Show real gameplay, use 1920×1080 / 16:9 (<3MB), and refresh thumbnails when you ship updates (fresh visuals signal an active game).

## Title, description, and genre tags

**Title** — lead with the keyword users actually search; keep it concise, human-readable, and *consistent over time* to build a findable brand. Roblox demotes keyword spam (`Obby OBBY OBBY OBBY`) and giveaway-led titles (`Robux! Play now!`) get *less* exposure. Add your own spin rather than duplicating a top game's exact name.

**Description** — front-load a crisp, keyword-bearing pitch in the first sentence (good practice for the player and your metadata; Roblox does **not** officially document the first line rendering in the search snippet, so treat that as unconfirmed folklore). Add update notes after. Don't stuff irrelevant game names (`adopt me bloxburg arsenal...`) — that risks search demotion.

**Genre/subgenre** — since November 26, 2024 you set one genre (~17 options: Action, Adventure, RPG, Simulation, Roleplay & Avatar Sim, Obby, Shooter, Survival, etc.) plus an optional subgenre (Tycoon, Battlegrounds, Tower Defense, Life…). These govern which Chart sorts and search queries you appear in. **You can only change genre once every 3 months**, so pick the one matching your *primary* core loop deliberately. Align to broad searchable themes — Roblox logs 50M+ searches/day skewed toward genres/themes over specific titles.

## External marketing: ignition for the algorithm

The algorithm amplifies; it does not ignite. A cold game with no playerbase essentially **cannot be recommended** — you must manufacture initial traction off-platform. Trends originate *off* Roblox first (TikTok, memes, movies, Steam breakouts), days-to-weeks ahead of the in-game spike.

- **TikTok / YouTube Shorts** are the primary ignition. In Jul–Aug 2025, ~1 of every 5 game-related TikToks mentioned Roblox. Design a **"TikTokable money shot"** *into* the core loop — a 15-second clip-able moment that works without explanation (Steal a Brainrot's theft-reaction "kids crying" clips, Dress to Impress's absurd "Pose 28" reveals). The shareable moment is a product feature, not an afterthought.
- **Creator seeding** works by buying an algorithm-trippable CCU *spike*, not just impressions: coordinate 3+ micro/mid-tier creators (5K–50K followers, reportedly ~$3.20 cost-per-acquired-player — the best ROI tier) to post in a tight window so the algorithm reads organic momentum. Lead time ~5–7 days. *Treat vendor ROI numbers as case studies, not audited benchmarks — the 2025 mega-hits spread mostly organically, so seeding buys a shot, not a guarantee.*
- **Paid ads (Ads Manager)** seed impressions via a second-price auction (CPP ~$0.007–$0.011 in 2025). **Spend consistently or not at all** — spiky, low-retention ad traffic can make the algorithm read you as low-quality and *stop* recommending you.
- **Owned distribution** — stand up a Discord + Roblox group *before* launch with unique invite codes/UTM tracking so you can measure which creators bring sticky players.

## Do / Don't quick reference

| Do | Don't |
|---|---|
| Design the icon to read at 150px | Ship a cluttered, dark, text-heavy icon |
| Run 3–5 distinct active thumbnails | Restart thumbnail tests inside 7 days |
| Lead the title with the searched keyword | Spam/repeat keywords or lead with "Free Robux" |
| Make the first description sentence a pitch | Keyword-stuff with unrelated game names |
| Match icon/title/thumbnail to first 60s | Use clickbait that mismatches gameplay (tanks qPTR) |
| Spend on ads steadily or not at all | Run erratic spiky ad bursts |
| Keep all content original and IP-safe | Re-upload/clone others' IP (takedown + brand risk) |

## Actionable checklist

- [ ] Preview your icon at 150×150px — if the game isn't instantly legible, simplify to one subject + one bright background.
- [ ] Upload 3–5 genuinely different active thumbnails (distinct gameplay pillars) to trigger Thumbnail Personalization; let it run 7+ days.
- [ ] A/B test your icon manually: change one variable, run 3–7 days, keep the higher visit/impression winner.
- [ ] Write a keyword-first, consistent, spam-free title.
- [ ] Make the first description sentence a crisp keyword-bearing pitch.
- [ ] Set the single best-fit genre + subgenre (remember: locked for 3 months).
- [ ] Audit for mismatch — confirm icon/title/thumbnail match the actual first 60 seconds of play.
- [ ] Build one TikTokable shareable moment into the core loop before launch.
- [ ] Stand up a Discord + group with trackable invite links pre-launch.
- [ ] Plan creator seeding (3+ micro/mid-tier creators, ~5–7 day lead) + a steady ad budget — never an erratic one.
- [ ] Watch the Home Recommendations / qPTR analytics tab to find which funnel stage is your bottleneck, then fix only that one.

## Sources

- https://devforum.roblox.com/t/live-now-personalize-your-thumbnails-to-attract-more-users/3257233
- https://devforum.roblox.com/t/5-tips-from-roblox-staff-to-get-the-most-out-of-thumbnail-personalization/3471689
- https://devforum.roblox.com/t/psa-best-practices-for-game-metadata/764558
- https://github.com/Roblox/creator-docs/blob/main/content/en-us/discovery.md
- https://create.roblox.com/docs/production/publishing/experience-icons
- https://github.com/Roblox/creator-docs/blob/main/content/en-us/production/publishing/experience-genres.md
- https://devforum.roblox.com/t/boost-your-discovery-with-the-improved-recommended-for-you-algorithm-and-analytics-for-creators/3587441
- https://devforum.roblox.com/t/analytics-recommendations-qualified-play-through-rate-and-similar-experiences-benchmarks/3075185
- https://devforum.roblox.com/t/icon-ab-testing/3274267
- https://about.roblox.com/newsroom/2025/12/roblox-replay-decoded-search-style
- https://bloxg.com/guides/roblox-tiktok-marketing
- https://bloxg.com/roblox-influencer-marketing
- https://naavik.co/deep-dives/the-state-of-ugc-games-2026/
