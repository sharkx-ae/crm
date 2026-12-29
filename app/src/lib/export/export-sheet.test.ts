import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import { disk } from '../testing/files.ts';
import { fakePhone, settle } from '../testing/phone.ts';
import { exportErrorText } from './errors.ts';

const phone = fakePhone();
const { default: ExportSheet } = await import('../../app/export-sheet.tsx');
const { LeadsQueryProvider } = await import('../data/leads-query.tsx');

const server = new ApiError('INTERNAL', 500);
const EXPORT = t('reports.export.csv');
const chunk = (nextCursor: unknown) => ({
  rows: [{ name: 'Layla', answers: {} }],
  nextCursor,
});
/** The files on the phone at the moment each chunk is asked for. */
const during: number[] = [];
const open = async (...chunks: (() => Promise<unknown>)[]) => {
  phone.params = { kind: 'leads' };
  phone.api = {
    exportLeads: vi.fn(() => {
      during.push(disk.files.size);
      return (chunks.shift() as () => Promise<unknown>)();
    }),
  };
  const s = phone.show(LeadsQueryProvider, { children: { type: ExportSheet, props: {} } });
  s.press(EXPORT);
  await settle();
  return s;
};
beforeEach(() => {
  disk.reset();
  during.length = 0;
});

describe('the export file does not stay on the phone (M23-46)', () => {
  it('when a later part fails', async () => {
    const s = await open(
      async () => chunk({ at: 'x', id: 'y' }),
      async () => Promise.reject(server),
    );
    expect(during).toEqual([1, 1]); // there was a file
    expect([...disk.files]).toEqual([]);
    expect(phone.share).not.toHaveBeenCalled();
    expect(s.text()).toContain(exportErrorText(server)); // and it can be tried again:
    expect(() => s.press(EXPORT)).not.toThrow();
  });

  it('when the sheet is closed, or Cancel is pressed, in the middle', async () => {
    for (const stop of ['close', 'cancel'] as const) {
      let ok: (v: unknown) => void = () => undefined;
      const s = await open(
        () =>
          new Promise((resolve) => {
            ok = resolve;
          }),
      );
      expect(disk.files.size).toBe(1);
      if (stop === 'close') {
        s.unmount();
        expect([...disk.files]).toEqual([]); // at once, not when the answer comes
      } else s.press(t('reports.export.cancel'));
      ok(chunk(null));
      await settle();
      expect([...disk.files], stop).toEqual([]);
    }
    expect(phone.share).not.toHaveBeenCalled();
  });

  it('when it has been shared, and when sharing fails', async () => {
    await open(async () => chunk(null));
    expect(phone.share).toHaveBeenCalledTimes(1);
    expect([...disk.files]).toEqual([]);
    phone.share.mockRejectedValueOnce(new Error('no'));
    await open(async () => chunk(null));
    expect([...disk.files]).toEqual([]);
  });
});

it('two fast taps on Export make one file (R-M16)', async () => {
  const s = await open(async () => Promise.reject(server));
  const ask = vi.fn(() => new Promise<never>(() => undefined));
  phone.api.exportLeads = ask;
  s.pressTwice(EXPORT);
  await settle();
  expect(ask).toHaveBeenCalledTimes(1);
});
