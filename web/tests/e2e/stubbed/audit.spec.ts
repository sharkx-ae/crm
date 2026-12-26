import { expect, type Page, test } from '@playwright/test';
import { FIXTURE } from '../support/fixtures.ts';

// F1e on the stubbed api: the super admin filters and pages the audit log. Anyone else gets the not-found page.

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(FIXTURE.password);
  await page.locator('form button[type="submit"]').click();
  await page.locator('input[inputmode="numeric"]').first().fill(FIXTURE.code);
  await expect(page).not.toHaveURL(/\/code$/);
}

/** Opens a Select by its accessible name and picks an option by its label. */
async function choose(page: Page, name: string, option: string) {
  await page.getByRole('combobox', { name }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

test('super admin filters the audit log and opens the older page', async ({ page }) => {
  await signIn(page, 'admin@example.test');
  await page.goto('/audit');

  await expect(page.getByRole('link', { name: 'Audit log' })).toBeVisible();
  const table = page.getByRole('table', { name: 'Audit log' });
  await expect(table).toBeVisible();
  await expect(table).toContainText('GST');
  await expect(table.getByText('System', { exact: true }).first()).toBeVisible();
  await expect(table.getByText('Client user (Lina Haddad, Lumière Aesthetics)')).toBeVisible();
  await expect(table.getByText('Created a lead')).toBeVisible();
  await expect(table).not.toContainText('Asked for Sara');
  await expect(table).not.toContainText('ds_998877');
  await expect(table).not.toContainText('Completed a task');
  // The row's meta is on the first page. It must not ride along in the document, only stay off the table.
  const html = await page.content();
  expect(html).not.toContain('Asked for Sara');
  expect(html).not.toContain('ds_998877');

  await page.getByRole('link', { name: 'Older' }).click();
  await expect(page).toHaveURL(/cursor=/);
  await expect(table.getByText('Completed a task')).toBeVisible();
  await expect(table).not.toContainText('Created a lead');

  await choose(page, 'User', 'Rami Haddad');
  await expect(page).toHaveURL(/userId=/);
  await choose(page, 'Action', 'Created a lead');
  await expect(page).toHaveURL(/action=lead\.created/);
  await choose(page, 'Client', 'Lumière Aesthetics');
  await expect(page).toHaveURL(/projectId=/);
  await page.getByLabel('From').fill('2026-02-05');
  await expect(page).toHaveURL(/from=2026-02-05/);
  await page.getByLabel('To', { exact: true }).fill('2026-02-05');
  await expect(page).toHaveURL(/to=2026-02-05/);

  await expect(page).not.toHaveURL(/cursor=/);
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table.getByRole('cell', { name: 'Rami Haddad' })).toBeVisible();
  await expect(table.getByRole('cell', { name: 'Created a lead' })).toBeVisible();
  await expect(table.getByRole('cell', { name: 'Lumière Aesthetics' })).toBeVisible();
  await expect(table).not.toContainText('System');
  await expect(table).not.toContainText('Asked for Sara');
  await expect(table).not.toContainText('ds_998877');
});

test('a manager and a client user cannot open the audit log', async ({ page }) => {
  await signIn(page, 'manager-fr@example.test');
  await expect(page.getByRole('link', { name: 'Audit log' })).toHaveCount(0);
  await page.goto('/audit');
  await expect(page.getByRole('heading', { name: 'We could not find that page' })).toBeVisible();

  await page.context().clearCookies();
  await signIn(page, 'client@example.test');
  await expect(page.getByRole('link', { name: 'Audit log' })).toHaveCount(0);
  await page.goto('/audit');
  await expect(page.getByRole('heading', { name: 'We could not find that page' })).toBeVisible();
});
