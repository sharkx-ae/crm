import type { FastifyPluginAsync } from 'fastify';
import type { ApiEnv } from '../../lib/env.ts';

// M16 S3: the account, the forms, the fields and the Google link and key. The phone twins of the web routes: the same services, actions, schemas and audit declarations.
export const mobileSetupRoutes: FastifyPluginAsync<{ env: ApiEnv }> = async (_app) => {};
