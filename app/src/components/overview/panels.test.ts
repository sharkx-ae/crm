import { describe, expect, it } from 'vitest';
import { t } from '../../lib/i18n/index.ts';
import { fakePhone } from '../../lib/testing/phone.ts';

const phone = fakePhone();
const { SourcesPanel } = await import('./panels.tsx');

const quality = [
  { source: 'google', leads: 3, mql: 0, sql: 1, sqlRate: 33 },
  { source: 'linkedin', leads: 3, mql: 1, sql: 2, sqlRate: 67 },
];

describe('Leads by source (M24 S3)', () => {
  it('a logo, the name and count, the bar, MQL and SQL, then the rate; the block is one button', () => {
    const opened: string[] = [];
    const s = phone.show(SourcesPanel, {
      quality,
      onOpen: (source: string) => opened.push(source),
    });
    expect(s.words()).toEqual([
      t('overview.sources.title'),
      'Google Ads',
      '3',
      '0 MQL',
      '1 SQL',
      '33% SQL rate',
      'LinkedIn',
      '3',
      '1 MQL',
      '2 SQL',
      '67% SQL rate',
    ]);
    expect(s.find('Pressable')).toHaveLength(2);
    s.press(/^LinkedIn\./);
    expect(opened).toEqual(['linkedin']);
  });

  it('with large text the rate goes to its own line', () => {
    const rows = () =>
      phone
        .show(SourcesPanel, { quality: quality.slice(0, 1), onOpen: () => undefined })
        .all()
        .filter((e) => e.type === 'View')
        .map((e) => Object.assign({}, ...[e.props.style].flat()))
        .filter((style) => style.justifyContent === 'space-between').length;
    expect(rows()).toBe(2); // name with count, and the numbers with the rate
    phone.fontScale = 2;
    expect(rows()).toBe(1);
    phone.fontScale = 1;
  });
});
