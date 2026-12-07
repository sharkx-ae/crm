# Meta App Review: WhatsApp descriptions (E1)

Paste each description into the matching permission box. No ids, tokens or numbers here. Both videos are recorded (2026-12-06): video 1 = API Setup send plus message arriving on WhatsApp Web; video 2 = template created and submitted in WhatsApp Manager (status In review).

## whatsapp_business_messaging

SHARKX CRM is a private portal used by SHARKX, a marketing agency in Dubai, and its clients. A client connects their own WhatsApp Business app number to the portal through Embedded Signup (Coexistence, QR code), so that the conversations on that number appear next to the client's leads.

We use whatsapp_business_messaging to receive, through the webhook, the messages, message echoes and history of the number the client connected, and to show them to the client's own staff inside the portal. The portal is read-only for WhatsApp: it does not send WhatsApp messages, and it does not send marketing or bulk messages. Replies are typed by the client in their own WhatsApp Business app.

The video shows the permission working with our app: in the app's API Setup, a message is sent from the test number with the cURL request, and the same message arrives on a phone in WhatsApp. Messages are stored per client and visible only to that client's authorised users. Customers' phone numbers and message text are never written to logs, and the access token is stored AES-256-GCM encrypted.

## whatsapp_business_management

SHARKX CRM is a private portal used by a marketing agency and its clients. When a client connects their WhatsApp Business Account, we use whatsapp_business_management to: read the account's phone numbers so the client can see which numbers are connected; subscribe our app to the account's webhook fields, so the portal receives that account's events; and read the account's message templates, so the client's staff can see them in the portal.

The video shows a WhatsApp Business Account being managed with our app: a message template is created and submitted for review in WhatsApp Manager, and appears in the account's template list. We also made API calls with the app to subscribe to the account and read its phone numbers (successful in the API test call counter). The portal does not send messages and does not manage ads or billing. Access is limited to the account the client chose during Embedded Signup.

## Order of submission

1. Both videos uploaded, one per permission.
2. Wait until the test-call counters show for both permissions (up to 24 hours after the Postman run).
3. Submit the 6 permissions together: whatsapp_business_messaging, whatsapp_business_management, leads_retrieval, pages_manage_metadata, pages_show_list, pages_read_engagement. The Lead Ads clips (E1b) are still to be recorded, so submit WhatsApp first if Meta allows partial submission; otherwise record E1b first.
4. In parallel, ask Onboarding support whether a read-only platform is acceptable.
