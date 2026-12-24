# Offline sims and bot AI (Lune, neuroevolution)

Learned on Human VS Machine (2026-10-23 → 10-31) and Base Battle (2026-10-26). Read this before you run game code outside Studio, train bots, or balance with a simulation. A question or an offline run needs no lane or intake (`SKILL.md` "Route first"). The dated incidents are in `LESSONS.md`.

## Running Studio code in Lune
- **Generate copies; don't `luau.load` with a custom `environment`.** The environment turns off Luau's safe-env fast path and native codegen: 1.1k vs 13k sim steps/s. Rewrite `require(script.Parent.X)` to `require("./X")` and add a header that binds `Random`, `game`, `Instance` and `Color3` to shim modules. Plain Lune then runs 1.3–1.8× faster per core than Studio.
- **Export sources from Studio** with a Lune `net.serve` on 127.0.0.1, POSTed from a `script run` through `HttpService:RequestAsync` (it works from plugin context). Stop the server with `handle:stop()`: `handle.stop()` errors and leaves the process holding the port.
- **Pushing code back:** `script run` refuses to set `.Source` from fetched text (the remote_code tripwire). Push with `script edit` find/replace, then re-export and byte-compare.
- Lune has no `Random` (use a pure-Luau xoshiro128**) and no global `task`: `local task = require("@lune/task")`, or `task.delay` errors with "attempt to index nil".
- On GAXIA, `lune` on PATH is an old Aftman shim: call `~/.rokit/bin/lune.exe`.

## Parity: the same results in Studio and Lune
- Share one pure-Luau RNG module, character for character. xoshiro128** gave bit-identical maps and 400/400 identical matches over 200 seeds, with Lune's JIT on and off: Luau maths and `bit32` agree between Studio Edit and Lune.
- Seed live RNGs with `Rng.new(Random.new():NextInteger(0, 2^31 - 1))`, never `Rng.new()` (seed 0).
- Version-tag anything keyed by map seed (ghost recordings) when the map generator changes.
- `--!native` on a big sim module made Lune ~15% slower.

## Worker pools
- Lune 0.11 serde JSON decode is 1 ulp off for about 18% of doubles. Send weights and fitness as `string.format("%.17g", x)` and read them with `tonumber`.
- Spawn the real `lune.exe` from rokit's tool storage: killing the rokit shim leaves the real process orphaned. Lower its priority to BelowNormal once (PowerShell), and close the pool when the creating thread dies, or an uncaught error hangs the script.
- A parity gate on GA aggregates (best and average fitness, the next population) misses 1-ulp per-match errors. Also compare every match result and every fitness bit for bit (`string.pack("<d", x)`).
- Generated maps' lazy caches grow each map from 0.5 MB to 2–5 MB: keep a small LRU (24 maps), and trim the caches of the maps kept for the whole run.
- Result on Human VS Machine: `CoEvo.generation` was bit-exact on 1 and 10 workers, with generations 3–4× faster.

## Training
- **Anchor a GA or ES on the current champion.** Restart from it, replace it only after a paired bench win, and pick held-out results by the bench, never by the held-out maps themselves. A population that never got its champion back sat 0.4–0.5 below it after ~770 generations; re-seeding from the champions promoted a better runner in 3 of 3 seeds within 30–60 generations.
- **Expert Iteration on a small net is one step, not a ladder.** Gains peaked at 2 iterations (+10 points on 500 held-out seeds), then faded. Label noise was the limit, not capacity (12× the weights still couldn't fit the labels). Stop at the best quick held-out iteration.
- **Don't behaviour-clone an improved brain; transplant it.** An MSE clone lost most of the gain (49% → 38% catch) at a low loss (0.02–0.03). When the new net's inputs are a superset of the old one's, copy the hidden layer onto the matching inputs and add a near-identity layer `d = tanh(eps * h)` with `W_out / eps` (eps 0.03 gave ≤ 1.1e-3 output error). Train it with per-unit step scales (the W2 row × eps², the W3 column / eps²) so the copied path learns at its old speed.
- **Decide on 500 held-out seeds**: 100–200-seed quick checks were 12–15 points off the 500-seed result twice.
- **A steering assist on a trained policy holds until the task is done.** Release it only after N seconds without its own progress (progress resets the timer), and test a stationary target per obstacle kind: a fleeing opponent hides hand-back failures.
- **A training display reads a value that changes every generation** (the live elite), never a Studio-saved attribute that can go stale.

## Frame time of bot AI in the game
- Lazily filled per-map caches (BFS distance fields, link graphs) make the first decisions after each new map pay every fill: 26–50 ms worst frames with a ~0.1 ms mean decision. Profile the components first (wrap the cache functions, count cold fills per decision) before blaming the net.
- Prewarm the caches with a budgeted stepper during the round's freeze, never inside the map generator when a parity hash reads the map right after generation. Finish the rest before the metrics reset.
- Gate on "0 cache fills after the freeze + p99 frame". Report the worst frame without gating on it: on a shared PC, OS preemption alone gave 16–36 ms single decisions with warm caches.

## Sim physics and routing
- Integrate a jump exactly: `y += (v0 + v1) / 2 * dt`. Semi-implicit Euler at 20 Hz peaked at 5.9 instead of JumpHeight 7.2. Check it with a no-ledge-grab test.
- A WedgePart rises away from its LookVector: a ramp that climbs toward `dir` is `CFrame.lookAt(pos, pos - dir)`.
- A hand-written chaser on a big map needs floor routing (a BFS distance field on a coarse grid, cached per destination), and it must land on the next platform before re-routing: a body in the air above the next node counts as already on it.

## Balancing with an Edit-mode sim (Base Battle, 2026-10-26)
- Clone the battle ModuleScript into ServerStorage, stub its data and UI services, and append a `simRun(placements, fleet, plan)` that builds the battle like the real start and calls the real deploy and step functions at the game's fixed step (clear the per-player rate limits before each action): ~10–20 ms per 4-minute battle.
- Have a fresh agent diff the copy against the real module first: only the stubs and the harness may differ.
- Cover the edges and corners of the placement area, the full range of delays, a seeded random set and the live placement order (it breaks nearest-target ties). A coverage-critic agent found the far corner where a "safe" layout failed.
- Long runs outlive `script run`'s 30 s answer: `task.spawn` them, log progress to an attribute, and read it later.
