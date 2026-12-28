import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  conversionEventsPage,
  conversionEventsQuery,
  conversionMappingParams,
  conversionMappingRow,
  conversionMappingsResponse,
  saveConversionMappingRequest,
} from '../../contracts/conversion.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { listConversionEvents, listMappings, saveMapping } from '../conversion/index.ts';

// M17 S3: conversion feedback. The phone twins of the web routes: the same services, actions, schemas and audit
// declarations. The Meta dataset route has no screen on the web, so it has no twin.
const params = z.object({ projectId: z.uuid() });

export const mobileConversionRoutes: FastifyPluginAsync = async (app) => {
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/conversion-events',
      channel: 'mobile',
      access: 'session',
      params,
      query: conversionEventsQuery,
      action: ({ params: p }) => ({ action: 'conversion.manage', projectId: p.projectId }),
      response: conversionEventsPage,
    },
    async ({ params: p, query, session }) => listConversionEvents(session, p.projectId, query),
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/conversion/mappings',
      channel: 'mobile',
      access: 'session',
      params,
      action: ({ params: p }) => ({ action: 'conversion.manage', projectId: p.projectId }),
      response: conversionMappingsResponse,
    },
    async ({ params: p, session }) => listMappings(session, p.projectId),
  );

  defineRoute(
    app,
    {
      method: 'PUT',
      url: '/m/v1/projects/:projectId/conversion/mappings/:status',
      channel: 'mobile',
      access: 'session',
      params: conversionMappingParams,
      body: saveConversionMappingRequest,
      action: ({ params: p }) => ({ action: 'conversion.manage', projectId: p.projectId }),
      response: conversionMappingRow,
      audit: 'one',
    },
    async ({ params: p, body, session }) => saveMapping(session, p.projectId, p.status, body),
  );
};
