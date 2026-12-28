import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Choice } from '../../contracts/functions.ts';
import type { HubCard } from '../../contracts/hub.ts';
import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import {
  accountsIn,
  answerLost,
  canSave,
  choiceDirty,
  formsIn,
  formsSavedText,
  isGone,
  MAX_PICKED,
  mappingChanged,
  markSaved,
  needsFormCount,
  needsSearch,
  overLimit,
  problemDetail,
  readMapping,
  savedForms,
  searchForms,
  setupEntry,
  stageOf,
  stepLabel,
  stepsOf,
  toggleAll,
  toggleForm,
  validCustomer,
  wordsOf,
} from './setup.ts';

const form = (id: string, label = id, saved?: boolean): Choice => ({
  id,
  label,
  kind: 'form',
  ...(saved === undefined ? {} : { saved }),
});
const page = (id: string): Choice => ({ id, label: `Page ${id}`, kind: 'page' });

describe('the steps', () => {
  it("counts the web's stages, the sign-in done on the web being the first", () => {
    expect(stepsOf('meta')).toHaveLength(4);
    expect(stepsOf('snapchat')).toHaveLength(4);
    expect(stepsOf('google')).toHaveLength(3);
    expect(stepLabel('meta', 'account')).toBe('Step 2 of 4');
    expect(stepLabel('tiktok', 'forms')).toBe('Step 3 of 4');
    expect(stepLabel('linkedin', 'fields')).toBe('Step 4 of 4');
    expect(stepLabel('google', 'customer')).toBe('Step 2 of 3');
    expect(stepLabel('google', 'webhook')).toBe('Step 2 of 3');
    expect(stepLabel('google', 'fields')).toBe('Step 3 of 3');
  });
});

describe('which part of the choose step it is', () => {
  it("follows the api's stage, and otherwise the forms listed", () => {
    expect(stageOf({ choices: [page('1')], stage: 'account' })).toBe('account');
    expect(stageOf({ choices: [page('1'), form('f')], stage: 'forms' })).toBe('forms');
    expect(stageOf({ choices: [page('1')] })).toBe('account');
    expect(stageOf({ choices: [page('1'), form('f')] })).toBe('forms');
    // A connected Page with no forms is still the forms stage when the api says so.
    expect(stageOf({ choices: [page('1')], stage: 'forms' })).toBe('forms');
  });

  it("splits the accounts from the forms, by the platform's own kind", () => {
    const list: Choice[] = [page('p'), { id: 'a', label: 'Ad', kind: 'account' }, form('f')];
    expect(accountsIn(list, 'meta').map((c) => c.id)).toEqual(['p']);
    expect(accountsIn(list, 'tiktok').map((c) => c.id)).toEqual(['a']);
    expect(formsIn(list).map((c) => c.id)).toEqual(['f']);
  });
});

describe('choosing forms', () => {
  const forms = [form('a', 'Spring', true), form('b', 'Summer'), form('c', 'Autumn')];

  it('brings back the saved forms ticked and never takes one away', () => {
    expect(savedForms(forms)).toEqual(['a']);
    expect(toggleForm(['a'], forms[0] as Choice)).toEqual(['a']);
    expect(toggleForm(['a'], forms[1] as Choice)).toEqual(['a', 'b']);
    expect(toggleForm(['a', 'b'], forms[1] as Choice)).toEqual(['a']);
  });

  it('selects all, and a second tap leaves only what was saved', () => {
    expect(toggleAll(['a'], forms)).toEqual(['a', 'b', 'c']);
    expect(toggleAll(['a', 'b', 'c'], forms)).toEqual(['a']);
    expect(toggleAll([], [])).toEqual([]);
  });

  it('offers search above ten forms, and finds by part of a name in any case', () => {
    expect(needsSearch(Array.from({ length: 10 }, (_, i) => form(String(i))))).toBe(false);
    expect(needsSearch(Array.from({ length: 11 }, (_, i) => form(String(i))))).toBe(true);
    expect(searchForms(forms, ' SUM ').map((f) => f.id)).toEqual(['b']);
    expect(searchForms(forms, '').length).toBe(3);
  });

  it('saves only with 1 to 50 choices', () => {
    expect(canSave([])).toBe(false);
    expect(canSave(['a'])).toBe(true);
    expect(canSave(Array.from({ length: 50 }, (_, i) => String(i)))).toBe(true);
    expect(canSave(Array.from({ length: 51 }, (_, i) => String(i)))).toBe(false);
  });

  it('says one form or many', () => {
    expect(formsSavedText(1)).toBe('1 form saved');
    expect(formsSavedText(3)).toBe('3 forms saved');
  });

  it('has words for every platform with two parts', () => {
    expect(wordsOf('meta').heading).toBe('Choose the Facebook Page');
    expect(wordsOf('tiktok').heading).toBe('Choose the TikTok ad account');
    expect(wordsOf('linkedin').noForms).toContain('lead gen forms');
    expect(wordsOf('snapchat').from('Acme')).toBe('From the ad account Acme');
    expect(wordsOf('meta').from('Skyline')).toBe('From the Page Skyline');
  });
});

describe('the Google customer id', () => {
  it('is 10 digits, with or without dashes and spaces', () => {
    expect(validCustomer('123-456-7890')).toBe(true);
    expect(validCustomer('1234567890')).toBe(true);
    expect(validCustomer(' 123 456 7890 ')).toBe(true);
    expect(validCustomer('123-456-789')).toBe(false);
    expect(validCustomer('12345678901')).toBe(false);
    expect(validCustomer('abcdefghij')).toBe(false);
    expect(validCustomer('')).toBe(false);
  });
});

describe('the fields', () => {
  it('reads an unknown target as a custom field, as the web does', () => {
    expect(readMapping({ Name: 'name', Budget: 'something-new' })).toEqual({
      Name: 'name',
      Budget: 'custom',
    });
  });

  it('knows when nothing changed (a question with no entry is custom)', () => {
    expect(mappingChanged({ A: 'custom' }, {})).toBe(false);
    expect(mappingChanged({ A: 'name' }, { A: 'name' })).toBe(false);
    expect(mappingChanged({ A: 'name' }, { A: 'phone' })).toBe(true);
    expect(mappingChanged({}, { B: 'ignore' })).toBe(true);
  });
});

describe('more forms picked than the api takes (M23-31)', () => {
  it('says so only above the limit', () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => String(i));
    expect(overLimit(ids(MAX_PICKED))).toBe(false);
    expect(overLimit(ids(MAX_PICKED + 1))).toBe(true);
    expect(canSave(ids(MAX_PICKED + 1))).toBe(false);
  });

  it('the choose screen tells the person why Save is off', () => {
    expect(readFileSync('src/app/setup-choose.tsx', 'utf8')).toContain(
      'integrations.source.tooMany',
    );
  });
});

const card = (over: Partial<HubCard> = {}): HubCard => ({
  platform: 'meta',
  release: 'live',
  status: 'connected',
  accountLabel: 'Skyline',
  lastDataAt: null,
  note: null,
  connectEnabled: true,
  reasonKey: null,
  ...over,
});

describe('the way in for a connection signed in on the web', () => {
  it('offers Change with forms connected, Continue with none', () => {
    expect(setupEntry(card(), 2)).toEqual({ platform: 'meta', kind: 'change', linkAndKey: false });
    expect(setupEntry(card(), 0)?.kind).toBe('continue');
    expect(setupEntry(card(), null)?.kind).toBe('change');
    expect(setupEntry(card({ status: 'needs_attention', platform: 'snapchat' }), 1)?.kind).toBe(
      'change',
    );
  });

  it('offers nothing for one that is not connected, broken, switched off or has no sign-in', () => {
    expect(setupEntry(card({ status: 'not_connected' }), 0)).toBeNull();
    expect(setupEntry(card({ status: 'broken' }), 2)).toBeNull();
    expect(setupEntry(card({ connectEnabled: false }), 2)).toBeNull();
    for (const platform of ['website', 'csv', 'whatsapp'] as const)
      expect(setupEntry(card({ platform }), 0), platform).toBeNull();
  });

  it("reads Google's customer ID from the account line, not the forms", () => {
    const google = (accountLabel: string | null) =>
      setupEntry(card({ platform: 'google', accountLabel }), null);
    expect(google('ads@example.test')).toMatchObject({ kind: 'continue', linkAndKey: false });
    expect(google(null)?.kind).toBe('continue');
    expect(google('ads@example.test · 1234567890')).toMatchObject({
      kind: 'change',
      linkAndKey: true,
    });
  });

  it('asks for the forms only where they decide', () => {
    expect(needsFormCount(card())).toBe(true);
    expect(needsFormCount(card({ platform: 'google' }))).toBe(false);
    expect(needsFormCount(card({ status: 'not_connected' }))).toBe(false);
    expect(needsFormCount(card({ platform: 'csv' }))).toBe(false);
  });
});

describe('leaving and losing answers', () => {
  const list: Choice[] = [form('a', 'A', true), form('b')];

  it('is dirty only when the ticks differ from what is saved', () => {
    expect(choiceDirty(list, ['a'])).toBe(false);
    expect(choiceDirty(list, ['a', 'b'])).toBe(true);
    expect(choiceDirty(list, [])).toBe(true);
    expect(choiceDirty([page('p')], [])).toBe(false);
    expect(choiceDirty([page('p')], ['p'])).toBe(true);
    expect(choiceDirty(markSaved(list, ['b']), ['a', 'b'])).toBe(false);
  });

  it('knows a lost answer and a thing that is gone from a refusal', () => {
    const lost = new ApiError('INTERNAL', 0, { kind: 'network' });
    const refused = new ApiError('VALIDATION', 422, { details: { reason: 'choose_one_page' } });
    const gone = new ApiError('NOT_FOUND', 404);
    expect([lost, refused, gone].map(answerLost)).toEqual([true, false, false]);
    expect([lost, refused, gone].map(isGone)).toEqual([false, false, true]);
  });

  it("says the platform's reason, a lost connection or a refusal in words", () => {
    const network = new ApiError('INTERNAL', 0, { kind: 'network' });
    expect(problemDetail(network)).toBe(t('states.error.network'));
    expect(problemDetail(new ApiError('FORBIDDEN', 403))).toBe(t('states.error.forbidden'));
    const expired = new ApiError('VALIDATION', 422, { details: { reason: 'signin_expired' } });
    expect(problemDetail(expired)).toBe(t('integrations.reason.signin_expired'));
  });

  it('never tells a failed save that something could not be loaded', () => {
    for (const error of [
      new ApiError('INTERNAL', 500),
      new ApiError('INTERNAL', 200, { kind: 'contract' }),
      new ApiError('RATE_LIMITED', 429),
      new Error('x'),
    ])
      expect(problemDetail(error)).toBe(t('integrations.source.error.generic'));
    for (const platform of ['meta', 'tiktok', 'linkedin', 'snapchat'] as const) {
      const w = wordsOf(platform);
      expect(`${w.saveFirst} ${w.saveForms}`).not.toMatch(/could not load/);
    }
  });
});

describe('the setup screens', () => {
  const screen = (name: string) => readFileSync(`src/app/${name}.tsx`, 'utf8');

  it('belong to the client project they were opened for, and hand it on', () => {
    for (const name of ['setup-choose', 'setup-fields', 'setup-webhook']) {
      expect(screen(name), name).toContain('<SetupGate wanted={wanted}>');
      expect(screen(name), name).not.toMatch(/params: \{ platform(: 'google')? \}/);
    }
  });

  it('keeps the Google key in the screen only: no store and no parameter', () => {
    expect(screen('setup-webhook')).not.toMatch(/Store\b|params: \{[^}]*key/);
  });
});
