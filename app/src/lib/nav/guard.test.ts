import { readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { t } from '../i18n/index.ts';
import { fakePhone, person, settle } from '../testing/phone.ts';

const phone = fakePhone();
const { RequireSession } = await import('../session/require-session.tsx');
const { RequireRoute } = await import('./require-route.tsx');

const { NotFoundScreen } = await import('../../components/layout/not-found.tsx');

/** Screens that open without a session, or that show nothing of a client project. */
const OPEN = [
  '+not-found.tsx',
  '_layout.tsx',
  'code.tsx',
  'forgot-password.tsx',
  'index.tsx',
  'sheet-demo.tsx',
  'sign-in.tsx',
  'sign-out.tsx',
  'states-demo.tsx',
];
const screens = readdirSync('src/app', { recursive: true, encoding: 'utf8' })
  // The four tabs stand behind the guard of their layout, which is on the list.
  .filter((f) => f.endsWith('.tsx') && !OPEN.includes(f) && !/^\(tabs\)\/[a-z]/.test(f))
  .sort();

describe('the guard of a screen (M23-46)', () => {
  it.each([
    [{ status: 'signedOut' }, '/sign-in'],
    [{ status: 'code' }, '/code'],
  ])('a person who is %o is sent to %s and sees nothing', (session, href) => {
    phone.session = session;
    const inside = vi.fn(() => null);
    const s = phone.show(RequireSession, { children: { type: inside, props: {} } });
    expect(inside).not.toHaveBeenCalled();
    expect(s.find('Redirect').map((e) => e.props.href)).toEqual([href]);
  });

  it.each([
    ['client', '/clients', undefined, false],
    ['client', '/integrations', undefined, true],
    ['manager', '/clients', undefined, true],
    ['manager', '/clients', 'project.create', false],
    ['super_admin', '/clients', 'project.create', true],
    ['manager', '/team', undefined, false],
    ['client', '/support', 'ticket.create', true],
    ['manager', '/support', 'ticket.create', false],
  ] as const)('a %s who opens %s (needs %s) by a link: shown = %s', (role, path, action, shown) => {
    phone.session = null;
    phone.me = person(role);
    const inside = vi.fn(() => null);
    const s = phone.show(RequireRoute, { path, action, children: { type: inside, props: {} } });
    expect(inside).toHaveBeenCalledTimes(shown ? 1 : 0);
    expect(s.text().includes(t('shell.notFound.title'))).toBe(!shown);
  });

  it('a client user is not turned away while the client projects are still loading', () => {
    phone.session = null;
    phone.me = person('client');
    const ready = phone.project;
    phone.project = { status: 'loading', reload: () => undefined };
    const s = phone.show(RequireRoute, {
      path: '/support',
      action: 'ticket.create',
      children: 'inside',
    });
    expect(s.words()).toEqual(['inside']);
    phone.project = ready;
  });

  it('finds the screens', () => {
    expect(screens.length).toBeGreaterThan(40);
  });

  it.each(screens)('%s: nobody signed in, so only the way to the sign-in page', async (file) => {
    phone.session = { status: 'signedOut' };
    phone.project = { status: 'loading', reload: () => undefined }; // as after a sign-out
    phone.params = { id: 'x', projectId: 'p', platform: 'whatsapp', kind: 'leads' };
    const asked = vi.fn();
    phone.api = new Proxy({}, { get: () => asked });
    const { default: Screen } = await import(/* @vite-ignore */ `../../app/${file}`);
    const s = phone.show(Screen);
    await settle();
    if (s.words().includes(t('shell.notFound.title'))) {
      expect(Screen).toBe(NotFoundScreen); // a screen that is not built yet
    } else {
      // Push is switched off: Notifications goes back to the Menu, which has the guard.
      const way = file === 'notifications.tsx' ? '/more' : '/sign-in';
      expect(s.find('Redirect').map((e) => e.props.href)).toEqual([way]);
      expect(s.words()).toEqual([]);
    }
    expect(asked).not.toHaveBeenCalled();
  });
});
