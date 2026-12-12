// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { clearSavedViews, filterSearch, savedView, saveView } from './saved-views.ts';

describe('saved views', () => {
  beforeEach(() => sessionStorage.clear());

  it('keeps filters, tab, sort and page, and drops an open drawer or chat', () => {
    expect(filterSearch('?tab=mql&q=ada&lead=123&page=2')).toBe('?tab=mql&q=ada&page=2');
    expect(filterSearch('?c=abc&d=1')).toBe('');
    expect(filterSearch('')).toBe('');
  });

  it('never remembers the one-time answer of a platform sign-in', () => {
    expect(filterSearch('?error=linkedin_account_missing')).toBe('');
    expect(filterSearch('?connected=meta&tab=x')).toBe('?tab=x');
    saveView('/p/1/integrations', '?error=linkedin_account_missing');
    expect(savedView('/p/1/integrations')).toBe('');
    // an address saved by an older version of the app is cleaned when it is read back
    sessionStorage.setItem('sx.view:/p/1/integrations', '?error=linkedin_account_missing');
    expect(savedView('/p/1/integrations')).toBe('');
  });

  it('remembers a screen until its filters are cleared', () => {
    saveView('/p/1/leads', '?tab=mql');
    expect(savedView('/p/1/leads')).toBe('?tab=mql');
    expect(savedView('/p/1/contacts')).toBe('');
    saveView('/p/1/leads', '');
    expect(savedView('/p/1/leads')).toBe('');
  });

  it('forgets everything on sign out', () => {
    saveView('/p/1/leads', '?tab=mql');
    saveView('/connections', '?attention=all');
    clearSavedViews();
    expect(savedView('/p/1/leads')).toBe('');
    expect(savedView('/connections')).toBe('');
  });
});
