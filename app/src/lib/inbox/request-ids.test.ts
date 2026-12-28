import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { messageRequestIds } from './request-ids.ts';

const counter = () => {
  let n = 0;
  return () => `id-${++n}`;
};

describe('the id of a chat reply (M23-45)', () => {
  it('stays the same while the same message is tried again', () => {
    const ids = messageRequestIds(counter());
    const first = ids.idFor(['c1', 'hello', '']);
    expect(ids.idFor(['c1', 'hello', ''])).toBe(first);
  });

  it('is new when the text was corrected after a failed send, so the api does not keep the first text', () => {
    const ids = messageRequestIds(counter());
    const first = ids.idFor(['c1', 'helo', '']);
    expect(ids.idFor(['c1', 'hello', ''])).not.toBe(first);
  });

  it('is new when a file was removed or changed after a failed send, and for another chat', () => {
    const ids = messageRequestIds(counter());
    const withFile = ids.idFor(['c1', 'look', 'file:///a.png']);
    const textOnly = ids.idFor(['c1', 'look', '']);
    expect(textOnly).not.toBe(withFile);
    expect(ids.idFor(['c2', 'look', ''])).not.toBe(textOnly);
  });

  it('is new after a send worked, and when another file was picked', () => {
    const ids = messageRequestIds(counter());
    const a = ids.idFor(['c1', 'a', '']);
    ids.sent();
    const b = ids.idFor(['c1', 'a', '']);
    expect(b).not.toBe(a);
    ids.fresh();
    expect(ids.idFor(['c1', 'a', ''])).not.toBe(b);
  });

  it('the composer asks it for every attempt instead of keeping one id', () => {
    const src = readFileSync('src/components/inbox/composer.tsx', 'utf8');
    expect(src).toContain('messageRequestIds(');
    expect(src).toContain('.idFor(');
    expect(src).not.toMatch(/requestId\.current/);
  });
});
