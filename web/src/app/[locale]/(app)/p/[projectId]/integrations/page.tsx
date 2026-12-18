import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { ScopedMessages } from '../../../../../../components/i18n/scoped-messages.tsx';
import { HubGrid } from '../../../../../../components/integrations/hub-grid.tsx';
import { can } from '../../../../../../lib/constants.ts';
import { getHub } from '../../../../../../lib/data/hub.ts';
import { getProject } from '../../../../../../lib/data/projects.ts';
import { getWaNumbers } from '../../../../../../lib/data/whatsapp.ts';
import { getMetaWebEnv, getWebEnv } from '../../../../../../lib/env.ts';
import { guardRoute } from '../../../../../../lib/nav/guard.ts';
import { oauthPlatform } from '../../../../../../lib/oauth-cookie.ts';

// Integrations hub (F14b). Replaces the temporary WhatsApp-only page. The Facebook SDK CSP still applies on this
// path only, because the wizard's qr step mounts WhatsAppConnect here.
export default async function IntegrationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; projectId: string }>;
  searchParams: Promise<{ connected?: string; error?: string }>;
}) {
  const { locale, projectId } = await params;
  const { connected, error } = await searchParams;
  setRequestLocale(locale);
  const me = await guardRoute('integrations', projectId);
  const [project, hub, wa, requestHeaders] = await Promise.all([
    getProject(projectId),
    getHub(projectId),
    getWaNumbers(projectId),
    headers(),
  ]);
  if (!project) notFound();

  return (
    <ScopedMessages modules={['integrations', 'leads']}>
      <HubGrid
        projectId={projectId}
        cards={hub.cards}
        numbers={wa}
        meta={getMetaWebEnv()}
        nonce={requestHeaders.get('x-nonce') ?? undefined}
        scriptOrigin={getWebEnv().APP_URL.replace(/\/$/, '')}
        resume={connected ? oauthPlatform(connected) : null}
        error={error ?? null}
        canDeleteNumbers={can(me, 'contact.delete', projectId)}
      />
    </ScopedMessages>
  );
}
