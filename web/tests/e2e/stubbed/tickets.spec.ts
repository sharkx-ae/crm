import { type Browser, expect, type Page, test } from '@playwright/test';
import { FIXTURE } from '../support/fixtures.ts';

// R19 on the stubbed api: a client user raises a ticket, a manager marks it, the client user sees it.
const { lumiere } = FIXTURE.ids;

async function signIn(browser: Browser, email: string, baseURL?: string): Promise<Page> {
  const page = await (await browser.newContext({ baseURL })).newPage();
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(FIXTURE.password);
  await page.locator('form button[type="submit"]').click();
  await page.locator('input[inputmode="numeric"]').first().fill(FIXTURE.code);
  await expect(page).not.toHaveURL(/\/code$/);
  return page;
}

test('raise, mark as resolved, see it resolved', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const client = await signIn(browser, 'client@example.test', baseURL);
  await client.goto(`/p/${lumiere}/overview`);
  await client.getByRole('link', { name: 'Support', exact: true }).first().click();
  await expect(client.getByText('No support tickets yet')).toBeVisible();
  await client.screenshot({ path: 'test-results/screens/tickets-client-empty.png' });
  await client.getByRole('button', { name: 'New ticket' }).click();
  const form = client.getByRole('dialog', { name: 'New ticket' });
  await form.getByLabel('Subject').fill('Leads stopped arriving');
  await form.getByLabel('Message').fill('No leads since Monday.\nMeta says it is connected.');
  await client.screenshot({ path: 'test-results/screens/tickets-client-form.png' });
  await form.getByRole('button', { name: 'Send ticket' }).click();
  await expect(client.getByText('Ticket sent').first()).toBeVisible();
  const own = client.getByRole('row').filter({ hasText: 'Leads stopped arriving' });
  await expect(own).toContainText('Open');

  const staff = await signIn(browser, 'admin@example.test', baseURL);
  await staff.goto('/clients');
  await staff.getByRole('link', { name: 'Support tickets', exact: true }).first().click();
  await expect(staff).toHaveURL(/\/tickets$/);
  await staff.getByRole('link', { name: /Leads stopped arriving/ }).click();
  const drawer = staff.getByRole('dialog', { name: 'Leads stopped arriving' });
  await expect(drawer).toContainText('Meta says it is connected.');
  await staff.screenshot({ path: 'test-results/screens/tickets-staff-drawer.png' });
  await drawer.getByRole('combobox', { name: 'Status' }).click();
  await staff.getByRole('option', { name: 'Resolved' }).click();
  await expect(staff.getByText('Marked as resolved').first()).toBeVisible();
  await expect(drawer).toContainText('Changed by');
  await drawer.getByRole('button', { name: 'Close' }).click();
  await expect(staff.getByRole('tab', { name: /Resolved/ })).toContainText('1');
  await staff.getByRole('tab', { name: /Resolved/ }).click();
  await expect(staff.getByRole('row').filter({ hasText: 'Leads stopped' })).toBeVisible();
  await staff.screenshot({ path: 'test-results/screens/tickets-staff-list.png' });

  await client.reload();
  await expect(own).toContainText('Resolved');
  await own.getByRole('link').click();
  const read = client.getByRole('dialog', { name: 'Leads stopped arriving' });
  await expect(read.getByText(/Status changed/)).toBeVisible();
  await expect(read.getByRole('combobox')).toHaveCount(0);

  // A phone: the page itself never scrolls sideways.
  await client.setViewportSize({ width: 360, height: 740 });
  await client.goto(`/p/${lumiere}/support`);
  await expect(client.getByRole('button', { name: 'New ticket' })).toBeVisible();
  const overflow = await client.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await client.screenshot({ path: 'test-results/screens/tickets-client-360.png' });
});
