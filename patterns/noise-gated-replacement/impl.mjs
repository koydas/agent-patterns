// noise-gated-replacement: replace a model only when the measured gap exceeds the noise,
// by a rule written down BEFORE the measurement. Pure, offline, no API key.
// Source: koydas/harness-bench ADR-0005 (threshold formulas) and docs/proposals/gpt-oss-20b-noise-study.md.

// A cell is one configuration measured over n runs per task: { n, resolved: { taskId: count }, blocks: [count of one block, ...] }.

/** Per-task success probability p_t = resolved_t / n. */
export const perTaskP = (cell) =>
  Object.fromEntries(Object.entries(cell.resolved).map(([t, r]) => [t, r / cell.n]));

/** Variance of the count of one block of k seeds: k * sum_t p_t (1 - p_t). A task at 0/n or n/n has none (lower bound). */
export const variance = (cell, k) =>
  k * Object.values(perTaskP(cell)).reduce((s, p) => s + p * (1 - p), 0);

/** Noise threshold. `variances` lists the Var of every cell entering every difference (2m values for m differences).
 *  One difference: ceil(2*sqrt(VarA+VarB)). Mean of m differences: ceil(2*sqrt(sum Var)/m). */
export const threshold = (variances, m = 1) =>
  Math.ceil(+((2 * Math.sqrt(variances.reduce((s, v) => s + v, 0))) / m).toFixed(9));

/** SUPPORTED if the mean gap >= max(floor, T); NOT SUPPORTED if it is <= -max(floor, T); INCONCLUSIVE otherwise. */
export function verdict(diffs, T, floor) {
  const mean = diffs.reduce((s, d) => s + d, 0) / diffs.length;
  const min = Math.max(floor, T);
  return { mean, T, min, verdict: mean >= min ? "SUPPORTED" : mean <= -min ? "NOT SUPPORTED" : "INCONCLUSIVE" };
}

/** Apply a recorded rule { k, m, floor } to a candidate and a baseline. Refuses a block count that differs from the rule:
 *  adding or dropping a block after seeing the data is exactly what the rule exists to prevent. */
export function decide(rule, baseline, candidate) {
  for (const c of [baseline, candidate])
    if (c.blocks.length !== rule.m) throw new Error(`rule fixed ${rule.m} blocks, got ${c.blocks.length}`);
  const vb = variance(baseline, rule.k), vc = variance(candidate, rule.k);
  const diffs = candidate.blocks.map((x, i) => x - baseline.blocks[i]);
  const T = threshold(Array.from({ length: rule.m }, () => [vb, vc]).flat(), rule.m);
  return { diffs, varBaseline: vb, varCandidate: vc, ...verdict(diffs, T, rule.floor) };
}

// Public data: harness-bench s06a/s07a/s07c (qwen3:14b) and s09a/s09b/s09c (gpt-oss:20b), C1 S1 V2, 9 runs per task.
export const QWEN3 = { n: 9, blocks: [10, 6, 8], resolved: { T01: 0, T02: 7, T03: 9, T04: 3, T05: 0, T06: 0, T07: 0, T08: 0, T09: 0, T10: 5 } };
export const GPT_OSS = { n: 9, blocks: [13, 12, 14], resolved: { T01: 0, T02: 9, T03: 9, T04: 9, T05: 1, T06: 0, T07: 0, T08: 0, T09: 6, T10: 5 } };
export const RULE = Object.freeze({ k: 3, m: 3, floor: 3 }); // recorded 2026-12-17 05:55 UTC, before s09b and s09c ran

if (import.meta.url === `file://${process.argv[1]}`) console.log(decide(RULE, QWEN3, GPT_OSS));
