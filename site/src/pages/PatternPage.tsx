import { useCallback, useEffect, useMemo, useState } from 'react';
import { catalog, readmeLoaders as loaders } from '../content';
import { BLOB, CATEGORY_LABEL, TREE, type Readme } from '../content/types';
import { changeMode, readUrl, type Mode } from '../engine/url';
import { SIMS } from '../patterns';
import { href, navigate, replaceSearch } from '../router';
import { Playground } from '../components/Playground';
import { Compare } from '../components/Compare';
import { StatusPill } from '../components/Pills';
import { PageHead } from '../components/Layout';
import { dashboardsFor } from '../dashboards';

const SECTION_ORDER = ['how-it-works', 'when-to-use', 'when-not-to-use', 'trade-offs', 'trade-offs-and-failure-modes', 'failure-modes'];

function useReadme(slug: string): Readme | null {
  const [doc, setDoc] = useState<{ slug: string; readme: Readme } | null>(null);
  useEffect(() => {
    let live = true;
    loaders[slug]?.().then((m) => live && setDoc({ slug, readme: m.default }));
    return () => { live = false; };
  }, [slug]);
  return doc?.slug === slug ? doc.readme : null;
}

export function PatternPage({ slug, search }: { slug: string; search: string }) {
  const entry = catalog.find((p) => p.slug === slug)!;
  const sim = SIMS[slug];
  const dashboards = dashboardsFor(entry.repos);
  const readme = useReadme(slug);
  // URL state is read once per pattern and mode; later changes only replace the query string
  const url = useMemo(() => readUrl(sim, search), [sim, search]);
  const mode = url.mode;
  const preset = url.saved ? undefined : (
    sim.comparePresets.find((p) => p.id === url.presetId) ?? sim.comparePresets[0]
  );
  const onUrl = useCallback((s: string) => replaceSearch(s), []);
  const idx = catalog.findIndex((p) => p.slug === slug);
  const prev = catalog[idx - 1];
  const next = catalog[idx + 1];

  useEffect(() => {
    document.title = `${entry.title} | agent-patterns`;
    document.querySelector('meta[name="description"]')?.setAttribute('content', entry.description);
  }, [entry]);

  const switchMode = (m: Mode) => {
    if (m === mode) return;
    // Each panel writes its latest shareable state without forcing a route re-render.
    navigate(href.pattern(slug, changeMode(sim, window.location.search, m)), { scroll: false });
  };

  const origin = readme?.sections.find((s) => s.id === 'where-it-came-from');
  useEffect(() => {
    if (origin && window.location.hash === `#${origin.id}`) {
      const el = document.getElementById(origin.id);
      if (el instanceof HTMLDetailsElement) {
        el.open = true;
        el.scrollIntoView();
      }
    }
  }, [origin]);
  const ordered = readme ? [
    ...SECTION_ORDER.map((id) => readme.sections.find((s) => s.id === id)).filter(Boolean),
    ...readme.sections.filter((s) => !SECTION_ORDER.includes(s.id) && s.id !== origin?.id),
  ] as Readme['sections'] : [];

  return (
    <>
    <PageHead eyebrow={`Pattern · ${CATEGORY_LABEL[entry.category]}`} title={slug} lede={<><strong>The problem: </strong><span dangerouslySetInnerHTML={{ __html: entry.problem }} /></>} />
    <div className="wrap wide">
      <header className="p-head">
        <div>
          <div className="p-meta">
            <span className={`pill cat-${entry.category}`}>{CATEGORY_LABEL[entry.category]}</span>
            <StatusPill status={entry.status} />
            {entry.offline && <span className="pill">impl runs offline</span>}
            {entry.hasTest && <span className="pill">impl.test.mjs</span>}
          </div>
        </div>
        <div className="modes" role="tablist" aria-label="Playground mode">
          <button type="button" role="tab" aria-selected={mode === 'explore'} aria-controls="playground" onClick={() => switchMode('explore')}>Explore</button>
          <button type="button" role="tab" aria-selected={mode === 'compare'} aria-controls="playground" onClick={() => switchMode('compare')}>Compare</button>
        </div>
      </header>

      <section className="provenance card" aria-label="Pattern provenance">
        <div className="provenance-evidence">
          <div>
            <h2>Evidence &amp; maturity</h2>
            <p><strong>{entry.status === 'production' ? 'Running in: ' : entry.status === 'prototype' ? 'Prototype validation: ' : 'Reference only: '}</strong><span dangerouslySetInnerHTML={{ __html: entry.runningIn }} /></p>
          </div>
          <a className="btn small" href={`${BLOB}/patterns/${slug}/impl.mjs`}>View implementation →</a>
        </div>
        {origin && (
          <details className="provenance-origin" id={origin.id}>
            <summary>{origin.title} · incidents &amp; decisions</summary>
            <div className="doc" dangerouslySetInnerHTML={{ __html: origin.html }} />
          </details>
        )}
      </section>

      <div id="playground" role="tabpanel" aria-label={mode === 'compare' ? 'Compare scenarios' : 'Explore'}>
        {mode === 'compare'
          ? <Compare key={`${slug}-c`} sim={sim} title={slug} initial={{ a: url.a, b: url.b, seedA: url.seedA, seedB: url.seedB }} initialPreset={preset} onUrl={onUrl} />
          : <Playground key={`${slug}-e`} sim={sim} title={slug} initialConfig={url.config} initialSeed={url.seed} onUrl={onUrl} />}
      </div>

      <div className="doc-layout">
        <aside className="toc" aria-label="On this page">
          <span className="eyebrow">On this page</span>
          <ol>
            {origin && <li><a href={`#${origin.id}`} onClick={() => { const el = document.getElementById(origin.id); if (el instanceof HTMLDetailsElement) el.open = true; }}>{origin.title}</a></li>}
            {ordered.map((s) => <li key={s.id}><a href={`#${s.id}`}>{s.title}</a></li>)}
            <li><a href="#implementation">Implementation</a></li>
          </ol>
        </aside>
        <article className="doc">
          {!readme && <p className="loading">Loading the README…</p>}
          {readme && <div className="intro" dangerouslySetInnerHTML={{ __html: readme.intro }} />}
          {ordered.map((s) => (
            <section key={s.id} aria-labelledby={s.id}>
              <h2 id={s.id}>{s.title}</h2>
              <div dangerouslySetInnerHTML={{ __html: s.html }} />
            </section>
          ))}
          <section className="impl-card card" aria-labelledby="implementation">
            <h2 id="implementation">Implementation</h2>
            {entry.status === 'production' && dashboards.length > 0 && (
              <p className="dash-links">Live dashboards of {dashboards.length === 1 ? 'this repo' : 'these repos'}: {dashboards.map((d, i) => <span key={d.url}>{i > 0 && ' · '}<a href={d.url}>{d.label} →</a></span>)}</p>
            )}
            <div className="impl-grid">
              <a className="impl-link" href={`${BLOB}/patterns/${slug}/README.md`} rel="noopener"><b>README.md</b><span>source of this page</span></a>
              <a className="impl-link" href={`${BLOB}/patterns/${slug}/impl.mjs`} rel="noopener"><b>impl.mjs</b><span>{entry.implLines} lines · {entry.offline ? 'runs offline' : 'calls the Claude API'}</span></a>
              {entry.hasTest && <a className="impl-link" href={`${BLOB}/patterns/${slug}/impl.test.mjs`} rel="noopener"><b>impl.test.mjs</b><span>node --test, no API key</span></a>}
              <a className="impl-link" href={`${TREE}/site/src/patterns/${slug}.ts`} rel="noopener"><b>simulation</b><span>the model behind this playground</span></a>
            </div>
            <pre><code>{entry.hasTest
              ? `node --test patterns/${slug}/impl.test.mjs`
              : entry.offline ? `node patterns/${slug}/impl.mjs` : `npm install @anthropic-ai/sdk\nexport ANTHROPIC_API_KEY=...\nnode patterns/${slug}/impl.mjs`}</code></pre>
            <p className="muted small">The playground is a deterministic model of the documented behavior: latencies, token counts and probabilities are simulated inputs, not measurements from the repositories above.</p>
          </section>
          <nav className="pager" aria-label="More patterns">
            {prev ? <a href={href.pattern(prev.slug)}><small>← Previous</small>{prev.slug}</a> : <span />}
            {next && <a className="next" href={href.pattern(next.slug)}><small>Next →</small>{next.slug}</a>}
          </nav>
        </article>
      </div>
    </div>
    </>
  );
}
