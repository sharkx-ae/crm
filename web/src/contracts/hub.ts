// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import { healthState, iso, mode, opaqueToken } from './common.ts';
import { choice } from './functions.ts';

// F14b hub and wizard (plan §2.2). The badge (`release`) comes from the adapter registry, never from
// integrations.mode. YouTube is not a card: its lead forms are described on the Google card.
export const hubPlatform = z.enum([
  'whatsapp',
  'meta',
  'google',
  'tiktok',
  'linkedin',
  'snapchat',
  'website',
  'csv',
]);
export const stepKind = z.enum(['oauth', 'select', 'mapping', 'qr', 'snippet', 'upload']);
export const connectStep = z.object({ kind: stepKind, labelKey: z.string().min(1).max(80) });

export const hubCard = z.object({
  platform: hubPlatform,
  release: mode,
  status: healthState,
  accountLabel: z.string().nullable(),
  lastDataAt: iso.nullable(),
  note: z.string().nullable(),
  connectEnabled: z.boolean(),
  reasonKey: z.string().nullable(),
});
// `phoneSignIn` (M16 S2): sent by the phone route alone, and only as true, when this api lets a sign-in be started and
// finished from the app (MOBILE_PLATFORM_CONNECT). Absent means the app says "Connect on the web".
export const hubResponse = z.object({
  cards: z.array(hubCard),
  phoneSignIn: z.boolean().optional(),
});

export const connectionsQuery = z.object({
  attention: z.enum(['needs', 'all']).default('needs'),
});
export const connectionRow = hubCard.extend({
  projectId: z.uuid(),
  projectName: z.string(),
});
export const connectionsResponse = z.object({ rows: z.array(connectionRow) });

export const startConnectRequest = z.object({ platform: hubPlatform, projectId: z.uuid() });
export const startConnectResponse = z.object({
  platform: hubPlatform,
  integrationId: z.uuid().nullable(),
  steps: z.array(connectStep),
  release: mode,
  // Meta and Google: where the person signs in (F5/F6). Returned here only; it carries a signed, short-lived state.
  oauthUrl: z.url().optional(),
  connectEnabled: z.boolean(),
  reasonKey: z.string().nullable(),
  // Present for website only. The key is a capability; this response is the one place it is returned.
  snippet: z
    .object({
      formId: z.uuid(),
      key: opaqueToken,
      origins: z.array(z.string()),
    })
    .optional(),
});

// F5/F6: the forms a client has connected, with the questions (mapping keys) each one has shown so far.
export const leadFormRow = z.object({
  id: z.uuid(),
  name: z.string(),
  mapping: z.record(z.string(), z.string()),
});
export const leadFormsResponse = z.object({ forms: z.array(leadFormRow) });
// F6: the one webhook URL and key a client pastes into each Google lead form.
export const googleWebhookResponse = z.object({ url: z.url(), key: opaqueToken });

// F5/F6: the web app forwards what the platform sent back to the browser (the OAuth callback lives on web, so it can
// check the browser's own cookie and session). `reason` is a plain-words key (`integrations.reason.<reason>`).
export const oauthCompleteRequest = z.object({
  code: z.string().max(4096).optional(),
  state: z.string().max(2048).optional(),
  error: z.string().max(200).optional(),
});
export const oauthCompleteResponse = z.object({
  projectId: z.uuid().nullable(),
  connected: z.boolean(),
  reason: z.string().nullable(),
});

// L6: take a connection apart. The platform comes from the path; counts only, never a token or a name.
// R4: `numberId` is the CRM id of one WhatsApp number (required there, forbidden elsewhere). `numbers` is how many
// numbers this call marked not connected (0 on a repeat).
export const disconnectRequest = z.object({
  projectId: z.uuid(),
  platform: hubPlatform,
  numberId: z.uuid().optional(),
});
export const disconnectResponse = z.object({
  ok: z.literal(true),
  pages: z.number().int().min(0),
  forms: z.number().int().min(0),
  numbers: z.number().int().min(0).optional(),
});

export const listChoicesQuery = z.object({ projectId: z.uuid() });
// L6: `stage` says which list the person is choosing from: the account (Meta Page) or, once one is saved, its forms.
// A connected Page with no forms is still the forms stage. Absent for connectors that do not say (the UI then guesses as before).
export const listChoicesResponse = z.object({
  choices: z.array(choice),
  stage: z.enum(['account', 'forms']).optional(),
});
export const saveChoicesRequest = z.object({
  projectId: z.uuid(),
  ids: z.array(z.string().min(1).max(64)).max(50),
});

export type HubPlatform = z.infer<typeof hubPlatform>;
export type StepKind = z.infer<typeof stepKind>;
export type ConnectStep = z.infer<typeof connectStep>;
export type HubCard = z.infer<typeof hubCard>;
export type HubResponse = z.infer<typeof hubResponse>;
export type ConnectionsQuery = z.infer<typeof connectionsQuery>;
export type ConnectionRow = z.infer<typeof connectionRow>;
export type ConnectionsResponse = z.infer<typeof connectionsResponse>;
export type StartConnectRequest = z.infer<typeof startConnectRequest>;
export type StartConnectResponse = z.infer<typeof startConnectResponse>;
export type ListChoicesResponse = z.infer<typeof listChoicesResponse>;
export type LeadFormsResponse = z.infer<typeof leadFormsResponse>;
export type GoogleWebhookResponse = z.infer<typeof googleWebhookResponse>;
export type DisconnectRequest = z.infer<typeof disconnectRequest>;
export type DisconnectResponse = z.infer<typeof disconnectResponse>;
export type SaveChoicesRequest = z.infer<typeof saveChoicesRequest>;
