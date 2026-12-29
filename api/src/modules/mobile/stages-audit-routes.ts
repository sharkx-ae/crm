import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { auditQuery, phoneAuditPage } from '../../contracts/audit.ts';
import {
  createStageRequest,
  deleteStageRequest,
  renameStageRequest,
  reorderStagesRequest,
  stage,
  stagesResponse,
} from '../../contracts/pipeline.ts';
import { AppError } from '../../lib/errors/index.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { listAudit } from '../audit/index.ts';
import {
  createStage,
  deleteStage,
  listStages,
  renameStage,
  reorderStages,
} from '../pipeline/index.ts';

// M17 S5 and M19 S3: pipeline stages and the audit log. The phone twins of the routes in modules/pipeline/routes.ts and
// modules/audit/routes.ts: the same services, actions, schemas and audit declarations. One difference on purpose: the
// audit log is answered without `meta`.
const projectParams = z.object({ projectId: z.uuid() });
const stageParams = z.object({ projectId: z.uuid(), id: z.uuid() });

const sameProject = (pathId: string, bodyId: string) => {
  if (pathId !== bodyId) throw new AppError('VALIDATION', { details: { path: 'projectId' } });
};

export const mobileStagesAuditRoutes: FastifyPluginAsync = async (app) => {
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/stages',
      channel: 'mobile',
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
      url: '/m/v1/projects/:projectId/stages',
      channel: 'mobile',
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
      url: '/m/v1/projects/:projectId/stages/order',
      channel: 'mobile',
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
      url: '/m/v1/projects/:projectId/stages/:id',
      channel: 'mobile',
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
      url: '/m/v1/projects/:projectId/stages/:id',
      channel: 'mobile',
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

  // The web takes `meta` out on its own server before the page is sent; the phone has no such step (M19 S3).
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/audit',
      channel: 'mobile',
      access: 'session',
      action: 'audit.read',
      query: auditQuery,
      response: phoneAuditPage,
    },
    async ({ query, session }) => {
      const page = await listAudit(session, query);
      return {
        entries: page.entries.map(({ meta: _meta, ...entry }) => entry),
        nextCursor: page.nextCursor,
      };
    },
  );
};
