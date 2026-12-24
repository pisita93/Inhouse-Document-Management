import fs from 'node:fs';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './test-helpers';

const PDF = path.resolve('e2e/fixtures/sample.pdf');
const PHONE = { width: 390, height: 844 };

const box = async (target: Locator) => (await target.boundingBox())!;
const details = (page: Page) => page.getByRole('region', { name: 'Details' });

async function store(page: Page): Promise<string> {
  const res = await page.request.post('/api/documents', {
    multipart: {
      file: { name: 'a.pdf', mimeType: 'application/pdf', buffer: fs.readFileSync(PDF) },
      metadata: JSON.stringify({
        documentName: 'Lease',
        type: 'contract',
        tagNames: ['lease'],
        allowDuplicate: true,
      }),
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return (await res.json()).id;
}

for (const width of [390, 1440]) {
  test(`Upload asks for the file first, then for the details, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/upload');
    await expect(page.getByRole('button', { name: 'Scan pages', exact: true })).toBeVisible();
    await expect(details(page)).toHaveCount(0);
    await page.setInputFiles('input[type=file]', PDF);
    await expect(details(page)).toBeVisible();
  });
}

test('typed details are kept while another file is chosen', async ({ page }) => {
  await page.goto('/upload');
  await page.setInputFiles('input[type=file]', PDF);
  await page.getByLabel('Note', { exact: false }).last().fill('Kept');
  await page.getByRole('button', { name: 'Choose another file' }).click();
  await expect(details(page)).toHaveCount(0);
  await page.setInputFiles('input[type=file]', PDF);
  await expect(page.getByLabel('Note', { exact: false }).last()).toHaveValue('Kept');
});

test('on a phone the button for several files is in view at once', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/upload');
  const file = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(name) });
  await page.setInputFiles(
    'input[type=file]',
    [1, 2, 3, 4].map((n) => file(`${n}.pdf`)),
  );
  await expect(page.getByRole('button', { name: 'Upload 4 files' })).toBeInViewport({ ratio: 1 });
});

for (const size of [PHONE, { width: 1440, height: 700 }]) {
  test(`"Save changes" is in view while a document is edited at ${size.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await page.goto(`/documents/${await store(page)}`);
    await page.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByLabel('Document name')).toBeFocused();
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeInViewport({ ratio: 1 });
  });
}

test('the panel leaves out the filters that are beside its button', async ({ page }) => {
  await store(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'More filters' }).click();
  const panel = page.getByRole('dialog', { name: 'Filters' });
  await expect(panel.getByLabel('Short note')).toBeVisible();
  await expect(panel.getByLabel('Type')).toBeHidden();
  const done = panel.getByRole('button', { name: /^Show/ });
  const [frame, button] = [await box(panel), await box(done)];
  expect(button.y + button.height).toBeGreaterThan(frame.y + frame.height - 60);

  await page.keyboard.press('Escape');
  await page.setViewportSize(PHONE);
  await page.getByRole('button', { name: 'Filters' }).click();
  await expect(panel.getByLabel('Type')).toBeVisible();
});

test('there is room to rename a tag on a phone', async ({ page }) => {
  await store(page);
  await page.setViewportSize(PHONE);
  await page.goto('/settings/tags');
  await page.getByRole('button', { name: 'Rename lease' }).click();
  expect((await box(page.getByLabel('Tag name'))).width).toBeGreaterThan(280);
});
