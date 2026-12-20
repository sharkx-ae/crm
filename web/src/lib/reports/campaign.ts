// A campaign is shown by its name, never by its id (R14). Meta and TikTok send a name; Google sends only an id, which is
// a long number. A value that is only digits is an id: it is shown as "Campaign ending in 4821", with the id in a tooltip.

const ID_TAIL = 4;

/** True for a stored campaign value that is only digits (an id, not a name). */
export const isCampaignId = (value: string): boolean => /^\d+$/.test(value.trim());

/** The last four characters of an id, for the readable fallback. */
export const campaignTail = (id: string): string => id.trim().slice(-ID_TAIL);

export type CampaignText = {
  /** What to print as the label. */
  label: string;
  /** The tooltip: the full id, only for an id. */
  title?: string;
};

/**
 * The label of one campaign. `none` is the "(no campaign)" text for a lead without one. `unnamed` and `idTitle` come
 * from the string catalog (`reports.breakdown.campaign.*`).
 */
export function campaignText(
  value: string | null | undefined,
  text: {
    none: string;
    unnamed: (tail: string) => string;
    idTitle: (id: string) => string;
  },
): CampaignText {
  const v = value?.trim();
  if (!v) return { label: text.none };
  if (!isCampaignId(v)) return { label: v };
  return { label: text.unnamed(campaignTail(v)), title: text.idTitle(v) };
}
