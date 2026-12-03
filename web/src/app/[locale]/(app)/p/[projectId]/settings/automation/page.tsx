import { setRequestLocale } from 'next-intl/server';
import { AutomationForm } from '../../../../../../../components/settings/automation-form.tsx';
import { getAutomation } from '../../../../../../../lib/data/automation.ts';
import { guardRoute } from '../../../../../../../lib/nav/guard.ts';

// Client settings → Automation (F12, staff). A client never reaches it: guardRoute('settings').
export default async function AutomationPage({
  params,
}: {
  params: Promise<{ locale: string; projectId: string }>;
}) {
  const { locale, projectId } = await params;
  setRequestLocale(locale);
  await guardRoute('settings', projectId);
  const settings = await getAutomation(projectId);
  return <AutomationForm projectId={projectId} initial={settings} />;
}
