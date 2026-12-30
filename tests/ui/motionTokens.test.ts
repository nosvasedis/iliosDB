import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { cssEase, DURATION, EASE } from '../../components/ui/motion';

it('keeps the curves of CSS and JavaScript equal', () => {
  const css = readFileSync('index.css', 'utf8');
  for (const name of Object.keys(EASE) as Array<keyof typeof EASE>) {
    expect(css).toContain(`--ease-${name}: ${cssEase(name)};`);
  }
});

it('leaves faster than it arrives', () => {
  expect(DURATION.leave).toBeLessThan(DURATION.glide);
  expect(DURATION.leave).toBeLessThan(DURATION.settle);
});
