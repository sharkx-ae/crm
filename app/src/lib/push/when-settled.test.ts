import { describe, expect, it } from 'vitest';
import { createSettled } from './when-settled.ts';

describe('createSettled', () => {
  const s = () => createSettled<string>((v) => v !== 'loading');

  it('answers at once when the value is already settled', async () => {
    const w = s();
    w.set('ready');
    expect(await w.wait()).toBe('ready');
  });

  it('holds a tap while the list is loading, and releases it when the list is ready', async () => {
    const w = s();
    w.set('loading');
    let got: string | null = null;
    const waiting = w.wait().then((v) => {
      got = v;
    });
    await Promise.resolve();
    expect(got).toBeNull();
    w.set('ready');
    await waiting;
    expect(got).toBe('ready');
  });

  it('releases every waiting tap, also when the list failed to load', async () => {
    const w = s();
    w.set('loading');
    const both = Promise.all([w.wait(), w.wait()]);
    w.set('error');
    expect(await both).toEqual(['error', 'error']);
  });
});
