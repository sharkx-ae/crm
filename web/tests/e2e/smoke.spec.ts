import { expect, test } from '@playwright/test';
import { localeEnabled } from './support/locales.ts';

test('home is public and leads to sign in', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { level: 1, name: 'SHARKX CRM' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Privacy policy' }).first()).toBeVisible();
  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel('Email')).toBeVisible();
});

(localeEnabled('ar') ? test : test.skip)('arabic renders right-to-left', async ({ page }) => {
  await page.goto('/ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
});

test('/api/health returns ok (web → api → db)', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body).toMatchObject({ status: 'ok', service: 'web', checks: { api: 'ok', db: 'ok' } });
  expect(body.version).toBeTruthy();
});
