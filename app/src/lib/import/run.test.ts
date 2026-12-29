import { describe, expect, it, vi } from 'vitest';
import type { CsvImportResponse, CsvStageResponse } from '../../contracts/csv.ts';
import { ApiError } from '../api/error.ts';
import { stageProblem, startProblemText, UploadTooSlow } from './problems.ts';
import { stageFile, startConfirmed, startOnce, watchImport } from './run.ts';

const UPLOAD = '3f1d2c4e-0b1a-4c3d-8e5f-6a7b8c9d0e1f';
const ids = { projectId: 'p1', uploadId: UPLOAD };
const mapping = { name: 'name', phone: 'phone' } as const;
const staged: CsvStageResponse = {
  uploadId: UPLOAD,
  headers: ['name', 'phone'],
  sample: ['x', 'y'],
  suggested: { name: 'name', phone: 'phone' },
  rowCount: 3,
};
const state = (status: CsvImportResponse['status']): CsvImportResponse => ({
  uploadId: UPLOAD,
  status,
  rowCount: 3,
  summary: { created: 1, merged: 1, skipped: 1, already: 0 },
  skips: [{ row: 3, reason: 'no_contact' }],
});
const offline = () => new ApiError('INTERNAL', 0, { kind: 'network' });
const blobOf = (size: number) => ({ size }) as unknown as Blob;

describe('stageFile', () => {
  it('sends the bytes and removes the picker copy', async () => {
    const remove = vi.fn();
    const send = vi.fn(async () => staged);
    const res = await stageFile(
      { uri: 'file:///a.csv', name: 'a.csv', size: 100 },
      { read: async () => blobOf(100), send, remove },
    );
    expect(res).toBe(staged);
    expect(send).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith('file:///a.csv');
  });

  it('refuses a file over 5 MB before reading it, and still removes the copy', async () => {
    const read = vi.fn();
    const remove = vi.fn();
    const send = vi.fn();
    await expect(
      stageFile(
        { uri: 'file:///big.csv', name: 'big.csv', size: 5 * 1024 * 1024 + 1 },
        { read, send, remove },
      ),
    ).rejects.toMatchObject({ name: 'FileTooLarge' });
    expect(read).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('checks the real size too when the picker did not know it', async () => {
    const send = vi.fn();
    const remove = vi.fn();
    await expect(
      stageFile(
        { uri: 'file:///x.csv', name: 'x.csv', size: null },
        { read: async () => blobOf(6 * 1024 * 1024), send, remove },
      ),
    ).rejects.toMatchObject({ name: 'FileTooLarge' });
    expect(send).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('removes the copy when the upload fails, and when the file cannot be read', async () => {
    const remove = vi.fn();
    await expect(
      stageFile(
        { uri: 'file:///a.csv', name: 'a.csv', size: 10 },
        {
          read: async () => blobOf(10),
          send: async () => {
            throw offline();
          },
          remove,
        },
      ),
    ).rejects.toBeInstanceOf(ApiError);
    await expect(
      stageFile(
        { uri: 'file:///b.csv', name: 'b.csv', size: 10 },
        {
          read: async () => {
            throw new Error('gone');
          },
          send: vi.fn(),
          remove,
        },
      ),
    ).rejects.toMatchObject({ name: 'FileUnreadable' });
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it('is not broken by a clean-up that throws', async () => {
    const res = await stageFile(
      { uri: 'file:///a.csv', name: 'a.csv', size: 10 },
      {
        read: async () => blobOf(10),
        send: async () => staged,
        remove: () => {
          throw new Error('locked');
        },
      },
    );
    expect(res).toBe(staged);
  });
});

describe('startOnce', () => {
  it('starts one time and returns the running import', async () => {
    const start = vi.fn(async () => state('running'));
    const read = vi.fn();
    expect(await startOnce(ids, mapping, { start, read })).toEqual(state('running'));
    expect(start).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
  });

  it('reads the import when the answer is lost, and goes on if it began', async () => {
    const start = vi.fn(async () => {
      throw offline();
    });
    const read = vi.fn(async () => state('running'));
    const lost = vi.fn();
    expect(await startOnce(ids, mapping, { start, read, onLostAnswer: lost })).toEqual(
      state('running'),
    );
    expect(start).toHaveBeenCalledTimes(1); // never a second start
    expect(lost).toHaveBeenCalled();
  });

  it('lets the person tap Start again only when the read says it did not begin', async () => {
    const start = vi.fn(async () => {
      throw offline();
    });
    const read = vi.fn(async () => state('staged'));
    await expect(startOnce(ids, mapping, { start, read })).rejects.toBeInstanceOf(ApiError);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('says "unknown" while it is still offline, and surfaces a real api error at once', async () => {
    const start = vi.fn(async () => {
      throw offline();
    });
    const read = vi.fn(async () => {
      throw offline();
    });
    expect(await startOnce(ids, mapping, { start, read })).toBe('unknown');
    const refused = vi.fn(async () => {
      throw new ApiError('RATE_LIMITED', 429, { retryAfterSec: 120 });
    });
    await expect(startOnce(ids, mapping, { start: refused, read })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
  });
});

describe('startOnce, after an answer that is not what it seems (M23-41)', () => {
  const refused = () => new ApiError('CONFLICT', 409);

  it('reads the import when Start is refused, and shows it if it began after all', async () => {
    const start = vi.fn(async () => {
      throw refused();
    });
    const read = vi.fn(async () => state('done'));
    expect(await startOnce(ids, mapping, { start, read })).toEqual(state('done'));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('keeps the refusal when the import still waits, or cannot be read', async () => {
    const start = vi.fn(async () => {
      throw refused();
    });
    await expect(
      startOnce(ids, mapping, { start, read: async () => state('staged') }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      startOnce(ids, mapping, {
        start,
        read: async () => {
          throw new ApiError('INTERNAL', 500);
        },
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('does not read for a rate limit: nothing began', async () => {
    const read = vi.fn();
    const start = vi.fn(async () => {
      throw new ApiError('RATE_LIMITED', 429);
    });
    await expect(startOnce(ids, mapping, { start, read })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
    expect(read).not.toHaveBeenCalled();
  });

  it('says "unknown", not "could not start", when the check after a lost answer fails', async () => {
    const start = vi.fn(async () => {
      throw offline();
    });
    const read = vi.fn(async () => {
      throw new ApiError('INTERNAL', 500);
    });
    expect(await startOnce(ids, mapping, { start, read })).toBe('unknown');
  });
});

describe('startConfirmed (M23-38)', () => {
  it('is true only once the server says the import has begun or ended', () => {
    expect(startConfirmed(state('staged'))).toBe(false);
    expect(startConfirmed(state('running'))).toBe(true);
    expect(startConfirmed(state('done'))).toBe(true);
    expect(startConfirmed(state('failed'))).toBe(true);
  });
});

describe('watchImport', () => {
  const run = (reads: (() => Promise<CsvImportResponse>)[], o: { until?: never } = {}) => {
    let i = 0;
    const waits: number[] = [];
    const updates: string[] = [];
    const waiting: boolean[] = [];
    const result = watchImport(
      async () => (reads[Math.min(i++, reads.length - 1)] as () => Promise<CsvImportResponse>)(),
      {
        stopped: () => false,
        wait: async (ms) => {
          waits.push(ms);
        },
        onUpdate: (s) => updates.push(s.status),
        onWaiting: (w) => waiting.push(w),
        ...o,
      },
    );
    return { result, waits, updates, waiting };
  };

  it('reads every 2 seconds until the import is done', async () => {
    const r = run([
      async () => state('running'),
      async () => state('running'),
      async () => state('done'),
    ]);
    expect((await r.result)?.status).toBe('done');
    expect(r.waits).toEqual([2000, 2000]);
    expect(r.updates).toEqual(['running', 'running', 'done']);
  });

  it('keeps reading through a dropped connection and says so once it is back', async () => {
    const r = run([
      async () => state('running'),
      async () => {
        throw offline();
      },
      async () => state('done'),
    ]);
    expect((await r.result)?.status).toBe('done');
    expect(r.waiting).toEqual([false, true, false]);
  });

  it('stops on an api error, and stops reading when the screen is closed', async () => {
    const bad = run([
      async () => {
        throw new ApiError('NOT_FOUND', 404);
      },
    ]);
    await expect(bad.result).rejects.toMatchObject({ code: 'NOT_FOUND' });
    let closed = false;
    const read = vi.fn(async () => {
      closed = true;
      return state('running');
    });
    const out = await watchImport(read, {
      stopped: () => closed,
      wait: async () => {},
      onUpdate: () => {},
      onWaiting: () => {},
    });
    expect(out).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe('problem texts', () => {
  it('names the web reason, the rate limit, or says it could not be sent', () => {
    const reason = (r: string) => new ApiError('VALIDATION', 422, { details: { reason: r } });
    expect(stageProblem(reason('too_many_rows')).text).toBe(
      'The file has more than 10,000 leads. Split it into smaller files.',
    );
    expect(stageProblem(reason('no_contact_column')).text).toContain('email or phone column');
    expect(stageProblem(new ApiError('RATE_LIMITED', 429, { retryAfterSec: 30 })).text).toContain(
      '1 minute',
    );
    expect(stageProblem(new ApiError('RATE_LIMITED', 429, { retryAfterSec: 600 })).text).toContain(
      '10 minutes',
    );
    expect(stageProblem(offline()).text).toContain('Check your connection');
    expect(stageProblem(reason('made_up')).text).toContain('Check your connection');
    expect(startProblemText(new ApiError('RATE_LIMITED', 429, { retryAfterSec: 60 }))).toContain(
      '1 minute',
    );
    expect(startProblemText(offline())).toContain('could not start');
  });
});

describe('an upload the api cut off because it was too slow (M22-15)', () => {
  const file = { uri: 'file:///a.csv', name: 'a.csv', size: 4_000_000 };
  const clock = (ms: number) => {
    let n = 0;
    return () => (n++ === 0 ? 0 : ms);
  };
  const run = (error: unknown, ms: number) =>
    stageFile(file, {
      read: async () => blobOf(4_000_000),
      send: async () => {
        throw error;
      },
      remove: () => {},
      now: clock(ms),
    });

  it('says the file is too slow for this connection when the upload ran long and then broke', async () => {
    await expect(run(offline(), 40_000)).rejects.toBeInstanceOf(UploadTooSlow);
    await expect(
      run(new ApiError('INTERNAL', 0, { kind: 'timeout' }), 120_000),
    ).rejects.toBeInstanceOf(UploadTooSlow);
    await expect(
      run(new ApiError('INTERNAL', 408, { kind: 'contract' }), 31_000),
    ).rejects.toBeInstanceOf(UploadTooSlow);
  });

  it('keeps "check your connection" for a call that failed at once', async () => {
    await expect(run(offline(), 800)).rejects.toMatchObject({ kind: 'network' });
  });

  it('keeps the api reasons for a file it refused', async () => {
    const refused = new ApiError('VALIDATION', 422, { details: { reason: 'empty' } });
    await expect(run(refused, 50_000)).rejects.toBe(refused);
  });

  it('is told in words that suggest a faster connection or a smaller file', () => {
    expect(stageProblem(new UploadTooSlow()).text).toMatch(/Wi-Fi|faster/i);
  });
});
