import { z } from 'zod';
import type { Locale } from '../../../contracts/common.ts';
import { frame, type Rendered } from './layout.ts';

// R17: someone who already has an account was added to one more client project. They sign in as before.
export const schema = z.object({
  name: z.string(),
  inviterName: z.string().nullable(),
  projectName: z.string(),
  link: z.url(),
});

export const render = (_locale: Locale, d: z.infer<typeof schema>): Rendered =>
  frame(`You now have access to ${d.projectName}`, `Hello ${d.name}`, {
    paragraphs: [
      `${d.inviterName ?? 'Your SHARKX team'} added you to ${d.projectName} on YAN CRM.`,
      'Sign in with the email and password you already use. Switch between your projects from the menu at the top.',
    ],
    button: { label: 'Sign in', url: d.link },
    note: 'If you were not expecting this, contact your SHARKX team.',
  });
