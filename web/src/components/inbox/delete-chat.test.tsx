// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import inbox from '../../../messages/en/inbox.json';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { DeleteChatDialog } from './delete-chat-dialog.tsx';

// R9: Delete one chat. Cancel has the focus, nothing closes while it runs, a double click sends one request.
const actions = vi.hoisted(() => ({ deleteChat: vi.fn() }));
vi.mock('../../lib/actions/inbox.ts', () => actions);

const P = '11111111-1111-4111-8111-111111111111';
const C = '22222222-2222-4222-8222-222222222222';

function show(extra: { onClose?: () => void; onDeleted?: () => void } = {}) {
  renderIntl(
    <ToastProvider>
      <DeleteChatDialog
        projectId={P}
        conversationId={C}
        name="Ada Lovelace"
        onClose={extra.onClose ?? vi.fn()}
        onDeleted={extra.onDeleted ?? vi.fn()}
      />
    </ToastProvider>,
    { extra: { inbox } },
  );
}

beforeEach(() => actions.deleteChat.mockReset());

describe('Delete chat dialog', () => {
  it('says what goes and what stays, and Cancel has the focus', () => {
    show();
    expect(
      screen.getByRole('heading', { name: 'Delete the chat with Ada Lovelace?' }),
    ).toBeTruthy();
    expect(screen.getByText(/The person and their leads/)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
  });

  it('sends one request for a double click, then reports done', async () => {
    actions.deleteChat.mockResolvedValue({
      ok: true,
      data: { deleted: true, messages: 3, photos: 0 },
    });
    const onDeleted = vi.fn();
    show({ onDeleted });
    const button = screen.getByRole('button', { name: 'Delete chat' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(actions.deleteChat).toHaveBeenCalledTimes(1);
    expect(actions.deleteChat).toHaveBeenCalledWith({ projectId: P, conversationId: C });
  });

  it('keeps the dialog open when the delete fails', async () => {
    actions.deleteChat.mockResolvedValue({ ok: false, error: { code: 'FORBIDDEN' } });
    const onDeleted = vi.fn();
    show({ onDeleted });
    fireEvent.click(screen.getByRole('button', { name: 'Delete chat' }));
    await waitFor(() => expect(actions.deleteChat).toHaveBeenCalled());
    expect(onDeleted).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });
});
