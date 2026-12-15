# L7 · Edit and delete a lead (kebab menu on the Leads table, edit in the lead drawer)

Owner: B (John) · full stack (web + api + db + tests) · Release: none (an **Extra**, asked for by the owner on 2026-12-15) · Tracker: none (do not invent an id and do not run `track.js`) · PRD: not in the PRD

Written 2026-12-15 against `master` at `1aa7e55`. `docs/specs/F4b-leads-ui.md` has no edit or delete of a lead (it lists "manual Add lead" as out of scope, and the only writes are mark, assign and notes). The PRD does not list this as an Extra either. It is built only after the owner (Vansh) approves; the proposed id `L7` is not in `STATUS.md` or the tracker until then.

## Goal
A SHARKX team member (manager or super admin) can fix a lead's contact details and campaign, and delete a lead, from a kebab menu on each row of the Leads table and from the lead drawer on the right.

## Sub-features
| # | Sub-feature | Tracker | Est. |
|---|---|---|---|
| S1 | Edit a lead: service, route, action, contract | none | 1 d |
| S2 | Delete a lead: service, tombstone, route, action, migration | none | 1.5 d |
| S3 | Kebab menu on every table row (Edit, Delete) and the confirm dialog | none | 1 d |
| S4 | Edit mode in the lead drawer (Contact section) and Delete in the drawer | none | 1 d |

S1 and S2 are independent. S3 and S4 need S1 and S2's actions. Build in order S1, S2, S4, S3.

## Decisions (defaults; Vansh can overturn any of them before the build starts)
1. **Staff only.** A client user sees no kebab and no Edit. A client may still mark MQL/SQL/Not qualified (`lead.mark`, unchanged). The client projection and `clientLeadKeys` do not change.
2. **Delete is a hard delete**, not a soft delete. A soft delete would need a `deleted_at` filter in every lead query (list, counts, export, board, reports, overview, contacts, conversion, automation); one missed query leaks a "deleted" lead into a report. The cost of a hard delete is the re-ingest problem, solved by the tombstone in S2.
3. **Delete permission is `lead.delete`, a new action given to `super_admin` and `manager`** (same set as `lead.update`). One-line change in `session.ts` if the owner wants it super-admin only.
4. **Editable fields:** name, phone, email (these live on the **contact**) and campaign (on the lead). **Not editable here:** source and external id (they key deduplication and the conversion mapping), form answers, attribution, `created_at`. Status, owner and stage keep their own controls (mark, assign, board) and are not part of this form.
5. **No undo.** The confirm dialog is the only guard. A deleted lead is gone.

## Shared by all sub-features
- **Tables touched:** `leads` (campaign), `contacts` (name, phone_e164, email), `lead_events`, `audit_log`, `change_feed`; new table `deleted_lead_keys` (S2). Cascades already on `leads.id`: `lead_events`, `notes`, `tasks`, `conversion_events`.
- **Routes (api, prefix `/leads`):** `PATCH /leads/:id` (S1), `DELETE /leads/:id` (S2). Both `access: 'session'`, `audit: 'one'`, `projectId` in the body or query like every other lead route.
- **`can()` actions:** `lead.update` (exists, STAFF) for edit; **`lead.delete`** (new, STAFF) for delete. Added to `api/src/contracts/session.ts` and the `web/src/lib/constants.ts` copy, and to `docs/specs/CONTRACTS.md` §1.
- **Audit actions** (one `contracts:` commit, tell Alex): `lead.updated`, `lead.deleted`. Append to `knownAuditActions` in `api/src/contracts/audit.ts` and to the web list in `web/src/lib/constants.ts`, plus their labels in `messages/en/audit.json`. `meta` carries field names and ids only, never a name, phone, email or campaign value (no PII in logs, alerts or audit).
- **Contracts** (additive, in `api/src/contracts/leads.ts`; run `node scripts/sync-contracts.mjs`; never edit the generated copies): `updateLeadRequest`, `updateLeadResponse`, `deleteLeadRequest`, `deleteLeadResponse`.
- **Files:** api `modules/leads/{update.ts,delete.ts,routes.ts,schema.ts}` (+ tests), `modules/contacts` through its `index.ts` only for the contact update helper; web `lib/actions/leads.ts`, `components/leads/{leads-table,lead-drawer,lead-overlay,leads-workspace,lead-edit-form,lead-actions-menu,delete-lead-modal}.tsx`, `messages/en/leads.json`, `messages/en/errors.json`.
- **Mobile:** `app/` is paused and gets nothing. No `/m/v1` twin is needed (the parity rule runs from mobile to web, not back).

## S1 · Edit a lead
**Person story:** As a manager, I can correct a lead's name, phone, email or campaign, so the team and the ad platforms work from the right details.

**Screens (web):** see S3 (entry from the kebab) and S4 (the form). The form is one component, `LeadEditForm`, used by both entries.

**Server Action → api route:** `updateLead` (`lead.update`) → `PATCH /leads/:id`.
- Request: `{ projectId, name?, phone?, email?, campaign? }`. Every field optional; at least one must be present. `null` or `""` clears name, email and campaign. Strings are trimmed; `name` ≤ 120, `campaign` ≤ 200, `email` through the existing `email` contract, `phone` free text as typed.
- Response: `{ lead: StaffLeadRow, changed: boolean }` (the same row `assignLead` returns; `changed` is false when every value already matched, and the form then says "Nothing changed.").

**Rules:**
- One transaction, `withTenant`, `assertCan(session, 'lead.update', projectId)`, then lock the lead row `for update` (a test lead or another client's lead is `NOT_FOUND`, like `assignLead`).
- Phone goes through `normalisePhone(raw, project.city)`, exactly like ingest. An invalid number is a `VALIDATION` error (`phone_invalid`); it is **not** stored raw (ingest tolerates bad numbers; a manual edit does not). Email goes through `normaliseEmail`.
- **The contact must keep a key:** a contact that has a phone or an email cannot be left with neither: that edit is `VALIDATION` (`contact_needs_key`, on the field being cleared). A contact that already had neither (a name-only contact) may still have its name or campaign edited.
- **Concurrency:** changing a phone takes the same per-number advisory lock as ingest and WhatsApp before it checks for a duplicate, so a lead being created for that number at the same moment cannot turn the answer into a 500.
- **Phone already used by another contact of this client** (`unique(project_id, phone_e164)`) is `CONFLICT` (`phone_taken`). No automatic merge of two contacts; say so in the message and leave it to the team.
- Name, phone and email are **contact** fields: the change shows on every lead of this contact and in its chats and Contacts profile. The form says so (see Screens). Add `updateContactDetails(tx, …)` in `modules/contacts` and call it only through `contacts/index.ts`.
- Nothing changed (every value equals what is stored) writes one audit row marked `{ noop: true }` and no event, like `assignLead`.
- Otherwise: update `contacts` and/or `leads.campaign`; insert one `lead_events` row `kind: 'edited'`, `data: { fields: ['name', …] }` (names of fields only), actor from `actorOf(session)`; one `lead.updated` audit row `meta: { fields }`; `emitChange(tx, 'lead', projectId, id)`.
- Conversions already sent are not re-sent. A conversion still pending uses the details as they are when it is sent (state this in the spec's test, do not change the outbox).
- Last write wins; there is no edit lock or version check (two managers editing the same lead is rare, and each save is one audited row).

**Errors:** `VALIDATION` with `issues[{ path, code }]` (`phone_invalid`, `contact_needs_key`, `email_invalid`); `CONFLICT` `phone_taken`; `NOT_FOUND` (gone or not this client's); `FORBIDDEN` (client role: the route answers 403 or 404 before any read). Each has a translated message in `errors.json`; the form shows field errors under the field and the rest as a toast (`use-error-toast`).

**Done when:**
- [ ] A manager changes name, phone, email or campaign of a lead and the table, drawer, Contacts profile and Pipeline card show the new values without a reload.
- [ ] An invalid phone, a duplicate phone and clearing both phone and email are refused with a clear message and change nothing.
- [ ] Each real edit writes one `edited` timeline event and one `lead.updated` audit row; saving unchanged values writes one audit row with `noop`.
- [ ] A client user's call (web action or a forged request) is refused and nothing is read or written.

**Tests:** api integration (edit each field; noop; each error; client 403/404; cross-client lead is `NOT_FOUND`; RLS fixture so a manager of another project cannot edit); contract test for the request refine; web component test for the form (validation, dirty state, cancel).

## S2 · Delete a lead
**Person story:** As a manager, I can delete a lead that is spam, a test or a duplicate, so it stops counting in the tabs, reports and exports.

**Server Action → api route:** `deleteLead` (`lead.delete`) → `DELETE /leads/:id?projectId=…`. Response `{ ok: true }` (`okResponse`).

**Rules:**
- One transaction, `withTenant`, `assertCan(session, 'lead.delete', projectId)`, lock the lead `for update`. Not found, test lead or another client's lead: `NOT_FOUND`. Deleting twice: the second call is `NOT_FOUND` (the UI treats it as already done).
- **What goes with the lead** (existing cascades): its timeline events, internal notes, tasks and conversion outbox rows. A pending conversion is cancelled with it; one already sent stays at the platform (the dialog says so). **What stays:** the contact, its WhatsApp conversations and messages, and every other lead of that contact. A contact left with no non-test lead disappears from the Contacts list by itself (the list counts leads) but its chat stays in the Inbox.
- **The re-ingest tombstone (needed, not optional).** Some sources read the same lead again: LinkedIn polls with a one-hour overlap and a 14-day look-back, CSV re-imports, provider retries. Without a record, a deleted lead comes back within the hour. So, in the same transaction, before the delete, write a row in new table `deleted_lead_keys` `(id, project_id, source, external_id, lead_id, contact_id, deleted_at)` for the lead's own `(source, external_id)` **and** for every `(source, externalId)` found in its `merged` events (those are submissions folded into this lead). `unique(project_id, source, external_id)`; `on conflict do nothing`. Rows with a null external id write nothing (a website form or WhatsApp message with no external id is a new submission, and a new lead for it is correct). **Limits, accepted:** a CSV file uploaded again is not stopped (its ids carry the upload's own id, so a new upload has new keys); and the keys are kept for good (a few bytes per deleted lead, no prune job).
- In `ingestLeadTx`, right after the existing replay checks (step 3), look the key up in `deleted_lead_keys`; on a hit return `{ leadId: lead_id, contactId: contact_id, created: false, merged: false }` and write nothing, the same shape a replay returns today, so **no contract change** and no caller changes. Adapters already treat `created: false` as "nothing to do". The builder confirms the callers (csv import-job, google, meta, snapchat, tiktok, `_shared/account-forms`, website, whatsapp record-message) only use `created`/`merged`/`leadId` as ids.
- The migration declares `app_secure_tenant_table('deleted_lead_keys', 'none')` (clients read nothing); `tests/rls/structure.test.ts` must pass. Schema goes in `modules/leads/schema.ts`, barrel append-only. `git pull --rebase` before `db:generate`; push the migration the same day.
- **Side effects to clear:** the `unreviewed` reminder jobs and automation timers scheduled for the lead (`scheduleUnreviewed`, rules engine) must find the lead gone and end quietly, not error or alert. Notifications that point at the lead (`new_lead` with `refId`) keep working: the bell already lands on the Leads screen with the existing "this lead is gone" toast (`toast.gone`). Verify both with a test.
- Audit: one `lead.deleted` row, `meta: { source, status, hadOwner: boolean }`, no personal data. No `lead_events` row (the timeline is deleted with the lead). `emitChange(tx, 'lead', projectId, id)` so every open screen refreshes.
- No rate limit beyond the global one; deleting is one lead at a time (no bulk).

**Errors:** `NOT_FOUND`, `FORBIDDEN`. Unexpected errors follow the normal generic-message path.

**Done when:**
- [ ] A manager deletes a lead; it leaves the table, the tab counts, the Pipeline board, exports, Overview and Reports at once, and a refresh agrees.
- [ ] Its notes, tasks, timeline and pending conversions are gone; the contact, chats and the contact's other leads are untouched.
- [ ] Re-ingesting the same external id (and an external id that had been merged into it) does not recreate the lead (fixture test per adapter shape: replay, poll overlap, CSV).
- [ ] Reminder jobs and automation timers for a deleted lead finish without errors or alert emails.
- [ ] A client user cannot delete (403/404, nothing read or written).

**Tests:** api integration (delete; tombstones for own and merged ids; ingest replay returns the former ids and creates nothing; cascades; contact and chat survive; second delete is `NOT_FOUND`; cross-client; client role); worker test for the reminder job on a missing lead; RLS structure test; audit meta has no PII.

## S3 · Kebab menu on every table row
**Person story:** As a manager, I can open a row's menu and choose Edit or Delete without opening the lead first.

**Screens (web):** `/p/[projectId]/leads`, `LeadsTable` (`components/leads/leads-table.tsx`).
- A last column for **staff only** (the client table has none and gains none). Header cell is visually empty with an `sr-only` label "Actions". Each row has a ghost icon button with the three-dots icon (SVG, 1.5 stroke, from `ui/icons.tsx`; add `Kebab` there if it has none) wrapped in the shared `Menu` (`ui/menu.tsx`, Radix dropdown, arrow-key navigation, Esc closes).
- `aria-label` on the trigger names the lead: "Actions for {name}" (new key `leads.row.actions`). Items: **Edit** and, after a separator, **Delete** in the danger colour from the `danger` role (never a hex). Sentence case. No icons beyond the trigger unless the brand skill's menu pattern asks for them.
- **Edit** opens the lead drawer in edit mode: the address becomes `?lead=<id>&edit=1` (the address is the state in this screen, see `leads-url.ts`; add `edit` there and keep it out of the filters). **Delete** opens the confirm dialog (below) without opening the drawer.
- The row is a click shortcut to the drawer (`ClickRow`). Clicks on the trigger or a menu item must not navigate: `INTERACTIVE` in `click-row.tsx` already ignores `button` and `[role="menuitem"]`; the portalled menu surface also needs `onClick={(e) => e.stopPropagation()}` because React events bubble through portals.
- The trigger is always visible (touch has no hover), 44 px target on touch, and sits on the end side of the row (`text-end`, logical properties only). Check RTL: the menu opens aligned to the row's end.
- **Delete confirm** (`DeleteLeadModal`, built on `ui/modal.tsx`): title "Delete this lead?", body names the lead and says what goes ("Its notes, tasks and history will be deleted. Conversions already sent to Meta or Google are not recalled. This cannot be undone.") and what stays ("The contact and their WhatsApp chat stay."). Buttons: Cancel (secondary) and Delete lead (the danger button, not the Spectrum primary; the screen's one primary stays untouched). Focus starts on Cancel. Enter does not delete by accident. Esc cancels. Pending state disables both buttons.
- After a successful delete: close the modal, toast "Lead deleted" with no Undo, remove the row at once (overlay patch, below), and if the deleted lead is the one open in the drawer, drop `lead` from the address.
- Empty page after the delete (last row of the last page): the existing `pageClamped` logic moves to the previous page.
- Refresh while the menu or dialog is open: pause the 5 s refresh (`RefreshPauseProvider`) so the row does not vanish under the cursor.

**Overlay (`lead-overlay.tsx`):** extend `LeadPatch` with `deleted?: true` and `campaign`, `name`, `phoneDisplay`, `email` for edits. `applyToPage` drops a deleted row, lowers `total` by one and the tab count of its status (and `all`), `applyToRow` applies edit fields. `settled` treats a deleted patch as settled once the server rows no longer contain the id. `revert(id)` restores everything when the call fails (toast with the error).

**Done when:**
- [ ] Every staff row has a kebab with Edit and Delete; a client's table has none.
- [ ] The menu works with keyboard (Tab to the trigger, Enter/Space opens, arrows move, Esc closes and returns focus to the trigger) and in RTL.
- [ ] Choosing a menu item never opens the drawer by a stray row click.
- [ ] Delete asks for confirmation, names what is removed, and the row and counts update at once and stay correct after refresh.

**Tests:** component tests (menu items per role, no kebab for a client row, stopPropagation, confirm dialog focus and Esc, overlay patch for delete and edit, counts); Playwright stubbed spec: open menu, edit, delete (`web/tests/e2e/stubbed`).

## S4 · Edit in the lead drawer
**Person story:** As a manager with a lead open on the right, I can edit its details in place and delete it from there.

**Screens (web):** `LeadDrawer` (`components/leads/lead-drawer.tsx`), staff view only.
- The **Contact** section gets an **Edit** text button on its heading row (end side). Pressing it (or opening the lead with `edit=1`) turns the Phone, Email and Campaign rows, plus a new Name row at the top of the section, into inputs in the same `Kv` layout. Source and the WhatsApp state stay read-only rows. Save and Cancel buttons sit under the rows: Save is the drawer's one primary (Spectrum, Deep Void label), Cancel secondary. Save is disabled until something changes and while pending.
- A muted line under Name, Phone and Email: "Also changes this contact's other leads and chats." (key `leads.edit.sharedHint`). Campaign has no such line.
- Validation as in S1: inline field errors, the phone error names the format, the duplicate-phone error says "Another contact already has this number." Unsaved edits and Esc/close: closing a dirty form asks "Discard changes?" with Keep editing / Discard (reuse `Modal`); Esc inside an input cancels the edit only, a second Esc closes the drawer.
- **Delete** lives in a kebab in the drawer header (same `Menu`, items Edit and Delete), next to the close button, so the drawer has the same two actions as the row. It opens the same `DeleteLeadModal`. After delete the drawer closes and the address drops `lead`.
- On save: the overlay patch shows the new values at once; the drawer title (the lead's label) updates; the timeline gains an "edited" entry after the refresh (`timeline.tsx` gets the new `edited` kind, text "Details edited: name, phone" built from `data.fields`, translated field names).
- A client's drawer is unchanged (no Edit, no kebab).
- If a refresh brings new server data while the form is dirty, the form keeps the typed values (refresh is held while `editing`, via `RefreshPauseProvider`).
- The drawer is `ui/drawer.tsx`; if it has no header actions slot, add an optional `actions` prop (additive). It is shared UI (John's shell), no one else is affected.

**Done when:**
- [ ] A manager opens a lead, presses Edit, changes a field, saves, and sees it in the drawer, the table row and the Contacts profile.
- [ ] Cancel and a discard prompt never lose or save data by accident.
- [ ] Delete from the drawer closes it and removes the row.
- [ ] A client user's drawer has no Edit and no menu.
- [ ] RTL and keyboard checked; strings in the catalog; no hard-coded text.

**Tests:** component tests for the drawer (edit toggle per role, dirty and discard, field errors from the action, `edit=1` opens in edit mode); Playwright stubbed: edit in the drawer; delete from the drawer.

## Dependencies
F4a (ingest), F4b (Leads screen, drawer), F8a (stage and board refresh), F2a (shell, menu, modal). Contracts and audit actions go in their own `contracts:` commit first; tell Alex (Access, audit viewer labels) before pushing it. No dependency on F12 or the app.

## Edge cases
- A lead is deleted by one manager while another has its drawer open: the other's next refresh gets `NOT_FOUND`, the existing `leadMissing` path shows "gone" and clears the address. Any open edit form is discarded with that toast.
- A lead is edited while a conversion for it is pending: the pending send uses the stored details at send time; sent ones are not touched.
- Phone changed on a contact that already has a WhatsApp chat: the chat stays on the contact; later messages from the **old** number create a new contact and lead (the chat is matched by number). The edit form's hint does not need to say this; list it in the handover notes.
- The same contact has several leads: they all show the new name and phone.
- A test lead is never shown, so never edited or deleted here.
- Deleting the last lead of a pipeline stage: nothing special; the stage stays.
- A deleted lead that was `mql` or `sql` is removed from Reports and Overview figures on the next load; those figures are computed live, nothing is stored to fix up. Confirm no reports table stores per-lead counts (builder checks `modules/reports`).

## Out of scope
Manual "Add lead" (PRD Extra 1), bulk edit or bulk delete (Extra 2), restore or undo, soft delete, merging two contacts, editing source, answers or attribution, editing a lead's status, owner or stage in this form, delete for client users, and any change to the mobile app. A "deleted leads" audit view is the existing Audit log (`lead.deleted` rows).

Rules: no dependency added; Tailwind logical properties only; strings in `messages/en/leads.json` and `errors.json` (follow the repo's current rule for `ar`/`fr`); done per push means `node scripts/verify.mjs` passes, `can()` and audit present, RTL checked. Do not push until it passes, and do not push to `main`.
