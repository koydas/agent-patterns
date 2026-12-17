import { Recorder } from '../engine/recorder';
import type { Config, PatternSim, Trace } from '../engine/types';
// The real formulas from the repository (pure): variance of a block, threshold, verdict, block-count guard.
import { GPT_OSS, QWEN3, RULE, decide, threshold, verdict } from '../../../patterns/noise-gated-replacement/impl.mjs';

const n = (c: Config, k: string) => Number(c[k]);
const sign = (x: number) => (x > 0 ? `+${x}` : `${x}`);

function simulate(c: Config) {
  const r = new Recorder();
  const diffs = [n(c, 'd1'), n(c, 'd2'), n(c, 'd3')];
  const vars = [n(c, 'varA'), n(c, 'varB')];
  const floor = n(c, 'floor');
  r.node('rule', 'ok', 'recorded').log(`Rule recorded first: 3 blocks, k = 3, floor ${floor}, threshold ceil(2·sqrt(ΣVar)/m)`, 'muted', 'rule');
  r.transit('rule-measure', 300).node('measure', 'active').wait(700);
  r.log(`Block gaps (candidate − baseline): ${diffs.map(sign).join(', ')}`, 'info', 'measure').node('measure', 'ok', diffs.map(sign).join(' '));
  if (c.interrupted) r.log('A series was interrupted (host left the pin): rerun in full, the partial one enters no calculation', 'warn', 'measure');
  if (c.extraBlock) {
    let msg = '';
    try { decide(RULE, QWEN3, { ...GPT_OSS, blocks: [...GPT_OSS.blocks, 20] }); } catch (e) { msg = (e as Error).message; }
    r.transit('measure-var', 300, { tone: 'fail' }).node('var', 'fail', 'refused').log(`decide(): ${msg}`, 'fail', 'var');
    r.set('detail', ['a 4th block added after the data was refused|fail']);
    return r.end('REFUSED — the rule was changed after the data', 'fail');
  }
  r.transit('measure-var', 300).node('var', 'active').wait(500).node('var', 'ok', `${vars[0]} + ${vars[1]}`);
  r.log(`Var(k = 3): baseline ${vars[0]}, candidate ${vars[1]}`, 'info', 'var');
  const T = threshold([vars[0], vars[1], vars[0], vars[1], vars[0], vars[1]], 3);
  const v = verdict(diffs, T, floor);
  r.transit('var-thr', 300).node('thr', 'ok', `T = ${T}`).count('threshold', T).count('minGap', v.min);
  r.log(`T = ceil(2·sqrt(3·(${vars[0]} + ${vars[1]}))/3) = ${T}; smallest supported gap = max(${floor}, ${T}) = ${v.min}`, 'info', 'thr');
  const mean = (Math.round(v.mean * 10) / 10).toFixed(1);
  r.set('mean', mean).set('detail', [`mean gap ${mean} against ${v.min}|${v.verdict === 'SUPPORTED' ? 'ok' : 'warn'}`]);
  r.transit('thr-verdict', 300).node('verdict', v.verdict === 'SUPPORTED' ? 'ok' : v.verdict === 'INCONCLUSIVE' ? 'warn' : 'fail', v.verdict);
  r.log(`Mean gap ${mean} against ±${v.min}: ${v.verdict}`, v.verdict === 'SUPPORTED' ? 'ok' : 'warn', 'verdict');
  if (v.verdict === 'SUPPORTED') {
    r.transit('verdict-human', 400, { tone: 'ok' }).node('human', 'waiting', 'decides');
    r.log('SUPPORTED is permission to propose the replacement; reservations are reported beside it (two levers, seed not honoured, gain on one task family)', 'info', 'human');
    return r.end('SUPPORTED — a person decides the replacement', 'ok');
  }
  r.transit('verdict-keep', 400, { tone: 'warn' }).node('keep', 'ok', 'baseline');
  return r.end(v.verdict === 'INCONCLUSIVE' ? 'INCONCLUSIVE — keep the baseline' : 'NOT SUPPORTED — keep the baseline', 'warn');
}

export const noiseGatedReplacement: PatternSim = {
  slug: 'noise-gated-replacement',
  invariant: 'A model is replaced only when the gap exceeds the noise, by a rule recorded before the measurement.',
  timeUnit: 'steps',
  stochastic: false,
  timeScale: 1.4,
  params: [
    { key: 'd1', label: 'Gap, block 1 (candidate − baseline)', type: 'number', min: -10, max: 12, step: 1, default: 3, unit: 'units' },
    { key: 'd2', label: 'Gap, block 2', type: 'number', min: -10, max: 12, step: 1, default: 6, unit: 'units' },
    { key: 'd3', label: 'Gap, block 3', type: 'number', min: -10, max: 12, step: 1, default: 6, unit: 'units' },
    { key: 'varA', label: 'Variance of the baseline (k = 3)', type: 'number', min: 0.5, max: 30, step: 0.1, default: 1.93, unit: 'units' },
    { key: 'varB', label: 'Variance of the candidate (k = 3)', type: 'number', min: 0.5, max: 30, step: 0.1, default: 1.7, unit: 'units' },
    { key: 'floor', label: 'Minimum gap in the rule', type: 'number', min: 1, max: 8, step: 1, default: 3, unit: 'units' },
    { key: 'interrupted', label: 'A series was interrupted and rerun', type: 'toggle', default: false },
    { key: 'extraBlock', label: 'Add a 4th block after seeing the data', type: 'toggle', default: false },
  ],
  graph: () => ({
    nodes: [
      { id: 'rule', label: 'Record the rule', sub: 'before any data', kind: 'start', rank: 0, lane: 0 },
      { id: 'measure', label: 'Measure in blocks', sub: 'both configurations', kind: 'worker', rank: 1, lane: 0 },
      { id: 'var', label: 'Variance per task', sub: 'k · Σ p(1−p)', kind: 'check', rank: 2, lane: 0 },
      { id: 'thr', label: 'Threshold T', sub: 'threshold()', kind: 'check', rank: 3, lane: 0 },
      { id: 'verdict', label: 'Verdict', sub: 'gap ≥ max(floor, T)?', kind: 'gate', rank: 4, lane: 0 },
      { id: 'human', label: 'Human decides', kind: 'human', rank: 5, lane: 0 },
      { id: 'keep', label: 'Keep the baseline', kind: 'end', rank: 5, lane: 1 },
    ],
    edges: [
      { id: 'rule-measure', from: 'rule', to: 'measure' },
      { id: 'measure-var', from: 'measure', to: 'var' },
      { id: 'var-thr', from: 'var', to: 'thr' },
      { id: 'thr-verdict', from: 'thr', to: 'verdict' },
      { id: 'verdict-human', from: 'verdict', to: 'human', label: 'SUPPORTED' },
      { id: 'verdict-keep', from: 'verdict', to: 'keep', label: 'otherwise' },
    ],
  }),
  simulate: (c) => simulate(c),
  metrics: [
    { key: 'outcome', label: 'Verdict', format: 'text' },
    { key: 'meanGap', label: 'Mean gap', format: 'text' },
    { key: 'threshold', label: 'Noise threshold T', format: 'int' },
    { key: 'minGap', label: 'Smallest supported gap', format: 'int' },
  ],
  derive: (t: Trace) => ({ outcome: t.outcome?.label ?? '—', meanGap: String(t.vars.mean ?? '—'), threshold: t.counters.threshold ?? 0, minGap: t.counters.minGap ?? 0 }),
  explain: (t) => {
    const label = t.outcome?.label ?? '';
    const out = ["Decided by the repository's own threshold() and verdict() — imported from patterns/noise-gated-replacement/impl.mjs."];
    if (label.startsWith('SUPPORTED')) out.push('The gap clears the noise. It is still a proposal: two levers changed together, the seed was not honoured, and the gain sat on one task family.');
    else if (label.startsWith('INCONCLUSIVE')) out.push('The design cannot tell a real gap from noise. The baseline stays; the next study sets a larger k or adds tasks.');
    else if (label.startsWith('NOT SUPPORTED')) out.push('The candidate is worse by more than the noise.');
    else if (label.startsWith('REFUSED')) out.push('Changing the number of blocks once the data is known is the choice the rule exists to prevent.');
    out.push('Simulated numbers here are inputs you set, not measurements; the defaults are the harness-bench counts (qwen3:14b against gpt-oss:20b).');
    return out;
  },
  compare: (a, b) => [`A: ${a.metrics.outcome} (T = ${a.metrics.threshold}). B: ${b.metrics.outcome} (T = ${b.metrics.threshold}).`],
  presets: [
    { id: 'default', label: 'The harness-bench study', description: '+3, +6, +6 against T = 3.', kind: 'scenario', config: {} },
    { id: 'small', label: 'Small gap', description: '+1, +2, 0: inside the band.', kind: 'scenario', config: { d1: 1, d2: 2, d3: 0 } },
    { id: 'worse', label: 'Candidate worse', description: '−4, −5, −6.', kind: 'scenario', config: { d1: -4, d2: -5, d3: -6 } },
    { id: 'noisy', label: 'Same gap, noisy cells', description: 'Variance 20: the gap is inside the noise.', kind: 'failure', config: { varA: 20, varB: 20 } },
    { id: 'interrupted', label: 'Interrupted series', description: 'Rerun in full; the partial one counts for nothing.', kind: 'failure', config: { interrupted: true } },
    { id: 'extra', label: 'Add a block afterwards', description: 'Refused by the recorded rule.', kind: 'failure', config: { extraBlock: true } },
  ],
  comparePresets: [
    { id: 'noise', label: 'Same gap, quiet vs noisy cells', description: 'Gaps +3, +6, +6.', a: { label: 'Variance 1.9 / 1.7', config: {} }, b: { label: 'Variance 20 / 20', config: { varA: 20, varB: 20 } } },
  ],
  state: [{ key: 'detail', label: 'Decision', empty: 'not decided yet' }],
};
