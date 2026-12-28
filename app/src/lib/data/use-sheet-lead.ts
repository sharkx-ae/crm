import { useEffect } from 'react';
import { useSession } from '../session/session-context.tsx';
import { leadStore, useStoredLead } from './lead-store.ts';
import { useResource } from './use-resource.ts';

/**
 * The lead a sheet works on. Opened from the lead's own screen it is in the store already; opened from a chat or by a link
 * it was never loaded, so the sheet loads it itself and puts it in the store (M10 S1, M23-29).
 */
export function useSheetLead(sheet: string, id: string, projectId: string) {
  const { api } = useSession();
  const stored = useStoredLead(id);
  const loaded = useResource(`${sheet}|${id}|${projectId}`, () =>
    stored ? Promise.resolve(stored) : api.lead(id, projectId),
  );
  useEffect(() => {
    if (!stored && loaded.status === 'ready') leadStore.set(id, loaded.data);
  }, [stored, loaded.status, loaded.data, id]);
  return {
    lead: stored ?? (loaded.status === 'ready' ? loaded.data : undefined),
    error: loaded.status === 'error' ? loaded.error : undefined,
    failed: loaded.status === 'error',
    reload: loaded.reload,
  };
}
