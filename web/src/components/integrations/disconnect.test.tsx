// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import integrations from '../../../messages/en/integrations.json';
import type { HealthState } from '../../contracts/common.ts';
import type { HubCard } from '../../contracts/hub.ts';
import type { WaNumber } from '../../contracts/whatsapp.ts';
import { renderIntl } from '../../test/render.tsx';
import { ProjectProvider } from '../shell/project-context.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { HubGrid } from './hub-grid.tsx';

// L6 S1: the Disconnect button and its confirm dialog (docs/specs/L6-meta-disconnect-and-connect-flow.md).
const refresh = vi.hoisted(() => vi.fn());
vi.mock('../../lib/i18n/navigation.ts', () => ({
  useRouter: () => ({ refresh, replace: vi.fn() }),
  usePathname: () => '/p/x/integrations',
}));
vi.mock('../../lib/actions/hub.ts', () => ({
  startConnect: vi.fn(),
  listChoices: vi.fn(),
  readGoogleWebhook: vi.fn(),
  listConnectedForms: vi.fn(),
  saveChoices: vi.fn(),
  disconnectIntegration: vi.fn(),
}));
vi.mock('../../lib/actions/leads.ts', () => ({ saveFormMapping: vi.fn() }));

const P = '11111111-1111-4111-8111-111111111111';
const project = {
  id: P,
  name: 'Falcon Properties',
  city: 'Dubai',
  industry: 'Real estate',
  color: '#e70101',
  timezone: 'Asia/Dubai',
};
const card = (platform: HubCard['platform'], status: HealthState): HubCard => ({
  platform,
  release: 'fixture',
  status,
  accountLabel: null,
  lastDataAt: null,
  note: null,
  connectEnabled: true,
  reasonKey: null,
});
const pendingKey = `sharkx:connect-pending:${P}:meta`;

function show(cards: HubCard[], wa: WaNumber[] = []) {
  renderIntl(
    <ProjectProvider value={project}>
      <ToastProvider>
        <HubGrid
          projectId={P}
          cards={cards}
          numbers={{ numbers: wa, connect: { ready: true, limited: false } }}
          meta={null}
          scriptOrigin="https://app.sharkx.test"
        />
      </ToastProvider>
    </ProjectProvider>,
    { extra: { integrations } },
  );
}
const itemOf = (name: string) => {
  const item = screen.getByRole('heading', { name }).closest('li');
  if (!item) throw new Error(`missing card for ${name}`);
  return item;
};
const disconnectIn = (name: string) =>
  within(itemOf(name)).queryByRole('button', { name: integrations.disconnect.button });
const meta = integrations.platform.meta;

async function actions() {
  return (await import('../../lib/actions/hub.ts')) as unknown as {
    disconnectIntegration: ReturnType<typeof vi.fn>;
  };
}

beforeEach(async () => {
  window.localStorage.clear();
  refresh.mockClear();
  const { disconnectIntegration } = await actions();
  disconnectIntegration.mockReset();
});

describe('Disconnect button', () => {
  it.each(['connected', 'needs_attention', 'broken'] as const)(
    'shows on a %s Meta card, outlined (never the red primary)',
    (status) => {
      show([card('meta', status), card('google', 'connected')]);
      const button = disconnectIn(meta);
      expect(button).not.toBeNull();
      expect(button?.className).not.toContain('bg-spectrum');
    },
  );

  it.each([
    ['google', 'connected'],
    ['google', 'needs_attention'],
    ['google', 'broken'],
    ['tiktok', 'connected'],
    ['tiktok', 'needs_attention'],
    ['tiktok', 'broken'],
    ['linkedin', 'connected'],
    ['linkedin', 'needs_attention'],
    ['linkedin', 'broken'],
  ] as const)('shows an outlined Disconnect on a %s card that is %s', (platform, status) => {
    show([card(platform, status)]);
    const button = disconnectIn(integrations.platform[platform]);
    expect(button).not.toBeNull();
    expect(button?.className).not.toContain('bg-spectrum');
  });

  it('hides Disconnect when nothing is connected, and never shows it for the website form or CSV', () => {
    show([
      card('meta', 'not_connected'),
      card('google', 'not_connected'),
      card('tiktok', 'not_connected'),
      card('linkedin', 'not_connected'),
      card('whatsapp', 'connected'),
      card('csv', 'connected'),
      card('website', 'connected'),
      card('snapchat', 'connected'),
    ]);
    expect(disconnectIn(meta)).toBeNull();
    expect(disconnectIn(integrations.platform.google)).toBeNull();
    expect(disconnectIn(integrations.platform.tiktok)).toBeNull();
    expect(disconnectIn(integrations.platform.linkedin)).toBeNull();
    expect(disconnectIn(integrations.platform.whatsapp)).toBeNull();
    expect(disconnectIn(integrations.platform.csv)).toBeNull();
    expect(disconnectIn(integrations.platform.website)).toBeNull();
    expect(disconnectIn(integrations.platform.snapchat)).not.toBeNull();
  });

  it('shows Disconnect when Connect is disabled but the card is connected', () => {
    show([{ ...card('google', 'connected'), connectEnabled: false }]);
    expect(disconnectIn(integrations.platform.google)).not.toBeNull();
  });

  it('shows Disconnect on a Google card whose setup was left unfinished', async () => {
    window.localStorage.setItem(`sharkx:connect-pending:${P}:google`, String(Date.now()));
    show([card('google', 'not_connected')]);
    await waitFor(() => expect(disconnectIn(integrations.platform.google)).not.toBeNull());
  });

  it('shows on a card whose setup was not finished, next to Continue', async () => {
    window.localStorage.setItem(pendingKey, String(Date.now()));
    show([card('meta', 'not_connected')]);
    await waitFor(() => expect(disconnectIn(meta)).not.toBeNull());
    expect(
      within(itemOf(meta)).getByRole('button', { name: integrations.hub.continue }),
    ).toBeTruthy();
  });

  it('leaves exactly one red button on the card', () => {
    show([card('meta', 'not_connected')]);
    const red = within(itemOf(meta))
      .getAllByRole('button')
      .filter((b) => b.className.includes('bg-spectrum'));
    expect(red).toHaveLength(1);
  });
});

describe('the confirm dialog', () => {
  const open = () => {
    show([card('meta', 'connected')]);
    fireEvent.click(disconnectIn(meta) as HTMLElement);
    return screen.findByRole('dialog');
  };

  it.each(['google', 'tiktok', 'linkedin'] as const)(
    'confirms %s once, with no number id, and that platform’s words',
    async (platform) => {
      const { disconnectIntegration } = await actions();
      disconnectIntegration.mockReset();
      disconnectIntegration.mockResolvedValue({ ok: true });
      show([card(platform, 'connected')]);
      fireEvent.click(disconnectIn(integrations.platform[platform]) as HTMLElement);
      const dialog = await screen.findByRole('dialog');
      const words = integrations.disconnect.byPlatform[platform];
      expect(within(dialog).getByText(words.removes)).toBeTruthy();
      expect(within(dialog).getByText(words.stays)).toBeTruthy();
      expect(within(dialog).getByText(words.after)).toBeTruthy();
      fireEvent.click(
        within(dialog).getByRole('button', { name: integrations.disconnect.confirm }),
      );
      await waitFor(() => expect(disconnectIntegration).toHaveBeenCalledTimes(1));
      expect(disconnectIntegration).toHaveBeenCalledWith({ projectId: P, platform });
    },
  );

  it('says what is removed, what stays, and that the client can connect again', async () => {
    const dialog = await open();
    expect(
      within(dialog).getByText(integrations.disconnect.title.replace('{platform}', meta)),
    ).toBeTruthy();
    expect(within(dialog).getByText(integrations.disconnect.removes)).toBeTruthy();
    expect(within(dialog).getByText(integrations.disconnect.stays)).toBeTruthy();
    expect(within(dialog).getByText(integrations.disconnect.after)).toBeTruthy();
  });

  it('has Cancel in focus, both buttons outlined, and Cancel changes nothing', async () => {
    const { disconnectIntegration } = await actions();
    const dialog = await open();
    const cancel = within(dialog).getByRole('button', { name: integrations.disconnect.cancel });
    const confirm = within(dialog).getByRole('button', { name: integrations.disconnect.confirm });
    expect(document.activeElement).toBe(cancel);
    expect(confirm.className).not.toContain('bg-spectrum');
    fireEvent.click(cancel);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(disconnectIntegration).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('Esc closes it and focus goes back to the Disconnect button', async () => {
    await open();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(disconnectIn(meta)));
  });

  it('sends one request on a double click, then clears the marker, says so, and refreshes the card', async () => {
    window.localStorage.setItem(pendingKey, String(Date.now()));
    const { disconnectIntegration } = await actions();
    let answer: (v: unknown) => void = () => {};
    disconnectIntegration.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const dialog = await open();
    const confirm = within(dialog).getByRole('button', { name: integrations.disconnect.confirm });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(disconnectIntegration).toHaveBeenCalledTimes(1);
    expect(disconnectIntegration).toHaveBeenCalledWith({ projectId: P, platform: 'meta' });

    // While it runs the dialog cannot be dismissed.
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeTruthy();

    await act(async () => answer({ ok: true, data: { ok: true, pages: 1, forms: 2 } }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(pendingKey)).toBeNull();
    expect(
      await screen.findByText(integrations.disconnect.done.replace('{platform}', meta)),
    ).toBeTruthy();
  });

  it('keeps the dialog open on a failure and says what went wrong', async () => {
    const { disconnectIntegration } = await actions();
    disconnectIntegration.mockResolvedValue({ ok: false, error: { code: 'FORBIDDEN' } });
    const dialog = await open();
    fireEvent.click(within(dialog).getByRole('button', { name: integrations.disconnect.confirm }));
    await waitFor(() => expect(disconnectIntegration).toHaveBeenCalled());
    await waitFor(() =>
      expect(
        within(screen.getByRole('dialog')).getByRole('button', {
          name: integrations.disconnect.confirm,
        }),
      ).toHaveProperty('disabled', false),
    );
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.queryByText(/disconnected\./)).toBeNull();
  });
});

const NUM = '22222222-2222-4222-8222-222222222222';
const wa = (over: Partial<WaNumber> = {}): WaNumber => ({
  id: NUM,
  phoneE164: '+971501234567',
  label: 'Front desk',
  syncState: 'none',
  syncPct: 0,
  onboardedAt: '2026-06-01T00:00:00.000Z',
  health: 'connected',
  healthReason: null,
  needsReconnect: false,
  ...over,
});

describe('WhatsApp number disconnect', () => {
  it('shows one outlined Disconnect on a connected number, and none on the card', () => {
    show([card('whatsapp', 'connected')], [wa()]);
    const row = screen.getByRole('listitem', { name: /4567/ });
    const button = within(row).getByRole('button', { name: integrations.disconnect.button });
    expect(button.className).not.toContain('bg-spectrum');
    expect(
      within(itemOf(integrations.platform.whatsapp)).getAllByRole('button', {
        name: integrations.disconnect.button,
      }),
    ).toHaveLength(1);
  });

  it('hides Disconnect when the number is not connected and shows the reason', () => {
    show(
      [card('whatsapp', 'not_connected')],
      [
        wa({
          health: 'not_connected',
          healthReason: 'disconnected_by_user',
          needsReconnect: true,
        }),
      ],
    );
    const row = screen.getByRole('listitem', { name: /4567/ });
    expect(within(row).queryByRole('button', { name: integrations.disconnect.button })).toBeNull();
    expect(
      within(row).getByText(integrations.whatsapp.healthReason.disconnected_by_user),
    ).toBeTruthy();
    expect(within(row).getByText(integrations.whatsapp.health.not_connected)).toBeTruthy();
  });

  it('names the label and the last four digits, and Cancel sends nothing', async () => {
    const { disconnectIntegration } = await actions();
    show([card('whatsapp', 'connected')], [wa()]);
    fireEvent.click(screen.getByRole('button', { name: integrations.disconnect.button }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(
        integrations.disconnect.numberTitle
          .replace('{label}', 'Front desk')
          .replace('{last4}', '4567'),
      ),
    ).toBeTruthy();
    expect(
      within(dialog).getByText(integrations.disconnect.byPlatform.whatsapp.after),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: integrations.disconnect.cancel }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(disconnectIntegration).not.toHaveBeenCalled();
  });

  it('sends that number id once', async () => {
    const { disconnectIntegration } = await actions();
    disconnectIntegration.mockResolvedValue({ ok: true });
    show([card('whatsapp', 'connected')], [wa()]);
    fireEvent.click(screen.getByRole('button', { name: integrations.disconnect.button }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: integrations.disconnect.confirm,
      }),
    );
    await waitFor(() => expect(disconnectIntegration).toHaveBeenCalledTimes(1));
    expect(disconnectIntegration).toHaveBeenCalledWith({
      projectId: P,
      platform: 'whatsapp',
      numberId: NUM,
    });
  });
});
