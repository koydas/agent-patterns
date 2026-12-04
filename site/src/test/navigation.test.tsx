import { act, fireEvent, render, screen } from '@testing-library/react';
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
  expect(screen.getAllByText(/APPROVED \(model only\)/).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/REQUEST_CHANGES/).length).toBeGreaterThan(0);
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
