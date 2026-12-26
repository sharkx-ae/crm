import { expect, type Page, test } from '@playwright/test';
import { FIXTURE } from '../support/fixtures.ts';

// F2b against the fake api: Clients home, Add client modal, Team, Business hours.
const { lumiere } = FIXTURE.ids;

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(FIXTURE.password);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/code$/);
  await page.getByLabel('Digit 1 of 6').fill(FIXTURE.code);
  await expect(page).not.toHaveURL(/\/code$/);
}
/**
 * Opens a modal from its button. A click that lands before the page has hydrated does nothing, which happens when
 * the machine is busy, so click again until the dialog shows.
 */
async function openDialog(page: Page, button: string, dialog: string) {
  const modal = page.getByRole('dialog', { name: dialog });
  await expect(async () => {
    if (!(await modal.isVisible())) await page.getByRole('button', { name: button }).click();
    await expect(modal).toBeVisible({ timeout: 1_000 });
  }).toPass();
  return modal;
}
const noSideScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('clients home: KPI strip, one row per client, search, row opens the client', async ({
  page,
}) => {
  await signIn(page, 'admin@example.test');
  await expect(page).toHaveURL(/\/clients$/);
  await expect(page.getByText('Connections to fix')).toBeVisible();
  const table = page.getByRole('table', { name: 'Client projects' });
  await expect(table.getByRole('link', { name: 'Open Lumière Aesthetics' })).toBeVisible();
  await expect(table.getByRole('link', { name: 'Open Pearl Derma Clinic' })).toBeVisible();

  await page.getByPlaceholder('Find a client project').fill('pearl');
  await expect(page).toHaveURL(/\?q=pearl$/);
  await expect(table.getByRole('link', { name: 'Open Lumière Aesthetics' })).toHaveCount(0);
  await page.getByPlaceholder('Find a client project').fill('nothing like this');
  await expect(page.getByText('No client project matches')).toBeVisible();

  await page.getByPlaceholder('Find a client project').fill('');
  await page.getByRole('link', { name: 'Open Lumière Aesthetics' }).click();
  await expect(page).toHaveURL(new RegExp(`/p/${lumiere}/overview$`));
});

test('add client: name, city and industry are enough; a bad email stays disabled', async ({
  page,
}) => {
  await signIn(page, 'admin@example.test');
  await page.getByRole('button', { name: 'New client project' }).click();
  const dialog = page.getByRole('dialog', { name: 'New client project' });
  await expect(dialog.getByLabel('Client project name')).toBeFocused();
  await expect(dialog.getByLabel('City')).toBeVisible();
  await expect(dialog.getByLabel('Industry')).toBeVisible();
  const email = dialog.getByLabel("First client user's email (optional)");
  await expect(email).toBeVisible();
  const create = dialog.getByRole('button', { name: 'Create project' });
  await expect(create).toBeDisabled();
  await dialog.getByLabel('Client project name').fill('Marina Dental');
  await dialog.getByLabel('Industry').fill('Dental clinic');
  await expect(create).toBeEnabled();
  await email.fill('abc');
  await expect(create).toBeDisabled();
  await email.fill('owner@marina.test');
  await expect(create).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('a manager has no Add client and no Team item', async ({ page }) => {
  await signIn(page, 'manager-fr@example.test');
  await page.goto('/clients');
  await expect(page.getByRole('table', { name: 'Client projects' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New client project' })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveText([
    'Client projects',
    'Connections',
    'Support tickets',
  ]);
  await page.goto('/team');
  await expect(page.getByRole('heading', { name: 'We could not find that page' })).toBeVisible();
});

test('team lists the managers with an invite button', async ({ page }) => {
  await signIn(page, 'admin@example.test');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Team' }).click();
  await expect(page).toHaveURL(/\/team$/);
  await expect(page.getByRole('table', { name: 'Users' }).getByText('Rami Haddad')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Invite manager' })).toBeVisible();
});

test('team: an invited manager shows the time left and can get a new link', async ({ page }) => {
  const email = `manager-${Date.now().toString(36)}@sharkx.test`;
  await signIn(page, 'admin@example.test');
  await page.goto('/team');
  const dialog = await openDialog(page, 'Invite manager', 'Invite a manager');
  await dialog.getByLabel('Full name').fill('Nora New');
  await dialog.getByLabel('Email').fill(email);
  await dialog.getByRole('button', { name: 'Send invite' }).click();
  const row = page
    .getByRole('table', { name: 'Users' })
    .getByRole('row')
    .filter({ hasText: email });
  await expect(row).toContainText('Link expires in 72 hours');
  await row.getByRole('button', { name: 'Resend invite to Nora New' }).click();
  await expect(page.getByText(`New invite sent to ${email}`).first()).toBeVisible();
});

test('client users: settings opens on its tab; invite, resend, delete, disable and enable', async ({
  page,
}) => {
  // A fresh email each run: the fake api keeps who it invited.
  const email = `reception-${Date.now().toString(36)}@lumiere.test`;
  await signIn(page, 'manager-fr@example.test');
  await page.goto(`/p/${lumiere}/settings`);
  await expect(page).toHaveURL(new RegExp(`/p/${lumiere}/settings/client-users$`));
  await expect(page.getByRole('link', { name: 'Client users' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const table = page.getByRole('table', { name: 'Client users' });
  await expect(table.getByText('Lina Haddad')).toBeVisible();

  // An email that already has an account is refused in the modal.
  let dialog = await openDialog(page, 'Invite client user', 'Invite a client user');
  await expect(dialog.getByText('Joins Lumière Aesthetics with the client role.')).toBeVisible();
  await dialog.getByLabel('Full name').fill('Someone Else');
  await dialog.getByLabel('Email').fill('client@example.test');
  await dialog.getByRole('button', { name: 'Send invite' }).click();
  // Errors are toasts now (F2a), not inline text.
  await expect(page.getByText('Already exists', { exact: true }).first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  dialog = await openDialog(page, 'Invite client user', 'Invite a client user');
  await dialog.getByLabel('Full name').fill('Front Desk');
  await dialog.getByLabel('Email').fill(email);
  await dialog.getByRole('button', { name: 'Send invite' }).click();
  await expect(page.getByText(`Invite sent to ${email}`).first()).toBeVisible();
  const row = table.getByRole('row').filter({ hasText: email });
  await expect(row).toContainText('Invited');
  await expect(row).toContainText('Link expires in 72 hours');

  await row.getByRole('button', { name: 'Resend invite to Front Desk' }).click();
  await expect(page.getByText(`New invite sent to ${email}`).first()).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);

  // Delete asks first; Cancel keeps the person.
  await row.getByRole('button', { name: 'Delete Front Desk' }).click();
  dialog = page.getByRole('dialog', { name: 'Delete this user?' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Delete Front Desk' }).click();
  await dialog.getByRole('button', { name: 'Delete user' }).click();
  await expect(page.getByText('User deleted').first()).toBeVisible();
  await expect(row).toHaveCount(0);

  // Someone who signs in already: Disable asks, Enable acts at once.
  const lina = table.getByRole('row').filter({ hasText: 'Lina Haddad' });
  await lina.getByRole('button', { name: 'Disable Lina Haddad' }).click();
  await page.getByRole('button', { name: 'Disable user' }).click();
  await expect(lina).toContainText('Disabled');
  await lina.getByRole('button', { name: 'Enable Lina Haddad' }).click();
  await expect(lina).toContainText('Active');
});

test('business hours: a closing time before opening blocks Save', async ({ page }) => {
  await signIn(page, 'admin@example.test');
  await page.goto(`/p/${lumiere}/settings`);
  await expect(page).toHaveURL(new RegExp(`/p/${lumiere}/settings/client-users$`));
  await page.getByRole('link', { name: 'Business hours' }).click();
  await expect(page).toHaveURL(new RegExp(`/p/${lumiere}/settings/hours$`));
  await expect(page.getByRole('link', { name: 'Business hours' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const save = page.getByRole('button', { name: 'Save changes' });
  await page.getByLabel('Mon closes').fill('08:00');
  await expect(page.getByLabel('Mon closes')).toHaveAttribute('aria-invalid', 'true');
  await expect(save).toBeDisabled();
  await page.getByLabel('Mon closes').fill('19:00');
  await save.click();
  await expect(page.getByText('Business hours saved').first()).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
});

test.describe('360 px', () => {
  test.use({ viewport: { width: 360, height: 800 } });
  test('clients home and hours have no horizontal page scroll', async ({ page }) => {
    await signIn(page, 'admin@example.test');
    expect(await noSideScroll(page)).toBe(true);
    await page.goto(`/p/${lumiere}/settings/hours`);
    await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
    expect(await noSideScroll(page)).toBe(true);
  });
});

test('a new client shows in the switcher straight away, without a reload', async ({ page }) => {
  // A fresh name each run: the fake api keeps what it creates, so a retry would otherwise hit "name taken".
  const name = `Marina Dental ${Date.now().toString(36)}`;
  await signIn(page, 'admin@example.test');
  await page.getByRole('button', { name: 'New client project' }).click();
  const dialog = page.getByRole('dialog', { name: 'New client project' });
  await dialog.getByLabel('Client project name').fill(name);
  await dialog.getByLabel('Industry').fill('Dental clinic');
  await dialog.getByLabel("First client user's email (optional)").fill('owner@marina.test');
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}\/overview$/);
  // The switcher names the open client, and its menu lists the new one: no page reload happened in between.
  const switcher = page.getByRole('button', { name: new RegExp(name) });
  await expect(switcher).toBeVisible();
  await switcher.click();
  await expect(page.getByRole('menuitem', { name: new RegExp(name) })).toBeVisible();
  await page.keyboard.press('Escape');
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Overview' })
    .click();
  await page.goto('/clients');
  await expect(page.getByRole('link', { name: `Open ${name}` })).toBeVisible();
});
