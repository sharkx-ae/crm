// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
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
import { MessageBubble } from './message-bubble.tsx';
import { ReadonlyBar } from './readonly-bar.tsx';
import { ThreadHeader } from './thread-header.tsx';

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
  starred: false,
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

describe('MessageBubble photo (R7)', () => {
  const photo = (over: Partial<WaChatMessage> = {}) =>
    message({ type: 'image', text: 'Before photo', media: 'ready', ...over });
  const MEDIA = `/api/projects/${P}/messages/22222222-2222-4222-8222-222222222222/media`;

  it('shows a ready photo from the private route, with the caption as alt text and under it', () => {
    wrap(<MessageBubble message={photo()} />);
    const img = screen.getByRole('img', { name: 'Before photo' });
    expect(img.getAttribute('src')).toBe(MEDIA);
    expect(screen.getAllByText('Before photo').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Open it in the WhatsApp Business app/)).toBeNull();
  });

  it('uses the translated label as alt text when there is no caption', () => {
    wrap(<MessageBubble message={photo({ text: null })} />);
    expect(screen.getByRole('img', { name: 'Photo' })).toBeTruthy();
  });

  it('opens the photo larger in a dialog, and closes it again', () => {
    wrap(<MessageBubble message={photo()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open photo' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelector('img')?.getAttribute('src')).toBe(MEDIA);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each(['failed', null] as const)('keeps the label while the photo is %s', (media) => {
    wrap(<MessageBubble message={photo({ media })} />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('Photo')).toBeTruthy();
    expect(screen.getByText(/Open it in the WhatsApp Business app/)).toBeTruthy();
  });

  it('keeps the label with "Loading" while the photo is pending', () => {
    wrap(<MessageBubble message={photo({ media: 'pending' })} />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('Photo')).toBeTruthy();
    expect(screen.getByText('Loading')).toBeTruthy();
  });

  it('falls back to the label when the picture cannot load, with no error shown', () => {
    wrap(<MessageBubble message={photo()} />);
    fireEvent.error(screen.getByRole('img', { name: 'Before photo' }));
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('Photo')).toBeTruthy();
    expect(screen.getByText('Before photo')).toBeTruthy();
  });
});

describe('MessageBubble files (R15)', () => {
  const MEDIA = `/api/projects/${P}/messages/22222222-2222-4222-8222-222222222222/media`;
  const file = (type: WaChatMessage['type'], over: Partial<WaChatMessage> = {}) =>
    message({
      type,
      text: null,
      media: 'ready',
      file: { name: 'Brochure 2026.pdf', size: 2.5 * 1024 * 1024, mime: 'application/pdf' },
      ...over,
    });

  it('shows a document as a card with its name, size and a Download link to the private route', () => {
    wrap(<MessageBubble message={file('document', { text: 'Our offer' })} />);
    expect(screen.getByText('Brochure 2026.pdf')).toBeTruthy();
    expect(screen.getByText(/2\.5/)).toBeTruthy();
    expect(screen.getByText('Our offer')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Download' });
    expect(link.getAttribute('href')).toBe(MEDIA);
    expect(link.hasAttribute('download')).toBe(true);
    expect(document.querySelector('iframe, embed, object')).toBeNull();
  });

  it('shows a video with controls and no preload, and a voice note as audio', () => {
    const { container, unmount } = wrap(
      <MessageBubble
        message={file('video', { text: 'Tour', file: { name: null, size: 5, mime: 'video/mp4' } })}
      />,
    );
    const video = container.querySelector('video');
    expect(video?.getAttribute('src')).toBe(MEDIA);
    expect(video?.hasAttribute('controls')).toBe(true);
    expect(video?.getAttribute('preload')).toBe('none');
    expect(screen.getByText('Tour')).toBeTruthy();
    unmount();
    const audio = wrap(
      <MessageBubble
        message={file('audio', { file: { name: null, size: 5, mime: 'audio/ogg' } })}
      />,
    ).container.querySelector('audio');
    expect(audio?.getAttribute('src')).toBe(MEDIA);
    expect(audio?.getAttribute('preload')).toBe('none');
  });

  it('says "too large" with the name and no Download when the file was over the cap', () => {
    wrap(
      <MessageBubble
        message={file('document', {
          media: 'failed',
          file: { name: 'Huge.pdf', size: 20 * 1024 * 1024, mime: 'application/pdf' },
        })}
      />,
    );
    expect(screen.getByText('Huge.pdf')).toBeTruthy();
    expect(screen.getByText('Too large to show here. Open it on the phone.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Download' })).toBeNull();
  });

  it.each([
    ['pending', 'Loading'],
    ['failed', 'Open it in the WhatsApp Business app.'],
  ] as const)('keeps the typed label while a document is %s', (media, note) => {
    wrap(
      <MessageBubble
        message={file('document', { media, file: { name: 'a.pdf', size: 0, mime: '' } })}
      />,
    );
    expect(screen.getByText('Document')).toBeTruthy();
    expect(screen.getByText(note)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Download' })).toBeNull();
  });
});

describe('DaySeparator', () => {
  it('labels a day in the project zone', () => {
    const { container } = wrap(<DaySeparator sampleTs="2026-06-15T11:00:00.000Z" />);
    expect(container.textContent?.length).toBeGreaterThan(0);
  });
});

describe('ThreadHeader', () => {
  it('marks the lead and opens it from the header', () => {
    wrap(
      <ThreadHeader
        chat={chat()}
        projectId={P}
        showBack={false}
        onBack={vi.fn()}
        onToggleStar={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: /MQL/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open lead/i }).getAttribute('href')).toContain(
      `lead=${chat().lead?.id}`,
    );
  });

  it('says which number the chat is on, and shows the current mark as pressed', () => {
    wrap(
      <ThreadHeader
        chat={chat({ lead: { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', status: 'mql' } })}
        numberName="ATL Dubai"
        projectId={P}
        showBack={false}
        onBack={vi.fn()}
        onToggleStar={vi.fn()}
      />,
    );
    expect(screen.getByText('To ATL Dubai')).toBeTruthy();
    const pressed = (name: string) =>
      screen.getByRole('button', { name }).getAttribute('aria-pressed');
    expect(pressed('Mark Ada Lovelace as MQL')).toBe('true');
    expect(pressed('Mark Ada Lovelace as SQL')).toBe('false');
  });

  it('has no marking when there is no lead, and no owner, assign or notes', () => {
    const { container } = wrap(
      <ThreadHeader
        chat={chat({ lead: null })}
        projectId={P}
        showBack={false}
        onBack={vi.fn()}
        onToggleStar={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: /MQL/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /Open lead/i })).toBeNull();
    expect(container.textContent ?? '').not.toMatch(/Owner|Assign|Internal notes/i);
  });
});

describe('ThreadHeader: Mark as lead', () => {
  it('offers Mark as lead on a chat with no lead, and calls it with this conversation', async () => {
    const onMarkAsLead = vi.fn().mockResolvedValue(undefined);
    wrap(
      <ThreadHeader
        chat={chat({ lead: null })}
        projectId={P}
        showBack={false}
        onBack={vi.fn()}
        onToggleStar={vi.fn()}
        onMarkAsLead={onMarkAsLead}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Mark as lead' }));
    expect(onMarkAsLead).toHaveBeenCalledWith(chat().conversationId);
    // The qualification buttons are not offered until it is a lead.
    expect(screen.queryByRole('button', { name: /MQL/i })).toBeNull();
    await screen.findByRole('button', { name: 'Mark as lead' });
  });

  it('shows the qualification buttons, not Mark as lead, once the chat has a lead', () => {
    wrap(
      <ThreadHeader
        chat={chat()}
        projectId={P}
        showBack={false}
        onBack={vi.fn()}
        onToggleStar={vi.fn()}
        onMarkAsLead={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Mark as lead' })).toBeNull();
    expect(screen.getByRole('button', { name: /MQL/i })).toBeTruthy();
  });
});

describe('ReadonlyBar', () => {
  it('shows the lock copy', () => {
    wrap(<ReadonlyBar />);
    expect(screen.getByText(/Reply in the WhatsApp Business app/)).toBeTruthy();
  });
});
