import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { inboxChatsPage, inboxSummary, inboxThreadPage } from '../../../src/contracts/inbox.ts';
import { FIXTURE } from '../../e2e/support/fixtures.ts';

const dir = dirname(fileURLToPath(import.meta.url));

describe('inbox fixtures', () => {
  it('summary.json matches inboxSummary', () => {
    const raw = JSON.parse(readFileSync(join(dir, 'summary.json'), 'utf8'));
    expect(() => inboxSummary.parse(raw)).not.toThrow();
  });

  it('chats.json matches inboxChatsPage', () => {
    const raw = JSON.parse(readFileSync(join(dir, 'chats.json'), 'utf8'));
    expect(() => inboxChatsPage.parse(raw)).not.toThrow();
  });

  it('e2e inbox thread fixtures match inboxThreadPage (valid message UUIDs)', () => {
    expect(() =>
      inboxThreadPage.parse({
        messages: FIXTURE.inbox.threadNewest,
        nextCursor: 'older',
      }),
    ).not.toThrow();
    expect(() =>
      inboxThreadPage.parse({
        messages: FIXTURE.inbox.threadOlder,
        nextCursor: null,
      }),
    ).not.toThrow();
  });
});
