import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { formSnippetResponse, saveOriginsRequest } from '../../contracts/forms.ts';
import {
  connectionsQuery,
  connectionsResponse,
  disconnectResponse,
  hubPlatform,
  hubResponse,
  oauthCompleteRequest,
  oauthCompleteResponse,
  startConnectResponse,
} from '../../contracts/hub.ts';
import { waNumberDeleteCounts, waNumbersResponse } from '../../contracts/whatsapp.ts';
import type { ApiEnv } from '../../lib/env.ts';
import { AppError } from '../../lib/errors/index.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { hit, rateKey, rules } from '../../lib/rate-limit/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import {
  adapterByPlatform,
  configuredOf,
  connectConfigOf,
  disconnect,
  listConnections,
  listHub,
  oauthPlatforms,
  startConnect,
} from '../integrations/hub/index.ts';
import { rotateKey, saveOrigins } from '../integrations/website/index.ts';
import {
  deleteWhatsAppNumber,
  listWaNumbers,
  previewNumberDelete,
  waConfigOf,
} from '../whatsapp/index.ts';
import { mobileSetupRoutes } from './setup-routes.ts';

// M16 S1: the phone twins of the web's integrations hub (F14b, L6, R4) and WhatsApp number routes (R7). The same
// services, actions, schemas and audit declarations: nothing here decides anything. Choosing the account, forms and
// fields and the Google key (M16 S3) are in setup-routes.ts. Signing in (M16 S2, M20) is behind MOBILE_PLATFORM_CONNECT.
const projectParams = z.object({ projectId: z.uuid() });
const platformParams = projectParams.extend({ platform: hubPlatform });
const numberParams = projectParams.extend({ numberId: z.uuid() });
const disconnectBody = z.object({ projectId: z.uuid() }).extend({ numberId: z.uuid().optional() });
const startBody = z.object({ projectId: z.uuid() });
const oauthParams = z.object({ platform: z.enum(oauthPlatforms) });
// What the phone can always start: the website form and the CSV import (M16 S4, M18 S3). The sign-in connectors only when
// signing in from the app is switched on. WhatsApp is connected on a computer (M16 S5).
const PHONE_CONNECTABLE: readonly string[] = ['website', 'csv'];
const signsIn = (platform: string) => (oauthPlatforms as readonly string[]).includes(platform);
// M16 S2: while the setting is off, no sign-in is started or finished from a phone. Refused before anything is read,
// stored or sent to a platform.
const signInOff = () => new AppError('VALIDATION', { details: { reason: 'phone_sign_in_off' } });
const manage = (projectId: string) => ({ action: 'integration.manage' as const, projectId });

export const mobileIntegrationRoutes: FastifyPluginAsync<{ env: ApiEnv }> = async (
  app,
  { env },
) => {
  const cfg = connectConfigOf(env);
  const configured = configuredOf(cfg);
  const waCfg = waConfigOf(env);
  // The phone's copy of the settings: the state it signs and accepts is marked as a phone's (M16 S2).
  const phoneCfg = { ...cfg, stateChannel: 'mobile' as const };
  const signInOn = env.MOBILE_PLATFORM_CONNECT;

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/integrations',
      channel: 'mobile',
      access: 'session',
      params: projectParams,
      action: ({ params }) => manage(params.projectId),
      response: hubResponse,
    },
    async ({ params, session }) => ({
      ...(await listHub(session, params.projectId, configured)),
      ...(signInOn ? { phoneSignIn: true } : {}),
    }),
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/connections',
      channel: 'mobile',
      access: 'session',
      query: connectionsQuery,
      action: 'agency.read',
      response: connectionsResponse,
    },
    async ({ query, session }) => listConnections(session, query.attention, configured),
  );

  // L6, R4: remove the stored access and the chosen forms; every lead already received stays. WhatsApp needs `numberId`.
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/projects/:projectId/integrations/:platform/disconnect',
      channel: 'mobile',
      access: 'session',
      params: platformParams,
      body: disconnectBody,
      action: ({ params }) => manage(params.projectId),
      response: disconnectResponse,
      audit: 'one',
    },
    async ({ params, body, session, req }) => {
      if (body.projectId !== params.projectId) {
        throw new AppError('VALIDATION', { details: { path: 'projectId' } });
      }
      const log = { warn: (o: Record<string, unknown>, m: string) => req.log.warn(o, m) };
      return disconnect(session, params.projectId, params.platform, cfg, log, body.numberId);
    },
  );

  // F14b: start a connector. A sign-in started here carries a phone's state (M16 S2), see PHONE_CONNECTABLE.
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/projects/:projectId/integrations/:platform/connect',
      channel: 'mobile',
      access: 'session',
      params: platformParams,
      body: startBody,
      action: ({ params }) => manage(params.projectId),
      response: startConnectResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      if (body.projectId !== params.projectId) {
        throw new AppError('VALIDATION', { details: { path: 'projectId' } });
      }
      if (signsIn(params.platform)) {
        if (!signInOn) throw signInOff();
      } else if (!PHONE_CONNECTABLE.includes(params.platform)) {
        throw new AppError('VALIDATION', { details: { reason: 'phone' } });
      }
      return startConnect(session, params.projectId, params.platform, configured, phoneCfg);
    },
  );

  // M16 S2: the twin of routes/oauth.ts, with the same limit (web and phone share the count). It accepts only a phone's
  // state, and the web's route only a web one. A failure is a `reason`; the code and the state are never logged.
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/oauth/:platform/complete',
      channel: 'mobile',
      access: 'session',
      action: 'self', // the adapter checks integration.manage on the project named by the signed state
      params: oauthParams,
      body: oauthCompleteRequest,
      response: oauthCompleteResponse,
      audit: 'none',
    },
    async ({ params, body, session, req }) => {
      if (!signInOn) throw signInOff();
      const limit = await withSystem(null, (tx) =>
        hit(tx, rateKey('oauth_complete', session.userId), rules.oauthComplete),
      );
      if (!limit.allowed) {
        throw new AppError('RATE_LIMITED', { retryAfterSec: limit.retryAfterSec });
      }
      const log = { warn: (o: Record<string, unknown>, m: string) => req.log.warn(o, m) };
      const oauth = adapterByPlatform.get(params.platform)?.oauth;
      if (!oauth) throw new AppError('NOT_FOUND');
      return oauth.callback(phoneCfg, session, body, log);
    },
  );

  // F7: the site addresses that may send the form.
  defineRoute(
    app,
    {
      method: 'PUT',
      url: '/m/v1/projects/:projectId/forms/origins',
      channel: 'mobile',
      access: 'session',
      params: projectParams,
      body: saveOriginsRequest,
      action: ({ params }) => manage(params.projectId),
      response: formSnippetResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      if (body.projectId !== params.projectId) {
        throw new AppError('VALIDATION', { details: { path: 'projectId' } });
      }
      return saveOrigins(session, params.projectId, body.origins, env.APP_ENV);
    },
  );

  // F7: a new form key; the script on the site stops working until it is replaced.
  defineRoute(
    app,
    {
      method: 'POST',
      url: '/m/v1/projects/:projectId/forms/rotate',
      channel: 'mobile',
      access: 'session',
      params: projectParams,
      body: startBody,
      action: ({ params }) => manage(params.projectId),
      response: formSnippetResponse,
      audit: 'one',
    },
    async ({ params, body, session }) => {
      if (body.projectId !== params.projectId) {
        throw new AppError('VALIDATION', { details: { path: 'projectId' } });
      }
      return rotateKey(session, params.projectId);
    },
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/whatsapp/numbers',
      channel: 'mobile',
      access: 'session',
      params: projectParams,
      action: ({ params }) => manage(params.projectId),
      response: waNumbersResponse,
    },
    async ({ params, session }) => listWaNumbers(session, params.projectId, waCfg),
  );

  // R7 S2: what Delete would remove, for the confirmation. Staff only (the people go with the number).
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/projects/:projectId/whatsapp/numbers/:numberId/delete-counts',
      channel: 'mobile',
      access: 'session',
      params: numberParams,
      action: ({ params }) => ({ action: 'contact.delete' as const, projectId: params.projectId }),
      response: waNumberDeleteCounts,
    },
    async ({ params, session }) => previewNumberDelete(session, params.projectId, params.numberId),
  );

  defineRoute(
    app,
    {
      method: 'DELETE',
      url: '/m/v1/projects/:projectId/whatsapp/numbers/:numberId',
      channel: 'mobile',
      access: 'session',
      params: numberParams,
      action: ({ params }) => ({ action: 'contact.delete' as const, projectId: params.projectId }),
      response: waNumberDeleteCounts,
      audit: 'one',
    },
    async ({ params, session, req }) =>
      deleteWhatsAppNumber(session, params.projectId, params.numberId, cfg, {
        warn: (o, m) => req.log.warn(o, m),
      }),
  );
  await app.register(mobileSetupRoutes, { env }); // M16 S3
};
