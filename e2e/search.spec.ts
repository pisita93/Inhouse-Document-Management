import { test, expect } from './test-helpers';
import path from 'node:path';

async function uploadOne(page: import('@playwright/test').Page, name: string) {
  await page.goto('/upload');
  await page.setInputFiles('input[type=file]', path.resolve('e2e/fixtures/sample.pdf'));
  await page.getByLabel('Document Name').fill(name);
  await page.getByLabel('Invoice Date').fill('2026-04-15');
  await page.getByLabel('Amount').fill('1.00');
  await page.getByRole('button', { name: /^Upload$/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: name })).toBeVisible();
}

test('search filters by name', async ({ page }) => {
  await uploadOne(page, 'Alpha receipt');
  await uploadOne(page, 'Beta receipt');
  await uploadOne(page, 'Gamma receipt');

  await page.goto('/');
  await page.getByLabel('Search documents').fill('Beta');

  await expect(page.locator('text=Beta receipt')).toBeVisible();
  await expect(page.locator('text=Alpha receipt')).not.toBeVisible();
  await expect(page.locator('text=Gamma receipt')).not.toBeVisible();
});

test('search finds a Thai word in the middle of a name', async ({ page }) => {
  await uploadOne(page, 'สัญญาเช่าคลังสินค้า 2569');
  await uploadOne(page, 'ใบเสนอราคา งานซ่อมหลังคา');

  await page.goto('/');
  await page.getByLabel('Search documents').fill('คลังสินค้า');

  await expect(page.getByText('สัญญาเช่าคลังสินค้า 2569')).toBeVisible();
  await expect(page.getByText('ใบเสนอราคา งานซ่อมหลังคา')).not.toBeVisible();
});
