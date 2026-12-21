// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import errors from '../../../messages/en/errors.json';
import inbox from '../../../messages/en/inbox.json';
import leads from '../../../messages/en/leads.json';
import type { InboxChat } from '../../contracts/inbox.ts';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { renderIntl } from '../../test/render.tsx';
import { ProjectProvider } from '../shell/project-context.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { ThreadPane } from './thread-pane.tsx';

// R8: what the thread does around the reply box: the 24 h window closing while the chat stays open, a Retry that fails,
// and a message that could not be confirmed.

const send = vi.fn();
const retry = vi.fn();
vi.mock('../../lib/actions/inbox.ts', () => ({
  markChatRead: vi.fn(async () => ({ ok: true, data: {} })),
  sendWhatsAppMessage: (...a: unknown[]) => send(...a),
  retryWhatsAppMessage: (...a: unknown[]) => retry(...a),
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
const C = '22222222-2222-4222-8222-222222222222';
const project = {
  id: P,
  name: 'Lumière Aesthetics',
  city: 'Dubai',
  industry: 'Aesthetic clinic',
  color: '#e70101',
  timezone: 'Asia/Dubai',
};
const T0 = Date.parse('2026-12-20T12:00:00.000Z');
const HOUR = 3_600_000;

const chat = (lastInboundAt: string): InboxChat => ({
  starred: false,
  conversationId: C,
  numberId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  numberLabel: 'Main',
  contactId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  contactName: 'Ada',
  contactPhone: '+971503333333',
  contactPhoneDisplay: '+971 50 333 3333',
  lastMessageAt: lastInboundAt,
  lastInboundAt,
  lastOutboundAt: null,
  lastPreview: 'hi',
  lastType: 'text',
  lead: null,
  numberHealth: 'connected',
  unreadCount: 0,
});

const message = (over: Partial<WaChatMessage> = {}): WaChatMessage => ({
  id: '33333333-3333-4333-8333-333333333333',
  direction: 'in',
  origin: 'customer',
  type: 'text',
  text: 'hi',
  ts: '2026-12-20T11:00:00.000Z',
  ...over,
});

function pane(o: { canSend?: boolean; lastInboundAt?: string; messages?: WaChatMessage[] } = {}) {
  return renderIntl(
    <ToastProvider>
      <ProjectProvider value={project}>
        <ThreadPane
          projectId={P}
          chat={chat(o.lastInboundAt ?? new Date(T0 - HOUR).toISOString())}
          messages={o.messages ?? [message()]}
          number={null}
          nextCursor={null}
          loadingEarlier={false}
          showBack={false}
          onToggleStar={vi.fn()}
          onBack={vi.fn()}
          onLoadEarlier={vi.fn()}
          onMarkedRead={vi.fn()}
          canSend={o.canSend ?? true}
        />
      </ProjectProvider>
    </ToastProvider>,
    { extra: { inbox, leads, errors } },
  );
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(T0);
  send.mockReset();
  retry.mockReset();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('ThreadPane reply box (R8)', () => {
  it('a client user without whatsapp.send keeps the read-only bar and no text box', () => {
    pane({ canSend: false });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText(/Read only/)).toBeTruthy();
  });

  it('turns itself off when the window closes while the chat stays open', () => {
    // their last message was 23 h 59 min ago: open now, closed one minute later
    pane({ lastInboundAt: new Date(T0 - 24 * HOUR + 60_000).toISOString() });
    expect(screen.getByRole('textbox')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(90_000);
    });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText(/More than 24 hours/)).toBeTruthy();
  });

  it('Enter sends on a computer', async () => {
    send.mockResolvedValue({
      ok: true,
      data: { messageId: C, status: 'pending', duplicate: false },
    });
    pane();
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: 'Hello' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  });

  it('Enter is a new line on a touch screen: only the Send button sends', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('coarse'),
      media: q,
      addEventListener() {},
      removeEventListener() {},
    }));
    send.mockResolvedValue({
      ok: true,
      data: { messageId: C, status: 'pending', duplicate: false },
    });
    pane();
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: 'Hello' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  });

  it('Shift+Enter never sends', () => {
    pane();
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: 'Hello' } });
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
    expect(send).not.toHaveBeenCalled();
  });
});

describe('ThreadPane Retry (R8)', () => {
  const failed = (failure: WaChatMessage['failure']): WaChatMessage =>
    message({
      id: '44444444-4444-4444-8444-444444444444',
      direction: 'out',
      origin: 'crm',
      status: 'failed',
      failure,
    });

  it('shows a message when Retry fails, instead of staying silent', async () => {
    retry.mockResolvedValue({
      ok: false,
      error: { code: 'CONFLICT', details: { reason: 'window_closed' } },
    });
    pane({ messages: [failed('rate_limit')] });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(
      (await screen.findByText('Could not retry. Try again.')).getAttribute('role') ?? 'alert',
    ).toBe('alert');
  });

  it('a thrown Retry also shows the message', async () => {
    retry.mockRejectedValue(new Error('network'));
    pane({ messages: [failed('unknown')] });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Could not retry. Try again.')).toBeTruthy();
  });

  it('an unconfirmed message tells staff to check the phone and offers Retry', () => {
    pane({ messages: [failed('unconfirmed')] });
    expect(screen.getByText(/Check the chat on the phone/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});
