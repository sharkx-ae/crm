'use client';

import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { cx } from '../../lib/cx.ts';
import { Link } from '../../lib/i18n/navigation.ts';
import { visibleNav } from '../../lib/nav/config.ts';
import { routePath } from '../../lib/nav/routes.ts';
import { savedView, saveView } from '../../lib/saved-views.ts';
import { ThemedLogo } from '../brand/themed-logo.tsx';
import { Icon } from '../ui/icons.tsx';
import { useShell } from './shell-context.tsx';

// Shown on a wide hover screen only while the rail is collapsed; the open rail (hover, focus, or the
// off-canvas drawer on narrow and touch screens) shows the labels and the wordmark.
const REVEAL =
  'desk:opacity-0 desk:transition-opacity desk:group-hover/rail:opacity-100 desk:group-focus-within/rail:opacity-100';

/**
 * The icon rail at the inline start. Wide screens with hover: 72px of icons that opens to 248px on hover or focus
 * and pushes the page (the parent pads by the same width). Narrow or touch: an off-canvas drawer the topbar opens.
 */
export function Rail({
  id,
  open,
  pathname,
  projectId,
}: {
  id: string;
  open: boolean;
  pathname: string;
  projectId: string | null;
}) {
  const t = useTranslations('shell');
  const { me } = useShell();
  const area = projectId ? 'project' : 'agency';
  const groups = useMemo(() => visibleNav(me.role, area), [me.role, area]);
  const search = useSearchParams().toString();
  // Each screen's last filters, so a link here reopens the screen as it was left. Read after mount: the server has none.
  const [views, setViews] = useState<Record<string, string>>({});
  useEffect(() => {
    const hrefs = groups.flatMap((g) =>
      g.items.map((i) => routePath(i.key, projectId ?? undefined)),
    );
    // A screen is remembered while it is open (its address is the filter); a link to it carries what was saved.
    if (hrefs.includes(pathname)) saveView(pathname, search);
    setViews(Object.fromEntries(hrefs.map((h) => [h, savedView(h)])));
  }, [pathname, search, groups, projectId]);

  return (
    <aside
      id={id}
      data-open={open}
      className={cx(
        'group/rail fixed inset-y-0 start-0 z-90 flex w-(--side-w) flex-col overflow-hidden border-e border-role-line bg-role-panel transition-[width,translate,visibility] duration-150',
        // Closed drawer: off screen AND invisible, so its links leave the tab order and the accessibility tree.
        // Visibility is delayed only on close (slide out first); on open it flips at once so focus can move in.
        'invisible -translate-x-full rtl:translate-x-full data-[open=true]:visible data-[open=true]:transition-[width,translate] data-[open=true]:translate-x-0 rtl:data-[open=true]:translate-x-0',
        'desk:visible desk:w-(--rail-w) desk:translate-x-0 rtl:desk:translate-x-0 desk:hover:w-(--side-w) desk:focus-within:w-(--side-w)',
      )}
    >
      {/* 72px brand row (decision R3 §7.3: a lockup of at least 96 px wide needs its 2X clear space, about 12 px above and
          below). The collapsed 72px rail shows the monogram Y centred (20 + 32 + 20); the open rail shows the 104px lockup.
          Only one of the two is ever displayed: the monogram is never paired with the wordmark. */}
      <div className="flex h-(--brand-h) flex-none items-center border-role-line border-b ps-5">
        <ThemedLogo
          variant="monogram"
          width={32}
          label={t('brand.logoAlt')}
          className="hidden desk:block desk:group-hover/rail:hidden desk:group-focus-within/rail:hidden"
        />
        <ThemedLogo
          width={104}
          label={t('brand.logoAlt')}
          className="block desk:hidden desk:group-hover/rail:block desk:group-focus-within/rail:block"
        />
      </div>
      {/* The nav still scrolls when it is taller than the screen, but no scrollbar is drawn. overflow-x-hidden stops the
          collapsed 72px rail showing a sideways bar for its no-wrap labels. */}
      <nav
        aria-label={t('nav.label')}
        className="flex-1 overflow-y-auto overflow-x-hidden px-3 pb-4 scrollbar-none"
      >
        {groups.map((g) => (
          <div key={g.labelKey ?? 'items'} className="mt-3">
            {g.labelKey ? (
              <p
                data-tour-label
                className={cx(
                  'mb-1 ps-3 font-label text-label whitespace-nowrap text-role-ink-muted',
                  REVEAL,
                )}
              >
                {t(g.labelKey)}
              </p>
            ) : null}
            <ul className="flex flex-col gap-0.5">
              {g.items.map((item) => {
                const href = routePath(item.key, projectId ?? undefined);
                const current = pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <li key={item.key}>
                    <Link
                      href={`${href}${views[href] ?? ''}`}
                      aria-current={current ? 'page' : undefined}
                      data-tour={`rail.${item.key}`}
                      className="focus-ring flex h-10 items-center gap-3 rounded-field ps-3 pe-3 font-label whitespace-nowrap text-role-ink no-underline transition-colors duration-150 hover:bg-role-hover aria-[current=page]:bg-role-accent-soft aria-[current=page]:*:[svg]:text-role-accent"
                    >
                      <Icon name={item.icon} className="flex-none" />
                      <span data-tour-label className={REVEAL}>
                        {t(item.labelKey)}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <p
        className={cx(
          'yan-label flex-none whitespace-nowrap px-5 pb-4 text-[11px] text-role-ink-muted',
          REVEAL,
        )}
      >
        {t('brand.poweredBy')}
      </p>
    </aside>
  );
}
