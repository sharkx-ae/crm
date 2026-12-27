// A tap on a notification opens the screen it is about. The payload carries a kind and ids only (the api never puts a
// name, a number or a message in a push), so the content is read inside the app, behind the session check.
export type PushData = { kind?: unknown; projectId?: unknown; refId?: unknown };
export type PushTarget =
  | { pathname: '/lead/[id]'; params: { id: string; projectId: string } }
  | { pathname: '/task/[id]'; params: { id: string; projectId: string } }
  | { pathname: '/support/[id]'; params: { id: string; projectId: string } }
  | { pathname: '/inbox' | '/overview' | '/integrations' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/** The client project a notification is about, when the payload names one (a UUID), else null. Someone in several client
 * projects may have another one open: the app selects this one before it opens the screen (M10 S8). */
export function projectOfPush(data: PushData | null | undefined): string | null {
  // A ticket opens by its own project id and never changes the client project chosen in the app (M11 S3).
  if (data?.kind === 'ticket_new' || data?.kind === 'ticket_status') return null;
  return isId(data?.projectId) ? data.projectId : null;
}

/** Where a notification leads. Anything unexpected opens the Overview: a push can never crash or mislead the app. */
export function routeForPush(data: PushData | null | undefined): PushTarget {
  const kind = typeof data?.kind === 'string' ? data.kind : '';
  const projectId = data?.projectId;
  const refId = data?.refId;
  switch (kind) {
    case 'new_lead':
    case 'no_reply':
    case 'rule':
    case 'client_marked':
      // refId is the lead
      return isId(refId) && isId(projectId)
        ? { pathname: '/lead/[id]', params: { id: refId, projectId } }
        : { pathname: '/overview' };
    case 'task_due':
      return isId(refId) && isId(projectId)
        ? { pathname: '/task/[id]', params: { id: refId, projectId } }
        : { pathname: '/overview' };
    case 'ticket_new':
    case 'ticket_status':
      return isId(refId) && isId(projectId)
        ? { pathname: '/support/[id]', params: { id: refId, projectId } }
        : { pathname: '/overview' };
    case 'new_message':
      return { pathname: '/inbox' };
    case 'connection_issue':
      // the client project is selected first (projectOfPush), then its connectors open (M16 S1)
      return isId(projectId) ? { pathname: '/integrations' } : { pathname: '/overview' };
    default:
      return { pathname: '/overview' };
  }
}
