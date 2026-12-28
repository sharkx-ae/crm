import { beforeEach, describe, expect, it, vi } from 'vitest';
import { disk } from '../testing/files.ts';

vi.mock('expo-file-system', async () => (await import('../testing/files.ts')).fakeFileSystem);
const picked = vi.hoisted(() => ({ answer: async (): Promise<unknown> => ({ canceled: true }) }));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: () => picked.answer() }));

const { removeLeftovers } = await import('./leftovers.ts');
const { createExportFile } = await import('../export/temp-file.ts');
const { pickDocument } = await import('../inbox/pick.ts');
const { pickLeadFile } = await import('../import/file.ts');

const APP = 'file:///var/mobile/Containers/Data/Application/A1/';
const CACHE = `${APP}Library/Caches/`;
const INBOX = `${APP}tmp/com.example.app-Inbox/`;
const put = (...uris: string[]) => {
  for (const uri of uris) disk.files.add(uri);
};
const left = () => [...disk.files];

describe('what removeLeftovers really deletes (M23-37)', () => {
  beforeEach(() => disk.reset(CACHE));

  it('deletes what both pickers copied and an export, and nothing else in the cache', () => {
    put(`${CACHE}DocumentPicker/a.csv`, `${CACHE}ImagePicker/b.jpg`, `${CACHE}other/c.bin`);
    createExportFile('leads.csv');
    expect(left()).toHaveLength(4);
    removeLeftovers();
    expect(left()).toEqual([`${CACHE}other/c.bin`]);
  });

  it("deletes the iPhone's own copy of a picked file, and leaves the rest of its folder alone", () => {
    put(`${INBOX}a.csv`, `${INBOX}b/c.pdf`, `${APP}tmp/upload.tmp`, `${APP}tmp/other/d.bin`);
    removeLeftovers();
    expect(left()).toEqual([`${APP}tmp/upload.tmp`, `${APP}tmp/other/d.bin`]);
  });

  it.each([`${CACHE}DocumentPicker/`, `${CACHE}ImagePicker/`, INBOX])(
    'when %s cannot be deleted, the others still go and nothing is thrown',
    (stuck) => {
      const all = [`${CACHE}DocumentPicker/`, `${CACHE}ImagePicker/`, INBOX];
      put(...all.map((dir) => `${dir}a.bin`));
      disk.locked.add(stuck);
      removeLeftovers();
      expect(left()).toEqual([`${stuck}a.bin`]);
    },
  );

  it('touches nothing beside the cache on Android', () => {
    disk.reset('file:///data/user/0/com.example.app/cache/');
    put('file:///data/user/0/com.example.app/tmp/x-Inbox/a.csv');
    removeLeftovers();
    expect(left()).toHaveLength(1);
  });
});

describe('right after the file picker (M23-37)', () => {
  beforeEach(() => disk.reset(CACHE));
  const copy = `${CACHE}DocumentPicker/a.csv`;

  it.each([
    ['a chat attachment', pickDocument],
    ['a lead file', pickLeadFile],
  ])("%s: the iPhone's own copy goes at once, the one the app reads stays", async (_n, pick) => {
    picked.answer = async () => {
      put(`${INBOX}a.csv`, copy);
      return { canceled: false, assets: [{ uri: copy, name: 'a.csv', size: 3 }] };
    };
    expect((await pick())?.uri).toBe(copy);
    expect(left()).toEqual([copy]);
  });
});
