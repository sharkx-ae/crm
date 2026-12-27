import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { csvImportResponse, csvStageResponse, csvStartRequest } from '../../contracts/csv.ts';
import { AppError } from '../../lib/errors/index.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { enqueue as defaultEnqueue } from '../../lib/queue/index.ts';
import { hit, rateKey, rules } from '../../lib/rate-limit/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { beginCsv, readCsv, stageCsv } from '../integrations/csv/index.ts';

// M18 S3: the phone twins of the web's CSV import routes (F8). The same services, actions, schemas, audit rows and limits:
// 5 MB a file, 20 uploads an hour per person (one bucket with the web). The upload takes the file as raw bytes in a scope
// of its own, as the web's does, so every other phone route keeps its 256 KiB JSON limit. No business logic here.
const MAX_CSV = 5 * 1024 * 1024;
const projectParams = z.object({ projectId: z.uuid() });
const uploadParams = z.object({ projectId: z.uuid(), uploadId: z.uuid() });
const manage = (projectId: string) => ({ action: 'integration.manage' as const, projectId });

export const mobileCsvImportRoutes: FastifyPluginAsync<{
  enqueue?: typeof defaultEnqueue;
}> = async (app, opts) => {
  const send = opts.enqueue ?? defaultEnqueue;

  await app.register(async (scope) => {
    // Any lead file as raw bytes (CSV or Excel): the service tells them apart from the bytes.
    scope.addContentTypeParser(
      'application/octet-stream',
      { parseAs: 'buffer', bodyLimit: MAX_CSV },
      (_req, body, done) => done(null, body),
    );
    defineRoute(
      scope,
      {
        method: 'POST',
        url: '/m/v1/projects/:projectId/csv-imports',
        channel: 'mobile',
        access: 'session',
        params: projectParams,
        body: z.union([z.string().max(MAX_CSV), z.instanceof(Buffer)]), // the web's own schema
        bodyLimit: MAX_CSV,
        action: ({ params }) => manage(params.projectId),
        response: csvStageResponse,
        audit: 'one',
      },
      async ({ params, body, session }) => {
        const limit = await withSystem(null, (tx) =>
          hit(tx, rateKey('csv_import', session.userId), rules.csvImport),
        );
        if (!limit.allowed) {
          throw new AppError('RATE_LIMITED', { retryAfterSec: limit.retryAfterSec });
        }
        return stageCsv(session, params.projectId, body);
      },
    );
  });

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/projects/:projectId/csv-imports/:uploadId/start',
      channel: 'mobile',
      access: 'session',
      params: uploadParams,
      body: csvStartRequest,
      action: ({ params }) => manage(params.projectId),
      response: csvImportResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      if (body.projectId !== params.projectId) {
        throw new AppError('VALIDATION', { details: { path: 'projectId' } });
      }
      return beginCsv(session, params.projectId, params.uploadId, body.mapping, send);
    },
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/csv-imports/:uploadId',
      channel: 'mobile',
      access: 'session',
      params: uploadParams,
      action: ({ params }) => manage(params.projectId),
      response: csvImportResponse,
    },
    async ({ params, session }) => readCsv(session, params.projectId, params.uploadId),
  );
};
