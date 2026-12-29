import { describe, expect, it } from 'vitest';
import { latestGate } from './latest-gate.ts';

describe('latestGate', () => {
  it('lets only the newest request land, whatever order the answers arrive in', () => {
    const gate = latestGate();
    const first = gate.next();
    const second = gate.next();
    expect(gate.isLatest(first)).toBe(false);
    expect(gate.isLatest(second)).toBe(true);
    const third = gate.next();
    expect(gate.isLatest(second)).toBe(false);
    expect(gate.isLatest(third)).toBe(true);
  });
});
