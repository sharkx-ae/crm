import { type SQL, sql } from 'drizzle-orm';
import { contacts } from './schema.ts';

// R16. For a B2B client, people whose emails share a company domain are one contact in Contacts. This is only how they
// are shown: every person keeps their own row, leads and chats, so changing the client back to B2C undoes it at once.

/** Mail providers anyone can sign up with: an address there says nothing about the company. */
export const PUBLIC_MAIL_DOMAINS: readonly string[] = [
  'gmail.com',
  'googlemail.com',
  'live.com',
  'live.co.uk',
  'live.fr',
  'msn.com',
  'windowslive.com',
  'passport.com',
  'ymail.com',
  'rocketmail.com',
  'myyahoo.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'aim.com',
  'proton.me',
  'protonmail.com',
  'pm.me',
  'tuta.io',
  'tuta.com',
  'tutanota.com',
  'mail.com',
  'email.com',
  'zoho.com',
  'zohomail.com',
  'fastmail.com',
  'hushmail.com',
  'hey.com',
  'inbox.com',
  'mail.ru',
  'bk.ru',
  'inbox.ru',
  'list.ru',
  'ya.ru',
  'qq.com',
  '163.com',
  '126.com',
  'naver.com',
  'daum.net',
  'rediffmail.com',
  'web.de',
  't-online.de',
  'free.fr',
  'orange.fr',
  'wanadoo.fr',
  'laposte.net',
  'sfr.fr',
  'libero.it',
  'btinternet.com',
  'comcast.net',
  'verizon.net',
  'att.net',
  'sbcglobal.net',
  'emirates.net.ae',
  'eim.ae',
  'menara.ma',
];

/** Providers with one domain per country (yahoo.fr, outlook.sa, hotmail.co.uk): matched on the first label. */
export const PUBLIC_MAIL_BRANDS: readonly string[] = [
  'yahoo',
  'hotmail',
  'outlook',
  'gmx',
  'yandex',
];

const list = (values: readonly string[]) =>
  sql.join(
    values.map((v) => sql`${v}`),
    sql`, `,
  );

/**
 * The contact's company domain, or null for a person on their own: a B2C client, no email, or a public mail provider.
 * The whole part after the "@" counts, so `sales.abc.com` and `abc.com` are two companies.
 */
export function companyDomain(b2b: boolean): SQL<string | null> {
  if (!b2b) return sql<string | null>`null::text`;
  const domain = sql`nullif(split_part(lower(${contacts.email}), '@', 2), '')`;
  return sql<string | null>`case
    when ${domain} in (${list(PUBLIC_MAIL_DOMAINS)}) then null
    when split_part(${domain}, '.', 1) in (${list(PUBLIC_MAIL_BRANDS)}) then null
    else ${domain}
  end`;
}
