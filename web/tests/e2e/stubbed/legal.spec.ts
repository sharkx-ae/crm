import { expect, test } from '@playwright/test';

// The public policy pages (Meta app review reads them): open without signing in, branded, no sideways scroll.
const noSideScroll = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const [path, heading] of [
  ['/privacy', 'Privacy policy'],
  ['/terms', 'Terms of service'],
] as const) {
  test(`${path} opens without a session and fits 360 and 1440 px`, async ({ page }) => {
    for (const [width, height] of [
      [1440, 900],
      [360, 800],
    ] as const) {
      await page.setViewportSize({ width, height });
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'On this page' })).toBeVisible();
      expect(await noSideScroll(page), `${path} at ${width}px`).toBe(true);
    }
  });
}

test('the privacy page names the read-only promise and the deletion route; the header switches documents', async ({
  page,
}) => {
  await page.goto('/privacy');
  await expect(page.getByText('never sends a WhatsApp message')).toBeVisible();
  await expect(page.locator('#deletion')).toContainText('Privacy Request');
  await page
    .getByRole('navigation', { name: 'Legal' })
    .getByRole('link', { name: 'Terms of service' })
    .click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Terms of service' })).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Legal' }).getByRole('link', { name: 'Terms of service' }),
  ).toHaveAttribute('aria-current', 'page');
});
