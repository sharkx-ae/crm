import { z } from 'zod';
import type { Locale } from '../../../contracts/common.ts';
import { frame, type Rendered } from './layout.ts';

// Built-in no-reply alert (F12). The client name and a link only: no phone and no message body.
export const schema = z.object({
  clientName: z.string().trim().min(1).max(120),
  link: z.url(),
});

export const render = (_locale: Locale, d: z.infer<typeof schema>): Rendered =>
  frame(`No reply yet: ${d.clientName}`, 'A lead is waiting for a reply', {
    paragraphs: [`A lead for ${d.clientName} has had no reply inside the reply window.`],
    button: { label: 'Open in YAN CRM', url: d.link },
  });
