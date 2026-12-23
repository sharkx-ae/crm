import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { csvImportResponse, csvStageResponse, csvStartRequest } from '../../../contracts/csv.ts';
import { AppError } from '../../../lib/errors/index.ts';
import { defineRoute } from '../../../lib/http/route.ts';
import { enqueue as defaultEnqueue } from '../../../lib/queue/index.ts';
import { hit, rateKey, rules } from '../../../lib/rate-limit/index.ts';
import { withSystem } from '../../../lib/tenant/index.ts';
import { beginCsv, readCsv, stageCsv } from './service.ts';

const MAX_CSV = 5 * 1024 * 1024;
const projectParams = z.object({ projectId: z.uuid() });
const uploadParams = z.object({ projectId: z.uuid(), uploadId: z.uuid() });

// Upload is its own scope so the text parser does not replace JSON for start/read.
export const csvRoutes: FastifyPluginAsync<{ enqueue?: typeof defaultEnqueue }> = async (
  app,
  opts,
) => {
  const send = opts.enqueue ?? defaultEnqueue;

  await app.register(async (scope) => {
    // Leave the JSON parser in place. A JSON body is rejected as a CSV only after the
    // session check; removing it turned that request into a 422 before authentication.
    scope.addContentTypeParser(
      ['text/plain', 'text/csv'],
      { parseAs: 'string', bodyLimit: MAX_CSV },
      (_req, body, done) => done(null, body),
    );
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
        url: '/projects/:projectId/csv-imports',
        access: 'session',
        params: projectParams,
        body: z.union([z.string().max(MAX_CSV), z.instanceof(Buffer)]),
        bodyLimit: MAX_CSV,
        action: ({ params }) => ({ action: 'integration.manage', projectId: params.projectId }),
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
      url: '/projects/:projectId/csv-imports/:uploadId/start',
      access: 'session',
      params: uploadParams,
      body: csvStartRequest,
      action: ({ params }) => ({ action: 'integration.manage', projectId: params.projectId }),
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
      url: '/projects/:projectId/csv-imports/:uploadId',
      access: 'session',
      params: uploadParams,
      action: ({ params }) => ({ action: 'integration.manage', projectId: params.projectId }),
      response: csvImportResponse,
    },
    async ({ params, session }) => readCsv(session, params.projectId, params.uploadId),
  );
};
