import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { errorStatus, healthState, leadStatus, role, source } from '../../contracts/common.ts';
import { CLIENT_MODULES, MESSAGE_MODULES } from './request.ts';
import { routing } from './routing.ts';

type Catalog = { [key: string]: string | Catalog };
const read = (locale: string, m: string) =>
  JSON.parse(readFileSync(join('messages', locale, `${m}.json`), 'utf8')) as Catalog;
const en = (m: string) => read('en', m);

const leaves = (node: Catalog, prefix = ''): [string, string][] =>
  Object.entries(node).flatMap(([k, v]) =>
    typeof v === 'string'
      ? [[`${prefix}${k}`, v] as [string, string]]
      : leaves(v, `${prefix}${k}.`),
  );
const allEnglish = () => MESSAGE_MODULES.flatMap((m) => leaves(en(m), `${m}.`));

describe('message catalogs', () => {
  it('has an English file for every registered module', () => {
    const files = readdirSync(join('messages', 'en')).map((f) => f.replace(/\.json$/, ''));
    for (const m of MESSAGE_MODULES) expect(files, m).toContain(m);
  });

  it('registers every English file, and the browser modules are a subset', () => {
    const files = readdirSync(join('messages', 'en')).map((f) => f.replace(/\.json$/, ''));
    for (const f of files) expect(MESSAGE_MODULES as readonly string[], f).toContain(f);
    for (const m of CLIENT_MODULES) expect(MESSAGE_MODULES as readonly string[], m).toContain(m);
  });

  it('errors.json has a message for every code in CONTRACTS §7', () => {
    const errors = en('errors');
    for (const code of Object.keys(errorStatus)) {
      expect(typeof errors[code], code).toBe('string');
    }
  });

  it('common.json names every status, source, role and health state of the contracts', () => {
    const common = en('common') as Record<string, Catalog>;
    const keys = (o: Catalog | undefined) => Object.keys(o ?? {}).sort();
    expect(keys(common.status)).toEqual([...leadStatus.options].sort());
    expect(keys(common.source)).toEqual([...source.options].sort());
    expect(keys(common.role)).toEqual([...role.options].sort());
    expect(keys(common.health)).toEqual([...healthState.options].sort());
  });

  it('keeps the naming rule: SHARKX in headlines, SharkX in body copy, sharkx only inside sharkx.ae', () => {
    for (const [key, text] of allEnglish()) {
      expect(text, key).not.toMatch(/\bsharkx\b(?!\.ae)/);
      expect(text, key).not.toMatch(/\bSharkx\b|\bShark X\b|\bShark-X\b/);
      expect(text, key).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u); // no emoji in UI copy
    }
  });

  it('follows the YAN CRM voice and product-name rules (R3 §7.5 and §12)', () => {
    // Only the legal bridging sentences may name SHARKX CRM as how the portal appears on the ad platforms.
    const bridgingKeys = new Set([
      'legal.privacy.sections.who.p4',
      'legal.terms.sections.agreement.p3',
      'legal.home.connections.p',
    ]);
    const banned = /\b(synergies|next-gen|ultimate|omnichannel|all-in-one)\b|360°/i;
    for (const [key, text] of allEnglish()) {
      expect(text, key).not.toContain('!');
      expect(text, key).not.toMatch(banned);
      if (!bridgingKeys.has(key)) {
        expect(text, key).not.toMatch(/\b(SHARKX|SharkX) CRM\b/);
      }
    }
  });

  it('names the tenant a client project and keeps client for a person (R6)', () => {
    const shell = en('shell') as { nav: Catalog; switcher: Catalog };
    const projects = en('projects') as {
      home: Catalog;
      create: Catalog;
      delete: Catalog;
      edit: Catalog;
    };
    const audit = en('audit') as { actions: { project: Catalog } };
    expect(shell.nav?.clients).toBe('Client projects');
    expect(shell.switcher?.allClients).toBe('All client projects');
    expect(shell.switcher?.noClients).toBe('No client projects yet');
    expect(shell.switcher?.addClient).toBe('New client project');
    expect(shell.switcher?.clientDashboard).toBe('Client dashboard');
    expect(projects.home?.search).toBe('Find a client project');
    expect(projects.home?.tableLabel).toBe('Client projects');
    expect((projects.home?.col as Catalog | undefined)?.client).toBe('Client project');
    expect(projects.home?.emptyTitle).toBe('No client projects yet');
    expect(projects.home?.emptyBody).toBe('Create your first client project to start.');
    expect(projects.create?.button).toBe('New client project');
    expect(projects.create?.title).toBe('New client project');
    expect(projects.create?.submit).toBe('Create project');
    expect(projects.create?.description).toBe(
      'Creates an isolated workspace with the default pipeline. Optionally invites the first client user.',
    );
    expect(projects.delete?.title).toBe('Delete {name}?');
    expect(projects.delete?.confirm).toBe('Delete project');
    expect(projects.delete?.removes).toContain('This client project, its leads');
    expect(projects.delete?.removes).toContain('its client users');
    expect(projects.edit?.conflict).toBe('Another client project already has this name.');
    expect(audit.actions?.project?.created).toBe('Created a client project');
    expect(shell.nav?.clients).not.toBe('Clients');
    expect(projects.create?.button).not.toBe('Add client');
  });

  it('only translates keys that exist in English', () => {
    for (const locale of routing.locales.filter((l) => l !== 'en')) {
      for (const f of readdirSync(join('messages', locale))) {
        const m = f.replace(/\.json$/, '');
        const known = new Set(leaves(en(m)).map(([k]) => k));
        for (const [k] of leaves(read(locale, m)))
          expect(known, `${locale}/${m}: ${k}`).toContain(k);
      }
    }
  });
});
