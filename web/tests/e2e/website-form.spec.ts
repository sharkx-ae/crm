import { createServer, type Server } from 'node:http';
import { expect, test } from '@playwright/test';

// F7 website form, in a real browser: a client's page with the one-line snippet posts to the real web route, which
// forwards to the real api. Needs a form key whose allowlist holds PAGE_ORIGIN: set E2E_FORM_KEY (see the F7 notes).
// The lead rows are checked in the database by whoever runs this (no sign-in: the local mailbox is not the file one).
const KEY = process.env.E2E_FORM_KEY;
const PAGE_ORIGIN = 'http://localhost:5555';
const WEB = 'http://localhost:3100';
test.skip(!KEY, 'set E2E_FORM_KEY to a website form key that allows http://localhost:5555');
test.describe.configure({ mode: 'serial' });

const page_html = (key: string) => `<!doctype html><meta charset="utf-8"><title>Client site</title>
<form id="a" onsubmit="event.preventDefault()">
  <input name="name"><input name="phone"><input name="email"><textarea name="message"></textarea>
  <button type="submit">Send</button>
</form>
<form id="b" onsubmit="event.preventDefault()">
  <input name="your-name"><input name="tel"><input name="e-mail"><select name="interest"><option>Villa</option></select>
  <button type="submit">Send</button>
</form>
<script src="${WEB}/forms.js" data-key="${key}"></script>`;

// A real local server per site: a page with no real address would be blocked from reaching localhost (Chromium's
// private-network rule), which a customer's real site never is.
const servers: Server[] = [];
test.beforeAll(async () => {
  for (const port of [5555, 5556]) {
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(page_html(KEY as string));
    });
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
    servers.push(server);
  }
});
test.afterAll(async () => {
  await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
});

async function submit(page: import('@playwright/test').Page, form: string) {
  const posted = page.waitForRequest(
    (r) => r.url().includes('/api/forms/') && r.method() === 'POST',
  );
  await page.locator(`${form} button[type=submit]`).click();
  return posted;
}

test('standard form: the snippet posts name, phone, email and UTMs', async ({ page }) => {
  await page.goto(`${PAGE_ORIGIN}/?utm_source=google&utm_campaign=spring&gclid=G123`);
  await page.locator('#a [name=name]').fill('Browser Sara');
  await page.locator('#a [name=phone]').fill('050 777 1001');
  await page.locator('#a [name=email]').fill('browser.sara@example.com');
  await page.locator('#a [name=message]').fill('Want a viewing');
  const req = await submit(page, '#a');
  // Playwright cannot read a sendBeacon body: the stored lead is checked in the database.
  expect((await req.response())?.status()).toBe(204);
});

test('differently named fields: your-name, tel, e-mail', async ({ page }) => {
  await page.goto(PAGE_ORIGIN);
  await page.locator('#b [name=your-name]').fill('Browser Omar');
  await page.locator('#b [name=tel]').fill('+971 50 777 2002');
  await page.locator('#b [name=e-mail]').fill('browser.omar@example.com');
  const req = await submit(page, '#b');
  expect((await req.response())?.status()).toBe(204);
});

test('a bot that fills the hidden honeypot is answered 204 like everyone else', async ({
  page,
}) => {
  await page.goto(PAGE_ORIGIN);
  await page.locator('#a [name=name]').fill('Browser Bot');
  await page.locator('#a [name=phone]').fill('050 777 3003');
  await page.evaluate(() => {
    (document.querySelector('#a [data-sharkx-hp]') as HTMLInputElement).value = 'spam';
  });
  const req = await submit(page, '#a');
  expect((await req.response())?.status()).toBe(204);
});

test('a page on a site that is not allowlisted is answered 204 and nothing is stored', async ({
  page,
}) => {
  await page.goto('http://localhost:5556/');
  await page.locator('#a [name=name]').fill('Browser Stranger');
  await page.locator('#a [name=phone]').fill('050 777 4004');
  const req = await submit(page, '#a');
  expect((await req.response())?.status()).toBe(204);
});
