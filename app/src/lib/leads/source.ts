import { t } from '../i18n/index.ts';

// How a lead's source is named and described (M10 S4, S6). The names are the web's, not the raw code ("Organic", not
// "WEBSITE"); `t` finds them in the catalog under `leads.sources.<code>`.
export const SOURCE_CODES = [
  'meta',
  'google',
  'youtube',
  'tiktok',
  'snapchat',
  'linkedin',
  'website',
  'whatsapp',
  'csv',
] as const;
export type SourceCode = (typeof SOURCE_CODES)[number];

export const isSourceCode = (s: string): s is SourceCode =>
  (SOURCE_CODES as readonly string[]).includes(s);

/**
 * A website-form lead whose `utm_source` is none of our sources keeps its typed name, so the origin stays visible. Ported
 * from web/src/lib/leads/channel.ts. Display only: nothing is stored.
 */
export function otherChannelOf(source: string, answers: Record<string, string>): string | null {
  if (source !== 'website') return null;
  const typed = (answers.utm_source ?? '').trim();
  return typed || null;
}

/** The name of a source in words ("Organic", "Google Ads"), never the raw code. An unknown code is shown as it came. */
export const sourceName = (source: string): string =>
  isSourceCode(source) ? t(`leads.sources.${source}`) : source;

/**
 * What to say for a lead's source: its name, and for a website lead from another channel that channel's name with
 * "Website form" under it (M10 S6, ported from the web).
 */
export function sourceLabel(
  source: string,
  answers: Record<string, string> = {},
): { name: string; sub: string | null } {
  const channel = otherChannelOf(source, answers);
  return channel
    ? { name: channel, sub: t('leads.sources.websiteForm') }
    : { name: sourceName(source), sub: null };
}
