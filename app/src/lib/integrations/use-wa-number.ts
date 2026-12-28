import { useResource } from '../data/use-resource.ts';
import { useSession } from '../session/session-context.tsx';
import { findNumber, numberLine } from './wa-number.ts';

/** The number with this id in this client project. `numberId` empty = no number is wanted: it is ready at once. */
export function useWaNumber(projectId: string, numberId: string | undefined) {
  const { api } = useSession();
  const res = useResource(`${projectId}:${numberId ?? ''}:number`, async () => {
    if (!numberId) return null;
    return findNumber((await api.waNumbers(projectId)).numbers, numberId);
  });
  return {
    /** The number's words are on screen: Disconnect and Delete may be tapped. */
    ready: res.status === 'ready' && (!numberId || res.data !== null),
    line: res.status === 'ready' && res.data ? numberLine(res.data) : null,
    /** Asked for a number that is gone, or the answer could not be read. */
    problem: res.status === 'error' || (res.status === 'ready' && !!numberId && res.data === null),
    error: res.status === 'error' ? res.error : null,
  };
}
