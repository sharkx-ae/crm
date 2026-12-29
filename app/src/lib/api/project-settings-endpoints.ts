import {
  projectDetail,
  type UpdateProjectBusinessTypeRequest,
  type UpdateProjectSettingsRequest,
  type UpdateProjectWebsiteRequest,
} from '../../contracts/projects.ts';
import {
  qualificationResponse,
  type SaveQualificationRequest,
} from '../../contracts/qualification.ts';
import type { ApiClient } from './client.ts';

/** M17 S2, S4. Spread into `createEndpoints`. */
export const projectSettingsEndpoints = (client: ApiClient) => ({
  qualification: (projectId: string) =>
    client.request(qualificationResponse, `/projects/${projectId}/qualification`),
  saveQualification: (body: SaveQualificationRequest) =>
    client.request(qualificationResponse, `/projects/${body.projectId}/qualification`, {
      method: 'PUT',
      body,
    }),
  updateBusinessType: (body: UpdateProjectBusinessTypeRequest) =>
    client.request(projectDetail, `/projects/${body.projectId}/business-type`, {
      method: 'PATCH',
      body,
    }),
  updateBusinessHours: (body: UpdateProjectSettingsRequest) =>
    client.request(projectDetail, `/projects/${body.projectId}/settings`, {
      method: 'PATCH',
      body,
    }),
  updateWebsite: (body: UpdateProjectWebsiteRequest) =>
    client.request(projectDetail, `/projects/${body.projectId}/website`, {
      method: 'PATCH',
      body,
    }),
});
