// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import { leadStatus, source } from './common.ts';

// F8a. There is no client variant: a client never receives stages or the board.
export const stageName = z.string().trim().min(1).max(40);
export const stage = z.object({
  id: z.uuid(),
  name: stageName,
  position: z.number().int().positive(),
  leadCount: z.number().int().nonnegative(),
});
export const stagesResponse = z.object({ stages: z.array(stage) });
export const createStageRequest = z.object({ projectId: z.uuid(), name: stageName });
export const renameStageRequest = z.object({ projectId: z.uuid(), name: stageName });
export const reorderStagesRequest = z.object({
  projectId: z.uuid(),
  ids: z.array(z.uuid()).min(1).max(20),
});
export const deleteStageRequest = z.object({
  projectId: z.uuid(),
  moveTo: z.uuid().optional(),
});
export const moveLeadStageRequest = z.object({ projectId: z.uuid(), stageId: z.uuid() });
export const moveLeadStageResponse = z.object({
  leadId: z.uuid(),
  stageId: z.uuid(),
  changed: z.boolean(),
});

export const boardCard = z.object({
  id: z.uuid(),
  name: z.string().nullable(),
  campaign: z.string().nullable(),
  source,
  createdAt: z.iso.datetime(),
  status: leadStatus,
  ownerName: z.string().nullable(),
});
export const boardColumn = z.object({
  stage: stage.omit({ leadCount: true }),
  total: z.number().int().nonnegative(),
  cards: z.array(boardCard).max(50),
});
// Optional filters on the board: created date (project time zone, both ends included), source, qualification.
const boardDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const boardQuery = z
  .object({
    from: boardDay.optional(),
    to: boardDay.optional(),
    source: source.optional(),
    status: leadStatus.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { path: ['to'] });
export const boardResponse = z.object({ columns: z.array(boardColumn) });

export type StageName = z.infer<typeof stageName>;
export type Stage = z.infer<typeof stage>;
export type StagesResponse = z.infer<typeof stagesResponse>;
export type CreateStageRequest = z.infer<typeof createStageRequest>;
export type RenameStageRequest = z.infer<typeof renameStageRequest>;
export type ReorderStagesRequest = z.infer<typeof reorderStagesRequest>;
export type DeleteStageRequest = z.infer<typeof deleteStageRequest>;
export type MoveLeadStageRequest = z.infer<typeof moveLeadStageRequest>;
export type MoveLeadStageResponse = z.infer<typeof moveLeadStageResponse>;
export type BoardCard = z.infer<typeof boardCard>;
export type BoardColumn = z.infer<typeof boardColumn>;
export type BoardQuery = z.infer<typeof boardQuery>;
export type BoardResponse = z.infer<typeof boardResponse>;
