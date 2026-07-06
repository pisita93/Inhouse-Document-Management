import { test, expect } from './test-helpers';
import path from 'node:path';

test('edit a document name and see it in history', async ({ page }) => {
  await page.goto('/');

  await page.setInputFiles('input[type=file]', path.resolve('e2e/fixtures/sample.pdf'));
  await page.getByLabel('Document Name').fill('Before Edit');
  await page.getByLabel('Invoice Date').fill('2026-04-15');
  await page.getByLabel('Amount').fill('199.99');
  await page.getByRole('button', { name: /^Upload$/ }).click();

  await expect(page.locator('h2', { hasText: 'Before Edit' })).toBeVisible();

  await page.getByRole('button', { name: /^Edit$/ }).click();
  await page.getByLabel('Document Name').fill('After Edit');
  await page.getByRole('button', { name: /^Save$/ }).click();

  await expect(page.locator('h2', { hasText: 'After Edit' })).toBeVisible();
  await expect(page.locator('text=documentName')).toBeVisible();
  await expect(page.locator('li', { hasText: 'Before Edit' })).toBeVisible();
});
