import type { LeadStatus } from '../../contracts/common.ts';
import {
  type ConversionMappingRow,
  googleConversionActionId,
  metaEventName,
  type SaveConversionMappingRequest,
} from '../../contracts/conversion.ts';
import { isStale } from '../api/error.ts';

// What "What is sent" decides (M17 S3), as on the web: what was typed per status, what is wrong with it, which statuses
// changed, and how they are saved.

export type Draft = { metaEvent: string; googleEvent: string; enabled: boolean };
/** What was typed over the saved values, per status. A status with no entry shows what is saved. */
export type Edits = Partial<Record<LeadStatus, Draft>>;
export type Problems = Partial<Record<LeadStatus, { meta?: true; google?: true }>>;

export const draftOf = (r: ConversionMappingRow): Draft => ({
  metaEvent: r.metaEvent ?? '',
  googleEvent: r.googleEvent ?? '',
  enabled: r.enabled,
});

export const shownDraft = (row: ConversionMappingRow, edits: Edits): Draft =>
  edits[row.status] ?? draftOf(row);

const same = (a: Draft, b: Draft) =>
  a.metaEvent === b.metaEvent && a.googleEvent === b.googleEvent && a.enabled === b.enabled;

export const changedStatuses = (saved: ConversionMappingRow[], edits: Edits): LeadStatus[] =>
  saved.filter((r) => !same(shownDraft(r, edits), draftOf(r))).map((r) => r.status);

/** The contracts' own rules, asked before the api is. An empty field is allowed: it sends nothing to that platform. */
export function problemsOf(saved: ConversionMappingRow[], edits: Edits): Problems {
  const out: Problems = {};
  for (const row of saved) {
    const d = shownDraft(row, edits);
    const meta = d.metaEvent.trim();
    const google = d.googleEvent.trim();
    const badMeta = meta !== '' && !metaEventName.safeParse(meta).success;
    const badGoogle = google !== '' && !googleConversionActionId.safeParse(google).success;
    if (badMeta || badGoogle) {
      out[row.status] = {
        ...(badMeta ? { meta: true as const } : {}),
        ...(badGoogle ? { google: true as const } : {}),
      };
    }
  }
  return out;
}

export const requestOf = (d: Draft): SaveConversionMappingRequest => ({
  metaEvent: d.metaEvent.trim() || null,
  googleEvent: d.googleEvent.trim() || null,
  enabled: d.enabled,
});

export type SaveOutcome =
  | { kind: 'saved' }
  /** `before` = how many were saved in this run before the one that failed. */
  | { kind: 'failed'; status: LeadStatus; before: number; error: unknown }
  /** The session changed or the screen was closed: nothing more is sent. */
  | { kind: 'stopped' };

/** One status after the other; the first failure ends the run, so what is left stays unsaved and on screen. */
export async function saveStatuses(o: {
  statuses: LeadStatus[];
  send: (status: LeadStatus) => Promise<ConversionMappingRow>;
  onSaved: (row: ConversionMappingRow) => void;
  stillOpen: () => boolean;
}): Promise<SaveOutcome> {
  for (const [before, status] of o.statuses.entries()) {
    // A person who left chose not to keep their changes, and a project or session change ends the run too.
    if (before > 0 && !o.stillOpen()) return { kind: 'stopped' };
    try {
      o.onSaved(await o.send(status));
    } catch (error) {
      return isStale(error) ? { kind: 'stopped' } : { kind: 'failed', status, before, error };
    }
  }
  return { kind: 'saved' };
}
