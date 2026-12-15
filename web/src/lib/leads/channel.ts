import type { Source } from '../../contracts/common.ts';

// Where a website-form lead really came from, read from the tracking values `forms.js` posts with the form.
// The lead's source stays "Website form" (it names the integration that received it); the channel is the ad platform
// or site behind the visit. Pure and display-only: nothing is stored, so leads that already exist get it too.

/** A platform whose mark and name we have; anything else shows the raw `utm_source` as typed. */
export type KnownChannel = 'googleAds' | 'meta' | 'tiktok' | 'linkedin' | 'snapchat' | 'youtube';
export type Channel = { kind: KnownChannel } | { kind: 'other'; name: string };

const PAID =
  /^(cpc|ppc|paid|paidsearch|paid_search|paidsocial|paid_social|display|cpm|retargeting)$/;
const ALIASES: Record<string, KnownChannel> = {
  facebook: 'meta',
  fb: 'meta',
  instagram: 'meta',
  ig: 'meta',
  meta: 'meta',
  tiktok: 'tiktok',
  linkedin: 'linkedin',
  snapchat: 'snapchat',
  youtube: 'youtube',
};
const GOOGLE = new Set(['google', 'googleads', 'google_ads', 'adwords', 'google-ads']);

const clean = (v: string | undefined): string => (v ?? '').trim();

/**
 * The channel of a website-form lead, or null when the visit carried no tracking value (direct, organic or an
 * old lead from before the snippet kept them). A click id wins over a typed `utm_source`.
 */
export function channelOf(source: Source, answers: Record<string, string>): Channel | null {
  if (source !== 'website') return null;
  const utmSource = clean(answers.utm_source).toLowerCase();
  const medium = clean(answers.utm_medium).toLowerCase();

  if (clean(answers.gclid)) return { kind: 'googleAds' };
  if (clean(answers.fbclid)) return { kind: 'meta' };
  if (!utmSource) return null;
  if (GOOGLE.has(utmSource)) {
    // utm_source=google on an organic or email link is not an ad.
    return PAID.test(medium) || utmSource !== 'google'
      ? { kind: 'googleAds' }
      : { kind: 'other', name: clean(answers.utm_source) };
  }
  const known = ALIASES[utmSource];
  if (known) return { kind: known };
  return { kind: 'other', name: clean(answers.utm_source) };
}
