HAND-BUILT (no real Google call has been made): answers of `POST https://datamanager.googleapis.com/v1/events:ingest`
and of the OAuth token endpoint, shaped from Google's "Send events" guide and the `events.ingest` reference (success
answer `{ requestId }`) and the standard Google error answer `{ error: { code, message, status } }`.
The error answers are NOT from a recording: replace them with real ones from a `validateOnly` call on a client's Ads account.
All ids, tokens, phones and emails are fake.
