# F14b · Integrations hub UI, connect wizard, bell
Owner: A (Alex) · full stack (web + api + db + tests) · Days 14–14 · Release 2 · Tracker: F14.2, F14.3, F14.4 (bell), F14.6 · PRD: [F14](../PRD.md#f14)

> Ownership changed: A (Alex) builds this feature end to end, web and api. Where "Files touched" below splits files between A and B, read it as a list of paths only.

## Goal
One generic wizard connects every platform, and the hub shows each connection's state with one-click fixes.

## Acceptance criteria
- [ ] Per-client hub as one card per platform (authentic platform icon, health, account, last lead). Chips: Live / Awaiting access. A connector that runs on test data (`release: fixture`, not masked: Meta Lead Ads, Google) carries a **Test mode** ribbon on the top end corner instead of a chip. The ribbon is decorative for clicks (`pointer-events: none`) and its text is real, so screen readers read it. It follows `release`, so it disappears when a platform goes live.
- [ ] Buttons: **Connect** and **Continue** are the red (primary) buttons on every card; **Change**, **Reconnect** and **Add new** are outlined. A connected Meta or Google card says **Change**; a broken or needs-attention one still says **Reconnect**; the website form says **Add new**.
- [ ] Connect opens the dialog at once with a skeleton in the dialog body while the connect starts; the page behind is not replaced. A failed start closes the dialog and shows the error.
- [ ] A sign-in that is not finished (back from Facebook or Google, or the dialog closed halfway) does not reopen by itself. The card shows **Setup not finished** and a red **Continue**, which opens the choose step. The marker lives in this browser (`localStorage`, key `sharkx:connect-pending:<projectId>:<platform>`), expires after 24 hours, and is cleared when the wizard reaches Done or a new connect starts.
- [ ] Meta and Google dialogs show numbered stages (Meta: Sign in, Choose Page, Choose forms, Check fields; Google: Sign in, Add customer ID, Check fields), with Back and Esc going back a step (Esc closes at the first step). Each failure has its own plain message and a Try again button; "No Page was found" only when the load succeeded with no Pages. Save stays off until a valid choice, with the reason written next to it. The forms list has select-all, an "n of N selected" count and a fixed-height scroll. Saving the fields shows a Done state that closes the dialog by itself after 2.5 s (Done closes it sooner). Focus returns to the Connect button.
- [ ] After every Meta or Google save and when the dialog closes, the hub refreshes its data, so the card shows Connected and the account at once.
- [ ] Client users get their own client's hub: connect and reconnect.
- [ ] Bell: connection issues, new leads, new messages, task reminders (client users: connection issues, new leads, new messages).

## Data model / API / job changes
- Wizard renders adapter `connectDescriptor` steps (oauth, select, mapping, qr, snippet, upload) and calls Alex's wizard actions (CONTRACTS §4); mapping step reuses F4a's component.
- Hub reads integrations (status, mode, note, last_data_at); Change / Reconnect / Add new = `startConnect` again. Continue does not call `startConnect`: it opens the wizard at the choose step.
- The OAuth callback returns to the hub with `?connected=meta|google` (or `?error=`). The hub turns that into the Continue marker above, shows a toast and removes the query from the address; it never opens a dialog from the address.
- Bell reads notifications (unread count, mark read).

## Files touched
- B (John): src/app/[locale]/(app)/p/[projectId]/integrations/*, agency connections page, src/components/wizard/*, src/components/bell/*, src/modules/notifications/*, messages/en/integrations.json

## Dependencies
F2a, F1d.

## Edge cases
- Adapter in `awaiting` mode → Connect disabled with the reason.
- OAuth window closed or denied → wizard returns to the start step.
- QR step polls status until connected or timed out.
- Sign-in done, then the person switches tab or reloads: nothing opens; the card offers Continue (24 h).
- Local storage unavailable (private mode): the card simply offers Connect again.
- Connecting needs `integration.manage` (all three roles, own client for clients) and the platform role itself (Page admin, Google Ads admin, Snapchat Org Admin…); a missing platform role shows a plain-words message.

## Out of scope
Ctrl+K, push/Slack notifications, platform logic (Alex's adapters).

## Test plan
- Wizard driven by fixture descriptors for every step kind.
- Hub ordering (broken first) and labels from seed integrations.
- Ribbon on Meta and Google only (not WhatsApp, website, CSV, TikTok, LinkedIn, Snapchat), in LTR and RTL; no Fixture-verified chip; every Connect button red; Change for a connected Meta or Google; Continue after a sign-in; the dialog skeleton; stages, Back, Esc, Done, retry and Save reasons (web/src/components/integrations/*.test.tsx).
