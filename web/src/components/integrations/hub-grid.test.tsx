// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import integrations from '../../../messages/en/integrations.json';
import type { HealthState } from '../../contracts/common.ts';
import type { HubCard } from '../../contracts/hub.ts';
import { renderIntl } from '../../test/render.tsx';
import { ProjectProvider } from '../shell/project-context.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { HubGrid } from './hub-grid.tsx';

vi.mock('../../lib/i18n/navigation.ts', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('../../lib/actions/hub.ts', () => ({ startConnect: vi.fn() }));

const P = '11111111-1111-4111-8111-111111111111';

function card(platform: HubCard['platform'], status: HealthState): HubCard {
  return {
    platform,
    release: 'live',
    status,
    accountLabel: null,
    lastDataAt: null,
    note: null,
    connectEnabled: status !== 'not_connected',
    reasonKey: null,
  };
}

function buttonFor(name: string) {
  const heading = screen.getByRole('heading', { name });
  const item = heading.closest('li');
  if (!item) throw new Error(`missing card for ${name}`);
  return within(item).getByRole('button');
}

describe('integration hub', () => {
  it('says Reconnect when a connector is broken or needs attention', () => {
    renderIntl(
      <ProjectProvider
        value={{
          id: P,
          name: 'Clinic',
          city: 'Dubai',
          industry: 'Clinic',
          color: '#e70101',
          timezone: 'Asia/Dubai',
        }}
      >
        <ToastProvider>
          <HubGrid
            projectId={P}
            cards={[
              card('meta', 'not_connected'),
              card('google', 'broken'),
              card('tiktok', 'needs_attention'),
              card('whatsapp', 'connected'),
            ]}
            numbers={{ numbers: [], connect: { ready: false, limited: false } }}
            meta={null}
            scriptOrigin="https://app.sharkx.test"
          />
        </ToastProvider>
      </ProjectProvider>,
      { extra: { integrations } },
    );
    expect(buttonFor(integrations.platform.meta).textContent).toBe(integrations.hub.connect);
    expect(buttonFor(integrations.platform.google).textContent).toBe(integrations.hub.reconnect);
    expect(buttonFor(integrations.platform.tiktok).textContent).toBe(integrations.hub.reconnect);
    expect(buttonFor(integrations.platform.whatsapp).textContent).toBe(integrations.hub.reconnect);
  });
});

describe('Test mode ribbon', () => {
  const project = {
    id: P,
    name: 'Clinic',
    city: 'Dubai',
    industry: 'Clinic',
    color: '#e70101',
    timezone: 'Asia/Dubai',
  };
  const cards: HubCard[] = [
    { ...card('meta', 'not_connected'), release: 'fixture' },
    { ...card('google', 'connected'), release: 'fixture' },
    // WhatsApp is fixture-verified too, but its card sits behind "Under development": no ribbon.
    { ...card('whatsapp', 'not_connected'), release: 'fixture' },
    { ...card('website', 'connected'), release: 'live' },
    { ...card('csv', 'connected'), release: 'live' },
    { ...card('tiktok', 'not_connected'), release: 'awaiting' },
    { ...card('linkedin', 'not_connected'), release: 'awaiting' },
    { ...card('snapchat', 'not_connected'), release: 'awaiting' },
  ];

  function show(locale: 'en' | 'ar') {
    renderIntl(
      <ProjectProvider value={project}>
        <ToastProvider>
          <HubGrid
            projectId={P}
            cards={cards}
            numbers={{ numbers: [], connect: { ready: false, limited: false } }}
            meta={null}
            scriptOrigin="https://app.sharkx.test"
          />
        </ToastProvider>
      </ProjectProvider>,
      { locale, extra: { integrations } },
    );
  }
  const ribbonOf = (name: string) => {
    const item = screen.getByRole('heading', { name }).closest('li');
    if (!item) throw new Error(`missing card for ${name}`);
    return within(item).queryByTestId('test-mode-ribbon');
  };

  it.each(['en', 'ar'] as const)('shows on Meta and Google only (%s)', (locale) => {
    show(locale);
    for (const name of [integrations.platform.meta, integrations.platform.google]) {
      const ribbon = ribbonOf(name);
      expect(ribbon?.textContent).toBe(integrations.hub.testMode);
    }
    for (const name of [
      integrations.platform.whatsapp,
      integrations.platform.website,
      integrations.platform.csv,
      integrations.platform.tiktok,
      integrations.platform.linkedin,
      integrations.platform.snapchat,
    ]) {
      expect(ribbonOf(name)).toBeNull();
    }
    expect(document.documentElement.dir).toBe(locale === 'ar' ? 'rtl' : 'ltr');
  });

  it('sits on the top end corner, mirrors in RTL, and never takes a click', () => {
    show('ar');
    const ribbon = ribbonOf(integrations.platform.meta);
    expect(ribbon).not.toBeNull();
    const classes = `${ribbon?.className} ${ribbon?.firstElementChild?.className}`;
    expect(ribbon?.className).toContain('pointer-events-none');
    expect(ribbon?.className).toContain('end-0');
    expect(classes).toContain('rotate-45');
    expect(classes).toContain('rtl:-rotate-45');
    expect(classes).not.toMatch(/(^|\s)(left|right)-|(^|\s)-?(ml|mr|pl|pr)-/);
  });

  it('keeps the Connect button reachable under the ribbon', () => {
    show('en');
    expect(buttonFor(integrations.platform.meta).textContent).toBe(integrations.hub.connect);
  });
});
