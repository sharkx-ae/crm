import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { once } from './once.ts';

it('a second fast tap in a sheet does nothing, and the next opening works again', () => {
  const back = vi.fn();
  const first = once();
  first(back);
  first(back);
  expect(back).toHaveBeenCalledTimes(1);
  once()(back);
  expect(back).toHaveBeenCalledTimes(2);
});

it.each(['pipeline-move.tsx', 'pipeline-filters.tsx'])('%s goes back once (R-P5)', (file) => {
  const src = readFileSync(`src/app/${file}`, 'utf8');
  expect(src).toContain('const [close] = useState(once)');
  expect(src).toMatch(/close\(\(\) => \{[^}]*router\.back\(\);/);
  expect(src.match(/router\.back\(\)/g)).toHaveLength(1);
});

it.each(['hours-time.tsx', 'hours-zone.tsx'])('%s goes back once per opening', (file) => {
  const src = readFileSync(`src/app/${file}`, 'utf8');
  expect(src).toContain('useState(once)');
  expect(src).toMatch(/close\(\(\) => \{\s*target\.onPick\(\w+\);\s*router\.back\(\);\s*\}\)/);
  expect(src.match(/router\.back\(\)/g)).toHaveLength(1);
});
