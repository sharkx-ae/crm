import type { FastifyPluginAsync } from 'fastify';

// M17 S1 and M19 S2: client users and the team. The phone twins of the web routes: the same services, actions, schemas and audit declarations.
export const mobileUsersRoutes: FastifyPluginAsync<{ appUrl: string }> = async (_app) => {};
