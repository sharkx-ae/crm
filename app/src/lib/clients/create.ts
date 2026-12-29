import type { CreateProjectRequest, CreateProjectResponse } from '../../contracts/projects.ts';
import { ApiError, isSessionOver } from '../api/error.ts';
import { conflictField } from './form.ts';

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
  /** The answer was lost, and the name is of a client project that was there before: nothing was created. */
  | { kind: 'nameTaken' }
  /** The answer was lost and the list could not be read either: only another look may follow. */
  | { kind: 'unknown' };

const answered = (e: unknown) => e instanceof ApiError && e.kind === 'api';

/**
 * What one form remembers between its tries: what the last try whose answer was lost asked for, and the name that was
 * looked up before its first try with the client projects that had it already.
 */
export type Tries = { lost: string | null; name: string | null; known: readonly string[] };
export const NO_TRIES = (): Tries => ({ lost: null, name: null, known: [] });

const nameKey = (name: string) => name.trim().toLowerCase();
/** Before the first try with a name. The app's own list is from sign-in: a colleague may have made one with it since. */
async function whoHasIt(api: Pick<Api, 'clients'>, name: string): Promise<string[]> {
  const { rows } = await api.clients(name.trim().slice(0, 100));
  return rows.filter((r) => nameKey(r.name) === nameKey(name)).map((r) => r.id);
}

/** `known`: the client projects that had this name before the first try. */
export async function findCreated(
  api: Pick<Api, 'clients'>,
  name: string,
  known: readonly string[] = [],
): Promise<CreateResult> {
  const wanted = nameKey(name);
  try {
    const { rows } = await api.clients(name.trim().slice(0, 100));
    const row = rows.find((r) => nameKey(r.name) === wanted);
    if (!row) return { kind: 'notCreated' };
    return known.includes(row.id)
      ? { kind: 'nameTaken' }
      : { kind: 'created', id: row.id, firstUser: null };
  } catch (e) {
    if (isSessionOver(e)) throw e;
    return { kind: 'unknown' };
  }
}

/**
 * An answer of the api (a name in use, no permission) is thrown for the form to show. An answer dropped because the session
 * changed is thrown too, never looked up: that look would use the next person's session (M23-50).
 * A slow server can finish the lost try after the list was read. The same try again then says that the name is in use: by
 * the client project this form made, so it is looked up instead of refused.
 */
export async function createClient(
  api: Api,
  body: CreateProjectRequest,
  tries: Tries = NO_TRIES(),
): Promise<CreateResult> {
  const asked = JSON.stringify(body);
  const key = nameKey(body.name);
  if (tries.name !== key) {
    try {
      tries.known = await whoHasIt(api, body.name);
      tries.name = key;
    } catch (e) {
      if (isSessionOver(e) || answered(e)) throw e;
      return { kind: 'notCreated' }; // no connection: nothing was sent
    }
  }
  const { known } = tries;
  try {
    const res = await api.createProject(body);
    const status = res.firstUserStatus;
    return {
      kind: 'created',
      id: res.projectId,
      firstUser: status === 'active' || status === 'invited' ? status : null,
    };
  } catch (e) {
    if (isSessionOver(e)) throw e;
    if (answered(e)) {
      if (tries.lost !== asked || conflictField(e) !== 'name') throw e;
      const found = await findCreated(api, body.name, known);
      if (found.kind === 'created' || found.kind === 'unknown') return found;
      throw e;
    }
    tries.lost = asked;
    return findCreated(api, body.name, known);
  }
}
