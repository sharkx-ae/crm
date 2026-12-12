import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import { Direction } from 'radix-ui';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../components/shell/theme-provider.tsx';
import { ToastProvider } from '../../components/ui/toast.tsx';
import { pickModules } from '../../lib/i18n/merge.ts';
import { CLIENT_MODULES } from '../../lib/i18n/request.ts';
import { dirOf, routing } from '../../lib/i18n/routing.ts';
import { parseTheme, THEME_COOKIE, themeAttr } from '../../lib/theme.ts';
import '../globals.css';

// Browser tab: the favicon comes from src/app/icon.png and apple-icon.png (Next file convention).
export const metadata: Metadata = {
  title: { default: 'YAN CRM', template: '%s · YAN CRM' },
  description: 'YAN CRM: leads, follow-up and qualification in one place.',
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const messages = pickModules(await getMessages(), CLIENT_MODULES);
  const dir = dirOf(locale);
  // The theme is the person's saved choice (cookie), dark until they pick light.
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <html lang={locale} dir={dir} data-theme={themeAttr(theme)}>
      <body>
        {/* Radix reads the direction from here: arrow keys in menus and tabs, popover sides. */}
        <Direction.DirectionProvider dir={dir}>
          <NextIntlClientProvider messages={messages}>
            <ThemeProvider initial={theme}>
              <ToastProvider>{children}</ToastProvider>
            </ThemeProvider>
          </NextIntlClientProvider>
        </Direction.DirectionProvider>
      </body>
    </html>
  );
}
