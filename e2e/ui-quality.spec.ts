import { analyze, test, expect, takePhoto } from './test-helpers';
import fs from 'node:fs';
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

/**
 * Accessible-ish name of the focused element: aria-label, its <label>, or its text. Empty when
 * nothing has focus: that is <body>, whose text is the whole page and would match anything.
 */
async function focusedName(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return '';
    const labelled = el as HTMLElement & { labels?: NodeListOf<HTMLLabelElement> | null };
    return (
      el.getAttribute('aria-label') ??
      labelled.labels?.[0]?.textContent ??
      el.textContent ??
      ''
    ).trim();
  });
}

async function tabUntilFocused(page: Page, name: RegExp, max = 60): Promise<void> {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    if (name.test(await focusedName(page))) return;
  }
  throw new Error(`Never reached ${name} with Tab`);
}

async function replaceFocusedText(page: Page, text: string): Promise<void> {
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(text);
}

test('upload, find, open, edit and delete a document using only the keyboard', async ({ page }) => {
  const s = stamp();
  const name = `Keyboard doc ${s}`;
  const renamed = `Keyboard renamed ${s}`;

  // Upload: the dropzone is a real button that opens the file chooser.
  await page.goto('/upload');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await tabUntilFocused(page, /Drag & drop/);
  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (await chooser).setFiles(SAMPLE);

  await tabUntilFocused(page, /^Document name/);
  await replaceFocusedText(page, name);
  await tabUntilFocused(page, /^Type/);
  await page.keyboard.type('Report');
  await expect(page.getByLabel('Type')).toHaveValue('report');
  await tabUntilFocused(page, /^Upload$/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();

  // Find it from Browse with the search box, then open it.
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await tabUntilFocused(page, /^Search documents$/);
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/q=/);
  await tabUntilFocused(page, new RegExp(`^${name}$`));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();

  // Edit the name.
  await tabUntilFocused(page, /^Edit$/);
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Document name')).toBeFocused();
  await replaceFocusedText(page, renamed);
  await tabUntilFocused(page, /^Save changes$/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: renamed })).toBeVisible();

  // Delete: Esc cancels and returns focus; Enter on the confirm button deletes.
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
  await expect(page.getByRole('link', { name: renamed })).toHaveCount(0);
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
    // Replace the file once so the Detail page also shows the Versions panel.
    const id = detailUrl.split('/').pop();
    const res = await page.request.post(`/api/documents/${id}/file`, {
      multipart: {
        file: {
          name: 'sample.png',
          mimeType: 'image/png',
          buffer: fs.readFileSync(path.resolve('e2e/fixtures/sample.png')),
        },
      },
    });
    expect(res.ok()).toBe(true);
    // One document in the recycle bin, with a name that is hard to fit on a phone.
    const binned = await uploadInvoice(page, `Deleted-${'long'.repeat(20)} เอกสารที่ถูกลบ`);
    const gone = await page.request.delete(`/api/documents/${binned.split('/').pop()}`);
    expect(gone.ok()).toBe(true);
  });

  const routes = () => [
    ['documents', '/'],
    ['upload', '/upload'],
    ['detail', detailUrl],
    ['settings', '/settings'],
    ['settings categories', '/settings/categories'],
    ['settings maintenance', '/settings/maintenance'],
    ['settings recycle bin', '/settings/recycle-bin'],
    ['settings accounts', '/settings/accounts'],
  ];

  test('pages have no axe violations at WCAG A/AA', async ({ page }) => {
    for (const [name, url] of routes()) {
      await page.goto(url!);
      await page.waitForLoadState('networkidle');
      const results = await analyze(page);
      const summary = results.violations.map(
        (v) => `${name}: ${v.id} (${v.nodes.length}) ${v.help}`,
      );
      expect(summary).toEqual([]);
    }
  });

  for (const width of [375, 768, 1024, 1440]) {
    test(`pages do not scroll horizontally at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      for (const [name, url] of routes()) {
        await page.goto(url!);
        await page.waitForLoadState('networkidle');
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `${name} overflows by ${overflow}px`).toBeLessThanOrEqual(0);
      }
    });
  }

  test('the list of several files is accessible and fits a phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/upload');
    const file = (name: string) => ({
      name,
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4'),
    });
    await page.setInputFiles('input[type=file]', [
      file(`${'long'.repeat(20)}.pdf`),
      file('สัญญาเช่าคลังสินค้า.pdf'),
    ]);
    await page.getByLabel('Type', { exact: true }).selectOption({ label: 'Invoice' });
    await page.getByRole('button', { name: 'Upload 2 files' }).click();
    await expect(page.getByText('Some files need more details.')).toBeVisible();

    const results = await analyze(page);
    expect(results.violations.map((v) => `${v.id} (${v.nodes.length}) ${v.help}`)).toEqual([]);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    const remove = await page.getByRole('button', { name: /^Remove สัญญา/ }).boundingBox();
    expect(remove!.height).toBeGreaterThanOrEqual(44);
  });

  for (const width of [375, 768, 1024]) {
    test(`the long forms are accessible and fit ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const forms: Array<() => Promise<unknown>> = [
        async () => {
          await page.goto('/upload');
          await page.setInputFiles('input[type=file]', SAMPLE);
        },
        async () => {
          await page.goto(detailUrl);
          await page.getByRole('button', { name: 'Edit' }).click();
        },
      ];
      for (const open of forms) {
        await open();
        await expect(page.locator('.dms-form-actions')).toBeInViewport({ ratio: 1 });
        const results = await analyze(page);
        expect(results.violations.map((v) => `${v.id} (${v.nodes.length}) ${v.help}`)).toEqual([]);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(0);
        // The end of the page comes out from under the bar.
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        const note = (await page.getByLabel(/^Note/).boundingBox())!;
        const bar = (await page.locator('.dms-form-actions').boundingBox())!;
        expect(note.y + note.height).toBeLessThanOrEqual(bar.y);
      }
    });
  }

  test('the page scanner is accessible and fits a phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/upload');
    const photo = await takePhoto(page, { width: 300, height: 400, colour: 'red' });
    await page.getByRole('button', { name: 'Scan pages' }).click();
    await page.setInputFiles('#scan-photos', [
      { name: 'a.jpg', mimeType: 'image/jpeg', buffer: photo },
      { name: 'b.jpg', mimeType: 'image/jpeg', buffer: photo },
      { name: `${'long'.repeat(20)}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from('x') },
    ]);
    await expect(page.getByText('2 pages', { exact: true })).toBeVisible();

    const results = await analyze(page);
    expect(results.violations.map((v) => `${v.id} (${v.nodes.length}) ${v.help}`)).toEqual([]);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    for (const name of ['Rotate page 1', 'Remove page 2', 'Add page', 'Make PDF']) {
      const box = await page.getByRole('button', { name }).boundingBox();
      expect(box!.height, name).toBeGreaterThanOrEqual(44);
      expect(box!.x + box!.width, name).toBeLessThanOrEqual(375);
    }
  });

  test('all six settings tabs are in view on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/settings/accounts');
    await expect(page.getByRole('tab')).toHaveCount(6);
    for (const tab of await page.getByRole('tab').all()) {
      await expect(tab).toBeInViewport({ ratio: 1 });
    }
  });

  test('the dialog with who can see a category is accessible and fits a phone', async ({
    page,
    browserName,
  }) => {
    // Accounts and categories outlive the test reset.
    const name = `seen-by-${browserName}-${Date.now()}`;
    const account = { username: `m-${Date.now()}`, password: 'member-password-1', role: 'member' };
    expect((await page.request.post('/api/users', { data: account })).ok()).toBe(true);
    const made = await page.request.post('/api/categories', { data: { name, sortOrder: 99 } });
    const { id } = (await made.json()) as { id: string };

    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/settings/categories');
    await page.getByRole('button', { name: `Who can see ${name}` }).click();
    await page.getByRole('radio', { name: 'Only these people' }).check();
    const member = page.getByRole('checkbox', { name: account.username });
    await expect(member).toBeVisible();
    const row = await member.locator('xpath=..').boundingBox();
    expect(row!.height).toBeGreaterThanOrEqual(44);

    const results = await analyze(page);
    expect(results.violations.map((v) => `${v.id} (${v.nodes.length}) ${v.help}`)).toEqual([]);
    const dialog = (await page.getByRole('alertdialog').boundingBox())!;
    expect(dialog.x).toBeGreaterThanOrEqual(0);
    expect(dialog.x + dialog.width).toBeLessThanOrEqual(375);
    expect(dialog.y + dialog.height).toBeLessThanOrEqual(800);
    await page.request.delete(`/api/categories/${id}`);
  });

  test('the sign-in page is accessible and fits a phone', async ({ browser }) => {
    const context = await browser.newContext({
      storageState: undefined,
      viewport: { width: 375, height: 800 },
    });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    const appName = (await page.getByText('Inhouse DMS').boundingBox())!;
    const card = (await page.locator('.sign-in__card').boundingBox())!;
    expect(appName.y + appName.height).toBeLessThanOrEqual(card.y);

    const results = await analyze(page);
    expect(results.violations.map((v) => `${v.id} (${v.nodes.length}) ${v.help}`)).toEqual([]);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `sign-in overflows by ${overflow}px`).toBeLessThanOrEqual(0);
    await context.close();
  });

  test('controls are at least 44px tall on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    const small: string[] = [];
    for (const [name, url] of routes()) {
      await page.goto(url!);
      await page.waitForLoadState('networkidle');
      const found = await page.evaluate((min) => {
        const selector = 'button, a[href], input:not([type=hidden]), select, textarea, [role=tab]';
        return [...document.querySelectorAll<HTMLElement>(selector)]
          .filter((el) => {
            // A click on its label counts as well.
            const target = el.matches('[type=checkbox]') ? (el.closest('label') ?? el) : el;
            const r = target.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) return false; // not rendered
            if (el.closest('.dms-visually-hidden, .dms-skip-link')) return false;
            // Links inside running text are exempt (WCAG 2.5.8 inline exception).
            if (el.tagName === 'A' && el.closest('p, li, dd, .dms-breadcrumb')) return false;
            return r.height < min;
          })
          .map((el) => {
            const label = el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '';
            return `${el.tagName.toLowerCase()} "${label.slice(0, 30)}" ${Math.round(el.getBoundingClientRect().height)}px`;
          });
      }, 44);
      small.push(...found.map((f) => `${name}: ${f}`));
    }
    expect(small).toEqual([]);
  });
});
