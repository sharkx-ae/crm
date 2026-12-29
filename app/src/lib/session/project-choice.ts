import type { ProjectOption } from '../../contracts/projects.ts';

// Which client project the tabs show, from the options the api sent and what the person chose (M10 S8). Pure, so the
// rules can be tested without a screen.

/** The chosen project when it is still an option, else the first one (a removed project falls back to it). */
export const resolveProject = (
  options: readonly ProjectOption[],
  chosen: string | null,
): ProjectOption | null => options.find((o) => o.id === chosen) ?? options[0] ?? null;

/** Only the number of options decides, not the role: a client user in two client projects switches like staff do. */
export const canChoose = (options: readonly ProjectOption[]): boolean => options.length > 1;

/** Also the names and the time zones: the read a save asked for can come after this one, and is then dropped. */
export const sameOptions = (a: readonly ProjectOption[], b: readonly ProjectOption[]): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Makes sure a client project can be the chosen one before anything opens for it (M23-17). A project that is in the list
 * is chosen at once. One that is not (made after sign-in) makes the list load again first; when it is there then, it is
 * chosen, and when it is not (or the list cannot be loaded) nothing opens. `options` is the new list when one was loaded.
 * `isCurrent` says whether the answer is still wanted: false when the session changed, or the tap is no longer the
 * latest, or the person left the screen. It is asked before anything is chosen and again after the list came, and a late
 * answer is then dropped whole: no list is taken and nothing is chosen.
 */
export async function openProject(
  known: readonly ProjectOption[] | null,
  id: string,
  fetchOptions: () => Promise<ProjectOption[]>,
  isCurrent: () => boolean = () => true,
): Promise<{ ok: boolean; options: ProjectOption[] | null }> {
  if (!isCurrent()) return { ok: false, options: null };
  if (known?.some((o) => o.id === id)) return { ok: true, options: null };
  try {
    const options = await fetchOptions();
    if (!isCurrent()) return { ok: false, options: null };
    return { ok: options.some((o) => o.id === id), options };
  } catch {
    return { ok: false, options: null };
  }
}

/**
 * The client project something on screen belongs to: a form, the Leads filters. Asking for the options again (a new time
 * zone or website) passes through `loading`, and may fail: neither is a change of project, so the last known one stays.
 * Another id, no project at all and a sign-out are changes.
 */
export const settledProject = (
  last: string | null,
  now: {
    signedIn: boolean;
    status: 'loading' | 'error' | 'ready';
    projectId: string | null;
  },
): string | null => {
  if (!now.signedIn) return null;
  return now.status === 'ready' ? now.projectId : last;
};
