import { ApiError, isSessionOver } from '../api/error.ts';
import { saveErrorMessage } from '../api/error-message.ts';
import { t } from '../i18n/index.ts';

// The end of every change to a person (M17 S1, M19 S2). Nothing is ever sent twice by itself.

export type WriteKind = 'resend' | 'status' | 'delete' | 'reset';

// A change of status is refused when the person already has it: also after an answer that was lost and a second tap.
const CONFLICT = {
  resend: 'users.error.notInvited',
  status: 'users.error.statusChanged',
  delete: 'users.error.conflict',
  reset: 'users.error.conflict',
} as const;

/** `close`: the sheet has nothing left to offer, so it goes back to the list and the message is told there. */
export function writeFailure(error: unknown, kind: WriteKind): { text: string; close: boolean } {
  if (error instanceof ApiError) {
    if (error.code === 'NOT_FOUND') return { text: t('users.gone'), close: true };
    if (error.code === 'CONFLICT')
      return {
        text: t(CONFLICT[kind]),
        close: kind !== 'delete',
      };
    if (error.code === 'INTEGRATION_ERROR')
      return { text: t('users.error.emailFailed'), close: false };
  }
  return { text: saveErrorMessage(error, t('users.error.failed')), close: false };
}

export type InviteFailure =
  /** Under the email field. */
  | { field: 'users.form.taken' | 'users.form.emailError' }
  /** The client project is gone: back to the list. */
  | { gone: string }
  | { text: string };

export function inviteFailure(error: unknown): InviteFailure {
  if (!(error instanceof ApiError))
    return { text: saveErrorMessage(error, t('users.error.failed')) };
  if (error.code === 'NOT_FOUND') return { gone: t('states.error.notFound') };
  if (error.code === 'CONFLICT') return { field: 'users.form.taken' };
  if (error.code === 'VALIDATION') return { field: 'users.form.emailError' };
  if (error.code === 'INTEGRATION_ERROR') return { text: t('users.error.emailFailed') };
  // The answer never arrived, so the invite may have gone out: say so instead of "try again".
  if (error.kind !== 'api' || error.code === 'INTERNAL') return { text: t('users.form.unknown') };
  return { text: saveErrorMessage(error, t('users.error.failed')) };
}

/** One call at a time: two fast taps on one button send one request. */
export function onceAtATime() {
  let busy = false;
  return async (run: () => Promise<void>): Promise<void> => {
    if (busy) return;
    busy = true;
    try {
      await run();
    } finally {
      busy = false;
    }
  };
}

type Screen = {
  /** The lists ask again. */
  changed: () => void;
  stillOpen: () => boolean;
  /** Goes back. */
  leave: () => void;
  /** A message inside the open sheet. */
  inSheet: (text: string) => void;
  /** A message that stays after the sheet is gone. */
  tell: (text: string) => void;
  /** A message after the sheet was closed before the answer came. */
  gone: (text: string) => void;
};

/**
 * One change from a sheet. The confirmation (`done`) is shown also when the sheet was closed meanwhile; only going back
 * depends on it being open. A failed change reloads the list too: it may have happened, or the person may be gone.
 */
export async function userWrite(
  o: Screen & { kind: WriteKind; call: () => Promise<unknown>; done: () => void },
): Promise<void> {
  try {
    await o.call();
  } catch (e) {
    if (isSessionOver(e)) return; // the session changed meanwhile: nothing to tell
    o.changed();
    const { text, close } = writeFailure(e, o.kind);
    if (!o.stillOpen()) return o.gone(text);
    if (!close) return o.inSheet(text);
    o.tell(text);
    return o.leave();
  }
  o.changed();
  o.done();
  if (o.stillOpen()) o.leave();
}
