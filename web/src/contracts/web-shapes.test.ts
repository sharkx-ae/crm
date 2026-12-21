// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
// GENERATED from api/src/contracts by scripts/sync-contracts.mjs. Do not edit; change the source and re-run the script.
import { describe, expect, it } from 'vitest';
import {
  automationRule,
  automationSettings,
  businessHours,
  type ChangeKind,
  clientChangeKinds,
  clientLeadKeys,
  clientLeadRow,
  contactsQuery,
  createAutomationRuleRequest,
  emailTemplate,
  jobs,
  knownAuditActions,
  leadsPage,
  leadsQuery,
  notificationKind,
  overviewResponse,
  patchAutomationRuleRequest,
  projectScope,
  reportsBreakdown,
  reportsQuery,
  saveAutomationSettingsRequest,
  staffLeadRow,
  updateProjectSettingsRequest,
} from './index.ts';

const ID = '11111111-1111-4111-8111-111111111111';
const week = (over: Partial<{ open: boolean; from: string; to: string }> = {}) =>
  [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, open: day < 6, from: '09:00', to: '18:00', ...over }));

const clientRow = {
  id: ID,
  name: 'Sara',
  phone: '+971504127781',
  phoneDisplay: '+971 50 412 7781',
  email: null,
  source: 'meta',
  campaign: null,
  status: 'new',
  reason: null,
  createdAt: '2026-11-22T10:00:00.000Z',
  answers: {},
} as const;
const counts = { all: 1, unreviewed: 1, mql: 0, sql: 0, not_qualified: 0 };

describe('client lead allowlist', () => {
  it('clientLeadKeys is exactly the strict client row', () => {
    expect(Object.keys(clientLeadRow.shape)).toEqual(clientLeadKeys);
    expect(clientLeadKeys).not.toEqual(expect.arrayContaining(['ownerId', 'ownerName', 'isTest']));
  });

  it.each(['ownerId', 'ownerName', 'stageId', 'stage', 'notes', 'events', 'tasks', 'isTest'])(
    'a client row carrying %s is rejected',
    (key) => {
      expect(clientLeadRow.safeParse({ ...clientRow, [key]: null }).success).toBe(false);
    },
  );

  it('the client page shape refuses a staff row and the staff shape needs the owner', () => {
    const staffRow = { ...clientRow, ownerId: null, ownerName: null };
    expect(staffLeadRow.safeParse(staffRow).success).toBe(true);
    expect(staffLeadRow.safeParse(clientRow).success).toBe(false);
    expect(
      leadsPage.safeParse({ view: 'client', counts, total: 1, sources: [], rows: [staffRow] })
        .success,
    ).toBe(false);
    expect(
      leadsPage.safeParse({ view: 'client', counts, total: 1, sources: [], rows: [clientRow] })
        .success,
    ).toBe(true);
  });
});

describe('leadsQuery', () => {
  it('defaults the tab, the page and the page size; the size is 10, 20, 50 or 100', () => {
    expect(leadsQuery.parse({ projectId: ID })).toMatchObject({ tab: 'all', page: 1, limit: 20 });
    for (const limit of ['10', '20', '50', '100']) {
      expect(leadsQuery.parse({ projectId: ID, limit }).limit).toBe(Number(limit));
    }
    for (const limit of ['0', '5', '40', '101', '200', 'x']) {
      expect(leadsQuery.safeParse({ projectId: ID, limit }).success, limit).toBe(false);
    }
    expect(leadsQuery.parse({ projectId: ID, page: '3', owner: 'unassigned' }).page).toBe(3);
    for (const page of ['0', '-1', '1.5', 'x', '1000001', '99999999999999999999']) {
      expect(leadsQuery.safeParse({ projectId: ID, page }).success, page).toBe(false);
    }
  });
});

describe('F4b additions', () => {
  it('the staff page carries the owner choices; a client page drops them', () => {
    const staffRow = { ...clientRow, ownerId: null, ownerName: null };
    const staff = { view: 'staff', counts, total: 1, sources: [], rows: [staffRow] };
    expect(leadsPage.safeParse(staff).success).toBe(false);
    const owners = [{ id: ID, name: 'Aisha Rahman', active: true }];
    expect(leadsPage.safeParse({ ...staff, owners }).success).toBe(true);
    const client = leadsPage.parse({
      view: 'client',
      counts,
      total: 1,
      sources: [],
      rows: [clientRow],
      owners,
    });
    expect(client).not.toHaveProperty('owners');
  });

  it('projectScope needs a client id; contactsQuery pages like the leads list', () => {
    expect(projectScope.safeParse({}).success).toBe(false);
    expect(projectScope.parse({ projectId: ID })).toEqual({ projectId: ID });
    expect(contactsQuery.parse({ projectId: ID })).toEqual({ projectId: ID, page: 1, limit: 20 });
    expect(contactsQuery.parse({ projectId: ID, q: '  sara ', page: '2', limit: '50' })).toEqual({
      projectId: ID,
      q: 'sara',
      page: 2,
      limit: 50,
    });
    expect(contactsQuery.safeParse({ projectId: ID, limit: '40' }).success).toBe(false);
    expect(contactsQuery.safeParse({ projectId: ID, page: '0' }).success).toBe(false);
  });
});

describe('business hours', () => {
  it('needs seven distinct weekdays and to after from on open days', () => {
    expect(businessHours.safeParse(week()).success).toBe(true);
    expect(businessHours.safeParse(week().slice(0, 6)).success).toBe(false);
    expect(businessHours.safeParse(week().map((d) => ({ ...d, day: 1 }))).success).toBe(false);
    expect(businessHours.safeParse(week({ from: '18:00', to: '09:00' })).success).toBe(false);
    // closed days keep whatever window they had
    expect(businessHours.safeParse(week({ open: false, from: '18:00', to: '09:00' })).success).toBe(
      true,
    );
  });

  it('settings need a canonical IANA zone, not an offset or a differently cased name', () => {
    const ok = { projectId: ID, timezone: 'Africa/Casablanca', businessHours: week() };
    const accepts = (timezone: string) =>
      updateProjectSettingsRequest.safeParse({ ...ok, timezone }).success;
    expect(accepts('Africa/Casablanca')).toBe(true);
    expect(accepts('Asia/Dubai')).toBe(true);
    // Intl takes these, and Postgres reads "+04:00" as UTC-4: 8 hours off for a Dubai project.
    for (const bad of [
      '+04:00',
      '-0300',
      'asia/dubai',
      'ASIA/DUBAI',
      'Mars/Base',
      '',
      ' Asia/Dubai',
    ]) {
      expect(accepts(bad), bad).toBe(false);
    }
  });
});

describe('overviewResponse', () => {
  const base = {
    kpis: { leads30: 0, newToday: 0, medianFirstReplyMin: null, mqlRate: null, sqlRate: null },
    perDay: Array.from({ length: 30 }, (_, i) => ({
      date: `2026-11-${String(i + 1).padStart(2, '0')}`,
      count: 0,
    })),
    bySource: [],
  };

  it('parses a breakdown and rejects a bad range or rate', () => {
    const row = {
      leads: 4,
      new: 1,
      mql: 2,
      sql: 1,
      notQualified: 0,
      mqlRate: 0.5,
      sqlRate: 0.25,
      medianReplyMin: null,
      previousLeads: 3,
    };
    const body = {
      range: 30,
      custom: false,
      totals: { leads: 4, new: 1, mql: 2, sql: 1, notQualified: 0, mqlRate: 0.5, sqlRate: 0.25 },
      previous: { leads: 3, mql: 1, sql: 1, notQualified: 0 },
      previousPerDay: [3],
      perDay: [{ date: '2026-11-25', count: 4 }],
      byWeekday: [0, 0, 0, 4, 0, 0, 0],
      response: {
        medianMin: null,
        p90Min: null,
        replied: 0,
        buckets: { fast: 0, quick: 0, slow: 0, late: 0 },
      },
      byHour: Array.from({ length: 24 }, () => 0),
      campaigns: ['Foo'],
      from: '2026-10-27',
      to: '2026-11-25',
      bySource: [{ source: 'meta' as const, ...row }],
      byCampaign: [
        { campaign: 'Foo', campaignName: 'Foo', campaignId: null, ...row },
        { campaign: null, campaignName: null, campaignId: null, ...row },
      ],
      byStatus: [{ status: 'new' as const, ...row }],
    };
    expect(reportsBreakdown.safeParse(body).success).toBe(true);
    expect(reportsQuery.parse({ projectId: ID })).toMatchObject({ range: 30 });
    expect(reportsQuery.parse({ projectId: ID, range: '7' }).range).toBe(7);
    expect(reportsQuery.parse({ projectId: ID, range: '90' }).range).toBe(90);
    expect(reportsQuery.safeParse({ projectId: ID, range: 14 }).success).toBe(false);
    expect(reportsQuery.safeParse({ projectId: ID, range: '14' }).success).toBe(false);
    expect(
      reportsBreakdown.safeParse({
        ...body,
        bySource: [{ source: 'meta', ...row, sqlRate: 1.1 }],
      }).success,
    ).toBe(false);
    expect(
      reportsBreakdown.safeParse({
        ...body,
        byCampaign: [{ campaign: 'Foo', ...row, sqlRate: -0.01 }],
      }).success,
    ).toBe(false);
  });

  it('staff carries no waiting list; client must', () => {
    expect(overviewResponse.safeParse({ view: 'staff', ...base }).success).toBe(true);
    expect(overviewResponse.safeParse({ view: 'client', ...base }).success).toBe(false);
    expect(
      overviewResponse.safeParse({
        view: 'client',
        ...base,
        kpis: { ...base.kpis, waiting: 0 },
        waiting: [],
      }).success,
    ).toBe(true);
  });
});

describe('additive lists', () => {
  it('clientChangeKinds are all change kinds and omit task', () => {
    const all: ChangeKind[] = ['lead', 'message', 'task', 'health', 'notification'];
    for (const k of clientChangeKinds) expect(all).toContain(k);
    expect(clientChangeKinds).not.toContain('task');
  });

  it('audit actions stay unique and noun.verb', () => {
    expect(new Set(knownAuditActions).size).toBe(knownAuditActions.length);
    for (const a of knownAuditActions) expect(a).toMatch(/^[a-z_]+\.[a-z_]+$/);
    expect(knownAuditActions).toEqual(
      expect.arrayContaining([
        'project.created',
        'project.updated',
        'lead.created',
        'lead.merged',
        'lead.status_changed',
        'lead.assigned',
        'lead.exported',
        'form.mapping_saved',
        'automation.settings_saved',
        'automation.rule_saved',
      ]),
    );
  });
});

describe('F12 automation settings', () => {
  const settings = { roundRobin: true, firstReplyMinutes: 15 };

  it('accepts the switch and a reply window of 1 to 240 minutes', () => {
    expect(automationSettings.parse(settings)).toEqual(settings);
    expect(
      saveAutomationSettingsRequest.parse({ roundRobin: false, firstReplyMinutes: 1 }),
    ).toEqual({
      roundRobin: false,
      firstReplyMinutes: 1,
    });
    expect(automationSettings.safeParse({ roundRobin: true, firstReplyMinutes: 240 }).success).toBe(
      true,
    );
    for (const firstReplyMinutes of [0, -1, 241, 15.5, 15.2]) {
      expect(
        automationSettings.safeParse({ roundRobin: true, firstReplyMinutes }).success,
        String(firstReplyMinutes),
      ).toBe(false);
    }
    expect(automationSettings.safeParse({ roundRobin: true }).success).toBe(false);
    expect(automationSettings.safeParse({ firstReplyMinutes: 15 }).success).toBe(false);
    expect(automationSettings.safeParse({ ...settings, roundRobin: 'true' }).success).toBe(false);
  });

  it('the timer needs a project and the inbound instant; ruleId is optional', () => {
    const since = '2026-12-03T10:00:00.000Z';
    const base = { projectId: ID, leadId: ID, since, kind: 'no_reply' as const };
    expect(jobs['automation.timer'].parse(base)).toEqual(base);
    expect(jobs['automation.timer'].parse({ ...base, ruleId: ID, kind: 'unreviewed' })).toEqual({
      ...base,
      ruleId: ID,
      kind: 'unreviewed',
    });
    expect(
      jobs['automation.timer'].safeParse({ ruleId: ID, leadId: ID, kind: 'no_reply' }).success,
    ).toBe(false);
    expect(jobs['automation.timer'].safeParse({ ...base, since: 'Friday' }).success).toBe(false);
    expect(jobs['automation.timer'].safeParse({ ...base, ruleId: null }).success).toBe(false);
    expect(emailTemplate.options).toContain('no_reply');
  });
});

describe('F12 automation rules', () => {
  const createdAt = '2026-12-05T08:00:00.000Z';

  it('accepts one condition and one action for each trigger', () => {
    expect(notificationKind.options).toContain('rule');
    const samples = [
      {
        trigger: 'new_lead' as const,
        conditions: { sources: ['meta' as const] },
        actions: [{ kind: 'assign' as const }],
      },
      {
        trigger: 'no_reply' as const,
        conditions: { minutes: 15 },
        actions: [{ kind: 'notify' as const }],
      },
      {
        trigger: 'status_changed' as const,
        conditions: { status: 'sql' as const },
        actions: [{ kind: 'create_task' as const, title: 'Call them' }],
      },
      {
        trigger: 'unreviewed' as const,
        conditions: { hours: 4 },
        actions: [{ kind: 'move_stage' as const, stageId: ID }],
      },
    ];
    for (const sample of samples) {
      expect(createAutomationRuleRequest.parse(sample)).toEqual({ ...sample, enabled: true });
      expect(
        automationRule.parse({ ...sample, enabled: false, id: ID, runCount: 0, createdAt }),
      ).toEqual({
        ...sample,
        enabled: false,
        id: ID,
        runCount: 0,
        createdAt,
      });
    }
  });

  it('rejects a missing condition, a second action, and a toggle that also edits', () => {
    expect(
      createAutomationRuleRequest.safeParse({
        trigger: 'new_lead',
        conditions: { sources: ['meta', 'meta'] },
        actions: [{ kind: 'assign' }],
      }).success,
    ).toBe(false);
    expect(
      createAutomationRuleRequest.safeParse({
        trigger: 'new_lead',
        conditions: { sources: [] },
        actions: [{ kind: 'assign' }],
      }).success,
    ).toBe(false);
    expect(
      createAutomationRuleRequest.safeParse({
        trigger: 'no_reply',
        conditions: { minutes: 0 },
        actions: [{ kind: 'notify' }],
      }).success,
    ).toBe(false);
    expect(
      createAutomationRuleRequest.safeParse({
        trigger: 'no_reply',
        conditions: { minutes: 241 },
        actions: [{ kind: 'notify' }],
      }).success,
    ).toBe(false);
    expect(
      createAutomationRuleRequest.safeParse({
        trigger: 'unreviewed',
        conditions: { hours: 169 },
        actions: [{ kind: 'assign' }],
      }).success,
    ).toBe(false);
    expect(
      createAutomationRuleRequest.safeParse({
        trigger: 'status_changed',
        conditions: { status: 'won' },
        actions: [{ kind: 'assign' }],
      }).success,
    ).toBe(false);
    expect(
      createAutomationRuleRequest.safeParse({
        trigger: 'new_lead',
        conditions: { sources: ['website'], note: 'secret' },
        actions: [{ kind: 'assign' }],
      }).success,
    ).toBe(false);
    expect(
      createAutomationRuleRequest.safeParse({
        trigger: 'status_changed',
        conditions: { status: 'mql' },
        actions: [],
      }).success,
    ).toBe(false);
    expect(
      createAutomationRuleRequest.safeParse({
        trigger: 'status_changed',
        conditions: { status: 'mql' },
        actions: [{ kind: 'notify' }, { kind: 'assign' }],
      }).success,
    ).toBe(false);
    expect(
      createAutomationRuleRequest.safeParse({
        trigger: 'status_changed',
        conditions: { status: 'mql' },
        actions: [{ kind: 'create_task', title: '   ' }],
      }).success,
    ).toBe(false);
    expect(patchAutomationRuleRequest.parse({ enabled: false })).toEqual({ enabled: false });
    expect(
      patchAutomationRuleRequest.safeParse({ enabled: false, trigger: 'new_lead' }).success,
    ).toBe(false);
  });
});
