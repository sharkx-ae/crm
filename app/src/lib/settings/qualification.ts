import {
  QUALIFICATION_REASON_MAX_LENGTH,
  QUALIFICATION_REASONS_MAX,
  type QualificationSettings,
  saveQualificationRequest,
} from '../../contracts/qualification.ts';

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Adds the typed reason, or says why not: it is there already, or the list is full. */
export function addReason(
  reasons: string[],
  draft: string,
): { reasons: string[] } | { refused: 'empty' | 'taken' | 'cap' | 'long' } {
  const next = draft.trim();
  if (!next) return { refused: 'empty' };
  if (next.length > QUALIFICATION_REASON_MAX_LENGTH) return { refused: 'long' };
  if (reasons.some((r) => same(r, next))) return { refused: 'taken' };
  if (reasons.length >= QUALIFICATION_REASONS_MAX) return { refused: 'cap' };
  return { reasons: [...reasons, next] };
}

/** Null for the last reason: it stays. */
export const removeReason = (reasons: string[], name: string): string[] | null =>
  reasons.length <= 1 ? null : reasons.filter((r) => r !== name);

export const qualificationChanged = (a: QualificationSettings, b: QualificationSettings): boolean =>
  a.mqlDefinition !== b.mqlDefinition ||
  a.sqlDefinition !== b.sqlDefinition ||
  a.reasons.length !== b.reasons.length ||
  a.reasons.some((r, i) => r !== b.reasons[i]);

/** What the api is sent, or null when it would refuse it. */
export function qualificationRequest(projectId: string, form: QualificationSettings) {
  const body = { projectId, ...form };
  return saveQualificationRequest.safeParse(body).success ? body : null;
}

/** The counter shows from nine tenths of the limit on. */
export const nearLimit = (value: string, max: number): boolean => value.length >= max * 0.9;
