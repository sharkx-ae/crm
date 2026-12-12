'use client';

import { useTranslations } from 'next-intl';
import { Link, usePathname } from '../../lib/i18n/navigation.ts';
import { SETTINGS_TABS } from '../../lib/settings/tabs.ts';

// Link tabs (the URL is the state, so each tab is a real page). Underlined text, the current one in red (mockup).
export function SettingsTabs({ projectId }: { projectId: string }) {
  const t = useTranslations('projects.settings');
  const pathname = usePathname();
  return (
    <nav
      aria-label={t('tabsLabel')}
      className="flex gap-6 overflow-x-auto overflow-y-hidden border-b border-role-line scrollbar-none"
    >
      {SETTINGS_TABS.map((tab) => {
        const href = `/p/${projectId}/settings/${tab.slug}`;
        const current = pathname === href;
        return (
          <Link
            key={tab.slug}
            href={href}
            aria-current={current ? 'page' : undefined}
            className="focus-ring -mb-px whitespace-nowrap border-b-2 border-transparent py-2.5 font-label text-role-ink-muted no-underline hover:text-role-ink aria-[current=page]:border-role-accent aria-[current=page]:font-heading aria-[current=page]:text-role-ink"
          >
            {t(tab.labelKey)}
          </Link>
        );
      })}
    </nav>
  );
}
