import { useCallback } from 'react';
import { useToast } from '../../components/ui/toast.tsx';
import { moveLead } from '../pipeline/move-lead.ts';
import { useSession } from '../session/session-context.tsx';

/** Move a lead to another stage, with this session's api and toast. The rules are in lib/pipeline/move-lead.ts. */
export function useMoveLead() {
  const { api } = useSession();
  const toast = useToast();
  return useCallback(
    (projectId: string, leadId: string, stage: { id: string; name: string }) =>
      moveLead(api, toast, projectId, leadId, stage),
    [api, toast],
  );
}
