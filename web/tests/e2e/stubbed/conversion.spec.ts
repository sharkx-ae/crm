import { expect, type Page, test } from '@playwright/test';
import { FIXTURE } from '../support/fixtures.ts';

// F11a on the stubbed api: SHARKX staff reads the conversion log (a sent, a failed and a skipped row); a client user
// never finds the page.
const { lumiere } = FIXTURE.ids;

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(FIXTURE.password);
  await page.locator('form button[type="submit"]').click();
  await page.locator('input[inputmode="numeric"]').first().fill(FIXTURE.code);
  await expect(page).not.toHaveURL(/\/code$/);
}

test('staff sees the log with a sent, a failed and a skipped row; the client does not find it', async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await signIn(page, 'admin@example.test');
  await page.goto(`/p/${lumiere}/settings/conversion`);
  await expect(page.getByRole('link', { name: 'Conversion feedback' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const table = page.getByRole('table', { name: 'Conversion events' });
  const body = table.locator('tbody');
  await expect(table.getByRole('row')).toHaveCount(4); // header + 3
  await expect(body.getByText('Sent', { exact: true })).toBeVisible();
  await expect(body.getByText('Failed', { exact: true })).toBeVisible();
  await expect(body.getByText('Skipped', { exact: true })).toBeVisible();
  await expect(table.getByText('Meta refused it (http_400_code_100)')).toBeVisible();
  await expect(table.getByText('No Meta dataset set up')).toBeVisible();
  // Read-only: nothing to press in the table.
  await expect(table.getByRole('button')).toHaveCount(0);

  // The state filter is a link; the URL is the state.
  await page
    .getByRole('navigation', { name: 'Filter by state' })
    .getByRole('link', { name: 'Failed' })
    .click();
  await expect(page).toHaveURL(/state=failed/);
  await expect(page.getByRole('table', { name: 'Conversion events' }).getByRole('row')).toHaveCount(
    2,
  );

  // A client user: not found, and no log.
  await context.clearCookies();
  await signIn(page, 'client@example.test');
  await page.goto(`/p/${lumiere}/settings/conversion`);
  await expect(page.getByRole('heading', { name: 'We could not find that page' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Conversion events' })).toHaveCount(0);
});
