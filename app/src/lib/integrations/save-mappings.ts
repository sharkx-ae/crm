import type { MappingTarget } from '../../contracts/leads.ts';
import { isStale } from '../api/error.ts';
import { isGone } from './setup.ts';

type Mapping = Record<string, MappingTarget>;

export type SaveMappingsResult =
  | { ok: true; saved: number }
  | { ok: false; form: { id: string; name: string }; error: unknown };

/**
 * Saves the field mapping of every connected form, one at a time, in order (M16 S3). The drafts are COPIED first (M23-19):
 * going back while it saves closes the screen and empties the drafts, and a save that read them afterwards would send an
 * empty mapping for every form not saved yet, so new leads would arrive without name, phone and email as such. A form that
 * has no draft is never sent at all. The first failure stops here and names the form, unless `keepGoing` says nobody is
 * left to retry: then the other forms are still saved, and the first failure is the one reported. A stale answer (the
 * session changed) always stops.
 */
export async function saveMappings(o: {
  forms: readonly { id: string; name: string }[];
  /** The drafts as they are now; copied before the first save. */
  drafts: Readonly<Record<string, Mapping>>;
  save: (formId: string, mapping: Mapping) => Promise<unknown>;
  keepGoing?: () => boolean;
}): Promise<SaveMappingsResult> {
  const copy: Record<string, Mapping> = {};
  for (const [id, mapping] of Object.entries(o.drafts)) copy[id] = { ...mapping };
  let saved = 0;
  let failed: SaveMappingsResult | null = null;
  for (const form of o.forms) {
    const mapping = copy[form.id];
    if (!mapping) continue; // no draft for this form: nothing is sent, so nothing is emptied
    try {
      await o.save(form.id, mapping);
      saved += 1;
    } catch (error) {
      if (isStale(error)) return { ok: false, form, error };
      failed ??= { ok: false, form, error };
      if (!o.keepGoing?.()) break;
    }
  }
  return failed ?? { ok: true, saved };
}

/**
 * What the fields screen does with the result: nothing for a session that is gone, leave with a message when the form is
 * not there any more, and a message of its own when the screen was left before the answer came.
 */
export function saveOutcome(
  res: SaveMappingsResult,
  stillOpen: boolean,
): 'saved' | 'silent' | 'gone' | 'toast' | 'inline' {
  if (res.ok) return 'saved';
  if (isStale(res.error)) return 'silent';
  if (!stillOpen) return 'toast';
  return isGone(res.error) ? 'gone' : 'inline';
}
