import { z } from 'zod';
import type { Locale } from '../../../contracts/common.ts';
import { frame, type Rendered } from './layout.ts';

// R19, to the client user who raised it. Never the subject or the message of the ticket.
export const schema = z.object({ projectName: z.string(), link: z.url() });

export const render = (_locale: Locale, d: z.infer<typeof schema>): Rendered =>
  frame('Your support ticket is resolved: YAN CRM', 'Your support ticket is resolved', {
    paragraphs: [`The support ticket you raised for ${d.projectName} was marked as resolved.`],
    button: { label: 'Open ticket', url: d.link },
    note: 'If the problem is not solved, raise a new ticket.',
  });
