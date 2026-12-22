import { test, expect } from './test-helpers';
import path from 'node:path';

test('Back up now makes a backup', async ({ page }) => {
  await page.goto('/upload');
  await page.setInputFiles('input[type=file]', path.resolve('e2e/fixtures/sample.pdf'));
  await page.getByLabel('Document Name').fill('Backed up');
  await page.getByLabel('Type').selectOption('report');
  await page.getByRole('button', { name: /^Upload$/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Backed up' })).toBeVisible();

  await page.goto('/settings/maintenance');
  await page.getByRole('button', { name: 'Back up now' }).click();

  await expect(page.getByRole('button', { name: 'Back up now' })).toBeEnabled();
  await expect(page.getByText(/^[1-9]\d* files?, [\d.]+ [KMG]?B$/)).toBeVisible();
  await expect(page.getByText(/^\d{1,2} \w{3} \d{4}, \d{2}:\d{2}$/)).toBeVisible();
});
