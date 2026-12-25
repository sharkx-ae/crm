import { expect, type Page, test } from '@playwright/test';
import { FIXTURE } from '../support/fixtures.ts';

// F8b on the stubbed api: create a task from a lead's drawer, see it in the Tasks list, mark it done.
const { lumiere } = FIXTURE.ids;

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(FIXTURE.password);
  await page.locator('form button[type="submit"]').click();
  await page.locator('input[inputmode="numeric"]').first().fill(FIXTURE.code);
  await expect(page).not.toHaveURL(/\/code$/);
}

test('staff: task from a lead, in the Tasks list, marked done', async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, 'admin@example.test');
  await page.goto(`/p/${lumiere}/leads`);
  await page.getByRole('link', { name: 'Open Sara Al Noor' }).click();

  const drawer = page.getByRole('dialog').first();
  await expect(drawer.getByRole('heading', { name: 'Tasks' })).toBeVisible();
  await drawer.getByRole('button', { name: 'Add task' }).click();

  const form = page.getByRole('dialog', { name: 'New task' });
  await form.getByLabel('Task').fill('Call Sara about the consultation');
  await form.getByRole('combobox', { name: 'Assignee' }).click();
  await page.getByRole('option', { name: 'Rami Haddad', exact: true }).click();
  await form.getByLabel('Due date').fill('2030-01-01');
  await form.getByLabel('Due time').fill('09:30');
  await form.getByRole('button', { name: 'Create task' }).click();
  await expect(page.getByText('Task created').first()).toBeVisible();
  await expect(drawer.getByText('Call Sara about the consultation')).toBeVisible();

  await page.goto(`/p/${lumiere}/tasks`);
  const table = page.getByRole('table', { name: 'Tasks' });
  const row = table.getByRole('row').filter({ hasText: 'Call Sara about the consultation' });
  await expect(row).toContainText('Sara Al Noor');
  await expect(row).toContainText('Rami Haddad');
  // Edit the due time and title, then finish it.
  await row.getByRole('button', { name: /Edit:/ }).click();
  const edit = page.getByRole('dialog', { name: 'Edit task' });
  await expect(edit.getByLabel('Due date')).toHaveValue('2030-01-01');
  await expect(edit.getByLabel('Due time')).toHaveValue('09:30');
  await edit.getByLabel('Due date').fill('2030-02-02');
  await edit.getByLabel('Due time').fill('10:00');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Task updated').first()).toBeVisible();
  await expect(row).toContainText('2 Feb 2030');
  await row.getByRole('button', { name: /Mark done/ }).click();
  await expect(page.getByText('Task marked done').first()).toBeVisible();
  await expect(page.getByText('Call Sara about the consultation')).toHaveCount(0);

  await page.getByRole('tab', { name: 'Done' }).click();
  await expect(page).toHaveURL(/status=done/);
  await expect(page.getByText('Call Sara about the consultation')).toBeVisible();
});

test('a client user has Tasks: creates one for its only user and marks it done (R16)', async ({
  page,
}) => {
  await signIn(page, 'client@example.test');
  await page.goto(`/p/${lumiere}/overview`);
  await page.getByRole('link', { name: 'Tasks', exact: true }).first().click();
  await expect(page).toHaveURL(/\/tasks$/);
  await page.getByRole('button', { name: 'New task' }).click();
  const form = page.getByRole('dialog', { name: 'New task' });
  await form.getByLabel('Task').fill('Send the price list');
  // The project has one active user, so the form starts with them.
  await expect(form.getByRole('combobox', { name: 'Assignee' })).toContainText('Rami Haddad');
  await form.getByLabel('Due date').fill('2030-01-01');
  await form.getByRole('button', { name: 'Create task' }).click();
  const row = page.getByRole('row').filter({ hasText: 'Send the price list' });
  await expect(row).toContainText('Rami Haddad');
  await row.getByRole('button', { name: /Mark done/ }).click();
  await expect(page.getByText('Send the price list')).toHaveCount(0);
});
