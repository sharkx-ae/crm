// Builds the Fastify app (backend API). server.ts listens; tests use app.inject() without a socket.
// Public routes (later specs): /webhooks/*, /oauth/*/callback, /forms/:key, /health.
// Every other route is called only by web (the BFF) with the internal token and the user's session (F1c),
// except the phone's /m/v1 group (M2): no internal token, a bearer session.
import Fastify, { type FastifyInstance } from 'fastify';
import type { ApiEnv } from './lib/env.ts';
import { reportError } from './lib/errors/index.ts';
import { httpPlugin, serverOptions } from './lib/http/plugin.ts';
import type { SessionResolver } from './lib/http/route.ts';
import type { enqueue } from './lib/queue/index.ts';
import { auditRoutes } from './modules/audit/index.ts';
import { authRoutes, resolveSession } from './modules/auth/index.ts';
import { automationRoutes } from './modules/automation/index.ts';
import { contactRoutes } from './modules/contacts/index.ts';
import { conversionRoutes } from './modules/conversion/index.ts';
import { csvRoutes } from './modules/integrations/csv/index.ts';
import { hubRoutes } from './modules/integrations/hub/index.ts';
import { websiteRoutes } from './modules/integrations/website/index.ts';
import { leadRoutes } from './modules/leads/index.ts';
import {
  mobileCsvImportRoutes,
  mobileIntegrationRoutes,
  mobileRoutes,
} from './modules/mobile/index.ts';
import { notificationRoutes } from './modules/notifications/index.ts';
import { pipelineRoutes } from './modules/pipeline/index.ts';
import { projectRoutes } from './modules/projects/index.ts';
import { reportRoutes } from './modules/reports/index.ts';
import { taskRoutes } from './modules/tasks/index.ts';
import { ticketRoutes } from './modules/tickets/index.ts';
import { tourRoutes } from './modules/tour/index.ts';
import { whatsappRoutes } from './modules/whatsapp/index.ts';
import { eventRoutes } from './routes/events.ts';
import { formRoutes } from './routes/forms.ts';
import { healthRoutes } from './routes/health.ts';
import { oauthRoutes } from './routes/oauth.ts';
import { googleWebhookRoutes } from './routes/webhooks/google.ts';
import { metaWebhookRoutes } from './routes/webhooks/meta.ts';
import { snapchatWebhookRoutes } from './routes/webhooks/snapchat.ts';
import { tiktokWebhookRoutes } from './routes/webhooks/tiktok.ts';

export type AppDeps = {
  resolveSession?: SessionResolver;
  onUnexpected?: (err: Error, route: string) => void;
  /** Tests swap the queue producer; production uses lib/queue. */
  enqueue?: typeof enqueue;
};

export async function buildApp(env: ApiEnv, deps: AppDeps = {}): Promise<FastifyInstance> {
  const app = Fastify(serverOptions(env));
  await app.register(httpPlugin, {
    env,
    resolveSession: deps.resolveSession ?? resolveSession,
    onUnexpected: deps.onUnexpected ?? reportUnexpected,
  });
  await app.register(healthRoutes, { env });
  await app.register(eventRoutes);
  await app.register(metaWebhookRoutes, { env, enqueue: deps.enqueue });
  await app.register(googleWebhookRoutes, { env, enqueue: deps.enqueue });
  await app.register(tiktokWebhookRoutes, { env, enqueue: deps.enqueue });
  await app.register(snapchatWebhookRoutes, { env, enqueue: deps.enqueue });
  await app.register(oauthRoutes, { env });
  await app.register(authRoutes, { env });
  await app.register(auditRoutes);
  await app.register(projectRoutes, { env });
  await app.register(automationRoutes);
  await app.register(leadRoutes);
  await app.register(conversionRoutes);
  await app.register(contactRoutes);
  await app.register(reportRoutes);
  await app.register(whatsappRoutes, { env, enqueue: deps.enqueue });
  await app.register(formRoutes, { env });
  await app.register(csvRoutes, { enqueue: deps.enqueue });
  await app.register(hubRoutes, { env });
  await app.register(websiteRoutes, { env });
  await app.register(notificationRoutes);
  await app.register(pipelineRoutes);
  await app.register(taskRoutes);
  await app.register(mobileRoutes, { devLogin: env.MOBILE_DEV_LOGIN, appUrl: env.APP_URL });
  await app.register(mobileIntegrationRoutes, { env });
  await app.register(mobileCsvImportRoutes, { enqueue: deps.enqueue });
  await app.register(ticketRoutes);
  await app.register(tourRoutes);
  return app;
}

/** Plan §6.7: an unexpected 500 goes to error_log and, rate-limited, to the alert inbox. Name only in the fingerprint. */
function reportUnexpected(err: Error, route: string): void {
  void reportError({
    source: 'api',
    fingerprint: `api:${route}:${err.name}`,
    message: `${err.name}: ${err.message}`, // redacted by reportError: database errors can echo values
    context: { route },
  });
}
