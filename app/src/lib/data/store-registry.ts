import { faviconCache } from '../clients/favicon.ts';
import { toastBus } from '../ui/toast-bus.ts';
import { appointmentStore } from './appointment-store.ts';
import { auditStore } from './audit-store.ts';
import { contactStore } from './contact-store.ts';
import { hoursStore } from './hours-store.ts';
import { inboxStore } from './inbox-store.ts';
import { integrationsStore } from './integrations-store.ts';
import { leadStore } from './lead-store.ts';
import { numberFilter } from './number-filter.ts';
import { pipelineStore } from './pipeline-store.ts';
import { reportsStore } from './reports-store.ts';
import { stageStore } from './stage-store.ts';
import { taskStore } from './task-store.ts';
import { ticketStore } from './ticket-store.ts';
import { updatedStore } from './updated-store.ts';
import { userStore } from './user-store.ts';

// The one list of what the app keeps in memory and empties (M23-11). A new store is added here and nowhere else: sign-out
// and a change of client project both read this list, and `store-registry.test.ts` fails for a store with a `clear` that
// is on neither this list nor the short "emptied through another store" list in the test.

type Emptiable = { name: string; clear: () => void };

/** Emptied at a change of client project, and (with the favicons) at sign-out. */
const PROJECT_STORES: readonly Emptiable[] = [
  { name: 'leadStore', clear: () => leadStore.clear() },
  { name: 'inboxStore', clear: () => inboxStore.clear() }, // also the picture cache
  { name: 'taskStore', clear: () => taskStore.clear() },
  { name: 'ticketStore', clear: () => ticketStore.clear() },
  { name: 'numberFilter', clear: () => numberFilter.clear() },
  { name: 'contactStore', clear: () => contactStore.clear() },
  { name: 'reportsStore', clear: () => reportsStore.clear() },
  { name: 'pipelineStore', clear: () => pipelineStore.clear() },
  { name: 'userStore', clear: () => userStore.clear() },
  { name: 'stageStore', clear: () => stageStore.clear() },
  { name: 'hoursStore', clear: () => hoursStore.clear() },
  { name: 'appointmentStore', clear: () => appointmentStore.clear() },
  { name: 'auditStore', clear: () => auditStore.clear() },
  // Also the half-edited field mapping. The Connections tab and filters stay (about every client project): they go at sign-out.
  { name: 'integrationsStore', clear: () => integrationsStore.forProjectChange() },
];

/** Only at sign-out: one icon per client project, kept on purpose when the client project changes. */
const SIGN_OUT_ONLY: readonly Emptiable[] = [
  { name: 'faviconCache', clear: () => faviconCache.clear() },
  { name: 'integrationsChoices', clear: () => integrationsStore.clear() }, // the Connections tab and filters
  { name: 'updatedStore', clear: () => updatedStore.clear() }, // a time per client project, for Settings
];

export const projectStoreNames = (): string[] => PROJECT_STORES.map((s) => s.name);
export const signOutStoreNames = (): string[] =>
  [...SIGN_OUT_ONLY, ...PROJECT_STORES].map((s) => s.name);

/** Another client project: nothing of the old one may stay in memory on any tab (M10 S8). */
export function clearForProjectChange(): void {
  for (const s of PROJECT_STORES) s.clear();
}

/** Sign-out, or a session that ended by itself: everything held in memory goes (M0 decision 5). */
export function clearForSignOut(): void {
  for (const s of SIGN_OUT_ONLY) s.clear();
  clearForProjectChange();
  toastBus.clear(); // a message on screen can name a client project (M23-15)
}
