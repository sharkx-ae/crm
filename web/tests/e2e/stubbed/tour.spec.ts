import { expect, type Page, test } from '@playwright/test';
import { FIXTURE } from '../support/fixtures.ts';

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(FIXTURE.password);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/code$/);
  await page.getByLabel('Digit 1 of 6').fill(FIXTURE.code);
  await expect(page).not.toHaveURL(/\/code$/);
}

/** The step card. The popover shell is not the dialog. */
function card(page: Page) {
  return page.locator('[role="dialog"][aria-labelledby="tour-step-title"]');
}

/** The progress write is a Server Action (a POST), not the pagehide keepalive. */
function progressSaved(page: Page) {
  return page.waitForResponse(
    (res) =>
      res.request().method() === 'POST' && res.request().headers()['next-action'] !== undefined,
  );
}

async function walk(page: Page) {
  for (let i = 0; i < 12; i++) {
    const dialog = card(page);
    await expect(dialog).toBeVisible({ timeout: 8_000 });
    const done = dialog.getByRole('button', { name: 'Done' });
    if (await done.isVisible().catch(() => false)) {
      const saved = progressSaved(page);
      await done.click();
      await saved;
      return;
    }
    const title = (await dialog.getByRole('heading').textContent()) ?? '';
    await dialog.getByRole('button', { name: 'Next', exact: true }).click();
    // The card hides while the next target is found, so keep the old title until a new one is showing.
    await expect
      .poll(
        async () => {
          const heading = card(page).getByRole('heading');
          if (!(await heading.isVisible().catch(() => false))) return title;
          return (await heading.textContent()) ?? title;
        },
        { timeout: 8_000 },
      )
      .not.toBe(title);
  }
  throw new Error('the tour never reached Done');
}

test('staff first sign-in walks the tour, and a reload does not show it again', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await signIn(page, 'tour-staff@example.test');
  await expect(page.getByRole('dialog', { name: 'Welcome to YAN CRM' })).toBeVisible();
  await walk(page);
  await expect(card(page)).toHaveCount(0);
  await page.reload();
  await expect(card(page)).toHaveCount(0);
});

test('a client can skip, and the tour stays skipped', async ({ page }) => {
  await signIn(page, 'tour-client@example.test');
  await expect(page.getByRole('dialog', { name: 'Welcome', exact: true })).toBeVisible();
  const saved = progressSaved(page);
  await page.getByRole('button', { name: 'Skip tour' }).click();
  await saved;
  await expect(card(page)).toHaveCount(0);
  await page.reload();
  await expect(card(page)).toHaveCount(0);
});

test('replay starts again from the account menu', async ({ page }) => {
  await signIn(page, 'admin@example.test');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('menuitem', { name: 'Take the tour again' }).click();
  await expect(page.getByRole('dialog', { name: 'Welcome to YAN CRM' })).toBeVisible();
});

test('a phone-width window still shows the tour', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await signIn(page, 'tour-phone@example.test');
  await expect(page.getByRole('dialog', { name: 'Welcome to YAN CRM' })).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(card(page)).toBeVisible();
});
