import { expect, type Page, test } from '@playwright/test';
import { FIXTURE } from '../support/fixtures.ts';

// R11: the Pipeline on a phone (390 px): one column, a stage switcher, and a card moved with the Move to menu.
const { lumiere } = FIXTURE.ids;

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(FIXTURE.password);
  await page.locator('form button[type="submit"]').click();
  await page.locator('input[inputmode="numeric"]').first().fill(FIXTURE.code);
  await expect(page).not.toHaveURL(/\/code$/);
}

test.use({ viewport: { width: 390, height: 800 } });

test('phone: switch stage by chip and move a card with Move to', async ({ page }) => {
  await signIn(page, 'admin@example.test');
  await page.goto(`/p/${lumiere}/pipeline`);

  const switcher = page.getByRole('navigation', { name: 'Stages' });
  await expect(switcher).toBeVisible();
  await expect(switcher.getByRole('button', { name: 'New, 1 lead' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );

  await page.getByRole('button', { name: 'Actions for Layla' }).click();
  await page.getByRole('menuitem', { name: 'Move to Visit' }).click();

  await switcher.getByRole('button', { name: 'Visit, 1 lead' }).click();
  await expect(switcher.getByRole('button', { name: 'Visit, 1 lead' })).toHaveAttribute(
    'aria-current',
    'true',
  );
});

// Runs last: it removes the stub board's only lead.
test('phone: delete a lead from its card, after a confirmation', async ({ page }) => {
  await signIn(page, 'admin@example.test');
  await page.goto(`/p/${lumiere}/pipeline`);

  await page.getByRole('button', { name: 'Delete Layla' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete this lead?' });
  await dialog.getByRole('button', { name: 'Delete lead' }).click();

  await expect(page.getByText('Lead deleted.', { exact: true })).toBeVisible();
  await expect(page.locator('#main').getByText('No leads yet')).toBeVisible();
  await page.reload();
  await expect(page.locator('#main').getByText('No leads yet')).toBeVisible();
});
