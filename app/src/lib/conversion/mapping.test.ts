import { describe, expect, it, vi } from 'vitest';
import type { ConversionMappingRow } from '../../contracts/conversion.ts';
import { ApiError } from '../api/error.ts';
import { changedStatuses, problemsOf, requestOf, savedToast, saveStatuses } from './mapping.ts';

const saved: ConversionMappingRow[] = [
  { status: 'new', metaEvent: 'Lead', googleEvent: null, enabled: true },
  { status: 'mql', metaEvent: 'Marketing qualified', googleEvent: null, enabled: true },
  { status: 'sql', metaEvent: 'Sales qualified', googleEvent: '111', enabled: true },
];

describe('which statuses changed', () => {
  it('is only the ones whose shown values differ from the saved ones', () => {
    expect(changedStatuses(saved, {})).toEqual([]);
    const edits = {
      new: { metaEvent: 'Lead', googleEvent: '', enabled: true },
      mql: { metaEvent: 'Marketing qualified', googleEvent: '', enabled: false },
      sql: { metaEvent: '', googleEvent: '111', enabled: true },
    };
    expect(changedStatuses(saved, edits)).toEqual(['mql', 'sql']);
  });
});

describe('what may be sent', () => {
  const edit = (metaEvent: string, googleEvent: string) => ({
    mql: { metaEvent, googleEvent, enabled: true },
  });

  it('refuses what the contracts refuse, field by field', () => {
    expect(problemsOf(saved, edit('<b>', ''))).toEqual({ mql: { meta: true } });
    expect(problemsOf(saved, edit('a'.repeat(51), 'lead_1'))).toEqual({
      mql: { meta: true, google: true },
    });
    expect(problemsOf(saved, edit('', '1'.repeat(21)))).toEqual({ mql: { google: true } });
    expect(problemsOf(saved, edit(' A.b:c-d_1 ', ' 123 '))).toEqual({});
    expect(problemsOf(saved, edit('', ''))).toEqual({});
  });

  it('sends an empty field as nothing, and trims', () => {
    expect(requestOf({ metaEvent: '  ', googleEvent: ' 42 ', enabled: false })).toEqual({
      metaEvent: null,
      googleEvent: '42',
      enabled: false,
    });
  });
});

describe('saving several statuses', () => {
  const row = (status: ConversionMappingRow['status']) => ({
    status,
    metaEvent: null,
    googleEvent: null,
    enabled: true,
  });
  const run = (
    send: (s: ConversionMappingRow['status']) => Promise<ConversionMappingRow>,
    stillOpen: () => boolean = () => true,
  ) => {
    const onSaved = vi.fn();
    const sent = vi.fn(send);
    const done = saveStatuses({ statuses: ['new', 'mql', 'sql'], send: sent, onSaved, stillOpen });
    return { done, onSaved, sent };
  };

  it('sends one after the other, never two at once', async () => {
    let open = 0;
    let most = 0;
    const { done, onSaved } = run(async (s) => {
      most = Math.max(most, ++open);
      await Promise.resolve();
      open -= 1;
      return row(s);
    });
    expect(await done).toEqual({ kind: 'saved' });
    expect(most).toBe(1);
    expect(onSaved).toHaveBeenCalledTimes(3);
  });

  it('a failure names the status, keeps what was saved before and sends nothing after', async () => {
    const error = new ApiError('FORBIDDEN', 403);
    const { done, onSaved, sent } = run(async (s) => {
      if (s === 'mql') throw error;
      return row(s);
    });
    expect(await done).toEqual({ kind: 'failed', status: 'mql', before: 1, error });
    expect(onSaved.mock.calls).toEqual([[row('new')]]);
    expect(sent.mock.calls).toEqual([['new'], ['mql']]);
  });

  it('says nothing for an answer of a session that is gone, also when the screen went with it', async () => {
    for (const goneAt of ['new', 'mql']) {
      let open = true;
      const { done } = run(
        async (s) => {
          if (s !== goneAt) return row(s);
          open = false;
          throw new ApiError('INTERNAL', 0, { kind: 'stale' });
        },
        () => open,
      );
      const outcome = await done;
      expect(outcome).toEqual({ kind: 'stopped' });
      expect(savedToast(outcome)).toBeNull();
    }
  });

  it('tells a full save, and leaves a failure to its own message', () => {
    expect(savedToast({ kind: 'saved' })?.kind).toBe('success');
    expect(savedToast({ kind: 'failed', status: 'mql', before: 0, error: null })).toBeNull();
  });

  it('sends nothing more once the screen is closed or shows another project, and says not all was saved', async () => {
    let open = true;
    const { done, sent } = run(
      async (s) => {
        open = false;
        return row(s);
      },
      () => open,
    );
    const outcome = await done;
    expect(savedToast(outcome)).toEqual({ key: 'conversion.mapping.notAll', kind: 'error' });
    expect(sent).toHaveBeenCalledTimes(1);
  });
});
