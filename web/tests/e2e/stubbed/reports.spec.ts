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

test('staff: charts, the dimension table and the range control', async ({ page }) => {
  await signIn(page, 'admin@example.test');
  await page.goto(`/p/${lumiere}/reports`);
  const main = page.locator('main');
  await expect(main.getByRole('tab', { name: '7 days' })).toBeVisible();
  await expect(main.getByRole('tab', { name: '30 days' })).toHaveAttribute('aria-selected', 'true');
  await expect(main.getByRole('tab', { name: '90 days' })).toBeVisible();
  await expect(main.getByRole('tab', { name: '15 days' })).toBeVisible();
  await expect(main.getByRole('tab', { name: 'Custom' })).toBeVisible();
  // "What stands out" is gone; its content is in the tiles, the tables and the charts.
  await expect(main.getByRole('heading', { name: 'What stands out' })).toHaveCount(0);
  await expect(main.getByRole('heading', { name: 'Leads per day' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Status funnel' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'When leads arrive' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Leads by weekday' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Response time' })).toBeVisible();
  await expect(main.getByLabel('From')).toHaveCount(0);
  await main.getByRole('tab', { name: 'Custom' }).click();
  await expect(main.getByLabel('From')).toBeVisible();
  await expect(main.getByText('Choose both dates.')).toBeVisible();
  await main.getByRole('tab', { name: '30 days' }).click();

  // One panel, four ways to cut it; staff also get Owner.
  await expect(main.getByRole('heading', { name: 'Breakdown' })).toBeVisible();
  for (const name of ['Source', 'Campaign', 'Owner', 'Status']) {
    await expect(main.getByRole('tab', { name })).toBeVisible();
  }
  const source = main.getByRole('table', { name: 'Lead quality by source' });
  await expect(source.getByText('Meta')).toBeVisible();
  await expect(source.getByRole('columnheader', { name: /Median first reply/ })).toBeVisible();
  await expect(source.getByRole('columnheader', { name: /Change/ })).toBeVisible();
  await main.getByRole('tab', { name: 'Campaign' }).click();
  const campaign = main.getByRole('table', { name: 'Lead quality by campaign' });
  await expect(campaign.getByText('Lip Filler')).toBeVisible();
  await expect(campaign.getByText('(no campaign)')).toBeVisible();
  await main.getByRole('tab', { name: 'Source' }).click();
  await source.getByRole('button', { name: 'Sort by Leads' }).click();
  await expect(source.getByRole('columnheader', { name: /Leads/ })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );

  await main.getByRole('tab', { name: '7 days' }).click();
  await expect(page).toHaveURL(/range=7/);
  await expect(main.getByText('No leads in the last 7 days.')).toHaveCount(0);

  await expect(main.getByText('Cost per SQL')).toHaveCount(0);
  await expect(main.getByText('Won')).toHaveCount(0);
  // Export is the one Spectrum button.
  await expect(main.getByRole('button', { name: 'Export' })).toBeVisible();
  await expect(main.locator('button.bg-spectrum, a.bg-spectrum')).toHaveCount(1);
});

test('phone: filters in a drawer, rows as cards, no sideways scroll, and a clean print view', async ({
  page,
}) => {
  await signIn(page, 'admin@example.test');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/p/${lumiere}/reports`);
  const main = page.locator('main');
  await expect(main.getByRole('button', { name: /^Filters/ })).toBeVisible();
  await expect(main.getByRole('combobox', { name: 'Platform' })).toBeHidden();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  await main.getByRole('tab', { name: '7 days' }).click();
  await expect(page).toHaveURL(/range=7/);
  await main.getByRole('tab', { name: 'Campaign' }).click();
  await expect(main.getByRole('list', { name: 'Lead quality by campaign' })).toBeVisible();

  await main.getByRole('button', { name: /^Filters/ }).click();
  await expect(page.getByRole('dialog').getByRole('combobox', { name: 'Platform' })).toBeVisible();
  await page.keyboard.press('Escape');

  await main.getByRole('button', { name: 'Export' }).click();
  await expect(page.getByRole('menuitem', { name: 'Download PDF' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Download CSV' })).toBeVisible();
  await page.keyboard.press('Escape');

  // The print view: no app chrome, the report's own header, and the tables in full.
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('aside#sx-rail')).toBeHidden();
  await expect(page.locator('main header[data-print-header]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export' })).toBeHidden();
  await expect(page.getByRole('table', { name: 'Lead quality by owner' })).toBeVisible();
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
  await expect(main.getByRole('heading', { name: 'Breakdown' })).toBeVisible();
  // A client never sees Owner: not as a tab, not as a column, not in the printed tables.
  await expect(main.getByRole('tab', { name: 'Owner' })).toHaveCount(0);
  await expect(main.getByRole('columnheader', { name: 'Owner' })).toHaveCount(0);
  await expect(page.getByRole('table', { name: 'Lead quality by owner' })).toHaveCount(0);
  await expect(main.getByText('Cost per SQL')).toHaveCount(0);

  await page.goto(`/p/${pearl}/reports`);
  await expect(page.getByRole('heading', { name: 'We could not find that page' })).toBeVisible();
});
