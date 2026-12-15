import type { Source } from '../../contracts/common.ts';

// A website-form lead from a known ad platform arrives from the api already carrying that platform as its source
// (api/src/modules/leads/effective-source.ts): Snapchat, LinkedIn, Google Ads, Meta, TikTok, YouTube. What is left is a
// website lead whose `utm_source` we do not know (a newsletter, a partner, Bing). It stays a website lead, and the
// name is shown as typed so the origin is still visible. Display only: nothing is stored.

/** The typed `utm_source` of a website lead the api could not map to a source, or null. */
export function otherChannelOf(source: Source, answers: Record<string, string>): string | null {
  if (source !== 'website') return null;
  const typed = (answers.utm_source ?? '').trim();
  return typed || null;
}
