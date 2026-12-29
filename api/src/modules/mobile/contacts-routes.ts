import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { okResponse } from '../../contracts/auth.ts';
import {
  contactProfile,
  contactsPage,
  contactsQuery,
  deleteContactRequest,
} from '../../contracts/contacts.ts';
import { projectScope } from '../../contracts/leads.ts';
import { defineRoute } from '../../lib/http/route.ts';
import { deleteContact, getContactProfile, listContacts } from '../contacts/index.ts';

// M15 S1. The phone twins of modules/contacts/routes.ts: the same services, actions, schemas and audit (parity test).
const idParams = z.object({ id: z.uuid() });

export const mobileContactRoutes: FastifyPluginAsync = async (app) => {
  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/contacts',
      channel: 'mobile',
      access: 'session',
      query: contactsQuery,
      action: ({ query }) => ({ action: 'contact.read', projectId: query.projectId }),
      response: contactsPage,
    },
    async ({ query, session }) => listContacts(session, query),
  );

  defineRoute(
    app,
    {
      method: 'GET',
      url: '/m/v1/contacts/:id',
      channel: 'mobile',
      access: 'session',
      params: idParams,
      query: projectScope,
      action: ({ query }) => ({ action: 'contact.read', projectId: query.projectId }),
      response: contactProfile,
    },
    async ({ params, query, session }) => getContactProfile(session, params.id, query.projectId),
  );

  defineRoute(
    app,
    {
      method: 'DELETE',
      url: '/m/v1/contacts/:id',
      channel: 'mobile',
      access: 'session',
      params: idParams,
      query: deleteContactRequest,
      action: ({ query }) => ({ action: 'contact.delete', projectId: query.projectId }),
      response: okResponse,
      audit: 'one',
    },
    async ({ params, query, session }) => deleteContact(session, params.id, query.projectId),
  );
};
