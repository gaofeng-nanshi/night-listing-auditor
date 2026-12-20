// Crash-safe checkpointing: write to a temp file, fsync, rename over the old
// state. A kill -9 at any moment leaves either the old or the new state,
// never a half-written file.
import fs from "node:fs";
import path from "node:path";

export function defaultState() {
  return {
    version: 1,
    startedAt: null,
    cycle: 0,
    nextIndex: 0,          // next listing index to audit in the current cycle
    processedInCycle: [],  // listing ids already audited this cycle
    hashes: {},            // listing id -> content hash last audited
    findings: [],          // accumulated findings (deduped by id+type)
    totalAudited: 0,
    cyclesCompleted: 0,
    lastHeartbeatAt: null,
    finishedAt: null,
  };
}

export function loadState(stateDir) {
  const file = path.join(stateDir, "state.json");
  if (!fs.existsSync(file)) return defaultState();
  try {
    return { ...defaultState(), ...JSON.parse(fs.readFileSync(file, "utf8")) };
  } catch {
    // Corrupt state should not silently restart from zero and redo work
    // without a trace: keep the bad file for inspection.
    fs.renameSync(file, path.join(stateDir, `state.corrupt-${Date.now()}.json`));
    return defaultState();
  }
}

export function saveState(stateDir, state) {
  fs.mkdirSync(stateDir, { recursive: true });
  const file = path.join(stateDir, "state.json");
  const tmp = `${file}.tmp-${process.pid}`;
  const fd = fs.openSync(tmp, "w");
  try {
    fs.writeSync(fd, JSON.stringify(state, null, 2));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

export function hashListing(listing) {
  const s = JSON.stringify(listing);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(16);
}

export function mergeFindings(state, newFindings) {
  const seen = new Set(state.findings.map((x) => `${x.listingId}:${x.type}`));
  for (const finding of newFindings) {
    const key = `${finding.listingId}:${finding.type}`;
    if (!seen.has(key)) {
      state.findings.push(finding);
      seen.add(key);
    }
  }
}
