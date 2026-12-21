'use client';

import { useTranslations } from 'next-intl';
import { useSubmitGuard } from '../../lib/use-submit-guard.ts';
import { Button } from '../ui/button.tsx';
import { Menu, MenuItem } from '../ui/menu.tsx';
import { useToast } from '../ui/toast.tsx';

// The Export menu of Reports (R14). It is the view's one primary button. "Download PDF" opens the browser's print
// dialog on the print layout (reports-print.css), where the person picks "Save as PDF": no PDF library and no server
// work. "Download CSV" fetches the same rows as the visible table. A role sees the same data in both.

/** The page title is the suggested file name of a saved PDF, so it carries the report's name while the dialog is open. */
export function printAs(fileName: string, print: () => void = () => window.print()): void {
  const before = document.title;
  document.title = fileName;
  const restore = () => {
    document.title = before;
    window.removeEventListener('afterprint', restore);
  };
  window.addEventListener('afterprint', restore);
  print();
  // Some browsers do not fire `afterprint` for a cancelled dialog in the same tick: put the title back afterwards.
  window.setTimeout(restore, 1000);
}

export function ExportMenu({
  csvQuery,
  fileName,
}: {
  /** The address query of the visible report (project, range, filters, table), for the CSV route. */
  csvQuery: string;
  /** The PDF's name without the extension: `<client-slug>-report-<from>-<to>`. */
  fileName: string;
}) {
  const t = useTranslations('reports.breakdown.export');
  const { toast } = useToast();
  const guard = useSubmitGuard();

  const downloadCsv = () => {
    void guard(async () => {
      try {
        const res = await fetch(`/api/export/reports?${csvQuery}`);
        if (!res.ok) {
          const message = (await res.text().catch(() => '')).trim();
          toast(message || t('failed'), { tone: 'error' });
          return;
        }
        const blob = await res.blob();
        const named = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '');
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = named?.[1] ?? `${fileName}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      } catch {
        toast(t('failed'), { tone: 'error' });
      }
    });
  };

  return (
    <Menu
      label={t('title')}
      trigger={
        <Button variant="primary" icon="download" className="min-h-11 rail:min-h-10">
          {t('title')}
        </Button>
      }
    >
      {/* Let the menu close first, so it is not part of the printed page. */}
      <MenuItem onSelect={() => window.setTimeout(() => printAs(fileName), 120)}>
        {t('pdf')}
      </MenuItem>
      <MenuItem onSelect={downloadCsv}>{t('csv')}</MenuItem>
    </Menu>
  );
}
