import { expect, type Page, test } from '@playwright/test';
import { FIXTURE } from '../support/fixtures.ts';
import { at, localeEnabled } from '../support/locales.ts';

// F3c inbox on the stubbed api: staff + client list/thread/details, mobile stack, AR screenshot.
const { lumiere, convAda, waSales } = FIXTURE.ids;

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(FIXTURE.password);
  await page.locator('form button[type="submit"]').click();
  await page.locator('input[inputmode="numeric"]').first().fill(FIXTURE.code);
  await expect(page).not.toHaveURL(/\/code$/);
}

test('staff: list, tab, chip, search, thread, load earlier, mark MQL, banners', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page, 'admin@example.test');
  await page.goto(`/p/${lumiere}/inbox`);

  const main = page.locator('#main');
  await expect(page.getByRole('tab', { name: /Unread/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Ada Lovelace/i })).toBeVisible();
  await expect(main.getByRole('progressbar', { name: /Importing chats from Sales/ })).toBeVisible();
  await expect(main.getByRole('link', { name: /Fix connection/i })).toBeVisible();

  // Tab Unread keeps unread rows; All shows everyone.
  await page.getByRole('tab', { name: /Unread/ }).click();
  await expect(page).toHaveURL(/tab=unread/);
  await expect(page.getByRole('button', { name: /Ada Lovelace/i })).toBeVisible();

  await page.getByRole('tab', { name: /^All/ }).click();
  await expect(page).not.toHaveURL(/tab=/);

  // The number menu beside the search filters the list. Each number's health is in words.
  await page.getByRole('button', { name: 'WhatsApp number: All numbers' }).click();
  await expect(page.getByRole('menuitemradio', { name: /Main/ })).toContainText('Connected');
  await page.getByRole('menuitemradio', { name: /Sales/ }).click();
  await expect(page).toHaveURL(new RegExp(`n=${waSales}`));
  await expect(page.getByRole('button', { name: /Media chat/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Ada Lovelace/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'WhatsApp number: Sales' }).click();
  await page.getByRole('menuitemradio', { name: /All numbers/ }).click();
  await expect(page).not.toHaveURL(/n=/);

  // Search: q never lands in the page URL.
  await page.getByRole('searchbox').fill('Ada');
  await expect(page.getByRole('button', { name: /Ada Lovelace/i })).toBeVisible({
    timeout: 5_000,
  });
  await expect(page).not.toHaveURL(/[?&]q=/);

  // Open thread (push history).
  await page.getByRole('button', { name: /Ada Lovelace/i }).click();
  await expect(page).toHaveURL(new RegExp(`c=${convAda}`));
  const thread = page.getByRole('region', { name: /Conversation with Ada Lovelace/i });
  await expect(thread.getByText('Looking for a consult')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/More than 24 hours since their last message/)).toBeVisible();

  // Load earlier: the top sentinel loads the older page when visible; the button uses the same path.
  await expect(thread.getByText('Welcome to SharkX')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Start of conversation/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Load earlier messages/i })).toHaveCount(0);

  // The qualification control sits in the chat header: mark MQL there, and the lead opens from the same row.
  await expect(page.getByRole('link', { name: 'Open lead' })).toBeVisible();
  await page.getByRole('button', { name: /Mark Ada Lovelace as MQL/i }).click();
  await expect(
    page.getByText('Marked Ada Lovelace as MQL. Sent to the ad platform within 60 seconds.', {
      exact: true,
    }),
  ).toBeVisible({ timeout: 10_000 });

  // Not qualified opens the reason dialog.
  await page.getByRole('button', { name: /Mark Ada Lovelace as Not qualified/i }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
});

test('client: WhatsApp nav, same panes, qualification only (no owner/assign/notes)', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await signIn(page, 'client@example.test');
  await page.goto(`/p/${lumiere}/inbox`);

  await expect(page.getByRole('link', { name: 'WhatsApp' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Ada Lovelace/i })).toBeVisible();
  await page.getByRole('button', { name: /Ada Lovelace/i }).click();
  await expect(page.getByRole('link', { name: 'Open lead' })).toBeVisible();
  await expect(page.getByRole('button', { name: /MQL/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /SQL/i })).toBeVisible();
  await expect(page.getByText(/Owner|Assign|Internal notes/i)).toHaveCount(0);
  await expect(page.getByRole('combobox')).toHaveCount(0);
});

test('mobile 360: list → thread (marking in the header) → back', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 360, height: 800 });
  await signIn(page, 'admin@example.test');
  await page.goto(`/p/${lumiere}/inbox`);

  await expect(page.getByRole('list').getByRole('button', { name: /Ada Lovelace/i })).toBeVisible();
  await page
    .getByRole('list')
    .getByRole('button', { name: /Ada Lovelace/i })
    .click();
  await expect(page).toHaveURL(/c=/);
  await expect(page.getByRole('list').getByRole('button', { name: /Ada Lovelace/i })).toHaveCount(
    0,
  );
  await expect(page.getByText('Looking for a consult')).toBeVisible();

  await expect(page.getByRole('link', { name: 'Open lead' })).toBeVisible();

  await page
    .getByRole('button', { name: /^Back$/i })
    .first()
    .click();
  await expect(page).not.toHaveURL(/c=/);
  await expect(page.getByRole('list').getByRole('button', { name: /Ada Lovelace/i })).toBeVisible();
});

test('AR screenshot of the inbox', async ({ page }, testInfo) => {
  test.skip(!localeEnabled('ar'), 'AR locale off');
  test.setTimeout(60_000);
  await signIn(page, 'admin@example.test');
  await page.goto(at('ar', `/p/${lumiere}/inbox`));
  await expect(page.getByRole('list').getByRole('button', { name: /Ada Lovelace/i })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('inbox-ar.png'),
    fullPage: true,
  });
});
