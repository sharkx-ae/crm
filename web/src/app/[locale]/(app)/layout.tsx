import { setRequestLocale } from 'next-intl/server';
import type { ReactNode } from 'react';
import { AppShell } from '../../../components/shell/app-shell.tsx';
import { getProjectOptions } from '../../../lib/data/projects.ts';
import { getMyTours } from '../../../lib/data/tour.ts';
import { requireSession } from '../../../lib/session.ts';

// Every signed-in screen sits in this frame. It does not protect the pages (a layout cannot see the child segment):
// each page calls guardRoute with its own key.
export default async function AppLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  // Await session first: parallelizing with getProjectOptions() lets a 401/403 from /projects/options
  // beat requireSession()'s redirect and crash expired / pending_2fa users into error.tsx.
  const me = await requireSession();
  const [options, tours] = await Promise.all([getProjectOptions(), getMyTours()]);

  return (
    <AppShell
      me={{ name: me.name, role: me.role, projectIds: me.projectIds }}
      options={options}
      tours={tours}
    >
      {children}
    </AppShell>
  );
}
