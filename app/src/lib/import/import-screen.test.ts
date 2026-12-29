import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/error.ts';
import { t } from '../i18n/index.ts';
import { fakePhone, PROJECT, settle } from '../testing/phone.ts';

const phone = fakePhone();
vi.doMock('./file.ts', () => ({
  pickLeadFile: vi.fn(async () => ({ uri: 'file:///a.csv', name: 'spring-leads.csv', size: 9 })),
  readFile: async () => new Blob(['x']),
  removeFile: () => undefined,
}));
const { default: Import } = await import('../../app/import-leads.tsx');

const START = t('integrations.import.start');
const stage = {
  uploadId: 'up1',
  headers: ['Full name', 'Mobile', 'Budget'],
  sample: [],
  suggested: { 'Full name': 'name', Mobile: 'mobile' },
  rowCount: 3,
};
const state = (status: string, over: object = {}) => ({
  uploadId: 'up1',
  status,
  rowCount: 3,
  summary: { created: 1, merged: 0, skipped: 2, already: 0 },
  skips: [
    { row: 4, reason: 'no_contact' },
    { row: 7, reason: 'no_contact' },
  ],
  ...over,
});
const dropped = () => Promise.reject(new ApiError('INTERNAL', 0, { kind: 'network' }));
const never = () => new Promise<never>(() => undefined);

const ready = async (api: object) => {
  phone.params = {};
  phone.api = { stageCsv: vi.fn(async () => stage), ...api };
  const s = phone.show(Import);
  s.press(t('integrations.import.choose'));
  await settle();
  await settle();
  return s;
};
const read = async (...answers: (() => Promise<unknown>)[]) => {
  let n = 0;
  const csvImport = vi.fn(() => (answers[n++] ?? never)());
  const startCsv = vi.fn(answers.length > 1 ? dropped : async () => state('running'));
  const s = await ready({ startCsv, csvImport });
  s.press(START);
  await settle();
  await settle();
  return s;
};

describe('the check before Start (M23-40)', () => {
  it('shows the project, the file, its rows, and next to each column where it goes', async () => {
    const s = await ready({});
    const words = s.words();
    expect(words).toContain(t('integrations.import.goesTo', { project: 'Palm Fitness' }));
    expect(words).toContain('spring-leads.csv');
    for (const [header, target] of [
      ['Full name', t('integrations.import.target.name')],
      ['Mobile', t('integrations.import.target.phone')],
      ['Budget', t('integrations.import.target.custom')],
    ])
      expect(words[words.indexOf(header as string) + 1]).toBe(target);
  });
});

describe('what the screen promises after Start (M23-38)', () => {
  const LEAVE = t('integrations.import.runningHint');
  const STAY = t('integrations.import.runningUnsureHint');

  it('a Start that was answered: the person may leave', async () => {
    const s = await read(never);
    expect(s.text()).toContain(LEAVE);
  });

  it('a Start without an answer: the person must stay while nobody knows', async () => {
    const s = await read(dropped, never);
    expect(s.text()).toContain(STAY);
    expect(s.text()).not.toContain(LEAVE);
  });

  it('and may leave once the server says it runs', async () => {
    const s = await read(dropped, async () => state('running'));
    expect(s.text()).toContain(LEAVE);
    expect(s.text()).not.toContain(STAY);
  });

  it('a Start that did not arrive can be tapped again', async () => {
    const s = await read(dropped, async () => state('staged'));
    expect(s.text()).toContain(t('integrations.import.startFailed'));
    s.press(START);
    expect(phone.api.startCsv).toHaveBeenCalledTimes(2);
  });
});

describe('the end of an import (M23-43)', () => {
  it('lists the rows that were skipped, and says it is done to a screen reader', async () => {
    const s = await read(async () => state('done'));
    for (const row of [4, 7])
      expect(s.words()).toContain(t('integrations.import.skipLine', { row }));
    expect(phone.announce.mock.calls).toEqual([[t('integrations.import.doneTitle')]]);
  });

  it('says that it failed, that a file was refused, and that the progress is lost', async () => {
    await read(async () => state('failed'));
    expect(phone.announce.mock.calls.at(-1)?.[0]).toContain(t('integrations.import.failedTitle'));

    await read(async () => Promise.reject(new ApiError('INTERNAL', 500)));
    expect(phone.announce.mock.calls.at(-1)?.[0]).toBe(t('integrations.import.progressLost'));

    const before = phone.announce.mock.calls.length;
    const s = await ready({
      stageCsv: async () => Promise.reject(new ApiError('VALIDATION', 400)),
    });
    expect(phone.announce.mock.calls).toHaveLength(before + 1);
    expect(s.words()).toContain(t('integrations.import.choose'));
  });
});

describe('Start is sent once (M23-46)', () => {
  it('for two taps in one go', async () => {
    const s = await ready({ startCsv: vi.fn(never), csvImport: vi.fn(never) });
    s.pressTwice(START);
    expect(phone.api.startCsv).toHaveBeenCalledTimes(1);
    expect(phone.api.startCsv).toHaveBeenCalledWith(PROJECT, 'up1', stage.suggested);
  });
});
