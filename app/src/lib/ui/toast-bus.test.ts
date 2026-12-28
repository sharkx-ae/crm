import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { toastBus } from './toast-bus.ts';

describe('the toast at sign-out (M23-15)', () => {
  it('empties the host that is registered, and nothing once it has let go', () => {
    const close = vi.fn();
    const off = toastBus.register(close);
    toastBus.clear();
    expect(close).toHaveBeenCalledTimes(1);
    off();
    toastBus.clear();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('a newer host is not unregistered by an older one letting go', () => {
    const [a, b] = [vi.fn(), vi.fn()];
    const offA = toastBus.register(a);
    const offB = toastBus.register(b);
    offA();
    toastBus.clear();
    expect(b).toHaveBeenCalledTimes(1);
    offB();
  });

  it('the host registers, and sign-out clears it', () => {
    expect(readFileSync('src/components/ui/toast.tsx', 'utf8')).toContain('toastBus.register(');
    expect(readFileSync('src/lib/data/store-registry.ts', 'utf8')).toMatch(
      /clearForSignOut[\s\S]*toastBus\.clear\(\)/,
    );
  });
});
