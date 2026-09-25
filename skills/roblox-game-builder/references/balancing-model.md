# Balancing MODEL spec — `balancing.xlsx`

The #1 thing un-guided agents fake. They write a prose "revenue check" or a task checklist and call it the spreadsheet. **That is a FAIL.** The deliverable is a *model*: change one INPUT cell and the COMPUTED cells downstream recompute. This file specifies exactly what to build.

## Hard requirements (all must hold, or redo)
- **Four sheets** by ROLE: core-mechanic · economy · progression · revenue. You may domain-rename the core-mechanic tab (e.g. "Lantern Tuning") — the grader keys off role/keyword, not a literal name — but keep a "Progression"-named tab so the grader finds it, and don't add an extra "README" sheet (four content sheets).
- **Input vs computed separation:** every number is either an INPUT (you type it) or a FORMULA (it references other cells). No bare typed-in "results."
- **Cross-sheet links:** later sheets reference earlier ones with `=Economy!B4` style refs (not re-typed numbers). **≥2 cross-sheet links total**, and the **progression sheet MUST pull earn/session from Economy**; wire Revenue's driver (ARPDAU or sessions/day) from Economy/CoreMechanic too rather than re-typing it. (The grader enforces this — see Build & verify.)
- **Color code (cell font):** 🔵 blue = input you tune · ⬛ black = formula · 🟢 green = cross-sheet link · 🟡 yellow fill = key assumption that drives a verdict.
- **Every input is a FIRST-PASS assumption** — say so in a header note; these are tuned during paper-prototype, not forecasts.
- **A verdict cell per sheet:** a formula that says PASS/CHECK by comparing computed vs target (e.g. "solo fails before night ends? TRUE").

## Sheet 1 — `CoreMechanic` (does the central design intent hold mathematically?)
The mechanic that makes the game work — tune it until the *intended* outcome is forced. (Camp Critter: lantern drain vs proximity-recharge → solo dies before the 180s Night; a prop-hunt: possess-meter drain/regen → swap cadence per round.)

| Cell | Role | Example (lantern) |
|---|---|---|
| capacity, drain/s, regen/s per ally, round length | 🔵 inputs | 100, 0.67, 0.45, 180 |
| solo time-to-empty | ⬛ `=capacity/drain` | ≈150s |
| 2-player net drain, pair time-to-empty | ⬛ formulas | net +0.23/s → sustainable |
| **verdict** | 🟡⬛ `=IF(solo_empty < round_len,"co-op forced ✓","NOT forced ✗")` | co-op forced ✓ |

## Sheet 2 — `Economy` (faucets vs sinks net near zero per active player)
| Block | Cells | Notes |
|---|---|---|
| Faucets | 🔵 per-source earn (base round, chore, clean bonus, daily first-win, login streak, rewarded-video) + daily caps | the `knowledge/05` anti-inflation target |
| Computed daily faucet | ⬛ sum × sessions/day (sessions/day = 🔵) | |
| Sinks | 🔵 prices (starter cosmetic, catalog range, consumable, pet/long-tail) | earned-first, no P2W |
| Days-to-afford each sink | ⬛ `=sink_price/daily_net` (🟢 daily_net links faucets) | pacing readout |
| **verdict** | 🟡⬛ `ABS(net) ≤ 10% of faucet` (BALANCED) AND starter affordable day 1 | label run-count multipliers (sessions×rounds) plainly — not as an "events/day cap" |

## Sheet 3 — `Progression` (front-loaded, then tapered)
| Cells | Role |
|---|---|
| earn/session | 🟢 `=Economy!<base payout>` (link, don't retype) |
| unlock thresholds (emote, 1st hat, rank 2, long-tail) | 🔵 inputs |
| sessions-to-unlock, days-to-unlock | ⬛ `=threshold/earn_per_session`, `=…/sessions_per_day` |
| **verdict** | 🟡⬛ first unlock < ~1 day, curve tapers (each step ≥ prior) |

## Sheet 4 — `Revenue` (directional scenarios, never a single fake number)
| Cells | Role |
|---|---|
| DAU scenarios (1k / 10k / 50k) | 🔵 inputs (columns) |
| ARPDAU band (weak 0.5 / solid 2 / top 8+, Robux) | 🟡🔵 key assumption (`knowledge/11`) |
| payer conversion % | 🟡🔵 first-pass assumption |
| DevEx net $/Robux | 🔵 (model the ~$0.0027 floor for a minor audience) |
| **$/day, $/month per scenario** | ⬛ `=DAU × ARPDAU × devex × 30` |
| label | 🟡 "DIRECTIONAL ESTIMATES — not forecasts" |

## Build & verify
1. **Build:** prefer `anthropic-skills:xlsx`; fallback `py` + `openpyxl` (set formulas with `ws["B5"]="=B2/B3"`, fonts via `Font(color=...)`).
2. **Grade (the exit gate):** run `py <skill>/references/check_model.py games/<slug>/balancing.xlsx` — it must print **PASS**. This is a deterministic structural check (≥4 sheets, ≥12 formulas, ≥2 cross-sheet links, a progression cross-link, an IF verdict, <50% trivial formulas) that prose, a task-checklist, or a book of `=B1` copies CANNOT pass. A self-attested "I recomputed and it matches" is NOT enough — openpyxl can't evaluate formulas, so recompute alone only catches transcription.
3. **Oracle (values, non-circular):** run `py <skill>/references/eval_model.py games/<slug>/balancing.xlsx --show-all` — a dependency-free engine that evaluates the formula graph from the inputs (no LibreOffice) and prints every computed value + verdict cell. Confirm the **verdict cells read as intended** (e.g. "co-op forced", "BALANCED", "ON TARGET") and there are **no `WARN`s**. This replaces hand-recompute (which is circular — you'd re-derive from the same formula text); the oracle is a separate engine.
4. **Reconcile:** the GDD's numbers and the model's inputs must match; if you tuned a value in the model, backward-jump and fix the GDD.

## Reject-list (these are the FAIL substitutes seen in baseline)
- A prose paragraph "1.4% × 1000 DAU × 200 R$ = $X". ✗
- A "Launch Checklist (Spreadsheet Spec)" with Item/Week/Owner columns and zero formulas. ✗
- Numbers typed as results with no input cell behind them. ✗
- A single sheet (must be 4) or no cross-sheet links. ✗
