import type { LeadDetail } from '../../contracts/leads.ts';
import type { Endpoints } from '../api/endpoints.ts';
import { contactStore } from '../data/contact-store.ts';
import { inboxStore } from '../data/inbox-store.ts';
import { leadStore } from '../data/lead-store.ts';
import { taskStore } from '../data/task-store.ts';

/**
 * A lead was saved (M24 S8): the open page shows it at once, Leads, Overview, Contacts, the chats, Pipeline and Tasks ask
 * again when they are next shown, and the lead is read once more for its new line of activity. Nothing is put into the
 * lists of another client project or session (`epoch`, as in `leadGone`).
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
  taskStore.leadEdited(id, lead.name);
  // A failure is left alone: the page already shows the new values, the activity comes at its next reading.
  void readAgain(api, id, projectId, epoch).catch(() => undefined);
}

async function readAgain(api: Endpoints, id: string, projectId: string, epoch: number) {
  for (;;) {
    const seen = leadStore.get(id);
    const detail = await api.lead(id, projectId);
    if (epoch !== leadStore.epoch()) return;
    // Marked, assigned or moved while this was on its way: this answer may be older than that, so ask again (as
    // lib/pipeline/move-lead.ts does).
    if (leadStore.get(id) === seen) return leadStore.set(id, detail);
  }
}
