import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defaultState, loadState, saveState, mergeFindings, hashListing } from "../src/state.mjs";
import { buildMorningReport } from "../src/report.mjs";

test("state round-trips through disk (checkpoint/resume)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nla-state-"));
  const state = defaultState();
  state.nextIndex = 7;
  state.totalAudited = 7;
  state.processedInCycle = ["SKU-001"];
  saveState(dir, state);
  const loaded = loadState(dir);
  assert.equal(loaded.nextIndex, 7);
  assert.equal(loaded.totalAudited, 7);
  assert.deepEqual(loaded.processedInCycle, ["SKU-001"]);
});

test("findings are deduped by listing+type across resumes", () => {
  const state = defaultState();
  const finding = { listingId: "SKU-006", type: "material-absurd", severity: "critical", detail: "x", suggestion: "y" };
  mergeFindings(state, [finding]);
  mergeFindings(state, [finding]); // resumed run re-audits, must not duplicate
  assert.equal(state.findings.length, 1);
});

test("hash changes when listing content changes", () => {
  const a = { id: "X", price: 10 };
  assert.notEqual(hashListing(a), hashListing({ ...a, price: 11 }));
  assert.equal(hashListing(a), hashListing({ ...a }));
});

test("morning report lists findings by severity and what was not done", () => {
  const state = defaultState();
  state.startedAt = "2026-12-20T00:00:00.000Z";
  state.cyclesCompleted = 1;
  state.totalAudited = 24;
  mergeFindings(state, [
    { listingId: "SKU-006", type: "material-absurd", severity: "critical", detail: "grape leather", suggestion: "verify" },
  ]);
  const md = buildMorningReport({ state, listings: [{ id: "SKU-006" }, { id: "SKU-001" }] });
  assert.match(md, /Morning report/);
  assert.match(md, /CRITICAL \(1\)/);
  assert.match(md, /SKU-006/);
  assert.match(md, /Nothing was delisted/);
});
