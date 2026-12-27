import type { LeadDetail } from '../../contracts/leads.ts';
import { ApiError } from '../api/error.ts';
import { errorMessage } from '../api/error-message.ts';
import { leadStore } from '../data/lead-store.ts';
import { pipelineStore } from '../data/pipeline-store.ts';
import { t } from '../i18n/index.ts';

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

type Api = {
  moveLead: (projectId: string, leadId: string, stageId: string) => Promise<unknown>;
  lead: (id: string, projectId: string) => Promise<LeadDetail>;
};

/**
 * Move a lead to another stage (M14 S3): drawn at once, put back with a reason when it fails. An answer that comes after
 * a sign-out or a change of client project is dropped: nothing of before may be said or kept (M23-10).
 */
export async function moveLead(
  api: Api,
  toast: (text: string) => void,
  projectId: string,
  leadId: string,
  stage: { id: string; name: string },
): Promise<void> {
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
  if (!pipelineStore.current(started)) return;
  pipelineStore.endMove(started);
  toast(t('pipeline.moved', { stage: stage.name }));
  // A lead that is open shows the move in its activity.
  if (!leadStore.get(leadId)) return;
  try {
    const detail = await api.lead(leadId, projectId);
    if (pipelineStore.current(started) && leadStore.get(leadId)) leadStore.set(leadId, detail);
  } catch {
    // the open lead simply stays as it was
  }
}
