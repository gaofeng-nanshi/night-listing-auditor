// Night Listing Auditor — entry point.
//
//   node src/run.mjs --cycles 1 --per-item-ms 120 --fresh   # demo
//   node src/run.mjs --hours 6 --interval-sec 900           # real night shift
//
// The crew re-reads the catalog file every cycle, audits new/changed
// listings, heartbeats to the log, and checkpoints after every listing.
// Kill it at any point (pull-the-plug test): restart with the same
// arguments and it resumes from the checkpoint instead of starting over.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startCrew, defineScanner, defineReporter } from "./agents.mjs";
import { loadState, saveState } from "./state.mjs";
import { buildMorningReport } from "./report.mjs";
import { summarizeWithLlm } from "./llm.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = parseArgs(process.argv.slice(2));

const dataFile = path.resolve(root, args.data ?? "data/listings.json");
const runsDir = path.resolve(root, args.runs ?? "runs");
const stateDir = path.join(runsDir, "state");
const reportPath = path.join(runsDir, "morning-report.md");
const logFile = path.join(runsDir, "night-shift.log");
const cyclesWanted = args.cycles ? Number(args.cycles) : null;
const hoursWanted = args.hours ? Number(args.hours) : null;
const intervalMs = (args["interval-sec"] ? Number(args["interval-sec"]) : 900) * 1000;
const perItemMs = args["per-item-ms"] ? Number(args["per-item-ms"]) : 0;
const batchSize = args["batch-size"] ? Number(args["batch-size"]) : 6;

fs.mkdirSync(runsDir, { recursive: true });
if (args.fresh) fs.rmSync(stateDir, { recursive: true, force: true });

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}`;
  console.log(line);
  fs.appendFileSync(logFile, line + "\n");
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const state = loadState(stateDir);
const resumed = state.totalAudited > 0 || state.nextIndex > 0;
if (!state.startedAt) state.startedAt = new Date().toISOString();
// The shift ends at a fixed wall-clock deadline (start + --hours), persisted
// in the checkpoint: if the machine dies and the crew resumes later, the
// deadline does not slide, so one log honestly spans the whole shift.
if (hoursWanted && !state.deadlineAt) {
  state.deadlineAt = new Date(
    Date.parse(state.startedAt) + hoursWanted * 3600_000,
  ).toISOString();
}
state.finishedAt = null;
saveState(stateDir, state);
log(`night shift ${resumed ? "RESUMED from checkpoint" : "started"} ` +
  `(cycle=${state.cycle} nextIndex=${state.nextIndex} totalAudited=${state.totalAudited}` +
  `${state.deadlineAt ? ` deadline=${state.deadlineAt}` : ""})`);

const { harness, crew } = await startCrew({
  rootDir: path.join(root, ".omega", "night-listing-auditor"),
  log,
});

const deadline = state.deadlineAt ? Date.parse(state.deadlineAt) : null;
try {
  for (;;) {
    const listings = JSON.parse(fs.readFileSync(dataFile, "utf8"));
    if (state.nextIndex >= listings.length) {
      // Previous process died right at a cycle boundary.
      state.cycle++;
      state.cyclesCompleted = Math.max(state.cyclesCompleted, state.cycle);
      state.nextIndex = 0;
      state.processedInCycle = [];
      saveState(stateDir, state);
    }
    log(`cycle ${state.cycle + 1}: auditing catalog of ${listings.length} listings from index ${state.nextIndex}`);

    while (state.nextIndex < listings.length) {
      const batch = listings.slice(state.nextIndex, state.nextIndex + batchSize);
      const scannerMember = crew.roster().find((m) => m.name === "scanner");
      const { workItemId } = crew.assign(
        { description: `audit listings ${batch[0].id}..${batch[batch.length - 1].id} (cycle ${state.cycle + 1})` },
        scannerMember ? { memberId: scannerMember.id ?? scannerMember.memberId } : undefined,
      );
      // Society lifecycle is assigned -> in_progress -> completed; the SDK
      // handle exposes assign/complete, the start transition lives on the
      // scheduler (harness.os.society).
      harness.os.society("night-crew").startAssignment(workItemId);
      const scanner = defineScanner(harness, { batch, state, stateDir, log, perItemMs, sleep });
      const result = await scanner.start();
      if (result.error) throw new Error(`scanner failed: ${result.error.message ?? result.error.code}`);
      crew.complete(workItemId, { evidenceRefs: [path.join(stateDir, "state.json")] });
      log(`cycle ${state.cycle + 1}: progress ${state.nextIndex}/${listings.length}`);
    }

    state.cycle++;
    state.cyclesCompleted = state.cycle;
    state.nextIndex = 0;
    state.processedInCycle = [];
    state.lastHeartbeatAt = new Date().toISOString();
    saveState(stateDir, state);

    const llmSummary = await summarizeWithLlm(state.findings);
    const reportMarkdown = buildMorningReport({ state, listings, llmSummary });
    const reporter = defineReporter(harness, {
      reportMarkdown,
      reportPath,
      stateFile: path.join(stateDir, "state.json"),
      state,
      log,
      writeFile: (p, content) => fs.writeFileSync(p, content),
    });
    const reportResult = await reporter.start();
    if (reportResult.error) throw new Error(`reporter failed: ${reportResult.error.message ?? reportResult.error.code}`);
    log(`cycle ${state.cycle} complete: findings=${state.findings.length} totalAudited=${state.totalAudited}`);

    if (cyclesWanted && state.cyclesCompleted >= cyclesWanted) break;
    if (deadline && Date.now() >= deadline) break;
    const waitMs = deadline ? Math.min(intervalMs, Math.max(0, deadline - Date.now())) : intervalMs;
    if (waitMs <= 0) break;
    log(`heartbeat: sleeping ${Math.round(waitMs / 1000)}s until next cycle (kill me now, I will resume)`);
    // Heartbeat in slices so the log proves unattended liveness.
    const slice = Math.min(60_000, waitMs);
    for (let waited = 0; waited < waitMs; waited += slice) {
      await sleep(Math.min(slice, waitMs - waited));
      state.lastHeartbeatAt = new Date().toISOString();
      saveState(stateDir, state);
      log(`heartbeat: alive, cyclesCompleted=${state.cyclesCompleted} findings=${state.findings.length}`);
    }
    if (deadline && Date.now() >= deadline) break;
  }
} finally {
  state.finishedAt = new Date().toISOString();
  saveState(stateDir, state);
  await harness.stop();
}
log(`night shift finished: cycles=${state.cyclesCompleted} totalAudited=${state.totalAudited} findings=${state.findings.length}`);
log(`morning report: ${reportPath}`);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) continue;
    const key = argv[i].slice(2);
    if (key === "fresh") out.fresh = true;
    else out[key] = argv[++i];
  }
  return out;
}
