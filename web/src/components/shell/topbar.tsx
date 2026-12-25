'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useTransition } from 'react';
import type { Locale } from '../../contracts/common.ts';
import { logout, updateMe } from '../../lib/actions/auth.ts';
import { usePathname, useRouter } from '../../lib/i18n/navigation.ts';
import { MULTI_LANGUAGE, routing } from '../../lib/i18n/routing.ts';
import { clearSavedViews } from '../../lib/saved-views.ts';
import { otherTheme } from '../../lib/theme.ts';
import { useTour } from '../tour/tour-provider.tsx';
import { Avatar } from '../ui/avatar.tsx';
import { UserText } from '../ui/bidi.tsx';
import { IconButton } from '../ui/button.tsx';
import { Icon } from '../ui/icons.tsx';
import { Menu, MenuItem, MenuLabel } from '../ui/menu.tsx';
import { useToast } from '../ui/toast.tsx';
import { Bell } from './bell.tsx';
import { ClientBlock, ProjectSwitcher } from './project-switcher.tsx';
import { useShell } from './shell-context.tsx';
import { useTheme } from './theme-provider.tsx';

/** EN / العربية / FR. Saves the choice on the user, then reloads the same page in that language. */
export function LanguageMenu() {
  const t = useTranslations('shell.language');
  const tErr = useTranslations('errors');
  const { toast } = useToast();
  const active = useLocale() as Locale;
  const pathname = usePathname();
  const router = useRouter();
  const [pending, start] = useTransition();

  // Switch only once the choice is saved, so the URL never shows a language the account does not have.
  const choose = (locale: Locale) =>
    start(async () => {
      if (locale === active) return;
      const res = await updateMe({ locale });
      if (!res.ok) {
        toast(tErr(res.error.code), { tone: 'error' });
        return;
      }
      router.replace(`${pathname}${window.location.search}`, { locale });
    });

  return (
    <Menu
      label={t('label')}
      trigger={
        <button
          type="button"
          aria-label={t('label')}
          aria-busy={pending || undefined}
          className="focus-ring flex h-10 flex-none cursor-pointer items-center gap-1.5 rounded-field ps-2.5 pe-2.5 font-label text-role-ink transition-colors duration-150 hover:bg-role-hover"
        >
          <Icon name="globe" />
          {/* The language name from 900px up; under it the short code (EN, AR, FR), so the 360px bar keeps room for the client. */}
          <span className="hidden rail:inline">{t(active)}</span>
          <span dir="ltr" className="rail:hidden">
            {active.toUpperCase()}
          </span>
        </button>
      }
    >
      <MenuLabel>{t('label')}</MenuLabel>
      {routing.locales.map((l) => (
        <MenuItem
          key={l}
          lang={l}
          aria-current={l === active ? 'true' : undefined}
          onSelect={() => choose(l)}
        >
          <span className="flex-1">{t(l)}</span>
          {l === active ? <Icon name="check" size="sm" className="text-role-accent" /> : null}
        </MenuItem>
      ))}
    </Menu>
  );
}

/** Dark or light. Shows the icon of the theme it switches TO (a sun in the dark theme), and says so in its name. */
export function ThemeToggle() {
  const t = useTranslations('shell.theme');
  const { theme, setTheme } = useTheme();
  return (
    <IconButton
      icon={theme === 'dark' ? 'sun' : 'moon'}
      label={theme === 'dark' ? t('toLight') : t('toDark')}
      onClick={() => setTheme(otherTheme(theme))}
    />
  );
}

/** Name, role and sign out. */
export function MeBlock() {
  const t = useTranslations('shell.me');
  const tTour = useTranslations('tour');
  const tRole = useTranslations('common.role');
  const { me } = useShell();
  const { replay } = useTour();
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-none items-center gap-1.5 rail:gap-2.5">
      <Menu
        label={tTour('menu')}
        trigger={
          <button
            type="button"
            aria-label={tTour('menu')}
            className="focus-ring cursor-pointer rounded-full"
          >
            <Avatar name={me.name} />
          </button>
        }
      >
        <MenuLabel>{tTour('menu')}</MenuLabel>
        <MenuItem onSelect={() => replay()}>{tTour('replay')}</MenuItem>
      </Menu>
      <div className="hidden min-w-0 leading-tight wide:block">
        <p className="truncate font-label text-role-ink">
          <UserText>{me.name}</UserText>
        </p>
        <p className="truncate text-label text-role-ink-muted">{tRole(me.role)}</p>
      </div>
      <IconButton
        icon="out"
        label={t('signOut')}
        disabled={pending}
        onClick={() =>
          start(async () => {
            clearSavedViews();
            await logout({});
          })
        }
      />
    </div>
  );
}

export function Topbar({
  railId,
  railOpen,
  onToggleRail,
  projectId,
}: {
  railId: string;
  railOpen: boolean;
  onToggleRail: () => void;
  projectId: string | null;
}) {
  const t = useTranslations('shell.menu');
  const { me, options } = useShell();
  return (
    <header className="sticky top-0 z-80 flex h-(--top-h) items-center gap-1 border-b border-role-line bg-role-panel ps-2 pe-2 rail:gap-2 rail:ps-6 rail:pe-6">
      <IconButton
        id={`${railId}-toggle`}
        icon="menu"
        label={railOpen ? t('close') : t('open')}
        aria-expanded={railOpen}
        aria-controls={railId}
        onClick={onToggleRail}
        className="desk:hidden"
        data-tour="topbar.menu"
      />
      <div className="min-w-0 flex-1">
        {me.role === 'client' && options.length < 2 ? (
          <ClientBlock />
        ) : (
          <ProjectSwitcher projectId={projectId} />
        )}
      </div>
      <ThemeToggle />
      <Bell projectId={projectId} />
      {MULTI_LANGUAGE ? <LanguageMenu /> : null}
      <MeBlock />
    </header>
  );
}
