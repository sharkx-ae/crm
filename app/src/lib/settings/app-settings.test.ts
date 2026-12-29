import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../i18n/index.ts';
import { fakePhone, PROJECT, person, settle } from '../testing/phone.ts';

// Settings for everyone (M24 S4): the App group, and for staff the five screens of the chosen client project.
const phone = fakePhone();
const { default: Settings } = await import('../../app/settings/index.tsx');
const { ThemeProvider } = await import('../../theme/theme-context.tsx');
const { updatedStore } = await import('../data/updated-store.ts');
const { clearForSignOut } = await import('../data/store-registry.ts');
const { default: Overview } = await import('../../app/(tabs)/overview.tsx');
const { default: Leads } = await import('../../app/(tabs)/leads.tsx');
const { default: Inbox } = await import('../../app/(tabs)/inbox.tsx');
const { default: Tasks } = await import('../../app/(tabs)/tasks.tsx');
const { TabHeader } = await import('../../components/layout/tab-header.tsx');
const { LeadsQueryProvider } = await import('../data/leads-query.tsx');
const { zoneWords, updatedWords } = await import('../format/zone.ts');

const ROWS = ['qualification', 'conversion', 'clientType', 'hours', 'stages'] as const;
const ready = phone.project;
const none = { ...ready, options: [], project: null, canChoose: false };

beforeEach(() => {
  phone.me = person('manager');
  phone.project = ready;
  phone.api = {};
  updatedStore.clear();
});

const saved = vi.fn();
const settings = () =>
  phone.show(ThemeProvider, {
    initial: 'light',
    save: saved,
    children: { type: Settings, props: {} },
  });

describe('Settings for everyone (M24 S4)', () => {
  it('a client user changes the theme with one tap and sees none of the five project rows', () => {
    phone.me = person('client');
    const s = settings();
    for (const row of ROWS) expect(s.text()).not.toContain(t(`projectSettings.row.${row}`));
    const chosen = () =>
      s
        .all()
        .filter((e) => e.props.accessibilityRole === 'radio')
        .map((e) => [e.props.accessibilityLabel, e.props.accessibilityState]);
    expect(chosen()).toEqual([
      ['Light', { selected: true, checked: true }],
      ['Dark', { selected: false, checked: false }],
    ]);
    expect(s.find('Svg')).toHaveLength(1); // the check of the chosen one, not only its colour
    s.press('Dark');
    expect(saved).toHaveBeenCalledWith('dark');
    expect(chosen()[1]).toEqual(['Dark', { selected: true, checked: true }]);
  });

  it('a client user reads the time zone and cannot open it; staff open Business hours from it', () => {
    phone.me = person('client');
    const client = settings();
    expect(client.text()).toContain('Dubai (GMT+4)');
    expect(() => client.press(/^Time zone/)).toThrow('nothing to press');

    phone.me = person('manager');
    const staff = settings();
    staff.press('Time zone. Dubai (GMT+4)');
    expect(phone.router.push).toHaveBeenCalledWith('/settings/hours');
  });

  it('staff see the five rows under the name of the client project, and no Client users', () => {
    const words = settings().words();
    expect(words).not.toContain(t('shell.nav.clientUsers')); // a Menu row, not a Settings one
    expect(words.indexOf('App')).toBeLessThan(words.indexOf('Palm Fitness'));
    for (const row of ROWS) expect(words).toContain(t(`projectSettings.row.${row}`));
  });

  it.each(['client', 'manager', 'super_admin'] as const)(
    'without a client project a %s has the App group only, without a time zone',
    (role) => {
      phone.me = person(role);
      phone.project = none;
      const s = settings();
      expect(s.text()).toContain('Theme');
      expect(s.text()).toContain('Last updated');
      expect(s.text()).toContain('Not yet');
      expect(s.text()).not.toContain('Time zone');
      for (const row of ROWS) expect(s.text()).not.toContain(t(`projectSettings.row.${row}`));
      expect(s.text()).not.toContain(t('shell.notFound.title'));
    },
  );

  it('Last updated is when Overview last got its numbers, and is gone after sign-out', async () => {
    expect(settings().text()).toContain('Not yet');
    phone.api = { overview: vi.fn(() => new Promise(() => undefined)) };
    phone.show(LeadsQueryProvider, { children: { type: Overview, props: {} } });
    await settle();
    expect(updatedStore.get(PROJECT)).toBeNull(); // nothing has arrived yet
    updatedStore.learn(PROJECT, updatedStore.generation(), '2026-06-15T10:05:00.000Z');
    expect(settings().text()).toContain('15 Jun, 14:05'); // Dubai
    clearForSignOut();
    expect(updatedStore.get(PROJECT)).toBeNull();
  });

  it('numbers asked for before a sign-out are not written down after it', () => {
    const asked = updatedStore.generation();
    clearForSignOut();
    updatedStore.learn(PROJECT, asked);
    expect(updatedStore.get(PROJECT)).toBeNull();
  });
});

describe('the time zone and the time, in words', () => {
  const winter = new Date('2026-01-15T12:00:00Z');
  const summer = new Date('2026-07-15T12:00:00Z');
  it.each([
    ['Asia/Dubai', winter, 'Dubai (GMT+4)'],
    ['Asia/Calcutta', winter, 'Kolkata (GMT+5:30)'],
    ['America/New_York', winter, 'New York (GMT-5)'],
    ['America/New_York', summer, 'New York (GMT-4)'],
    ['America/Argentina/Buenos_Aires', winter, 'Buenos Aires (GMT-3)'],
    ['Europe/London', winter, 'London (GMT)'],
    ['Nowhere/At_All', winter, 'Nowhere/At_All'],
  ])('%s is %s', (zone, at, words) => {
    expect(zoneWords(zone, at)).toBe(words);
  });

  it('says the day in that zone', () => {
    const now = new Date('2026-06-15T21:00:00Z'); // already the 16th in Dubai
    expect(updatedWords('2026-06-15T20:30:00Z', 'Asia/Dubai', now)).toBe('Today, 00:30');
    expect(updatedWords('2026-06-15T09:00:00Z', 'Asia/Dubai', now)).toBe('Yesterday, 13:00');
  });
});

describe('top right on every tab: the menu (M24 S4)', () => {
  it('three lines, named Open menu, 48 to touch, opens the Menu', () => {
    const s = phone.show(TabHeader, { title: 'Leads' });
    s.press(t('shell.header.account'));
    expect(phone.router.push).toHaveBeenCalledWith('/more');
    const lines = s.all().filter((e) => e.type === 'Path');
    expect(lines.map((e) => e.props.d)).toContain('M4 6h16M4 12h16M4 18h16');
    const button = s.all().find((e) => e.props.accessibilityLabel === 'Open menu');
    const styleOf = button?.props.style as (o: { pressed: boolean }) => object[];
    const style = styleOf({ pressed: false });
    expect(Object.assign({}, ...style.filter(Boolean))).toMatchObject({ width: 48, height: 48 });
  });

  it.each([Overview, Leads, Inbox, Tasks])('every tab has that header (%o)', async (Tab) => {
    phone.api = new Proxy({}, { get: () => () => new Promise(() => undefined) });
    const s = phone.show(LeadsQueryProvider, { children: { type: Tab, props: {} } });
    await settle();
    expect(s.all().some((e) => e.props.accessibilityLabel === 'Open menu')).toBe(true);
  });
});

describe('Overview and Reports show no time zone line (M24 S4)', () => {
  const numbers = {
    view: 'staff',
    kpis: { leads30: 1, newToday: 1, medianFirstReplyMin: 2, mqlRate: 0.5, sqlRate: 0.5 },
    perDay: [{ date: '2026-12-29', count: 1 }],
    bySource: [],
    byStatus: { new: 1, mql: 0, sql: 0, notQualified: 0 },
    sourceQuality: [],
    recent: [],
    attention: { slowReplies: 0, overdueTasks: 0 },
  };

  it('Overview: no zone and no "Updated"; a failed pull keeps the numbers and says they are old', async () => {
    const overview = vi.fn(async () => numbers);
    phone.api = { overview };
    const s = phone.show(LeadsQueryProvider, { children: { type: Overview, props: {} } });
    await settle();
    expect(s.text()).not.toMatch(/Time zone|Updated|Asia\/Dubai/);
    expect(updatedStore.get(PROJECT)).not.toBeNull();
    overview.mockRejectedValueOnce(new Error('offline'));
    type Pull = { refreshControl: { props: { onRefresh: () => void } } };
    (s.find('ScrollView')[0]?.props as Pull | undefined)?.refreshControl.props.onRefresh();
    await settle();
    expect(phone.toast).toHaveBeenCalledWith(t('states.error.refreshFailed'), 'error');
    expect(s.text()).toContain('Leads, 30 days');
  });

  it('Reports has no such line either', async () => {
    const { readFileSync } = await import('node:fs');
    for (const file of ['src/app/(tabs)/overview.tsx', 'src/app/reports.tsx']) {
      const source = readFileSync(file, 'utf8');
      expect(source, file).not.toMatch(/\.zone'|\.updated'/);
      expect(source, file).toContain('updatedStore.learn(');
    }
  });
});
