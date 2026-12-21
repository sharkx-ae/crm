// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
