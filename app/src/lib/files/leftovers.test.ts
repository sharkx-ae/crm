import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isInside } from './inside.ts';

const read = (p: string) => readFileSync(p, 'utf8');
const picker = 'node_modules/expo-document-picker';
const images = 'node_modules/expo-image-picker';

describe('what the app leaves in the cache (M23-37, M23-14)', () => {
  const ours = read('src/lib/files/leftovers.ts');
  const folders = [
    ...(/PICKER_FOLDERS = \[([^\]]+)\]/.exec(ours)?.[1] ?? '').matchAll(/'([^']+)'/g),
  ].map((m) => m[1] as string);

  it('empties the folders the two pickers write to, on both phones', () => {
    expect(folders.sort()).toEqual(['DocumentPicker', 'ImagePicker']);
    const doc = [
      `${picker}/android/src/main/java/expo/modules/documentpicker/DocumentPickerModule.kt`,
      `${picker}/ios/DocumentPickerModule.swift`,
    ].map(read);
    for (const src of doc) expect(src).toContain('"DocumentPicker"');
    expect(
      read(`${images}/android/src/main/java/expo/modules/imagepicker/ImagePickerConstants.kt`),
    ).toContain('"ImagePicker"');
    expect(read(`${images}/ios/MediaHandler.swift`)).toContain('"ImagePicker"');
  });

  it('removes the exports and the picker copies together', () => {
    expect(ours).toMatch(/removeLeftovers[\s\S]*removeExports\(\)[\s\S]*removePickerCopies\(\)/);
  });

  it('runs at the start of the app and at sign-out, in the same place as before', () => {
    const src = read('src/lib/session/project-context.tsx');
    expect(src).toContain('removeLeftovers()');
    expect(src).not.toContain('removeExports()');
  });
});

describe('a picked chat attachment is deleted when it has been sent or taken off (M23-14)', () => {
  const composer = read('src/components/inbox/composer.tsx');
  it('only a copy inside the cache folder may be deleted', () => {
    expect(isInside('file:///cache/', 'file:///cache/DocumentPicker/a.pdf')).toBe(true);
    expect(isInside('file:///cache', 'file:///cache/ImagePicker/a.jpg')).toBe(true);
    expect(isInside('file:///cache/', 'file:///cache2/a.pdf')).toBe(false);
    expect(isInside('file:///cache/', 'file:///docs/a.pdf')).toBe(false);
    expect(isInside('file:///cache/', 'file:///cache/../docs/a.pdf')).toBe(false);
  });

  it('the composer removes it after a successful send, when it is taken off, and when another replaces it', () => {
    expect(composer).toContain('removePicked(');
    expect(composer.match(/removePicked\(/g)?.length).toBeGreaterThanOrEqual(3);
  });
});
