'use client';

import Image from 'next/image';
import { cx } from '../../lib/cx.ts';
import { Link, usePathname } from '../../lib/i18n/navigation.ts';

const LINK =
  'focus-ring rounded-btn px-3 py-2 font-label text-body text-sx-black hover:bg-sx-shell';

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
    <header className="border-sx-border border-b bg-sx-paper">
      <div className="mx-auto flex w-full max-w-[72rem] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 rail:px-8">
        <Link href="/login" className="focus-ring rounded-btn">
          <Image
            src="/brand/logo-red-on-white.png"
            alt={t.logoAlt}
            width={1200}
            height={400}
            className="block h-9 w-auto"
            priority
          />
        </Link>
        <nav aria-label={t.navLabel} className="ms-auto flex flex-wrap items-center gap-1">
          {docs.map((d) => (
            <Link
              key={d.href}
              href={d.href}
              aria-current={pathname === d.href ? 'page' : undefined}
              className={cx(
                LINK,
                pathname === d.href && 'underline decoration-sx-red decoration-2',
              )}
            >
              {d.label}
            </Link>
          ))}
          <Link href="/login" className={cx(LINK, 'border border-sx-line')}>
            {t.signIn}
          </Link>
        </nav>
      </div>
    </header>
  );
}
