import { setRequestLocale } from 'next-intl/server';
import { redirect } from '../../../../../../../lib/i18n/navigation.ts';
import { guardRoute } from '../../../../../../../lib/nav/guard.ts';
import { SETTINGS_TABS } from '../../../../../../../lib/settings/tabs.ts';

// Automation (F12) is hidden. A bookmark of this URL lands on the first settings tab.
// A client still gets the in-shell not-found page from guardRoute.
export default async function AutomationPage({
  params,
}: {
  params: Promise<{ locale: string; projectId: string }>;
}) {
  const { locale, projectId } = await params;
  setRequestLocale(locale);
  await guardRoute('settings', projectId);
  const tab = SETTINGS_TABS[0].slug;
  redirect({ href: `/p/${projectId}/settings/${tab}`, locale });
}
