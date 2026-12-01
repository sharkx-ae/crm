'use client';

import { useState } from 'react';
import type { Task } from '../../contracts/tasks.ts';

// What the server page last sent, plus what this person has just done. A task they create, edit or finish shows at once,
// from the answer to their own action; the page refresh that follows brings the same task and the overlay steps aside.
// An entry is dropped when the server's copy has caught up with it (a created task is in the list, an edited one reads
// the same), so a stale refresh arriving first never hides the change.
const same = (a: Task, b: Task) =>
  a.title === b.title &&
  a.dueAt === b.dueAt &&
  a.doneAt === b.doneAt &&
  a.assigneeId === b.assigneeId &&
  a.overdue === b.overdue;

export function useTaskOverlay(
  tasks: readonly Task[],
  /** Which tasks belong in this list (the open tab drops a finished task, the done tab shows only finished ones). */
  keep: (task: Task) => boolean = () => true,
) {
  const [added, setAdded] = useState<Task[]>([]);
  const [changed, setChanged] = useState<Record<string, Task>>({});

  const ids = new Set(tasks.map((t) => t.id));
  const fresh = added.filter((t) => !ids.has(t.id));
  const merged = [...fresh, ...tasks]
    .map((t) => {
      const mine = changed[t.id];
      return mine && !same(mine, t) ? mine : t;
    })
    .filter(keep);

  return {
    tasks: merged,
    /** A task the person just created. */
    created: (task: Task) => setAdded((list) => [task, ...list.filter((t) => t.id !== task.id)]),
    /** A task the person just edited or finished. */
    updated: (task: Task) => setChanged((map) => ({ ...map, [task.id]: task })),
  };
}
