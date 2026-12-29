import { contactStore } from '../data/contact-store.ts';
import { inboxStore } from '../data/inbox-store.ts';
import { leadStore } from '../data/lead-store.ts';
import { pipelineStore } from '../data/pipeline-store.ts';
import { taskStore } from '../data/task-store.ts';

/**
 * A person is no longer there, deleted here or by someone else. Their leads, chats and tasks went with them, so every list
 * that could show one asks again (M15 S4).
 */
export function personGone(id: string): void {
  contactStore.deleted(id);
  leadStore.clear();
  inboxStore.clear();
  taskStore.clear();
  // Pipeline asks at every opening, but shows the board it still holds until the answer: this lets go of that board only.
  pipelineStore.open('');
}
