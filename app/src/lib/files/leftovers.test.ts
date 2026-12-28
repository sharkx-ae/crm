import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');
const picker = 'node_modules/expo-document-picker';

describe('what the app leaves in the cache (M23-37)', () => {
  it('empties the picker folder the picker itself writes to, on both phones', () => {
    const ours = read('src/lib/files/leftovers.ts');
    const name = /PICKER_FOLDER = '([^']+)'/.exec(ours)?.[1];
    expect(name).toBeTruthy();
    expect(
      read(`${picker}/android/src/main/java/expo/modules/documentpicker/DocumentPickerModule.kt`),
    ).toContain(`"${name}"`);
    expect(read(`${picker}/ios/DocumentPickerModule.swift`)).toContain(`"${name}"`);
  });

  it('removes the exports and the picker copies together', () => {
    const ours = read('src/lib/files/leftovers.ts');
    expect(ours).toMatch(/removeLeftovers[\s\S]*removeExports\(\)[\s\S]*removePickerCopies\(\)/);
  });

  it('runs at the start of the app and at sign-out, in the same place as before', () => {
    const src = read('src/lib/session/project-context.tsx');
    expect(src).toContain('removeLeftovers()');
    expect(src).not.toContain('removeExports()');
  });
});
