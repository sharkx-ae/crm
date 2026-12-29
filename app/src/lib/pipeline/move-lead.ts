import type { LeadDetail } from '../../contracts/leads.ts';
import { ApiError, isSessionOver } from '../api/error.ts';
import { knownReason } from '../api/error-message.ts';
import { leadStore } from '../data/lead-store.ts';
import { pipelineStore } from '../data/pipeline-store.ts';
import { t } from '../i18n/index.ts';

const stageIsGone = (e: unknown) =>
  e instanceof ApiError && e.code === 'VALIDATION' && e.details?.reason === 'stage';

// No answer, or one that could not be read: the lead may have been moved all the same.
const answerLost = (e: unknown) => e instanceof ApiError && e.kind !== 'api';

const why = (e: unknown) => {
  if (stageIsGone(e)) return t('pipeline.stageGone');
  if (answerLost(e)) return t('pipeline.moveUnknown');
  const reason = knownReason(e);
  return reason ? `${t('pipeline.notMoved')} ${reason}` : t('pipeline.moveFailed');
};

type Api = {
  moveLead: (projectId: string, leadId: string, stageId: string) => Promise<unknown>;
  lead: (id: string, projectId: string) => Promise<LeadDetail>;
};

/**
 * Move a lead to another stage (M14 S3): drawn at once, put back with a reason when it fails. An answer that comes after
 * a sign-out or a change of client project is dropped: nothing of before may be said or kept (M23-10). A second move of
 * the same lead is sent after the first has answered: sent together, the api may carry them out the other way round.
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
  const earlier = pipelineStore.earlier(started);
  const answer = (async () => {
    if (earlier) {
      // Signed out meanwhile: it must not go out as the next person. An answer that ends the session is here before the
      // board is emptied for it, so it is looked at too, unless it is about a session before this one.
      await earlier.answer?.catch((e: unknown) => {
        if (earlier.life === started.life && isSessionOver(e)) throw e;
      });
      if (!pipelineStore.current(started)) throw new ApiError('INTERNAL', 0, { kind: 'stale' });
    }
    await api.moveLead(projectId, leadId, stage.id);
  })();
  started.answer = answer;
  try {
    await answer;
  } catch (e) {
    pipelineStore.endMove(started, why(e));
    return;
  }
  pipelineStore.endMove(started);
  if (!pipelineStore.current(started)) return;
  toast(t('pipeline.moved', { stage: stage.name }));
  // A lead that is open shows the move in its activity.
  try {
    for (let seen = leadStore.get(leadId); seen; seen = leadStore.get(leadId)) {
      const detail = await api.lead(leadId, projectId);
      if (!pipelineStore.current(started)) return;
      // Marked, assigned or moved once more while this was on its way: this answer may be older than that, so ask again.
      if (leadStore.get(leadId) === seen) return leadStore.set(leadId, detail);
    }
  } catch {
    // the open lead simply stays as it was
  }
}
