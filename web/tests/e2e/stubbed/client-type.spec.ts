import { expect, type Page, test } from '@playwright/test';
import { FIXTURE } from '../support/fixtures.ts';

// R16 on the stubbed api: Settings → Client type switches Contacts between people and companies, and back.
const { lumiere } = FIXTURE.ids;

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(FIXTURE.password);
  await page.locator('form button[type="submit"]').click();
  await page.locator('input[inputmode="numeric"]').first().fill(FIXTURE.code);
  await expect(page).not.toHaveURL(/\/code$/);
}

async function choose(page: Page, option: RegExp) {
  await page.goto(`/p/${lumiere}/settings/client-type`);
  await page.getByRole('combobox', { name: 'Type' }).click();
  await page.getByRole('option', { name: option }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Client type saved').first()).toBeVisible();
}

test('staff: B2B shows a company as one contact, B2C splits it again', async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, 'admin@example.test');
  await choose(page, /B2B/);
  await page.screenshot({ path: 'test-results/screens/r16-client-type.png' });

  await page.goto(`/p/${lumiere}/contacts`);
  const company = page
    .getByRole('row')
    .filter({ hasText: /\d+ people/ })
    .first();
  await expect(company).toBeVisible();
  await page.screenshot({ path: 'test-results/screens/r16-contacts-b2b.png' });
  await company.getByRole('link').click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByText('Company profile')).toBeVisible();
  await expect(drawer.getByRole('heading', { name: /^People \(\d+\)/ })).toBeVisible();
  await page.screenshot({ path: 'test-results/screens/r16-company-drawer.png' });

  await choose(page, /B2C/);
  await page.goto(`/p/${lumiere}/contacts`);
  await expect(page.getByRole('table', { name: 'Contacts' })).toBeVisible();
  await expect(page.getByText(/^\d+ people$/)).toHaveCount(0);
});
