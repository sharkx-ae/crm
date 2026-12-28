import type { MappingTarget } from '../../contracts/leads.ts';
import { isSessionOver } from '../api/error.ts';
import { isGone } from './setup.ts';

type Mapping = Record<string, MappingTarget>;

type Failure = { form: { id: string; name: string }; error: unknown };

/** `failed` holds every form that was not saved for a reason of its own, in order. */
export type SaveMappingsResult = { ok: true; saved: number } | { ok: false; failed: Failure[] };

/**
 * Saves the field mapping of every connected form, one at a time, in order (M16 S3). The drafts are COPIED first (M23-19):
 * going back while it saves closes the screen and empties the drafts, and a save that read them afterwards would send an
 * empty mapping for every form not saved yet, so new leads would arrive without name, phone and email as such. A form that
 * has no draft, or no questions yet, is never sent at all. The first failure stops here, unless nothing would be left to
 * retry it with: `keepGoing` says the screen was left, and a form that is gone cannot be saved again and must not take the
 * other forms' changes with it. A stale answer (the session changed) always stops.
 */
export async function saveMappings(o: {
  forms: readonly { id: string; name: string }[];
  /** The drafts as they are now; copied before the first save. */
  drafts: Readonly<Record<string, Mapping>>;
  save: (formId: string, mapping: Mapping) => Promise<unknown>;
  /** This form is saved, also when a later one fails. */
  onSaved?: (formId: string, mapping: Mapping) => void;
  keepGoing?: () => boolean;
}): Promise<SaveMappingsResult> {
  const copy: Record<string, Mapping> = {};
  for (const [id, mapping] of Object.entries(o.drafts)) copy[id] = { ...mapping };
  let saved = 0;
  const failed: Failure[] = [];
  for (const form of o.forms) {
    const mapping = copy[form.id];
    // Nothing is sent, so nothing is emptied: a first lead may have added its questions since the screen opened.
    if (!mapping || Object.keys(mapping).length === 0) continue;
    try {
      await o.save(form.id, mapping);
      saved += 1;
      o.onSaved?.(form.id, mapping);
    } catch (error) {
      if (isSessionOver(error)) return { ok: false, failed: [{ form, error }] };
      failed.push({ form, error });
      if (!isGone(error) && !o.keepGoing?.()) break;
    }
  }
  return failed.length > 0 ? { ok: false, failed } : { ok: true, saved };
}

/** What the message says: every form that was not saved, by name, and the error that a retry could still solve. */
export function saveFailure(failed: readonly Failure[]): { names: string; error: unknown } {
  return {
    names: failed.map((f) => f.form.name).join(', '),
    error: (failed.find((f) => !isGone(f.error)) ?? failed[0])?.error,
  };
}

/**
 * What the fields screen does with the result: nothing for a session that is gone, leave with a message when the only
 * forms not saved are not there any more, and a message of its own when the screen was left before the answer came.
 */
export function saveOutcome(
  res: SaveMappingsResult,
  stillOpen: boolean,
): 'saved' | 'silent' | 'gone' | 'toast' | 'inline' {
  if (res.ok) return 'saved';
  if (res.failed.some((f) => isSessionOver(f.error))) return 'silent';
  if (!stillOpen) return 'toast';
  return res.failed.every((f) => isGone(f.error)) ? 'gone' : 'inline';
}
