// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import integrations from '../../../messages/en/integrations.json';
import type { HealthState } from '../../contracts/common.ts';
import type { HubCard } from '../../contracts/hub.ts';
import { renderIntl } from '../../test/render.tsx';
import { ProjectProvider } from '../shell/project-context.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { HubGrid } from './hub-grid.tsx';

const replace = vi.hoisted(() => vi.fn());
vi.mock('../../lib/i18n/navigation.ts', () => ({
  useRouter: () => ({ refresh: vi.fn(), replace }),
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
  // The card's main button. Disconnect (L6, R4) is the other one on a connected card.
  const main = within(item)
    .getAllByRole('button')
    .filter((b) => b.textContent !== integrations.disconnect.button);
  if (main.length !== 1) throw new Error(`expected one main button on ${name}, got ${main.length}`);
  return main[0] as HTMLElement;
}

function disconnectButtonFor(name: string) {
  const item = screen.getByRole('heading', { name }).closest('li');
  if (!item) throw new Error(`missing card for ${name}`);
  return within(item).queryByRole('button', { name: integrations.disconnect.button });
}

async function hubActions() {
  return (await import('../../lib/actions/hub.ts')) as unknown as {
    startConnect: ReturnType<typeof vi.fn>;
    listChoices: ReturnType<typeof vi.fn>;
  };
}
const ok = (data: unknown) => ({ ok: true as const, data });

describe('integration hub', () => {
  it('names both products on the Meta and Google cards', () => {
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
              card('meta', 'connected'),
              card('google', 'not_connected'),
              card('tiktok', 'not_connected'),
            ]}
            numbers={{ numbers: [], connect: { ready: false, limited: false } }}
            meta={null}
            scriptOrigin="https://app.sharkx.test"
          />
        </ToastProvider>
      </ProjectProvider>,
      { extra: { integrations } },
    );
    const meta = screen.getByRole('heading', { name: integrations.platform.meta }).closest('li');
    const google = screen
      .getByRole('heading', { name: integrations.platform.google })
      .closest('li');
    const tiktok = screen
      .getByRole('heading', { name: integrations.platform.tiktok })
      .closest('li');
    if (!meta || !google || !tiktok) throw new Error('missing card');
    expect(within(meta).getByText(integrations.hub.covers.facebook)).toBeTruthy();
    expect(within(meta).getByText(integrations.hub.covers.instagram)).toBeTruthy();
    expect(within(meta).getByText(integrations.hub.covers.meta)).toBeTruthy();
    expect(meta.innerHTML).toContain('M9.101 23.691');
    expect(meta.innerHTML).toContain('M7.0301.084');
    expect(within(google).getByText(integrations.hub.covers.googleAds)).toBeTruthy();
    expect(within(google).getByText(integrations.hub.covers.youtube)).toBeTruthy();
    expect(within(google).getByText(integrations.hub.covers.google)).toBeTruthy();
    expect(google.innerHTML).toContain('M23.498 6.186');
    expect(google.innerHTML).toContain('M24 9.5c3.54');
    expect(google.innerHTML).toContain('M11.8,158');
    expect(within(tiktok).queryByText(integrations.hub.covers.label)).toBeNull();
  });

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
              card('website', 'not_connected'),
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
    expect(buttonFor(integrations.platform.whatsapp).textContent).toBe(integrations.hub.addNumber);
    // A website form is a repeatable setup, not one link to one account: "Set up", never "Connect".
    expect(buttonFor(integrations.platform.website).textContent).toBe(integrations.hub.setUp);
  });
});

describe('hub card buttons and unfinished connects', () => {
  const project = {
    id: P,
    name: 'Clinic',
    city: 'Dubai',
    industry: 'Clinic',
    color: '#e70101',
    timezone: 'Asia/Dubai',
  };
  const all: HubCard[] = [
    { ...card('meta', 'connected'), release: 'fixture', accountLabel: 'Falcon Page' },
    { ...card('google', 'not_connected'), release: 'fixture', connectEnabled: true },
    { ...card('website', 'connected'), release: 'live' },
    { ...card('csv', 'not_connected'), release: 'live', connectEnabled: true },
  ];

  function show(props: Partial<Parameters<typeof HubGrid>[0]> = {}) {
    renderIntl(
      <ProjectProvider value={project}>
        <ToastProvider>
          <HubGrid
            projectId={P}
            cards={all}
            numbers={{ numbers: [], connect: { ready: false, limited: false } }}
            meta={null}
            scriptOrigin="https://app.sharkx.test"
            {...props}
          />
        </ToastProvider>
      </ProjectProvider>,
      { extra: { integrations } },
    );
  }

  beforeEach(() => {
    window.localStorage.clear();
    replace.mockClear();
  });

  it('a connected Meta or Google says Change, not Reconnect', () => {
    show();
    expect(buttonFor(integrations.platform.meta).textContent).toBe(integrations.hub.change);
    // Not connected yet: Connect.
    expect(buttonFor(integrations.platform.google).textContent).toBe(integrations.hub.connect);
  });

  it('the CSV card says Import leads, never Connect or Reconnect', () => {
    show();
    expect(buttonFor(integrations.platform.csv).textContent).toBe(integrations.hub.importLeads);
    expect(integrations.hub.importLeads).toBe('Import leads');
  });

  it('every Connect button is the Spectrum primary; Change and Add new are outlined', () => {
    show();
    const red = (name: string) => buttonFor(name).className.includes('bg-spectrum');
    expect(red(integrations.platform.google)).toBe(true);
    expect(red(integrations.platform.csv)).toBe(true);
    expect(red(integrations.platform.meta)).toBe(false);
    expect(red(integrations.platform.website)).toBe(false);
  });

  it('cards in a row share one width and one height', () => {
    show();
    const item = screen.getByRole('heading', { name: integrations.platform.google }).closest('li');
    if (!item) throw new Error('missing card');
    const list = item.parentElement;
    expect(list?.className).toContain('items-stretch');
    expect(list?.className).toContain('desk:grid-cols-2');
    expect(item.className.split(/\s+/)).toEqual(expect.arrayContaining(['w-full', 'min-w-0']));
    const card = item.firstElementChild;
    expect(card?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['h-full', 'w-full', 'min-w-0']),
    );
  });

  it('shows health chips, and no Fixture-verified chip or Test mode ribbon', () => {
    show();
    expect(screen.queryByText(integrations.release.fixture)).toBeNull();
    expect(screen.queryByText('Test mode')).toBeNull();
    expect(screen.queryByTestId('test-mode-ribbon')).toBeNull();
    expect(screen.getAllByText(integrations.release.live).length).toBeGreaterThan(0);
    expect(screen.getAllByText(integrations.health.connected).length).toBeGreaterThan(0);
    expect(screen.getAllByText(integrations.health.not_connected).length).toBeGreaterThan(0);
  });

  it('a failed sign-in says why once, and the address is cleaned so it is not shown again on every visit', async () => {
    replace.mockClear();
    show({ error: 'linkedin_account_missing' });
    expect(await screen.findByText(integrations.reason.linkedin_account_missing)).toBeTruthy();
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/p/x/integrations'));
    expect(replace).toHaveBeenCalledTimes(1);
  });

  // L6 S2: coming back from the sign-in opens the wizard at Choose Page by itself.
  it('coming back from sign-in opens Choose Page by itself, and the address is cleaned', async () => {
    const { listChoices } = await hubActions();
    listChoices.mockResolvedValue(
      ok({ choices: [{ id: '1', label: 'Falcon Page', kind: 'page' }], stage: 'account' }),
    );
    show({ resume: 'meta' });
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/p/x/integrations'));
    const dialog = await screen.findByRole('dialog', {}, { timeout: 3_000 });
    const stages = within(dialog).getByRole('list', { name: 'Step 2 of 4' });
    expect(stages.querySelector('[aria-current="step"]')?.textContent).toContain('Choose Page');
    expect(await within(dialog).findByLabelText('Falcon Page')).toBeTruthy();
  });

  it('closing it with Esc mid-flow leaves Setup not finished, with Continue and Disconnect, and focus on the card', async () => {
    const { listChoices } = await hubActions();
    listChoices.mockResolvedValue(
      ok({ choices: [{ id: '1', label: 'Falcon Page', kind: 'page' }], stage: 'account' }),
    );
    show({ resume: 'meta' });
    const dialog = await screen.findByRole('dialog', {}, { timeout: 3_000 });
    await within(dialog).findByLabelText('Falcon Page');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(buttonFor(integrations.platform.meta).textContent).toBe(integrations.hub.continue);
    expect(buttonFor(integrations.platform.meta).className).toContain('bg-spectrum');
    expect(screen.getByText(integrations.hub.unfinished)).toBeTruthy();
    expect(disconnectButtonFor(integrations.platform.meta)).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(buttonFor(integrations.platform.meta)));
  });

  it('opening the page later or reloading opens nothing: Continue is on the card', async () => {
    window.localStorage.setItem(`sharkx:connect-pending:${P}:meta`, String(Date.now()));
    show();
    await waitFor(() =>
      expect(buttonFor(integrations.platform.meta).textContent).toBe(integrations.hub.continue),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a stale Continue offers a fresh sign-in, and a double click starts exactly one', async () => {
    const { listChoices, startConnect } = await hubActions();
    listChoices.mockResolvedValue(ok({ choices: [], stage: 'account' }));
    startConnect.mockReset();
    startConnect.mockResolvedValue(
      ok({
        platform: 'meta',
        steps: [],
        oauthUrl: 'https://www.facebook.com/dialog/oauth?state=s',
      }),
    );
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, 'location', { value: { ...original, assign }, writable: true });
    try {
      window.localStorage.setItem(`sharkx:connect-pending:${P}:meta`, String(Date.now()));
      show();
      await waitFor(() =>
        expect(buttonFor(integrations.platform.meta).textContent).toBe(integrations.hub.continue),
      );
      fireEvent.click(buttonFor(integrations.platform.meta));
      const dialog = await screen.findByRole('dialog', {}, { timeout: 3_000 });
      const again = await within(dialog).findByRole('button', {
        name: integrations.source.signInAgain,
      });
      fireEvent.click(again);
      fireEvent.click(again);
      await waitFor(() =>
        expect(assign).toHaveBeenCalledWith('https://www.facebook.com/dialog/oauth?state=s'),
      );
      expect(startConnect).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'location', { value: original, writable: true });
    }
  });

  it('going Back from a resumed dialog to the sign-in step gives a live button, not a dead end', async () => {
    const { listChoices } = await hubActions();
    listChoices.mockResolvedValue(
      ok({ choices: [{ id: '1', label: 'Falcon Page', kind: 'page' }], stage: 'account' }),
    );
    show({ resume: 'meta' });
    const dialog = await screen.findByRole('dialog', {}, { timeout: 3_000 });
    await within(dialog).findByLabelText('Falcon Page');
    fireEvent.click(within(dialog).getByRole('button', { name: integrations.wizard.back }));
    const go = await within(dialog).findByRole('button', { name: /Continue to Meta Lead Ads/ });
    expect((go as HTMLButtonElement).disabled).toBe(false);
  });

  it('a double click on Connect starts one connect', async () => {
    const { startConnect } = await hubActions();
    startConnect.mockReset();
    startConnect.mockReturnValue(new Promise(() => {}));
    show();
    const connect = buttonFor(integrations.platform.google);
    fireEvent.click(connect);
    fireEvent.click(connect);
    expect(startConnect).toHaveBeenCalledTimes(1);
  });

  it('an unfinished connect is remembered after a reload, and Continue opens at the choose step', async () => {
    window.localStorage.setItem(`sharkx:connect-pending:${P}:google`, String(Date.now()));
    show();
    await waitFor(() =>
      expect(buttonFor(integrations.platform.google).textContent).toBe(integrations.hub.continue),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    const { readGoogleWebhook } = await import('../../lib/actions/hub.ts');
    vi.mocked(readGoogleWebhook).mockResolvedValue({
      ok: true,
      data: { url: 'https://api.test/w', key: 'k' },
    } as never);
    fireEvent.click(buttonFor(integrations.platform.google));
    const dialog = await screen.findByRole('dialog', {}, { timeout: 3_000 });
    expect(within(dialog).getByRole('list', { name: 'Step 2 of 3' })).toBeTruthy();
  });

  it('a marker older than a day is ignored', async () => {
    window.localStorage.setItem(
      `sharkx:connect-pending:${P}:google`,
      String(Date.now() - 25 * 60 * 60 * 1000),
    );
    show();
    await waitFor(() => expect(screen.queryByText(integrations.hub.unfinished)).toBeNull());
    expect(buttonFor(integrations.platform.google).textContent).toBe(integrations.hub.connect);
  });

  it('Connect opens the dialog at once with a skeleton, only the dialog waits', async () => {
    const { startConnect } = await import('../../lib/actions/hub.ts');
    let release: (v: unknown) => void = () => {};
    vi.mocked(startConnect).mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }) as never,
    );
    show();
    fireEvent.click(buttonFor(integrations.platform.csv));
    const dialog = await screen.findByRole('dialog', {}, { timeout: 3_000 });
    expect(within(dialog).getByRole('status', { name: integrations.source.loading })).toBeTruthy();
    // The cards behind are still there and nothing else is replaced by a loader.
    expect(screen.getAllByRole('heading', { level: 2, hidden: true }).length).toBeGreaterThan(2);
    release({
      ok: true,
      data: {
        platform: 'csv',
        integrationId: null,
        steps: [{ kind: 'upload', labelKey: 'wizard.step.upload' }],
        release: 'live',
        connectEnabled: true,
        reasonKey: null,
      },
    });
    await waitFor(() =>
      expect(
        within(dialog).queryByRole('status', { name: integrations.source.loading }),
      ).toBeNull(),
    );
    expect(within(dialog).getByText(integrations.csv.step1)).toBeTruthy();
  });
});

describe('TikTok card (F9a)', () => {
  const project = {
    id: P,
    name: 'Clinic',
    city: 'Dubai',
    industry: 'Clinic',
    color: '#e70101',
    timezone: 'Asia/Dubai',
  };
  const tiktok = (over: Partial<HubCard>): HubCard => ({
    ...card('tiktok', 'not_connected'),
    release: 'awaiting',
    connectEnabled: false,
    reasonKey: 'awaiting',
    ...over,
  });
  function showCards(cards: HubCard[], resume: 'tiktok' | null = null) {
    window.localStorage.clear();
    renderIntl(
      <ProjectProvider value={project}>
        <ToastProvider>
          <HubGrid
            projectId={P}
            cards={cards}
            numbers={{ numbers: [], connect: { ready: false, limited: false } }}
            meta={null}
            scriptOrigin="https://app.sharkx.test"
            resume={resume}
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

  it('without credentials: a full card with Connect off and "Coming soon.", not greyed out', () => {
    showCards([tiktok({})]);
    const item = itemOf(integrations.platform.tiktok);
    expect(within(item).queryByText(integrations.hub.mask.soon)).toBeNull(); // no longer greyed
    expect(item.querySelector('[inert]')).toBeNull();
    expect(within(item).getByText(integrations.reason.awaiting)).toBeTruthy();
    const button = within(item).getByRole('button') as HTMLButtonElement;
    expect(button.textContent).toBe(integrations.hub.connect);
    expect(button.disabled).toBe(true);
    expect(within(item).getByText(integrations.health.not_connected)).toBeTruthy();
    // LinkedIn and Snapchat were behind their label until F9b; their cards are covered in the F9b block below.
  });

  it('with credentials: Connect works, with no Test mode ribbon or Fixture-verified chip', () => {
    showCards([tiktok({ release: 'fixture', connectEnabled: true, reasonKey: null })]);
    const item = itemOf(integrations.platform.tiktok);
    expect(within(item).queryByTestId('test-mode-ribbon')).toBeNull();
    expect(within(item).queryByText(integrations.release.fixture)).toBeNull();
    expect(within(item).getByText(integrations.health.not_connected)).toBeTruthy();
    const button = within(item).getByRole('button') as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.className).toContain('bg-spectrum');
  });

  it('a connected TikTok says Change, like Meta and Google', () => {
    showCards([
      tiktok({
        release: 'fixture',
        status: 'connected',
        connectEnabled: true,
        reasonKey: null,
        accountLabel: 'Lumiere Aesthetics',
      }),
    ]);
    const item = itemOf(integrations.platform.tiktok);
    expect(buttonFor(integrations.platform.tiktok).textContent).toBe(integrations.hub.change);
    expect(within(item).getByText('Lumiere Aesthetics')).toBeTruthy();
  });

  it('coming back from TikTok sign-in opens the second step; closing it leaves Continue on the card', async () => {
    const { listChoices } = await hubActions();
    listChoices.mockResolvedValue(ok({ choices: [], stage: 'account' }));
    replace.mockClear();
    showCards([tiktok({ release: 'fixture', connectEnabled: true, reasonKey: null })], 'tiktok');
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/p/x/integrations'));
    const dialog = await screen.findByRole('dialog', {}, { timeout: 3_000 });
    expect(within(dialog).getByRole('list', { name: 'Step 2 of 4' })).toBeTruthy();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const item = itemOf(integrations.platform.tiktok);
    expect(buttonFor(integrations.platform.tiktok).textContent).toBe(integrations.hub.continue);
    expect(within(item).getByText(integrations.hub.unfinished)).toBeTruthy();
  });

  it('says in plain words what is wrong when a note has words, and shows nothing for a note that has none', () => {
    showCards([
      tiktok({
        release: 'fixture',
        status: 'needs_attention',
        connectEnabled: true,
        reasonKey: null,
        note: 'webhook_off',
      }),
    ]);
    expect(
      within(itemOf(integrations.platform.tiktok)).getByText(integrations.note.webhook_off),
    ).toBeTruthy();
  });

  it.each(['no_leads_14_days', 'webhook_errors'] as const)(
    'says why a connection needs attention: %s (R20 S3)',
    (code) => {
      showCards([
        tiktok({
          release: 'fixture',
          status: 'needs_attention',
          connectEnabled: true,
          reasonKey: null,
          note: code,
        }),
      ]);
      const words: Record<string, string> = integrations.note;
      expect(words[code]).toBeTruthy();
      expect(
        within(itemOf(integrations.platform.tiktok)).getByText(words[code] as string),
      ).toBeTruthy();
    },
  );

  it('a broken TikTok says to reconnect, and an unknown note stays silent', () => {
    showCards([
      tiktok({
        release: 'fixture',
        status: 'broken',
        connectEnabled: true,
        reasonKey: null,
        note: 'tiktok_access',
      }),
    ]);
    const item = itemOf(integrations.platform.tiktok);
    expect(within(item).getByText(integrations.note.tiktok_access)).toBeTruthy();
    expect(buttonFor(integrations.platform.tiktok).textContent).toBe(integrations.hub.reconnect);
  });

  it('a note with no words in the catalog is not shown (no raw codes on screen)', () => {
    showCards([
      tiktok({
        release: 'fixture',
        status: 'needs_attention',
        connectEnabled: true,
        reasonKey: null,
        note: 'some_code_without_words',
      }),
    ]);
    expect(screen.queryByText(/some_code_without_words/)).toBeNull();
  });
});

describe.each(['linkedin', 'snapchat'] as const)('%s card (F9b)', (platform) => {
  const project = {
    id: P,
    name: 'Clinic',
    city: 'Dubai',
    industry: 'Clinic',
    color: '#e70101',
    timezone: 'Asia/Dubai',
  };
  const polled = (over: Partial<HubCard>): HubCard => ({
    ...card(platform, 'not_connected'),
    release: 'awaiting',
    connectEnabled: false,
    reasonKey: 'awaiting',
    ...over,
  });
  function showCards(cards: HubCard[], resume: typeof platform | null = null) {
    window.localStorage.clear();
    renderIntl(
      <ProjectProvider value={project}>
        <ToastProvider>
          <HubGrid
            projectId={P}
            cards={cards}
            numbers={{ numbers: [], connect: { ready: false, limited: false } }}
            meta={null}
            scriptOrigin="https://app.sharkx.test"
            resume={resume}
          />
        </ToastProvider>
      </ProjectProvider>,
      { extra: { integrations } },
    );
  }
  const itemOf = () => {
    const item = screen
      .getByRole('heading', { name: integrations.platform[platform] })
      .closest('li');
    if (!item) throw new Error(`missing card for ${platform}`);
    return item;
  };
  const primary = (item: ParentNode) => {
    const button = item.querySelector<HTMLButtonElement>(`[data-hub-primary="${platform}"]`);
    if (!button) throw new Error(`missing primary button for ${platform}`);
    return button;
  };

  it('without credentials: a full card with Connect off and "Coming soon.", not greyed out', () => {
    showCards([polled({})]);
    const item = itemOf();
    expect(within(item).queryByText(integrations.hub.mask.soon)).toBeNull();
    expect(item.querySelector('[inert]')).toBeNull();
    expect(within(item).getByText(integrations.reason.awaiting)).toBeTruthy();
    const button = within(item).getByRole('button') as HTMLButtonElement;
    expect(button.textContent).toBe(integrations.hub.connect);
    expect(button.disabled).toBe(true);
    expect(within(item).getByText(integrations.health.not_connected)).toBeTruthy();
  });

  it('with credentials: Connect works, with no Test mode ribbon or Fixture-verified chip', () => {
    showCards([polled({ release: 'fixture', connectEnabled: true, reasonKey: null })]);
    const item = itemOf();
    expect(within(item).queryByTestId('test-mode-ribbon')).toBeNull();
    expect(within(item).queryByText(integrations.release.fixture)).toBeNull();
    expect(within(item).getByText(integrations.health.not_connected)).toBeTruthy();
    const button = within(item).getByRole('button') as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.className).toContain('bg-spectrum');
  });

  it('a connected one says Change and shows its ad account, like Meta, Google and TikTok', () => {
    showCards([
      polled({
        release: 'fixture',
        status: 'connected',
        connectEnabled: true,
        reasonKey: null,
        accountLabel: 'Falcon Properties',
      }),
    ]);
    const item = itemOf();
    expect(primary(item).textContent).toBe(integrations.hub.change);
    expect(within(item).getByText('Falcon Properties')).toBeTruthy();
  });

  it('coming back from its sign-in opens the second step; closing it leaves Continue on the card', async () => {
    const { listChoices } = await hubActions();
    listChoices.mockResolvedValue(ok({ choices: [], stage: 'account' }));
    replace.mockClear();
    showCards([polled({ release: 'fixture', connectEnabled: true, reasonKey: null })], platform);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/p/x/integrations'));
    const dialog = await screen.findByRole('dialog', {}, { timeout: 3_000 });
    expect(within(dialog).getByRole('list', { name: 'Step 2 of 4' })).toBeTruthy();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const item = itemOf();
    expect(primary(item).textContent).toBe(integrations.hub.continue);
    expect(within(item).getByText(integrations.hub.unfinished)).toBeTruthy();
  });

  it('a refused connection says to reconnect, in plain words', () => {
    showCards([
      polled({
        release: 'fixture',
        status: 'broken',
        connectEnabled: true,
        reasonKey: null,
        note: `${platform}_access`,
      }),
    ]);
    const item = itemOf();
    expect(
      within(item).getByText(
        integrations.note[`${platform}_access` as 'linkedin_access' | 'snapchat_access'],
      ),
    ).toBeTruthy();
    expect(primary(item).textContent).toBe(integrations.hub.reconnect);
  });

  it.each([
    [7, 'expires_in_7_days'],
    [3, 'expires_in_3_days'],
    [1, 'expires_in_1_days'],
  ] as const)('%s days before the sign-in ends it says so and offers Reconnect', (_d, note) => {
    showCards([
      polled({
        release: 'fixture',
        status: 'needs_attention',
        connectEnabled: true,
        reasonKey: null,
        note,
      }),
    ]);
    const item = itemOf();
    expect(within(item).getByText(integrations.note[note])).toBeTruthy();
    expect(primary(item).textContent).toBe(integrations.hub.reconnect);
  });

  it('an expired sign-in says so and offers Reconnect', () => {
    showCards([
      polled({
        release: 'fixture',
        status: 'broken',
        connectEnabled: true,
        reasonKey: null,
        note: 'token_expired',
      }),
    ]);
    const item = itemOf();
    expect(within(item).getByText(integrations.note.token_expired)).toBeTruthy();
    expect(primary(item).textContent).toBe(integrations.hub.reconnect);
  });

  it.runIf(platform === 'linkedin')('a retired API version says so and offers Reconnect', () => {
    showCards([
      polled({
        release: 'fixture',
        status: 'broken',
        connectEnabled: true,
        reasonKey: null,
        note: 'linkedin_version',
      }),
    ]);
    const item = itemOf();
    expect(within(item).getByText(integrations.note.linkedin_version)).toBeTruthy();
    expect(primary(item).textContent).toBe(integrations.hub.reconnect);
  });

  it.runIf(platform === 'snapchat')('says when a chosen form has no lead webhook', () => {
    showCards([
      polled({
        release: 'fixture',
        status: 'needs_attention',
        connectEnabled: true,
        reasonKey: null,
        note: 'snapchat_webhook_missing',
      }),
    ]);
    expect(within(itemOf()).getByText(integrations.note.snapchat_webhook_missing)).toBeTruthy();
  });
});
