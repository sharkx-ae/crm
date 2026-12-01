# WhatsApp fixtures (F3a)

**These are NOT recordings from Meta.** They are hand-built from the payload shapes in Meta's documentation, with fake
ids, fake phone numbers (`+1 555 010 xxxx`) and made-up message text. They exist so the signature, storage and
connect tests can run before Meta access exists.

They will be replaced by scrubbed recordings from the first real deliveries (plan §9.5, T4 and T10). Until then, do not
treat them as evidence of what Meta really sends.

- `webhooks/*.json`: stored and signed as raw bytes (never re-serialised). `messages-arabic.json` uses escaped unicode
  (`\uXXXX`) on purpose: re-serialising it changes the bytes, so a signature over the re-serialised body must fail.
- `signature-vector.json`: `{ secret, bodyFile, header }`, the header computed once with an independent HMAC.
- `graph/*.json`: Graph API response shapes for the Graph client tests.
- `.gitattributes` marks the folder `-text` so Windows checkouts keep the exact bytes.

## F3b additions (hand-built, NOT recordings)

Everything added for F3b (history, echoes, live messages, `smb_app_state_sync`, `account_update` variants, odd shapes,
and the `smb_app_data`, probe and error responses under `graph/`) is **hand-built from field lists read second-hand
from Meta's docs** (plan §0). Nothing here proves what Meta really sends; the first real connect (plan §10) replaces
these with scrubbed `recorded-*` files. Codes marked `FIXTURE: invented` (for example `2593999` and `131000`) are made up.

- Customers are valid fake UAE mobiles `+971 50 000 000n`, business numbers `971500000100` / `971500000200`: the F3a
  `+1 555 010` numbers are not valid for `libphonenumber-js`, so linking tests on them would silently pass for the wrong
  reason (a test asserts every phone in the F3b files is valid).
- Fixed ids: WABA `100000000000001` / `...02`, phone number id `110000000000001` / `...02`, wamids `wamid.F3B_<name>`.
  Tests retarget them with `waFixture(name, { nonce, waba1, phoneNumberId1, ... })` (`tests/helpers/whatsapp.ts`) so
  parallel tests never share a unique key.
- On purpose, three wamids appear in two fixtures (`hist_2`, `hist_media_1`, `live_known_1`) to prove that history,
  echoes and live messages merge into one row in any order. A test pins that list.
- `history-chunk-*.json` hold a group-like thread (non-numeric id) and a thread without an id; both must be skipped.
- `bad-envelope`, `object-page`, `unknown-field` and `unknown-number` are the "odd shapes" the processor must close
  with a reason instead of throwing.
