import { z } from 'zod';
import type { Locale } from '../../../contracts/common.ts';
import { waHealthReason } from '../../../contracts/whatsapp.ts';
import { frame, type Rendered } from './layout.ts';

// F3b: a WhatsApp number needs attention. English now; Arabic and French arrive in the D18 batch.
// By design the data carries no phone number, contact name or message text.
export const schema = z.object({
  projectName: z.string(),
  state: z.enum(['needs_attention', 'broken']),
  reasonKey: waHealthReason,
  reconnectUrlPath: z.string().startsWith('/'),
});

const REASONS: Record<z.infer<typeof waHealthReason>, string> = {
  disconnected: 'The number was disconnected from SharkX.',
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
};

export const render = (_locale: Locale, d: z.infer<typeof schema>): Rendered =>
  frame(
    `WhatsApp connection ${d.state === 'broken' ? 'stopped' : 'needs attention'}: ${d.projectName}`,
    'Your WhatsApp connection needs attention',
    {
      paragraphs: [
        `A WhatsApp number for ${d.projectName} is ${d.state === 'broken' ? 'no longer connected' : 'at risk'}.`,
        REASONS[d.reasonKey],
        `Open ${d.reconnectUrlPath} in SharkX CRM and use Reconnect on the Integrations page.`,
      ],
      note: 'Your chats stay readable. New messages may not arrive until the number is connected again.',
    },
  );
