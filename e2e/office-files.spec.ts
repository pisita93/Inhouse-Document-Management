import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from './test-helpers';

const DOCX = readFileSync(path.resolve('e2e/fixtures/sample.docx'));

test('a Word file is stored, found and downloaded unchanged', async ({ page }) => {
  await page.goto('/upload');
  await page.setInputFiles('input[type=file]', {
    name: 'สัญญาเช่า.docx',
    mimeType: '',
    buffer: DOCX,
  });
  await page.getByLabel('Type', { exact: true }).selectOption({ label: 'Contract' });
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'สัญญาเช่า' })).toBeVisible();

  await page.goto('/?q=เช่า');
  await page.getByRole('link', { name: 'สัญญาเช่า' }).click();
  await expect(page.getByText('No preview for this file type')).toBeVisible();
  await expect(page.getByText('Word document').first()).toBeVisible();
  const downloading = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download สัญญาเช่า.docx' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('สัญญาเช่า.docx');
  expect(readFileSync(await download.path()).equals(DOCX)).toBe(true);
});

test('an .xls that is really a web page is refused with advice', async ({ page }) => {
  await page.goto('/upload');
  await page.setInputFiles('input[type=file]', {
    name: 'export.xls',
    mimeType: 'application/vnd.ms-excel',
    buffer: Buffer.from('<html><table><tr><td>1</td></tr></table></html>'),
  });
  await page.getByLabel('Type', { exact: true }).selectOption({ label: 'Contract' });
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(
    page.getByText('This .xls file is really a web page. Open it in Excel and save it as .xlsx.'),
  ).toBeVisible();
});
