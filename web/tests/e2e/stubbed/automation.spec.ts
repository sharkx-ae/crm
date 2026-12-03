import { expect, type Page, test } from '@playwright/test';
import { FIXTURE } from '../support/fixtures.ts';

// F12 on the stubbed api: staff saves the round-robin switch and the reply window; a client cannot open the page.
const { lumiere } = FIXTURE.ids;

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(FIXTURE.password);
  await page.locator('form button[type="submit"]').click();
  await page.locator('input[inputmode="numeric"]').first().fill(FIXTURE.code);
  await expect(page).not.toHaveURL(/\/code$/);
}

test('staff turns round-robin off, sets 30, and sees it after reload; a client gets not-found', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page, 'admin@example.test');
  await page.goto(`/p/${lumiere}/settings/automation`);
  await expect(page.getByRole('link', { name: 'Automation' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const toggle = page.getByRole('switch', { name: 'Round-robin assignment' });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await page.getByLabel('First reply window (minutes)').fill('30');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Automation saved').first()).toBeVisible();

  await page.reload();
  await expect(page.getByRole('switch', { name: 'Round-robin assignment' })).not.toBeChecked();
  await expect(page.getByLabel('First reply window (minutes)')).toHaveValue('30');

  await page.context().clearCookies();
  await signIn(page, 'client@example.test');
  await page.goto(`/p/${lumiere}/settings/automation`);
  await expect(page.getByRole('heading', { name: 'We could not find that page' })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Round-robin assignment' })).toHaveCount(0);
});
