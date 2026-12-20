import { getTranslations } from 'next-intl/server';
import { YanLogo } from '../brand/yan-logo.tsx';

// The top of the printed report (R14): the YAN CRM logo, the client, the date range, the filters in force and the day it
// was made. It is hidden on screen and shown by the print stylesheet (reports-print.css). The mark is the supplied
// artwork in Yan Indigo, for a white page.

export async function PrintHeader({
  client,
  from,
  to,
  filters,
  created,
}: {
  client: string;
  from: string;
  to: string;
  /** The filters in force, already worded ("Platform: Meta"); empty for none. */
  filters: readonly string[];
  created: string;
}) {
  const t = await getTranslations('reports.breakdown.export');
  const tBrand = await getTranslations('shell.brand');
  return (
    <header
      data-print-header
      className="hidden flex-col gap-2 border-role-line border-b pb-4 print:flex"
    >
      <YanLogo tone="indigo" width={140} label={tBrand('logoAlt')} />
      <h1 className="m-0 font-heading text-[22px]">{t('printTitle', { client })}</h1>
      <p className="m-0 text-body">{t('printRange', { from, to })}</p>
      <p className="m-0 text-label text-role-ink-muted">
        {filters.length > 0 ? t('printFilters', { list: filters.join(', ') }) : t('printNoFilters')}
        {' · '}
        {t('printCreated', { date: created })}
      </p>
    </header>
  );
}
