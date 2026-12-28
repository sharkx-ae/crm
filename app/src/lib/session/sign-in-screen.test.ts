import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = readFileSync('src/app/sign-in.tsx', 'utf8');

describe('the sign-in screen sends once per tap (M23-26)', () => {
  it('stops a second submit (the keyboard Go key twice) before the first has drawn its busy state', () => {
    // A ref, not the `busy` state: two Go presses can arrive before the screen has drawn `busy`.
    expect(src).toMatch(/const working = useRef\(false\)/);
    expect(src.match(/if \(working\.current\) return/g)?.length).toBeGreaterThanOrEqual(2); // submit and dev
    expect(src.match(/working\.current = false/g)?.length).toBeGreaterThanOrEqual(2);
  });
});
