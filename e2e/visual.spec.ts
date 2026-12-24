import { test, expect } from './test-helpers';
import fs from 'node:fs';
import path from 'node:path';
import type { APIRequestContext, Locator, Page } from '@playwright/test';

// Screenshot baselines are rendered on Linux (the CI runner). Fonts render differently
// on Windows and macOS, so this spec only runs on Linux; regenerate the baselines with
// `npm run test:visual:update`, which runs it in the Playwright Docker image.
test.skip(process.platform !== 'linux', 'Visual baselines are Linux-only');
test.skip(({ browserName }) => browserName !== 'chromium', 'Baselines are chromium-only');

const SAMPLE = fs.readFileSync(path.resolve('e2e/fixtures/sample.pdf'));

interface SeedDoc {
  documentName: string;
  type: string;
  tagNames: string[];
  shortNote?: string;
  invoiceDate?: string;
  amount?: number;
}

const DOCS: SeedDoc[] = [
  {
    documentName: 'Q3 office supplies invoice',
    type: 'invoice',
    tagNames: ['supplies', 'q3-2026'],
    shortNote: 'Paid by transfer',
    invoiceDate: '2026-09-30',
    amount: 1845000,
  },
  {
    documentName: 'Warehouse lease contract 2026',
    type: 'contract',
    tagNames: ['lease', 'legal', 'warehouse', 'renewal'],
  },
  {
    documentName: 'Electricity bill November',
    type: 'receipt',
    tagNames: ['utilities'],
    shortNote: 'Due 15 Dec',
    invoiceDate: '2026-11-28',
    amount: 1234567,
  },
  { documentName: 'ใบเสนอราคา งานซ่อมหลังคา', type: 'quotation', tagNames: ['repairs'] },
];

/** The test reset clears documents but not categories, so reuse one left by an earlier run. */
async function findOrCreateCategory(api: APIRequestContext, name: string): Promise<{ id: string }> {
  const { items } = (await (await api.get('/api/categories?includeDisabled=true')).json()) as {
    items: Array<{ id: string; name: string }>;
  };
  const existing = items.find((c) => c.name === name);
  if (existing) return existing;
  const res = await api.post('/api/categories', { data: { name, sortOrder: 10 } });
  expect(res.ok(), await res.text()).toBe(true);
  return res.json();
}

/** Seeds fixed documents and returns the id of the last one, with one edit in its history. */
async function seed(api: APIRequestContext): Promise<string> {
  const category = await findOrCreateCategory(api, 'Finance');
  let lastId = '';
  for (const doc of DOCS) {
    const meta = {
      ...doc,
      categoryId: doc.amount ? category.id : null,
      ...(doc.amount ? { currency: 'THB' } : {}),
      allowDuplicate: true, // every document has the same file
    };
    const res = await api.post('/api/documents', {
      multipart: {
        file: { name: 'sample.pdf', mimeType: 'application/pdf', buffer: SAMPLE },
        metadata: JSON.stringify(meta),
      },
    });
    expect(res.ok(), await res.text()).toBe(true);
    lastId = (await res.json()).id;
    // Distinct upload times keep the newest-first order stable.
    await new Promise((r) => setTimeout(r, 20));
  }
  await api.patch(`/api/documents/${lastId}`, {
    data: { documentName: 'ใบเสนอราคา งานซ่อมหลังคา (แก้ไข)', shortNote: 'Approved' },
  });
  return lastId;
}

/** Settings shows different rows before and after the first backup, so always have one. */
async function backUp(api: APIRequestContext): Promise<void> {
  const res = await api.post('/api/maintenance/backup');
  // 409: the server's own first backup is already running.
  expect([202, 409]).toContain(res.status());
  await expect
    .poll(async () => (await api.get('/api/maintenance/backup')).json())
    .toMatchObject({ running: false, lastSuccessAt: expect.any(String), lastError: null });
}

/**
 * Values that change on every run: upload dates, backup results, timestamps and the browser's PDF
 * viewer.
 */
function volatile(page: Page): Locator[] {
  return [
    page.locator('.browse-table__date'),
    page.locator('.browse-table__last > span:first-child'),
    page.locator('.dms-dl dd.dms-mono'),
    page.locator('time'),
    page.locator('iframe'),
  ];
}

const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
} as const;

for (const [device, viewport] of Object.entries(VIEWPORTS)) {
  test.describe(`${device} screenshots`, () => {
    test.use({ viewport });

    test('pages match their baselines', async ({ page }) => {
      const detailId = await seed(page.request);
      await backUp(page.request);
      const routes: Array<[string, string]> = [
        ['browse', '/'],
        ['upload', '/upload'],
        ['upload-file', '/upload'],
        ['detail', `/documents/${detailId}`],
        // Maintenance, not Document types: other specs leave custom types behind and
        // the test reset doesn't remove them, so that table differs between runs.
        ['settings', '/settings/maintenance'],
      ];
      for (const [name, url] of routes) {
        await page.goto(url);
        await page.waitForLoadState('networkidle');
        if (name === 'upload-file') {
          await page.setInputFiles('input[type=file]', path.resolve('e2e/fixtures/sample.pdf'));
          // Today by default. Not masked: on a phone the mask would cover the buttons above it.
          await page.getByLabel('Invoice date').fill('2026-12-01');
          await page.getByLabel('Invoice date').blur();
          await page.evaluate(() => window.scrollTo(0, 0));
        }
        await page.evaluate(() => document.fonts.ready);
        await expect(page).toHaveScreenshot(`${name}-${device}.png`, {
          fullPage: true,
          mask: volatile(page),
        });
      }
    });

    test('the sign-in page matches its baseline', async ({ browser }) => {
      const context = await browser.newContext({ storageState: undefined, viewport });
      const page = await context.newPage();
      await page.goto('/');
      await page.getByRole('heading', { level: 1, name: 'Sign in' }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      await expect(page).toHaveScreenshot(`sign-in-${device}.png`, { fullPage: true });
      await context.close();
    });
  });
}
