import type { PhoneCases } from './phone-cases.ts';

// M17 S3: conversion feedback: what mobile.test.ts must know about these routes.
export const conversionCases: PhoneCases = {
  routes: [
    'GET /m/v1/projects/:projectId/conversion-events',
    'GET /m/v1/projects/:projectId/conversion/mappings',
    'PUT /m/v1/projects/:projectId/conversion/mappings/:status',
  ],
  foreign: (other) => [
    ['GET', `/m/v1/projects/${other}/conversion-events`],
    ['GET', `/m/v1/projects/${other}/conversion/mappings`],
    [
      'PUT',
      `/m/v1/projects/${other}/conversion/mappings/mql`,
      { metaEvent: 'Lead', googleEvent: null, enabled: true },
    ],
  ],
  noProject: [],
  narrowerResponse: [],
};
