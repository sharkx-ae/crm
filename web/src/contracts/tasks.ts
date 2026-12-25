// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import { iso } from './common.ts';

// F8b, R16. Staff and the client's own users work on the same tasks (`task.manage`); one shape for both.
// `due` is a wall-clock time in the CLIENT's time zone ("2026-12-01T09:30"); the api turns it into the UTC instant.
export const taskTitle = z.string().trim().min(1).max(200);
export const localDue = z.string().regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/);

export const task = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  leadId: z.uuid().nullable(),
  leadName: z.string().nullable(),
  title: taskTitle,
  dueAt: iso.nullable(),
  /** The due time as wall-clock in the client's zone (prefills the edit form). */
  due: localDue.nullable(),
  doneAt: iso.nullable(),
  /** Null when nobody is assigned or the assignee no longer has access (disabled). */
  assigneeId: z.uuid().nullable(),
  assigneeName: z.string().nullable(),
  overdue: z.boolean(),
  createdAt: iso,
});
export const assigneeChoice = z.object({ id: z.uuid(), name: z.string() });

export const tasksQuery = z.object({
  projectId: z.uuid(),
  status: z.enum(['open', 'done', 'all']).default('open'),
  leadId: z.uuid().optional(),
});
export const tasksResponse = z.object({
  tasks: z.array(task).max(500),
  assignees: z.array(assigneeChoice),
  timezone: z.string(),
});

export const createTaskRequest = z.object({
  projectId: z.uuid(),
  leadId: z.uuid().optional(),
  title: taskTitle,
  /** Absent: the client's only active user, or nobody when it has several (R16). null: nobody. */
  assigneeId: z.uuid().nullable().optional(),
  due: localDue,
});
export const updateTaskRequest = z
  .object({
    projectId: z.uuid(),
    title: taskTitle.optional(),
    /** null unassigns. */
    assigneeId: z.uuid().nullable().optional(),
    due: localDue.optional(),
  })
  .refine((v) => v.title !== undefined || v.assigneeId !== undefined || v.due !== undefined);
export const completeTaskRequest = z.object({ projectId: z.uuid() });

export type Task = z.infer<typeof task>;
export type AssigneeChoice = z.infer<typeof assigneeChoice>;
export type TasksQuery = z.infer<typeof tasksQuery>;
export type TasksResponse = z.infer<typeof tasksResponse>;
export type CreateTaskRequest = z.infer<typeof createTaskRequest>;
export type UpdateTaskRequest = z.infer<typeof updateTaskRequest>;
