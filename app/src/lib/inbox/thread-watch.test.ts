import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { incomingCount, THREAD_POLL_MS } from './thread-watch.ts';

describe('thread watching (M23-22)', () => {
  it('counts the customer messages only', () => {
    expect(incomingCount([{ origin: 'customer' }, { origin: 'crm' }, { origin: 'customer' }])).toBe(
      2,
    );
    expect(incomingCount([])).toBe(0);
  });

  it('looks again every ten seconds', () => {
    expect(THREAD_POLL_MS).toBe(10_000);
  });
});

describe('the chat screen', () => {
  const src = readFileSync('src/app/chat/[id].tsx', 'utf8');

  it('looks again while it is in front, with the shared poll', () => {
    expect(src).toContain('usePoll(');
    expect(src).toContain('THREAD_POLL_MS');
  });

  it('marks the chat as read again when a new customer message arrives', () => {
    expect(src).toContain('incomingCount(');
    expect(src).toMatch(/\[loaded, incoming,/);
  });
});
