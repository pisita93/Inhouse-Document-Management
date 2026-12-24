import type { Locator, Page } from '@playwright/test';
import { test, expect, samplePdf } from './test-helpers';

/** Headless browsers differ in having a PDF viewer, so each test says which it is about. */
async function pdfViewer(page: Page, isEnabled: boolean): Promise<void> {
  await page.addInitScript((value) => {
    Object.defineProperty(Navigator.prototype, 'pdfViewerEnabled', { get: () => value });
  }, isEnabled);
}

async function openDocument(page: Page, edits = 0): Promise<void> {
  const res = await page.request.post('/api/documents', {
    multipart: {
      file: samplePdf('page'),
      metadata: JSON.stringify({ documentName: 'Roof', type: 'contract' }),
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const { id } = (await res.json()) as { id: string };
  for (let i = 0; i < edits; i += 1) {
    const edit = await page.request.patch(`/api/documents/${id}`, {
      data: { note: `Line one ${i}`, shortNote: `Edit ${i}` },
    });
    expect(edit.ok(), await edit.text()).toBe(true);
  }
  await page.goto(`/documents/${id}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Roof' })).toBeVisible();
}

const box = async (target: Locator) => (await target.boundingBox())!;
const openPdf = (page: Page) => page.getByRole('link', { name: 'Open PDF' });

test('the buttons are two equal columns on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDocument(page);
  const boxes = [
    await box(page.getByRole('link', { name: 'Download', exact: true })),
    ...(await Promise.all(
      ['Edit', 'Replace file', 'Delete'].map((name) =>
        box(page.getByRole('button', { name, exact: true })),
      ),
    )),
  ];
  expect(new Set(boxes.map((b) => Math.round(b.width))).size).toBe(1);
  expect(boxes.map((b) => Math.round(b.y - boxes[0]!.y) > 0)).toEqual([false, false, true, true]);
});

test('a PDF has room beside the menu, and a link to open it on a phone', async ({ page }) => {
  await pdfViewer(page, true);
  await page.setViewportSize({ width: 1024, height: 768 });
  await openDocument(page);
  const preview = page.locator('iframe');
  expect((await box(preview)).width).toBeGreaterThanOrEqual(640);
  await expect(openPdf(page)).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(openPdf(page)).toBeVisible();
  await expect(preview).toBeVisible();
});

test('without a PDF viewer the link is there on every width', async ({ page }) => {
  await pdfViewer(page, false);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await openDocument(page);
    await expect(openPdf(page)).toBeVisible();
    await expect(page.locator('iframe')).toHaveCount(0);
    await page.request.post('/api/test/reset');
  }
});

test('the preview stays in view beside a long history', async ({ page }) => {
  await pdfViewer(page, true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDocument(page, 12);
  const more = page.getByRole('button', { name: /^Show all/ });
  if (await more.isVisible()) await more.click();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
  await expect(page.locator('iframe')).toBeInViewport({ ratio: 0.95 });
});
