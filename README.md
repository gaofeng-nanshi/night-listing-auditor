# Night Listing Auditor 🌙

**Two AI agents take the night shift for an online shop.** While the owner
sleeps, a *Scanner* agent audits every product listing — titles with dropped
or repeated words, absurd material compositions ("grape leather 100%"),
prices below cost or at a typo-like 4x markup, missing size tables — and a
*Reporter* agent verifies the findings and leaves a **morning report**.
Kill the process at 3 AM and restart it: it resumes from its checkpoint
instead of starting over, and no finished work is repeated.

Built for the **Night Shift** hackathon (WeMakeDevs × Sonar × Future AGI):
build with Tirion, run on Omega, work unattended for at least 6 hours,
pass the pull-the-plug test.

## Why this chore is real

This is not a toy dataset problem. Small marketplace sellers list hundreds
of supplier-fed products whose titles, materials and prices arrive dirty:
truncated titles, machine-translated fibres that do not exist, SKU prices
that lose money on every sale. Checking them by hand is exactly the boring,
recurring job nobody does — until a platform review delists the product or
a customer complains. The night crew does it every night and only reports;
anything involving money or delisting stays a human decision.

## Run it

Requires Node.js >= 22.18. No API key needed.

```sh
npm install
npm run demo     # one audit cycle over data/listings.json (~5 seconds)
npm test         # 12 unit tests (rules, checkpointing, report)
npm run night    # the real shift: 6 hours, re-scan every 15 minutes
```

Outputs:

- `runs/morning-report.md` — the handover note (findings by severity)
- `runs/night-shift.log` — timestamped log incl. heartbeat lines
- `runs/state/state.json` — crash-safe checkpoint
- `.omega/night-listing-auditor/` — Omega durable runtime state
  (memory event log, society ledger, promotion ledger)

Useful flags: `--cycles N`, `--hours H`, `--interval-sec S`,
`--per-item-ms MS` (slow the audit down, e.g. for the demo video),
`--data path/to/listings.json`, `--fresh` (discard checkpoint).

## Pull-the-plug test

```sh
node src/run.mjs --cycles 1 --per-item-ms 400 --fresh   # terminal 1
kill -9 <pid>                                            # mid-batch, no mercy
node src/run.mjs --cycles 1 --per-item-ms 200            # restart, same args
```

The second run logs `night shift RESUMED from checkpoint (nextIndex=4 ...)`
and continues at listing 5. Progress is checkpointed **after every single
listing** with an atomic write (temp file + fsync + rename), so a kill at
any instant leaves either the old or the new state — never a torn file.
Findings are deduped by `listingId:type`, and unchanged listings are
skipped by content hash on later cycles. A recorded run is in
[`runs/pull-the-plug-demo.log`](runs/pull-the-plug-demo.log): killed after
4/24 listings, resumed, finished at exactly `totalAudited=24` — nothing
redone, nothing lost.

## Architecture

```
data/listings.json ──► Scanner agent ──► checkpoint (runs/state/state.json)
                          │  audit rules        ▲ resume reads this first
                          ▼                     │
                       findings ──► Reporter agent ──► runs/morning-report.md
```

| Piece | What it does |
|---|---|
| `src/agents.mjs` | The two-agent crew on Omega: harness, society roster, agent processes |
| `src/rules.mjs` | Deterministic audit rules (title / material / price / sizes) |
| `src/state.mjs` | Atomic checkpointing, content hashing, finding dedupe |
| `src/report.mjs` | Morning report generation |
| `src/llm.mjs` | *Optional* LLM one-paragraph summary (off without a key) |
| `src/run.mjs` | Overnight loop: cycles, heartbeat, resume |

### How Omega is used (honestly)

Real `@future-agi/omega-sdk` v1.8.0 APIs, verified against the installed
package types:

- `defineHarness({ name, rootDir, sandbox: "local" }).start()` — durable
  runtime; `rootDir` persists the memory event log and promotion ledger
  across restarts (including after `kill -9`).
- `harness.defineSociety({ name: "night-crew", members: [scanner, reporter] })`
  — the roster; each audit batch is `assign()`ed to the scanner,
  transitioned `assigned -> in_progress` on the scheduler
  (`harness.os.society("night-crew").startAssignment(...)`), and
  `complete()`d with the checkpoint file as evidence.
- `harness.defineAgentProcess({ name, duty, main })` — Scanner and
  Reporter run as governed agent processes. Inside `main(ctx)` they use
  `ctx.log`, `ctx.memory.append` (scoped memory, persisted under
  `rootDir`), `ctx.artifacts.put` (the morning report as an artifact) and
  `ctx.verify` (ground-truth receipt that the checkpoint exists on disk;
  the demo run shows `verify=passed`).

What Omega does **not** do for us, implemented in this repo: the audit
rules, the checkpoint/resume logic, the scheduling loop and the report.
The plain LLM `agent()`/`runAgent()` API is deliberately not used — the
crew must run unattended with no API key, so it is rule-driven, with an
optional LLM summary only when the operator provides a key (`.env.example`).

### Tirion / SonarQube

> **TODO (before submission):** record the Tirion build session here and
> link the SonarQube Cloud project. `sonar-project.properties` is already
> in the repo; the quality gate must pass on `main`. This section will be
> filled in with the real session notes — not before it actually happens.

## Sample findings (from `data/listings.json`)

24 listings audited, 11 clean, 13 findings (6 critical): "grape leather
100%", "mink fur 100%", "EPR 100%" and "donkey leather 100%" materials, a
price below cost, a brand term in a title, a 2-word title, a 4.0x markup,
material percentages summing to 90%, and more. See
[`runs/morning-report.md`](runs/morning-report.md).

## License

MIT
