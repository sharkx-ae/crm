import { expect, type Page, test } from '@playwright/test';
import { FIXTURE } from '../support/fixtures.ts';

// F13b on the stubbed api: both tables, the range control, the empty client, and a client user kept to its own client.
const { lumiere, pearl } = FIXTURE.ids;

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(FIXTURE.password);
  await page.locator('form button[type="submit"]').click();
  await page.locator('input[inputmode="numeric"]').first().fill(FIXTURE.code);
  await expect(page).not.toHaveURL(/\/code$/);
}

test('staff: both tables, and 7 days changes the figures', async ({ page }) => {
  await signIn(page, 'admin@example.test');
  await page.goto(`/p/${lumiere}/reports`);
  const main = page.locator('main');
  await expect(main.getByRole('tab', { name: '7 days' })).toBeVisible();
  await expect(main.getByRole('tab', { name: '30 days' })).toHaveAttribute('aria-selected', 'true');
  await expect(main.getByRole('tab', { name: '90 days' })).toBeVisible();
  await expect(main.getByRole('tab', { name: '15 days' })).toBeVisible();
  await expect(main.getByRole('tab', { name: 'Custom' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'What stands out' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Leads per day' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'When leads arrive' })).toBeVisible();
  await expect(main.getByLabel('From')).toHaveCount(0);
  await main.getByRole('tab', { name: 'Custom' }).click();
  await expect(main.getByLabel('From')).toBeVisible();
  await main.getByRole('tab', { name: '30 days' }).click();
  await expect(main.getByRole('heading', { name: 'By source' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'By campaign' })).toBeVisible();

  const source = main.getByRole('table', { name: 'Lead quality by source' });
  const campaign = main.getByRole('table', { name: 'Lead quality by campaign' });
  await expect(source.getByText('Meta Lead Ads')).toBeVisible();
  await expect(source.getByText('14', { exact: true })).toBeVisible();
  await expect(campaign.getByText('Lip Filler')).toBeVisible();
  await expect(campaign.getByText('(no campaign)')).toBeVisible();
  await expect(main.getByText('42.9%').first()).toBeVisible();

  await main.getByRole('tab', { name: '7 days' }).click();
  await expect(page).toHaveURL(/range=7/);
  await expect(source.getByText('2', { exact: true })).toBeVisible();
  await expect(source.getByText('14', { exact: true })).toHaveCount(0);
  await expect(main.getByText('No leads in the last 7 days.')).toHaveCount(0);

  await expect(main.getByText('Cost per SQL')).toHaveCount(0);
  await expect(main.getByText('Won')).toHaveCount(0);
  await expect(main.getByRole('columnheader', { name: 'Owner' })).toHaveCount(0);
  await expect(main.getByRole('button', { name: /export|csv/i })).toHaveCount(0);
  await expect(main.locator('button.bg-spectrum, a.bg-spectrum')).toHaveCount(0);
});

test('staff: a client without leads shows the empty state and no tables', async ({ page }) => {
  await signIn(page, 'admin@example.test');
  await page.goto(`/p/${pearl}/reports`);
  const main = page.locator('main');
  await expect(main.getByText('No leads in the last 30 days.')).toBeVisible();
  await expect(main.getByRole('table')).toHaveCount(0);
});

test("client: own reports render; another client's reports are not found", async ({ page }) => {
  await signIn(page, 'client@example.test');
  await page.goto(`/p/${lumiere}/reports`);
  const main = page.locator('main');
  await expect(main.getByRole('heading', { name: 'By source' })).toBeVisible();
  await expect(main.getByRole('columnheader', { name: 'Owner' })).toHaveCount(0);
  await expect(main.getByText('Cost per SQL')).toHaveCount(0);

  await page.goto(`/p/${pearl}/reports`);
  await expect(page.getByRole('heading', { name: 'We could not find that page' })).toBeVisible();
});
