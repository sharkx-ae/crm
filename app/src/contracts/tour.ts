// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import type { Role } from './common.ts';

// U1. The first-login tour. Progress is per user, not per project. A higher `version` is a major
// change of the steps; ordinary copy edits keep the number, so a finished tour stays finished.
export const tourStatus = z.enum(['in_progress', 'completed', 'skipped']);
export type TourStatus = z.infer<typeof tourStatus>;

export const TOUR_IDS = ['welcome'] as const;
export const tourId = z.enum(TOUR_IDS);
export type TourId = z.infer<typeof tourId>;

/** Major version per tour. Bump only when the steps change enough that a finished tour should show again. */
export const TOUR_VERSION: Record<TourId, number> = {
  welcome: 1,
};

/**
 * Longest step list for each role (the web drops steps the person cannot see, so a saved index is always
 * below this). super admin 9, manager 8 (no Team), client 7.
 */
export const TOUR_STEP_COUNT: Record<TourId, Record<Role, number>> = {
  welcome: { super_admin: 9, manager: 8, client: 7 },
};

export const tourState = z.object({
  tourId,
  version: z.number().int().positive(),
  status: tourStatus,
  stepIndex: z.number().int().nonnegative(),
});
export type TourState = z.infer<typeof tourState>;

export const tourStatesResponse = z.object({
  tours: z.array(tourState),
});

export const tourProgressInput = z.object({
  version: z.number().int().positive(),
  status: tourStatus,
  stepIndex: z.number().int().nonnegative(),
});
export type TourProgressInput = z.infer<typeof tourProgressInput>;

/** Path param. Unknown ids are `tour_unknown`, not a validation error, so the schema stays a plain string. */
export const tourParams = z.object({
  tourId: z.string().min(1).max(64),
});

export const resetTourParams = z.object({
  userId: z.uuid(),
  tourId: z.string().min(1).max(64),
});

export function isTourId(value: string): value is TourId {
  return (TOUR_IDS as readonly string[]).includes(value);
}
