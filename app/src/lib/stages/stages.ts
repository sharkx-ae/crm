import type { BoardResponse, Stage } from '../../contracts/pipeline.ts';
import { ApiError } from '../api/error.ts';
import { errorMessage } from '../api/error-message.ts';
import { t } from '../i18n/index.ts';

// The rules of the stage screens (M17 S5), kept free of React so they can be tested.
export const STAGE_CAP = 20;
export const STAGE_NAME_MAX = 40;

/**
 * The api's list answers 0 leads for every stage today, so the count also comes from the board (which leaves out test
 * leads: the api's `move_to_required` still asks for those).
 */
export function withLeadCounts(stages: Stage[], board: BoardResponse): Stage[] {
  const totals = new Map(board.columns.map((c) => [c.stage.id, c.total]));
  return stages.map((s) => ({ ...s, leadCount: Math.max(s.leadCount, totals.get(s.id) ?? 0) }));
}

/** Every id in the new order, or null when the stage cannot move that way. */
export function movedOrder(stages: readonly Stage[], id: string, step: -1 | 1): string[] | null {
  const ids = stages.map((s) => s.id);
  const from = ids.indexOf(id);
  const other = ids[from + step];
  if (from < 0 || other === undefined) return null;
  ids[from] = other;
  ids[from + step] = id;
  return ids;
}

export type DeletePlan = {
  /** Where the leads can go. */
  targets: Stage[];
  /** The person must choose a target before Delete works. */
  asks: boolean;
  /** The one stage left cannot go. */
  last: boolean;
  ready: boolean;
  /** What to send as `moveTo`. */
  moveTo: string | undefined;
};

/** `required`: the api already said this stage has leads, whatever the count says. */
export function deletePlan(
  stages: readonly Stage[],
  id: string,
  chosen: string | null,
  required: boolean,
): DeletePlan {
  const targets = stages.filter((s) => s.id !== id);
  const stage = stages.find((s) => s.id === id);
  const last = targets.length === 0;
  const asks = !last && (required || (stage?.leadCount ?? 0) > 0);
  const moveTo = asks ? targets.find((s) => s.id === chosen)?.id : undefined;
  return { targets, asks, last, ready: !!stage && !last && (!asks || !!moveTo), moveTo };
}

export const leadCountText = (n: number): string =>
  n === 1 ? t('stages.leadCountOne') : t('stages.leadCount', { n });

export type StageReason = 'name_taken' | 'stage_cap' | 'last_stage' | 'move_to_required' | 'stages';
const REASONS = {
  name_taken: 'stages.taken',
  stage_cap: 'stages.cap',
  last_stage: 'stages.last',
  move_to_required: 'stages.moveRequired',
  stages: 'stages.changed',
} as const;

export function stageReason(error: unknown): StageReason | null {
  const reason = error instanceof ApiError ? error.details?.reason : undefined;
  return typeof reason === 'string' && Object.hasOwn(REASONS, reason)
    ? (reason as StageReason)
    : null;
}

export const isGone = (error: unknown): boolean =>
  error instanceof ApiError && error.code === 'NOT_FOUND';

/** What the person reads when a change of the stages was refused. */
export function stageError(error: unknown): string {
  const reason = stageReason(error);
  if (reason) return t(REASONS[reason]);
  if (isGone(error)) return t('stages.gone');
  // The general sentence speaks of loading; a change that failed says so.
  const text = errorMessage(error);
  return text === t('states.error.generic') ? t('stages.failed') : text;
}

/**
 * A refused delete. `ask`: read the stages again and ask where the leads go; `text`: what to say besides that question.
 * The api gives one reason for a missing target and for a target that someone else has deleted meanwhile.
 */
export function deleteRefusal(
  error: unknown,
  moveTo: string | undefined,
): { ask: boolean; text: string | null } {
  if (stageReason(error) !== 'move_to_required') return { ask: false, text: stageError(error) };
  return { ask: true, text: moveTo ? t('stages.targetGone') : null };
}
