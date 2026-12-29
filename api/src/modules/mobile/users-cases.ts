import type { PhoneCases } from './phone-cases.ts';

// M17 S1 and M19 S2: client users and the team: what mobile.test.ts must know about these routes. Staff acting on a
// person by id name no client project, so those have their own test for who may ask (users-routes.test.ts).
const NOBODY = '00000000-0000-4000-8000-000000000001';

export const usersCases: PhoneCases = {
  routes: [
    'GET /m/v1/users',
    'POST /m/v1/users/invite',
    'POST /m/v1/users/:id/status',
    'POST /m/v1/users/:id/invite',
    'DELETE /m/v1/projects/:projectId/client-users/:id',
    'POST /m/v1/users/:userId/tours/:tourId/reset',
  ],
  foreign: (other) => [
    ['GET', `/m/v1/users?kind=client&projectId=${other}`],
    [
      'POST',
      '/m/v1/users/invite',
      { kind: 'client', projectId: other, name: 'Nobody', email: 'nobody@test.local' },
    ],
    ['DELETE', `/m/v1/projects/${other}/client-users/${NOBODY}`],
  ],
  noProject: [
    'POST /m/v1/users/:id/status',
    'POST /m/v1/users/:id/invite',
    'POST /m/v1/users/:userId/tours/:tourId/reset',
  ],
  narrowerResponse: [],
};
