// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import errors from '../../../messages/en/errors.json';
import type { ProjectOption } from '../../contracts/projects.ts';
import type { TourState } from '../../contracts/tour.ts';
import { renderIntl } from '../../test/render.tsx';
import { type ShellMe, ShellProvider } from '../shell/shell-context.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { TourProvider, useTour } from './tour-provider.tsx';

const save = vi.hoisted(() =>
  vi.fn(async (body: { status: string; stepIndex: number }) => ({
    ok: true as const,
    data: {
      tourId: 'welcome' as const,
      version: 1,
      status: body.status,
      stepIndex: body.stepIndex,
    },
  })),
);
const nav = vi.hoisted(() => ({ pathname: '/clients', push: vi.fn() }));

vi.mock('../../lib/actions/tour.ts', () => ({ saveTourProgress: save }));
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
  useRouter: () => ({ push: nav.push, replace: vi.fn() }),
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));

const ME: ShellMe = { name: 'Agency Admin', role: 'super_admin', projectIds: [] };
const OPTIONS: ProjectOption[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Lumière',
    city: 'Dubai',
    industry: null,
    color: '#e70101',
    timezone: 'Asia/Dubai',
    hasFavicon: false,
    faviconAt: null,
  },
];
const skipped: TourState = { tourId: 'welcome', version: 1, status: 'skipped', stepIndex: 0 };

function rails() {
  return (
    <>
      {['clients', 'connections', 'integrations', 'leads', 'pipeline', 'reports', 'team'].map(
        (key) => (
          <a key={key} href={`/${key}`} data-tour={`rail.${key}`}>
            {key}
          </a>
        ),
      )}
      <button type="button" data-tour="topbar.menu">
        Menu
      </button>
    </>
  );
}

function Replay() {
  const { replay } = useTour();
  return (
    <button type="button" onClick={() => replay()}>
      Replay
    </button>
  );
}

function renderTour(tours: TourState[] | null, children?: ReactNode) {
  return renderIntl(
    <ToastProvider>
      <ShellProvider value={{ me: ME, options: OPTIONS }}>
        <TourProvider tours={tours}>
          {rails()}
          {children}
        </TourProvider>
      </ShellProvider>
    </ToastProvider>,
    { extra: { errors } },
  );
}

beforeEach(() => {
  nav.pathname = '/clients';
  save.mockClear();
  nav.push.mockClear();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(8, 8, 40, 24),
  );
});

describe('tour engine', () => {
  it('shows the welcome card to a new person and moves back and next', async () => {
    const user = userEvent.setup();
    renderTour([]);
    expect(await screen.findByRole('dialog', { name: 'Welcome to YAN CRM' })).toBeTruthy();
    expect(screen.getByText('Step 1 of 9')).toBeTruthy();
    const back = screen.getByRole('button', { name: 'Back' });
    expect(back.querySelector('[class*="rtl:-scale-x-100"]')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('dialog', { name: 'Clients' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('dialog', { name: 'Welcome to YAN CRM' })).toBeTruthy();
  });

  it('skip and Escape end the tour', async () => {
    const user = userEvent.setup();
    renderTour([]);
    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: 'Skip tour' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();

    renderTour([]);
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    expect(screen.queryAllByRole('dialog')).toHaveLength(0);
  });

  it('returns focus to the control that opened a replay', async () => {
    const user = userEvent.setup();
    renderTour([skipped], <Replay />);
    expect(screen.queryByRole('dialog')).toBeNull();
    const replay = screen.getByRole('button', { name: 'Replay' });
    await user.click(replay);
    expect(await screen.findByRole('dialog', { name: 'Welcome to YAN CRM' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Skip tour' }));
    expect(document.activeElement).toBe(replay);
  });

  it('does not start when progress could not be read', () => {
    renderTour(null);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('skips a step whose target never appears and shortens the count', async () => {
    const user = userEvent.setup();
    renderIntl(
      <ToastProvider>
        <ShellProvider value={{ me: ME, options: OPTIONS }}>
          <TourProvider tours={[]}>
            {['connections', 'integrations', 'leads', 'pipeline', 'reports', 'team'].map((key) => (
              <a key={key} href={`/${key}`} data-tour={`rail.${key}`}>
                {key}
              </a>
            ))}
          </TourProvider>
        </ShellProvider>
      </ToastProvider>,
      { extra: { errors } },
    );
    await screen.findByRole('dialog', { name: 'Welcome to YAN CRM' });
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(
      await screen.findByRole('dialog', { name: 'Connections' }, { timeout: 4000 }),
    ).toBeTruthy();
    expect(screen.getByText('Step 2 of 8')).toBeTruthy();
  });
});
