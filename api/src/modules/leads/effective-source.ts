import { type SQL, sql } from 'drizzle-orm';
import type { Source } from '../../contracts/common.ts';
import { leads } from './schema.ts';

// Where a lead really came from. A lead's stored `source` names the integration that received it ("website" for a form
// on the client's own site, "snapchat" for the Snapchat connector). For a website lead the tracking values the form
// posted (`attribution`: gclid, fbclid, utm_source, utm_medium) say which ad platform sent the visitor, and that is the
// source people want to see, filter and report on. Every other lead keeps the source it has.
//
// This is a read-time view: nothing is stored, so leads that already exist get it too. The stored source is left alone
// on purpose: conversion feedback (conversion/send.ts) and the duplicate check (ingest.ts) must keep treating a
// website lead as a website lead, or a Snapchat-ad visitor would trigger Snapchat lead-form feedback.

const PAID_MEDIUMS = [
  'cpc',
  'ppc',
  'paid',
  'paidsearch',
  'paid_search',
  'paidsocial',
  'paid_social',
  'display',
  'cpm',
  'retargeting',
];
const GOOGLE_ADS_SOURCES = ['googleads', 'google_ads', 'google-ads', 'adwords'];
const META_SOURCES = ['facebook', 'fb', 'instagram', 'ig', 'meta'];
// utm_source values that are already a source of ours.
const NAMED_SOURCES = ['tiktok', 'linkedin', 'snapchat', 'youtube'];

const list = (values: string[]): SQL =>
  sql.join(
    values.map((v) => sql.raw(`'${v}'`)),
    sql`, `,
  );

/** A trimmed, lower-cased key of the attribution JSON; '' when the key is missing. Keys are constants, never input. */
const attr = (attribution: SQL, key: string): SQL =>
  sql`lower(btrim(coalesce(${attribution}->>${sql.raw(`'${key}'`)}, '')))`;

/**
 * The effective source as a SQL expression. Pass the lead's `source` and `attribution` columns in whatever way the
 * query names them (a drizzle column, or a raw `l.source` for the reports CTE). A click id wins over a typed
 * `utm_source`; `utm_source=google` counts as Google Ads only on a paid medium; an unknown `utm_source` keeps the
 * stored source.
 */
export function effectiveSourceOf(source: SQL, attribution: SQL): SQL<Source> {
  const utm = attr(attribution, 'utm_source');
  const medium = attr(attribution, 'utm_medium');
  return sql<Source>`(case
    when ${source}::text <> 'website' then ${source}::text
    when ${attr(attribution, 'gclid')} <> '' then 'google'
    when ${attr(attribution, 'fbclid')} <> '' then 'meta'
    when ${utm} in (${list(GOOGLE_ADS_SOURCES)}) then 'google'
    when ${utm} = 'google' and ${medium} in (${list(PAID_MEDIUMS)}) then 'google'
    when ${utm} in (${list(META_SOURCES)}) then 'meta'
    when ${utm} in (${list(NAMED_SOURCES)}) then ${utm}
    else ${source}::text
  end)`;
}

/** The same expression over the `leads` table's own columns, for drizzle queries on `leads`. */
export const leadEffectiveSource = (): SQL<Source> =>
  effectiveSourceOf(sql`${leads.source}`, sql`${leads.attribution}`);
