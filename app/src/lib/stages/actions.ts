import type { Endpoints } from '../api/endpoints.ts';
import { pipelineStore } from '../data/pipeline-store.ts';
import { stagesChanged } from '../data/signal.ts';
import { stageStore } from '../data/stage-store.ts';
import { movedOrder, stageReason, withLeadCounts } from './stages.ts';

type Api<K extends keyof Endpoints> = Pick<Endpoints, K>;

/** The stages with their lead counts, both read now. */
export async function fetchStages(api: Api<'stages' | 'pipeline'>, projectId: string) {
  const [list, board] = await Promise.all([api.stages(projectId), api.pipeline(projectId, {})]);
  return withLeadCounts(list.stages, board);
}

/** After any change: the list and the Pipeline board ask the api again (M17 S5). */
export function stagesSaved() {
  stagesChanged.bump();
  pipelineStore.retry();
}

/**
 * Moves one stage up or down, with the whole list, one move at a time. 'skipped': another move is still on its way, or
 * there is nowhere to go.
 */
export async function moveStage(
  api: Api<'reorderStages'>,
  projectId: string,
  id: string,
  step: -1 | 1,
): Promise<'moved' | 'skipped'> {
  const list = stageStore.get();
  if (list.moving || list.projectId !== projectId) return 'skipped';
  const ids = movedOrder(list.stages, id, step);
  if (!ids) return 'skipped';
  stageStore.setMoving(true);
  try {
    const res = await api.reorderStages(projectId, ids);
    stageStore.write(projectId, () => res.stages);
    stagesSaved();
    return 'moved';
  } catch (error) {
    if (stageReason(error) === 'stages') stagesSaved(); // the list changed meanwhile: load it again
    throw error;
  } finally {
    stageStore.setMoving(false);
  }
}
