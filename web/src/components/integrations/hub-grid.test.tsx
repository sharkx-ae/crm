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
