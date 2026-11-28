import { expect, test } from '@playwright/test';
import { FIXTURE } from '../support/fixtures.ts';
import { at, localeEnabled } from '../support/locales.ts';

// Screenshots for the design review against the mockup (web plan §7): sign-in and the shell, EN and AR, desktop and
// 360px. Saved under test-results/screens (git-ignored). Each also asserts no horizontal page scroll.
const SIZES = [
  { name: '1440', width: 1440, height: 900 },
  { name: '360', width: 360, height: 800 },
] as const;

for (const size of SIZES) {
  for (const lang of ['en', 'ar'] as const) {
    (localeEnabled(lang) ? test : test.skip)(`screens ${size.name} ${lang}`, async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
      const shot = async (screen: string) => {
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        ).toBe(true);
        await page.screenshot({
          path: `test-results/screens/f2a-${screen}-${size.name}-${lang}.png`,
        });
      };

      await page.goto(at(`/login`, lang));
      await shot('login');

      await page.locator('#email').fill('client@example.test');
      await page.locator('#password').fill(FIXTURE.password);
      await page.locator('form button[type="submit"]').click();
      await expect(page).toHaveURL(new RegExp(at(`/code$`, lang)));
      await shot('code');

      await page.locator('input[inputmode="numeric"]').first().fill(FIXTURE.code);
      // The client's saved language is English, so sign-in lands in English.
      await expect(page).toHaveURL(new RegExp(`/p/${FIXTURE.ids.lumiere}/overview$`));
      if (lang === 'ar') await page.goto(at(`/p/${FIXTURE.ids.lumiere}/overview`, 'ar'));
      await shot('overview');
    });
  }
}

// F2b screens for the design review: Clients home, Add client, Team, Business hours (super admin, EN and AR).
for (const lang of ['en', 'ar'] as const) {
  (localeEnabled(lang) ? test : test.skip)(`workspace screens 1440 ${lang}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');
    await page.locator('#email').fill('admin@example.test');
    await page.locator('#password').fill(FIXTURE.password);
    await page.locator('form button[type="submit"]').click();
    await page.locator('input[inputmode="numeric"]').first().fill(FIXTURE.code);
    await expect(page).toHaveURL(/\/clients$/);
    const shot = (name: string) =>
      page.screenshot({ path: `test-results/screens/f2b-${name}-1440-${lang}.png` });
    await page.goto(at(`/clients`, lang));
    await expect(page.getByRole('table')).toBeVisible();
    await shot('clients');
    // ?new=1 opens Add client (the switcher's link to it), whatever the button is called in this language.
    await page.goto(at(`/clients?new=1`, lang));
    await expect(page.getByRole('dialog')).toBeVisible();
    await shot('add-client');
    await page.keyboard.press('Escape');
    await page.goto(at(`/team`, lang));
    await shot('team');
    await page.goto(at(`/p/${FIXTURE.ids.lumiere}/settings/hours`, lang));
    await shot('hours');
    // F10a S2: a client's users.
    await page.goto(at(`/p/${FIXTURE.ids.lumiere}/settings/client-users`, lang));
    await expect(page.getByRole('table')).toBeVisible();
    await page.screenshot({ path: `test-results/screens/f10a-client-users-1440-${lang}.png` });
  });
}
