import type { PhoneCases } from './phone-cases.ts';

// M17 S2 and S4: lead qualification, client type, business hours and website: what mobile.test.ts must know about these routes.
const HOURS = [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, open: true, from: '09:00', to: '18:00' }));

export const projectSettingsCases: PhoneCases = {
  routes: [
    'GET /m/v1/projects/:projectId/qualification',
    'PUT /m/v1/projects/:projectId/qualification',
    'PATCH /m/v1/projects/:id/settings',
    'PATCH /m/v1/projects/:id/business-type',
    'PATCH /m/v1/projects/:id/website',
  ],
  foreign: (other) => [
    ['GET', `/m/v1/projects/${other}/qualification`],
    [
      'PUT',
      `/m/v1/projects/${other}/qualification`,
      { projectId: other, mqlDefinition: '', sqlDefinition: '', reasons: ['x'] },
    ],
    [
      'PATCH',
      `/m/v1/projects/${other}/settings`,
      { projectId: other, timezone: 'Asia/Dubai', businessHours: HOURS },
    ],
    ['PATCH', `/m/v1/projects/${other}/business-type`, { projectId: other, businessType: 'b2b' }],
    ['PATCH', `/m/v1/projects/${other}/website`, { projectId: other, website: null }],
  ],
  noProject: [],
  narrowerResponse: [],
};
