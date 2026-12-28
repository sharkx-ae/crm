import type { MappingTarget } from '../../contracts/leads.ts';

type Mapping = Record<string, MappingTarget>;

export type SaveMappingsResult =
  | { ok: true; saved: number }
  | { ok: false; form: { id: string; name: string }; error: unknown };

/**
 * Saves the field mapping of every connected form, one at a time, in order (M16 S3). The drafts are COPIED first (M23-19):
 * going back while it saves closes the screen and empties the drafts, and a save that read them afterwards would send an
 * empty mapping for every form not saved yet, so new leads would arrive without name, phone and email as such. A form that
 * has no draft is never sent at all. The first failure stops here and names the form.
 */
export async function saveMappings(o: {
  forms: readonly { id: string; name: string }[];
  /** The drafts as they are now; copied before the first save. */
  drafts: Readonly<Record<string, Mapping>>;
  save: (formId: string, mapping: Mapping) => Promise<unknown>;
}): Promise<SaveMappingsResult> {
  const copy: Record<string, Mapping> = {};
  for (const [id, mapping] of Object.entries(o.drafts)) copy[id] = { ...mapping };
  let saved = 0;
  for (const form of o.forms) {
    const mapping = copy[form.id];
    if (!mapping) continue; // no draft for this form: nothing is sent, so nothing is emptied
    try {
      await o.save(form.id, mapping);
      saved += 1;
    } catch (error) {
      return { ok: false, form, error };
    }
  }
  return { ok: true, saved };
}
