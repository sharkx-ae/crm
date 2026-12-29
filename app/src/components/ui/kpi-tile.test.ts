import { describe, expect, it } from 'vitest';
import type { CsvImportResponse } from '../../contracts/csv.ts';
import type { OverviewResponse } from '../../contracts/reports.ts';
import { overviewTiles } from '../../lib/format/overview-tiles.ts';
import { t } from '../../lib/i18n/index.ts';
import { resultTiles } from '../../lib/import/result.ts';
import { breakdown } from '../../lib/reports/fixture.ts';
import { reportTiles } from '../../lib/reports/tiles.ts';
import { fontWidth } from '../../lib/testing/font-width.ts';
import { fakePhone } from '../../lib/testing/phone.ts';
import { layout, typography } from '../../theme/theme.ts';

const phone = fakePhone();
const { KpiGrid } = await import('./kpi-tile.tsx');

const overview: OverviewResponse = {
  view: 'client',
  kpis: {
    leads30: 11,
    newToday: 2,
    medianFirstReplyMin: 22,
    mqlRate: 0.73,
    sqlRate: 0.36,
    waiting: 3,
  },
  perDay: [],
  bySource: [],
  byStatus: { new: 0, mql: 0, sql: 0, notQualified: 0 },
  sourceQuality: [],
  recent: [],
  waiting: [],
};
const imported = {
  summary: { created: 40, merged: 6, skipped: 12, already: 2 },
} as unknown as CsvImportResponse;

describe('stat card titles stay on one line on a 360 wide phone (M24 S3)', () => {
  const width = fontWidth(
    'node_modules/@expo-google-fonts/manrope/500Medium/Manrope_500Medium.ttf',
  );
  // Two cards in a row: the screen edges, the gap between them, then each card's own padding and hairline edge.
  const room = (360 - 2 * layout.screen - layout.list) / 2 - 2 * layout.tile - 2;
  const titles = [
    ...overviewTiles(overview).map((x) => x.label),
    t('overview.attention.slowReplies'),
    t('overview.attention.overdueTasks'),
    ...reportTiles(breakdown()).map((x) => x.label),
    ...resultTiles(imported).map((x) => x.label),
  ];

  it('the measure itself sees a long title', () => {
    expect(width('Median first reply', 13)).toBeGreaterThan(90);
    expect(width('New leads waiting for a first reply', 13)).toBeGreaterThan(room);
  });

  it.each(titles)('%s', (title) => {
    expect(width(title, typography.label.fontSize)).toBeLessThanOrEqual(room);
  });
});

describe('the stat cards', () => {
  const tiles = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ key: `k${i}`, label: `T${i}`, value: String(i) }));
  const cards = (n: number, columns: 2 | 3 = 2) =>
    phone
      .show(KpiGrid, { tiles: tiles(n), columns })
      .all()
      .filter((e) => e.type === 'View' && e.props.accessible)
      .map((e) => Object.assign({}, ...[e.props.style].flat()).flexBasis);

  it('two per row, and an odd last card takes the whole row', () => {
    expect(cards(5)).toEqual(['48%', '48%', '48%', '48%', '100%']);
    expect(cards(6)).toEqual(['48%', '48%', '48%', '48%', '48%', '48%']);
  });

  it('three from 600 wide; only a card left alone takes the whole row', () => {
    expect(cards(4, 3)).toEqual(['31%', '31%', '31%', '100%']);
    expect(cards(5, 3)).toEqual(['31%', '31%', '31%', '31%', '31%']);
  });

  it('one per row with large text', () => {
    phone.fontScale = 2;
    expect(cards(3)).toEqual(['100%', '100%', '100%']);
    phone.fontScale = 1;
  });

  it('a screen reader hears the full name and the change; no icon', () => {
    const s = phone.show(KpiGrid, {
      tiles: [
        {
          key: 'a',
          label: 'First reply',
          value: '22 min',
          spoken: 'Median first reply: 22 minutes',
        },
        {
          key: 'b',
          label: 'Leads',
          value: '10',
          caption: '+25.0% vs previous 3 days',
          captionSpoken: 'Up 25.0% vs previous 3 days',
        },
      ],
    });
    const spoken = s
      .all()
      .map((e) => e.props.accessibilityLabel)
      .filter(Boolean);
    expect(spoken).toEqual([
      'Median first reply: 22 minutes',
      'Leads: 10. Up 25.0% vs previous 3 days',
    ]);
    expect(s.text()).toContain('+25.0% vs previous 3 days');
    expect(s.find('Svg')).toEqual([]);
  });

  it('a card that opens something is a button with an arrow', () => {
    let opened = 0;
    const s = phone.show(KpiGrid, {
      tiles: [
        { key: 'a', label: 'Overdue tasks', value: '2', onPress: () => (opened += 1) },
        { key: 'b', label: 'Waiting for reply', value: '1', onPress: () => undefined },
      ],
    });
    s.press('Overdue tasks: 2');
    expect(opened).toBe(1);
    expect(s.find('Svg')).toHaveLength(2);
  });
});
