// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import errors from '../../../messages/en/errors.json';
import inbox from '../../../messages/en/inbox.json';
import leads from '../../../messages/en/leads.json';
import type { InboxChat } from '../../contracts/inbox.ts';
import { messages, renderIntl } from '../../test/render.tsx';
import { ProjectProvider } from '../shell/project-context.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { ThreadPane } from './thread-pane.tsx';
import { ThreadSkeleton } from './thread-skeleton.tsx';

// R9: the right pane is never an empty dark block while a chat opens; star and delete live in the header.
vi.mock('../../lib/actions/inbox.ts', () => ({ markChatRead: vi.fn() }));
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
const project = {
  id: P,
  name: 'Lumière Aesthetics',
  city: 'Dubai',
  industry: 'Aesthetic clinic',
  color: '#e70101',
  timezone: 'Asia/Dubai',
};
const chat: InboxChat = {
  conversationId: '22222222-2222-4222-8222-222222222222',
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
  lead: null,
  numberHealth: 'connected',
  unreadCount: 0,
  starred: false,
};

function pane(props: { onDelete?: (t: HTMLElement) => void; onToggleStar?: () => void } = {}) {
  return renderIntl(
    <ToastProvider>
      <ProjectProvider value={project}>
        <ThreadPane
          projectId={P}
          chat={chat}
          messages={[]}
          number={null}
          nextCursor={null}
          loadingEarlier={false}
          showBack={false}
          onBack={vi.fn()}
          onLoadEarlier={vi.fn()}
          onMarkedRead={vi.fn()}
          onToggleStar={props.onToggleStar ?? vi.fn()}
          onDelete={props.onDelete}
        />
      </ProjectProvider>
    </ToastProvider>,
    { extra: { ...messages, inbox, leads, errors } },
  );
}

describe('opening a chat', () => {
  it('shows skeleton bubbles, announced as loading, until the messages arrive', () => {
    pane();
    const status = screen.getByText('Opening chat').closest('[role="status"]');
    expect(status?.getAttribute('aria-busy')).toBe('true');
  });

  it('shows a full skeleton (header and bubbles) before the chat itself is known', () => {
    renderIntl(<ThreadSkeleton label="Opening chat" />, { extra: { inbox } });
    expect(screen.getByRole('status').textContent).toContain('Opening chat');
  });

  it('has Star in the header, and Delete only when the person may delete', () => {
    const onToggleStar = vi.fn();
    const { unmount } = pane({ onToggleStar });
    expect(screen.queryByRole('button', { name: 'Delete chat' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Star chat' }));
    expect(onToggleStar).toHaveBeenCalledWith(chat.conversationId, true);
    unmount();
    const onDelete = vi.fn();
    pane({ onDelete });
    fireEvent.click(screen.getByRole('button', { name: 'Delete chat' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});
