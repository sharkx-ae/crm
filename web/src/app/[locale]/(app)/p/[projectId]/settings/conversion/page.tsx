import { getTranslations, setRequestLocale } from 'next-intl/server';
import {
  ConversionLog,
  STATE_FILTERS,
  type StateFilter,
} from '../../../../../../../components/settings/conversion-log.tsx';
import { ConversionMappings } from '../../../../../../../components/settings/conversion-mappings.tsx';
import { Card } from '../../../../../../../components/ui/card.tsx';
import { EmptyState } from '../../../../../../../components/ui/empty-state.tsx';
import { ApiError } from '../../../../../../../lib/api/error.ts';
import {
  getConversionEvents,
  getConversionMappings,
} from '../../../../../../../lib/data/conversion.ts';
import { guardRoute } from '../../../../../../../lib/nav/guard.ts';

// Client settings → Conversion feedback (F11a log, F11b mapping table; staff). A client user never reaches it: `guardRoute('settings')`
// is the in-shell not-found for any role without `project.update`, and the api route answers 403/404 anyway.
export default async function ConversionPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; projectId: string }>;
  searchParams: Promise<{ state?: string; cursor?: string }>;
}) {
  const { locale, projectId } = await params;
  setRequestLocale(locale);
  await guardRoute('settings', projectId);
  const q = await searchParams;
  const state: StateFilter = STATE_FILTERS.find((s) => s === q.state) ?? 'all';
  const cursor = typeof q.cursor === 'string' && q.cursor.length <= 200 ? q.cursor : undefined;
  try {
    const [mappings, page] = await Promise.all([
      getConversionMappings(projectId),
      getConversionEvents(projectId, { state: state === 'all' ? undefined : state, cursor }),
    ]);
    return (
      <div className="flex flex-col gap-6">
        <ConversionMappings projectId={projectId} initial={mappings.items} />
        <ConversionLog projectId={projectId} page={page} state={state} cursor={!!cursor} />
      </div>
    );
  } catch (err) {
    // 403/404 stay the framework's error path; anything else is an in-page error, not a blank screen.
    if (err instanceof ApiError && (err.status === 404 || err.status === 403)) throw err;
    const t = await getTranslations('conversion');
    return (
      <Card role="alert">
        <EmptyState title={t('errorTitle')} body={t('errorBody')} />
      </Card>
    );
  }
}
