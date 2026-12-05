import { getTranslations } from 'next-intl/server';
import { Link } from '../../lib/i18n/navigation.ts';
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
      {lead ? <p className="mt-2 text-section text-sx-muted">{lead}</p> : null}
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
    <div className="flex min-h-dvh flex-col bg-sx-page text-sx-black">
      <header className="border-sx-border border-b bg-sx-paper">
        <div className="mx-auto flex w-full max-w-[72rem] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 rail:px-8">
          {/* biome-ignore lint/performance/noImgElement: a static brand file, same as the policy pages */}
          <img
            src="/brand/logo-red-on-white.png"
            alt={common('logoAlt')}
            width={1200}
            height={400}
            className="block h-9 w-auto"
          />
          <nav
            aria-label={common('navLabel')}
            className="ms-auto flex flex-wrap items-center gap-1"
          >
            <Link
              href="/privacy"
              className="focus-ring rounded-btn px-3 py-2 font-label text-body hover:bg-sx-shell"
            >
              {common('privacy')}
            </Link>
            <Link
              href="/terms"
              className="focus-ring rounded-btn px-3 py-2 font-label text-body hover:bg-sx-shell"
            >
              {common('terms')}
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[72rem] flex-1 flex-col gap-12 px-4 py-6 rail:gap-16 rail:px-8 rail:py-10">
        <section className="rounded-card bg-sx-red p-6 text-white rail:p-14">
          <h1 className="font-display text-hero leading-[1.1]">{t('title')}</h1>
          <p className="mt-4 max-w-[52ch] text-section">{t('lead')}</p>
          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Button asChild variant="primary" className="border-white">
              <Link href="/login">{t('signIn')}</Link>
            </Button>
            <span className="text-label">{t('signInNote')}</span>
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
            <p className="mt-2 text-section text-sx-muted">{t('who.p')}</p>
          </div>
          <div>
            <h2 className="font-display text-figure leading-[1.15]">{t('does.h')}</h2>
            <p className="mt-2 text-section text-sx-muted">{t('does.p')}</p>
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
                  <Icon name={f.icon} className="text-sx-red" />
                  <h3 className="mt-1 font-heading text-section">
                    {t(`features.items.${f.key}.h`)}
                  </h3>
                  <p className="text-body text-sx-muted">{t(`features.items.${f.key}.p`)}</p>
                </Card>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="home-connections">
          <Card className="p-6 rail:p-10">
            <div className="flex items-start gap-3">
              <Icon name="plug" className="mt-1 text-sx-red" />
              <div>
                <h2 id="home-connections" className="font-display text-figure leading-[1.15]">
                  {t('connections.h')}
                </h2>
                <p className="mt-2 text-section text-sx-muted">{t('connections.p')}</p>
              </div>
            </div>
            <ul className="mt-5 flex list-disc flex-col gap-2 ps-10 text-body">
              {connections.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            <p className="mt-6 border-sx-border border-t pt-4 text-body text-sx-muted">
              {t.rich('privacyLine', {
                privacy: (chunks) => (
                  <Link href="/privacy" className="text-sx-red underline">
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          </Card>
        </section>
      </main>

      <footer className="border-sx-border border-t bg-sx-paper">
        <div className="mx-auto flex w-full max-w-[72rem] flex-wrap items-center gap-x-6 gap-y-1 px-4 py-4 text-label text-sx-muted rail:px-8">
          <span>{common('footer')}</span>
          <span>{common('website')}</span>
          <span className="ms-auto">{common('contactLine', { email })}</span>
        </div>
      </footer>
    </div>
  );
}
