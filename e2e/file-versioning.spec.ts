import { test, expect } from './test-helpers';
import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';
import type { Page } from '@playwright/test';

const PDF = path.resolve('e2e/fixtures/sample.pdf');
const PNG = path.resolve('e2e/fixtures/sample.png');

async function uploadPdf(page: Page, name: string): Promise<void> {
  await page.goto('/upload');
  await page.setInputFiles('input[type=file]', PDF);
  await page.getByLabel('Type').selectOption('contract');
  await page.getByLabel('Document name').fill(name);
  await page.getByRole('button', { name: /^Upload$/ }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

test('replace a file and download the original version', async ({ page }) => {
  await uploadPdf(page, 'Versioned doc');
  // One version so far: no panel.
  await expect(page.getByRole('heading', { name: 'Versions' })).toHaveCount(0);

  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Replace file' }).click();
  await (await chooser).setFiles(PNG);

  const dialog = page.getByRole('alertdialog', { name: 'Replace file?' });
  await expect(dialog).toContainText('sample.pdf');
  await expect(dialog).toContainText('sample.png');
  await expect(dialog).toContainText('The current file is kept as version 1.');
  await expect(dialog).toContainText('different format (PDF → PNG)');
  await dialog.getByRole('button', { name: 'Replace' }).click();
  await expect(dialog).toBeHidden();

  // The preview now shows the image, and the panel lists both versions.
  await expect(page.getByRole('region', { name: 'Preview' }).locator('img')).toBeVisible();
  const versions = page.locator('section', {
    has: page.getByRole('heading', { name: 'Versions' }),
  });
  await expect(versions.getByRole('listitem')).toHaveCount(2);
  await expect(versions.getByRole('listitem').first()).toContainText('Current');
  await expect(page.locator('.history')).toContainText('File replaced');

  const download = page.waitForEvent('download');
  await versions.getByRole('link', { name: 'Download version 1 (sample.pdf)' }).click();
  expect((await download).suggestedFilename()).toBe('sample.pdf');
});

test('replace a file using only the keyboard, with an accessible dialog', async ({ page }) => {
  await uploadPdf(page, 'Keyboard versioned doc');

  const replaceButton = page.getByRole('button', { name: 'Replace file' });
  await replaceButton.focus();
  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (await chooser).setFiles(PNG);

  const dialog = page.getByRole('alertdialog', { name: 'Replace file?' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .include('.dms-dialog')
    .analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

  // Esc closes and returns focus to Replace file.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(replaceButton).toBeFocused();

  const again = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (await again).setFiles(PNG);
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Replace' })).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page.getByRole('status').filter({ hasText: 'File replaced' })).toHaveText(
    'File replaced. Version 2 is now current.',
  );
  await expect(replaceButton).toBeFocused();
});
