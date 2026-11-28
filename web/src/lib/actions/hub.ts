'use server';

import { z } from 'zod';
import { csvImportResponse, csvStartRequest } from '../../contracts/csv.ts';
import { formSnippetResponse, saveOriginsRequest } from '../../contracts/forms.ts';
import {
  type StartConnectResponse,
  startConnectRequest,
  startConnectResponse,
} from '../../contracts/hub.ts';
import { defineAction } from '../action.ts';
import { apiCall } from '../api/client.ts';

export const startConnect = defineAction(
  {
    input: startConnectRequest,
    action: (i) => ({ action: 'integration.manage', projectId: i.projectId }),
  },
  async ({ input }): Promise<StartConnectResponse> =>
    apiCall(
      startConnectResponse,
      `/projects/${input.projectId}/integrations/${input.platform}/connect`,
      { method: 'POST', body: { projectId: input.projectId } },
    ),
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
