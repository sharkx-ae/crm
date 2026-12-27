import { describe, expect, it } from 'vitest';
import type { LeadExportRequest, LeadExportRows } from '../../contracts/leads.ts';
import type { LeadCsvLabels } from './csv.ts';
import { leadsFileName, reportFileName } from './names.ts';
import { CHUNK_ROWS, ExportCancelled, MAX_ROWS, writeLeadsCsv } from './run-leads.ts';

const labels: LeadCsvLabels = {
  name: 'Name',
  phone: 'Phone',
  email: 'Email',
  source: 'Source',
  campaign: 'Campaign',
  status: 'Status',
  reason: 'Reason',
  owner: 'Owner',
  received: 'Received',
};
const PROJECT = '00000000-0000-4000-8000-000000000001';
const row = (i: number) => ({
  name: i === 0 ? '=evil()' : `Lead ${i}`,
  phone: null,
  email: null,
  source: 'meta' as const,
  campaign: null,
  status: 'new' as const,
  reason: null,
  receivedAt: '2026-11-25T00:00:00.000Z',
  ownerName: null,
});
const cursorAt = (n: number) => ({
  createdAt: `2026-11-25T00:00:00.${String(n).padStart(6, '0')}Z`,
  id: PROJECT,
});

/** A fake api with `total` leads, answering in the chunks it is asked for. */
function fakeApi(total: number) {
  const asked: LeadExportRequest[] = [];
  const fetchChunk = async (body: LeadExportRequest): Promise<LeadExportRows> => {
    asked.push(body);
    const start = body.cursor ? Number(body.cursor.createdAt.match(/\.(\d{6})Z/)?.[1]) : 0;
    const limit = body.limit ?? 1;
    const n = Math.min(limit, total - start);
    const more = start + n < total;
    return {
      view: 'staff',
      rows: Array.from({ length: n }, (_, i) => row(start + i)),
      nextCursor: more ? cursorAt(start + n) : null,
    };
  };
  return { asked, fetchChunk };
}
const run = (total: number, extra: Partial<Parameters<typeof writeLeadsCsv>[0]> = {}) => {
  const api = fakeApi(total);
  let file = '';
  const done = writeLeadsCsv({
    filter: { projectId: PROJECT, tab: 'all' },
    labels,
    fetchChunk: api.fetchChunk,
    write: (t) => {
      file += t;
    },
    cancelled: () => false,
    ...extra,
  });
  return { api, done, file: () => file };
};

describe('the leads file', () => {
  it('starts with the UTF-8 mark and the web header, then guards a formula in a name', async () => {
    const r = run(3);
    expect(await r.done).toEqual({ rows: 3 });
    expect(
      r
        .file()
        .startsWith('\uFEFFName,Phone,Email,Source,Campaign,Status,Reason,Owner,Received\r\n'),
    ).toBe(true);
    expect(r.file()).toContain("'=evil()");
    expect(r.file().trimEnd().split('\r\n')).toHaveLength(4);
  });

  it('asks again with the cursor until there is none, in chunks of 2,000', async () => {
    const r = run(4_500);
    expect(await r.done).toEqual({ rows: 4_500 });
    expect(r.api.asked.map((b) => b.limit)).toEqual([CHUNK_ROWS, CHUNK_ROWS, CHUNK_ROWS]);
    expect(r.api.asked[0]?.cursor).toBeUndefined();
    expect(r.api.asked[1]?.cursor).toBeDefined();
  });

  it('stops at 10,000 leads, and asks for only what is left', async () => {
    const r = run(25_000);
    expect(await r.done).toEqual({ rows: MAX_ROWS });
    expect(r.api.asked.at(-1)?.limit).toBe(2_000);
    expect(r.api.asked).toHaveLength(5);
  });

  it('writes an empty list as the header alone', async () => {
    const r = run(0);
    expect(await r.done).toEqual({ rows: 0 });
    expect(r.file().trimEnd().split('\r\n')).toHaveLength(1);
  });

  it('reports the rows written so far after each chunk', async () => {
    const seen: number[] = [];
    await run(4_500, { onProgress: (n) => seen.push(n) }).done;
    expect(seen).toEqual([2_000, 4_000, 4_500]);
  });

  it('stops on Cancel before the next request and rejects with ExportCancelled', async () => {
    let stop = false;
    const r = run(6_000, { cancelled: () => stop, onProgress: () => (stop = true) });
    await expect(r.done).rejects.toBeInstanceOf(ExportCancelled);
    expect(r.api.asked).toHaveLength(1);
  });

  it('lets an api error through, so the screen can say why and remove the file', async () => {
    await expect(
      writeLeadsCsv({
        filter: { projectId: PROJECT, tab: 'all' },
        labels,
        fetchChunk: async () => {
          throw new Error('429');
        },
        write: () => undefined,
        cancelled: () => false,
      }),
    ).rejects.toThrow('429');
  });
});

describe('the file names', () => {
  it("are the web's", () => {
    expect(leadsFileName('Lumière Aesthetics', '2026-12-27')).toBe(
      'YAN-CRM-Leads-Lumi-re-Aesthetics-2026-12-27.csv',
    );
    expect(reportFileName('Lumière Aesthetics', '2026-11-01', '2026-11-30')).toBe(
      'Lumi-re-Aesthetics-report-2026-11-01-2026-11-30.csv',
    );
  });
});
