import type { PhoneCases } from './phone-cases.ts';

// M17 S5 and M19 S3: pipeline stages and the audit log: what mobile.test.ts must know about these routes.
const ID = '00000000-0000-4000-8000-000000000001';

export const stagesAuditCases: PhoneCases = {
  routes: [
    'GET /m/v1/projects/:projectId/stages',
    'POST /m/v1/projects/:projectId/stages',
    'PUT /m/v1/projects/:projectId/stages/order',
    'PATCH /m/v1/projects/:projectId/stages/:id',
    'DELETE /m/v1/projects/:projectId/stages/:id',
    'GET /m/v1/audit',
  ],
  foreign: (other) => {
    const base = `/m/v1/projects/${other}/stages`;
    return [
      ['GET', base],
      ['POST', base, { projectId: other, name: 'Sent' }],
      ['PUT', `${base}/order`, { projectId: other, ids: [ID] }],
      ['PATCH', `${base}/${ID}`, { projectId: other, name: 'Sent' }],
      ['DELETE', `${base}/${ID}`, { projectId: other }],
    ];
  },
  noProject: ['GET /m/v1/audit'],
  narrowerResponse: ['GET /m/v1/audit'],
};
