import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './test-helpers';

const PDF = path.resolve('e2e/fixtures/sample.pdf');

const box = async (target: Locator) => (await target.boundingBox())!;
const dropBox = (page: Page) => page.getByTestId('dropzone');
const scan = (page: Page) => page.getByRole('button', { name: 'Scan pages', exact: true });
const upload = (page: Page) => page.getByRole('button', { name: 'Upload', exact: true });

for (const width of [375, 390, 768, 1440]) {
  test(`the two ways to start are tiles of one size at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/upload');
    const [a, b] = [await box(dropBox(page)), await box(scan(page))];
    expect(b.width).toBeCloseTo(a.width, 0);
    expect(b.height).toBeCloseTo(a.height, 0);
    expect(b.y).toBeCloseTo(a.y, 0);
    expect(b.x).toBeGreaterThan(a.x + a.width);
    await expect(scan(page)).toHaveAccessibleDescription('Take photos and make a PDF');
  });
}

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the drop box says "Choose files" and the formats stand below', async ({ page }) => {
    await page.goto('/upload');
    await expect(dropBox(page)).toHaveAccessibleName('Choose files');
    await expect(dropBox(page)).toHaveAccessibleDescription(/^PDF, Word, Excel.*up to 4 GB$/);
    const formats = page.getByText(/^PDF, Word, Excel/).filter({ visible: true });
    await expect(formats).toHaveCount(1);
    const tile = await box(dropBox(page));
    expect((await box(formats)).y).toBeGreaterThanOrEqual(tile.y + tile.height);
  });

  test('Upload is in view all the time, and never over the field in use', async ({ page }) => {
    await page.goto('/upload');
    await expect(upload(page)).toBeInViewport({ ratio: 1 });
    await page.setInputFiles('input[type=file]', PDF);
    await expect(upload(page)).toBeInViewport({ ratio: 1 });

    const actions = page.locator('.upload-form__actions');
    await page.getByLabel('Document name').focus();
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press('Tab');
      // Not :focus, which doesn't match while the calendar button of a date has the focus.
      const field = await page.evaluate(() => {
        const el = document.activeElement!;
        const isButton = el.closest('.upload-form__actions') !== null;
        return { id: el.id, isButton, bottom: el.getBoundingClientRect().bottom };
      });
      if (field.isButton) return;
      expect(field.bottom, field.id).toBeLessThanOrEqual((await box(actions)).y);
    }
    throw new Error('Never reached the buttons with Tab');
  });
});

test('from 1024 px the file is at the left of the form, and no date is cut off', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/upload');
  await page.setInputFiles('input[type=file]', PDF);
  await page.getByLabel('Type').selectOption('invoice');
  const file = await box(page.getByRole('region', { name: 'File', exact: true }));
  const form = await box(page.getByRole('region', { name: 'Details' }));
  expect(form.x).toBeGreaterThanOrEqual(file.x + file.width);
  expect(form.y).toBeCloseTo(file.y, 0);
  expect((await box(page.getByLabel('Invoice date'))).width).toBeGreaterThanOrEqual(150);

  await page.setViewportSize({ width: 900, height: 768 });
  expect((await box(page.getByRole('region', { name: 'Details' }))).x).toBeCloseTo(
    (await box(page.getByRole('region', { name: 'File', exact: true }))).x,
    0,
  );
});
