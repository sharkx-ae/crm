import { leadStore } from '../data/lead-store.ts';
import { usersChanged } from '../data/signal.ts';
import { taskStore } from '../data/task-store.ts';
import type { WriteKind } from './write.ts';

/**
 * What must be asked for again after a change to a person (M13 S2). Someone who was removed or deleted leaves their leads
 * and tasks unassigned, so the lists that show an owner ask again too. Pipeline asks at every opening.
 */
export function afterUserChange(kind: WriteKind): void {
  usersChanged.bump();
  if (kind !== 'delete') return;
  leadStore.clear();
  taskStore.clear();
}
