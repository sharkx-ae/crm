import { describe, expect, it } from 'vitest';
import { type TimelineEvent, timelineLine } from './timeline.ts';

const ev = (
  kind: string,
  data: Record<string, unknown> = {},
  actorName: string | null = 'Omar',
  actorKind: 'staff' | 'client' | 'system' = 'staff',
) =>
  ({ id: 'x', kind, data, actorKind, actorName, at: '2026-12-26T10:00:00.000Z' }) as TimelineEvent;

describe('timelineLine (the sentences of the web)', () => {
  it('says where a lead came from, by the source name, not the code', () => {
    expect(timelineLine(ev('created', { source: 'website' }))).toBe('Lead received from Organic');
    expect(timelineLine(ev('created', { source: 'google' }))).toBe('Lead received from Google Ads');
    expect(timelineLine(ev('merged', { source: 'meta' }))).toBe(
      'New submission joined this lead (Meta)',
    );
  });

  it('tells the new story: marked as a lead from a WhatsApp chat', () => {
    expect(timelineLine(ev('marked_from_chat'))).toBe('Marked as a lead from a WhatsApp chat');
  });

  it('names who assigned and who marked, and a client as "(client)", with the reason when there is one', () => {
    expect(timelineLine(ev('assigned', { ownerName: 'Layla' }))).toBe('Assigned to Layla');
    expect(timelineLine(ev('assigned', {}))).toBe('Unassigned');
    expect(timelineLine(ev('status_changed', { to: 'mql' }))).toBe('Marked MQL by Omar');
    expect(
      timelineLine(
        ev('status_changed', { to: 'not_qualified', reason: 'Too far' }, 'Dana', 'client'),
      ),
    ).toBe('Marked Not qualified (Too far) by Dana (client)');
    expect(timelineLine(ev('status_changed', { to: 'mql' }, null, 'system'))).toBe(
      'Marked MQL by the system',
    );
  });

  it('lists what was edited, and the stage moves', () => {
    expect(timelineLine(ev('edited', { fields: ['name', 'phone', 'bogus'] }))).toBe(
      'Details edited (name, phone) by Omar',
    );
    expect(timelineLine(ev('stage_changed', { fromName: 'Won', toName: 'Lost' }))).toBe(
      'Stage changed from Won to Lost by Omar. Qualification unchanged.',
    );
    expect(timelineLine(ev('stage_changed', { toName: 'Won' }))).toBe(
      'Stage set to Won by Omar. Qualification unchanged.',
    );
  });

  it('reads "Updated" for a kind it does not know, or a known kind with no usable data', () => {
    expect(timelineLine(ev('something_new'))).toBe('Updated');
    expect(timelineLine(ev('created', { source: 'bing' }))).toBe('Updated');
    expect(timelineLine(ev('status_changed', { to: 'weird' }))).toBe('Updated');
    expect(timelineLine(ev('edited', { fields: [] }))).toBe('Updated');
  });
});
