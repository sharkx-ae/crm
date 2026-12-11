import { getTranslations } from 'next-intl/server';
import { Link } from '../../lib/i18n/navigation.ts';
import { ConvergenceOrbit } from '../brand/convergence-orbit.tsx';
import { YanLogo } from '../brand/yan-logo.tsx';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Icon, type IconName } from '../ui/icons.tsx';

// The public home (spec: docs/specs/public-home.md): what the portal is, for whom, what it can do and what it
// connects to. It reads no tenant data and is the same for everyone; a signed-in visitor never sees it (the page
// redirects first). It sits in the legal frame (top bar, 72rem column, footer), which the (legal) layout does not give
// a route outside its group.
const FEATURES: { key: string; icon: IconName }[] = [
  { key: 'leads', icon: 'contacts' },
  { key: 'pipeline', icon: 'board' },
  { key: 'client', icon: 'dashboard' },
  { key: 'chats', icon: 'chat' },
  { key: 'automation', icon: 'flow' },
  { key: 'reports', icon: 'chart' },
  { key: 'feedback', icon: 'target' },
  { key: 'access', icon: 'shieldcheck' },
];

function SectionHead({ title, lead }: { title: string; lead?: string }) {
  return (
    <div className="max-w-[60ch]">
      <h2 className="font-display text-figure leading-[1.15]">{title}</h2>
      {lead ? <p className="mt-2 text-section text-role-ink-muted">{lead}</p> : null}
    </div>
  );
}

export async function PublicHome() {
  const t = await getTranslations('legal.home');
  const common = await getTranslations('legal.common');
  const email = (await getTranslations('legal'))('contact.email');
  const connections = [
    t('connections.meta'),
    t('connections.whatsapp'),
    t('connections.google'),
    t('connections.other'),
  ];

  return (
    <div className="flex min-h-dvh flex-col bg-role-page text-role-ink">
      <header className="border-role-line border-b bg-role-panel">
        <div className="mx-auto flex w-full max-w-[72rem] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 rail:px-8">
          <YanLogo tone="white" width={104} label={common('logoAlt')} className="block" />
          <nav
            aria-label={common('navLabel')}
            className="ms-auto flex flex-wrap items-center gap-1"
          >
            <Link
              href="/privacy"
              className="focus-ring rounded-btn px-3 py-2 font-label text-body hover:bg-role-hover"
            >
              {common('privacy')}
            </Link>
            <Link
              href="/terms"
              className="focus-ring rounded-btn px-3 py-2 font-label text-body hover:bg-role-hover"
            >
              {common('terms')}
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[72rem] flex-1 flex-col gap-12 px-4 py-6 rail:gap-16 rail:px-8 rail:py-10">
        {/* One headline, one action, one Convergence form (guide p20): the orbit bleeds off the far corner and stays behind the text only at its empty centre. */}
        <section className="relative overflow-hidden rounded-card bg-yan-indigo p-6 text-white rail:p-14">
          <ConvergenceOrbit className="pointer-events-none absolute -end-[25%] -bottom-[60%] hidden aspect-square w-[70%] rail:block" />
          <div className="relative">
            <h1 className="font-display text-hero leading-[1.1]">{t('title')}</h1>
            <p className="mt-4 max-w-[52ch] text-section">{t('lead')}</p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Button asChild variant="primary" arrow>
                <Link href="/login">{t('signIn')}</Link>
              </Button>
              <span className="text-label">{t('signInNote')}</span>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="home-about"
          className="grid grid-cols-1 gap-8 rail:grid-cols-2 rail:gap-12"
        >
          <div>
            <h2 id="home-about" className="font-display text-figure leading-[1.15]">
              {t('who.h')}
            </h2>
            <p className="mt-2 text-section text-role-ink-muted">{t('who.p')}</p>
          </div>
          <div>
            <h2 className="font-display text-figure leading-[1.15]">{t('does.h')}</h2>
            <p className="mt-2 text-section text-role-ink-muted">{t('does.p')}</p>
          </div>
        </section>

        <section aria-labelledby="home-features" className="flex flex-col gap-6">
          <div id="home-features">
            <SectionHead title={t('features.h')} lead={t('features.lead')} />
          </div>
          <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 min-[560px]:grid-cols-2 rail:grid-cols-4">
            {FEATURES.map((f) => (
              <li key={f.key} className="flex">
                <Card className="flex w-full flex-col gap-2 p-5">
                  <Icon name={f.icon} className="text-role-accent" />
                  <h3 className="mt-1 font-heading text-section">
                    {t(`features.items.${f.key}.h`)}
                  </h3>
                  <p className="text-body text-role-ink-muted">{t(`features.items.${f.key}.p`)}</p>
                </Card>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="home-connections">
          <Card className="p-6 rail:p-10">
            <div className="flex items-start gap-3">
              <Icon name="plug" className="mt-1 text-role-accent" />
              <div>
                <h2 id="home-connections" className="font-display text-figure leading-[1.15]">
                  {t('connections.h')}
                </h2>
                <p className="mt-2 text-section text-role-ink-muted">{t('connections.p')}</p>
              </div>
            </div>
            <ul className="mt-5 flex list-disc flex-col gap-2 ps-10 text-body">
              {connections.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            <p className="mt-6 border-role-line border-t pt-4 text-body text-role-ink-muted">
              {t.rich('privacyLine', {
                privacy: (chunks) => (
                  <Link href="/privacy" className="text-role-accent underline">
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          </Card>
        </section>
      </main>

      <footer className="border-role-line border-t bg-role-panel">
        <div className="mx-auto flex w-full max-w-[72rem] flex-wrap items-center gap-x-6 gap-y-1 px-4 py-4 text-label text-role-ink-muted rail:px-8">
          <span>{common('footer')}</span>
          <span>{common('website')}</span>
          <span className="ms-auto">{common('contactLine', { email })}</span>
        </div>
      </footer>
    </div>
  );
}
