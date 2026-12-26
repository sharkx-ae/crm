# R12 · Settings tab: revamp of the UI and UX

Owner: B (John) · web only · Release: none (UI revision asked for by the owner on 2026-12-21) · Tracker: none (do not invent an id and do not run `track.js`) · PRD: F10 settings (no new feature)

Part of a set of four UI revisions: R11 Pipeline, R12 Settings tab, R13 Overview, R14 Reports. Read `skills/yan-crm-brand-guidelines/SKILL.md` first.

## Goal

Every page under a client's Settings (Client users, Lead qualification, Conversion feedback, Business hours, Pipeline stages) looks modern, clean and consistent, with clear buttons, on a phone as well as on a desktop. The owner's words: the buttons are very bad; make it advanced, modern, unique, neat and clean.

## Today

- Tabs: `web/src/components/settings/settings-tabs.tsx` (underlined links; the list is in `web/src/lib/settings/tabs.ts`). Layout: `web/src/app/[locale]/(app)/p/[projectId]/settings/layout.tsx`.
- Client users: `settings/client-users/page.tsx` with `components/users/{users-table,invite-user}.tsx`. A bare table with an Admin row, an "Invited" label and an on/off toggle.
- Lead qualification: `settings/qualification/page.tsx`, `components/settings/qualification-form.tsx`.
- Conversion feedback: `settings/conversion/page.tsx`, `conversion-mappings.tsx`, `conversion-log.tsx`.
- Business hours: `settings/hours/page.tsx`, `hours-form.tsx`.
- Pipeline stages: `settings/stages/page.tsx`, `components/pipeline/stages-panel.tsx`.
- `settings/automation` (`rules-card.tsx`, `automation-form.tsx`) and `website-form.tsx` are not tabs today. They only receive the shared pieces below if they are already reachable; no new page.
- Shared UI: `web/src/components/ui/{button,card,field,switch,tabs,table,modal,drawer,chip,avatar,empty-state}.tsx`.
- Strings: `web/messages/en/{team,projects,qualification,conversion,pipeline}.json`.

## Changes

### A. Shared shell for all five pages

1. **Tabs.** Keep link tabs (the URL is the state). Add an SVG icon (1.5 stroke) to each tab. On phones the tab row scrolls sideways with an edge fade, and the current tab scrolls into view on load. Each tab is at least 44 px high.
2. **Page header.** Every page has the same header: title (Sora), one sentence of help, and at most one action at the end. That action is the page's only Spectrum primary, with a Deep Void label. Other actions are secondary or quiet.
3. **Sections as panels.** Group each form into panels (radius 20) with a heading and a help line. Fields use the shared `Field` and `Input` (radius 14).
4. **Sticky save bar.** A form with unsaved changes shows a bar fixed to the bottom of the content area: "You have unsaved changes", **Discard** (secondary) and **Save changes** (Spectrum primary). On phones it sits above the safe area. It disappears after a successful save, and a toast confirms the save. Leaving the page with unsaved changes asks once.
5. **Button system.** Three levels, defined once in `ui/button.tsx`: primary (Spectrum), secondary (outline, role line) and quiet (text, with an icon). Danger uses the danger role. One height (40 px on desktop, 44 px on touch), radius 14, sentence case, visible focus ring, and a pending state with a spinner that keeps the label. An icon-only button always has an `aria-label`.
6. **States.** Every page has loading skeletons, an empty state with a clear next step, and an error state with a retry. Success is a toast, never a silent change.

### B. Client users

- Replace the bare table with a **people list**: avatar with initials, name, email, a role chip ("Admin" or "Member"), a status chip ("Active", "Invited" or "Disabled"). Invited users also show "Invited {date}" and a row menu with **Resend invite** and **Cancel invite**. Active users get **Disable** or **Enable** in the row menu instead of a bare toggle.
- Desktop: a table with an Indigo header and mono caps labels. Phone: each person is a stacked card (name and chips on top, email below, the actions menu at the end), with no horizontal scroll.
- A count line ("3 users, 1 invited") and an **Invite user** Spectrum primary (only with `clientuser.manage`, as today).
- The invite dialog keeps its fields, with clear helper text and an inline email error.
- Disable asks for confirmation and says what happens: "They will not be able to sign in. Their history stays."

### C. Lead qualification

Show the three outcomes (MQL, SQL, Not qualified) as three cards, each with its name, a plain description and the rule that sets it. Editing happens inside the card. One **Save changes** in the sticky bar.

### D. Conversion feedback

- Top: a status panel (connected platforms, last event sent, failures in the last 7 days) with chips that use the semantic roles.
- Mappings: two columns on desktop ("When a lead is marked" and "Send to {platform} as"), stacked on a phone.
- Log: a table on desktop and stacked rows on a phone, with filters for platform and result. A failure shows a plain reason and a **Retry** button where retry exists today.

### E. Business hours

A weekly grid of seven rows (locale first day), each with an on/off switch and open and close times, a quiet **Copy to all weekdays** button, and the time zone as a read-only chip. On a phone each day is a card. An invalid range shows an inline error ("Closing time must be after opening time.").

### F. Pipeline stages

A sortable list with a drag grip, name, colour dot (existing stage tokens, no new colours), lead count and a menu (Rename, Move up, Move down, Delete). **Add stage** is the page's primary. Move up and Move down make reordering work by touch and keyboard. Deleting a stage that has leads asks where they go.

## Staff and client

Settings is for staff only: super admin and manager see all tabs, and actions follow `can()` as today (for example `clientuser.manage`). A client user never reaches this page. The client users list shows only that client's users, never tokens or internal ids.

## New strings

Examples (the full list lives in the catalog files): `team.clientUsers.countLine` "{n, plural, one {# user} other {# users}}, {invited} invited", `team.clientUsers.role.admin` "Admin", `team.clientUsers.role.member` "Member", `team.clientUsers.status.active` "Active", `team.clientUsers.status.invited` "Invited", `team.clientUsers.status.disabled` "Disabled", `team.clientUsers.invitedOn` "Invited {date}", `team.clientUsers.resendInvite` "Resend invite", `team.clientUsers.cancelInvite` "Cancel invite", `team.clientUsers.disableConfirm` "They will not be able to sign in. Their history stays.", `projects.settings.unsaved` "You have unsaved changes", `projects.settings.discard` "Discard", `projects.settings.save` "Save changes", `projects.settings.saved` "Changes saved", `projects.settings.leavePrompt` "Leave without saving your changes?", `projects.settings.hours.copyWeekdays` "Copy to all weekdays", `projects.settings.hours.timeError` "Closing time must be after opening time.", `pipeline.stages.moveUp` "Move up", `pipeline.stages.moveDown` "Move down". English only for now; AR and FR come at the D18 batch. Sentence case, no emoji.

## Acceptance criteria

- [ ] All five pages share the header, panels, sticky save bar and button system, with exactly one Spectrum primary per view.
- [ ] 360, 768 and 1280 px checked: no sideways page scroll, tabs scroll with the current tab in view, tables become stacked cards on a phone, touch targets at least 44 px.
- [ ] RTL: logical classes only (`ms-`, `ps-`, `start-`, `text-start`), direction icons mirrored, the sticky bar and the hours grid read correctly.
- [ ] Accessibility: labelled inputs, errors tied with `aria-describedby`, row menus work by keyboard, 3 px focus ring, dialogs trap and return focus, status never shown by colour alone.
- [ ] Copy review: every string read once for grammar, sentence case and no emoji; "Invited" never stands alone without a date.
- [ ] Save, discard, invite, resend, cancel, disable, enable, add, rename, reorder and delete stage all still work and write the same audit rows as today.
- [x] No hex colours, no new dependency, no new route, no change to the inputs of any Server Action.

## Tests

Update `qualification-form.test.tsx`, `conversion-mappings.test.tsx`, `conversion-log.test.tsx` and `rules-card.test.tsx`. Add tests for: the client users list (statuses, row menu actions, stacked card at phone width), the unsaved bar (appears, discard resets, save clears), hours validation, and stage **Move up** and **Move down**. One Playwright path: invite a client user and disable them at 390 px.

## API or contract changes

None expected. **Resend invite** and **Cancel invite** must already exist as actions (F1c). If one does not, drop that menu item and treat it as an open question. Do not add an action without telling Alex, who owns Access.

## Out of scope

New settings, new roles, billing, a new automation screen, theme switching, AR and FR strings before D18.

## Open questions

1. Answered 2026-12-25: **Resend invite** exists (F1c S4) and replaces Disable on an invited row; deleting the person cancels an open invite. Was: do **Resend invite** and **Cancel invite** exist today? If not, are they wanted now (this touches Alex's module)?
2. Should a client Admin get a lighter version of Client users later? Today only staff reach Settings.
