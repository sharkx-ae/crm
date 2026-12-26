// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import tickets from '../../../messages/en/tickets.json';
import type { TicketDetail, TicketRow } from '../../contracts/tickets.ts';
import { createTicket, setTicketStatus } from '../../lib/actions/tickets.ts';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { TicketDrawer } from './ticket-drawer.tsx';
import { TicketForm } from './ticket-form.tsx';
import { TicketsScreen } from './tickets-screen.tsx';

const router = { replace: vi.fn(), refresh: vi.fn(), push: vi.fn() };
vi.mock('../../lib/i18n/navigation.ts', () => ({
  useRouter: () => router,
  usePathname: () => '/here',
  Link: ({ children, scroll: _s, ...rest }: { children: React.ReactNode; scroll?: boolean }) => (
    <a {...rest}>{children}</a>
  ),
}));
vi.mock('../../lib/use-events-refresh.ts', () => ({ useEventsRefresh: vi.fn() }));
vi.mock('../../lib/actions/tickets.ts', () => ({
  createTicket: vi.fn(),
  setTicketStatus: vi.fn(),
}));

const ID = '11111111-1111-4111-8111-111111111111';
const P = '22222222-2222-4222-8222-222222222222';
const row: TicketRow = {
  id: ID,
  projectId: P,
  projectName: 'Lumière',
  subject: 'Leads <b>stopped</b>',
  status: 'open',
  createdByName: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  statusChangedAt: '2026-12-02T10:00:00.000Z',
};
const staff: TicketDetail = {
  view: 'staff',
  ticket: row,
  message: 'one\n<img src=x>',
  statusChangedByName: 'Rami',
};
const client: TicketDetail = { view: 'client', ticket: row, message: 'one\n<img src=x>' };
const show = (el: React.ReactElement) =>
  renderIntl(<ToastProvider>{el}</ToastProvider>, { extra: { tickets } });

beforeEach(() => vi.clearAllMocks());

type Sent = { subject: string; message: string };
const echo = ({ subject, message }: Sent) => ({
  ok: true as const,
  data: { ...client, ticket: { ...row, subject }, message },
});

describe('new ticket form', () => {
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('keeps the text and the request id after a failure, and takes a new id after a success', async () => {
    const onSent = vi.fn();
    vi.mocked(createTicket).mockResolvedValueOnce({ ok: false, error: { code: 'INTERNAL' } });
    vi.mocked(createTicket).mockRejectedValueOnce(new Error('offline'));
    vi.mocked(createTicket).mockImplementation(async (i) => echo(i as Sent));
    show(<TicketForm open onOpenChange={vi.fn()} projectId={P} onSent={onSent} />);
    const send = screen.getByRole('button', { name: 'Send ticket' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    type('Subject', 'Leads stopped');
    type('Message', 'Since Monday');
    for (let i = 1; i <= 3; i++) {
      fireEvent.click(screen.getByRole('button', { name: 'Send ticket' }));
      await waitFor(() => expect(createTicket).toHaveBeenCalledTimes(i));
      await screen.findByRole('button', { name: 'Send ticket' });
      if (i < 3)
        expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe(
          'Since Monday',
        );
    }
    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1));
    type('Subject', 'Another');
    type('Message', 'One');
    fireEvent.click(screen.getByRole('button', { name: 'Send ticket' }));
    await waitFor(() => expect(createTicket).toHaveBeenCalledTimes(4));
    const ids = vi
      .mocked(createTicket)
      .mock.calls.map(([i]) => (i as { clientRequestId: string }).clientRequestId);
    expect(new Set(ids.slice(0, 3)).size).toBe(1);
    expect(ids[3]).not.toBe(ids[0]);
  });

  it('an edit made after a try that was saved after all is kept, and goes out as a new ticket', async () => {
    const [onSent, onOpenChange] = [vi.fn(), vi.fn()];
    vi.mocked(createTicket).mockResolvedValueOnce({ ok: false, error: { code: 'INTERNAL' } });
    // The api answers with the first version; it also tidied the spaces.
    vi.mocked(createTicket).mockResolvedValueOnce(
      echo({ subject: 'Leads stopped', message: 'Since Monday' }),
    );
    vi.mocked(createTicket).mockImplementation(async (i) => echo(i as Sent));
    show(<TicketForm open onOpenChange={onOpenChange} projectId={P} onSent={onSent} />);
    const send = async (times: number) => {
      fireEvent.click(await screen.findByRole('button', { name: 'Send ticket' }));
      await waitFor(() => expect(createTicket).toHaveBeenCalledTimes(times));
      await screen.findByRole('button', { name: 'Send ticket' });
    };
    type('Subject', 'Leads  stopped');
    type('Message', 'Since Monday');
    await send(1);
    type('Message', 'Since Monday, only on Meta');
    await send(2);
    expect(await screen.findByText(/earlier version was already sent/)).toBeTruthy();
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe(
      'Since Monday, only on Meta',
    );
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onSent).toHaveBeenCalledTimes(1);
    await send(3);
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(screen.queryByText(/earlier version was already sent/)).toBeNull();
    const calls = vi
      .mocked(createTicket)
      .mock.calls.map(([i]) => i as Sent & { clientRequestId: string });
    expect(calls[1]?.clientRequestId).toBe(calls[0]?.clientRequestId);
    expect(calls[2]?.clientRequestId).not.toBe(calls[0]?.clientRequestId);
    expect(calls[2]?.message).toBe('Since Monday, only on Meta');
  });
});

describe('ticket drawer', () => {
  const drawer = (detail: TicketDetail, onMarked = vi.fn()) => {
    show(<TicketDrawer detail={detail} when={(x) => x} onClose={vi.fn()} onMarked={onMarked} />);
    return onMarked;
  };

  it('a client user reads it: text is text, no status control', () => {
    drawer(client);
    expect(screen.getByText(/<img src=x>/)).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByText(/Former user/)).toBeTruthy();
    expect(screen.getByText(/^Status changed/)).toBeTruthy();
  });

  const pick = async (name: string) => {
    const box = screen.getByRole('combobox', { name: 'Status' });
    box.focus();
    fireEvent.keyDown(box, { key: 'Enter' });
    const option = await screen.findByRole('option', { name });
    option.focus();
    fireEvent.keyDown(option, { key: 'Enter' });
  };

  it('staff mark it at once', async () => {
    vi.mocked(setTicketStatus).mockResolvedValue({ ok: true, data: staff });
    const onMarked = drawer(staff);
    expect(screen.getByText(/Changed by Rami/)).toBeTruthy();
    await pick('Resolved');
    await waitFor(() => expect(onMarked).toHaveBeenCalled());
    expect(setTicketStatus).toHaveBeenCalledWith({ id: ID, projectId: P, status: 'resolved' });
    expect(screen.getAllByText('Marked as resolved').length).toBeGreaterThan(0);
  });

  it('a failed mark puts the old status back', async () => {
    vi.mocked(setTicketStatus).mockResolvedValue({ ok: false, error: { code: 'INTERNAL' } });
    const onMarked = drawer(staff);
    await pick('Resolved');
    await screen.findAllByText('Something went wrong');
    expect(screen.getByRole('combobox', { name: 'Status' }).textContent).toContain('Open');
    expect(onMarked).not.toHaveBeenCalled();
  });
});

describe('ticket list', () => {
  const base = {
    data: { rows: [row], total: 1, counts: { open: 1, in_progress: 0, resolved: 4 } },
    filters: { tab: 'open', project: '', page: 1, size: 20 },
    pageClamped: false,
    home: 'open',
    timeZone: 'UTC',
    open: null,
    detail: null,
  } as const;
  const data = { ...base.data, rows: [row] };

  it('agency: project column and filter, links that name the project, counts, no New ticket', () => {
    show(
      <TicketsScreen
        {...base}
        data={data}
        projectId=""
        projects={[{ id: P, name: 'Lumière' }]}
        canCreate={false}
      />,
    );
    expect(screen.getByRole('columnheader', { name: 'Client project' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open ticket/ }).getAttribute('href')).toBe(
      `/here?ticket=${ID}&in=${P}`,
    );
    expect(within(screen.getByRole('tab', { name: /All/ })).getByText('5')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New ticket' })).toBeNull();
  });

  it('a client user has New ticket and no project column; a missing ticket leaves the address', () => {
    show(
      <TicketsScreen
        {...base}
        data={data}
        projectId={P}
        canCreate
        open={{ id: ID, projectId: P }}
      />,
    );
    expect(screen.getByRole('button', { name: 'New ticket' })).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Client project' })).toBeNull();
    expect(router.replace).toHaveBeenCalledWith('/here', { scroll: false });
  });
});
