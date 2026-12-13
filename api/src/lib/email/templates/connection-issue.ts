import { z } from 'zod';
import type { Locale } from '../../../contracts/common.ts';
import { waHealthReason } from '../../../contracts/whatsapp.ts';
import { frame, type Rendered } from './layout.ts';

// F3b: a WhatsApp number needs attention. F14a adds a generic lead-source alert (reason code only).
// English now; Arabic and French arrive in the D18 batch.
// By design neither shape carries a phone number, a contact name, an address or a message.
const waSchema = z.object({
  projectName: z.string(),
  state: z.enum(['needs_attention', 'broken']),
  reasonKey: waHealthReason,
  reconnectUrlPath: z.string().startsWith('/'),
});

const genericSchema = z.object({
  state: z.enum(['needs_attention', 'broken']),
  platform: z.string().regex(/^[a-z]+$/),
  reason: z.string().regex(/^[a-z0-9_]{1,80}$/),
  reconnectUrlPath: z.string().startsWith('/'),
});

export const schema = z.union([waSchema, genericSchema]);

const REASONS: Record<z.infer<typeof waHealthReason>, string> = {
  disconnected: 'The number was disconnected from YAN CRM.',
  re_registered: 'The number was registered again on another device.',
  number_changed: 'The phone number was changed.',
  downgraded: 'The WhatsApp Business account was downgraded.',
  inactivity: 'The WhatsApp Business app was not opened for about 14 days.',
  companion_inactivity: 'A linked device was inactive for about 30 days.',
  offboarded: 'The account was offboarded from the connection.',
  restricted: 'WhatsApp restricted the account.',
  deleted: 'The WhatsApp account was deleted.',
  token_rejected: 'WhatsApp rejected the connection.',
  token_expired: 'The connection expired.',
  token_expiring: 'The connection expires soon.',
  permission_removed: 'A permission was removed from the connection.',
  disconnected_by_user: 'The number was disconnected from the CRM.',
};

export const render = (_locale: Locale, d: z.infer<typeof schema>): Rendered => {
  if ('reasonKey' in d) {
    return frame(
      `WhatsApp connection ${d.state === 'broken' ? 'stopped' : 'needs attention'}: ${d.projectName}`,
      'Your WhatsApp connection needs attention',
      {
        paragraphs: [
          `A WhatsApp number for ${d.projectName} is ${d.state === 'broken' ? 'no longer connected' : 'at risk'}.`,
          REASONS[d.reasonKey],
          `Open ${d.reconnectUrlPath} in YAN CRM and use Reconnect on the Integrations page.`,
        ],
        note: 'Your chats stay readable. New messages may not arrive until the number is connected again.',
      },
    );
  }
  return frame(
    `Connection ${d.state === 'broken' ? 'stopped' : 'needs attention'}: ${d.platform}`,
    'A connection needs attention',
    {
      paragraphs: [
        `A ${d.platform} connection is ${d.state === 'broken' ? 'no longer connected' : 'at risk'}.`,
        `Reason code: ${d.reason}.`,
        `Open ${d.reconnectUrlPath} in YAN CRM and use Reconnect on the Integrations page.`,
      ],
      note: 'This message names no person. New leads may not arrive until the connection is fixed.',
    },
  );
};
