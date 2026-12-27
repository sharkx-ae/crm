import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  boardQuery,
  boardResponse,
  moveLeadStageRequest,
  moveLeadStageResponse,
} from '../../contracts/pipeline.ts';
import { AppError } from '../../lib/errors/index.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { board, moveLeadStage } from '../pipeline/index.ts';

// M14 S1. The phone twins of the board and the move in modules/pipeline/routes.ts: the same services, actions, schemas
// and audit (parity test). The routes that change the stages themselves are M17 S5.
const projectParams = z.object({ projectId: z.uuid() });
const leadParams = z.object({ projectId: z.uuid(), leadId: z.uuid() });

export const mobilePipelineRoutes: FastifyPluginAsync = async (app) => {
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/pipeline',
      channel: 'mobile',
      access: 'session',
      params: projectParams,
      query: boardQuery,
      action: ({ params }) => ({ action: 'pipeline.manage', projectId: params.projectId }),
      response: boardResponse,
    },
    async ({ params, query, session }) => board(session, params.projectId, query),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/projects/:projectId/leads/:leadId/stage',
      channel: 'mobile',
      access: 'session',
      params: leadParams,
      body: moveLeadStageRequest,
      action: ({ params }) => ({ action: 'lead.update', projectId: params.projectId }),
      response: moveLeadStageResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      if (params.projectId !== body.projectId)
        throw new AppError('VALIDATION', { details: { path: 'projectId' } });
      return moveLeadStage(session, params.projectId, params.leadId, body.stageId);
    },
  );
};
