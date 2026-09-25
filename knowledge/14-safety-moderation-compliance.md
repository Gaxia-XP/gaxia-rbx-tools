# Safety, Moderation & Compliance

**Why this matters:** Roughly half of Roblox's users are under 17 (the 18+ cohort is the platform's fastest-growing segment), so child-safety and content rules are not a side quest — they are a discovery and survival lever. A correctly-rated, moderation-safe game reaches more players, earns parental and platform trust, and avoids the catastrophic takedown or demotion that can erase a hit overnight. Treat this as risk management and competitive advantage, not legalese: the platform demotes or age-gates content it can't trust, and demoted content reaches far fewer players.

> **Not legal advice.** This module summarizes Roblox policy and the regulatory climate as of mid-2026 for design decisions. Regulation here is genuinely in flux — verify current Roblox policy and consult a lawyer before making anything close to a legal call.

## Content maturity: get your rating right, on purpose

Every experience must declare its content via Roblox's **content maturity questionnaire**, which produces one of four labels. This system (launched Nov 18, 2024, replacing the old "Experience Guidelines") is what gates *who can even see your game*.

| Label | May contain (roughly) | Eligible audiences |
|---|---|---|
| **Minimal** | Occasional mild violence, light unrealistic blood, occasional mild fear | Roblox Kids (5–8), Select (9–15), 16+ |
| **Mild** | Repeated mild violence, mild crude humor, repeated mild fear | Roblox Kids (5–8), Select (9–15), 16+ |
| **Moderate** | Moderate violence, light realistic blood, unplayable gambling content, moderate fear | Select (9–15), standard 16+ |
| **Restricted** | Strong violence, realistic blood, romantic themes, alcohol, strong language | **Age-verified 18+ only** |

The strategic point: **maturity is inversely correlated with reach.** A Minimal/Mild label keeps you eligible for the youngest, largest audience pool and every parental-controls tier; a Restricted label slices your addressable market down to age-verified adults. Most small studios should *design to a Minimal/Mild label deliberately* rather than rate up.

**Mislabeling cuts both ways and both hurt you:**
- **Under-rating** (calling a Restricted-content game "Mild") is a policy violation. Roblox can remove descriptors, strip your label, demote, pull the experience, or moderate the account on repeat offenses.
- **Over-rating** (slapping "Moderate" on a clean game out of caution) needlessly age-gates you out of the under-13 audience and parental-controls allowlists — a self-inflicted discovery tax.
- **Not completing the questionnaire at all is the worst outcome:** Roblox states that if an experience lacks accurate or complete maturity information, it "restricts the playability of the experience on the platform for all players." An unrated game is a near-invisible game.

> **In flux:** Through late 2025 Roblox rolled out **facial age estimation** and **age checks for chat**, sorting users into age brackets (Under 9, 9–12, 13–15, 16–17, 18–20, 21+) and limiting cross-age-group chat unless players are "Trusted Connections." Expect age-assurance and the questionnaire's descriptor categories to keep changing — re-check before launch.

## How moderation and IP takedowns actually work

Roblox moderates with automated filters plus human review, and enforces both **Community Standards** and a separate **Restricted Content Policy**. What triggers removal or a discovery demotion:

- Content that violates Community Standards (sexual content, real-world violence, hate, illegal activity, etc.).
- Inaccurate maturity labels or undisclosed restricted content.
- **IP infringement** — re-uploading or closely cloning someone else's characters, items, music, or brands.
- Deceptive store pages (clickbait that doesn't match gameplay) — which also tanks qualified-play-through rate and ranking.

**The honest reality: UGC moderation has real gaps.** When Roblox opened public/open UGC creation in **April 2024** (gated only by ID verification + Premium), it shipped the feature *before its moderation tooling was ready* — producing a flood of **IP re-uploads** (infringing copies front-paged and siphoned revenue from the originals) and **inappropriate items slipping through** the filters. Two lessons for a small studio:

1. **Don't build on others' IP.** A game or catalog leaning on someone else's characters, music, or brand can be pulled at any time — usually *after* you've invested, often right as you gain traction. IP-lawsuit risk is now real and active (multiple Spyder Games suits since late 2025 over clones). Keep your content defensibly original.
2. **Don't rely on the filter to catch what you ship.** Slipping inappropriate content past moderation isn't a loophole; it's a delayed takedown plus account-level risk. Build clean by default.

## Designing moderation-safe content for a young base

Because so much of your audience is children, *anything a user can inject* — chat, names, drawings, uploaded images, voice — is a moderation surface you are responsible for.

- **Filter every player-authored string shown to others** via Roblox's chat/text filtering — chat, pet names, sign text, leaderboard names, custom team names. Never display unfiltered user input; it's a fast route to moderation.
- **Constrain user-generated input.** Free-text fields, "draw anything" canvases, and image uploads are abuse magnets. Prefer curated pickers, preset phrase lists, and templates over open text/image input wherever the design allows.
- **Don't drift up the label ladder by accident.** Realistic blood, gambling-style mechanics, romance, scares, and edgy humor each push your maturity rating up and out of the youngest audience.
- **Match your store page to reality** — icons/descriptions that overstate or mislabel content invite both moderation and retention collapse.
- **Add reporting/blocking and moderate your own community.** A game known for a toxic chat loses parental trust regardless of its rating.

## The regulatory landscape (2025–2026)

This is the fastest-moving part of the module; treat specifics as a snapshot, not settled law.

- **FTC scrutiny of child-directed monetization is intensifying through 2025–2026.** The U.S. FTC's child-safety focus pushes *clear-and-conspicuous disclosure to parents* about chance-based purchases: that an item is a loot box / random, the actual odds, and the realistic total USD cost to obtain a featured item. Games "directed to children" carry heightened obligations (COPPA-adjacent).
- **Gacha odds disclosure is Roblox policy today.** If players pay (directly *or* via an intermediate currency) for a random/loot item, you **must disclose the actual numerical odds** (e.g., "30% chance") before purchase. Items earned through non-paid play are exempt. Hiding odds in obscure menus risks moderation. (Covered in depth in `05-monetization-and-economy.md`.)
- **Gambling-adjacent RNG/loot is under active scrutiny.** Note that *playable* gambling content is prohibited and *unplayable* gambling depictions push you to Moderate/Restricted. Loot-box/gacha legality is genuinely unsettled — the U.S. doesn't yet mandate odds disclosure by statute (Roblox does by policy), some jurisdictions regulate it as gambling, and commentators expect tightening. Design conservatively: add pity timers, and never aim paid randomness at the youngest cohort.
- **Exploitative monetization aimed at minors is now a real cost.** The "make kids cry / trap them" pattern — purchasable trap/steal abilities, dark patterns, FOMO engineered against vulnerable children — can drive virality (the "kids crying" clips around theft-PvP hits) but carries genuine regulatory *and* brand risk. A single viral "this game exploits children" narrative can do more damage than the revenue was ever worth.

> **Honest uncertainty:** No single law dictates most of this for Roblox specifically — it's a mix of evolving FTC posture, Roblox policy, and patchwork international rules (UK Age-Appropriate Design Code, EU DSA, loot-box rulings). The safe read: assume scrutiny only increases, and build as if a parent *and* a regulator will inspect your monetization.

## Why compliance is a competitive advantage

- **Trust feeds discovery.** Roblox's ranking favors experiences it can confidently recommend to a given age cohort, so correctly-rated, clean games stay eligible for the widest, youngest audience and the parental-controls allowlists where the volume is.
- **Demotion is silent and asymmetric.** A mislabel or takedown doesn't just remove the offending item — it can demote or restrict the *whole* experience, and IP takedowns or account moderation can erase months of work and a live playerbase with no recovery path. You risk your entire game to save a little moderation effort. Originality and clean content are cheap insurance against a single existential event.

## Actionable checklist

- [ ] Complete the **content maturity questionnaire** accurately *before* launch — never ship unrated (unrated = playability restricted for all players).
- [ ] **Design to a Minimal/Mild label on purpose** to keep the youngest, largest audience and every parental-controls tier eligible; rate up only if the content genuinely requires it.
- [ ] Don't over-rate out of vague caution — needless age-gating is a self-inflicted discovery tax.
- [ ] Filter **every** player-authored string shown to others (chat, names, signs, pet/team names) via Roblox's chat/text filtering; never display unfiltered user input.
- [ ] Prefer curated pickers / preset phrases over open free-text and image-upload inputs.
- [ ] Keep all game and catalog content **original and IP-safe** — never build on others' characters, music, or brands (takedown + lawsuit risk).
- [ ] Disclose **real numerical odds** on any paid random item (direct or via intermediate currency); add pity timers; keep paid randomness away from the youngest cohort.
- [ ] Avoid dark patterns and child-exploitative monetization — weigh the reputational/regulatory cost, not just the conversion lift.
- [ ] Make your store page (icon, thumbnail, description) **honestly match** in-game content and your maturity rating.
- [ ] Add in-game reporting/blocking and actively moderate your community; respond to your own Discord/group.
- [ ] Re-verify Roblox's current maturity descriptors, age-check rules, and odds-disclosure policy each launch — this area changes frequently.

## Sources

- Roblox Creator Docs — Content maturity & compliance (questionnaire, labels, playability restriction): https://create.roblox.com/docs/production/promotion/content-maturity
- Roblox Creator Docs (GitHub source) — content-maturity.md: https://github.com/Roblox/creator-docs/blob/main/content/en-us/production/promotion/content-maturity.md
- Roblox Support — Content Maturity Labels (Minimal/Mild/Moderate/Restricted definitions + age access): https://en.help.roblox.com/hc/en-us/articles/8862768451604-Content-Maturity-Labels
- Roblox Support — Restricted Content Policy: https://en.help.roblox.com/hc/en-us/articles/15869919570708-Restricted-Content-Policy
- Roblox Support — Understanding Age Checks on Roblox: https://en.help.roblox.com/hc/en-us/articles/39143693116052-Understanding-Age-Checks-on-Roblox
- Roblox Newsroom — Roblox Requires Age Checks for Communication (Nov 2025): https://about.roblox.com/newsroom/2025/11/roblox-requires-age-checks-limits-minor-and-adult-chat
- Roblox Creator Docs — Randomized Virtual Items Policy (odds disclosure): https://create.roblox.com/docs/production/monetization/randomized-virtual-items-policy
- Roblox DevForum — Guidelines around users paying for random virtual items: https://devforum.roblox.com/t/guidelines-around-users-paying-for-random-virtual-items/307189
- Reed Smith — FTC starts 2025 with a focus on safeguarding kids: https://www.reedsmith.com/articles/ftc-starts-2025-with-a-focus-on-safeguarding-kids/
- Gamma Law — How US consumer-protection law applies to loot boxes and gacha: https://gammalaw.com/how-does-us-consumer-protection-law-apply-to-video-game-loot-boxes-and-gacha-mechanics/
- Bloomberg — Roblox's hit game Steal a Brainrot battles its many imitators (IP/clone risk): https://www.bloomberg.com/news/articles/2026-03-24/roblox-s-hit-game-steal-a-brainrot-battles-its-many-imitators
- Naavik — The State of UGC Games (2026): https://naavik.co/deep-dives/the-state-of-ugc-games-2026/
