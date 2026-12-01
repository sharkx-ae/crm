// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { z } from 'zod';
import { iso, notificationKind } from './common.ts';

// Bell rows (F14b). `title` is display text only: no phone, email, token, stage, owner or message body.
export const notificationItem = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  projectName: z.string(),
  kind: notificationKind,
  refId: z.uuid().nullable(),
  read: z.boolean(),
  createdAt: iso,
  title: z.string(),
});
export const notificationsQuery = z.object({ projectId: z.uuid().optional() });
export const notificationsResponse = z.object({
  unread: z.number().int().nonnegative(),
  items: z.array(notificationItem).max(30),
});
export const markNotificationsReadRequest = z.object({ projectId: z.uuid().optional() });
export const markNotificationsReadResponse = z.object({ marked: z.number().int().nonnegative() });

export type NotificationItem = z.infer<typeof notificationItem>;
export type NotificationsQuery = z.infer<typeof notificationsQuery>;
export type NotificationsResponse = z.infer<typeof notificationsResponse>;
export type MarkNotificationsReadRequest = z.infer<typeof markNotificationsReadRequest>;
export type MarkNotificationsReadResponse = z.infer<typeof markNotificationsReadResponse>;
