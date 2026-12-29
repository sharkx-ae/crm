import { type AuditQuery, phoneAuditPage } from '../../contracts/audit.ts';
import { type ListUsersQuery, listUsersResponse } from '../../contracts/auth.ts';
import { stage, stagesResponse } from '../../contracts/pipeline.ts';
import type { ApiClient } from './client.ts';
import { queryString } from './query-string.ts';

/** M17 S5, M19 S3. Spread into `createEndpoints`. */
export const stagesAuditEndpoints = (client: ApiClient) => {
  const base = (projectId: string) => `/projects/${projectId}/stages`;
  return {
    stages: (projectId: string) => client.request(stagesResponse, base(projectId)),
    addStage: (projectId: string, name: string) =>
      client.request(stage, base(projectId), { body: { projectId, name } }),
    renameStage: (projectId: string, id: string, name: string) =>
      client.request(stage, `${base(projectId)}/${id}`, {
        method: 'PATCH',
        body: { projectId, name },
      }),
    reorderStages: (projectId: string, ids: string[]) =>
      client.request(stagesResponse, `${base(projectId)}/order`, {
        method: 'PUT',
        body: { projectId, ids },
      }),
    deleteStage: (projectId: string, id: string, moveTo?: string) =>
      client.request(stagesResponse, `${base(projectId)}/${id}`, {
        method: 'DELETE',
        body: { projectId, moveTo },
      }),
    audit: (query: Partial<AuditQuery>) =>
      client.request(phoneAuditPage, `/audit${queryString(query)}`),
    /** The names behind the audit log's User filter. */
    auditPeople: (query: ListUsersQuery) =>
      client.request(listUsersResponse, `/users${queryString(query)}`),
  };
};
