import type { Browser, Page } from '@playwright/test';
import { expect, samplePdf, test } from './test-helpers';

const PASSWORD = 'member-password-1';

/** Signs in as someone else, in a browser of their own. */
async function signInAs(browser: Browser, username: string): Promise<Page> {
  // The key must be present for Playwright not to fill in the shared signed-in state.
  const context = await browser.newContext({ storageState: undefined });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Documents' })).toBeVisible();
  return page;
}

async function openAccess(page: Page, category: string) {
  await page.goto('/settings/categories');
  await page.getByRole('button', { name: `Who can see ${category}` }).click();
}

test('an admin limits a category, and a member sees it only once on the list', async ({
  page,
  browser,
  browserName,
}) => {
  // Accounts and categories outlive the test reset, and both browsers share one database.
  const unique = `${browserName}-${Date.now()}`;
  const username = `member-${unique}`;
  const category = `Payroll ${unique}`;
  const name = `Salaries ${unique}`;

  const account = { username, password: PASSWORD, role: 'member' };
  expect((await page.request.post('/api/users', { data: account })).ok()).toBe(true);
  const made = await page.request.post('/api/categories', { data: { name: category } });
  expect(made.ok(), await made.text()).toBe(true);
  const { id: categoryId } = (await made.json()) as { id: string };
  const upload = await page.request.post('/api/documents', {
    multipart: {
      file: samplePdf(unique),
      metadata: JSON.stringify({ documentName: name, type: 'contract', categoryId, tagNames: [] }),
    },
  });
  expect(upload.ok(), await upload.text()).toBe(true);
  const { id } = (await upload.json()) as { id: string };

  const member = await signInAs(browser, username);
  await expect(member.getByRole('link', { name })).toBeVisible();

  await openAccess(page, category);
  await page.getByRole('radio', { name: 'Only these people' }).check();
  await expect(page.getByText('Only admins can see this category.')).toBeVisible();
  await page.getByRole('button', { name: 'Save' }).click();
  const row = page.getByRole('row').filter({ hasText: category });
  await expect(row.getByRole('img', { name: 'Restricted' })).toBeVisible();

  await member.reload();
  await expect(member.getByText('No documents yet')).toBeVisible();
  await expect(member.getByText(category)).toHaveCount(0);
  await member.goto(`/?categoryId=${categoryId}`);
  await expect(member.getByText('No documents match')).toBeVisible();
  await expect(member.getByRole('button', { name: 'Remove filter Category' })).toBeVisible();
  await member.goto(`/documents/${id}`);
  await expect(member.getByText('Document not found')).toBeVisible();
  expect((await member.request.get(`/api/documents/${id}/file`)).status()).toBe(404);
  await expect(page.request.get(`/api/documents/${id}/file`)).resolves.toBeOK();

  await openAccess(page, category);
  await page.getByRole('checkbox', { name: username }).check();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alertdialog')).toBeHidden();

  await member.goto(`/documents/${id}`);
  await expect(member.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(member.getByRole('img', { name: 'Restricted' }).first()).toBeVisible();
  await member.context().close();
});

test('a member has only their own settings', async ({ page, browser, browserName }) => {
  const username = `plain-${browserName}-${Date.now()}`;
  const account = { username, password: PASSWORD, role: 'member' };
  expect((await page.request.post('/api/users', { data: account })).ok()).toBe(true);

  const member = await signInAs(browser, username);
  await member.goto('/settings');
  await expect(member.getByRole('tab')).toHaveText(['Recycle bin', 'Accounts']);
  expect((await member.request.get('/api/users')).status()).toBe(403);
  await member.context().close();
});
