import type { HealthState } from '../../contracts/common.ts';
import type { InboxNumber } from '../../contracts/inbox.ts';

// WhatsApp numbers in the Inbox (M10 S2). Pure helpers, so the words and rules are tested without a screen.
type NumberLike = Pick<InboxNumber, 'id' | 'label' | 'phoneE164'>;

/** The name of a number: its label, or its phone number when it has none. */
export const numberName = (n: NumberLike): string => n.label?.trim() || n.phoneE164;

/** The phone number is shown under the name only when the name is not already the phone number. */
export const showsPhoneUnderName = (n: NumberLike): boolean => numberName(n) !== n.phoneE164;

/**
 * Which colour role a state's dot uses (the words carry the meaning, never the dot alone):
 * connected blue, needs attention rose, broken danger, not connected faint ink.
 */
export type DotTone = 'blue' | 'rose' | 'danger' | 'faint';
export const dotTone = (h: HealthState): DotTone =>
  h === 'connected'
    ? 'blue'
    : h === 'needs_attention'
      ? 'rose'
      : h === 'broken'
        ? 'danger'
        : 'faint';

/** The number to filter by, or undefined when the choice is "all", or the chosen number no longer exists. */
export function activeNumberId(
  chosen: string | null,
  numbers: readonly NumberLike[],
): string | undefined {
  return chosen && numbers.some((n) => n.id === chosen) ? chosen : undefined;
}

/** True when the chosen number was deleted (the button then reads "Choose a number"). */
export const chosenIsGone = (chosen: string | null, numbers: readonly NumberLike[]): boolean =>
  chosen !== null && !numbers.some((n) => n.id === chosen);

/** Each chat row names its number only while "All numbers" is chosen and there is more than one number. */
export const rowsNameTheirNumber = (
  chosen: string | null,
  numbers: readonly NumberLike[],
): boolean => chosen === null && numbers.length > 1;
