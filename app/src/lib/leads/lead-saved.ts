import type { LeadDetail } from '../../contracts/leads.ts';
import type { Endpoints } from '../api/endpoints.ts';
import { contactStore } from '../data/contact-store.ts';
import { inboxStore } from '../data/inbox-store.ts';
import { leadStore } from '../data/lead-store.ts';

/**
 * A lead was saved (M24 S8): the open page shows it at once, Leads, Overview, Contacts, the chats and Pipeline ask again
 * when they are next shown, and the lead is read once more for its new line of activity. Nothing is put into the lists of
 * another client project or session (`epoch`, as in `leadGone`).
 */
export function leadSaved(
  api: Endpoints,
  id: string,
  projectId: string,
  lead: LeadDetail['lead'],
  epoch: number,
): void {
  contactStore.bump();
  inboxStore.bump();
  if (epoch !== leadStore.epoch()) return;
  leadStore.patch(id, lead);
  api.lead(id, projectId).then(
    (detail) => {
      if (epoch === leadStore.epoch()) leadStore.set(id, detail);
    },
    () => undefined, // the page already shows the new values; the activity comes at its next reading
  );
}
