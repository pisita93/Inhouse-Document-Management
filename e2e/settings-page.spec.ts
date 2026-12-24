import type { Page } from '@playwright/test';
import { test, expect } from './test-helpers';

const CATEGORY = 'Settings page test ฝ่ายบัญชี';

/** What sticks out of the card and could only be reached by scrolling it sideways. */
const hiddenWidth = (page: Page) =>
  page
    .locator('.settings-section__card')
    .evaluate((card) => Math.max(0, card.scrollWidth - card.clientWidth));

test.beforeEach(async ({ page }) => {
  const { items } = await (await page.request.get('/api/categories?includeDisabled=true')).json();
  if (items.some((c: { name: string }) => c.name === CATEGORY)) return;
  const res = await page.request.post('/api/categories', {
    data: { name: CATEGORY, sortOrder: 10 },
  });
  expect(res.ok()).toBe(true);
});

for (const width of [375, 390, 768]) {
  test(`the settings tables fit at ${width}px, also while a row is edited`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Rename Invoice' }).waitFor();
    expect(await hiddenWidth(page), 'types').toBe(0);
    await page.getByRole('button', { name: 'Rename Invoice' }).click();
    expect(await hiddenWidth(page), 'types, editing').toBe(0);

    await page.goto('/settings/categories');
    await page.getByRole('button', { name: `Delete ${CATEGORY}` }).waitFor();
    expect(await hiddenWidth(page), 'categories').toBe(0);
    await page.getByRole('button', { name: `Edit ${CATEGORY}` }).click();
    expect(await hiddenWidth(page), 'categories, editing').toBe(0);
    await page.getByRole('button', { name: 'New category' }).click();
    expect(await hiddenWidth(page), 'categories, adding').toBe(0);

    await page.goto('/settings/accounts');
    await page.getByRole('button', { name: 'Add account' }).waitFor();
    expect(await hiddenWidth(page), 'accounts').toBe(0);
  });
}

test('a row says what its values are on a phone, where the head is hidden', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await page.goto('/settings/categories');
  const row = page.getByRole('row', { name: new RegExp(CATEGORY) });
  await expect(row.getByRole('cell')).toHaveCount(4);
  await expect(row.getByRole('cell', { name: 'Sort order 10' })).toBeVisible();
});

test('while a category is edited, "New category" is the only black button', async ({ page }) => {
  await page.goto('/settings/categories');
  await page.getByRole('button', { name: `Edit ${CATEGORY}` }).click();
  await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
  await expect(page.locator('.dms-btn--primary')).toHaveText(['New category']);
});
