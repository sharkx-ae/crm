// What a push says. It is generic on purpose (M0: "no PII, tokens or message bodies in logs, alerts or push payloads"):
// a kind and ids, never a name, a phone number or the text of a message. The phone opens the right screen from the ids,
// behind the session check, so the content is read inside the app and never on a lock screen.
import type { z } from 'zod';
import type { notificationKind } from '../../contracts/common.ts';

export type NotificationKind = z.infer<typeof notificationKind>;

const TITLES: Record<NotificationKind, string> = {
  new_lead: 'New lead',
  new_message: 'New message',
  no_reply: 'A chat is waiting for a reply',
  task_due: 'Task due',
  connection_issue: 'A connection needs attention',
  client_marked: 'A lead was marked',
  rule: 'An alert from your rules',
  // R19 / M11: never the subject, the message or the project's name.
  ticket_new: 'New support ticket',
  ticket_status: 'Your support ticket was updated',
};

export type PushMessage = {
  to: string;
  title: string;
  body: string;
  sound: 'default';
  data: { kind: NotificationKind; projectId: string; refId: string | null };
};

export function buildPush(
  token: string,
  n: { kind: NotificationKind; projectId: string; refId: string | null },
): PushMessage {
  return {
    to: token,
    title: TITLES[n.kind],
    body: 'Open YAN CRM to see it.',
    sound: 'default',
    data: { kind: n.kind, projectId: n.projectId, refId: n.refId },
  };
}
