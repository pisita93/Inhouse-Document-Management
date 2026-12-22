import { test, expect } from './test-helpers';
import path from 'node:path';

test('a deleted document can be restored, or deleted for good', async ({ page }) => {
  await page.goto('/upload');
  await page.setInputFiles('input[type=file]', path.resolve('e2e/fixtures/sample.pdf'));
  await page.getByLabel('Document Name').fill('To Delete');
  await page.getByLabel('Invoice Date').fill('2026-04-15');
  await page.getByLabel('Amount').fill('1.00');
  await page.getByRole('button', { name: /^Upload$/ }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'To Delete' })).toBeVisible();
  const detailUrl = page.url();

  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: /Delete “To Delete”\?/ });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Delete document' }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('text=To Delete')).not.toBeVisible();

  await page.goto(detailUrl);
  await expect(page.getByText('Document not found')).toBeVisible();

  // Restore it from the recycle bin and open it again.
  await page.goto('/settings/recycle-bin');
  await page.getByRole('button', { name: 'Restore To Delete' }).click();
  await page.getByRole('status').getByRole('link', { name: 'To Delete' }).click();
  await expect(page).toHaveURL(detailUrl);
  await expect(page.getByRole('heading', { level: 1, name: 'To Delete' })).toBeVisible();

  // Delete it again, and this time for good.
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete document' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/settings/recycle-bin');
  await page.getByRole('button', { name: 'Delete To Delete forever' }).click();
  await page.getByRole('button', { name: 'Delete forever', exact: true }).click();
  await expect(page.getByText('The recycle bin is empty.')).toBeVisible();
});
