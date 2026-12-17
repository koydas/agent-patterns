// The invariant each playground claims to show, asserted on the simulated history.
import { normalize, runSim } from '../engine/trace';
import { SIMS } from '../patterns';
import type { Config } from '../engine/types';

const run = (slug: string, c: Partial<Config>, seed = 7) => runSim(SIMS[slug], normalize(SIMS[slug], c), seed);

describe('loop-with-guard', () => {
  it('a reviewer that never approves ends at the cap, escalated, after exactly max rounds', () => {
    for (const maxRounds of [1, 3, 10]) {
      const r = run('loop-with-guard', { approval: 0, maxRounds });
      expect(r.metrics.outcome).toBe('ESCALATED — round cap reached');
      expect(r.metrics.rounds).toBe(maxRounds);
    }
  });
  it('a reviewer that never parses fails closed in round 1 after one repair turn', () => {
    const r = run('loop-with-guard', { validity: 0 });
    expect(r.metrics.outcome).toBe('ESCALATED — no valid verdict');
    expect(r.metrics.rounds).toBe(1);
    expect(r.metrics.repairs).toBe(1);
    expect(run('loop-with-guard', { validity: 0, repair: 'none' }).metrics.repairs).toBe(0);
  });
  it('common random numbers: a higher cap replays the same early rounds', () => {
    for (let seed = 0; seed < 40; seed++) {
      const a = run('loop-with-guard', { maxRounds: 2, approval: 25 }, seed);
      const b = run('loop-with-guard', { maxRounds: 5, approval: 25 }, seed);
      if (String(a.metrics.outcome).startsWith('APPROVED')) expect(b.metrics).toMatchObject({ outcome: a.metrics.outcome, rounds: a.metrics.rounds, tokens: a.metrics.tokens });
      else expect(Number(b.metrics.rounds)).toBeGreaterThanOrEqual(2);
      expect(Number(b.metrics.worst)).toBeGreaterThan(Number(a.metrics.worst));
    }
  });
});

describe('fan-out', () => {
  it('8 tasks of 1000 ms: one worker spans 8000 ms, four workers 2000 ms (4×)', () => {
    const a = run('fan-out', { tasks: 8, workers: 1, latency: 1000, variance: 0 });
    const b = run('fan-out', { tasks: 8, workers: 4, latency: 1000, variance: 0 });
    expect(a.metrics.span).toBe(8000);
    expect(b.metrics.span).toBe(2000);
    expect(b.metrics.speedup).toBe(4);
    expect(a.metrics.compute).toBe(b.metrics.compute); // parallelism does not reduce total work
  });
  it('Promise.all loses everything on one failure; allSettled merges the survivors', () => {
    const all = run('fan-out', { tasks: 5, workers: 5, failure: 30 }, 5);
    const settled = run('fan-out', { tasks: 5, workers: 5, failure: 30, aggregation: 'settled' }, 5);
    expect(Number(all.metrics.failed)).toBeGreaterThan(0);
    expect(all.trace.outcome?.label).toMatch(/^FAILED/);
    expect(settled.trace.outcome?.label).toMatch(/^PARTIAL/);
  });
});

describe('tool-grounded-review', () => {
  it('a model approval never overrides a failing test', () => {
    const r = run('tool-grounded-review', { test: 'FAIL', verdict: 'APPROVED' });
    expect(r.trace.outcome?.label).toBe('REQUEST_CHANGES — model approval overridden');
  });
  it('the LLM-only baseline approves the same change', () => {
    expect(run('tool-grounded-review', { mode: 'llm', test: 'FAIL', verdict: 'APPROVED' }).trace.outcome?.label).toBe('APPROVED (model only)');
  });
  it('flaky, timed-out and removed checks block under the impl policy, and only FAIL blocks under ADL\'s', () => {
    for (const test of ['FLAKY', 'UNVERIFIED', 'REMOVED']) {
      expect(run('tool-grounded-review', { test }).trace.outcome?.label).toMatch(/^BLOCKED/);
      expect(run('tool-grounded-review', { test, policy: 'surface' }).trace.outcome?.label).toMatch(/^APPROVED with unverified/);
    }
  });
  it('a prose verdict is never an approval', () => {
    expect(run('tool-grounded-review', { test: 'PASS', verdict: 'malformed' }).trace.outcome?.label).toBe('Not approved by the model');
  });
});

describe('checkpoint-resume', () => {
  it('resuming repeats only the interrupted step; restarting repeats every completed one', () => {
    const resume = run('checkpoint-resume', { stages: 5, failAt: '4' });
    const restart = run('checkpoint-resume', { stages: 5, failAt: '4', recovery: 'restart' });
    expect(resume.metrics.repeated).toBe(1);
    expect(restart.metrics.repeated).toBe(4);
    expect(Number(resume.metrics.saved)).toBeGreaterThan(0);
    expect(Number(resume.metrics.duration)).toBeLessThan(Number(restart.metrics.duration));
  });
  it('a torn non-atomic write forces a full restart', () => {
    const r = run('checkpoint-resume', { stages: 4, failAt: '3', crashWhen: 'after', atomic: false });
    expect(r.trace.counters.corrupt).toBe(1);
    expect(r.metrics.repeated).toBe(3);
  });
});

describe('router', () => {
  it('a perfect router never misroutes known categories', () => {
    expect(run('router', { category: 'SECURITY', accuracy: 100, tasks: 12 }).metrics.misrouted).toBe(0);
  });
  it('off-taxonomy tasks default to FEATURE (impl) or reach the generalist', () => {
    expect(run('router', { category: 'DOCS', tasks: 3 }).metrics.defaulted).toBe(3);
    expect(run('router', { category: 'DOCS', tasks: 3, unknown: 'generalist' }).metrics.generalist).toBe(3);
  });
  it('an ample router budget never yields an empty answer', () => {
    expect(run('router', { category: 'BUG_FIX', accuracy: 100, tasks: 12, spentRate: 100 }).metrics.routingErrors).toBe(0);
  });
  it('a spent router budget is a routing error (impl) or a silent FEATURE default (before the fix)', () => {
    const tight = { budget: 'tight', spentRate: 100, category: 'BUG_FIX', accuracy: 100, tasks: 4 };
    const fixed = run('router', tight).metrics;
    expect(fixed.routingErrors).toBe(4);
    expect(fixed.defaulted).toBe(0);
    expect(fixed.misrouted).toBe(0);
    const before = run('router', { ...tight, onEmpty: 'feature' }).metrics;
    expect(before.routingErrors).toBe(0);
    expect(before.defaulted).toBe(4);
  });
});

describe('human-gate', () => {
  it('the irreversible action runs only on an explicit yes', () => {
    expect(run('human-gate', {}).metrics.action).toBe('executed after approval');
    for (const c of [{ answer: 'no' }, { answer: 'none' }, { refusal: true }, { responseS: 50, timeoutS: 30 }]) {
      expect(run('human-gate', c).metrics.action).toBe('not executed');
    }
    expect(run('human-gate', { answer: 'none', autoProceed: true }).metrics.action).toBe('EXECUTED without approval');
  });
});

describe('resumable-approval-gate', () => {
  it('a crash after the effect replays the gate but not the effect', () => {
    const r = run('resumable-approval-gate', { crash: true });
    expect(r.metrics.gateRuns).toBe(2);
    expect(r.metrics.effects).toBe(1);
  });
  it('without a key the replay repeats the effect', () => {
    expect(run('resumable-approval-gate', { crash: true, keyed: false }).metrics.effects).toBe(2);
  });
  it('a stale digest or an unknown decision pauses again with no effect', () => {
    expect(run('resumable-approval-gate', { digest: 'stale' }).metrics.effects).toBe(0);
    expect(run('resumable-approval-gate', { decision: 'lgtm' }).metrics.effects).toBe(0);
  });
});

describe('label-driven-state-machine', () => {
  it('escalates after MAX_FIX_ATTEMPTS, as the impl counts attempt labels', () => {
    expect(run('label-driven-state-machine', { approveAfter: 'never' }).trace.outcome?.label).toBe('Escalated after 3 fix attempts');
    expect(run('label-driven-state-machine', { approveAfter: '4' }).trace.outcome?.label).toBe('review-approved after 4 reviews');
    expect(run('label-driven-state-machine', { approveAfter: '5' }).trace.outcome?.label).toBe('Escalated after 3 fix attempts');
  });
});

describe('validator-first', () => {
  it('without the gate every vague issue reaches generation; with it, fewer do', () => {
    const off = run('validator-first', { gate: false, issues: 12 });
    const on = run('validator-first', { issues: 12 });
    expect(Number(on.metrics.wasted)).toBeLessThan(Number(off.metrics.wasted));
  });
});

describe('eval-gate-ratchet (real checkRatchet)', () => {
  it('blocks every weakening and allows tightening', () => {
    for (const c of [{ min: 70 }, { max: 20 }, { optional: true }, { removeCase: true }, { relabel: true }, { knownGap: true }, { filtered: true }]) {
      expect(run('eval-gate-ratchet', c).trace.outcome?.label, JSON.stringify(c)).toBe('BLOCKED — the gate was weakened');
    }
    expect(run('eval-gate-ratchet', { min: 82, addCase: true, score: 85 }).trace.outcome?.label).toMatch(/^GREEN/);
  });
});

describe('noise-gated-replacement (real threshold / verdict)', () => {
  const label = (c: Partial<Config>) => run('noise-gated-replacement', c).trace.outcome?.label ?? '';
  it('the harness-bench defaults are SUPPORTED with T = 3', () => {
    const r = run('noise-gated-replacement', {});
    expect(r.trace.outcome?.label).toMatch(/^SUPPORTED/);
    expect(r.metrics.threshold).toBe(3);
  });
  it('a small gap or noisy cells are INCONCLUSIVE, a negative gap NOT SUPPORTED, a late block refused', () => {
    expect(label({ d1: 1, d2: 2, d3: 0 })).toMatch(/^INCONCLUSIVE/);
    expect(label({ varA: 20, varB: 20 })).toMatch(/^INCONCLUSIVE/);
    expect(label({ d1: -4, d2: -5, d3: -6 })).toMatch(/^NOT SUPPORTED/);
    expect(label({ extraBlock: true })).toMatch(/^REFUSED/);
  });
});

describe('bounded-feedback-injection (real selectLessons)', () => {
  it('drops untrusted signals and respects the budgets', () => {
    const r = run('bounded-feedback-injection', { untrusted: true, unknownId: true });
    expect(r.metrics.rejected).toBe(2);
    expect(run('bounded-feedback-injection', { maxLessons: 0 }).metrics.lessons).toBe(0);
    expect(Number(run('bounded-feedback-injection', {}).metrics.chars)).toBeLessThanOrEqual(700);
  });
});

describe('escalation-ladder', () => {
  it('a bad model answer escalates the whole item with a closed reason', () => {
    expect(run('escalation-ladder', { bad: 100, structural: 0 }).trace.outcome?.label).toMatch(/invented_content \(hunk 1\)/);
    expect(run('escalation-ladder', { previous: true }).trace.outcome?.label).toBe('ESCALATED — circuit_open');
    expect(run('escalation-ladder', { structural: 100 }).metrics.modelCalls).toBe(0);
  });
});

describe('stateful-upgrade-verification', () => {
  it('a lossy migration passes a fresh-install test and fails the stateful one', () => {
    expect(run('stateful-upgrade-verification', { mode: 'fresh', migration: 'lossy' }).trace.outcome?.label).toBe('GREEN — on empty storage');
    expect(run('stateful-upgrade-verification', { migration: 'lossy' }).trace.outcome?.label).toBe('BLOCKED — data_mismatch');
  });
});

describe('read-only-meta-loop', () => {
  it('writes nothing in read-only mode; a forbidden lever fails the table check', () => {
    expect(run('read-only-meta-loop', {}).metrics.writes).toBe(0);
    expect(run('read-only-meta-loop', { forbidden: true }).trace.outcome?.label).toBe('Lever table rejected by its test');
  });
});

describe('staged-prompt-separation', () => {
  it('caching saves on repeated calls, never on one, never with role bleed', () => {
    expect(Number(run('staged-prompt-separation', {}).metrics.saving)).toBeGreaterThan(0);
    expect(Number(run('staged-prompt-separation', { calls: 1 }).metrics.saving)).toBeLessThan(0);
    expect(run('staged-prompt-separation', { bleed: true }).metrics.hits).toBe(0);
  });
});

describe('review fixes (PR #21)', () => {
  it('fan-out: no worker starts after it finishes, for any allowed latency', () => {
    for (let seed = 0; seed < 30; seed++) for (const latency of [200, 300]) {
      const r = run('fan-out', { tasks: 4, workers: 2, latency, variance: 50 }, seed);
      const last: Record<string, string> = {};
      for (const e of r.trace.events) if (e.type === 'node') last[e.node] = e.status;
      for (const id of ['w0', 'w1']) expect(last[id], `seed ${seed} ${id}`).not.toBe('active');
    }
  });
  it('speculative-race: time to result does not depend on aborting the losers', () => {
    const base = { selection: 'any', failure: 0, checkPass: 100 };
    const aborted = run('speculative-race', { ...base, abort: true });
    const kept = run('speculative-race', { ...base, abort: false });
    expect(kept.metrics.duration).toBe(aborted.metrics.duration);
    expect(kept.trace.duration).toBeGreaterThan(Number(kept.metrics.duration));
    expect(Number(kept.metrics.busy)).toBeGreaterThan(Number(aborted.metrics.busy));
  });
});

describe('review fixes, round 2 (PR #21)', () => {
  it('validator-first: a well-formed verdict passes the prefix parser too', () => {
    const r = run('validator-first', { parsing: 'prefix', malformed: 0, accuracy: 100, vague: 0 });
    expect(r.metrics.blockedGood).toBe(0);
    expect(r.metrics.generated).toBe(8);
  });
  it('speculative-race: the end never precedes the result, even with equal latencies and no abort', () => {
    const r = run('speculative-race', { selection: 'any', abort: false, failure: 0, checkPass: 100, lat0: 200, lat1: 200, lat2: 200 });
    const end = r.trace.events.find((e) => e.type === 'end')!;
    expect(end.t).toBeGreaterThanOrEqual(Number(r.trace.vars.resultAt));
  });
});

describe('review fixes, round 3 (PR #21): metrics come from the recorded run', () => {
  it('reflexive-loop: persisted rules match the learn passes the trace records', () => {
    const r = run('reflexive-loop', { runs: 2, misread: 100 });
    const learnPasses = r.trace.events.filter((e) => e.type === 'node' && e.node === 'learn' && e.status === 'active').length;
    expect(learnPasses).toBe(1);
    const rules = r.trace.vars.rules as string[];
    expect(rules.filter((x) => x.endsWith('|fail')).length).toBe(r.metrics.bad);
    // the final run's feedback is not learned: what persists is exactly what that run loaded
    const loaded = r.trace.events.find((e) => e.type === 'log' && e.text.startsWith('Run 2: loads'));
    expect(loaded && loaded.type === 'log' ? Number(loaded.text.match(/\((\d+) learned rules/)?.[1]) : NaN).toBe(r.metrics.rules);
  });
  it('speculative-race: aborted strategies are not counted as candidates', () => {
    const r = run('speculative-race', { selection: 'any', failure: 0, checkPass: 100 });
    const aborted = r.trace.events.filter((e) => e.type === 'node' && e.badge === 'aborted').length;
    expect(aborted).toBeGreaterThan(0);
    expect(r.metrics.candidates).toBe(3 - aborted);
  });
  it('bounded-feedback-injection, read-only-meta-loop, eval-gate-ratchet: counts are zero before the run records them', async () => {
    const { buildTrace } = await import('../engine/trace');
    for (const [slug, keys] of [['bounded-feedback-injection', ['lessons', 'chars', 'rejected']], ['read-only-meta-loop', ['proposals', 'notProposed']], ['eval-gate-ratchet', ['violations']]] as const) {
      const sim = SIMS[slug];
      const empty = sim.derive(buildTrace([{ t: 0, type: 'end', outcome: 'x', tone: 'ok' }]), normalize(sim, {}), 7);
      for (const k of keys) expect(empty[k], `${slug}.${k}`).toBe(0);
    }
  });
});

describe('review fixes, round 4 (PR #21)', () => {
  it('tool-grounded-review: the evidence table grows in arrival order and keeps every executed check', async () => {
    const { frameAt } = await import('../engine/trace');
    for (const c of [{}, { typecheck: 'PASS' }, { test: 'UNVERIFIED', typecheck: 'FAIL' }]) {
      const r = run('tool-grounded-review', c);
      let prev = 0;
      for (const e of r.trace.events) {
        if (e.type !== 'set' || e.key !== 'evidence') continue;
        const now = (frameAt(r.trace, e.t).vars.evidence as string[]).length;
        expect(now).toBeGreaterThanOrEqual(prev);
        prev = now;
      }
      const declared = 'typecheck' in c ? 3 : 2;
      expect((r.trace.vars.evidence as string[]).length, JSON.stringify(c)).toBe(declared);
    }
  });
  it('sequential-pipeline: format drift adds nothing when the full output is already passed', () => {
    expect(run('sequential-pipeline', { passing: 'full', drift: true }).metrics.context).toBe(run('sequential-pipeline', { passing: 'full' }).metrics.context);
    expect(Number(run('sequential-pipeline', { drift: true }).metrics.context)).toBeGreaterThan(Number(run('sequential-pipeline', {}).metrics.context));
  });
});

describe('review fixes, round 5 (PR #21)', () => {
  it('speculative-race: paid strategy time accumulates as strategies settle, not at t = 0', async () => {
    const { frameAt } = await import('../engine/trace');
    const r = run('speculative-race', { selection: 'any', failure: 0, checkPass: 100 });
    expect(frameAt(r.trace, 0).counters.busy ?? 0).toBe(0);
    const firstSettle = Math.min(...r.trace.events.filter((e) => e.type === 'count' && e.key === 'busy').map((e) => e.t));
    expect(firstSettle).toBeGreaterThan(0);
    expect(r.metrics.busy).toBeGreaterThan(0);
  });
  it('no pattern counts a cost at t = 0 for work that happens later', async () => {
    const { SIMS: all } = await import('../patterns');
    for (const sim of Object.values(all)) {
      const r = run(sim.slug, {});
      const early = r.trace.events.filter((e) => e.type === 'count' && e.t === 0 && /busy|tokens|calls|billed/.test(e.key));
      expect(early, sim.slug).toEqual([]);
    }
  });
});
