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

export const sameOptionIds = (a: readonly ProjectOption[], b: readonly ProjectOption[]): boolean =>
  a.length === b.length && a.every((o, i) => o.id === b[i]?.id);
