# Night Listing Auditor 🌙

**Two AI agents take the night shift for an online shop.** While the owner
sleeps, a *Scanner* agent audits every product listing — titles with dropped
or repeated words, absurd material compositions ("grape leather 100%"),
prices below cost or at a typo-like 4x markup, missing size tables — and a
*Reporter* agent verifies the findings and leaves a **morning report**.
Kill the process at 3 AM and restart it: it resumes from its checkpoint
instead of starting over, and no finished work is repeated.

Built for the **Night Shift** hackathon (WeMakeDevs × Sonar × Future AGI):
run on Omega, work unattended for at least 6 hours, and pass the
pull-the-plug test. Tirion was installed and tried with local models, but
no real Tirion build session was completed; see the honest notes below.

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

## Recorded six-hour run

The recorded unattended shift is in
[`runs/night-shift.log`](runs/night-shift.log), with the resulting
[`runs/morning-report.md`](runs/morning-report.md):

- Started 2026-12-21 05:26:19 Asia/Shanghai
  (`2026-12-20T21:26:19.925Z` in the log).
- Finished 2026-12-21 11:26:20 Asia/Shanghai
  (`2026-12-21T03:26:20.298Z`), exactly six hours later.
- Completed 26 audit cycles over the 24-listing catalog and reported
  13 findings.
- The host restarted three times during the shift. The crew resumed from
  the same checkpoint and appended to the same log at 06:36, 08:44 and
  10:36 Asia/Shanghai; each heartbeat gap was about four minutes. This was
  therefore not one uninterrupted process, and the `RESUMED from
  checkpoint` lines are kept in the evidence rather than hidden.
- The deadline is stored in the checkpoint when the shift starts. A resume
  continues toward that fixed deadline instead of extending the shift.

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
| `src/run.mjs` | Overnight loop: cycles, heartbeat, fixed-deadline resume |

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

Tirion CLI 0.5.0.983 was installed and tried with local Ollama models
(`qwen2.5-coder:1.5b`, `qwen2.5-coder:3b`, and `qwen3:4b`). On this small
shared-CPU VM, those models made **zero real tool calls**: the two coder
models emitted tool-shaped JSON as plain text, and the 4B model was too
slow and memory-constrained. We therefore did **not** complete a real
Tirion build session, and this project does not claim that Tirion wrote or
modified the code. The attempt is recorded in
[`runs/tirion-session.log`](runs/tirion-session.log).

SonarQube Cloud automatic analysis is connected to this repository:
<https://sonarcloud.io/summary/overall?id=gaofeng-nanshi_night-listing-auditor&branch=main>.
Before the final pre-submission sync, `main` had **Quality Gate Passed**
with **0 issues**. The gate must be checked again after the final files are
synced; this README does not treat that later result as known in advance.

## Sample findings (from `data/listings.json`)

24 listings audited, 11 clean, 13 findings (6 critical): "grape leather
100%", "mink fur 100%", "EPR 100%" and "donkey leather 100%" materials, a
price below cost, a brand term in a title, a 2-word title, a 4.0x markup,
material percentages summing to 90%, and more. See
[`runs/morning-report.md`](runs/morning-report.md).

## License

MIT
