import { expect } from 'vitest';

// F10a S3 / F4b §4.5: names a response for the client role never contains, at any depth.
export const CLIENT_FORBIDDEN = [
  'ownerId',
  'ownerName',
  'stageId',
  'stage',
  'notes',
  'events',
  'timeline',
  'tasks',
  'isTest',
  'owners',
  'whatsappState',
] as const;

/** R16: a lead response also carries who owns the lead, who could, and its tasks. */
const LEAD_WORK: readonly string[] = ['ownerId', 'ownerName', 'owners', 'tasks'];

export function expectClientSafe(body: string, opts: { leadWork?: boolean } = {}): void {
  for (const key of CLIENT_FORBIDDEN) {
    if (opts.leadWork && LEAD_WORK.includes(key)) continue;
    expect(body, key).not.toContain(`"${key}"`);
  }
}
