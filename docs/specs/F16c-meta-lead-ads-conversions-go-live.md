# F16c · Meta Lead Ads and Conversions API go-live
Owner: Alex (pilot client's Page admin needed for L4) · Days 18–30 · Release none · Status: **partly done** · Tracker: F16.3 · Related: F5, F11a, L6, [meta-go-live](../meta-go-live.html)

Go-live specs track the work **outside the code** (dashboards, approvals, real-account tests, release flags). The code for each connector is already built and fixture-verified under F3, F5, F6, F9 and F11. Step ids (B5, E1, G3, T1, LI2, S4 …) match `docs/meta-go-live-data.js`, the checklist that holds the day-by-day log. Nothing here holds a key, token, secret or account id; those live in the password manager and Railway.

## Goal
Leads from a real client's Facebook and Instagram forms reach the CRM, results go back through the Conversions API, and the Meta card is Live with App Review passed.

## Done
- Code F5.1 to F5.4 and F11.2 (Conversions API sender, fixture-verified); Disconnect (L6 spec) built and tested on fixtures.
- L1 connect, Page list and form choice on a test Page (Lumiere Aesthetics test client, Page SHARKX).
- L2 real Testing Tool lead reached the CRM within 30 seconds, flagged as test (2026-12-07). Cause of the earlier failure (production one migration behind) fixed.
- L5 app Live, so real leadgen webhooks are delivered.
- Verified on production: callback rejects bad tokens and unsigned posts; connect works. Disconnect is built and fixture-verified only; the real-Page pass is L6 below (the F5.1 tracker note was corrected to match).

## Not done
| Step | What | Depends on |
|---|---|---|
| E1b | Record Lead Ads clips (one take: permissions in Edit settings, Page list, forms, fields, Testing Tool, lead arriving, Track status) and submit `leads_retrieval`, `pages_manage_metadata`, `pages_show_list`, `pages_read_engagement` | Alex |
| App Review | Meta approves the four permissions (check B9 against `pages_manage_ads` shown in the grant screen; request only the four. Contingency from L1: if the Page list comes back empty, add `business_management` to B9 and to the request, and say so in the review description) | Meta |
| L3 | Page token still works after days; behaviour for a deleted lead and a revoked token | Alex |
| L4 | One real ad lead from a pilot client's Page, end to end | Pilot client Page admin |
| L6 | One pass of Disconnect on a real Page | Alex |
| L7 | Our own end-to-end test for connect and Disconnect (Choose Page opens by itself, Back at each step) | Alex |
| L8 | A lead arriving while its form is disconnected is skipped (`lead_gone`/unrouted), not replayed after a reconnect | Alex |
| L9 | A Page shared by two clients: decide the rule (refuse the second, or share and warn); today disconnecting one unsubscribes both | Vansh decides |
| L10 | Re-record the leadgen fixtures from the real payload with fake values | Alex |
| L11 | Release check: migrations applied on deploy (see F16a) | Alex |
| Conversions API | Real send: client's dataset (Pixel) id and `test_event_code` on staging, event visible in Events Manager, then one live conversion. **Code gap:** the api saves the dataset (`conversion/dataset.ts`) but no web screen calls it. That screen belongs to F11b and is built there, with Vansh's approval, not under this go-live spec | Pilot client; Alex |
| E4 | After L2 to L4 and App Review pass, set `release: 'live'` for meta | L4 |

## Acceptance criteria
- [ ] Meta approves the four Lead Ads permissions.
- [ ] A real ad lead from a pilot client's Page arrives in the CRM and maps correctly.
- [ ] Token lifetime and revoked-token behaviour known and handled (reconnect prompt).
- [ ] Shared-Page rule decided and tested; fixtures re-recorded from real data.
- [ ] A conversion is sent to Meta within 60 s of a mark (F11a), shows in Events Manager test events, then one live conversion is accepted.
- [ ] Release flag flipped.

## Dependencies
F5, F11a (code), F16a (app Live, webhook). L9 (shared Page rule) is a decision for Vansh before any code. Added 2026-12-09 to track go-live work outside the code; it is not in the PRD (STATUS.md). Any item here that needs new code (a screen, a job, a rule) is built under its own F-spec and needs Vansh's approval first (CLAUDE.md: anything outside the PRD is an Extra).

## Edge cases
- A form can only belong to one client (global unique key); a stale test client can block a real one: Disconnect first.
- Leads from before connect are not backfilled.

## Out of scope
Ads management (`pages_manage_ads`, `ads_management`), custom audiences, campaign creation.
