# M22 report: phone api, security and data

**Reviewed commit:** `cb398cf` on `app-changes` · **Date:** 2026-12-27 · Spec: [M22](../specs/M22-review-api-and-security.md)

| Part | Reviewer | State |
|---|---|---|
| S1 The guard | Dev A (Claude Code) | Read, findings below. **Alex still has to read it** |
| S2, S3, S4 | see the spec | Not started |

None of this is live: the phone routes are not on `master` or `main`. Tests ran on the local test database only.

**Alex:** read S1 on (date): ____

## Findings

| ID | Weight | File and line | What happens, and how | Proved? | Fix | Status |
|---|---|---|---|---|---|---|
| M22-01 | **High** | `api/src/lib/http/route.ts:203`, `api/src/modules/mobile/routes.ts:474` | The api reads the whole body of a phone request before it checks the session or the address limit. The route for sending a file takes 16 MB, so many such requests from anyone on the internet could fill the memory of the api that also serves the web. The web's twin refuses first, on the internal token | Yes: with nobody signed in, 17 MB is refused for its **size** (422), so it was read up to the limit; the web twin answers 404. Filling the memory was not tried | Check the address limit and the session before the body is read | Weight confirmed by Vansh 2026-12-27. Open, Alex. Dev A closes it |
| M22-02 | Low | `api/src/modules/auth/service.ts`, `login` | A sign-in that is refused for too many tries still writes an audit row each time. On the phone route anyone can send these without end | Yes: 40 tries from one address gave 35 refusals and 40 rows | One row per address and window, or a limit before it | Open, Alex |
| M22-03 | Low | `api/src/modules/mobile/mobile.test.ts:274` | The test called "every response is no-store" asks one route only, and `negative.test.ts` now leaves the phone out | Yes. The behaviour is right: every phone route, asked without a session, answered `no-store` | Ask every phone route in the test | Open, Dev B |

## Questions for Alex

1. **Which address does the api see behind Railway?** The 600 a minute, and the 25 failed sign-ins per 15 minutes, count per address. If the api sees an address of Railway's own network, all phones share one limit. Check it on staging with two phones on different networks before the release.
2. **Are the two limits right for phone networks?** Many people can share one address there. After 25 failed sign-ins from it, nobody on that address can sign in for up to 15 minutes. The web has the same rule.

## The checks of the spec

| Check | Result |
|---|---|
| No phone route without a session, apart from the sign-in steps, and those are limited | Yes. Tested on every phone route (`negative.test.ts`) |
| A half-signed-in session opens nothing else | Yes, tested. It can read its own name and email (`/me`), as on the web |
| A phone cannot set its own address, use the web's token header or reach a web route | Yes, tested. Behind Railway: question 1 |
| The demo sign-in exists only on a developer's machine | Yes. The api does not start with it unless `APP_ENV=local` and it is not a production process, and then the route is not registered |
| No token, email, code or body in a log or error text | Yes, by reading: route pattern, status, time and user id only. Not tried with a proxy |

**Starting points**
- *The limiter lets everyone through when it fails.* Cleared for sign-in: that rule covers signed-in routes and the code step. The password step has its own limits, which refuse when they fail, and a code dies after 5 wrong tries whatever the limiter does.
- *`no-store`:* cleared, see M22-03.
- *600 a minute:* still open, see the questions.

## Not read

S2, S3 and S4. In S1 only `login`, `verifyCode`, `resendCode` and `logout` of `auth/service.ts` were read, not password reset or invites: the phone has no route for those.
