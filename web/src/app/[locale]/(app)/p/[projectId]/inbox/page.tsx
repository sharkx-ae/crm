import { setRequestLocale } from 'next-intl/server';
import { ScopedMessages } from '../../../../../../components/i18n/scoped-messages.tsx';
import { InboxWorkspace } from '../../../../../../components/inbox/inbox-workspace.tsx';
import { can } from '../../../../../../contracts/session.ts';
import {
  getInboxChats,
  getInboxSummary,
  getInboxThread,
} from '../../../../../../lib/data/inbox.ts';
import { parseInboxUrl } from '../../../../../../lib/inbox/url.ts';
import { guardRoute } from '../../../../../../lib/nav/guard.ts';

// Inbox (F3c): staff and client share the same panes. First paint loads summary + chats (+ thread when `c`).
export default async function InboxPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; projectId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale, projectId } = await params;
  setRequestLocale(locale);
  const me = await guardRoute('inbox', projectId);
  const url = parseInboxUrl(await searchParams);

  const [summary, chats, thread] = await Promise.all([
    getInboxSummary(projectId),
    getInboxChats(projectId, {
      tab: url.tab,
      ...(url.numberId ? { numberId: url.numberId } : {}),
    }),
    url.conversationId ? getInboxThread(projectId, url.conversationId) : Promise.resolve(null),
  ]);

  const threadMissing = Boolean(url.conversationId) && thread === null;
  const servedAt = summary.servedAt;

  return (
    <ScopedMessages modules={['inbox', 'leads', 'integrations']}>
      <InboxWorkspace
        projectId={projectId}
        canDeleteChat={can(me, 'contact.delete', projectId)}
        canSend={can(me, 'whatsapp.send', projectId)}
        url={threadMissing ? { ...url, conversationId: null } : url}
        summary={summary}
        chats={chats}
        thread={thread}
        threadMissing={threadMissing}
        servedAt={servedAt}
      />
    </ScopedMessages>
  );
}
