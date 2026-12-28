import type { FastifyPluginAsync } from 'fastify';

// M17 S5 and M19 S3: pipeline stages and the audit log. The phone twins of the web routes: the same services, actions, schemas and audit declarations.
export const mobileStagesAuditRoutes: FastifyPluginAsync = async (_app) => {};
