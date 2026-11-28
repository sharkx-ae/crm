import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ConnectionsTable } from '../../../../components/integrations/connections-table.tsx';
import { getConnections } from '../../../../lib/data/hub.ts';
import { Link } from '../../../../lib/i18n/navigation.ts';
import { guardRoute } from '../../../../lib/nav/guard.ts';

export default async function ConnectionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ attention?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  await guardRoute('connections');
  const { attention } = await searchParams;
  const showingAll = attention === 'all';
  const data = await getConnections(showingAll ? 'all' : 'needs');
  const t = await getTranslations('integrations.connections');

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex gap-4 font-label">
        <Link
          href="/connections"
          aria-current={showingAll ? undefined : 'page'}
          className="text-sx-black"
        >
          {t('needs')}
        </Link>
        <Link
          href="/connections?attention=all"
          aria-current={showingAll ? 'page' : undefined}
          className="text-sx-black"
        >
          {t('all')}
        </Link>
      </div>
      <ConnectionsTable rows={data.rows} showingAll={showingAll} />
    </div>
  );
}
