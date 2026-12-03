import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  automationSettingsResponse,
  saveAutomationSettingsRequest,
} from '../../contracts/automation.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { getAutomationSettings, saveAutomationSettings } from './service.ts';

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
};
