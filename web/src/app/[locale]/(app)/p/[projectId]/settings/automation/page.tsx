import { setRequestLocale } from 'next-intl/server';
import { AutomationForm } from '../../../../../../../components/settings/automation-form.tsx';
import { RulesCard } from '../../../../../../../components/settings/rules-card.tsx';
import { getAutomation, getAutomationRules } from '../../../../../../../lib/data/automation.ts';
import { getStages } from '../../../../../../../lib/data/pipeline.ts';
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
  const [settings, rules, stages] = await Promise.all([
    getAutomation(projectId),
    getAutomationRules(projectId),
    getStages(projectId),
  ]);
  return (
    <div className="flex flex-col gap-4">
      <AutomationForm projectId={projectId} initial={settings} />
      <RulesCard projectId={projectId} rules={rules.rules} stages={stages.stages} />
    </div>
  );
}
