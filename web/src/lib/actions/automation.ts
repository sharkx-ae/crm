'use server';

import { z } from 'zod';
import {
  automationRule,
  automationSettingsResponse,
  createAutomationRuleRequest,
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

const createRuleActionInput = z.object({ projectId: z.uuid() }).and(createAutomationRuleRequest);

export const createAutomationRule = defineAction(
  {
    input: createRuleActionInput,
    action: (i) => ({ action: 'automation.manage', projectId: i.projectId }),
  },
  async ({ input }) => {
    const { projectId, ...body } = input;
    return apiCall(automationRule, `/projects/${projectId}/automation/rules`, {
      method: 'POST',
      body,
    });
  },
);

const toggleRuleActionInput = z.object({
  projectId: z.uuid(),
  ruleId: z.uuid(),
  enabled: z.boolean(),
});

export const setAutomationRuleEnabled = defineAction(
  {
    input: toggleRuleActionInput,
    action: (i) => ({ action: 'automation.manage', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(automationRule, `/projects/${input.projectId}/automation/rules/${input.ruleId}`, {
      method: 'PATCH',
      body: { enabled: input.enabled },
    }),
);
