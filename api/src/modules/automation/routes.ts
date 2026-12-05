import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  automationRule,
  automationRulesResponse,
  automationSettingsResponse,
  createAutomationRuleRequest,
  patchAutomationRuleRequest,
  saveAutomationSettingsRequest,
} from '../../contracts/automation.ts';
import { defineRoute } from '../../lib/http/route.ts';
import {
  createAutomationRule,
  getAutomationSettings,
  listAutomationRules,
  saveAutomationSettings,
  updateAutomationRule,
} from './service.ts';

// Settings → Automation (F12). Staff only: `automation.manage`. A client on its own project is 403;
// a client naming another project is 404.
export const automationRoutes = async (app: FastifyInstance): Promise<void> => {
  const params = z.object({ projectId: z.uuid() });

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects/:projectId/automation',
      access: 'session',
      params,
      action: ({ params }) => ({ action: 'automation.manage', projectId: params.projectId }),
      response: automationSettingsResponse,
    },
    async ({ params, session }) => getAutomationSettings(session, params.projectId),
  );

  defineRoute(
    app,
    {
      method: 'PATCH',
      url: '/projects/:projectId/automation',
      access: 'session',
      params,
      body: saveAutomationSettingsRequest,
      action: ({ params }) => ({ action: 'automation.manage', projectId: params.projectId }),
      response: automationSettingsResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => saveAutomationSettings(session, params.projectId, body),
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/projects/:projectId/automation/rules',
      access: 'session',
      params,
      action: ({ params }) => ({ action: 'automation.manage', projectId: params.projectId }),
      response: automationRulesResponse,
    },
    async ({ params, session }) => listAutomationRules(session, params.projectId),
  );

  defineRoute(
    app,
    {
      method: 'POST',
      url: '/projects/:projectId/automation/rules',
      access: 'session',
      params,
      body: createAutomationRuleRequest,
      action: ({ params }) => ({ action: 'automation.manage', projectId: params.projectId }),
      response: automationRule,
      audit: 'one',
    },
    async ({ params, body, session }) => createAutomationRule(session, params.projectId, body),
  );

  defineRoute(
    app,
    {
      method: 'PATCH',
      url: '/projects/:projectId/automation/rules/:ruleId',
      access: 'session',
      params: params.extend({ ruleId: z.uuid() }),
      body: patchAutomationRuleRequest,
      action: ({ params }) => ({ action: 'automation.manage', projectId: params.projectId }),
      response: automationRule,
      audit: 'one',
    },
    async ({ params, body, session }) =>
      updateAutomationRule(session, params.projectId, params.ruleId, body),
  );
};
