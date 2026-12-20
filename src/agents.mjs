// The two-agent night crew, running on Omega (@future-agi/omega-sdk).
//
// Real Omega APIs used here (verified against the installed v1.8.0 types):
//   - defineHarness({ name, rootDir, sandbox: "local" }).start()
//       durable runtime; rootDir keeps the memory event log + promotion
//       ledger across restarts.
//   - harness.defineSociety({ name, members })
//       admits the two-agent roster; work is assigned/completed through
//       the society handle (assign / complete / roster / ledger).
//   - harness.defineAgentProcess({ name, duty, main })
//       each agent runs as a governed process; main(ctx) gets ctx.log,
//       ctx.memory.append/read (scoped, persisted under rootDir),
//       ctx.artifacts.put, ctx.verify and ctx.recordSpend.
//
// What Omega does NOT do for us, and we implemented ourselves:
//   - the audit rules (src/rules.mjs, deterministic, no API key),
//   - crash-safe checkpointing of audit progress (src/state.mjs),
//   - the overnight scheduling loop and the morning report (src/run.mjs,
//     src/report.mjs).
// The plain agent()/runAgent() LLM API is not used: the audit must run
// unattended with no API key, so the crew is rule-driven. An optional LLM
// summary lives in src/llm.mjs and is off unless a key is provided.
import { defineHarness } from "@future-agi/omega-sdk";
import { auditListing } from "./rules.mjs";
import { hashListing, mergeFindings, saveState } from "./state.mjs";

export async function startCrew({ rootDir, log }) {
  const harness = await defineHarness({
    name: "night-listing-auditor",
    rootDir,
    sandbox: "local",
  }).start();

  const crew = harness.defineSociety({
    name: "night-crew",
    members: [
      { name: "scanner", duty: "audit listing titles, materials, prices and size tables", capacity: 4 },
      { name: "reporter", duty: "verify findings and write the morning report", capacity: 2 },
    ],
  });
  log(`omega: harness started, society roster = ${crew.roster().map((m) => m.name ?? m.role ?? m.id).join(", ")}`);
  return { harness, crew };
}

// Agent 1 — Scanner: audits one batch of listings, checkpoints after every
// single listing so a kill mid-batch loses at most the listing in flight.
export function defineScanner(harness, deps) {
  return harness.defineAgentProcess({
    name: "scanner",
    duty: "audit listing titles, materials, prices and size tables",
    main: async (ctx) => {
      const { batch, state, stateDir, log, perItemMs, sleep } = deps;
      let audited = 0;
      let skippedUnchanged = 0;
      for (const listing of batch) {
        const hash = hashListing(listing);
        if (state.hashes[listing.id] === hash && state.cycle > 0) {
          skippedUnchanged++;
        } else {
          const findings = auditListing(listing);
          mergeFindings(state, findings);
          state.hashes[listing.id] = hash;
          state.totalAudited++;
          audited++;
          ctx.log(`audited ${listing.id}`, { findings: findings.length });
          log(`scanner: ${listing.id} audited, ${findings.length} finding(s)` +
            (findings.length ? ` [${findings.map((f) => f.type).join(", ")}]` : ""));
        }
        if (!state.processedInCycle.includes(listing.id)) state.processedInCycle.push(listing.id);
        state.nextIndex++;
        state.lastHeartbeatAt = new Date().toISOString();
        saveState(stateDir, state); // checkpoint after every listing
        if (perItemMs > 0) await sleep(perItemMs);
      }
      ctx.memory.append(
        { text: `scanner batch done: audited=${audited} skippedUnchanged=${skippedUnchanged} cycle=${state.cycle}` },
        { kind: "observe", tags: ["night-listing-auditor"] },
      );
      return { audited, skippedUnchanged };
    },
  });
}

// Agent 2 — Reporter: writes the morning report, stores it as an Omega
// artifact, remembers the shift summary in scoped memory, and verifies the
// checkpoint file really exists on disk (ground-truth receipt).
export function defineReporter(harness, deps) {
  return harness.defineAgentProcess({
    name: "reporter",
    duty: "verify findings and write the morning report",
    main: async (ctx) => {
      const { reportMarkdown, reportPath, stateFile, state, log, writeFile } = deps;
      writeFile(reportPath, reportMarkdown);
      let artifact = null;
      try {
        artifact = await ctx.artifacts.put(reportMarkdown, {
          kind: "text", label: "morning-report.md", mediaType: "text/markdown",
        });
      } catch (err) {
        log(`reporter: artifact store failed (${err.message}); report still written to ${reportPath}`);
      }
      let verifyStatus = "not-run";
      try {
        const receipt = await ctx.verify([
          process.execPath, "-e",
          "require('node:fs').accessSync(process.argv[1])",
          stateFile,
        ]);
        verifyStatus = receipt.status;
      } catch (err) {
        verifyStatus = `error: ${err.message}`;
      }
      ctx.memory.append(
        { text: `morning report written: findings=${state.findings.length} cycles=${state.cyclesCompleted} verify=${verifyStatus}` },
        { kind: "observe", tags: ["night-listing-auditor"] },
      );
      ctx.log("morning report written", { findings: state.findings.length, verifyStatus });
      log(`reporter: morning report -> ${reportPath} (verify=${verifyStatus})`);
      return { artifact, verifyStatus };
    },
  });
}
