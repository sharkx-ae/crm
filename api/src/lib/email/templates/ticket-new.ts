import { z } from 'zod';
import type { Locale } from '../../../contracts/common.ts';
import { frame, type Rendered } from './layout.ts';

// R19, to staff: which client project, and a link. Never the subject or the message of the ticket.
export const schema = z.object({ projectName: z.string(), link: z.url() });

export const render = (_locale: Locale, d: z.infer<typeof schema>): Rendered =>
  frame('New support ticket: YAN CRM', 'New support ticket', {
    paragraphs: [`Someone at ${d.projectName} raised a support ticket.`],
    button: { label: 'Open ticket', url: d.link },
  });
