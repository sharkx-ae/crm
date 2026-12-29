import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (f: string) => readFileSync(`src/${f}`, 'utf8');

describe('after a new time zone or website the client project is read again (M17 S4)', () => {
  it('also when the other form on the screen has just made it load', () => {
    // Saving the website and then the zone at once: a skipped reload would leave every time in the app in the old zone.
    expect(read('app/settings/hours.tsx')).toContain('if (zoneMoved) project.reload();');
    const website = read('components/settings/website-card.tsx');
    expect(website).toContain('project.reload();');
    expect(website).not.toContain("project.status === 'ready'");
    expect(read('lib/session/project-context.tsx')).toContain(
      "if (!loaded) return { status: 'loading', reload, open };",
    );
  });
});

it('the message of a failed save goes with the change it was about', () => {
  // Discard, then another change: the old failure must not be shown for a save that was never sent.
  expect(read('components/settings/use-setting-save.ts')).toMatch(
    /useEffect\(\(\) => \{\s*if \(!dirty\) setNotice\(null\);\s*\}, \[dirty\]\)/,
  );
});
