'use client';

import { useProjectFormat } from '../../lib/i18n/use-project-format.ts';
import { isOutsideCurrentYear } from '../../lib/inbox/thread-days.ts';
import { useProject } from '../shell/project-context.tsx';

export function DaySeparator({ sampleTs }: { sampleTs: string }) {
  const format = useProjectFormat();
  const { timezone } = useProject();
  const label = isOutsideCurrentYear(sampleTs, timezone)
    ? format.date(sampleTs)
    : format.dayLabel(sampleTs);
  return (
    <div className="flex justify-center py-2">
      <span className="rounded-field bg-role-hover px-2.5 py-0.5 font-label text-label text-role-ink-muted">
        {label}
      </span>
    </div>
  );
}
