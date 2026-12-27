# M23 · Code review: the phone app, its data and its screens

Owner: the developer who did **not** write the part under review · Branch: `app-changes` · Partner spec: [M22](M22-review-api-and-security.md) · Tracker: none (do not invent an id)

**Requested by Vansh on 2026-12-27.** Status: draft, not started.

## Goal

The app never shows one person or client project the data of another, does what its specs say, and has been read by someone who did not write it.

**The rules for the reviewer, the weights, the finding table and the way to fix are those of [M22](M22-review-api-and-security.md).** Report: `docs/reviews/M23-report.md`. Commits: `M23-05: <what>`.

## Who reviews what

| Part | What | Written by | Reviewer |
|---|---|---|---|
| S1 | Session, api client, project switch, stores (`lib/session`, `lib/api`, `lib/data`) | Dev B; `contact-store`, `pipeline-store`, `use-move-lead`, `use-board` are Dev A's | The other one |
| S2, S3 | Menu, Pipeline, Contacts, and M17 and M19 when they land | Dev A | Dev B |
| S2, S3 | Reports, Integrations, Connections, website form | Dev B | Dev A |
| S2, S3 | Sign-in, Overview, Leads, Inbox, Tasks, Support, splash (M1 to M12) | Dev B | Dev A |
| S4 | The tests and the build | Both | The other one |

Check the author with `git log` before you start. Order: **S1 first**, it matters most. Then S2, S3 and S4 area by area.

## S1 · Session and data

One phone can be used by two people, and one person can have several client projects. This is where data can leak.

**Known bug, found while writing this spec (High)**

`app/src/lib/api/client.ts` calls `onUnauthorized` when a request that carried *any* token gets a 401. It does not check that this token is still the one in use. `session-context.tsx` then clears the **current** token.

- What happens: a slow request is still open when the person signs out. They, or someone else, sign in. The slow request comes back with 401 for the **old** session, and the **new** session is thrown out.
- Proved on 2026-12-27 with a small test of the client alone: the token changed while a request was open, and the late 401 still called `onUnauthorized`. Not tried on a phone.
- [ ] A test in `client.test.ts` shows it: the token changes while a request is open, and the late 401 must not call `onUnauthorized`.
- [ ] Fixed, and a real expiry still signs the person out exactly once.

**Check**
- After sign-out, an ended session and a change of project, nothing of before is in memory or on a screen. Go through **every** module-level variable in `app/src/lib`, not only the stores.
- An answer that was asked for before the change and arrives after it is dropped, in every store and every screen.
- A failed write never looks like a saved one, and is never sent twice by itself.
- Only the session token, the trusted-device token and the "push off" flag are kept on the phone.
- No name, number, email, token or key in a log, an error text, an address or a navigation parameter.

**Starting points** (leads, not findings)
- `pipeline-store` drops late answers after `clear()`. `lead-store` has no such protection: can a lead of the old project, or the old person, be put back by a slow answer? Look at every place that calls `leadStore.set`.
- `project-context.tsx` empties the stores in an effect, so after the first drawing with the new project. Can the old project's data be seen for a moment?
- The list of stores to empty is written twice there. A new store (M17, M19) is easily forgotten in one of them. One shared list, with a test that fails for a store that is not on it, would close this.
- The client's time limit ends when the first part of the answer arrives, not when all of it is there. Can a screen load forever on a bad network?
- `pushState` is emptied on sign-out but not when the session ends by itself. See also M22 S3.
- After sign-out while offline, the session stays valid on the server until it expires. Is that accepted, and written down?

**Done when**
- [ ] The report lists every store and module variable: who empties it, and when.
- [ ] Tests cover sign-out, an ended session and a change of project, each with a request still open.

## S2 · Does it do what the spec says?

For each built spec, take every rule and every "Done when" line and find the code that does it. Write one line per rule: **done**, **missing**, **different**, or **needs a phone**.

**Check**
- Limits, error texts, empty states and permissions, not only the normal case.
- A tick in the spec is true today. Remove a tick that is not.
- Nothing was built that no spec asks for.
- `can()` decides what is shown, and a screen or sheet opened by a link obeys the same rule as its Menu row. Compare the `path` given to `RequireRoute` with the screen it protects, also for sheets (`contact-delete`, `number-delete`, `integration-disconnect`, `website-key`).
- Everything that deletes says what goes and what stays, with Cancel first.
- Numbers, dates and days are in the client project's time zone.
- The words are the web's words.

**Done when**
- [ ] Every built spec from M10 on has its list in the report.
- [ ] Every "missing" and "different" is a finding or was accepted by Vansh.

## S3 · Is each screen solid?

**Check each screen**
- Loading, empty, error with retry, and offline. Force each state, do not assume it.
- Double taps on every button that saves. Leaving the screen while it saves.
- Lists: no person or lead twice, none missing when rows move between two pages, and a late search answer never wins.
- Effects and listeners are ended when the screen closes. No endless reloading.
- 200% text at 360 wide, long names, Arabic names, no name, no phone, a number of 6 digits.
- One Spectrum button with a Deep Void label, colours from the theme, a label for the screen reader on every control, touch areas of at least 48.
- Compared with its mockup at 390 and 360 wide. A browser build is enough for this; write down that it was one.
- Code that exists twice and will drift apart, and files that do too much. `reports.tsx` has almost 600 lines: split it only if a reader gets lost in it.

**Done when**
- [ ] Each screen has one line in the report: states forced, sizes looked at, findings.
- [ ] What only a phone can show is in [device-checks](../mobile/device-checks.md), not marked as passed.

## S4 · Tests and build

**Check**
- Pick the ten most important rules (sign-out, project switch, permissions, marking, moving, deleting, disconnecting). Break each one in the code on purpose. A test must fail. If none does, that is a finding. Put the code back.
- No test that only repeats the code or checks a copy of it.
- No skipped test without a reason.
- `package.json`: every package is used, approved and pinned in the lockfile. `pnpm audit --prod` has no High.
- `app.json` and the merged Android and iOS settings ask only for permissions the app uses.
- `google-services.json` is in git on purpose: confirm with Vansh that its key is limited to our app. No other key or secret is in git, also not in older commits.

**Done when**
- [ ] The ten broken rules and the test that caught each are in the report.
- [ ] `git diff` is empty after S4, apart from the report.

## Order of work

| Step | What | Who |
|---|---|---|
| 1 | The known bug and S1 | Dev A, Dev B for Dev A's files |
| 2 | M22 S1 and S4 | Dev A, then Alex |
| 3 | S2 and S3 for M13 to M16 and M18 | Each the other's |
| 4 | M22 S2 and S3 | As its table says |
| 5 | S2 and S3 for M1 to M12, then S4 | As the table says |
| 6 | Every new section, within a day of its push | The other developer (see M22) |

Steps 1 and 2 come **before** more screens are built, because M17 and M19 stand on this code.

## Done when

- [ ] S1 to S4 are complete, and no Critical or High finding is open.
- [ ] Every finding was closed by its reviewer, not by its author.
- [ ] M21 does not start before this.

## How to run it with Claude Code

Start a **new** session, so that it does not defend its own work:

> Review only, change no code. Read `CLAUDE.md`, `docs/specs/M22-review-api-and-security.md` and `docs/specs/M23-review-app-code-and-screens.md`. You are the reviewer for: **<spec and part, for example M23 S1>**. Check with `git log` that this session's developer did not write it. Read every file of the part in full. Prove or clear each starting point, then look for what the spec does not mention. For a Critical or High finding, write a test that fails and keep it out of the push until the fix. Write the findings in the report file of the spec, with what you read and what you did not read. Show me Critical and High findings first, and wait for my answer before anything is fixed.

## Out of scope

New features, redesigns, large refactors, running on real phones (`device-checks.md` and M21 S5), and the api (M22).
