import { expect, type Page, test } from '@playwright/test';
import { FIXTURE } from '../support/fixtures.ts';

// F2c (Arabic) is parked. This covers the two client screens once with the direction forced,
// so a physical-direction style shows up as overflow before the translations exist.

const lumiere = FIXTURE.ids.lumiere;

async function signIn(page: Page) {
  await page.goto('/login');
  await page.locator('#email').fill('client@example.test');
  await page.locator('#password').fill(FIXTURE.password);
  await page.locator('form button[type="submit"]').click();
  await page.locator('input[inputmode="numeric"]').first().fill(FIXTURE.code);
  await expect(page).not.toHaveURL(/\/code$/);
}

async function forceRtl(page: Page) {
  await page.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'));
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test('client Leads and Overview stay on screen when direction is forced right to left', async ({
  page,
}) => {
  await signIn(page);
  await page.goto(`/p/${lumiere}/leads`);
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await forceRtl(page);
  await page.goto(`/p/${lumiere}/overview`);
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await forceRtl(page);
});
