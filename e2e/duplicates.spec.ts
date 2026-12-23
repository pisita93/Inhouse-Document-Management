import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect, samplePdf } from './test-helpers';

async function fillIn(page: Page, comment: string, name: string): Promise<void> {
  await page.goto('/upload');
  await page.setInputFiles('input[type=file]', samplePdf(comment));
  await page.getByLabel('Type', { exact: true }).selectOption({ label: 'Contract' });
  await page.getByLabel('Document name').fill(name);
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
}

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

async function expectAccessibleOnPhone(page: Page): Promise<void> {
  await page.setViewportSize({ width: 375, height: 800 });
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(results.violations.map((v) => `${v.id} (${v.nodes.length}) ${v.help}`)).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test('a file that is stored already is shown, and stored again only when asked', async ({
  page,
}) => {
  const stored = `Lease-${'long'.repeat(20)} สัญญาเช่า`;
  await fillIn(page, 'lease', stored);
  await expect(heading(page, stored)).toBeVisible();

  await fillIn(page, 'lease', 'Lease copy');
  await expect(page.getByText('This file is already stored as')).toBeVisible();
  await expectAccessibleOnPhone(page);
  const anyway = page.getByRole('button', { name: 'Upload anyway' });
  expect((await anyway.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  const popup = page.waitForEvent('popup');
  await page.getByRole('link', { name: stored }).click();
  await expect(heading(await popup, stored)).toBeVisible();

  await anyway.click();
  await expect(heading(page, 'Lease copy')).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Lease copy' })).toHaveCount(1);
  await expect(page.getByRole('link', { name: stored })).toHaveCount(1);
});

test('in a list, only the file that is stored already waits for an answer', async ({ page }) => {
  await fillIn(page, 'lease', 'Lease 2026');
  await expect(heading(page, 'Lease 2026')).toBeVisible();

  await page.goto('/upload');
  await page.setInputFiles('input[type=file]', [
    { ...samplePdf('lease'), name: 'again.pdf' },
    { ...samplePdf('bill'), name: 'bill.pdf' },
  ]);
  await page.getByLabel('Type', { exact: true }).selectOption({ label: 'Contract' });
  await page.getByRole('button', { name: 'Upload 2 files' }).click();
  await expect(page.getByText('1 of 2 uploaded, 1 already stored')).toBeVisible();
  const row = page.getByRole('group', { name: 'again.pdf' });
  await expect(row.getByRole('link', { name: 'Lease 2026' })).toBeVisible();
  await expectAccessibleOnPhone(page);

  await row.getByRole('button', { name: 'Upload anyway: again.pdf' }).click();
  await expect(page.getByText('2 of 2 uploaded')).toBeVisible();
  await page.getByRole('link', { name: 'Go to Documents' }).click();
  await expect(page.getByText('3 documents')).toBeVisible();
});

test('after a lost answer, sending the file again does not store it twice', async ({ page }) => {
  let sent = 0;
  await page.route('**/api/documents', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    sent += 1;
    if (sent > 1) return route.continue();
    // Stored, but the proxy gives up before the answer comes. Sent separately, because Chromium
    // doesn't give intercepted requests their file contents.
    const stored = await page.request.post('/api/documents', {
      multipart: {
        metadata: JSON.stringify({ documentName: 'Lease 2026', type: 'contract' }),
        file: samplePdf('lease'),
      },
    });
    expect(stored.ok()).toBe(true);
    return route.fulfill({ status: 504, contentType: 'text/html', body: '<h1>Timeout</h1>' });
  });
  await fillIn(page, 'lease', 'Lease 2026');
  await expect(page.getByText(/The file may have arrived/)).toBeVisible();
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(page.getByText('This file is already stored as')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Lease 2026' })).toBeVisible();
  expect(sent).toBe(2);
});

test('a document refuses the file it has already', async ({ page }) => {
  await fillIn(page, 'lease', 'Lease 2026');
  await expect(heading(page, 'Lease 2026')).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Replace file' }).click();
  await (await chooser).setFiles(samplePdf('lease'));
  const dialog = page.getByRole('alertdialog', { name: 'Replace file?' });
  await dialog.getByRole('button', { name: 'Replace' }).click();
  await expect(dialog).toContainText('This is the file the document already has.');
});
