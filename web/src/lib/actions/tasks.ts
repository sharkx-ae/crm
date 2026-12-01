'use server';

import { z } from 'zod';
import {
  completeTaskRequest,
  createTaskRequest,
  task,
  updateTaskRequest,
} from '../../contracts/tasks.ts';
import { defineAction } from '../action.ts';
import { apiCall } from '../api/client.ts';

export const createTask = defineAction(
  {
    input: createTaskRequest,
    action: (i) => ({ action: 'task.manage', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(task, `/projects/${input.projectId}/tasks`, { method: 'POST', body: input }),
);

export const updateTask = defineAction(
  {
    input: z.intersection(updateTaskRequest, z.object({ id: z.uuid() })),
    action: (i) => ({ action: 'task.manage', projectId: i.projectId }),
  },
  async ({ input }) => {
    const { id, ...body } = input;
    return apiCall(task, `/projects/${input.projectId}/tasks/${id}`, { method: 'PATCH', body });
  },
);

export const completeTask = defineAction(
  {
    input: completeTaskRequest.extend({ id: z.uuid() }),
    action: (i) => ({ action: 'task.manage', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(task, `/projects/${input.projectId}/tasks/${input.id}/done`, {
      method: 'POST',
      body: { projectId: input.projectId },
    }),
);
