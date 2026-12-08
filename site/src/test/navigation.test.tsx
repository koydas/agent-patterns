import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { App } from '../App';
import { catalog } from '../content';
import { href } from '../router';

const setLocation = (url: string) => window.history.replaceState(null, '', url);

beforeEach(() => setLocation(href.home()));
afterEach(() => setLocation(href.home()));

it('opens the red-test comparison from the homepage and demonstrates opposite verdicts', async () => {
  render(<App />);
  const link = screen.getByRole('link', { name: /a test fails\. the ai approves/i });
  expect(link).toHaveAttribute('href', href.pattern('tool-grounded-review', '?mode=compare&preset=llm-vs-gate'));
  fireEvent.click(link);
  expect(await screen.findByRole('tab', { name: 'Compare' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('button', { name: 'LLM-only vs evidence gate' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('LLM-only review (unsafe baseline)')).toBeInTheDocument();
  expect(screen.getByText('Deterministic evidence gate')).toBeInTheDocument();

  const pause = screen.queryByRole('button', { name: 'Pause' });
  if (pause) fireEvent.click(pause);
  const time = screen.getByLabelText('Simulated time') as HTMLInputElement;
  act(() => { fireEvent.change(time, { target: { value: time.max } }); });
  const results = within(screen.getByRole('region', { name: 'Scenario outcomes' }));
  expect(results.getByText('APPROVED (model only)')).toBeInTheDocument();
  expect(results.getByText('REQUEST_CHANGES — model approval overridden')).toBeInTheDocument();
  expect(results.getByText('4.75 s simulated total')).toBeInTheDocument();
  expect(results.getByText('9.35 s simulated total')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(results.getAllByText('Awaiting outcome')).toHaveLength(2);
});

it('opens Compare with the latest Explore settings and seed, then takes Scenario A back to Explore', async () => {
  setLocation(href.pattern('loop-with-guard', '?seed=29'));
  render(<App />);
  expect(await screen.findByRole('tab', { name: 'Explore' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.change(screen.getByLabelText('Max rounds (cap)'), { target: { value: '2' } });
  fireEvent.click(screen.getByRole('tab', { name: 'Compare' }));
  expect(await screen.findByRole('tabpanel', { name: 'Compare scenarios' })).toBeInTheDocument();
  const caps = screen.getAllByLabelText('Max rounds (cap)') as HTMLInputElement[];
  expect(caps.map((input) => input.value)).toEqual(['2', '2']);
  const query = new URLSearchParams(window.location.search);
  expect(query.get('sa')).toBe('29');
  expect(query.get('sb')).toBe('29');

  fireEvent.change(caps[0], { target: { value: '4' } });
  fireEvent.click(screen.getByRole('tab', { name: 'Explore' }));
  expect(await screen.findByRole('tabpanel', { name: 'Explore' })).toBeInTheDocument();
  expect(screen.getByLabelText('Max rounds (cap)')).toHaveValue('4');
  expect(new URLSearchParams(window.location.search).get('seed')).toBe('29');
});

it('catalogues escalation-ladder as implemented in Autonomous Dev Loop', () => {
  const ladder = catalog.find(({ slug }) => slug === 'escalation-ladder');
  expect(ladder).toMatchObject({ status: 'production', repos: ['autonomous-dev-loop'] });
  expect(ladder?.runningInText).toMatch(/merged in PR #294/);
});

it('links each goal directly to a valid catalogued pattern', () => {
  render(<App />);
  const goals = within(screen.getByRole('region', { name: 'Find a pattern by goal' }));
  const links = goals.getAllByRole('link');
  expect(links).toHaveLength(6);
  for (const link of links) expect(catalog.some((entry) => href.pattern(entry.slug) === link.getAttribute('href'))).toBe(true);
  expect(goals.getByRole('link', { name: /prevent false approvals/i })).toHaveAttribute('href', href.pattern('tool-grounded-review'));
});

it('exposes real implementation evidence and the original incident before the playground', async () => {
  setLocation(href.pattern('tool-grounded-review'));
  render(<App />);
  const provenance = await screen.findByRole('region', { name: 'Pattern provenance' });
  const details = await within(provenance).findByText(/Where it came from · incidents & decisions/);
  const section = details.closest('details')!;
  expect(section.id).toBe('where-it-came-from');
  expect(within(provenance).getByRole('link', { name: /View implementation/ })).toHaveAttribute('href', expect.stringContaining('/patterns/tool-grounded-review/impl.mjs'));
  expect(section.querySelector('a[href*="0024-tool-evidence-for-pr-review"]')).not.toBeNull();
  expect(provenance.compareDocumentPosition(screen.getByRole('tabpanel', { name: 'Explore' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('does not invent incident provenance for a reference-only pattern', async () => {
  setLocation(href.pattern('fan-out'));
  render(<App />);
  const provenance = await screen.findByRole('region', { name: 'Pattern provenance' });
  await screen.findByRole('heading', { name: 'How it works' });
  expect(within(provenance).getByText('Reference only:')).toBeInTheDocument();
  expect(provenance.querySelector('details')).toBeNull();
});
