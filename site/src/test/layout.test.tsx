import { fireEvent, render, screen, within } from '@testing-library/react';
import { HeroPipeline } from '../components/HeroPipeline';
import { Featured } from '../components/Featured';

it('keeps homepage sizing candidates identical for all scenario selections', () => {
  const { container } = render(<HeroPipeline />);
  const signature = () => Array.from(container.querySelectorAll('.stable-size')).map(el => el.outerHTML);
  const before = signature();
  expect(before.length).toBeGreaterThan(0);
  const scenarios = within(screen.getByRole('group', { name: 'Pipeline scenario' }));
  for (const label of ['Approved first time', 'Red test → auto-fix', 'Fix attempts exhausted', 'Under-specified issue']) {
    fireEvent.click(scenarios.getByRole('button', { name: label }));
    expect(signature()).toEqual(before);
    expect(container.querySelectorAll('.stable-size:not([aria-hidden="true"])')).toHaveLength(0);
  }
});

it('keeps caption sizing candidates across the featured walkthrough and reset', () => {
  const { container } = render(<Featured />);
  const signature = () => Array.from(container.querySelectorAll('.featured-caption [data-measure]')).map(el => el.getAttribute('data-measure'));
  const before = signature();
  expect(before).toContain('Press Play or Next step.');
  for (let i = 0; i < 12; i++) {
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    expect(signature()).toEqual(before);
  }
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(signature()).toEqual(before);
});
