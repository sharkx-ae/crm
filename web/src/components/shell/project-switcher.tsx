'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { faviconSrc } from '../../lib/favicon.ts';
import { Link } from '../../lib/i18n/navigation.ts';
import { Avatar } from '../ui/avatar.tsx';
import { UserText } from '../ui/bidi.tsx';
import { Icon } from '../ui/icons.tsx';
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '../ui/menu.tsx';
import { useShell } from './shell-context.tsx';

// The list shows this many clients, then "See 5 more" each time, so an agency with 40 clients keeps a short menu.
const STEP = 5;

/** Staff only: jump between clients, or back to the agency workspace ("All clients"). */
export function ProjectSwitcher({ projectId }: { projectId: string | null }) {
  const t = useTranslations('shell.switcher');
  const { me, options } = useShell();
  const current = options.find((o) => o.id === projectId) ?? null;
  const [shown, setShown] = useState(STEP);
  const remaining = options.length - shown;

  return (
    <Menu
      align="start"
      label={t('label')}
      trigger={
        <button
          type="button"
          data-tour="topbar.switcher"
          className="focus-ring flex h-10 max-w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-field ps-2 pe-2 text-start transition-colors duration-150 hover:bg-role-hover"
        >
          {current ? (
            <Avatar
              name={current.name}
              shape="square"
              color={current.color}
              src={faviconSrc(current)}
            />
          ) : (
            <Icon name="grid" />
          )}
          <span className="min-w-0 truncate font-label text-role-ink">
            {current ? <UserText>{current.name}</UserText> : t('agencyWorkspace')}
          </span>
          <Icon name="down" size="sm" className="flex-none text-role-ink-muted" />
        </button>
      }
    >
      <MenuLabel>{t('label')}</MenuLabel>
      <MenuItem asChild>
        <Link href="/clients">
          <Icon name="grid" size="sm" />
          {t('allClients')}
        </Link>
      </MenuItem>
      <MenuSeparator />
      {options.length === 0 ? (
        <>
          <MenuItem disabled>{t('noClients')}</MenuItem>
          {me.role === 'super_admin' ? (
            <MenuItem asChild>
              <Link href="/clients?new=1">
                <Icon name="plus" size="sm" />
                {t('addClient')}
              </Link>
            </MenuItem>
          ) : null}
        </>
      ) : (
        <>
          {options.slice(0, shown).map((o) => (
            <MenuItem key={o.id} asChild>
              <Link
                href={`/p/${o.id}/overview`}
                aria-current={o.id === projectId ? 'true' : undefined}
              >
                <Avatar
                  name={o.name}
                  shape="square"
                  size="sm"
                  color={o.color}
                  src={faviconSrc(o)}
                />
                <UserText>{o.name}</UserText>
              </Link>
            </MenuItem>
          ))}
          {remaining > 0 ? (
            <MenuItem
              // Keeps the menu open: it reveals the next five.
              onSelect={(e) => {
                e.preventDefault();
                setShown((n) => n + STEP);
              }}
              className="text-role-ink-muted"
            >
              <Icon name="down" size="sm" />
              {t('seeMore', { n: Math.min(STEP, remaining) })}
            </MenuItem>
          ) : null}
        </>
      )}
    </Menu>
  );
}

/** Client users have no switcher: a fixed block with their own client. */
export function ClientBlock() {
  const t = useTranslations('shell.switcher');
  const { options } = useShell();
  const own = options[0];
  if (!own) return null;
  return (
    <div className="flex min-w-0 items-center gap-2 ps-1 rail:gap-2.5 rail:ps-2">
      <Avatar name={own.name} shape="square" color={own.color} src={faviconSrc(own)} />
      <div className="min-w-0 leading-tight">
        <p className="truncate font-label text-role-ink">
          <UserText>{own.name}</UserText>
        </p>
        {/* Subtitle only from 900px: on a phone the name needs the width. */}
        <p className="hidden truncate text-label text-role-ink-muted rail:block">
          {t('clientDashboard')}
        </p>
      </div>
    </div>
  );
}
