'use server';

import { z } from 'zod';
import {
  createStageRequest,
  deleteStageRequest,
  moveLeadStageRequest,
  moveLeadStageResponse,
  renameStageRequest,
  reorderStagesRequest,
  stage,
  stagesResponse,
} from '../../contracts/pipeline.ts';
import { defineAction } from '../action.ts';
import { apiCall } from '../api/client.ts';

export const createStage = defineAction(
  {
    input: createStageRequest,
    action: (i) => ({ action: 'pipeline.manage', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(stage, `/projects/${input.projectId}/stages`, { method: 'POST', body: input }),
);

export const renameStage = defineAction(
  {
    input: renameStageRequest.extend({ id: z.uuid() }),
    action: (i) => ({ action: 'pipeline.manage', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(stage, `/projects/${input.projectId}/stages/${input.id}`, {
      method: 'PATCH',
      body: { projectId: input.projectId, name: input.name },
    }),
);

export const reorderStages = defineAction(
  {
    input: reorderStagesRequest,
    action: (i) => ({ action: 'pipeline.manage', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(stagesResponse, `/projects/${input.projectId}/stages/order`, {
      method: 'PUT',
      body: input,
    }),
);

export const deleteStage = defineAction(
  {
    input: deleteStageRequest.extend({ id: z.uuid() }),
    action: (i) => ({ action: 'pipeline.manage', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(stagesResponse, `/projects/${input.projectId}/stages/${input.id}`, {
      method: 'DELETE',
      body: { projectId: input.projectId, moveTo: input.moveTo },
    }),
);

export const moveLeadStage = defineAction(
  {
    input: moveLeadStageRequest.extend({ leadId: z.uuid() }),
    action: (i) => ({ action: 'lead.update', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(moveLeadStageResponse, `/projects/${input.projectId}/leads/${input.leadId}/stage`, {
      method: 'POST',
      body: { projectId: input.projectId, stageId: input.stageId },
    }),
);
