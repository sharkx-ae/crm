'use client';

import { useTranslations } from 'next-intl';
import type { MouseEvent } from 'react';
import type { Me } from '../../contracts/auth.ts';
import { can } from '../../lib/constants.ts';
import { type LeadFilters, leadsApiParams } from '../../lib/leads-url.ts';
import { useSubmitGuard } from '../../lib/use-submit-guard.ts';
import { Button } from '../ui/button.tsx';
import { useToast } from '../ui/toast.tsx';

/**
 * The Leads page's one action (mockup secondary Export). The address carries the current filter and no limit, so
 * the file is the same set the table is showing. A failed download stays on the page and says why.
 */
export function ExportButton({
  me,
  projectId,
  filters,
}: {
  me: Me;
  projectId: string;
  filters: LeadFilters;
}) {
  const t = useTranslations('leads');
  const { toast } = useToast();
  const guard = useSubmitGuard();
  if (!can(me, 'lead.export', projectId)) return null;

  const href = `/api/export/leads?${leadsApiParams(projectId, filters, { withPaging: false })}`;

  const download = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    void guard(async () => {
      try {
        const res = await fetch(href);
        if (!res.ok) {
          const message = (await res.text().catch(() => '')).trim();
          toast(message || t('export.failed'), { tone: 'error' });
          return;
        }
        const blob = await res.blob();
        const named = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '');
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = named?.[1] ?? 'leads.csv';
        a.click();
        URL.revokeObjectURL(url);
      } catch {
        toast(t('export.failed'), { tone: 'error' });
      }
    });
  };

  return (
    <Button asChild variant="secondary" size="sm" icon="download">
      <a href={href} onClick={download}>
        {t('export.button')}
      </a>
    </Button>
  );
}
