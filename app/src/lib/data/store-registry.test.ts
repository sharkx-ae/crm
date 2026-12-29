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
      for (const m of src.matchAll(/^export const (\w+)(?:: [^=]+)? = \{([\s\S]*?)^\};/gm)) {
        if (/^\s*clear\b/m.test(m[2] ?? '')) names.push(m[1] as string);
      }
    }
  }
  return names;
}

// What else is kept in memory outside a component, and why no list has to empty it.
const KEPT_ON_PURPOSE = new Map([
  ['src/lib/env.ts', 'the settings of the build'],
  ['src/lib/inbox/thread-days.ts', 'date formatters'],
  ['src/lib/push/device.ts', 'the loaded notifications module'],
  ['src/lib/push/push-state.ts', "this phone's own push token; sign-out takes it off the api"],
  ['src/lib/session/secure-token-store.ts', 'the session itself; the session provider clears it'],
  ['src/lib/ui/toast-bus.ts', 'the way to close a message; clearForSignOut calls it'],
]);

/** Module-level state: a `let`, an empty list, map or set, an object that is written to, or something a `create...` made. */
function stateIn(src: string): string[] {
  const names = [
    ...src.matchAll(/^(?:export )?let (\w+)/gm),
    ...src.matchAll(
      /^(?:export )?const (\w+)[^=\n]*= (?:new (?:Map|Set|WeakMap)(?:<.*>)?\(\)|\[\]|\{\});?$/gm,
    ),
    ...src.matchAll(
      /^(?:export )?const (\w+)[^=\n]*= create(?!Signal|Context|Translator|SecureTokenStore)\w+(?:<.*>)?\(/gm,
    ),
    ...[...src.matchAll(/^(?:export )?const (\w+)[^=\n]*= \{/gm)].filter(({ 1: name }) =>
      new RegExp(`^\\s+${name}\\.\\w+ = `, 'm').test(src),
    ),
  ].map((m) => m[1] as string);
  return names.filter((n) => n !== 'listeners'); // who follows a store, not what is in it
}
const sources = () =>
  readdirSync('src', { recursive: true, encoding: 'utf8' })
    .map((f) => `src/${f.replaceAll('\\', '/')}`)
    .filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.test.ts') && !f.includes('/testing/'));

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

  it('nothing else keeps something in memory without being on a list (M23-46)', () => {
    const emptied = new Set([...signOutStoreNames(), ...THROUGH_ANOTHER.keys()]);
    const found = sources().filter((f) => stateIn(readFileSync(f, 'utf8')).length > 0);
    expect(found.length).toBeGreaterThan(15); // the scan itself works
    for (const file of found) {
      if (KEPT_ON_PURPOSE.has(file)) continue;
      const stores = [...readFileSync(file, 'utf8').matchAll(/^export const (\w+)/gm)];
      expect(
        stores.some((m) => emptied.has(m[1] as string)),
        `${file} keeps ${stateIn(readFileSync(file, 'utf8')).join(', ')} in memory: add its store to store-registry.ts, or say here why it may stay`,
      ).toBe(true);
    }
    for (const file of KEPT_ON_PURPOSE.keys()) expect(found, file).toContain(file);
  });

  it.each([
    'export const leadNames: Store = {\n  names: [],\n};\nconst add = () => {\n  leadNames.names = [];\n};',
    'const names: string[] = [];',
    'const byId = new Map<string, Lead>();',
    'let last: Lead | null = null;',
    'export const names = createStore<string[]>([]);',
  ])('sees a store written as %j', (src) => {
    expect(stateIn(src)).toHaveLength(1);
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
