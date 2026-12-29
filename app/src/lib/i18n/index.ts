import account from '../../../messages/en/account.json';
import audit from '../../../messages/en/audit.json';
import auth from '../../../messages/en/auth.json';
import clients from '../../../messages/en/clients.json';
import common from '../../../messages/en/common.json';
import contacts from '../../../messages/en/contacts.json';
import conversion from '../../../messages/en/conversion.json';
import inbox from '../../../messages/en/inbox.json';
import integrations from '../../../messages/en/integrations.json';
import leads from '../../../messages/en/leads.json';
import notifications from '../../../messages/en/notifications.json';
import overview from '../../../messages/en/overview.json';
import pipeline from '../../../messages/en/pipeline.json';
import projectSettings from '../../../messages/en/project-settings.json';
import qualification from '../../../messages/en/qualification.json';
import reports from '../../../messages/en/reports.json';
import shell from '../../../messages/en/shell.json';
import stages from '../../../messages/en/stages.json';
import states from '../../../messages/en/states.json';
import support from '../../../messages/en/support.json';
import tasks from '../../../messages/en/tasks.json';
import users from '../../../messages/en/users.json';
import { createTranslator } from './translator.ts';

// English only (Arabic, French and right to left are M6, which is not being built).
export const t = createTranslator({
  common,
  shell,
  states,
  account,
  auth,
  leads,
  overview,
  reports,
  integrations,
  inbox,
  tasks,
  support,
  notifications,
  contacts,
  pipeline,
  clients,
  users,
  qualification,
  projectSettings,
  conversion,
  stages,
  audit,
});
