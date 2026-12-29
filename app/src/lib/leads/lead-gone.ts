import { contactStore } from '../data/contact-store.ts';
import { inboxStore } from '../data/inbox-store.ts';
import { leadStore } from '../data/lead-store.ts';
import { pipelineStore } from '../data/pipeline-store.ts';
import { taskStore } from '../data/task-store.ts';

/**
 * A lead is no longer there (M24 S8), deleted here or by someone else: its page closes, and every list and count that
 * could show it asks again. Its tasks went with it. `epoch` is `leadStore.epoch()` from before the call: after a change
 * of client project or a sign-out meanwhile, the lists were emptied already and nothing of the new ones is touched.
 */
export function leadGone(id: string, epoch: number): void {
  const same = epoch === leadStore.epoch();
  leadStore.deleted(id);
  if (!same) return;
  contactStore.bump();
  inboxStore.bump();
  taskStore.clear();
  // Pipeline asks at every opening, but shows the board it still holds until the answer: this lets go of that board only.
  pipelineStore.open('');
}
