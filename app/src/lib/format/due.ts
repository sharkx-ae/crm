import { t } from '../i18n/index.ts';
import { dayIn } from './day-range.ts';

export type TaskGroup = 'overdue' | 'today' | 'later' | 'noDue';

const clock = (iso: string, timeZone: string): string => {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso.slice(11, 16);
  }
};

/** Which list a task belongs in, by the client project's own calendar (a task due at 23:30 there is "today" there). */
export function taskGroup(
  task: { dueAt: string | null; overdue: boolean },
  timeZone: string,
  now: Date = new Date(),
): TaskGroup {
  if (!task.dueAt) return 'noDue';
  if (task.overdue) return 'overdue';
  return dayIn(timeZone, new Date(task.dueAt)) === dayIn(timeZone, now) ? 'today' : 'later';
}

/** "Today 17:00", "Tomorrow 09:30", "Yesterday 18:00", else "14 Dec, 09:30", all in the client project's zone. */
export function dueLabel(dueAt: string, timeZone: string, now: Date = new Date()): string {
  const time = clock(dueAt, timeZone);
  const day = dayIn(timeZone, new Date(dueAt));
  const today = dayIn(timeZone, now);
  if (day === today) return t('tasks.due.today', { time });
  if (day === dayIn(timeZone, new Date(now.getTime() + 86_400_000)))
    return t('tasks.due.tomorrow', { time });
  if (day === dayIn(timeZone, new Date(now.getTime() - 86_400_000)))
    return t('tasks.due.yesterday', { time });
  try {
    const date = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      day: 'numeric',
      month: 'short',
    }).format(new Date(dueAt));
    return `${date}, ${time}`;
  } catch {
    return `${day}, ${time}`;
  }
}
