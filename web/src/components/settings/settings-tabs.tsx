'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import { Link, usePathname } from '../../lib/i18n/navigation.ts';
import { SETTINGS_TABS } from '../../lib/settings/tabs.ts';
import { Icon } from '../ui/icons.tsx';

// Link tabs (the URL is the state, so each tab is a real page). Each has an icon; on a phone the row scrolls sideways
// with a fade at both edges and the current tab is brought into view on load.
export function SettingsTabs({ projectId }: { projectId: string }) {
  const t = useTranslations('projects.settings');
  const pathname = usePathname();
  const current = useRef<HTMLAnchorElement | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll again whenever the path (so the current tab) changes
  useEffect(() => {
    current.current?.scrollIntoView?.({ inline: 'center', block: 'nearest' });
  }, [pathname]);
  return (
    <nav
      aria-label={t('tabsLabel')}
      className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-role-line scrollbar-none [mask-image:linear-gradient(to_right,transparent,#000_16px,#000_calc(100%-16px),transparent)] md:[mask-image:none]"
    >
      {SETTINGS_TABS.map((tab) => {
        const href = `/p/${projectId}/settings/${tab.slug}`;
        const isCurrent = pathname === href;
        return (
          <Link
            key={tab.slug}
            ref={isCurrent ? current : undefined}
            href={href}
            aria-current={isCurrent ? 'page' : undefined}
            className="focus-ring -mb-px inline-flex min-h-11 flex-none items-center gap-2 whitespace-nowrap border-b-2 border-transparent px-3 font-label text-role-ink-muted no-underline hover:text-role-ink aria-[current=page]:border-role-accent aria-[current=page]:font-heading aria-[current=page]:text-role-ink"
          >
            <Icon name={tab.icon} size="sm" />
            {t(tab.labelKey)}
          </Link>
        );
      })}
    </nav>
  );
}
