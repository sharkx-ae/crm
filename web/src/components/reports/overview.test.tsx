// @vitest-environment jsdom
import type { AnchorHTMLAttributes } from 'react';
import { describe, expect, it, vi } from 'vitest';
import reports from '../../../messages/en/reports.json';
import type { OverviewResponse } from '../../contracts/reports.ts';
import { createFormat } from '../../lib/i18n/format.ts';
import { renderIntl } from '../../test/render.tsx';
import { ProjectProvider } from '../shell/project-context.tsx';
import {
  NeedsAttention,
  RecentLeads,
} from './overview-panels.tsx';

vi.mock('../../lib/i18n/navigation.ts', () => ({
  Link: ({
    href,
    children,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const NOW = new Date('2026-12-21T10:00:00Z');
const format = createFormat({ locale: 'en', timeZone: 'Asia/Dubai' }, () => NOW);
const project = {
  id: 'p1',
  name: 'Falcon',
  city: null,
  industry: null,
  color: '#000000',
  timezone: 'Asia/Dubai',
};
const show = (node: React.ReactElement) =>
  renderIntl(<ProjectProvider value={project}>{node}</ProjectProvider>, { extra: { reports } })
    .container;

const recent: OverviewResponse['recent'] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Layla Hassan',
    source: 'meta',
    campaign: 'Spring offer',
    status: 'new',
    createdAt: '2026-12-21T09:50:00.000Z',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    name: null,
    source: 'website',
    campaign: null,
    status: 'mql',
    createdAt: '2026-12-20T08:00:00.000Z',
  },
];

describe('Recent leads', () => {
  it('is a table with scoped headers and a row link, plus the same rows as stacked cards', () => {
    const c = show(<RecentLeads rows={recent} projectId="p1" format={format} />);
    const heads = [...c.querySelectorAll('table thead th')];
    expect(heads.map((h) => h.getAttribute('scope'))).toEqual(Array(5).fill('col'));
    expect(heads.map((h) => h.textContent)).toEqual([
      'Name',
      'Source',
      'Campaign',
      'Status',
      'Received',
    ]);
    expect(c.querySelector('tbody a')?.getAttribute('href')).toBe(
      '/p/p1/leads?lead=11111111-1111-4111-8111-111111111111',
    );
    const cards = c.querySelectorAll('ul > li');
    expect(cards).toHaveLength(2);
    expect(cards[1]?.textContent).toContain('Unnamed lead');
    expect(c.textContent).toContain('10 min ago');
    expect(c.querySelector('table')?.className).toContain('max-sm:hidden');
    expect(c.querySelector('ul')?.className).toContain('sm:hidden');
  });

  it('View all leads is a plain link, not a primary button', () => {
    const c = show(<RecentLeads rows={recent} projectId="p1" format={format} />);
    const link = [...c.querySelectorAll('a')].find((a) => a.textContent === 'View all leads');
    expect(link?.getAttribute('href')).toBe('/p/p1/leads');
    expect(link?.className).not.toContain('bg-spectrum');
  });

  it('shows an empty line, never a blank card', () => {
    const c = show(<RecentLeads rows={[]} projectId="p1" format={format} />);
    expect(c.textContent).toContain('No leads yet.');
    expect(c.querySelector('table')).toBeNull();
  });
});

describe('Needs attention', () => {
  it('reads correctly for 0, 1 and many', () => {
    const one = show(
      <NeedsAttention attention={{ slowReplies: 1, overdueTasks: 0 }} projectId="p1" />,
    );
    expect(one.textContent).toContain('1 new lead is waiting for a first reply');
    expect(one.textContent).toContain('0 tasks are overdue');
    const many = show(
      <NeedsAttention attention={{ slowReplies: 4, overdueTasks: 2 }} projectId="p1" />,
    );
    expect(many.textContent).toContain('4 new leads are waiting for a first reply');
    expect(many.textContent).toContain('2 tasks are overdue');
    expect([...many.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '/p/p1/leads?tab=unreviewed',
      '/p/p1/tasks',
    ]);
  });
});
