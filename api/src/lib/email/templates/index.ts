import type { Locale } from '../../../contracts/common.ts';
import type { EmailTemplate } from '../../../contracts/jobs.ts';
import * as alert from './alert.ts';
import * as code from './code.ts';
import * as connectionIssue from './connection-issue.ts';
import * as invite from './invite.ts';
import type { Rendered } from './layout.ts';
import * as noReply from './no-reply.ts';
import * as projectAccess from './project-access.ts';
import * as reset from './reset.ts';
import * as taskDue from './task-due.ts';
import * as ticketNew from './ticket-new.ts';
import * as ticketResolved from './ticket-resolved.ts';

export type { Rendered };

/**
 * Validates `data` against the template's own schema, then renders: a caller that forgets a field fails
 * loudly instead of sending "undefined". One case per `emailTemplate` value; TypeScript flags a missing one.
 */
export function renderTemplate(template: EmailTemplate, locale: Locale, data: unknown): Rendered {
  switch (template) {
    case 'invite':
      return invite.render(locale, invite.schema.parse(data));
    case 'code':
      return code.render(locale, code.schema.parse(data));
    case 'reset':
      return reset.render(locale, reset.schema.parse(data));
    case 'alert':
      return alert.render(locale, alert.schema.parse(data));
    case 'connection_issue':
      return connectionIssue.render(locale, connectionIssue.schema.parse(data));
    case 'task_due':
      return taskDue.render(locale, taskDue.schema.parse(data));
    case 'no_reply':
      return noReply.render(locale, noReply.schema.parse(data));
    case 'project_access':
      return projectAccess.render(locale, projectAccess.schema.parse(data));
    case 'ticket_new':
      return ticketNew.render(locale, ticketNew.schema.parse(data));
    case 'ticket_resolved':
      return ticketResolved.render(locale, ticketResolved.schema.parse(data));
  }
}
