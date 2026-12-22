import { test as base, expect } from './test-helpers';
import type { Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { E2E_PASSWORD, E2E_USERNAME } from './global-setup';

const SAMPLE = path.resolve('e2e/fixtures/sample.pdf');

const test = base.extend<{ signedOut: Page }>({
  // A second browser with no session. The key must be present for Playwright not to
  // fill in the shared signed-in state.
  signedOut: async ({ browser }, use) => {
    const context = await browser.newContext({ storageState: undefined });
    await use(await context.newPage());
    await context.close();
  },
});

async function signIn(page: Page, username: string, password: string): Promise<void> {
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

const signInHeading = (page: Page) => page.getByRole('heading', { level: 1, name: 'Sign in' });

test('a signed-out visit shows the sign-in page at that URL', async ({ signedOut }) => {
  await signedOut.goto('/settings/tags');
  await expect(signInHeading(signedOut)).toBeVisible();
  await expect(signedOut).toHaveURL(/\/settings\/tags$/);

  await signIn(signedOut, E2E_USERNAME, E2E_PASSWORD);
  await expect(signedOut.getByRole('tab', { name: 'Tags' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('a wrong password shows the error', async ({ signedOut }) => {
  await signedOut.goto('/');
  await signIn(signedOut, E2E_USERNAME, 'not-the-password');
  await expect(signedOut.getByRole('alert')).toHaveText('Wrong username or password.');
  await expect(signInHeading(signedOut)).toBeVisible();
});

// Signing out deletes the session on the server, so this signs in on its own rather than
// ending the session every other spec shares.
test('sign out returns to the sign-in page', async ({ signedOut }) => {
  await signedOut.goto('/settings');
  await signIn(signedOut, E2E_USERNAME, E2E_PASSWORD);
  await signedOut.getByRole('button', { name: 'Sign out' }).click();
  await expect(signInHeading(signedOut)).toBeVisible();
  await expect(signedOut).toHaveURL(/\/$/);

  await signedOut.reload();
  await expect(signInHeading(signedOut)).toBeVisible();
});

test('an account added in Settings can sign in', async ({ page, signedOut, browserName }) => {
  // Accounts outlive the test reset and both browser projects share one database.
  const username = `wife-${browserName}`;
  const password = 'wife-password-1';

  await page.goto('/settings/accounts');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('cell', { name: username, exact: true })).toBeVisible();

  await signedOut.goto('/');
  await signIn(signedOut, username, password);
  await expect(signedOut.getByRole('heading', { level: 1, name: 'Documents' })).toBeVisible();
});

// jsdom keeps focus on a disabled button where browsers drop it, so this needs a real one.
test('a refused password dialog keeps the keyboard inside it', async ({ page }) => {
  await page.goto('/settings/accounts');
  await page.getByRole('button', { name: 'Change password' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Change your password' });
  const current = dialog.getByLabel('Current password');
  await expect(current).toBeFocused();

  await current.fill('not-the-password');
  await dialog.getByLabel('New password').fill('never-applied-1');
  await dialog.getByRole('button', { name: 'Change password' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Current password is wrong.');
  await expect(current).toBeFocused();

  // Two fields and two buttons: five presses go all the way round.
  for (let i = 0; i < 5; i += 1) {
    await page.keyboard.press('Tab');
    await expect(dialog.locator(':focus')).toHaveCount(1);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test("a document file can't be fetched signed out", async ({ page, signedOut }) => {
  const upload = await page.request.post('/api/documents', {
    multipart: {
      file: { name: 'sample.pdf', mimeType: 'application/pdf', buffer: fs.readFileSync(SAMPLE) },
      metadata: JSON.stringify({ documentName: 'Private doc', type: 'contract', tagNames: [] }),
    },
  });
  expect(upload.ok(), await upload.text()).toBe(true);
  const { id } = (await upload.json()) as { id: string };

  expect((await page.request.get(`/api/documents/${id}/file`)).status()).toBe(200);
  expect((await signedOut.request.get(`/api/documents/${id}/file`)).status()).toBe(401);
});
