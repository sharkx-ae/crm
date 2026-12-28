import type { CreateProjectRequest, CreateProjectResponse } from '../../contracts/projects.ts';
import { ApiError, isSessionOver } from '../api/error.ts';

// Creating a client project has no request id, so a lost answer must not lead to a second try that repeats it (M19 S1):
// the list is read again and the new name looked for before the person may press the button again.
type Home = { rows: { id: string; name: string }[] };
type Api = {
  createProject: (body: CreateProjectRequest) => Promise<CreateProjectResponse>;
  clients: (q?: string) => Promise<Home>;
};

export type CreateResult =
  | { kind: 'created'; id: string; firstUser: 'active' | 'invited' | null }
  /** The answer was lost and the project is not in the list: it is safe to try again. */
  | { kind: 'notCreated' }
  /** The answer was lost and the list could not be read either: only another look may follow. */
  | { kind: 'unknown' };

const answered = (e: unknown) => e instanceof ApiError && e.kind === 'api';

export async function findCreated(api: Pick<Api, 'clients'>, name: string): Promise<CreateResult> {
  const wanted = name.trim().toLowerCase();
  try {
    const { rows } = await api.clients(name.trim().slice(0, 100));
    const row = rows.find((r) => r.name.trim().toLowerCase() === wanted);
    return row ? { kind: 'created', id: row.id, firstUser: null } : { kind: 'notCreated' };
  } catch (e) {
    if (isSessionOver(e)) throw e;
    return { kind: 'unknown' };
  }
}

/**
 * An answer of the api (a name in use, no permission) is thrown for the form to show. An answer dropped because the session
 * changed is thrown too, never looked up: that look would use the next person's session (M23-50).
 */
export async function createClient(api: Api, body: CreateProjectRequest): Promise<CreateResult> {
  try {
    const res = await api.createProject(body);
    const status = res.firstUserStatus;
    return {
      kind: 'created',
      id: res.projectId,
      firstUser: status === 'active' || status === 'invited' ? status : null,
    };
  } catch (e) {
    if (answered(e) || isSessionOver(e)) throw e;
    return findCreated(api, body.name);
  }
}
