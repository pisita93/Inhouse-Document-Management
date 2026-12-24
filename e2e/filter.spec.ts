import { test, expect, samplePdf } from './test-helpers';

async function uploadOne(
  page: import('@playwright/test').Page,
  name: string,
  type: 'invoice' | 'receipt' | 'quotation' | 'other',
  date: string,
) {
  await page.goto('/upload');
  await page.setInputFiles('input[type=file]', samplePdf(name));
  await page.getByLabel('Document Name').fill(name);
  await page.getByLabel('Type').selectOption(type);
  await page.getByLabel('Invoice Date').fill(date);
  await page.getByLabel('Amount').fill('1.00');
  await page.getByRole('button', { name: /^Upload$/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: name })).toBeVisible();
}

test('filter by type and invoice-date range', async ({ page }) => {
  await uploadOne(page, 'Inv-A', 'invoice', '2026-01-10');
  await uploadOne(page, 'Inv-B', 'invoice', '2026-06-10');
  await uploadOne(page, 'Rec-A', 'receipt', '2026-06-10');

  await page.goto('/');
  await page.getByLabel('Type', { exact: true }).selectOption('invoice');
  await page.getByRole('button', { name: 'More filters' }).click();
  const panel = page.getByRole('dialog', { name: 'Filters' });
  await panel.getByLabel('Invoice Date from').fill('2026-05-01');
  await panel.getByLabel('Invoice Date to').fill('2026-12-31');
  await panel.getByRole('button', { name: 'Show 1 result', exact: true }).click();
  await expect(panel).toBeHidden();
  await expect(page.getByRole('button', { name: 'More filters (1)' })).toBeFocused();

  await expect(page.locator('text=Inv-B')).toBeVisible();
  await expect(page.locator('text=Inv-A')).not.toBeVisible();
  await expect(page.locator('text=Rec-A')).not.toBeVisible();
});

test('filter by multiple tags with AND match', async ({ page }) => {
  async function uploadTagged(name: string, tags: string[]) {
    await page.goto('/upload');
    await page.setInputFiles('input[type=file]', samplePdf(name));
    await page.getByLabel('Document Name').fill(name);
    await page.getByLabel('Type').selectOption('other');
    for (const t of tags) {
      await page.getByPlaceholder('Add tag…').fill(t);
      await page.getByPlaceholder('Add tag…').press('Enter');
    }
    await page.getByRole('button', { name: /^Upload$/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: name })).toBeVisible();
  }

  await uploadTagged('Both', ['alpha', 'beta']);
  await uploadTagged('OnlyAlpha', ['alpha']);

  await page.goto('/');
  const tagFilter = page.getByRole('combobox', { name: 'Tags' });
  for (const t of ['alpha', 'beta']) {
    await tagFilter.fill(t);
    await expect(page.getByRole('option', { name: t, exact: true })).toBeVisible();
    await tagFilter.press('Enter');
  }
  await page.getByRole('radio', { name: 'Match all' }).check();

  await expect(page.locator('text=Both')).toBeVisible();
  await expect(page.locator('text=OnlyAlpha')).not.toBeVisible();
});
