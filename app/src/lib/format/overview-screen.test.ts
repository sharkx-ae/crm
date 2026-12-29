import { describe, expect, it, vi } from 'vitest';
import type { El } from '../testing/hooks.ts';
import { fakePhone, person, settle } from '../testing/phone.ts';

const phone = fakePhone();
const { default: Overview } = await import('../../app/(tabs)/overview.tsx');
const { LeadsQueryProvider } = await import('../data/leads-query.tsx');
const { Section } = await import('../../components/ui/section.tsx');
const { t } = await import('../i18n/index.ts');

const waiting = {
  id: '00000000-0000-4000-8000-0000000000c1',
  name: 'Lead',
  source: 'meta',
  campaign: null,
  status: 'new',
  createdAt: '2026-12-01T00:00:00.000Z',
  answers: {},
};
const data = {
  view: 'client',
  kpis: { leads30: 1, newToday: 1, medianFirstReplyMin: null, mqlRate: 0, sqlRate: 0, waiting: 1 },
  perDay: [{ date: '2026-12-01', count: 1 }],
  bySource: [],
  byStatus: { new: 1, mql: 0, sql: 0, notQualified: 0 },
  sourceQuality: [],
  recent: [],
  waiting: [waiting],
};

// M24 S2: "Waiting for review" is a section like the others: 24 above it, 12 from its title to its cards.
describe('the Overview of a client user', () => {
  it('puts the leads that wait for review in a section', async () => {
    phone.me = person('client');
    phone.api = { overview: vi.fn(async () => data) };
    const s = phone.show(LeadsQueryProvider, { children: { type: Overview, props: {} } });
    await settle();
    const section = s
      .find(Section)
      .find((e: El) => e.props.title === t('overview.waitingTitle')) as El | undefined;
    expect(section?.props.variant).toBe('section');
  });
});
