# Store material: YAN CRM for iOS and Android (M7.4)

Status: drafts for SHARKX to review. Nothing has been submitted. The legal wording (privacy policy, store answers) needs SHARKX's approval.

## Identity
- Name: **YAN CRM** (store name needs a trademark check). Subtitle / short description: *Your leads and chats, on the go.* (the tagline "One is more." is never shown beside a benefit line)
- Publisher: SHARKX L.L.C FZ. Bundle id `ae.sharkx.yancrm` (placeholder: confirm before the first store build). Category: Business. Age rating: 4+. Phones and tablets (M9: `supportsTablet: true`, one adaptive layout, content at most 640 pt wide; iPhone portrait only, iPad all four orientations, Android rotates). The App Store therefore needs iPad screenshots, and Google Play tablet screenshots are advised.
- Support and privacy policy: `https://<web>/privacy` (the portal's page, opened from More). Support address: SHARKX to supply.

## Description (draft)
YAN CRM is the app for SHARKX clients and SHARKX staff. See your new leads the moment they arrive, mark each one MQL, SQL or Not qualified so your ad platforms learn what a good lead is, read your WhatsApp chats, and (for SHARKX staff) follow your tasks. Sign in with your portal email and password and the code we email you. Powered by SHARKX.

## Screenshots (390 x 844, 6.7 and 6.1 inch; 360 x 800 for Android)
Sign-in · Overview · Leads · Lead detail · Mark lead sheet · Inbox · Chat. Dark theme, sample data only.
Also for the iPad listing (required now that the app runs on iPad): the same screens at 2048 x 2732 (13-inch iPad). Optional for Play: 7- and 10-inch tablet shots. Not made yet: they need an iPad simulator or device.

## Privacy answers
| Question | Answer |
|---|---|
| Does the app track the user across other companies' apps or sites | **No** |
| Data collected, linked to the user | Name, email address (the account); phone number, name, form answers and WhatsApp messages of the user's **own** leads (shown, not collected from the phone); push token (only if notifications are on); sign-in and usage events kept by the api (audit log) |
| Used for | App functionality only. Not for advertising, not sold |
| Shared with | Expo's push service only when notifications are on (it receives the push token and a generic notification, never names or message text). No other third party |
| Encrypted in transit | Yes (https only in release builds) |
| Stored on the phone | Two keystore entries (session, trusted device) and the language; no cache of leads or chats |
| Data deletion | Accounts are created by invitation from SHARKX; there is no self-signup. Account removal and data deletion are requested from SHARKX and done on the web (disable or delete the user). Apple guideline 5.1.1(v) applies to apps that let people create accounts: confirm this reading with SHARKX before submission |
| Permissions | Notifications (asked on the Notifications screen, never at launch). Photos: asked only when the user picks a picture to send in a chat. No camera, microphone, location or contacts |

## The reviewer's account
Apple and Google test with a real login. The account must be a **client user on a client project made for the review** (never a staff user). The sign-in sends a code by email, so the reviewer needs a mailbox to read: create a mailbox SHARKX monitors, put its address and password in the review notes, and tick "Trust this device" on the first sign-in. Keep the account active during review and rotate its password after approval. **Decision for the owner:** a mailbox for reviewers, or a reviewer-only fixed-code exception in the api (not built, and not recommended).
