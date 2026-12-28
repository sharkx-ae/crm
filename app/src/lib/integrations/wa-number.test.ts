import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { WaNumber } from '../../contracts/whatsapp.ts';
import { findNumber, numberLine } from './wa-number.ts';

const n = (id: string, label: string | null, phoneE164: string) =>
  ({ id, label, phoneE164 }) as WaNumber;
const list = [n('a', 'Sales line', '+971500000100'), n('b', null, '+971500000222')];

describe('a WhatsApp number looked up by its id (M23-13)', () => {
  it('finds it, and says nothing for an id that is no longer there', () => {
    expect(findNumber(list, 'a')?.id).toBe('a');
    expect(findNumber(list, 'zzz')).toBeNull();
  });

  it('names it by label with the last four digits, or by the number when it has no label', () => {
    expect(numberLine(list[0] as WaNumber)).toEqual({ label: 'Sales line', last4: '0100' });
    expect(numberLine(list[1] as WaNumber)).toEqual({ label: '+971500000222', last4: '0222' });
  });
});

describe('no name or number goes through the navigation (M23-13)', () => {
  const read = (p: string) => readFileSync(p, 'utf8');
  it('the connector screen passes ids only', () => {
    const src = read('src/app/integrations/[platform].tsx');
    expect(src).not.toMatch(/\blast4\s*:/);
    expect(src).not.toMatch(/\blabel\s*:\s*(label|numberName)/);
  });

  it('the two sheets read the number from the api by its id, not from the address', () => {
    for (const file of ['src/app/integration-disconnect.tsx', 'src/app/number-delete.tsx']) {
      const src = read(file);
      expect(src, file).toContain('useWaNumber(');
      expect(src, file).not.toMatch(/label\??:\s*string|last4\??:\s*string/);
    }
  });
});
