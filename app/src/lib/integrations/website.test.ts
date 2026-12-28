import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkSites, computerLink, formScript, sitesChanged, sitesToEdit } from './website.ts';

describe('the form script', () => {
  it("is the web wizard's template, character for character", () => {
    const wizard = readFileSync('../web/src/components/integrations/wizard.tsx', 'utf8');
    expect(wizard).toContain(
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the web's source text, compared as it is written
      '`<script src="${scriptOrigin}/forms.js" data-key="${snippet.key}" async></script>`',
    );
    expect(formScript('https://app.example.com', 'KEY123')).toBe(
      '<script src="https://app.example.com/forms.js" data-key="KEY123" async></script>',
    );
  });

  it('does not double the slash of the portal address', () => {
    expect(formScript('https://app.example.com/', 'K')).toBe(
      formScript('https://app.example.com', 'K'),
    );
  });
});

describe('the site addresses', () => {
  it('keeps https addresses, drops blanks and repeats, and takes off a closing slash', () => {
    expect(
      checkSites([' https://a.example/ ', '', 'https://a.example', 'https://b.example:8443']),
    ).toEqual({
      ok: true,
      origins: ['https://a.example', 'https://b.example:8443'],
    });
  });

  it('refuses http, a path, a query and a bare host, and says which line', () => {
    for (const bad of [
      'http://a.example',
      'https://a.example/page',
      'https://a.example?x=1',
      'a.example',
      'https://',
    ]) {
      expect(checkSites(['https://ok.example', bad]), bad).toEqual({
        ok: false,
        reason: 'https',
        index: 1,
      });
    }
  });

  it('needs at least one address', () => {
    expect(checkSites(['', '  '])).toEqual({ ok: false, reason: 'none', index: 0 });
    expect(checkSites([])).toEqual({ ok: false, reason: 'none', index: 0 });
  });

  it('shows one empty line when nothing is saved yet', () => {
    expect(sitesToEdit([])).toEqual(['']);
    expect(sitesToEdit(['https://a.example'])).toEqual(['https://a.example']);
  });
});

describe('the link for a computer', () => {
  it('is the web integrations page of the client project, with no sign-in in it', () => {
    expect(computerLink('https://app.example.com/', 'p-1')).toBe(
      'https://app.example.com/p/p-1/integrations',
    );
  });
});

describe('sitesChanged and the website form screen (M23-25)', () => {
  it('is false for the saved list, blank rows and spaces', () => {
    expect(sitesChanged(['https://a.com'], ['https://a.com'])).toBe(false);
    expect(sitesChanged(['https://a.com', ''], ['https://a.com'])).toBe(false);
    expect(sitesChanged([' https://a.com '], ['https://a.com'])).toBe(false);
    expect(sitesChanged([''], [])).toBe(false);
  });

  it('is true for an added, edited or removed address', () => {
    expect(sitesChanged(['https://a.com', 'https://b.com'], ['https://a.com'])).toBe(true);
    expect(sitesChanged(['https://c.com'], ['https://a.com'])).toBe(true);
    expect(sitesChanged([''], ['https://a.com'])).toBe(true);
  });

  it('the screen asks before leaving and pins Save in the footer', () => {
    const src = readFileSync('src/app/website-form.tsx', 'utf8');
    expect(src).toContain('useLeaveGuard(');
    expect(src).toContain('footer={');
    expect(src).toMatch(/footer=\{[\s\S]*integrations\.snippet\.save[\s\S]*\}\s*>/);
  });
});

describe('the website form follows the client project and keeps the audit log short (M23-20, M23-35)', () => {
  const src = readFileSync('src/app/website-form.tsx', 'utf8');

  it('starts afresh for another client project, so its addresses are never saved to a project they are not for', () => {
    expect(src).toMatch(/<Form\s+key=\{project\.project\.id\}/);
  });

  it('does not start the form again for the refresh that its own save causes', () => {
    expect(src).toMatch(
      /integrationsStore\.bump\(\);[\s\S]{0,200}seen\.current = integrationsStore\.get\(\)\.version/,
    );
  });
});
