// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import errors from '../../../messages/en/errors.json';
import inbox from '../../../messages/en/inbox.json';
import leads from '../../../messages/en/leads.json';
import type { InboxChat } from '../../contracts/inbox.ts';
import type { WaChatMessage } from '../../contracts/whatsapp.ts';
import { renderIntl } from '../../test/render.tsx';
import { ProjectProvider } from '../shell/project-context.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { DaySeparator } from './day-separator.tsx';
import { DetailsPane } from './details-pane.tsx';
import { MessageBubble } from './message-bubble.tsx';
import { ReadonlyBar } from './readonly-bar.tsx';

vi.mock('../../lib/i18n/navigation.ts', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/p/x/inbox',
}));
vi.mock('../../lib/actions/leads.ts', () => ({ markLead: vi.fn(), leadReasons: vi.fn() }));

const P = '11111111-1111-4111-8111-111111111111';
const project = {
  id: P,
  name: 'Lumière Aesthetics',
  city: 'Dubai',
  industry: 'Aesthetic clinic',
  color: '#e70101',
  timezone: 'Asia/Dubai',
};

const chat = (over: Partial<InboxChat> = {}): InboxChat => ({
  conversationId: '11111111-1111-4111-8111-111111111111',
  numberId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  numberLabel: 'Main',
  contactId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  contactName: 'Ada Lovelace',
  contactPhone: '+971503333333',
  contactPhoneDisplay: '+971 50 333 3333',
  lastMessageAt: '2026-06-15T11:00:00.000Z',
  lastInboundAt: '2026-06-15T11:00:00.000Z',
  lastOutboundAt: null,
  lastPreview: 'hi',
  lastType: 'text',
  lead: { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', status: 'new' },
  numberHealth: 'connected',
  unreadCount: 1,
  ...over,
});

const message = (over: Partial<WaChatMessage> = {}): WaChatMessage => ({
  id: '22222222-2222-4222-8222-222222222222',
  direction: 'in',
  origin: 'customer',
  type: 'text',
  text: 'Hello',
  ts: '2026-06-15T11:00:00.000Z',
  ...over,
});

function wrap(node: ReactNode) {
  return renderIntl(
    <ToastProvider>
      <ProjectProvider value={project}>{node}</ProjectProvider>
    </ToastProvider>,
    { extra: { inbox, leads, errors } },
  );
}

describe('MessageBubble', () => {
  it('puts inbound at start and outbound at end with sent-from line', () => {
    const { container: inBox } = wrap(<MessageBubble message={message()} />);
    expect(inBox.firstElementChild?.className).toContain('self-start');

    const { container: outBox } = wrap(
      <MessageBubble message={message({ direction: 'out', origin: 'app', text: 'Ok' })} />,
    );
    expect(outBox.firstElementChild?.className).toContain('self-end');
    expect(outBox.textContent).toContain('Sent from the WhatsApp Business app');
  });

  it('renders a media placeholder with caption, no download', () => {
    wrap(
      <MessageBubble
        message={message({
          type: 'image',
          text: 'Before photo',
          direction: 'in',
        })}
      />,
    );
    expect(screen.getByText('Photo')).toBeTruthy();
    expect(screen.getByText('Before photo')).toBeTruthy();
    expect(screen.getByText(/Open it in the WhatsApp Business app/)).toBeTruthy();
  });
});

describe('DaySeparator', () => {
  it('labels a day in the project zone', () => {
    const { container } = wrap(<DaySeparator sampleTs="2026-06-15T11:00:00.000Z" />);
    expect(container.textContent?.length).toBeGreaterThan(0);
  });
});

describe('ReadonlyBar', () => {
  it('shows the lock copy', () => {
    wrap(<ReadonlyBar />);
    expect(screen.getByText(/Reply in the WhatsApp Business app/)).toBeTruthy();
  });
});

describe('DetailsPane', () => {
  it('shows MarkControl when there is an open lead', () => {
    wrap(<DetailsPane chat={chat()} projectId={P} showBack={false} onBack={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Qualification' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open lead/i }).getAttribute('href')).toContain(
      `lead=${chat().lead?.id}`,
    );
    expect(screen.getByRole('button', { name: /MQL/i })).toBeTruthy();
  });

  it('shows no-lead copy and no MarkControl when lead is null', () => {
    wrap(
      <DetailsPane chat={chat({ lead: null })} projectId={P} showBack={false} onBack={vi.fn()} />,
    );
    expect(screen.getByText(/No open lead yet/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /MQL/i })).toBeNull();
  });

  it('has no owner, assign or notes', () => {
    const { container } = wrap(
      <DetailsPane chat={chat()} projectId={P} showBack={false} onBack={vi.fn()} />,
    );
    const text = container.textContent ?? '';
    expect(text).not.toMatch(/Owner|Assign|Internal notes/i);
  });
});
