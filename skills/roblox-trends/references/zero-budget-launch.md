# Capability: Zero-Budget Launch → launch plan

Load when the user asks how to publish, launch, grow or start earning from a Roblox game with little or no money: first public release, organic growth, the first passes and products, or when to start paying for ads or creator seeding.

> Adapted from [game-trend-skills](https://github.com/malicaki/game-trend-skills) by malicaki (MIT); see THIRD_PARTY_NOTICES.md.

Ground the plan in `knowledge/07-first-impressions-and-marketing.md` (game page, external marketing), `knowledge/05-monetization-and-economy.md`, `knowledge/06-small-studio-playbook.md` (soft launch, kill / pivot / scale) and `knowledge/14-safety-moderation-compliance.md`. Read the studio profile first (`references/concept-gen.md` → Studio profile).

**You plan; the user acts.** Publishing, making the game public, creating or pricing passes and products, buying ads, and paying creators are the user's actions. Say what each step costs and what it locks in, and let them decide.

## Step 1: verify the current terms (every run)

Rules, rates and eligibility change. Look each one up on Roblox's Creator Hub or official announcements that day, and cite it with the month. Never quote them from memory or from the knowledge base without re-checking the date.

| Area | Verify |
|---|---|
| Earning | DevEx eligibility and the current rate; Premium Payouts; any in-experience ad formats open to the user's account |
| Spending | Ads Manager and sponsored placements: minimums, how billing works, ad credits |
| Publishing | The content maturity questionnaire and labels; age or account checks needed for the features they plan (voice, ads, payouts) |
| Ownership | User-owned vs group-owned place, how group payouts split revenue, who can publish |
| Partners | Any publisher, fund or "accelerator" offer: revenue share, IP and place ownership, exclusivity, term length |

Flag any lock-in (a long revenue share, giving up the place or the IP) **before** the user signs anything.

## Step 2: pick a launch order

The default, adjusted to the profile:

1. **Start the slow clocks on day 1.** Create the group (if the team needs shared ownership), the Discord server and the social accounts now; reach the analytics unlock gate (`knowledge/15`) as early as possible, so numbers exist when decisions are due.
2. **Private test**: friends and the group play the build. Fix what makes them quit in the first minute.
3. **Public soft launch** with a small, steady trickle of players, and read organic D1, session length and the FTUE funnel (`references/game-metrics.md`).
4. **Weekly updates** while the numbers improve; each update is also a reason to post.
5. **Spend** (Step 5) only once retention holds.

## Step 3: the organic growth engine (no ad spend)

- **Short videos every day.** The same clip to TikTok, YouTube Shorts and Reels. Movement in the first second, a text hook, the payoff before the process. Devlog clips count.
- **A moment worth sharing, built into play**: the reaction, reveal or result the loop produces (`knowledge/03`, the "money shot"). Every player who clips it is a channel.
- **The game page**: an icon that reads at small size, a first thumbnail that shows the payoff, a clear title and description (`knowledge/07`).
- **Co-play**: friends joining friends is a discovery signal (`knowledge/04`, `knowledge/11`). Make inviting and playing together easy and rewarding.
- **Seasonal updates on fixed dates** (holidays, school breaks, local festivals) give a reason to post and a reason to return.
- **Keep a clip bank.** Today's organic clips are tomorrow's ad creatives.

## Step 4: minimum monetization

- One or two developer products at natural "want" moments (skip a stage, revive, a short boost) and one pass with lasting value. Prices: compare comparable games' ladders (`references/roblox-api-recipes.md` Recipe 8), and label your own as first-pass.
- No purchase prompts in the first minutes. Let players choose to buy.
- Receipts handled correctly before anything sells (scripting skill §5).
- Keep it young-audience-safe: no pressure tactics, no paid random items without the required disclosures (`knowledge/05`, `knowledge/14`).

## Step 5: when to spend

Use the profile's budget rule and the decisions from `references/game-metrics.md`:

- **Before retention holds**, spend only on what saves build time (sounds, models, fonts). Not on ads: a tiny, spiky ad budget can't produce a reliable read, and low-retention ad traffic can hurt how the game is recommended (`knowledge/07`).
- **After a SMALL PAID TEST or SCALE decision**, spend a capped amount, steadily, with a stop-loss written down before it starts.
- Creator seeding buys a spike, not a guarantee. Treat vendor cost-per-player claims as case studies (`knowledge/07`).

## Output

A launch plan, saved as `reports/YYYY-MM-DD-launch-<slug>.md` in the user's project:
1. Verified terms table, each row with source and month.
2. The launch order with dates.
3. The organic plan: posting rhythm and 3 hook ideas.
4. Monetization: which products and pass, where they appear.
5. Spend rules: what triggers spending, the cap, the stop-loss.

## Mistakes to avoid

- Quoting DevEx rates, ad prices or payout rules from memory. Verify and cite.
- Signing a publisher or fund deal by default. Compare it with going alone, and read the IP and ownership terms first.
- Waiting until the game is "done" to set up the group, Discord and socials.
- Spending a small budget on ads "to see what happens". It can't tell you anything reliable yet.
- Purchase prompts from the first minute. They hurt retention and the vote ratio.
