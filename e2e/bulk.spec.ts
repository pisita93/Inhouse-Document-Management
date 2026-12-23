import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { test, expect, samplePdf } from './test-helpers';
import { readZip } from '../server/test/readZip';

async function store(page: Page, names: string[]): Promise<void> {
  for (const documentName of names) {
    const res = await page.request.post('/api/documents', {
      multipart: {
        metadata: JSON.stringify({ documentName, type: 'contract' }),
        file: samplePdf(documentName),
      },
    });
    expect(res.status()).toBe(201);
  }
}
const numbered = (count: number) =>
  Array.from({ length: count }, (_, i) => `Doc ${String(i + 1).padStart(2, '0')}`);
const box = (page: Page, name: string) =>
  page.getByRole('checkbox', { name: `Select ${name}`, exact: true });
const bar = (page: Page): Locator => page.getByRole('region', { name: 'Selected documents' });

test('several documents on two pages are changed, downloaded, deleted and restored', async ({
  page,
}) => {
  await page.request.post('/api/categories', { data: { name: 'Bulk category' } }); // stays between tests
  await store(page, numbered(21)); // the newest is first, so Doc 01 is on page 2
  await page.goto('/');
  await box(page, 'Doc 21').check();
  await page.getByRole('button', { name: 'Next page' }).click();
  await box(page, 'Doc 01').check();
  await expect(bar(page).getByText('2 selected')).toBeVisible();

  const downloading = page.waitForEvent('download');
  await bar(page).getByRole('link', { name: 'Download ZIP' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^documents-\d{8}-\d{6}\.zip$/);
  const entries = readZip(readFileSync(await download.path()));
  expect(entries.map((e) => e.name)).toEqual(['Doc 21.pdf', 'Doc 01.pdf']);
  expect(entries[1]!.bytes.equals(samplePdf('Doc 01').buffer)).toBe(true);

  await bar(page).getByRole('button', { name: 'Set category' }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByLabel('Category').selectOption({ label: 'Bulk category' });
  await dialog.getByRole('button', { name: 'Set category' }).click();
  await expect(page.getByRole('status')).toHaveText('2 documents changed.');
  await expect(bar(page)).toBeHidden();
  await expect(page.getByRole('row', { name: /Doc 01/ })).toContainText('Bulk category');

  await page.getByRole('button', { name: 'Previous page' }).click();
  await expect(page.getByRole('row', { name: /Doc 21/ })).toContainText('Bulk category');
  await page.getByRole('checkbox', { name: 'Select all on this page' }).check();
  await expect(bar(page).getByText('20 selected')).toBeVisible();
  await bar(page).getByRole('button', { name: 'Delete' }).click();
  await expect(
    page.getByRole('alertdialog', { name: 'Move 20 documents to the recycle bin?' }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('status')).toHaveText('20 documents moved to the recycle bin.');
  await expect(page.getByText('1 document', { exact: true })).toBeVisible();

  await page.goto('/settings/recycle-bin');
  await page.getByRole('button', { name: 'Restore Doc 21' }).click();
  await page.goto('/');
  await expect(page.getByText('2 documents', { exact: true })).toBeVisible();
});

test('a new tag typed without Enter is added, and can be used as a filter', async ({ page }) => {
  await store(page, ['Lease', 'Offer']);
  const tag = `bulk ${Date.now().toString(36)}`;
  await page.goto('/');
  await box(page, 'Lease').check();
  await bar(page).getByRole('button', { name: 'Add tags' }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByLabel('Tags').fill(tag);
  await dialog.getByRole('button', { name: 'Add tags' }).click();
  await expect(page.getByRole('status')).toHaveText('1 document changed.');
  await expect(page.getByRole('row', { name: /Lease/ })).toContainText(tag);

  const filter = page.getByLabel('Tags', { exact: true });
  await filter.fill(tag);
  await page.getByRole('option', { name: tag }).click();
  await expect(page).toHaveURL(/tag=bulk/);
  await expect(page.getByText('1 document', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Offer' })).toBeHidden();
});

test('someone else deleted one of the documents meanwhile', async ({ page }) => {
  await store(page, ['Lease', 'Offer']);
  await page.goto('/');
  await page.getByRole('checkbox', { name: 'Select all on this page' }).check();
  const { items } = await (await page.request.get('/api/documents?q=Lease')).json();
  await page.request.delete(`/api/documents/${items[0].id}`);
  await bar(page).getByRole('button', { name: 'Set category' }).click();
  await page.getByLabel('Category').last().selectOption({ label: 'No category' });
  await page.getByRole('alertdialog').getByRole('button', { name: 'Set category' }).click();
  await expect(page.getByRole('status')).toHaveText(
    '1 document changed, 1 skipped: Lease was deleted by someone else.',
  );
});

test('the selection bar fits a phone, is accessible and covers no document', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await store(page, [`Long-${'name'.repeat(20)}`, ...numbered(5)]);
  await page.goto('/');
  await page.getByRole('checkbox', { name: 'Select all on this page' }).check();
  await expect(bar(page)).toBeInViewport({ ratio: 1 });
  for (const name of ['Set category', 'Add tags', 'Delete', 'Clear']) {
    const size = await bar(page).getByRole('button', { name }).boundingBox();
    expect(size!.height, name).toBeGreaterThanOrEqual(44);
  }
  const check = async () => {
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(results.violations.map((v) => `${v.id} (${v.nodes.length}) ${v.help}`)).toEqual([]);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  };
  await check();

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const lastRow = await page.locator('.browse-table__row').last().boundingBox();
  const barBox = await bar(page).boundingBox();
  expect(lastRow!.y + lastRow!.height).toBeLessThanOrEqual(barBox!.y);

  for (const name of ['Set category', 'Add tags', 'Delete']) {
    await bar(page).getByRole('button', { name }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await check();
    await page.keyboard.press('Escape');
    await expect(bar(page).getByRole('button', { name })).toBeFocused();
  }
});
