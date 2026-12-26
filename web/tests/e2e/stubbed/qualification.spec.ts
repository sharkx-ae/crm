import { expect, type Page, test } from '@playwright/test';
import { FIXTURE } from '../support/fixtures.ts';

// F10b on the stubbed api: SHARKX staff edits Lead qualification; the client's drawer shows the change and the
// client cannot open the settings page.
const { lumiere } = FIXTURE.ids;

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(FIXTURE.password);
  await page.locator('form button[type="submit"]').click();
  await page.locator('input[inputmode="numeric"]').first().fill(FIXTURE.code);
  await expect(page).not.toHaveURL(/\/code$/);
}

test('staff edits the definitions and reasons; the client sees them and cannot open the settings', async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await signIn(page, 'admin@example.test');
  await page.goto(`/p/${lumiere}/settings/qualification`);
  await expect(page.getByRole('link', { name: 'Lead qualification' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.getByLabel('MQL means').fill('Asked for a price list on WhatsApp.');
  await page.getByLabel('Add a reason').fill('Out of area');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'Remove Duplicate' }).click();
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByText('Changes saved').first()).toBeVisible();

  // The saved values come back from the api on reload.
  await page.reload();
  await expect(page.getByLabel('MQL means')).toHaveValue('Asked for a price list on WhatsApp.');
  const list = page.getByRole('list', { name: 'Reasons' });
  await expect(list).toContainText('Out of area');
  await expect(list).not.toContainText('Duplicate');

  // The client: new definition in the drawer, new reason in the picker, the removed one gone.
  await context.clearCookies();
  await signIn(page, 'client@example.test');
  await page.goto(`/p/${lumiere}/leads`);
  await page.getByRole('link', { name: 'Open Sara Al Noor' }).click();
  const drawer = page.getByRole('dialog', { name: 'Sara Al Noor' });
  await expect(drawer.getByText('Asked for a price list on WhatsApp.')).toBeVisible();
  await drawer.getByRole('button', { name: 'Mark Sara Al Noor as Not qualified' }).click();
  const reason = page.getByRole('dialog', { name: 'Why is this lead not qualified?' });
  await reason.getByRole('combobox').click();
  await expect(page.getByRole('option', { name: 'Out of area', exact: true })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Duplicate', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Staff only: no Settings link, and the page is not found.
  await page.goto(`/p/${lumiere}/settings/qualification`);
  await expect(page.getByRole('heading', { name: 'We could not find that page' })).toBeVisible();
  await expect(page.getByLabel('MQL means')).toHaveCount(0);
});
