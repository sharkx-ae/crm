import { type TasksResponse, tasksResponse } from '../../contracts/tasks.ts';
import { apiCall } from '../api/client.ts';

export type TaskStatus = 'open' | 'done';

export async function getTasks(projectId: string, status: TaskStatus): Promise<TasksResponse> {
  return apiCall(tasksResponse, `/projects/${projectId}/tasks?status=${status}`);
}
