import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The accent is Rose in the dark theme and Yan Indigo in the light one. The Spectrum button's label colour (on-accent,
// always Deep Void) is only readable on Rose, so a solid accent fill must carry `text-role-on-fill`, which is Void on
// Rose and white on Indigo. This reads every component and fails on the mismatch that made the notification count and
// the switch thumb unreadable in the light theme.

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [p] : [];
  });
}

describe('solid accent fills', () => {
  const src = files('src');
  // a class string (between quotes) with a SOLID accent background: bg-role-accent, not -soft, -mid or a /opacity
  const SOLID = /(?<![\w-])(?:data-\[[^\]]+\]:)?bg-role-accent(?![\w-]|\/)/;

  it('never pairs a solid accent fill with the Spectrum button label colour', () => {
    const bad: string[] = [];
    for (const file of src) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/(['"`])((?:(?!\1)[^\n])*?)\1/g)) {
        const cls = m[2] as string;
        if (SOLID.test(cls) && /text-role-on-accent/.test(cls))
          bad.push(`${file}: ${cls.slice(0, 80)}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('gives the filled count badges, the filled avatar and the switch thumb the on-fill colour', () => {
    const need: [string, string][] = [
      ['src/components/shell/bell.tsx', 'text-role-on-fill'],
      ['src/components/inbox/chat-row.tsx', 'text-role-on-fill'],
      ['src/components/ui/avatar.tsx', 'bg-role-accent text-role-on-fill'],
      ['src/components/ui/switch.tsx', 'data-[state=checked]:bg-role-on-fill'],
    ];
    for (const [file, expected] of need) {
      expect(readFileSync(file, 'utf8'), file).toContain(expected);
    }
  });
});
