import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  boardQuery,
  boardResponse,
  createStageRequest,
  deleteStageRequest,
  moveLeadStageRequest,
  moveLeadStageResponse,
  renameStageRequest,
  reorderStagesRequest,
  stage,
  stagesResponse,
} from '../../contracts/pipeline.ts';
import { AppError } from '../../lib/errors/index.ts';
import { defineRoute } from '../../lib/http/route.ts';
import {
  board,
  createStage,
  deleteStage,
  listStages,
  moveLeadStage,
  renameStage,
  reorderStages,
} from './service.ts';

const projectParams = z.object({ projectId: z.uuid() });
const stageParams = z.object({ projectId: z.uuid(), id: z.uuid() });
const leadParams = z.object({ projectId: z.uuid(), leadId: z.uuid() });

const sameProject = (pathId: string, bodyId: string) => {
  if (pathId !== bodyId) throw new AppError('VALIDATION', { details: { path: 'projectId' } });
};

export const pipelineRoutes: FastifyPluginAsync = async (app) => {
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects/:projectId/stages',
      access: 'session',
      params: projectParams,
      action: ({ params }) => ({ action: 'pipeline.manage', projectId: params.projectId }),
      response: stagesResponse,
    },
    async ({ params, session }) => listStages(session, params.projectId),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/projects/:projectId/stages',
      access: 'session',
      params: projectParams,
      body: createStageRequest,
      action: ({ params }) => ({ action: 'pipeline.manage', projectId: params.projectId }),
      response: stage,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      sameProject(params.projectId, body.projectId);
      return createStage(session, params.projectId, body.name);
    },
  );

  defineRoute(
    app,
    {
      method: 'PUT',
      url: '/projects/:projectId/stages/order',
      access: 'session',
      params: projectParams,
      body: reorderStagesRequest,
      action: ({ params }) => ({ action: 'pipeline.manage', projectId: params.projectId }),
      response: stagesResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      sameProject(params.projectId, body.projectId);
      return reorderStages(session, params.projectId, body.ids);
    },
  );

  defineRoute(
    app,
    {
      method: 'PATCH',
      url: '/projects/:projectId/stages/:id',
      access: 'session',
      params: stageParams,
      body: renameStageRequest,
      action: ({ params }) => ({ action: 'pipeline.manage', projectId: params.projectId }),
      response: stage,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      sameProject(params.projectId, body.projectId);
      return renameStage(session, params.projectId, params.id, body.name);
    },
  );

  defineRoute(
    app,
    {
      method: 'DELETE',
      url: '/projects/:projectId/stages/:id',
      access: 'session',
      params: stageParams,
      body: deleteStageRequest,
      action: ({ params }) => ({ action: 'pipeline.manage', projectId: params.projectId }),
      response: stagesResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      sameProject(params.projectId, body.projectId);
      return deleteStage(session, params.projectId, params.id, body.moveTo);
    },
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/projects/:projectId/leads/:leadId/stage',
      access: 'session',
      params: leadParams,
      body: moveLeadStageRequest,
      action: ({ params }) => ({ action: 'lead.update', projectId: params.projectId }),
      response: moveLeadStageResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      sameProject(params.projectId, body.projectId);
      return moveLeadStage(session, params.projectId, params.leadId, body.stageId);
    },
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects/:projectId/pipeline',
      access: 'session',
      params: projectParams,
      query: boardQuery,
      action: ({ params }) => ({ action: 'pipeline.manage', projectId: params.projectId }),
      response: boardResponse,
    },
    async ({ params, query, session }) => board(session, params.projectId, query),
  );
};
