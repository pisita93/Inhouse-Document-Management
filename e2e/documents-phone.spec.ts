import type { Locator, Page } from '@playwright/test';
import { test, expect, samplePdf } from './test-helpers';

const TOUCH = 44;

async function add(page: Page, documentName: string, meta: object = {}): Promise<void> {
  const res = await page.request.post('/api/documents', {
    multipart: {
      file: samplePdf(documentName),
      metadata: JSON.stringify({ documentName, type: 'contract', ...meta }),
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
}

/** The test reset keeps categories, so they are removed after the test. */
async function withCategories(
  page: Page,
  names: string[],
  run: (ids: string[]) => Promise<void>,
): Promise<void> {
  const ids: string[] = [];
  try {
    for (const name of names) {
      const res = await page.request.post('/api/categories', { data: { name, sortOrder: 90 } });
      expect(res.ok(), await res.text()).toBe(true);
      ids.push(((await res.json()) as { id: string }).id);
    }
    await run(ids);
  } finally {
    for (const id of ids) await page.request.delete(`/api/categories/${id}`);
  }
}

const stamp = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const row = (page: Page, name: string) => page.getByRole('row', { name });
const strip = (page: Page) => page.getByRole('navigation', { name: 'Categories' });
const bottomBar = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const box = async (target: Locator) => (await target.boundingBox())!;
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const width of [375, 390]) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height: 844 } });

    test('a document with everything is a compact row', async ({ page }) => {
      await withCategories(page, [`Tax ${stamp().slice(-2)}`], async ([categoryId]) => {
        await add(page, 'Electricity bill', {
          type: 'receipt',
          categoryId,
          tagNames: ['utilities'],
          shortNote: 'Due 15 Dec',
          invoiceDate: '2026-11-28',
          amount: 1234567,
          currency: 'THB',
        });
        await page.goto('/');
        const target = row(page, 'Electricity bill');
        expect((await box(target)).height).toBeLessThanOrEqual(112);
        const link = target.getByRole('link', { name: 'Electricity bill' });
        expect((await box(link)).width).toBeGreaterThanOrEqual(200);
        for (const text of ['Due 15 Dec', '28 Nov 2026', '12,345.67 THB']) {
          const seen = target.getByText(text).filter({ visible: true });
          await expect(seen).toHaveCount(1);
          const { x, width: w } = await box(seen);
          expect(x + w).toBeLessThanOrEqual(width);
        }
        await expect(target.getByText('utilities')).toBeHidden();
        // Still a table for a screen reader, with a heading for each cell that is there.
        await expect(target.getByRole('cell')).toHaveCount(2);
        await expect(page.getByRole('columnheader', { name: 'Name' })).toHaveCount(1);
      });
    });

    test('a document with only a name and a type has no empty line', async ({ page }) => {
      await add(page, 'Plain');
      await page.goto('/');
      const target = row(page, 'Plain');
      expect((await box(target)).height).toBeLessThanOrEqual(112);
      await expect(target).toContainText('Uploaded');
      await expect(target.getByText('—').filter({ visible: true })).toHaveCount(0);
      await expect(target.getByText('–', { exact: true }).filter({ visible: true })).toHaveCount(0);
    });

    test('a very long Thai name takes two lines', async ({ page }) => {
      const name = 'สัญญาเช่าคลังสินค้าและทรัพย์สิน'.repeat(7).slice(0, 200);
      await add(page, name);
      await page.goto('/');
      expect((await box(row(page, name))).height).toBeLessThanOrEqual(112 + 26);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    });

    test('the parts of a row and the categories are easy to tap', async ({ page }) => {
      await withCategories(page, [`A ${stamp()}`], async () => {
        await add(page, 'Tap me');
        await page.goto('/');
        const checkbox = page.locator('label', { has: page.getByLabel('Select Tap me') });
        for (const target of [
          checkbox,
          page.getByRole('link', { name: 'Tap me' }),
          ...(await strip(page).getByRole('link').all()),
        ]) {
          const { height, width: w } = await box(target);
          expect(height).toBeGreaterThanOrEqual(TOUCH);
          expect(w).toBeGreaterThanOrEqual(TOUCH);
        }
      });
    });
  });
}

test.describe('390px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the last of 12 categories filters the list and stays in view', async ({ page }) => {
    const s = stamp();
    const names = Array.from({ length: 12 }, (_, i) => `Category ${s} ${i}`);
    await withCategories(page, names, async (ids) => {
      await add(page, 'Inside', { categoryId: ids[11] });
      await add(page, 'Outside');
      await page.goto('/');
      await expect(strip(page).getByRole('link', { name: 'All' })).toHaveAttribute(
        'aria-current',
        'true',
      );
      const last = strip(page).getByRole('link', { name: names[11]! });
      await last.click();
      await expect(page.getByRole('link', { name: 'Outside' })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Inside' })).toBeVisible();
      await page.reload();
      await expect(last).toHaveAttribute('aria-current', 'true');
      await expect(last).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    });
  });

  test('with documents selected everything stays reachable', async ({ page }) => {
    for (let i = 0; i < 12; i += 1) await add(page, `Document ${i}`);
    await page.goto('/');
    for (const i of [11, 10, 9])
      await page.getByLabel(`Select Document ${i}`, { exact: true }).check();
    const bar = page.getByRole('region', { name: 'Selected documents' });
    for (const name of ['Set category', 'Add tags', 'Delete']) {
      const button = bar.getByRole('button', { name });
      await expect(button).toBeInViewport({ ratio: 1 });
      expect((await box(button)).height).toBeGreaterThanOrEqual(TOUCH);
    }
    await expect(bar.getByRole('link', { name: 'Download ZIP' })).toBeInViewport({ ratio: 1 });
    const { y, height } = await box(bar);
    expect(y + height).toBeCloseTo((await box(bottomBar(page))).y, 0);
    expect(height).toBeLessThanOrEqual(130);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const last = await box(row(page, 'Document 0'));
    expect(last.y + last.height).toBeLessThanOrEqual((await box(bar)).y);
  });

  test('with one document the bar still sits on the bottom bar', async ({ page }) => {
    await add(page, 'Only one');
    await page.goto('/');
    await page.getByLabel('Select Only one').check();
    const bar = await box(page.getByRole('region', { name: 'Selected documents' }));
    expect(bar.y + bar.height).toBeCloseTo((await box(bottomBar(page))).y, 0);
  });

  test('a chosen filter is easy to remove', async ({ page }) => {
    await add(page, 'Any');
    await page.goto('/?shortNote=x');
    for (const name of [/^Remove filter/, 'Clear all']) {
      const { height, width } = await box(page.getByRole('button', { name }));
      expect(height).toBeGreaterThanOrEqual(TOUCH);
      expect(width).toBeGreaterThanOrEqual(TOUCH);
    }
  });
});

for (const width of [768, 1024]) {
  test(`the bar for selected documents is one row at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await add(page, 'Wide enough');
    await page.goto('/');
    await page.getByLabel('Select Wide enough').check();
    const bar = await box(page.getByRole('region', { name: 'Selected documents' }));
    expect(bar.height).toBeLessThanOrEqual(64);
  });
}
