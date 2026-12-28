import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { faviconCache } from '../clients/favicon.ts';
import { auditStore } from './audit-store.ts';
import { contactStore } from './contact-store.ts';
import { hoursStore } from './hours-store.ts';
import { inboxStore } from './inbox-store.ts';
import { integrationsStore } from './integrations-store.ts';
import { leadStore } from './lead-store.ts';
import { numberFilter } from './number-filter.ts';
import { pipelineStore } from './pipeline-store.ts';
import { reportsStore } from './reports-store.ts';
import { stageStore } from './stage-store.ts';
import {
  clearForProjectChange,
  clearForSignOut,
  projectStoreNames,
  signOutStoreNames,
} from './store-registry.ts';
import { taskStore } from './task-store.ts';
import { ticketStore } from './ticket-store.ts';
import { userStore } from './user-store.ts';

// What is emptied through another store, so it is not on the list itself.
const THROUGH_ANOTHER = new Map([
  ['mediaCache', 'inboxStore'], // inboxStore.clear() empties the picture cache
  ['setupStore', 'integrationsStore'], // integrationsStore.clear() empties the half-edited field mapping
]);

// Every module-level `export const x = { ... clear ... }` in the data and clients folders is a store.
function storesWithClear(): string[] {
  const names: string[] = [];
  for (const dir of ['src/lib/data', 'src/lib/clients']) {
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
      const src = readFileSync(`${dir}/${file}`, 'utf8');
      for (const m of src.matchAll(/^export const (\w+) = \{([\s\S]*?)^\};/gm)) {
        if (/^\s*clear\b/m.test(m[2] ?? '')) names.push(m[1] as string);
      }
    }
  }
  return names;
}

describe('the list of stores that sign-out and a change of client project empty (M23-11)', () => {
  it('holds every store that has a clear(), except those emptied through another one', () => {
    const found = storesWithClear();
    expect(found.length).toBeGreaterThan(8); // the scan itself works
    const listed = new Set(signOutStoreNames());
    for (const name of found) {
      const via = THROUGH_ANOTHER.get(name);
      if (via) {
        expect(listed.has(via), `${name} is emptied through ${via}, which is not on the list`).toBe(
          true,
        );
      } else {
        expect(listed.has(name), `${name} has a clear() but is not in store-registry.ts`).toBe(
          true,
        );
      }
    }
  });

  it('empties the favicons at sign-out only, and every other store at both moments', () => {
    expect(signOutStoreNames()).toContain('faviconCache');
    expect(projectStoreNames()).not.toContain('faviconCache');
    for (const name of projectStoreNames()) expect(signOutStoreNames()).toContain(name);
  });

  it('the project provider reads the list and no longer clears stores one by one', () => {
    const src = readFileSync('src/lib/session/project-context.tsx', 'utf8');
    expect(src).toContain('clearForSignOut()');
    expect(src).toContain('clearForProjectChange()');
    expect(src).not.toMatch(
      /(leadStore|inboxStore|taskStore|reportsStore|pipelineStore)\.clear\(\)/,
    );
  });
});

// M23-46: the two functions must really call every store's own clear, in the right place. Reading the list is not enough:
// an entry that empties nothing, or the two swapped, passed every test before.
describe('what the two functions really empty (M23-46)', () => {
  const spies = () => ({
    lead: vi.spyOn(leadStore, 'clear'),
    inbox: vi.spyOn(inboxStore, 'clear'),
    task: vi.spyOn(taskStore, 'clear'),
    ticket: vi.spyOn(ticketStore, 'clear'),
    numberFilter: vi.spyOn(numberFilter, 'clear'),
    contact: vi.spyOn(contactStore, 'clear'),
    reports: vi.spyOn(reportsStore, 'clear'),
    pipeline: vi.spyOn(pipelineStore, 'clear'),
    user: vi.spyOn(userStore, 'clear'),
    stage: vi.spyOn(stageStore, 'clear'),
    hours: vi.spyOn(hoursStore, 'clear'),
    audit: vi.spyOn(auditStore, 'clear'),
    integrationsProject: vi.spyOn(integrationsStore, 'forProjectChange'),
    integrationsAll: vi.spyOn(integrationsStore, 'clear'),
    favicon: vi.spyOn(faviconCache, 'clear'),
  });
  afterEach(() => vi.restoreAllMocks());

  it('a change of client project empties every client project store, and keeps the favicons and the Connections choices', () => {
    const s = spies();
    clearForProjectChange();
    for (const key of [
      'lead',
      'inbox',
      'task',
      'ticket',
      'numberFilter',
      'contact',
      'reports',
      'pipeline',
      'user',
      'stage',
      'hours',
      'audit',
      'integrationsProject',
    ] as const)
      expect(s[key], key).toHaveBeenCalledTimes(1);
    expect(s.favicon).not.toHaveBeenCalled();
    expect(s.integrationsAll).not.toHaveBeenCalled();
  });

  it('sign-out empties all of them, the favicons and the Connections choices too', () => {
    const s = spies();
    clearForSignOut();
    for (const [key, spy] of Object.entries(s)) expect(spy, key).toHaveBeenCalled();
  });
});
