import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { pickModules } from '../../lib/i18n/merge.ts';
import { type MessageModule, SHELL_MODULES } from '../../lib/i18n/request.ts';

/**
 * Provides only the shell namespaces plus the given route-specific namespaces to client components below it.
 * Nested `NextIntlClientProvider` replaces the parent's messages, so `SHELL_MODULES` is always merged in.
 */
export async function ScopedMessages({
  modules,
  children,
}: {
  modules: readonly MessageModule[];
  children: ReactNode;
}) {
  const all = await getMessages();
  const wanted = [...new Set<MessageModule>([...SHELL_MODULES, ...modules])];
  return (
    <NextIntlClientProvider messages={pickModules(all, wanted)}>{children}</NextIntlClientProvider>
  );
}
