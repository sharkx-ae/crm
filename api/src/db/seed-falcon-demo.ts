// `node src/db/seed-falcon-demo.ts [--apply | --remove] [--project "Falcon Properties"]`
//
// Demo data for ONE existing client (default: Falcon Properties), for a sales demo on a real database. Unlike
// `db:seed` it never resets, never touches another client and never creates or changes a user. It only adds:
// leads with Dubai real-estate answers spread over the last 15 days, WhatsApp chats, follow-up tasks.
//
// - No flag = dry run: reads the client, prints what it would add, writes nothing.
// - `--apply` adds the rows. It refuses when demo rows are already there (remove them first, so a run is repeatable).
// - `--remove` deletes exactly the rows this script added (every lead id starts with `demo-falcon-`) and the demo
//   WhatsApp number when it created one and nothing else uses it.
// Leads are inserted directly, as `db:seed` does, so nothing is queued: no conversion event goes to Meta or Google
// and nothing is sent to WhatsApp. The chats are made-up text with made-up people and 555 phone numbers.
import { parseArgs } from 'node:util';
import { and, eq, inArray, like } from 'drizzle-orm';
import type { LeadStatus, Source } from '../contracts/common.ts';
import { withSystem } from '../lib/tenant/index.ts';
import { projectMembers } from '../lib/tenant/schema.ts';
import { users } from '../modules/auth/schema.ts';
import { contacts } from '../modules/contacts/schema.ts';
import { leadEvents, leads } from '../modules/leads/schema.ts';
import { pipelineStages } from '../modules/pipeline/schema.ts';
import { projects } from '../modules/projects/schema.ts';
import { tasks } from '../modules/tasks/schema.ts';
import {
  waConversationReads,
  waConversations,
  waMessages,
  waNumbers,
} from '../modules/whatsapp/schema.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const PREFIX = 'demo-falcon-';
const DEMO_PHONE = '+971553008812';

export type DemoMessage = { dir: 'in' | 'out'; text: string; ts: Date };
export type DemoLead = {
  name: string;
  phoneE164: string;
  email: string;
  source: Source;
  campaign: string;
  answers: Record<string, string>;
  status: LeadStatus;
  reason: string | null;
  createdAt: Date;
  /** Days before today in Dubai, and the minute of that day (the SQL file stores the time this way). */
  dayOff: number;
  minOfDay: number;
  markedAt: Date | null;
  chat: DemoMessage[];
};
export type DemoTask = { leadIndex: number; title: string; dueAt: Date; done: boolean };

// ---- the people: a believable Dubai mix. First and last names are combined inside a group, so a name always fits.
type NameGroup = { weight: number; firsts: readonly string[]; lasts: readonly string[] };
const NAME_GROUPS: readonly NameGroup[] = [
  {
    weight: 15, // Emirati
    firsts: [
      'Omar',
      'Khalid',
      'Yousef',
      'Rashid',
      'Hamad',
      'Saeed',
      'Fatima',
      'Maryam',
      'Hind',
      'Hessa',
      'Noura',
      'Mariam',
    ],
    lasts: [
      'Al Mansoori',
      'Al Suwaidi',
      'Al Falasi',
      'Al Nuaimi',
      'Al Mazrouei',
      'Al Kaabi',
      'Al Hammadi',
      'Al Shamsi',
      'Al Ketbi',
      'Al Neyadi',
      'Al Qubaisi',
      'Al Dhaheri',
    ],
  },
  {
    weight: 25, // Indian
    firsts: [
      'Rohan',
      'Priya',
      'Arjun',
      'Neha',
      'Vikram',
      'Sneha',
      'Ravi',
      'Meera',
      'Anita',
      'Kavita',
      'Deepak',
      'Shreya',
    ],
    lasts: [
      'Mehta',
      'Nair',
      'Malhotra',
      'Kapoor',
      'Iyer',
      'Reddy',
      'Menon',
      'Shah',
      'Desai',
      'Joshi',
      'Verma',
      'Pillai',
    ],
  },
  {
    weight: 10, // Pakistani
    firsts: ['Ahmed', 'Sana', 'Bilal', 'Aisha', 'Imran', 'Zainab', 'Tariq', 'Faisal'],
    lasts: ['Raza', 'Siddiqui', 'Chaudhry', 'Khan', 'Sheikh', 'Hussain', 'Mahmood', 'Qureshi'],
  },
  {
    weight: 12, // Arab expats
    firsts: ['Layal', 'Mostafa', 'Nour', 'Karim', 'Salma', 'Rami', 'Dina', 'Ziad'],
    lasts: ['Khoury', 'Hassan', 'El Sayed', 'Saad', 'Mahmoud', 'Zeidan', 'Farouk', 'Haddad'],
  },
  {
    weight: 13, // British and Irish
    firsts: ['James', 'Olivia', 'Daniel', 'Lucy', 'Chris', 'Emma', 'Ethan', 'Oliver'],
    lasts: ['Whitaker', 'Bennett', 'Hughes', 'Fraser', 'Donovan', 'Clarke', 'Walker', 'Grant'],
  },
  {
    weight: 8, // European
    firsts: ['Sophie', 'Marco', 'Anna', 'Thomas', 'Isabella', 'Julia', 'Pavel', 'Andrei'],
    lasts: ['Laurent', 'Rossi', 'Kowalski', 'Becker', 'Conti', 'Hartmann', 'Novak', 'Popescu'],
  },
  {
    weight: 10, // Russian-speaking
    firsts: ['Dmitry', 'Elena', 'Alexei', 'Natalia', 'Sergey', 'Olga', 'Ivan', 'Tatiana'],
    lasts: [
      'Volkov',
      'Petrova',
      'Sokolov',
      'Ivanova',
      'Morozov',
      'Kuznetsova',
      'Smirnov',
      'Orlova',
    ],
  },
  {
    weight: 7, // Filipino
    firsts: ['Joanna', 'Mark', 'Angelica', 'Jerome', 'Patricia', 'Carlo'],
    lasts: ['Reyes', 'Santos', 'Cruz', 'Garcia', 'Ramos', 'Mendoza'],
  },
];
function pickGroup(rnd: () => number): NameGroup {
  const total = NAME_GROUPS.reduce((n, g) => n + g.weight, 0);
  let x = rnd() * total;
  for (const g of NAME_GROUPS) {
    x -= g.weight;
    if (x < 0) return g;
  }
  return NAME_GROUPS[0] as NameGroup;
}

const REASONS = ['No budget', 'Wrong location', 'Not interested', 'Unreachable', 'Duplicate'];

type Scenario = {
  campaign: string;
  areas: readonly string[];
  budgets: readonly string[];
  beds: readonly string[];
};
const PAID: readonly Scenario[] = [
  {
    campaign: 'JVC 1BR Launch',
    areas: ['Jumeirah Village Circle'],
    budgets: ['Under 900k', '900k to 1.5M', '900k to 1.5M'],
    beds: ['Studio', '1', '1', '2'],
  },
  {
    campaign: 'Off-plan Investors',
    areas: ['Business Bay', 'Dubai Creek Harbour', 'Dubai South', 'Arjan'],
    budgets: ['900k to 1.5M', '1.5M to 3M', '1.5M to 3M', 'Above 3M'],
    beds: ['1', '2', '2', '3+'],
  },
  {
    campaign: 'Marina Rentals',
    areas: ['Dubai Marina', 'JLT', 'Dubai Marina'],
    budgets: ['Under 80k a year', '80k to 130k a year', '130k to 200k a year'],
    beds: ['Studio', '1', '1', '2'],
  },
  {
    campaign: 'Dubai Hills Villas',
    areas: ['Dubai Hills Estate', 'Arabian Ranches 3'],
    budgets: ['1.5M to 3M', 'Above 3M', 'Above 3M'],
    beds: ['3+', '3+'],
  },
];

// ---- the chats: what people really ask a Dubai agent on WhatsApp. {n} is the lead's first name.
type Turn = readonly ['in' | 'out', string];
const first = (name: string) => name.split(' ')[0] as string;

function script(sc: Scenario, who: string, area: string, beds: string, rnd: () => number): Turn[] {
  const n = first(who);
  const bedWord =
    beds === 'Studio' ? 'a studio' : beds === '3+' ? 'a 3 bedroom' : `a ${beds} bedroom`;
  const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)] as T;
  switch (sc.campaign) {
    case 'JVC 1BR Launch': {
      const price = pick(['AED 965,000', 'AED 1.05M', 'AED 1.18M']);
      return [
        ['in', `Hi, I saw your ad for the 1BR in JVC. Is it still available?`],
        [
          'out',
          `Hello ${n}, yes it is. Prices start from ${price} with a 60/40 payment plan. Are you buying to live in or to rent out?`,
        ],
        [
          'in',
          pick([
            'To live in, I work in Media City.',
            'Investment, I want to rent it out.',
            'Both, maybe live first then rent.',
          ]),
        ],
        [
          'out',
          `Good choice. Service charge is around AED 14 per sq ft and the building has a pool, gym and covered parking. Would you like to view this weekend?`,
        ],
        [
          'in',
          pick([
            'Yes, Saturday afternoon works.',
            'Can we do Friday after 4 pm?',
            'Send me the floor plan first please.',
          ]),
        ],
        [
          'out',
          `Booked. Viewings run 11 am to 5 pm. I am sending the floor plan and brochure now.`,
        ],
      ];
    }
    case 'Off-plan Investors': {
      const plan = pick(['60/40', '70/30', '50/50 post-handover']);
      return [
        ['in', `Hello, I am interested in off-plan in ${area}. What payment plans do you have?`],
        [
          'out',
          `Hi ${n}, thanks for reaching out. For ${area} we have ${bedWord} units on a ${plan} plan. What budget are you working with?`,
        ],
        [
          'in',
          pick([
            'Around 1.6M, I want good rental yield.',
            'Up to 2.2M. Is it eligible for the Golden Visa?',
            'Flexible if the ROI is good.',
          ]),
        ],
        [
          'out',
          `Above AED 2M qualifies for the 10 year Golden Visa. Expected rental yield in this area is roughly 6 to 7 percent. DLD fee is 4 percent, paid on registration.`,
        ],
        [
          'in',
          pick([
            'Who is the developer and when is handover?',
            'Can you send the brochure and payment schedule?',
            'I am abroad right now, can we do a video call?',
          ]),
        ],
        [
          'out',
          `I will send the full brochure and payment schedule here today. Shall we set up a call tomorrow at 6 pm Dubai time?`,
        ],
      ];
    }
    case 'Marina Rentals': {
      const rent = pick(['AED 95,000', 'AED 118,000', 'AED 145,000']);
      return [
        ['in', `Hi, looking for ${bedWord} to rent in ${area}. What do you have?`],
        [
          'out',
          `Hello ${n}. We have a few in ${area} from ${rent} a year, furnished and unfurnished. When do you need to move?`,
        ],
        ['in', pick(['End of next month.', 'As soon as possible.', 'In about 3 weeks.'])],
        [
          'out',
          `Fine. Rent can be paid in 1, 2 or 4 cheques depending on the landlord. Do you have pets or need parking?`,
        ],
        [
          'in',
          pick([
            'No pets, one parking space please.',
            'A small cat. Is that allowed?',
            'Two parking spaces if possible.',
          ]),
        ],
        [
          'out',
          `Noted. I can show you three options tomorrow between 5 and 8 pm. Which time suits you?`,
        ],
      ];
    }
    default: {
      return [
        ['in', `Hi, I am looking at villas in ${area}. What is available at the moment?`],
        [
          'out',
          `Hello ${n}. We have ${bedWord} villas in ${area}, handing over this year. What budget are you thinking about?`,
        ],
        [
          'in',
          pick([
            'Around 3.5M.',
            'Up to 5M, I want a corner plot.',
            'Not fixed yet, I need to see the layouts.',
          ]),
        ],
        [
          'out',
          `I will send the layouts and price list. A private viewing is possible Saturday morning.`,
        ],
      ];
    }
  }
}

const TASKS: readonly string[] = [
  'Send payment plan and floor plan',
  'Confirm Saturday 11 am viewing',
  'Call back after the weekend',
  'Follow up on WhatsApp: Golden Visa question',
  'Share three Marina options before Sunday',
];

function generator(start = 11) {
  let s = start;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  return rnd;
}

/**
 * Leads per Dubai calendar day, oldest first: 30 days ending today (3 Nov to 2 Dec when the file was made). Between
 * 0 and 18 a day; six days close to 15 (the busy ones, mid-week); quiet weekends with two days of nothing; today is a
 * part day because it ends at "now".
 */
const PER_DAY = [
  7, 9, 15, 11, 6, 0, 2, 10, 15, 12, 8, 5, 1, 0, 9, 14, 18, 11, 7, 3, 4, 12, 15, 16, 9, 6, 2, 8, 15,
  5,
] as const;
const DUBAI_OFFSET = 4 * HOUR; // UTC+4, no daylight saving

/** Pure and deterministic for a given `now`: the same rows every time. Exported for the test. */
export function buildFalconDemo(now: Date): { leads: DemoLead[]; tasks: DemoTask[] } {
  const rnd = generator();
  const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)] as T;
  const t = now.getTime();
  // Midnight today in Dubai, as an instant.
  const todayStart = Math.floor((t + DUBAI_OFFSET) / DAY) * DAY - DUBAI_OFFSET;
  const sources: Source[] = [
    'meta',
    'meta',
    'meta',
    'meta',
    'google',
    'google',
    'google',
    'website',
    'website',
    'whatsapp',
    'whatsapp',
    'linkedin',
  ];
  const used = new Set<string>();
  const nameOf = (): string => {
    for (;;) {
      const g = pickGroup(rnd);
      const name = `${pick(g.firsts)} ${pick(g.lasts)}`;
      if (!used.has(name)) {
        used.add(name);
        return name;
      }
    }
  };

  // Newest first: lead 0 is the most recent one (it keeps a chat that waits for a reply).
  const out: DemoLead[] = [];
  for (let dayOff = 0; dayOff < PER_DAY.length; dayOff++) {
    const count = PER_DAY[PER_DAY.length - 1 - dayOff] as number;
    // Minutes into the Dubai day, 08:30 to 21:30, latest first.
    const minutes = Array.from({ length: count }, () => Math.round(510 + rnd() * 780)).sort(
      (a, b) => b - a,
    );
    for (const minOfDay of minutes) {
      const i = out.length;
      // Today never goes past "now": the lead lands a few minutes to a few hours ago.
      const createdMs = Math.min(
        todayStart - dayOff * DAY + minOfDay * MIN,
        t - (8 + (i % 40) * 3) * MIN,
      );
      const createdAt = new Date(createdMs);
      const ageMin = Math.round((t - createdMs) / MIN);
      const name = nameOf();
      const source = pick(sources);
      const scenario = source === 'linkedin' ? (PAID[1] as Scenario) : pick(PAID);
      const campaign =
        source === 'website'
          ? 'Organic: website'
          : source === 'whatsapp'
            ? 'Organic: WhatsApp direct'
            : scenario.campaign;
      const area = pick(scenario.areas);
      const beds = pick(scenario.beds);
      const budget = pick(scenario.budgets);

      const pool: LeadStatus[] =
        ageMin < 2 * 24 * 60
          ? ['new', 'new', 'new', 'mql']
          : ['new', 'mql', 'mql', 'sql', 'sql', 'not_qualified', 'mql', 'sql', 'not_qualified'];
      const status = pick(pool);

      // Chats: every WhatsApp lead, and half of the others. The three newest keep their only message from the client,
      // so the inbox shows chats waiting for a reply.
      const chat: DemoMessage[] = [];
      if (source === 'whatsapp' || rnd() < 0.5) {
        const turns = script(scenario, name, area, beds, rnd);
        const take = i < 3 ? 1 : 2 + Math.floor(rnd() * (turns.length - 1));
        let ts = createdMs + (2 + Math.floor(rnd() * 8)) * MIN;
        for (const [dir, text] of turns.slice(0, take)) {
          if (ts > t - MIN) break;
          chat.push({ dir, text, ts: new Date(ts) });
          ts += (dir === 'in' ? 4 + Math.floor(rnd() * 35) : 6 + Math.floor(rnd() * 70)) * MIN;
        }
      }

      out.push({
        name,
        // Dubai mobile shapes (050/052/054/055/056/058) with a 555 block: plausible, and not anyone's real number.
        phoneE164: `+971${pick(['50', '52', '54', '55', '56', '58'])}555${String(1000 + i).padStart(4, '0')}`,
        email: `${name
          .toLowerCase()
          .replace(/[^a-z ]/g, '')
          .trim()
          .split(/\s+/)
          .join('.')}@example.com`,
        source,
        campaign,
        answers: { 'Budget (AED)': budget, Bedrooms: beds, 'Preferred area': area },
        status,
        reason: status === 'not_qualified' ? pick(REASONS) : null,
        createdAt,
        dayOff,
        minOfDay,
        markedAt:
          status === 'new'
            ? null
            : new Date(createdMs + Math.max(1, Math.min(ageMin - 1, 24 * 60)) * MIN),
        chat,
      });
    }
  }

  const qualified = out
    .map((l, leadIndex) => ({ l, leadIndex }))
    .filter(({ l }) => l.status === 'mql' || l.status === 'sql');
  const tasks: DemoTask[] = qualified.slice(0, 5).map(({ leadIndex }, k) => ({
    leadIndex,
    title: TASKS[k % TASKS.length] as string,
    // Two overdue, one today, two tomorrow; the last one done.
    dueAt: new Date(t + ([-1.4, -0.4, 0.1, 0.9, 1.3][k] ?? 1) * DAY),
    done: k === 4,
  }));
  return { leads: out, tasks };
}

// ---- The same data as plain SQL, for a database that cannot be reached from a laptop (Railway production is private):
// `node src/db/seed-falcon-demo.ts --sql > apply.sql` and `--sql-remove > remove.sql`, then run each in psql.
// Timestamps are `now()` minus an offset, so the data looks fresh whenever the file is run.
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const num = (n: number | null) => (n === null ? 'null' : String(Math.round(n)));

export function falconDemoSql(now: Date): string {
  const plan = buildFalconDemo(now);
  const mins = (from: Date, to: Date) =>
    Math.max(0, Math.round((to.getTime() - from.getTime()) / MIN));
  const leadRows = plan.leads.map((l, i) => {
    const firstIn = l.chat.find((m) => m.dir === 'in');
    const firstOut = firstIn && l.chat.find((m) => m.dir === 'out' && m.ts > firstIn.ts);
    const stage =
      l.status === 'sql'
        ? (['Qualified', 'Visit booked', 'Visit booked', 'Won'] as const)[i % 4]
        : l.status === 'mql'
          ? 'Contacted'
          : l.status === 'not_qualified'
            ? 'Lost'
            : 'New';
    // Times are stored as "which Dubai day, which minute" and "minutes after the lead arrived", so the counts per day
    // stay exact whenever the file is run.
    return `(${i}, ${q(l.name)}, ${q(l.phoneE164)}, ${q(l.email)}, ${q(l.source)}, ${q(l.campaign)}, ${q(JSON.stringify(l.answers))}::jsonb, ${q(l.status)}, ${l.reason ? q(l.reason) : 'null'}, ${l.dayOff}, ${l.minOfDay}, ${num(l.markedAt ? mins(l.createdAt, l.markedAt) : null)}, ${num(firstOut ? mins(l.createdAt, firstOut.ts) : null)}, ${q(stage ?? 'New')})`;
  });
  const msgRows = plan.leads.flatMap((l, i) =>
    l.chat.map((m, k) => `(${i}, ${k}, ${q(m.dir)}, ${q(m.text)}, ${mins(l.createdAt, m.ts)})`),
  );
  const t = now.getTime();
  const taskRows = plan.tasks.map(
    (k, n) =>
      `(${n}, ${k.leadIndex}, ${q(k.title)}, ${Math.round((k.dueAt.getTime() - t) / MIN)}, ${k.done})`,
  );
  const perDay = PER_DAY.join(', ');

  return `-- Falcon Properties demo data (add-only). Generated by: node src/db/seed-falcon-demo.ts --sql
-- ${plan.leads.length} leads over the last 30 Dubai days (per day, oldest first: ${perDay}), ${msgRows.length} WhatsApp messages, ${plan.tasks.length} tasks.
-- Touches only the client named below. Inserts directly, so nothing is queued: no Meta/Google conversion event,
-- nothing sent to WhatsApp. Every lead id starts with demo-falcon-.
-- Safe to run again: it first deletes the demo rows of an earlier run (only those), then adds these.
-- Run once, in psql:   \\i api/sql/falcon-demo-apply.sql      (it stops at the first error and rolls everything back)
\\set ON_ERROR_STOP on
begin;

create temp table demo_leads (i int primary key, name text, phone text, email text, source text, campaign text,
  answers jsonb, status text, reason text, day_off int, min_of_day int, marked_after int, reply_after int, stage text) on commit drop;
insert into demo_leads values
${leadRows.join(',\n')};
create temp table demo_msgs (i int, k int, dir text, body text, after_min int) on commit drop;
${msgRows.length > 0 ? `insert into demo_msgs values\n${msgRows.join(',\n')};` : ''}
create temp table demo_tasks (n int, lead_i int, title text, due_min int, done boolean) on commit drop;
${taskRows.length > 0 ? `insert into demo_tasks values\n${taskRows.join(',\n')};` : ''}
grant select, update on demo_leads to app_system;
grant select on demo_msgs, demo_tasks to app_system;

-- From here on, run exactly as the app's worker does: the system role, scoped to one client.
set local role app_system;
select set_config('app.project_id', '', true);

do $$
declare n int;
begin
  select count(*) into n from projects where name = 'Falcon Properties';
  if n <> 1 then
    raise exception 'Expected exactly one client named Falcon Properties, found %. Nothing was changed.', n;
  end if;
  perform set_config('app.project_id', (select id::text from projects where name = 'Falcon Properties'), true);
end $$;

-- 1. Clear an earlier run (only rows whose lead id starts with demo-falcon-).
create temp table demo_gone on commit drop as select id, contact_id from leads where external_id like 'demo-falcon-%';
grant select on demo_gone to app_system;
delete from tasks where lead_id in (select id from demo_gone);
delete from lead_events where lead_id in (select id from demo_gone);
delete from leads where id in (select id from demo_gone);
delete from contacts where id in (select contact_id from demo_gone);
delete from wa_numbers n
where n.phone_number_id like 'demo-%' and n.phone_e164 = '${DEMO_PHONE}'
  and not exists (select 1 from wa_conversations c where c.number_id = n.id);

-- A phone number can only be on one contact of a client. When a demo number is already taken (by a real contact),
-- give that lead a different one in another 555 block, so the run never stops on it.
do $$
declare blk text; moved int := 0; n int;
begin
  foreach blk in array array['556', '557', '558', '559', '554', '553', '552', '551'] loop
    update demo_leads d set phone = '+971' || substr(d.phone, 5, 2) || blk || lpad(d.i::text, 4, '0')
    where exists (select 1 from contacts c
                  where c.project_id = current_setting('app.project_id')::uuid and c.phone_e164 = d.phone);
    get diagnostics n = row_count;
    moved := moved + n;
  end loop;
  raise notice 'Demo numbers moved because they were already taken: %', moved;
end $$;

-- 2. The chats need a WhatsApp number: the client's own, else a demo one (no token, so the hourly probe skips it).
insert into wa_numbers (project_id, phone_e164, label, phone_number_id, waba_id, sync_state, sync_pct, onboarded_at)
select current_setting('app.project_id')::uuid, '${DEMO_PHONE}', 'Leasing', 'demo-${DEMO_PHONE.replace(/\D/g, '')}',
  'demo-waba-${DEMO_PHONE.replace(/\D/g, '')}', 'done', 100, now() - interval '45 days'
where not exists (select 1 from wa_numbers where project_id = current_setting('app.project_id')::uuid);

-- 3. When each lead arrived: its Dubai day and minute; today is held back to a little before now.
create temp table demo_when on commit drop as
select d.i, least(
    (date_trunc('day', now() at time zone 'Asia/Dubai') - make_interval(days => d.day_off)
       + make_interval(mins => d.min_of_day)) at time zone 'Asia/Dubai',
    now() - make_interval(mins => 8 + (d.i % 40) * 3)
  ) as created_at
from demo_leads d;
grant select on demo_when to app_system;

insert into contacts (project_id, name, phone_e164, email, created_at)
select current_setting('app.project_id')::uuid, d.name, d.phone, d.email, w.created_at
from demo_leads d join demo_when w on w.i = d.i;

-- Owners: the active managers, round robin.
create temp table demo_owner on commit drop as
  select id, row_number() over (order by email) - 1 as rn, count(*) over () as total
  from users where role = 'manager' and status = 'active';
grant select on demo_owner to app_system;

insert into leads (project_id, contact_id, source, external_id, campaign, answers, status, status_seq, reason,
  stage_id, owner_id, is_test, first_reply_at, created_at)
select current_setting('app.project_id')::uuid, c.id, d.source::source, 'demo-falcon-' || d.i, d.campaign, d.answers,
  d.status::lead_status, case when d.status = 'new' then 0 else 1 end, d.reason,
  (select s.id from pipeline_stages s where s.project_id = current_setting('app.project_id')::uuid and s.name = d.stage limit 1),
  (select o.id from demo_owner o where o.rn = d.i % o.total),
  false,
  case when d.reply_after is null then null
       else least(w.created_at + make_interval(mins => d.reply_after), now() - interval '1 minute') end,
  w.created_at
from demo_leads d
join demo_when w on w.i = d.i
join contacts c on c.project_id = current_setting('app.project_id')::uuid and c.phone_e164 = d.phone;

insert into lead_events (project_id, lead_id, kind, data, actor_kind, at)
select l.project_id, l.id, 'created', jsonb_build_object('source', l.source::text, 'campaign', l.campaign), 'system', l.created_at
from leads l where l.external_id like 'demo-falcon-%';
insert into lead_events (project_id, lead_id, kind, data, actor_kind, at)
select l.project_id, l.id, 'assigned', jsonb_build_object('ownerId', l.owner_id, 'via', 'round_robin'), 'system', l.created_at
from leads l where l.external_id like 'demo-falcon-%' and l.owner_id is not null;
insert into lead_events (project_id, lead_id, kind, data, actor_kind, actor_id, at)
select l.project_id, l.id, 'status_changed',
  jsonb_build_object('from', 'new', 'to', l.status::text) || case when l.reason is not null then jsonb_build_object('reason', l.reason) else '{}'::jsonb end,
  'client',
  (select m.user_id from project_members m join users u on u.id = m.user_id
     where m.project_id = l.project_id and u.role = 'client' and u.status = 'active' limit 1),
  least(l.created_at + make_interval(mins => d.marked_after), now() - interval '1 minute')
from leads l join demo_leads d on 'demo-falcon-' || d.i = l.external_id
where d.marked_after is not null;

-- WhatsApp: one conversation per lead that has messages, then the messages.
insert into wa_conversations (project_id, number_id, contact_id, created_at)
select l.project_id,
  (select n.id from wa_numbers n where n.project_id = l.project_id order by n.created_at limit 1),
  l.contact_id, l.created_at
from leads l
where l.external_id like 'demo-falcon-%'
  and exists (select 1 from demo_msgs m where 'demo-falcon-' || m.i = l.external_id);

insert into wa_messages (project_id, conversation_id, wa_message_id, direction, origin, text, ts)
select l.project_id, cv.id, 'demo-falcon-' || m.i || '-' || m.k, m.dir::direction,
  case when m.dir = 'in' then 'customer' else 'app' end::message_origin, m.body,
  least(l.created_at + make_interval(mins => m.after_min), now() - interval '1 minute')
from demo_msgs m
join leads l on l.external_id = 'demo-falcon-' || m.i
join wa_conversations cv on cv.contact_id = l.contact_id and cv.project_id = l.project_id;

update wa_conversations cv set
  last_message_at = x.last_any, last_inbound_at = x.last_in, last_outbound_at = x.last_out
from (select conversation_id, max(ts) last_any,
        max(ts) filter (where direction = 'in') last_in, max(ts) filter (where direction = 'out') last_out
      from wa_messages where wa_message_id like 'demo-falcon-%' group by conversation_id) x
where cv.id = x.conversation_id;

-- A chat the agent answered last is read; one still waiting for a reply stays unread, for every manager.
insert into wa_conversation_reads (project_id, conversation_id, user_id, last_read_at)
select cv.project_id, cv.id, o.id, cv.last_message_at
from wa_conversations cv cross join demo_owner o
where cv.last_outbound_at is not null and cv.last_inbound_at is not null and cv.last_outbound_at >= cv.last_inbound_at
  and exists (select 1 from wa_messages m where m.conversation_id = cv.id and m.wa_message_id like 'demo-falcon-%');

insert into tasks (project_id, lead_id, assignee_id, title, due_at, done_at)
select l.project_id, l.id, (select o.id from demo_owner o where o.rn = t.n % o.total), t.title,
  now() + make_interval(mins => t.due_min),
  case when t.done then now() + make_interval(mins => t.due_min) else null end
from demo_tasks t join leads l on l.external_id = 'demo-falcon-' || t.lead_i;

-- Check before it is kept: the demo leads per Dubai day, newest first.
select to_char((l.created_at at time zone 'Asia/Dubai')::date, 'DD Mon') as day, count(*) as leads
from leads l where l.external_id like 'demo-falcon-%'
group by 1, (l.created_at at time zone 'Asia/Dubai')::date order by (l.created_at at time zone 'Asia/Dubai')::date desc;
select (select count(*) from leads where external_id like 'demo-falcon-%') as leads,
       (select count(*) from wa_messages where wa_message_id like 'demo-falcon-%') as messages,
       (select count(*) from tasks t join leads l on l.id = t.lead_id where l.external_id like 'demo-falcon-%') as tasks;
commit;
`;
}

export function falconDemoRemoveSql(): string {
  return `-- Falcon Properties demo data: remove exactly what falcon-demo-apply.sql added (every lead id starts with demo-falcon-).
-- Other leads, chats and tasks of this client are not touched.   Run in psql:   \\i falcon-demo-remove.sql
\\set ON_ERROR_STOP on
begin;
set local role app_system;
select set_config('app.project_id', '', true);
do $$
declare n int;
begin
  select count(*) into n from projects where name = 'Falcon Properties';
  if n <> 1 then raise exception 'Expected exactly one client named Falcon Properties, found %.', n; end if;
  perform set_config('app.project_id', (select id::text from projects where name = 'Falcon Properties'), true);
end $$;

create temp table demo_gone on commit drop as
  select id, contact_id from leads where external_id like 'demo-falcon-%';
grant select on demo_gone to app_system;

delete from tasks where lead_id in (select id from demo_gone);
delete from lead_events where lead_id in (select id from demo_gone);
delete from leads where id in (select id from demo_gone);
-- Their conversations, messages and read marks go with the contact (cascade).
delete from contacts where id in (select contact_id from demo_gone);
-- The demo WhatsApp number, only when this client had none of its own and nothing uses it now.
delete from wa_numbers n
where n.phone_number_id like 'demo-%' and n.phone_e164 = '${DEMO_PHONE}'
  and not exists (select 1 from wa_conversations c where c.number_id = n.id);

select (select count(*) from leads where external_id like 'demo-falcon-%') as demo_leads_left;
commit;
`;
}

type Mode = 'dry' | 'apply' | 'remove';

export async function run(o: {
  mode: Mode;
  project: string;
  now?: Date;
  log?: (s: string) => void;
}) {
  const log = o.log ?? console.log;
  const now = o.now ?? new Date();
  const found = await withSystem(null, (tx) =>
    tx
      .select({ id: projects.id, name: projects.name, timezone: projects.timezone })
      .from(projects)
      .where(eq(projects.name, o.project)),
  );
  if (found.length !== 1) {
    throw new Error(
      `Expected exactly one client named "${o.project}", found ${found.length}. Nothing was changed.`,
    );
  }
  const project = found[0] as (typeof found)[number];
  log(`Client: ${project.name} (${project.id})`);

  return withSystem(project.id, async (tx) => {
    const existing = await tx
      .select({ id: leads.id, contactId: leads.contactId })
      .from(leads)
      .where(and(eq(leads.projectId, project.id), like(leads.externalId, `${PREFIX}%`)));

    if (o.mode === 'remove') {
      const leadIds = existing.map((l) => l.id);
      const contactIds = existing.map((l) => l.contactId);
      if (leadIds.length > 0) {
        await tx.delete(tasks).where(inArray(tasks.leadId, leadIds));
        await tx.delete(leadEvents).where(inArray(leadEvents.leadId, leadIds));
        await tx.delete(leads).where(inArray(leads.id, leadIds));
        // Conversations and messages go with their contact (cascade).
        await tx.delete(contacts).where(inArray(contacts.id, contactIds));
      }
      const demoNumber = await tx
        .select({ id: waNumbers.id })
        .from(waNumbers)
        .where(
          and(
            eq(waNumbers.projectId, project.id),
            eq(waNumbers.phoneE164, DEMO_PHONE),
            like(waNumbers.phoneNumberId, 'demo-%'),
          ),
        );
      for (const n of demoNumber) {
        const used = await tx
          .select({ id: waConversations.id })
          .from(waConversations)
          .where(eq(waConversations.numberId, n.id))
          .limit(1);
        if (used.length === 0) await tx.delete(waNumbers).where(eq(waNumbers.id, n.id));
      }
      log(`Removed ${leadIds.length} demo leads and their chats, events and tasks.`);
      return { removed: leadIds.length };
    }

    const plan = buildFalconDemo(now);
    const withChat = plan.leads.filter((l) => l.chat.length > 0).length;
    const byStatus = Object.fromEntries(
      (['new', 'mql', 'sql', 'not_qualified'] as const).map((s) => [
        s,
        plan.leads.filter((l) => l.status === s).length,
      ]),
    );
    log(
      `Plan: ${plan.leads.length} leads (${JSON.stringify(byStatus)}), ${withChat} with a WhatsApp chat, ${plan.tasks.length} tasks.`,
    );
    if (o.mode === 'dry') {
      log('Dry run: nothing written. Add --apply to write.');
      return { planned: plan.leads.length };
    }
    if (existing.length > 0) {
      throw new Error(
        `${existing.length} demo leads are already there. Run with --remove first. Nothing was changed.`,
      );
    }

    // Who owns leads and marks them: the real active managers, and the client's own user when there is one.
    const managers = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'manager'), eq(users.status, 'active')));
    const clientUser = (
      await tx
        .select({ id: users.id })
        .from(projectMembers)
        .innerJoin(users, eq(users.id, projectMembers.userId))
        .where(
          and(
            eq(projectMembers.projectId, project.id),
            eq(users.role, 'client'),
            eq(users.status, 'active'),
          ),
        )
        .limit(1)
    )[0];
    const stages = await tx
      .select({ id: pipelineStages.id, name: pipelineStages.name })
      .from(pipelineStages)
      .where(eq(pipelineStages.projectId, project.id));
    const stageId = (name: string) => stages.find((s) => s.name === name)?.id ?? null;

    // The chats need a number. Use the client's own when it has one, else a demo number (no token, so the hourly
    // WhatsApp probe skips it).
    let numberId = (
      await tx
        .select({ id: waNumbers.id })
        .from(waNumbers)
        .where(eq(waNumbers.projectId, project.id))
        .limit(1)
    )[0]?.id;
    if (!numberId) {
      const digits = DEMO_PHONE.replace(/\D/g, '');
      const [row] = await tx
        .insert(waNumbers)
        .values({
          projectId: project.id,
          phoneE164: DEMO_PHONE,
          label: 'Leasing',
          phoneNumberId: `demo-${digits}`,
          wabaId: `demo-waba-${digits}`,
          syncState: 'done',
          syncPct: 100,
          onboardedAt: new Date(now.getTime() - 45 * DAY),
        })
        .returning({ id: waNumbers.id });
      numberId = row?.id as string;
    }

    const leadIds: string[] = [];
    for (const [i, l] of plan.leads.entries()) {
      const [contact] = await tx
        .insert(contacts)
        .values({
          projectId: project.id,
          name: l.name,
          phoneE164: l.phoneE164,
          email: l.email,
          createdAt: l.createdAt,
        })
        .returning({ id: contacts.id });
      const ownerId = managers.length > 0 ? (managers[i % managers.length]?.id ?? null) : null;
      const stage =
        l.status === 'sql'
          ? ((['Qualified', 'Visit booked', 'Visit booked', 'Won'] as const)[i % 4] ?? 'Qualified')
          : l.status === 'mql'
            ? 'Contacted'
            : l.status === 'not_qualified'
              ? 'Lost'
              : 'New';
      const firstIn = l.chat.find((m) => m.dir === 'in');
      const firstOut = firstIn && l.chat.find((m) => m.dir === 'out' && m.ts > firstIn.ts);
      const [lead] = await tx
        .insert(leads)
        .values({
          projectId: project.id,
          contactId: contact?.id as string,
          source: l.source,
          externalId: `${PREFIX}${i}`,
          campaign: l.campaign,
          answers: l.answers,
          status: l.status,
          statusSeq: l.status === 'new' ? 0 : 1,
          reason: l.reason,
          stageId: stageId(stage),
          ownerId,
          isTest: false,
          firstReplyAt: firstOut?.ts ?? null,
          createdAt: l.createdAt,
        })
        .returning({ id: leads.id });
      const leadId = lead?.id as string;
      leadIds.push(leadId);

      await tx.insert(leadEvents).values([
        {
          projectId: project.id,
          leadId,
          kind: 'created',
          data: { source: l.source, campaign: l.campaign },
          actorKind: 'system',
          at: l.createdAt,
        },
        ...(ownerId
          ? [
              {
                projectId: project.id,
                leadId,
                kind: 'assigned',
                data: { ownerId, via: 'round_robin' },
                actorKind: 'system' as const,
                at: l.createdAt,
              },
            ]
          : []),
        ...(l.markedAt
          ? [
              {
                projectId: project.id,
                leadId,
                kind: 'status_changed',
                data: { from: 'new', to: l.status, ...(l.reason ? { reason: l.reason } : {}) },
                actorKind: 'client' as const,
                actorId: clientUser?.id ?? null,
                at: l.markedAt,
              },
            ]
          : []),
      ]);

      if (l.chat.length > 0) {
        const lastIn = [...l.chat].reverse().find((m) => m.dir === 'in')?.ts ?? null;
        const lastOut = [...l.chat].reverse().find((m) => m.dir === 'out')?.ts ?? null;
        const [conv] = await tx
          .insert(waConversations)
          .values({
            projectId: project.id,
            numberId: numberId as string,
            contactId: contact?.id as string,
            lastMessageAt: l.chat.at(-1)?.ts ?? null,
            lastInboundAt: lastIn,
            lastOutboundAt: lastOut,
            createdAt: l.createdAt,
          })
          .returning({ id: waConversations.id });
        await tx.insert(waMessages).values(
          l.chat.map((m, k) => ({
            projectId: project.id,
            conversationId: conv?.id as string,
            waMessageId: `${PREFIX}${i}-${k}`,
            direction: m.dir,
            origin: m.dir === 'in' ? ('customer' as const) : ('app' as const),
            text: m.text,
            ts: m.ts,
          })),
        );
        // A chat the agent answered last is read; one still waiting for a reply stays unread, for every manager.
        const lastTs = l.chat.at(-1)?.ts;
        if (lastTs && lastOut && lastIn && lastOut >= lastIn && managers.length > 0) {
          await tx.insert(waConversationReads).values(
            managers.map((m) => ({
              projectId: project.id,
              conversationId: conv?.id as string,
              userId: m.id,
              lastReadAt: lastTs,
            })),
          );
        }
      }
    }

    if (plan.tasks.length > 0) {
      await tx.insert(tasks).values(
        plan.tasks.map((k, n) => ({
          projectId: project.id,
          leadId: leadIds[k.leadIndex] as string,
          assigneeId: managers.length > 0 ? (managers[n % managers.length]?.id ?? null) : null,
          title: k.title,
          dueAt: k.dueAt,
          doneAt: k.done ? k.dueAt : null,
        })),
      );
    }
    log(
      `Added ${plan.leads.length} leads, ${withChat} chats and ${plan.tasks.length} tasks to ${project.name}.`,
    );
    return { added: plan.leads.length };
  });
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      apply: { type: 'boolean', default: false },
      remove: { type: 'boolean', default: false },
      project: { type: 'string', default: 'Falcon Properties' },
      sql: { type: 'boolean', default: false },
      'sql-remove': { type: 'boolean', default: false },
    },
  });
  // The SQL modes only print: no database is opened.
  if (values.sql || values['sql-remove']) {
    process.stdout.write(values.sql ? falconDemoSql(new Date()) : falconDemoRemoveSql());
    process.exit(0);
  }
  try {
    if (values.apply && values.remove) throw new Error('Choose --apply or --remove, not both.');
    await run({
      mode: values.apply ? 'apply' : values.remove ? 'remove' : 'dry',
      project: values.project,
    });
  } catch (err) {
    console.error(err instanceof Error ? err.message : 'failed');
    process.exitCode = 1;
  } finally {
    const { getPool } = await import('./index.ts');
    await getPool().end();
  }
}
