import type { Page } from '@playwright/test';
import { test, expect, samplePdf } from './test-helpers';

/** Everything a document can have, and hard to fit. */
const FULL = {
  type: 'invoice',
  tagNames: ['repairs', 'warehouse-two', 'supplies', 'q4-2026'],
  shortNote: 'รออนุมัติจากผู้จัดการคลังสินค้',
  invoiceDate: '2026-12-18',
  amount: 123456789,
  currency: 'THB',
};
const LONG_NAME = 'ใบเสนอราคางานซ่อมหลังคาโกดังพร้อมเปลี่ยนรางน้ำและครอบมุม 2026 with attachments';

async function add(page: Page, documentName: string, meta: object = { type: 'contract' }) {
  const res = await page.request.post('/api/documents', {
    multipart: {
      file: samplePdf(documentName),
      metadata: JSON.stringify({ documentName, ...meta }),
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
}

for (const width of [768, 1024, 1280, 1440]) {
  test(`a document with everything fits the list at ${width}px`, async ({ page }) => {
    const { id } = (await (
      await page.request.post('/api/categories', { data: { name: `Maintenance ${Date.now()}` } })
    ).json()) as { id: string };
    try {
      await page.setViewportSize({ width, height: 800 });
      await add(page, LONG_NAME, { ...FULL, categoryId: id });
      await page.goto('/');
      const table = page.getByRole('table');
      await expect(table).toBeVisible();
      const sizes = await table.evaluate((el) => {
        const card = el.parentElement!;
        return { table: el.scrollWidth, card: card.clientWidth };
      });
      expect(sizes.table).toBeLessThanOrEqual(sizes.card);
      // Said once, whichever way it is shown.
      const row = page.getByRole('row', { name: /repairs/ });
      await expect(row.getByText(FULL.shortNote).filter({ visible: true })).toHaveCount(1);
    } finally {
      await page.request.delete(`/api/categories/${id}`);
    }
  });
}

test('the head of the table stays in view, below the tag suggestions', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  for (let i = 0; i < 20; i += 1) {
    await add(page, `Document ${i}`, { type: 'contract', tagNames: ['alpha', 'beta'] });
  }
  await page.goto('/');
  await expect(page.getByRole('row')).toHaveCount(21);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const head = page.getByRole('columnheader', { name: 'Name' });
  await expect(head).toBeInViewport({ ratio: 1 });

  // So far down that the head touches the filter bar.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('combobox', { name: 'Tags' }).fill('a');
  const option = page.getByRole('option', { name: 'beta' });
  await expect(option).toBeVisible();
  await option.click(); // refused by Playwright if something covers it
  await expect(page).toHaveURL(/tag=beta/);
});
