// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import errors from '../../../messages/en/errors.json';
import inbox from '../../../messages/en/inbox.json';
import leads from '../../../messages/en/leads.json';
import type { InboxChat } from '../../contracts/inbox.ts';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { messages, renderIntl } from '../../test/render.tsx';
import { ProjectProvider } from '../shell/project-context.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { ThreadPane } from './thread-pane.tsx';

const catalogs = { ...messages, inbox, leads, errors };

const markChatRead = vi.fn(async (input: { conversationId: string }) => ({
  ok: true as const,
  data: { readUpTo: '2026-06-15T11:00:00.000Z', conversationId: input.conversationId },
}));

vi.mock('../../lib/actions/inbox.ts', () => ({
  markChatRead: (input: { conversationId: string }) => markChatRead(input),
}));
vi.mock('../../lib/actions/leads.ts', () => ({ markLead: vi.fn(), leadReasons: vi.fn() }));
vi.mock('../../lib/i18n/navigation.ts', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/p/x/inbox',
}));

const P = '11111111-1111-4111-8111-111111111111';
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const MSG_A = '11111111-1111-4111-8111-111111111111';
const MSG_B = '22222222-2222-4222-8222-222222222222';

const project = {
  id: P,
  name: 'Lumière Aesthetics',
  city: 'Dubai',
  industry: 'Aesthetic clinic',
  color: '#e70101',
  timezone: 'Asia/Dubai',
};

type IoCallback = (entries: IntersectionObserverEntry[]) => void;
let ioCb: IoCallback | null = null;
let observed: Element[] = [];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  markChatRead.mockClear();
  ioCb = null;
  observed = [];
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => 'visible',
  });
  // jsdom has no Element.scrollTo.
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: IoCallback) {
        ioCb = cb;
      }
      observe(el: Element) {
        observed.push(el);
      }
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const chatOf = (id: string, unread: number): InboxChat => ({
  conversationId: id,
  numberId: A,
  numberLabel: 'Main',
  contactId: id,
  contactName: 'Ada',
  contactPhone: '+971503333333',
  contactPhoneDisplay: '+971 50 333 3333',
  lastMessageAt: '2026-06-15T11:00:00.000Z',
  lastInboundAt: '2026-06-15T11:00:00.000Z',
  lastOutboundAt: null,
  lastPreview: 'hi',
  lastType: 'text',
  lead: null,
  numberHealth: 'connected',
  unreadCount: unread,
});

const msg = (id: string): WaChatMessage => ({
  id,
  direction: 'in',
  origin: 'customer',
  type: 'text',
  text: 'hi',
  ts: '2026-06-15T11:00:00.000Z',
});

function wrap(id: string, messageId: string, onMarkedRead: () => void = vi.fn()) {
  return renderIntl(
    <ToastProvider>
      <ProjectProvider value={project}>
        <ThreadPane
          projectId={P}
          chat={chatOf(id, 2)}
          messages={[msg(messageId)]}
          number={null}
          nextCursor={null}
          loadingEarlier={false}
          showBack={false}
          showDetailsButton={false}
          onBack={vi.fn()}
          onDetails={vi.fn()}
          onLoadEarlier={vi.fn()}
          onMarkedRead={onMarkedRead}
        />
      </ProjectProvider>
    </ToastProvider>,
    { extra: { inbox, leads, errors } },
  );
}

/** Same-instance harness so markingIds persists across A→B switches. */
function MarkReadHarness({ id }: { id: string }) {
  return (
    <ToastProvider>
      <ProjectProvider value={project}>
        <ThreadPane
          projectId={P}
          chat={chatOf(id, 2)}
          messages={[msg(id === A ? MSG_A : MSG_B)]}
          number={null}
          nextCursor={null}
          loadingEarlier={false}
          showBack={false}
          showDetailsButton={false}
          onBack={vi.fn()}
          onDetails={vi.fn()}
          onLoadEarlier={vi.fn()}
          onMarkedRead={vi.fn()}
        />
      </ProjectProvider>
    </ToastProvider>
  );
}

/** MessageList observes top then bottom; fire the bottom sentinel. */
function fireBottom(visible: boolean) {
  const bottom = observed.at(-1);
  if (!bottom || !ioCb) return;
  ioCb([
    {
      isIntersecting: visible,
      target: bottom,
    } as unknown as IntersectionObserverEntry,
  ]);
}

describe('ThreadPane mark-read (plan D4)', () => {
  it('does not mark when the bottom sentinel is not visible', async () => {
    wrap(A, MSG_A);
    expect(observed.length).toBeGreaterThan(0);
    await act(async () => {
      fireBottom(false);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(markChatRead).not.toHaveBeenCalled();
  });

  it('marks when bottom is visible and the tab is visible (deep-link / open)', async () => {
    wrap(A, MSG_A);
    expect(observed.length).toBeGreaterThan(0);
    // Commit bottomVisible before advancing the 800 ms debounce.
    await act(async () => {
      fireBottom(true);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(850);
    });
    expect(markChatRead).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: A, projectId: P }),
    );
  });

  it('never marks when the tab is hidden (background / polling alone)', async () => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    wrap(A, MSG_A);
    await act(async () => {
      fireBottom(true);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(markChatRead).not.toHaveBeenCalled();
  });

  it('rapid A then B still marks B (per-conversation marking)', async () => {
    const { rerender } = renderIntl(<MarkReadHarness id={A} />, {
      extra: { inbox, leads, errors },
    });
    await act(async () => {
      fireBottom(true);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    rerender(
      <NextIntlClientProvider locale="en" messages={catalogs}>
        <MarkReadHarness id={B} />
      </NextIntlClientProvider>,
    );
    await act(async () => {
      fireBottom(true);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(850);
    });
    expect(markChatRead.mock.calls.some((c) => c[0]?.conversationId === B)).toBe(true);
  });
});
