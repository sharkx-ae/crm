import { cookies, headers } from 'next/headers';
import { type NextRequest, NextResponse } from 'next/server';
import errors from '../../../../../messages/en/errors.json';
import leads from '../../../../../messages/en/leads.json';
import { leadExportRequest, leadExportRows } from '../../../../contracts/leads.ts';
import { type ApiDeps, callApi } from '../../../../lib/api/client.ts';
import { ApiError } from '../../../../lib/api/error.ts';
import {
  clientSlug,
  exportFailureMessage,
  leadsCsvChunk,
  leadsCsvHeader,
} from '../../../../lib/csv.ts';
import { getProject } from '../../../../lib/data/projects.ts';
import { getWebEnv } from '../../../../lib/env.ts';
import { assertSameOrigin, clientIp, sessionCookieName } from '../../../../lib/security.ts';
import { getSession } from '../../../../lib/session.ts';

// CSV download (F4b S4, D1). The only kind today is `leads`; the browser never calls the api itself.
// Tell Alex: the spec named him for this shell. English catalogs until the D18 locale batch.
export const dynamic = 'force-dynamic';

const copy = {
  tooLarge: leads.export.tooLarge,
  failed: leads.export.failed,
  byCode: errors,
};

function text(status: number, message: string): NextResponse {
  return new NextResponse(message, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function failure(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return text(err.status, exportFailureMessage(err.code, err.details, copy));
  }
  return text(500, errors.INTERNAL);
}

const EXPORT_CHUNK_SIZE = 1_000;
const EXPORT_MAX_ROWS = 10_000;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ kind: string }> },
): Promise<NextResponse> {
  const { kind } = await context.params;
  if (kind !== 'leads') return text(404, errors.NOT_FOUND);

  try {
    assertSameOrigin(request);
    const me = await getSession();
    if (me?.stage !== 'active') return text(401, errors.UNAUTHENTICATED);

    const parsed = leadExportRequest.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!parsed.success) return text(422, errors.VALIDATION);

    // Capture request-scoped deps before returning the stream so later chunks never call headers()/cookies().
    const env = getWebEnv();
    const h = await headers();
    const deps: ApiDeps = {
      apiUrl: env.API_URL,
      internalToken: env.INTERNAL_API_TOKEN,
      fetch,
      requestId: h.get('x-request-id') ?? crypto.randomUUID(),
      sessionToken: (await cookies()).get(sessionCookieName(env.APP_ENV))?.value,
      ip: clientIp(h),
    };

    // Fetch the first keyset chunk before streaming so auth, validation, and too_many errors return proper HTTP codes.
    const first = await callApi(deps, leadExportRows, '/leads/export', {
      method: 'POST',
      body: { ...parsed.data, limit: EXPORT_CHUNK_SIZE },
      timeoutMs: 28_000,
    });
    let name = 'client';
    try {
      name = (await getProject(parsed.data.projectId))?.name ?? name;
    } catch {
      // The rows are already audited. A missing name must not turn a good export into an error.
    }
    const day = new Date().toISOString().slice(0, 10);
    const filename = `YAN-CRM-Leads-${clientSlug(name)}-${day}.csv`;
    const staff = first.view === 'staff';
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          controller.enqueue(encoder.encode(leadsCsvHeader(leads.export.columns, staff)));
          if (first.rows.length > 0) {
            controller.enqueue(encoder.encode(leadsCsvChunk(first.rows, staff)));
          }
          let cursor = first.nextCursor ?? null;
          let emitted = first.rows.length;
          while (cursor && emitted < EXPORT_MAX_ROWS) {
            const remaining = EXPORT_MAX_ROWS - emitted;
            const next = await callApi(deps, leadExportRows, '/leads/export', {
              method: 'POST',
              body: {
                ...parsed.data,
                cursor,
                limit: Math.min(EXPORT_CHUNK_SIZE, remaining),
              },
              timeoutMs: 28_000,
            });
            if (next.rows.length > 0) {
              controller.enqueue(encoder.encode(leadsCsvChunk(next.rows, staff)));
              emitted += next.rows.length;
            }
            cursor = next.nextCursor ?? null;
            if (next.rows.length === 0) break;
          }
          controller.close();
        } catch (err) {
          controller.error(err);
        }
      },
    });

    return new NextResponse(stream, {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="${filename}"`,
        'cache-control': 'no-store',
      },
    });
  } catch (err) {
    return failure(err);
  }
}
