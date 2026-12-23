window.TRACKER = {
"now":"F9b built (LinkedIn + Snapchat, fixture-verified), awaiting review; live checks at go-live",
"lastActivity":{"time":"2026-12-23T03:53:26.213Z","file":"(turn finished)"},
"features":[
{"id":"F1","name":"Foundation and access","spec":"docs/PRD.md#f1","owner":"A","subs":[
{"id":"F1.1","name":"Repo, CI, Railway staging and prod, env validation, health endpoint","status":"done","pct":100,"note":"Railway live; CI paused for billing","updated":"2026-11-28T17:51:03.679Z"},
{"id":"F1.2","name":"Schema, RLS roles, tenant helpers, isolation tests","status":"done","pct":100,"note":"Independent review passed; 2 bugs fixed","updated":"2026-11-22T17:06:38.221Z"},
{"id":"F1.3","name":"Login, sessions, password reset","status":"done","pct":100,"note":"Independent review passed; 2 bugs fixed","updated":"2026-11-22T17:06:38.312Z"},
{"id":"F1.4","name":"Emailed-code 2FA","status":"done","pct":100,"note":"Independent review passed; 2 bugs fixed","updated":"2026-11-22T17:06:38.396Z"},
{"id":"F1.5","name":"Roles, can() matrix, invites","status":"done","pct":100,"note":"Independent review passed; 2 bugs fixed","updated":"2026-11-22T17:06:38.472Z"},
{"id":"F1.6","name":"Audit log writes and Admin viewer","status":"done","pct":100,"note":"Audit log screen shipped","updated":"2026-12-03T18:38:27.732Z"},
{"id":"F1.7","name":"pg-boss queue, worker service, retries","status":"done","pct":100,"note":"Independent review passed; 2 bugs fixed","updated":"2026-11-22T17:06:38.547Z"},
{"id":"F1.8","name":"Rate limits, security headers, error alerts","status":"done","pct":100,"note":"Independent review passed; 2 bugs fixed","updated":"2026-11-22T17:06:38.618Z"},
{"id":"F1.9","name":"Shared contracts frozen (Zod, tables, jobs)","status":"done","pct":100,"note":"Contracts 1.0.0 on main; CI result unchecked","updated":"2026-11-19T12:30:42.804Z"}
]},
{"id":"F2","name":"App shell and projects","spec":"docs/PRD.md#f2","owner":"B","subs":[
{"id":"F2.1","name":"Shell, design tokens, nav, project switcher","status":"done","pct":100,"note":"Shell, guards, projects api, auth restyle, e2e done","updated":"2026-11-24T17:30:37.002Z"},
{"id":"F2.2","name":"i18n framework, RTL, logical CSS","status":"done","pct":100,"note":"Framework, RTL, saved locale done; strings are F2.6","updated":"2026-11-24T17:32:39.440Z"},
{"id":"F2.3","name":"Clients home cards","status":"done","pct":100,"note":"Clients home: KPI strip, table, search, matches seed","updated":"2026-11-24T19:32:49.404Z"},
{"id":"F2.4","name":"New-project wizard and default pipeline","status":"done","pct":100,"note":"Add client: 4 fields, atomic create, 2 audit rows","updated":"2026-11-24T19:32:49.482Z"},
{"id":"F2.5","name":"Agency settings and business hours","status":"done","pct":100,"note":"Team page, settings tabs, business hours","updated":"2026-11-24T19:32:49.566Z"},
{"id":"F2.6","name":"Arabic and French strings, RTL QA","status":"todo","pct":0,"note":"","updated":"2026-11-19T07:55:47.276Z"}
]},
{"id":"F3","name":"WhatsApp tracking","spec":"docs/PRD.md#f3","owner":"A","subs":[
{"id":"F3.1","name":"Meta app, Embedded Signup v4 QR onboarding","status":"done","pct":100,"note":"App Review submitted 2026-12-08; real connect pending","updated":"2026-12-08T04:07:11.807Z"},
{"id":"F3.2","name":"Webhook receiver, signature, raw store","status":"done","pct":100,"note":"Dev done; real Meta checks pending","updated":"2026-11-28T17:51:04.006Z"},
{"id":"F3.3","name":"History sync (6 months, 24 h window)","status":"done","pct":100,"note":"Dev done; real Meta checks pending","updated":"2026-11-29T07:14:28.892Z"},
{"id":"F3.4","name":"Live both-side message ingest","status":"done","pct":100,"note":"Dev done; real Meta checks pending","updated":"2026-11-29T07:14:28.976Z"},
{"id":"F3.5","name":"Chat to contact and lead linking","status":"done","pct":100,"note":"Dev done; real Meta checks pending","updated":"2026-11-29T07:14:29.146Z"},
{"id":"F3.6","name":"Inbox UI (list, thread, details)","status":"done","pct":100,"note":"dev done; real chats unchecked","updated":"2026-11-29T20:12:50.525Z"},
{"id":"F3.7","name":"Assign chats and internal notes","status":"done","pct":100,"note":"assign + staff notes; real chats unchecked","updated":"2026-11-29T20:12:50.836Z"},
{"id":"F3.8","name":"Number health and inactivity alerts","status":"done","pct":100,"note":"Dev done; real Meta checks pending","updated":"2026-11-29T07:14:29.055Z"}
]},
{"id":"F4","name":"Lead engine and contacts","spec":"docs/PRD.md#f4","owner":"B","subs":[
{"id":"F4.1","name":"ingestLead, phone normalisation, dedupe","status":"done","pct":100,"note":"ingestLead: E.164, dedupe, merge, idempotent, 24 tests","updated":"2026-11-24T18:29:29.386Z"},
{"id":"F4.2","name":"Per-form field mapping model and UI","status":"done","pct":100,"note":"saveFormMapping route, action, MappingStep component","updated":"2026-11-24T18:40:29.049Z"},
{"id":"F4.3","name":"Round-robin assignment","status":"done","pct":100,"note":"Round-robin cursor per client, active managers only","updated":"2026-11-24T18:29:29.587Z"},
{"id":"F4.4","name":"Leads screen (tabs, filters, export)","status":"done","pct":100,"note":"Leads screen, filters, export done","updated":"2026-11-25T17:45:17.175Z"},
{"id":"F4.5","name":"Lead drawer and timeline","status":"done","pct":100,"note":"Drawer, marking, owner, timeline, client view done","updated":"2026-11-25T16:55:29.739Z"},
{"id":"F4.6","name":"Contacts list and profile","status":"done","pct":100,"note":"Contacts list and profile done","updated":"2026-11-25T17:21:03.957Z"},
{"id":"F4.7","name":"Test-lead flag","status":"done","pct":100,"note":"Flag stored; exclusion is checked in F4b, F13, F11a","updated":"2026-11-24T18:51:35.217Z"}
]},
{"id":"F5","name":"Meta Lead Ads","spec":"docs/PRD.md#f5","owner":"A","subs":[
{"id":"F5.1","name":"OAuth connect, page and form selection","status":"done","pct":100,"note":"Connect verified on prod; Disconnect fixture-verified","updated":"2026-12-09T19:01:27.508Z"},
{"id":"F5.2","name":"Leadgen webhook and lead retrieval","status":"done","pct":100,"note":"Real Testing Tool lead reached CRM, app Live","updated":"2026-12-07T16:45:45.942Z"},
{"id":"F5.3","name":"Token encryption, expiry, reconnect","status":"done","pct":100,"note":"Sealed tokens, expiry warning, reconnect","updated":"2026-11-28T18:20:34.503Z"},
{"id":"F5.4","name":"Dev-mode testing tool and fixtures","status":"done","pct":100,"note":"Testing Tool passes; re-record fixtures from real payload","updated":"2026-12-07T16:45:46.175Z"}
]},
{"id":"F6","name":"Google Ads and YouTube lead forms","spec":"docs/PRD.md#f6","owner":"A","subs":[
{"id":"F6.1","name":"Google OAuth, account and form selection","status":"done","pct":100,"note":"Customer ID typed; listing needs developer token","updated":"2026-11-29T05:58:11.261Z"},
{"id":"F6.2","name":"Lead-form webhook receiver","status":"done","pct":100,"note":"Key-verified webhook; real form pending","updated":"2026-11-28T18:20:35.156Z"},
{"id":"F6.3","name":"Mapping, health, reconnect, fixtures","status":"done","pct":100,"note":"Health built; F14a job not wired yet","updated":"2026-11-29T05:58:11.437Z"}
]},
{"id":"F7","name":"Website forms and CSV import","spec":"docs/PRD.md#f7","owner":"A","subs":[
{"id":"F7.1","name":"Snippet and public form endpoint","status":"done","pct":100,"note":"Snippet and public form endpoint","updated":"2026-11-28T06:22:56.843Z"},
{"id":"F7.2","name":"Spam guard, origin allowlist, attribution capture","status":"done","pct":100,"note":"Contact auto-detect added; browser test passed","updated":"2026-12-08T16:59:12.833Z"},
{"id":"F7.3","name":"CSV import with mapping and dedupe","status":"done","pct":100,"note":"8-column template: names, title, mobile, phones, company","updated":"2026-12-23T03:57:08.264Z"}
]},
{"id":"F8","name":"Pipeline and tasks","spec":"docs/PRD.md#f8","owner":"B","subs":[
{"id":"F8.1","name":"Custom stage editor","status":"done","pct":100,"note":"Stage editor in client settings","updated":"2026-11-28T06:22:57.266Z"},
{"id":"F8.2","name":"Kanban board","status":"done","pct":100,"note":"Kanban drag and keyboard move","updated":"2026-11-28T06:22:57.386Z"},
{"id":"F8.3","name":"Tasks","status":"done","pct":100,"note":"tasks list, drawer, create, edit, done shipped","updated":"2026-11-29T07:40:57.247Z"},
{"id":"F8.4","name":"Reminders","status":"done","pct":100,"note":"reminder job, fake-clock tests pass","updated":"2026-11-29T07:40:57.351Z"},
{"id":"F8.5","name":"Overdue follow-ups feed","status":"done","pct":100,"note":"overdue counts feed Clients home","updated":"2026-11-29T07:40:57.466Z"}
]},
{"id":"F9","name":"TikTok, LinkedIn, Snapchat","spec":"docs/PRD.md#f9","owner":"A","subs":[
{"id":"F9.1","name":"Adapter interface and connect descriptors","status":"done","pct":100,"note":"Adapter base, Meta, Google, TikTok on it","updated":"2026-12-03T04:34:53.440Z"},
{"id":"F9.2","name":"TikTok adapter","status":"done","pct":100,"note":"TikTok fixture-verified; live check at go-live","updated":"2026-12-03T14:12:30.986Z"},
{"id":"F9.3","name":"LinkedIn adapter","status":"done","pct":100,"note":"LinkedIn fixture-verified; live check at go-live","updated":"2026-12-03T16:09:19.318Z"},
{"id":"F9.4","name":"Snapchat adapter","status":"done","pct":100,"note":"webhook delivery built on fixtures","updated":"2026-12-09T16:20:42.472Z"}
]},
{"id":"F10","name":"Client lead link","spec":"docs/PRD.md#f10","owner":"B","subs":[
{"id":"F10.1","name":"Token issue, revoke, regenerate","status":"done","pct":100,"note":"Client users tab: invite, disable, enable","updated":"2026-11-25T13:04:35.935Z"},
{"id":"F10.2","name":"Lead-link domain routing and middleware","status":"done","pct":100,"note":"Full guard matrix, real-api client e2e","updated":"2026-11-25T13:04:35.866Z"},
{"id":"F10.3","name":"Portal view","status":"done","pct":100,"note":"Lead and overview projections, allowlist tests","updated":"2026-11-25T13:04:36.016Z"},
{"id":"F10.4","name":"Marking with reasons","status":"done","pct":100,"note":"mark tests re-run, rollback test added","updated":"2026-11-29T14:09:49.264Z"},
{"id":"F10.5","name":"Export and permission toggles","status":"done","pct":100,"note":"client export tests re-run, green","updated":"2026-11-29T14:09:49.347Z"},
{"id":"F10.6","name":"Link and qualification settings","status":"done","pct":100,"note":"settings tab, routes, tests, e2e green","updated":"2026-11-29T14:09:49.684Z"}
]},
{"id":"F11","name":"Conversion feedback","spec":"docs/PRD.md#f11","owner":"A","subs":[
{"id":"F11.1","name":"Outbox and send job with retries","status":"done","pct":100,"note":"outbox, queue, retries, alert verified","updated":"2026-11-29T19:49:26.374Z"},
{"id":"F11.2","name":"Meta Conversions API sender","status":"doing","pct":85,"note":"fixture-verified; real Meta pending","updated":"2026-11-29T19:49:34.684Z"},
{"id":"F11.3","name":"Google Data Manager sender","status":"doing","pct":85,"note":"fixture-verified; real Google pending","updated":"2026-11-30T13:00:08.589Z"},
{"id":"F11.4","name":"Mapping table and toggles","status":"done","pct":100,"note":"mapping table, defaults, backfill verified","updated":"2026-11-30T13:00:08.520Z"},
{"id":"F11.5","name":"Event log and failure alerts","status":"done","pct":100,"note":"event log screen and alert verified","updated":"2026-11-29T19:49:34.899Z"}
]},
{"id":"F12","name":"Routing and automation","spec":"docs/PRD.md#f12","owner":"B","subs":[
{"id":"F12.1","name":"Rule model and engine","status":"done","pct":100,"note":"rules run once in creation order","updated":"2026-12-05T10:38:24.757Z"},
{"id":"F12.2","name":"Actions: assign, notify, task, stage","status":"done","pct":100,"note":"assign task stage and owner bell","updated":"2026-12-05T10:38:24.923Z"},
{"id":"F12.3","name":"Response-time alerts","status":"done","pct":100,"note":"Built-in no-reply alert works","updated":"2026-12-03T18:38:28.085Z"},
{"id":"F12.4","name":"Rules UI","status":"done","pct":100,"note":"source picker and field errors","updated":"2026-12-05T10:35:25.004Z"},
{"id":"F12.5","name":"Business-hours timers","status":"done","pct":100,"note":"unreviewed hours timer","updated":"2026-12-05T10:30:14.540Z"}
]},
{"id":"F13","name":"Reports and agency dashboard","spec":"docs/PRD.md#f13","owner":"B","subs":[
{"id":"F13.1","name":"Overview KPIs and charts","status":"done","pct":100,"note":"Overview KPIs, SVG charts, waiting card, e2e green","updated":"2026-11-29T06:25:27.875Z"},
{"id":"F13.2","name":"Reports: funnel, source, campaign, agents","status":"done","pct":100,"note":"Reports by source and campaign","updated":"2026-12-03T18:38:27.929Z"},
{"id":"F13.3","name":"Report CSV export","status":"todo","pct":0,"note":"","updated":"2026-11-19T07:55:47.276Z"},
{"id":"F13.4","name":"Agency-wide view","status":"done","pct":100,"note":"Agency view with zone labels, permissions tested","updated":"2026-11-29T06:25:27.974Z"}
]},
{"id":"F14","name":"Integrations hub and live updates","spec":"docs/PRD.md#f14","owner":"A","subs":[
{"id":"F14.1","name":"Health model and 5-minute checks","status":"done","pct":100,"note":"health check every five minutes","updated":"2026-12-05T11:47:21.532Z"},
{"id":"F14.2","name":"Hub UI and cross-client table","status":"done","pct":100,"note":"Hub cards and connections table","updated":"2026-11-28T16:34:26.218Z"},
{"id":"F14.3","name":"Reconnect and test lead","status":"done","pct":100,"note":"Reconnect wizard; test lead later","updated":"2026-11-28T16:34:26.418Z"},
{"id":"F14.4","name":"Polling events endpoint and bell","status":"done","pct":100,"note":"events endpoint and bell","updated":"2026-12-05T11:47:21.757Z"},
{"id":"F14.5","name":"Alert emails","status":"done","pct":100,"note":"one alert per state change","updated":"2026-12-05T11:47:21.608Z"},
{"id":"F14.6","name":"Generic connect wizard UI","status":"done","pct":100,"note":"Wizard steps; oauth awaits access","updated":"2026-11-28T16:34:26.815Z"}
]},
{"id":"F15","name":"Testing, deploy and handover","spec":"docs/PRD.md#f15","owner":"A+B","subs":[
{"id":"F15.1","name":"CI/CD and staging deploy","status":"doing","pct":70,"note":"ci matches verify, staging doc","updated":"2026-12-05T12:42:40.634Z"},
{"id":"F15.2","name":"Security and isolation suite","status":"done","pct":100,"note":"isolation roles and events","updated":"2026-12-05T11:55:49.790Z"},
{"id":"F15.3","name":"Adapter fixture suite","status":"done","pct":100,"note":"one payload per adapter","updated":"2026-12-05T11:55:49.865Z"},
{"id":"F15.4","name":"Playwright smoke flows","status":"doing","pct":70,"note":"smoke written, one full run left","updated":"2026-12-05T12:42:40.447Z"},
{"id":"F15.5","name":"Seed demo data","status":"done","pct":100,"note":"db:seed: 5 clients, 64 leads, expected.json frozen","updated":"2026-11-24T18:40:29.241Z"},
{"id":"F15.6","name":"Backups and restore drill","status":"done","pct":100,"note":"local restore drill passed","updated":"2026-12-05T12:42:40.857Z"},
{"id":"F15.7","name":"Handover docs and training","status":"done","pct":100,"note":"handover training and runbook","updated":"2026-12-05T12:42:41.604Z"},
{"id":"F15.8","name":"UAT checklist and production go-live","status":"doing","pct":80,"note":"checklist written, not executed","updated":"2026-12-05T12:42:42.538Z"},
{"id":"F15.9","name":"Security audit, scans and production hardening","status":"todo","pct":0,"note":"spec F15e written, not started","updated":"2026-12-09T13:19:42.449Z"},
{"id":"F15.10","name":"Test coverage to 90% in api and web","status":"todo","pct":0,"note":"spec F15f written, needs coverage tool approval","updated":"2026-12-09T13:24:27.292Z"},
{"id":"F15.11","name":"Optimization and production-practice review","status":"todo","pct":0,"note":"spec F15g written, not started","updated":"2026-12-09T13:24:27.517Z"}
]},
{"id":"F16","name":"Platform go-live (outside the code)","spec":"docs/specs/F16a-meta-platform-foundation.md","owner":"A","subs":[
{"id":"F16.1","name":"Meta app, verification and production wiring","status":"doing","pct":80,"note":"verified, Live, wired; Tech Provider pending","updated":"2026-12-09T13:26:58.145Z"},
{"id":"F16.2","name":"WhatsApp go-live: Tech Provider, review, first real number","status":"doing","pct":20,"note":"review submitted; connect blocked 3441107","updated":"2026-12-09T13:26:59.058Z"},
{"id":"F16.3","name":"Meta Lead Ads and Conversions API go-live","status":"doing","pct":45,"note":"test lead ok; review clips and pilot lead left","updated":"2026-12-09T13:26:59.439Z"},
{"id":"F16.4","name":"Google OAuth verification, real forms, conversion upload","status":"doing","pct":30,"note":"name fixed, verification submitted, in Google review","updated":"2026-12-11T14:18:37.996Z"},
{"id":"F16.5","name":"TikTok go-live: app, review, first lead","status":"doing","pct":20,"note":"docs checked; webhook body not trusted","updated":"2026-12-10T14:42:08.487Z"},
{"id":"F16.6","name":"LinkedIn go-live: Lead Sync access, first lead","status":"doing","pct":60,"note":"Railway keys set; deploy and card check next","updated":"2026-12-12T16:38:09.549Z"},
{"id":"F16.7","name":"Snapchat go-live: allowlist, lead delivery, first lead","status":"doing","pct":60,"note":"PDF fixed; real form still to do","updated":"2026-12-09T19:50:27.552Z"}
]}
],
"log":[
{"t":"2026-12-09T13:24:27.738Z","m":"F15f coverage and F15g optimization specs added"},
{"t":"2026-12-09T13:26:51.302Z","m":"added F16 Platform go-live (outside the code)"},
{"t":"2026-12-09T13:26:52.003Z","m":"added F16.1 Meta app, verification and production wiring"},
{"t":"2026-12-09T13:26:52.405Z","m":"added F16.2 WhatsApp go-live: Tech Provider, review, first real number"},
{"t":"2026-12-09T13:26:53.063Z","m":"added F16.3 Meta Lead Ads and Conversions API go-live"},
{"t":"2026-12-09T13:26:53.780Z","m":"added F16.4 Google OAuth verification, real forms, conversion upload"},
{"t":"2026-12-09T13:26:54.425Z","m":"added F16.5 TikTok go-live: app, review, first lead"},
{"t":"2026-12-09T13:26:55.186Z","m":"added F16.6 LinkedIn go-live: Lead Sync access, first lead"},
{"t":"2026-12-09T13:26:57.019Z","m":"added F16.7 Snapchat go-live: allowlist, lead delivery, first lead"},
{"t":"2026-12-09T13:26:58.145Z","m":"F16.1 doing 80% verified, Live, wired; Tech Provider pending"},
{"t":"2026-12-09T13:26:59.058Z","m":"F16.2 doing 20% review submitted; connect blocked 3441107"},
{"t":"2026-12-09T13:26:59.439Z","m":"F16.3 doing 45% test lead ok; review clips and pilot lead left"},
{"t":"2026-12-09T13:26:59.771Z","m":"F16.4 doing 20% project and client set; verification needs domain"},
{"t":"2026-12-09T13:27:00.507Z","m":"F16.5 doing 10% guide written; nothing created on TikTok"},
{"t":"2026-12-09T13:27:00.972Z","m":"F16.6 doing 10% guide written; nothing created on LinkedIn"},
{"t":"2026-12-09T13:27:01.342Z","m":"F16.7 doing 10% guide written; lead delivery design unconfirmed"},
{"t":"2026-12-09T13:27:01.613Z","m":"F16 platform go-live specs added (Meta, WhatsApp, Google, TikTok, LinkedIn, Snapchat)"},
{"t":"2026-12-09T15:55:51.330Z","m":"F16.7 doing 40% App live, sign-in tested; webhook delivery not built"},
{"t":"2026-12-09T16:20:42.472Z","m":"F9.4 done 100% webhook delivery built on fixtures"},
{"t":"2026-12-09T16:20:42.619Z","m":"F16.7 doing 60% webhook built; real form still to do"},
{"t":"2026-12-09T18:21:46.793Z","m":"F16.6 doing 15% LI3 docs checked, connector hardened on fixtures"},
{"t":"2026-12-09T19:01:27.508Z","m":"F5.1 done 100% Connect verified on prod; Disconnect fixture-verified"},
{"t":"2026-12-09T19:50:27.552Z","m":"F16.7 doing 60% PDF fixed; real form still to do"},
{"t":"2026-12-10T14:42:08.487Z","m":"F16.5 doing 20% docs checked; webhook body not trusted"},
{"t":"2026-12-10T16:49:36.681Z","m":"F16.6 doing 30% Lead Sync form in LinkedIn review"},
{"t":"2026-12-11T14:18:37.996Z","m":"F16.4 doing 30% name fixed, verification submitted, in Google review"},
{"t":"2026-12-11T14:50:39.553Z","m":"F16.6 doing 30% R-L review done, fixes made"},
{"t":"2026-12-12T16:32:58.268Z","m":"F16.6 doing 50% Lead Sync granted; Railway keys and release next"},
{"t":"2026-12-12T16:38:09.549Z","m":"F16.6 doing 60% Railway keys set; deploy and card check next"},
{"t":"2026-12-23T03:57:08.264Z","m":"F7.3 done 100% 8-column template: names, title, mobile, phones, company"}
]
};
