// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import errors from '../../../messages/en/errors.json';
import type { ProjectOption } from '../../contracts/projects.ts';
import { MULTI_LANGUAGE } from '../../lib/i18n/routing.ts';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { AppShell } from './app-shell.tsx';
import type { ShellMe } from './shell-context.tsx';
import { ThemeProvider } from './theme-provider.tsx';

type SaveResult = { ok: true } | { ok: false; error: { code: string } };
const nav = vi.hoisted(() => ({ pathname: '/clients', replace: vi.fn() }));
const actions = vi.hoisted(() => ({
  updateMe: vi.fn(async (_input: { locale: string }): Promise<SaveResult> => ({ ok: true })),
  logout: vi.fn(async () => ({ ok: true })),
}));

vi.mock('../../lib/i18n/navigation.ts', () => ({
  Link: ({
    href,
    children,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => nav.pathname,
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
}));
vi.mock('../../lib/actions/auth.ts', () => actions);
vi.mock('../../lib/actions/tour.ts', () => ({
  saveTourProgress: vi.fn(async () => ({
    ok: true,
    data: { tourId: 'welcome', version: 1, status: 'in_progress', stepIndex: 0 },
  })),
  resetUserTour: vi.fn(async () => ({ ok: true, data: { ok: true } })),
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('next/image', () => ({
  // biome-ignore lint/performance/noImgElement: test double for next/image
  default: ({ alt, src }: { alt: string; src: string }) => <img alt={alt} src={src} />,
}));

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const option = (id: string, name: string): ProjectOption => ({
  id,
  name,
  city: 'Dubai',
  industry: null,
  color: '#e70101',
  timezone: 'Asia/Dubai',
  hasFavicon: false,
  faviconAt: null,
});
const OPTIONS = [option(A, 'Lumière Aesthetics'), option(B, 'Pearl Derma Clinic')];
const SUPER: ShellMe = { name: 'Admin', role: 'super_admin', projectIds: [] };
const CLIENT: ShellMe = { name: 'Dr. Lina', role: 'client', projectIds: [A] };

const renderShell = (me: ShellMe, options = OPTIONS, children: ReactNode = <p>page body</p>) =>
  renderIntl(
    <ToastProvider>
      <AppShell me={me} options={options}>
        {children}
      </AppShell>
    </ToastProvider>,
    { extra: { errors } },
  );
const railLinks = () =>
  within(screen.getByRole('navigation', { name: 'Main' }))
    .getAllByRole('link')
    .map((a) => a.textContent);

beforeEach(() => {
  nav.pathname = '/clients';
  window.history.replaceState(null, '', '/');
  vi.clearAllMocks();
});

describe('AppShell', () => {
  it('the theme button sits before the bell and switches dark and light, saving the choice', async () => {
    document.cookie = 'yan_theme=; max-age=0; path=/';
    document.documentElement.dataset.theme = 'yan-dark';
    renderIntl(
      <ThemeProvider initial="dark">
        <ToastProvider>
          <AppShell me={SUPER} options={OPTIONS}>
            <p>page body</p>
          </AppShell>
        </ToastProvider>
      </ThemeProvider>,
      { extra: { errors } },
    );
    const header = screen.getByRole('banner');
    const toLight = within(header).getByRole('button', { name: 'Switch to light theme' });
    const bell = within(header).getByRole('button', { name: /notifications/i });
    // DOCUMENT_POSITION_FOLLOWING (4): the bell comes after the theme button
    expect(toLight.compareDocumentPosition(bell) & 4).toBe(4);

    await userEvent.click(toLight);
    expect(document.documentElement.dataset.theme).toBe('yan-light');
    expect(document.cookie).toContain('yan_theme=light');
    const toDark = within(header).getByRole('button', { name: 'Switch to dark theme' });

    await userEvent.click(toDark);
    expect(document.documentElement.dataset.theme).toBe('yan-dark');
    expect(document.cookie).toContain('yan_theme=dark');
  });

  it('super admin in the agency: the ready agency items, the current one marked', () => {
    renderShell(SUPER);
    expect(railLinks()).toEqual([
      'Client projects',
      'Connections',
      'Support tickets',
      'Team',
      'Audit log',
    ]);
    expect(screen.getByRole('link', { name: 'Client projects' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(screen.getByRole('main')?.textContent).toContain('page body');
  });

  it('inside a client the rail switches to the client screens', () => {
    nav.pathname = `/p/${A}/overview`;
    renderShell(SUPER);
    expect(railLinks()).toEqual([
      'Overview',
      'Inbox',
      'Leads',
      'Contacts',
      'Pipeline',
      'Tasks',
      'Reports',
      'Support',
      'Integrations',
      'Settings',
    ]);
    expect(screen.getByRole('link', { name: 'Overview' }).getAttribute('href')).toBe(
      `/p/${A}/overview`,
    );
  });

  it('the switcher lists every client and the way back to all clients', async () => {
    nav.pathname = `/p/${A}/overview`;
    renderShell(SUPER);
    await userEvent.click(screen.getByRole('button', { name: /Lumière Aesthetics/ }));
    const menu = await screen.findByRole('menu');
    expect(
      within(menu).getByRole('menuitem', { name: 'All client projects' }).getAttribute('href'),
    ).toBe('/clients');
    expect(
      within(menu)
        .getByRole('menuitem', { name: /Pearl Derma Clinic/ })
        .getAttribute('href'),
    ).toBe(`/p/${B}/overview`);
  });

  it('with no client projects the super admin is offered "New client project"', async () => {
    renderShell(SUPER, []);
    await userEvent.click(screen.getByRole('button', { name: /Agency workspace/ }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('No client projects yet')).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'New client project' })).toBeTruthy();
  });

  it('a client user has no switcher: its own client block and its own nav', () => {
    nav.pathname = `/p/${A}/overview`;
    renderShell(CLIENT, [OPTIONS[0] as ProjectOption]);
    expect(screen.queryByRole('button', { name: /Lumière Aesthetics/ })).toBeNull();
    expect(screen.getByText('Client dashboard')).toBeTruthy();
    expect(railLinks()).toEqual([
      'Overview',
      'Leads',
      'WhatsApp',
      'Tasks',
      'Reports',
      'Connectors',
      'Support',
    ]);
  });

  it('a client user in several projects switches between those only, with no way to the agency (R17)', async () => {
    nav.pathname = `/p/${B}/overview`;
    renderShell({ ...CLIENT, projectIds: [A, B] });
    await userEvent.click(screen.getByRole('button', { name: /Pearl Derma Clinic/ }));
    const items = within(await screen.findByRole('menu')).getAllByRole('menuitem');
    expect(items.map((i) => i.getAttribute('href'))).toEqual([
      `/p/${A}/overview`,
      `/p/${B}/overview`,
    ]);
    expect(items.map((i) => i.getAttribute('aria-current'))).toEqual([null, 'true']);
    // The one that is open carries a visible check: one more icon than the other row.
    const icons = items.map((i) => i.querySelectorAll('svg').length);
    expect((icons[1] ?? 0) - (icons[0] ?? 0)).toBe(1);
  });

  it('the menu button opens and closes the rail; Escape closes it and returns focus', async () => {
    renderShell(SUPER);
    const button = screen.getByRole('button', { name: 'Open menu' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById('sx-rail')?.getAttribute('data-open')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Client projects' }));
    await userEvent.keyboard('{Escape}');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
  });

  it('has no language button while the app is English only', () => {
    renderShell(SUPER);
    expect(screen.queryByRole('button', { name: 'Language' })).toBeNull();
  });

  it.skipIf(!MULTI_LANGUAGE)(
    'choosing a language saves it and reopens the same page in that language',
    async () => {
      nav.pathname = `/p/${A}/overview`;
      renderShell(SUPER);
      await userEvent.click(screen.getByRole('button', { name: 'Language' }));
      await userEvent.click(await screen.findByRole('menuitem', { name: 'العربية' }));
      await vi.waitFor(() => expect(nav.replace).toHaveBeenCalled());
      expect(actions.updateMe).toHaveBeenCalledWith({ locale: 'ar' });
      expect(nav.replace).toHaveBeenCalledWith(`/p/${A}/overview`, { locale: 'ar' });
    },
  );

  it.skipIf(!MULTI_LANGUAGE)('the language switch keeps the query string', async () => {
    window.history.replaceState(null, '', '/en/clients?new=1');
    renderShell(SUPER);
    await userEvent.click(screen.getByRole('button', { name: 'Language' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Français' }));
    await vi.waitFor(() =>
      expect(nav.replace).toHaveBeenCalledWith('/clients?new=1', { locale: 'fr' }),
    );
  });

  it.skipIf(!MULTI_LANGUAGE)(
    'if saving the language fails, the page stays and says why',
    async () => {
      actions.updateMe.mockResolvedValueOnce({ ok: false, error: { code: 'INTERNAL' } });
      renderShell(SUPER);
      await userEvent.click(screen.getByRole('button', { name: 'Language' }));
      await userEvent.click(await screen.findByRole('menuitem', { name: 'العربية' }));
      expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeTruthy();
      expect(nav.replace).not.toHaveBeenCalled();
    },
  );

  it('sign out calls logout', async () => {
    renderShell(SUPER);
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await vi.waitFor(() => expect(actions.logout).toHaveBeenCalledWith({}));
  });

  it('skip link first, and never an email', () => {
    const { container } = renderShell(SUPER);
    const first = container.querySelector('a, button');
    expect(first?.textContent).toContain('Skip to content');
    expect(first?.getAttribute('href')).toBe('#main');
    expect(container.innerHTML).not.toMatch(/@/);
  });
});
