import { website } from '../../contracts/projects.ts';

/** Empty clears it; anything else must be an address the api takes. */
export const websiteOk = (value: string): boolean =>
  value.trim() === '' || website.safeParse(value.trim()).success;

export const websiteChanged = (value: string, saved: string | null): boolean =>
  value.trim() !== (saved ?? '');

export const websiteToSend = (value: string): string | null => value.trim() || null;

/** Which of the web's three messages follows a save. */
export const websiteMessage = (
  sent: string | null,
  hasFavicon: boolean,
): 'cleared' | 'saved' | 'savedNoIcon' =>
  sent === null ? 'cleared' : hasFavicon ? 'saved' : 'savedNoIcon';
