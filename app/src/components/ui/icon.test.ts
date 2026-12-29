import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MENU } from '../../lib/nav/menu.ts';
import { SETTINGS } from '../../lib/nav/settings-rows.ts';

// The app's icons against the web's (M24 S4), read from both source files, so that they cannot drift apart.
const WEB = '../web/src/components/ui/icons.tsx';
const APP = 'src/components/ui/icon.tsx';

/** Every entry of a file's ICONS object as its drawn elements: the tag in small letters and its attributes. */
function shapes(file: string): Map<string, string[]> {
  const source = readFileSync(file, 'utf8');
  const table = source.slice(
    source.indexOf('const ICONS = {'),
    source.indexOf('} satisfies Record<string, ReactNode>;'),
  );
  const entries = [...table.matchAll(/^ {2}(\w+):/gm)];
  return new Map(
    entries.map((entry, i) => {
      const body = table.slice(entry.index, entries[i + 1]?.index ?? table.length);
      const elements = [...body.matchAll(/<(path|rect|circle|ellipse)\s([^>]*?)\/>/gi)].map(
        ([, tag = '', attributes = '']) =>
          `${tag.toLowerCase()} ${[...attributes.matchAll(/(\w+)="([^"]*)"/g)]
            .map(([, name, value]) => `${name}=${value}`)
            .sort()
            .join(' ')}`,
      );
      return [entry[1] as string, elements];
    }),
  );
}
const web = shapes(WEB);
const app = shapes(APP);

/** The app's name of an icon and the web's name of the icon that means the same. */
const SAME: Record<string, string> = {
  overview: 'dashboard',
  leads: 'users',
  userplus: 'userplus',
  inbox: 'chat',
  tasks: 'tasks',
  user: 'user',
  search: 'search',
  filter: 'filter',
  back: 'left',
  forward: 'right',
  close: 'x',
  edit: 'edit',
  check: 'check',
  alert: 'alert',
  refresh: 'refresh',
  lock: 'lock',
  phone: 'phone',
  mail: 'mail',
  down: 'down',
  up: 'up',
  plus: 'plus',
  dots: 'more',
  trash: 'trash',
  globe: 'globe',
  upload: 'upload',
  clock: 'clock',
  out: 'ext',
  star: 'star',
  info: 'info',
  contact: 'contacts',
  board: 'board',
  chart: 'chart',
  plug: 'plug',
  zap: 'zap',
  shield: 'shieldcheck',
  gear: 'cog',
  briefcase: 'briefcase',
  link: 'link',
  help: 'support',
  list: 'list',
  bell: 'bell',
  menu: 'menu',
};
/** Icons only the app has. `share` opens the phone's share sheet, which the web does not have. */
const APP_ONLY = ['offline', 'attach', 'share', 'image', 'file', 'move', 'building', 'pulse'];

describe('icons as on the web (M24 S4)', () => {
  it('reads both files', () => {
    expect(web.size).toBeGreaterThan(50);
    expect(app.size).toBeGreaterThan(40);
    for (const [name, elements] of [...web, ...app])
      expect(elements.length, name).toBeGreaterThan(0);
  });

  it('every app icon is either the web one or one only the app has', () => {
    expect([...Object.keys(SAME), ...APP_ONLY].sort()).toEqual([...app.keys()].sort());
  });

  it.each(Object.entries(SAME))('%s has the shape of the web %s', (mine, theirs) => {
    expect(web.has(theirs), theirs).toBe(true);
    expect(app.get(mine)).toEqual(web.get(theirs));
  });

  // Which icon stands where, as the web's rail (lib/nav/config.ts) and settings tabs (lib/settings/tabs.ts) draw it.
  it('the Menu, the tabs and Settings use the icon of the same place on the web', () => {
    expect(Object.fromEntries(MENU.map((row) => [row.key, SAME[row.icon]]))).toEqual({
      contacts: 'contacts',
      pipeline: 'board',
      reports: 'chart',
      integrations: 'plug',
      // The web's gear, as M24 asks. (The web's rail draws `sliders` for this place.)
      settings: 'cog',
      support: 'support',
      clients: 'briefcase',
      connections: 'link',
      tickets: 'support',
      team: 'users',
      audit: 'shieldcheck',
    });
    expect(Object.fromEntries(SETTINGS.map((row) => [row.key, SAME[row.icon]]))).toEqual({
      clientUsers: 'users',
      qualification: 'shieldcheck',
      conversion: 'zap',
      clientType: 'briefcase',
      hours: 'clock',
      stages: 'board',
    });
    const tabs = readFileSync('src/app/(tabs)/_layout.tsx', 'utf8');
    expect(tabs).toMatch(/overview: 'overview',\s+leads: 'userplus',\s+inbox: 'inbox',\s+tasks: 'tasks'/);
  });
});
