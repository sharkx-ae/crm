import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { LegalHeader } from '../../../components/legal/legal-header.tsx';

// The public policy pages (privacy, terms): readable without a session, and also while signed in (unlike the sign-in
// screens, which send a signed-in visitor away). Light canvas, a 72rem column, no rail: they are documents, not screens.
export default async function LegalLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations('legal.common');
  const email = (await getTranslations('legal'))('contact.email');

  return (
    <div className="flex min-h-dvh flex-col bg-role-page text-role-ink">
      <LegalHeader
        t={{
          logoAlt: t('logoAlt'),
          navLabel: t('navLabel'),
          privacy: t('privacy'),
          terms: t('terms'),
          signIn: t('signIn'),
        }}
      />
      <main className="mx-auto w-full max-w-[72rem] flex-1 px-4 py-6 rail:px-8 rail:py-10">
        {children}
      </main>
      <footer className="border-role-line border-t bg-role-panel">
        <div className="mx-auto flex w-full max-w-[72rem] flex-wrap items-center gap-x-6 gap-y-1 px-4 py-4 text-label text-role-ink-muted rail:px-8">
          <span>{t('footer')}</span>
          <span>{t('website')}</span>
          <span className="ms-auto">{t('contactLine', { email })}</span>
        </div>
      </footer>
    </div>
  );
}
