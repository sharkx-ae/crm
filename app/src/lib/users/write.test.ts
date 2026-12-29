import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import { onceAtATime } from '../nav/once.ts';
import { inviteFailure, userWrite, type WriteKind, writeFailure } from './write.ts';

const api = (code: ApiError['code'], status: number) => new ApiError(code, status);
const lost = new ApiError('INTERNAL', 0, { kind: 'timeout' });
const stale = new ApiError('INTERNAL', 0, { kind: 'stale' });

function run(error: unknown, open = true, kind: WriteKind = 'status') {
  const o = {
    changed: vi.fn(),
    leave: vi.fn(),
    inSheet: vi.fn(),
    tell: vi.fn(),
    gone: vi.fn(),
    done: vi.fn(),
  };
  const call = vi.fn(async () => {
    if (error) throw error;
  });
  return userWrite({ ...o, kind, call, stillOpen: () => open }).then(() => ({ ...o, call }));
}

describe('a change from a sheet', () => {
  it('a success reloads the list, is told and goes back', async () => {
    const o = await run(null);
    expect([o.changed, o.done, o.leave].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
  });
  it('closed meanwhile: still told, and nothing goes back again', async () => {
    const o = await run(null, false);
    expect(o.done).toHaveBeenCalled();
    expect(o.leave).not.toHaveBeenCalled();
  });
  it('a failure is never a success and is sent once', async () => {
    const o = await run(lost);
    expect(o.done).not.toHaveBeenCalled();
    expect(o.inSheet).toHaveBeenCalledWith(t('states.error.timeout'));
    expect(o.leave).not.toHaveBeenCalled();
    expect(o.call).toHaveBeenCalledTimes(1);
  });
  it('a person who is gone: back to the list with an error message', async () => {
    const o = await run(api('NOT_FOUND', 404), true, 'delete');
    expect(o.done).not.toHaveBeenCalled();
    expect(o.tell).toHaveBeenCalledWith('This person is no longer in the list.');
    expect(o.leave).toHaveBeenCalled();
    expect(o.changed).toHaveBeenCalled();
  });
  it('failed after the sheet was closed: still told', async () => {
    const o = await run(lost, false);
    expect(o.gone).toHaveBeenCalledWith(t('states.error.timeout'));
  });
  it('a dropped answer of an ended session does nothing at all', async () => {
    const o = await run(stale);
    for (const f of [o.changed, o.done, o.leave, o.inSheet, o.tell, o.gone])
      expect(f).not.toHaveBeenCalled();
  });
  it('says why a resend or a delete was refused', () => {
    expect(writeFailure(api('CONFLICT', 409), 'resend')).toEqual({
      text: 'They already joined or were disabled',
      close: true,
    });
    expect(writeFailure(api('CONFLICT', 409), 'delete').close).toBe(false);
    // Disabled already, for example by a first tap whose answer was lost.
    expect(writeFailure(api('CONFLICT', 409), 'status')).toEqual({
      text: 'Their status has already changed. The list shows it now.',
      close: true,
    });
    expect(writeFailure(api('INTEGRATION_ERROR', 502), 'resend').text).toContain('that email');
  });
});

describe('a refused or lost invite', () => {
  it('a lost answer says it may have been sent, not to try again', () => {
    for (const e of [lost, new ApiError('INTERNAL', 0, { kind: 'network' }), api('INTERNAL', 500)])
      expect(inviteFailure(e)).toEqual({ text: t('users.form.unknown') });
  });
  it('puts a taken or bad email under the field', () => {
    expect(inviteFailure(api('CONFLICT', 409))).toEqual({ field: 'users.form.taken' });
    expect(inviteFailure(api('VALIDATION', 422))).toEqual({ field: 'users.form.emailError' });
    expect(inviteFailure(api('NOT_FOUND', 404))).toEqual({ gone: t('states.error.notFound') });
  });
});

describe('two fast taps', () => {
  it('run once, and the next tap after the answer runs again', async () => {
    const once = onceAtATime();
    let release = () => {};
    const send = vi.fn(() => new Promise<void>((r) => (release = r)));
    const first = once(send);
    await once(send);
    expect(send).toHaveBeenCalledTimes(1);
    release();
    await first;
    void once(send);
    expect(send).toHaveBeenCalledTimes(2);
  });
});
