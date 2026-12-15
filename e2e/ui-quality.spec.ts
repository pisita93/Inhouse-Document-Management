import { test, expect } from './test-helpers';
import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';
import type { Page } from '@playwright/test';

const SAMPLE = path.resolve('e2e/fixtures/sample.pdf');

function stamp(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

async function uploadInvoice(page: Page, name: string): Promise<string> {
  await page.goto('/upload');
  await page.setInputFiles('input[type=file]', SAMPLE);
  await page.getByLabel('Type').selectOption('invoice');
  await page.getByLabel('Document Name').fill(name);
  await page.getByLabel('Invoice Date').fill('2026-04-15');
  await page.getByLabel('Amount').fill('1250.5');
  await page.getByRole('button', { name: /^Upload$/ }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  return page.url();
}

async function tabUntilFocused(page: Page, name: RegExp, max = 25): Promise<void> {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return el ? (el.getAttribute('aria-label') ?? el.textContent ?? '').trim() : '';
    });
    if (name.test(focused)) return;
  }
  throw new Error(`Never reached ${name} with Tab`);
}

test('the file picker and the delete flow work from the keyboard', async ({ page }) => {
  await page.goto('/upload');
  await tabUntilFocused(page, /Drag & drop/);
  await expect(page.getByTestId('dropzone')).toBeFocused();

  const url = await uploadInvoice(page, 'Keyboard doc');
  await page.goto(url);

  const deleteButton = page.getByRole('button', { name: 'Delete', exact: true });
  await tabUntilFocused(page, /^Delete$/);
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(deleteButton).toBeFocused();

  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Delete document' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/$/);
});

test('documents of a custom type show its label and can be filtered by it', async ({ page }) => {
  const s = stamp();
  const typeLabel = `Permit ${s}`;
  const typeId = `permit_${s}`;

  await page.goto('/settings');
  await page.getByRole('button', { name: 'New type' }).click();
  await page.getByLabel('Label', { exact: true }).fill(typeLabel);
  await page.getByLabel('ID', { exact: true }).fill(typeId);
  await page.getByRole('button', { name: 'Create type' }).click();
  await expect(page.locator('tr', { hasText: typeId })).toBeVisible();

  await page.goto('/upload');
  await page.setInputFiles('input[type=file]', SAMPLE);
  await page.getByLabel('Type').selectOption(typeId);
  await page.getByLabel('Document Name').fill(`Permit doc ${s}`);
  await page.getByRole('button', { name: /^Upload$/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: `Permit doc ${s}` })).toBeVisible();

  await page.goto('/');
  await page.getByLabel('Type', { exact: true }).selectOption(typeId);
  await expect(page).toHaveURL(new RegExp(`type=${typeId}`));
  const row = page.locator('tr', { hasText: `Permit doc ${s}` });
  await expect(row).toBeVisible();
  await expect(row.locator('.dms-chip', { hasText: typeLabel })).toBeVisible();
});

test.describe('accessibility and layout', () => {
  let detailUrl = '';

  test.beforeEach(async ({ page }) => {
    detailUrl = await uploadInvoice(page, 'A11y doc');
  });

  const routes = () => [
    ['documents', '/'],
    ['upload', '/upload'],
    ['detail', detailUrl],
    ['settings', '/settings'],
    ['settings categories', '/settings/categories'],
  ];

  test('pages have no axe violations at WCAG A/AA', async ({ page }) => {
    for (const [name, url] of routes()) {
      await page.goto(url!);
      await page.waitForLoadState('networkidle');
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        // The embedded PDF viewer is the browser's own UI, not ours.
        .exclude('iframe')
        .analyze();
      const summary = results.violations.map(
        (v) => `${name}: ${v.id} (${v.nodes.length}) ${v.help}`,
      );
      expect(summary).toEqual([]);
    }
  });

  test('pages do not scroll horizontally on a 375px phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    for (const [name, url] of routes()) {
      await page.goto(url!);
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${name} overflows by ${overflow}px`).toBeLessThanOrEqual(0);
    }
  });
});
