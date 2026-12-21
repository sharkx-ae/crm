// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import integrations from '../../../messages/en/integrations.json';
import type { WaNumber } from '../../contracts/whatsapp.ts';
import { renderIntl } from '../../test/render.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { DeleteNumberDialog } from './delete-number-dialog.tsx';
import { WaNumberList } from './wa-number-list.tsx';

// R7 S2: the Delete confirmation on a WhatsApp number: counts first, no undo, Cancel focused, one request.
const actions = vi.hoisted(() => ({ previewWaNumberDelete: vi.fn(), deleteWaNumber: vi.fn() }));
vi.mock('../../lib/actions/whatsapp.ts', () => actions);

const P = '11111111-1111-4111-8111-111111111111';
const N = '22222222-2222-4222-8222-222222222222';
const counts = { chats: 12, messages: 340, photos: 1, contacts: 9 };

function show(extra: { onClose?: () => void; onDeleted?: () => void } = {}) {
  renderIntl(
    <ToastProvider>
      <DeleteNumberDialog
        projectId={P}
        numberId={N}
        label="Front desk"
        last4="4567"
        returnFocusTo={{ current: null }}
        onClose={extra.onClose ?? vi.fn()}
        onDeleted={extra.onDeleted ?? vi.fn()}
      />
    </ToastProvider>,
    { extra: { integrations } },
  );
}

beforeEach(() => {
  actions.previewWaNumberDelete.mockReset();
  actions.deleteWaNumber.mockReset();
});

describe('Delete a WhatsApp number dialog', () => {
  it('shows the counts, keeps Delete off until they load, and Cancel has the focus', async () => {
    actions.previewWaNumberDelete.mockResolvedValue({ ok: true, data: counts });
    show();
    expect((screen.getByRole('button', { name: 'Delete' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(
      await screen.findByText(
        'This removes 12 chats, 340 messages, 1 photo and 9 contacts. This cannot be undone.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Delete Front desk (4567)?' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Delete' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
  });

  it('sends one request for a double click, then reports done', async () => {
    actions.previewWaNumberDelete.mockResolvedValue({ ok: true, data: counts });
    actions.deleteWaNumber.mockResolvedValue({ ok: true, data: counts });
    const onDeleted = vi.fn();
    show({ onDeleted });
    await screen.findByText(/This removes 12 chats/);
    const button = screen.getByRole('button', { name: 'Delete' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(actions.deleteWaNumber).toHaveBeenCalledTimes(1);
    expect(actions.deleteWaNumber).toHaveBeenCalledWith({ projectId: P, numberId: N });
  });

  it('stays open and sends nothing when the counts cannot load', async () => {
    actions.previewWaNumberDelete.mockResolvedValue({
      ok: false,
      error: { code: 'FORBIDDEN' },
    });
    show();
    expect(await screen.findByText(integrations.whatsapp.delete.countsError)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Delete' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(actions.deleteWaNumber).not.toHaveBeenCalled();
  });
});

describe('Delete button on the number row', () => {
  const number: WaNumber = {
    id: N,
    phoneE164: '+971500004567',
    label: 'Front desk',
    syncState: 'done',
    syncPct: 100,
    onboardedAt: '2026-12-01T10:00:00.000Z',
    health: 'not_connected',
    healthReason: 'disconnected_by_user',
    needsReconnect: true,
  };
  const row = (onDelete?: () => void) =>
    renderIntl(<WaNumberList numbers={[number]} timeZone="Asia/Dubai" onDelete={onDelete} />, {
      extra: { integrations },
    });

  it('is there for staff even when the number is already disconnected', () => {
    row(vi.fn());
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull();
  });

  it('is absent for a client user', () => {
    row();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });
});
