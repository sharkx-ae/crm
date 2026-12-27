import type { LeadExportRequest, LeadExportRows } from '../../contracts/leads.ts';
import { BOM, type LeadCsvLabels, leadsCsvChunk, leadsCsvHeader } from './csv.ts';

// The leads file (M18 S2): the list's filters asked chunk by chunk, each chunk written to the file as it arrives, so the
// phone never holds the whole list. The same limits as the web's route: 2,000 rows a chunk here (1,000 there), at most
// 10,000 leads.
export const CHUNK_ROWS = 2_000;
export const MAX_ROWS = 10_000;

/** What the person pressed Cancel on. Not a failure: the screen just closes the progress and leaves no file. */
export class ExportCancelled extends Error {
  constructor() {
    super('export cancelled');
    this.name = 'ExportCancelled';
  }
}

export type LeadsFilter = Omit<LeadExportRequest, 'cursor' | 'limit'>;

export async function writeLeadsCsv(opts: {
  filter: LeadsFilter;
  labels: LeadCsvLabels;
  /** One request to the api: the filter, a cursor after the first, and the chunk size. */
  fetchChunk: (body: LeadExportRequest) => Promise<LeadExportRows>;
  /** Appends text to the file. */
  write: (text: string) => void;
  /** True once the person pressed Cancel. Checked before every request and write. */
  cancelled: () => boolean;
  /** Called after each chunk with the rows written so far. */
  onProgress?: (rows: number) => void;
}): Promise<{ rows: number }> {
  const { filter, labels, fetchChunk, write, cancelled, onProgress } = opts;
  const stop = () => {
    if (cancelled()) throw new ExportCancelled();
  };
  stop();
  write(BOM + leadsCsvHeader(labels));
  let rows = 0;
  let cursor: LeadExportRequest['cursor'];
  while (rows < MAX_ROWS) {
    stop();
    const page = await fetchChunk({
      ...filter,
      ...(cursor ? { cursor } : {}),
      limit: Math.min(CHUNK_ROWS, MAX_ROWS - rows),
    });
    stop();
    if (page.rows.length > 0) {
      write(leadsCsvChunk(page.rows));
      rows += page.rows.length;
      onProgress?.(rows);
    }
    cursor = page.nextCursor ?? undefined;
    if (!cursor || page.rows.length === 0) break;
  }
  return { rows };
}
