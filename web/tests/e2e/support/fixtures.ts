// Fixtures shared by the fake api and the stubbed Playwright specs. Invented people and clients; no real data.
import type { LeadStatus, Locale, Role, Source } from '../../../src/contracts/common.ts';
import type { StaffLeadRow } from '../../../src/contracts/leads.ts';
import type { ProjectDetail } from '../../../src/contracts/projects.ts';

const LUMIERE = '0b6f7c1e-4d2a-4f3b-9a1c-1e2d3c4b5a60';
const PEARL = '7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d';

const weekdays = [1, 2, 3, 4, 5, 6, 7].map((day) => ({
  day,
  open: day <= 5,
  from: '09:00',
  to: '18:00',
}));

const users: {
  userId: string;
  email: string;
  name: string;
  role: Role;
  projectIds: string[];
  /** The saved language (users.locale). */
  locale: Locale;
}[] = [
  {
    userId: '3c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f',
    email: 'client@example.test',
    name: 'Lina Haddad',
    role: 'client',
    projectIds: [LUMIERE],
    locale: 'en',
  },
  {
    userId: '5d6e7f80-91a2-4b3c-8d4e-5f6a7b8c9d0e',
    email: 'admin@example.test',
    name: 'Agency Admin',
    role: 'super_admin',
    projectIds: [],
    locale: 'en',
  },
  {
    userId: '8e9f0a1b-2c3d-4e5f-8a6b-7c8d9e0f1a2b',
    email: 'manager-fr@example.test',
    name: 'Rami Haddad',
    role: 'manager',
    projectIds: [],
    locale: 'fr',
  },
];

const projects: ProjectDetail[] = [
  {
    id: LUMIERE,
    name: 'Lumière Aesthetics',
    city: 'Dubai',
    industry: 'Aesthetic clinic',
    color: '#e70101',
    timezone: 'Asia/Dubai',
    businessHours: weekdays,
    website: null,
    businessType: 'b2c' as const,
    hasFavicon: false,
    faviconAt: null,
  },
  {
    id: PEARL,
    name: 'Pearl Derma Clinic',
    city: 'Abu Dhabi',
    industry: 'Dermatology',
    color: '#1c0f0f',
    timezone: 'Asia/Dubai',
    businessHours: weekdays,
    website: null,
    businessType: 'b2c' as const,
    hasFavicon: false,
    faviconAt: null,
  },
];

// Sixty-four Lumière leads, the highest number the newest. Four pages of 20 (and a partial last one), so paging is real:
// page 2 starts at rank 21, a page size of 50 leaves 14 for page 2, and 100 holds them all.
// Named rows are the ones the stubbed spec looks for; the rest fill the counts.
const RAMI = '8e9f0a1b-2c3d-4e5f-8a6b-7c8d9e0f1a2b';
const leadId = (n: number) => `a1000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
export const LEAD_COUNT = 64;
const SARA = leadId(LEAD_COUNT);
const HADI = leadId(LEAD_COUNT - 1);
const GOOGLE_ONLY = leadId(LEAD_COUNT - 2);
/** Dedicated new lead for inbox mark-MQL (not Sara/Hadi — those belong to leads e2e). */
const INBOX_MARK = leadId(2);
/** Rank 21 newest first: the first row of page 2 at the default size. */
const PAGE_TWO = leadId(LEAD_COUNT - 20);
const NOOR = leadId(10);
const SARA_CONTACT = 'c1000000-0000-4000-8000-000000000001';
const RECEIVED = Date.parse('2026-11-25T10:00:00.000Z');

export type FixtureLead = StaffLeadRow & { projectId: string };
export type FixtureContact = {
  id: string;
  projectId: string;
  name: string | null;
  phone: string | null;
  phoneDisplay: string | null;
  email: string | null;
  createdAt: string;
  leadIds: string[];
};

const STATUS_CYCLE: LeadStatus[] = ['new', 'mql', 'sql', 'not_qualified'];
const SOURCE_CYCLE: Source[] = ['meta', 'google', 'website'];

const leads: FixtureLead[] = Array.from({ length: LEAD_COUNT }, (_, i) => {
  const n = i + 1;
  const owned = n % 2 === 1;
  const lead: FixtureLead = {
    id: leadId(n),
    projectId: LUMIERE,
    name: `Lead ${n}`,
    phone: `+97150${String(1000000 + n)}`,
    phoneDisplay: `+971 50 ${String(1000000 + n)}`,
    email: `lead${n}@example.test`,
    source: SOURCE_CYCLE[n % SOURCE_CYCLE.length] ?? 'meta',
    campaign: `Campaign ${n}`,
    status: STATUS_CYCLE[n % STATUS_CYCLE.length] ?? 'new',
    reason: null,
    createdAt: new Date(RECEIVED - (LEAD_COUNT - n) * 60_000).toISOString(),
    answers: {},
    ownerId: owned ? RAMI : null,
    ownerName: owned ? 'Rami Haddad' : null,
    services: null,
    product: null,
    appointmentAt: null,
  };
  return lead;
});

// One lead of the second client, for the edit and delete e2e: it is the only lead the specs ever delete, and no other
// spec counts Pearl's leads, so the shared fake api keeps the Lumière counts.
export const DISPOSABLE_LEAD = 'a2000000-0000-4000-8000-000000000001';
leads.push({
  id: DISPOSABLE_LEAD,
  projectId: PEARL,
  name: 'Disposable Lead',
  phone: '+971505550100',
  phoneDisplay: '+971 50 555 0100',
  email: 'disposable@example.test',
  source: 'website',
  campaign: 'Winter promo',
  status: 'new',
  reason: null,
  createdAt: new Date(RECEIVED - 60_000).toISOString(),
  answers: {},
  ownerId: null,
  ownerName: null,
  services: null,
  product: null,
  appointmentAt: null,
});

const named = (id: string): FixtureLead => {
  const lead = leads.find((l) => l.id === id);
  if (!lead) throw new Error(`missing fixture lead ${id}`);
  return lead;
};

Object.assign(named(SARA), {
  name: 'Sara Al Noor',
  source: 'meta' as const,
  status: 'new' as const,
  campaign: 'Ramadan consult',
  email: 'sara@example.test',
  answers: { Treatment: 'Botox' },
  ownerId: null,
  ownerName: null,
});
Object.assign(named(HADI), {
  name: 'Hadi New',
  source: 'website' as const,
  status: 'new' as const,
  ownerId: RAMI,
  ownerName: 'Rami Haddad',
});
Object.assign(named(INBOX_MARK), {
  name: 'Inbox Mark Target',
  status: 'new' as const,
});
Object.assign(named(GOOGLE_ONLY), {
  name: 'Google Only',
  source: 'google' as const,
  status: 'mql' as const,
});
Object.assign(named(PAGE_TWO), { name: 'Page Two Lead' });
Object.assign(named(NOOR), {
  name: 'Noor SQL',
  source: 'google' as const,
  status: 'sql' as const,
  ownerId: RAMI,
  ownerName: 'Rami Haddad',
});

const contacts: FixtureContact[] = [
  {
    id: SARA_CONTACT,
    projectId: LUMIERE,
    name: 'Sara Al Noor',
    phone: named(SARA).phone,
    phoneDisplay: named(SARA).phoneDisplay,
    email: 'sara@example.test',
    createdAt: '2026-11-20T08:00:00.000Z',
    leadIds: [SARA],
  },
  {
    id: 'c1000000-0000-4000-8000-000000000002',
    projectId: LUMIERE,
    name: 'Omar Farid',
    phone: '+971501111111',
    phoneDisplay: '+971 50 111 1111',
    email: 'omar@example.test',
    createdAt: '2026-11-18T08:00:00.000Z',
    leadIds: [HADI],
  },
  // Twenty-eight more, so Contacts has 30 in all: a full first page of 20 and a partial second of 10. Each is the
  // contact of lead N (leads 3 to 30), so they sort by that lead's time: newest first, 30 down to 3.
  ...Array.from({ length: 28 }, (_, i): FixtureContact => {
    const n = i + 3;
    return {
      id: `c1000000-0000-4000-8000-${(n + 2).toString(16).padStart(12, '0')}`,
      projectId: LUMIERE,
      name: `Person ${n}`,
      phone: `+97155100${String(n).padStart(4, '0')}`,
      phoneDisplay: `+971 55 100 ${String(n).padStart(4, '0')}`,
      email: `person${n}@example.test`,
      createdAt: '2026-11-10T08:00:00.000Z',
      leadIds: [leadId(n)],
    };
  }),
];

// The Overview's chart data for Lumière (F13a): thirty days ending on the fixture's "today", 25 Nov in Dubai, and six
// sources so the "Other" row shows. The tiles' rates and the waiting list come from the leads above (they change
// when a spec marks one). Pearl has no leads: its Overview shows the empty states and the dashes.
const OVERVIEW_TODAY = '2026-11-25';
const overviewDays = [
  1, 1, 0, 2, 1, 0, 3, 1, 1, 0, 2, 4, 1, 0, 1, 2, 0, 1, 3, 1, 0, 2, 1, 1, 0, 2, 3, 1, 2, 3,
]; // 40 in all, the same as the six sources; the peak is 4 on 7 Nov
const overview = {
  lumiere: {
    perDay: overviewDays.map((count, i) => ({
      date: new Date(Date.parse(`${OVERVIEW_TODAY}T00:00:00Z`) - (29 - i) * 86_400_000)
        .toISOString()
        .slice(0, 10),
      count,
    })),
    bySource: [
      { source: 'meta', count: 14 },
      { source: 'tiktok', count: 9 },
      { source: 'google', count: 7 },
      { source: 'whatsapp', count: 5 },
      { source: 'snapchat', count: 3 },
      { source: 'website', count: 2 },
    ] satisfies { source: Source; count: number }[],
    medianFirstReplyMin: 19,
  },
};

const rangeWindow = (span: 7 | 30 | 90) => {
  const to = OVERVIEW_TODAY;
  const from = new Date(Date.parse(`${to}T00:00:00Z`) - (span - 1) * 86_400_000)
    .toISOString()
    .slice(0, 10);
  return { from, to };
};
const quality = (leads: number, mql: number, sql: number) => ({
  leads,
  mql,
  sql,
  sqlRate: sql / leads,
});
// Distinct figures per range so the e2e can see the tab change the table. 30 days includes a blank campaign.
const breakdown = {
  lumiere: {
    7: {
      range: 7 as const,
      ...rangeWindow(7),
      bySource: [{ source: 'meta' as const, ...quality(2, 1, 1) }],
      byCampaign: [{ campaign: 'Lip Filler', ...quality(2, 1, 1) }],
    },
    30: {
      range: 30 as const,
      ...rangeWindow(30),
      bySource: [
        { source: 'meta' as const, ...quality(14, 4, 6) },
        { source: 'google' as const, ...quality(3, 1, 1) },
      ],
      byCampaign: [
        { campaign: 'Lip Filler', ...quality(10, 4, 5) },
        { campaign: null, ...quality(7, 1, 2) },
      ],
    },
    90: {
      range: 90 as const,
      ...rangeWindow(90),
      bySource: [{ source: 'meta' as const, ...quality(20, 6, 8) }],
      byCampaign: [{ campaign: 'Lip Filler', ...quality(20, 6, 8) }],
    },
  },
  empty: (range: 7 | 30 | 90) => ({
    range,
    ...rangeWindow(range),
    bySource: [],
    byCampaign: [],
  }),
};

// Inbox (F3c): two numbers, three chats. Ada's open lead is a filler "new" row so inbox mark-MQL
// does not steal Sara/Hadi from the leads e2e assertions (shared fake-api across workers).
const WA_MAIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const WA_SALES = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CONV_ADA = '11111111-1111-4111-8111-111111111111';
const CONV_PHONE = '22222222-2222-4222-8222-222222222222';
const CONV_MEDIA = '33333333-3333-4333-8333-333333333333';

const inboxNumbers = [
  {
    id: WA_MAIN,
    phoneE164: '+971501111111',
    label: 'Main',
    syncState: 'done' as const,
    syncPct: 100,
    onboardedAt: '2026-01-01T00:00:00.000Z',
    health: 'connected' as const,
    healthReason: null,
    needsReconnect: false,
    unreadChats: 2,
  },
  {
    id: WA_SALES,
    phoneE164: '+971502222222',
    label: 'Sales',
    syncState: 'syncing' as const,
    syncPct: 40,
    onboardedAt: '2026-02-01T00:00:00.000Z',
    health: 'needs_attention' as const,
    healthReason: 'disconnected' as const,
    needsReconnect: true,
    unreadChats: 1,
  },
];

const inboxChats = [
  {
    conversationId: CONV_ADA,
    numberId: WA_MAIN,
    numberLabel: 'Main',
    contactId: SARA_CONTACT,
    contactName: 'Ada Lovelace',
    contactPhone: '+971503333333',
    contactPhoneDisplay: '+971 50 333 3333',
    lastMessageAt: '2026-06-15T11:00:00.000Z',
    lastInboundAt: '2026-06-15T11:00:00.000Z',
    lastOutboundAt: '2026-06-14T10:00:00.000Z',
    lastPreview: 'Looking for a consult',
    lastType: 'text' as const,
    lead: { id: INBOX_MARK, status: 'new' as const },
    numberHealth: 'connected' as const,
    unreadCount: 2,
    starred: false,
  },
  {
    conversationId: CONV_PHONE,
    numberId: WA_MAIN,
    numberLabel: 'Main',
    contactId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    contactName: null,
    contactPhone: '+971504444444',
    contactPhoneDisplay: '+971 50 444 4444',
    lastMessageAt: '2026-06-14T09:00:00.000Z',
    lastInboundAt: '2026-06-13T09:00:00.000Z',
    lastOutboundAt: '2026-06-14T09:00:00.000Z',
    lastPreview: 'See you Thursday',
    lastType: 'text' as const,
    lead: null,
    numberHealth: 'connected' as const,
    unreadCount: 0,
    starred: false,
  },
  {
    conversationId: CONV_MEDIA,
    numberId: WA_SALES,
    numberLabel: 'Sales',
    contactId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
    contactName: 'Media chat',
    contactPhone: '+971505555555',
    contactPhoneDisplay: '+971 50 555 5555',
    lastMessageAt: '2026-06-13T08:00:00.000Z',
    lastInboundAt: '2026-06-13T08:00:00.000Z',
    lastOutboundAt: null,
    lastPreview: null,
    lastType: 'image' as const,
    lead: { id: NOOR, status: 'sql' as const },
    numberHealth: 'needs_attention' as const,
    unreadCount: 1,
    starred: false,
  },
];

/** Deterministic RFC-4122 v4-style UUID (version 4, variant 8). */
const msgId = (n: number) => `a1000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

const msg = (
  n: number,
  over: { direction?: 'in' | 'out'; text?: string; type?: 'text' | 'image' },
) => ({
  id: msgId(n),
  direction: over.direction ?? ('in' as const),
  origin: (over.direction === 'out' ? 'app' : 'customer') as 'app' | 'customer',
  type: over.type ?? ('text' as const),
  text: over.text ?? `Message ${n}`,
  ts: new Date(Date.parse('2026-06-15T10:00:00.000Z') + n * 60_000).toISOString(),
});

// Newest-first page (api order). Older page for "Load earlier".
const inboxThreadNewest = [
  msg(5, { direction: 'in', text: 'Looking for a consult' }),
  msg(4, { direction: 'out', text: 'We can do Thursday' }),
  msg(3, { direction: 'in', text: 'Any availability?' }),
];
const inboxThreadOlder = [
  msg(2, { direction: 'in', text: 'Hello' }),
  msg(1, { direction: 'out', text: 'Welcome to SharkX' }),
];

// 52 audit rows, newest first once the fake sorts them. Three named rows sit on the first page; the oldest
// (`task.completed`) sits on the second page of 50. One row carries meta the screen must not show.
const auditId = (n: number) => `b2000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const lina = users.find((u) => u.role === 'client');
const ramiUser = users.find((u) => u.userId === RAMI);
const lumiere = projects.find((p) => p.id === LUMIERE);
const pearl = projects.find((p) => p.id === PEARL);
if (!lina || !ramiUser || !lumiere || !pearl)
  throw new Error('audit fixtures need the stub people and clients');

type AuditFixtureRow = {
  id: string;
  at: string;
  actorKind: 'user' | 'client' | 'system';
  actorId: string | null;
  actorName: string | null;
  actorRole: Role | null;
  projectId: string | null;
  projectName: string | null;
  action: string;
  entity: string | null;
  entityId: string | null;
  meta: Record<string, unknown>;
};

const auditEntry = (
  n: number,
  over: Partial<AuditFixtureRow> & { at: string; action: string },
): AuditFixtureRow => ({
  actorKind: 'system',
  actorId: null,
  actorName: null,
  actorRole: null,
  projectId: null,
  projectName: null,
  entity: null,
  entityId: null,
  meta: {},
  ...over,
  id: auditId(n),
});

const audit: AuditFixtureRow[] = [
  auditEntry(1, {
    at: '2026-02-05T10:00:00.000Z',
    action: 'lead.created',
    actorKind: 'user',
    actorId: ramiUser.userId,
    actorName: ramiUser.name,
    actorRole: 'manager',
    projectId: lumiere.id,
    projectName: lumiere.name,
  }),
  auditEntry(2, {
    at: '2026-02-05T09:00:00.000Z',
    action: 'lead.status_changed',
    actorKind: 'client',
    actorId: lina.userId,
    actorName: lina.name,
    actorRole: 'client',
    projectId: lumiere.id,
    projectName: lumiere.name,
    meta: { reason: 'Asked for Sara', datasetId: 'ds_998877' },
  }),
  auditEntry(3, {
    at: '2026-02-04T20:30:00.000Z',
    action: 'wa_number.health_changed',
    projectId: pearl.id,
    projectName: pearl.name,
  }),
  ...Array.from({ length: 48 }, (_, i) =>
    auditEntry(i + 4, {
      at: new Date(Date.parse('2026-01-20T00:00:00.000Z') - i * 60_000).toISOString(),
      action: 'notification.read',
    }),
  ),
  auditEntry(100, {
    at: '2025-12-01T00:00:00.000Z',
    action: 'task.completed',
  }),
];

export const FIXTURE = {
  password: 'Correct-horse-1234',
  code: '123456',
  users,
  projects,
  leads,
  contacts,
  overview,
  breakdown,
  inbox: {
    numbers: inboxNumbers,
    chats: inboxChats,
    threadNewest: inboxThreadNewest,
    threadOlder: inboxThreadOlder,
  },
  audit,
  ids: {
    lumiere: LUMIERE,
    pearl: PEARL,
    rami: RAMI,
    sara: SARA,
    hadi: HADI,
    googleOnly: GOOGLE_ONLY,
    pageTwo: PAGE_TWO,
    noor: NOOR,
    saraContact: SARA_CONTACT,
    convAda: CONV_ADA,
    waMain: WA_MAIN,
    waSales: WA_SALES,
  },
};
