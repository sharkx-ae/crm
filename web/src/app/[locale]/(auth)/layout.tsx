import { redirect } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { ConvergenceOrbit } from '../../../components/brand/convergence-orbit.tsx';
import { YanLogo } from '../../../components/brand/yan-logo.tsx';
import { ScopedMessages } from '../../../components/i18n/scoped-messages.tsx';
import { getSession, landingPath } from '../../../lib/session.ts';

// Split screen: two equal columns from 900px. The Yan Indigo cover at the inline start holds the primary lockup (white on
// Indigo, 200px, top start), the tagline and the "Powered by SHARKX" label; the Convergence orbit bleeds off the far
// corner and keeps its centre empty. The guide allows a tagline OR one benefit line, never both, so the description is
// gone (R3 G8). The form column at the inline end centres a 400px box. Under 900px the cover is a short band (logo and
// tagline; the orbit is hidden) so the form stays above the fold at 360px. Signed-in visitors never see these screens:
// they go to the landing rule. A pending (code step) visitor is let through: /code, logout and the sign-in screens are theirs.
export default async function AuthLayout({ children }: { children: ReactNode }) {
  const [me, locale, t] = await Promise.all([
    getSession(),
    getLocale(),
    getTranslations('auth.brand'),
  ]);
  if (me?.stage === 'active') redirect(landingPath(me, locale));

  return (
    <div className="grid min-h-dvh grid-cols-1 bg-role-page text-role-ink rail:grid-cols-2">
      <section
        aria-label={t('coverLabel')}
        className="relative flex min-w-0 flex-col justify-between gap-5 overflow-hidden bg-yan-indigo p-7 text-white rail:gap-8 rail:p-12"
      >
        <ConvergenceOrbit className="pointer-events-none absolute -end-[30%] -bottom-[35%] hidden aspect-square w-[130%] rail:block" />
        <YanLogo
          tone="white"
          width={200}
          label={t('logoAlt')}
          className="relative block max-w-[70%]"
        />
        <p className="relative max-w-[14ch] font-display text-[clamp(28px,3.6vw,44px)] leading-[1.08]">
          {t('tagline')}
        </p>
        <p className="yan-label relative text-[11px] text-white">{t('footer')}</p>
      </section>
      <main className="grid min-w-0 grid-cols-[minmax(0,1fr)] place-items-center px-6 py-8">
        <div className="flex w-[min(400px,100%)] flex-col gap-5">
          <ScopedMessages modules={['auth']}>{children}</ScopedMessages>
        </div>
      </main>
    </div>
  );
}
