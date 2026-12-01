import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  completeTaskRequest,
  createTaskRequest,
  task,
  tasksQuery,
  tasksResponse,
  updateTaskRequest,
} from '../../contracts/tasks.ts';
import { AppError } from '../../lib/errors/index.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { completeTask, createTask, listTasks, updateTask } from './service.ts';

const projectParams = z.object({ projectId: z.uuid() });
const taskParams = z.object({ projectId: z.uuid(), id: z.uuid() });

const sameProject = (pathId: string, bodyId: string) => {
  if (pathId !== bodyId) throw new AppError('VALIDATION', { details: { path: 'projectId' } });
};

export const taskRoutes: FastifyPluginAsync = async (app) => {
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects/:projectId/tasks',
      access: 'session',
      params: projectParams,
      query: tasksQuery.omit({ projectId: true }),
      action: ({ params }) => ({ action: 'task.manage', projectId: params.projectId }),
      response: tasksResponse,
    },
    async ({ params, query, session }) =>
      listTasks(session, { ...query, projectId: params.projectId }),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/projects/:projectId/tasks',
      access: 'session',
      params: projectParams,
      body: createTaskRequest,
      action: ({ params }) => ({ action: 'task.manage', projectId: params.projectId }),
      response: task,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      sameProject(params.projectId, body.projectId);
      return createTask(session, params.projectId, body);
    },
  );

  defineRoute(
    app,
    {
      method: 'PATCH',
      url: '/projects/:projectId/tasks/:id',
      access: 'session',
      params: taskParams,
      body: updateTaskRequest,
      action: ({ params }) => ({ action: 'task.manage', projectId: params.projectId }),
      response: task,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      sameProject(params.projectId, body.projectId);
      return updateTask(session, params.projectId, params.id, body);
    },
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/projects/:projectId/tasks/:id/done',
      access: 'session',
      params: taskParams,
      body: completeTaskRequest,
      action: ({ params }) => ({ action: 'task.manage', projectId: params.projectId }),
      response: task,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      sameProject(params.projectId, body.projectId);
      return completeTask(session, params.projectId, params.id);
    },
  );
};
