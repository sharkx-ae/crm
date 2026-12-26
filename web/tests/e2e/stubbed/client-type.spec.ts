import { expect, type Page, test } from '@playwright/test';
import { FIXTURE } from '../support/fixtures.ts';

// R16 on the stubbed api: Settings → Client type switches Contacts between people and companies, and back.
// R18: in a company's profile each person is one card with their leads, edited in place.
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
  const card = drawer.getByRole('article', { name: 'Person 5', exact: true });
  await page.screenshot({ path: 'test-results/screens/r18-cards.png' });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'yan-light';
  });
  await page.screenshot({ path: 'test-results/screens/r18-cards-light.png' });
  await page.setViewportSize({ width: 360, height: 780 });
  await page.screenshot({ path: 'test-results/screens/r18-cards-360.png' });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'yan-dark';
  });
  await card.scrollIntoViewIfNeeded();
  await expect(card.getByRole('link', { name: /Open lead/ })).toBeVisible();
  await card.getByRole('button', { name: 'Edit Person 5' }).click();
  await expect(card.getByLabel('Services')).toHaveValue('');
  await card.getByLabel('Services').fill('Office cleaning');
  await card.getByLabel('Product').fill('Gold package');
  await card.getByLabel('Appointment time').fill('2026-12-30T09:30');
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/screens/r18-edit.png' });
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByText('Services: Office cleaning')).toBeVisible();
  await expect(card.getByText('30 Dec 2026, 09:30')).toBeVisible();
  await page.screenshot({ path: 'test-results/screens/r16-company-drawer.png' });
  await card.getByRole('link', { name: /Open lead/ }).click();
  await expect(page).toHaveURL(/\/leads\?lead=/);
  await expect(page.getByRole('dialog').getByText('Gold package')).toBeVisible();

  await choose(page, /B2C/);
  await page.goto(`/p/${lumiere}/contacts`);
  await expect(page.getByRole('table', { name: 'Contacts' })).toBeVisible();
  await expect(page.getByText(/^\d+ people$/)).toHaveCount(0);

  // R18: a person can be deleted from the list; it asks first.
  await page.getByRole('button', { name: 'Delete Sara Al Noor' }).click();
  await expect(page.getByRole('dialog', { name: 'Delete this contact?' })).toBeVisible();
  await page.screenshot({ path: 'test-results/screens/r18-delete.png' });
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('link', { name: 'Open Sara Al Noor' })).toBeVisible();
});
