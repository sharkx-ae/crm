// A campaign is shown by its name, never by its id (R14). Meta and TikTok send a name; Google sends only an id, which is
// a long number. A value that is only digits is an id: it is shown as "Campaign ending in 4821". Ported from
// web/src/lib/reports/campaign.ts so both say the same thing.

const ID_TAIL = 4;

/** True for a stored campaign value that is only digits (an id, not a name). */
export const isCampaignId = (value: string): boolean => /^\d+$/.test(value.trim());

/** The last four characters of an id, for the readable fallback. */
export const campaignTail = (id: string): string => id.trim().slice(-ID_TAIL);

/**
 * The label of one campaign. `none` is the "(no campaign)" text for a lead without one; `unnamed` is "Campaign ending
 * in {tail}". The full id is never printed (there is no hover on a phone).
 */
export function campaignLabel(
  value: string | null | undefined,
  text: { none: string; unnamed: (tail: string) => string },
): string {
  const v = value?.trim();
  if (!v) return text.none;
  return isCampaignId(v) ? text.unnamed(campaignTail(v)) : v;
}
