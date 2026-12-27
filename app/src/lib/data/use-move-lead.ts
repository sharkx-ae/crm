import { useCallback } from 'react';
import { useToast } from '../../components/ui/toast.tsx';
import { ApiError } from '../api/error.ts';
import { errorMessage } from '../api/error-message.ts';
import { t } from '../i18n/index.ts';
import { useSession } from '../session/session-context.tsx';
import { leadStore } from './lead-store.ts';
import { pipelineStore } from './pipeline-store.ts';

const stageIsGone = (e: unknown) =>
  e instanceof ApiError && e.code === 'VALIDATION' && e.details?.reason === 'stage';

// The general sentence speaks of loading; a move that failed says so.
const why = (e: unknown) => {
  if (stageIsGone(e)) return t('pipeline.stageGone');
  const known =
    e instanceof ApiError &&
    (e.kind === 'network' || e.kind === 'timeout' || e.code !== 'INTERNAL');
  return known ? `${t('pipeline.notMoved')} ${errorMessage(e)}` : t('pipeline.moveFailed');
};

/** Move a lead to another stage (M14 S3): drawn at once, put back with a reason when it fails. */
export function useMoveLead() {
  const { api } = useSession();
  const toast = useToast();
  return useCallback(
    async (projectId: string, leadId: string, stage: { id: string; name: string }) => {
      const started = pipelineStore.startMove(leadId, stage.id);
      if (!started) return;
      try {
        await api.moveLead(projectId, leadId, stage.id);
      } catch (e) {
        pipelineStore.endMove(started, {
          notice: why(e),
          // Only without a connection is the board surely as it was: a slow answer may have moved the lead after all.
          reload: !(e instanceof ApiError && e.kind === 'network'),
        });
        return;
      }
      pipelineStore.endMove(started);
      toast(t('pipeline.moved', { stage: stage.name }));
      // A lead that is open shows the move in its activity.
      if (leadStore.get(leadId))
        api.lead(leadId, projectId).then(
          (detail) => leadStore.set(leadId, detail),
          () => undefined,
        );
    },
    [api, toast],
  );
}
