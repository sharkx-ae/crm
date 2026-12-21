import { execFileSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { seedPassword, signInReal } from './support/real.ts';

// F15b on a scratch database (E2E_DATABASE_URL). Never the dev database "sharkx".
// Five flows, each with its own data. Arabic (flow 6) is parked; RTL is the stubbed spec.

const password = seedPassword();
const dbUrl = process.env.E2E_DATABASE_URL;
test.skip(!password || !dbUrl, 'needs E2E_DATABASE_URL and SEED_PASSWORD on the scratch database');
test.describe.configure({ mode: 'serial' });

const API = 'http://localhost:4100';
const META_SECRET = 'e2e-meta-secret-not-real';
const tag = randomUUID().slice(0, 8);
const leadName = `E2E Lead ${tag}`;
const clinic = `E2E Clinic ${tag}`;
const chatName = `E2E Chat ${tag}`;
const phone = `+97150${tag.replace(/\D/g, '').padEnd(7, '1').slice(0, 7)}`;
let lumiereId = '';

function scratchName(): string {
  const name = new URL(dbUrl as string).pathname.replace(/^\//, '');
  if (name === 'sharkx' || name === 'sharkx_test') {
    throw new Error(`refusing to run smoke flows against ${name}`);
  }
  return name;
}

function psql(sql: string): string {
  const container = execFileSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8' })
    .split(/\r?\n/)
    .find((line) => line.includes('postgres'));
  if (!container) throw new Error('the Postgres container is not running');
  return execFileSync(
    'docker',
    [
      'exec',
      '-i',
      container,
      'psql',
      '-U',
      'sharkx',
      '-d',
      scratchName(),
      '-v',
      'ON_ERROR_STOP=1',
      '-t',
      '-A',
      '-c',
      sql,
    ],
    { encoding: 'utf8' },
  ).trim();
}

function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

async function projectId(page: Page, name: string): Promise<string> {
  const href = await page.getByRole('link', { name: `Open ${name}` }).getAttribute('href');
  const id = /\/p\/([0-9a-f-]{36})\//.exec(href ?? '')?.[1];
  if (!id) throw new Error(`no link to ${name}`);
  return id;
}

// One browser for the file: a fresh context per test would sign the same person in five times
// and trip the login limit (5 per 15 minutes). Each person still signs in once, with a code from the mail.
let shared: Page;

test.beforeAll(async ({ browser }) => {
  shared = await browser.newPage();
});

test.afterAll(async () => {
  await shared.close();
});

test('password and emailed code sign-in lands on the clients home', async () => {
  test.setTimeout(60_000);
  await signInReal(shared, 'aisha.rahman@sharkx.ae', password as string);
  await expect(shared).toHaveURL(/\/clients$/);
  await expect(shared.getByRole('link', { name: 'Open Lumière Aesthetics' })).toBeVisible({
    timeout: 20_000,
  });
});

test('a website fixture lead shows in Leads within 10s and is already assigned', async () => {
  test.setTimeout(60_000);
  const page = shared;
  const lumiere = await projectId(page, 'Lumière Aesthetics');
  lumiereId = lumiere;
  const integration = psql(
    `select id from integrations where project_id = ${sqlString(lumiere)} and platform = 'website' limit 1`,
  );
  // The public form route only forwards a key of 20 to 80 characters, and always answers 204.
  const key = `e2e${tag}formkey000000`;
  psql(
    `insert into lead_forms (project_id, integration_id, external_form_id, name, mapping, origins)
     values (${sqlString(lumiere)}, ${sqlString(integration)}, ${sqlString(key)}, 'Website',
       '{"name":"name","phone":"phone","email":"email"}'::jsonb,
       ARRAY['http://localhost:3100'])`,
  );
  const posted = await page.request.post(`/api/forms/${key}`, {
    headers: { origin: 'http://localhost:3100' },
    data: { name: leadName, phone, email: `e2e-${tag}@example.test` },
  });
  expect(posted.status()).toBe(204);

  await page.goto(`/p/${lumiere}/leads`);
  await page.getByLabel('Search leads').fill(leadName);
  const row = page.getByRole('row', { name: new RegExp(leadName) });
  await expect(row).toBeVisible({ timeout: 10_000 });
  await expect(row).not.toContainText('Unassigned');
});

test('a signed WhatsApp fixture message appears in the inbox', async () => {
  test.setTimeout(90_000);
  const page = shared;
  const lumiere = lumiereId;
  const number = psql(
    `select phone_number_id || '|' || waba_id from wa_numbers where project_id = ${sqlString(lumiere)} and phone_number_id = '7971504127781'`,
  );
  const customer = `97150${tag.replace(/\D/g, '').padEnd(7, '2').slice(0, 7)}`;
  const [phoneNumberId, wabaId] = number.split('|');
  const raw = JSON.parse(
    readFileSync(
      new URL('../../../api/tests/fixtures/whatsapp/webhooks/messages-text.json', import.meta.url),
      'utf8',
    ),
  ) as {
    entry: {
      id: string;
      changes: {
        value: {
          metadata: { phone_number_id: string };
          contacts: { wa_id: string; profile: { name: string } }[];
          messages: { from: string; id: string; timestamp: string; text: { body: string } }[];
        };
      }[];
    }[];
  };
  const entry = raw.entry[0];
  if (!entry) throw new Error('fixture has no entry');
  entry.id = wabaId ?? '';
  const change = entry.changes[0];
  if (!change) throw new Error('fixture has no change');
  const contact = change.value.contacts[0];
  const message = change.value.messages[0];
  if (!contact || !message) throw new Error('fixture has no message');
  change.value.metadata.phone_number_id = phoneNumberId ?? '';
  contact.profile.name = chatName;
  contact.wa_id = customer;
  message.from = customer;
  message.id = `wamid.E2E${tag}`;
  message.timestamp = String(Math.floor(Date.now() / 1000));
  message.text.body = `Hello ${tag}`;
  const body = JSON.stringify(raw);
  const sig = createHmac('sha256', META_SECRET).update(body).digest('hex');
  const delivered = await fetch(`${API}/webhooks/meta`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${sig}` },
    body,
  });
  expect(delivered.status).toBe(200);

  await expect(async () => {
    await page.goto(`/p/${lumiere}/inbox`);
    await page.getByLabel('Search chats').fill(chatName);
    await expect(page.getByText(chatName, { exact: true })).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 40_000 });
});

test('a client user marks that lead SQL and the conversion outbox queues it', async () => {
  test.setTimeout(60_000);
  const page = shared;
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signInReal(page, 'lina.haddad@sharkx.ae', password as string);
  await expect(page).toHaveURL(/\/overview$/);
  await page.getByRole('link', { name: 'Leads' }).click();
  await page.getByLabel('Search leads').fill(leadName);
  const row = page.getByRole('row', { name: new RegExp(leadName) });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: `Mark ${leadName} as SQL` }).click();
  await expect(page.getByText(`Marked ${leadName} as SQL.`).first()).toBeVisible();
  const queued = psql(
    `select count(*) from conversion_events e
     join leads l on l.id = e.lead_id
     join contacts c on c.id = l.contact_id
     where c.name = ${sqlString(leadName)} and e.state in ('pending', 'skipped')`,
  );
  expect(Number(queued)).toBeGreaterThan(0);
});

test('creating a client gives it the default pipeline', async () => {
  test.setTimeout(60_000);
  const page = shared;
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signInReal(page, 'e2e-admin@sharkx.test', password as string);
  await page.getByRole('button', { name: 'New client project' }).click();
  const dialog = page.getByRole('dialog', { name: 'New client project' });
  await dialog.getByLabel('Client project name').fill(clinic);
  await dialog.getByLabel('Industry').fill('Clinic');
  await dialog.getByLabel("First client user's email (optional)").fill(`owner-${tag}@example.test`);
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await page.getByRole('link', { name: 'Pipeline' }).click();
  for (const stage of ['New', 'Contacted', 'Qualified', 'Visit booked', 'Won', 'Lost']) {
    await expect(page.getByRole('heading', { name: stage, exact: true })).toBeVisible();
  }
});
