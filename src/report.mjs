// Morning report: the handover note the night crew leaves for the human.
const SEVERITY_ORDER = ["critical", "high", "medium", "low"];

export function buildMorningReport({ state, listings, llmSummary = null, now = new Date() }) {
  const bySeverity = Object.fromEntries(SEVERITY_ORDER.map((s) => [s, []]));
  for (const finding of state.findings) (bySeverity[finding.severity] ?? bySeverity.low).push(finding);
  const flaggedIds = new Set(state.findings.map((f) => f.listingId));
  const clean = listings.filter((l) => !flaggedIds.has(l.id)).length;

  const lines = [];
  lines.push(`# Morning report — Night Listing Auditor`);
  lines.push("");
  lines.push(`Good morning. While you slept, the two-agent night crew audited the catalog.`);
  lines.push("");
  lines.push(`- Report generated: ${now.toISOString()}`);
  lines.push(`- Shift started: ${state.startedAt ?? "unknown"}`);
  lines.push(`- Cycles completed: ${state.cyclesCompleted}`);
  lines.push(`- Listings audited (total, incl. re-checks): ${state.totalAudited}`);
  lines.push(`- Catalog size: ${listings.length} listings, ${clean} clean, ${flaggedIds.size} need attention`);
  lines.push(`- Findings: ${state.findings.length} ` +
    `(${SEVERITY_ORDER.map((s) => `${s} ${bySeverity[s].length}`).join(", ")})`);
  lines.push("");
  if (llmSummary) {
    lines.push(`## Summary`);
    lines.push("");
    lines.push(llmSummary);
    lines.push("");
  }
  if (state.findings.length === 0) {
    lines.push(`Nothing to fix. The catalog is clean — go back to sleep. ☕`);
    return lines.join("\n") + "\n";
  }
  lines.push(`## Needs your attention`);
  for (const severity of SEVERITY_ORDER) {
    if (!bySeverity[severity].length) continue;
    lines.push("");
    lines.push(`### ${severity.toUpperCase()} (${bySeverity[severity].length})`);
    lines.push("");
    for (const f of bySeverity[severity]) {
      lines.push(`- **${f.listingId}** — ${f.detail}`);
      lines.push(`  - Fix: ${f.suggestion}`);
    }
  }
  lines.push("");
  lines.push(`## What we did not do`);
  lines.push("");
  lines.push(`We only audited and reported. Nothing was delisted, repriced or edited — ` +
    `those decisions (and anything involving money) stay with you.`);
  lines.push("");
  return lines.join("\n");
}
