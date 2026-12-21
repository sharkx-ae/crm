import { expect, type Page, test } from '@playwright/test';
import { FIXTURE } from '../support/fixtures.ts';

// F12 is hidden. The old settings URL sends staff to the first settings tab. A client still cannot open settings.
const { lumiere } = FIXTURE.ids;

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(FIXTURE.password);
  await page.locator('form button[type="submit"]').click();
  await page.locator('input[inputmode="numeric"]').first().fill(FIXTURE.code);
  await expect(page).not.toHaveURL(/\/code$/);
}

test('staff opening automation lands on client users, with no automation tab', async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, 'admin@example.test');
  await page.goto(`/p/${lumiere}/settings/automation`);
  await expect(page).toHaveURL(new RegExp(`/p/${lumiere}/settings/client-users`));
  await expect(page.getByRole('link', { name: 'Automation' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Client users' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('switch', { name: 'Round-robin assignment' })).toHaveCount(0);

  await page.context().clearCookies();
  await signIn(page, 'client@example.test');
  await page.goto(`/p/${lumiere}/settings/automation`);
  await expect(page.getByRole('heading', { name: 'We could not find that page' })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Round-robin assignment' })).toHaveCount(0);
});
