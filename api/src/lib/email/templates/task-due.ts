import { z } from 'zod';
import type { Locale } from '../../../contracts/common.ts';
import { frame, type Rendered } from './layout.ts';

// Reminder to the assignee: the task title and a link, nothing else (no lead name, phone or notes).
export const schema = z.object({
  title: z.string().max(200),
  link: z.url(),
});

export const render = (_locale: Locale, d: z.infer<typeof schema>): Rendered =>
  frame('Task due: SharkX CRM', 'A task is due', {
    paragraphs: [d.title],
    button: { label: 'Open tasks', url: d.link },
  });
