import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { CreateProjectRequest } from '../../contracts/projects.ts';
import { createApiClient } from '../api/client.ts';
import { ApiError } from '../api/error.ts';
import { createClient, findCreated, NO_TRIES } from './create.ts';
import { faviconCache, pictureOf } from './favicon.ts';
import {
  conflictField,
  EMPTY_CLIENT,
  emailOk,
  hasBasics,
  toCreateRequest,
  websiteOk,
} from './form.ts';

const lost = () => new ApiError('INTERNAL', 0, { kind: 'timeout' });
const body: CreateProjectRequest = { name: 'Palm Fitness', city: 'Dubai', industry: 'Gym' };
const rows = [
  { id: 'x', name: 'Palm Fitness Marina' },
  { id: 'p', name: 'palm fitness' },
];

describe('creating a client project', () => {
  it('an answer is used as it is, and the list is not read after it', async () => {
    const clients = vi.fn(async () => ({ rows: [] }));
    const api = {
      createProject: async () => ({ projectId: 'n', firstUserStatus: 'invited' as const }),
      clients,
    };
    expect(await createClient(api, body)).toEqual({
      kind: 'created',
      id: 'n',
      firstUser: 'invited',
    });
    expect(clients).toHaveBeenCalledTimes(1);
  });
  it('a lost answer looks for the exact name instead of creating it again', async () => {
    const createProject = vi.fn(async () => {
      throw lost();
    });
    const clients = vi.fn(async () => ({ rows })).mockResolvedValueOnce({ rows: [] });
    expect(await createClient({ createProject, clients }, body)).toEqual({
      kind: 'created',
      id: 'p',
      firstUser: null,
    });
    const none = { createProject, clients: async () => ({ rows: rows.slice(0, 1) }) };
    expect(await createClient(none, body)).toEqual({ kind: 'notCreated' });
    expect(createProject).toHaveBeenCalledTimes(2); // once per call: never repeated by itself
  });
  it('one that a colleague made with the same name is never taken for the new one', async () => {
    const createProject = vi.fn(async () => {
      throw lost();
    });
    const clients = async () => ({ rows });
    expect(await createClient({ createProject, clients }, body)).toEqual({ kind: 'nameTaken' });
  });
  it('nor when the form was sent with another name before', async () => {
    const createProject = vi.fn(async () => {
      throw lost();
    });
    const api = { createProject, clients: async () => ({ rows }) };
    const tries = NO_TRIES();
    await createClient(api, { ...body, name: 'Someone else' }, tries);
    expect(await createClient(api, body, tries)).toEqual({ kind: 'nameTaken' });
  });
  it('an error of the server at the look before it is shown as it is, and nothing is sent', async () => {
    const down = new ApiError('INTERNAL', 500);
    const createProject = vi.fn();
    const clients = async () => {
      throw down;
    };
    await expect(createClient({ createProject, clients }, body)).rejects.toBe(down);
    expect(createProject).not.toHaveBeenCalled();
  });
  it('without a connection nothing is sent, and it says so', async () => {
    const createProject = vi.fn();
    const clients = async () => {
      throw lost();
    };
    expect(await createClient({ createProject, clients }, body)).toEqual({ kind: 'notCreated' });
    expect(createProject).not.toHaveBeenCalled();
  });
  it('when the list cannot be read either, nothing is claimed', async () => {
    const clients = async () => {
      throw lost();
    };
    expect(await findCreated({ clients }, 'Palm Fitness')).toEqual({ kind: 'unknown' });
  });
  it('a refusal of the api reaches the form, with its field', async () => {
    const refused = new ApiError('CONFLICT', 409, { details: { field: 'email' } });
    const api = {
      createProject: async () => {
        throw refused;
      },
      clients: vi.fn(async () => ({ rows: [] })),
    };
    await expect(createClient(api, body)).rejects.toBe(refused);
    expect(conflictField(refused)).toBe('email');
    expect(conflictField(new ApiError('CONFLICT', 409))).toBe('name');
    expect(conflictField(lost())).toBeNull();
  });
});

describe('the session changed while a client project was being created (M23-50)', () => {
  const stale = { kind: 'stale' };

  it('an answer that did arrive is dropped, and the next person’s session is not used for a look', async () => {
    let token = 'super-admin';
    const client = createApiClient({
      baseUrl: 'https://api.example.com',
      getToken: () => token,
      fetch: (async () => {
        token = 'next-person'; // signed out and in again before the answer
        return new Response(JSON.stringify({ projectId: 'n' }), {
          status: 200,
        });
      }) as unknown as typeof fetch,
    });
    const clients = vi.fn(async () => ({ rows: [] }));
    const createProject = () =>
      client.request(z.object({ projectId: z.string() }), '/projects', {
        body,
      });
    await expect(createClient({ createProject, clients }, body)).rejects.toMatchObject(stale);
    expect(clients).toHaveBeenCalledTimes(1); // the one before the try
  });

  it('a look that is dropped claims nothing, not even "we do not know"', async () => {
    const clients = async () => {
      throw new ApiError('INTERNAL', 0, { kind: 'stale' });
    };
    await expect(findCreated({ clients }, body.name)).rejects.toMatchObject(stale);
    const createProject = vi.fn();
    await expect(createClient({ createProject, clients }, body)).rejects.toMatchObject(stale);
    expect(createProject).not.toHaveBeenCalled(); // it would be made in the next person's name
  });

  it('nor does a look whose answer is the 401 that ends the session', async () => {
    const ended = new ApiError('UNAUTHENTICATED', 401);
    const clients = async () => {
      throw ended;
    };
    await expect(findCreated({ clients }, body.name)).rejects.toBe(ended);
  });
});

describe('the form', () => {
  it('leaves empty optional fields out', () => {
    expect(toCreateRequest({ ...EMPTY_CLIENT, name: ' A ', industry: 'B', email: ' ' })).toEqual({
      name: 'A',
      city: 'Dubai',
      industry: 'B',
      businessType: 'b2c',
    });
    const full = { ...EMPTY_CLIENT, email: 'o@client.ae', website: 'https://client.ae' };
    expect(toCreateRequest(full)).toMatchObject({
      firstUser: { email: 'o@client.ae' },
      website: 'https://client.ae',
    });
  });
  it('checks what the api would refuse', () => {
    expect(hasBasics({ name: ' ', industry: 'x' })).toBe(false);
    expect([websiteOk(''), websiteOk('https://client.ae'), websiteOk('client.ae')]).toEqual([
      true,
      true,
      false,
    ]);
    expect([emailOk(''), emailOk('a@b.ae'), emailOk('a@')]).toEqual([true, true, false]);
  });
});

describe('icons', () => {
  beforeEach(() => faviconCache.clear());
  it('draws PNG, JPEG, GIF and WebP as they are; a broken SVG or ICO keeps the initials', () => {
    for (const mediaType of ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const) {
      expect(pictureOf({ mediaType, bytes: 'AA==' })).toEqual({
        kind: 'image',
        uri: `data:${mediaType};base64,AA==`,
      });
    }
    expect(pictureOf({ mediaType: 'image/svg+xml', bytes: 'AA==' })).toBeNull();
    expect(pictureOf({ mediaType: 'image/x-icon', bytes: 'AA==' })).toBeNull();
  });
  it('asks once per version, never without an icon, and again after a failure', async () => {
    const load = vi.fn(async () => ({ mediaType: 'image/png' as const, bytes: 'AA==' }));
    const p = { id: 'p', hasFavicon: true, faviconAt: '2026-12-01T00:00:00.000Z' };
    await faviconCache.get(p, load);
    await faviconCache.get(p, load);
    expect(load).toHaveBeenCalledTimes(1);
    await faviconCache.get({ ...p, faviconAt: '2026-12-02T00:00:00.000Z' }, load);
    expect(load).toHaveBeenCalledTimes(2);
    expect(await faviconCache.get({ ...p, hasFavicon: false }, load)).toBeNull();
    const q = { ...p, id: 'q' };
    expect(await faviconCache.get(q, async () => Promise.reject(lost()))).toBeNull();
    expect(await faviconCache.get(q, load)).toMatchObject({ kind: 'image' });
  });
});
