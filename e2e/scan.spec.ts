import { PDFDocument, PDFName, PDFRawStream, type PDFPage } from '@cantoo/pdf-lib';
import type { Page } from '@playwright/test';
import { test, expect, takePhoto } from './test-helpers';

/** Marks a JPEG the way a phone does that was held upright: "turn this to the right to view it". */
function markSideways(jpeg: Buffer): Buffer {
  const exif = Buffer.from(
    'ffe10022' + // a block of 34 bytes
      '457869660000' + // "Exif"
      '4d4d002a00000008' + // big-endian, the entries start at byte 8
      '0001' + // one entry:
      '0112000300000001' + // orientation, one short number
      '00060000' + // 6
      '00000000',
    'hex',
  );
  return Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]);
}

const jpegFile = (name: string, buffer: Buffer) => ({ name, mimeType: 'image/jpeg', buffer });

/** The picture on a page of the PDF, as it was stored. */
function pictureOn(page: PDFPage): Buffer {
  const { XObject } = page.node.normalizedEntries();
  const [, ref] = XObject.entries()[0]!;
  const stream = page.doc.context.lookup(ref) as PDFRawStream;
  expect(stream.dict.get(PDFName.of('Filter'))).toBe(PDFName.of('DCTDecode'));
  return Buffer.from(stream.getContents());
}

/** The colours in the middle of each quarter: top left, top right, bottom left, bottom right. */
async function coloursOf(page: Page, jpeg: Buffer): Promise<string[]> {
  return page.evaluate(async (base64) => {
    const blob = await (await fetch(`data:image/jpeg;base64,${base64}`)).blob();
    const picture = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = picture.width;
    canvas.height = picture.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(picture, 0, 0);
    const colourAt = (x: number, y: number) => {
      const [r, g, b] = context.getImageData(x * canvas.width, y * canvas.height, 1, 1).data;
      return [r!, g!, b!].map((c) => (c > 127 ? '1' : '0')).join('');
    };
    return [colourAt(0.25, 0.25), colourAt(0.75, 0.25), colourAt(0.25, 0.75), colourAt(0.75, 0.75)];
  }, jpeg.toString('base64'));
}

const RED = '100';
const GREEN = '010';
const BLUE = '001';
const BLACK = '000';

test('photos become one PDF, upright and in the chosen order', async ({ page }) => {
  await page.goto('/upload');
  const red = await takePhoto(page, { width: 3000, height: 4000, colour: 'red' });
  const green = await takePhoto(page, { width: 800, height: 600, colour: 'lime' });
  // Held upright, stored lying on its side: its top left corner is at the bottom left.
  const blue = markSideways(
    await takePhoto(page, { width: 800, height: 600, colour: 'blue', black: 'bottom left' }),
  );

  await page.getByRole('button', { name: 'Scan pages' }).click();
  await page.setInputFiles('#scan-camera', [jpegFile('IMG_1.jpg', red)]);
  await page.setInputFiles('#scan-photos', [
    jpegFile('IMG_2.jpg', green),
    jpegFile('IMG_3.jpg', blue),
  ]);
  await expect(page.getByText('3 pages', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Move page 3 up' }).click();
  await page.getByRole('button', { name: 'Rotate page 3' }).click();
  await page.getByRole('button', { name: 'Make PDF' }).click();

  await expect(page.getByLabel('Document name')).toHaveValue(/^Scan \d{4}-\d\d-\d\d \d\d\.\d\d$/);
  await page.getByLabel('Type', { exact: true }).selectOption({ label: 'Contract' });
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);

  const id = page.url().split('/').pop();
  const answer = await page.request.get(`/api/documents/${id}/file`);
  expect(answer.headers()['content-type']).toContain('application/pdf');
  const pages = (await PDFDocument.load(await answer.body())).getPages();
  // The green one lies on its side in the file and was turned by hand.
  expect(pages.map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())])).toEqual([
    [632, 842],
    [632, 842],
    [632, 842],
  ]);
  const pictures = pages.map(pictureOn);
  expect(await coloursOf(page, pictures[0]!)).toEqual([BLACK, RED, RED, RED]);
  expect(await coloursOf(page, pictures[1]!)).toEqual([BLACK, BLUE, BLUE, BLUE]);
  expect(await coloursOf(page, pictures[2]!)).toEqual([BLACK, GREEN, GREEN, GREEN]);
});

test('Back asks before scanned pages are lost', async ({ page }) => {
  await page.goto('/settings/tags');
  await page.getByRole('link', { name: 'Upload' }).click();
  const photo = await takePhoto(page, { width: 80, height: 60, colour: 'red' });
  await page.getByRole('button', { name: 'Scan pages' }).click();
  await page.setInputFiles('#scan-photos', [jpegFile('IMG_1.jpg', photo)]);
  await expect(page.getByText('1 page', { exact: true })).toBeVisible();

  const question = page.getByRole('alertdialog', { name: 'Leave without saving these pages?' });
  await page.evaluate(() => window.history.back());
  await expect(question).toBeVisible();
  await page.getByRole('button', { name: 'Stay' }).click();
  await expect(page.getByText('1 page', { exact: true })).toBeVisible();
  await page.evaluate(() => window.history.back());
  await page.getByRole('button', { name: 'Leave' }).click();
  await expect(page).toHaveURL(/\/settings\/tags$/);
});

test('a file that is not a photo is named, and the pages stay', async ({ page }) => {
  await page.goto('/upload');
  const photo = await takePhoto(page, { width: 80, height: 60, colour: 'red' });
  await page.getByRole('button', { name: 'Scan pages' }).click();
  await page.setInputFiles('#scan-photos', [
    jpegFile('IMG_1.jpg', photo),
    jpegFile('broken.jpg', Buffer.from('not a photo')),
  ]);
  await expect(page.getByText("broken.jpg can't be read as a photo.")).toBeVisible();
  await expect(page.getByText('1 page', { exact: true })).toBeVisible();
});
