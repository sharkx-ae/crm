import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hasText, toastLook } from './toast-kind.ts';

describe('toastLook (M23-06)', () => {
  it('gives a success the check and the dot, and an error the alert icon and no dot', () => {
    expect(toastLook('success')).toEqual({ icon: 'check', dot: true });
    expect(toastLook('error')).toEqual({ icon: 'alert', dot: false });
  });
});

describe('where an error is told with a toast', () => {
  it('Tasks tells a task that could not be finished as an error, not as a success', () => {
    const src = readFileSync('src/app/(tabs)/tasks.tsx', 'utf8');
    expect(src).toMatch(
      /if \(isSessionOver\(e\)\) return;[^\n]*\n\s*toast\(saveErrorMessage\(e, [^\n]*, 'error'\)/,
    );
  });

  it('a contact that is gone is an error, on its profile and after Delete', () => {
    const read = (f: string) => readFileSync(`src/app/${f}`, 'utf8');
    expect(read('contact/[id].tsx')).toContain("toast(t('contacts.toast.gone'), 'error')");
    const sheet = read('contact-delete.tsx');
    expect(sheet).toContain("done(t('contacts.toast.gone'), 'error')");
    expect(sheet).toContain('toast(message, kind)');
  });

  it('the toast host passes the kind to its card', () => {
    const src = readFileSync('src/components/ui/toast.tsx', 'utf8');
    expect(src).toContain('toastLook(');
  });
});

describe('what may be shown, and what a dropped answer says (M23-49)', () => {
  it('a toast with no text is never shown (an empty box with a check)', () => {
    expect(hasText('')).toBe(false);
    expect(hasText('   ')).toBe(false);
    expect(hasText('Saved')).toBe(true);
  });

  it('the screens that alert for a failed save say nothing for an answer of a session that is gone', () => {
    const read = (f: string) => readFileSync(`src/app/${f}`, 'utf8');
    for (const file of ['chat/[id].tsx', 'notifications.tsx']) {
      expect(read(file), file).toContain('isSessionOver(');
    }
    expect(readFileSync('src/components/ui/toast.tsx', 'utf8')).toContain('hasText(');
  });
});

describe('a save whose session changed before the answer (M23-50)', () => {
  it.each(['client-new.tsx', 'client-edit.tsx', 'contact-delete.tsx'])(
    '%s stops first of all: no message, no alert, no way back',
    (file) => {
      const src = readFileSync(`src/app/${file}`, 'utf8');
      const catches = src.match(/catch\b[^{]*\{\s*[^\n]*/g) ?? [];
      expect(catches).toHaveLength(1);
      expect(catches[0]).toMatch(/\{\s*if \(isSessionOver\(e\)\) return;/);
    },
  );
});
