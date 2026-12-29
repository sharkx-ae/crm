# Smoke flows (Maestro)

Short flows for a beta build, written for [Maestro](https://maestro.mobile.dev). **They have not been run:** Maestro and a
device were not available when they were written, so treat the first run as part of M7.2 and fix the selectors it finds.

Run against a build installed on a phone or emulator that points at a **staging** or local api with seeded people (never production):

```
maestro test -e EMAIL=reviewer@example.com -e PASSWORD=... -e CODE=123456 app/.maestro/sign-in.yaml
maestro test app/.maestro/mark-lead.yaml
maestro test app/.maestro/read-chat.yaml
maestro test app/.maestro/raise-ticket.yaml   # as the client user (M11)
maestro test app/.maestro/mark-ticket.yaml    # as a manager, after raise-ticket (M11)
maestro test app/.maestro/menu-client.yaml    # as the client user (M13)
maestro test app/.maestro/menu-staff.yaml     # as a manager (M13)
maestro test app/.maestro/menu-groups.yaml    # as a super admin, one screen of each Menu group (M21)
maestro test app/.maestro/contacts.yaml       # as a manager (M15)
maestro test app/.maestro/pipeline.yaml       # as a manager (M14)
maestro test app/.maestro/clients.yaml        # as a manager (M19)
maestro test -e INVITE_EMAIL=... app/.maestro/client-users.yaml   # as a manager (M17)
maestro test app/.maestro/business-hours.yaml # as a manager (M17)
maestro test app/.maestro/pipeline-stages.yaml # as a manager (M17)
maestro test app/.maestro/audit.yaml          # as a super admin (M19)
```

- `CODE` is the 6-digit code from the emailed message; with "Trust this device" ticked once, later runs skip it.
- There are no demo sign-in buttons: the flows use the real sign-in (`app/README.md`).
- Flows read text from the English catalog (`messages/en`); change them if a string changes.
