import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Choice } from '../../contracts/functions.ts';
import {
  accountsIn,
  canSave,
  formsIn,
  formsSavedText,
  MAX_PICKED,
  mappingChanged,
  needsSearch,
  overLimit,
  readMapping,
  savedForms,
  searchForms,
  stageOf,
  stepAfter,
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
  it('count three screens for every platform, in the web order', () => {
    expect(stepsOf('meta')).toEqual(['account', 'forms', 'fields']);
    expect(stepsOf('snapchat')).toEqual(['account', 'forms', 'fields']);
    expect(stepsOf('google')).toEqual(['customer', 'webhook', 'fields']);
  });

  it('say "Step n of total" and know what comes next', () => {
    expect(stepLabel('meta', 'forms')).toBe('Step 2 of 3');
    expect(stepLabel('google', 'webhook')).toBe('Step 2 of 3');
    expect(stepAfter('meta', 'account')).toBe('forms');
    expect(stepAfter('google', 'customer')).toBe('webhook');
    expect(stepAfter('meta', 'fields')).toBeNull();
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
