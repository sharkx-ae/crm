import { AppError } from '../../../lib/errors/index.ts';

// `t` is the database's microsecond text. A JS Date would truncate to milliseconds and skip or repeat rows.
const T = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type InboxCursor = { t: string; id: string };

export function encodeCursor(cursor: InboxCursor): string {
  return Buffer.from(JSON.stringify({ t: cursor.t, id: cursor.id })).toString('base64url');
}

export function decodeCursor(raw: string): InboxCursor {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const row = parsed as { t?: unknown; id?: unknown };
      if (
        typeof row.t === 'string' &&
        T.test(row.t) &&
        typeof row.id === 'string' &&
        UUID.test(row.id)
      ) {
        return { t: row.t, id: row.id };
      }
    }
  } catch {
    // same error as a malformed cursor
  }
  throw new AppError('VALIDATION', { details: { issues: [{ path: 'cursor', code: 'invalid' }] } });
}
