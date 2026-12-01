// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import { opaqueToken } from './common.ts';

// A browser Origin: scheme + host + port, no path. Named `websiteOrigin` because `origin` in common.ts
// is the message-direction enum (customer / app / history); exporting both as `origin` breaks the barrel.
export const websiteOrigin = z.string().url().max(200);
export const saveOriginsRequest = z.object({
  projectId: z.uuid(),
  origins: z.array(websiteOrigin).min(1).max(20),
});
export const formSnippetResponse = z.object({
  formId: z.uuid(),
  key: opaqueToken,
  origins: z.array(websiteOrigin),
  scriptPath: z.literal('/forms.js'),
});
// Api only. The browser's snippet route always answers 204 and never forwards this body.
export const formAcceptResponse = z.object({ ok: z.literal(true) });

export type SaveOriginsRequest = z.infer<typeof saveOriginsRequest>;
export type FormSnippetResponse = z.infer<typeof formSnippetResponse>;
