import { and, eq } from 'drizzle-orm';
import type { WaHealthReason } from '../../contracts/whatsapp.ts';
import { getEmailEnv } from '../../lib/env.ts';
import { enqueue as defaultEnqueue } from '../../lib/queue/index.ts';
import { hit, rateKey } from '../../lib/rate-limit/index.ts';
import { withSystem } from '../../lib/tenant/index.ts';
import { projectMembers } from '../../lib/tenant/schema.ts';
import { users } from '../auth/schema.ts';
import { notifyTx } from '../notifications/index.ts';
import { projects } from '../projects/schema.ts';

// F3b (plan §6.6): when a number gets worse, the managers, the super admin and the client's own users hear about it in
// the bell, and the client's users plus the alert inbox get an email. Only on worsening, and at most three times an hour
// per number so a flapping number cannot flood anyone. The email carries a reason code and a link: never a phone number,
// a name or a message. Runs after the health change has committed.

const FLAP = { limit: 3, windowSec: 3600 } as const;

export type ConnectionIssue = {
  numberId: string;
  state: 'needs_attention' | 'broken';
  reason: WaHealthReason;
  healthAt: Date;
};

export async function sendConnectionIssue(
  projectId: string,
  integrationId: string | null,
  issue: ConnectionIssue,
  enqueue: typeof defaultEnqueue = defaultEnqueue,
): Promise<void> {
  // Flapping guard: past the limit the bell and the emails are skipped; the health change itself is already recorded.
  const allowed = await withSystem(
    null,
    async (tx) => (await hit(tx, rateKey('wa-health', issue.numberId), FLAP)).allowed,
  );
  if (!allowed) return;

  const refId = integrationId ?? issue.numberId;
  const { projectName, clientUsers } = await withSystem(projectId, async (tx) => {
    for (const role of ['manager', 'super_admin', 'client'] as const) {
      await notifyTx(tx, { projectId, role, kind: 'connection_issue', refId });
    }
    const [project] = await tx
      .select({ name: projects.name })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);
    const members = await tx
      .select({ email: users.email, locale: users.locale })
      .from(projectMembers)
      .innerJoin(users, eq(users.id, projectMembers.userId))
      .where(
        and(
          eq(projectMembers.projectId, projectId),
          eq(users.role, 'client'),
          eq(users.status, 'active'),
        ),
      );
    return { projectName: project?.name ?? '', clientUsers: members };
  });

  const data = {
    projectName,
    state: issue.state,
    reasonKey: issue.reason,
    reconnectUrlPath: `/p/${projectId}/integrations`,
  };
  const inbox = getEmailEnv().ALERT_EMAIL;
  const recipients = [
    ...(inbox ? [{ to: inbox, locale: 'en' as const }] : []),
    ...clientUsers.map((u) => ({ to: u.email, locale: u.locale })),
  ];
  let i = 0;
  for (const r of recipients) {
    await enqueue(
      'email.send',
      { to: r.to, template: 'connection_issue', locale: r.locale, data },
      { singletonKey: `conn:${issue.numberId}:${issue.healthAt.getTime()}:${i++}` },
    );
  }
}
