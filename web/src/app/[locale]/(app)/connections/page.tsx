import { setRequestLocale } from 'next-intl/server';
import { ScopedMessages } from '../../../../components/i18n/scoped-messages.tsx';
import { ConnectionsScreen } from '../../../../components/integrations/connections-screen.tsx';
import { getConnections } from '../../../../lib/data/hub.ts';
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
  // Always the whole list: the tab counts, the filters and the paging all work on it in the browser.
  const data = await getConnections('all');
  return (
    <ScopedMessages modules={['integrations']}>
      <div className="relative min-h-[24rem] flex-1">
        <div className="absolute inset-0 flex flex-col">
          <ConnectionsScreen rows={data.rows} showingAll={attention === 'all'} />
        </div>
      </div>
    </ScopedMessages>
  );
}
