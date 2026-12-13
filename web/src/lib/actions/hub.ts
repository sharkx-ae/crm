'use server';

import { cookies } from 'next/headers';
import { z } from 'zod';
import { okResponse } from '../../contracts/auth.ts';
import { csvImportResponse, csvStartRequest } from '../../contracts/csv.ts';
import { formSnippetResponse, saveOriginsRequest } from '../../contracts/forms.ts';
import {
  disconnectRequest,
  disconnectResponse,
  googleWebhookResponse,
  leadFormsResponse,
  listChoicesResponse,
  type StartConnectResponse,
  startConnectRequest,
  startConnectResponse,
} from '../../contracts/hub.ts';
import { defineAction } from '../action.ts';
import { apiCall } from '../api/client.ts';
import { getWebEnv } from '../env.ts';
import {
  OAUTH_COOKIE,
  OAUTH_COOKIE_TTL_SEC,
  OAUTH_PLATFORMS,
  oauthPlatform,
  stateOfOauthUrl,
} from '../oauth-cookie.ts';

export const startConnect = defineAction(
  {
    input: startConnectRequest,
    action: (i) => ({ action: 'integration.manage', projectId: i.projectId }),
  },
  async ({ input }): Promise<StartConnectResponse> => {
    const started = await apiCall(
      startConnectResponse,
      `/projects/${input.projectId}/integrations/${input.platform}/connect`,
      { method: 'POST', body: { projectId: input.projectId } },
    );
    // Meta and Google: remember, in this browser only, the signed state of the sign-in it is about to open. The
    // callback route completes the connect only for a browser that still holds it.
    const platform = oauthPlatform(input.platform);
    const state = started.oauthUrl ? stateOfOauthUrl(started.oauthUrl) : null;
    if (platform && state) {
      (await cookies()).set(OAUTH_COOKIE(platform), state, {
        httpOnly: true,
        sameSite: 'lax', // sent on the top-level redirect back from Facebook or Google
        secure: getWebEnv().APP_URL.startsWith('https:'),
        path: '/api/oauth',
        maxAge: OAUTH_COOKIE_TTL_SEC,
      });
    }
    return started;
  },
);

export const saveOrigins = defineAction(
  {
    input: saveOriginsRequest,
    action: (i) => ({ action: 'integration.manage', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(formSnippetResponse, `/projects/${input.projectId}/forms/origins`, {
      method: 'PUT',
      body: input,
    }),
);

export const rotateFormKey = defineAction(
  {
    input: z.object({ projectId: z.uuid() }),
    action: (i) => ({ action: 'integration.manage', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(formSnippetResponse, `/projects/${input.projectId}/forms/rotate`, {
      method: 'POST',
      body: input,
    }),
);

export const readCsvImport = defineAction(
  {
    input: z.object({ projectId: z.uuid(), uploadId: z.uuid() }),
    action: (i) => ({ action: 'integration.manage', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(csvImportResponse, `/projects/${input.projectId}/csv-imports/${input.uploadId}`),
);

export const startCsvImport = defineAction(
  {
    input: csvStartRequest.extend({ uploadId: z.uuid() }),
    action: (i) => ({ action: 'integration.manage', projectId: i.projectId }),
  },
  async ({ input }) => {
    const { uploadId, ...body } = input;
    return apiCall(
      csvImportResponse,
      `/projects/${input.projectId}/csv-imports/${uploadId}/start`,
      {
        method: 'POST',
        body,
      },
    );
  },
);

// F5/F6: the select and mapping steps of the Meta and Google wizards. The api re-checks everything (integration.manage,
// the client's own project); a Meta or Google refusal comes back as INTEGRATION_ERROR with `details.reason`.
const leadSource = z.object({
  projectId: z.uuid(),
  platform: z.enum(OAUTH_PLATFORMS),
});
const manage = (i: { projectId: string }) => ({
  action: 'integration.manage' as const,
  projectId: i.projectId,
});

export const listChoices = defineAction({ input: leadSource, action: manage }, async ({ input }) =>
  apiCall(
    listChoicesResponse,
    `/projects/${input.projectId}/integrations/${input.platform}/choices`,
  ),
);

export const saveChoices = defineAction(
  {
    input: leadSource.extend({ ids: z.array(z.string().min(1).max(64)).max(50) }),
    action: manage,
  },
  async ({ input }) =>
    apiCall(okResponse, `/projects/${input.projectId}/integrations/${input.platform}/choices`, {
      method: 'PUT',
      body: { projectId: input.projectId, ids: input.ids },
    }),
);

export const listConnectedForms = defineAction(
  { input: leadSource, action: manage },
  async ({ input }) =>
    apiCall(leadFormsResponse, `/projects/${input.projectId}/integrations/${input.platform}/forms`),
);

export const readGoogleWebhook = defineAction(
  { input: z.object({ projectId: z.uuid() }), action: manage },
  async ({ input }) =>
    apiCall(googleWebhookResponse, `/projects/${input.projectId}/integrations/google/webhook`),
);

// L6: take a connection apart (Meta first). The api re-checks `integration.manage` and the client's own project, does it
// in one transaction and writes the one audit row. Leads and contacts are never touched.
export const disconnectIntegration = defineAction(
  { input: disconnectRequest, action: manage },
  async ({ input }) =>
    apiCall(
      disconnectResponse,
      `/projects/${input.projectId}/integrations/${input.platform}/disconnect`,
      {
        method: 'POST',
        body: {
          projectId: input.projectId,
          ...(input.platform === 'whatsapp' && input.numberId ? { numberId: input.numberId } : {}),
        },
      },
    ),
);
