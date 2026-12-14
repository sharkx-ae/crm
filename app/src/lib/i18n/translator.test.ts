import { describe, expect, it } from 'vitest';
import { createTranslator } from './translator.ts';
import { t } from './index.ts';

describe('createTranslator', () => {
  const tr = createTranslator({ a: { b: 'Hello {name}, you have {n} leads' }, c: 'Plain' });

  it('reads nested keys and fills {params}', () => {
    expect(tr('c')).toBe('Plain');
    expect(tr('a.b', { name: 'Sam', n: 3 })).toBe('Hello Sam, you have 3 leads');
  });

  it('leaves an unknown {param} visible instead of printing "undefined"', () => {
    expect(tr('a.b', { name: 'Sam' })).toBe('Hello Sam, you have {n} leads');
  });

  it('throws on a key that is not in the catalog', () => {
    // @ts-expect-error a typo is a compile error; this proves it is also a run-time one
    expect(() => tr('a.missing')).toThrow('Missing message');
  });
});

describe('the English catalog', () => {
  it('has the brand strings', () => {
    expect(t('common.appName')).toBe('YAN CRM');
    expect(t('common.poweredBy')).toBe('Powered by SHARKX');
  });

  it('has no exclamation marks and no SHARKX CRM product name (brand voice, R3)', () => {
    const all = JSON.stringify([
      t('shell.signIn.unavailable'),
      t('states.error.generic'),
      t('states.offline.banner'),
      t('states.sessionExpired.body'),
    ]);
    expect(all).not.toContain('!');
    expect(all).not.toMatch(/sharkx crm/i);
  });
});
