// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import inbox from '../../../messages/en/inbox.json';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { renderIntl } from '../../test/render.tsx';
import { ProjectProvider } from '../shell/project-context.tsx';
import { MessageBubble } from './message-bubble.tsx';
import { composerBlock, MessageComposer } from './message-composer.tsx';

// R8 S1: the reply box is on only inside 24 hours on a connected number; ticks advance; Retry shows for failures that can
// pass. The api enforces the same rules: this is the UX.

const send = vi.fn();
vi.mock('../../lib/actions/inbox.ts', () => ({
  sendWhatsAppMessage: (...a: unknown[]) => send(...a),
  retryWhatsAppMessage: vi.fn(),
}));

const NOW = Date.parse('2026-12-20T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const at = (ms: number) => new Date(NOW - ms).toISOString();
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
const wrap = (node: React.ReactNode) =>
  renderIntl(<ProjectProvider value={project}>{node}</ProjectProvider>, { extra: { inbox } });

describe('composerBlock', () => {
  it('is off at exactly 24 hours and on a second before', () => {
    expect(composerBlock({ lastInboundAt: at(DAY), numberHealth: 'connected' }, NOW)).toBe(
      'window',
    );
    expect(
      composerBlock({ lastInboundAt: at(DAY - 1000), numberHealth: 'connected' }, NOW),
    ).toBeNull();
  });
  it('is off without an inbound message and for a number that is not connected', () => {
    expect(composerBlock({ lastInboundAt: null, numberHealth: 'connected' }, NOW)).toBe('window');
    expect(composerBlock({ lastInboundAt: at(1000), numberHealth: 'broken' }, NOW)).toBe('number');
    expect(composerBlock({ lastInboundAt: at(1000), numberHealth: 'not_connected' }, NOW)).toBe(
      'number',
    );
  });
});

describe('MessageComposer', () => {
  beforeEach(() => send.mockReset());

  it('shows the reason and no text box when the window is closed', () => {
    wrap(
      <MessageComposer
        projectId={P}
        conversationId={C}
        name="Ada"
        block="window"
        onSent={vi.fn()}
      />,
    );
    expect(screen.getByText(/More than 24 hours/)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('sends the trimmed text, clears the box and tells the thread', async () => {
    send.mockResolvedValue({
      ok: true,
      data: { messageId: C, status: 'pending', duplicate: false },
    });
    const onSent = vi.fn();
    wrap(
      <MessageComposer projectId={P} conversationId={C} name="Ada" block={null} onSent={onSent} />,
    );
    const box = screen.getByRole('textbox', { name: 'Reply to Ada' }) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: '  On our way  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(onSent).toHaveBeenCalled());
    expect(send.mock.calls[0]?.[0]).toMatchObject({
      projectId: P,
      conversationId: C,
      text: 'On our way',
    });
    expect(box.value).toBe('');
  });

  it('keeps the text and shows the reason when the api refuses', async () => {
    send.mockResolvedValue({
      ok: false,
      error: { code: 'CONFLICT', details: { reason: 'window_closed' } },
    });
    wrap(
      <MessageComposer projectId={P} conversationId={C} name="Ada" block={null} onSent={vi.fn()} />,
    );
    const box = screen.getByRole('textbox') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'Hi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/More than 24 hours/);
    expect(box.value).toBe('Hi');
  });

  it('does not send an empty message', () => {
    wrap(
      <MessageComposer projectId={P} conversationId={C} name="Ada" block={null} onSent={vi.fn()} />,
    );
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('MessageComposer attach (R15)', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  const pick = (file: File) =>
    fireEvent.change(screen.getByTestId('file-input'), { target: { files: [file] } });
  const pdf = (name = 'Brochure.pdf', size = 3 * 1024 * 1024) => {
    const f = new File(['%PDF-1.7'], name, { type: 'application/pdf' });
    Object.defineProperty(f, 'size', { value: size });
    return f;
  };
  const mount = (onSent = vi.fn()) => {
    wrap(
      <MessageComposer projectId={P} conversationId={C} name="Ada" block={null} onSent={onSent} />,
    );
    return onSent;
  };
  const okResponse = () =>
    new Response(JSON.stringify({ messageId: C, status: 'pending', duplicate: false }), {
      status: 200,
    });

  it('has an attach button that is an icon button, secondary, and Send stays the one primary', () => {
    mount();
    const attach = screen.getByRole('button', { name: 'Attach a file' });
    expect(attach.querySelector('svg')?.getAttribute('stroke-width')).toBe('1.5');
    expect(attach.className).not.toContain('bg-spectrum');
    expect(screen.getByRole('button', { name: 'Send' }).className).toContain('bg-spectrum');
    const input = screen.getByTestId('file-input') as HTMLInputElement;
    expect(input.accept).toContain('.pdf');
    expect(input.accept).not.toMatch(/svg|html|exe|zip/);
  });

  it('shows a chip with the name and size, turns the box into a caption, and Remove undoes it', () => {
    mount();
    pick(pdf('Brochure 2026.pdf', 3 * 1024 * 1024));
    expect(screen.getByText('Brochure 2026.pdf')).toBeTruthy();
    expect(screen.getByText(/3/)).toBeTruthy();
    const caption = screen.getByRole('textbox', {
      name: 'Caption (optional)',
    }) as HTMLTextAreaElement;
    expect(caption.maxLength).toBe(1024);
    // A file alone is enough to send: no text needed.
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.queryByText('Brochure 2026.pdf')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Reply to Ada' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('uploads the raw file with its caption, clears the box and tells the thread', async () => {
    fetchMock.mockResolvedValue(okResponse());
    const onSent = mount();
    const file = pdf();
    pick(file);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '  Our offer ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(onSent).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain(`/api/projects/${P}/conversations/${C}/media?`);
    const q = new URL(url, 'http://x').searchParams;
    expect(q.get('fileName')).toBe('Brochure.pdf');
    expect(q.get('caption')).toBe('Our offer');
    expect(q.get('clientRequestId')).toMatch(/^[0-9a-f-]{36}$/);
    expect(init.method).toBe('POST');
    expect(init.body).toBe(file);
    expect(new Headers(init.headers).get('content-type')).toBe('application/octet-stream');
    expect(send).not.toHaveBeenCalled();
    expect(screen.queryByText('Brochure.pdf')).toBeNull();
  });

  it.each([
    ['window_closed', /More than 24 hours/],
    ['type_not_allowed', /cannot send that type/],
    ['too_large', /too large/],
  ])('keeps the file and says why when the api answers %s', async (reason, text) => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'CONFLICT', details: { reason } } }), {
        status: 409,
      }),
    );
    mount();
    pick(pdf());
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(text);
    expect(screen.getByText('Brochure.pdf')).toBeTruthy();
  });

  it('says "not sent" when the network fails, and keeps the file', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    mount();
    pick(pdf());
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/not sent/);
    expect(screen.getByText('Brochure.pdf')).toBeTruthy();
  });

  it('refuses a wrong type or a too-large file before any upload, and shows no chip', () => {
    mount();
    pick(new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' }));
    expect(screen.getByRole('alert').textContent).toMatch(/cannot send that type/);
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    const big = pdf('movie.mp4', 17 * 1024 * 1024);
    pick(big);
    expect(screen.getByRole('alert').textContent).toMatch(/too large/);
    const photo = new File(['x'], 'p.jpg', { type: 'image/jpeg' });
    Object.defineProperty(photo, 'size', { value: 6 * 1024 * 1024 });
    pick(photo);
    expect(screen.getByRole('alert').textContent).toMatch(/too large/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Remove gives the next message its own request id, so a lost upload answer cannot swallow it (M3)', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 502 }));
    send.mockResolvedValue({
      ok: true,
      data: { messageId: C, status: 'pending', duplicate: false },
    });
    mount();
    pick(pdf());
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByRole('alert');
    const uploadId = new URL(fetchMock.mock.calls[0]?.[0] as string, 'http://x').searchParams.get(
      'clientRequestId',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Reply to Ada' }), {
      target: { value: 'see attached' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(send.mock.calls[0]?.[0].clientRequestId).not.toBe(uploadId);
  });

  it('a caption over 1024 characters turns the counter into an error and disables Send (M4)', () => {
    mount();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'x'.repeat(2000) } });
    pick(pdf());
    const send = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toMatch(/2000 characters.*allows 1024/);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'x'.repeat(1024) } });
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it('a closed window shows no attach button at all', () => {
    wrap(
      <MessageComposer
        projectId={P}
        conversationId={C}
        name="Ada"
        block="window"
        onSent={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Attach a file' })).toBeNull();
  });
});

describe('MessageBubble delivery (R8)', () => {
  const crm = (over: Partial<WaChatMessage> = {}): WaChatMessage => ({
    id: C,
    direction: 'out',
    origin: 'crm',
    type: 'text',
    text: 'On our way',
    ts: '2026-12-20T11:00:00.000Z',
    status: 'sent',
    ...over,
  });

  it('names the state of a sent message and says it came from the CRM', () => {
    const { container } = wrap(<MessageBubble message={crm({ status: 'read' })} />);
    expect(container.textContent).toContain('Sent from YAN CRM');
    expect(container.textContent).toContain('Read');
  });

  it('shows the reason and Retry for a failure that can pass, only the reason for one that cannot', () => {
    const onRetry = vi.fn();
    const first = wrap(
      <MessageBubble
        message={crm({ status: 'failed', failure: 'rate_limit' })}
        onRetry={onRetry}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledWith(C);
    first.unmount();
    wrap(
      <MessageBubble
        message={crm({ status: 'failed', failure: 'not_on_whatsapp' })}
        onRetry={onRetry}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.getByText(/not on WhatsApp/)).toBeTruthy();
  });
});

// The thread pane keeps one composer while the person moves between chats.
const OTHER = '33333333-3333-4333-8333-333333333333';
function TwoChats() {
  const [chat, setChat] = useState(C);
  return (
    <>
      <button type="button" onClick={() => setChat(chat === C ? OTHER : C)}>
        switch chat
      </button>
      <MessageComposer
        projectId={P}
        conversationId={chat}
        name="Ada"
        block={null}
        onSent={vi.fn()}
      />
    </>
  );
}

// R20 S2: a reply whose answer was lost and was then corrected is never reported as sent when only the first text went
// out. The fake api below does what the real one does: one message per request id, `duplicate: true` for a second try.
describe('MessageComposer corrected reply (R20 S2)', () => {
  const NOTICE = inbox.thread.composer.earlierSent;
  type Outcome = 'ok' | 'answer lost' | 'never arrived';
  let delivered: string[];
  let ids: Set<string>;
  let outcomes: Outcome[];

  function api(id: string, text: string) {
    const outcome = outcomes.shift() ?? 'ok';
    if (outcome === 'never arrived') return null;
    const duplicate = ids.has(id);
    if (!duplicate) {
      ids.add(id);
      delivered.push(text);
    }
    return outcome === 'answer lost' ? null : { messageId: C, status: 'pending', duplicate };
  }

  beforeEach(() => {
    delivered = [];
    ids = new Set();
    outcomes = [];
    send.mockReset();
    send.mockImplementation(async (input: { clientRequestId: string; text: string }) => {
      const data = api(input.clientRequestId, input.text);
      return data ? { ok: true, data } : { ok: false, error: { code: 'INTERNAL' } };
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const q = new URL(url, 'http://x').searchParams;
        const data = api(q.get('clientRequestId') as string, q.get('caption') ?? '');
        if (!data) throw new Error('offline');
        return Response.json(data);
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const mount = () => {
    const onSent = vi.fn();
    wrap(
      <MessageComposer projectId={P} conversationId={C} name="Ada" block={null} onSent={onSent} />,
    );
    return onSent;
  };
  const box = () => screen.getByRole('textbox') as HTMLTextAreaElement;
  const type = (value: string) => fireEvent.change(box(), { target: { value } });
  const button = () => screen.getByRole('button', { name: /Send|Sending/ }) as HTMLButtonElement;
  const notice = () => screen.getByRole('status').textContent;
  /** Press Send and wait until the box can be used again. */
  const press = async () => {
    fireEvent.click(button());
    await waitFor(() => expect(box().disabled).toBe(false));
  };

  it('first answer lost, text corrected: the text stays with the notice; the next Send delivers it once', async () => {
    outcomes = ['answer lost'];
    const onSent = mount();
    type('Price is 500');
    await press();
    type('Price is 550');
    await press();
    expect(box().value).toBe('Price is 550');
    expect(notice()).toBe(NOTICE);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(onSent).toHaveBeenCalledTimes(1); // the chat is refreshed, to show what did go out
    expect(delivered).toEqual(['Price is 500']); // nothing is sent again by itself
    await press();
    expect(delivered).toEqual(['Price is 500', 'Price is 550']);
    expect(box().value).toBe('');
    expect(notice()).toBe('');
  });

  it('the notice goes away on the next edit', async () => {
    outcomes = ['answer lost'];
    mount();
    type('Price is 500');
    await press();
    type('Price is 550');
    await press();
    type('Price is 560');
    expect(notice()).toBe('');
  });

  it('first answer lost, same text again (trimmed): one message and an empty box', async () => {
    outcomes = ['answer lost'];
    mount();
    type('Price is 500');
    await press();
    type('  Price is 500 ');
    await press();
    expect(delivered).toEqual(['Price is 500']);
    expect(box().value).toBe('');
    expect(notice()).toBe('');
  });

  it('first send never reached the api, text corrected: only the correction goes out, no notice', async () => {
    outcomes = ['never arrived'];
    mount();
    type('Price is 500');
    await press();
    type('Price is 550');
    await press();
    expect(delivered).toEqual(['Price is 550']);
    expect(box().value).toBe('');
    expect(notice()).toBe('');
  });

  it('A, then B, then B again, with two answers lost: the notice appears', async () => {
    outcomes = ['answer lost', 'answer lost'];
    mount();
    type('A');
    await press();
    type('B');
    await press();
    await press();
    expect(box().value).toBe('B');
    expect(notice()).toBe(NOTICE);
    expect(delivered).toEqual(['A']);
  });

  it('in a right-to-left page the notice is a polite live region that is there before it is filled', async () => {
    outcomes = ['answer lost'];
    renderIntl(
      <ProjectProvider value={project}>
        <MessageComposer
          projectId={P}
          conversationId={C}
          name="Ada"
          block={null}
          onSent={vi.fn()}
        />
      </ProjectProvider>,
      { locale: 'ar', extra: { inbox } },
    );
    expect(document.documentElement.dir).toBe('rtl');
    // A screen reader announces a change inside a region it already knows, not a region that appears with its text.
    const region = screen.getByRole('status');
    expect(region.textContent).toBe('');
    type('Price is 500');
    await press();
    type('Price is 550');
    await press();
    expect(screen.getByRole('status')).toBe(region);
    expect(region.textContent).toBe(NOTICE);
    // Logical spacing only, and no error colour: it reads as a notice in either direction.
    expect(region.className).not.toMatch(/danger|\b(ml|mr|pl|pr)-|text-(left|right)/);
  });

  it('a changed caption follows the same rule, and the file stays in the box', async () => {
    outcomes = ['answer lost'];
    mount();
    fireEvent.change(screen.getByTestId('file-input'), {
      target: { files: [new File(['%PDF-1.7'], 'Offer.pdf', { type: 'application/pdf' })] },
    });
    type('Price is 500');
    await press();
    type('Price is 550');
    await press();
    expect(box().value).toBe('Price is 550');
    expect(screen.getByText('Offer.pdf')).toBeTruthy();
    expect(notice()).toBe(NOTICE);
    await press();
    expect(delivered).toEqual(['Price is 500', 'Price is 550']);
    expect(screen.queryByText('Offer.pdf')).toBeNull();
  });

  it('with no network the box does not stay on "Sending"', async () => {
    send.mockRejectedValue(new Error('offline'));
    mount();
    type('Hi');
    await press();
    expect(button().textContent).toBe('Send');
    expect(button().disabled).toBe(false);
    expect(box().value).toBe('Hi');
    expect(screen.getByRole('alert').textContent).toBe(inbox.thread.composer.error.generic);
  });

  const switchChat = () => fireEvent.click(screen.getByRole('button', { name: 'switch chat' }));
  const alert = () => screen.queryByRole('alert');

  it('a draft and its file stay with their own chat', () => {
    wrap(<TwoChats />);
    fireEvent.change(screen.getByTestId('file-input'), {
      target: { files: [new File(['%PDF-1.7'], 'Offer.pdf', { type: 'application/pdf' })] },
    });
    type('Price is 500');
    switchChat();
    expect(box().value).toBe('');
    expect(screen.queryByText('Offer.pdf')).toBeNull();
    switchChat();
    expect(box().value).toBe('Price is 500');
    expect(screen.getByText('Offer.pdf')).toBeTruthy();
  });

  it('the kept text and the notice do not follow into another chat', async () => {
    outcomes = ['answer lost'];
    wrap(<TwoChats />);
    type('Price is 500');
    await press();
    switchChat();
    expect(alert()).toBeNull();
    switchChat();
    expect(alert()).toBeTruthy();
    // Back in its own chat the id is still the first one, so the correction is caught.
    type('Price is 550');
    await press();
    expect(notice()).toBe(NOTICE);
    switchChat();
    expect(box().value).toBe('');
    expect(notice()).toBe('');
    switchChat();
    expect(box().value).toBe('Price is 550');
    expect(notice()).toBe(NOTICE);
  });

  it('an answer that arrives after switching lands on the chat it was sent from', async () => {
    let answer: (value: unknown) => void = () => undefined;
    send.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    wrap(<TwoChats />);
    type('For Ada');
    fireEvent.click(button());
    switchChat();
    expect(box().disabled).toBe(false);
    type('For Bea');
    await act(async () => answer({ ok: false, error: { code: 'INTERNAL' } }));
    expect(box().value).toBe('For Bea');
    expect(alert()).toBeNull();
    switchChat();
    expect(box().value).toBe('For Ada');
    expect(alert()?.textContent).toBe(inbox.thread.composer.error.generic);
    fireEvent.click(button());
    await act(async () =>
      answer({ ok: true, data: { messageId: C, status: 'pending', duplicate: false } }),
    );
    expect(box().value).toBe('');
    switchChat();
    expect(box().value).toBe('For Bea');
  });

  it('a double click still sends one message', async () => {
    mount();
    type('Hi');
    fireEvent.click(button());
    fireEvent.click(button());
    await waitFor(() => expect(box().value).toBe(''));
    expect(send).toHaveBeenCalledTimes(1);
  });
});
