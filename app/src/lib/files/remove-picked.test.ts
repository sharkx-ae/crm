import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Attachment } from '../inbox/attachment.ts';
import { takePicked } from '../inbox/choose-file.ts';
import { disk } from '../testing/files.ts';
import { removePicked } from './leftovers.ts';

vi.mock('expo-file-system', async () => (await import('../testing/files.ts')).fakeFileSystem);

const copy = (name: string) => `${disk.cache}DocumentPicker/${name}`;
beforeEach(() => disk.reset());

describe('removePicked (M23-14)', () => {
  it('deletes the copy in the cache, and only that one', () => {
    disk.files.add(copy('a.pdf')).add(copy('b.pdf'));
    removePicked(copy('a.pdf'));
    expect([...disk.files]).toEqual([copy('b.pdf')]);
  });

  it('never deletes the person’s own file', () => {
    const own = 'file:///storage/Download/a.pdf';
    const tricky = `${disk.cache}../documents/a.pdf`;
    disk.files.add(own).add(tricky);
    removePicked(own);
    removePicked(tricky);
    expect([...disk.files]).toEqual([own, tricky]);
  });

  it('a file that is gone or cannot be deleted breaks nothing', () => {
    disk.files.add(copy('a.pdf'));
    disk.locked.add(copy('a.pdf'));
    expect(() => removePicked(copy('a.pdf'))).not.toThrow();
    expect(() => removePicked(copy('never.pdf'))).not.toThrow();
  });
});

describe('a file that was picked for a chat (M23-14)', () => {
  const file = (name: string, over: Partial<Attachment> = {}): Attachment => {
    disk.files.add(copy(name));
    return { uri: copy(name), name, mime: 'application/pdf', size: 10, kind: 'document', ...over };
  };

  it('a refused one is deleted at once, and the one chosen before stays', () => {
    const before = file('before.pdf');
    for (const pick of [
      () => file('big.pdf', { size: 1e9 }),
      () => file('x.exe', { mime: 'application/exe' }),
      () => file('empty.pdf', { size: 0 }),
    ]) {
      expect(takePicked(pick(), before, removePicked)).toHaveProperty('problem');
      expect([...disk.files]).toEqual([before.uri]);
    }
  });

  it('a good one replaces the one before, whose copy goes', () => {
    const [before, next] = [file('before.pdf'), file('next.pdf')];
    expect(takePicked(next, before, removePicked)).toEqual({ file: next });
    expect([...disk.files]).toEqual([next.uri]);
    expect(takePicked(next, next, removePicked)).toEqual({ file: next }); // the same one again
    expect([...disk.files]).toEqual([next.uri]);
  });
});
