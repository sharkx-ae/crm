import type { WaNumber } from '../../contracts/whatsapp.ts';
import { last4, numberName } from './cards.ts';

// A WhatsApp number's label and digits must not travel as navigation parameters (they would sit in the router's state
// and in a deep link): the sheets get the id and look the rest up (M23-13).

export const findNumber = (numbers: readonly WaNumber[], id: string): WaNumber | null =>
  numbers.find((n) => n.id === id) ?? null;

/** How a number is named in a sentence: its label (or the number), and its last four digits. */
export const numberLine = (n: Pick<WaNumber, 'label' | 'phoneE164'>) => ({
  label: numberName(n),
  last4: last4(n.phoneE164),
});
