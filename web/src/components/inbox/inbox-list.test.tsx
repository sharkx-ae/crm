// @vitest-environment jsdom
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import inbox from '../../../messages/en/inbox.json';
import integrations from '../../../messages/en/integrations.json';
import chatsJson from '../../../tests/fixtures/inbox/chats.json';
import summaryJson from '../../../tests/fixtures/inbox/summary.json';
import { inboxChatsPage, inboxSummary } from '../../contracts/inbox.ts';
import { renderIntl } from '../../test/render.tsx';
import { ProjectProvider } from '../shell/project-context.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { ChatList } from './chat-list.tsx';
import { ChatSearch } from './chat-search.tsx';
import { InboxBanners } from './inbox-banners.tsx';
import { InboxTabs } from './inbox-tabs.tsx';
import { NumberMenu } from './number-menu.tsx';
import { SyncBar } from './sync-bar.tsx';

vi.mock('../../lib/i18n/navigation.ts', () => ({
  Link: ({ href, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest} />
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/p/x/inbox',
}));

const P = '11111111-1111-4111-8111-111111111111';
const project = {
  id: P,
  name: 'Lumière Aesthetics',
  city: 'Dubai',
  industry: 'Aesthetic clinic',
  color: '#e70101',
  timezone: 'Asia/Dubai',
};

const summary = inboxSummary.parse(summaryJson);
const chatsPage = inboxChatsPage.parse(chatsJson);

const extra = { inbox, integrations };

function wrap(node: ReactNode) {
  return renderIntl(
    <ToastProvider>
      <ProjectProvider value={project}>{node}</ProjectProvider>
    </ToastProvider>,
    { extra },
  );
}

describe('InboxTabs', () => {
  it('shows the Unread count and none on All', () => {
    wrap(<InboxTabs tab="unread" unreadCount={3} onChange={vi.fn()} />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs[0]?.textContent).toContain('Unread');
    expect(tabs[0]?.textContent).toContain('3');
    expect(tabs[1]?.textContent).toBe('All');
  });

  it('calls onChange when All is activated', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    wrap(<InboxTabs tab="unread" unreadCount={3} onChange={onChange} />);
    await user.click(screen.getByRole('tab', { name: /All/i }));
    expect(onChange).toHaveBeenCalledWith('all');
  });
});

describe('InboxTabs (R9)', () => {
  it('has Unread, All, Recent and Starred, and reports the one activated', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    wrap(<InboxTabs tab="all" unreadCount={0} onChange={onChange} />);
    expect(
      screen.getAllByRole('tab').map((t) => t.textContent?.replace(/\d+/g, '').trim()),
    ).toEqual(['Unread', 'All', 'Recent', 'Starred']);
    await user.click(screen.getByRole('tab', { name: /Starred/i }));
    expect(onChange).toHaveBeenCalledWith('starred');
    await user.click(screen.getByRole('tab', { name: /Recent/i }));
    expect(onChange).toHaveBeenCalledWith('recent');
  });
});

describe('SyncBar (R9)', () => {
  it('shows the import as a 0 to 100 bar and disappears when no number is syncing', () => {
    const { unmount } = wrap(<SyncBar numbers={summary.numbers} />);
    const bar = screen.getByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('40');
    expect(screen.getByText('40%')).toBeTruthy();
    expect(screen.getByText(/Importing chats from Sales/)).toBeTruthy();
    unmount();
    const { container, unmount: unmount2 } = wrap(
      <SyncBar numbers={summary.numbers.map((n) => ({ ...n, syncState: 'done', syncPct: 100 }))} />,
    );
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(container.textContent).not.toMatch(/Importing/);
    unmount2();
    // Still flagged syncing but already at 100%: gone too.
    const again = wrap(
      <SyncBar
        numbers={summary.numbers.map((n) => ({ ...n, syncState: 'syncing', syncPct: 100 }))}
      />,
    );
    expect(again.container.textContent).not.toMatch(/Importing/);
  });
});

describe('ChatList (R9)', () => {
  const base = {
    openId: null,
    filtered: false,
    hasNumbers: true,
    nextCursor: null,
    loadingMore: false,
    onOpen: vi.fn(),
    onLoadMore: vi.fn(),
    onClearFilters: vi.fn(),
  };

  it('stars a chat from its row without opening it', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const onToggleStar = vi.fn();
    wrap(
      <ChatList
        {...base}
        chats={chatsPage.chats}
        tab="all"
        onOpen={onOpen}
        onToggleStar={onToggleStar}
      />,
    );
    const first = chatsPage.chats[0];
    await user.click(screen.getAllByRole('button', { name: 'Star chat' })[0] as HTMLElement);
    expect(onToggleStar).toHaveBeenCalledWith(first?.conversationId, true);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('shows a starred chat as pressed and offers to remove the star', async () => {
    const user = userEvent.setup();
    const onToggleStar = vi.fn();
    const chats = chatsPage.chats.map((c, i) => ({ ...c, starred: i === 0 }));
    wrap(<ChatList {...base} chats={chats} tab="starred" onToggleStar={onToggleStar} />);
    const on = screen.getByRole('button', { name: 'Remove star' });
    expect(on.getAttribute('aria-pressed')).toBe('true');
    await user.click(on);
    expect(onToggleStar).toHaveBeenCalledWith(chats[0]?.conversationId, false);
  });

  it('has its own empty message on Recent and Starred', () => {
    const { unmount } = wrap(
      <ChatList {...base} chats={[]} tab="starred" onToggleStar={vi.fn()} />,
    );
    expect(screen.getByText(/No starred chats yet/)).toBeTruthy();
    unmount();
    wrap(<ChatList {...base} chats={[]} tab="recent" onToggleStar={vi.fn()} />);
    expect(screen.getByText(/last 7 days/)).toBeTruthy();
  });

  it('shows skeleton rows while a number is still importing, instead of "No chats yet"', () => {
    wrap(<ChatList {...base} chats={[]} tab="all" syncing onToggleStar={vi.fn()} />);
    expect(screen.getByRole('status').getAttribute('aria-busy')).toBe('true');
    expect(screen.queryByText(/No chats yet/)).toBeNull();
  });
});

describe('NumberMenu', () => {
  const [main, sales] = summary.numbers;
  const base = { numbers: summary.numbers, selectedId: null, unreadAll: 120, onSelect: vi.fn() };

  it('lists All numbers and each number, with its health in words and its unread chats', async () => {
    const user = userEvent.setup();
    wrap(<NumberMenu {...base} />);
    await user.click(screen.getByRole('button', { name: 'WhatsApp number: All numbers' }));
    const rows = await screen.findAllByRole('menuitemradio');
    expect(rows).toHaveLength(3);
    expect(rows[0]?.getAttribute('aria-checked')).toBe('true');
    expect(rows[0]?.textContent).toMatch(/2 WhatsApp numbers.*99\+ unread/);
    expect(rows[1]?.textContent).toContain('Main');
    expect(rows[1]?.textContent).toContain(`${main?.phoneE164} · Connected`);
    expect(rows[1]?.textContent).toContain('2 unread');
    expect(rows[2]?.textContent).toContain(
      integrations.whatsapp.health[sales?.health ?? 'connected'],
    );
  });

  it('chooses a number, goes back to all, and does nothing when the same one is picked again', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const { unmount } = wrap(<NumberMenu {...base} onSelect={onSelect} />);
    await user.click(screen.getByRole('button', { name: /WhatsApp number/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: /Sales/ }));
    expect(onSelect).toHaveBeenCalledWith(sales?.id);
    unmount();

    onSelect.mockClear();
    wrap(<NumberMenu {...base} selectedId={sales?.id ?? null} onSelect={onSelect} />);
    const trigger = screen.getByRole('button', { name: 'WhatsApp number: Sales' });
    await user.click(trigger);
    await user.click(await screen.findByRole('menuitemradio', { name: /Sales/ }));
    expect(onSelect).not.toHaveBeenCalled();
    await user.click(trigger);
    await user.click(await screen.findByRole('menuitemradio', { name: /All numbers/ }));
    expect(onSelect).toHaveBeenCalledWith(null);
  });

  it('works by keyboard, and names a number without a label by its phone', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const numbers = summary.numbers.map((n) => ({ ...n, label: null }));
    wrap(<NumberMenu {...base} numbers={numbers} onSelect={onSelect} />);
    screen.getByRole('button', { name: /WhatsApp number/ }).focus();
    await user.keyboard('{Enter}');
    expect(
      await screen.findByRole('menuitemradio', { name: new RegExp(`\\${main?.phoneE164}`) }),
    ).toBeTruthy();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onSelect).toHaveBeenCalledWith(main?.id);
  });
});

describe('ChatList: which number a chat is on', () => {
  const base = {
    chats: chatsPage.chats,
    openId: null,
    tab: 'all' as const,
    filtered: false,
    hasNumbers: true,
    nextCursor: null,
    loadingMore: false,
    onOpen: vi.fn(),
    onToggleStar: vi.fn(),
    onLoadMore: vi.fn(),
    onClearFilters: vi.fn(),
  };
  it('is said on each row while numbers are mixed, and not once one is chosen', () => {
    const names = new Map(summary.numbers.map((n) => [n.id, `Line ${n.label}`]));
    const { unmount } = wrap(<ChatList {...base} numberNames={names} />);
    expect(screen.getAllByText(/^Line /)).toHaveLength(chatsPage.chats.length);
    unmount();
    wrap(<ChatList {...base} />);
    expect(screen.queryByText(/^Line /)).toBeNull();
  });
});

describe('ChatSearch', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('debounces 300 ms and ignores under 2 chars; q never needed in URL', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onChange = vi.fn();
    wrap(<ChatSearch value="" onChange={onChange} />);
    const input = screen.getByRole('searchbox');
    await user.type(input, 'a');
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toMatch(/at least 2/i);
    await user.type(input, 'da');
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(onChange).toHaveBeenCalledWith('ada');
  });

  it('announces search_too_broad with a clear action', async () => {
    const user = userEvent.setup();
    const onClear = vi.fn();
    wrap(<ChatSearch value="consult" onChange={vi.fn()} broad onClearBroad={onClear} />);
    expect(screen.getByText(/took too long/i)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Clear/i }));
    expect(onClear).toHaveBeenCalled();
  });
});

describe('ChatList loading', () => {
  it('shows a loading skeleton instead of the empty unread state', () => {
    wrap(
      <ChatList
        chats={[]}
        openId={null}
        tab="unread"
        filtered={false}
        hasNumbers
        loading
        nextCursor={null}
        loadingMore={false}
        onOpen={vi.fn()}
        onToggleStar={vi.fn()}
        onLoadMore={vi.fn()}
        onClearFilters={vi.fn()}
      />,
    );
    expect(screen.getByRole('status', { busy: true })).toBeTruthy();
    expect(screen.queryByText(/all caught up/i)).toBeNull();
  });
});

describe('ChatList', () => {
  it('shows unread pill capped at 99+, You: prefix, and media type label', () => {
    wrap(
      <ChatList
        chats={chatsPage.chats}
        openId={null}
        tab="all"
        filtered={false}
        hasNumbers
        nextCursor={null}
        loadingMore={false}
        onOpen={vi.fn()}
        onToggleStar={vi.fn()}
        onLoadMore={vi.fn()}
        onClearFilters={vi.fn()}
      />,
    );
    expect(screen.getByLabelText('2 unread messages').textContent).toBe('2');
    expect(screen.getByLabelText('120 unread messages').textContent).toBe('99+');
    expect(screen.getByText(/You: See you Thursday/)).toBeTruthy();
    expect(screen.getByText('Photo')).toBeTruthy();
  });

  it('opens a chat on click', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    wrap(
      <ChatList
        chats={chatsPage.chats}
        openId={null}
        tab="all"
        filtered={false}
        hasNumbers
        nextCursor={null}
        loadingMore={false}
        onOpen={onOpen}
        onToggleStar={vi.fn()}
        onLoadMore={vi.fn()}
        onClearFilters={vi.fn()}
      />,
    );
    await user.click(screen.getByRole('button', { name: /Ada Lovelace/i }));
    expect(onOpen).toHaveBeenCalledWith(chatsPage.chats[0]?.conversationId);
  });

  it('marks the open row with aria-current', () => {
    wrap(
      <ChatList
        chats={chatsPage.chats}
        openId={chatsPage.chats[0]?.conversationId ?? null}
        tab="all"
        filtered={false}
        hasNumbers
        nextCursor={null}
        loadingMore={false}
        onOpen={vi.fn()}
        onToggleStar={vi.fn()}
        onLoadMore={vi.fn()}
        onClearFilters={vi.fn()}
      />,
    );
    const current = screen.getByRole('button', { current: true });
    expect(within(current).getByText('Ada Lovelace')).toBeTruthy();
  });
});

describe('InboxBanners', () => {
  it('shows fix connection for unhealthy numbers (the import progress is the SyncBar, not a banner)', () => {
    wrap(<InboxBanners summary={summary} projectId={P} />);
    expect(screen.queryByText(/Importing chat history/)).toBeNull();
    expect(screen.getByRole('link', { name: /Fix connection/i }).getAttribute('href')).toBe(
      `/p/${P}/integrations`,
    );
  });
});
