import path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect, samplePdf } from './test-helpers';

const PDF = path.resolve('e2e/fixtures/sample.pdf');
const PNG = path.resolve('e2e/fixtures/sample.png');

const menu = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const stamp = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** The test reset keeps categories, so a test removes its own. */
async function addCategory(page: Page, name: string): Promise<string> {
  const res = await page.request.post('/api/categories', { data: { name } });
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { id: string }).id;
}

async function addDocument(page: Page, name: string, categoryId?: string): Promise<string> {
  const res = await page.request.post('/api/documents', {
    multipart: {
      file: samplePdf(name),
      metadata: JSON.stringify({ documentName: name, type: 'contract', categoryId }),
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { id: string }).id;
}

test.describe('side menu', () => {
  test.use({ viewport: { width: 1440, height: 700 } });

  test('a category made in Settings is in the menu and filters the list', async ({ page }) => {
    const name = `Nav ${stamp()}`;
    await page.goto('/settings/categories');
    await page.getByRole('button', { name: 'New category' }).click();
    await page.getByLabel('Category name').fill(name);
    const made = page.waitForResponse((r) => r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Create' }).click();
    const { id } = (await (await made).json()) as { id: string };
    try {
      await addDocument(page, 'In the category', id);
      await addDocument(page, 'Outside the category');

      await menu(page).getByRole('link', { name: 'Documents' }).click();
      await expect(page.getByRole('link', { name: 'Outside the category' })).toBeVisible();
      await menu(page).getByRole('link', { name }).click();

      await expect(page).toHaveURL(new RegExp(`\\?categoryId=${id}$`));
      await expect(menu(page).getByRole('link', { name })).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('link', { name: 'In the category' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Outside the category' })).toHaveCount(0);
    } finally {
      await page.request.delete(`/api/categories/${id}`);
    }
  });

  test('with 40 categories the account stays in view', async ({ page }) => {
    const s = stamp();
    const ids: string[] = [];
    try {
      for (let i = 0; i < 40; i += 1) {
        ids.push(await addCategory(page, `หมวดเอกสารสัญญาเช่าคลังสินค้าและทรัพย์สิน ${s} ${i}`));
      }
      await page.goto('/');
      await expect(menu(page).getByRole('link', { name: `${s} 39` })).toBeAttached();
      await expect(page.getByRole('button', { name: 'Sign out' })).toBeInViewport({ ratio: 1 });
      const settings = menu(page).getByRole('link', { name: 'Settings' });
      await settings.scrollIntoViewIfNeeded();
      await expect(settings).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    } finally {
      for (const id of ids) await page.request.delete(`/api/categories/${id}`);
    }
  });
});

async function startUpload(page: Page): Promise<void> {
  await page.route('**/api/documents', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    // Never answered: the upload goes on until the page is left.
  });
  await page.goto('/upload');
  await page.setInputFiles('input[type=file]', [PDF, PNG]);
  await page.getByLabel('Type', { exact: true }).selectOption({ label: 'Contract' });
  await page.getByRole('button', { name: 'Upload 2 files' }).click();
  await expect(page.getByRole('button', { name: 'Cancel upload' })).toBeVisible();
}

test('a category in the menu asks before it leaves an upload', async ({ page }) => {
  const name = `Nav ${stamp()}`;
  const id = await addCategory(page, name);
  try {
    await startUpload(page);
    await menu(page).getByRole('link', { name }).click();
    await expect(page.getByRole('alertdialog', { name: 'Leave while uploading?' })).toBeVisible();
    await page.getByRole('button', { name: 'Leave' }).click();
    await expect(page).toHaveURL(new RegExp(`categoryId=${id}`));
  } finally {
    await page.request.delete(`/api/categories/${id}`);
  }
});

test.describe('bottom bar on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('Settings asks before it leaves an upload', async ({ page }) => {
    await startUpload(page);
    await menu(page).getByRole('link', { name: 'Settings' }).click();
    await expect(page.getByRole('alertdialog', { name: 'Leave while uploading?' })).toBeVisible();
    await page.getByRole('button', { name: 'Leave' }).click();
    await expect(page).toHaveURL(/\/settings$/);
  });

  test('has three items and draws the section you are in', async ({ page }) => {
    const id = await addCategory(page, `Nav ${stamp()}`);
    try {
      const background = (name: string) =>
        menu(page)
          .getByRole('link', { name })
          .evaluate((el) => getComputedStyle(el).backgroundColor);
      for (const [url, section, other] of [
        [`/?categoryId=${id}`, 'Documents', 'Settings'],
        ['/settings/recycle-bin', 'Settings', 'Documents'],
      ] as const) {
        await page.goto(url);
        await page.waitForLoadState('networkidle');
        await expect(menu(page).getByRole('link')).toHaveCount(3);
        expect(await background(section)).not.toBe(await background(other));
        const box = (await menu(page).boundingBox())!;
        expect(box.y + box.height).toBe(844);
      }
    } finally {
      await page.request.delete(`/api/categories/${id}`);
    }
  });

  test('nothing at the end of a page stays under it', async ({ page }) => {
    let last = '';
    for (let i = 0; i < 12; i += 1) last = await addDocument(page, `Document ${i}`);
    const urls = [
      '/',
      '/upload',
      `/documents/${last}`,
      '/settings',
      '/settings/tags',
      '/settings/maintenance',
      '/settings/recycle-bin',
      '/settings/accounts',
    ];
    for (const url of urls) {
      await page.goto(url);
      await page.waitForLoadState('networkidle');
      const top = (await menu(page).boundingBox())!.y;
      // Asked again, because a list can still arrive after the scroll.
      const lowest = () =>
        page.evaluate(() => {
          window.scrollTo(0, document.documentElement.scrollHeight);
          const controls = document.querySelectorAll(
            '#main :is(a, button, input, select, textarea)',
          );
          return Math.max(...[...controls].map((el) => el.getBoundingClientRect().bottom));
        });
      await expect.poll(lowest, url).toBeLessThanOrEqual(top);
    }
  });
});
