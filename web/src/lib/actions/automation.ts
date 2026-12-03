'use server';

import { z } from 'zod';
import {
  automationSettingsResponse,
  saveAutomationSettingsRequest,
} from '../../contracts/automation.ts';
import { defineAction } from '../action.ts';
import { apiCall } from '../api/client.ts';

// The path carries the client. The api body is only the two settings.
const saveAutomationActionInput = saveAutomationSettingsRequest.extend({
  projectId: z.uuid(),
});

export const saveAutomation = defineAction(
  {
    input: saveAutomationActionInput,
    action: (i) => ({ action: 'automation.manage', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(automationSettingsResponse, `/projects/${input.projectId}/automation`, {
      method: 'PATCH',
      body: { roundRobin: input.roundRobin, firstReplyMinutes: input.firstReplyMinutes },
    }),
);
