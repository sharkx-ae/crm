import type { Me } from '../../contracts/auth.ts';
import { ApiError, isStale } from '../api/error.ts';
import { latestGate } from '../data/latest-gate.ts';
import type { SessionEvent } from './session-machine.ts';

/**
 * The check at the start of the app: is the session kept on this phone still good? (M23-03) Only the latest check may
 * decide what is shown; a sign-in made meanwhile (`supersede`) ends an older one, whatever it answers.
 */
export function createStartCheck(o: {
  stored: () => Promise<string | null>;
  /** Forgets the session kept on the phone. */
  forget: () => Promise<void>;
  /** The token the api client sends from now on. */
  use: (token: string | null) => void;
  me: () => Promise<Me>;
  dispatch: (event: SessionEvent) => void;
}) {
  const gate = latestGate();
  const run = async (): Promise<void> => {
    const mine = gate.next();
    const stored = await o.stored();
    if (!gate.isLatest(mine)) return;
    if (!stored) return o.dispatch({ type: 'restored', me: null });
    o.use(stored);
    try {
      const me = await o.me();
      if (gate.isLatest(mine)) o.dispatch({ type: 'restored', me });
    } catch (e) {
      if (isStale(e) || !gate.isLatest(mine)) return; // the person signed in or out meanwhile: this check is of a session that is gone
      if (e instanceof ApiError && (e.kind === 'network' || e.kind === 'timeout')) {
        return o.dispatch({ type: 'bootFailed' }); // keep the token: the person is probably just offline
      }
      o.use(null);
      await o.forget();
      o.dispatch({ type: 'restored', me: null });
    }
  };
  return {
    run,
    /** "Try again": the start screen again, while the old session is checked. */
    retry: (): Promise<void> => {
      o.dispatch({ type: 'retrying' });
      return run();
    },
    /** A sign-in begins or ends: a check still on its way no longer counts. */
    supersede: (): void => {
      gate.next();
    },
  };
}
