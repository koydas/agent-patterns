import { useEffect, useMemo, useState } from 'react';
import { usePlayback } from '../engine/playback';
import { runSim } from '../engine/trace';
import { composite } from '../patterns/composite';
import { logs } from '../engine/trace';
import { href } from '../router';
import { Diagram } from './Diagram';
import { StateChips } from './StatePanel';
import { useFrame, useWidth } from './hooks';
import { Icon } from './Icons';

const SCENARIOS = composite.params[0].type === 'select' ? composite.params[0].options : [];
const LINKS: Record<string, string> = { validator: 'validator-first', review: 'tool-grounded-review', fix: 'loop-with-guard', human: 'human-gate' };

// Reserve space across every scenario, including automatic scenario changes.
const RUNS = SCENARIOS.map(s => runSim(composite, { scenario: s.value }, 0));
const CAPTIONS = RUNS.flatMap(run => logs(run.trace));
const LABEL_STATES = RUNS.flatMap(run => run.trace.events.flatMap(e =>
  e.type === 'set' && e.key === 'labels' ? [{ labels: e.value }] : []));

/** The autonomous-dev-loop pipeline, played by the same engine as the pattern pages. Loops through scenarios. */
export function HeroPipeline() {
  const [i, setI] = useState(1);
  const run = RUNS[i];
  const traces = useMemo(() => [run.trace], [run.trace]);
  const pb = usePlayback(traces, 1);
  const { frame, ended } = useFrame(composite, run, pb.clock);
  const [ref, width] = useWidth<HTMLDivElement>();
  const compact = width > 0 && width < 600;
  const graph = useMemo(() => composite.graph({ compact }), [compact]);
  const [auto, setAuto] = useState(true);

  // after a run ends, hold the outcome, then play the next scenario
  useEffect(() => {
    if (!ended || !auto) return;
    const t = setTimeout(() => { setI((x) => (x + 1) % SCENARIOS.length); pb.play(); }, 2600);
    return () => clearTimeout(t);
  }, [ended, auto, pb]);

  const entries = logs(run.trace);
  const current = entries[frame.logIndex];
  const linked = current?.node && LINKS[current.node];

  return (
    <div className="hero-visual card glow" ref={ref}>
      <div className="hero-visual-head">
        <h2><Icon name="play" size={12} /> Multi-agent pipeline example — autonomous-dev-loop</h2>
        <div className="stable-slot status-slot">
          {RUNS.map((r, k) => <span key={k} className="outcome stable-size measure-text" aria-hidden="true" data-measure={r.trace.outcome?.label} />)}
          <span className="running stable-size" aria-hidden="true"><i /> Running…</span>
          {frame.outcome
            ? <span className={`outcome tone-${frame.outcome.tone}`} role="status">{frame.outcome.label}</span>
            : <span className="running" role="status"><i /> Running…</span>}
        </div>
      </div>
      <Diagram graph={graph} frame={frame} orientation="LR" mini={compact} label="autonomous-dev-loop pipeline: issue, validator-first, code generation, tool-grounded review, loop-with-guard auto-fix, human gate" />
      <div className="stable-slot hero-caption">
        {CAPTIONS.map((entry, k) => (
          <div key={k} className="stable-size" aria-hidden="true">
            <span className="measure-text" data-measure={entry.text} />
            {entry.node && LINKS[entry.node] && <> — <span className="caption-link measure-text" data-measure={LINKS[entry.node]} /></>}
          </div>
        ))}
        <div aria-live="polite">
          {current ? current.text : 'An issue enters the loop.'}
          {linked && <> — <a href={href.pattern(linked)}>{linked}</a></>}
        </div>
      </div>
      <div className="stable-slot">
        {LABEL_STATES.map((vars, k) => (
          <div key={k} className="hero-labels stable-size" aria-hidden="true"><span>PR labels</span><StateChips vars={vars} /></div>
        ))}
        <div className="hero-labels"><span>PR labels</span><StateChips vars={frame.vars} /></div>
      </div>
      <div className="presets" role="group" aria-label="Pipeline scenario">
        {SCENARIOS.map((s, k) => (
          <button key={s.value} type="button" className={`chip ${k === i ? 'on' : ''}`} aria-pressed={k === i} onClick={() => { setAuto(false); setI(k); pb.play(); }}>{s.label}</button>
        ))}
        <button type="button" className="chip playback-toggle" onClick={pb.toggle} aria-label={pb.playing ? 'Pause' : 'Play'}>{pb.playing ? 'Pause' : 'Play'}</button>
      </div>
    </div>
  );
}
