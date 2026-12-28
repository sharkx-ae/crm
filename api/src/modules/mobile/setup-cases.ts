import type { PhoneCases } from './phone-cases.ts';

// M16 S3: the account, the forms, the fields and the Google link and key: what mobile.test.ts must know about these routes.
export const setupCases: PhoneCases = {
  routes: [
    'GET /m/v1/projects/:projectId/integrations/:platform/choices',
    'PUT /m/v1/projects/:projectId/integrations/:platform/choices',
    'GET /m/v1/projects/:projectId/integrations/:platform/forms',
    'GET /m/v1/projects/:projectId/integrations/google/webhook',
    'PUT /m/v1/lead-forms/:id/mapping',
    'POST /m/v1/oauth/:platform/complete',
  ],
  foreign: (other) => [
    ['GET', `/m/v1/projects/${other}/integrations/meta/choices`],
    ['PUT', `/m/v1/projects/${other}/integrations/meta/choices`, { projectId: other, ids: ['1'] }],
    ['GET', `/m/v1/projects/${other}/integrations/meta/forms`],
    ['GET', `/m/v1/projects/${other}/integrations/google/webhook`],
    [
      'PUT',
      '/m/v1/lead-forms/00000000-0000-4000-8000-000000000000/mapping',
      { projectId: other, mapping: {} },
    ],
  ],
  // M16 S2: names no client project (the signed state does); who may finish a sign-in is in integrations-routes.test.ts.
  noProject: ['POST /m/v1/oauth/:platform/complete'],
  narrowerResponse: [],
};
