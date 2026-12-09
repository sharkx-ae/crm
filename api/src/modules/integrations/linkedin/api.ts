import { z } from 'zod';
import type { LinkedinEnv } from '../../../lib/env.ts';
import { fromHttp, LeadApiError } from '../_shared/api-error.ts';
import { fetcher, jsonFetch } from '../_shared/http.ts';

// F9b · LinkedIn Lead Sync over `fetch`. Same rules as the other clients: a bounded timeout, Zod down to the fields we use,
// and an error with no URL, token, header or body (a kind and the HTTP status). See docs/specs/F9b-technical-plan.md §3.
//
// Checked against LinkedIn's docs on 2026-12-09 (F16f LI3; pages listed in docs/specs/F16f-linkedin-go-live.md). Everything
// still marked ⚑ is NOT confirmed by the docs and NOT by a real LinkedIn app (no credentials yet). It is a named constant or one
// small schema so that confirming it is a one-line change. The fixtures in tests/fixtures/linkedin say
// `"_shape": "docs, not recorded"` until a real payload replaces them.

export const AUTH_PORTAL = 'https://www.linkedin.com/oauth/v2/authorization';
export const TOKEN_URL = 'https://www.linkedin.com/oauth/v2/accessToken';
export const API_BASE = 'https://api.linkedin.com/rest/';
/**
 * `Linkedin-Version` (YYYYMM). CONFIRMED 2026-12-09: 202611 is the latest version and Active; LinkedIn supports each version
 * for at least a year (learn.microsoft.com/en-us/linkedin/marketing/versioning and .../marketing/integrations/migrations).
 * A sunset version answers 426 NONEXISTENT_VERSION (docs example), which this client reads as `rejected`, so the poll would
 * stop quietly. REMINDER: bump API_VERSION (re-check the fixtures and the ⚑ items) before API_VERSION_SUNSET; put it in the
 * calendar for 2027-10-01.
 */
export const API_VERSION = '202611';
/** The day LinkedIn stops serving API_VERSION (migrations page, "API Migration Status"). Documentation only: nothing reads it. */
export const API_VERSION_SUNSET = '2027-11-16';
/**
 * CONFIRMED: `r_marketing_leadgen_automation` (Lead Sync product) is the scope that reads leadForms and leadFormResponses;
 * `r_ads` (read) is what adAccountUsers needs. The docs say `r_ads` and `rw_ads` alone "cannot retrieve leads". Never rw_ads.
 * The scope parameter is space-delimited (authorization-code-flow, Step 2).
 */
export const SCOPES = 'r_marketing_leadgen_automation r_ads';
/** The scope without which a connection could never return a lead. */
export const LEAD_SCOPE = 'r_marketing_leadgen_automation';
/** CONFIRMED paths under API_BASE (Lead Sync and Ad Account Users pages, li-lms-2026-11). */
export const PATHS = {
  accountUsers: 'adAccountUsers',
  account: 'adAccounts',
  forms: 'leadForms',
  responses: 'leadFormResponses',
} as const;

const PAGE = 100;
/** One run reads at most this many pages of leads; a client has far fewer in a 14-day window. */
export const MAX_PAGES = 50;

const net = fetcher();
/** Tests stub the network with fixtures; `undefined` restores the real `fetch`. */
export const setLinkedinFetch = net.set;

const id = z.union([z.string().min(1), z.number()]).transform(String);
const lastSegment = (urn: string): string => urn.slice(urn.lastIndexOf(':') + 1).replace(/\)$/, '');
const accountUrn = (accountId: string) =>
  `(sponsoredAccount:urn%3Ali%3AsponsoredAccount%3A${encodeURIComponent(accountId)})`;

async function get<T extends z.ZodType>(
  schema: T,
  path: string,
  token: string,
  query: string,
): Promise<z.infer<T>> {
  return jsonFetch(
    schema,
    `${API_BASE}${path}${query ? `?${query}` : ''}`,
    {
      method: 'GET',
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${token}`,
        'linkedin-version': API_VERSION,
        'x-restli-protocol-version': '2.0.0',
      },
    },
    fromHttp,
    { fetch: net.fetch },
  );
}

// ---- sign in ---------------------------------------------------------------------------------------------------------

/** The page the person is sent to. `state` is our signed claim; nothing else is trusted on return. */
export function authUrl(app: LinkedinEnv, redirectUri: string, state: string): string {
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: app.clientId,
    redirect_uri: redirectUri,
    state,
    scope: SCOPES,
  });
  // LinkedIn's docs write the separator as %20; URLSearchParams would write "+".
  return `${AUTH_PORTAL}?${q.toString().replaceAll('+', '%20')}`;
}

const tokenData = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive().optional(),
  refresh_token: z.string().min(1).optional(),
  /** CONFIRMED returned: "URL-encoded, space-delimited list of member permissions" (the fixtures once used commas: both are read). */
  scope: z.string().optional(),
});
export type LinkedinGrant = {
  accessToken: string;
  /**
   * CONFIRMED: programmatic refresh tokens go only to approved Marketing Developer Platform partners, so this is normally
   * null. It is stored but never used: nothing renews the 60-day access token in the background.
   */
  refreshToken: string | null;
  /** CONFIRMED: every access token lives 60 days (`expires_in` 5184000). */
  expiresAt: Date | null;
  /** What LinkedIn actually granted, or null when the response did not say. */
  scopes: string[] | null;
};

/** The `code` LinkedIn returned → an access token (form-encoded POST: the secret travels in the body only). */
export async function exchangeCode(
  app: LinkedinEnv,
  redirectUri: string,
  code: string,
  now: Date = new Date(),
): Promise<LinkedinGrant> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    client_id: app.clientId,
    client_secret: app.clientSecret,
  });
  const d = await jsonFetch(
    tokenData,
    TOKEN_URL,
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: body.toString(),
    },
    fromHttp,
    { fetch: net.fetch },
  );
  return {
    accessToken: d.access_token,
    refreshToken: d.refresh_token ?? null,
    expiresAt: d.expires_in ? new Date(now.getTime() + d.expires_in * 1000) : null,
    scopes: d.scope === undefined ? null : d.scope.split(/[\s,]+/).filter(Boolean),
  };
}

// ---- ad accounts and forms -------------------------------------------------------------------------------------------

const accountUsers = z.object({
  elements: z.array(z.object({ account: z.string().min(1) })).default([]),
});
const accountOne = z.object({ id: id.optional(), name: z.string().default('') });

export type LinkedinAccount = { id: string; name: string };

/** The ad account ids this token can see (a person with no ad account role gets none). */
export async function listAccountIds(token: string): Promise<string[]> {
  const d = await get(accountUsers, PATHS.accountUsers, token, 'q=authenticatedUser');
  return [...new Set(d.elements.map((e) => lastSegment(e.account)))];
}

/** The ad accounts with their names (a name is shown in the hub). A name that cannot be read falls back to the id. */
export async function listAccounts(token: string, ids?: string[]): Promise<LinkedinAccount[]> {
  const all = ids ?? (await listAccountIds(token));
  return Promise.all(
    all.map(async (accountId) => {
      try {
        const a = await get(
          accountOne,
          `${PATHS.account}/${encodeURIComponent(accountId)}`,
          token,
          '',
        );
        return { id: accountId, name: a.name };
      } catch (err) {
        if (err instanceof LeadApiError && err.kind === 'auth') throw err;
        return { id: accountId, name: '' };
      }
    }),
  );
}

const question = z.object({
  questionId: id,
  name: z.string().optional(),
  predefinedField: z.string().optional(),
});
const formList = z.object({
  elements: z
    .array(
      z.object({
        id,
        name: z.string().default(''),
        content: z.object({ questions: z.array(question).default([]) }).default({ questions: [] }),
      }),
    )
    .default([]),
});

export type LinkedinForm = {
  id: string;
  name: string;
  /** questionId → the key an answer is stored under (the predefined field, else the question's name). */
  questions: Map<string, { key: string; type: string | null }>;
};

/** The ad account's lead forms with their questions. First page of up to 100: a client has a handful. */
export async function listForms(token: string, accountId: string): Promise<LinkedinForm[]> {
  const d = await get(
    formList,
    PATHS.forms,
    token,
    `q=owner&owner=${accountUrn(accountId)}&start=0&count=${PAGE}`,
  );
  return d.elements.map((f) => ({
    id: f.id,
    name: f.name,
    questions: new Map(
      f.content.questions.map((q) => [
        q.questionId,
        {
          key: q.predefinedField ?? q.name ?? `question_${q.questionId}`,
          type: q.predefinedField ?? null,
        },
      ]),
    ),
  }));
}

// ---- leads -----------------------------------------------------------------------------------------------------------

const answer = z.object({
  questionId: id,
  answerDetails: z
    .object({
      textQuestionAnswer: z.object({ answer: z.string().default('') }).optional(),
      multipleChoiceAnswer: z
        .object({ options: z.array(z.union([z.string(), z.number()])) })
        .optional(),
    })
    .default({}),
});
// ⚑ The schema page and the sample disagree about the `answerDetails` wrapper around an answer; the sample (with it) is read.
// ⚑ A multiple-choice answer is a list of option ids; the option text lives in the form's question definition, which this client
// does not read yet, so the stored value is the ids ("1, 3"). Check on the first real lead.
const rawResponse = z.object({
  id,
  submittedAt: z.number().optional(),
  versionedLeadGenFormUrn: z.string().min(1),
  /** CONFIRMED: `testLead` on the response (test leads come from Campaign Manager and are returned by the same call). */
  testLead: z.boolean().optional(),
  formResponse: z.object({ answers: z.array(answer).default([]) }).default({ answers: [] }),
  leadMetadata: z
    .object({
      sponsoredLeadMetadata: z
        .object({ campaign: z.string().optional(), creative: z.string().optional() })
        .optional(),
    })
    .optional(),
  /** CONFIRMED: the docs put the creative here (`associatedEntity.associatedCreative`), not under leadMetadata. */
  associatedEntity: z.object({ associatedCreative: z.string().optional() }).optional(),
});
const responsePage = z.object({ elements: z.array(rawResponse).default([]) });
// ⚑ The docs do not state that leadFormResponses takes `start`/`count` (the response does carry a `paging` object), and do not
// state the maximum count. `listLeads` therefore refuses to trust paging that has no effect (see there).

export type LinkedinLead = {
  id: string;
  formId: string;
  createdAt: string | null;
  campaign: string | null;
  adId: string | null;
  isTest: boolean;
  fields: { name: string; value: string }[];
};

/** `urn:li:versionedLeadGenForm:(urn:li:leadGenForm:1234,1)` → `1234`. */
export const formIdOfUrn = (urn: string): string | null =>
  /leadGenForm:(\d+)/.exec(urn)?.[1] ?? null;

/**
 * Every lead of this ad account submitted inside the window, in pages (one call per page, at most MAX_PAGES). `forms` gives
 * the question names. A lead whose form id cannot be read is dropped. `truncated` is true when the last page allowed was
 * still full: there may be more, and the caller must not treat the window as read.
 */
export async function listLeads(
  token: string,
  accountId: string,
  window: { from: Date; to: Date },
  forms: LinkedinForm[],
): Promise<{ leads: LinkedinLead[]; truncated: boolean }> {
  const out: LinkedinLead[] = [];
  let truncated = false;
  const byForm = new Map(forms.map((f) => [f.id, f]));
  const seen = new Set<string>();
  for (let page = 0; page < MAX_PAGES; page++) {
    const d = await get(
      responsePage,
      PATHS.responses,
      token,
      `q=owner&owner=${accountUrn(accountId)}&leadType=(leadType:SPONSORED)` +
        // ⚑ Docs: `submittedAtTimeRange` "accepts Epoch format only". NOT stated: the `(start:…,end:…)` syntax and ms vs seconds
        // (sample `submittedAt` values are 13-digit ms). The old submittedAfter/Before names are ignored, so the call returned every lead.
        `&submittedAtTimeRange=(start:${window.from.getTime()},end:${window.to.getTime()})` +
        `&start=${page * PAGE}&count=${PAGE}`,
    );
    // ⚑ `start`/`count` are not documented for this finder. If a page brings nothing we have not seen, the parameters are being
    // ignored: stop, and say the window was NOT read in full, so the cursor stays and no lead is reported as read when it was not.
    const fresh = d.elements.filter((r) => !seen.has(r.id));
    if (page > 0 && d.elements.length > 0 && fresh.length === 0) {
      truncated = true;
      break;
    }
    for (const r of fresh) {
      seen.add(r.id);
      const formId = formIdOfUrn(r.versionedLeadGenFormUrn);
      if (!formId) continue;
      const questions = byForm.get(formId)?.questions;
      const meta = r.leadMetadata?.sponsoredLeadMetadata;
      const creative = r.associatedEntity?.associatedCreative ?? meta?.creative;
      out.push({
        id: r.id,
        formId,
        createdAt: r.submittedAt ? new Date(r.submittedAt).toISOString() : null,
        campaign: meta?.campaign ? lastSegment(meta.campaign) : null,
        adId: creative ? lastSegment(creative) : null,
        isTest: r.testLead === true,
        fields: r.formResponse.answers.map((a) => ({
          name: questions?.get(a.questionId)?.key ?? `question_${a.questionId}`,
          value:
            a.answerDetails.textQuestionAnswer?.answer ??
            a.answerDetails.multipleChoiceAnswer?.options.join(', ') ??
            '',
        })),
      });
    }
    if (d.elements.length < PAGE) break;
    if (page === MAX_PAGES - 1) truncated = true;
  }
  return { leads: out, truncated };
}
