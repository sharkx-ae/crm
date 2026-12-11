'use client';

import { cx } from '../../lib/cx.ts';
import { Link, usePathname } from '../../lib/i18n/navigation.ts';
import { YanLogo } from '../brand/yan-logo.tsx';

const LINK =
  'focus-ring rounded-btn px-3 py-2 font-label text-body text-role-ink hover:bg-role-hover';

/** Top bar of the public policy pages (labels come from the server layout, so the browser never loads the policy text): the logo, the two documents (the open one is marked) and the way to sign in. */
export function LegalHeader({
  t,
}: {
  t: { logoAlt: string; navLabel: string; privacy: string; terms: string; signIn: string };
}) {
  const pathname = usePathname();
  const docs = [
    { href: '/privacy', label: t.privacy },
    { href: '/terms', label: t.terms },
  ] as const;

  return (
    <header className="border-role-line border-b bg-role-panel">
      <div className="mx-auto flex w-full max-w-[72rem] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 rail:px-8">
        <Link href="/login" className="focus-ring rounded-btn">
          <YanLogo tone="white" width={104} label={t.logoAlt} className="block" />
        </Link>
        <nav aria-label={t.navLabel} className="ms-auto flex flex-wrap items-center gap-1">
          {docs.map((d) => (
            <Link
              key={d.href}
              href={d.href}
              aria-current={pathname === d.href ? 'page' : undefined}
              className={cx(
                LINK,
                pathname === d.href &&
                  'underline decoration-role-accent decoration-2 underline-offset-4',
              )}
            >
              {d.label}
            </Link>
          ))}
          <Link href="/login" className={cx(LINK, 'border border-role-line-strong')}>
            {t.signIn}
          </Link>
        </nav>
      </div>
    </header>
  );
}
