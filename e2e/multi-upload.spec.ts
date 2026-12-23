import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './test-helpers';

const PDF = path.resolve('e2e/fixtures/sample.pdf');
const PNG = path.resolve('e2e/fixtures/sample.png');
const NOT_A_PDF = {
  name: 'broken.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from([0, 1, 2, 3, 0, 255, 254]),
};

test('several files upload in turn, and Try again sends only the one that failed', async ({
  page,
}) => {
  let sent = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/documents')) sent += 1;
  });
  await page.goto('/upload');
  // Playwright can't mix paths and buffers in one call, so the broken file is added second.
  await page.setInputFiles('input[type=file]', [PDF, PNG]);
  await page.setInputFiles('input[type=file]', [NOT_A_PDF]);
  await page.getByLabel('Type', { exact: true }).selectOption({ label: 'Contract' });
  await page.getByLabel('Document name for sample.pdf').fill('Lease 2026');
  await page.getByLabel('Document name for sample.png').fill('Lease photo');
  await page.getByRole('button', { name: 'Upload 3 files' }).click();

  await expect(page.getByText('2 of 3 uploaded, 1 failed')).toBeVisible();
  await expect(page.getByRole('group', { name: 'broken.pdf' })).toContainText("isn't supported");
  expect(sent).toBe(3);

  const answer = page.waitForResponse((r) => r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Try again' }).click();
  await answer;
  await expect(page.getByRole('button', { name: 'Try again' })).toBeEnabled();
  expect(sent).toBe(4);

  await page.getByRole('button', { name: 'Remove broken.pdf' }).click();
  await page.getByRole('link', { name: 'Go to Documents' }).click();
  await expect(page.getByRole('link', { name: 'Lease 2026' })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Lease photo' })).toHaveCount(1);
});

test('a file whose answer was lost is not sent again by itself', async ({ page }) => {
  let sent = 0;
  await page.route('**/api/documents', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    sent += 1;
    if (sent > 1) return route.continue();
    // Stored, but the proxy gives up before the answer comes. Sent separately, because Chromium
    // doesn't give intercepted requests their file contents.
    const stored = await page.request.post('/api/documents', {
      multipart: {
        metadata: JSON.stringify({ documentName: 'sample', type: 'contract' }),
        file: { name: 'sample.pdf', mimeType: 'application/pdf', buffer: readFileSync(PDF) },
      },
    });
    expect(stored.ok()).toBe(true);
    return route.fulfill({ status: 504, contentType: 'text/html', body: '<h1>Timeout</h1>' });
  });
  await page.goto('/upload');
  await page.setInputFiles('input[type=file]', [PDF, PNG]);
  await page.getByLabel('Type', { exact: true }).selectOption({ label: 'Contract' });
  await page.getByLabel('Document name for sample.pdf').press('Enter');
  expect(sent).toBe(0);
  await page.getByRole('button', { name: 'Upload 2 files' }).click();
  await expect(page.getByText('1 of 2 uploaded, 1 to check')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);

  const popup = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'Check Documents' }).click();
  await expect((await popup).getByRole('link', { name: 'sample', exact: true })).toHaveCount(2);
  expect(sent).toBe(2);
});

test.describe('leaving during an upload', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/documents', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      // Never answered: the upload goes on until the page is left.
    });
    await page.goto('/settings/tags');
    await page.getByRole('link', { name: 'Upload' }).click();
    await page.setInputFiles('input[type=file]', [PDF, PNG]);
    await page.getByLabel('Type', { exact: true }).selectOption({ label: 'Contract' });
    await page.getByRole('button', { name: 'Upload 2 files' }).click();
    await expect(page.getByRole('button', { name: 'Cancel upload' })).toBeVisible();
  });

  const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
  const question = (page: Page) =>
    page.getByRole('alertdialog', { name: 'Leave while uploading?' });

  test('a link asks first', async ({ page }) => {
    await page.getByRole('link', { name: 'Documents' }).first().click();
    await expect(question(page)).toBeVisible();
    await page.getByRole('button', { name: 'Leave' }).click();
    await expect(heading(page, 'Documents')).toBeVisible();
  });

  test('Back asks first, every time', async ({ page }) => {
    for (let i = 0; i < 2; i += 1) {
      await page.evaluate(() => window.history.back());
      await expect(question(page)).toBeVisible();
      await page.getByRole('button', { name: 'Stay' }).click();
      await expect(question(page)).toBeHidden();
      await expect(page.getByRole('button', { name: 'Cancel upload' })).toBeVisible();
    }
    await page.evaluate(() => window.history.back());
    await page.getByRole('button', { name: 'Leave' }).click();
    await expect(page).toHaveURL(/\/settings\/tags$/);
    await expect(heading(page, 'Settings')).toBeVisible();
  });

  test('Back pressed again instead of an answer keeps the upload going', async ({ page }) => {
    for (let i = 0; i < 3; i += 1) {
      await page.evaluate(() => window.history.back());
      await expect(question(page)).toBeVisible();
    }
    await page.getByRole('button', { name: 'Stay' }).click();
    await expect(question(page)).toBeHidden();
    await expect(page.getByRole('button', { name: 'Cancel upload' })).toBeVisible();
  });

  test('Skip to content does not ask', async ({ page }) => {
    await page.getByRole('link', { name: 'Skip to content' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
    await expect(question(page)).toBeHidden();
    await expect(page).toHaveURL(/\/upload$/);
  });

  test('the Upload link keeps the upload going and costs no extra Back', async ({ page }) => {
    await page.getByRole('link', { name: 'Upload', exact: true }).click();
    await expect(question(page)).toBeHidden();
    await page.getByRole('button', { name: 'Cancel upload' }).click();
    await expect(page.getByText('0 of 2 uploaded')).toBeVisible();
    await page.evaluate(() => window.history.back());
    await expect(page).toHaveURL(/\/settings\/tags$/);
  });

  test('a reload costs no extra Back', async ({ page }) => {
    page.once('dialog', (dialog) => void dialog.accept());
    // Not page.reload(): in Firefox that adds a step to the history, which a real reload doesn't.
    const loaded = page.waitForEvent('load');
    await page.evaluate(() => void setTimeout(() => window.location.reload()));
    await loaded;
    await expect(page.getByTestId('dropzone')).toBeVisible();
    await page.waitForFunction(() => !window.history.state?.isGuardCopy);
    await page.evaluate(() => window.history.back());
    await expect(page).toHaveURL(/\/settings\/tags$/);
  });

  test('after cancelling, Back leaves at once', async ({ page }) => {
    await page.getByRole('button', { name: 'Cancel upload' }).click();
    await expect(page.getByText('0 of 2 uploaded')).toBeVisible();
    await page.evaluate(() => window.history.back());
    await expect(page).toHaveURL(/\/settings\/tags$/);
  });

  test('Sign out asks first', async ({ page }) => {
    // Answered here, so that the session the other tests share stays valid.
    await page.route('**/api/auth/sign-out', (route) => route.fulfill({ status: 204 }));
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(question(page)).toBeVisible();
    await page.getByRole('button', { name: 'Leave' }).click();
    await expect(heading(page, 'Sign in')).toBeVisible();
  });
});
