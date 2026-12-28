import { useSyncExternalStore } from 'react';
import type { Stage } from '../../contracts/pipeline.ts';

// The pipeline stage whose sheet is open, with the list it stands in (M17 S5). In memory only; emptied when the client project changes and at sign-out (store-registry.ts).
export type StageTarget = { projectId: string; stage: Stage; stages: readonly Stage[] };
type Listener = () => void;
const listeners = new Set<Listener>();
let target: StageTarget | null = null;
const emit = () => {
  for (const l of listeners) l();
};

export const stageStore = {
  set(next: StageTarget | null) {
    target = next;
    emit();
  },
  get: () => target,
  clear() {
    target = null;
    emit();
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const useStageStore = () => useSyncExternalStore(stageStore.subscribe, () => target);
