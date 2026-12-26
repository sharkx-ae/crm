import { expect, type Page, test } from '@playwright/test';
import { DISPOSABLE_LEAD, FIXTURE } from '../support/fixtures.ts';

// L7 on the stubbed api: the kebab on a row, editing in the drawer, deleting, and what a client never gets. The lead
// used is Pearl's "Disposable Lead", the only one these specs delete (the Lumière counts stay as every other spec has them).
const { lumiere, pearl } = FIXTURE.ids;

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(FIXTURE.password);
  await page.locator('form button[type="submit"]').click();
  await page.locator('input[inputmode="numeric"]').first().fill(FIXTURE.code);
  await expect(page).not.toHaveURL(/\/code$/);
}

test('staff: edit from the drawer, edit from the kebab, then delete from the kebab', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await signIn(page, 'admin@example.test');
  await page.goto(`/p/${pearl}/leads`);
  await expect(page.getByRole('table', { name: 'Leads' })).toBeVisible();

  // Open the lead and edit it in place.
  await page.getByRole('link', { name: 'Open Disposable Lead' }).click();
  const drawer = page.getByRole('dialog', { name: 'Disposable Lead' });
  await drawer.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page).toHaveURL(/edit=1/);
  await drawer.getByRole('textbox', { name: 'Name' }).fill('Renamed Lead');
  await drawer.getByRole('textbox', { name: 'Campaign' }).fill('Summer promo');
  await drawer.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Lead updated.', { exact: true })).toBeVisible();
  await expect(page).not.toHaveURL(/edit=1/);
  const renamed = page.getByRole('dialog', { name: 'Renamed Lead' });
  await expect(renamed.getByText('Summer promo')).toBeVisible();

  // A phone that is not a number is refused under the field; the form stays open.
  await renamed.getByRole('button', { name: 'Edit', exact: true }).click();
  await renamed.getByRole('textbox', { name: 'Phone' }).fill('12ab');
  await renamed.getByRole('button', { name: 'Save' }).click();
  await expect(renamed.getByText(/Enter a valid phone number/)).toBeVisible();

  // Closing with typed text asks before throwing it away. (Esc has its own unit tests: a toast on screen takes Esc.)
  await renamed.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog', { name: 'Discard changes?' })).toBeVisible();
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(renamed).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Open Renamed Lead' })).toBeVisible();

  // The pencil beside the name in the drawer: the heading itself becomes the text box (R18 S4).
  await page.getByRole('link', { name: 'Open Renamed Lead' }).click();
  await page.getByRole('button', { name: 'Edit name of Renamed Lead' }).click();
  const box = page.getByRole('textbox', { name: 'Lead name' });
  await expect(box).toBeFocused();
  await box.fill('Quick Name');
  await page.screenshot({ path: 'test-results/screens/r18-quick-name.png' });
  await box.press('Enter');
  const quick = page.getByRole('dialog', { name: 'Quick Name' });
  await expect(quick).toBeVisible();
  await page.screenshot({ path: 'test-results/screens/r18-quick-name-done.png' });
  await quick.getByRole('button', { name: 'Edit name of Quick Name' }).click();
  await box.fill('Renamed Lead');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(renamed).toBeVisible();
  await renamed.getByRole('button', { name: 'Close' }).click();

  // The row's kebab: Edit opens the drawer with the form.
  await page.getByRole('button', { name: 'Actions for Renamed Lead' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await expect(page).toHaveURL(/edit=1/);
  await expect(
    page.getByRole('dialog', { name: 'Renamed Lead' }).getByRole('textbox', { name: 'Name' }),
  ).toBeVisible();
  const viaKebab = page.getByRole('dialog', { name: 'Renamed Lead' });
  await viaKebab.getByRole('button', { name: 'Cancel' }).click();
  await viaKebab.getByRole('button', { name: 'Close' }).click();

  // Delete asks first, and Cancel keeps the lead.
  await page.getByRole('button', { name: 'Actions for Renamed Lead' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete this lead?' });
  await expect(confirm).toContainText('Renamed Lead and its notes, tasks and history');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('link', { name: 'Open Renamed Lead' })).toBeVisible();
  await expect(page).not.toHaveURL(new RegExp(DISPOSABLE_LEAD));

  await page.getByRole('button', { name: 'Actions for Renamed Lead' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page
    .getByRole('dialog', { name: 'Delete this lead?' })
    .getByRole('button', { name: 'Delete lead' })
    .click();
  await expect(page.getByText('Lead deleted.', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Renamed Lead' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('link', { name: 'Open Renamed Lead' })).toHaveCount(0);
});

test('client: no kebab, no Edit, and the edit address does nothing', async ({ page }) => {
  await signIn(page, 'client@example.test');
  await page.goto(`/p/${lumiere}/leads`);
  await expect(page.getByRole('table', { name: 'Leads' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Actions for/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'Open Sara Al Noor' }).click();
  const drawer = page.getByRole('dialog', { name: 'Sara Al Noor' });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await page.goto(`${page.url()}&edit=1`);
  await expect(page.getByRole('dialog', { name: 'Sara Al Noor' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Phone' })).toHaveCount(0);
});
